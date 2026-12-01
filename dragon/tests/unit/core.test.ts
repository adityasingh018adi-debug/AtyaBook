import { describe, it, expect, beforeEach } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import { AppDatabase, decrypt, encrypt } from '../../src/main/db';
import { Repo } from '../../src/main/repo';
import { LicenseManager, signLicense } from '../../src/main/license';
import { RunManager } from '../../src/main/workflow';
import { SandboxRailwayProvider } from '../../src/main/providers/railway';
import { SandboxGateway, verifyRazorpaySignature } from '../../src/main/providers/payment';
import { emptyTicket, validateTicket } from '../../src/shared/validation';
import { RunState, TicketConfig } from '../../src/shared/types';
import { redact } from '../../src/main/logger';

const key = crypto.randomBytes(32);
const today = new Date();
const inDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };

function ticket(over: Partial<TicketConfig> = {}): TicketConfig {
  return {
    ...emptyTicket(), ticketName: 'gkp_bdts_test', from: 'GKP', to: 'BDTS', date: inDays(3), train: '', cls: 'SL', quota: 'GENERAL',
    passengers: [{ name: 'Ravi Kumar', age: 34, gender: 'Male', berth: 'Lower', food: 'Veg' }],
    accountRef: 'sandbox_user1', mobile: '9876543210', gateway: 'SANDBOX', altGateway: '', confirmOnly: false, ...over,
  };
}

describe('encryption & database', () => {
  it('round-trips AES-GCM and rejects a wrong key', () => {
    const blob = encrypt(Buffer.from('hello'), key);
    expect(decrypt(blob, key).toString()).toBe('hello');
    expect(() => decrypt(blob, crypto.randomBytes(32))).toThrow();
  });

  it('persists encrypted to disk and reopens', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dragon-'));
    const file = path.join(dir, 'db.enc');
    const db = await AppDatabase.open(file, key);
    const repo = new Repo(db);
    repo.saveTicket(ticket({ passengers: [{ name: 'Secret Passenger', age: 40, gender: 'Female', berth: 'Upper', food: 'Veg' }] }));
    db.close();
    const raw = fs.readFileSync(file);
    expect(raw.includes(Buffer.from('Secret Passenger'))).toBe(false); // encrypted at rest
    const db2 = await AppDatabase.open(file, key);
    expect(new Repo(db2).listTickets()[0].passengers[0].name).toBe('Secret Passenger');
    const b = db2.backup(path.join(dir, 'bk'), 2); db2.backup(path.join(dir, 'bk'), 2);
    expect(fs.existsSync(b)).toBe(true);
    expect(AppDatabase.listBackups(path.join(dir, 'bk')).length).toBeLessThanOrEqual(2);
    await expect(AppDatabase.open(file, crypto.randomBytes(32))).rejects.toThrow();
  });
});

describe('repo', () => {
  let repo: Repo;
  beforeEach(async () => { repo = new Repo(await AppDatabase.open(null, key)); });

  it('login: create, verify, reject wrong password, change password', () => {
    expect(repo.hasUser()).toBe(false);
    repo.createUser('admin', 'password123');
    expect(() => repo.createUser('other', 'password123')).toThrow();
    expect(repo.verifyUser('admin', 'password123')).toBe(true);
    expect(repo.verifyUser('admin', 'nope')).toBe(false);
    repo.changePassword('admin', 'password123', 'newpassword1');
    expect(repo.verifyUser('admin', 'newpassword1')).toBe(true);
  });

  it('tickets CRUD, duplicate, passenger memory', () => {
    const id = repo.saveTicket(ticket());
    repo.saveTicket({ ...repo.getTicket(id)!, cls: '3A' });
    expect(repo.getTicket(id)!.cls).toBe('3A');
    const id2 = repo.duplicateTicket(id);
    expect(repo.listTickets()).toHaveLength(2);
    expect(repo.getTicket(id2)!.ticketName).toBe('gkp_bdts_test_copy');
    expect(repo.listPassengers()).toHaveLength(1);
    repo.deleteTicket(id); expect(repo.listTickets()).toHaveLength(1);
    repo.deleteAllTickets(); expect(repo.listTickets()).toHaveLength(0);
  });

  it('accounts never store passwords; secrets never exported', () => {
    repo.addAccount({ accountRef: 'user_one' });
    expect(() => repo.addAccount({ accountRef: 'user_one' })).toThrow();
    expect(Object.keys(repo.listAccounts()[0])).not.toContain('password');
    repo.setSecret('secret.authorizedApiKey', 'sk_live_supersecret');
    expect(repo.getSettings().authorizedApi.apiKeySet).toBe(true);
    const dump = JSON.stringify(repo.exportData());
    expect(dump).not.toContain('sk_live_supersecret');
  });

  it('export → import into a fresh database', async () => {
    repo.saveTicket(ticket()); repo.addAccount({ accountRef: 'acc_a' }); repo.savePaymentMethod({ gateway: 'SANDBOX', backup: '', active: true });
    const data = repo.exportData();
    const r2 = new Repo(await AppDatabase.open(null, key));
    const res = r2.importData(JSON.parse(JSON.stringify(data)));
    expect(res).toMatchObject({ tickets: 1, accounts: 1, paymentMethods: 1 });
    expect(() => r2.importData({ app: 'other' })).toThrow();
  });

  it('cleanup: cache, drafts, completed runs', () => {
    repo.cacheSet('a', 1, 60_000); expect(repo.cacheGet('a')).toBe(1);
    repo.cacheSet('b', 1, -1); expect(repo.cacheGet('b')).toBeUndefined();
    expect(repo.clearCache()).toBe(2);
    repo.saveDraft('x', { a: 1 }); expect(repo.clearDrafts()).toBe(1);
    repo.saveRun('r1', 't', 'completed', [], true); repo.saveRun('r2', 't', 'running', [], false);
    expect(repo.clearCompletedRuns()).toBe(1);
    expect(repo.listRuns()).toHaveLength(1);
  });

  it('settings validation rejects non-https API and malformed proxy', () => {
    const s = repo.getSettings();
    expect(() => repo.saveSettings({ ...s, authorizedApi: { ...s.authorizedApi, baseUrl: 'http://x' } })).toThrow();
    expect(() => repo.saveSettings({ ...s, network: { mode: 'CORPORATE_PROXY', proxyUrl: 'socks://a' } })).toThrow();
    repo.saveSettings({ ...s, network: { mode: 'CORPORATE_PROXY', proxyUrl: 'http://proxy.local:8080' } });
    expect(repo.getSettings().network.mode).toBe('CORPORATE_PROXY');
  });
});

describe('validation', () => {
  it('accepts a good ticket and reports bad fields', () => {
    expect(validateTicket(ticket(), { today })).toEqual([]);
    const bad = validateTicket(ticket({ from: 'GKP', to: 'GKP', mobile: '12345', date: inDays(-1), passengers: [{ name: 'X', age: 0, gender: 'Male', berth: 'Lower', food: 'Veg' }] }), { today });
    const fields = bad.map((b) => b.field);
    expect(fields).toEqual(expect.arrayContaining(['to', 'mobile', 'date', 'pax0.name', 'pax0.age']));
  });
  it('enforces quota rules', () => {
    const four = Array.from({ length: 5 }, (_, i) => ({ name: 'Person ' + 'ABCDE'[i], age: 30, gender: 'Male' as const, berth: 'Lower' as const, food: 'Veg' as const }));
    expect(validateTicket(ticket({ quota: 'TATKAL', passengers: four }), { today }).some((i) => i.message.includes('Tatkal'))).toBe(true);
    expect(validateTicket(ticket({ quota: 'SENIOR CITIZEN' }), { today }).some((i) => i.message.includes('Senior'))).toBe(true);
    expect(validateTicket(ticket({ date: inDays(70) }), { today }).some((i) => i.field === 'date')).toBe(true);
  });
  it('launch validation requires train/account', () => {
    const v = validateTicket(ticket({ accountRef: '' }), { today, forLaunch: true });
    expect(v.map((x) => x.field)).toEqual(expect.arrayContaining(['train', 'accountRef']));
  });
});

describe('licence', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const priv = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  it('installs signed licence, consumes credits, rejects tampering', async () => {
    const db = await AppDatabase.open(null, key);
    const lm = new LicenseManager(db, pub);
    expect(lm.info().licenseStatus).toBe('MISSING');
    expect(() => lm.consume()).toThrow();
    const lic = signLicense({ accountId: 'ACC-1', plan: 'PRO', credits: 2, expiry: inDays(30), issuedAt: new Date().toISOString() }, priv);
    expect(() => lm.install({ ...lic, payload: { ...lic.payload, credits: 999 } })).toThrow(/signature/);
    lm.install(lic);
    expect(lm.info()).toMatchObject({ licenseStatus: 'VALID', credits: 2, subscription: 'ACTIVE' });
    lm.consume(); lm.consume();
    expect(() => lm.consume()).toThrow(/credits/);
    const expired = signLicense({ accountId: 'ACC-2', plan: 'PRO', credits: 5, expiry: inDays(-1), issuedAt: '' }, priv);
    expect(lm.install(expired).licenseStatus).toBe('EXPIRED');
  });
});

describe('payments', () => {
  it('verifies Razorpay signatures', () => {
    const sig = crypto.createHmac('sha256', 's3cret').update('order_1|pay_1').digest('hex');
    expect(verifyRazorpaySignature('order_1', 'pay_1', sig, 's3cret')).toBe(true);
    expect(verifyRazorpaySignature('order_1', 'pay_2', sig, 's3cret')).toBe(false);
  });
  it('redacts secrets in logs', () => {
    expect(redact('apiKey=abc123 password: "hunter2"')).not.toMatch(/abc123|hunter2/);
  });
});

// ---------------------------------------------------------------- workflow
async function setupRun(over: Partial<TicketConfig> = {}, opts: { random?: () => number; gatewayFail?: boolean } = {}) {
  const repo = new Repo(await AppDatabase.open(null, key));
  const provider = new SandboxRailwayProvider({ latencyMs: 0, random: opts.random ?? (() => 0.5) });
  repo.addAccount({ accountRef: 'sandbox_user1' });
  const trains = await provider.searchTrains('GKP', 'BDTS', inDays(3));
  // pick a train/class whose availability matches what the test needs
  let chosen = { train: trains[0], cls: trains[0].classes[0], status: '' };
  for (const tr of trains) for (const c of tr.classes) {
    const a = await provider.availability(tr.number, 'GKP', 'BDTS', inDays(3), c, over.quota ?? 'GENERAL');
    const want = (over as any).__want ?? 'AVAILABLE';
    if (a.status.startsWith(want)) { chosen = { train: tr, cls: c, status: a.status }; break; }
  }
  const t = ticket({ train: `${chosen.train.number} - ${chosen.train.name}`, cls: chosen.cls, ...over });
  delete (t as any).__want;
  const id = repo.saveTicket(t);
  const gw = new SandboxGateway({ failNext: opts.gatewayFail });
  const rm = new RunManager({ repo, license: new LicenseManager(repo.d), provider: () => provider, gateway: () => gw });
  const updates: RunState[] = [];
  rm.on('update', (s) => updates.push(s));
  const waitFor = (pred: (s: RunState) => boolean, ms = 3000) => new Promise<RunState>((res, rej) => {
    const t0 = Date.now();
    const tick = () => { const s = rm.list()[0]; if (s && pred(s)) return res(s); if (Date.now() - t0 > ms) return rej(new Error('timeout: ' + JSON.stringify(s?.log.slice(-3)))); setTimeout(tick, 5); };
    tick();
  });
  return { repo, provider, rm, id, waitFor, updates, status: chosen.status };
}

describe('launch workflow (sandbox)', () => {
  it('runs end-to-end with human verification and explicit payment approval', async () => {
    const { repo, provider, rm, id, waitFor } = await setupRun();
    const st = rm.start(id);
    let s = await waitFor((x) => x.status === 'waiting_captcha');
    expect(s.captchaImage).toMatch(/^data:image\/svg\+xml/);
    rm.submitCaptcha(st.runId, 'WRONG');
    s = await waitFor((x) => x.status === 'waiting_captcha' && x.log.some((l) => l.msg.includes('incorrect')));
    const reqId = s.log.map((l) => l.msg.match(/(SBXREQ-\w+)/)?.[1]).find(Boolean)!;
    rm.submitCaptcha(st.runId, provider._sandboxChallengeAnswer(reqId)!);
    s = await waitFor((x) => x.status === 'waiting_payment');
    expect(s.fareSummary!.total).toBeGreaterThan(0);
    expect(s.paymentStatus).toBe('NOT STARTED');
    rm.decidePayment(st.runId, true, 'SANDBOX');
    s = await waitFor((x) => x.status === 'completed');
    expect(s.pnr).toMatch(/^SBX\d{7}$/);
    expect(s.bookingStatus).toBe('CONFIRMED');
    expect(s.paymentStatus).toBe('PAID');
    const hist = repo.listBookings();
    expect(hist).toHaveLength(1);
    expect(hist[0]).toMatchObject({ pnr: s.pnr, bookingStatus: 'CONFIRMED', environment: 'SANDBOX' });
    expect(repo.listPayments()[0]).toMatchObject({ status: 'CAPTURED', refundStatus: 'NONE' });
    expect(repo.getTicket(id)!.status).toBe('BOOKED');
  });

  it('declining payment charges nothing and books nothing', async () => {
    const { repo, provider, rm, id, waitFor } = await setupRun();
    const st = rm.start(id);
    const s = await waitFor((x) => x.status === 'waiting_captcha');
    const reqId = s.log.map((l) => l.msg.match(/(SBXREQ-\w+)/)?.[1]).find(Boolean)!;
    rm.submitCaptcha(st.runId, provider._sandboxChallengeAnswer(reqId)!);
    await waitFor((x) => x.status === 'waiting_payment');
    rm.decidePayment(st.runId, false);
    const f = await waitFor((x) => x.status === 'cancelled');
    expect(f.pnr).toBeFalsy();
    expect(f.paymentStatus).toBe('DECLINED BY USER');
    expect(repo.listBookings()).toHaveLength(0);
    expect(repo.listPayments()).toHaveLength(0);
  });

  it('provider failure after payment => FAILED booking, automatic refund, no PNR', async () => {
    const { repo, provider, rm, id, waitFor } = await setupRun({}, { random: () => 0.01 }); // < 0.05 → simulated failure
    const st = rm.start(id);
    const s = await waitFor((x) => x.status === 'waiting_captcha');
    const reqId = s.log.map((l) => l.msg.match(/(SBXREQ-\w+)/)?.[1]).find(Boolean)!;
    rm.submitCaptcha(st.runId, provider._sandboxChallengeAnswer(reqId)!);
    await waitFor((x) => x.status === 'waiting_payment');
    rm.decidePayment(st.runId, true, 'SANDBOX');
    const f = await waitFor((x) => x.status === 'failed');
    expect(f.pnr).toBeNull();
    expect(f.bookingStatus).toBe('FAILED');
    expect(f.paymentStatus).toBe('REFUNDED');
    expect(repo.listBookings()[0]).toMatchObject({ bookingStatus: 'FAILED', pnr: null, paymentStatus: 'REFUNDED' });
    expect(repo.listPayments()[0].refundStatus).toBe('REFUNDED');
  });

  it('gateway decline lets the user retry, then succeeds', async () => {
    const { provider, rm, id, waitFor } = await setupRun({}, { gatewayFail: true });
    const st = rm.start(id);
    const s = await waitFor((x) => x.status === 'waiting_captcha');
    const reqId = s.log.map((l) => l.msg.match(/(SBXREQ-\w+)/)?.[1]).find(Boolean)!;
    rm.submitCaptcha(st.runId, provider._sandboxChallengeAnswer(reqId)!);
    await waitFor((x) => x.status === 'waiting_payment');
    rm.decidePayment(st.runId, true, 'SANDBOX');
    await waitFor((x) => x.status === 'waiting_payment' && x.paymentStatus === 'FAILED');
    rm.decidePayment(st.runId, true, 'SANDBOX');
    const f = await waitFor((x) => x.status === 'completed');
    expect(f.pnr).toMatch(/^SBX/);
  });

  it('stops before payment when confirm-only is on and berths are not available', async () => {
    const { rm, id, waitFor, repo } = await setupRun({ confirmOnly: true, __want: 'GNWL' } as any);
    rm.start(id);
    const f = await waitFor((x) => x.status === 'failed');
    expect(f.error).toMatch(/confirmed berths/);
    expect(f.paymentStatus).toBe('NOT CHARGED');
    expect(repo.listPayments()).toHaveLength(0);
  });

  it('stops when fare exceeds max permitted fare', async () => {
    const { provider, rm, id, waitFor } = await setupRun({ maxFare: 1 });
    const st = rm.start(id);
    const s = await waitFor((x) => x.status === 'waiting_captcha');
    const reqId = s.log.map((l) => l.msg.match(/(SBXREQ-\w+)/)?.[1]).find(Boolean)!;
    rm.submitCaptcha(st.runId, provider._sandboxChallengeAnswer(reqId)!);
    const f = await waitFor((x) => x.status === 'failed');
    expect(f.error).toMatch(/maximum permitted fare/);
    void st;
  });

  it('rejects an unauthorized/unknown account and an invalid train', async () => {
    const a = await setupRun({ accountRef: 'not_configured' });
    a.rm.start(a.id);
    expect((await a.waitFor((x) => x.status === 'failed')).error).toMatch(/not configured/);
    const b = await setupRun({ train: '99999 - FAKE' });
    b.rm.start(b.id);
    expect((await b.waitFor((x) => x.status === 'failed')).error).toMatch(/does not run/);
  });

  it('cancel during verification', async () => {
    const { rm, id, waitFor } = await setupRun();
    const st = rm.start(id);
    await waitFor((x) => x.status === 'waiting_captcha');
    rm.cancel(st.runId);
    const f = await waitFor((x) => x.status === 'cancelled');
    expect(f.paymentStatus).toBe('NOT CHARGED');
  });

  it('non-sandbox runs require a valid licence (credit consumed)', async () => {
    const repo = new Repo(await AppDatabase.open(null, key));
    repo.addAccount({ accountRef: 'sandbox_user1' });
    const provider = new SandboxRailwayProvider({ latencyMs: 0 });
    const live = Object.assign(Object.create(provider), { environment: 'AUTHORIZED_API' });
    const trains = await provider.searchTrains('GKP', 'BDTS', inDays(3));
    const id = repo.saveTicket(ticket({ train: trains[0].number, cls: trains[0].classes[0], providerEnv: 'AUTHORIZED_API' }));
    const rm = new RunManager({ repo, license: new LicenseManager(repo.d), provider: () => live, gateway: () => new SandboxGateway() });
    rm.start(id);
    for (let i = 0; i < 200 && rm.list()[0].status === 'running'; i++) await new Promise((r) => setTimeout(r, 5));
    const s = rm.list()[0];
    expect(s.status).toBe('failed');
    expect(s.error).toMatch(/licence missing/i);
  });
});

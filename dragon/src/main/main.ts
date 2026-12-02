import { app, BrowserWindow, dialog, ipcMain, Notification, safeStorage, session, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { autoUpdater } from 'electron-updater';
import { AppDatabase } from './db';
import { Repo } from './repo';
import { LicenseManager } from './license';
import { RunManager, STEPS } from './workflow';
import { AuthorizedApiProvider, RailwayProvider, SandboxRailwayProvider } from './providers/railway';
import { CheckoutOpener, PaymentGateway, RazorpayGateway, SandboxGateway } from './providers/payment';
import { initLogger, log, readRecentLogs } from './logger';
import { AppAlert, AppInfo, AppSettings, RunState, TicketConfig } from '../shared/types';
import { dueReminders } from '../shared/bookingWindow';
import { validateTicket } from '../shared/validation';
import { renderTicketHtml } from './ticket';

const isDev = !!process.env.VITE_DEV_SERVER_URL;
if (process.env.DRAGON_DATA_DIR) app.setPath('userData', path.resolve(process.env.DRAGON_DATA_DIR));
app.setAppUserModelId('com.dragon.pro');

const DATA = () => app.getPath('userData');
const LOGS = () => path.join(DATA(), 'logs');
const BACKUPS = () => path.join(DATA(), 'backups');
const DB_FILE = () => path.join(DATA(), 'dragon.db.enc');

let win: BrowserWindow | null = null;
let db: AppDatabase;
let repo: Repo;
let license: LicenseManager;
let runs: RunManager;
let encryptionLabel = '';
let currentUser: string | null = null;
let backupTimer: NodeJS.Timeout | null = null;
let reminderTimer: NodeJS.Timeout | null = null;
const remindersSent = new Set<string>();
const lastRunStatus = new Map<string, string>();
const sandboxProvider = new SandboxRailwayProvider();

// ------------------------------------------------------------------ key management
function loadKey(): Buffer {
  const keyFile = path.join(DATA(), 'dragon.key');
  const osProtected = safeStorage.isEncryptionAvailable() && !process.env.DRAGON_PLAIN_KEY;
  if (fs.existsSync(keyFile)) {
    const raw = fs.readFileSync(keyFile);
    if (raw.subarray(0, 4).toString() === 'OSK1') { encryptionLabel = 'AES-256-GCM · key protected by Windows DPAPI'; return Buffer.from(safeStorage.decryptString(raw.subarray(4)), 'hex'); }
    encryptionLabel = 'AES-256-GCM · local key file'; return Buffer.from(raw.subarray(4).toString(), 'hex');
  }
  fs.mkdirSync(DATA(), { recursive: true });
  const key = crypto.randomBytes(32);
  if (osProtected) { fs.writeFileSync(keyFile, Buffer.concat([Buffer.from('OSK1'), safeStorage.encryptString(key.toString('hex'))])); encryptionLabel = 'AES-256-GCM · key protected by Windows DPAPI'; }
  else { fs.writeFileSync(keyFile, Buffer.concat([Buffer.from('RAW1'), Buffer.from(key.toString('hex'))]), { mode: 0o600 }); encryptionLabel = 'AES-256-GCM · local key file'; }
  return key;
}

// ------------------------------------------------------------------ providers
function railwayProvider(env: string): RailwayProvider {
  if (env === 'SANDBOX') return sandboxProvider;
  const s = repo.getSettings();
  return new AuthorizedApiProvider({ baseUrl: s.authorizedApi.baseUrl, apiKey: repo.getSecret('secret.authorizedApiKey') });
}

const openRazorpayCheckout: CheckoutOpener = ({ keyId, order, description, mobile, method }) => new Promise((resolve) => {
  const w = new BrowserWindow({ width: 480, height: 680, parent: win ?? undefined, modal: true, title: 'Dragon PRO – Secure payment',
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } });
  let done = false;
  const pref = method.replace('RAZORPAY_', '').toLowerCase();
  const html = `<!doctype html><html><body style="background:#0b1428;color:#cfe3ff;font-family:Segoe UI;display:grid;place-items:center;height:100vh">
  <div>Opening secure Razorpay checkout…</div>
  <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
  <script>
    const rz = new Razorpay({ key: ${JSON.stringify(keyId)}, amount: ${Math.round(order.amount * 100)}, currency: 'INR', name: 'Dragon PRO',
      description: ${JSON.stringify(description)}, order_id: ${JSON.stringify(order.orderId)}, prefill: { contact: ${JSON.stringify(mobile)}, method: ${JSON.stringify(pref === 'card' ? 'card' : pref)} },
      handler: (r) => { location.href = 'dragon-checkout://done?r=' + encodeURIComponent(JSON.stringify(r)); },
      modal: { ondismiss: () => { location.href = 'dragon-checkout://cancel'; } } });
    rz.open();
  </script></body></html>`;
  const finish = (url: string) => {
    if (done) return; done = true;
    try { resolve(url.startsWith('dragon-checkout://done') ? JSON.parse(decodeURIComponent(new URL(url).searchParams.get('r') ?? 'null')) : null); }
    catch { resolve(null); }
    w.close();
  };
  w.webContents.on('will-navigate', (e, url) => { if (url.startsWith('dragon-checkout://')) { e.preventDefault(); finish(url); } });
  w.on('closed', () => { if (!done) { done = true; resolve(null); } });
  void w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
});

function paymentGateway(name: string): PaymentGateway {
  if (name === 'SANDBOX') return new SandboxGateway();
  if (name.startsWith('RAZORPAY')) {
    const s = repo.getSettings();
    return new RazorpayGateway({ keyId: s.razorpay.keyId, keySecret: repo.getSecret('secret.razorpaySecret'), openCheckout: openRazorpayCheckout });
  }
  throw new Error(`Payment gateway ${name} is not integrated`);
}

// ------------------------------------------------------------------ network (approved configuration only)
async function applyNetwork(s: AppSettings) {
  const ses = session.defaultSession;
  if (s.network.mode === 'DIRECT') await ses.setProxy({ mode: 'direct' });
  else if (s.network.mode === 'CORPORATE_PROXY') await ses.setProxy({ proxyRules: s.network.proxyUrl });
  else await ses.setProxy({ mode: 'system' });
}

// ------------------------------------------------------------------ backup
function scheduleBackups() {
  if (backupTimer) clearInterval(backupTimer);
  const s = repo.getSettings();
  const run = () => { try { const f = db.backup(BACKUPS(), s.backupsToKeep); log('info', 'Automatic backup ' + path.basename(f)); } catch (e: any) { log('error', 'Backup failed: ' + e.message); } };
  run();
  backupTimer = setInterval(run, Math.max(1, s.autoBackupHours) * 3600_000);
}

// ------------------------------------------------------------------ updater
// The update address is baked in at build time (resources/app-update.yml, from DRAGON_UPDATE_URL).
const updatesConfigured = () => app.isPackaged && fs.existsSync(path.join(process.resourcesPath, 'app-update.yml'));
const NOT_CONFIGURED = 'Automatic updates are not configured for this build. Install new versions manually.';

function setupUpdater() {
  autoUpdater.autoDownload = false;
  autoUpdater.logger = { info: (m: any) => log('info', '[update] ' + m), warn: (m: any) => log('warn', '[update] ' + m), error: (m: any) => log('error', '[update] ' + m), debug: () => {} } as any;
  const send = (status: string, extra: Record<string, unknown> = {}) => win?.webContents.send('update:status', { status, ...extra });
  autoUpdater.on('checking-for-update', () => send('checking'));
  autoUpdater.on('update-available', (i) => send('available', { version: i.version }));
  autoUpdater.on('update-not-available', () => send('latest'));
  autoUpdater.on('download-progress', (p) => send('downloading', { percent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => send('downloaded', { version: i.version }));
  autoUpdater.on('error', (e) => send('error', { message: e.message }));
}

// ------------------------------------------------------------------ alerts & reminders
// Alerts only inform the user. They never launch a ticket or act on a run.
function raiseAlert(a: Omit<AppAlert, 'sound'>, force = false) {
  const s = repo.getSettings().alerts;
  const full: AppAlert = { ...a, sound: s.sound || force };
  log('info', `[alert] ${a.title}`);
  if ((s.desktop || force) && Notification.isSupported()) {
    const n = new Notification({ title: a.title, body: a.body, icon: path.join(__dirname, '../../build/icon.png'), silent: true });
    n.on('click', () => { if (!win) return; if (win.isMinimized()) win.restore(); win.show(); win.focus(); win.webContents.send('app:alert', { ...full, sound: false, open: true }); });
    n.show();
  }
  if ((s.flash || force) && win && !win.isFocused()) win.flashFrame(true);
  win?.webContents.send('app:alert', full);
}

function checkReminders() {
  const s = repo.getSettings().alerts;
  if (!s.bookingReminders) return;
  for (const r of dueReminders(repo.listTickets(), new Date(), s.leadMinutes, remindersSent)) {
    remindersSent.add(r.key);
    raiseAlert({ kind: r.kind === 'open' ? 'reminder-open' : 'reminder-before', title: r.title, body: r.body, ticketId: r.ticketId });
  }
}

const WAITING: Record<string, string> = {
  waiting_captcha: 'type the verification code',
  waiting_payment: 'approve the payment',
  waiting_review: 'review availability and continue',
};
function onRunUpdate(st: RunState) {
  const prev = lastRunStatus.get(st.runId);
  lastRunStatus.set(st.runId, st.status);
  if (st.status === prev || !repo.getSettings().alerts.runAlerts) return;
  if (WAITING[st.status]) raiseAlert({ kind: 'run', runId: st.runId, title: `${st.ticketName}: action needed`, body: `Dragon PRO is waiting for you to ${WAITING[st.status]}.` });
  else if (st.status === 'completed') raiseAlert({ kind: 'run', runId: st.runId, title: `${st.ticketName}: ${st.bookingStatus}`, body: `${st.environment === 'SANDBOX' ? 'Sandbox test ' : ''}PNR ${st.pnr ?? '—'}` });
  else if (st.status === 'failed') raiseAlert({ kind: 'run', runId: st.runId, title: `${st.ticketName}: run failed`, body: (st.error ?? '').slice(0, 180) });
}

// ------------------------------------------------------------------ PDF ticket
async function saveTicketPdf(bookingId: string) {
  const b = repo.listBookings().find((x) => x.bookingId === bookingId);
  if (!b) throw new Error('Booking not found');
  if (!b.pnr) throw new Error('No ticket – this booking has no PNR');
  const res = await dialog.showSaveDialog(win!, { defaultPath: `ticket-${b.pnr}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (res.canceled || !res.filePath) return null;
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
  await w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(renderTicketHtml(b, app.getVersion())));
  const pdf = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true });
  w.close();
  fs.writeFileSync(res.filePath, pdf);
  return res.filePath;
}

function csv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n');
}

// ------------------------------------------------------------------ IPC API
type Handler = (...args: any[]) => any;
const PUBLIC = new Set(['auth.status', 'auth.setup', 'auth.login', 'app.info', 'log.renderer', 'win.minimize', 'win.maximize', 'win.close']);

const api: Record<string, Handler> = {
  // auth
  'auth.status': () => ({ hasUser: repo.hasUser(), user: currentUser }),
  'auth.setup': (u: string, p: string) => { repo.createUser(u, p); currentUser = u; log('info', 'Administrator created: ' + u); return true; },
  'auth.login': (u: string, p: string) => { const ok = repo.verifyUser(u, p); log(ok ? 'info' : 'warn', `Login ${ok ? 'ok' : 'failed'} for ${u}`); if (ok) currentUser = u; return ok; },
  'auth.logout': () => { currentUser = null; return true; },
  'auth.changePassword': (o: string, n: string) => { repo.changePassword(currentUser!, o, n); return true; },

  // app
  'app.info': (): AppInfo => ({ name: 'Dragon PRO', version: app.getVersion(), dataDir: DATA(), logDir: LOGS(), backupDir: BACKUPS(), encryption: encryptionLabel }),
  'app.openFolder': (which: 'data' | 'logs' | 'backups') => shell.openPath(which === 'logs' ? LOGS() : which === 'backups' ? BACKUPS() : DATA()),
  'app.logs': () => readRecentLogs(),
  'app.quit': () => app.quit(),
  'log.renderer': (level: string, msg: string) => log(level, '[renderer] ' + msg),
  'win.minimize': () => win?.minimize(),
  'win.maximize': () => (win?.isMaximized() ? win.unmaximize() : win?.maximize()),
  'win.close': () => win?.close(),

  // tickets
  'tickets.list': () => repo.listTickets(),
  'tickets.get': (id: number) => repo.getTicket(id),
  'tickets.save': (t: TicketConfig) => {
    const issues = validateTicket(t);
    if (issues.length) return { ok: false, issues };
    return { ok: true, id: repo.saveTicket(t) };
  },
  'tickets.validateLaunch': (t: TicketConfig) => validateTicket(t, { forLaunch: true }),
  'tickets.duplicate': (id: number) => repo.duplicateTicket(id),
  'tickets.delete': (id: number) => repo.deleteTicket(id),
  'tickets.deleteAll': () => repo.deleteAllTickets(),
  'drafts.save': (v: unknown) => repo.saveDraft('newTicket', v),
  'drafts.get': () => repo.getDraft('newTicket') ?? null,
  'passengers.list': () => repo.listPassengers(),
  'passengers.delete': (id: number) => repo.deletePassenger(id),

  // railway data (via provider, cached)
  'rail.searchTrains': async (env: string, from: string, to: string, date: string) => {
    const key = `trains:${env}:${from}:${to}:${date}`;
    const c = repo.cacheGet(key); if (c) return c;
    const r = await railwayProvider(env).searchTrains(from, to, date);
    repo.cacheSet(key, r, 10 * 60_000); return r;
  },
  'rail.availability': (env: string, train: string, from: string, to: string, date: string, cls: string, quota: string) =>
    railwayProvider(env).availability(train, from, to, date, cls, quota),
  'rail.health': (env: string) => railwayProvider(env).health(),

  // runs
  'runs.start': (ticketId: number) => runs.start(ticketId),
  'runs.list': () => runs.list(),
  'runs.history': () => repo.listRuns(),
  'runs.captcha': (id: string, answer: string) => runs.submitCaptcha(id, answer),
  'runs.payment': (id: string, approve: boolean, gateway?: string) => runs.decidePayment(id, approve, gateway),
  'runs.review': (id: string, ok: boolean) => runs.continueReview(id, ok),
  'runs.cancel': (id: string) => runs.cancel(id),
  'runs.steps': () => STEPS,

  // accounts
  'accounts.list': () => repo.listAccounts(),
  'accounts.add': (a: { accountRef: string; displayName?: string; environment?: string }) => repo.addAccount(a),
  'accounts.update': (id: number, patch: any) => repo.updateAccount(id, patch),
  'accounts.delete': (id: number) => repo.deleteAccount(id),
  'accounts.check': async (id: number) => {
    const a = repo.listAccounts().find((x) => x.id === id); if (!a) throw new Error('Account not found');
    try {
      const p = railwayProvider(a.environment);
      const h = await p.health();
      const c = await p.checkAccount(a.accountRef);
      const patch = { health: `${h.ok ? 'Healthy' : 'Unhealthy'} · ${h.latencyMs} ms · ${c.health}`, lastCheck: new Date().toISOString(), authorization: a.authorization === 'AUTHORIZED' ? c.authorization : a.authorization };
      repo.updateAccount(id, patch); return { ...a, ...patch };
    } catch (e: any) { repo.updateAccount(id, { health: 'Error: ' + e.message, lastCheck: new Date().toISOString() }); throw e; }
  },
  'accounts.authorize': async (id: number) => {
    const a = repo.listAccounts().find((x) => x.id === id); if (!a) throw new Error('Account not found');
    if (a.environment === 'SANDBOX') { repo.updateAccount(id, { authorization: 'AUTHORIZED', lastCheck: new Date().toISOString() }); return 'AUTHORIZED'; }
    // Manual login on the authorized provider's own page. Dragon never sees the password/OTP.
    const s = repo.getSettings();
    if (!s.authorizedApi.baseUrl) throw new Error('Configure the authorized API base URL first (Settings → Application preferences)');
    const result = await new Promise<string>((resolve) => {
      const w = new BrowserWindow({ width: 520, height: 720, parent: win ?? undefined, modal: true, title: 'Provider login', webPreferences: { sandbox: true, partition: 'provider-login' } });
      let settled = false;
      const check = (e: Electron.Event, url: string) => {
        if (!url.startsWith('dragon-auth://')) return;
        e.preventDefault(); settled = true;
        resolve(new URL(url).searchParams.get('status') === 'ok' ? 'AUTHORIZED' : 'NOT_AUTHORIZED'); w.close();
      };
      w.webContents.on('will-redirect', check); w.webContents.on('will-navigate', check);
      w.on('closed', () => { if (!settled) resolve('NOT_AUTHORIZED'); void session.fromPartition('provider-login').clearStorageData(); });
      void w.loadURL(`${s.authorizedApi.baseUrl.replace(/\/$/, '')}/v1/accounts/${encodeURIComponent(a.accountRef)}/authorize?redirect_uri=${encodeURIComponent('dragon-auth://done')}`);
    });
    repo.updateAccount(id, { authorization: result as any, lastCheck: new Date().toISOString() });
    return result;
  },

  // payments
  'paymethods.list': () => repo.listPaymentMethods(),
  'paymethods.save': (m: any) => repo.savePaymentMethod(m),
  'paymethods.delete': (id: number) => repo.deletePaymentMethod(id),
  'paymethods.deleteAll': () => repo.deleteAllPaymentMethods(),
  'payments.list': () => repo.listPayments(),

  // history
  'history.list': (f: any) => repo.listBookings(f ?? {}),
  'history.clear': () => repo.clearHistory(),
  'history.ticketPdf': (bookingId: string) => saveTicketPdf(bookingId),
  'history.export': async (f: any) => {
    const rows = repo.listBookings(f ?? {}).map(({ ticketJson, id, ...r }) => r);
    const res = await dialog.showSaveDialog(win!, { defaultPath: `dragon-history-${new Date().toISOString().slice(0, 10)}.csv`, filters: [{ name: 'CSV', extensions: ['csv'] }] });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, '﻿' + csv(rows)); return res.filePath;
  },

  // licence / tokens
  'license.info': () => license.info(),
  'license.import': async () => {
    const r = await dialog.showOpenDialog(win!, { filters: [{ name: 'Dragon licence', extensions: ['lic', 'json'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    return license.install(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')));
  },
  'license.export': async () => {
    const lic = license.exportFile(); if (!lic) throw new Error('No licence installed');
    const r = await dialog.showSaveDialog(win!, { defaultPath: `dragon-${lic.payload.accountId}.lic` });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, JSON.stringify(lic, null, 2)); return r.filePath;
  },
  'license.remove': () => license.remove(),

  // settings
  'settings.get': () => repo.getSettings(),
  'settings.save': async (s: AppSettings, secrets?: { apiKey?: string; razorpaySecret?: string }) => {
    repo.saveSettings(s);
    if (secrets?.apiKey !== undefined) repo.setSecret('secret.authorizedApiKey', secrets.apiKey);
    if (secrets?.razorpaySecret !== undefined) repo.setSecret('secret.razorpaySecret', secrets.razorpaySecret);
    await applyNetwork(s); scheduleBackups(); return repo.getSettings();
  },

  // data management
  'data.export': async () => {
    const r = await dialog.showSaveDialog(win!, { defaultPath: `dragon-export-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
    if (r.canceled || !r.filePath) return null;
    fs.writeFileSync(r.filePath, JSON.stringify(repo.exportData(), null, 2)); return r.filePath;
  },
  'data.import': async () => {
    const r = await dialog.showOpenDialog(win!, { filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
    if (r.canceled || !r.filePaths[0]) return null;
    db.backup(BACKUPS(), repo.getSettings().backupsToKeep);
    return repo.importData(JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')));
  },
  'data.clearCache': async () => { const n = repo.clearCache(); await session.defaultSession.clearCache(); return n; },
  'data.clearForms': () => repo.clearDrafts(),
  'data.clearRuns': () => repo.clearCompletedRuns(),
  'data.backupNow': () => path.basename(db.backup(BACKUPS(), repo.getSettings().backupsToKeep)),
  'data.backups': () => AppDatabase.listBackups(BACKUPS()),

  // updates
  'update.check': async () => {
    if (!app.isPackaged) return { status: 'dev', message: 'Updates are only available in the installed app' };
    if (!updatesConfigured()) return { status: 'dev', message: NOT_CONFIGURED };
    const r = await autoUpdater.checkForUpdates(); return { status: 'ok', version: r?.updateInfo.version };
  },
  'update.download': () => autoUpdater.downloadUpdate(),
  'update.install': () => autoUpdater.quitAndInstall(),

  // alerts
  'alerts.test': () => { raiseAlert({ kind: 'test', title: 'Dragon PRO test alert', body: 'Reminders and run alerts will look and sound like this.' }, true); return true; },
};

// e2e-only hook (sandbox): lets the automated UI test read the sandbox challenge. Never enabled in normal runs.
if (process.env.DRAGON_E2E === '1') {
  api['test.sandboxChallenge'] = (requestId: string) => sandboxProvider._sandboxChallengeAnswer(requestId);
}

function registerIpc() {
  ipcMain.handle('api', async (e, method: string, ...args: any[]) => {
    if (e.senderFrame?.url && !e.senderFrame.url.startsWith(isDev ? process.env.VITE_DEV_SERVER_URL! : 'file://')) throw new Error('Forbidden origin');
    const h = api[method];
    if (!h) throw new Error('Unknown method ' + method);
    if (!PUBLIC.has(method) && !currentUser) throw new Error('Locked – please log in');
    try { return await h(...args); }
    catch (err: any) { log('error', `${method}: ${err.message}`); throw new Error(err.message); }
  });
}

// ------------------------------------------------------------------ window
function createWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 1080, minHeight: 700,
    backgroundColor: '#0a1a3d', title: 'Dragon PRO', show: false,
    icon: path.join(__dirname, '../../build/icon.png'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#0b1630', symbolColor: '#cfe3ff', height: 34 },
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false },
  });
  win.once('ready-to-show', () => win?.show());
  win.on('focus', () => win?.flashFrame(false));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(isDev ? process.env.VITE_DEV_SERVER_URL! : 'file://')) e.preventDefault(); });
  win.webContents.on('render-process-gone', (_e, d) => log('error', 'Renderer gone: ' + d.reason));
  if (isDev) void win.loadURL(process.env.VITE_DEV_SERVER_URL!);
  else void win.loadFile(path.join(__dirname, '../renderer/index.html'));
}

process.on('uncaughtException', (e) => log('error', 'uncaughtException: ' + (e.stack ?? e.message)));
process.on('unhandledRejection', (e: any) => log('error', 'unhandledRejection: ' + (e?.stack ?? e)));

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(async () => {
    initLogger(LOGS());
    log('info', `Dragon PRO ${app.getVersion()} starting · data ${DATA()}`);
    try {
      db = await AppDatabase.open(DB_FILE(), loadKey());
    } catch (e: any) {
      log('error', 'Database open failed: ' + e.message);
      dialog.showErrorBox('Dragon PRO', `Could not open the encrypted database:\n${e.message}\n\nRestore a backup from ${BACKUPS()}`);
      app.quit(); return;
    }
    repo = new Repo(db);
    license = new LicenseManager(db);
    runs = new RunManager({ repo, license, provider: railwayProvider, gateway: paymentGateway, log });
    runs.on('update', (s: RunState) => { win?.webContents.send('runs:update', s); onRunUpdate(s); });
    if (process.env.DRAGON_E2E_USER) { // e2e test hook: pre-provision admin
      if (!repo.hasUser()) repo.createUser(process.env.DRAGON_E2E_USER, process.env.DRAGON_E2E_PASS ?? 'password123');
    }
    session.defaultSession.webRequest.onHeadersReceived((d, cb) => {
      const isApp = d.url.startsWith('file://') || (isDev && d.url.startsWith(process.env.VITE_DEV_SERVER_URL!));
      if (!isApp) return cb({ responseHeaders: d.responseHeaders });
      cb({ responseHeaders: { ...d.responseHeaders, 'Content-Security-Policy': [isDev ? "default-src 'self' 'unsafe-inline' 'unsafe-eval' ws: data:" : "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:"] } });
    });
    await applyNetwork(repo.getSettings());
    registerIpc();
    scheduleBackups();
    reminderTimer = setInterval(() => { try { checkReminders(); } catch (e: any) { log('error', 'Reminders: ' + e.message); } }, 10_000);
    setupUpdater();
    createWindow();
    if (updatesConfigured() && repo.getSettings().autoCheckUpdates) setTimeout(() => autoUpdater.checkForUpdates().catch((e) => log('warn', 'Update check: ' + e.message)), 8000);
  });
  app.on('window-all-closed', () => { try { db?.close(); } catch { /* ignore */ } app.quit(); });
}

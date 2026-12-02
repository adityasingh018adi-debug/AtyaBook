// Data access layer on top of AppDatabase.
import crypto from 'crypto';
import { AppDatabase } from './db';
import {
  AppSettings, BookingRecord, PaymentMethod, PaymentRecord, ProviderAccount, TicketConfig,
} from '../shared/types';
import { normalizeStation, trainNumber } from '../shared/validation';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'navy',
  autoBackupHours: 6,
  backupsToKeep: 10,
  network: { mode: 'SYSTEM', proxyUrl: '' },
  authorizedApi: { baseUrl: '', apiKeySet: false },
  razorpay: { keyId: '', secretSet: false },
  updateChannel: 'stable',
  autoCheckUpdates: true,
  confirmBeforeLaunch: true,
  alerts: { bookingReminders: true, leadMinutes: 2, runAlerts: true, sound: true, desktop: true, flash: true },
};

// Fields that never leave the main process.
const SECRET_KEYS = ['secret.authorizedApiKey', 'secret.razorpaySecret'] as const;
export type SecretKey = typeof SECRET_KEYS[number];

export class Repo {
  constructor(public d: AppDatabase) {}

  // ---------- users / login ----------
  hasUser(): boolean { return !!this.d.get('SELECT id FROM users LIMIT 1'); }

  createUser(username: string, password: string) {
    if (!/^[\w.]{3,32}$/.test(username)) throw new Error('Username: 3-32 letters, digits, _ or .');
    if (password.length < 8) throw new Error('Password must be at least 8 characters');
    if (this.hasUser()) throw new Error('An administrator account already exists');
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(password, salt, 64).toString('hex');
    this.d.run('INSERT INTO users(username, pass_hash, salt) VALUES (?, ?, ?)', [username, hash, salt]);
  }

  verifyUser(username: string, password: string): boolean {
    const u = this.d.get<{ pass_hash: string; salt: string }>('SELECT pass_hash, salt FROM users WHERE username = ?', [username]);
    if (!u) return false;
    const hash = crypto.scryptSync(password, u.salt, 64);
    const ok = crypto.timingSafeEqual(hash, Buffer.from(u.pass_hash, 'hex'));
    if (ok) this.d.run("UPDATE users SET last_login = datetime('now') WHERE username = ?", [username]);
    return ok;
  }

  changePassword(username: string, oldPw: string, newPw: string) {
    if (!this.verifyUser(username, oldPw)) throw new Error('Current password is incorrect');
    if (newPw.length < 8) throw new Error('Password must be at least 8 characters');
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync(newPw, salt, 64).toString('hex');
    this.d.run('UPDATE users SET pass_hash = ?, salt = ? WHERE username = ?', [hash, salt, username]);
  }

  // ---------- tickets ----------
  listTickets(): TicketConfig[] {
    return this.d.all<{ id: number; config_json: string; status: string; created_at: string; updated_at: string }>(
      'SELECT id, config_json, status, created_at, updated_at FROM tickets ORDER BY updated_at DESC, id DESC',
    ).map((r) => ({ ...(JSON.parse(r.config_json) as TicketConfig), id: r.id, status: r.status, createdAt: r.created_at, updatedAt: r.updated_at }));
  }

  getTicket(id: number): TicketConfig | undefined {
    return this.listTickets().find((t) => t.id === id);
  }

  saveTicket(t: TicketConfig): number {
    const clean: TicketConfig = { ...t, from: normalizeStation(t.from), to: normalizeStation(t.to) };
    delete clean.id; delete clean.status; delete clean.createdAt; delete clean.updatedAt;
    const json = JSON.stringify(clean);
    const params = [clean.ticketName.trim(), clean.from, clean.to, clean.date, clean.train, clean.cls, clean.quota, json];
    let id: number;
    if (t.id) {
      this.d.run(`UPDATE tickets SET ticket_name=?, from_stn=?, to_stn=?, journey_date=?, train=?, cls=?, quota=?, config_json=?, updated_at=datetime('now') WHERE id=?`, [...params, t.id]);
      id = t.id;
    } else {
      id = this.d.run('INSERT INTO tickets(ticket_name, from_stn, to_stn, journey_date, train, cls, quota, config_json) VALUES (?,?,?,?,?,?,?,?)', params).lastId;
    }
    this.rememberPassengers(clean);
    return id;
  }

  duplicateTicket(id: number): number {
    const t = this.getTicket(id);
    if (!t) throw new Error('Ticket not found');
    const copy = { ...t, id: undefined, ticketName: (t.ticketName + '_copy').slice(0, 40) };
    return this.saveTicket(copy);
  }

  deleteTicket(id: number) { this.d.run('DELETE FROM tickets WHERE id = ?', [id]); }
  deleteAllTickets() { this.d.run('DELETE FROM tickets'); }
  setTicketStatus(id: number, status: string) { this.d.run('UPDATE tickets SET status = ? WHERE id = ?', [status, id]); }

  // ---------- passenger master list ----------
  rememberPassengers(t: TicketConfig) {
    for (const p of t.passengers) {
      if (!p.name?.trim() || p.age === '') continue;
      this.d.run(
        `INSERT INTO passengers_master(name, age, gender, berth, food, used_count) VALUES (?,?,?,?,?,1)
         ON CONFLICT(name, age, gender) DO UPDATE SET berth=excluded.berth, food=excluded.food, used_count=used_count+1`,
        [p.name.trim(), Number(p.age), p.gender, p.berth, p.food],
      );
    }
  }
  listPassengers() { return this.d.all('SELECT * FROM passengers_master ORDER BY used_count DESC, name LIMIT 200'); }
  deletePassenger(id: number) { this.d.run('DELETE FROM passengers_master WHERE id = ?', [id]); }

  // ---------- provider accounts (no passwords stored) ----------
  listAccounts(): ProviderAccount[] {
    return this.d.all<any>('SELECT * FROM provider_accounts ORDER BY id').map((r) => ({
      id: r.id, accountRef: r.account_ref, displayName: r.display_name, environment: r.environment,
      status: r.status, authorization: r.authorization, lastCheck: r.last_check, health: r.health,
    }));
  }
  addAccount(a: { accountRef: string; displayName?: string; environment?: string }): number {
    const ref = a.accountRef.trim();
    if (!/^[A-Za-z0-9_.@-]{3,40}$/.test(ref)) throw new Error('Account reference: 3-40 characters, letters/digits/_ . @ -');
    if (this.d.get('SELECT id FROM provider_accounts WHERE account_ref = ?', [ref])) throw new Error('Account already exists');
    return this.d.run('INSERT INTO provider_accounts(account_ref, display_name, environment) VALUES (?,?,?)', [ref, a.displayName ?? '', a.environment ?? 'SANDBOX']).lastId;
  }
  updateAccount(id: number, patch: Partial<ProviderAccount>) {
    const cur = this.listAccounts().find((x) => x.id === id);
    if (!cur) throw new Error('Account not found');
    const n = { ...cur, ...patch };
    this.d.run('UPDATE provider_accounts SET display_name=?, environment=?, status=?, authorization=?, last_check=?, health=? WHERE id=?',
      [n.displayName, n.environment, n.status, n.authorization, n.lastCheck ?? null, n.health ?? null, id]);
  }
  deleteAccount(id: number) { this.d.run('DELETE FROM provider_accounts WHERE id = ?', [id]); }

  // ---------- payment methods ----------
  listPaymentMethods(): PaymentMethod[] {
    return this.d.all<any>('SELECT * FROM payment_methods ORDER BY id').map((r) => ({ id: r.id, gateway: r.gateway, backup: r.backup, active: !!r.active }));
  }
  savePaymentMethod(m: PaymentMethod): number {
    if (!m.gateway) throw new Error('Select a gateway');
    if (m.active) this.d.run('UPDATE payment_methods SET active = 0');
    if (m.id) { this.d.run('UPDATE payment_methods SET gateway=?, backup=?, active=? WHERE id=?', [m.gateway, m.backup, m.active ? 1 : 0, m.id]); return m.id; }
    return this.d.run('INSERT INTO payment_methods(gateway, backup, active) VALUES (?,?,?)', [m.gateway, m.backup, m.active ? 1 : 0]).lastId;
  }
  deletePaymentMethod(id: number) { this.d.run('DELETE FROM payment_methods WHERE id = ?', [id]); }
  deleteAllPaymentMethods() { this.d.run('DELETE FROM payment_methods'); }

  // ---------- payments ----------
  addPayment(p: Omit<PaymentRecord, 'id' | 'createdAt'>): number {
    return this.d.run('INSERT INTO payments(gateway, txn_ref, booking_ref, amount, status, refund_status) VALUES (?,?,?,?,?,?)',
      [p.gateway, p.txnRef, p.bookingRef, p.amount, p.status, p.refundStatus]).lastId;
  }
  updatePayment(id: number, patch: Partial<PaymentRecord>) {
    const sets: string[] = []; const vals: any[] = [];
    const map: Record<string, string> = { status: 'status', refundStatus: 'refund_status', txnRef: 'txn_ref', bookingRef: 'booking_ref' };
    for (const [k, col] of Object.entries(map)) if ((patch as any)[k] !== undefined) { sets.push(`${col} = ?`); vals.push((patch as any)[k]); }
    if (sets.length) this.d.run(`UPDATE payments SET ${sets.join(', ')} WHERE id = ?`, [...vals, id]);
  }
  listPayments(): PaymentRecord[] {
    return this.d.all<any>('SELECT * FROM payments ORDER BY id DESC').map((r) => ({
      id: r.id, gateway: r.gateway, txnRef: r.txn_ref, bookingRef: r.booking_ref, amount: r.amount,
      status: r.status, refundStatus: r.refund_status, createdAt: r.created_at,
    }));
  }

  // ---------- bookings ----------
  addBooking(b: Omit<BookingRecord, 'id' | 'createdAt'>): BookingRecord {
    const id = this.d.run(
      `INSERT INTO bookings(booking_id, ticket_name, account_ref, from_stn, to_stn, train, journey_date, passengers, pnr, fare, gateway, booking_status, payment_status, environment, ticket_json)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [b.bookingId, b.ticketName, b.accountRef, b.from, b.to, b.train, b.journeyDate, b.passengers, b.pnr, b.fare, b.gateway, b.bookingStatus, b.paymentStatus, b.environment, b.ticketJson],
    ).lastId;
    return this.listBookings().find((x) => x.id === id)!;
  }
  listBookings(f: { q?: string; from?: string; to?: string } = {}): BookingRecord[] {
    const where: string[] = []; const p: any[] = [];
    if (f.q) { where.push('(booking_id LIKE ? OR pnr LIKE ? OR train LIKE ? OR passengers LIKE ? OR ticket_name LIKE ?)'); const l = `%${f.q}%`; p.push(l, l, l, l, l); }
    if (f.from) { where.push('journey_date >= ?'); p.push(f.from); }
    if (f.to) { where.push('journey_date <= ?'); p.push(f.to); }
    return this.d.all<any>(`SELECT * FROM bookings ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC`, p).map((r) => ({
      id: r.id, bookingId: r.booking_id, ticketName: r.ticket_name, accountRef: r.account_ref, from: r.from_stn, to: r.to_stn,
      train: r.train, journeyDate: r.journey_date, passengers: r.passengers, pnr: r.pnr, fare: r.fare, gateway: r.gateway,
      bookingStatus: r.booking_status, paymentStatus: r.payment_status, environment: r.environment, ticketJson: r.ticket_json, createdAt: r.created_at,
    }));
  }
  clearHistory() { this.d.run('DELETE FROM bookings'); }

  // ---------- runs ----------
  saveRun(runId: string, ticketName: string, status: string, log: unknown, finished: boolean) {
    this.d.run(
      `INSERT INTO runs(run_id, ticket_name, status, log_json, finished_at) VALUES (?,?,?,?, CASE WHEN ? THEN datetime('now') END)
       ON CONFLICT(run_id) DO UPDATE SET status=excluded.status, log_json=excluded.log_json, finished_at=excluded.finished_at`,
      [runId, ticketName, status, JSON.stringify(log), finished ? 1 : 0],
    );
  }
  listRuns() { return this.d.all('SELECT run_id, ticket_name, status, started_at, finished_at FROM runs ORDER BY id DESC LIMIT 100'); }
  clearCompletedRuns(): number { return this.d.run("DELETE FROM runs WHERE status IN ('completed','failed','cancelled')").changes; }

  // ---------- cache / drafts ----------
  cacheGet<T>(key: string): T | undefined {
    const r = this.d.get<{ value: string; expires_at: number }>('SELECT value, expires_at FROM cache WHERE key = ?', [key]);
    if (!r || r.expires_at < Date.now()) return undefined;
    return JSON.parse(r.value) as T;
  }
  cacheSet(key: string, value: unknown, ttlMs: number) {
    this.d.run('INSERT INTO cache(key, value, expires_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, expires_at=excluded.expires_at',
      [key, JSON.stringify(value), Date.now() + ttlMs]);
  }
  clearCache(): number { return this.d.run('DELETE FROM cache').changes; }
  saveDraft(key: string, value: unknown) {
    this.d.run("INSERT INTO drafts(key, value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=datetime('now')", [key, JSON.stringify(value)]);
  }
  getDraft<T>(key: string): T | undefined {
    const r = this.d.get<{ value: string }>('SELECT value FROM drafts WHERE key = ?', [key]);
    return r ? (JSON.parse(r.value) as T) : undefined;
  }
  clearDrafts(): number { return this.d.run('DELETE FROM drafts').changes; }

  // ---------- settings & secrets ----------
  getSettings(): AppSettings {
    const s = this.d.kvGet<AppSettings>('settings', DEFAULT_SETTINGS);
    const merged: AppSettings = { ...DEFAULT_SETTINGS, ...s, network: { ...DEFAULT_SETTINGS.network, ...s.network },
      authorizedApi: { ...DEFAULT_SETTINGS.authorizedApi, ...s.authorizedApi }, razorpay: { ...DEFAULT_SETTINGS.razorpay, ...s.razorpay }, alerts: { ...DEFAULT_SETTINGS.alerts, ...s.alerts } };
    merged.authorizedApi.apiKeySet = !!this.getSecret('secret.authorizedApiKey');
    merged.razorpay.secretSet = !!this.getSecret('secret.razorpaySecret');
    return merged;
  }
  saveSettings(s: AppSettings) {
    if (s.network.mode === 'CORPORATE_PROXY' && !/^https?:\/\/[\w.-]+(:\d+)?\/?$/.test(s.network.proxyUrl))
      throw new Error('Proxy URL must look like http://host:port');
    if (s.authorizedApi.baseUrl && !/^https:\/\//.test(s.authorizedApi.baseUrl)) throw new Error('Authorized API base URL must use https://');
    if (s.alerts && !(Number.isInteger(s.alerts.leadMinutes) && s.alerts.leadMinutes >= 1 && s.alerts.leadMinutes <= 60)) throw new Error('Reminder lead time must be 1–60 minutes');
    this.d.kvSet('settings', s);
  }
  setSecret(k: SecretKey, v: string) { if (v) this.d.kvSet(k, v); else this.d.kvDelete(k); }
  getSecret(k: SecretKey): string { return this.d.kvGet<string>(k, ''); }

  // ---------- export / import (secrets are never exported) ----------
  exportData() {
    return {
      app: 'Dragon PRO', format: 1, exportedAt: new Date().toISOString(),
      tickets: this.listTickets(), passengers: this.listPassengers(), accounts: this.listAccounts(),
      paymentMethods: this.listPaymentMethods(), bookings: this.listBookings(), payments: this.listPayments(),
      settings: { ...this.getSettings(), authorizedApi: { ...this.getSettings().authorizedApi, apiKeySet: false }, razorpay: { ...this.getSettings().razorpay, secretSet: false } },
    };
  }

  importData(data: any): { tickets: number; accounts: number; paymentMethods: number; bookings: number } {
    if (!data || data.app !== 'Dragon PRO') throw new Error('Not a Dragon PRO export file');
    const res = { tickets: 0, accounts: 0, paymentMethods: 0, bookings: 0 };
    this.d.tx(() => {
      for (const t of data.tickets ?? []) { this.saveTicket({ ...t, id: undefined }); res.tickets++; }
      for (const a of data.accounts ?? []) {
        if (!this.d.get('SELECT id FROM provider_accounts WHERE account_ref = ?', [a.accountRef])) {
          this.d.run('INSERT INTO provider_accounts(account_ref, display_name, environment, status) VALUES (?,?,?,?)', [a.accountRef, a.displayName ?? '', a.environment ?? 'SANDBOX', a.status ?? 'ACTIVE']);
          res.accounts++;
        }
      }
      for (const m of data.paymentMethods ?? []) { this.d.run('INSERT INTO payment_methods(gateway, backup, active) VALUES (?,?,0)', [m.gateway, m.backup ?? '']); res.paymentMethods++; }
      for (const b of data.bookings ?? []) {
        if (!this.d.get('SELECT id FROM bookings WHERE booking_id = ?', [b.bookingId])) { this.addBooking(b); res.bookings++; }
      }
    });
    return res;
  }

  // ---------- helpers ----------
  static bookingTrainLabel(t: TicketConfig) { return trainNumber(t.train) || t.train; }
}

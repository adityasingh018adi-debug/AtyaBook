// Local SQLite database (sql.js / WASM) persisted as an AES-256-GCM encrypted file.
// The whole database file is encrypted at rest, so passenger details, ticket
// configurations and stored integration secrets never touch disk in plaintext.
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import initSqlJs, { Database, SqlJsStatic, SqlValue } from 'sql.js';

const MAGIC = Buffer.from('DRGN1');
export const SCHEMA_VERSION = 1;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login TEXT
);
CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_name TEXT NOT NULL,
  from_stn TEXT NOT NULL,
  to_stn TEXT NOT NULL,
  journey_date TEXT NOT NULL,
  train TEXT NOT NULL DEFAULT '',
  cls TEXT NOT NULL DEFAULT '',
  quota TEXT NOT NULL DEFAULT '',
  config_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'SAVED',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS passengers_master (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  age INTEGER NOT NULL,
  gender TEXT NOT NULL,
  berth TEXT NOT NULL,
  food TEXT NOT NULL,
  used_count INTEGER NOT NULL DEFAULT 0,
  UNIQUE(name, age, gender)
);
CREATE TABLE IF NOT EXISTS provider_accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_ref TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL DEFAULT '',
  environment TEXT NOT NULL DEFAULT 'SANDBOX',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  authorization TEXT NOT NULL DEFAULT 'NOT_AUTHORIZED',
  last_check TEXT,
  health TEXT
);
CREATE TABLE IF NOT EXISTS payment_methods (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gateway TEXT NOT NULL,
  backup TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  gateway TEXT NOT NULL,
  txn_ref TEXT NOT NULL,
  booking_ref TEXT NOT NULL,
  amount REAL NOT NULL,
  status TEXT NOT NULL,
  refund_status TEXT NOT NULL DEFAULT 'NONE',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  booking_id TEXT NOT NULL UNIQUE,
  ticket_name TEXT NOT NULL,
  account_ref TEXT NOT NULL,
  from_stn TEXT NOT NULL,
  to_stn TEXT NOT NULL,
  train TEXT NOT NULL,
  journey_date TEXT NOT NULL,
  passengers TEXT NOT NULL,
  pnr TEXT,
  fare REAL NOT NULL DEFAULT 0,
  gateway TEXT NOT NULL DEFAULT '',
  booking_status TEXT NOT NULL,
  payment_status TEXT NOT NULL,
  environment TEXT NOT NULL,
  ticket_json TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  run_id TEXT NOT NULL UNIQUE,
  ticket_name TEXT NOT NULL,
  status TEXT NOT NULL,
  log_json TEXT NOT NULL,
  started_at TEXT NOT NULL DEFAULT (datetime('now')),
  finished_at TEXT
);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cache (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS drafts (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT (datetime('now')));
`;

let SQL: SqlJsStatic | null = null;
async function sql(): Promise<SqlJsStatic> {
  if (SQL) return SQL;
  const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
  const wasmBinary = fs.readFileSync(wasmPath);
  SQL = await initSqlJs({ wasmBinary: wasmBinary as unknown as ArrayBuffer });
  return SQL;
}

export function encrypt(plain: Buffer, key: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}

export function decrypt(blob: Buffer, key: Buffer): Buffer {
  if (!blob.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('Not a Dragon encrypted database');
  const iv = blob.subarray(5, 17);
  const tag = blob.subarray(17, 33);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(blob.subarray(33)), d.final()]);
}

export type Row = Record<string, SqlValue>;

export class AppDatabase {
  private saveTimer: NodeJS.Timeout | null = null;
  private constructor(public db: Database, private file: string | null, private key: Buffer) {}

  static async open(file: string | null, key: Buffer): Promise<AppDatabase> {
    const S = await sql();
    let db: Database;
    if (file && fs.existsSync(file)) {
      db = new S.Database(decrypt(fs.readFileSync(file), key));
    } else {
      db = new S.Database();
    }
    const inst = new AppDatabase(db, file, key);
    inst.migrate();
    return inst;
  }

  private migrate() {
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.db.exec(SCHEMA_SQL);
    const v = this.get<{ value: string }>('SELECT value FROM meta WHERE key = ?', ['schema_version']);
    if (!v) this.run('INSERT INTO meta(key, value) VALUES (?, ?)', ['schema_version', String(SCHEMA_VERSION)]);
    // future migrations: if (Number(v.value) < 2) { ... }
    this.persistNow();
  }

  all<T = Row>(q: string, params: SqlValue[] = []): T[] {
    const st = this.db.prepare(q);
    try {
      st.bind(params);
      const out: T[] = [];
      while (st.step()) out.push(st.getAsObject() as T);
      return out;
    } finally {
      st.free();
    }
  }

  get<T = Row>(q: string, params: SqlValue[] = []): T | undefined {
    return this.all<T>(q, params)[0];
  }

  run(q: string, params: SqlValue[] = []): { lastId: number; changes: number } {
    this.db.run(q, params);
    const lastId = Number(this.db.exec('SELECT last_insert_rowid()')[0]?.values[0][0] ?? 0);
    const changes = this.db.getRowsModified();
    this.schedulePersist();
    return { lastId, changes };
  }

  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      this.schedulePersist();
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  kvGet<T>(key: string, fallback: T): T {
    const r = this.get<{ value: string }>('SELECT value FROM kv WHERE key = ?', [key]);
    if (!r) return fallback;
    try { return JSON.parse(r.value) as T; } catch { return fallback; }
  }

  kvSet(key: string, value: unknown) {
    this.run('INSERT INTO kv(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [key, JSON.stringify(value)]);
  }

  kvDelete(key: string) { this.run('DELETE FROM kv WHERE key = ?', [key]); }

  private schedulePersist() {
    if (!this.file) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.persistNow(), 250);
  }

  persistNow() {
    if (!this.file) return;
    if (this.saveTimer) { clearTimeout(this.saveTimer); this.saveTimer = null; }
    const blob = encrypt(Buffer.from(this.db.export()), this.key);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, blob);
    fs.renameSync(tmp, this.file);
  }

  /** Writes an encrypted snapshot to `dir` and prunes old ones. Returns the backup path. */
  backup(dir: string, keep = 10): string {
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
    const out = path.join(dir, `dragon-${stamp}.db.enc`);
    fs.writeFileSync(out, encrypt(Buffer.from(this.db.export()), this.key));
    const files = fs.readdirSync(dir).filter((f) => /^dragon-.*\.db\.enc$/.test(f)).sort();
    while (files.length > keep) fs.unlinkSync(path.join(dir, files.shift()!));
    return out;
  }

  static listBackups(dir: string): { file: string; size: number; time: string }[] {
    if (!fs.existsSync(dir)) return [];
    return fs.readdirSync(dir).filter((f) => f.endsWith('.db.enc')).sort().reverse().map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { file: f, size: st.size, time: st.mtime.toISOString() };
    });
  }

  close() { this.persistNow(); this.db.close(); }
}

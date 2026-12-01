// Railway provider abstraction.
//
// Dragon PRO never scrapes or automates the IRCTC website, never solves CAPTCHAs and
// never evades anti-bot controls. Bookings go through a RailwayProvider:
//   * SandboxRailwayProvider  – fully local simulation for development & training.
//     Every PNR it issues starts with "SBX" and is flagged as a test booking.
//   * AuthorizedApiProvider   – REST client for an authorized railway booking API
//     (e.g. an IRCTC-authorized agent/partner API). Requires a base URL + API key
//     issued by that provider. See docs/API_INTEGRATION.md for the contract.
import crypto from 'crypto';
import { Availability, Passenger, TrainInfo } from '../../shared/types';
import { STATIONS } from '../../shared/stations';

export interface BookingRequest {
  accountRef: string;
  from: string;
  to: string;
  date: string;
  trainNumber: string;
  cls: string;
  quota: string;
  passengers: Passenger[];
  mobile: string;
  autoUpgrade: boolean;
  insurance: boolean;
  confirmOnly: boolean;
}

export interface PreparedBooking {
  requestId: string;
  humanVerificationRequired: boolean;
  challengeImage?: string; // provider-supplied image (data URL) for a human to read
}

export interface FareBreakdown {
  base: number; reservation: number; superfast: number; tatkal: number; gst: number;
  convenience: number; insurance: number; total: number; perPassenger: number; passengers: number;
}

export interface BookingResult {
  providerBookingId: string;
  status: 'CONFIRMED' | 'RAC' | 'WAITLISTED' | 'FAILED';
  pnr: string | null;
  berths: { passenger: string; status: string; coach?: string; berth?: string }[];
  message?: string;
}

export interface AccountCheck { reachable: boolean; authorization: 'AUTHORIZED' | 'NOT_AUTHORIZED' | 'EXPIRED'; health: string }

export interface RailwayProvider {
  readonly environment: 'SANDBOX' | 'AUTHORIZED_API';
  health(): Promise<{ ok: boolean; latencyMs: number; message: string }>;
  checkAccount(accountRef: string): Promise<AccountCheck>;
  searchTrains(from: string, to: string, date: string): Promise<TrainInfo[]>;
  availability(trainNumber: string, from: string, to: string, date: string, cls: string, quota: string): Promise<Availability>;
  prepare(req: BookingRequest): Promise<PreparedBooking>;
  verifyHuman(requestId: string, answer: string): Promise<{ ok: boolean; newChallenge?: string }>;
  fare(requestId: string): Promise<FareBreakdown>;
  submit(requestId: string, payment: { gateway: string; paymentId: string; amount: number }): Promise<BookingResult>;
  bookingStatus(providerBookingId: string): Promise<BookingResult>;
}

// ------------------------------------------------------------------ sandbox

const CLASS_RATE: Record<string, number> = { '1A': 4.2, '2A': 2.45, '3A': 1.75, '3E': 1.6, SL: 0.65, CC: 1.4, EC: 2.9, '2S': 0.38 };
const NAMES = ['Express', 'Superfast Exp', 'Mail', 'Rajdhani', 'Humsafar', 'Sampark Kranti', 'Garib Rath', 'Duronto', 'Shatabdi', 'Vande Bharat'];

function seeded(seed: string) {
  let h = crypto.createHash('sha256').update(seed).digest();
  let i = 0;
  return () => {
    if (i >= h.length - 4) { h = crypto.createHash('sha256').update(h).digest(); i = 0; }
    const v = h.readUInt32BE(i); i += 4;
    return v / 0xffffffff;
  };
}

function distanceKm(from: string, to: string) {
  const r = seeded(`dist:${[from, to].sort().join('-')}`);
  return Math.round(250 + r() * 1650);
}

export function captchaSvg(text: string): string {
  const r = seeded('cap:' + text + Math.random());
  const chars = text.split('').map((c, i) => {
    const x = 18 + i * 24; const y = 34 + (r() * 10 - 5); const rot = Math.round(r() * 40 - 20);
    return `<text x="${x}" y="${y}" transform="rotate(${rot} ${x} ${y})" font-family="Verdana" font-size="26" font-weight="700" fill="#1b2a4a">${c}</text>`;
  }).join('');
  const lines = Array.from({ length: 6 }, () => `<line x1="${Math.round(r() * 160)}" y1="${Math.round(r() * 50)}" x2="${Math.round(r() * 160)}" y2="${Math.round(r() * 50)}" stroke="#5a7bb5" stroke-width="1.4" opacity=".7"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="50"><rect width="160" height="50" rx="6" fill="#e9f1ff"/>${lines}${chars}</svg>`;
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
}

interface SandboxReq { req: BookingRequest; captcha: string; verified: boolean; fare?: FareBreakdown; avail?: Availability; submitted?: BookingResult }

export class SandboxRailwayProvider implements RailwayProvider {
  readonly environment = 'SANDBOX' as const;
  private reqs = new Map<string, SandboxReq>();
  private bookings = new Map<string, BookingResult>();
  constructor(private opts: { latencyMs?: number; random?: () => number } = {}) {}

  private async wait() { const ms = this.opts.latencyMs ?? 250; if (ms) await new Promise((r) => setTimeout(r, ms)); }
  private rnd() { return (this.opts.random ?? Math.random)(); }

  async health() { const t = Date.now(); await this.wait(); return { ok: true, latencyMs: Date.now() - t, message: 'Sandbox provider online (simulated data, no real bookings)' }; }

  async checkAccount(accountRef: string): Promise<AccountCheck> {
    await this.wait();
    return { reachable: true, authorization: accountRef ? 'AUTHORIZED' : 'NOT_AUTHORIZED', health: 'OK (sandbox)' };
  }

  async searchTrains(from: string, to: string, date: string): Promise<TrainInfo[]> {
    await this.wait();
    if (!STATIONS.some((s) => s[0] === from) || !STATIONS.some((s) => s[0] === to)) {
      // unknown codes still get trains in sandbox, but fewer
    }
    const r = seeded(`trains:${from}:${to}`);
    const count = 4 + Math.floor(r() * 5);
    const km = distanceKm(from, to);
    const out: TrainInfo[] = [];
    for (let i = 0; i < count; i++) {
      const num = String(12001 + Math.floor(r() * 87000)).padStart(5, '1');
      const dep = Math.floor(r() * 24 * 60);
      const dur = Math.round((km / (45 + r() * 45)) * 60);
      const arr = (dep + dur) % (24 * 60);
      const fmt = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const kind = NAMES[Math.floor(r() * NAMES.length)];
      const classes = kind === 'Shatabdi' || kind === 'Vande Bharat' ? ['CC', 'EC'] : kind === 'Garib Rath' ? ['3A'] : ['1A', '2A', '3A', 'SL'].filter((_, k) => k === 3 || r() > 0.2);
      out.push({ number: num, name: `${from}-${to} ${kind}`.toUpperCase(), from, to, departs: fmt(dep), arrives: fmt(arr), classes });
    }
    void date;
    return out.sort((a, b) => a.departs.localeCompare(b.departs));
  }

  async availability(trainNumber: string, from: string, to: string, date: string, cls: string, quota: string): Promise<Availability> {
    await this.wait();
    const r = seeded(`avl:${trainNumber}:${date}:${cls}:${quota}`);
    const x = r();
    let status: string;
    if (x < 0.5) status = `AVAILABLE-${String(Math.floor(r() * 180) + 1).padStart(4, '0')}`;
    else if (x < 0.65) status = `RAC ${Math.floor(r() * 40) + 1}`;
    else if (x < 0.95) status = `${quota.includes('TATKAL') ? 'TQWL' : 'GNWL'} ${Math.floor(r() * 120) + 1}/WL ${Math.floor(r() * 90) + 1}`;
    else status = 'NOT AVAILABLE';
    const km = distanceKm(from, to);
    const fare = Math.round(km * (CLASS_RATE[cls] ?? 1));
    return { train: trainNumber, cls, quota, date, status, fare };
  }

  async prepare(req: BookingRequest): Promise<PreparedBooking> {
    await this.wait();
    const requestId = 'SBXREQ-' + crypto.randomBytes(5).toString('hex').toUpperCase();
    const captcha = Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
    const avail = await this.availability(req.trainNumber, req.from, req.to, req.date, req.cls, req.quota);
    this.reqs.set(requestId, { req, captcha, verified: false, avail });
    return { requestId, humanVerificationRequired: true, challengeImage: captchaSvg(captcha) };
  }

  async verifyHuman(requestId: string, answer: string) {
    await this.wait();
    const r = this.reqs.get(requestId);
    if (!r) throw new Error('Unknown booking request');
    if (answer.trim().toUpperCase() === r.captcha) { r.verified = true; return { ok: true }; }
    r.captcha = Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
    return { ok: false, newChallenge: captchaSvg(r.captcha) };
  }

  /** Test hook – sandbox only. Never available on real providers. */
  _sandboxChallengeAnswer(requestId: string) { return this.reqs.get(requestId)?.captcha; }

  async fare(requestId: string): Promise<FareBreakdown> {
    await this.wait();
    const r = this.reqs.get(requestId);
    if (!r) throw new Error('Unknown booking request');
    if (!r.verified) throw new Error('Human verification has not been completed');
    const n = r.req.passengers.length;
    const per = r.avail!.fare;
    const base = per * n;
    const reservation = ({ '1A': 60, '2A': 50, '3A': 40, '3E': 40, SL: 20, CC: 40, EC: 60, '2S': 15 } as Record<string, number>)[r.req.cls] ?? 40;
    const superfast = ({ '1A': 75, '2A': 45, '3A': 45, SL: 30 } as Record<string, number>)[r.req.cls] ?? 30;
    const tatkal = r.req.quota === 'TATKAL' ? Math.round(Math.min(Math.max(base * 0.3 / n, 100), 500)) : r.req.quota === 'PREMIUM TATKAL' ? Math.round(Math.min(Math.max(base * 0.5 / n, 150), 800)) : 0;
    const subtotal = base + (reservation + superfast + tatkal) * n;
    const gst = ['1A', '2A', '3A', '3E', 'CC', 'EC'].includes(r.req.cls) ? Math.round(subtotal * 0.05) : 0;
    const convenience = ['1A', '2A', '3A', '3E', 'CC', 'EC'].includes(r.req.cls) ? 35.4 : 17.7;
    const insurance = r.req.insurance ? +(0.45 * n).toFixed(2) : 0;
    const total = +(subtotal + gst + convenience + insurance).toFixed(2);
    r.fare = { base, reservation: reservation * n, superfast: superfast * n, tatkal: tatkal * n, gst, convenience, insurance, total, perPassenger: +(total / n).toFixed(2), passengers: n };
    return r.fare;
  }

  async submit(requestId: string, payment: { gateway: string; paymentId: string; amount: number }): Promise<BookingResult> {
    await this.wait();
    const r = this.reqs.get(requestId);
    if (!r) throw new Error('Unknown booking request');
    if (!r.verified) throw new Error('Human verification has not been completed');
    if (!r.fare) throw new Error('Fare was not confirmed');
    if (!payment.paymentId) throw new Error('Payment authorization missing');
    if (Math.abs(payment.amount - r.fare.total) > 0.01) throw new Error('Paid amount does not match fare');
    if (r.submitted) return r.submitted;
    const st = r.avail!.status;
    const providerBookingId = 'SBXBK' + crypto.randomBytes(4).toString('hex').toUpperCase();
    // 5% simulated failure (e.g. quota exhausted between availability and submit)
    const drop = this.rnd() < 0.05;
    let res: BookingResult;
    if (st.startsWith('NOT AVAILABLE') || drop || (r.req.confirmOnly && !st.startsWith('AVAILABLE'))) {
      res = { providerBookingId, status: 'FAILED', pnr: null, berths: [], message: drop ? 'Seats exhausted before submission (simulated)' : 'Confirmed berths not available' };
    } else {
      const pnr = 'SBX' + String(Math.floor(this.rnd() * 1e7)).padStart(7, '0');
      const coachPrefix = ({ '1A': 'H', '2A': 'A', '3A': 'B', '3E': 'M', SL: 'S', CC: 'C', EC: 'E', '2S': 'D' } as Record<string, string>)[r.req.cls] ?? 'B';
      const status = st.startsWith('AVAILABLE') ? 'CONFIRMED' : st.startsWith('RAC') ? 'RAC' : 'WAITLISTED';
      const coach = `${coachPrefix}${1 + Math.floor(this.rnd() * 9)}`;
      res = {
        providerBookingId, status, pnr,
        berths: r.req.passengers.map((p, i) => status === 'CONFIRMED'
          ? { passenger: p.name, status: 'CNF', coach, berth: String(1 + Math.floor(this.rnd() * 70) + i) }
          : { passenger: p.name, status: status === 'RAC' ? `RAC ${i + 1}` : `WL ${i + 1}` }),
      };
    }
    r.submitted = res;
    this.bookings.set(providerBookingId, res);
    return res;
  }

  async bookingStatus(id: string): Promise<BookingResult> {
    await this.wait();
    const b = this.bookings.get(id);
    if (!b) throw new Error('Booking not found');
    return b;
  }
}

// ------------------------------------------------------------------ authorized API

export class ProviderNotConfiguredError extends Error {}

/**
 * REST client for an authorized railway booking API. The concrete contract (endpoint
 * names and payloads) is documented in docs/API_INTEGRATION.md – adapt `path()` and the
 * mappers below to the API your authorization was issued for.
 */
export class AuthorizedApiProvider implements RailwayProvider {
  readonly environment = 'AUTHORIZED_API' as const;
  constructor(private cfg: { baseUrl: string; apiKey: string; fetchImpl?: typeof fetch; timeoutMs?: number }) {
    if (!cfg.baseUrl || !cfg.apiKey) throw new ProviderNotConfiguredError('Authorized railway API is not configured. Add the base URL and API key in Settings → Application preferences, or use SANDBOX.');
  }

  private async call<T>(method: string, p: string, body?: unknown): Promise<T> {
    const f = this.cfg.fetchImpl ?? fetch;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.cfg.timeoutMs ?? 20000);
    try {
      const res = await f(this.cfg.baseUrl.replace(/\/$/, '') + p, {
        method,
        headers: { Authorization: `Bearer ${this.cfg.apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'DragonPRO/1.0' },
        body: body ? JSON.stringify(body) : undefined,
        signal: ctrl.signal,
      });
      const text = await res.text();
      const json = text ? JSON.parse(text) : {};
      if (!res.ok) throw new Error(`Provider error ${res.status}: ${json.message ?? json.error ?? text.slice(0, 200)}`);
      return json as T;
    } finally {
      clearTimeout(timer);
    }
  }

  async health() {
    const t = Date.now();
    try { const r = await this.call<{ status: string }>('GET', '/v1/health'); return { ok: r.status === 'ok', latencyMs: Date.now() - t, message: `Provider reports: ${r.status}` }; }
    catch (e: any) { return { ok: false, latencyMs: Date.now() - t, message: e.message }; }
  }
  checkAccount(accountRef: string) { return this.call<AccountCheck>('GET', `/v1/accounts/${encodeURIComponent(accountRef)}/status`); }
  searchTrains(from: string, to: string, date: string) { return this.call<TrainInfo[]>('GET', `/v1/trains?from=${from}&to=${to}&date=${date}`); }
  availability(trainNumber: string, from: string, to: string, date: string, cls: string, quota: string) {
    return this.call<Availability>('GET', `/v1/availability?train=${trainNumber}&from=${from}&to=${to}&date=${date}&class=${cls}&quota=${encodeURIComponent(quota)}`);
  }
  prepare(req: BookingRequest) { return this.call<PreparedBooking>('POST', '/v1/bookings/prepare', req); }
  verifyHuman(requestId: string, answer: string) { return this.call<{ ok: boolean; newChallenge?: string }>('POST', `/v1/bookings/${requestId}/verify`, { answer }); }
  fare(requestId: string) { return this.call<FareBreakdown>('GET', `/v1/bookings/${requestId}/fare`); }
  submit(requestId: string, payment: { gateway: string; paymentId: string; amount: number }) { return this.call<BookingResult>('POST', `/v1/bookings/${requestId}/submit`, { payment }); }
  bookingStatus(id: string) { return this.call<BookingResult>('GET', `/v1/bookings/status/${encodeURIComponent(id)}`); }
}

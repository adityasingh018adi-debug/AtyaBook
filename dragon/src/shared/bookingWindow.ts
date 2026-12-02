// When does the railway booking window open for a ticket? All times are Indian Standard Time.
//   Tatkal / Premium Tatkal: one day before the journey; 10:00 for AC classes, 11:00 for non-AC.
//   Other quotas: 60 days before the journey (advance reservation period), 08:00.
// Dragon only shows countdowns and reminders. It never starts a booking by itself.

const AC_CLASSES = ['1A', '2A', '3A', '3E', 'CC', 'EC', 'EA'];
const IST_OFFSET_MIN = 330; // UTC+5:30
export const ADVANCE_DAYS = 60;

export interface BookingWindow {
  opensAt: Date;
  label: string; // e.g. "Tatkal AC · 10:00 IST"
}

/** Builds the UTC instant for a wall-clock time in IST. */
function istInstant(y: number, m: number, d: number, hh: number, mm: number): Date {
  return new Date(Date.UTC(y, m, d, hh, mm) - IST_OFFSET_MIN * 60_000);
}

export function isTatkal(quota: string) { return quota === 'TATKAL' || quota === 'PREMIUM TATKAL'; }

export function bookingWindow(journeyDate: string, quota: string, cls: string): BookingWindow | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(journeyDate || '');
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]) - 1, Number(m[3])];
  if (isTatkal(quota)) {
    const ac = AC_CLASSES.includes(cls);
    const hh = ac ? 10 : 11;
    return { opensAt: istInstant(y, mo, d - 1, hh, 0), label: `${quota === 'TATKAL' ? 'Tatkal' : 'Premium Tatkal'} ${ac ? 'AC' : 'non-AC'} · ${hh}:00 IST` };
  }
  return { opensAt: istInstant(y, mo, d - ADVANCE_DAYS, 8, 0), label: `Advance reservation · 08:00 IST` };
}

export type WindowPhase = 'upcoming' | 'soon' | 'open' | 'departed' | 'unknown';

/** Phase of a ticket's window at `now`. "soon" = within `soonMinutes` of opening. */
export function windowPhase(journeyDate: string, quota: string, cls: string, now: Date, soonMinutes = 5): { phase: WindowPhase; msLeft: number; window: BookingWindow | null } {
  const w = bookingWindow(journeyDate, quota, cls);
  if (!w) return { phase: 'unknown', msLeft: 0, window: null };
  const msLeft = w.opensAt.getTime() - now.getTime();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(journeyDate)!;
  const journeyEnd = istInstant(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1, 0, 0);
  if (now >= journeyEnd) return { phase: 'departed', msLeft, window: w };
  if (msLeft <= 0) return { phase: 'open', msLeft, window: w };
  if (msLeft <= soonMinutes * 60_000) return { phase: 'soon', msLeft, window: w };
  return { phase: 'upcoming', msLeft, window: w };
}

/** "2d 04:05:09" / "04:05:09" */
export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(s / 86400);
  const hms = [Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':');
  return days ? `${days}d ${hms}` : hms;
}

/** Wall-clock time in IST, e.g. "03-12-2026 10:00 IST". */
export function formatIst(d: Date): string {
  const t = new Date(d.getTime() + IST_OFFSET_MIN * 60_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(t.getUTCDate())}-${p(t.getUTCMonth() + 1)}-${t.getUTCFullYear()} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())} IST`;
}

export interface ReminderTicket { id?: number; ticketName: string; date: string; quota: string; cls: string; status?: string }
export interface DueReminder { key: string; ticketId: number; kind: 'before' | 'open'; title: string; body: string }

/**
 * Reminders that should fire now. `sent` holds keys already fired, so each fires once.
 * kind "before": inside the reminder lead time; kind "open": the window has just opened (≤ 2 min ago).
 */
export function dueReminders(tickets: ReminderTicket[], now: Date, leadMinutes: number, sent: Set<string>): DueReminder[] {
  const out: DueReminder[] = [];
  for (const t of tickets) {
    if (!t.id || t.status === 'BOOKED' || t.status === 'RUNNING') continue;
    const w = bookingWindow(t.date, t.quota, t.cls);
    if (!w) continue;
    const ms = w.opensAt.getTime() - now.getTime();
    const base = `${t.id}@${w.opensAt.toISOString()}`;
    if (ms > 0 && ms <= leadMinutes * 60_000 && !sent.has(base + ':before')) {
      out.push({ key: base + ':before', ticketId: t.id, kind: 'before', title: `${t.ticketName}: booking opens in ${Math.ceil(ms / 60_000)} min`,
        body: `${w.label}. Open Dragon PRO, check passengers and be ready to launch.` });
    } else if (ms <= 0 && ms > -120_000 && !sent.has(base + ':open')) {
      out.push({ key: base + ':open', ticketId: t.id, kind: 'open', title: `${t.ticketName}: booking window is OPEN`,
        body: `${w.label}. Launch the ticket now.` });
    }
  }
  return out;
}

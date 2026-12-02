import { describe, it, expect } from 'vitest';
import { bookingWindow, dueReminders, formatCountdown, formatIst, windowPhase } from '../../src/shared/bookingWindow';

const iso = (d: Date | undefined) => d?.toISOString();

describe('booking window times (IST)', () => {
  it('Tatkal AC opens 10:00 IST the day before', () => {
    expect(iso(bookingWindow('2026-12-05', 'TATKAL', '3A')?.opensAt)).toBe('2026-12-04T04:30:00.000Z');
    expect(formatIst(bookingWindow('2026-12-05', 'TATKAL', '3A')!.opensAt)).toBe('04-12-2026 10:00 IST');
  });
  it('Tatkal non-AC opens 11:00 IST; Premium Tatkal follows the same times', () => {
    expect(iso(bookingWindow('2026-12-05', 'TATKAL', 'SL')?.opensAt)).toBe('2026-12-04T05:30:00.000Z');
    expect(iso(bookingWindow('2026-12-05', 'PREMIUM TATKAL', '2S')?.opensAt)).toBe('2026-12-04T05:30:00.000Z');
    expect(iso(bookingWindow('2026-12-05', 'PREMIUM TATKAL', 'CC')?.opensAt)).toBe('2026-12-04T04:30:00.000Z');
  });
  it('crosses month and year boundaries', () => {
    expect(iso(bookingWindow('2027-01-01', 'TATKAL', '2A')?.opensAt)).toBe('2026-12-31T04:30:00.000Z');
  });
  it('other quotas open 60 days before at 08:00 IST', () => {
    expect(iso(bookingWindow('2026-12-05', 'GENERAL', 'SL')?.opensAt)).toBe('2026-10-06T02:30:00.000Z');
    expect(iso(bookingWindow('2026-12-05', 'SENIOR CITIZEN', '3A')?.opensAt)).toBe('2026-10-06T02:30:00.000Z');
  });
  it('returns null for a missing date', () => {
    expect(bookingWindow('', 'TATKAL', '3A')).toBeNull();
  });
});

describe('window phase & countdown', () => {
  const opens = new Date('2026-12-04T04:30:00Z');
  const at = (msFromOpen: number) => new Date(opens.getTime() + msFromOpen);
  it('upcoming → soon → open → departed', () => {
    expect(windowPhase('2026-12-05', 'TATKAL', '3A', at(-3600_000)).phase).toBe('upcoming');
    expect(windowPhase('2026-12-05', 'TATKAL', '3A', at(-120_000)).phase).toBe('soon');
    expect(windowPhase('2026-12-05', 'TATKAL', '3A', at(1000)).phase).toBe('open');
    expect(windowPhase('2026-12-05', 'TATKAL', '3A', new Date('2026-12-05T18:31:00Z')).phase).toBe('departed');
  });
  it('formats countdowns', () => {
    expect(formatCountdown(3_723_000)).toBe('01:02:03');
    expect(formatCountdown(2 * 86_400_000 + 5_000)).toBe('2d 00:00:05');
    expect(formatCountdown(-5)).toBe('00:00:00');
  });
});

describe('reminders', () => {
  const t = { id: 7, ticketName: 'gkp_bdts', date: '2026-12-05', quota: 'TATKAL', cls: '3A', status: 'SAVED' };
  const opens = new Date('2026-12-04T04:30:00Z').getTime();
  it('fires once inside the lead time, then once at opening', () => {
    const sent = new Set<string>();
    expect(dueReminders([t], new Date(opens - 10 * 60_000), 2, sent)).toHaveLength(0);
    const before = dueReminders([t], new Date(opens - 90_000), 2, sent);
    expect(before).toHaveLength(1);
    expect(before[0].kind).toBe('before');
    expect(before[0].title).toContain('opens in 2 min');
    before.forEach((r) => sent.add(r.key));
    expect(dueReminders([t], new Date(opens - 30_000), 2, sent)).toHaveLength(0);
    const open = dueReminders([t], new Date(opens + 5_000), 2, sent);
    expect(open.map((r) => r.kind)).toEqual(['open']);
    open.forEach((r) => sent.add(r.key));
    expect(dueReminders([t], new Date(opens + 30_000), 2, sent)).toHaveLength(0);
  });
  it('does not fire long after opening, for booked/running tickets, or unsaved tickets', () => {
    expect(dueReminders([t], new Date(opens + 10 * 60_000), 2, new Set())).toHaveLength(0);
    expect(dueReminders([{ ...t, status: 'BOOKED' }], new Date(opens - 60_000), 2, new Set())).toHaveLength(0);
    expect(dueReminders([{ ...t, status: 'RUNNING' }], new Date(opens - 60_000), 2, new Set())).toHaveLength(0);
    expect(dueReminders([{ ...t, id: undefined }], new Date(opens - 60_000), 2, new Set())).toHaveLength(0);
  });
});

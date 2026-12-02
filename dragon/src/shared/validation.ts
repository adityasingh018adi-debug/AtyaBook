import { MAX_PASSENGERS, TicketConfig } from './types';

export const STATION_RE = /^[A-Z]{2,5}$/;

export function normalizeStation(s: string): string {
  // accepts "NDLS" or "NDLS - New Delhi" (the station picker format)
  return (s || '').toUpperCase().trim().split(/[\s\-–()]+/)[0] || '';
}

export function trainNumber(train: string): string {
  const m = (train || '').match(/\b(\d{5})\b/);
  return m ? m[1] : '';
}

export interface ValidationIssue { field: string; message: string }

export function validateTicket(t: TicketConfig, opts: { today?: Date; forLaunch?: boolean } = {}): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const today = opts.today ?? new Date();
  if (!t.ticketName?.trim()) issues.push({ field: 'ticketName', message: 'Ticket name is required' });
  else if (!/^[\w\- ]{1,40}$/.test(t.ticketName)) issues.push({ field: 'ticketName', message: 'Ticket name: letters, digits, _ - and spaces only (max 40)' });

  const from = normalizeStation(t.from);
  const to = normalizeStation(t.to);
  if (!STATION_RE.test(from)) issues.push({ field: 'from', message: 'From station code is invalid' });
  if (!STATION_RE.test(to)) issues.push({ field: 'to', message: 'To station code is invalid' });
  if (from && from === to) issues.push({ field: 'to', message: 'From and To stations must differ' });

  if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date || '')) issues.push({ field: 'date', message: 'Journey date is required' });
  else {
    const d = new Date(t.date + 'T00:00:00');
    const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const max = new Date(start); max.setDate(max.getDate() + 60);
    if (d < start) issues.push({ field: 'date', message: 'Journey date is in the past' });
    else if (d > max) issues.push({ field: 'date', message: 'Journey date is beyond the 60-day booking window' });
  }

  if (opts.forLaunch) {
    if (!trainNumber(t.train)) issues.push({ field: 'train', message: 'Select a train (5-digit number)' });
    if (!t.cls) issues.push({ field: 'cls', message: 'Select a class' });
    if (!t.quota) issues.push({ field: 'quota', message: 'Select a quota' });
    if (!t.accountRef) issues.push({ field: 'accountRef', message: 'Select a provider account (IRCTC ID)' });
    if (!t.gateway) issues.push({ field: 'gateway', message: 'Select a payment gateway' });
  }

  if (!/^[6-9]\d{9}$/.test(t.mobile || '')) issues.push({ field: 'mobile', message: 'Mobile must be a valid 10-digit Indian number' });
  if (t.maxFare !== '' && t.maxFare != null && (isNaN(Number(t.maxFare)) || Number(t.maxFare) <= 0))
    issues.push({ field: 'maxFare', message: 'Max fare must be a positive amount' });

  const pax = t.passengers || [];
  if (pax.length === 0) issues.push({ field: 'passengers', message: 'Add at least one passenger' });
  if (pax.length > MAX_PASSENGERS) issues.push({ field: 'passengers', message: `Maximum ${MAX_PASSENGERS} passengers` });
  if (t.quota === 'TATKAL' || t.quota === 'PREMIUM TATKAL') {
    if (pax.length > 4) issues.push({ field: 'passengers', message: 'Tatkal allows maximum 4 passengers per PNR' });
  }
  pax.forEach((p, i) => {
    const n = i + 1;
    if (!p.name?.trim() || p.name.trim().length < 3) issues.push({ field: `pax${i}.name`, message: `Passenger ${n}: name must be at least 3 characters` });
    else if (!/^[A-Za-z .]+$/.test(p.name.trim())) issues.push({ field: `pax${i}.name`, message: `Passenger ${n}: name may contain letters, spaces and dots only` });
    const age = Number(p.age);
    if (p.age === '' || !Number.isInteger(age) || age < 1 || age > 125) issues.push({ field: `pax${i}.age`, message: `Passenger ${n}: age must be 1-125` });
    if (t.quota === 'SENIOR CITIZEN' && age && ((p.gender === 'Male' && age < 60) || (p.gender !== 'Male' && age < 58)))
      issues.push({ field: `pax${i}.age`, message: `Passenger ${n}: not eligible for Senior Citizen quota` });
    if (t.quota === 'LADIES' && p.gender === 'Male' && age >= 12)
      issues.push({ field: `pax${i}.gender`, message: `Passenger ${n}: Ladies quota allows only female passengers (or boys under 12)` });
  });
  return issues;
}

export function emptyTicket(): TicketConfig {
  return {
    ticketName: '', from: '', to: '', date: '', train: '', cls: '', quota: 'TATKAL',
    passengers: [{ name: '', age: '', gender: 'Male', berth: 'No Preference', food: 'No Preference' }],
    accountRef: '', mobile: '', maxFare: '', gateway: 'SANDBOX', altGateway: '',
    autoUpgrade: false, insurance: false, food: false, confirmOnly: true, manualCaptcha: true,
    providerEnv: 'SANDBOX', engine: 'Built-in (Chromium)', mode: 'Classic',
  };
}

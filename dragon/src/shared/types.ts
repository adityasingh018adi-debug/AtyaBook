// Shared types between Electron main process and React renderer.

export type Gender = 'Male' | 'Female' | 'Transgender';
export type BerthPref = 'No Preference' | 'Lower' | 'Middle' | 'Upper' | 'Side Lower' | 'Side Upper';
export type FoodPref = 'No Preference' | 'Veg' | 'Non Veg' | 'Jain' | 'No Food';

export const CLASSES = ['1A', '2A', '3A', '3E', 'SL', 'CC', 'EC', '2S'] as const;
export const QUOTAS = ['GENERAL', 'TATKAL', 'PREMIUM TATKAL', 'LADIES', 'SENIOR CITIZEN'] as const;
export const GATEWAYS = ['SANDBOX', 'RAZORPAY_UPI', 'RAZORPAY_CARD', 'RAZORPAY_NETBANKING'] as const;
export const PROVIDER_ENVS = ['SANDBOX', 'AUTHORIZED_API'] as const;
export const ENGINES = ['Built-in (Chromium)', 'System Chrome', 'System Edge'] as const;
export const MODES = ['Classic', 'Step review'] as const;
export const MAX_PASSENGERS = 6;

export interface Passenger {
  name: string;
  age: number | '';
  gender: Gender;
  berth: BerthPref;
  food: FoodPref;
}

export interface TicketConfig {
  id?: number;
  ticketName: string;
  from: string;
  to: string;
  date: string; // YYYY-MM-DD
  train: string; // "12345 - NAME"
  cls: string;
  quota: string;
  passengers: Passenger[];
  accountRef: string; // reference to a provider account (no password)
  mobile: string;
  maxFare: number | '';
  gateway: string;
  altGateway: string;
  autoUpgrade: boolean;
  insurance: boolean;
  food: boolean;
  confirmOnly: boolean;
  manualCaptcha: boolean;
  providerEnv: string;
  engine: string;
  mode: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ProviderAccount {
  id?: number;
  accountRef: string;
  displayName: string;
  environment: string;
  status: 'ACTIVE' | 'INACTIVE';
  authorization: 'NOT_AUTHORIZED' | 'AUTHORIZED' | 'EXPIRED';
  lastCheck?: string | null;
  health?: string | null;
}

export interface PaymentMethod {
  id?: number;
  gateway: string;
  backup: string;
  active: boolean;
}

export interface PaymentRecord {
  id: number;
  gateway: string;
  txnRef: string;
  bookingRef: string;
  amount: number;
  status: 'CREATED' | 'AUTHORIZED' | 'CAPTURED' | 'FAILED' | 'CANCELLED';
  refundStatus: 'NONE' | 'PENDING' | 'REFUNDED';
  createdAt: string;
}

export interface BookingRecord {
  id: number;
  bookingId: string;
  ticketName: string;
  accountRef: string;
  from: string;
  to: string;
  train: string;
  journeyDate: string;
  passengers: string; // comma separated names
  pnr: string | null;
  fare: number;
  gateway: string;
  bookingStatus: 'CONFIRMED' | 'WAITLISTED' | 'RAC' | 'FAILED' | 'PENDING';
  paymentStatus: string;
  environment: string;
  ticketJson: string | null;
  createdAt: string;
}

export interface TrainInfo {
  number: string;
  name: string;
  from: string;
  to: string;
  departs: string;
  arrives: string;
  classes: string[];
}

export interface Availability {
  train: string;
  cls: string;
  quota: string;
  date: string;
  status: string; // e.g. AVAILABLE-0042, RAC 12, GNWL 33/WL 20, NOT AVAILABLE
  fare: number; // per passenger base fare
}

export interface LicenseInfo {
  accountId: string;
  subscription: 'ACTIVE' | 'EXPIRED' | 'TRIAL' | 'NONE';
  credits: number;
  used: number;
  expiry: string | null;
  licenseStatus: 'VALID' | 'INVALID' | 'MISSING' | 'EXPIRED';
}

export type RunStepId =
  | 'validate' | 'journey' | 'availability' | 'passengers' | 'prepare'
  | 'captcha' | 'fare' | 'payment' | 'submit' | 'confirm' | 'save' | 'done';

export interface RunState {
  runId: string;
  ticketName: string;
  step: RunStepId;
  stepIndex: number;
  status: 'running' | 'waiting_review' | 'waiting_captcha' | 'waiting_payment' | 'failed' | 'completed' | 'cancelled';
  availability?: { status: string; fare: number };
  gatewayOptions?: string[];
  berths?: { passenger: string; status: string; coach?: string; berth?: string }[];
  log: { t: string; level: 'info' | 'warn' | 'error' | 'ok'; msg: string }[];
  captchaImage?: string; // data URL of the provider's human challenge
  fareSummary?: { base: number; reservation: number; superfast: number; tatkal: number; gst: number; convenience: number; insurance: number; total: number; perPassenger: number; passengers: number };
  bookingStatus?: string;
  paymentStatus?: string;
  pnr?: string | null;
  booking?: BookingRecord;
  error?: string;
  environment: string;
}

export interface AppSettings {
  theme: 'navy' | 'deep';
  autoBackupHours: number;
  backupsToKeep: number;
  network: { mode: 'SYSTEM' | 'DIRECT' | 'CORPORATE_PROXY'; proxyUrl: string };
  authorizedApi: { baseUrl: string; apiKeySet: boolean };
  razorpay: { keyId: string; secretSet: boolean };
  updateChannel: 'stable' | 'beta';
  autoCheckUpdates: boolean;
  confirmBeforeLaunch: boolean;
  alerts: AlertSettings;
}

export interface AlertSettings {
  bookingReminders: boolean; // remind before a saved ticket's booking window opens
  leadMinutes: number; // how many minutes before opening
  runAlerts: boolean; // alert when a run needs verification, review or payment approval
  sound: boolean;
  desktop: boolean; // Windows notification
  flash: boolean; // flash the taskbar button
}

export interface AppAlert { kind: 'reminder-before' | 'reminder-open' | 'run' | 'test'; title: string; body: string; ticketId?: number; runId?: string; sound: boolean }

export interface AppInfo {
  name: string;
  version: string;
  dataDir: string;
  logDir: string;
  backupDir: string;
  encryption: string;
}

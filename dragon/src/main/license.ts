// Offline licence / token (credit) management. A licence is a JSON payload signed with
// Ed25519 by the vendor; the app only holds the public key, so licences cannot be forged.
import crypto from 'crypto';
import { LicenseInfo } from '../shared/types';
import { LICENSE_PUBLIC_KEY } from './license-pubkey';
import { AppDatabase } from './db';

export interface LicensePayload { accountId: string; plan: string; credits: number; expiry: string; issuedAt: string }
export interface LicenseFile { payload: LicensePayload; signature: string }

export function signLicense(payload: LicensePayload, privateKeyPem: string): LicenseFile {
  const sig = crypto.sign(null, Buffer.from(JSON.stringify(payload)), privateKeyPem);
  return { payload, signature: sig.toString('base64') };
}

export function verifyLicense(lic: LicenseFile, publicKeyPem = LICENSE_PUBLIC_KEY): boolean {
  try {
    return crypto.verify(null, Buffer.from(JSON.stringify(lic.payload)), publicKeyPem, Buffer.from(lic.signature, 'base64'));
  } catch { return false; }
}

export class LicenseManager {
  constructor(private db: AppDatabase, private publicKey = LICENSE_PUBLIC_KEY) {}

  install(lic: LicenseFile): LicenseInfo {
    if (!lic?.payload || !lic.signature) throw new Error('Invalid licence file');
    if (!verifyLicense(lic, this.publicKey)) throw new Error('Licence signature is invalid');
    const prev = this.db.kvGet<LicenseFile | null>('license', null);
    this.db.kvSet('license', lic);
    if (!prev || prev.signature !== lic.signature) this.db.kvSet('license.used', 0);
    return this.info();
  }

  remove() { this.db.kvDelete('license'); this.db.kvDelete('license.used'); }

  info(now = new Date()): LicenseInfo {
    const lic = this.db.kvGet<LicenseFile | null>('license', null);
    const used = this.db.kvGet<number>('license.used', 0);
    if (!lic) return { accountId: '—', subscription: 'NONE', credits: 0, used, expiry: null, licenseStatus: 'MISSING' };
    const valid = verifyLicense(lic, this.publicKey);
    const expired = new Date(lic.payload.expiry) < now;
    return {
      accountId: lic.payload.accountId,
      subscription: !valid ? 'NONE' : expired ? 'EXPIRED' : lic.payload.plan === 'TRIAL' ? 'TRIAL' : 'ACTIVE',
      credits: Math.max(0, lic.payload.credits - used),
      used,
      expiry: lic.payload.expiry,
      licenseStatus: !valid ? 'INVALID' : expired ? 'EXPIRED' : 'VALID',
    };
  }

  /** Authorized (non-sandbox) runs consume one credit. Sandbox runs are free. */
  consume(): void {
    const i = this.info();
    if (i.licenseStatus !== 'VALID') throw new Error(`Licence ${i.licenseStatus.toLowerCase()} – live bookings need a valid licence`);
    if (i.credits <= 0) throw new Error('No application credits left');
    this.db.kvSet('license.used', i.used + 1);
  }

  exportFile(): LicenseFile | null { return this.db.kvGet<LicenseFile | null>('license', null); }
}

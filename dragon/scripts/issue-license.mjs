#!/usr/bin/env node
// Vendor tool: create a signing key pair or issue a signed Dragon PRO licence.
//   node scripts/issue-license.mjs --keygen
//   node scripts/issue-license.mjs --key release/license-private.pem --account ACC-001 --credits 100 --days 30 [--plan PRO] > my.lic
import crypto from 'crypto';
import fs from 'fs';
const a = process.argv.slice(2);
const arg = (n, d) => { const i = a.indexOf('--' + n); return i >= 0 ? a[i + 1] : d; };
if (a.includes('--keygen')) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.mkdirSync('release', { recursive: true });
  fs.writeFileSync('release/license-private.pem', privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const pub = publicKey.export({ type: 'spki', format: 'pem' }).trim();
  fs.writeFileSync('src/main/license-pubkey.ts', `// Ed25519 public key used to verify Dragon PRO licence files.\nexport const LICENSE_PUBLIC_KEY = \`${pub}\`;\n`);
  console.error('Private key -> release/license-private.pem (KEEP SECRET, never commit)\nPublic key  -> src/main/license-pubkey.ts (rebuild the app)');
  process.exit(0);
}
const keyFile = arg('key', 'release/license-private.pem');
const days = Number(arg('days', '30'));
const payload = {
  accountId: arg('account', 'ACC-' + crypto.randomBytes(3).toString('hex').toUpperCase()),
  plan: arg('plan', 'PRO'),
  credits: Number(arg('credits', '100')),
  expiry: new Date(Date.now() + days * 864e5).toISOString().slice(0, 10),
  issuedAt: new Date().toISOString(),
};
const sig = crypto.sign(null, Buffer.from(JSON.stringify(payload)), fs.readFileSync(keyFile, 'utf8'));
process.stdout.write(JSON.stringify({ payload, signature: sig.toString('base64') }, null, 2) + '\n');

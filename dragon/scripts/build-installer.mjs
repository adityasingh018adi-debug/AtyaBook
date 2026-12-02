#!/usr/bin/env node
// Builds the Windows installer on a Linux/macOS host without wine:
//   1. electron-builder --dir   → release/win-unpacked (icon/version stamped by after-pack.cjs)
//   2. makensis scripts/nsis/dragon-installer.nsi → release/Dragon-PRO-Setup-<ver>.exe
//   3. writes release/latest.yml for electron-updater (GitHub Releases)
import { execFileSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const v = pkg.version;
execFileSync('npx', ['electron-builder', '--win', 'dir', '--x64', '--publish', 'never'], { stdio: 'inherit' });

// Auto-update: set DRAGON_UPDATE_URL (https folder on your website that will hold the
// installer + latest.yml). Without it the app shows "updates not configured".
const updateUrl = (process.env.DRAGON_UPDATE_URL || '').trim();
const updYml = 'release/win-unpacked/resources/app-update.yml';
if (updateUrl) {
  if (!/^https:\/\//.test(updateUrl)) throw new Error('DRAGON_UPDATE_URL must start with https://');
  fs.writeFileSync(updYml, `provider: generic\nurl: ${updateUrl.replace(/\/?$/, '/')}\nupdaterCacheDirName: dragon-pro-updater\n`);
  console.log('  • auto-update URL:', updateUrl);
} else {
  fs.rmSync(updYml, { force: true });
  console.log('  • DRAGON_UPDATE_URL not set – auto-update disabled in this build');
}

const cache = process.env.ELECTRON_BUILDER_CACHE || path.join(os.homedir(), '.cache', 'electron-builder');
const nsisRoot = fs.readdirSync(path.join(cache, 'nsis')).filter((d) => d.startsWith('nsis-3')).map((d) => path.join(cache, 'nsis', d))[0];
if (!nsisRoot) throw new Error('NSIS not found in electron-builder cache – run `npx electron-builder --win nsis` once to download it');
const makensis = path.join(nsisRoot, process.platform === 'darwin' ? 'mac' : 'linux', 'makensis');
fs.chmodSync(makensis, 0o755);
const out = path.resolve('release', `Dragon-PRO-Setup-${v}.exe`);
execFileSync(makensis, ['-V2', `-DVERSION=${v}`, `-DSRCDIR=${path.resolve('release/win-unpacked')}`, `-DOUTFILE=${out}`, `-DICON=${path.resolve('build/icon.ico')}`, 'scripts/nsis/dragon-installer.nsi'],
  { stdio: 'inherit', env: { ...process.env, NSISDIR: nsisRoot, NSISCONFDIR: nsisRoot } });

const buf = fs.readFileSync(out);
const sha512 = crypto.createHash('sha512').update(buf).digest('base64');
const name = path.basename(out);
fs.writeFileSync('release/latest.yml', `version: ${v}\nfiles:\n  - url: ${name}\n    sha512: ${sha512}\n    size: ${buf.length}\npath: ${name}\nsha512: ${sha512}\nreleaseDate: '${new Date().toISOString()}'\n`);
console.log(`\n✔ ${name} (${(buf.length / 1048576).toFixed(1)} MB)\n✔ release/latest.yml`);

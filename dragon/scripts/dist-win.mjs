#!/usr/bin/env node
// Builds the Windows NSIS installer with electron-builder (on Windows or CI).
//   DRAGON_UPDATE_URL  https folder on your website for auto-updates (optional)
//   CSC_LINK / CSC_KEY_PASSWORD  code-signing certificate (optional; unsigned without)
import { execFileSync } from 'child_process';

const args = ['electron-builder', '--win', 'nsis', '--x64', '--publish', 'never'];
// rcedit/signing need Windows; on other hosts use `npm run dist:win:nowine`
if (process.platform === 'win32') args.push('-c.win.signAndEditExecutable=true');
const url = (process.env.DRAGON_UPDATE_URL || '').trim();
if (url) {
  if (!/^https:\/\//.test(url)) throw new Error('DRAGON_UPDATE_URL must start with https://');
  args.push('-c.publish.provider=generic', `-c.publish.url=${url}`);
  console.log('Auto-update URL:', url);
} else console.log('DRAGON_UPDATE_URL not set – auto-update disabled in this build');
console.log(process.env.CSC_LINK ? 'Code signing: enabled' : 'Code signing: no certificate – unsigned build');
execFileSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });

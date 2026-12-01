import fs from 'fs';
import path from 'path';

let dir = '';
export function initLogger(logDir: string) {
  dir = logDir;
  fs.mkdirSync(dir, { recursive: true });
  // keep 14 days
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.log')).sort();
  while (files.length > 14) fs.unlinkSync(path.join(dir, files.shift()!));
}

const REDACT = [/(password|secret|apikey|api_key|token|otp)("?\s*[:=]\s*"?)[^\s",}]+/gi];
export function redact(s: string) { return REDACT.reduce((acc, re) => acc.replace(re, '$1$2***'), s); }

export function log(level: string, msg: string) {
  const line = `${new Date().toISOString()} [${level.toUpperCase()}] ${redact(msg)}\n`;
  if (level === 'error') process.stderr.write(line);
  if (!dir) return;
  try { fs.appendFileSync(path.join(dir, `dragon-${new Date().toISOString().slice(0, 10)}.log`), line); } catch { /* ignore */ }
}

export function readRecentLogs(maxLines = 400): string {
  if (!dir || !fs.existsSync(dir)) return '';
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.log')).sort().reverse();
  const out: string[] = [];
  for (const f of files) {
    const lines = fs.readFileSync(path.join(dir, f), 'utf8').trimEnd().split('\n');
    out.unshift(...lines);
    if (out.length >= maxLines) break;
  }
  return out.slice(-maxLines).join('\n');
}

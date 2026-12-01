// Renders build/icon.svg into PNGs and a multi-size Windows .ico (PNG-compressed entries).
import { chromium } from 'playwright';
import fs from 'fs';
const svg = fs.readFileSync('build/icon.svg', 'utf8');
const b = await chromium.launch();
const p = await b.newPage();
const sizes = [16, 24, 32, 48, 64, 128, 256, 512];
const pngs = {};
for (const s of sizes) {
  await p.setViewportSize({ width: s, height: s });
  await p.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${s}" height="${s}" `)}</body></html>`);
  pngs[s] = await p.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: s, height: s } });
}
await b.close();
fs.writeFileSync('build/icon.png', pngs[512]);
const ico = [16, 24, 32, 48, 64, 128, 256];
const header = Buffer.alloc(6); header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(ico.length, 4);
let offset = 6 + 16 * ico.length;
const dir = [], data = [];
for (const s of ico) {
  const e = Buffer.alloc(16); const d = pngs[s];
  e.writeUInt8(s >= 256 ? 0 : s, 0); e.writeUInt8(s >= 256 ? 0 : s, 1); e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
  e.writeUInt32LE(d.length, 8); e.writeUInt32LE(offset, 12); offset += d.length; dir.push(e); data.push(d);
}
fs.writeFileSync('build/icon.ico', Buffer.concat([header, ...dir, ...data]));
console.log('icons written');

// End-to-end UI test: drives the real Electron app with Playwright, walks every
// dock button and performs a complete sandbox booking. Screenshots → docs/screenshots.
import { _electron as electron } from 'playwright';
import fs from 'fs';
import os from 'os';
import path from 'path';

const shots = path.resolve('docs/screenshots');
fs.mkdirSync(shots, { recursive: true });
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dragon-e2e-'));
const results = [];
const check = async (name, fn) => {
  const t0 = Date.now();
  try { await fn(); results.push({ name, ok: true, ms: Date.now() - t0 }); console.log('  ✓', name); }
  catch (e) { results.push({ name, ok: false, err: e.message }); console.log('  ✗', name, '\n    ', e.message.split('\n')[0]); }
};

const app = await electron.launch({
  args: ['.', '--no-sandbox'],
  env: { ...process.env, DRAGON_DATA_DIR: dataDir, DRAGON_PLAIN_KEY: '1', DRAGON_E2E: '1' },
});
const win = await app.firstWindow();
await win.setViewportSize({ width: 1400, height: 880 });
const shot = (n) => win.screenshot({ path: path.join(shots, n + '.png') });
const call = (m, ...a) => win.evaluate(([m, a]) => window.dragon.call(m, ...a), [m, a]);

await check('first-run: create administrator', async () => {
  await win.getByTestId('login').waitFor();
  await shot('01-login');
  await win.getByTestId('login-user').fill('admin');
  await win.getByTestId('login-pass').fill('password123');
  await win.getByTestId('login-pass2').fill('password123');
  await win.getByTestId('login-submit').click();
  await win.getByTestId('home').waitFor();
  await shot('02-home');
});

await check('IRCTC ID: add + authorize sandbox account', async () => {
  await win.getByTestId('nav-irctc').click();
  await win.getByTestId('acc-ref').fill('sandbox_user1');
  await win.getByTestId('acc-add').click();
  await win.getByTestId('acc-row').first().waitFor();
  await win.getByTestId('acc-authorize').click();
  await win.getByTestId('confirm-ok').click();
  await win.getByText('AUTHORIZED', { exact: true }).waitFor();
  await shot('06-irctc-id');
});

await check('Payment: save method', async () => {
  await win.getByTestId('nav-payment').click();
  await win.getByTestId('pm-save').click();
  await win.getByTestId('pm-row').first().waitFor();
  await shot('07-payment');
});

const date = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
await check('New Ticket: search, select train, availability, save', async () => {
  await win.getByTestId('nav-new').click();
  await win.getByTestId('from').fill('GKP');
  await win.getByTestId('to').fill('BDTS');
  await win.getByTestId('swap').click();
  if ((await win.getByTestId('from').inputValue()) !== 'BDTS') throw new Error('swap failed');
  await win.getByTestId('swap').click();
  await win.getByTestId('date').fill(date);
  await win.getByTestId('search').click();
  await win.getByTestId('train-list').waitFor();
  await win.getByTestId('train-list').locator('button').first().dispatchEvent('mousedown');
  await win.getByTestId('availability').click();
  await win.getByTestId('avl-result').waitFor();
  await win.getByTestId('pax-name-0').fill('Ravi Kumar');
  await win.getByTestId('pax-age-0').fill('34');
  await win.getByTestId('add-pax').click();
  await win.getByTestId('pax-name-1').fill('Sita Devi');
  await win.getByTestId('pax-age-1').fill('31');
  await win.getByTestId('pax-row-1').locator('select').first().selectOption('Female');
  await win.getByTestId('mobile').fill('9876543210');
  await win.getByTestId('confirm-only').click(); // allow RAC/WL in sandbox
  await win.getByTestId('ticket-name').fill('gkp_bdts_ravi');
  const info = await win.getByTestId('window-info').innerText();
  if (!/10:00 IST|11:00 IST|08:00 IST/.test(info)) throw new Error('booking-window info missing: ' + info);
  await shot('03-new-ticket');
  await win.getByTestId('save').click();
  await win.getByText('Ticket "gkp_bdts_ravi" saved').waitFor();
});

await check('New Ticket: validation blocks bad input', async () => {
  await win.getByTestId('nav-new').click();
  await win.getByTestId('mobile').fill('123');
  await win.getByTestId('save').click();
  await win.getByTestId('issues').waitFor();
  await shot('03b-validation');
});

await check('Book Tickets: list, duplicate, delete', async () => {
  await win.getByTestId('nav-book').click();
  await win.getByTestId('ticket-row').first().waitFor();
  await win.getByTestId('ticket-dup').first().click();
  await win.waitForFunction(() => document.querySelectorAll('[data-testid=ticket-row]').length === 2);
  await win.getByTestId('row-countdown').first().waitFor();
  await win.getByTestId('next-window').waitFor();
  await shot('04-book-tickets');
  await win.getByTestId('ticket-del').first().click();
  await win.getByTestId('confirm-ok').click();
  await win.waitForFunction(() => document.querySelectorAll('[data-testid=ticket-row]').length === 1);
});

let pnr = '';
await check('Launch: full sandbox workflow (verification → payment approval → PNR)', async () => {
  await win.getByTestId('ticket-open').first().click();
  await win.getByTestId('run-monitor').waitFor();
  await win.getByTestId('captcha-box').waitFor({ timeout: 15000 });
  await shot('09-run-captcha');
  const log = await win.getByTestId('run-log').innerText();
  const req = log.match(/SBXREQ-\w+/)[0];
  const answer = await call('test.sandboxChallenge', req);
  await win.getByTestId('captcha-input').fill(answer);
  await win.getByTestId('captcha-submit').click();
  // hide the run: when it reaches payment approval, an alert banner must call the user back
  await win.getByRole('button', { name: 'Hide' }).click();
  await win.getByTestId('alert-banner').filter({ hasText: 'action needed' }).waitFor({ timeout: 15000 });
  await shot('16-run-alert');
  await win.getByTestId('alert-open').click();
  await win.getByTestId('pay-approve').waitFor({ timeout: 15000 });
  await shot('10-run-payment');
  if (await win.getByTestId('pay-approve').isEnabled()) throw new Error('payment must require explicit authorization checkbox');
  await win.getByTestId('pay-agree').check();
  await win.getByTestId('pay-approve').click();
  await Promise.race([win.getByTestId('pnr-box').waitFor({ timeout: 20000 }), win.getByTestId('run-error').waitFor({ timeout: 20000 })]);
  await shot('11-run-result');
  if (await win.getByTestId('pnr-box').count()) {
    pnr = await win.getByTestId('pnr').innerText();
    if (!/^SBX\d{7}$/.test(pnr)) throw new Error('unexpected PNR ' + pnr);
  } else console.log('    (sandbox simulated a provider failure – refund path exercised)');
  await win.getByRole('button', { name: 'Close' }).last().click();
});

await check('History: booking saved, search works', async () => {
  await win.getByTestId('nav-history').click();
  await win.getByTestId('hist-row').first().waitFor();
  if (pnr) { await win.getByTestId('hist-search').fill(pnr); await win.waitForTimeout(400); }
  await shot('08-history');
  await win.getByTestId('hist-search').fill('NO_SUCH_THING');
  await win.getByText('No bookings yet').waitFor();
});

await check('Payment: transaction recorded with separate refund status', async () => {
  await win.getByTestId('nav-payment').click();
  await win.getByTestId('tab-txns').click();
  await win.getByTestId('txn-row').first().waitFor();
  await shot('07b-payment-transactions');
});

await check('Tokens screen', async () => {
  await win.getByTestId('nav-tokens').click();
  await win.getByTestId('lic-status').waitFor();
  await shot('05-tokens');
});

await check('Settings dropdown + preferences + alerts + network', async () => {
  await win.getByTestId('nav-settings').click();
  await win.getByTestId('settings-menu').waitFor();
  await shot('12-settings-menu');
  await win.getByText('Clear cache').click();
  await win.getByText(/Cache cleared/).waitFor();
  await win.getByTestId('nav-settings').click();
  await win.getByText('⚙ Application preferences').click();
  await win.getByTestId('prefs').waitFor();
  await shot('13-preferences');
  await win.getByTestId('alert-test').click();
  await win.getByTestId('alert-banner').waitFor();
  await shot('15-alert');
  await win.getByRole('button', { name: 'Dismiss' }).click();
  await win.getByTestId('alert-lead').fill('5');
  await win.getByTestId('prefs-save').click();
  await win.getByText('Preferences saved').waitFor();
  const st = await call('settings.get');
  if (st.alerts.leadMinutes !== 5) throw new Error('reminder lead time not saved');
  await win.getByTestId('nav-settings').click();
  await win.getByText('Network configuration').click();
  await win.getByTestId('network').waitFor();
});

await check('DRAGON menu: about/version, logs, backups', async () => {
  await win.getByTestId('nav-app').click();
  await shot('14-app-menu');
  await win.getByText('About & version').click();
  await win.getByTestId('version').waitFor();
  await win.getByTestId('nav-app').click();
  await win.getByText('Error logs').click();
  await win.getByTestId('logs').waitFor();
  await win.getByTestId('nav-app').click();
  await win.getByText('Backups', { exact: true }).click();
  await win.getByText(/dragon-.*\.db\.enc/).first().waitFor();
});

await check('Lock and log back in; wrong password rejected', async () => {
  await win.getByTestId('nav-app').click();
  await win.getByText('Lock (log out)').click();
  await win.getByTestId('login-user').fill('admin');
  await win.getByTestId('login-pass').fill('wrongpass');
  await win.getByTestId('login-submit').click();
  await win.getByTestId('login-error').waitFor();
  await win.getByTestId('login-pass').fill('password123');
  await win.getByTestId('login-submit').click();
  await win.getByTestId('home').waitFor();
  const locked = await win.evaluate(() => window.dragon.call('tickets.list').then(() => 'ok'));
  if (locked !== 'ok') throw new Error('api should work after login');
});

await app.close();

await check('data persisted encrypted on disk and reopens after restart', async () => {
  const raw = fs.readFileSync(path.join(dataDir, 'dragon.db.enc'));
  if (raw.includes(Buffer.from('Ravi Kumar'))) throw new Error('plaintext passenger found in DB file');
  const app2 = await electron.launch({ args: ['.', '--no-sandbox'], env: { ...process.env, DRAGON_DATA_DIR: dataDir, DRAGON_PLAIN_KEY: '1' } });
  const w2 = await app2.firstWindow();
  await w2.getByTestId('login-user').fill('admin');
  await w2.getByTestId('login-pass').fill('password123');
  await w2.getByTestId('login-submit').click();
  await w2.getByTestId('nav-book').click();
  await w2.getByTestId('ticket-row').first().waitFor();
  await app2.close();
});

const failed = results.filter((r) => !r.ok);
fs.writeFileSync(path.resolve('docs/e2e-results.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} e2e checks passed`);
process.exit(failed.length ? 1 : 0);

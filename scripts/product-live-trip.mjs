// Drive the real ChillPay product app headlessly: validation, slice preview,
// driver board, invite, accept, fund escrow on testnet, seal logger, driver
// join by trip code, one warm hour refund, settle the rest, driver withdraw,
// history, then a second trip topped up, funded and cancelled before start.
// Playwright lives in ~/workspace/tools/pw-verify (not a repo dependency).
// VM note: Chromium cannot auth to this VM's egress proxy, so the harness
// relays only friendbot + Soroban RPC through Node fetch. Keys, signing and
// tx building all happen in the browser. A judge's browser talks to Stellar
// directly.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(process.env.HOME + '/workspace/tools/pw-verify/package.json');
const { chromium } = require('playwright');

const root = fileURLToPath(new URL('..', import.meta.url));
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const server = createServer(async (req, res) => {
  try {
    const path = normalize(join(root, req.url === '/' ? 'index.html' : req.url.split('?')[0]));
    if (!path.startsWith(root)) { res.writeHead(403); return res.end(); }
    const body = await readFile(path);
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(4175, r));

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

await page.route('http://127.0.0.1:4175/**', async (route) => {
  const url = new URL(route.request().url());
  const path = normalize(join(root, url.pathname === '/' ? 'index.html' : url.pathname));
  try {
    const body = await readFile(path);
    await route.fulfill({ body, contentType: types[extname(path)] || 'application/octet-stream' });
  } catch { await route.fulfill({ status: 404, body: '' }); }
});
for (const pattern of ['https://friendbot.stellar.org/**', 'https://soroban-testnet.stellar.org/**', 'https://horizon-testnet.stellar.org/**']) {
  await page.route(pattern, async (route) => {
    const req = route.request();
    try {
      const res = await fetch(req.url(), {
        method: req.method(),
        headers: { 'content-type': req.headers()['content-type'] || 'application/json' },
        body: req.method() === 'GET' ? undefined : req.postData()
      });
      await route.fulfill({
        status: res.status,
        contentType: res.headers.get('content-type') || 'application/json',
        body: Buffer.from(await res.arrayBuffer())
      });
    } catch (e) {
      await route.fulfill({ status: 502, body: String(e) });
    }
  });
}

const summary = () => page.evaluate(() => window.__chillpayProduct.summary());
async function waitFor(label, fn, timeoutMs = 150000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const s = await summary();
    if (fn(s)) return s;
    await page.waitForTimeout(2000);
  }
  throw new Error('timed out waiting for ' + label + ': ' + JSON.stringify(await summary()));
}

await page.goto('http://127.0.0.1:4175/app.html', { waitUntil: 'load' });

// Responsive screenshots + overflow check before any live traffic.
const overflow = {};
for (const width of [360, 390, 430, 1280]) {
  await page.setViewportSize({ width, height: width > 600 ? 900 : 844 });
  await page.waitForTimeout(400);
  overflow[width] = await page.evaluate(() =>
    document.documentElement.scrollWidth - window.innerWidth);
  await page.screenshot({ path: join(root, 'screenshots/product-' + width + '.png') });
}
await page.setViewportSize({ width: 390, height: 844 });

// Validation: bad input gives plain errors and creates nothing.
await page.fill('input[name="traderName"]', '');
await page.fill('input[name="hours"]', '0');
await page.click('#createBtn');
await page.waitForTimeout(300);
const validation = await page.evaluate(() => ({
  traderError: document.querySelector('[data-error="traderName"]').textContent,
  hoursError: document.querySelector('[data-error="hours"]').textContent,
  trips: window.__chillpayProduct.summary().trips.length
}));

// A short real trip: 3 hours, 30,000 naira fare, 3 testnet XLM mirror.
await page.fill('input[name="traderName"]', 'Mama Ngozi');
await page.fill('input[name="driverName"]', 'Ibrahim');
await page.fill('input[name="hours"]', '3');
await page.fill('input[name="fareNaira"]', '30000');
await page.waitForTimeout(300);
const preview = await page.evaluate(() => ({
  slices: document.querySelectorAll('#previewSlices .preview-slice').length,
  mirror: document.getElementById('mirrorNote').textContent
}));
await page.click('#createBtn');
// Assignment gate: invited first, no lock until the driver accepts.
let sInvite = await waitFor('invitation sent', (x) => x.activeFlowState === 'invited');
const inviteCheck = await page.evaluate(() => ({
  badge: document.getElementById('wsBadge').textContent,
  acceptVisible: !!document.getElementById('acceptBtn'),
  stepper: document.getElementById('wsStepper').textContent.replace(/\s+/g, ' ').trim()
}));
await page.click('#acceptBtn');
await waitFor('driver accepted', (x) => x.activeFlowState === 'accepted');
const fundingCheck = await page.evaluate(() => ({
  funding: document.getElementById('fundingBody').textContent.replace(/\s+/g, ' ').trim(),
  confirmVisible: !!document.getElementById('confirmLockBtn')
}));
await page.click('#confirmLockBtn');
if (process.env.PRODUCT_OFFLINE) {
  // Fallback verification when live testnet egress is blocked: the create
  // attempt must fail honestly into a saved local draft with a retry path,
  // no invented hashes, and join/history must still work from the draft.
  const s0 = await waitFor('honest draft after network failure',
    (x) => x.activeStatus === 'draft' && x.trips[0] && x.trips[0].error);
  const draftCode = await page.inputValue('#wsCode');
  const draftCheck = await page.evaluate(() => ({
    badge: document.getElementById('wsBadge').textContent,
    retryVisible: !document.getElementById('retryBtn').hidden,
    proofBadge: document.getElementById('proofBadge').textContent,
    status: document.getElementById('wsStatus').textContent
  }));
  await page.evaluate(() => document.getElementById('workspace').scrollIntoView());
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(root, 'screenshots/product-390-workspace.png') });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.waitForTimeout(500);
  overflow.workspace1280 = await page.evaluate(() =>
    document.documentElement.scrollWidth - window.innerWidth);
  await page.screenshot({ path: join(root, 'screenshots/product-1280-workspace.png') });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('[data-view="join"]');
  await page.fill('#joinCode', draftCode);
  await page.click('#joinBtn');
  await page.waitForTimeout(500);
  const joinCheck0 = await page.evaluate(() => ({
    status: document.getElementById('wsStatus').textContent,
    driverMeta: document.getElementById('driverMeta').textContent.replace(/\s+/g, ' ').trim()
  }));
  await page.click('[data-view="history"]');
  await page.waitForTimeout(400);
  const historyCheck0 = await page.evaluate(() => ({
    cold: document.getElementById('coldRecords').textContent.replace(/\s+/g, ' ').trim(),
    items: document.querySelectorAll('#historyList .history-item').length
  }));
  console.log('PRODUCT_OFFLINE_JSON_START');
  console.log(JSON.stringify({ validation, preview, inviteCheck, fundingCheck, draftCheck, joinCheck: joinCheck0,
    historyCheck: historyCheck0, overflow, consoleErrors: errors, trips: s0.trips }, null, 2));
  console.log('PRODUCT_OFFLINE_JSON_END');
  await browser.close();
  server.close();
  process.exit(0);
}
let s = await waitFor('escrow funded, driver assigned',
  (x) => x.activeFlowState === 'assigned' || (x.activeFlowState === 'draft' && x.trips[0] && x.trips[0].error));
if (s.activeFlowState !== 'assigned') throw new Error('funding failed, draft saved: ' + JSON.stringify(s.trips[0].error));
// Start gate: hours cannot settle until the logger seal is confirmed.
const sealGate = await page.evaluate(() => ({
  submitDisabled: document.getElementById('submitHourBtn').disabled,
  sealVisible: !document.getElementById('sealBtn').hidden
}));
await page.click('#sealBtn');
await page.waitForTimeout(300);
const tripCode = await page.inputValue('#wsCode');

// Driver joins by trip code on the same device.
await page.click('[data-view="join"]');
await page.fill('#joinCode', tripCode);
await page.click('#joinBtn');
await page.waitForTimeout(500);
const joinCheck = await page.evaluate(() => ({
  status: document.getElementById('wsStatus').textContent,
  driverMeta: document.getElementById('driverMeta').textContent.replace(/\s+/g, ' ').trim()
}));

// Hour 1 warm (cooling off) refunds. Hour 2 warm at the border: dwell
// attestation forgives it and the slice pays the driver. Then a dispute
// pauses settlement on-chain, trader resolves, cooling on, run the rest.
await page.click('#coolingBtn');
await page.click('#submitHourBtn');
s = await waitFor('hour 1 settled', (x) => x.trips[0].settled.length === 1);
await page.click('#dwellBtn');
await page.click('#submitHourBtn');
s = await waitFor('hour 2 dwell settled', (x) => x.trips[0].settled.length === 2);
const dwellCheck = await page.evaluate(() => ({
  row: window.__chillpayProduct.summary().trips[0].settled[1],
  activity: document.getElementById('activityFeed').textContent.replace(/\s+/g, ' ').trim().slice(0, 400)
}));
await page.click('#disputeBtn');
s = await waitFor('dispute open', (x) => x.trips[0].disputeOpen === true);
await page.click('#resolveBtn');
s = await waitFor('dispute resolved', (x) => x.trips[0].disputeOpen === false);
await page.click('#coolingBtn');
await page.click('#runRestBtn');
s = await waitFor('trip settled with read-back',
  (x) => x.activeStatus === 'settled' && x.trips[0].readBack);
// Driver payout: withdraw earned slices (simulated anchor cash-out).
const payoutCheck = await page.evaluate(() => ({
  payout: document.getElementById('driverPayoutBody').textContent.replace(/\s+/g, ' ').trim(),
  withdrawVisible: !document.getElementById('withdrawBtn').hidden
}));
await page.click('#withdrawBtn');
await page.waitForTimeout(400);
const withdrawCheck = await page.evaluate(() => ({
  status: document.getElementById('wsStatus').textContent,
  withdrawals: window.__chillpayProduct.summary().withdrawals,
  balance: window.__chillpayProduct.summary().traderBalanceNaira
}));
await page.evaluate(() => document.getElementById('workspace').scrollIntoView());
await page.waitForTimeout(600);
await page.screenshot({ path: join(root, 'screenshots/product-390-workspace.png') });
await page.setViewportSize({ width: 1280, height: 900 });
await page.waitForTimeout(500);
overflow.workspace1280 = await page.evaluate(() =>
  document.documentElement.scrollWidth - window.innerWidth);
await page.screenshot({ path: join(root, 'screenshots/product-1280-workspace.png') });
await page.setViewportSize({ width: 390, height: 844 });

// History shows the cold-hours record.
await page.click('[data-view="history"]');
await page.waitForTimeout(400);
const historyCheck = await page.evaluate(() => ({
  cold: document.getElementById('coldRecords').textContent.replace(/\s+/g, ' ').trim(),
  items: document.querySelectorAll('#historyList .history-item').length
}));

// Second trip: create, then cancel before start on-chain.
await page.click('[data-view="new"]');
await page.fill('input[name="hours"]', '2');
await page.fill('input[name="fareNaira"]', '20000');
await page.click('#createBtn');
await waitFor('second invitation', (x) => x.trips.length === 2 && x.activeFlowState === 'invited');
await page.click('#acceptBtn');
await waitFor('second accepted', (x) => x.activeFlowState === 'accepted');
// Wallet is short after trip one, so the insufficient-balance top-up shows.
const shortfallCheck = await page.evaluate(() => ({
  topupVisible: !!document.getElementById('fundTopupBtn'),
  funding: document.getElementById('fundingBody').textContent.replace(/\s+/g, ' ').trim()
}));
if (shortfallCheck.topupVisible) {
  await page.click('#fundTopupBtn');
  await page.waitForTimeout(1500);
}
await page.click('#confirmLockBtn');
s = await waitFor('second trip assigned', (x) => x.trips.length === 2 && (x.activeFlowState === 'assigned' || (x.activeFlowState === 'draft' && x.trips[0].error)));
await page.click('#cancelBtn');
s = await waitFor('second trip cancelled with read-back',
  (x) => x.activeStatus === 'cancelled' && x.trips[0].readBack);

console.log('PRODUCT_JSON_START');
console.log(JSON.stringify({ validation, preview, inviteCheck, fundingCheck, sealGate, dwellCheck,
  joinCheck, payoutCheck, withdrawCheck, historyCheck, shortfallCheck, overflow,
  consoleErrors: errors, trips: s.trips }, null, 2));
console.log('PRODUCT_JSON_END');
await browser.close();
server.close();

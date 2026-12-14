// Drive the real ChillPay UI headlessly through one live testnet trip.
// Serves the folder, presses Start, switches cooling off mid-trip, waits for
// the proof panel to reach done/partial/local, prints proof JSON.
// Playwright lives in ~/workspace/tools/pw-verify (not a repo dependency).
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
await new Promise((r) => server.listen(4174, r));

// This VM egresses through a TLS-intercepting proxy; a real judge's browser
// needs none of this. Honour env proxy + CA for the headless run only.
const proxyUrl = process.env.https_proxy || process.env.HTTPS_PROXY;
let proxy;
if (proxyUrl) {
  const u = new URL(proxyUrl);
  proxy = { server: u.protocol + '//' + u.host, bypass: 'localhost,127.0.0.1' };
  if (u.username) { proxy.username = decodeURIComponent(u.username); proxy.password = decodeURIComponent(u.password); }
}
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));

// Serve app files via route fulfillment: this VM's proxy otherwise swallows
// localhost. External Stellar traffic still goes through the proxy.
await page.route('http://127.0.0.1:4174/**', async (route) => {
  const url = new URL(route.request().url());
  const path = normalize(join(root, url.pathname === '/' ? 'index.html' : url.pathname));
  try {
    const body = await readFile(path);
    await route.fulfill({ body, contentType: types[extname(path)] || 'application/octet-stream' });
  } catch { await route.fulfill({ status: 404, body: '' }); }
});
// Chromium cannot auth to this VM's egress proxy (ERR_TUNNEL_CONNECTION_FAILED)
// while Node fetch can. Relay ONLY the two Stellar endpoints through Node;
// the browser still generates keys, signs logger batches, and builds/signs
// every transaction. A real judge's browser talks to Stellar directly.
for (const pattern of ['https://friendbot.stellar.org/**', 'https://soroban-testnet.stellar.org/**']) {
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
await page.goto('http://127.0.0.1:4174/', { waitUntil: 'load' });
await page.click('#startBtn');
await page.waitForTimeout(6000); // ~2.4 scene hours in
await page.click('#coolBtn');   // driver switches cooling off: warm refund expected
await page.waitForTimeout(7000);
const coolText = await page.textContent('#coolBtn');
if (/OFF/.test(coolText)) await page.click('#coolBtn'); // cooling back on

// Wait for proof to settle: done, or honest partial/local.
let proof;
for (let i = 0; i < 90; i++) {
  proof = await page.evaluate(() => window.__chillpay.proof());
  if (['done', 'partial', 'local'].includes(proof.phase)) break;
  await page.waitForTimeout(2000);
}
await page.screenshot({ path: join(root, 'screenshots/chillpay-live-390.png'), fullPage: true });
console.log('PROOF_JSON_START');
console.log(JSON.stringify({ proof, consoleErrors: errors }, null, 2));
console.log('PROOF_JSON_END');
await browser.close();
server.close();

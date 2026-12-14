// Deploy ChillPay contract v2 to Stellar testnet and run a full
// Lagos-to-Accra product trip in Circle testnet USDC:
// trustlines, path-payment USDC purchase, escrow lock, cold hours,
// one warm refund, one border-dwell forgiven warm hour, dispute
// raise/resolve pause, settle, get_trip read-back.
// TESTNET ONLY, fresh friendbot keys, secrets never printed.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as StellarSdk from '@stellar/stellar-sdk';
const require = createRequire(import.meta.url);
const { createLogger } = require('../src/logger.js');
const crypto = require('node:crypto');

const RPC = 'https://soroban-testnet.stellar.org';
const HORIZON = 'https://horizon-testnet.stellar.org';
const PASSPHRASE = StellarSdk.Networks.TESTNET;
const server = new StellarSdk.rpc.Server(RPC);
const USDC = new StellarSdk.Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5');
const USDC_SAC = USDC.contractId(PASSPHRASE);
const TOTAL = 533333333n; // 53.3333333 USDC = NGN 80,000 at simulated 1500 NGN/USDC
const TOTAL_STR = '53.3333333';

const trader = StellarSdk.Keypair.random();
const driver = StellarSdk.Keypair.random();
const logger = createLogger();
// Border authority simulator key (Ed25519), labelled as such.
const border = crypto.generateKeyPairSync('ed25519');
const borderPubRaw = border.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);

async function friendbot(addr) {
  const r = await fetch('https://friendbot.stellar.org/?addr=' + addr);
  if (!r.ok) throw new Error('friendbot ' + r.status);
}
async function submit(tx, signer) {
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(signer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === 'ERROR') throw new Error('send failed ' + JSON.stringify(sent.errorResult || sent));
  let res = await server.getTransaction(sent.hash);
  for (let i = 0; i < 40 && res.status === 'NOT_FOUND'; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    res = await server.getTransaction(sent.hash);
  }
  if (res.status !== 'SUCCESS') throw new Error('tx ' + sent.hash + ' ' + res.status);
  return { hash: sent.hash, res };
}
async function classic(ops, signer) {
  // Classic ops (changeTrust, path payment) go through Horizon; Soroban RPC
  // prepareTransaction rejects them as unsupported.
  const account = await server.getAccount(signer.publicKey());
  const b = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE });
  ops.forEach((op) => b.addOperation(op));
  const tx = b.setTimeout(120).build();
  tx.sign(signer);
  const r = await fetch(HORIZON + '/transactions', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'tx=' + encodeURIComponent(tx.toEnvelope().toXDR('base64')),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('horizon submit ' + r.status + ' ' + JSON.stringify(j.extras || j).slice(0, 400));
  return { hash: j.hash, res: j };
}
async function invoke(contractId, method, args, signer) {
  const account = await server.getAccount(signer.publicKey());
  const tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
    .addOperation(new StellarSdk.Contract(contractId).call(method, ...args)).setTimeout(120).build();
  const { hash, res } = await submit(tx, signer);
  return { hash, value: res.returnValue ? StellarSdk.scValToNative(res.returnValue) : null };
}
const addr = (a) => StellarSdk.Address.fromString(a).toScVal();
const u32 = (n) => StellarSdk.nativeToScVal(n, { type: 'u32' });
const u64 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: 'u64' });
const i32 = (n) => StellarSdk.nativeToScVal(n, { type: 'i32' });
const i128 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: 'i128' });
const bytes = (buf) => StellarSdk.xdr.ScVal.scvBytes(buf);
const reading = (t, m) => StellarSdk.xdr.ScVal.scvMap([
  new StellarSdk.xdr.ScMapEntry({ key: StellarSdk.xdr.ScVal.scvSymbol('minutes'), val: u32(m) }),
  new StellarSdk.xdr.ScMapEntry({ key: StellarSdk.xdr.ScVal.scvSymbol('temp_c_x10'), val: i32(t) }),
]);

await friendbot(trader.publicKey());
await friendbot(driver.publicKey());
console.log('trader', trader.publicKey());
console.log('driver', driver.publicKey());
console.log('usdc SAC', USDC_SAC);

// Trustlines both sides (contract custody needs none).
const trustTrader = await classic([StellarSdk.Operation.changeTrust({ asset: USDC })], trader);
const trustDriver = await classic([StellarSdk.Operation.changeTrust({ asset: USDC })], driver);
console.log('trustline trader', trustTrader.hash, 'driver', trustDriver.hash);

// Buy escrow USDC with testnet XLM via strict-receive path, capped.
const quoteUrl = HORIZON + '/paths/strict-receive?destination_asset_type=credit_alphanum4' +
  '&destination_asset_code=USDC&destination_asset_issuer=' + USDC.issuer +
  '&destination_amount=' + TOTAL_STR + '&source_assets=native';
const quote = await (await fetch(quoteUrl)).json();
const rec = quote._embedded.records[0];
if (!rec) throw new Error('no USDC path liquidity');
const sendMax = (Number(rec.source_amount) * 1.05).toFixed(7);
console.log('path quote XLM', rec.source_amount, 'sendMax', sendMax);
const buy = await classic([StellarSdk.Operation.pathPaymentStrictReceive({
  sendAsset: StellarSdk.Asset.native(), sendMax,
  destination: trader.publicKey(), destAsset: USDC, destAmount: TOTAL_STR,
  path: (rec.path || []).map((p) => p.asset_type === 'native' ? StellarSdk.Asset.native()
    : new StellarSdk.Asset(p.asset_code, p.asset_issuer)),
})], trader);
console.log('buy USDC tx', buy.hash);

// Deploy v2 wasm.
const wasm = readFileSync(new URL('../contracts/chillpay/target/wasm32v1-none/release/chillpay.wasm', import.meta.url));
let account = await server.getAccount(trader.publicKey());
let tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
  .addOperation(StellarSdk.Operation.uploadContractWasm({ wasm })).setTimeout(120).build();
const upload = await submit(tx, trader);
const wasmHash = upload.res.returnValue.bytes();
account = await server.getAccount(trader.publicKey());
tx = new StellarSdk.TransactionBuilder(account, { fee: StellarSdk.BASE_FEE, networkPassphrase: PASSPHRASE })
  .addOperation(StellarSdk.Operation.createCustomContract({
    address: StellarSdk.Address.fromString(trader.publicKey()), wasmHash })).setTimeout(120).build();
const deploy = await submit(tx, trader);
const contractId = StellarSdk.Address.fromScVal(deploy.res.returnValue).toString();
console.log('upload', upload.hash, 'wasm', wasmHash.toString('hex'));
console.log('deploy', deploy.hash, 'contract', contractId);

const create = await invoke(contractId, 'create_trip', [
  addr(trader.publicKey()), addr(driver.publicKey()),
  bytes(Buffer.from(logger.publicKeyRawHex, 'hex')), addr(USDC_SAC),
  i128(TOTAL), u32(8), i32(40), u32(2500),
  bytes(borderPubRaw), u32(720),
], trader);
const tripId = Number(create.value);
console.log('create_trip', create.hash, 'trip', tripId);

// Hours: 0 cold, 1 warm refund, 2 warm but 60m border dwell forgiven,
// dispute pause before hour 3, resolve, 3-7 cold.
const hours = [];
async function settle(hour, tempCx10, dwell) {
  const readings = [{ tempCx10, minutes: 60 }];
  const signed = logger.signHour(String(tripId), hour, readings);
  const borderSig = dwell > 0
    ? crypto.sign(null, Buffer.from('chillpay-dwell/v1|' + tripId + '|' + hour + '|' + dwell, 'utf8'), border.privateKey)
    : Buffer.alloc(64);
  const out = await invoke(contractId, 'submit_readings', [
    u64(tripId), u32(hour), u64(signed.seq),
    StellarSdk.xdr.ScVal.scvVec(readings.map((r) => reading(r.tempCx10, r.minutes))),
    bytes(Buffer.from(signed.signatureHex, 'hex')), u32(dwell), bytes(borderSig),
  ], trader);
  console.log('hour', hour, 'temp', tempCx10 / 10, 'dwell', dwell, 'tx', out.hash,
    'paid/refunded', out.value.map(String).join('/'));
  hours.push({ hour, tempCx10, dwellMinutes: dwell, tx: out.hash,
    driverPaid: String(out.value[0]), traderRefunded: String(out.value[1]) });
}
await settle(0, 20, 0);
await settle(1, 140, 0);
await settle(2, 140, 60);
const dispute = await invoke(contractId, 'raise_dispute', [u64(tripId), addr(driver.publicKey())], driver);
console.log('raise_dispute', dispute.hash);
const resolve = await invoke(contractId, 'resolve_dispute', [u64(tripId)], trader);
console.log('resolve_dispute', resolve.hash);
for (let h = 3; h < 8; h++) await settle(h, 20, 0);

const final = await invoke(contractId, 'get_trip', [u64(tripId)], trader);
console.log('PROOF_JSON_START');
console.log(JSON.stringify({
  network: 'testnet', contractId, wasmHash: wasmHash.toString('hex'),
  uploadTx: upload.hash, deployTx: deploy.hash,
  usdcIssuer: USDC.issuer, usdcSac: USDC_SAC,
  trader: trader.publicKey(), driver: driver.publicKey(),
  trustlineTraderTx: trustTrader.hash, trustlineDriverTx: trustDriver.hash,
  buyUsdcTx: buy.hash, pathQuoteXlm: rec.source_amount, sendMaxXlm: sendMax,
  createTx: create.hash, tripId, totalBaseUnits: String(TOTAL),
  disputeTx: dispute.hash, resolveTx: resolve.hash, hours,
  finalTrip: JSON.stringify(final.value, (k, v) => (typeof v === 'bigint' ? String(v) : v)),
}, null, 2));
console.log('PROOF_JSON_END');

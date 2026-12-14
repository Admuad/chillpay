// ChillPay testnet spike: deploy contract, run one 8-hour trip, print proof.
// TESTNET ONLY. Keys are fresh friendbot-funded testnet identities created by
// `stellar keys generate` under ~/workspace/toolchains/stellar-config (outside
// this repo). The stellar CLI cannot reach RPC through this VM's egress proxy
// (rustls ignores the proxy CA), so deployment goes through the JS SDK, which
// honours NODE_USE_ENV_PROXY + NODE_EXTRA_CA_CERTS.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import * as StellarSdk from '@stellar/stellar-sdk';

const require = createRequire(import.meta.url);
const { createLogger } = require('../src/logger.js');

const RPC = 'https://soroban-testnet.stellar.org';
const PASSPHRASE = StellarSdk.Networks.TESTNET;
const server = new StellarSdk.rpc.Server(RPC);
const CONFIG = process.env.HOME + '/workspace/toolchains/stellar-config/stellar/identity';

function loadKey(alias) {
  // Secret stays in-process, never printed or written to this repo.
  const { execFileSync } = require('node:child_process');
  const secret = execFileSync(
    process.env.HOME + '/workspace/toolchains/stellar/stellar',
    ['keys', 'secret', alias],
    { env: { ...process.env, XDG_CONFIG_HOME: process.env.HOME + '/workspace/toolchains/stellar-config' }, encoding: 'utf8' }
  ).trim();
  return StellarSdk.Keypair.fromSecret(secret);
}
const trader = loadKey('chillpay-trader');
const driver = loadKey('chillpay-driver');
console.log('trader', trader.publicKey());
console.log('driver', driver.publicKey());

async function submit(tx, signer) {
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(signer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === 'ERROR') throw new Error('send failed: ' + JSON.stringify(sent));
  let res = await server.getTransaction(sent.hash);
  for (let i = 0; i < 30 && res.status === 'NOT_FOUND'; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    res = await server.getTransaction(sent.hash);
  }
  if (res.status !== 'SUCCESS') throw new Error(`tx ${sent.hash} status ${res.status}`);
  return { hash: sent.hash, res };
}

async function invoke(contractId, method, args, signer) {
  const account = await server.getAccount(signer.publicKey());
  const contract = new StellarSdk.Contract(contractId);
  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: StellarSdk.BASE_FEE,
    networkPassphrase: PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(120)
    .build();
  const { hash, res } = await submit(tx, signer);
  const value = res.returnValue ? StellarSdk.scValToNative(res.returnValue) : null;
  return { hash, value };
}

const addr = (a) => StellarSdk.Address.fromString(a).toScVal();
const u32 = (n) => StellarSdk.nativeToScVal(n, { type: 'u32' });
const u64 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: 'u64' });
const i32 = (n) => StellarSdk.nativeToScVal(n, { type: 'i32' });
const i128 = (n) => StellarSdk.nativeToScVal(BigInt(n), { type: 'i128' });
const bytes = (buf) => StellarSdk.xdr.ScVal.scvBytes(buf);
const reading = (tempCx10, minutes) =>
  StellarSdk.xdr.ScVal.scvMap([
    new StellarSdk.xdr.ScMapEntry({
      key: StellarSdk.xdr.ScVal.scvSymbol('minutes'),
      val: u32(minutes),
    }),
    new StellarSdk.xdr.ScMapEntry({
      key: StellarSdk.xdr.ScVal.scvSymbol('temp_c_x10'),
      val: i32(tempCx10),
    }),
  ]);

// 1. Upload wasm + deploy
const wasm = readFileSync(
  new URL('../contracts/chillpay/target/wasm32v1-none/release/chillpay.wasm', import.meta.url)
);
let account = await server.getAccount(trader.publicKey());
let tx = new StellarSdk.TransactionBuilder(account, {
  fee: StellarSdk.BASE_FEE,
  networkPassphrase: PASSPHRASE,
})
  .addOperation(StellarSdk.Operation.uploadContractWasm({ wasm }))
  .setTimeout(120)
  .build();
const upload = await submit(tx, trader);
const wasmHash = upload.res.returnValue.bytes();
console.log('upload tx', upload.hash, 'wasm hash', wasmHash.toString('hex'));

account = await server.getAccount(trader.publicKey());
tx = new StellarSdk.TransactionBuilder(account, {
  fee: StellarSdk.BASE_FEE,
  networkPassphrase: PASSPHRASE,
})
  .addOperation(
    StellarSdk.Operation.createCustomContract({
      address: StellarSdk.Address.fromString(trader.publicKey()),
      wasmHash,
    })
  )
  .setTimeout(120)
  .build();
const deploy = await submit(tx, trader);
const contractId = StellarSdk.Address.fromScVal(deploy.res.returnValue).toString();
console.log('deploy tx', deploy.hash);
console.log('contract', contractId);

// 2. Create trip: 8 XLM locked, 8 hours, 4.0C threshold, 25% grace, native XLM SAC
const logger = createLogger();
const nativeSac = StellarSdk.Asset.native().contractId(PASSPHRASE);
console.log('native SAC', nativeSac);
console.log('logger pubkey', logger.publicKeyRawHex);
const create = await invoke(
  contractId,
  'create_trip',
  [
    addr(trader.publicKey()),
    addr(driver.publicKey()),
    bytes(Buffer.from(logger.publicKeyRawHex, 'hex')),
    addr(nativeSac),
    i128(80_000_000),
    u32(8),
    i32(40),
    u32(2500),
  ],
  trader
);
const tripId = Number(create.value);
console.log('create_trip tx', create.hash, 'trip_id', tripId);

// 3. Settle 8 hours: cold except hour 3 warm (cooling off)
const hours = [];
for (let hour = 0; hour < 8; hour++) {
  const readings =
    hour === 3 ? [{ tempCx10: 140, minutes: 60 }] : [{ tempCx10: 20, minutes: 60 }];
  const signed = logger.signHour(String(tripId), hour, readings);
  const out = await invoke(
    contractId,
    'submit_readings',
    [
      u64(tripId),
      u32(hour),
      u64(signed.seq),
      StellarSdk.xdr.ScVal.scvVec(readings.map((r) => reading(r.tempCx10, r.minutes))),
      bytes(Buffer.from(signed.signatureHex, 'hex')),
    ],
    trader // relayer; verdict computed on-chain from signed readings
  );
  console.log(`hour ${hour}`, hour === 3 ? 'warm' : 'cold', 'tx', out.hash, 'paid/refunded', out.value.map(String).join('/'));
  hours.push({ hour, verdict: hour === 3 ? 'warm' : 'cold', tx: out.hash, driverPaid: String(out.value[0]), traderRefunded: String(out.value[1]) });
}

// 4. Final state
const final = await invoke(contractId, 'get_trip', [u64(tripId)], trader).catch(() => null);
console.log('PROOF_JSON_START');
console.log(JSON.stringify({
  network: 'testnet',
  contractId,
  wasmHash: wasmHash.toString('hex'),
  uploadTx: upload.hash,
  deployTx: deploy.hash,
  createTx: create.hash,
  tripId,
  trader: trader.publicKey(),
  driver: driver.publicKey(),
  loggerPubkey: logger.publicKeyRawHex,
  token: nativeSac,
  totalStroops: '80000000',
  hours,
  finalTrip: final ? JSON.stringify(final.value, (k, v) => (typeof v === 'bigint' ? String(v) : v)) : null,
}, null, 2));
console.log('PROOF_JSON_END');

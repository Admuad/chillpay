'use strict';
const test = require('node:test');
const assert = require('node:assert');
const wiring = require('../src/wiring.js');
const logger = require('../src/logger.js');

test('canonical form matches src/logger.js exactly', () => {
  const batch = { tripId: '7', hour: 3, seq: 3, readings: [{ tempCx10: 140, minutes: 60 }] };
  assert.strictEqual(wiring.canonicalBatch(batch), logger.canonicalBatch(batch));
  const multi = { tripId: '12', hour: 0, seq: 0, readings: [{ tempCx10: 20, minutes: 10 }, { tempCx10: -5, minutes: 50 }] };
  assert.strictEqual(wiring.canonicalBatch(multi), 'chillpay/v1|12|0|0|20:10,-5:50');
  assert.strictEqual(wiring.canonicalBatch(multi), logger.canonicalBatch(multi));
});

test('canonical form rejects float temperatures and bad hours', () => {
  assert.throws(() => wiring.canonicalBatch({ tripId: '1', hour: 0, seq: 0, readings: [{ tempCx10: 2.5, minutes: 60 }] }));
  assert.throws(() => wiring.canonicalBatch({ tripId: '1', hour: -1, seq: 0, readings: [{ tempCx10: 20, minutes: 60 }] }));
  assert.throws(() => wiring.canonicalBatch({ tripId: '', hour: 0, seq: 0, readings: [{ tempCx10: 20, minutes: 60 }] }));
});

test('scene readings convert to integer tenths once', () => {
  assert.deepStrictEqual(
    wiring.toContractReadings([{ tempC: 2.04, minutes: 10 }, { tempC: 14.06, minutes: 10 }]),
    [{ tempCx10: 20, minutes: 10 }, { tempCx10: 141, minutes: 10 }]
  );
});

test('explorer URLs are testnet and validate hashes', () => {
  const h = 'cb7d8567eb1e7fef03660981acc53cd23a51e3d074487e0f269e691bdecc2b75';
  assert.strictEqual(wiring.explorerTxUrl(h), 'https://stellar.expert/explorer/testnet/tx/' + h);
  assert.throws(() => wiring.explorerTxUrl('not-a-hash'));
  assert.strictEqual(
    wiring.explorerContractUrl(),
    'https://stellar.expert/explorer/testnet/contract/' + wiring.CONTRACT_ID
  );
});

test('formatting: short hash, short address, XLM amounts', () => {
  assert.strictEqual(wiring.shortHash('cb7d8567eb1e7fef03660981acc53cd23a51e3d074487e0f269e691bdecc2b75'), 'cb7d85…2b75');
  assert.strictEqual(wiring.formatXlm(80000000), '8 XLM');
  assert.strictEqual(wiring.formatXlm(10000000), '1 XLM');
  assert.strictEqual(wiring.formatXlm(2500000), '0.25 XLM');
});

test('proof state machine: happy live path keeps only confirmed hashes', () => {
  let s = wiring.initialProof(8);
  assert.strictEqual(s.phase, 'idle');
  s = wiring.reduceProof(s, { type: 'funding', trader: 'GTRADER', driver: 'GDRIVER' });
  s = wiring.reduceProof(s, { type: 'locking' });
  s = wiring.reduceProof(s, { type: 'locked', tripId: 9, createTx: 'a'.repeat(64) });
  assert.strictEqual(s.phase, 'live');
  s = wiring.reduceProof(s, { type: 'hour-pending', hour: 0 });
  assert.strictEqual(s.hours[0].tx, null);
  s = wiring.reduceProof(s, { type: 'hour-confirmed', hour: 0, tx: 'b'.repeat(64), driverPaid: '10000000', traderRefunded: '0' });
  s = wiring.reduceProof(s, { type: 'done' });
  assert.strictEqual(s.phase, 'done');
  assert.strictEqual(s.hours[0].status, 'confirmed');
});

test('proof state machine: total failure goes local with no hashes', () => {
  let s = wiring.initialProof(8);
  s = wiring.reduceProof(s, { type: 'funding', trader: 'G', driver: 'G' });
  s = wiring.reduceProof(s, { type: 'failed', error: 'friendbot unreachable' });
  assert.strictEqual(s.phase, 'local');
  assert.ok(s.hours.every((h) => h.tx === null && h.status === 'local'));
  assert.match(s.message, /No hashes invented/);
});

test('proof state machine: partial failure keeps confirmed, marks rest local', () => {
  let s = wiring.initialProof(8);
  s = wiring.reduceProof(s, { type: 'locked', tripId: 3, createTx: 'a'.repeat(64) });
  s = wiring.reduceProof(s, { type: 'hour-confirmed', hour: 0, tx: 'b'.repeat(64), driverPaid: '10000000', traderRefunded: '0' });
  s = wiring.reduceProof(s, { type: 'hour-pending', hour: 1 });
  s = wiring.reduceProof(s, { type: 'failed', error: 'RPC timeout' });
  assert.strictEqual(s.phase, 'partial');
  assert.strictEqual(s.hours[0].status, 'confirmed');
  assert.strictEqual(s.hours[1].status, 'local');
  assert.strictEqual(s.hours[1].tx, null);
  // done after failure must not overwrite the honest partial state
  s = wiring.reduceProof(s, { type: 'done' });
  assert.strictEqual(s.phase, 'partial');
});

test('dwell canonical form matches contract v2 and USDC formatting', () => {
  assert.strictEqual(wiring.dwellCanonical(3, 5, 45), 'chillpay-dwell/v1|3|5|45');
  assert.strictEqual(wiring.formatUsdc(533333333), '53.3333333 USDC');
  assert.strictEqual(wiring.USDC_SAC, 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA');
  assert.notStrictEqual(wiring.CONTRACT_ID, wiring.SHOWCASE_CONTRACT_ID);
});

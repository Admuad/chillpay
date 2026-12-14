'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('../src/product.js');

const good = {
  traderName: 'Mama Ngozi', driverName: 'Ibrahim', from: 'Lagos', to: 'Accra',
  cargo: 'Fresh fish, crate 07', thresholdC: 4, hours: 8, fareNaira: 80000, graceMinutes: 15
};

test('validation accepts a normal trip and derives contract terms', () => {
  const r = P.validateTripInput(good);
  assert.equal(r.ok, true);
  assert.equal(r.value.thresholdCx10, 40);
  assert.equal(r.value.graceBps, 2500);
  assert.equal(r.value.totalStroops, 533333333); // 53.3333333 USDC at simulated 1500 NGN/USDC
  assert.equal(r.value.corridorId, 'lagos-accra');
});

test('validation gives plain errors for every bad field', () => {
  const r = P.validateTripInput({
    traderName: ' ', driverName: '', from: 'Lagos', to: 'lagos', cargo: '',
    thresholdC: 99, hours: 0, fareNaira: 12.5, graceMinutes: 7
  });
  assert.equal(r.ok, false);
  for (const k of ['traderName', 'driverName', 'to', 'cargo', 'thresholdC', 'hours', 'fareNaira', 'graceMinutes']) {
    assert.ok(r.errors[k], k + ' should have an error');
    assert.ok(!r.errors[k].includes('—'), 'no em dash in copy');
  }
});

test('validation trims and bounds hours, fare and threshold', () => {
  assert.equal(P.validateTripInput({ ...good, hours: 73 }).ok, false);
  assert.equal(P.validateTripInput({ ...good, hours: 36 }).ok, true); // multi-day corridor
  assert.equal(P.validateTripInput({ ...good, corridorId: 'lagos-cotonou' }).ok, false);
  assert.equal(P.validateTripInput({ ...good, fareNaira: 4999 }).ok, false);
  assert.equal(P.validateTripInput({ ...good, thresholdC: -5 }).ok, true);
  const r = P.validateTripInput({ ...good, traderName: '  Mama   Ngozi ' });
  assert.equal(r.value.traderName, 'Mama Ngozi');
});

test('slice preview conserves fare and stroops, remainder first', () => {
  const v = P.validateTripInput({ ...good, hours: 3, fareNaira: 10000 }).value;
  const slices = P.previewSlices(v);
  assert.equal(slices.length, 3);
  assert.equal(Math.round(slices.reduce((s, x) => s + x.naira, 0) * 100), 1000000);
  assert.equal(slices.reduce((s, x) => s + x.stroops, 0), v.totalStroops);
  assert.ok(slices[0].stroops >= slices[2].stroops);
});

test('fare converts at simulated 1500 NGN per USDC and round-trips', () => {
  assert.equal(P.fareToStroops(1500), 10000000);
  assert.equal(P.fareToStroops(45000), 300000000);
  assert.equal(P.stroopsToNaira(45000000, 90000, 90000000), 45000);
});

test('trip code round-trips public terms and carries no secrets', () => {
  const trip = { ...P.validateTripInput(good).value, onchainTripId: 7,
    traderAddr: 'GTRADER', driverAddr: 'GDRIVER', loggerPubkeyHex: 'a41f9c02' + '00'.repeat(28),
    createTx: 'ab'.repeat(32), createdAt: '2026-12-14T22:00:00.000Z',
    traderSecret: 'SHOULD-NOT-APPEAR', loggerSecret: 'ALSO-NOT' };
  const code = P.encodeTripCode(trip);
  assert.ok(code.startsWith('CP1-'));
  const back = P.decodeTripCode(code);
  assert.equal(back.traderName, 'Mama Ngozi');
  assert.equal(back.onchainTripId, 7);
  assert.equal(back.totalStroops, 533333333);
  assert.equal(back.corridorId, 'lagos-accra');
  assert.equal(back.traderSecret, undefined);
  assert.ok(!code.includes('SHOULD'));
});

test('trip code rejects typos and garbage with plain errors', () => {
  const code = P.encodeTripCode(P.validateTripInput(good).value);
  const tampered = code.slice(0, 10) + (code[10] === 'A' ? 'B' : 'A') + code.slice(11);
  assert.throws(() => P.decodeTripCode(tampered), /typo|could not be read/);
  assert.throws(() => P.decodeTripCode('hello'), /does not look right/);
  assert.throws(() => P.decodeTripCode(''), /does not look right/);
});

test('logger fingerprint is short, grouped and stable', () => {
  assert.equal(P.loggerFingerprint('a41f9c02deadbeef'), 'A41F-9C02');
  assert.throws(() => P.loggerFingerprint('ab'), /too short/);
});

test('simulator readings: cooling cold, off warm, always 60 minutes', () => {
  const cold = P.readingsForHour({ cooling: true, thresholdC: 4, hour: 0 });
  const warm = P.readingsForHour({ cooling: false, thresholdC: 4, hour: 0 });
  assert.equal(cold.reduce((s, r) => s + r.minutes, 0), 60);
  assert.ok(cold.every((r) => r.tempC <= 4));
  assert.ok(warm.every((r) => r.tempC > 4));
  assert.equal(P.hourVerdict(cold, 4, 15), 'cold');
  assert.equal(P.hourVerdict(warm, 4, 15), 'warm');
  const mixed = [{ tempC: 2, minutes: 30 }, { tempC: 12, minutes: 30 }];
  assert.equal(P.hourVerdict(mixed, 4, 15), 'partial');
  assert.equal(P.hourVerdict([{ tempC: 2, minutes: 50 }, { tempC: 12, minutes: 10 }], 4, 15), 'cold');
});

function settledTrip(driverName, verdicts) {
  return {
    localId: driverName + verdicts.join(''), driverName, traderName: 'Mama Ngozi',
    from: 'Lagos', to: 'Accra', cargo: 'Fish', hours: verdicts.length,
    fareNaira: 80000, totalStroops: 80000000, status: 'settled',
    settled: verdicts.map((verdict, hour) => ({
      hour, verdict, tx: 'ab'.repeat(32),
      driverPaidStroops: verdict === 'cold' ? 10000000 : 0,
      traderRefundedStroops: verdict === 'cold' ? 0 : 10000000
    }))
  };
}

test('history upsert replaces by localId and keeps newest first', () => {
  let list = P.upsertTrip([], { localId: 'a' });
  list = P.upsertTrip(list, { localId: 'b' });
  list = P.upsertTrip(list, { localId: 'a', status: 'settled' });
  assert.deepEqual(list.map((t) => t.localId), ['a', 'b']);
  assert.equal(list[0].status, 'settled');
});

test('trip totals and cold record aggregate per driver', () => {
  const trips = [settledTrip('Ibrahim', ['cold', 'cold', 'warm']),
                 settledTrip('Ibrahim', ['cold', 'partial']),
                 settledTrip('Sule', ['warm'])];
  const totals = P.tripTotals(trips[0]);
  assert.equal(totals.driverPaidStroops, 20000000);
  assert.equal(totals.traderRefundedStroops, 10000000);
  assert.equal(totals.coldHours, 2);
  const records = P.coldRecordByDriver(trips);
  assert.equal(records[0].driverName, 'Ibrahim');
  assert.equal(records[0].trips, 2);
  assert.equal(records[0].coldHours, 3);
  assert.equal(records[0].settledHours, 5);
  assert.equal(records[0].coldRate, 0.6);
  assert.equal(records[1].coldRate, 0);
});

test('cancelled trip totals refund everything, pay nothing', () => {
  const t = P.tripTotals({ status: 'cancelled', totalStroops: 80000000, settled: [] });
  assert.equal(t.traderRefundedStroops, 80000000);
  assert.equal(t.driverPaidStroops, 0);
  assert.equal(t.lockedStroops, 0);
});

test('receipt text carries terms, totals and hashes, no em dash', () => {
  const trip = { ...settledTrip('Ibrahim', ['cold', 'warm']), onchainTripId: 9, createTx: 'cd'.repeat(32) };
  const text = P.receiptText(trip);
  assert.ok(text.includes('Lagos to Accra'));
  assert.ok(text.includes('Stellar testnet trip #9'));
  assert.ok(text.includes('Hour 1 cold'));
  assert.ok(!text.includes('—'));
});

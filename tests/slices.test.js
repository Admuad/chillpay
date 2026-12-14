'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { splitSlices, evaluateHour, settleTrip } = require('../src/slices.js');

const coldHour = [{ tempC: 2, minutes: 60 }];
const warmHour = [{ tempC: 14, minutes: 60 }];

test('cold hour pays driver in full', () => {
  const r = evaluateHour(1000000, coldHour);
  assert.equal(r.verdict, 'cold');
  assert.equal(r.driverPaid, 1000000);
  assert.equal(r.traderRefunded, 0);
});

test('warm hour refunds trader in full', () => {
  const r = evaluateHour(1000000, warmHour);
  assert.equal(r.verdict, 'warm');
  assert.equal(r.driverPaid, 0);
  assert.equal(r.traderRefunded, 1000000);
});

test('brief warm spell inside grace still pays in full', () => {
  const r = evaluateHour(1000000, [{ tempC: 2, minutes: 50 }, { tempC: 9, minutes: 10 }]);
  assert.equal(r.verdict, 'cold');
  assert.equal(r.driverPaid, 1000000);
});

test('partial hour pays pro-rata cold minutes, rest refunds', () => {
  const r = evaluateHour(1000000, [{ tempC: 2, minutes: 30 }, { tempC: 12, minutes: 30 }]);
  assert.equal(r.verdict, 'partial');
  assert.equal(r.driverPaid, 500000);
  assert.equal(r.traderRefunded, 500000);
});

test('threshold boundary: exactly 4C counts as cold', () => {
  assert.equal(evaluateHour(100, [{ tempC: 4, minutes: 60 }]).driverPaid, 100);
  assert.equal(evaluateHour(100, [{ tempC: 4.1, minutes: 60 }]).driverPaid, 0);
});

test('splitSlices conserves total with awkward amounts', () => {
  const s = splitSlices(8000001, 8);
  assert.equal(s.reduce((a, b) => a + b, 0), 8000001);
  assert.equal(Math.max(...s) - Math.min(...s), 1);
});

test('full trip: 7 cold hours, 1 warm hour, conservation holds', () => {
  const hours = [coldHour, coldHour, warmHour, coldHour, coldHour, coldHour, coldHour, coldHour];
  const r = settleTrip(8000000, hours); // ₦80,000 in kobo
  assert.equal(r.driverPaid, 7000000);
  assert.equal(r.traderRefunded, 1000000);
  assert.equal(r.driverPaid + r.traderRefunded, r.totalLocked);
});

test('conservation holds across random trips', () => {
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let t = 0; t < 200; t++) {
    const hours = Array.from({ length: 8 }, () =>
      Array.from({ length: 6 }, () => ({ tempC: Math.round(rnd() * 18 - 2), minutes: 10 })));
    const total = 1000000 + Math.floor(rnd() * 9000000);
    const r = settleTrip(total, hours);
    assert.equal(r.driverPaid + r.traderRefunded, total);
    assert.ok(r.driverPaid >= 0 && r.traderRefunded >= 0);
  }
});

test('invalid inputs throw', () => {
  assert.throws(() => splitSlices(0, 8));
  assert.throws(() => splitSlices(100, 0));
  assert.throws(() => evaluateHour(100, []));
  assert.throws(() => evaluateHour(100, [{ tempC: 2, minutes: 0 }]));
});

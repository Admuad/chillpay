// Locked-funds exit mirror logic (contract v3 clocks, in JS).
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('../src/crossborder.js');
const P = require('../src/product.js');

const H = 3600 * 1000;
const fundedAt = Date.parse('2026-12-19T06:00:00.000Z');

function trip(over) {
  return Object.assign({
    flowState: 'in-transit', status: 'in-transit', hours: 8,
    totalStroops: 80000, funding: { fundedAt: new Date(fundedAt).toISOString() },
    settled: [
      { hour: 0, verdict: 'cold', driverPaidStroops: 10000, traderRefundedStroops: 0 },
      { hour: 1, verdict: 'cold', driverPaidStroops: 10000, traderRefundedStroops: 0 },
      { hour: 2, verdict: 'cold', driverPaidStroops: 10000, traderRefundedStroops: 0 }
    ]
  }, over || {});
}

test('exit clock: expected end plus 24h, claimable only after', () => {
  const t = trip();
  const before = X.exitState(t, fundedAt + 8 * H + 24 * H); // exactly at deadline
  assert.equal(before.expectedEndAt, new Date(fundedAt + 8 * H).toISOString());
  assert.equal(before.claimAt, new Date(fundedAt + 32 * H).toISOString());
  assert.equal(before.claimable, false);
  assert.match(before.message, /auto-refunds to the trader after/);
  const after = X.exitState(t, fundedAt + 32 * H + 1);
  assert.equal(after.claimable, true);
  assert.equal(after.claimVia, 'no-show');
  // 3 cold hours proven: only the 5 unproven slices refund.
  assert.equal(after.remainderStroops, 50000);
});

test('stalled dispute releases at 72h, fresh dispute does not', () => {
  const opened = fundedAt + H;
  const t = trip({ hours: 72, disputeOpen: true, disputeOpenedAt: new Date(opened).toISOString() });
  assert.equal(X.exitState(t, opened + 72 * H).claimable, false);
  const after = X.exitState(t, opened + 72 * H + 1);
  assert.equal(after.claimable, true);
  assert.equal(after.claimVia, 'stalled-dispute');
  assert.equal(after.disputeAutoReleaseAt, new Date(opened + 72 * H).toISOString());
});

test('contract expected_end read-back wins over local funding time', () => {
  const t = trip({ expectedEndAt: new Date(fundedAt + 100 * H).toISOString() });
  const s = X.exitState(t, fundedAt + 32 * H + 1);
  assert.equal(s.claimable, false);
  assert.equal(s.claimAt, new Date(fundedAt + 124 * H).toISOString());
});

test('mutual cancel needs the other party', () => {
  let s = X.exitState(trip(), fundedAt);
  assert.equal(s.canProposeCancel, true);
  assert.equal(s.canAcceptCancelAs, null);
  s = X.exitState(trip({ cancelProposedBy: 'trader' }), fundedAt);
  assert.equal(s.canProposeCancel, false);
  assert.equal(s.canAcceptCancelAs, 'driver');
  s = X.exitState(trip({ cancelProposedBy: 'driver' }), fundedAt);
  assert.equal(s.canAcceptCancelAs, 'trader');
});

test('closed trips are never claimable', () => {
  for (const over of [{ flowState: 'settled', status: 'settled' },
                      { flowState: 'cancelled', status: 'cancelled' },
                      { exitReason: 'Timeout' }]) {
    const s = X.exitState(trip(over), fundedAt + 500 * H);
    assert.equal(s.closed, true);
    assert.equal(s.claimable, false);
    assert.equal(s.canProposeCancel, false);
  }
});

test('unfunded trip has no exit clock yet', () => {
  const s = X.exitState({ flowState: 'invited', hours: 8 }, fundedAt);
  assert.equal(s.claimAt, null);
  assert.equal(s.claimable, false);
  assert.match(s.message, /starts when escrow is funded/);
});

test('tripTotals counts the exit refund and escrow ends at zero', () => {
  const t = trip({ flowState: 'settled', status: 'settled',
    exitReason: 'Timeout', exitRefundStroops: 50000 });
  const totals = P.tripTotals(t);
  assert.equal(totals.driverPaidStroops, 30000);
  assert.equal(totals.traderRefundedStroops, 50000);
  assert.equal(totals.lockedStroops, 0);
  // Cancel-before-start still reads as a full refund.
  const c = P.tripTotals(trip({ status: 'cancelled', settled: [] }));
  assert.equal(c.traderRefundedStroops, 80000);
  assert.equal(c.driverPaidStroops, 0);
});

test('exit activity events exist for both sides', () => {
  const base = { traderName: 'Mama Ngozi', driverName: 'Ibrahim',
    from: 'Lagos', to: 'Accra', corridorId: 'lagos-accra' };
  for (const kind of ['timeout', 'cancel-proposed', 'cancel-accepted']) {
    const ev = X.makeEvent(kind, base, { at: fundedAt, tx: 'abc' });
    assert.equal(ev.kind, kind);
    assert.ok(ev.traderText.length > 10 && ev.driverText.length > 10);
  }
});

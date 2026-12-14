'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../src/flow.js');

const T0 = Date.parse('2026-12-14T22:00:00.000Z');
function openTrip() {
  return {
    localId: 't1', flowState: 'open', status: 'open', driverName: 'Ibrahim',
    fareNaira: 80000, totalStroops: 80000000, hours: 8, settled: [],
    assignment: { status: 'none' }, sealConfirmed: false
  };
}

test('funding quote: fare plus 1.5 percent fee, debit conserves', () => {
  const q = F.fundingQuote(80000);
  assert.equal(q.feeNaira, 1200);
  assert.equal(q.totalDebitNaira, 81200);
  assert.equal(q.fareNaira + q.feeNaira, q.totalDebitNaira);
  assert.equal(F.fundingQuote(30000).totalDebitNaira, 30450);
  assert.throws(() => F.fundingQuote(0), /positive/);
});

test('insufficient balance is computed, top-up closes the gap', () => {
  let wallet = F.newWallet();
  assert.equal(wallet.traderBalanceNaira, 50000);
  assert.equal(F.canAfford(wallet.traderBalanceNaira, 80000), false);
  assert.equal(F.shortfall(wallet.traderBalanceNaira, 80000), 31200);
  wallet = F.applyTopUp(wallet, 31200, { method: 'bank', reference: 'CP-TOP-1' });
  assert.equal(wallet.traderBalanceNaira, 81200);
  assert.equal(F.canAfford(wallet.traderBalanceNaira, 80000), true);
  assert.equal(wallet.ledger[0].kind, 'topup');
  assert.equal(wallet.ledger[0].simulated, true);
  assert.throws(() => F.applyTopUp(wallet, -5), /positive/);
});

test('debit for lock charges fare plus fee once, refuses when short', () => {
  let wallet = F.applyTopUp(F.newWallet(), 40000, {});
  assert.throws(() => F.debitForLock(F.newWallet(), 80000), /insufficient balance/);
  const out = F.debitForLock(wallet, 80000, { tripLocalId: 't1' });
  wallet = out.wallet;
  assert.equal(wallet.traderBalanceNaira, 90000 - 81200);
  assert.equal(wallet.ledger[0].kind, 'lock');
  assert.equal(wallet.ledger[0].feeNaira, 1200);
  // Cancel before start returns fare and fee in full.
  wallet = F.refundLock(wallet, 80000, { tripLocalId: 't1' });
  assert.equal(wallet.traderBalanceNaira, 90000);
  assert.equal(wallet.ledger[0].kind, 'lock-refund');
});

test('demo board is seeded, ranked available first then cold record', () => {
  const board = F.rankedDrivers();
  assert.ok(board.length >= 5);
  assert.equal(board[0].available, true);
  assert.ok(board[0].coldRate >= board[1].coldRate);
  const unavailable = board.filter((d) => !d.available);
  assert.ok(unavailable.length >= 1);
  assert.equal(board[board.length - 1].available, false);
  for (const d of board) {
    assert.ok(d.route && d.vehicle && d.fareMinNaira < d.fareMaxNaira);
    assert.ok(d.coldRate > 0 && d.coldRate <= 1);
  }
  assert.equal(F.driverById('ibrahim').name, 'Ibrahim');
  assert.equal(F.driverById('nobody'), null);
});

test('assignment happy path: open, invited, accepted, assigned', () => {
  let trip = openTrip();
  trip = F.inviteDriver(trip, F.driverById('ibrahim'), { now: T0, source: 'board' });
  assert.equal(trip.flowState, 'invited');
  assert.equal(trip.assignment.status, 'invited');
  assert.equal(Date.parse(trip.assignment.expiresAt) - T0, F.INVITE_TTL_MS);
  trip = F.respondToInvite(trip, true, { now: T0 + 60000 });
  assert.equal(trip.flowState, 'accepted');
  assert.equal(trip.assignment.status, 'accepted');
  trip = F.markAssigned(trip);
  assert.equal(trip.flowState, 'assigned');
  assert.equal(trip.assignment.status, 'assigned');
});

test('reject returns trip to the board, trader can invite another driver', () => {
  let trip = F.inviteDriver(openTrip(), F.driverById('sule'), { now: T0 });
  trip = F.respondToInvite(trip, false, { now: T0 + 1000 });
  assert.equal(trip.flowState, 'open');
  assert.equal(trip.assignment.status, 'rejected');
  trip = F.inviteDriver(trip, F.driverById('blessing'), { now: T0 + 2000 });
  assert.equal(trip.driverName, 'Blessing');
  assert.equal(trip.assignment.status, 'invited');
});

test('expired invitation returns trip to the board, late accept refused', () => {
  let trip = F.inviteDriver(openTrip(), F.driverById('funke'), { now: T0, source: 'code' });
  assert.throws(() => F.expireInvite(trip, { now: T0 + 1000 }), /not expired yet/);
  assert.throws(
    () => F.respondToInvite(trip, true, { now: T0 + F.INVITE_TTL_MS + 1 }),
    /expired/);
  trip = F.expireInvite(trip, { now: T0 + F.INVITE_TTL_MS + 1 });
  assert.equal(trip.flowState, 'open');
  assert.equal(trip.assignment.status, 'expired');
  assert.equal(trip.assignment.source, 'code');
});

test('invalid transitions are rejected everywhere', () => {
  const trip = openTrip();
  assert.equal(F.canTransition('open', 'assigned'), false);
  assert.throws(() => F.transition(trip, 'assigned'), /invalid trip transition/);
  assert.throws(() => F.transition(trip, 'settled'), /invalid trip transition/);
  assert.throws(() => F.respondToInvite(trip, true, { now: T0 }), /no open invitation/);
  assert.throws(() => F.markAssigned(trip), /invalid trip transition/);
  const settled = { ...openTrip(), flowState: 'settled', status: 'settled' };
  assert.throws(() => F.transition(settled, 'open'), /invalid trip transition/);
  // Funding failure from accepted goes to draft, retry can still assign.
  let t2 = F.inviteDriver(openTrip(), F.driverById('ibrahim'), { now: T0 });
  t2 = F.respondToInvite(t2, true, { now: T0 });
  t2 = F.markFundingFailed(t2);
  assert.equal(t2.flowState, 'draft');
  t2 = F.markAssigned(t2);
  assert.equal(t2.flowState, 'assigned');
});

test('start gate: no start until accepted, funded and logger sealed', () => {
  let trip = openTrip();
  assert.equal(F.canStart(trip), false);
  assert.match(F.startBlockers(trip)[0], /No driver yet/);
  trip = F.inviteDriver(trip, F.driverById('ibrahim'), { now: T0 });
  assert.equal(F.canStart(trip), false);
  assert.match(F.startBlockers(trip)[0], /accept or reject/);
  trip = F.respondToInvite(trip, true, { now: T0 });
  assert.equal(F.canStart(trip), false);
  assert.match(F.startBlockers(trip)[0], /Fund the escrow/);
  trip = F.markAssigned(trip);
  assert.equal(F.canStart(trip), false); // seal not confirmed yet
  assert.match(F.startBlockers(trip)[0], /logger seal/);
  trip.sealConfirmed = true;
  assert.equal(F.canStart(trip), true);
  assert.deepEqual(F.startBlockers(trip), []);
  trip.settled = new Array(8).fill({});
  assert.equal(F.canStart(trip), false);
});

test('driver payout: slices land, warm deductions shown, withdraw once', () => {
  const trip = {
    ...openTrip(), flowState: 'settled', status: 'settled',
    settled: [
      { hour: 0, verdict: 'cold', driverPaidStroops: 10000000, traderRefundedStroops: 0 },
      { hour: 1, verdict: 'warm', driverPaidStroops: 0, traderRefundedStroops: 10000000 },
      { hour: 2, verdict: 'partial', driverPaidStroops: 5000000, traderRefundedStroops: 5000000 }
    ]
  };
  let wallet = F.newWallet();
  let view = F.driverAvailable(wallet, [trip], 'Ibrahim');
  assert.equal(view.earnedStroops, 15000000);
  assert.equal(view.warmDeductedStroops, 15000000);
  assert.equal(view.availableStroops, 15000000);
  const out = F.withdraw(wallet, [trip], 'Ibrahim', { reference: 'CP-PAY-1' });
  wallet = out.wallet;
  assert.equal(out.record.stroops, 15000000);
  assert.equal(out.record.simulated, true);
  view = F.driverAvailable(wallet, [trip], 'Ibrahim');
  assert.equal(view.availableStroops, 0);
  assert.equal(view.withdrawnStroops, 15000000);
  assert.throws(() => F.withdraw(wallet, [trip], 'Ibrahim'), /nothing available/);
  // Another driver sees none of Ibrahim's money.
  assert.equal(F.driverAvailable(wallet, [trip], 'Sule').earnedStroops, 0);
});

test('conservation across funding, settlement and payout', () => {
  const trip = {
    ...openTrip(), flowState: 'in-transit', status: 'in-transit',
    settled: [
      { hour: 0, verdict: 'cold', driverPaidStroops: 10000000, traderRefundedStroops: 0 },
      { hour: 1, verdict: 'warm', driverPaidStroops: 0, traderRefundedStroops: 10000000 },
      { hour: 2, verdict: 'cold', driverPaidStroops: 10000000, traderRefundedStroops: 0 }
    ]
  };
  let wallet = F.applyTopUp(F.newWallet(), 40000, {});
  wallet = F.debitForLock(wallet, trip.fareNaira, {}).wallet;
  wallet = F.withdraw(wallet, [trip], 'Ibrahim', {}).wallet;
  const c = F.conservation(trip, wallet);
  assert.equal(c.ok, true);
  assert.equal(c.traderDebitNaira, 81200);
  assert.equal(c.driverPaidStroops, 20000000);
  assert.equal(c.traderRefundedStroops, 10000000);
  assert.equal(c.stillLockedStroops, 50000000);
  assert.equal(c.driverWithdrawnStroops, 20000000);
  assert.equal(c.driverAvailableStroops, 0);
});

test('random settled trips conserve funding and payout buckets', () => {
  let seed = 42;
  const rand = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let n = 0; n < 100; n++) {
    const hours = 1 + Math.floor(rand() * 12);
    const fare = 5000 + Math.floor(rand() * 200) * 500;
    const totalStroops = Math.round(fare / 10000 * 10000000);
    const base = Math.floor(totalStroops / hours);
    const settled = [];
    for (let h = 0; h < hours; h++) {
      const slice = base + (h < totalStroops - base * hours ? 1 : 0);
      const paid = Math.floor(slice * rand());
      settled.push({ hour: h, driverPaidStroops: paid, traderRefundedStroops: slice - paid });
    }
    const trip = { ...openTrip(), fareNaira: fare, totalStroops, hours, settled };
    const c = F.conservation(trip, F.newWallet());
    assert.equal(c.ok, true, 'trip ' + n);
    assert.equal(c.stillLockedStroops, 0);
  }
});

'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const X = require('../src/crossborder.js');

const T0 = Date.parse('2026-12-14T22:00:00.000Z');
const MIN = 60 * 1000;
const HOUR = 60 * MIN;

function trip(overrides) {
  return Object.assign({
    localId: 't1', corridorId: 'lagos-accra',
    traderName: 'Adaeze', driverName: 'Kwame',
    from: 'Lagos', to: 'Accra', cargo: 'fresh fish',
    fareNaira: 150000, hours: 8, flowState: 'in-transit', status: 'in-transit',
    settled: []
  }, overrides || {});
}
function seededRand(seed) {
  let s = seed;
  return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
}

/* ---------- corridors ---------- */

test('corridors: Accra default, Abuja local, Cotonou roadmap disabled', () => {
  const all = X.listCorridors();
  assert.equal(all.length, 3);
  assert.equal(X.DEFAULT_CORRIDOR_ID, 'lagos-accra');
  const accra = X.corridorById('lagos-accra');
  assert.equal(accra.enabled, true);
  assert.equal(accra.isDefault, true);
  assert.equal(accra.payInCurrency, 'NGN');
  assert.equal(accra.escrowAsset, 'USDC');
  assert.equal(accra.payoutCurrency, 'GHS');
  assert.equal(accra.crossBorder, true);
  const abuja = X.corridorById('lagos-abuja');
  assert.equal(abuja.enabled, true);
  assert.equal(abuja.payoutCurrency, 'NGN');
  assert.equal(abuja.crossBorder, false);
  const cotonou = X.corridorById('lagos-cotonou');
  assert.equal(cotonou.enabled, false);
  assert.equal(cotonou.status, 'roadmap');
  assert.match(cotonou.disabledReason, /No live XOF Stellar anchor/);
  assert.deepEqual(X.enabledCorridors().map((c) => c.id),
    ['lagos-accra', 'lagos-abuja']);
  assert.equal(X.corridorById('lagos-dakar'), null);
  // listCorridors hands back a copy, not the module table.
  all.pop();
  assert.equal(X.listCorridors().length, 3);
});

test('disabled and unknown corridors refuse to quote, with the reason', () => {
  assert.throws(() => X.quote(150000, 8, 'lagos-cotonou'), /not open yet/);
  assert.throws(() => X.quote(150000, 8, 'lagos-cotonou'), /No live XOF/);
  assert.throws(() => X.quote(150000, 8, 'lagos-dakar'), /unknown corridor/);
  assert.throws(() => X.requireCorridor('lagos-cotonou'), /fake|partnership/);
});

/* ---------- FX conversions ---------- */

test('simulated demo FX is labelled and conversions are exact at round numbers', () => {
  assert.equal(X.FX.simulated, true);
  assert.match(X.FX.label, /Simulated demo rates, not live quotes/);
  assert.ok(X.FX.asOf.length > 0);
  assert.equal(X.fareNairaToUsdcMicro(1500), 1000000);       // 1 USDC
  assert.equal(X.fareNairaToUsdcMicro(150000), 100000000);   // 100 USDC
  assert.equal(X.koboToUsdcMicro(150000), 1000000);
  assert.equal(X.usdcMicroToPesewas(1000000), 1250);         // 12.50 cedis
  assert.equal(X.usdcMicroToKobo(1000000), 150000);          // 1,500 naira
  assert.equal(X.usdcMicroToDriverMinor(1000000, 'lagos-accra'), 1250);
  assert.equal(X.usdcMicroToDriverMinor(1000000, 'lagos-abuja'), 150000);
  assert.throws(() => X.fareNairaToUsdcMicro(0), /positive/);
  assert.throws(() => X.usdcMicroToPesewas(-1), /non-negative/);
});

test('fare -> micro -> kobo round-trips to the exact fare', () => {
  const rand = seededRand(7);
  for (let n = 0; n < 500; n++) {
    const fare = 1000 + Math.floor(rand() * 2000000);
    assert.equal(X.usdcMicroToKobo(X.fareNairaToUsdcMicro(fare)), fare * 100,
      'fare ' + fare);
  }
});

test('formatting groups thousands and keeps exact USDC precision', () => {
  assert.equal(X.formatMinor(125000), '1,250.00');
  assert.equal(X.formatMinor(15000000), '150,000.00');
  assert.equal(X.formatMinor(5), '0.05');
  assert.equal(X.formatMinor(-123456), '-1,234.56');
  assert.equal(X.formatUsdcMicro(100000000), '100.000000');
  assert.equal(X.formatUsdcMicro(3333333), '3.333333');
  assert.equal(X.formatDriverMinor(125000, 'lagos-accra'), '1,250.00 cedis');
  assert.equal(X.formatDriverMinor(15000000, 'lagos-abuja'), '150,000.00 naira');
});

/* ---------- quote ---------- */

test('Accra quote: fee, debit, escrow, slices, full earn, warm refund', () => {
  const q = X.quote(150000, 8, 'lagos-accra');
  assert.equal(q.corridorId, 'lagos-accra');
  assert.equal(q.feeBps, 150);
  assert.equal(q.feeNaira, 2250);
  assert.equal(q.totalDebitNaira, 152250);
  assert.equal(q.fareNaira + q.feeNaira, q.totalDebitNaira);
  assert.equal(q.escrowUsdcMicro, 100000000);
  assert.equal(q.escrowUsdc, '100.000000');
  assert.equal(q.slicesUsdcMicro.length, 8);
  assert.equal(q.slicesUsdcMicro.reduce((s, v) => s + v, 0), q.escrowUsdcMicro);
  assert.equal(q.perHourUsdcMicro, 12500000);
  assert.equal(q.payoutCurrency, 'GHS');
  assert.equal(q.driverFullEarnMinor, 125000); // pesewas
  assert.equal(q.driverFullEarn, '1,250.00 cedis');
  assert.equal(q.refundIfWarmKobo, 15000000);
  assert.equal(q.refundIfWarmNaira, 150000);
  assert.equal(q.simulated, true);
  assert.equal(q.rates, X.FX);
});

test('quote defaults to Accra, accepts object form, Abuja pays naira', () => {
  assert.equal(X.quote(150000, 8).corridorId, 'lagos-accra');
  const obj = X.quote({ fareNaira: 150000, hours: 8, corridorId: 'lagos-abuja' });
  assert.equal(obj.corridorId, 'lagos-abuja');
  assert.equal(obj.payoutCurrency, 'NGN');
  assert.equal(obj.driverFullEarnMinor, 15000000); // kobo, exact fare back
  assert.equal(obj.driverFullEarn, '150,000.00 naira');
  assert.equal(X.crossBorderQuote, X.quote);
});

test('quote lines are plain language and carry the simulated labels', () => {
  const accra = X.quote(150000, 8, 'lagos-accra').lines.join('\n');
  assert.match(accra, /You pay 152,250 naira in Lagos/);
  assert.match(accra, /100\.00 USDC held in escrow on Stellar/);
  assert.match(accra, /1,250\.00 cedis in Accra/);
  assert.match(accra, /Simulated demo rate: 1 USDC = 1,500 naira, not a live quote/);
  assert.match(accra, /1 USDC = 12\.50 cedis, not a live quote/);
  assert.match(accra, /up to 150,000\.00 naira back/);
  assert.match(accra, /neither of you needs a Stellar account/);
  const abuja = X.quote(150000, 8, 'lagos-abuja').lines.join('\n');
  assert.match(abuja, /150,000\.00 naira in Abuja/);
  assert.match(abuja, /naira at both ends/);
  assert.doesNotMatch(abuja, /cedis/);
});

test('quote rejects out-of-range fares and hours', () => {
  assert.throws(() => X.quote(999, 8), /whole naira amount/);
  assert.throws(() => X.quote(150000.5, 8), /whole naira amount/);
  assert.throws(() => X.quote(150000, 0), /whole number of hours/);
  assert.throws(() => X.quote(150000, 73), /whole number of hours/);
  assert.throws(() => X.quote(150000, 8.5), /whole number of hours/);
  // Multi-day cross-border trips are allowed up to the stated cap.
  assert.equal(X.quote(150000, 72).slicesUsdcMicro.length, 72);
});

/* ---------- slice preview and settling ---------- */

test('preview slices conserve in USDC, pesewas and kobo', () => {
  const q = X.quote(123456, 7, 'lagos-accra');
  const preview = X.previewSlices(q);
  assert.equal(preview.reduce((s, r) => s + r.usdcMicro, 0), q.escrowUsdcMicro);
  assert.equal(preview.reduce((s, r) => s + r.driverMinorIfCold, 0),
    q.driverFullEarnMinor);
  assert.equal(preview.reduce((s, r) => s + r.refundKoboIfWarm, 0),
    q.fareNaira * 100);
});

test('mixed settlement: driver cedis and refund naira come from the same slices', () => {
  const q = X.quote(150000, 4, 'lagos-accra'); // 25 USDC per hour
  const out = X.settleSlices(q, [
    'cold',
    'warm',
    { verdict: 'partial', payFraction: 0.5 },
    { verdict: 'cold', dwell: true, tx: 'abc123' }
  ]);
  assert.equal(out.rows.length, 4);
  for (const row of out.rows) {
    assert.equal(row.driverUsdcMicro + row.refundUsdcMicro, row.sliceUsdcMicro);
  }
  assert.equal(out.rows[0].driverMinor, 31250);  // 25 USDC = 312.50 cedis
  assert.equal(out.rows[1].refundKobo, 3750000); // 25 USDC = 37,500 naira
  assert.equal(out.rows[2].driverUsdcMicro, 12500000);
  assert.equal(out.rows[3].dwell, true);
  assert.equal(out.rows[3].tx, 'abc123');
  const t = out.totals;
  assert.equal(t.coldHours, 2);
  assert.equal(t.warmHours, 1);
  assert.equal(t.partialHours, 1);
  assert.equal(t.dwellHours, 1);
  assert.equal(t.driverUsdcMicro + t.refundUsdcMicro, q.escrowUsdcMicro);
  assert.equal(t.lockedUsdcMicro, 0);
  assert.equal(t.driverMinor, X.usdcMicroToPesewas(t.driverUsdcMicro));
  assert.equal(t.refundKobo, X.usdcMicroToKobo(t.refundUsdcMicro));
  assert.equal(X.conservation(q, out.rows).ok, true);
});

test('all-cold pays the quoted full earn, all-warm refunds the exact fare', () => {
  for (const corridorId of ['lagos-accra', 'lagos-abuja']) {
    const q = X.quote(98765, 11, corridorId);
    const cold = X.settleSlices(q, new Array(11).fill('cold'));
    assert.equal(cold.totals.driverMinor, q.driverFullEarnMinor, corridorId);
    assert.equal(cold.totals.refundKobo, 0, corridorId);
    const warm = X.settleSlices(q, new Array(11).fill('warm'));
    assert.equal(warm.totals.driverMinor, 0, corridorId);
    assert.equal(warm.totals.refundKobo, q.fareNaira * 100, corridorId);
  }
});

test('partial settlement leaves the rest locked and still conserves', () => {
  const q = X.quote(150000, 8, 'lagos-accra');
  const out = X.settleSlices(q, ['cold', 'warm']);
  assert.equal(out.totals.settledHours, 2);
  assert.equal(out.totals.lockedUsdcMicro,
    q.escrowUsdcMicro - out.totals.driverUsdcMicro - out.totals.refundUsdcMicro);
  assert.ok(out.totals.lockedUsdcMicro > 0);
  assert.equal(X.conservation(q, out.rows).ok, true);
});

test('settleSlices rejects bad outcomes', () => {
  const q = X.quote(150000, 2, 'lagos-accra');
  assert.throws(() => X.settleSlices(q, ['cold', 'cold', 'cold']), /more hours/);
  assert.throws(() => X.settleSlices(q, ['lukewarm']), /verdict must be/);
  assert.throws(() => X.settleSlices(q, [{ payFraction: 1.5 }]), /between 0 and 1/);
  assert.throws(() => X.settleSlices(q, 'cold'), /must be an array/);
  // Partial without a fraction defaults to half the slice.
  const half = X.settleSlices(q, ['partial']);
  assert.equal(half.rows[0].driverUsdcMicro * 2, half.rows[0].sliceUsdcMicro);
});

test('random fares, hours and outcomes conserve on both corridors', () => {
  const rand = seededRand(42);
  const fractions = [0, 0.25, 0.5, 0.75, 1];
  for (let n = 0; n < 300; n++) {
    const corridorId = n % 2 === 0 ? 'lagos-accra' : 'lagos-abuja';
    const fare = 1000 + Math.floor(rand() * 1999000);
    const hours = 1 + Math.floor(rand() * 72);
    const q = X.quote(fare, hours, corridorId);
    assert.equal(q.fareNaira + q.feeNaira, q.totalDebitNaira, 'debit ' + n);
    assert.equal(q.slicesUsdcMicro.reduce((s, v) => s + v, 0),
      q.escrowUsdcMicro, 'slices ' + n);
    assert.ok(Math.max(...q.slicesUsdcMicro) - Math.min(...q.slicesUsdcMicro) <= 1,
      'slice spread ' + n);
    const settledCount = Math.floor(rand() * (hours + 1));
    const outcomes = [];
    for (let h = 0; h < settledCount; h++) {
      outcomes.push({
        payFraction: fractions[Math.floor(rand() * fractions.length)],
        dwell: rand() < 0.1
      });
    }
    const out = X.settleSlices(q, outcomes);
    for (const row of out.rows) {
      assert.equal(row.driverUsdcMicro + row.refundUsdcMicro, row.sliceUsdcMicro,
        'hour conservation ' + n);
      // Each fiat slice is within 1 minor unit of its exact value; the
      // remainder is carried forward, not created or lost.
      const exactDriver = corridorId === 'lagos-accra'
        ? row.driverUsdcMicro / 800 : row.driverUsdcMicro * 0.15;
      assert.ok(Math.abs(row.driverMinor - exactDriver) <= 1, 'driver slice ' + n);
      assert.ok(Math.abs(row.refundKobo - row.refundUsdcMicro * 0.15) <= 1,
        'refund slice ' + n);
    }
    const t = out.totals;
    assert.equal(t.driverMinor, X.usdcMicroToDriverMinor(t.driverUsdcMicro, corridorId),
      'driver total ' + n);
    assert.equal(t.refundKobo, X.usdcMicroToKobo(t.refundUsdcMicro),
      'refund total ' + n);
    assert.equal(t.driverUsdcMicro + t.refundUsdcMicro + t.lockedUsdcMicro,
      q.escrowUsdcMicro, 'escrow buckets ' + n);
    assert.equal(X.conservation(q, out.rows).ok, true, 'conservation ' + n);
    // Preview columns always sum to the quoted full earn and exact fare.
    const preview = X.previewSlices(q);
    assert.equal(preview.reduce((s, r) => s + r.driverMinorIfCold, 0),
      q.driverFullEarnMinor, 'preview driver ' + n);
    assert.equal(preview.reduce((s, r) => s + r.refundKoboIfWarm, 0),
      fare * 100, 'preview refund ' + n);
  }
});

/* ---------- activity feed ---------- */

test('every event kind speaks to both sides in their own currency', () => {
  const meta = {
    at: T0, hour: 2, verdict: 'cold', driverMinor: 31250,
    refundKobo: 3750000, amountUsdcMicro: 100000000,
    minutesSilent: 95, dwellHours: 3, reason: 'freezer off at the border',
    reference: 'CP-1'
  };
  for (const kind of X.EVENT_KINDS) {
    const e = X.makeEvent(kind, trip(), meta);
    assert.equal(e.kind, kind);
    assert.equal(e.atMs, T0);
    assert.equal(e.at, new Date(T0).toISOString());
    assert.equal(e.corridorId, 'lagos-accra');
    assert.ok(e.title.length > 0, kind);
    assert.ok(e.traderText.length > 0, kind);
    assert.ok(e.driverText.length > 0, kind);
    assert.notEqual(e.traderText, e.driverText, kind);
  }
  const settled = X.makeEvent('hour-settled', trip(), meta);
  assert.match(settled.traderText, /Hour 3 stayed cold/);
  assert.match(settled.traderText, /Kwame earned 312\.50 cedis/);
  assert.match(settled.driverText, /You earned 312\.50 cedis/);
  const warm = X.makeEvent('warm-refund', trip(), meta);
  assert.match(warm.traderText, /37,500\.00 naira/);
  assert.match(warm.driverText, /refunded to Adaeze/);
  const fund = X.makeEvent('fund', trip(), meta);
  assert.match(fund.traderText, /100\.00 USDC/);
  assert.match(fund.driverText, /cash out in cedis/);
  const silent = X.makeEvent('silent', trip(), meta);
  assert.match(silent.traderText, /95 minutes/);
  assert.match(silent.driverText, /coverage/);
  const dwell = X.makeEvent('dwell', trip(), meta);
  assert.match(dwell.traderText, /3 hours so far/);
  assert.match(dwell.driverText, /temperature, not on the queue/);
  const withdraw = X.makeEvent('withdraw', trip(), meta);
  assert.match(withdraw.driverText, /312\.50 cedis/);
  assert.match(withdraw.driverText, /simulated in this demo/);
  // Local corridor speaks naira to the driver.
  const local = X.makeEvent('hour-settled',
    trip({ corridorId: 'lagos-abuja', to: 'Abuja' }),
    { at: T0, hour: 0, driverMinor: 1875000 });
  assert.match(local.driverText, /18,750\.00 naira/);
  assert.throws(() => X.makeEvent('teleport', trip(), {}), /unknown event kind/);
});

test('feed sorts newest first, keeps ties stable, groups by day/kind/trip', () => {
  const t = trip();
  const events = [
    X.makeEvent('invite', t, { at: T0, id: 'a' }),
    X.makeEvent('accept', t, { at: T0 + HOUR, id: 'b' }),
    X.makeEvent('fund', t, { at: T0 + HOUR, id: 'c' }),
    X.makeEvent('seal', t, { at: T0 + 26 * HOUR, id: 'd' }),
    X.makeEvent('hour-settled', trip({ localId: 't2' }), { at: T0 + 2 * HOUR, id: 'e' })
  ];
  const desc = X.sortEvents(events);
  assert.deepEqual(desc.map((e) => e.id), ['d', 'e', 'b', 'c', 'a']);
  assert.deepEqual(X.sortEvents(events, 'asc').map((e) => e.id),
    ['a', 'b', 'c', 'e', 'd']);
  assert.equal(events[0].id, 'a'); // input untouched
  const byDay = X.groupEvents(events, 'day');
  // T0 is 22:00 UTC, so the fixture spans three UTC calendar days.
  assert.equal(byDay.length, 3);
  assert.equal(byDay[0].events[0].id, 'd'); // newest day first
  assert.deepEqual(byDay.map((g) => g.events.length), [1, 1, 3]);
  const byTrip = X.groupEvents(events, 'trip');
  assert.deepEqual(byTrip.map((g) => g.key).sort(), ['t1', 't2']);
  const byKind = X.groupEvents(events, 'kind');
  assert.equal(byKind.length, 5);
  assert.throws(() => X.groupEvents(events, 'mood'), /day, kind or trip/);
});

/* ---------- silent logger ---------- */

test('logger health thresholds: ok to 2 intervals, late to 6, then silent', () => {
  const interval = 10 * MIN;
  assert.equal(X.loggerHealth(T0, T0, interval).status, 'ok');
  assert.equal(X.loggerHealth(T0, T0 + 20 * MIN, interval).status, 'ok');
  assert.equal(X.loggerHealth(T0, T0 + 20 * MIN + 1, interval).status, 'late');
  assert.equal(X.loggerHealth(T0, T0 + 60 * MIN, interval).status, 'late');
  assert.equal(X.loggerHealth(T0, T0 + 60 * MIN + 1, interval).status, 'silent');
  const silent = X.loggerHealth(T0, T0 + 95 * MIN + 30000, interval);
  assert.equal(silent.status, 'silent');
  assert.equal(silent.minutesSilent, 95);
  assert.match(silent.message, /Logger silent for 95 minutes/);
  assert.match(silent.message, /cannot settle as cold/);
  const late = X.loggerHealth(T0, T0 + 35 * MIN, interval);
  assert.match(late.message, /coverage gap/);
  const ok = X.loggerHealth(T0, T0 + 1 * MIN, interval);
  assert.match(ok.message, /reporting normally/);
  assert.match(ok.message, /1 minute ago/);
});

test('logger health handles never-reported, clock skew and bad input', () => {
  const never = X.loggerHealth(null, T0, 10 * MIN);
  assert.equal(never.status, 'silent');
  assert.equal(never.minutesSilent, null);
  assert.match(never.message, /No readings received/);
  const skew = X.loggerHealth(T0 + 5 * MIN, T0, 10 * MIN);
  assert.equal(skew.status, 'ok');
  assert.equal(skew.minutesSilent, 0);
  assert.throws(() => X.loggerHealth(T0, T0, 0), /must be positive/);
  assert.throws(() => X.loggerHealth(T0, null, 10 * MIN), /nowMs is required/);
  // ISO strings are accepted for both timestamps.
  const iso = X.loggerHealth(new Date(T0).toISOString(),
    new Date(T0 + 90 * MIN).toISOString(), 10 * MIN);
  assert.equal(iso.status, 'silent');
});

/* ---------- disputes ---------- */

test('dispute window: in transit and 24h after settle, then closed', () => {
  const inTransit = X.disputeState(trip(), T0);
  assert.equal(inTransit.open, true);
  assert.equal(inTransit.canRaise, true);
  assert.equal(X.canRaiseDispute(trip(), T0), true);

  const settledTrip = trip({
    flowState: 'settled', status: 'settled',
    settledAt: new Date(T0).toISOString()
  });
  const within = X.disputeState(settledTrip, T0 + 23 * HOUR);
  assert.equal(within.open, true);
  assert.equal(within.closesAt, new Date(T0 + 24 * HOUR).toISOString());
  assert.equal(within.msRemaining, HOUR);
  assert.equal(X.disputeState(settledTrip, T0 + 24 * HOUR).open, true);
  const after = X.disputeState(settledTrip, T0 + 24 * HOUR + 1);
  assert.equal(after.open, false);
  assert.match(after.reason, /window closed 24 hours after settlement/);
  assert.equal(X.canRaiseDispute(settledTrip, T0 + 48 * HOUR), false);
});

test('dispute closed before start, on cancel, and without a settle time', () => {
  for (const state of ['open', 'invited', 'accepted', 'assigned', 'draft']) {
    const d = X.disputeState(trip({ flowState: state, status: state }), T0);
    assert.equal(d.open, false, state);
    assert.match(d.reason, /has not started yet/, state);
  }
  const cancelled = X.disputeState(
    trip({ flowState: 'cancelled', status: 'cancelled' }), T0);
  assert.equal(cancelled.open, false);
  assert.match(cancelled.reason, /cancelled/);
  const noTime = X.disputeState(
    trip({ flowState: 'settled', status: 'settled' }), T0);
  assert.equal(noTime.open, false);
  assert.match(noTime.reason, /not recorded/);
  // Fully settled rows with timestamps supply the settlement time.
  const rows = [];
  for (let h = 0; h < 8; h++) {
    rows.push({ hour: h, verdict: 'cold', at: new Date(T0 + h * HOUR).toISOString() });
  }
  const derived = X.disputeState(trip({ settled: rows }), T0 + 7 * HOUR + 12 * HOUR);
  assert.equal(derived.open, true);
  assert.equal(derived.closesAt, new Date(T0 + 31 * HOUR).toISOString());
});

/* ---------- receipts ---------- */

function settledTripAndQuote() {
  const q = X.quote(150000, 4, 'lagos-accra');
  const out = X.settleSlices(q, [
    { verdict: 'cold', tx: 'tx-hour-1' },
    { verdict: 'warm', tx: 'tx-hour-2' },
    { verdict: 'cold', dwell: true, tx: 'tx-hour-3' },
    { verdict: 'partial', payFraction: 0.5, tx: 'tx-hour-4' }
  ]);
  const t = trip({
    hours: 4, flowState: 'settled', status: 'settled',
    onchainTripId: 17, createTx: 'tx-lock', settled: out.rows
  });
  return { q, rows: out.rows, t };
}

test('trader receipt: naira paid, cedis earned, naira refunded, hashes, labels', () => {
  const { q, rows, t } = settledTripAndQuote();
  const text = X.traderReceipt(t, q, rows);
  assert.match(text, /ChillPay receipt \(trader\)/);
  assert.match(text, /Lagos to Accra · fresh fish/);
  assert.match(text, /Corridor: Lagos to Accra \(NGN in, USDC escrow, GHS out\)/);
  assert.match(text, /You paid: 152,250 naira \(150,000 fare \+ 2,250 fee\)/);
  assert.match(text, /Escrow locked: 100\.000000 USDC/);
  // Driver: 25 + 25 + 12.5 USDC = 62.5 USDC = 781.25 cedis.
  assert.match(text, /Driver earned: 781\.25 cedis \(62\.500000 USDC\)/);
  // Refund: 25 + 12.5 USDC = 37.5 USDC = 56,250 naira.
  assert.match(text, /Refunded to you: 56,250\.00 naira \(37\.500000 USDC\)/);
  assert.match(text, /Cold hours: 2 · Partial: 1 · Warm: 1/);
  assert.match(text, /Border dwell noted: 1 hour held at border\/inspection/);
  assert.match(text, /Stellar testnet trip #17/);
  assert.match(text, /Escrow lock tx: tx-lock/);
  assert.match(text, /Hour 3 cold \(dwell\): tx-hour-3/);
  assert.match(text, /Simulated demo rates, not live quotes/);
  assert.match(text, /Anchor cash-in\/cash-out simulated/);
});

test('driver receipt: cedis earned, deductions shown, Ghana cash-out labelled', () => {
  const { q, rows, t } = settledTripAndQuote();
  const text = X.driverReceipt(t, q, rows);
  assert.match(text, /ChillPay receipt \(driver\)/);
  assert.match(text, /full earn 1,250\.00 cedis if every hour stays cold/);
  assert.match(text, /You earned: 781\.25 cedis \(62\.500000 USDC\)/);
  assert.match(text, /Warm\/partial deductions: 468\.75 cedis refunded to the trader/);
  assert.match(text, /Cash out through the Ghana anchor/);
  assert.match(text, /Anchor payout simulated in this demo/);
  assert.match(text, /Border dwell noted: 1 hour/);
  // Withdrawn state replaces the cash-out prompt.
  const done = X.driverReceipt(
    Object.assign({}, t, { withdrawnMinor: 78125, withdrawReference: 'CP-PAY-9' }),
    q, rows);
  assert.match(done, /Cashed out: 781\.25 cedis \(reference CP-PAY-9\)/);
});

test('local corridor receipts stay in naira and omit absent hashes', () => {
  const q = X.quote(80000, 2, 'lagos-abuja');
  const out = X.settleSlices(q, ['cold', 'warm']);
  const t = trip({
    corridorId: 'lagos-abuja', to: 'Abuja', fareNaira: 80000, hours: 2,
    flowState: 'settled', status: 'settled', settled: out.rows
  });
  const trader = X.traderReceipt(t, q, out.rows);
  assert.match(trader, /Driver earned: 40,000\.00 naira/);
  assert.match(trader, /Refunded to you: 40,000\.00 naira/);
  assert.doesNotMatch(trader, /cedis/);
  assert.doesNotMatch(trader, /tx:/);
  const driver = X.driverReceipt(t, q, out.rows);
  assert.match(driver, /You earned: 40,000\.00 naira/);
  assert.match(driver, /Cash out through the Nigeria anchor/);
});

test('receipts derive quote and rows from the trip, tolerate bare USDC rows', () => {
  const { q, rows, t } = settledTripAndQuote();
  // No quote, no rows passed: derived from trip fields.
  const derived = X.traderReceipt(t);
  assert.match(derived, /Driver earned: 781\.25 cedis/);
  // Rows stripped of fiat fields derive identical totals.
  const bare = rows.map((r) => ({
    hour: r.hour, verdict: r.verdict,
    driverUsdcMicro: r.driverUsdcMicro, refundUsdcMicro: r.refundUsdcMicro,
    dwell: r.dwell, tx: r.tx
  }));
  assert.equal(X.traderReceipt(t, q, bare), X.traderReceipt(t, q, rows));
  // Still-locked line appears mid-trip.
  const mid = X.settleSlices(q, ['cold']);
  const midText = X.traderReceipt(trip({ hours: 4 }), q, mid.rows);
  assert.match(midText, /Still locked in escrow: 75\.000000 USDC/);
  // Open dispute window is printed while it lasts.
  const fresh = Object.assign({}, t, { settledAt: new Date().toISOString() });
  assert.match(X.traderReceipt(fresh, q, rows), /Disputes open until/);
});

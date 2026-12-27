// ChillPay product flow. Pure module, no DOM, no network.
// Owns the parts around settlement: trader wallet funding, the driver
// board, assignment (invite, accept, reject, expire, assigned), the
// logger-seal gate, and driver payout. Settlement itself stays in
// src/slices.js and the Soroban contract.
//
// Money units: trader wallet in whole naira (simulated anchor balance),
// driver payout in stroops (testnet XLM mirror already paid on-chain to
// the driver key). The platform fee is a simulated ledger charge shown
// before locking; it is never taken from the fare slices, and it is
// refunded if the trip is cancelled before start. Conservation:
//   trader debit = fare locked in escrow + fee
//   fare = driver slices paid + trader slice refunds (+ still locked)
//   driver available = slices earned - already withdrawn

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChillPayFlow = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FEE_BPS = 150; // 1.5% platform fee, simulated, shown before locking
  var INVITE_TTL_MS = 30 * 60 * 1000;
  var STARTING_TRADER_BALANCE_NAIRA = 50000; // demo wallet, labelled in UI

  /* ---------- seeded demo drivers ---------- */
  // Demo board data only. Every card is labelled a demo driver in the UI;
  // cold records here are illustrative until real drivers join.
  var DEMO_DRIVERS = [
    { id: 'ibrahim', name: 'Ibrahim', base: 'Lagos', route: 'Lagos to Accra',
      vehicle: 'Refrigerated truck, 3.5t', coldRate: 0.94, rating: 4.8, trips: 41,
      fareMinNaira: 70000, fareMaxNaira: 120000, available: true, loggerEquipped: true },
    { id: 'sule', name: 'Sule', base: 'Ibadan', route: 'Lagos to Abuja',
      vehicle: 'Cold van, 1.5t', coldRate: 0.89, rating: 4.6, trips: 27,
      fareMinNaira: 55000, fareMaxNaira: 80000, available: true, loggerEquipped: true },
    { id: 'blessing', name: 'Blessing', base: 'Lagos', route: 'Lagos to Accra',
      vehicle: 'Refrigerated truck, 5t', coldRate: 0.97, rating: 4.9, trips: 58,
      fareMinNaira: 90000, fareMaxNaira: 130000, available: true, loggerEquipped: true },
    { id: 'yusuf', name: 'Yusuf', base: 'Kano', route: 'Kano to Abuja',
      vehicle: 'Insulated truck, ice boxes', coldRate: 0.82, rating: 4.4, trips: 19,
      fareMinNaira: 45000, fareMaxNaira: 65000, available: false, loggerEquipped: false },
    { id: 'funke', name: 'Funke', base: 'Abeokuta', route: 'Abeokuta to Lagos',
      vehicle: 'Cold van, 1t', coldRate: 0.91, rating: 4.7, trips: 33,
      fareMinNaira: 30000, fareMaxNaira: 50000, available: true, loggerEquipped: true },
    { id: 'emeka', name: 'Emeka', base: 'Onitsha', route: 'Onitsha to Lagos',
      vehicle: 'Refrigerated truck, 3.5t', coldRate: 0.86, rating: 4.5, trips: 24,
      fareMinNaira: 60000, fareMaxNaira: 85000, available: true, loggerEquipped: false }
  ];

  function driverById(id) {
    for (var i = 0; i < DEMO_DRIVERS.length; i++) {
      if (DEMO_DRIVERS[i].id === id) return DEMO_DRIVERS[i];
    }
    return null;
  }
  // Board order: available first, then cold record. A driver without a
  // logger can still be invited; ChillPay seals a logger at loading.
  function rankedDrivers() {
    return DEMO_DRIVERS.slice().sort(function (a, b) {
      if (a.available !== b.available) return a.available ? -1 : 1;
      return b.coldRate - a.coldRate || b.rating - a.rating;
    });
  }

  /* ---------- funding quote and wallet ---------- */
  function fundingQuote(fareNaira) {
    var fare = Math.round(Number(fareNaira));
    if (!isFinite(fare) || fare <= 0) throw new Error('fare must be a positive naira amount');
    var fee = Math.round(fare * FEE_BPS / 10000);
    return { fareNaira: fare, feeNaira: fee, totalDebitNaira: fare + fee, feeBps: FEE_BPS };
  }
  function shortfall(balanceNaira, fareNaira) {
    return Math.max(0, fundingQuote(fareNaira).totalDebitNaira - Math.round(Number(balanceNaira) || 0));
  }
  function canAfford(balanceNaira, fareNaira) { return shortfall(balanceNaira, fareNaira) === 0; }

  function newWallet() {
    return { traderBalanceNaira: STARTING_TRADER_BALANCE_NAIRA, ledger: [], withdrawals: [] };
  }
  function applyTopUp(wallet, amountNaira, meta) {
    var amount = Math.round(Number(amountNaira));
    if (!isFinite(amount) || amount <= 0) throw new Error('top-up amount must be positive');
    var next = cloneWallet(wallet);
    next.traderBalanceNaira += amount;
    next.ledger.unshift({
      kind: 'topup', amountNaira: amount,
      method: (meta && meta.method) || 'bank', reference: (meta && meta.reference) || null,
      at: (meta && meta.at) || null, simulated: true
    });
    return next;
  }
  // Debit only after the on-chain lock confirms, so a failed lock never
  // charges the wallet. Throws on insufficient balance.
  function debitForLock(wallet, fareNaira, meta) {
    var quote = fundingQuote(fareNaira);
    if (wallet.traderBalanceNaira < quote.totalDebitNaira) {
      throw new Error('insufficient balance: need ' + quote.totalDebitNaira +
        ' naira, have ' + wallet.traderBalanceNaira);
    }
    var next = cloneWallet(wallet);
    next.traderBalanceNaira -= quote.totalDebitNaira;
    next.ledger.unshift({
      kind: 'lock', amountNaira: -quote.totalDebitNaira,
      fareNaira: quote.fareNaira, feeNaira: quote.feeNaira,
      tripLocalId: (meta && meta.tripLocalId) || null,
      at: (meta && meta.at) || null, simulated: true
    });
    return { wallet: next, quote: quote };
  }
  // Cancel before start returns fare and fee to the trader wallet.
  function refundLock(wallet, fareNaira, meta) {
    var quote = fundingQuote(fareNaira);
    var next = cloneWallet(wallet);
    next.traderBalanceNaira += quote.totalDebitNaira;
    next.ledger.unshift({
      kind: 'lock-refund', amountNaira: quote.totalDebitNaira,
      fareNaira: quote.fareNaira, feeNaira: quote.feeNaira,
      tripLocalId: (meta && meta.tripLocalId) || null,
      at: (meta && meta.at) || null, simulated: true
    });
    return next;
  }
  function cloneWallet(wallet) {
    var w = wallet || newWallet();
    return {
      traderBalanceNaira: Math.round(Number(w.traderBalanceNaira) || 0),
      ledger: (w.ledger || []).slice(),
      withdrawals: (w.withdrawals || []).slice()
    };
  }

  /* ---------- assignment state machine ---------- */
  // Trip flow states: open, invited, accepted, assigned (escrow funded),
  // in-transit, settled, cancelled, draft (funding attempt failed).
  // Assignment sub-states mirror the invitation: none, invited, accepted,
  // rejected, expired, assigned. Reject and expire return the trip to the
  // board (open) so the trader can invite another driver.
  var TRANSITIONS = {
    open: ['invited', 'cancelled'],
    invited: ['accepted', 'open', 'cancelled'],       // open = rejected or expired
    accepted: ['assigned', 'draft', 'cancelled'],     // draft = lock failed, retry funding
    draft: ['assigned', 'cancelled'],
    assigned: ['in-transit', 'cancelled', 'settled'], // settled: locked-funds exit before hour 0
    'in-transit': ['settled'],
    settled: [],
    cancelled: []
  };
  function canTransition(from, to) {
    return (TRANSITIONS[from] || []).indexOf(to) !== -1;
  }
  function transition(trip, to) {
    var from = trip.flowState || trip.status || 'open';
    if (!canTransition(from, to)) {
      throw new Error('invalid trip transition: ' + from + ' to ' + to);
    }
    var next = Object.assign({}, trip, { flowState: to, status: to });
    return next;
  }

  function inviteDriver(trip, driver, opts) {
    var now = (opts && opts.now) || Date.now();
    var next = transition(trip, 'invited');
    next.driverName = driver.name;
    next.assignment = {
      status: 'invited',
      driverId: driver.id || null,
      driverName: driver.name,
      source: (opts && opts.source) || 'board', // board | code
      invitedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + INVITE_TTL_MS).toISOString(),
      respondedAt: null
    };
    return next;
  }
  function respondToInvite(trip, accept, opts) {
    var now = (opts && opts.now) || Date.now();
    if (!trip.assignment || trip.assignment.status !== 'invited') {
      throw new Error('no open invitation to respond to');
    }
    if (now > Date.parse(trip.assignment.expiresAt)) {
      throw new Error('this invitation has expired');
    }
    if (accept) {
      var accepted = transition(trip, 'accepted');
      accepted.assignment = Object.assign({}, trip.assignment, {
        status: 'accepted', respondedAt: new Date(now).toISOString()
      });
      return accepted;
    }
    var rejected = transition(trip, 'open');
    rejected.assignment = Object.assign({}, trip.assignment, {
      status: 'rejected', respondedAt: new Date(now).toISOString()
    });
    return rejected;
  }
  function expireInvite(trip, opts) {
    var now = (opts && opts.now) || Date.now();
    if (!trip.assignment || trip.assignment.status !== 'invited') {
      throw new Error('no open invitation to expire');
    }
    if (now <= Date.parse(trip.assignment.expiresAt)) {
      throw new Error('invitation has not expired yet');
    }
    var next = transition(trip, 'open');
    next.assignment = Object.assign({}, trip.assignment, { status: 'expired' });
    return next;
  }
  // Escrow funded on-chain for the accepted driver: now truly assigned.
  function markAssigned(trip) {
    var next = transition(trip, 'assigned');
    next.assignment = Object.assign({}, trip.assignment || {}, { status: 'assigned' });
    return next;
  }
  function markFundingFailed(trip) {
    var from = trip.flowState || trip.status;
    if (from === 'draft') return Object.assign({}, trip);
    return transition(trip, 'draft');
  }

  /* ---------- start gate ---------- */
  // The truck does not move, and no hour settles, until the driver has
  // accepted, escrow is funded (assigned), and the logger seal is
  // confirmed at loading by both sides.
  function canStart(trip) {
    var state = trip.flowState || trip.status;
    return (state === 'assigned' || state === 'in-transit') &&
      !!trip.assignment && trip.assignment.status === 'assigned' &&
      trip.sealConfirmed === true &&
      (trip.settled || []).length < trip.hours;
  }
  function startBlockers(trip) {
    var blockers = [];
    var state = trip.flowState || trip.status;
    if (state === 'open') blockers.push('No driver yet. Invite one from the board or share the trip code.');
    if (state === 'invited') blockers.push('Waiting for ' + trip.driverName + ' to accept or reject.');
    if (state === 'accepted' || state === 'draft') blockers.push('Driver accepted. Fund the escrow to assign the trip.');
    if ((state === 'assigned') && !trip.sealConfirmed) {
      blockers.push('Escrow funded. Confirm the logger seal at loading to start.');
    }
    if (state === 'settled') blockers.push('Trip settled.');
    if (state === 'cancelled') blockers.push('Trip cancelled.');
    return blockers;
  }

  /* ---------- driver payout ---------- */
  function driverEarnings(trips, driverName) {
    var earned = 0, warmDeducted = 0, hours = 0;
    (trips || []).forEach(function (trip) {
      if (trip.driverName !== driverName) return;
      (trip.settled || []).forEach(function (row) {
        earned += Number(row.driverPaidStroops || 0);
        warmDeducted += Number(row.traderRefundedStroops || 0);
        hours += 1;
      });
    });
    return { earnedStroops: earned, warmDeductedStroops: warmDeducted, settledHours: hours };
  }
  function withdrawnStroops(wallet, driverName) {
    return (wallet.withdrawals || [])
      .filter(function (w) { return w.driverName === driverName; })
      .reduce(function (s, w) { return s + Number(w.stroops || 0); }, 0);
  }
  function driverAvailable(wallet, trips, driverName) {
    var e = driverEarnings(trips, driverName);
    var withdrawn = withdrawnStroops(wallet, driverName);
    return {
      earnedStroops: e.earnedStroops,
      warmDeductedStroops: e.warmDeductedStroops,
      settledHours: e.settledHours,
      withdrawnStroops: withdrawn,
      availableStroops: Math.max(0, e.earnedStroops - withdrawn)
    };
  }
  // Simulated anchor cash-out: on-chain slices already sit in the driver
  // testnet account; this records the bank payout leg that a real anchor
  // would do. Throws when there is nothing to withdraw.
  function withdraw(wallet, trips, driverName, meta) {
    var view = driverAvailable(wallet, trips, driverName);
    if (view.availableStroops <= 0) throw new Error('nothing available to withdraw yet');
    var next = cloneWallet(wallet);
    var record = {
      driverName: driverName,
      stroops: view.availableStroops,
      method: (meta && meta.method) || 'bank',
      reference: (meta && meta.reference) || null,
      at: (meta && meta.at) || null,
      simulated: true
    };
    next.withdrawals.unshift(record);
    return { wallet: next, record: record };
  }

  // Whole-flow conservation check across funding and payout, in naira
  // mirror terms for one trip. Returns the buckets; ok means every naira
  // the trader paid is accounted for.
  function conservation(trip, wallet) {
    var quote = fundingQuote(trip.fareNaira);
    var paid = (trip.settled || []).reduce(function (s, r) { return s + Number(r.driverPaidStroops || 0); }, 0);
    var refunded = (trip.settled || []).reduce(function (s, r) { return s + Number(r.traderRefundedStroops || 0); }, 0);
    var total = Number(trip.totalStroops || 0);
    var locked = Math.max(0, total - paid - refunded);
    var view = driverAvailable(wallet || newWallet(), [trip], trip.driverName);
    return {
      traderDebitNaira: quote.totalDebitNaira,
      fareNaira: quote.fareNaira,
      feeNaira: quote.feeNaira,
      driverPaidStroops: paid,
      traderRefundedStroops: refunded,
      stillLockedStroops: locked,
      driverAvailableStroops: view.availableStroops,
      driverWithdrawnStroops: view.withdrawnStroops,
      ok: paid + refunded + locked === total &&
        view.availableStroops + view.withdrawnStroops === paid &&
        quote.fareNaira + quote.feeNaira === quote.totalDebitNaira
    };
  }

  return {
    FEE_BPS: FEE_BPS, INVITE_TTL_MS: INVITE_TTL_MS,
    STARTING_TRADER_BALANCE_NAIRA: STARTING_TRADER_BALANCE_NAIRA,
    DEMO_DRIVERS: DEMO_DRIVERS, driverById: driverById, rankedDrivers: rankedDrivers,
    fundingQuote: fundingQuote, shortfall: shortfall, canAfford: canAfford,
    newWallet: newWallet, applyTopUp: applyTopUp, debitForLock: debitForLock,
    refundLock: refundLock, cloneWallet: cloneWallet,
    TRANSITIONS: TRANSITIONS, canTransition: canTransition, transition: transition,
    inviteDriver: inviteDriver, respondToInvite: respondToInvite,
    expireInvite: expireInvite, markAssigned: markAssigned,
    markFundingFailed: markFundingFailed,
    canStart: canStart, startBlockers: startBlockers,
    driverEarnings: driverEarnings, driverAvailable: driverAvailable,
    withdraw: withdraw, conservation: conservation
  };
});

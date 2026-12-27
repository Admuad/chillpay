// ChillPay cross-border product logic. Pure module, no DOM, no network.
// Runs in the browser app and in Node unit tests, like its siblings.
//
// Frame (docs/framing-decision.md): Lagos to Accra leads. The trader pays
// naira in through an anchor ramp, value sits as USDC in the Soroban
// escrow, the driver earns one slice per cold hour proven by the signed
// logger, warm slices refund to the trader in naira, and the driver
// cashes out in cedis through a Ghana anchor. Neither side holds or sees
// a Stellar account. Lagos to Abuja is the local secondary corridor on
// the same escrow (naira both ends, labelled convenience/auditability).
// Lagos to Cotonou is roadmap only: no live XOF Stellar anchor exists
// yet, so quoting it would be a fake partnership. It stays disabled.
//
// Money units, all integers:
//   trader side   kobo        (100 kobo = 1 naira, NGN)
//   escrow        micro-USDC  (1,000,000 micro = 1 USDC, 6dp)
//   driver side   pesewas on Lagos-Accra (100 pesewas = 1 cedi, GHS),
//                 kobo on Lagos-Abuja
//
// FX: the demo rates below are SIMULATED constants, labelled everywhere
// they surface. They are not live quotes and no anchor partnership is
// claimed; the anchor legs are simulated in the demo while escrow,
// signing and settlement are real on testnet.
//
// Conservation and rounding:
//   - USDC layer is exact. Escrow micro splits into hourly slices with
//     the remainder micro going to the earliest hours (same rule as
//     product.js/slices.js), and every settled hour satisfies
//     driverUsdcMicro + refundUsdcMicro === sliceUsdcMicro.
//   - Fiat legs are derived slice by slice from those same USDC slices
//     with cumulative rounding: each hour's pesewas/kobo is
//     round(cumulativeMicro * rate) - round(previousCumulativeMicro *
//     rate). The sub-pesewa remainder is carried forward, never created
//     or lost, so the slice amounts always sum to exactly the converted
//     total, and each slice is within 1 minor unit of its exact value.
//     The final settled slice absorbs whatever remainder is left.
//   - Rates lock at quote time for the whole trip, both directions, so
//     a fully warm trip refunds the fare to the kobo: fare -> micro
//     rounds by at most half a micro (0.075 kobo), which rounds back
//     to the exact fare. The platform fee is separate from the fare
//     slices (as in flow.js): refunded on cancel before start, kept
//     once the trip starts.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChillPayCrossBorder = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var FEE_BPS = 150; // 1.5% platform fee, same as flow.js, shown before locking
  var MICRO_PER_USDC = 1000000;
  var DISPUTE_WINDOW_MS = 24 * 60 * 60 * 1000; // during trip + 24h after settle
  var LIMITS = { fareMinNaira: 1000, fareMaxNaira: 100000000, hoursMin: 1, hoursMax: 72 };

  /* ---------- simulated demo FX ---------- */
  // Round numbers on purpose so demo math is checkable by hand:
  // 150,000 naira -> 100 USDC -> 1,250 cedis.
  var NGN_PER_USDC = 1500;
  var GHS_PER_USDC = 12.5;
  var FX = {
    simulated: true,
    ngnPerUsdc: NGN_PER_USDC,
    ghsPerUsdc: GHS_PER_USDC,
    asOf: 'Demo rates set 14 Dec 2026',
    label: 'Simulated demo rates, not live quotes'
  };

  /* ---------- corridors ---------- */
  var CORRIDORS = [
    {
      id: 'lagos-accra', label: 'Lagos to Accra',
      from: 'Lagos, Nigeria', to: 'Accra, Ghana',
      payInCurrency: 'NGN', escrowAsset: 'USDC', payoutCurrency: 'GHS',
      crossBorder: true, enabled: true, isDefault: true, status: 'demo',
      anchorIn: 'Nigeria anchor ramp (simulated in demo)',
      anchorOut: 'Ghana anchor to mobile money (simulated in demo)',
      note: 'Cross-border lead corridor: naira in, USDC escrow, cedis out. ' +
        'Neither trader nor driver needs a Stellar account.',
      disabledReason: null
    },
    {
      id: 'lagos-abuja', label: 'Lagos to Abuja',
      from: 'Lagos, Nigeria', to: 'Abuja, Nigeria',
      payInCurrency: 'NGN', escrowAsset: 'USDC', payoutCurrency: 'NGN',
      crossBorder: false, enabled: true, isDefault: false, status: 'local',
      anchorIn: 'Nigeria anchor ramp (simulated in demo)',
      anchorOut: 'Nigeria anchor to bank (simulated in demo)',
      note: 'Local run on the same escrow, naira at both ends. Convenience ' +
        'and auditability; cross-border is why Stellar is load-bearing.',
      disabledReason: null
    },
    {
      id: 'lagos-cotonou', label: 'Lagos to Cotonou',
      from: 'Lagos, Nigeria', to: 'Cotonou, Benin',
      payInCurrency: 'NGN', escrowAsset: 'USDC', payoutCurrency: 'XOF',
      crossBorder: true, enabled: false, isDefault: false, status: 'roadmap',
      anchorIn: 'Nigeria anchor ramp (simulated in demo)',
      anchorOut: null,
      note: 'Roadmap corridor, waiting on a live XOF anchor.',
      disabledReason: 'No live XOF Stellar anchor exists yet, so there is no ' +
        'honest way to cash a driver out in Cotonou today. Roadmap only; ' +
        'quoting this corridor now would claim a partnership that does not exist.'
    }
  ];
  var DEFAULT_CORRIDOR_ID = 'lagos-accra';

  function corridorById(id) {
    for (var i = 0; i < CORRIDORS.length; i++) {
      if (CORRIDORS[i].id === id) return CORRIDORS[i];
    }
    return null;
  }
  function listCorridors() { return CORRIDORS.slice(); }
  function enabledCorridors() {
    return CORRIDORS.filter(function (c) { return c.enabled; });
  }
  // Resolve a corridor id (or corridor object) and refuse disabled or
  // unknown corridors with the reason, so the UI can show it verbatim.
  function requireCorridor(idOrCorridor) {
    var id = idOrCorridor && typeof idOrCorridor === 'object'
      ? idOrCorridor.id : (idOrCorridor || DEFAULT_CORRIDOR_ID);
    var corridor = corridorById(id);
    if (!corridor) throw new Error('unknown corridor: ' + id);
    if (!corridor.enabled) {
      throw new Error(corridor.label + ' is not open yet. ' + corridor.disabledReason);
    }
    return corridor;
  }

  /* ---------- conversions ---------- */
  // Rational arithmetic on the demo rates, rounded to the nearest minor
  // unit: NGN/USDC = 1500 exactly, GHS/USDC = 25/2 exactly.
  function fareNairaToUsdcMicro(fareNaira) {
    var fare = Number(fareNaira);
    if (!isFinite(fare) || fare <= 0) throw new Error('fare must be a positive naira amount');
    return Math.round(fare * MICRO_PER_USDC / NGN_PER_USDC);
  }
  function koboToUsdcMicro(kobo) {
    var k = Number(kobo);
    if (!isFinite(k) || k < 0) throw new Error('kobo must be a non-negative amount');
    return Math.round(k * MICRO_PER_USDC / (NGN_PER_USDC * 100));
  }
  function usdcMicroToKobo(micro) {
    var m = Number(micro);
    if (!isFinite(m) || m < 0) throw new Error('micro-USDC must be a non-negative amount');
    return Math.round(m * NGN_PER_USDC * 100 / MICRO_PER_USDC); // micro * 3/20
  }
  function usdcMicroToPesewas(micro) {
    var m = Number(micro);
    if (!isFinite(m) || m < 0) throw new Error('micro-USDC must be a non-negative amount');
    return Math.round(m * GHS_PER_USDC * 100 / MICRO_PER_USDC); // micro / 800
  }
  // Driver-side minor units for a corridor: pesewas on Accra, kobo on Abuja.
  function usdcMicroToDriverMinor(micro, corridorId) {
    var corridor = requireCorridor(corridorId);
    return corridor.payoutCurrency === 'GHS'
      ? usdcMicroToPesewas(micro) : usdcMicroToKobo(micro);
  }
  function driverMinorName(corridor) {
    return corridor.payoutCurrency === 'GHS' ? 'pesewas' : 'kobo';
  }
  function driverCurrencyWord(corridor) {
    return corridor.payoutCurrency === 'GHS' ? 'cedis' : 'naira';
  }

  /* ---------- formatting ---------- */
  function groupThousands(intPart) {
    var s = String(Math.abs(Math.trunc(intPart)));
    var out = '';
    while (s.length > 3) { out = ',' + s.slice(-3) + out; s = s.slice(0, -3); }
    return (intPart < 0 ? '-' : '') + s + out;
  }
  // Minor units -> "150,000.00". Currency word/code is the caller's job.
  function formatMinor(minor) {
    var m = Math.round(Number(minor) || 0);
    var sign = m < 0 ? '-' : '';
    var abs = Math.abs(m);
    var frac = String(abs % 100);
    if (frac.length < 2) frac = '0' + frac;
    return sign + groupThousands(Math.floor(abs / 100)) + '.' + frac;
  }
  function formatNairaKobo(kobo) { return formatMinor(kobo) + ' naira'; }
  function formatDriverMinor(minor, corridorId) {
    var corridor = requireCorridor(corridorId);
    return formatMinor(minor) + ' ' + driverCurrencyWord(corridor);
  }
  // Exact 6dp rendering of micro-USDC: 100000000 -> "100.000000".
  function formatUsdcMicro(micro) {
    var m = Math.round(Number(micro) || 0);
    var sign = m < 0 ? '-' : '';
    var abs = Math.abs(m);
    var frac = String(abs % MICRO_PER_USDC);
    while (frac.length < 6) frac = '0' + frac;
    return sign + groupThousands(Math.floor(abs / MICRO_PER_USDC)) + '.' + frac;
  }
  // Display-only 2dp USDC for plain-language lines. Exact amounts always
  // travel as micro integers; never parse this back into money.
  function usdcDisplay(micro) {
    return formatMinor(Math.round(Number(micro) / 10000));
  }

  /* ---------- slicing ---------- */
  // Same split rule as the siblings: remainder units to the earliest hours.
  function splitMicro(totalMicro, hours) {
    if (!Number.isInteger(totalMicro) || totalMicro <= 0) {
      throw new Error('totalMicro must be a positive integer');
    }
    if (!Number.isInteger(hours) || hours <= 0) throw new Error('hours must be a positive integer');
    var base = Math.floor(totalMicro / hours);
    var remainder = totalMicro - base * hours;
    var out = [];
    for (var i = 0; i < hours; i++) out.push(base + (i < remainder ? 1 : 0));
    return out;
  }

  /* ---------- quote ---------- */
  // quote(fareNaira, hours, corridorId) or quote({fareNaira, hours, corridorId}).
  // corridorId defaults to lagos-accra. Disabled corridors throw with the
  // roadmap reason. The fee matches flow.js and is never taken from slices.
  function quote(fareNaira, hours, corridorId) {
    if (fareNaira && typeof fareNaira === 'object') {
      corridorId = fareNaira.corridorId || fareNaira.corridor;
      hours = fareNaira.hours;
      fareNaira = fareNaira.fareNaira;
    }
    var corridor = requireCorridor(corridorId);
    var fare = Number(fareNaira);
    var hrs = Number(hours);
    if (!Number.isInteger(fare) || fare < LIMITS.fareMinNaira || fare > LIMITS.fareMaxNaira) {
      throw new Error('fare must be a whole naira amount from ' +
        groupThousands(LIMITS.fareMinNaira) + ' to ' + groupThousands(LIMITS.fareMaxNaira) + '.');
    }
    if (!Number.isInteger(hrs) || hrs < LIMITS.hoursMin || hrs > LIMITS.hoursMax) {
      throw new Error('trip length must be a whole number of hours, ' +
        LIMITS.hoursMin + ' to ' + LIMITS.hoursMax + '.');
    }
    var feeNaira = Math.round(fare * FEE_BPS / 10000);
    var escrowUsdcMicro = fareNairaToUsdcMicro(fare);
    var slices = splitMicro(escrowUsdcMicro, hrs);
    var driverFullEarnMinor = usdcMicroToDriverMinor(escrowUsdcMicro, corridor.id);
    var refundIfWarmKobo = usdcMicroToKobo(escrowUsdcMicro);
    var word = driverCurrencyWord(corridor);
    var q = {
      corridorId: corridor.id,
      corridor: corridor,
      fareNaira: fare,
      hours: hrs,
      feeBps: FEE_BPS,
      feeNaira: feeNaira,
      totalDebitNaira: fare + feeNaira,
      escrowUsdcMicro: escrowUsdcMicro,
      escrowUsdc: formatUsdcMicro(escrowUsdcMicro),
      slicesUsdcMicro: slices,
      // Display figure only; slicesUsdcMicro is authoritative and its
      // entries differ by at most 1 micro.
      perHourUsdcMicro: Math.round(escrowUsdcMicro / hrs),
      perHourUsdcMicroMin: slices[slices.length - 1],
      perHourUsdcMicroMax: slices[0],
      payoutCurrency: corridor.payoutCurrency,
      driverFullEarnMinor: driverFullEarnMinor,
      driverFullEarn: formatMinor(driverFullEarnMinor) + ' ' + word,
      refundIfWarmKobo: refundIfWarmKobo,
      refundIfWarmNaira: refundIfWarmKobo / 100,
      rates: FX,
      simulated: true,
      lines: []
    };
    q.lines = quoteLines(q);
    return q;
  }

  function quoteLines(q) {
    var corridor = q.corridor;
    var word = driverCurrencyWord(corridor);
    var lines = [
      'You pay ' + groupThousands(q.totalDebitNaira) + ' naira in ' +
        corridor.from.split(',')[0] + ': ' + groupThousands(q.fareNaira) +
        ' fare + ' + groupThousands(q.feeNaira) + ' ChillPay fee (1.5%).',
      groupThousands(q.fareNaira) + ' naira becomes ' + usdcDisplay(q.escrowUsdcMicro) +
        ' USDC held in escrow on Stellar, released hour by hour against the ' +
        'signed temperature logger. Simulated demo rate: 1 USDC = ' +
        groupThousands(NGN_PER_USDC) + ' naira, not a live quote.',
      'Each cold hour releases about ' + usdcDisplay(q.perHourUsdcMicro) +
        ' USDC to the driver (' + q.hours + ' hours in total).'
    ];
    if (corridor.payoutCurrency === 'GHS') {
      lines.push('If every hour stays cold, the driver cashes out ' +
        q.driverFullEarn + ' in Accra through a Ghana anchor. Simulated ' +
        'demo rate: 1 USDC = ' + GHS_PER_USDC.toFixed(2) + ' cedis, not a live quote.');
    } else {
      lines.push('If every hour stays cold, the driver cashes out ' +
        q.driverFullEarn + ' in Abuja. Same escrow, naira at both ends.');
    }
    lines.push('Warm hours refund to you in naira at the same locked rate, ' +
      'up to ' + formatMinor(q.refundIfWarmKobo) + ' naira back. The fee is ' +
      'refunded only if the trip is cancelled before it starts.');
    lines.push('Rates lock when you fund the escrow, so neither side carries ' +
      'currency movement during the trip. Anchor cash-in and cash-out are ' +
      'simulated in this demo; neither of you needs a Stellar account.');
    return lines;
  }

  // Per-hour preview before locking. driverMinorIfCold uses cumulative
  // rounding over the all-cold scenario, so the column sums to exactly
  // driverFullEarnMinor; refundKoboIfWarm likewise sums to the fare.
  // Actual settled rows carry the remainder over the actual paid
  // sequence, so a single hour can differ from preview by 1 minor unit.
  function previewSlices(q) {
    var corridor = requireCorridor(q.corridorId);
    var cumMicro = 0, prevDriver = 0, prevRefund = 0;
    return q.slicesUsdcMicro.map(function (sliceMicro, i) {
      cumMicro += sliceMicro;
      var driverCum = usdcMicroToDriverMinor(cumMicro, corridor.id);
      var refundCum = usdcMicroToKobo(cumMicro);
      var row = {
        hour: i,
        usdcMicro: sliceMicro,
        driverMinorIfCold: driverCum - prevDriver,
        refundKoboIfWarm: refundCum - prevRefund
      };
      prevDriver = driverCum;
      prevRefund = refundCum;
      return row;
    });
  }

  /* ---------- settling slices ---------- */
  // outcomes: one entry per settled hour, in order, at most quote.hours.
  // Each entry is 'cold' | 'warm' | 'partial' or
  // {verdict, payFraction, dwell, tx, at}. Cold pays the full slice,
  // warm pays nothing, partial pays payFraction of the slice (default
  // 0.5 when omitted) and refunds the rest. dwell marks a border or
  // inspection hold hour; it is noted on receipts and does not change
  // the temperature verdict by itself.
  //
  // Returns canonical settled rows plus totals. Rows are what the
  // receipts and activity feed consume:
  // {hour, verdict, sliceUsdcMicro, driverUsdcMicro, refundUsdcMicro,
  //  driverMinor, refundKobo, dwell, tx, at}
  function settleSlices(q, outcomes) {
    var corridor = requireCorridor(q.corridorId);
    if (!Array.isArray(outcomes)) throw new Error('outcomes must be an array');
    if (outcomes.length > q.hours) {
      throw new Error('cannot settle more hours (' + outcomes.length +
        ') than the trip has (' + q.hours + ')');
    }
    var cumDriverMicro = 0, cumRefundMicro = 0;
    var prevDriverMinor = 0, prevRefundKobo = 0;
    var rows = outcomes.map(function (outcome, i) {
      var o = typeof outcome === 'string' ? { verdict: outcome } : (outcome || {});
      var fraction;
      if (o.payFraction != null) fraction = Number(o.payFraction);
      else if (o.verdict === 'cold') fraction = 1;
      else if (o.verdict === 'warm') fraction = 0;
      else if (o.verdict === 'partial') fraction = 0.5;
      else throw new Error('hour ' + (i + 1) + ': verdict must be cold, warm or partial');
      if (!isFinite(fraction) || fraction < 0 || fraction > 1) {
        throw new Error('hour ' + (i + 1) + ': payFraction must be between 0 and 1');
      }
      var sliceMicro = q.slicesUsdcMicro[i];
      var driverMicro = Math.round(sliceMicro * fraction);
      var refundMicro = sliceMicro - driverMicro;
      cumDriverMicro += driverMicro;
      cumRefundMicro += refundMicro;
      var driverMinorCum = usdcMicroToDriverMinor(cumDriverMicro, corridor.id);
      var refundKoboCum = usdcMicroToKobo(cumRefundMicro);
      var row = {
        hour: i,
        verdict: fraction === 1 ? 'cold' : (fraction === 0 ? 'warm' : 'partial'),
        payFraction: fraction,
        sliceUsdcMicro: sliceMicro,
        driverUsdcMicro: driverMicro,
        refundUsdcMicro: refundMicro,
        driverMinor: driverMinorCum - prevDriverMinor,
        refundKobo: refundKoboCum - prevRefundKobo,
        dwell: o.dwell === true,
        tx: o.tx || null,
        at: o.at || null
      };
      prevDriverMinor = driverMinorCum;
      prevRefundKobo = refundKoboCum;
      return row;
    });
    return { rows: rows, totals: totalsForRows(q, rows), corridorId: corridor.id };
  }

  // Accept canonical rows and the obvious aliases, so receipts still work
  // on rows persisted by an earlier build of the app.
  function normalizeRow(row, i) {
    var r = row || {};
    var driverMicro = firstNumber(r.driverUsdcMicro, r.driverPaidUsdcMicro);
    var refundMicro = firstNumber(r.refundUsdcMicro, r.traderRefundedUsdcMicro);
    return {
      hour: r.hour != null ? r.hour : i,
      verdict: r.verdict || (driverMicro > 0 && refundMicro > 0 ? 'partial'
        : (driverMicro > 0 ? 'cold' : 'warm')),
      sliceUsdcMicro: firstNumber(r.sliceUsdcMicro,
        (driverMicro != null && refundMicro != null) ? driverMicro + refundMicro : null),
      driverUsdcMicro: driverMicro || 0,
      refundUsdcMicro: refundMicro || 0,
      driverMinor: r.driverMinor != null ? r.driverMinor : null,
      refundKobo: r.refundKobo != null ? r.refundKobo : null,
      dwell: r.dwell === true,
      tx: r.tx || null,
      at: r.at || null
    };
  }
  function firstNumber() {
    for (var i = 0; i < arguments.length; i++) {
      if (arguments[i] != null && isFinite(Number(arguments[i]))) return Number(arguments[i]);
    }
    return null;
  }

  // Totals over settled rows. Missing fiat fields are derived with the
  // same cumulative rounding settleSlices uses, in hour order, so a
  // receipt built from bare USDC rows matches one built from full rows.
  function totalsForRows(q, rawRows) {
    var corridor = requireCorridor(q.corridorId);
    var rows = (rawRows || []).map(normalizeRow)
      .sort(function (a, b) { return a.hour - b.hour; });
    var driverMicro = 0, refundMicro = 0, driverMinor = 0, refundKobo = 0;
    var cumDriver = 0, cumRefund = 0, prevDriverMinor = 0, prevRefundKobo = 0;
    var counts = { cold: 0, warm: 0, partial: 0, dwell: 0 };
    rows.forEach(function (row) {
      driverMicro += row.driverUsdcMicro;
      refundMicro += row.refundUsdcMicro;
      cumDriver += row.driverUsdcMicro;
      cumRefund += row.refundUsdcMicro;
      var driverCum = usdcMicroToDriverMinor(cumDriver, corridor.id);
      var refundCum = usdcMicroToKobo(cumRefund);
      driverMinor += row.driverMinor != null ? row.driverMinor : driverCum - prevDriverMinor;
      refundKobo += row.refundKobo != null ? row.refundKobo : refundCum - prevRefundKobo;
      prevDriverMinor = driverCum;
      prevRefundKobo = refundCum;
      if (counts[row.verdict] != null) counts[row.verdict] += 1;
      if (row.dwell) counts.dwell += 1;
    });
    return {
      settledHours: rows.length,
      coldHours: counts.cold, warmHours: counts.warm, partialHours: counts.partial,
      dwellHours: counts.dwell,
      driverUsdcMicro: driverMicro,
      refundUsdcMicro: refundMicro,
      lockedUsdcMicro: Math.max(0, q.escrowUsdcMicro - driverMicro - refundMicro),
      driverMinor: driverMinor,
      refundKobo: refundKobo,
      // What the warm/partial refunds would have been worth to the
      // driver, for the driver's "deducted" line.
      warmDeductedMinor: usdcMicroToDriverMinor(refundMicro, corridor.id)
    };
  }

  // Whole-quote conservation check over settled rows. ok means: every
  // settled slice is accounted for in USDC, fiat legs equal the exact
  // conversion of their USDC totals, and debit = fare + fee.
  function conservation(q, rawRows) {
    var t = totalsForRows(q, rawRows);
    var slicesOk = (rawRows || []).map(normalizeRow).every(function (row) {
      return row.sliceUsdcMicro == null ||
        row.driverUsdcMicro + row.refundUsdcMicro === row.sliceUsdcMicro;
    });
    return {
      totalDebitNaira: q.totalDebitNaira,
      fareNaira: q.fareNaira,
      feeNaira: q.feeNaira,
      escrowUsdcMicro: q.escrowUsdcMicro,
      driverUsdcMicro: t.driverUsdcMicro,
      refundUsdcMicro: t.refundUsdcMicro,
      lockedUsdcMicro: t.lockedUsdcMicro,
      driverMinor: t.driverMinor,
      refundKobo: t.refundKobo,
      ok: slicesOk &&
        t.driverUsdcMicro + t.refundUsdcMicro + t.lockedUsdcMicro === q.escrowUsdcMicro &&
        t.driverMinor === usdcMicroToDriverMinor(t.driverUsdcMicro, q.corridorId) &&
        t.refundKobo === usdcMicroToKobo(t.refundUsdcMicro) &&
        q.fareNaira + q.feeNaira === q.totalDebitNaira
    };
  }

  /* ---------- time helpers ---------- */
  // Accepts ms numbers, Date objects and ISO strings; null when absent
  // or unparseable. Callers decide whether absence is an error.
  function toMs(value) {
    if (value == null) return null;
    if (typeof value === 'number') return isFinite(value) ? value : null;
    if (value instanceof Date) return value.getTime();
    var parsed = Date.parse(value);
    return isNaN(parsed) ? null : parsed;
  }
  function isoOrNull(ms) { return ms == null ? null : new Date(ms).toISOString(); }

  /* ---------- activity feed ---------- */
  var EVENT_KINDS = [
    'invite', 'accept', 'reject', 'expire', 'fund', 'seal',
    'hour-settled', 'warm-refund', 'dwell', 'dispute', 'silent',
    'withdraw', 'cancel', 'complete',
    'timeout', 'cancel-proposed', 'cancel-accepted'
  ];

  // makeEvent(kind, trip, meta). trip supplies names, route, corridor;
  // meta supplies at (ms/ISO, defaults to now), hour (0-based), verdict,
  // driverMinor, refundKobo, amountUsdcMicro, minutesSilent, dwellHours,
  // reason, reference, tx, id. Text is written for both sides: the
  // trader reads naira and refunds, the driver reads payout currency.
  function makeEvent(kind, trip, meta) {
    if (EVENT_KINDS.indexOf(kind) === -1) throw new Error('unknown event kind: ' + kind);
    var t = trip || {};
    var m = meta || {};
    var corridor = corridorById(t.corridorId) || corridorById(DEFAULT_CORRIDOR_ID);
    var atMs = toMs(m.at);
    if (atMs == null) atMs = Date.now();
    var trader = t.traderName || 'The trader';
    var driver = t.driverName || 'The driver';
    var route = (t.from || corridor.from.split(',')[0]) + ' to ' +
      (t.to || corridor.to.split(',')[0]);
    var hourLabel = m.hour != null ? 'Hour ' + (Number(m.hour) + 1) : 'This hour';
    var driverAmount = m.driverMinor != null
      ? formatMinor(m.driverMinor) + ' ' + driverCurrencyWord(corridor) : null;
    var refundAmount = m.refundKobo != null ? formatMinor(m.refundKobo) + ' naira' : null;
    var usdcAmount = m.amountUsdcMicro != null
      ? usdcDisplay(m.amountUsdcMicro) + ' USDC' : null;
    var title, traderText, driverText;

    switch (kind) {
      case 'invite':
        title = 'Driver invited';
        traderText = 'You invited ' + driver + ' to drive ' + route + '. ' +
          'The invitation expires in 30 minutes.';
        driverText = trader + ' invited you to drive ' + route +
          (t.cargo ? ' (' + t.cargo + ')' : '') + '. Accept within 30 minutes.';
        break;
      case 'accept':
        title = 'Driver accepted';
        traderText = driver + ' accepted the ' + route + ' trip. Fund the escrow to assign it.';
        driverText = 'You accepted the ' + route + ' trip. Payment locks in escrow before loading.';
        break;
      case 'reject':
        title = 'Driver declined';
        traderText = driver + ' declined the ' + route + ' trip. Invite another driver.';
        driverText = 'You declined the ' + route + ' trip.';
        break;
      case 'expire':
        title = 'Invitation expired';
        traderText = 'The invitation to ' + driver + ' expired with no answer. Invite another driver.';
        driverText = 'Your invitation for ' + route + ' expired before you answered.';
        break;
      case 'fund':
        title = 'Escrow funded';
        traderText = 'Escrow funded' + (usdcAmount ? ' with ' + usdcAmount : '') +
          ' for ' + route + '. The driver is paid per cold hour; warm hours refund to you.';
        driverText = trader + ' locked the fare in escrow' +
          (usdcAmount ? ' (' + usdcAmount + ')' : '') +
          '. Each cold hour releases your slice; you cash out in ' +
          driverCurrencyWord(corridor) + '.';
        break;
      case 'seal':
        title = 'Logger sealed';
        traderText = 'Logger sealed at loading' +
          (m.reference ? ' (seal ' + m.reference + ')' : '') +
          '. Readings from this logger decide every hour.';
        driverText = 'Logger sealed at loading' +
          (m.reference ? ' (seal ' + m.reference + ')' : '') +
          '. Keep the cooling on; signed readings decide every hour.';
        break;
      case 'hour-settled':
        title = hourLabel + ' settled' + (m.verdict ? ' (' + m.verdict + ')' : '');
        traderText = hourLabel + ' stayed ' + (m.verdict || 'cold') + '. ' +
          (driverAmount ? driver + ' earned ' + driverAmount + '.' : 'The slice went to ' + driver + '.') +
          (refundAmount && Number(m.refundKobo) > 0
            ? ' ' + refundAmount + ' refunded to you.' : '');
        driverText = hourLabel + ' stayed ' + (m.verdict || 'cold') + '. ' +
          (driverAmount ? 'You earned ' + driverAmount + '.' : 'Your slice was released.');
        break;
      case 'warm-refund':
        title = hourLabel + ' warm, refunded';
        traderText = hourLabel + ' ran warm, so the slice refunded to you' +
          (refundAmount ? ': ' + refundAmount : '') + '.';
        driverText = hourLabel + ' ran warm, so that slice refunded to ' + trader +
          ' instead of paying out. Check the cooling before the next hour settles.';
        break;
      case 'dwell':
        title = 'Border dwell noted';
        traderText = 'The truck is held at the border or inspection' +
          (m.dwellHours != null ? ' (' + m.dwellHours + ' hour' +
            (Number(m.dwellHours) === 1 ? '' : 's') + ' so far)' : '') +
          '. Hours still settle on the signed temperature verdict.';
        driverText = 'Border or inspection hold noted' +
          (m.dwellHours != null ? ' (' + m.dwellHours + ' hour' +
            (Number(m.dwellHours) === 1 ? '' : 's') + ' so far)' : '') +
          '. Keep the cooling running; hours settle on temperature, not on the queue.';
        break;
      case 'dispute':
        title = 'Dispute raised';
        traderText = 'A dispute was raised on the ' + route + ' trip' +
          (m.reason ? ': ' + m.reason : '') +
          '. Settled hours stay as recorded while it is reviewed.';
        driverText = 'A dispute was raised on the ' + route + ' trip' +
          (m.reason ? ': ' + m.reason : '') +
          '. Your settled slices stay as recorded while it is reviewed.';
        break;
      case 'silent':
        title = 'Logger silent';
        traderText = 'No signed readings from the logger' +
          (m.minutesSilent != null ? ' for ' + m.minutesSilent + ' minutes' : '') +
          '. Hours without readings cannot settle as cold until they arrive.';
        driverText = 'Your logger has not reported' +
          (m.minutesSilent != null ? ' for ' + m.minutesSilent + ' minutes' : '') +
          '. Check it is powered and in coverage so cold hours can settle.';
        break;
      case 'withdraw':
        title = 'Driver cashed out';
        traderText = driver + ' cashed out earned slices' +
          (driverAmount ? ' (' + driverAmount + ')' : '') + '.';
        driverText = 'You cashed out' + (driverAmount ? ' ' + driverAmount : ' your earned slices') +
          ' through the anchor' + (m.reference ? ' (reference ' + m.reference + ')' : '') +
          '. Anchor payout is simulated in this demo.';
        break;
      case 'cancel':
        title = 'Trip cancelled';
        traderText = 'The ' + route + ' trip was cancelled' +
          (refundAmount ? ' and ' + refundAmount + ' returned to you' : '') + '.';
        driverText = 'The ' + route + ' trip was cancelled before it started.';
        break;
      case 'timeout':
        title = 'Timeout exit claimed';
        traderText = 'No readings proved the remaining hours, so the unproven ' +
          'slices refunded to you' + (refundAmount ? ': ' + refundAmount : '') +
          '. Proven cold hours stay paid.';
        driverText = 'The trip timed out with hours unproven. Those slices ' +
          'refunded to ' + trader + '; your proven cold hours stay paid.';
        break;
      case 'cancel-proposed':
        title = 'Mutual cancel proposed';
        traderText = 'A mutual cancel was proposed on the ' + route + ' trip. ' +
          'It only closes when the other side accepts; proven cold hours stay paid.';
        driverText = 'A mutual cancel was proposed on the ' + route + ' trip. ' +
          'Accept to refund the unproven remainder to ' + trader + ' now.';
        break;
      case 'cancel-accepted':
        title = 'Mutual cancel accepted';
        traderText = 'Both sides agreed to cancel the ' + route + ' trip. The ' +
          'unproven remainder refunded to you' +
          (refundAmount ? ': ' + refundAmount : '') + '.';
        driverText = 'Both sides agreed to cancel the ' + route + ' trip. Your ' +
          'proven cold hours stay paid; the rest refunded to ' + trader + '.';
        break;
      case 'complete':
        title = 'Trip complete';
        traderText = route + ' is complete. ' +
          (driverAmount ? driver + ' earned ' + driverAmount + ' in total. ' : '') +
          (refundAmount && Number(m.refundKobo) > 0
            ? refundAmount + ' refunded to you. ' : '') +
          'Disputes pause settlement during the trip; after settlement the record is final.';
        driverText = route + ' is complete. ' +
          (driverAmount ? 'You earned ' + driverAmount + ' in total. ' : '') +
          'Cash out through the anchor when ready.';
        break;
    }

    return {
      id: m.id || [t.localId || t.id || 'trip', kind, atMs,
        m.hour != null ? m.hour : ''].join(':'),
      kind: kind,
      at: isoOrNull(atMs),
      atMs: atMs,
      tripLocalId: t.localId || t.id || null,
      corridorId: corridor.id,
      hour: m.hour != null ? Number(m.hour) : null,
      title: title,
      traderText: traderText,
      driverText: driverText,
      text: title + '. ' + traderText,
      tx: m.tx || null,
      simulated: true
    };
  }

  // Newest first by default ('desc'); 'asc' for a timeline. Input is not
  // mutated, and equal timestamps keep their original order.
  function sortEvents(events, order) {
    var dir = order === 'asc' ? 1 : -1;
    return (events || []).map(function (event, i) { return { event: event, i: i }; })
      .sort(function (a, b) {
        var diff = (toMs(a.event.atMs != null ? a.event.atMs : a.event.at) || 0) -
          (toMs(b.event.atMs != null ? b.event.atMs : b.event.at) || 0);
        return diff !== 0 ? dir * diff : a.i - b.i;
      })
      .map(function (wrapped) { return wrapped.event; });
  }

  // Group a feed by 'day' (UTC calendar day), 'kind' or 'trip'. Groups
  // are ordered by their newest event, events inside newest first.
  function groupEvents(events, by) {
    var mode = by || 'day';
    if (['day', 'kind', 'trip'].indexOf(mode) === -1) {
      throw new Error('groupEvents: by must be day, kind or trip');
    }
    var groups = {};
    var order = [];
    sortEvents(events, 'desc').forEach(function (event) {
      var key, label;
      if (mode === 'day') {
        key = (event.at || isoOrNull(event.atMs) || '').slice(0, 10) || 'unknown';
        label = key;
      } else if (mode === 'kind') {
        key = event.kind; label = event.kind;
      } else {
        key = event.tripLocalId || 'unknown'; label = key;
      }
      if (!groups[key]) { groups[key] = { key: key, label: label, events: [] }; order.push(key); }
      groups[key].events.push(event);
    });
    return order.map(function (key) { return groups[key]; });
  }

  /* ---------- silent logger ---------- */
  // Readings are expected every expectedIntervalMs (10 minutes in the
  // simulator). Up to 2 missed intervals is still ok (coverage gaps on
  // the road are normal), up to 6 is late, beyond that the logger is
  // silent and hours cannot settle as cold until readings arrive.
  var LOGGER_LATE_AFTER_INTERVALS = 2;
  var LOGGER_SILENT_AFTER_INTERVALS = 6;

  function loggerHealth(lastReadingAtMs, nowMs, expectedIntervalMs) {
    var now = toMs(nowMs);
    var interval = Number(expectedIntervalMs);
    if (now == null) throw new Error('nowMs is required');
    if (!isFinite(interval) || interval <= 0) {
      throw new Error('expectedIntervalMs must be positive');
    }
    var last = toMs(lastReadingAtMs);
    if (last == null) {
      return {
        status: 'silent', minutesSilent: null, ageMs: null,
        expectedIntervalMs: interval, lastReadingAt: null,
        message: 'No readings received from the logger yet. Hours cannot ' +
          'settle as cold until signed readings arrive.'
      };
    }
    var ageMs = Math.max(0, now - last); // clamp clock skew, never negative
    var minutesSilent = Math.floor(ageMs / 60000);
    var status = ageMs <= LOGGER_LATE_AFTER_INTERVALS * interval ? 'ok'
      : (ageMs <= LOGGER_SILENT_AFTER_INTERVALS * interval ? 'late' : 'silent');
    var message;
    if (status === 'ok') {
      message = 'Logger reporting normally. Last reading ' + minutesSilent +
        ' minute' + (minutesSilent === 1 ? '' : 's') + ' ago.';
    } else if (status === 'late') {
      message = 'Logger is late: no reading for ' + minutesSilent +
        ' minutes. This can be a coverage gap; keep an eye on it.';
    } else {
      message = 'Logger silent for ' + minutesSilent + ' minutes. The truck ' +
        'may be out of coverage or the logger may be off. Hours without ' +
        'signed readings cannot settle as cold until readings arrive.';
    }
    return {
      status: status, minutesSilent: minutesSilent, ageMs: ageMs,
      expectedIntervalMs: interval, lastReadingAt: isoOrNull(last),
      message: message
    };
  }

  /* ---------- disputes ---------- */
  // Open while the trip is in transit and for 24 hours after settlement.
  // Settlement time comes from trip.settledAt / trip.completedAt, or the
  // latest settled row's `at` when every hour has settled. A settled
  // trip with no recorded settlement time is closed rather than guessed.
  function disputeState(trip, nowMs) {
    var t = trip || {};
    var now = toMs(nowMs);
    if (now == null) now = Date.now();
    var state = t.flowState || t.status || 'open';
    function closed(reason) {
      return { open: false, canRaise: false, reason: reason,
        closesAt: null, msRemaining: null, windowHours: 24 };
    }
    if (state === 'cancelled') {
      return closed('This trip was cancelled, so there is nothing to dispute. ' +
        'Fare and fee were refunded on cancel before start.');
    }
    var settledAt = toMs(t.settledAt) != null ? toMs(t.settledAt) : toMs(t.completedAt);
    var rows = t.settled || [];
    if (settledAt == null && t.hours && rows.length >= t.hours) {
      rows.forEach(function (row) {
        var at = toMs(row && row.at);
        if (at != null && (settledAt == null || at > settledAt)) settledAt = at;
      });
    }
    var fullySettled = state === 'settled' || state === 'complete' ||
      state === 'completed' || (t.hours && rows.length >= t.hours && settledAt != null);
    if (fullySettled) {
      if (settledAt == null) {
        return closed('Settlement time was not recorded for this trip, so the ' +
          '24-hour dispute window cannot be verified.');
      }
      var closesAt = settledAt + DISPUTE_WINDOW_MS;
      if (now <= closesAt) {
        return {
          open: true, canRaise: true,
          reason: 'Trip settled. The record is final; disputes pause settlement during the trip.',
          closesAt: isoOrNull(closesAt), msRemaining: closesAt - now, windowHours: 24
        };
      }
      return closed('The dispute window closed 24 hours after settlement (' +
        isoOrNull(closesAt) + ').');
    }
    if (state === 'in-transit') {
      return {
        open: true, canRaise: true,
        reason: 'Trip is in transit. Either side can raise a dispute now; ' +
          'the window stays open until 24 hours after settlement.',
        closesAt: null, msRemaining: null, windowHours: 24
      };
    }
    return closed('The trip has not started yet. Disputes open once the truck ' +
      'is in transit and stay open until 24 hours after settlement.');
  }
  function canRaiseDispute(trip, nowMs) { return disputeState(trip, nowMs).open; }


  /* ---------- locked-funds exits (contract v3 mirror) ---------- */
  // Same clocks as the contract: claim_timeout opens 24h after the
  // expected end (funding time + trip hours, or the contract's
  // expected_end when read back), or 72h after a dispute opened,
  // whichever comes first. Unproven slices refund the trader; proven
  // cold slices stay with the driver. Mutual cancel needs both sides.
  var TIMEOUT_GRACE_MS = 24 * 60 * 60 * 1000;
  var DISPUTE_AUTO_RELEASE_MS = 72 * 60 * 60 * 1000;

  function exitState(trip, nowMs) {
    var t = trip || {};
    var now = toMs(nowMs);
    if (now == null) now = Date.now();
    var state = t.flowState || t.status || 'open';
    var closed = state === 'settled' || state === 'cancelled' ||
      state === 'complete' || state === 'completed' || !!t.exitReason;
    var expectedEnd = toMs(t.expectedEndAt);
    if (expectedEnd == null) {
      var start = toMs(t.funding && t.funding.fundedAt);
      if (start == null) start = toMs(t.fundedAt);
      if (start != null && t.hours) expectedEnd = start + Number(t.hours) * 3600 * 1000;
    }
    var timeoutAt = expectedEnd == null ? null : expectedEnd + TIMEOUT_GRACE_MS;
    var disputeOpened = t.disputeOpen ? toMs(t.disputeOpenedAt) : null;
    var disputeAutoReleaseAt = disputeOpened == null ? null
      : disputeOpened + DISPUTE_AUTO_RELEASE_MS;
    var deadlines = [timeoutAt, disputeAutoReleaseAt].filter(function (d) { return d != null; });
    var claimAt = deadlines.length ? Math.min.apply(null, deadlines) : null;
    var claimable = !closed && claimAt != null && now > claimAt;
    var rows = t.settled || [];
    var paid = rows.reduce(function (sum, r) { return sum + Number(r.driverPaidStroops || 0); }, 0);
    var refunded = rows.reduce(function (sum, r) { return sum + Number(r.traderRefundedStroops || 0); }, 0)
      + Number(t.exitRefundStroops || 0);
    var remainderStroops = t.totalStroops != null
      ? Math.max(0, Number(t.totalStroops) - paid - refunded) : null;
    var proposedBy = t.cancelProposedBy || null;
    return {
      closed: closed,
      exitReason: t.exitReason || null,
      expectedEndAt: isoOrNull(expectedEnd),
      timeoutAt: isoOrNull(timeoutAt),
      disputeAutoReleaseAt: isoOrNull(disputeAutoReleaseAt),
      claimAt: isoOrNull(claimAt),
      claimable: claimable,
      claimVia: claimable
        ? (disputeAutoReleaseAt != null && now > disputeAutoReleaseAt &&
            (timeoutAt == null || disputeAutoReleaseAt <= timeoutAt)
            ? 'stalled-dispute' : 'no-show')
        : null,
      msUntilClaim: claimAt == null ? null : Math.max(0, claimAt - now),
      remainderStroops: remainderStroops,
      cancelProposedBy: proposedBy,
      canProposeCancel: !closed && !proposedBy,
      canAcceptCancelAs: !closed && proposedBy
        ? (proposedBy === 'trader' ? 'driver' : 'trader') : null,
      message: closed
        ? 'This trip is closed' + (t.exitReason ? ' (' + t.exitReason + ')' : '') +
          '. Escrow for it is at zero.'
        : claimAt == null
          ? 'The exit clock starts when escrow is funded.'
          : claimable
            ? 'Exit open: claiming now refunds every unproven slice to the ' +
              'trader. Proven cold hours stay paid.'
            : 'If no readings arrive, the remaining fare auto-refunds to the ' +
              'trader after ' + isoOrNull(claimAt) + '.'
    };
  }

  /* ---------- receipts ---------- */
  // traderReceipt(trip, quote, settledRows) / driverReceipt(...).
  // quote and rows may be omitted when the trip carries fareNaira, hours,
  // corridorId and settled rows. Hashes print only when present.
  function receiptContext(trip, q, settledRows) {
    var t = trip || {};
    var theQuote = q || quote(t.fareNaira, t.hours, t.corridorId);
    var rows = settledRows || t.settled || [];
    var totals = totalsForRows(theQuote, rows);
    var corridor = theQuote.corridor;
    var dwellHours = totals.dwellHours > 0 ? totals.dwellHours
      : (Number(t.dwellHours) || 0);
    return { trip: t, quote: theQuote, rows: rows.map(normalizeRow),
      totals: totals, corridor: corridor, dwellHours: dwellHours };
  }
  function receiptHeader(ctx, side) {
    var t = ctx.trip, corridor = ctx.corridor;
    var lines = [
      'ChillPay receipt (' + side + ')',
      (t.from || corridor.from.split(',')[0]) + ' to ' +
        (t.to || corridor.to.split(',')[0]) + (t.cargo ? ' · ' + t.cargo : ''),
      'Corridor: ' + corridor.label + ' (' + corridor.payInCurrency +
        ' in, USDC escrow, ' + corridor.payoutCurrency + ' out)',
      'Trader: ' + (t.traderName || 'Trader') + ' · Driver: ' + (t.driverName || 'Driver'),
      'Status: ' + (t.flowState || t.status || 'open') + ' · ' +
        ctx.totals.settledHours + ' of ' + ctx.quote.hours + ' hours settled',
      'Cold hours: ' + ctx.totals.coldHours + ' · Partial: ' +
        ctx.totals.partialHours + ' · Warm: ' + ctx.totals.warmHours
    ];
    if (ctx.dwellHours > 0) {
      lines.push('Border dwell noted: ' + ctx.dwellHours + ' hour' +
        (ctx.dwellHours === 1 ? '' : 's') +
        ' held at border/inspection. Settlement follows the signed ' +
        'temperature verdict for each hour.');
    }
    return lines;
  }
  function receiptFooter(ctx) {
    var t = ctx.trip;
    var lines = [];
    if (t.onchainTripId != null) lines.push('Stellar testnet trip #' + t.onchainTripId);
    if (t.createTx) lines.push('Escrow lock tx: ' + t.createTx);
    ctx.rows.slice().sort(function (a, b) { return a.hour - b.hour; })
      .forEach(function (row) {
        if (row.tx) {
          lines.push('Hour ' + (row.hour + 1) + ' ' + row.verdict +
            (row.dwell ? ' (dwell)' : '') + ': ' + row.tx);
        }
      });
    if (t.cancelTx) lines.push('Cancel tx: ' + t.cancelTx);
    if (t.withdrawTx) lines.push('Cash-out tx: ' + t.withdrawTx);
    lines.push('Simulated demo rates, not live quotes: 1 USDC = ' +
      groupThousands(NGN_PER_USDC) + ' naira' +
      (ctx.corridor.payoutCurrency === 'GHS'
        ? ', 1 USDC = ' + GHS_PER_USDC.toFixed(2) + ' cedis' : '') +
      ' (' + FX.asOf + '). Anchor cash-in/cash-out simulated in this demo.');
    return lines;
  }

  function traderReceipt(trip, q, settledRows) {
    var ctx = receiptContext(trip, q, settledRows);
    var quoteObj = ctx.quote, totals = ctx.totals;
    var lines = receiptHeader(ctx, 'trader');
    lines.push('You paid: ' + groupThousands(quoteObj.totalDebitNaira) + ' naira (' +
      groupThousands(quoteObj.fareNaira) + ' fare + ' +
      groupThousands(quoteObj.feeNaira) + ' fee)');
    lines.push('Escrow locked: ' + formatUsdcMicro(quoteObj.escrowUsdcMicro) + ' USDC');
    lines.push('Driver earned: ' + formatMinor(totals.driverMinor) + ' ' +
      driverCurrencyWord(ctx.corridor) + ' (' +
      formatUsdcMicro(totals.driverUsdcMicro) + ' USDC)');
    lines.push('Refunded to you: ' + formatMinor(totals.refundKobo) + ' naira (' +
      formatUsdcMicro(totals.refundUsdcMicro) + ' USDC)');
    if (totals.lockedUsdcMicro > 0) {
      lines.push('Still locked in escrow: ' +
        formatUsdcMicro(totals.lockedUsdcMicro) + ' USDC');
    }
    var dispute = disputeState(ctx.trip, Date.now());
    if (dispute.open && dispute.closesAt) {
      lines.push('Disputes open until ' + dispute.closesAt + ' (24 hours after settlement).');
    }
    return lines.concat(receiptFooter(ctx)).join('\n');
  }

  function driverReceipt(trip, q, settledRows) {
    var ctx = receiptContext(trip, q, settledRows);
    var quoteObj = ctx.quote, totals = ctx.totals, t = ctx.trip;
    var word = driverCurrencyWord(ctx.corridor);
    var lines = receiptHeader(ctx, 'driver');
    lines.push('Fare locked in escrow: ' + formatUsdcMicro(quoteObj.escrowUsdcMicro) +
      ' USDC (full earn ' + quoteObj.driverFullEarn + ' if every hour stays cold)');
    lines.push('You earned: ' + formatMinor(totals.driverMinor) + ' ' + word +
      ' (' + formatUsdcMicro(totals.driverUsdcMicro) + ' USDC)');
    if (totals.refundUsdcMicro > 0) {
      lines.push('Warm/partial deductions: ' + formatMinor(totals.warmDeductedMinor) +
        ' ' + word + ' refunded to the trader (' +
        formatUsdcMicro(totals.refundUsdcMicro) + ' USDC)');
    }
    if (totals.lockedUsdcMicro > 0) {
      lines.push('Still to settle: ' + formatUsdcMicro(totals.lockedUsdcMicro) +
        ' USDC locked in escrow');
    }
    if (t.withdrawnMinor != null) {
      lines.push('Cashed out: ' + formatMinor(t.withdrawnMinor) + ' ' + word +
        (t.withdrawReference ? ' (reference ' + t.withdrawReference + ')' : '') +
        '. Anchor payout simulated in this demo.');
    } else if (totals.driverMinor > 0) {
      lines.push('Cash out through the ' +
        (ctx.corridor.payoutCurrency === 'GHS' ? 'Ghana' : 'Nigeria') +
        ' anchor when ready. Anchor payout simulated in this demo.');
    }
    return lines.concat(receiptFooter(ctx)).join('\n');
  }

  return {
    FEE_BPS: FEE_BPS, MICRO_PER_USDC: MICRO_PER_USDC,
    DISPUTE_WINDOW_MS: DISPUTE_WINDOW_MS, LIMITS: LIMITS,
    NGN_PER_USDC: NGN_PER_USDC, GHS_PER_USDC: GHS_PER_USDC, FX: FX,
    CORRIDORS: CORRIDORS, DEFAULT_CORRIDOR_ID: DEFAULT_CORRIDOR_ID,
    corridorById: corridorById, listCorridors: listCorridors,
    enabledCorridors: enabledCorridors, requireCorridor: requireCorridor,
    fareNairaToUsdcMicro: fareNairaToUsdcMicro,
    koboToUsdcMicro: koboToUsdcMicro,
    usdcMicroToKobo: usdcMicroToKobo,
    usdcMicroToPesewas: usdcMicroToPesewas,
    usdcMicroToDriverMinor: usdcMicroToDriverMinor,
    formatMinor: formatMinor, formatNairaKobo: formatNairaKobo,
    formatDriverMinor: formatDriverMinor, formatUsdcMicro: formatUsdcMicro,
    splitMicro: splitMicro,
    quote: quote, crossBorderQuote: quote, previewSlices: previewSlices,
    settleSlices: settleSlices, totalsForRows: totalsForRows,
    conservation: conservation,
    EVENT_KINDS: EVENT_KINDS, makeEvent: makeEvent,
    sortEvents: sortEvents, groupEvents: groupEvents,
    LOGGER_LATE_AFTER_INTERVALS: LOGGER_LATE_AFTER_INTERVALS,
    LOGGER_SILENT_AFTER_INTERVALS: LOGGER_SILENT_AFTER_INTERVALS,
    loggerHealth: loggerHealth,
    disputeState: disputeState, canRaiseDispute: canRaiseDispute,
    TIMEOUT_GRACE_MS: TIMEOUT_GRACE_MS,
    DISPUTE_AUTO_RELEASE_MS: DISPUTE_AUTO_RELEASE_MS,
    exitState: exitState,
    traderReceipt: traderReceipt, driverReceipt: driverReceipt
  };
});

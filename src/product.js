// ChillPay product logic. Pure module, no DOM, no network.
// Runs in the browser app (app.html) and in Node unit tests.
// Money: fare in naira, escrowed as Circle USDC on Stellar testnet at a
// simulated demo rate (1500 NGN/USDC, src/crossborder.js). Driver earns
// cedis on the Lagos-Accra corridor. Rates are labelled simulated.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChillPayProduct = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var NAIRA_PER_USDC = 1500; // simulated demo rate, see crossborder.js
  var NAIRA_PER_XLM = NAIRA_PER_USDC; // legacy alias
  var STROOPS_PER_XLM = 10000000;
  var LIMITS = {
    hoursMin: 1, hoursMax: 72,
    fareMin: 5000, fareMax: 2000000,
    thresholdMin: -5, thresholdMax: 15,
    graceMinutesMax: 30, nameMax: 40, placeMax: 40, cargoMax: 60
  };
  var GRACE_OPTIONS = [0, 5, 10, 15, 20];

  function cleanText(v) { return typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : ''; }

  function validateTripInput(input) {
    var raw = input || {};
    var errors = {};
    var value = {
      traderName: cleanText(raw.traderName),
      driverName: cleanText(raw.driverName),
      from: cleanText(raw.from),
      to: cleanText(raw.to),
      cargo: cleanText(raw.cargo),
      thresholdC: Number(raw.thresholdC),
      hours: Number(raw.hours),
      fareNaira: Number(raw.fareNaira),
      graceMinutes: Number(raw.graceMinutes),
      corridorId: cleanText(raw.corridorId) || 'lagos-accra'
    };
    if (!value.traderName) errors.traderName = 'Enter the trader name.';
    else if (value.traderName.length > LIMITS.nameMax) errors.traderName = 'Trader name is too long.';
    if (!value.driverName) errors.driverName = 'Enter the driver name.';
    else if (value.driverName.length > LIMITS.nameMax) errors.driverName = 'Driver name is too long.';
    if (!value.from) errors.from = 'Enter where the truck loads.';
    else if (value.from.length > LIMITS.placeMax) errors.from = 'Loading place is too long.';
    if (!value.to) errors.to = 'Enter where the truck is going.';
    else if (value.to.length > LIMITS.placeMax) errors.to = 'Destination is too long.';
    if (value.from && value.to && value.from.toLowerCase() === value.to.toLowerCase()) {
      errors.to = 'Destination must differ from the loading place.';
    }
    if (!value.cargo) errors.cargo = 'Say what is in the crate, for example fresh fish.';
    else if (value.cargo.length > LIMITS.cargoMax) errors.cargo = 'Cargo description is too long.';
    if (!isFinite(value.thresholdC) || value.thresholdC < LIMITS.thresholdMin || value.thresholdC > LIMITS.thresholdMax) {
      errors.thresholdC = 'Temperature limit must be between -5 and 15 degrees C.';
    }
    if (!Number.isInteger(value.hours) || value.hours < LIMITS.hoursMin || value.hours > LIMITS.hoursMax) {
      errors.hours = 'Trip length must be a whole number of hours, 1 to 72.';
    }
    if (!Number.isInteger(value.fareNaira) || value.fareNaira < LIMITS.fareMin || value.fareNaira > LIMITS.fareMax) {
      errors.fareNaira = 'Fare must be a whole naira amount from 5,000 to 2,000,000.';
    }
    if (['lagos-accra', 'lagos-abuja'].indexOf(value.corridorId) === -1) {
      errors.corridorId = value.corridorId === 'lagos-cotonou'
        ? 'Lagos to Cotonou is roadmap: no live XOF anchor yet.'
        : 'Pick a corridor: Lagos to Accra, or Lagos to Abuja (local).';
    }
    if (GRACE_OPTIONS.indexOf(value.graceMinutes) === -1) {
      errors.graceMinutes = 'Pick a grace allowance of 0, 5, 10, 15 or 20 warm minutes per hour.';
    }
    var ok = Object.keys(errors).length === 0;
    if (ok) {
      value.thresholdCx10 = Math.round(value.thresholdC * 10);
      value.thresholdC = value.thresholdCx10 / 10;
      value.graceBps = Math.round(value.graceMinutes / 60 * 10000);
      value.totalStroops = fareToStroops(value.fareNaira);
    }
    return { ok: ok, errors: errors, value: ok ? value : null };
  }

  function fareToStroops(fareNaira) {
    return Math.round(fareNaira / NAIRA_PER_USDC * STROOPS_PER_XLM); // USDC base units, 7dp
  }
  function stroopsToNaira(stroops, fareNaira, totalStroops) {
    if (!totalStroops) return 0;
    return Math.round(Number(stroops) / Number(totalStroops) * fareNaira);
  }

  function splitAmount(total, hours) {
    var base = Math.floor(total / hours);
    var remainder = total - base * hours;
    var out = [];
    for (var i = 0; i < hours; i++) out.push(base + (i < remainder ? 1 : 0));
    return out;
  }

  // Slice preview shown before locking. Conservation holds in both units.
  function previewSlices(value) {
    var kobo = splitAmount(value.fareNaira * 100, value.hours);
    var stroops = splitAmount(value.totalStroops, value.hours);
    return kobo.map(function (k, i) {
      return { hour: i, naira: k / 100, stroops: stroops[i] };
    });
  }

  // Short sealed-logger fingerprint both sides can read aloud and compare.
  function loggerFingerprint(pubkeyHex) {
    var hex = String(pubkeyHex || '').replace(/[^0-9a-f]/gi, '').toUpperCase();
    if (hex.length < 8) throw new Error('logger pubkey hex too short');
    return hex.slice(0, 4) + '-' + hex.slice(4, 8);
  }

  /* ---------- trip code ---------- */
  // The code carries the public trip terms so a driver can reconstruct the
  // trip on this device. It never carries secret keys. Settling and cancel
  // need the throwaway keys kept in this browser's local history, which is
  // why cross-device join is read-only until a backend exists.
  function checksum(text) {
    var h = 0x811c9dc5;
    for (var i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ('000000' + h.toString(16)).slice(-6).toUpperCase();
  }
  function toBase64Url(text) {
    var b64;
    if (typeof Buffer !== 'undefined') b64 = Buffer.from(text, 'utf8').toString('base64');
    else b64 = btoa(unescape(encodeURIComponent(text)));
    return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function fromBase64Url(code) {
    var b64 = code.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    if (typeof Buffer !== 'undefined') return Buffer.from(b64, 'base64').toString('utf8');
    return decodeURIComponent(escape(atob(b64)));
  }

  function encodeTripCode(trip) {
    var payload = {
      v: 1,
      traderName: trip.traderName, driverName: trip.driverName,
      from: trip.from, to: trip.to, cargo: trip.cargo,
      thresholdC: trip.thresholdC, hours: trip.hours,
      fareNaira: trip.fareNaira, graceMinutes: trip.graceMinutes,
      totalStroops: trip.totalStroops, corridorId: trip.corridorId || 'lagos-accra',
      contractId: trip.contractId || null,
      onchainTripId: trip.onchainTripId != null ? trip.onchainTripId : null,
      traderAddr: trip.traderAddr || null, driverAddr: trip.driverAddr || null,
      loggerPubkeyHex: trip.loggerPubkeyHex || null,
      createTx: trip.createTx || null,
      createdAt: trip.createdAt || null
    };
    var body = toBase64Url(JSON.stringify(payload));
    return 'CP1-' + body + '-' + checksum(body);
  }

  function decodeTripCode(code) {
    var text = cleanText(code).replace(/\s+/g, '');
    var m = /^CP1-([A-Za-z0-9_-]+)-([0-9A-Fa-f]{6})$/.exec(text);
    if (!m) throw new Error('That trip code does not look right. Paste the full code, starting with CP1-.');
    if (checksum(m[1]) !== m[2].toUpperCase()) {
      throw new Error('That trip code has a typo in it. Copy it again in full.');
    }
    var payload;
    try { payload = JSON.parse(fromBase64Url(m[1])); }
    catch (e) { throw new Error('That trip code could not be read. Copy it again in full.'); }
    if (!payload || payload.v !== 1) throw new Error('That trip code is from a newer ChillPay. Update and try again.');
    var checked = validateTripInput(payload);
    if (!checked.ok) throw new Error('That trip code carries invalid trip terms.');
    return Object.assign({}, payload, checked.value);
  }

  /* ---------- simulator readings ---------- */
  // Six readings of 10 minutes. Cooling on settles near limit minus 2C,
  // cooling off climbs well above the limit. Small per-reading variation
  // keeps batches realistic; verdicts still come from the contract.
  function readingsForHour(opts) {
    var thresholdC = opts.thresholdC;
    var hour = opts.hour || 0;
    var readings = [];
    for (var i = 0; i < 6; i++) {
      var wobble = ((hour * 7 + i * 3) % 5 - 2) * 0.2; // -0.4..+0.4, deterministic
      var tempC = opts.cooling
        ? Math.round((thresholdC - 2 + wobble) * 10) / 10
        : Math.round((thresholdC + 9 + i * 0.8 + wobble) * 10) / 10;
      readings.push({ tempC: tempC, minutes: 10 });
    }
    return readings;
  }

  function hourVerdict(readings, thresholdC, graceMinutes) {
    var cold = 0, total = 0;
    readings.forEach(function (r) { total += r.minutes; if (r.tempC <= thresholdC) cold += r.minutes; });
    if (total - cold <= graceMinutes) return 'cold';
    return cold === 0 ? 'warm' : 'partial';
  }

  /* ---------- history ---------- */
  function upsertTrip(list, trip) {
    var out = (list || []).filter(function (t) { return t.localId !== trip.localId; });
    out.unshift(trip);
    return out;
  }

  function tripTotals(trip) {
    var rows = trip.settled || [];
    var driverPaid = rows.reduce(function (s, r) { return s + Number(r.driverPaidStroops || 0); }, 0);
    var refunded = rows.reduce(function (s, r) { return s + Number(r.traderRefundedStroops || 0); }, 0)
      + Number(trip.exitRefundStroops || 0);
    if (trip.status === 'cancelled' && !trip.exitReason) {
      refunded = Number(trip.totalStroops || 0); driverPaid = 0;
    }
    return {
      driverPaidStroops: driverPaid,
      traderRefundedStroops: refunded,
      lockedStroops: Math.max(0, Number(trip.totalStroops || 0) - driverPaid - refunded),
      settledHours: rows.length,
      coldHours: rows.filter(function (r) { return r.verdict === 'cold'; }).length,
      warmHours: rows.filter(function (r) { return r.verdict === 'warm'; }).length,
      partialHours: rows.filter(function (r) { return r.verdict === 'partial'; }).length
    };
  }

  // Cold-hours record per driver name, from this device's history only.
  function coldRecordByDriver(trips) {
    var byDriver = {};
    (trips || []).forEach(function (trip) {
      var name = trip.driverName || 'Unknown driver';
      if (!byDriver[name]) {
        byDriver[name] = { driverName: name, trips: 0, settledHours: 0, coldHours: 0,
          warmHours: 0, partialHours: 0, earnedStroops: 0 };
      }
      var rec = byDriver[name];
      var totals = tripTotals(trip);
      rec.trips += 1;
      rec.settledHours += totals.settledHours;
      rec.coldHours += totals.coldHours;
      rec.warmHours += totals.warmHours;
      rec.partialHours += totals.partialHours;
      rec.earnedStroops += totals.driverPaidStroops;
    });
    return Object.keys(byDriver).map(function (k) {
      var rec = byDriver[k];
      rec.coldRate = rec.settledHours ? rec.coldHours / rec.settledHours : null;
      return rec;
    }).sort(function (a, b) { return b.coldHours - a.coldHours || b.trips - a.trips; });
  }

  function receiptText(trip) {
    var t = tripTotals(trip);
    var paidNaira = stroopsToNaira(t.driverPaidStroops, trip.fareNaira, trip.totalStroops);
    var refundNaira = stroopsToNaira(t.traderRefundedStroops, trip.fareNaira, trip.totalStroops);
    var lines = [
      'ChillPay receipt',
      trip.from + ' to ' + trip.to + ' · ' + trip.cargo,
      'Trader: ' + trip.traderName + ' · Driver: ' + trip.driverName,
      'Fare locked: ' + trip.fareNaira.toLocaleString('en-NG') + ' naira (' +
        (trip.totalStroops / STROOPS_PER_XLM) + ' testnet USDC escrow, simulated rate)',
      'Status: ' + trip.status + ' · ' + t.settledHours + ' of ' + trip.hours + ' hours settled',
      'Cold hours: ' + t.coldHours + ' · Partial: ' + t.partialHours + ' · Warm: ' + t.warmHours,
      'Driver earned: ' + paidNaira.toLocaleString('en-NG') + ' naira equivalent',
      'Refunded to trader: ' + refundNaira.toLocaleString('en-NG') + ' naira'
    ];
    if (trip.onchainTripId != null) lines.push('Stellar testnet trip #' + trip.onchainTripId);
    if (trip.createTx) lines.push('Lock tx: ' + trip.createTx);
    (trip.settled || []).forEach(function (r) {
      lines.push('Hour ' + (r.hour + 1) + ' ' + r.verdict + ': ' + r.tx);
    });
    if (trip.cancelTx) lines.push('Cancel tx: ' + trip.cancelTx);
    if (trip.exitReason) lines.push('Exit: ' + trip.exitReason +
      (trip.exitTx ? ' · ' + trip.exitTx : ''));
    return lines.join('\n');
  }

  return {
    NAIRA_PER_XLM: NAIRA_PER_XLM, NAIRA_PER_USDC: NAIRA_PER_USDC, STROOPS_PER_XLM: STROOPS_PER_XLM,
    LIMITS: LIMITS, GRACE_OPTIONS: GRACE_OPTIONS,
    validateTripInput: validateTripInput,
    fareToStroops: fareToStroops, stroopsToNaira: stroopsToNaira,
    splitAmount: splitAmount, previewSlices: previewSlices,
    loggerFingerprint: loggerFingerprint,
    encodeTripCode: encodeTripCode, decodeTripCode: decodeTripCode,
    readingsForHour: readingsForHour, hourVerdict: hourVerdict,
    upsertTrip: upsertTrip, tripTotals: tripTotals,
    coldRecordByDriver: coldRecordByDriver, receiptText: receiptText
  };
});

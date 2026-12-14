// ChillPay slice math engine. Pure module, no DOM, no network.
// Money is integer minor units (kobo). Conservation invariant:
// driverPaid + traderRefunded === totalLocked, always.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChillPaySlices = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULTS = { thresholdC: 4, graceWarmFraction: 0.25 };

  function splitSlices(totalMinor, hours) {
    if (!Number.isInteger(totalMinor) || totalMinor <= 0) throw new Error('totalMinor must be a positive integer');
    if (!Number.isInteger(hours) || hours <= 0) throw new Error('hours must be a positive integer');
    var base = Math.floor(totalMinor / hours);
    var remainder = totalMinor - base * hours;
    var slices = [];
    for (var i = 0; i < hours; i++) slices.push(base + (i < remainder ? 1 : 0));
    return slices;
  }

  // readings: array of { tempC, minutes } covering one hour.
  // Cold fraction = share of minutes at or below threshold.
  // Grace: up to graceWarmFraction warm minutes still pays in full
  // (door openings, loading stops). Beyond grace, pay is pro-rata
  // on cold minutes only, remainder refunds to the trader.
  function evaluateHour(sliceMinor, readings, opts) {
    var o = Object.assign({}, DEFAULTS, opts || {});
    if (!Array.isArray(readings) || readings.length === 0) throw new Error('readings required');
    var totalMin = 0, coldMin = 0;
    readings.forEach(function (r) {
      if (!(r.minutes > 0)) throw new Error('reading minutes must be positive');
      totalMin += r.minutes;
      if (r.tempC <= o.thresholdC) coldMin += r.minutes;
    });
    var coldFraction = coldMin / totalMin;
    var warmFraction = 1 - coldFraction;
    var payFraction = warmFraction <= o.graceWarmFraction ? 1 : coldFraction;
    var driverPaid = Math.round(sliceMinor * payFraction);
    return {
      sliceMinor: sliceMinor,
      coldFraction: coldFraction,
      verdict: payFraction === 1 ? 'cold' : (driverPaid === 0 ? 'warm' : 'partial'),
      driverPaid: driverPaid,
      traderRefunded: sliceMinor - driverPaid
    };
  }

  function settleTrip(totalMinor, hourlyReadings, opts) {
    var slices = splitSlices(totalMinor, hourlyReadings.length);
    var hours = hourlyReadings.map(function (readings, i) {
      return evaluateHour(slices[i], readings, opts);
    });
    var driverPaid = hours.reduce(function (s, h) { return s + h.driverPaid; }, 0);
    var traderRefunded = hours.reduce(function (s, h) { return s + h.traderRefunded; }, 0);
    return { totalLocked: totalMinor, driverPaid: driverPaid, traderRefunded: traderRefunded, hours: hours };
  }

  return { splitSlices: splitSlices, evaluateHour: evaluateHour, settleTrip: settleTrip, DEFAULTS: DEFAULTS };
});

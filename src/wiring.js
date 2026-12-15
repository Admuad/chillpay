// ChillPay live-wiring helpers. Pure module, no DOM, no network.
// Same code runs in the browser scene and in Node unit tests.
// Canonical batch form must match src/logger.js and the Soroban contract:
//   chillpay/v1|<tripId>|<hour>|<seq>|<tempCx10>:<minutes>,...

(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChillPayWiring = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONTRACT_ID = 'CBOLAJ6A72MWMI7G4CGFBKQYTHXI6DVUQ3OXQU2N7X7IWNEZYXI5SM6Y'; // v2: dwell + dispute
  var SHOWCASE_CONTRACT_ID = 'CDABYUQIVQ2RG6PJ3Z7S66DOVXHX3U26UKVX4U6F5NXS2O4IRWQXKGWN'; // v1 showcase
  var USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'; // Circle, testnet
  var USDC_SAC = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
  var HORIZON_URL = 'https://horizon-testnet.stellar.org';
  var RPC_URL = 'https://soroban-testnet.stellar.org';
  var FRIENDBOT_URL = 'https://friendbot.stellar.org';
  var EXPLORER_BASE = 'https://stellar.expert/explorer/testnet';
  var STROOPS_PER_XLM = 10000000;
  var TOTAL_STROOPS = 80000000; // showcase v1: 8 XLM testnet settlement behind the ₦150,000 / 100 USDC story
  var HOURS = 8;

  function canonicalBatch(batch) {
    if (!batch || typeof batch.tripId !== 'string' || batch.tripId.length === 0) {
      throw new Error('tripId required');
    }
    if (!Number.isInteger(batch.hour) || batch.hour < 0) throw new Error('hour must be a non-negative integer');
    if (!Number.isInteger(batch.seq) || batch.seq < 0) throw new Error('seq must be a non-negative integer');
    if (!Array.isArray(batch.readings) || batch.readings.length === 0) throw new Error('readings required');
    var parts = batch.readings.map(function (r) {
      if (!Number.isInteger(r.tempCx10)) throw new Error('tempCx10 must be an integer (tenths of a degree C)');
      if (!Number.isInteger(r.minutes) || r.minutes <= 0) throw new Error('reading minutes must be a positive integer');
      return r.tempCx10 + ':' + r.minutes;
    });
    return ['chillpay/v1', batch.tripId, batch.hour, batch.seq, parts.join(',')].join('|');
  }

  // Scene readings are { tempC, minutes }; signed/contract readings are
  // integer tenths. Rounding here is the single conversion point.
  function toContractReadings(readings) {
    return readings.map(function (r) {
      return { tempCx10: Math.round(r.tempC * 10), minutes: r.minutes };
    });
  }

  function dwellCanonical(tripId, hour, dwellMinutes) {
    return 'chillpay-dwell/v1|' + tripId + '|' + hour + '|' + dwellMinutes;
  }
  function formatUsdc(baseUnits) {
    var n = Number(baseUnits) / 10000000;
    return (Number.isInteger(n) ? String(n) : n.toFixed(7).replace(/0+$/, '').replace(/\.$/, '')) + ' USDC';
  }
  function explorerTxUrl(hash) {
    if (!/^[0-9a-f]{64}$/i.test(hash || '')) throw new Error('tx hash must be 64 hex chars');
    return EXPLORER_BASE + '/tx/' + hash.toLowerCase();
  }
  function explorerContractUrl(id) {
    return EXPLORER_BASE + '/contract/' + (id || CONTRACT_ID);
  }
  function explorerAccountUrl(addr) {
    return EXPLORER_BASE + '/account/' + addr;
  }

  function shortHash(hash) {
    if (!hash || hash.length < 12) return hash || '';
    return hash.slice(0, 6) + '…' + hash.slice(-4);
  }
  function shortAddr(addr) {
    if (!addr || addr.length < 12) return addr || '';
    return addr.slice(0, 4) + '…' + addr.slice(-4);
  }

  function formatXlm(stroops) {
    var n = Number(stroops) / STROOPS_PER_XLM;
    return (Number.isInteger(n) ? String(n) : n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')) + ' XLM';
  }

  // Proof panel state machine. Honest states only: a hash appears in state
  // only after the network confirmed it; failure keeps confirmed hours and
  // marks the rest local, never inventing hashes.
  // phase: idle | funding | locking | live | local | done | partial
  function initialProof(hours) {
    return {
      phase: 'idle',
      message: 'Press Start trip. The scene tries live Stellar testnet first, with fresh throwaway keys made in your browser. No wallet, no sign-up.',
      contractId: SHOWCASE_CONTRACT_ID, // showcase scene settles v1; product app uses CONTRACT_ID v2
      tripId: null,
      trader: null,
      driver: null,
      createTx: null,
      hours: Array.from({ length: hours || HOURS }, function (_, i) {
        return { hour: i, status: 'waiting', tx: null, driverPaid: null, traderRefunded: null };
      }),
      readBack: null,
      error: null
    };
  }

  function reduceProof(state, event) {
    var s = Object.assign({}, state, { hours: state.hours.map(function (h) { return Object.assign({}, h); }) });
    switch (event.type) {
      case 'funding':
        s.phase = 'funding';
        s.message = 'Making fresh testnet keys in your browser and funding them from friendbot…';
        s.trader = event.trader; s.driver = event.driver;
        break;
      case 'locking':
        s.phase = 'locking';
        s.message = 'Locking 8 testnet XLM in the showcase v1 contract and sealing the logger key…';
        break;
      case 'locked':
        s.phase = 'live';
        s.tripId = event.tripId; s.createTx = event.createTx;
        s.message = 'Live on Stellar testnet. Trip #' + event.tripId + ' locked. Each hour settles on-chain as the scene plays.';
        break;
      case 'hour-pending':
        s.hours[event.hour].status = 'pending';
        break;
      case 'hour-confirmed':
        s.hours[event.hour] = {
          hour: event.hour, status: 'confirmed', tx: event.tx,
          driverPaid: event.driverPaid, traderRefunded: event.traderRefunded
        };
        break;
      case 'hour-local':
        if (s.hours[event.hour].status !== 'confirmed') s.hours[event.hour].status = 'local';
        break;
      case 'readback':
        s.readBack = event.readBack;
        break;
      case 'failed': {
        var confirmed = s.hours.filter(function (h) { return h.status === 'confirmed'; }).length;
        s.error = event.error;
        s.phase = confirmed > 0 ? 'partial' : 'local';
        s.message = confirmed > 0
          ? 'Live wiring failed partway (' + event.error + '). ' + confirmed + ' hour(s) above are real testnet settlements; the rest settled locally only. No hashes invented.'
          : 'Live wiring failed (' + event.error + '). The scene is settling locally only. No hashes invented.';
        s.hours.forEach(function (h) { if (h.status === 'pending' || h.status === 'waiting') h.status = 'local'; });
        break;
      }
      case 'done':
        if (s.phase === 'live') {
          s.phase = 'done';
          s.message = 'Trip settled on Stellar testnet. Every hash below is real and links to the explorer.';
        }
        break;
      default:
        throw new Error('unknown proof event: ' + event.type);
    }
    return s;
  }

  return {
    CONTRACT_ID: CONTRACT_ID, SHOWCASE_CONTRACT_ID: SHOWCASE_CONTRACT_ID,
    USDC_ISSUER: USDC_ISSUER, USDC_SAC: USDC_SAC, HORIZON_URL: HORIZON_URL,
    RPC_URL: RPC_URL, FRIENDBOT_URL: FRIENDBOT_URL,
    EXPLORER_BASE: EXPLORER_BASE, TOTAL_STROOPS: TOTAL_STROOPS, HOURS: HOURS,
    canonicalBatch: canonicalBatch, toContractReadings: toContractReadings,
    explorerTxUrl: explorerTxUrl, explorerContractUrl: explorerContractUrl,
    explorerAccountUrl: explorerAccountUrl, shortHash: shortHash, shortAddr: shortAddr,
    formatXlm: formatXlm, formatUsdc: formatUsdc, dwellCanonical: dwellCanonical,
    initialProof: initialProof, reduceProof: reduceProof
  };
});

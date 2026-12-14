// ChillPay temperature logger signing. Node module, zero dependencies.
//
// The logger sealed in the crate holds an Ed25519 key. Each hourly batch of
// readings is signed over a canonical string so nobody (driver, trader, or
// relayer) can alter temperatures after the fact:
//
//   chillpay/v1|<tripId>|<hour>|<seq>|<tempCx10>:<minutes>,...
//
// Temperatures are integers in tenths of a degree Celsius (2.0C -> 20) so
// the signed bytes never depend on float formatting. This same canonical
// form is what the Soroban contract will verify on-chain; the demo logger
// is a labelled simulator holding a real key and producing real signatures.

'use strict';

const crypto = require('node:crypto');

function canonicalBatch(batch) {
  if (!batch || typeof batch.tripId !== 'string' || batch.tripId.length === 0) {
    throw new Error('tripId required');
  }
  if (!Number.isInteger(batch.hour) || batch.hour < 0) throw new Error('hour must be a non-negative integer');
  if (!Number.isInteger(batch.seq) || batch.seq < 0) throw new Error('seq must be a non-negative integer');
  if (!Array.isArray(batch.readings) || batch.readings.length === 0) throw new Error('readings required');
  const parts = batch.readings.map((r) => {
    if (!Number.isInteger(r.tempCx10)) throw new Error('tempCx10 must be an integer (tenths of a degree C)');
    if (!Number.isInteger(r.minutes) || r.minutes <= 0) throw new Error('reading minutes must be a positive integer');
    return r.tempCx10 + ':' + r.minutes;
  });
  return ['chillpay/v1', batch.tripId, batch.hour, batch.seq, parts.join(',')].join('|');
}

function minutesTotal(readings) {
  return readings.reduce((sum, r) => sum + r.minutes, 0);
}

// A logger device (simulator in the demo). One keypair per trip, sealed at
// loading; both sides record the public key before the truck moves.
function createLogger() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });
  // Raw 32-byte public key, the form a Soroban BytesN<32> will carry.
  const publicKeyRaw = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32);
  let seq = 0;
  return {
    publicKeyPem,
    publicKeyRawHex: Buffer.from(publicKeyRaw).toString('hex'),
    signHour(tripId, hour, readings) {
      const batch = { tripId, hour, seq: seq++, readings };
      const message = Buffer.from(canonicalBatch(batch), 'utf8');
      const signature = crypto.sign(null, message, privateKey);
      return { ...batch, signatureHex: signature.toString('hex') };
    },
  };
}

// Verifier side: what the contract (and, until then, this module) enforces.
// Stateful per trip: hours must arrive in order, sequence numbers must
// strictly increase, each batch must cover exactly 60 minutes.
function createVerifier({ tripId, publicKeyPem }) {
  if (!tripId) throw new Error('tripId required');
  const publicKey = crypto.createPublicKey(publicKeyPem);
  let nextHour = 0;
  let lastSeq = -1;
  return {
    get nextHour() { return nextHour; },
    accept(signed) {
      if (!signed || signed.tripId !== tripId) throw new Error('batch is for a different trip');
      if (signed.hour !== nextHour) {
        throw new Error('out-of-order hour: expected ' + nextHour + ', got ' + signed.hour);
      }
      if (!Number.isInteger(signed.seq) || signed.seq <= lastSeq) {
        throw new Error('replayed or stale sequence number');
      }
      if (minutesTotal(signed.readings) !== 60) {
        throw new Error('readings must cover exactly 60 minutes');
      }
      const message = Buffer.from(canonicalBatch(signed), 'utf8');
      const signature = Buffer.from(signed.signatureHex || '', 'hex');
      if (signature.length !== 64 || !crypto.verify(null, message, publicKey, signature)) {
        throw new Error('invalid logger signature');
      }
      lastSeq = signed.seq;
      nextHour += 1;
      // Hand back readings in the slice engine's shape.
      return signed.readings.map((r) => ({ tempC: r.tempCx10 / 10, minutes: r.minutes }));
    },
  };
}

module.exports = { canonicalBatch, createLogger, createVerifier };

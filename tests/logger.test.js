'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { canonicalBatch, createLogger, createVerifier } = require('../src/logger');
const slices = require('../src/slices');

const coldHour = [{ tempCx10: 20, minutes: 60 }]; // 2.0C all hour
const warmHour = [{ tempCx10: 140, minutes: 60 }]; // 14.0C all hour

test('valid signed hour verifies and returns slice-engine readings', () => {
  const logger = createLogger();
  const verifier = createVerifier({ tripId: 'trip-1', publicKeyPem: logger.publicKeyPem });
  const readings = verifier.accept(logger.signHour('trip-1', 0, coldHour));
  assert.deepEqual(readings, [{ tempC: 2, minutes: 60 }]);
  assert.equal(verifier.nextHour, 1);
});

test('tampered temperature fails verification', () => {
  const logger = createLogger();
  const verifier = createVerifier({ tripId: 'trip-1', publicKeyPem: logger.publicKeyPem });
  const signed = logger.signHour('trip-1', 0, warmHour);
  signed.readings = coldHour; // driver rewrites a warm hour as cold
  assert.throws(() => verifier.accept(signed), /invalid logger signature/);
});

test('signature from any other key is rejected', () => {
  const sealed = createLogger();
  const impostor = createLogger();
  const verifier = createVerifier({ tripId: 'trip-1', publicKeyPem: sealed.publicKeyPem });
  assert.throws(() => verifier.accept(impostor.signHour('trip-1', 0, coldHour)), /invalid logger signature/);
});

test('replayed batch is rejected', () => {
  const logger = createLogger();
  const verifier = createVerifier({ tripId: 'trip-1', publicKeyPem: logger.publicKeyPem });
  const signed = logger.signHour('trip-1', 0, coldHour);
  verifier.accept(signed);
  assert.throws(() => verifier.accept(signed), /out-of-order hour/);
});

test('out-of-order hour is rejected', () => {
  const logger = createLogger();
  const verifier = createVerifier({ tripId: 'trip-1', publicKeyPem: logger.publicKeyPem });
  logger.signHour('trip-1', 0, coldHour);
  assert.throws(() => verifier.accept(logger.signHour('trip-1', 2, coldHour)), /out-of-order hour/);
});

test('readings not covering 60 minutes are rejected', () => {
  const logger = createLogger();
  const verifier = createVerifier({ tripId: 'trip-1', publicKeyPem: logger.publicKeyPem });
  assert.throws(
    () => verifier.accept(logger.signHour('trip-1', 0, [{ tempCx10: 20, minutes: 45 }])),
    /exactly 60 minutes/
  );
});

test('batch signed for another trip is rejected', () => {
  const logger = createLogger();
  const verifier = createVerifier({ tripId: 'trip-1', publicKeyPem: logger.publicKeyPem });
  assert.throws(() => verifier.accept(logger.signHour('trip-2', 0, coldHour)), /different trip/);
});

test('canonical form is stable and integer-only', () => {
  assert.equal(
    canonicalBatch({ tripId: 't', hour: 1, seq: 3, readings: [{ tempCx10: 25, minutes: 30 }, { tempCx10: -5, minutes: 30 }] }),
    'chillpay/v1|t|1|3|25:30,-5:30'
  );
  assert.throws(
    () => canonicalBatch({ tripId: 't', hour: 0, seq: 0, readings: [{ tempCx10: 2.5, minutes: 60 }] }),
    /integer/
  );
});

test('end to end: signed hours settle through the slice engine, money conserved', () => {
  const logger = createLogger();
  const verifier = createVerifier({ tripId: 'lagos-abuja-1', publicKeyPem: logger.publicKeyPem });
  const hours = [coldHour, coldHour, warmHour, coldHour].map((readings, hour) =>
    verifier.accept(logger.signHour('lagos-abuja-1', hour, readings))
  );
  const settled = slices.settleTrip(4000000, hours); // NGN 40,000 in kobo
  assert.equal(settled.driverPaid, 3000000);
  assert.equal(settled.traderRefunded, 1000000);
  assert.equal(settled.driverPaid + settled.traderRefunded, settled.totalLocked);
});

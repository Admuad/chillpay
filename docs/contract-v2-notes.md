# ChillPay contract v2 notes (15 Dec 2026)

Implemented in `contracts/chillpay/src/lib.rs`, tests in `src/test.rs`.
Not deployed. JS/UI not yet updated; this file is the integration contract.

## What changed vs v1

1. **Border dwell forgiveness.** A border authority key recorded at trip
   creation attests minutes the truck dwelled at the border. Those warm
   minutes are forgiven before grace/pro-rata, so the driver is not
   punished for border time outside their control (framing-decision.md
   design requirement).
2. **Dispute pause.** Either party can pause further settlement; the
   trader resolves. Already-settled slices are unaffected.
3. **Silent logger.** `last_activity_ledger` / `last_activity_timestamp`
   are stamped on create and on each settled hour. The UI compares
   against now to flag silence; the contract does not enforce anything.

New args were appended at the end of `create_trip` / `submit_readings`
so v1 positional order is preserved up to the additions.

## Exact signatures

```rust
create_trip(
    trader: Address,
    driver: Address,
    logger_pubkey: BytesN<32>,
    token_addr: Address,
    total: i128,
    hours: u32,
    threshold_c_x10: i32,
    grace_bps: u32,
    border_pubkey: BytesN<32>,   // NEW
    max_dwell_minutes: u32,      // NEW, lifetime cap; 0 = no dwell allowed
) -> Result<u64, Error>

submit_readings(
    trip_id: u64,
    hour: u32,
    seq: u64,
    readings: Vec<Reading>,
    logger_sig: BytesN<64>,
    dwell_minutes: u32,          // NEW, 0..=60
    border_sig: BytesN<64>,      // NEW, ignored when dwell_minutes == 0
) -> Result<(i128, i128), Error>

raise_dispute(trip_id: u64, caller: Address) -> Result<(), Error>
resolve_dispute(trip_id: u64) -> Result<(), Error>
cancel_before_start(trip_id: u64) -> Result<i128, Error>   // unchanged
get_trip(trip_id: u64) -> Result<Trip, Error>              // unchanged sig, wider Trip
```

## Canonical signed forms

Logger (unchanged from v1 / `src/logger.js`):

```
chillpay/v1|<trip_id>|<hour>|<seq>|<temp_c_x10>:<minutes>,...
```

Border dwell attestation (new), Ed25519 over exactly:

```
chillpay-dwell/v1|<trip_id>|<hour>|<dwell_minutes>
```

Example: trip 3, hour 5, 45 dwell minutes signs the UTF-8 bytes of
`chillpay-dwell/v1|3|5|45` with the border authority key whose raw
32-byte public key was passed as `border_pubkey`.

## Dwell semantics

- `dwell_minutes > 60` -> `Error::InvalidDwell` (12).
- `dwell_used_minutes + dwell_minutes > max_dwell_minutes` ->
  `Error::DwellCapExceeded` (11), checked before signature verification.
- `dwell_minutes > 0` requires a valid border signature; a tampered
  claim or wrong key panics (tx rejected), same as logger sig failures.
- `dwell_minutes == 0`: `border_sig` is not checked; pass 64 zero bytes.
- Forgiveness: `effective_warm = max(0, warm - dwell)`,
  `effective_cold = 60 - effective_warm`, then the v1 grace/pro-rata
  runs on effective cold. A fully warm hour with 60 attested dwell
  minutes pays the driver in full.
- Attested dwell is consumed in full toward the cap, even if it exceeds
  that hour's warm minutes. The cap budgets border time, not forgiven
  time.
- Event when dwell > 0: topics `("dwell", trip_id, hour)`, data
  `dwell_minutes`. The `settled` event is unchanged.

## Dispute semantics

- `raise_dispute(trip_id, caller)`: caller must authorize and be the
  trader or the driver, else `Error::NotParty` (15). Settled/cancelled
  trips -> `Error::TripClosed` (4). Already open ->
  `Error::AlreadyDisputed` (14). Event: `("disputed", trip_id)`, data
  caller address.
- While `dispute_state == Open`, `submit_readings` returns
  `Error::Disputed` (10) and consumes nothing (hour/seq stay usable
  after resolution).
- `resolve_dispute(trip_id)`: trader authorization only. Nothing open
  -> `Error::NotDisputed` (13). Sets state to `Resolved`; a new dispute
  may be raised later. Event: `("resolved", trip_id)`, data trader
  address.
- Dispute does not block `cancel_before_start` (pre-start full refund
  to the trader, who is also the resolver).

## Trip struct additions

```rust
border_pubkey: BytesN<32>,
max_dwell_minutes: u32,
dwell_used_minutes: u32,
dispute_state: DisputeState,        // None | Open | Resolved
last_activity_ledger: u32,
last_activity_timestamp: u64,       // unix seconds, ledger timestamp
```

`last_activity_*` update on `create_trip` and each successful
`submit_readings` only. Dispute/cancel do not touch them, so they keep
measuring logger silence specifically.

## New error codes

| Code | Name |
|---|---|
| 10 | Disputed |
| 11 | DwellCapExceeded |
| 12 | InvalidDwell |
| 13 | NotDisputed |
| 14 | AlreadyDisputed |
| 15 | NotParty |

## Verification (15 Dec 2026)

- `cargo test`: 13 passed, 0 failed. v1 tests updated to the new
  signatures; new tests: dwell warm hour pays full with valid border
  sig, partial forgiveness into grace and pro-rata, tampered dwell sig
  panics, dwell sig from wrong (logger) key panics, cap exceeded and
  >60 error with state unchanged, dispute pauses + resolve resumes
  (incl. stranger NotParty, double-raise, resolve-when-none, re-raise
  after resolve, settled/cancelled cannot dispute), last-activity
  stamped on create and submit.
- `stellar contract build`: success. Wasm 15,164 bytes optimized
  (17,351 unoptimized), sha256
  `d18e000ffe0629aaeb73e0c4102251145daa7ae80bc6c1fc57a4b42a8c72c329`,
  6 exported functions. Not deployed.
- Warnings: 6 pre-existing-style deprecation warnings for
  `events().publish` (SDK 30 prefers `#[contractevent]`); v1 events
  already used this API, kept consistent.
- `cargo fmt` not run: rustfmt component is not installed in the
  workspace toolchain.

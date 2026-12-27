# ChillPay contract v3: locked-funds exits (built locally 19 Dec 2026)

Status: implemented in this repo and tested. NOT deployed. The live testnet
contract is still v2 `CBOLAJ6A72MWMI7G4CGFBKQYTHXI6DVUQ3OXQU2N7X7IWNEZYXI5SM6Y`;
deploying v3 and re-pointing `src/wiring.js` is a separate, approved step.
Windows approved by Muhammed 19 Dec 2026: 24h no-show, 72h stalled dispute.

## The hole this closes

v2 `cancel_before_start` only works before hour 0 settles, and an open
dispute pauses settlement with only the trader able to resolve it. After
hour 0, silence from either side (driver ghosts, logger dies, dispute
stalls) could trap the remainder in escrow forever.

## Rule

An exit only ever pays the already-earned split: proven cold slices stay
with the driver, every unproven slice refunds the trader. Whoever calls
an exit gains nothing, settled slices never move again, and
driver_paid + trader_refunded == total, so escrow ends at zero.

## New state on Trip

- `created_at: u64`, `expected_end: u64` (= created_at + hours * 3600)
- `dispute_opened_at: u64` (0 when no dispute open; set by raise_dispute,
  cleared by resolve_dispute and by any exit close)
- `settled_reason: SettledReason` = None | Completed | Timeout | MutualCancel
- `cancel_proposed_by: Option<Address>`

## New functions

- `claim_timeout(trip_id) -> Result<i128, Error>` permissionless, no auth.
  Callable once `now > expected_end + 24h` (no-show / logger-dead) or
  `now > dispute_opened_at + 72h` with a dispute open (stalled dispute),
  whichever first. Refunds the remainder to the trader, settles with
  reason Timeout, emits `timeout_claimed`. Before either deadline:
  `Error::TimeoutNotReached` (16). Settled/cancelled: `TripClosed`.
- `propose_cancel(trip_id, caller)` either party, auth required.
  One pending proposal; proposing again errors
  `CancelAlreadyProposed` (18) and overwrites nothing.
  Emits `cancel_proposed`.
- `accept_cancel(trip_id, caller) -> Result<i128, Error>` only the other
  party. No proposal: `NoCancelProposal` (17). Same party:
  `CancelNeedsOtherParty` (19). Stranger: `NotParty` (15). Refunds the
  remainder, settles with reason MutualCancel, emits `cancel_accepted`.

`submit_readings` final hour now sets settled_reason Completed.
`cancel_before_start` is unchanged (status Cancelled, reason None).

## App side

- `src/crossborder.js` `exitState(trip, nowMs)` mirrors both clocks
  (contract `expected_end` read-back wins over local funding time),
  remainder, and mutual-cancel party state. Unit-tested in
  `tests/exit.test.js`.
- Product app trip card shows the exit clock ("If no readings arrive,
  the remaining fare auto-refunds to the trader after <date>"), a Claim
  timeout button enabled only after the deadline, and propose/accept
  mutual-cancel buttons (same-device demo labels who is acting). The
  card states plainly that exit calls need contract v3 while testnet
  still runs v2.

## Tests (19 Dec 2026; re-run 27 Dec 2026, same counts)

- Rust `cargo test`: 19/19 (13 v2 + 6 exit: deadline boundary, partial
  3-cold refund, stalled vs fresh dispute, mutual both-parties,
  closed-trip claims, conservation sweep over 24 mixed trips with
  contract balance asserted zero).
- JS `npm test`: 85/85 (77 + 8 exit mirror tests).

## Still to do before this is live

1. Deploy v3 to Stellar testnet, record contract id + hashes in
   `docs/testnet-proof.md`, re-point `src/wiring.js`.
2. Drive one timeout exit and one mutual cancel through the product UI
   on testnet and read back `get_trip`.
3. Demo beat: kill the logger, advance the clock, claim, escrow zero.
   Note the demo clock advance is a UI simulation; on-chain the 24h/72h
   clocks are real ledger time, so the live demo needs a trip whose
   deadline has actually passed or must label the advance as simulated.

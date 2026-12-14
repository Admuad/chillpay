# ChillPay Soroban contract interface sketch

Status: design only. No contract deployed yet, no transaction hashes exist.
Next slice deploys this on Stellar testnet and prints real hashes in the UI.

## Actors
- Trader (Mama Ngozi): locks fare, receives warm refunds.
- Driver: earns cold slices.
- Logger: sealed device key (Ed25519), signs temperature readings.
  In the demo a labelled simulator holds this key; the signing format is identical.
- Relayer (optional): submits reading batches, fee-bumped so trader/driver need no XLM.

## State per trip
```
Trip {
  id, trader: Address, driver: Address, logger_pubkey: BytesN<32>,
  token: Address,            // testnet stablecoin / XLM for the spike
  total: i128, hours: u32, threshold_c_x10: i32, grace_warm_bps: u32,
  start_ledger_time: u64, settled_hours: u32,
  driver_paid: i128, trader_refunded: i128, status: Locked|InTransit|Settled|Cancelled
}
```
Slice amounts derive from `splitSlices` logic mirrored in Rust: base + remainder
to early slices, integer minor units, conservation invariant enforced on-chain.

## Functions
- `create_trip(trader, driver, logger_pubkey, token, total, hours, threshold, grace) -> trip_id`
  Pulls `total` from trader into contract custody. Emits `trip_created`.
- `submit_readings(trip_id, hour_index, readings: Vec<(temp_c_x10, minutes)>, logger_sig)`
  Verifies Ed25519 signature over `(trip_id, hour_index, readings)`, rejects
  replayed or out-of-order hours, evaluates the hour with the same rules as
  `src/slices.js`, transfers driver slice and/or trader refund immediately.
  Emits `hour_settled { verdict, driver_paid, trader_refunded }`.
- `cancel_before_start(trip_id)` trader only, full refund, only before hour 0 settles.
- `get_trip(trip_id) -> Trip` read model for the proof panel.

## Failure cases the contract must reject (test list)
1. Reading batch signed by any key other than the sealed logger key.
2. Same hour submitted twice (replay), or hour 3 before hour 2.
3. Readings whose minutes do not sum to 60.
4. Driver or trader calling `submit_readings` with forged verdicts: verdict is
   computed on-chain from readings, never supplied by the caller.
5. Settlement after trip already Settled/Cancelled.
6. Conservation break: driver_paid + trader_refunded must equal total at Settled.

## Events as proof
UI proof panel reads `hour_settled` events plus tx hashes from Horizon/Soroban RPC
and prints them beside each slice. No hash is ever rendered that the RPC did not return.

## Open design questions for the spike
- Token choice on testnet: native XLM simplest; USDC testnet asset closer to story.
- Reading cadence: hourly batch of 6 readings vs per-reading submission (fees, latency).
- Logger key registration: trader and driver both countersign logger pubkey at loading.
- Dispute path if logger dies mid-trip: default verdict for missing readings
  (proposal: hour refunds, driver can dispute with delivery photos off-chain).

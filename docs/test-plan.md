# ChillPay component test plan

Rule from Muhammed: concept first, then build the real thing, testing each
component throughout. A component is not done until its tests pass.

## 1. Slice math engine — DONE, passing
`src/slices.js`, tests in `tests/slices.test.js` (`node --test tests/slices.test.js`).
Covers: cold hour pays full, warm hour refunds full, grace window, partial
pro-rata, threshold boundary at exactly 4°C, awkward-amount splitting,
full-trip conservation, 200 random trips conservation, invalid inputs throw.
Result 14 Dec 2026: 9/9 pass.

## 2. Logger signing simulator — DONE, passing (14 Dec 2026)
- `src/logger.js`, tests in `tests/logger.test.js`. Ed25519 keypair per
  trip; canonical signed form `chillpay/v1|tripId|hour|seq|tempCx10:minutes,...`
  (integer tenths of a degree, no float formatting in signed bytes).
- Verifier is stateful per trip: hours in order, sequence strictly
  increasing, each batch exactly 60 minutes.
- Tests pass 9/9: valid signature, tampered temperature, wrong key,
  replay, out-of-order hour, non-60-minute batch, wrong trip, canonical
  form stability, and signed hours settling end to end through the slice
  engine with money conserved. Combined suite: 18/18.
- Not yet wired into the UI scene; that comes with the Soroban slice so
  the judge path shows real verification, not a second local imitation.
- UI label stays "Logger: simulator" until a physical device exists. Honest always.

## 3. Soroban contract — interface sketched, spike next
See `contract-interface.md`. Rust unit tests mirror every JS slice test
(same vectors), plus the six rejection cases listed there.
Deploy to Stellar testnet, run one full 8-hour trip from a script,
record contract ID and tx hashes in README. Only then wire the UI.

## 4. Frontend wiring
- Replace local settlement with contract calls via Soroban RPC; keep local
  engine as the judge-path fallback if RPC is slow, labelled as such.
- Proof panel: per-slice tx hash links, fetched live, never hardcoded.
- States: RPC pending, RPC error with retry, wallet-free judge path stays.

## 5. UI verification
Widths 360 / 390 / 430 / desktop, no horizontal overflow, reduced-motion
respected, keyboard path through Start and cooling toggle, tabular numbers.
Screenshots at each width before calling any UI slice done.

## 6. Demo video
60-second cut: lock, cold slices paying, cooling off, warm slice refunding,
receipt with real testnet hashes. Voiceover, moving screen, visible clicks.

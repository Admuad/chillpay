# ChillPay

**She pays for cold, not promises.**

A fish trader locks transport money before the truck moves. The driver earns
each hourly slice only if the crate stayed cold, proven by a signed temperature
logger sealed inside. Warm hours refund the trader automatically.

Built for Stellar Hacks: Full Orbit (deadline 29 Dec 2026, 21:00 WAT).

## Run it

No build step. The Stellar SDK browser bundle is vendored in `vendor/`
(lazy-loaded on Start, so the scene paints instantly).

```bash
cd chillpay
python3 -m http.server 4173
# open http://localhost:4173
```

Press **Start trip**: no wallet, no sign-up. The browser makes throwaway
testnet keys, friendbot funds them, 8 testnet XLM (mirror of the ₦80,000
fare) lock in the Soroban contract, and each hour settles on-chain as the
scene plays. Press **Driver switches off cooling** mid-trip and watch the
warm slice refund for real in the live proof panel. If friendbot/RPC is
unreachable, the scene still plays, settles locally, and the panel says so
plainly. Hashes appear only after network confirmation.

## Run the tests

```bash
npm test            # 26 unit tests
npm run ui-live-trip  # drive the real UI headlessly through a live testnet trip
```

26 tests: slice verdicts (cold/warm/partial/grace, threshold boundary,
rounding, conservation across 200 random trips), logger signing
(valid signature, tampered temperature, wrong key, replay, out-of-order
hour, non-60-minute batch, wrong trip), an end-to-end signed trip, plus
wiring helpers (canonical form identical to `src/logger.js`, explorer URLs,
proof-panel state machine incl. honest local/partial failure).

## What is real, what is simulated

| Part | Status |
|---|---|
| Slice math engine (`src/slices.js`) | Real, unit-tested, same code runs in the UI |
| Playable scene, ledger, receipt | Real frontend, wired live (below) with honest local fallback |
| Temperature logger | Simulator device, labelled in the UI, but signing is real Ed25519 over the canonical batch form, now wired into the scene: the browser seals a logger key at trip creation and signs each hour; the contract verifies on-chain |
| Stellar / Soroban settlement | Real on testnet and wired into the UI. Contract `CDABYUQIVQ2RG6PJ3Z7S66DOVXHX3U26UKVX4U6F5NXS2O4IRWQXKGWN`. Scripted trip (7 XLM driver, 1 XLM refunded) plus a full trip driven through the browser UI (trip #2, cooling switched off mid-trip, 4.5 XLM driver / 3.5 XLM refunded, `get_trip` read-back Settled). Hashes in `docs/testnet-proof.md`. Live proof panel links every hour to the explorer |
| Keys / money | Throwaway testnet keys generated in the browser per run, friendbot-funded. Testnet XLM only, never mainnet, never user keys |

## Architecture

- `index.html`, `styles.css`, `app.js` — single-page scene: crate, frost,
  temperature dial, Lagos to Abuja route, hourly ledger, live proof panel,
  delivery receipt. Domain material is ice, crate and market ledger, not a dashboard.
- `src/slices.js` — pure slice engine (UMD, runs in browser and Node).
  Integer minor units; driver paid + trader refunded always equals locked total.
- `src/wiring.js` — pure live-wiring helpers: canonical batch form, explorer
  URLs, proof-panel state machine (idle/funding/locking/live/done/local/partial).
- `vendor/` — vendored `@stellar/stellar-sdk` 14.6.1 browser bundle, lazy-loaded.
- `contracts/chillpay/` — Soroban contract (Rust, 6/6 tests).
- `scripts/` — scripted testnet trip and headless live-UI trip.
- `tests/` — Node test runner, zero dependencies.
- `docs/` — contract interface, test plan, toolchain, testnet proof.

## Next slices, in order

1. ~~Logger signing simulator with Ed25519 and tamper/replay tests.~~ Done 14 Dec 2026, 9/9 logger tests pass; UI wiring still pending.
2. ~~Soroban contract spike on Stellar testnet.~~ Done 14 Dec 2026: Rust
   6/6 tests, contract deployed, 8-hour trip settled on testnet, proof in
   `docs/testnet-proof.md`, toolchain in `docs/toolchain.md`.
3. ~~Frontend wiring to Soroban RPC with a live proof panel per slice.~~
   Done 14 Dec 2026: no-wallet live mode, honest local fallback, full UI trip
   settled on testnet (trip #2), screenshots at 360/390/430/desktop with zero
   overflow and zero console errors.
4. UI polish pass (motion, videography framing for the demo).
5. 60-second demo video and DoraHacks submission package.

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

The showcase is the front door. Press **Open the app** for the product
(`app.html`), or **Start trip** to watch the scene: no wallet, no sign-up
either way. The browser makes throwaway
testnet keys, friendbot funds them, 8 testnet XLM (mirror of the ₦80,000
fare) lock in the Soroban contract, and each hour settles on-chain as the
scene plays. Press **Driver switches off cooling** mid-trip and watch the
warm slice refund for real in the live proof panel. If friendbot/RPC is
unreachable, the scene still plays, settles locally, and the panel says so
plainly. Hashes appear only after network confirmation.

## The product app

`app.html` is the real app behind the showcase, on the same contract and
engine. A trader creates a trip (names, route, cargo, temperature limit,
hours, fare in naira, grace), sees the hourly slice preview and the testnet
XLM mirror (1 XLM per 10,000 naira, labelled as a mirror, not a price), and
locks the fare on Stellar testnet with throwaway browser keys. The logger
key seals at locking and both sides see its short seal ID. The driver joins
by trip code and sees the locked fare, route, hours, limit and earned slices
before moving. The labelled logger simulator signs each hour and settles it
on-chain; warm hours refund, proof rows link to the explorer, and the final
`get_trip` read-back sits beside a copyable receipt. Cancel before start is
wired to the contract. Trip history and per-driver cold-hours records are
saved in this browser (localStorage) until a backend exists; the trip code
carries public terms only, never secret keys, so joining on another device
is a read-only view of the terms for now. If friendbot or RPC fails during
locking, the trip saves as a local draft with a retry path and no invented
hashes.

## Run the tests

```bash
npm test              # 39 unit tests
npm run ui-live-trip  # drive the showcase headlessly through a live testnet trip
npm run product-live-trip  # drive the product app: create, join, warm refund, settle, cancel
```

39 tests: slice verdicts (cold/warm/partial/grace, threshold boundary,
rounding, conservation across 200 random trips), logger signing
(valid signature, tampered temperature, wrong key, replay, out-of-order
hour, non-60-minute batch, wrong trip), an end-to-end signed trip, wiring
helpers (canonical form identical to `src/logger.js`, explorer URLs,
proof-panel state machine incl. honest local/partial failure), plus product
logic (trip validation with plain errors, slice preview conservation, fare
mirror, trip-code round-trip with typo detection and no secrets in the code,
logger seal fingerprint, simulator readings, history and cold-record
aggregation, receipt text).

## What is real, what is simulated

| Part | Status |
|---|---|
| Slice math engine (`src/slices.js`) | Real, unit-tested, same code runs in the UI |
| Playable scene, ledger, receipt | Real frontend, wired live (below) with honest local fallback |
| Temperature logger | Simulator device, labelled in the UI, but signing is real Ed25519 over the canonical batch form, now wired into the scene: the browser seals a logger key at trip creation and signs each hour; the contract verifies on-chain |
| Stellar / Soroban settlement | Real on testnet and wired into the UI. Contract `CDABYUQIVQ2RG6PJ3Z7S66DOVXHX3U26UKVX4U6F5NXS2O4IRWQXKGWN`. Scripted trip (7 XLM driver, 1 XLM refunded) plus a full trip driven through the browser UI (trip #2, cooling switched off mid-trip, 4.5 XLM driver / 3.5 XLM refunded, `get_trip` read-back Settled). Hashes in `docs/testnet-proof.md`. Live proof panel links every hour to the explorer |
| Keys / money | Throwaway testnet keys generated in the browser per run, friendbot-funded. Testnet XLM only, never mainnet, never user keys |
| Product app (`app.html`) | Real frontend on the same contract: create and lock a trip, driver join by trip code, sealed logger ID, hourly simulator settlement, cancel before start, proof rows, receipt, same-device history and cold-hours records. Verified headlessly for validation, preview, honest draft-on-network-failure, join, history, and 360/390/430/desktop layout with zero overflow; the live product trip script (`npm run product-live-trip`) drives create, warm refund, settle and cancel on testnet |
| Trip code / history | Same-device only until a backend exists. The code carries public terms and a typo check, never secret keys; cross-device join is read-only. History lives in localStorage |
| Naira ramp | Not yet. The fare is a labelled testnet XLM mirror; no anchor on/off-ramp in this slice |

## Architecture

- `index.html`, `styles.css`, `app.js` — showcase scene: crate, frost,
  temperature dial, Lagos to Abuja route, hourly ledger, live proof panel,
  delivery receipt. Domain material is ice, crate and market ledger, not a dashboard.
- `app.html`, `product.css`, `product.js` — the product app: trader create
  flow with slice preview, driver join by trip code, trip workspace with
  driver view, logger simulator, proof and receipt, same-device history.
- `src/product.js` — pure product logic (validation, trip code, preview,
  history aggregation), unit-tested, same code in browser and Node.
- `src/slices.js` — pure slice engine (UMD, runs in browser and Node).
  Integer minor units; driver paid + trader refunded always equals locked total.
- `src/wiring.js` — pure live-wiring helpers: canonical batch form, explorer
  URLs, proof-panel state machine (idle/funding/locking/live/done/local/partial).
- `vendor/` — vendored `@stellar/stellar-sdk` 14.6.1 browser bundle, lazy-loaded.
- `contracts/chillpay/` — Soroban contract (Rust, 6/6 tests).
- `scripts/` — scripted testnet trip, headless live showcase trip, and
  headless live product trip (`PRODUCT_OFFLINE=1` runs the honest-failure
  fallback checks when testnet egress is unavailable).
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
4. ~~Product app slice 1: create, lock, join by code, settle hourly, cancel,
   history.~~ Built 14 Dec 2026 next to the showcase; live product-trip
   verification script ready to run where testnet egress allows.
5. UI polish pass (motion, videography framing for the demo).
6. 60-second demo video and DoraHacks submission package.

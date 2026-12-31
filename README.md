<div align="center">

<img src="logo.svg" alt="ChillPay logo" width="180">

# ChillPay

**She pays for cold, not promises.**

[Live Demo](https://admuad.github.io/chillpay/) · [Product App](https://admuad.github.io/chillpay/app.html) · [Judge Verification](#proof-at-a-glance) · [BUIDL](https://dorahacks.io/build/57574) · [Contract v2 on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CBOLAJ6A72MWMI7G4CGFBKQYTHXI6DVUQ3OXQU2N7X7IWNEZYXI5SM6Y)

`Stellar` · `Soroban` · `USDC escrow` · `Testnet live` · `JS 85/85` · `Rust 19/19`

<img src="hero.svg" alt="ChillPay: Send, Pay, Trust. Across borders, with confidence." width="100%">

</div>

**ChillPay is cross-border cold-chain escrow on Stellar: a Lagos fish trader locks USDC in a Soroban contract before the truck moves, and the driver is paid slice by slice only for hours a sealed temperature logger proves stayed cold, with warm hours refunded automatically.** It is built for the Lagos to Accra corridor, where naira-in and cedi-out traders and drivers settle across three borders without trusting each other, a middleman, or a Stellar account of their own. Border-dwell time is forgiven with signed attestation, so drivers are not punished for queues they did not cause. Live on Stellar testnet today, no wallet or sign-up needed to judge it.

> **Judge path, 30 seconds:** open the [live showcase](https://admuad.github.io/chillpay/), press **Start trip**, switch cooling off mid-trip, watch the warm hour refund in the live proof panel with explorer links. Then open the [product app](https://admuad.github.io/chillpay/app.html) for the full trader/driver flow on contract v2.

## Proof at a glance

| Check | Evidence |
|---|---|
| Live demo | Showcase https://admuad.github.io/chillpay/ · Product app https://admuad.github.io/chillpay/app.html |
| Product contract v2 (Stellar testnet) | `CBOLAJ6A72MWMI7G4CGFBKQYTHXI6DVUQ3OXQU2N7X7IWNEZYXI5SM6Y`, Circle testnet USDC escrow |
| Showcase contract v1 (Stellar testnet) | `CDABYUQIVQ2RG6PJ3Z7S66DOVXHX3U26UKVX4U6F5NXS2O4IRWQXKGWN`, 8 testnet XLM |
| Tests | JS 85/85 (`npm test`), Rust 19/19 (`cargo test --manifest-path contracts/chillpay/Cargo.toml`) |
| On-chain proof | `docs/testnet-proof.md`: deploy, trip lock, warm refund, dwell-forgiven payment, cancel refund hashes |
| Honesty | Simulated parts labelled in app and below; contract v3 locked-funds exits in source, not deployed |

Built for **Stellar Hacks: Full Orbit**.

## The idea

Lagos to Accra, cold all the way. A fish trader pays naira in, the fare locks
as USDC in Soroban escrow before the truck moves, and the driver earns cedis
for each hourly slice the crate stayed cold, proven by a signed temperature
logger sealed inside. Warm hours refund the trader automatically. Border
dwell is forgiven with a signed attestation, so the driver is not punished
for border time. Neither side needs a Stellar account in the product story:
naira in, cedis out, anchors at the edges (simulated and labelled in this
demo, no anchor partnership yet). Local Lagos to Abuja runs use the same
contract as a secondary mode.

Built for Stellar Hacks: Full Orbit.

## Why Stellar is load-bearing

A local payment rail can hold naira in Lagos. It cannot hold neutral value across three borders (Seme-Krake, Hilacondji, Aflao), release it in Accra against signed temperature proof, and refund the warm slices to Lagos, with neither side trusting the other or us. Stellar anchors move the local money in and out; Soroban escrow decides who earned what. Remove Stellar and the product collapses into a trusted middleman holding cash.

## The problem

Cold-chain trade across West African borders runs on trust and arguments. A trader pays upfront, the driver controls the cooling, and when fish arrives warm nobody can prove which hours failed, so the trader eats the loss or the driver eats an unfair deduction. Border queues punish drivers for delays they did not cause. Local rails stop at the border; cash does not settle disputes.

## The solution

ChillPay turns each hour into evidence. The fare locks in Soroban escrow before the truck moves. A sealed logger signs the temperature record; the contract verifies each signature on-chain and settles slice by slice: proven cold hours pay the driver, warm hours refund the trader, signed border-dwell evidence forgives queue time. Neither side needs a Stellar account in the product story: naira in, cedis out, anchors at the edges.

## Features

- **Hourly slice settlement** with conservation: driver paid + trader refunded always equals the locked total, property-tested over random trips.
- **Signed logger proof**: real Ed25519, contract-verified; tampered, wrong-key, replayed and out-of-order readings rejected in tests.
- **Border dwell forgiveness** with signed attestation, so queue time is not treated as a broken cold chain.
- **Full product flow**: driver board, invite/accept/reject/expire, funding with fee breakdown and top-up, logger seal gate, dispute pause/resolve, driver payout wallet in cedis, cancel-before-start refund, receipts for both sides.
- **Locked-funds exits** in contract source: claim timeout and mutual cancel with an exit clock in the app (v3, not deployed yet, labelled).
- **Honest labelling everywhere**: simulated anchors, logger device and demo drivers are marked in the UI, never dressed as live.

## How it works

```mermaid
flowchart LR
    A[Trader pays naira in] --> B[USDC locks in Soroban escrow]
    B --> C[Sealed logger signs hourly temperature]
    C --> D{Cold hour?}
    D -->|Yes| E[Slice released to driver]
    D -->|Warm| F[Slice refunded to trader]
    C --> G[Border dwell attestation]
    G -->|Forgiven| E
    E --> H[Driver cashes out cedis in Accra]
    F --> I[Trader refunded in Lagos]
```

## Tech stack

| Layer | Tech |
|---|---|
| Contract | Rust, Soroban, Circle testnet USDC escrow |
| Frontend | Vanilla JS, GSAP motion, Three.js showcase scene, no build step |
| Proof | Ed25519 logger signing verified on-chain, live proof panel with explorer links |
| Tests | Node test runner 85/85, cargo test 19/19, headless live-trip scripts |
| Hosting | GitHub Pages, static |

## Judging criteria alignment

| Criterion | Where to see it |
|---|---|
| Working product (30) | Live showcase + product app, judge path above, on-chain proof hashes in `docs/testnet-proof.md` |
| Innovation (25) | Hourly evidence-based settlement for informal cross-border cold-chain trade; border-dwell forgiveness as a first-class rule |
| Market fit (25) | Lagos to Accra fish trade corridor, naira-in/cedi-out, neither side manages a Stellar account |
| Code quality (20) | Pure tested engines shared browser/Node, conservation property tests, honest real-vs-simulated table below |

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
testnet keys, friendbot funds them, and each hour settles on-chain as the
scene plays. Honest split: the showcase scene tells the Lagos to Accra
story (₦150,000 in, 100 USDC escrow, GH₵1,250 to earn) but settles on the
v1 contract as 8 testnet XLM, 1 XLM per hour; the product app runs
contract v2 with real Circle testnet USDC escrow. Press **Driver switches off cooling** mid-trip and watch the
warm slice refund for real in the live proof panel. If friendbot/RPC is
unreachable, the scene still plays, settles locally, and the panel says so
plainly. Hashes appear only after network confirmation.

## The product app

`app.html` is the real app behind the showcase, on contract v2
(`CBOLAJ6A72MWMI7G4CGFBKQYTHXI6DVUQ3OXQU2N7X7IWNEZYXI5SM6Y`, Circle testnet
USDC, border dwell, dispute) and the same slice engine, with the full
product flow mapped end to end:

1. **Find a driver.** The Drivers board lists seeded demo drivers (labelled
   as such) with route, vehicle, cold-hours record, rating, usual fare and
   availability. Or the trader names her own driver, who gets a trip code.
2. **Invite and assignment.** Creating a trip sends an invitation with the
   full terms. The driver accepts or rejects in the Driver inbox;
   invitations expire after 30 minutes. Reject or expiry returns the trip
   to the board to invite another driver.
3. **Fund the escrow.** Only after acceptance does the trader pay: wallet
   balance, fare plus 1.5% simulated platform fee breakdown, money path
   (wallet to contract escrow to hourly slices), insufficient-balance state
   with simulated anchor top-up (bank transfer or USSD). Confirming locks
   the fare as Circle testnet USDC on contract v2 (bought by path payment
   at the labelled demo rate, 1500 NGN/USDC) and only then charges the
   simulated wallet. A failed lock
   charges nothing and invents no hashes.
4. **Seal and run.** The logger key seals in the contract at funding; the
   physical seal is confirmed at loading. No acceptance, no lock. No seal,
   no start: hours cannot settle before both gates pass.
5. **Driver payout.** Cold slices land in the driver testnet account hour
   by hour as USDC, shown to him in cedis at the labelled demo rate
   (12.5 GHS/USDC); warm deductions are itemised on his payout wallet and
   receipt, and withdrawing simulates the Ghana anchor cash-out to mobile
   money or bank with a reference and payout history.

Border dwell, silent-logger alerts, dispute pause/resolve on-chain, an
activity feed for both sides, and trader plus driver receipts are built in.
Cross-device trip codes carry public terms and poll `get_trip` read-only
every 15 seconds for live status; settling stays on the creating device
until a backend exists. Cancel before start returns fare and fee. The trip card also shows the locked-funds exit clock and mutual-cancel buttons from the v3 source; those calls need contract v3, which is not deployed yet, and the card says so. Trip history, wallet ledger and
per-driver cold-hours records are saved in this browser (localStorage)
until a backend exists; the trip code carries public terms only, never
secret keys, so joining on another device is a read-only view of the
invitation for now. Anchor legs are simulated; escrow is real Circle testnet USDC.

## Run the tests

```bash
npm test              # 85 unit tests
cargo test --manifest-path contracts/chillpay/Cargo.toml  # 19 contract tests
npm run ui-live-trip  # drive the showcase headlessly through a live testnet trip
npm run product-live-trip  # drive the product app: create, join, warm refund, settle, cancel
```

85 tests: locked-funds exit clocks and mutual cancel, slice verdicts (cold/warm/partial/grace, threshold boundary,
rounding, conservation across 200 random trips), logger signing
(valid signature, tampered temperature, wrong key, replay, out-of-order
hour, non-60-minute batch, wrong trip), an end-to-end signed trip, wiring
helpers (canonical form identical to `src/logger.js`, explorer URLs,
proof-panel state machine incl. honest local/partial failure), plus product
logic (trip validation with plain errors, slice preview conservation, fare
mirror, trip-code round-trip with typo detection and no secrets in the code,
logger seal fingerprint, simulator readings, history and cold-record
aggregation, receipt text), plus product flow (funding quote and fee,
insufficient balance and top-up, debit and cancel refund, demo board
ranking, assignment invite/accept/reject/expire/assigned, invalid
transitions, start gate, driver payout and withdraw, conservation across
funding, settlement and payout incl. 100 random trips).

## What is real, what is simulated

| Part | Status |
|---|---|
| Slice math engine (`src/slices.js`) | Real, unit-tested, same code runs in the UI |
| Playable scene, ledger, receipt | Real frontend, wired live (below) with honest local fallback |
| Temperature logger | Simulator device, labelled in the UI, but signing is real Ed25519 over the canonical batch form, now wired into the scene: the browser seals a logger key at trip creation and signs each hour; the contract verifies on-chain |
| Stellar / Soroban settlement | Real on testnet and wired into the UI. Product contract v2 `CBOLAJ6A72MWMI7G4CGFBKQYTHXI6DVUQ3OXQU2N7X7IWNEZYXI5SM6Y` (dwell + dispute, Circle testnet USDC); showcase still runs v1 `CDABYUQIVQ2RG6PJ3Z7S66DOVXHX3U26UKVX4U6F5NXS2O4IRWQXKGWN`. Scripted trip (7 XLM driver, 1 XLM refunded) plus a full trip driven through the browser UI (trip #2, cooling switched off mid-trip, 4.5 XLM driver / 3.5 XLM refunded, `get_trip` read-back Settled). Hashes in `docs/testnet-proof.md`. Live proof panel links every hour to the explorer |
| Keys / money | Throwaway testnet keys generated in the browser per run, friendbot-funded. Product escrow is Circle testnet USDC (no value, not backed); showcase settles v1 testnet XLM. Never mainnet, never user keys |
| Product app (`app.html`) | Real frontend on contract v2: Lagos to Accra default, driver board, invite/accept/reject/expire assignment, wallet funding with fee breakdown and insufficient-balance top-up, USDC escrow lock, logger seal gate, border dwell, silent-logger and dispute states, hourly simulator settlement, driver payout wallet in cedis with withdraw, cancel before start, activity feed, receipts both sides, same-device history. Live-verified 15 Dec 2026 on v2: warm hour refunded, dwell-forgiven hour paid, settled with cedis earned on screen; cancel trip refunded in full. Hashes in `docs/testnet-proof.md`. Zero console errors, zero overflow at 360/390/430/desktop |
| Demo drivers, wallet top-up, bank cash-out | Simulated and labelled: seeded board drivers, anchor top-up and payout legs with references. Escrow lock and slices are real testnet transactions |
| Trip code / history | Same-device only until a backend exists. The code carries public terms and a typo check, never secret keys; cross-device join is read-only. History lives in localStorage |
| Naira-in / cedi-out anchor ramp | Simulated legs at demo rates (1500 NGN/USDC, 12.5 GHS/USDC), labelled. Escrow asset is real Circle USDC on Stellar testnet, bought by path payment; no anchor partnership exists yet. See `docs/usdc-testnet-evidence.md` and `docs/framing-decision.md` |

## Architecture

- `index.html`, `styles.css`, `app.js` — showcase scene: crate, frost,
  temperature dial, Lagos to Accra route, hourly ledger in cedis, live
  proof panel (v1 testnet XLM settlement, labelled), delivery receipt.
  Domain material is ice, crate and market ledger, not a dashboard.
- `app.html`, `product.css`, `product.js` — the product app on contract v2:
  trader funding and driver assignment flows, trip workspace with driver
  view, logger simulator, border dwell, dispute, proof and receipts,
  same-device history.
- `src/product.js` — pure product logic (validation, trip code, preview,
  history aggregation), unit-tested, same code in browser and Node.
- `src/crossborder.js` — corridors, simulated FX, quote/conservation, activity events, logger health, dispute window, both-side receipts. Unit-tested.
- `src/flow.js` — pure product flow: demo driver board, funding quote and
  wallet, assignment state machine, start gate, driver payout,
  conservation checks. Unit-tested, same code in browser and Node.
- `src/slices.js` — pure slice engine (UMD, runs in browser and Node).
  Integer minor units; driver paid + trader refunded always equals locked total.
- `src/wiring.js` — pure live-wiring helpers: canonical batch form, explorer
  URLs, proof-panel state machine (idle/funding/locking/live/done/local/partial).
- `vendor/` — vendored browser bundles: `@stellar/stellar-sdk` 14.6.1 (lazy-loaded, CDN fallback), GSAP/ScrollTrigger, Three.js.
- `contracts/chillpay/` — Soroban contract (Rust, 19/19 tests: slice math, dwell attestation, dispute, replay/tamper rejection, locked-funds exits). Testnet still runs v2; v3 exits are built locally, see docs/contract-v3-notes.md.
- `scripts/` — scripted testnet trip, headless live showcase trip, and
  headless live product trip (`PRODUCT_OFFLINE=1` runs the honest-failure
  fallback checks when testnet egress is unavailable).
- `tests/` — Node test runner, zero dependencies.
- `docs/` — contract interface, test plan, toolchain, testnet proof.

## Next slices, in order

1. ~~Logger signing simulator with Ed25519 and tamper/replay tests.~~ Done 14 Dec 2026, 9/9 logger tests pass, wired into the UI.
2. ~~Soroban contract spike on Stellar testnet.~~ Done 14 Dec 2026: Rust
   tests pass (13/13 on v2), contract deployed, 8-hour trip settled on testnet, proof in
   `docs/testnet-proof.md`, toolchain in `docs/toolchain.md`.
3. ~~Frontend wiring to Soroban RPC with a live proof panel per slice.~~
   Done 14 Dec 2026: no-wallet live mode, honest local fallback, full UI trip
   settled on testnet (trip #2), screenshots at 360/390/430/desktop with zero
   overflow and zero console errors.
4. ~~Product app slice 1: create, lock, join by code, settle hourly, cancel,
   history.~~ Built 14 Dec 2026 next to the showcase.
5. ~~Product flow gaps: funding wallet, driver board, assignment
   accept/reject/expire, seal gate, driver payout.~~ Built and
   live-verified 14 Dec 2026 (trips #4 and #5 on testnet).
6. ~~Full product depth on first scaffold: cross-border logic, USDC escrow, border dwell, dispute, silent logger, activity, receipts both sides.~~ Done 15 Dec 2026, live product trip on contract v2. Premium UI rebuild is parked by Muhammed's decision, debate later.
7. ~~Locked-funds exits (claim timeout, mutual cancel).~~ Built 19 Dec 2026 in contract source and app exit clock/buttons, Rust 19/19 and JS 85/85. Not deployed: testnet still runs v2, and the app says exit calls need v3. See `docs/contract-v3-notes.md`.
8. Deploy contract v3 to testnet, re-point the app, and prove one timeout and one mutual cancel live. Optional demo video; submission values in `docs/submission-pack.md`.

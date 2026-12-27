# ChillPay submission pack

Stellar Hacks: Full Orbit. Deadline 29 Dec 2026, 21:00 WAT.

## Lead line

She pays for cold, not promises.

Lagos to Accra, cold all the way. A fish trader pays naira in, the fare
locks as USDC in Soroban escrow before the truck moves, and the driver
earns cedis for each hourly slice the crate stayed cold, proven by a
signed temperature logger sealed inside. Warm hours refund the trader
automatically. Neither side needs a Stellar account in the product story.

Lead with the corridor, not generic payments. The specific regional
corridor and fiat rails are the product: naira in, USDC escrow, cedis
out, three borders (Seme-Krake, Hilacondji, Aflao) where delay puts
frozen fish at risk, and border dwell forgiven by signed attestation so
the driver is not punished for border time.

## Why Stellar is load-bearing

A local escrow could be replaced by a local payment rail and a database.
This cannot, in the same way: value has to sit locked across a border,
in a neutral asset, releasing per verified cold hour and refunding per
warm hour, with neither party holding a Stellar account. Anchors at the
edges handle naira in and cedis out. Do not claim Stellar path payment
converts naira to cedis; that liquidity is not established. The honest
flow is anchor in, USDC locked, slices release, cedis out through a
Ghana-side anchor.

## Proof beside every claim

| Claim | Proof a judge can check |
|---|---|
| Escrow locks before the truck moves | Product app locks Circle testnet USDC on contract v2 `CBOLAJ6A72MWMI7G4CGFBKQYTHXI6DVUQ3OXQU2N7X7IWNEZYXI5SM6Y`; hashes in `docs/testnet-proof.md` |
| Cold hours pay, warm hours refund | Live proof panel links each settled hour to the explorer; switch cooling off mid-trip and watch the warm slice refund |
| Logger readings cannot be faked quietly | Real Ed25519 signing over the canonical batch; tamper, wrong key, replay and out-of-order readings are rejected in tests |
| Border time does not punish the driver | Signed dwell attestation forgives warm minutes up to a 720-minute cap, on-chain |
| The money adds up | Slice engine conserves value across random-trip tests; JS 85/85, Rust 19/19 |
| Full journey, not a scene | Driver board, invite/accept/reject/expire, fund after acceptance, logger seal gate, hourly settle, driver payout in cedis, dispute pause/resolve, receipts both sides |

## What is simulated, said plainly

Anchor legs (naira in, cedis out) are simulated and labelled, at demo
rates, with no anchor partnership yet. The temperature logger and border
attestation are simulators with real signing. Demo drivers are seeded
and labelled. Cross-device trip codes are read-only until a backend
exists; settling stays on the creating device. The showcase scene tells
the Lagos to Accra story but settles on the v1 contract as testnet XLM,
stated on screen, while the product app runs v2 USDC.

## Demo order

1. Open the showcase. One line: she pays for cold, not promises.
2. Start the trip. Point at the escrow lock and the live proof panel.
3. Switch cooling off for one hour. Show the warm slice refunding the
   trader, with the explorer link.
4. Show a border dwell hour forgiven, then the receipt: driver earned
   cedis, trader got warm hours back, escrow ends at zero.
5. Open the product app only if time allows: driver board, acceptance
   before funding, payout wallet.

## Colosseum lesson folded in, 19 Dec 2026

Colosseum Crypto World's Fair drew 2,973 final projects. Grand champion
Nora Finance ($30,000) is Brazilian-real stablecoin infrastructure, and
Bido ($15,000) locks stablecoin escrow and releases to factories at
verified milestones. Specific corridor and verified-milestone escrow
won; generic payments did not stand out. ChillPay follows that shape:
one corridor, one verified condition per slice, proof beside the claim.
Source: https://blog.colosseum.com/announcing-the-winners-of-crypto-worlds-fair/

## Still open before submission

- Dawn Run design exploration is parked; the submitted showcase is the
  current public one.
- Locked-funds exit built 19 Dec 2026, in the public repo source (contract v3:
  claim_timeout at expected end + 24h or dispute + 72h, mutual cancel,
  app exit clock and buttons; Rust 19/19, JS 85/85, see
  docs/contract-v3-notes.md). Still open: deploy v3 to testnet,
  re-point the app, and prove one timeout and one mutual cancel live.
  Then lock idempotency and landed-but-unconfirmed transaction resync.
- Unify the showcase onto contract v2 USDC, or keep the v1 split stated
  plainly everywhere it appears.
- Demo video is optional for this submission; none is claimed.
- Final criteria pass: working product, innovation, market fit, code
  quality, with every claim checkable from the submission alone.

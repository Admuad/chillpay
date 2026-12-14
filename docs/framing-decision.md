# ChillPay framing decision (14 Dec 2026, Phase 1)

Evidence base: `framing-research.md` (anchors, corridor, Paystack limits, with URLs and unverified items marked).

## Decision: hybrid, cross-border-led

**Demo story: Lagos to Accra.** A Nigerian trader pays naira in through a Stellar anchor ramp, value sits as USDC in the Soroban escrow, the driver earns a slice per cold hour proven by the signed logger, warm slices refund, and the driver cashes out in cedis through a Ghana anchor. Neither trader nor driver holds or sees a Stellar account; embedded wallets with sponsored reserves sit behind the anchor flow. Local Nigerian runs use the same contract and are labelled convenience and auditability, not the reason Stellar exists.

Why this frame survives Muhammed's test: remove Stellar and the product breaks. A local payment processor holds per-country balances under one jurisdiction, settles next working day, offers no neutral unit to carry FX risk across a multi-day trip, and cannot conditionally release value in Accra against a temperature proof signed on the road. Soroban escrow plus USDC plus anchors is the load-bearing leg, not decoration.

## Rejected options

1. **Local-only naira in, naira out.** Rejected. Paystack-style escrow plus a database plus the same signed logger replicates it with better UX. This is the SpendGuard pit: mechanism nice, chain optional.
2. **Lagos to Cotonou demo.** Rejected for the demo, kept as roadmap. No live XOF anchor exists yet; the first is still being built. Claiming it would be a fake partnership.
3. **SEP-31 / path-payment FX claims.** Rejected as demo claims. SEP-31 is anchor-to-anchor with bilateral KYB; NGNC/GHSC liquidity is near zero so path payments fail. Roadmap language only.
4. **Pharma/vaccine pitch.** Rejected. Volumes unverified; do not pitch what we cannot evidence.
5. **Frozen poultry/meat into Nigeria by road.** Rejected. Prohibition and smuggling flow; wrong goods for a legal demo. Use fish/shrimp and legal temp-sensitive trade.

## Honest composition (what is real, what is simulated)

- Real today: slice math, Ed25519 logger signing, Soroban escrow on testnet, live proof panel.
- Simulated in demo, labelled: anchor on/off-ramp legs (no anchor partnership exists; Ghana SeevCash/Chipper and Nigeria Link.io are named as the production route with evidence, not as partners), logger device, demo drivers.
- Admitted: an off-chain relayer calls anchor APIs; contracts cannot. Border-delay rule required so drivers are not punished for 53-hour border dwell outside their control; cold hours still pay, warm refund only when cooling was in driver control. This rule is a design requirement for the rebuild, not yet in the contract.

## Judge Q&A

**Why Stellar, why not Paystack?** Paystack can hold naira in Nigeria. It cannot hold neutral value that releases hour by hour in Ghana against a signed temperature proof, in cedis, without a platform balance in two jurisdictions and next-day settlement. ChillPay's escrow is code neither side owns, the unit in the middle is USDC on Stellar, and anchors do the local-currency edges. Locally we admit Paystack would do; cross-border is why we exist.

**Do the trader and driver need Stellar accounts?** No. They see naira in, cedis out, and a receipt. Embedded wallets and sponsored trustlines sit behind the anchor flow.

**Is the anchor live?** The Ghana ramp route is live in production for others (SeevCash SEP-24, Chipper API); Nigeria's ramp is thin and we say so. In this demo the anchor legs are simulated and labelled; the escrow, signing, and settlement are real on testnet.

**What about PAPSS instant NGN to Ghana payments?** It moves money instantly; it does not hold it conditionally against a cold-chain proof and release or refund per hour. Conditional escrow is the wedge, not transfer speed.

**Who owns the logger, can the driver cheat?** Sealed at loading, ID shown to both sides, readings signed; tamper, replay, and wrong-key batches are rejected on-chain in tests. Probe placement trust is a real-world residual risk we name rather than hide.

## Risks carried into rebuild

Nigeria cash-out quality untested with a live small payment; Ghana anchor KYB and limits untested; border-delay rule not yet contracted; logger placement trust; anchor KYC and regulation. None of these block the hackathon demo; all block claiming production readiness.

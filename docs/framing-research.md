# ChillPay framing research — is Stellar load-bearing?

Date: 14 Dec 2026. Deadline context: Stellar hackathon, 29 Dec 2026.
Question: trader locks transport money, driver earns hourly slices only for
cold hours per signed temperature logger, warm slices refund. If naira in/out
locally, Paystack-style escrow replaces Stellar and users have no Stellar
account. Cross-border, local-invisible, or hybrid?

## Recommendation (up front)

**Hybrid, cross-border-led.** Demo and pitch the Lagos–Accra corridor as the
load-bearing case; keep local Nigerian fish runs as the same contract with
NGN at both ends, explicitly labelled as convenience/auditability, not
Stellar-necessity.

- Cross-border is the only frame where removing Stellar breaks the product:
  payer and driver sit in different currencies, mobile-money/bank systems and
  jurisdictions, neither trusts the other to hold the money during a
  multi-border trip, and the release condition (hourly cold proof) must be
  enforced by neutral custody neither side controls.
- Local-invisible alone fails Muhammed's own test: a Paystack/Flutterwave
  balance + database + signed logger replicates nearly all of it with better
  UX. Stellar there buys non-custodial escrow and public auditability only.
- Benin/Cotonou must be **roadmap, not demo**: no live XOF Stellar anchor was
  found (see §1). Claiming Lagos–Cotonou cash-out today would be a fake
  partnership claim. Lagos–Accra has named, checkable ramps on the Ghana side
  and weak-but-real ones on the Nigeria side.
- Do not claim SEP-31 as the demo mechanism. SEP-31 is anchor-to-anchor and
  needs a bilateral agreement/KYB between anchors (§3). The honest demo
  composition is SEP-24/SEP-6 ramps + USDC + Soroban escrow + anchor cash-out.
  SEP-31 is the scale-up route once ChillPay (or a partner) is an approved
  sending institution.

Suggested demo story (one truck, three currencies visible):
Accra buyer (or Lagos exporter) locks the transport fee in USDC escrow before
the truck leaves; signed logger readings accrue hourly slices while cold;
warm/border-delay hours refund; Nigerian/Ghanaian driver cashes earned slices
out to bank/mobile money/cash through an anchor; buyer sees refund in their
own currency. Goods: heat-sensitive processed food (cocoa preparations,
fats/oils — documented Ghana→Nigeria flows, §2) or chilled/frozen goods on
the Lagos→Accra leg. Avoid "frozen poultry/fish into Nigeria by road" — that
flow is prohibition/smuggling territory (§2).

---

## 1. Stellar anchors: Nigeria / Ghana / Benin

Anchors are Stellar's on/off-ramps to traditional rails; the SEPs that matter
are SEP-6 (programmatic deposit/withdrawal), SEP-24 (hosted/interactive) and
SEP-31 (cross-border, anchor-to-anchor). SDF maintains an Anchor Directory.
Sources: https://developers.stellar.org/docs/learn/fundamentals/anchors and
https://anchors.stellar.org/ (directory page itself renders as a JS app; its
listings could not be scraped as text, so anchor claims below are checked
against anchor TOMLs/docs and dated third-party probes, marked as such).

### Nigeria (NGN) — real but thin/dormant. This is the weak leg.

| Anchor | What it is | SEPs | Status evidence |
|---|---|---|---|
| Link.io / NGNC | NGN-pegged token (NGNC), SEP-24 on/off-ramp | SEP-10, SEP-24; no SEP-6/12/31/38 per probe | Live endpoints, economically dormant: ~83m NGNC issued (~$70k), NGNC↔USDC pool ~24.54 USDC, 4.6x spread (probe dated 2026-08-23) |
| Cowrie Exchange / NGNT | NGN-pegged token (NGNT), Nigerian bank bridge | SEP-6 (+SEP-10/12), `DIRECT_PAYMENT_SERVER` (SEP-31-style) in TOML; no SEP-24 | TOML live, NGNT `status='live'`, Lagos address; on-chain activity described as zombie/dust, NGNT/USDC spread huge (same probe) |
| MoneyGram Ramps | USDC cash-out at agent locations | SEP-10/SEP-24 | Nigeria listed as cash-out only (LOBSTR support page); Ghana also cash-out only |
| RampHub, Slimepay, Blockroll/Linkio, PAJ, Minisend, KuvarSend etc. | SCF proposals to build NGN/GHS anchors | planned SEP-6/24/31/38 | **Announced/proposed, not live anchors.** Do not cite as partners or live ramps |

Evidence:
- Cowrie TOML (primary): https://cowrie.exchange/.well-known/stellar.toml —
  declares TRANSFER_SERVER (SEP-6), KYC_SERVER, WEB_AUTH_ENDPOINT,
  DIRECT_PAYMENT_SERVER `https://api.cowrie.exchange/sep31/direct`, NGNT
  pegged 1:1 NGN, status live. No SEP-24 server declared.
- Independent anchor survey with fetched TOMLs/`/info` and Horizon figures,
  verified 2026-08-23 (secondary, but method stated):
  https://github.com/miracle656/veil/blob/HEAD/docs/NGN_RAILS.md
  Verdict quoted: "NGN anchoring on Stellar is technically viable and
  economically not. Exactly one live SEP-24 NGN anchor exists, and it carries
  no volume." NGNC deposit min ₦20,000 / withdraw min ₦10,000, fee 0,
  account_creation + claimable_balances true. Cowrie SEP-6 withdraw min ₦300,
  ₦200 fee, 23 named banks — friendlier limits, SEP-6 only.
- MoneyGram country list via LOBSTR (secondary):
  https://lobstr.freshdesk.com/support/solutions/articles/151000001598 —
  Ghana and Nigeria appear under cash-out only, not cash-in.
- SCF proposals are plans with tranches/milestones, e.g. KuvarSend (SEP-31/24
  payouts incl. Ghana GHS via partners; XOF only "when onboarding is
  complete"): https://communityfund.stellar.org/submissions/recfnr3wwpF81RpVh

Implication: a Nigerian driver cashing out small hourly slices to a bank
account through a SEP anchor is **not proven at production quality today**.
Cash-out options to present honestly: MoneyGram cash pickup (USDC, limits
apply), NGNC/Cowrie redemption (thin liquidity, minimums), or a non-anchor
NGN ramp (e.g. an exchange API) as off-Stellar last mile. Mark Nigeria
cash-out as the #1 unverified/risky leg; do not promise instant ₦ bank
payout in the pitch without a live test.

### Ghana (GHS) — the strongest leg. Use it.

| Anchor | What it is | SEPs | Status evidence |
|---|---|---|---|
| SeevCash | GHS mobile money (MTN MoMo, Vodafone/Telecel Cash, AirtelTigo) ↔ Stellar USDC | SEP-10, SEP-12, SEP-24 widget; SEP-6 also documented/tested | Own docs describe live buy/sell USDC for MoMo, SEP-24 withdraw, GHS disbursement 1–5 min, KYC required. Independent starter-pack testing: testnet SEP-6 settles real testnet USDC, mobile-money leg simulated; SEP-24 hosted page returned 500 in their test; fees inconsistent across endpoints |
| Chipper (Chipper Cash) | GHS/KES mobile money + bank ↔ USDC on Stellar via API | Proprietary API order flow (listed as SEP-6 in one SCF survey — **unverified**) | Starter pack: sandbox settles on real Stellar testnet, production requires platform KYB, per-order end-user KYC. Ghana bank pay-ins not yet, bank payouts work |
| MoneyGram Ramps | USDC cash-out | SEP-10/SEP-24 | Ghana cash-out only |
| Fonbnk, Yellow Card | USDC on Stellar ramps | Proprietary REST, not SEP anchors | Fonbnk: Kenya+Ghana mobile money, self-serve API. Yellow Card: Ghana not yet served per starter pack |

Evidence:
- SeevCash docs (primary): https://docs.seevcash.com/docs/seevanchor
- Regional Starter Pack Ghana page (independent testing, dated by crawl
  Dec 2026): https://www.regionalstarterpack.com/regions/ghana
- SeevCash anchor scorecard incl. known issues:
  https://www.regionalstarterpack.com/anchors/seevcash

Implication: Ghana-side GHS↔USDC is demo-able and plausibly production-usable
with KYC/KYB, but SeevCash/Chipper production access, limits and fees for a
new Nigerian-led team are **unverified** — no partnership exists. Pitch
wording: "cash-out through existing Ghana anchors (SeevCash/Chipper/
MoneyGram), integration pending KYB", never "partnered with".

### Benin (XOF) — no live anchor found. Roadmap only.

- lomi. (francophone West Africa processor, Abidjan) has an SCF-funded plan
  to build the first XOF anchor: SEP-1/10/12/24 on testnet in tranche 1,
  SEP-31 receiving anchor in tranche 3. Its own submission says the Anchor
  Platform is "not live at application time".
  https://lumenloop.com/projects/lomi/funding/recvcNxlgyqrKDusT
- KuvarSend lists XOF markets only as future, after Payaza onboarding.
- No Benin-specific SEP-6/24/31 anchor, XOF token with live redemption, or
  MoneyGram-Stellar Benin listing was verified in this research.

Implication: Lagos–Cotonou is geographically the easiest corridor and
anchor-wise the emptiest. Put Benin/XOF in "next corridor, waiting on XOF
anchor (lomi. building)" — that honesty is itself a credibility signal.

---

## 2. Cross-border cold-chain trade: who pays whom, in what, with what pain

### Corridor reality
- The Abidjan–Lagos coastal corridor links Côte d'Ivoire, Ghana, Togo, Benin
  and Nigeria; reported to handle >70% of ECOWAS GDP and >50m tonnes of
  freight/year, and notorious for delays and high transaction costs; food
  can be stopped at borders for two to three weeks over duplicated
  SPS/quality controls (Ghana News Agency report of the Nov 2025
  Abidjan-Lagos Corridor SPS/TBT Forum, via The Free Library):
  https://www.thefreelibrary.com/Trademark+Africa+advocates+harmonised+standards+to+boost+regional...-a0864952475
- Trucks averaged ~53 hours crossing Nigeria→Benin and ~31 hours Benin→Nigeria
  (2024 Abidjan-Lagos Corridor Organisation study, reported by BusinessDay):
  https://businessday.ng/business-economy/article/nigerias-export-drive-hit-by-port-congestion-53-hour-border-delays/
  For a reefer, border dwell is exactly when temperature excursions and
  disputes ("your driver switched the freezer off" vs "customs held us")
  happen — the hourly-slice/refund rule must decide who bears border-delay
  warm hours. This is a product-design point judges may probe.
- Nigeria–Benin informal trade is structural, not marginal: Benin's informal
  exports to Nigeria ~22%, women ~70% of informal cross-border traders,
  harassment/extortion/delay reported as ordinary (Nigeria Customs CG at
  Seme-Krake, reported by Punch):
  https://punchng.com/ncs-says-women-dominate-informal-border-trade/
  Background study: https://edi.opml.co.uk/wpcms/wp-content/uploads/2019/08/08-ch8-Benin-Nigeria_new.pdf

### Goods (choose legal, documented, temperature-sensitive)
- Ghana→Nigeria documented flows (2024): cocoa preparations ($17.2m),
  animal/vegetable fats and oils ($13.9m), cereal preparations ($5.2m).
  Nigeria→Ghana (2024): cocoa and cocoa preparations ($43.9m), edible
  preparations, sugars/confectionery among top categories. Bilateral goods
  trade $192.1m in 2024, down from $459.4m in 2021 (trade brief synthesising
  Comtrade/WITS): https://sysinafrica.com/research/reports/nigeria-ghana-trade-brief-2026
  Chocolate/cocoa preparations and palm-oil products are heat-sensitive
  (melt/quality loss) without needing a fish-freezer story.
- Fish/shrimp/meat caution: frozen poultry and pork/beef are on Nigeria's
  import prohibition list for non-ECOWAS origin (2026 fiscal measures), and
  frozen fish/poultry via Benin is historically a smuggling flow, not a
  clean formal corridor: https://www.thecable.ng/fg-bans-importation-of-cement-poultry-foods-pharmaceutical-products-from-countries-outside-ecowas/
  Do not make "Benin frozen chicken into Lagos" the hero use case.
- Pharma/vaccines: cold-chain critical and high value, but intra-regional
  vaccine trade is minimal and procurement is donor/government-led; no
  evidence found of a Lagos–Accra private pharma reefer market ChillPay
  could credibly claim. **Unverified — do not pitch pharma volumes.**

### Payment pain (the load-bearing part)
- Traders at Seme-Krake carry naira + CFA cash, use roadside changers or
  correspondent banks via New York/London; transfers taking seven business
  days and 7–12% of margin are reported in a News Agency of Nigeria feature:
  "My buyers in Ghana want to pay in cedis, my suppliers in Benin want CFA,
  and my bank in Nigeria tells me to find dollars first."
  https://nannews.ng/payment-3/ (feature/anecdotal — treat figures as
  illustrative, not statistics)
- The structural cause: NGN, GHS and XOF are not directly convertible through
  ordinary bank rails; value detours through USD/EUR correspondent banking or
  cash changers. XOF is euro-pegged under BCEAO/WAEMU; Nigeria and Ghana run
  separate currencies and mobile-money systems.
- Competitor to name honestly: PAPSS + Onafriq piloted instant
  Nigeria→Ghana wallet payments in local currency (CBN-approved six-month
  pilot, announced Feb 2026), building on earlier Ghana→Nigeria rollout:
  https://cioafrica.co/onafriq-partners-papss-to-pilot-instant-cross-border-payments-from-nigeria-to-ghana/
  So "moving NGN→GHS" alone is no longer a Stellar-only claim. ChillPay's
  wedge is not the transfer; it is **conditional, time-sliced escrow locked
  before departure and released by proof**, which PAPSS (a payment rail) does
  not provide.

Who pays whom in the demo: buyer/exporter (payer, currency A) locks transport
fee; driver/fleet (payee, currency B) earns slices; refund returns to payer
in currency A. The escrow asset must be neutral (USDC) because neither party
wants the other's currency risk during a 2–4 day multi-border trip, and the
custodian must be neutral because the parties may never meet and have no
shared court/bank.

---

## 3. Technical composition: Soroban escrow + anchors

Standards (SDF docs): SEP-6 programmatic, SEP-24 hosted, SEP-31
cross-border anchor-to-anchor:
https://developers.stellar.org/docs/learn/fundamentals/stellar-ecosystem-proposals

Honest composition for ChillPay:

1. **On-ramp (payer):** payer pays NGN/GHS to an anchor; anchor delivers USDC
   to payer's embedded Stellar wallet (SEP-24 hosted flow for retail, SEP-6
   if ChillPay collects KYC itself). Sponsored reserves/trustlines so the
   user never buys XLM first. User sees "lock ₵/₦ amount", not a seed phrase.
2. **Escrow (Soroban):** payer transfers USDC into the ChillPay contract via
   the USDC Stellar Asset Contract (SAC). Contract holds slices; signed
   logger readings (device key registered at trip start) are submitted by a
   relayer; contract verifies signature + monotonic time + temperature rule,
   accrues earned vs refundable slices. Neither payer, driver nor ChillPay
   can unilaterally take locked funds — this neutrality is the product.
3. **Release (driver):** earned slices transfer to driver's embedded wallet;
   driver withdraws through a Ghana anchor (SEP-24/SEP-6 to MoMo, SeevCash/
   Chipper) or MoneyGram cash-out, or Nigeria-side options in §1 with their
   stated limits. Refund slices return to payer wallet → anchor withdrawal
   in payer currency.
4. **Off-chain glue (must be admitted):** contracts cannot call SEP APIs. A
   relayer/indexer watches contract events, initiates anchor withdrawals with
   memo binding, handles KYC status, retries and failure states (anchor
   down, MoMo failure, expired quote). FX rate is fixed at lock time or at
   cash-out time — pick one and state who bears FX movement during the trip.

What not to claim:
- **SEP-31:** protocol for two anchors/financial accounts outside Stellar to
  pay each other; sending anchors must be approved institutions passing the
  receiving anchor's KYB. ChillPay cannot unilaterally "use SEP-31" for a
  retail driver. Correct claim: "SEP-31-ready; receiving-anchor route at
  scale." 
- **Path payments:** Stellar path payments convert asset A→B through SDEX
  order books/liquidity pools atomically, and fail if no viable path exists:
  https://legacydocs.stellar.org/docs/build/guides/transactions/path-payments
  NGNC/GHSC liquidity is near-zero (§1), so NGN→GHS path payment is not a
  viable mechanism today. Use USDC as the escrow asset and do FX at the
  anchors (SEP-38 quotes where supported; SEP-38 is still draft-status, so
  anchor quote support varies — unverified per anchor).
- **USDC on Stellar** is Circle-issued and the asset anchors above actually
  ramp (SeevCash/Chipper/MoneyGram all USDC-denominated). Escrowing a local
  token (NGNC/NGNT) instead would import thin-liquidity and issuer risk into
  the escrow itself.

---

## 4. Why Paystack/local escrow cannot replace Stellar cross-border — and where it can

Paystack operates per-country: businesses registered in Nigeria, Ghana, South
Africa, Kenya (Côte d'Ivoire/Egypt newer/beta), local payment methods per
market, next-working-day settlement in NGN/GHS, separate registration/KYC per
market (secondary summary checked against Paystack pages, Oct 2026):
https://startbuddi.com/blog/paystack-vs-stripe/

Where Paystack/local escrow **can** replace Stellar (say so plainly):
- Purely local trip, NGN in and NGN out, both parties Nigerian: Paystack
  collection + platform balance + transfers + signed logger + database rules
  replicate hourly slices and refunds with better UX, no wallets, no KYC
  duplication, no FX. Stellar adds only non-custodial neutrality and public
  audit trail. If ChillPay were only this, Muhammed's concern is correct and
  judges should mark the Stellar leg decorative.

Where it **cannot**:
- **No Benin/XOF market** and no single balance across NGN+GHS+XOF: a
  Lagos–Accra trip needs entities/KYC in two countries and still settles in
  separate local balances; the driver in Accra cannot be paid from a Nigerian
  Paystack balance as a native GHS mobile-money payout.
- **Custody is the platform, not neutral code:** funds sit in a merchant/
  platform balance under one country's terms; the foreign counterparty must
  trust ChillPay-the-company and Nigerian/Ghanaian process to release or
  refund. Soroban escrow removes ChillPay from custody — material when payer
  and driver are strangers across a border.
- **Settlement timing:** next-working-day local settlement vs escrow release
  at trip end; hourly accrual is meaningless if payout waits for banking days
  in another jurisdiction.
- **Currency risk during transit:** locking NGN for a Ghanaian driver (or GHS
  for a Nigerian driver) dumps FX movement on one party; USDC escrow is the
  neutral unit both anchors already accept.
- PAPSS/Onafriq (§2) narrows the gap for simple NGN↔GHS transfers, but it is
  a payment rail with pilot limits, not conditional multi-day escrow with
  proof-based partial release/refund.

One-line pitch defence: "Paystack can hold naira for a Nigerian. It cannot
hold neutral money between a Ghanaian buyer and a Nigerian driver, release it
hour by hour against temperature proof, and refund the warm hours — that is
the Stellar leg, and it is the whole product cross-border."

---

## Risks and unverified items (marked)

1. **Nigeria cash-out quality — UNVERIFIED/RISKY.** NGNC thin, Cowrie
   dormant-looking, MoneyGram cash-out only with limits. Needs a live
   small-value test before any "driver gets ₦ in minutes" claim.
2. **Ghana anchor production access — UNVERIFIED.** SeevCash/Chipper docs and
   testnet evidence exist; KYB approval, limits, fees and SEP-24 reliability
   for ChillPay specifically are untested. No partnership exists with any
   anchor named here.
3. **XOF/Benin anchor — DOES NOT EXIST YET** as far as this research found.
   lomi. is building; treat Benin as roadmap.
4. **SEP-31 — NOT AVAILABLE to ChillPay as a retail flow.** Anchor-to-anchor,
   bilateral KYB. Roadmap claim only.
5. **Path-payment FX — NOT VIABLE** on current NGNC/GHSC liquidity.
6. **PAPSS competition:** instant NGN↔GHS pilot live/piloting in 2026; pitch
   must lead with conditional escrow, not "cross-border payment is broken".
7. **Border-delay fairness:** 31–53h border dwell means warm hours may be
   customs' fault, not the driver's. Contract needs a border/inspection
   state or grace rule, else drivers will reject the product.
8. **Logger trust:** signed readings prove a device signed, not that the
   probe was in the crate. Probe placement/tamper evidence is an operational
   problem the contract cannot solve.
9. **Regulation/KYC:** anchor KYC for payer and driver, crypto rules in
   Nigeria/Ghana, and money-transmission exposure if ChillPay ever touches
   fiat itself. Keep ChillPay non-custodial and fiat at anchors.
10. **Goods legality:** avoid prohibition-list flows (frozen poultry/meat
    into Nigeria by road) as hero examples.

## Bottom line for the framing decision

Cross-border-led hybrid: Lagos–Accra demo, USDC Soroban escrow, Ghana anchor
cash-out as the proven leg, Nigeria cash-out presented with its real limits,
Benin/XOF and SEP-31 as named roadmap, local fish runs as same-contract
expansion where Stellar is auditability rather than necessity. That framing
survives the "why not Paystack?" question; local-only does not.

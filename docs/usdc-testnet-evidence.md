# ChillPay escrow in USDC on Stellar testnet: evidence and recommendation

Researched 2026-12-15 (WAT). No transactions were sent, no keys created.
Horizon testnet was reachable from shell; latest ledger seen during checks:
6253301, closed 2026-12-14T23:15:58Z.

## Recommendation

**Use real Circle testnet USDC via its already-deployed Stellar Asset
Contract (SAC).** It exists, is live, and ChillPay's contract already takes
any token SAC address, so this is a token-address swap plus two classic
pre-steps (trustlines + funding the trader), not a contract change.
Self-issued "USDC" and the XLM mirror are fallbacks only, in that order of
last resort reversed: XLM mirror (honest, already proven) beats a
self-issued asset wearing the USDC name.

Honest labelling wording for UI/submission:

> Escrow asset: Circle USDC on Stellar **testnet** (issuer
> `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`, SAC
> `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`).
> Testnet USDC has no financial value and is not backed by real dollars;
> the same contract escrows mainnet USDC by passing the mainnet USDC SAC
> address instead. Amounts are USDC base units (7 decimals):
> 8 USDC = 80,000,000.

Never label it just "USDC" without "testnet", and never show the asset code
without the issuer: Horizon lists many unrelated testnet assets also coded
`USDC` from other issuers. Code alone proves nothing; issuer + SAC do.

## Option 1: Circle USDC on Stellar testnet (recommended)

### Verified

- **Issuer (classic asset):** `USDC:GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`.
  Circle's own registry lists exactly this for Stellar Testnet, and warns
  testnet tokens have no financial value and are not backed by real dollars:
  https://developers.circle.com/stablecoins/usdc-contract-addresses
  Circle's Stellar quickstart repeats the same testnet issuer and the
  trustline requirement:
  https://developers.circle.com/stablecoins/quickstarts/transfer-usdc-stellar
- **SAC contract id:** `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`.
  Verified three independent ways:
  1. Stellar developer docs (x402 page, updated 2026-12-10) list this as the
     testnet USDC SEP-41 contract:
     https://developers.stellar.org/docs/build/agentic-payments/x402
  2. Live Horizon testnet asset record returns it as `contract_id`:
     `GET https://horizon-testnet.stellar.org/assets?asset_code=USDC&asset_issuer=GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`
  3. Local derivation with the repo's `@stellar/stellar-sdk` 14.6.1:
     `new Asset('USDC', issuer).contractId(Networks.TESTNET)` returns the
     same id. (Same method already used in `scripts/testnet-trip.mjs` and
     `product.js` for the native XLM SAC, so the code change is one line.)
- **SAC is deployed and in use, not just reserved.** The same Horizon record
  showed `num_contracts: 3609`, `contracts_amount: 5596279.6095915` USDC held
  by contracts, 182,650 authorized trustline accounts, and
  260,349,159.5841674 USDC in classic balances. No SAC deployment step is
  needed for this asset.
- **Issuer account flags (Horizon):** `auth_required: false` (a new
  trustline is usable immediately, no issuer approval step),
  `auth_revocable: true`, `auth_clawback_enabled: false`,
  `home_domain: centre.io`. Note the centre.io `stellar.toml` itself lists
  the *mainnet* issuer, so the toml is not the proof for the testnet
  issuer; Circle's registry above is.
- **Decimals: 7.** Classic Stellar assets use 7 decimal places (Horizon
  amounts above show 7), and Circle's CCTP-on-Stellar docs state seven-decimal
  USDC precision on Stellar. This matches XLM stroops exactly, so ChillPay's
  existing integer amounts carry over unchanged: the current 8 XLM demo trip
  (80,000,000 stroops) becomes an 8 USDC trip at 80,000,000 base units. No
  slice-math or UI scaling change.
- **Contract custody needs no trustline.** Per Stellar's SAC docs, when the
  SAC transfers between a classic account and a contract, the account's
  trustline is debited/credited and the contract balance lives in a contract
  data entry: https://legacydocs.stellar.org/docs/tokens/stellar-asset-contract
  So the ChillPay contract (`CDABYUQIVQ2RG6PJ3Z7S66DOVXHX3U26UKVX4U6F5NXS2O4IRWQXKGWN`)
  can hold escrowed USDC as-is. Only classic `G...` accounts need trustlines.
- **ChillPay contract compatibility (read locally):** `create_trip` takes
  `token_addr: Address` and calls `token::Client::transfer` trader ->
  contract, then contract -> driver / contract -> trader on settlement
  (`contracts/chillpay/src/lib.rs` lines 219, 301-306, 343). That is the
  SEP-41 interface the USDC SAC implements. No contract redeploy needed.
- **A scriptable funding route exists today:** Horizon path-finding quoted a
  direct XLM -> Circle-testnet-USDC path at check time:
  `GET /paths/strict-receive?source_assets=native&destination_asset_code=USDC&destination_asset_issuer=GBBD...FLA5&destination_amount=8`
  returned 1 path, source amount 3.3981689 XLM for 8.0000000 USDC. Testnet
  prices are meaningless and liquidity can vanish; re-quote at runtime and
  cap with `sendMax`. Execution of this payment was **not** tested (no
  transactions allowed in this research).

### Reported by sources, not verified firsthand

- **Circle faucet:** https://faucet.circle.com (HTTP 200 from shell; the
  form itself was not submitted). Multiple independent sources report:
  select Stellar Testnet + USDC, paste a `G...` address, captcha-gated, no
  public API, 20 USDC per request, one request per asset/network/address
  every 2 hours. Circle's quickstart confirms the faucet as the intended
  source of testnet USDC but does not state the amount. Treat "20 / 2h" as
  reported, not measured.
- **Friendbot `&asset=` shortcut:** one third-party repo claims
  `https://friendbot.stellar.org/?addr=<G>&asset=USDC:GBBD...FLA5` adds the
  trustline and funds USDC on an already-funded account. Not found in
  official Stellar/Circle docs and not tested here (testing means sending a
  funding transaction). Do not build the demo on it; optionally test it once
  during implementation and only then rely on it.
- Trustline reserve: opening a trustline locks an extra 0.5 XLM base reserve
  (secondary source; friendbot's 10,000 testnet XLM covers it trivially).

### Exact steps to switch the demo (implementation, later)

1. Trader and driver accounts: friendbot XLM as today (fees + reserves).
2. Both accounts submit `Operation.changeTrust({ asset: new Asset('USDC', 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5') })`.
   **Driver trustline is mandatory before the first `submit_readings`**:
   settlement transfers contract -> driver, and a classic account without a
   trustline cannot receive the asset, which would fail the whole settlement
   transaction. Trader needs one to hold/refund. Contract needs none.
3. Fund the trader with at least the trip total (8 USDC), either:
   a. Scripted (keeps throwaway-key browser demo working): in the same
      classic transaction as the trader's `changeTrust`, add
      `pathPaymentStrictReceive` XLM -> 8 USDC to self with a generous
      `sendMax` (testnet XLM is free), after a live Horizon path quote; or
   b. Manual: Circle faucet to a persisted trader address. One reported
      20 USDC drip covers repeated 8 USDC trips if keys are persisted,
      because driver payout + trader refund conserve the total inside the
      demo accounts.
   Route (a) depends on testnet DEX/pool liquidity staying alive; route (b)
   depends on a human captcha step. Belt and braces: try (a), fall back to
   a pre-funded trader, fall back to the XLM-mirror trip.
4. `create_trip` with `token_addr = CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`
   instead of the native SAC `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`.
   Amounts unchanged (7 decimals both sides).
5. Relabel UI/proof panel: "USDC (Circle, Stellar testnet)" with issuer and
   SAC shown, per the wording above. Keep the existing XLM trips in
   `docs/testnet-proof.md` labelled as the earlier XLM proof; add the USDC
   trip hashes as a new section once run.

Mainnet note: mainnet USDC issuer is different
(`GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN`, per Circle's
registry). Never reuse the testnet issuer/SAC on mainnet; production passes
the mainnet asset's SAC, derived the same way.

## Option 2: Self-issued test asset named USDC (not recommended)

Feasible, and the SDK support is verified locally, but it buys nothing over
Option 1 except unlimited minting, at a real credibility cost: any judge who
checks the issuer sees it is not Circle's, and an asset *named* USDC from a
random issuer is exactly the impostor pattern Horizon is full of. If ever
used, it must be labelled "mock USDC (self-issued test asset, not Circle
USDC)" everywhere, which reads worse than either real testnet USDC or an
honest XLM mirror.

Verified locally in `chillpay/node_modules`:

- `@stellar/stellar-sdk` is 14.6.1 (package.json asks `^14.0.0`); its
  `@stellar/stellar-base` is 14.1.0.
- `Operation.createStellarAssetContract` exists and is exported. Signature
  (from `stellar-base/lib/operations/invoke_host_function.js`):
  `createStellarAssetContract({ asset, auth?, source? })` where `asset` is
  an `Asset` or canonical `code:issuer` string; it builds an
  `invokeHostFunction` op with `contractExecutableStellarAsset` and a
  contract-id preimage from the asset. The resulting SAC id is the
  deterministic `asset.contractId(Networks.TESTNET)`.
- `Operation.changeTrust` and `Operation.payment` are likewise available.

Steps it would take (none executed): create issuer account + friendbot;
trader/driver (and any distributor) `changeTrust` to `USDC:<own issuer>`;
issuer `payment` mints to trader (issuer sending its own asset creates
supply); deploy the SAC once via `createStellarAssetContract` wrapped in a
Soroban transaction that must be simulated/assembled for footprint and fees
(RPC `prepareTransaction` flow, same as contract calls today); then
`create_trip` with that SAC id. Custody is identical to Option 1: contract
holds via contract-data balance, no trustline for the contract; trader and
driver still need trustlines. The issuer becomes SAC admin and can mint
without limit, which is precisely why it proves less.

Unverified: whether SAC deployment for a fresh asset succeeds first-try in
this codebase's transaction-assembly path (no transaction was sent to test
it), and current Soroban resource fees for the deploy.

## Option 3: Keep XLM, labelled as mirror (fallback)

Already proven end-to-end (trips 1 and 2, `docs/testnet-proof.md`), zero new
moving parts, no trustlines, no faucet/DEX dependency. Weakness is purely
presentational: it invites the "Stellar leg is decorative / not really
stablecoin escrow" read that motivated this research, even though the
contract is asset-agnostic. Honest wording if used:

> Demo trip escrows 8 testnet XLM as a 1:1 stand-in for an 8 USDC fare.
> The contract takes any SEP-41 token address; production passes the USDC
> SAC. Testnet XLM has no value.

Keep this only as the demo-day fallback if USDC funding fails live.

## Bottom line

Circle testnet USDC is real, its SAC
(`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`) is deployed and
holding millions of testnet USDC across thousands of contracts, decimals
match the current demo amounts 1:1, and the only new work is trustlines for
trader + driver and funding the trader (scripted DEX path payment quoted
live at 3.3981689 testnet XLM for 8 USDC, or the captcha faucet). That is
the credible denomination. Self-issued "USDC" is technically easy
(`Operation.createStellarAssetContract` confirmed in the installed SDK) but
credibility-negative; XLM mirror stays as fallback only.

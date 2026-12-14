# ChillPay Stellar testnet proof (14 Dec 2026)

Real deployment and one full scripted trip on **Stellar testnet only**.
Script: `scripts/testnet-trip.mjs` (`npm run testnet-trip`).
Explorer base: https://stellar.expert/explorer/testnet

- Contract: `CDABYUQIVQ2RG6PJ3Z7S66DOVXHX3U26UKVX4U6F5NXS2O4IRWQXKGWN`
- Wasm hash: `bf7d5e6f01b9f7be31a439d6bdf3de3fe64a76fd15eb80cc1c756944c717daca` (10,888 bytes optimized)
- Token: native XLM SAC `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`
- Trader (friendbot testnet): `GAXHG6DNXT3BCSHNVUNL6QC3IKJ6XM6RHLTX6ZT42ZLJBMOJLZF7DFFH`
- Driver (friendbot testnet): `GCQMVFKBNRGDE63SDGAB4X7WSBZ24NBA5WCSX6XCWONUD3XPEXX3TFSM`
- Logger pubkey (simulator device, real Ed25519): `28af30b2a7c977360311728478f5bc1d0464f5936771564a74bbedc451f1c1b6`
- Trip: id 1, 8 XLM locked (80,000,000 stroops), 8 hours, threshold 4.0°C, grace 25%

| Step | Tx hash |
|---|---|
| Upload wasm | `ded3d5b2b538941d3b4a3000df6aa6ee3ae97b6a8d1c665d1ac9dd462a7c22fb` |
| Deploy contract | `fd9633ae0fa750b2a4ce9df115667f9886a6411d7e4bc5b45494867b9b68c8d8` |
| create_trip (locks 8 XLM) | `6300c46d54310458dfaa518aabc4b2f7ee9351fd37487b0f2f080d5c468dc455` |
| Hour 0 cold, driver +1 XLM | `67608c7df6cc57f3872cfe07772253e05a21dbd8c1271f45deda225effefa68e` |
| Hour 1 cold, driver +1 XLM | `3963fa1ee23a942e67d6f39066da708ff2fdb78a459d4aafcdb183ae2e4c284a` |
| Hour 2 cold, driver +1 XLM | `f4e865412d15380114809bdd092142db74bf1bc7e91f352027cf84bce2b73e6f` |
| Hour 3 warm (cooling off), trader refunded 1 XLM | `cb7d8567eb1e7fef03660981acc53cd23a51e3d074487e0f269e691bdecc2b75` |
| Hour 4 cold, driver +1 XLM | `63c4507806aabccbc116a219710b37cbf35880bae2098c288dd5f3fc5e027e98` |
| Hour 5 cold, driver +1 XLM | `b8ba07807c1db36d4f5e98fefbc9e912461a74a0f4c0cbe4b87daa09fa73c4c8` |
| Hour 6 cold, driver +1 XLM | `d2d7fa7d177132dda7df57b525b959baed4ab31b68d4b227a1d2e6a2aee6bdd9` |
| Hour 7 cold, driver +1 XLM | `54ac67fda7c8c1e93283a11af82c5192df1e08b7737d2e5b86b71cb9d42ae29b` |

Final on-chain state read back via `get_trip`: status `Settled`,
driver_paid 70,000,000 stroops (7 XLM), trader_refunded 10,000,000 (1 XLM),
settled_hours 8. Conservation holds on-chain: 7 + 1 = 8 XLM.

Each `submit_readings` carried a real Ed25519 signature from `src/logger.js`
over `chillpay/v1|1|<hour>|<seq>|<tempCx10>:60`, verified in-contract.
Verdicts were computed on-chain from readings, never supplied by the caller.

## Live UI trip (14 Dec 2026, through the browser scene)

Driven headlessly through the real UI (`scripts/ui-live-trip.mjs`): pressed
Start trip, switched cooling off mid-trip, back on, proof panel reached
`done` with zero console errors. Browser generated throwaway trader/driver/
logger keys, friendbot funded them, 8 testnet XLM locked, each hour settled
as the scene played. VM note: Chromium cannot auth to this VM's egress
proxy, so the harness relayed only the friendbot + Soroban RPC endpoints
through Node fetch; keys, signing, and tx building all happened in the
browser. A judge's browser talks to Stellar directly.

- Trip: id 2 on contract above
- Trader (throwaway): `GAVQV2NJ7FX7XULGXN5JIWBL6TPVNELR2ES6HFBOB4T4F24HUBAKAM32`
- Driver (throwaway): `GDDEPFXRL32TGXI6ZGJMTMOBMJ3I47RCIGXYRP5Z4XGINCPO6X5EF56Q`
- create_trip: `ed017503b1da82fbef5c9f8787bc239ff4419e128d2458aba7a7edd099b574dd`

| Hour | Verdict | Tx hash |
|---|---|---|
| 1 cold, driver +1 XLM | paid | `e5b866132d0741fdd573cee7b0325a3a968edd368618d6312e76dc9334341afb` |
| 2 cold, driver +1 XLM | paid | `41847bf548476e6ae66360978ac180bde13e89f7bd68e598d94152655a8b7186` |
| 3 partial, driver 0.3333333 / refund 0.6666667 XLM | split | `73e5ee86fb13307be9ff40e686c9d1c2c8a13a31e0e76ae754ca3936bf9dc232` |
| 4 warm, trader refunded 1 XLM | refunded | `111a7a41de08155e6376ad81cbbc43a1c9c32f472b0ea54349efecda89da1ce4` |
| 5 warm, trader refunded 1 XLM | refunded | `f59edfa548718416d0e7d6a56f14e0202619830ce57e5b6a98440a8a6e1b8f8a` |
| 6 partial, driver 0.1666667 / refund 0.8333333 XLM | split | `f8121cd1912b9440878b78c204e115d761516c9b75139cf4fb8b1ac97254da70` |
| 7 cold, driver +1 XLM | paid | `89ae1e78a5a5650d3193281de3d41d830870f8c9be0df9499e1e760d87206fe2` |
| 8 cold, driver +1 XLM | paid | `061717cdea97099309f12715d1468578c51d1e381bb70d4c719c656d591f7d92` |

Final `get_trip` read-back shown in the proof panel: status `Settled`,
driver_paid 45,000,000 stroops (4.5 XLM), trader_refunded 35,000,000
(3.5 XLM), settled_hours 8. Conservation: 4.5 + 3.5 = 8 XLM.

## Contract v2 + Circle testnet USDC (15 Dec 2026)

Border-dwell forgiveness, dispute pause, silent-logger activity stamp.
Script: `scripts/deploy-v2-usdc-trip.mjs`. Escrow asset is Circle USDC on
Stellar testnet (issuer `GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5`,
SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`); testnet USDC
has no financial value and is not dollar-backed. Evidence and labelling:
`docs/usdc-testnet-evidence.md`.

- Contract v2: `CBOLAJ6A72MWMI7G4CGFBKQYTHXI6DVUQ3OXQU2N7X7IWNEZYXI5SM6Y`
- Wasm hash: `d18e000ffe0629aaeb73e0c4102251145daa7ae80bc6c1fc57a4b42a8c72c329`
- Deploy tx: `c7737fc7e130a57915b76affd64d80653c7775f39305a906393ba127c538598a`
- Trader trustline: `2823136a3d3927d3fbc289ae448dc359258ae49c3f71dbf1b986de2e44d43283`
- Driver trustline: `795efa63f118e1ae21f93371b54d3907644acd019dd308da14176638e26b6ef2`
- Buy 53.3333333 USDC by path payment (22.6544696 XLM quoted): `b2d97205b6d5ebfd84fef3eabf2568d987db68e004c46a238ba68dfaa8206eea`
- create_trip (locks 53.3333333 USDC, trip 1): `54185a67544e3c3a6e2a5150fb3a3d9618e50f66e976b76af202e59a91f44d65`
- Hour 0 cold paid: `0b22a0bbb2373c0e1ae684ea62ddcf89e4fdaba046da6381f27ad1838cf5c604`
- Hour 1 warm refunded: `a912bf1cfb068015ce5b5c4328dad6cba3e4051b4f3e0252f4810ae5b2edaee5`
- Hour 2 warm, 60m signed border dwell forgiven, paid: `8ca077f7ededfa19bf3c0d9819d863eef92e028dc999f7b37842958bd44dfdf9`
- raise_dispute: `fe40565413e99bb74f345c6272baaef2479dc96650e184a9da2ae9c8e9769c7c`
- resolve_dispute: `16b317713a3ad4f13ee2473d61acc40e6889fedbaac3f48dd2ba3ae3a79e4326`
- Hours 3-7 cold paid: `7f581ba6d389c0249e592ebff18c3052fc9b048a4d27089239b7cd6b61d9bb1b`,
  `ee07ac48c43983853916e3024d17bdafea607f58c8d1b4a176deafc9c508d559`,
  `de9daf4a801bfc8d56843d64377c7e82b98240d4a11d5c2a71d71885fd11665a`,
  `661ad967994ac98a3a9d6511282117c3f073b11c710ed4ca1e3133799bd55ff0`,
  `c96bac3876605fa1e977c556d4317d720d95b14b0d4aecd3225aabc5f9c59078`
- Read-back: Settled, driver_paid 466666666, trader_refunded 66666667,
  dwell_used 60, dispute Resolved, 8/8 hours. Conservation holds.

## Product app live trip on v2 (15 Dec 2026, through the UI)

Headless drive of `app.html` (`scripts/product-live-trip.mjs`), zero console
errors, zero overflow at 360/390/430/desktop. Lagos to Accra, 3 hours,
30,000 naira fare = 20 testnet USDC escrow at the simulated demo rate.

- Trip #3 buy USDC: `871ad49e750003ba22b12afb160ffeea99e07e0c256b641f16b406963a27efb2`
- Trip #3 lock: `5074c2ff7a1b1dcfd4763a18373daa460dd572b1a035ff21bb3b000a6836a1b2`
- Hour 1 warm refunded: `ea03812309988565598d86c9edf01774ea51e22e4dff1912139c7d337d4d6ff3`
- Hour 2 warm at border, dwell forgiven, driver paid: `4c0b8421b6d24d3bec0a0bc707d5894dc4f7b879232b3ca0aa46c5f6f80a9e32`
- Dispute raised and resolved on-chain between hours (UI flow), then
  hour 3 cold paid: `8c4caafc1be186fbf2bcc51a9276d13843c2ec59cc2654acf21402c782e79c3d`
- Read-back: Settled, driver 133333333, refunded 66666667, dwell 60, dispute Resolved.
- Trip #4 topped up, funded, cancelled before start, full refund read-back:
  lock `b38904e0bd4f7e2a0c951746241a0867f84ae75597e657d5efd43bd71e48108c`,
  cancel `80414b7691839e9388ee7f3834e18e9498cb6d6f71d92146f511f7a294ce6ddd`.

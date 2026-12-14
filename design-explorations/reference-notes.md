# ChillPay rebuild — UI reference notes

Researched 14 Dec 2026. Brief: rebuild from scratch, richer components, real trucks,
freezer animation, scroll storytelling like logistics sites. Showcase hero: refrigerated
truck, fish crate, temperature, money slices unlocking per cold hour, currency changing
cross-border.

## Honest limits of this pass

- Text fetch and search only. No live browser, no screenshots viewed. Composition and
  copy-structure claims come from page text; colour/motion claims come from secondary
  descriptions (mainly the Blend roundup) and are marked as such. Verify visually
  (desktop + 360/390/430px) before locking a palette.
- Agency blog conversion claims (hero guides) are treated as opinion, not evidence.
- Winner patterns are from the local file
  `~/workspace/hackathons/stellar-full-orbit-2026-12/winner-patterns.md`
  (medium evidence for mechanisms, low-medium for UI feel).

## 1. Logistics / cold-chain references

### The one-line lesson from the sector
The strongest logistics sites show the actual product or actual data doing its job
instead of a stock photo of a container ship. Source (Blend roundup, includes three
sites Blend built themselves, so discount those three):
https://www.blendb2b.com/blog/best-logistics-and-transportation-website-examples

For ChillPay that translates to: the truck scene must be the mechanism (slices
unlocking), not decoration behind a headline.

### Flexport — restraint, real dashboard over abstract imagery
- https://www.flexport.com/products/flexport-platform/
- https://www.flexport.com/solutions/visibility-control/
- Borrow: clean typography, confident white space, product UI as the hero visual;
  one shared real-time view, exception management ("what needs attention") as the
  story spine. ChillPay version: one shipment, exceptions = warm hours.
- Avoid: enterprise breadth (customs, insurance, SKU tracking menus). ChillPay is
  one lane, one crate, one driver. Breadth reads as fake at hackathon scale.

### project44 — demonstrate visibility, don't claim it
- https://www.project44.io/
- Per Blend: homepage leads with a dynamic, data-driven view of live shipment
  movement rather than a static hero image, with a short product demo on the
  homepage before any form.
- Borrow: live-feeling map + status in first screen; demo before signup.
  ChillPay version: route line drawing itself, truck marker moving, temperature
  and slice state updating in sync. Playable, not a video.
- Avoid: their scale stats (billions of data points). ChillPay proof is one
  contract ID and real tx hashes, not network size.

### Uber Freight — zoom from network to one shipment
- Described in the Blend roundup above: homepage opens with a globe animation that
  zooms in to trace a single shipment's path; instant quote and load-matching with
  consumer-grade clarity.
- Borrow: the zoom move itself. Open wide (West Africa corridor), settle on one
  truck, one crate. That is also where the currency flip belongs: wide = two
  currencies, close = one escrow.
- Avoid: globe-as-decoration with no shipment at the end of the zoom. Every
  wide shot must land on the crate.

### Maersk Captain Peter — hour-by-hour reefer view, flag only what needs attention
- https://www.maersk.com/digital-services/captain-peter
- https://www.maersk.com/supply-chain-logistics/cold-chain-logistics
- Borrow: hour-by-hour container view; temperature/humidity/alarms plotted against
  each leg of the trip; GPS map beside condition data; only flag shipments needing
  attention. This is almost exactly ChillPay's slice model: each hour is a unit,
  each unit has a verdict. Make the hour the visual atom everywhere.
- Also borrow the copy frame "from catch to kitchen" energy: named start, named end.
- Avoid: package tiers/pricing tables, pharma compliance language. Wrong register
  for a fish trader and a driver.

### Tive — condition + location + audit trail in one record
- https://www.tive.com/solutions/cold-chain-monitoring
- https://www.tive.com/industries/food
- Borrow: multi-sensor strip (temperature, light/door, location) as one row of
  live chips; alert the instant it drifts out of range; complete time-stamped
  record per shipment. ChillPay version: logger chip row on the truck
  (temp, door, GPS, signature) feeding the slice verdicts.
- Avoid: sensor-spec tables (accuracy, calibration, ranges) in the hero. Specs
  belong in a "how the logger works" section lower down, if at all.

### Carrier Lynx Fleet / Thermo King TracKing — setpoint vs actual, door events
- https://www.carrier.com/truck-trailer/en/eu/service-support/Lynx-fleet/
- https://europe.thermoking.com/accessories/fleet-management/tracking
- Borrow: setpoint vs actual temperature as paired numbers; geofence arrival
  events; door-opening records; temperature reports/graphs that "prove cargo
  stayed at temperature". The proof-graph is the ancestor of ChillPay's receipt.
- Avoid: fleet-manager dashboard density, remote-control features, dealer
  locators. One truck, not a fleet.

### Transpoco / ArcBest / C.H. Robinson (via Blend roundup)
- Transpoco: motion-led light-trail identity (long-exposure traffic) woven through
  the site; stock photography treated so it reads as custom brand imagery.
  Borrow: one motion motif repeated everywhere. ChillPay motif candidates: the
  cold line (temperature trace) or the slice unlocking. Pick one, repeat it in
  nav, dividers, buttons, loading states. Also borrow the photo treatment idea:
  duotone/grade the truck photo into the brand palette so stock looks owned.
- ArcBest: dark navy hero, subtle topographic line pattern, pinned sidebar as you
  scroll. Borrow: topographic/route-line texture at low opacity; a persistent
  side rail. ChillPay version: pinned slice rail on desktop showing escrow state
  while chapters scroll. Avoid three equal CTAs; ChillPay gets one primary action.
- C.H. Robinson: geometric pattern fading behind headline, single rounded CTA.
  Borrow: restraint. Avoid mega-menu IA.

### Schneider (via Blend) — segment the two audiences immediately
- Shipper vs carrier pathways split on the homepage. ChillPay has the same split:
  fish trader (locks money) vs driver (earns slices). Borrow a two-door entry
  under the hero ("I ship fish" / "I drive"), each leading to the same demo from
  that side's point of view. Do not build two separate sites.

### Kobo360 — African corridor grounding
- https://kobo360.com
- Lagos-headquartered, cargo owners matched to truck owners across Nigeria, Ghana,
  Kenya, Burkina Faso, Ivory Coast. Use as market-fit grounding (named corridor,
  real haulage pain: empty runs, delays, informal freight market), not as a visual
  reference; its site was not visually verified in this pass.
- Borrow: corridor specificity. Name the lane on screen (e.g. Lagos to Accra, or
  whichever lane the framing picks) instead of "cross-border payments".

### Haulix template — scroll-story mechanics, not the look
- https://motion.edokstudio.com/templates/haulix-logistics-scroll-story
- Paid template ($20), fictional brand. Do not buy or copy assets; borrow the
  mechanics list: scroll-driven camera over one world, articulated truck (trailer
  swings on bends, wheels steer), live kilometre HUD, chapter cards, split-flap
  live board, static poster for reduced-motion users, GSAP ScrollTrigger + Lenis,
  progressive loading. ChillPay does not need three.js: a layered 2D scene
  (photo truck, SVG route, slice overlays) scrubbed by scroll gets the same story
  at a fraction of the weight and risk.
- Avoid: multi-mode sprawl (ship, jet, train). One truck, one road.

### Temperature visualisation specifics
- ThingsBoard excursion cards: https://thingsboard.io/iot-hub/widgets/cold-chain-excursion-cards/
  Current reading coloured against range, cumulative time out of range, excursion
  count, minimum-duration filter so a door-opening blip does not count. Borrow all
  four: ChillPay's warm-hour rule needs exactly this "brief spike vs sustained
  excursion" distinction, shown visually.
- Cold-chain band example: https://www.jingweizhi.com/en/examples/deckgl/biz/biz-cold-chain.html
  Fixed colour bands by product class (deep blue frozen, cyan, blue-green, amber,
  red above), threshold separate from the colour ramp. Borrow: draw the safe band
  as a shaded zone on the temperature line; the line leaving the band is the
  refund moment. Do not rely on colour alone; label the band (-18°C or the chosen
  setpoint range) in text.
- Chart rule: line + shaded normal band + excursion shading where it leaves the
  band. No gauge-only thermometer; a gauge hides duration, and duration is what
  the money depends on.

## 2. Fintech / Stellar / competition hero patterns

From winner-patterns.md (local) plus hero-structure guides:

- Object hero: Cards402 (https://www.cards402.com/) leads with the card object,
  amount available, time-to-card promise, then four steps and one SDK call.
  ChillPay object = the truck with slices on its side. Amount + time promise in
  first screen: e.g. total escrow and "paid per cold hour".
- One finished job, named person and object: freelancer paid privately (Olio),
  clinic paid in lira (Pacta), invoice that cannot be financed twice (Payper).
  ChillPay: named trader, named driver, one crate, one lane.
- Twist is a consequence: escrow release condition, duplicate-invoice hash.
  ChillPay twist: warm hour auto-refunds that slice. Show the refund, not just
  the unlock; the refund is the innovation.
- Stellar leg load-bearing: anchor/SEP flow, path payment, Soroban policy.
  Visually: currency flip must happen at the border moment in the story
  (NGN in, USDC escrow, local currency out, or the chosen framing), with the
  anchor/quote named. A Stellar logo pill alone reads as decoration.
- Proof pills beside the claim: contract ID, tx hash links, "testnet" label,
  signed-logger note. Only pills that are true and clickable. No fake logos,
  no invented user counts, no testimonial from nobody.
- Playable first screen, no wallet wall: judge can press play / drag the hour
  scrubber / toggle a warm hour and watch a slice refund, before any connect
  button. Wallet connection is for the real flow below the fold.
- Hero anatomy (agency guides, opinion-grade): outcome headline (who + result),
  one-line subhead naming buyer and mechanism, one primary CTA, visual proof,
  trust signal above the fold. Eversend teardown
  (https://www.floow.design/aso-screens/eversend) adds: headline, credibility
  badge, central stage; background colour chapters per feature; localisation
  shown in the UI itself (NGN states, regional names) rather than claimed.
  Borrow the chapter-colour idea for scroll sections (market warm, road neutral,
  freezer cold, border flip, receipt paper-white).
- Avoid: purple-gradient fintech default, abstract 3D blobs, dashboard-wall
  screenshot, phone mockup as the hero object (the truck is the object),
  stats without explorer proof, atmosphere hero with no callable demo.

## 3. Imagery: free/licensable sources

### Licences (summary, not legal advice; re-check before shipping)
- Unsplash: free photos usable commercially, no attribution required (appreciated),
  cannot sell unmodified, cannot compile into a competing service. Licence page:
  unsplash.com/license. API use is stricter: hotlink API URLs, credit photographer
  + Unsplash with links, report downloads. Guidelines:
  https://help.unsplash.com/en/articles/2511245-unsplash-api-guidelines
- Pexels: all photos/videos free for personal and commercial use, attribution not
  required (appreciated), modify freely. Not allowed: sell unaltered copies,
  imply endorsement by people/brands shown, redistribute on stock sites, use as
  trademark/business name, show identifiable people in a bad light.
  https://www.pexels.com/legal-pages/license/
  Help: https://help.pexels.com/hc/en-us/articles/360042295174-What-is-the-license-of-the-photos-and-videos-on-Pexels
- Pixabay: similar free commercial use, no attribution required, under its
  Content License; recognisable trademarks restrict commercial use. Backup source.
- Wikimedia Commons: genuinely local material exists (e.g. Lagos/Badagry fish
  market photos) but licences are per-file, often CC BY-SA: attribution required
  and share-alike applies to adaptations. Usable, but track each file's licence
  and credit line; do not treat Commons as blanket-free.
- All three stock licences cover the photographer's copyright only. Visible
  brands (Thermo King, Carrier, Maersk liveries), number plates, and recognisable
  faces are not cleared. Prefer unbranded white reefer boxes; crop/blur plates;
  never imply the pictured driver/trader endorses ChillPay.

### Hotlink vs download
- For a hackathon static site: download, compress (WebP/AVIF, responsive sizes),
  self-host in the repo. Reasons: page must work offline in a demo room, hotlinks
  break or slow the hero, and GitHub Pages should be self-contained.
- Exception: if images are fetched through the Unsplash API at runtime, its terms
  require hotlinking the API URLs plus attribution and download reporting. Avoid
  the API entirely; manual download under the website licence is simpler.
- Keep a `CREDITS.md` in the repo: file, source URL, photographer, licence,
  download date, even where attribution is optional. Judges read repos; credits
  read as professionalism.

### Specific finds from this pass (Pexels, verified in search results)
- Fish on ice at market, video 9s: https://www.pexels.com/video/close-up-of-fresh-fishes-at-a-market-8351857/
- Tilapia on ice, video 13s: https://www.pexels.com/video/close-up-of-fresh-tilapia-8354399/
- Fresh fish on ice, photo: https://www.pexels.com/photo/a-fresh-fish-on-the-ice-10892487/
- Seafood on ice at stall, photo: https://www.pexels.com/photo/seafood-in-ice-on-stall-11299587/
- Lagos aerial/traffic video (corridor establishing shot):
  https://www.pexels.com/video/aerial-view-of-lekki-ikoyi-bridge-in-lagos-30227324/
  and https://www.pexels.com/video/surulere-lagos-nigeria-27205278/
- No verified free refrigerated-truck hero photo surfaced in this pass. Reefer
  trucks are scarce on free libraries; expect to composite: generic white box
  truck photo + freezer-door/crate treatment + UI overlays, or a cut-out truck
  illustration over a real road/market photo. Do not use a branded reefer photo
  from a manufacturer site; that is not licensed.

### Search terms to run on Unsplash / Pexels / Pixabay
- Truck: "refrigerated truck", "reefer truck", "white box truck", "delivery truck
  highway", "truck loading dock", "cold storage warehouse", "forklift crates"
- Fish/market: "fish market ice", "fresh fish ice crate", "tilapia market",
  "fisherman crates", "seafood market africa", "Lagos market", "fishing harbour dawn"
- Texture/detail: "frost freezer door", "ice crystals close up", "condensation
  cold", "thermometer freezer"
- Road/corridor: "highway aerial africa", "border crossing truck", "Lagos traffic aerial"
- Prefer: side-profile truck (slices map onto the trailer side), negative space
  above/behind for headline, warm market light vs cold blue freezer light for the
  chapter contrast. Reject: smiling stock people at laptops, container ships,
  generic globes, visible brand liveries.

### Video use
- Short muted loops only (market fish close-up as a chapter background), poster
  frame first, compressed WebM + MP4 fallback, pause off-screen, respect
  reduced-motion. Never a 4K autoplay hero; it will stutter on judge hardware
  and Nigerian connections alike.

## 4. Synthesis: the ChillPay hero and scroll story

### First screen (playable, mechanism in one image)
- Left: outcome headline naming trader, driver, and the rule (cold hours pay,
  warm hours refund). One-line subhead with lane and mechanism. One primary CTA
  ("Run the trip" / play), secondary text link to proof (contract/tx).
- Centre/right: real truck photo (side profile), trailer side divided into
  8-12 money slices. Fish crate visible at the rear doors / cutaway. Temperature
  chip + mini line chart with safe band. Route line under the truck with origin,
  border, destination pins and currency labels.
- Interaction: play button or hour scrubber. Each cold hour: slice fills/unlocks
  toward the driver, temperature line advances inside the band, truck marker
  moves. Toggle "warm hour": line leaves the band, that slice flips back to the
  trader. At the border pin, currency label flips with the escrow amount held
  constant in USDC terms (exact framing per product decision).
- Proof pills under the scene: Stellar testnet, contract ID (truncated, linked),
  latest tx, signed logger. All true, all clickable.
- Mobile: scene stacks above headline or headline, scene, CTA in that order;
  scrubber thumb-sized; slices remain legible at 360px (fewer, larger slices on
  small screens if needed). Desktop and mobile equal weight.

### Scroll chapters (one pinned scene max, ~3 screens of scroll)
1. Market: warm photo chapter, crate priced, money locked into slices.
2. Road: route draws, truck moves, logger chips stream (temp/door/GPS).
3. Freezer: cold chapter, door opens, frost/condensation treatment, temperature
   line vs band, excursion explained with the door-blip filter.
4. Border: currency flip, anchor quote shown, escrow unchanged.
5. Receipt: paper-white chapter, hour-by-hour verdict table (Maersk-style),
   tx hashes per release/refund, trader/driver two-door entry.
- Motion rules: scrub only where position is information (truck, line, slices);
  trigger fades elsewhere. Transform/opacity only. Reduced-motion gets the
  static end state with all verdicts visible. Content readable with JS off.
  No scroll-jacking, no pin that traps mobile users.

### Colour and type direction (recommendation, verify visually)
- Cold side: deep blue/teal + ice cyan for freezer, band, unlocked slices.
  Warm side: market amber/orange for trader, warm hour, refund. Refund colour
  must not be pure alarm red everywhere; amber = money returned, red reserved
  for sustained excursion.
- Neutral base: off-white/paper for receipt and proof sections so the cold/warm
  chapters read as chapters (Eversend lesson).
- Type: one strong grotesque for headlines, tabular numerals for money/temperature
  (amounts must not jitter while counting), mono for hashes/contract IDs.
- Motif: the temperature line as a recurring graphic (dividers, progress,
  underlines), per the Transpoco one-motif lesson.

### Avoid list (consolidated)
Stock container ship or globe hero; dashboard wall; phone-mockup hero; purple
gradient; fake logos/stats/testimonials; wallet wall before play; spec tables in
hero; fleet-density UI; multi-mode sprawl; long pinned scroll traps; heavy
autoplay video; branded truck liveries; colour-only verdicts without labels;
Stellar logo as decoration instead of load-bearing currency/escrow moment.

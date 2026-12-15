# ChillPay overnight research — $3,000-client-quality 3D site

Date: 2026-12-15 (WAT). Scope: research only, no main-site code edits.
Product in one line: Lagos → Accra frozen-fish cold-chain escrow on Stellar.
Trader pays naira in, USDC sits in escrow, driver earns cedis per hour the crate
stays cold (signed temperature logger), warm hours auto-refund the trader.
Neither side touches a Stellar account; anchor/logger/border are labelled simulators.

## Verdict up front

Build **one pinned, scroll-scrubbed procedural 3D diorama** (Concept A below),
not a globe, not a model viewer, not scattered 3D cards. The mechanism *is* a
journey with a temperature, so scroll = driving, and the thermometer is the
escrow clock. That is the one image a judge remembers: **the truck only gets
paid while it stays blue.**

Stack: vanilla Three.js (procedural geometry, zero model files) + GSAP
ScrollTrigger (pin + scrub) + Lenis (one shared clock). All three are static-site
friendly. Vendor them locally (see CDN note) — do not depend on a CDN on
judging day.

---

## 1. What the evidence actually shows

### Reference sites / patterns found

| Reference | What it proves for ChillPay | Caveat |
|---|---|---|
| Haulix (Edok Studio template) — scroll-driven isometric world, real 3D articulated truck pulls out of a dock, drives hills; ship/jet/train chapters; GSAP ScrollTrigger + Lenis; progressive load, 60fps claim | Closest structural match: one continuous world, camera flies, vehicle is the narrator. Trailer swing + steering wheels sell "real truck" cheaply | Paid template ($20), fictional brand, Next.js/React — copy the *structure*, not code/assets. https://motion.edokstudio.com/templates/haulix-logistics-scroll-story |
| HOLDRA (Edok Studio) — one pinned scroll follows a single container on a crane pendulum; leader lines annotate security/on-time/tracking; container doors open onto route line | Annotation leader-lines + doors-open reveal = perfect for "open the reefer, see the fish + logger" beat | Photoreal AI photos in three.js — heavier, licensing unclear. https://motion.edokstudio.com/templates/holdra-freight-scroll-story |
| United Carriers (Bearplus) — Awwwards Site of the Day 2026-09-06, 7.28 + Developer Award; Three.js dot-matrix globe, orange freight arcs, mono operational labels, type left / planet bleeding off right edge | Award logistics = one hero object + mono data labels + two brand colours derived from the scene (hot orange terminator → electric blue). ChillPay's version: warm amber (Lagos heat / refund) vs ice blue (cold / paid) | Globe is the crowded centre for logistics; ChillPay's lane is one road, not global freight. https://dokle.design/awards/united-carriers-logistics-site-live-globe |
| Igloo Inc. (abeto) — Awwwards Site of the Year calibre; procedural ice, scroll journey into a frozen world, one material/mood (ice, snow, fog), staged shader/texture loading | "One material, one mood" discipline + staged loading. ChillPay mood: frost, condensation, dawn coast road. Frost that *grows/melts with temperature* is our signature shader | Their ice pipeline (Houdini/VDB) is not replicable overnight; fake it with noise-displaced geometry + frost particle sprites + a melt uniform |
| BaseHire concept (Webstars) — WebGL night road, centre lines rush at camera, scroll speed = driving speed, sections are stops STOP 01/07, progress bar is a dashed centre line with a van on it | Scroll-velocity-reactive road + route-as-progress-indicator. Steal both: dashed Lagos→Accra progress line with truck marker | Concept project, not a shipped client site. https://www.webstars.studio/en/lab |
| Cold Chain Reefer simulation (mysimulator.uk) — Blender reefer + cold-store dock, cartons change colour with core temperature, door openings / refrigeration fault live | Colour-as-temperature on cargo is legible instantly; a "fault/warm hour" beat must visibly change the cargo, not just a number | Simulator aesthetic, not award design. https://www.mysimulator.uk/ai-ml/cold-chain-logistics-simulation/ |
| Three.js supply-chain flow demo — TubeGeometry arcs along Bézier curves, animated shipments via `getPointAt`, utilisation bars amber >80% / red overloaded | Route tube + moving shipment dot + threshold colour language, all cheap primitives | Dataviz look; use technique, not style. https://threejsdemos.com/demos/dataviz/supply-chain |
| B1 Construction (sboyal.com) — 7 scroll chapters, fully procedural 3D truck/materials, no downloaded models, lower-detail phone mode + static no-WebGL fallback | Proof procedural-only + quality tiers + fallback is a credible pro pattern, not a compromise | Portfolio claim, not independently verified |

### Wiring pattern (consistent across sources)

- Three.js draws pixels; GSAP owns numbers/time; ScrollTrigger owns when;
  Lenis smooths the scroll value. GSAP tweens plain JS state / Vector3 /
  shader uniforms; the render loop reads state each frame.
  https://medium.com/@enrichr/three-js-and-gsap-together-how-award-winning-sites-wire-them-up-c208e2d93cb2
- Scene as a pure function of one normalised progress value (0→1) per pinned
  chapter; `scrub: 1` (≈1s catch-up) gives the weighty feel; long strong eases
  (`power3`/`expo`) for one-off moves, `ease: "none"` inside scrubbed timelines.
  https://www.aetumi.app/news/threejs-scroll-animation/
- **One clock**: GSAP ticker drives Lenis + ScrollTrigger update + renderer.
  Two/three independent rAF loops = visible stutter.
  https://lastres.ai/guides/scroll-effects/
- Canvas is a presentation layer over crawlable, usable HTML — never put the
  product copy, prices, or controls only inside WebGL.
- GSAP + all plugins (incl. ScrollTrigger, SplitText) free for commercial use
  since the Webflow acquisition (2025, per multiple sources above). No licence
  blocker. Still vendor a pinned version.

### X search

`site:x.com Three.js GSAP scroll truck 3D website` returned no results via web
search. No X evidence claimed. (Live X browsing was out of scope for this
research pass.)

### Skills available

- `muse.skill_search` for "three.js 3d webgl animation", "gsap scrolltrigger",
  "ui design frontend animation", "3d product site": **no dedicated Three.js /
  GSAP / 3D skill exists in the Muse catalog.** Hits were irrelevant
  (smb_product_shots, hotel/flight booking) except:
  - `ui_taste_gate` (~/workspace/custom-skills/ui_taste_gate/SKILL.md) — the
    governing skill: design contract, variance/motion/density dials, directed
    motion, verify 360/390/430 + desktop, hard finish gate. Apply it.
  - `verify_ui_by_rendering` (custom) — screenshot/pixel verification before
    calling UI fixed. Apply at every iteration.
- External agent skills surfaced by web search (NOT installed, reference only —
  vet provenance/licence before any install; do not `npx skills add` unvetted
  code into the build overnight):
  - Scroll Motion Stack (skillmd.com) — same GSAP+Lenis+Three stack table,
    pin/scrub/stagger patterns, image-sequence trick.
  - threejs-scene (moh4696/open-3d-skills) — procedural scenes from code alone:
    block out in boxes at real dimensions, detail by kind not instance,
    InstancedMesh per part, canvas textures, `onBeforeCompile` shader patches
    (snow on upward faces ≈ frost on the reefer roof). Good *method* reference.
  - ice-frost-skill-vfx (MengTo) — dendritic frost growth baked to a distance
    field; heavy (WebGL2, HalfFloat, 2048 field). Inspiration for the frost
    signature, too heavy to adopt whole.

---

## 2. CDN vs vendoring on GitHub Pages

GitHub Pages is static hosting: CDN `<script>` tags and ES-module import maps
both work. Three.js officially supports no-build CDN use via import map
(`three` → jsDelivr/unpkg `build/three.module.js`, `three/addons/` →
`examples/jsm/`), pinned to an exact version.
https://raw.githubusercontent.com/mrdoob/three.js/r187/manual/pages/installation.html

**Recommendation: vendor locally anyway.**
- Repo already vendors `vendor/stellar-sdk-minimal.min.js` (819K) — same
  pattern, consistent.
- Judge on bad hotel/conference Wi-Fi, or Muhammed demoing on Nigerian mobile
  data: a CDN hiccup = blank hero = dead first impression. Local files are
  served from the same origin that already loaded.
- Pin exact versions; no `latest`. Three.js module build ≈ 600KB+ uncompressed
  (gzip much less); GSAP core + ScrollTrigger ≈ 100KB; Lenis ≈ 15KB. Acceptable
  *if* lazy-loaded after first paint (see perf budget) and the hero HTML/copy
  renders before WebGL boots.
- If CDN is used as a stopgap: jsDelivr, exact version, `preconnect`, and a
  timed fallback that reveals the static hero if the module fails to load.
- No build step required for any of this; keep the current static structure.
  React Three Fiber / Next.js (Haulix/HOLDRA/B1 stacks) would be a rewrite —
  not justified; vanilla Three + GSAP does everything in Concept A.

---

## 3. Ranked techniques (feasibility in a static GitHub Pages site)

Scoring: Impact = judge memory / $3k-client feel. Cost = build + perf risk.

| # | Technique | Impact | Cost/risk | Verdict |
|---|---|---|---|---|
| 1 | Pinned canvas + ScrollTrigger scrubbed camera path (one world, chapters) | ★★★★★ | Med | **Core.** The whole site hangs on this |
| 2 | Procedural reefer truck from boxes/cylinders at real proportions, canvas textures for livery/signage, wheels steer+roll, trailer articulation on bends | ★★★★★ | Med | **Core.** No GLB hunting/licensing; proportions first, detail second |
| 3 | Temperature as colour: cargo/reefer glow/route tube shifts ice-blue → amber; frost particles + condensation sprites scale with cold | ★★★★★ | Low–Med | **Signature.** Mechanism readable with sound off, text unread |
| 4 | Escrow slices as physical objects: 8 hour-blocks/coins above the truck that flip from locked (grey) to driver-cedis (green/gold) per cold hour, one flips back to trader on the warm hour | ★★★★★ | Low | **Core storytelling.** Money movement you can see |
| 5 | Route progress = dashed road line Lagos→Accra with truck marker + mono stop labels (Lagos, border, Accra), synced to scroll | ★★★★ | Low | Do. Cheap, orients every chapter |
| 6 | Lenis smooth scroll on GSAP ticker (one clock) | ★★★★ | Low | Do, with reduced-motion + touch caveats below |
| 7 | Leader-line annotations from 3D parts to HTML labels (logger, escrow, anchor ramp) | ★★★★ | Low–Med | Do for 3 labels max; hide on small screens, replace with caption |
| 8 | Scroll-velocity-reactive details: road dashes, wind/frost streaks, headlight intensity respond to scroll speed | ★★★ | Low | Do sparingly; sells "scrolling is driving" |
| 9 | SplitText / masked line reveals for headlines, mono ticker for live temp/rate | ★★★ | Low | Do. Typography is half the award feel |
| 10 | Instanced roadside: palms, lamps, crates, border posts, market stalls (one InstancedMesh per part, per-instance colour) | ★★★ | Med | Do, capped counts on mobile |
| 11 | Custom shader: frost growth/melt on reefer doors + fish crates via noise + `uCold` uniform | ★★★★ | Med–High | Stretch. Start with opacity/roughness/particle fake; shader only if time remains after chapters work |
| 12 | Post-processing bloom (UnrealBloom) for headlights/cold glow | ★★★ | High (perf) | **Avoid initially.** Fake glow with additive sprites; bloom is the classic mobile frame-killer |
| 13 | Image-sequence scrub (Apple-style, 60–150 WebP frames) | ★★★ | Med | Fallback technique only — great perf, but pre-rendering frames of a procedural scene adds a pipeline; live Three is more impressive if it holds 60fps |
| 14 | Dot-matrix globe with freight arcs (United Carriers) | ★★ for ChillPay | Med | **Skip.** Crowded logistics centre; wrong geography story (one road, not global) |
| 15 | Photoreal AI imagery moved in Three (HOLDRA), Spline scenes, Theatre.js GUI | ★★ | High | **Skip overnight.** Licensing/weight/tooling risk |
| 16 | WebGL text / full-WebGL UI (Igloo) | ★ | High | **Skip.** Kills accessibility, SEO, and the working app journey |

---

## 4. Performance & mobile risks (the part that decides everything)

A scroll effect that drops frames feels worse than no effect. Budget first:

- **Pixel ratio cap is the single biggest lever:**
  `renderer.setPixelRatio(Math.min(devicePixelRatio, 2))` desktop,
  **1.5 on mobile**. DPR 3 = 9× the pixels of DPR 1.
- **One rAF clock** (GSAP ticker → Lenis → ScrollTrigger → render). Never
  render inside a scroll event handler.
- **Render on demand / pause**: IntersectionObserver stops the loop when the
  canvas is off-screen; `visibilitychange` stops it in background tabs.
  The app sections below the story must not pay for the hero's GPU.
- **Draw calls**: target <80. Instance everything repeated (palms, lamps,
  crates, dashes, frost points as one `THREE.Points`). Merge static geometry
  sharing a material. Reuse geometries/materials; dispose on teardown.
- **Shadows**: one directional light, 1024 map (512 mobile), tight frustum —
  or fake contact shadow with a gradient sprite and skip shadow maps entirely.
  Decide by fps test on a mid Android, not the dev machine.
- **No bloom / no heavy post** in v1. Additive sprites for glow.
- **Assets**: zero model files, zero texture downloads (canvas textures only)
  keeps the 3D payload to JS only. Lazy-load Three.js after first paint;
  hero copy + static poster visible immediately; fade canvas in when ready.
  A loader is acceptable only if it is <1s on throttled 4G — otherwise no loader.
- **Lenis on touch**: keep native touch scrolling feel; test on real Android
  Chrome. If scrub feels laggy/rubbery on touch, shorten pin distance on
  mobile rather than fighting it. Pin length: ~300–400% viewport desktop,
  ~250% mobile. Never trap the user: chapters must be skippable by fast scroll.
- **Reduced motion**: `prefers-reduced-motion` → no pin, no Lenis, static
  poster + chapter captions in normal flow. Also honour it for headline reveals.
- **No-WebGL / weak GPU fallback**: detect WebGL fail or sustained low fps
  (frame-time watchdog) → swap canvas for a designed static scene (CSS/SVG
  road + truck illustration or a rendered still) with identical copy. The
  product journey (app.html) must never depend on the showcase canvas.
- **Equal weight desktop/mobile** (standing rule): same chapters, same story;
  mobile gets fewer instances, lower DPR, captions instead of leader lines —
  not a lesser narrative. Verify 360/390/430 + desktop, screenshot each.
- **Heat/battery**: continuous full-screen WebGL on a judge's phone during a
  demo is a real cost; pausing off-screen + DPR cap is the mitigation.

---

## 5. Three concrete direction concepts

### Concept A — "One Road, One Thermometer" ★ RECOMMENDED

**Scene.** A single low-poly coastal diorama at dawn: a procedural white
reefer truck (canvas-texture livery: ChillPay, fish mark, "KEEP FROZEN −18°C")
on a two-lane road that curves through instanced palms, market stalls, lamps
and a border post. Lagos skyline silhouettes behind, Accra lighthouse/skyline
ahead. Above the trailer float 8 escrow hour-blocks. A temperature ribbon
(HTML, mono type) runs along the bottom: `−18.4°C · LOGGER SIGNED · HOUR 3/8`.
Frost particles drift from the reefer unit; the cargo glow through the door
seams is ice-blue. Palette discipline: deep ink-navy world, ice blue = cold =
driver earning, warm amber = heat = refund risk. One accent, two temperatures.

**Motion choreography (pinned, scrubbed, ~350% scroll).**
1. *Load (Lagos).* Camera low at the dock; crate of fish slides in, doors
   close, frost blooms over the seams. Headline: "Frozen fish. Paid by the
   cold hour." Trader's naira → USDC escrow blocks rise and lock above the
   trailer (labelled anchor ramp, honest simulator tag).
2. *Drive.* Camera dollies to a tracking three-quarter view; truck drives the
   curve, trailer articulates, wheels steer. Each "hour" marker passed flips
   one escrow block to the driver side with a cedis tick in the ribbon.
3. *Border.* Truck slows at the border post; leader-line labels: signed
   logger, escrow contract, neither side holds a Stellar account. Stellar is
   load-bearing here: naira in one country, cedis out in another, USDC escrow
   between — say it on screen, beside the proof.
4. *The warm hour.* Sun climbs, colour temperature shifts amber, frost thins,
   ribbon spikes to −9°C. One block flips *back* to the trader: "Warm hour.
   Refunded automatically." This is the demo's money shot — screenshot it for
   the submission.
5. *Arrive (Accra).* Doors open on still-frozen fish, remaining blocks settle
   to the driver in cedis, ribbon settles. Unpin into the real product
   journey / app CTA with the route progress line complete.

**Fallback.** Static poster frame (rendered still of chapter 2) + the five
captions as normal sections; route line becomes a simple SVG. Reduced-motion
and no-WebGL get this automatically. App journey untouched.

**Why it wins:** mechanism in one image, proof beside the claim, emptiest lane
(no cold-chain entry seen in early competition signal), every technique ranked
1–10 above, all procedural, no asset risk.

### Concept B — "Inside the Box" (cutaway crate product hero)

**Scene.** No road. One hero object: a frosted fish crate / reefer box in a
dark studio void, slowly rotating. Camera pushes through the doors into a
cutaway: layered fish, ice, logger puck with a pulsing signed-reading ring,
thermal gradient shader across the cargo (blue core, amber edges creeping in).

**Choreography.** Pinned scrub: orbit → doors open → push inside → logger
signs an hour, escrow ring fills a slice → warm leak creeps from one corner,
that slice drains back → reseal, pull out, crate now stamped "7/8 cold hours
paid · 1 refunded". Route Lagos→Accra appears only as a thin arc under the
crate.

**Fallback.** Image-sequence scrub of the same rotation (60–90 WebP frames) —
this concept suits the Apple trick best; or static cutaway illustration.

**Trade-off.** Most "product site" / premium-studio feel, best frost shader
showcase, but loses the journey, the border, and the cross-border Stellar
story — risks the SpendGuard pit (mechanism without the real-world journey).
Use its cutaway as *one chapter inside Concept A* if time allows, not as the
whole site.

### Concept C — "Coastline Arc" (map-first, safest)

**Scene.** Stylised West Africa coastline as a raised relief / dot-matrix
landmass in ink navy; Lagos and Accra as glowing ports; a TubeGeometry arc
between them with a moving truck dot and pulsing temperature colour; escrow
ring around the arc filling per cold hour. Mono operational labels throughout
(United Carriers language, regionalised).

**Choreography.** Pinned scrub zooms Lagos → follows the arc (camera pans the
coast, border crossing labelled) → warm segment of arc turns amber and a
refund pulse travels back to Lagos → Accra arrival, ring settles. Chapters
below carry the truck/crate imagery as photography or illustration.

**Fallback.** SVG coastline + animated dashed arc (CSS/GSAP only, no WebGL) —
nearly identical story, trivially fast.

**Trade-off.** Fastest to build well, best mobile perf, clearest geography —
but closest to the crowded globe/arc centre, weakest "real truck" wow, and
Muhammed explicitly asked for real trucks and freezer animation. Keep as the
emergency fallback if Concept A misses its fps budget on mid Android.

---

## 6. Build order if Concept A is approved (research recommendation only)

1. Static hero + copy + poster first (site is shippable at every step).
2. Procedural truck + road + camera path, scrubbed, grey-box. Fps test on
   mid Android at 390px before any detail work.
3. Temperature colour system + escrow blocks + ribbon (the mechanism layer).
4. Instanced roadside, skyline silhouettes, frost particles, leader lines.
5. Typography motion (SplitText reveals, mono ticker), route progress line.
6. Fallbacks: reduced motion, no-WebGL poster, fps watchdog, lazy load.
7. Verify per ui_taste_gate: 360/390/430 + desktop screenshots, console clean,
   overflow check, self-critique before showing Muhammed. Live hosted link,
   not screenshots alone.

Open decisions for Muhammed/parent: Concept A vs B-as-chapter scope; pin
length feel; whether the warm-hour beat uses the real demo numbers; vendoring
Three/GSAP/Lenis versions pinned at build time.

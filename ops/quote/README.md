# Website instant quote

Production form at [Instant Quote](https://oc-quote.pages.dev/quote/). Link services directly with `?s=mow,cleanup` (the page then opens straight on those services, with the full list behind "+ Add another service"; add `&src=web-<page>` so the lead is tagged with the page it came from)
and pass campaign tags (`utm_source`, `utm_campaign`, `src`) — they are included in every quote request.

- `offerings.json` — services on the page, size presets, questions, tier blurbs (public). `"book": true` = shown without a
  price and booked as a $45 site assessment (projects and installs). `"firstCut": 1.5` on mowing = the estimator's
  "Long (first cut)" factor for the first visit.
- `build_prices.js` — makes `quote/prices.json` from the decrypted estimating master: selling rates and material selling
  prices for the services PRICED online only. Booked services publish no rates. No costs, markups, logistics, travel.
- `verify.js` — proves the public file prices every priced offering × tier × preset × factor (and first cut) exactly like
  the estimator, and that no booked-service rate, travel table or logistics item is published.
- `parity.js` — runs the estimator's own logistics code (from app.js) on every priced service: price must match to the cent
  and the estimator must add no delivery, fuel, dump fee or dump run (so the website leaves nothing out).
- `refresh.sh` — run after the estimating master changes: `OC_PASS=… bash ops/quote/refresh.sh` (builds, verifies, parity),
  then commit `quote/prices.json`.

Online pricing rules (Dec 2026, set in offerings.json "online"). Goal: stack recurring work locally (route density),
sell projects Nanaimo to Qualicum Beach through site visits.
- Instant prices only in V9P (Parksville, Nanoose Bay, Fairwinds): maintenance at list price (labour; fertilizing includes the product) + 5% GST, no
  travel/fuel/delivery/dump. One-time work: $149.99 job minimum (= estimator total for a Parksville job; parity.js).
- Season plans first (mowing, garden care, irrigation plan): season agreement mid-March to end of October, billed per
  visit, no minimum. Mowing weekly (first cut 1.5x once) or every 2 weeks at 1.3x every visit (owner confirmed Dec 16, 2026). Per-visit prices only (company policy: no season totals). "Full season package" adds mowing + garden care at the same prices, plus a spring and fall cleanup priced at a site visit.
- Outside V9P: maintenance shows no price — "quick check first" (photos or a stop-by, no charge).
- Projects and installs: never priced online. Site visit FREE in V9P, $45 credited elsewhere in V9K/V9R/V9S/V9T/V9V
  (Qualicum Beach to Nanaimo). Other postal codes: "outside our area" enquiry, lead still captured.
- Spring banner until 2027-03-15 ("online.spring").
The page asks for postal code first (decides instant price vs quick check) and email. If a visitor gives an email and leaves
without sending, the page saves an unfinished quote (`leads/partial/`) for one follow-up; marketing only if they ticked the box.

## Cloudflare (live at https://oc-quote.pages.dev/quote/ — quote.outsideconcepts.ca is added to the Pages project and covered by the Turnstile widget; it goes live when the web designer adds CNAME quote -> oc-quote.pages.dev)

Cloudflare Pages project connected to this repo (no build command, no output directory) serves the whole repo; `functions/` adds:
- `POST /api/quote` (`functions/api/quote.js`) — files each request in the PRIVATE repo rekkjackson/oc-leads as `leads/quotes/<YYYY-MM>/<ref>.json`,
  and unfinished quotes with an email as `leads/partial/<YYYY-MM>/<ref>.json` (same ref if they later send it).
  Secret `GITHUB_TOKEN`: fine-grained, Contents read/write on oc-leads ONLY (keeps the public-facing function away from payroll data).
  Guards: same-site Origin, JSON only, 32 KB max, honeypot, 4 s minimum, 8 sends and 6 unfinished-quote saves per 10 min per visitor, no IP stored.
  Price check: the function recomputes every priced line from `quote/prices.json` with the page's own engine and files ITS figures
  (`lines[].price`, `parts`, `totals` incl. GST). `priceCheck` is `ok`, `MISMATCH: …` (subject gets `[CHECK PRICE]`, text says do not
  confirm yet) or `unverified: …`. A lead is never dropped over it. The same reference sent twice is filed once.
  Test before deploying a change to the function or the price logic:
  `npx esbuild functions/api/quote.js --bundle --format=esm --outfile=/tmp/filer.mjs && node ops/quote/test_filer.mjs /tmp/filer.mjs`
- `_headers` — strict Content-Security-Policy and other headers for /quote/* and /api/*.
- `functions/_middleware.js` — on `quote.*` the site root redirects to `/quote/`, and only the instant quote's own files are served
  (`/quote/`, `/api/`, `/engine.js`, `/icons/`, `/fonts/`). The estimator, crew apps, price data and ops scripts answer 404 there.

### Submission and payment checks (Dec 25, 2026)

The Homes and Strata forms keep the customer on the page if the receipt is missing or the reference differs.
Retry with the same reference. A full visit window prompts another selection. The customer can always call or
choose the office email link. A failed send never opens a draft or passes contact information to an email app.
Use the Cloudflare form for intake. Static GitHub Pages cannot file leads.

- A quote, photo review or free assessment needs no card. The drainage assessment by itself is free.
- For paid residential work, including a service combined with a free visit, the server adds `paymentPolicy`
  to the office record. This describes a requirement, never a verified card or customer consent.
- Fully priced V9P mowing, core aeration, fertilization, irrigation plans, startup, tune-up and winterization
  use secure hosted setup for a service request. Pricing enquiries stay card-free. Offline, unavailable,
  uncertain or declined setup can never create a paid booking. A visit window covers an assessment only.
- For instant-priced work, the server writes `paidWorkHold`. A status of `card_required` blocks the paid
  handoff. A successful provider sync and fresh Homeworks read can move this to `estimate_review_only`.
  This allows office review only. Both states keep `dispatchAllowed` false. Treat a missing or conflicting
  value as a hold. The website cannot override a manual calendar action in Homeworks.
- The customer accepts paid work in Homeworks. Check for the accepted estimate and a current card on the matching
  customer before sending a crew for paid work, including where an employee recorded approval manually.
  A quote receipt or a request for a code proves neither. Hold for office review if either is missing.
- Keep the free commercial site walk separate from the written proposal and approved payment terms.
- Run `python ops/test/quote_retry_ui.py` with Playwright for the offline failure and retry checks.

Mixed V9P requests have one reference. The review lists priced services, separate free assessments
and photo reviews. The server checks the ordered priced IDs, service kinds, consent, answered scope,
visit request, price list, adjustments and GST. The saved serviceSplit and original visit are bound
to the same review snapshot. Keep covered irrigation visits unpriced and separate reviews out of
the estimate. The secure return can report an assessment request even if setup is pending.
No charge, booking, dispatch or acceptance is made by this path.

Lead Intake v5.11 routes verified paid lines to one draft and uses the linked customer and property
for separate internal assessment tasks. A pending checkout with a known pair can only receive
matching review tasks. Unknown, locked, suppressed or conflicting states require the existing holds.
An unstarted reservation must clear before any office customer creation. Payment verification
and estimate acceptance remain mandatory before paid work. Never annualize per-visit pricing.
Show the actual price of a yearly plan, with no extrapolation from separate orders.

When a visitor returns, a fully priced local pricing-only enquiry or an expired, untouched email
reservation can explain an earlier match. The new order still needs its own consent, verified email,
matching identity and property, server pricing, and a fresh Homeworks check under the shared lock.
An earlier collision by itself cannot clear the check. General enquiries, photo reviews, assessment
requests, changed identities, suppressed records and uncertain writes still require review.
Use the production Pages link in a top-level window so the original tab can verify the Stripe return.

The hourly lead intake reads `leads/quotes/` and alerts office@, and lists unfinished quotes (`leads/partial/`) for follow-up.

Photos: tiles with "Our work" use real Outside Concepts job photos (quote/img/, optimized from icons/examples/; decorative
rock uses a Homeworks crew photo). Product/catalogue shots are not used as "our work". Add new real photos to quote/img/
(about 760 px wide, JPEG quality 70) and set "img", "imgPos", "realPhoto": true in offerings.json.
Bot check: Cloudflare Turnstile, on when online.turnstileSiteKey (offerings.json) is set AND the Pages secret
TURNSTILE_SECRET exists. Set the site key first, deploy, then add the secret.
Analytics: Cloudflare Web Analytics (cookieless), enabled in the Pages project; allowed by the CSP in _headers.

What the price includes: `"includes"` on an offering (offerings.json) is shown beside the price, in the quote summary and in the
office copy. Dec 2026: seasonal cleanup and leaf & debris cleanup include hauling away the green waste (owner confirmed).
Proof strip: `online.proof` = Google rating and review count (with the date checked, `asOf`; update by hand when it moves),
plus short facts the owner has confirmed ("Insured", "In business since 2020"). Review text is not copied onto the page.
No season agreement on the page (owner decision, Dec 2026: keep it frictionless; season terms go on the official estimate if needed).

Follow-up and drop-off (Dec 2026):
- Unfinished quotes (`leads/partial`) now carry the same server-checked `lines`, `totals` and `priceCheck` as sent quotes, with service
  names taken from the price list (nothing a visitor typed can appear in a service name).
- `resume` on both record kinds is a link back to the same choices (`/quote/?r=…&f=…&src=followup`): service, level, size, frequency,
  visits, first cut and the site answers. Nothing personal. The page remembers the postal code on the device, so the link opens
  straight to prices on the same phone and asks only for the postal code on another one.
- Anonymous visit steps go to `leads/visits/<YYYY-MM>/<id>.json` (postal -> service -> form -> sent; area, services, device size,
  campaign tags; no name, email, address or postal code). Report: `node ops/quote/funnel.js <oc-leads checkout> [days]`.
- Local visitors see projects folded into one row under the priced services; elsewhere the row starts open.
- Wording: "billed per visit. Change or cancel any time with 14 days' notice." and "No payment now" under the send button (owner approved).

Site-visit windows (Dec 2026): `online.visits` in offerings.json = estimating days (0 = Sunday … 6 = Saturday; now Wednesday and
Saturday), the windows in a day (from Dec 15: morning 10 am–12 pm, early afternoon 1–3 pm, late afternoon 4–6 pm April to September only,
set by the window's `months`; each long enough for one visit plus travel), `perWindow` spots (1), `daysAhead` (21), `cutoffHour`
(3 pm Pacific the day before closes tomorrow's windows) and `closed` dates (add a date here to block a day off). A project quote
offers the windows with spots left; picking one is optional. The filer holds the spot in `leads/slots.json` in the leads repo
(references only) and the quote record carries `visit { date, part, label, held }`. A full window answers 409 and the page offers
the others. No payment on the page: the $45 assessment outside V9P is paid at the visit and credited (owner left this to us).
The lead intake puts a to-do on the calendar on the day of the visit; the owner sets the exact arrival time.

## Strata, commercial and property managers (Dec 17, 2026)
Page: `/quote/commercial` (`quote/commercial.html`, `commercial.js`, `commercial.css`), linked from the first screen of the instant
quote ("Strata, commercial or property manager? Request a site walk"). No prices: they describe the property and what they need,
and the office books a site walk and sends a written proposal. Asks: name, role, strata/business name, management company,
phone or email, address, postal code, units, type of property, size of the grounds, number of properties, what they need
(grounds maintenance, cleanups, pruning, irrigation, projects), timing, proposal
due date, who approves, and whether they need a certificate of insurance and WorkSafeBC clearance.
- Sent as kind `"commercial"` to `/api/quote`, filed as `leads/commercial/<YYYY-MM>/<ref>.json` (same OCQ- reference format,
  same guards, Turnstile and text-back; the text says we'll call within one business day to set up a site walk).
- Every choice must be one of the page's options (`COMMERCIAL` in functions/api/quote.js = `OPTS` in commercial.js; the
  filer tests check they match). `property.area` is `local` (V9P), `service area` (projectFSA) or `outside service area`.
- `text` is a plain summary for the office. The hourly lead intake must read `leads/commercial/` for these to reach
  Homeworks (customer, property and a to-do to book the site walk).

## Three ways a service is quoted (Dec 6, 2026)
- **Instant price (V9P only):** mowing, irrigation plan, startup/tune-up/winterize, aeration, fertilization. (Garden care moved to a
  range and a site visit on Dec 15, 2026; see below.)
- **Priced from photos** (`"photo": true`): hedge and shrub trimming, mulch, soil, decorative rock, gravel, paver cleaning and joint sand, small edging. Also every maintenance service outside V9P. The customer is asked to text 3–4 photos to (778) 909-1136 with their reference; the line files as `quickCheck`.
- **Site visit** (`"book": true`, no `photo`): garden care visits, seasonal cleanup and leaf & debris cleanup (Dec 15, 2026: yards vary too much to price a cleanup from a size
  guess and a light/normal/heavy answer), patio, walkway, retaining wall, new lawn, lawn renovation, new and raised beds. Free while
  `online.assessFree` is on, otherwise free in V9P and $45 credited elsewhere. A cleanup keeps its "once / spring and fall" choice; the
  filed `siteVisit` line carries `times: 2` for spring and fall. Their rates are no longer in `quote/prices.json` (booked services publish none).
- Not offered online (current clients or by phone only): gutter cleaning, pond cleanout, pressure washing, Christmas lights.
- The page opens with six problem tiles (`online.needs`); "Browse all services" keeps the full menu.
- Photos: only real job photos are marked `realPhoto` ("Our work"). Generated marketing banners are not used on the page.

## Size picker (Dec 15, 2026)
Sizes are chosen from picture cards instead of square-foot buttons: each card shows a top-down sketch of a property with the measured part
highlighted, a plain-language line ("Typical house lot", "Front and back yard", "Dining for six") and the figure in small print
("about 5,000 sq ft"). "Know the exact size? Enter it" opens the number box; a typed figure that matches no card clears the cards.
- `sizes.<size>.look` in offerings.json: one `{ "t": plain-language line, "img": picture }` per preset, in preset order. A size without
  `look` (zones, shrubs, beds, trees: easy to count) keeps the number buttons.
- Pictures: `quote/img/sizes/<size>-<choice>.webp`, 720 x 648 with a clear background, all from one 3D artwork set (same house, lot and camera; gold marks the part being measured). Optional per picture: `"q": false` hides the "About N" line (counted things). `sizes.zones.guide` is the controller picture shown above the zone buttons.
  To use a real photo (for example a drone shot of one of our jobs), save it about 480 x 360 in quote/img/ and point that preset's `img` at it;
  keep the whole row in the same style. Run `ops/quote/refresh.sh` afterwards so prices.json carries the change.


## Step-by-step page, typical ranges and project figures (Phase 1, Dec 15, 2026)
The page is a short flow, one screen per step (plan: the "Quote form overhaul plan" doc):
1 what do you need (six problem tiles, then the services) → 2 postal code → 3 details, one service per screen (size pictures,
how often, first cut, once or spring and fall; projects skip it) → 4 your price → 5 book (visit window, season start, photos) →
6 name, mobile, email (optional), address → done (reference, add the visit to a calendar). Each screen is a history entry, so the
phone's Back button steps back; choices and the current screen are kept in the tab (`ocq-draft-2`), and the postal code on the
device, so a returning visitor skips step 2. `?s=` links open on step 3; follow-up links (`?r=`) open on step 4.
- **Ranges** (`"range": true`): garden care, cleanups, leaf cleanup and the photo-priced services show "typical $X to $Y". They are
  worked out when prices.json is built (`ops/quote/ranges.js`, from the full master): per size picture, low = lowest level for a normal
  yard, high = the next level (or, with one level, an overgrown yard); never below the job minimum for one-time work; rounded out.
  Only the rounded figures are published (`ranges` in prices.json); `verify.js` recomputes them from the master. A customer who taps
  "Not sure" sees the typical size's range and the office line says "size to measure at the visit".
- **Project figures** (`"startsAt"` in offerings.json): "Most start around $X" for patio ($4,000), retaining wall ($3,500), lawn
  renovation ($800), new lawn ($3,000) and new garden bed ($1,000), from past Homeworks estimates (Feb 2023 to Sep 2026, before tax).
  Walkway has too few past jobs and shows "priced at your free site visit". Edit the figures in offerings.json, then refresh.
- The filer files what the customer saw (`range`, `startsAt` on the line) as the price list's own figures and flags a page that
  showed something else. Visit steps carry `flow: 2` and the stages service, postal, details, price, book, form, sent; `funnel.js`
  counts each flow on its own steps.
- Not yet (Phase 3): address suggestions, satellite view. Photos come by text instead of an upload (below). Outside V9P, maintenance
  is still "priced from photos" with no number (a range there needs a decision on travel).

## Pictures that explain (Dec 15, 2026)
All in offerings.json (copy the same change into quote/prices.json until the next rebuild). Drawn in app.js, no extra requests except the job photos.
- `offerings[].incl`: "What's included" as icon lines, `"icon|short line"`; a list, or one list per level (F/S/P) for services with levels.
  Icons: mow edge blow haul weed leaf prune flower water check clock rake dig stone soil tree camera plus note flag feed aerate saw bed lawn.
  The full scope stays behind "Full details". Keep each line true to the scope text.
- `online.ba`: our own before-and-after jobs, `{ id, t, ids (services), needs (first-screen groups) }`. Photos are
  `quote/img/ba/<id>-before.webp` and `-after.webp` (600 x 400). The current nine are cropped from the website gallery's
  before/after pictures (the labels and CompanyCam line cropped off). Shown on a need's list (two), a service screen (one),
  and the estimate for projects (no details screen).
- `online.season.timeline`: the season bars (`seg` in months, 3 = March 1, 11 = November 1; `tierSeg` per level). Shown on the
  season-plan list and on the estimate when a plan or two seasonal services are chosen. Timing is "typical", confirmed with the customer.
- `online.photos.guide` and `online.photos.tips` (by size key): what to photograph, on the timing screen and the done screen.
- The yard questions (slope, access, condition, ground) have small drawings in app.js (`FPIC`); the visit picker is a calendar
  of the visit days; the done screen lists what happens next.

## Job photos (Dec 15, 2026)

The service, problem-card and banner photos are in `quote/img/work/`. Each one was picked from the full-size originals on outsideconcepts.ca, then checked for tilt, cropped to 4:3 around the work and lightly toned (contrast with colour kept, a little colour and sharpening). They are WebP files, 800 px wide or less.

- `imgPos` on each service and problem card is the photo's focus point. The 2:1 banner and the tall problem card use it, so heads and the work stay in frame.
- Before-and-afters in `quote/img/ba/` are 720x540 pairs cut from our own side-by-side photos, without logos or captions.
- "Our work" goes only on genuine job photos. The aeration close-up (lawn renovation) and the raised beds have no badge.
- The older JPEGs in `quote/img/` are still used by the lookbook, so they stay.

## Automatic text from the Quo number (Phase 2, Dec 15, 2026)
Right after a request is filed, the filer sends the customer one text from the office line, (778) 909-1136, through the Quo API.
Customers reply in that Quo thread, photos included, so photos land where the office already works; there is no upload in the
form and nothing is stored in Cloudflare. Wording, by kind of request (`textBackMessage` in functions/api/quote.js):
- photo-priced work: "Hi Sam, it's Outside Concepts Landscaping. Thanks for your request (OCQ-…). To price your hedge trimming,
  reply here with 3–4 photos of the work area. We'll text your price within one business day."
- site visit with a time picked: "… Thanks for booking a site visit for Wed, Dec 16, morning (10 am–12 pm). We'll text to
  confirm your arrival time. Photos of the area help us prepare: just reply here."
- instant prices: "… Thanks for your quote request (OCQ-…). We'll be in touch within one business day to confirm and book.
  Questions? Reply here anytime."

Texts go out at any hour. Nothing is sent until the key is added:
1. Quo (web app) → Settings → API → Generate API key (workspace owner or admin). Copy it.
2. Cloudflare → Workers & Pages → oc-quote → Settings → Variables and Secrets → Add → type Secret, name `QUO_API_KEY`, paste the
   key, Save (Production). Then Deployments → latest → Retry deployment so the function picks it up.
3. Check https://oc-quote.pages.dev/api/quote shows `"textBack": true`, then send a test quote with your own mobile.
Optional variables: `QUO_FROM` (the sending number, default +17789091136) and `QUO_API_URL` (default
https://api.openphone.com/v1/messages; Quo also documents api.quo.com, use that if the default ever stops answering).

Rules: one text per request (a resend of the same reference is not texted again), North American numbers only, never when the
hidden field is filled or the bot check failed, and at most 30 texts an hour from the whole site. A failed text never affects
the request: it is filed as usual, and the confirmation page then shows the old "text photos to (778) 909-1136" note. When the
text went out, the page says "We've just texted you from (778) 909-1136" and asks for photos in reply to that text. Quo may bill
API texts per message (check the plan); replies and photos show in the Quo inbox like any other conversation.

## Estimating questions, plan overlaps and suggestions (audit round, Dec 16, 2026)
From the professional audit of the live form. All in offerings.json (mirrored into quote/prices.json, as the build does);
the logic shared by the page and the filer is in quote/quote.js (`covered`, `asksOf`, `answers`, `effect`, `unanswered`).
- **No paying twice.** `online.covers`: a yearly irrigation plan includes its visits by level (Foundation: start-up and
  winterizing; Signature and Premier: plus the tune-up). Picking the plan takes those visits off with a note, their tiles
  read "Included in your plan", and the filer flags (and does not total) a plan sent with its own visits. A Foundation
  plan plus a tune-up is still allowed. The plan is never dearer than its visits booked one at a time (each of those is
  its own one-time job, with the $149.99 job minimum), so the page suggests the plan instead.
- **Partial overlaps** (`online.overlap`): cleanup + leaf cleanup, cleanup + edging, garden care + shrubs, cleanup + mulch,
  lawn renovation + aeration show a "Good to know" note on the estimate with a one-tap Remove. The customer decides.
- **Service questions** (`online.asks`, listed per service in `"ask"`; answers are shared, so a question answered once is
  answered everywhere). `req: true` must be answered before Next. Effects on an answer: `check` = priced from photos,
  `visit` = priced at a site visit (no range shown), `mult` = size multiplier for the typical range, `heavy` = "yours is
  likely higher" beside the range, `depth` = inches of new material, `note` = advice shown under the question.
  - Mowing: what the lawn looks like (lots of obstacles → photos) and whether equipment fits (tight → photos).
  - Aeration: equipment fits (tight → photos), what to improve (thin, moss, colour, compaction, weeds, drainage; advice each).
  - Fertilizing: what to improve. Garden care: how the gardens are now (overgrown → likely higher, cleanup first), how often.
  - Cleanup: gardens now, how much leaf and debris. Leaf cleanup: how much debris.
  - Hedge: height (over 8 ft → visit), sides (both → twice the length for the range), top, kind of trim (hard cut → visit).
    The size is now the length along one side.
  - Shrubs (renamed "Shrub pruning & shaping"): size (taller than a person → likely higher), work (big reduction → visit).
  - Tree pruning: fruit or ornamental, height. Mulch: what's on the beds (fabric or rock → visit) sets the depth and shows
    the cubic yards (sq ft × in ÷ 324); colour and texture preference. Soil: what it's for (grade change → visit).
  - The filer keeps only real choices of that service's questions, works out the effect itself, flags an instant price whose
    answers need photos or a visit, and files no range for a visit the answers required.
- **Slope and access** (the yard screen) now asks only what changes a price here. The estimator's access factor does not
  apply to mowing, aeration or fertilizing tasks (master `factor_tasks`), so "tight access" changed nothing on those; it is
  replaced by the equipment question above. If tight access should cost more on maintenance, add those tasks to the
  access factor in the master and rebuild.
- **Ranges for big counts:** counted and linear work past the largest picture (7 trees, a 200 ft hedge both sides) scales the
  largest picture's range by size, rounded out to $10. "3 or more" trees opens the count box. Area work is unchanged.
- **Same size reused:** a service measured like one already sized (aeration after mowing, winterizing after start-up, mulch
  after garden care) uses that size with a "Different area" link.
- **Level preference** (`"pref": true`: cleanup, garden care, mulch, edging): optional Foundation/Signature/Premier cards with
  no price on site-visit and photo work, filed as `pref` ("leaning toward"). Edging's lead now names all three finishes.
- **Estimate screen:** mixed orders are grouped (price now / confirmed at your site visit / priced from your photos); the bar
  says which service the per-visit figure is for. "While we're there" (`online.recommend`): at most two related services, one tap.
- **Projects:** optional budget and planning-stage questions on the timing screen (`online.projectQs`), filed as
  `contact.budget` and `contact.planning` (listed answers only).
- No automatic advance after a size picture; the customer reads the price and taps Next. Hero: "Free estimate · see prices as
  you go". Postal-code line now says contact details are only sent on Send (or when they ask for the quote by email).
- Follow-up links carry the answers too (`&a=id.value~id.value_value`), and a reopened quote with a question still
  unanswered opens on that service, never on a price.
- Irrigation plan wording uses the customer's zone count. Zones have "Not sure": priced for 6 and counted at the first visit.
- Level preference (cleanup, garden care, mulch, edging): each card shows its own figure. Foundation = the low end of the
  typical range, Signature = the high end, Premier = "from" the high end. The price row and the bar follow the level picked;
  with none picked they show the whole range. Still confirmed at the visit, and the office text says what was shown.

Owner decisions (Dec 16, 2026):
- Every two weeks stays 1.3x weekly.
- Minimums: the website keeps the estimator's one $149.99 job minimum on one-time work, so online prices always match the
  estimator (parity.js). A service minimum (e.g. aeration) belongs in the estimating master, then `refresh.sh`; the website
  follows automatically.
- Tight access and busy lawns should carry a price factor: to do in the master (add the mowing, aeration and fertilizing
  task codes to the access factor's tasks, and a lawn-complexity factor if wanted), then `refresh.sh`. Until then the
  page sends those answers to a photo quote, so they are never under-priced.
- Photos keep coming by text to the Quo line; no upload on the page.

## Reassessment round (second audit, Dec 16, 2026)
- **Your property** (estimate screen, `propertyCard` in app.js): the sizes, the yard answers and the service answers the
  estimate is built on (questions with a `short` label in `online.asks`), and what each yard answer did to an instant price,
  per service ("Your price includes extra time for the steep slope: +$31.60 a visit on lawn mowing and +$80.00 on core
  aeration"). The figure is the engine's own price with that answer against the plain case (factor 1), so it always adds
  up. Each affected price line also says "includes steep slope".
- **Stages:** the same six stages by name under the progress bar (Services, Location, Details, Estimate, Timing, Contact);
  a stage skipped for this quote shows as done. The "1 of 2" beside a service counts services only: the yard screen
  comes and goes with the answers, so it is never counted. Next on a details screen names the screen it opens.
- **Follow-up questions:** an ask with `"if": [question, value]` is shown, and its answer kept (page and filer, via
  `OCQ.askOn` in quote.js), only while that answer is picked. Aeration and fertilizing: moss → hours of sun
  (`mosssun`), puddles → how long water stays (`wetlong`), thin grass → spots or all over (`thinwhere`). Advice only,
  no price effect. Moss advice now leads with the cause and says lime only where a soil test supports it.
- **Equipment access** is three answers: narrow gate (`tight`, the old value, so old follow-up links still work),
  steps (`stairs`), long carry (`carry`). All three still go to a photo quote until the master has an access price
  for mowing, aeration and fertilizing (owner decision above).
- **Plan against single visits** (`"compare"` on irrcare, visits per level): under the levels. Corrected in the third
  audit below: each separate visit carries the job minimum.
- Not done here, by earlier owner decision: service minimums (in the estimating master, then `refresh.sh`), photo upload
  (photos come by text), a "Recommended" level badge (needs the owner's pick).

## Minimums (Dec 16, 2026, master v7.21)
Set in the estimating master, so the field estimator and the website charge the same (verify.js, parity.js, reference jobs re-recorded).
- Seasonal cleanup: Foundation $250 (was $160), Signature $325 (was $240; kept above Foundation so the levels still differ),
  Premier $400 (unchanged). Leaf & debris cleanup $250 (was $160). Online these move the smallest size's typical range to
  $250–$330 and $250–$380.
- Core aeration: $150 with any other work, **$250 when it is the only service** (new `min_alone` on a master service).
  The engine's `jobFloor` (engine.js) makes the job minimum the service's `min_alone` when every priced item in the job is
  that service; `jobTotals` returns it as `floor` / `floorSvc`, and the estimator shows the top-up as "Minimum for … on its
  own". The website does the same in `OCQ.floorOf` (quote.js): any other service in the request, priced, photo or site
  visit, brings it back to the usual $149.99 job minimum. Changed in the third audit below: only priced work counts.
  The page says so where it applies, and the tile reads "from $150 with other work".
- Unchanged: the $149.99 job minimum on other one-time work, fertilizing ($45, so the job minimum applies on its own),
  storm debris cleanup ($160, not offered online).

## Third audit (Dec 17, 2026)
- **One price everywhere.** The contact screen's "You're sending" card now carries the same totals table as the estimate,
  minimum top-up and GST included (aeration alone: $262.50, not "$150 + GST"). Removing a service there, or on the
  estimate, says "Your price is now $X (was $Y)" beside Undo (`priceNow` in app.js).
- **Only paid work lifts a standalone minimum.** `OCQ.floorOf` counts priced lines only: a free site visit (walkway) or a
  photo estimate (hedge) in the same request doesn't bring aeration back to $150, because that work may never be booked.
  The page says so, and when a site-visit or photo line is in the request the office copy gets a NOTE to take the
  minimum off if that work is booked for the same visit. Filer tests cover aeration + walkway, + hedge, + fertilizing.
- **Plan savings counted properly.** In the plan comparison each separate visit is `max(list price, $149.99)`, since
  each is its own one-time job: 6 zones, Signature $410.00 against $459.98 → "The plan saves you $49.98 a year";
  12 zones → "The plan is the same price". "Saves" only appears when the plan really costs less.
- **Findings lead the suggestions.** `online.recommendIf` (`{ id, if: [question, value], t }`) puts work the answers
  point to ahead of the usual pairings: standing water for a day or more (`wetlong`) suggests a **Lawn drainage
  assessment** (new `drainage` offering, a free site visit, master service 474812, no published rates).
- The property card says "Lawn area" on aeration-only requests (the yard's own label, not "lawn we mow"). The season
  chart caption follows the irrigation level ("start-up, two summer tune-ups and winterizing" for Premier; `tierD`).
- Not done, by owner decision: photo upload (photos come by text to the Quo number). Mobile layout is covered by the
  390 px browser tests; Homeworks filing is covered by the filer tests, not by sending live leads.

## Photo and customer review (Dec 17, 2026)
- **Photos available today:** Walkway now shows the brick walkway (`walkway.webp`, was the gravel path that Gravel refresh
  uses); Retaining wall shows the curved block wall (`wall.webp`, was the steps). The reviewer's shot list for new photos
  (lawn renovation, drainage, irrigation, new sod, soil top-up, "Something new", the banner) needs new pictures from jobs.
- **One price at a time:** a service under its own visit minimum (aeration alone) leads with that figure on the service
  card and the estimate line, matching the total (wording updated in the review after this one).
- **Follow-up by choice:** an unfinished quote is saved only when the visitor asks: "Email it" on the estimate (a copy;
  plus one reminder only if "Also send me one reminder if I don't book" is ticked), or on the contact page the unticked
  "If I leave before sending, email me my estimate and one reminder". Typing an email and leaving saves nothing. The
  filer refuses (`stored: false`) a partial with neither `wantsCopy` nor `reminder`, so an old cached page can't save
  silently either. Records carry `reminder: true|false`: **the hourly lead intake should send a reminder only when
  `reminder` is true**, and only the copy otherwise.
- **Strata page:** the form opens with name, strata or business name, property postal code and address, phone or
  email, and what they need; role, management company, units, type, grounds, number of properties, timing, proposal
  date, who approves, insurance papers and notes are under "Add property details (optional)". The landing page's strata
  link is now a card above the reviews.
- The lawn size help no longer says "the grass we mow" (it is shared with aeration, fertilizing and renovation).

## Visit minimum and selector (fourth review, Dec 17, 2026)
- **Adding work never lowers the price.** The reviewer found aeration + fertilizing on a small lawn cost less than aeration
  alone ($224.70 against $262.50), because any second paid service dropped the $250 standalone minimum. The rule is now a
  **visit minimum**: one-time work that includes a service with `min_alone` (core aeration) comes to at least that figure
  (the highest one if several), whatever else is on the visit; **recurring work waives it** (mowing in the estimator,
  `M.recurring`; on the website any per-visit or yearly line: mowing, garden care, the irrigation plan). Same rule in
  `jobFloor` (engine.js) and `OCQ.floorOf` (quote.js); parity and the reference jobs are unchanged (none moved).
  Aeration + fertilizing: $262.50 at 1,000 and 2,500 sq ft (the minimum covers both), $357.00 at 5,000. With mowing,
  aeration is its list price. A filer test sweeps aeration with every instantly priced one-time offering, level and size
  and fails if any combination costs less than either part alone (the old rule fails it).
- Wording follows: "$250.00 a visit, plus GST · $150.00 with mowing or garden care" on the card when aeration is the only
  one-time work; "Minimum charge (a visit with core aeration: $250.00)" in the totals; tile "$250 a visit · from $150 with
  mowing". Estimator: "Minimum for a visit with core aeration"; the Homeworks line says it is waived with regular mowing.
- **Homes / Strata & commercial selector** above the banner on both pages (`nav.aud`), shown on the residential page's
  first screen only.
- Privacy footer no longer mentions an automatic follow-up; strata page says "We'll contact you" (email-only requests
  are allowed).

## Photo set (Dec 17, 2026)
- **Banner** (`img/hero.jpg`, `img/intro.avif`, `img/intro-sm.avif`): the company's own Qualicum Beach job
  (20240807_151258.jpg), recropped. Landing bytes stay inside the budget (mobile 112 KB, desktop 133 KB).
- **Licensed stock, no "Our work" badge** (`realPhoto: false`, `imgPos: center`):
  lawn renovation `img/work/lawn-renovation.webp` (Sam Davis, Unsplash); lawn drainage `img/work/lawn-drainage.webp`
  (Samuel James, Unsplash); new sod `img/work/new-sod.webp` (Anna Shvets, Pexels); sprinklers
  `img/work/sprinklers.webp` / `sprinklers-card.avif` (Daria, Pexels), used by the irrigation category, startup and
  winterize. Credits are in the page footer. Licences come from the supplier's notes; check them before reuse elsewhere.
- New lawn and sprinklers had been genuine job photos; they are stock now, so their badge is off. Swap in real job
  photos (same file names, `realPhoto: true`) when they exist. `newlawn.webp` and `aeration-plug.jpg` stay in the repo
  but no offering uses them.

## Fifth review (Dec 17, 2026)
- **"Email it" only confirms a real save.** It used to show its ✓ as soon as it was clicked, even when the request failed.
  Now the button reads "Sending…" until the filer answers, and the ✓ appears only on `{ok: true}` with the quote stored.
  A server error, a refusal (429), a network failure, a timeout (15 s) or `stored: false` leaves the box open with
  "We couldn't save that just now…" and the phone number, and the visitor can try again. UI tests cover each case.
- **Drainage assessment is a plain site visit.** Offerings with `projectQs: false` (drainage) don't ask budget or
  planning stage and don't mention the design fee, though their group is a project group. Patios, walls, new lawns,
  garden beds and renovations still ask (`isProject` in app.js).
- Irrigation and strata photos: see the next section.

## Irrigation and strata photos (Dec 17, 2026)
- Each irrigation service has its own photo (800 x 600 WebP for details, 480 x 360 `-card.avif` for the service card via
  `CARD_AVIF` in `tile()`): care plan `irrigation-yearly` (company job, `realPhoto: true`); spring startup
  `irrigation-startup` (Q. Hưng Phạm), summer tune-up `irrigation-tuneup` (Sóc Năng Động) and fall winterization
  `irrigation-winterize` (Lesya Kikh), all Pexels stock without the badge. The category tile keeps `sprinklers.webp`.
  `valves.webp` (a company photo) is no longer used by any service.
- Strata page banner: `img/commercial.avif` / `commercial-sm.avif` / `commercial.jpg`, a licensed courtyard by SHOX ART
  (Pexels), credited in that page's footer. On phones the overlay is darker so the white text stays readable.
  `test_headers.mjs` caps the strata banner (mobile 60 KB, desktop 80 KB with the logo) and the four irrigation cards (80 KB).

## Launch review fixes (Dec 17, 2026)
- **Unfinished-quote records** (`leads/partial/<YYYY-MM from the ref>/<ref>.json`) now carry separate addresses:
  `copyEmail` (the address confirmed with "Email it", or the reminder address when the reminder box asked for the
  estimate too) and `reminderEmail` (only the address shown beside the reminder box when it was ticked). `email` stays
  for older readers and equals `copyEmail`. A reminder never falls back to another address.
- **Withdrawals are filed.** Unticking a reminder, or changing the email it was asked for, sends the new choice at once.
  With neither a copy nor a reminder left, the record is replaced by `{ withdrawn: true, wantsCopy: false,
  reminder: false }` and the addresses are dropped. A separately asked-for copy is kept. Every save carries `seq`; the
  filer ignores a save older than the one on file (a late request never brings a reminder back) and refuses to write
  when it can't read the existing record. The choice and `seq` survive a reload.
- **Sending the request cancels the reminder** (`completed: true` on the record).
- **The hourly lead intake must:** send a copy only to `copyEmail` when `wantsCopy` is true; send a reminder only to
  `reminderEmail` when `reminder` is true; skip records with `withdrawn` or `completed`, and any ref that also has a sent
  quote; and re-read the record immediately before sending.
- **Usable contact required** on both pages and in the filer: a 10-digit number (optional +1, extension allowed) or a
  valid email. Short numbers get "That phone number looks incomplete…" and the other answers stay. Homes no longer marks
  the phone as required; one line under the two fields says "Enter a phone number or email so we can reach you."
- **Strata retries** ask for a fresh verification token (same reference), as Homes does; the widget resets after every
  token. A retry after a storage failure files one record and sends at most one text (filer test).

## Launch retest fixes (Dec 18, 2026)
- **Quick opt-out.** A withdrawal (neither a copy nor a reminder left) skips the 4-second "too fast" check and has its
  own allowance (`withdraw`, 12 per 10 minutes per visitor; other unfinished-quote saves 10). It can only clear what is
  filed. The page also times saves from the start of the estimate (kept across reloads), not from the page load.
- **Order-proof.** A withdrawal from a current page (it carries `seq`) is filed even if it arrives before the save it
  cancels: a marker with the sequence and no address. Every write compares against the version it read (GitHub sha);
  if another write got in between, it reads again and compares again (up to 4 tries). An older save never brings a
  reminder back.
- **Choices are never capped.** The 3-save limit applies only to routine updates. A changed choice (copy, reminder,
  offers) is always sent. If it fails, the page says "That change hasn't saved yet…", tries again (3 times, 4 s apart)
  and again when the visitor leaves.
- Site visit on the contact page: "We'll confirm the arrival time by phone or email."
- **Hourly intake rules** (proposed by the retest; the intake prompt lives outside this repo):
  1. Send a quote copy only when `wantsCopy === true`, and only to a valid `copyEmail`. Never use `email` as a substitute.
  2. Send one reminder only when `reminder === true`, and only to a valid `reminderEmail`. Never use the copy address.
  3. Skip unfinished-quote emails for `withdrawn` or `completed` records, or when a submitted quote exists for that
     reference (keep processing the submitted request). Never send the same message type twice for one reference.
  4. Immediately before each send, re-read the record and check again for a submitted quote. If a read fails or the
     permission or address is unclear, hold the email for review.

## Prelaunch repair brief (Dec 18, 2026, OC-01 to OC-18)
Each ticket has a regression check: filer rules in `test_filer.mjs` (blocks named OC-..), browser behaviour in
`ops/test/prelaunch_ui.py` (one section per ticket; `python3 ops/test/prelaunch_ui.py OC-04,OC-12` runs a few).
- **OC-01 Minimum as a line.** A visit minimum is filed as its own taxable line in `adjustments`, with `billing` and an
  `estimateCheck` (subtotal, GST, total) that the intake must reconcile before it drafts an estimate, or hold it.
- **OC-02 "Not sure" sizes.** A quick-check line without a size is `needsMeasurement`, never a price mismatch.
- **OC-03 Saved quotes follow changes.** The email panel ticks only while the saved copy matches the screen; after a
  change it offers "Email updated quote".
- **OC-04 Paired services.** `online.overlap` holds the five owner rules (mulch visit, leaf timing, edge type, shrub
  scope, which lawn). Both services stay, the page asks one question, and the answer and the office rule travel with the
  quote (`pairs`, "PAIRED:" lines). No second Remove button; a removed suggestion isn't offered again.
- **OC-05 One level.** Photo and site-visit services file the customer's preferred level, or "no preference".
- **OC-06 Follow-up links.** One grammar for page and intake, including `&a=` answers, unknown sizes (`u`) and the level
  preference. A link that can't be restored starts a new quote and says so.
- **OC-07 Separate choices.** Copy, reminder and offers each carry their own address; no `email` fallback; an older
  record with one generic address is `held`.
- **OC-08 Irrigation plans.** Visits a plan includes stay on the list as `included` (not charged, not deleted), so
  changing or removing the plan brings them back with their zones.
- **OC-09 Timing.** No default; unanswered is "not given". "Just getting prices for now" is a pricing-only request
  (button "Send my pricing request"); with a visit picked as well, the page asks which they mean.
- **OC-10 New quote.** "Start a new quote" clears answers, sizes, pairings, saved-copy state and offers.
- **OC-11 Typed sizes.** One whole number (commas allowed). "25 x 40", "5k", negatives, text, blank and sizes over the
  online limit are explained at the field and change nothing.
- **OC-12 Same area.** A size is copied automatically only within `online.sameArea` groups (mowing, aeration, feeding;
  the sprinkler visits). Other services measured in the same unit get a one-tap "Use the same … ?" offer beside the
  normal controls.
- **OC-13 Photos.** One explanation with the real reason; optional when a site visit is already planned.
- **OC-14 Season package.** Ticked only with all three services and both cleanups; otherwise "Complete my package"
  says what it adds. Taking it off removes only what it added; services picked one by one need a confirmation, and
  Undo restores the list.
- **OC-15 Savings.** The plan comparison shows the exact change on this request, and labels separate bookings on
  other days as such (never "saves"). Recurring work still waiting for a site visit or photos doesn't waive the visit
  minimum, and the page says so.
- **OC-16 Wording.** "Within one business day"; no "Book it".
- **OC-17 Strata/commercial.** A service, "Not sure yet" or a description is required. Requests carry `verify`
  (no postal code, outside the area, no street number) and `inArea`; outside the area the page promises a check, not
  a site walk, and the subject starts `[VERIFY]`.
- **OC-18 Names and photos.** Change buttons say what they change ("Change Core aeration"). The patio tile uses the
  company flagstone photo so it no longer shares the paver photo with paver cleaning (which still needs its own
  cleaning or joint-sand photo).

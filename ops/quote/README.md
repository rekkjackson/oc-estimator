# Website instant quote

Page: `/quote/` on GitHub Pages (`https://rekkjackson.github.io/oc-estimator/quote/`). Link services directly with `?s=mow,cleanup`
and pass campaign tags (`utm_source`, `utm_campaign`, `src`) — they are included in every quote request.

- `offerings.json` — which services are offered online, size presets, questions, tier blurbs (public).
- `build_prices.js` — makes `quote/prices.json` from the decrypted estimating master: selling rates and material selling
  prices for the offered services only. No costs, markups, supplier notes, goals or other services.
- `verify.js` — proves the public file prices every offering × tier × preset × factor exactly like the field estimator.
- `refresh.sh` — run after the estimating master changes: `OC_PASS=… bash ops/quote/refresh.sh`, then commit `quote/prices.json`.

Rules (same as the estimator): matrix prices, site factors, $149.99 job minimum on one-time work, travel per appointment by town,
5% GST, 14-day validity. Projects show a ±15% planning range and need the $45 site assessment (credited when booked).
Requests go to office@ by Web3Forms when `WEB3FORMS_KEY` is set in `quote/app.js`, otherwise through the customer's email app.

## Cloudflare (quote.outsideconcepts.ca)

Cloudflare Pages project connected to this repo (no build command, no output directory) serves the whole repo; `functions/` adds:
- `POST /api/quote` (`functions/api/quote.js`) — files each request in the PRIVATE repo as `leads/quotes/<YYYY-MM>/<ref>.json`.
  Secret `GITHUB_TOKEN` (fine-grained, Contents read/write on rekkjackson/oc-office-data only). Spam guards: hidden field + 4 s minimum.
- `functions/_middleware.js` — on `quote.*` the site root redirects to `/quote/`.
On GitHub Pages there is no function, so the page falls back to the customer's email app. If the function fails, same fallback.
The hourly lead intake reads `leads/quotes/` and alerts office@.

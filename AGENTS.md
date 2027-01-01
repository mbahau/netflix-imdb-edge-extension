# AGENTS.md

Universal guidance for AI coding agents working in this repository (Codex, Cursor, Antigravity, Gemini CLI, OpenCode, GitHub Copilot, and compatible tools).

## Project Overview

**IMDb Ratings for Netflix** is a zero-dependency **Manifest V3** browser extension for Microsoft Edge and Chromium-based browsers. It displays IMDb ratings directly on Netflix using IMDb's official daily ratings dataset paired with IMDb's suggestion API, with optional OMDb API enrichment and Cinemeta fallback.

## Key Commands

```bash
# Run syntax checks on all JS files
node --check background.js content.js popup.js lib/title-utils.js lib/cache.js lib/imdb-dataset.js lib/rating-providers.js lib/dom-extractors.js

# Run unit & manifest validation tests (Node.js >= 18, zero dependencies)
node --test tests/*.test.js

# Build distributable ZIP package (outputs dist/netflix-imdb-edge-extension-v<version>.zip)
python scripts/package.py
```

## Architecture & Module Map

- `manifest.json` — Manifest V3 declaration (`version`, `permissions`, `host_permissions`, service worker, content scripts, popup, icons).
- `background.js` — Service worker: initializes `lib/imdb-dataset.js` & `lib/cache.js`, enforces concurrency cap (`MAX_CONCURRENT_REQUESTS = 8`) and in-flight deduplication, handles runtime messages (`GET_RATING`, `GET_SETTINGS`, `SAVE_SETTINGS`, `CLEAR_CACHE`, `GET_STATS`, `GET_DATASET_STATUS`, `SYNC_DATASET`, `TEST_OMDB_KEY`).
- `content.js` — Netflix DOM scanner using `IntersectionObserver` + debounced `MutationObserver` across:
  - Browse cards (`standard-card`, `progress-card`, `ranked-card`, and legacy `.title-card-container` / `.title-card` / `a[href*="jbv="]`)
  - Hero billboard (`section[data-uia="billboard"]`)
  - Hover previews & detail modals (`[data-uia="modal-motion-container-DETAIL_MODAL"]`, `.previewModal--container`)
  - *More Like This* cards inside detail modals (`.moreLikeThis--container .titleCard--container`)
- `styles.css` — Badge styling (`.nimdb-surface-card`, `.nimdb-surface-mlt`, `.nimdb-surface-preview`, `.nimdb-surface-detail`, `.nimdb-surface-billboard`).
- `popup.html`, `popup.css`, `popup.js` — Toolbar settings popup with dataset sync status and optional OMDb key tester.
- `lib/title-utils.js` — Pure title normalization, noise stripping, cache keys, candidate scoring, rating formatting.
- `lib/cache.js` — TTL cache backed by `chrome.storage.local` (`imdbRatingCacheV2`; 30d hits, 24h misses, 1,500-entry cap).
- `lib/imdb-dataset.js` — Downloads `https://datasets.imdbws.com/title.ratings.tsv.gz`, decompresses with native `DecompressionStream('gzip')`, stores compact sorted typed arrays (`Uint32Array` IDs, `Uint8Array` tenths ratings, `Uint32Array` votes) as a single IndexedDB blob (`netflixImdbDatasetV2`), and performs $O(\log n)$ binary-search lookups.
- `lib/rating-providers.js` — Provider orchestration (`auto`: OMDb if key set → Official IMDb → Cinemeta fallback; plus explicit `imdb`, `omdb`, `cinemeta` modes).
- `lib/dom-extractors.js` — Pure DOM extractors returning `{ title, year, type, netflixId, surface }`.
- `scripts/package.py` — Zero-dependency cross-platform ZIP packager reading `manifest.json` version.

## Design Invariants (Do Not Break)

1. **Zero runtime dependencies & no build step**: All `lib/*.js` files use the UMD/global pattern (`globalThis.NetflixImdb*` + `module.exports`) so they load natively in MV3 content scripts, `importScripts()` in `background.js`, and `require()` in Node tests.
2. **Netflix live DOM contracts**:
   - Hero billboard real title lives on `section[data-uia="billboard"]` `aria-label="Featured Content: <Title>"`; ignore `billboard-logo` `img[alt]` asset keys (`LOGO_UNBRANDED_STACKED|UUID|en`).
   - Browse `/browse` cards store titles in `a[aria-label]` (their `img[alt]` is empty).
   - Skip `a[data-uia="episodic-card"]` because Netflix stores the episode name (e.g. `"Pilot"`), not the show name.
   - *More Like This* cards are `role="button"` divs (`[data-uia="titleCard--container"]`), not `<a>` links; badge mounts **top-left** (`.nimdb-surface-mlt`) to avoid overlapping Netflix's top-right duration pill.
   - Do **not** pass the displayed year for `series` (Netflix often shows the latest season year instead of the premiere year).
3. **Accuracy tie-breaking**: In `fetchFromImdbOfficial`, break exact title ties using IMDb's live popularity `rank` first, then vote count.
4. **Never commit secrets**: Never hardcode API keys, tokens, or credentials. User OMDb keys belong only in `chrome.storage.sync`.
5. **No anti-bot bypassing or HTML scraping**: Do not scrape `imdb.com` HTML or bypass WAF/CAPTCHA gates; use official/sanctioned datasets and JSON APIs only.

## Making Changes Safely

1. Keep modules cohesive and under the repository's pure-JS conventions.
2. Add or update unit tests in `tests/*.test.js` for every selector, parsing, or ranking fix.
3. Bump `manifest.json` and `package.json` versions together on releases and document changes in `CHANGELOG.md`.
4. Run `node --test tests/*.test.js` and `python scripts/package.py` before pushing.

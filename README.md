# IMDb Ratings for Netflix (Edge / Chromium Extension)

A fast, zero-dependency **Manifest V3** browser extension for **Microsoft Edge** (and Chrome/Brave/Arc) that displays accurate **official IMDb ratings** directly on Netflix — **no API key required**.

## Preview

![IMDb Ratings for Netflix v2.3.0 preview showing Friends hero billboard with IMDb 8.8 (1.2M) and browse cards with ratings and vote counts](assets/netflix-preview.jpg)

> *Live preview showing `v2.3.0`: IMDb rating + total vote count on the hero billboard, Top 10 cards, and browse rows (also supported inside **More Like This** modals).*

## Features

- **Official IMDb Daily Dataset** — Syncs `datasets.imdbws.com/title.ratings.tsv.gz` (~8.4 MB, ~1.75M titles, updated daily by IMDb) into compact sorted typed arrays in IndexedDB for sub-millisecond binary-search lookups.
- **Full Netflix Coverage**:
  - **Hero Billboard** (`section[data-uia="billboard"]`) — badge displayed beside **More Info**
  - **Browse Cards** — standard cards, Continue Watching (`progress-card`), Top 10 (`ranked-card`), and legacy card layouts
  - **Hover Previews & Detail Modals** — clickable link straight to the IMDb title page
  - **More Like This** cards inside detail modals — top-left badge so it never overlaps Netflix's duration pill
- **Accurate Matching** — Uses IMDb's official suggestion endpoint (`v3.sg.media-imdb.com`) with live popularity `rank` tie-breaking (so *John Doe (2026)* and *The Mentalist (2008 series)* always match the right title) and skips `episodic-card` rows that only expose episode names like `"Pilot"`.
- **Optional OMDb Enrichment** — Add a free OMDb API key in the popup to also show **Rotten Tomatoes** and **Metascore** ratings.
- **Smart Caching** — Persistent TTL cache (`chrome.storage.local`), concurrency cap (8 in-flight), and automatic in-flight request deduplication.
- **AI-Agent Ready** — Includes [`AGENTS.md`](./AGENTS.md) and [`CLAUDE.md`](./CLAUDE.md) with architecture invariants, Netflix DOM contracts, and verification commands for Codex, Cursor, Claude Code, Antigravity, Gemini CLI, Copilot, and other agents.

## Install in Microsoft Edge (or Chrome)

1. Download or clone this repository (or grab the latest ZIP from Actions/Releases and extract it).
2. Open **`edge://extensions/`** (or `chrome://extensions/`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the repository folder.
5. Open the extension popup once — it automatically syncs the **Official IMDb index** (~8.4 MB once every 24h), or click **Sync**.
6. Open or refresh **https://www.netflix.com**.

## Permissions & Privacy

| Permission / Host | Why It's Needed |
|---|---|
| `storage` | Saves your settings (`chrome.storage.sync`) and cached lookups (`chrome.storage.local`). |
| `https://www.netflix.com/*` | Reads visible title labels and injects IMDb rating badges. |
| `https://datasets.imdbws.com/*` | Downloads IMDb's official public daily ratings TSV (`title.ratings.tsv.gz`). |
| `https://v3.sg.media-imdb.com/*` | Resolves Netflix title names to exact IMDb IDs (`tt...`). |
| `https://www.omdbapi.com/*` | Optional: fetches Rotten Tomatoes / Metascore when you supply your own key. |
| `https://v3-cinemeta.strem.io/*` | Fallback if the official IMDb index hasn't finished syncing yet. |

No telemetry, no tracking, no backend server, and no hardcoded credentials.

## Development & Packaging

```bash
# Syntax check all JavaScript files
node --check background.js content.js popup.js lib/title-utils.js lib/cache.js lib/imdb-dataset.js lib/rating-providers.js lib/dom-extractors.js

# Run automated unit & manifest validation tests (Node.js >= 18)
node --test tests/*.test.js

# Build distributable ZIP in dist/
python scripts/package.py
```

See [AGENTS.md](./AGENTS.md), [CONTRIBUTING.md](./CONTRIBUTING.md), and [CHANGELOG.md](./CHANGELOG.md).

## Disclaimer

This project is an independent open-source tool and is **not** affiliated with, endorsed by, or sponsored by Netflix or IMDb. Licensed under the [MIT License](./LICENSE).

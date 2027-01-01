# Changelog

All notable changes to this project are documented in this file.

## [2.3.0] - 2027-01-02

### Added
- Displays total IMDb vote count alongside ratings on all surfaces (e.g., `IMDb 8.2 (270.2K)`), styled cleanly with `.nimdb-votes`.
- Added **Show total votes** toggle in the extension popup (enabled by default).
- Added shared `formatVoteCount()` helper in `lib/title-utils.js` supporting raw numbers, OMDb comma-separated strings (e.g. `"2,500,000"` → `"2.5M"`), and preformatted counts.

## [2.2.0] - 2027-01-02

### Added
- Support for **More Like This** cards inside Netflix detail modals (`div.titleCard--container[data-uia="titleCard--container"]`), with top-left badge placement (`.nimdb-surface-mlt`) to avoid overlapping the top-right duration label.
- Extracts movie year and series/movie type directly from *More Like This* card metadata.

### Fixed
- Tightened `scanModals()` to target dialog containers (`[data-uia="modal-motion-container-DETAIL_MODAL"]`, `.previewModal--container`) instead of inner `.detail-modal` child elements.

## [2.1.0] - 2027-01-02

### Added
- Live Netflix DOM audit support for `section[data-uia="billboard"]`, `standard-card`, `progress-card`, `ranked-card`, and `DETAIL_MODAL` (`About <strong>` header and `playerModel--player__storyArt`).
- Rejects internal Netflix logo asset keys (`LOGO_UNBRANDED_STACKED|<uuid>|en`).
- Normalizes curly apostrophes (`’` → `'`) for matching.

### Fixed
- Skips `episodic-card` items where Netflix puts episode titles (e.g. `"Pilot"`) instead of the series title.
- Skips latest-season year for ongoing series so IMDb/OMDb match the true premiere year.

## [2.0.2] - 2027-01-01

### Fixed
- `findBillboardElement()` now starts from `btn.parentElement` so it never matches the `billboard-more-info` button itself.

## [2.0.1] - 2027-01-01

### Fixed
- Expanded hero billboard detection for Netflix's rounded banner layout.

## [2.0.0] - 2027-01-01

### Added
- Official IMDb daily ratings dataset store (`lib/imdb-dataset.js`) using native `DecompressionStream('gzip')` and compact sorted typed arrays in IndexedDB (~1.75M titles, binary-search lookup).
- IMDb suggestion API integration (`v3.sg.media-imdb.com`) with live popularity `rank` tie-breaking.
- Popup dataset status indicator, manual **Sync** button, and automatic cleanup of legacy `imdbRatingCacheV1`.

## [1.0.0] - 2027-01-01

### Added
- Initial Manifest V3 Edge extension with Netflix browse cards, hover previews, detail modals, billboard, OMDb + Cinemeta providers, persistent TTL cache, popup UI, icons, and automated Node.js tests.

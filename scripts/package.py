#!/usr/bin/env python3
"""Zero-dependency cross-platform packager for IMDb Ratings for Netflix."""

import json
import os
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

INCLUDE_FILES = [
    "manifest.json",
    "background.js",
    "content.js",
    "styles.css",
    "popup.html",
    "popup.css",
    "popup.js",
    "README.md",
    "LICENSE",
    "lib/title-utils.js",
    "lib/cache.js",
    "lib/imdb-dataset.js",
    "lib/rating-providers.js",
    "lib/dom-extractors.js",
    "icons/icon16.png",
    "icons/icon32.png",
    "icons/icon48.png",
    "icons/icon128.png",
]


def main() -> int:
    manifest_path = ROOT / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    version = manifest["version"]

    dist_dir = ROOT / "dist"
    dist_dir.mkdir(exist_ok=True)
    zip_path = dist_dir / f"netflix-imdb-edge-extension-v{version}.zip"

    missing = [rel for rel in INCLUDE_FILES if not (ROOT / rel).is_file()]
    if missing:
        print(f"ERROR: Missing required files: {', '.join(missing)}", file=sys.stderr)
        return 1

    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED) as zf:
        for rel in INCLUDE_FILES:
            zf.write(ROOT / rel, rel)

    print(f"Packaged: {zip_path} ({os.path.getsize(zip_path)} bytes, {len(INCLUDE_FILES)} files)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

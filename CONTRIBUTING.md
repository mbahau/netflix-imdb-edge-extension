# Contributing

Thanks for contributing to **IMDb Ratings for Netflix**!

## Development Setup

1. Clone the repository.
2. Load the unpacked folder in Microsoft Edge (`edge://extensions/` → enable **Developer mode** → **Load unpacked**).
3. Make changes in `lib/`, `content.js`, `background.js`, `styles.css`, or `popup.*`. No build step or `npm install` is required.

## Verification

Before opening a pull request:

```bash
node --test tests/*.test.js
python scripts/package.py
```

- All unit and manifest validation tests must pass on Node.js >= 18.
- Do not commit `dist/`, `*.zip`, API keys, or external dependencies.
- Keep `AGENTS.md` updated if you change Netflix DOM selectors, provider priority, or storage keys.

# Tapp: The timing app

My smartphone timer app did not provide what I actually needed. Especially not being able to copy out timings was quite a missing feature, next to simultaneous stop watches and naming rounds. Tapp supports that and much more, while just being a dependencyless Progressive Web App that looks and feels like a native app when installed (it also works offline!).

Written with Claude.

---

**Tapp** is a small, offline-capable web app for running several stopwatches at once. It splits them into
rounds and compares those rounds side by side. A piano-roll timeline at the top shows when each
stopwatch was running.

It's plain HTML, CSS and JavaScript: no frameworks, no build step and no dependencies.

**Live:** https://2xb.github.io/tapp/

![Desktop, light theme](docs/desktop-light.png)

| Dark theme | Phone (light / dark) |
| --- | --- |
| ![Desktop, dark theme](docs/desktop-dark.png) | ![Phone, light and dark](docs/phone.png) |

## Features

- **Concurrent stopwatches**, each with its own number, editable name and colour (matplotlib's tab10 cycle).
- **Tabs for separate sets of stopwatches**, for example per session or group. Stopwatches keep running in background tabs, which are marked with ▶. Tap the active tab to rename it.
- **Rounds**: split at any time, including while stopped. Each round has a time, a running total and an optional name. The fastest and slowest rounds are highlighted.
- **Gap breakdown**: rounds that include a stop can be expanded to list their running and paused stretches.
- **Piano-roll timeline**: one track per stopwatch with round ticks. Long idle stretches collapse; tap one to expand it. Hovering a round highlights it on its track.
- **Compare rounds** across stopwatches, with bars, the fastest and slowest per round, and how far each time is behind the fastest.
- **Copy** timings as tab-separated text, ready to paste into a spreadsheet. **Download** all sets as JSON and **Open** them again later as new tabs.
- **Works offline and installs as an app** (PWA). Data stays in your browser.
- Light and dark themes (or follow the system), and big tap targets on phones.

### Keyboard

Shortcuts apply to the active tab.

| Key | Action |
| --- | --- |
| `1`–`9` | Start/stop that stopwatch (creates it if needed) |
| `Shift` + `1`–`9` | New round on that stopwatch |
| `R` | New round on all running stopwatches |
| `N` / `+` | Add a stopwatch |
| `C` | Copy all timings |

## Running it

Any static file server works, for example:

```sh
python -m http.server     # then open http://localhost:8000
# or
npx serve .
```

Opening `index.html` directly also works, but installing the app and using it offline need a
server (or `localhost`).

### Deployment

Every push to `main` publishes the app to GitHub Pages through
[`.github/workflows/pages.yml`](.github/workflows/pages.yml). It copies the static files as they
are; there's nothing to build. One-time setup: in the repository's **Settings → Pages**, set
**Source** to **GitHub Actions**.

When you change any app file, bump `VERSION` in `sw.js`. Otherwise installed copies keep serving
the old offline cache until their next network check.

## Data

Everything is stored in the browser's `localStorage` on your device. The app asks the browser to
keep the data permanently, and shows a note if the browser declines. Use **Download** for a backup of all sets
(`tapp-YYYY-MM-DD-HHMM.json`). **Open** (or drag the file onto the window) adds the sets in the
file as new tabs, so it never overwrites anything. A stopwatch that was running when the file was saved comes back stopped at the moment of saving.

## Screenshots

The screenshots come from a built-in demo: `index.html?demo` shows sample stopwatches in memory
only, without touching your saved data. Add `&theme=light` or `&theme=dark` to force a theme.

To regenerate all three images with a locally installed Chrome, Chromium or Edge (Node.js needed,
no packages):

```sh
node tools/screenshots.mjs        # writes docs/desktop-light.png, docs/desktop-dark.png, docs/phone.png
```

If the browser isn't found, set `CHROME=/path/to/browser`. The demo times are relative to the
current time, so the durations are identical on every run; only the clock labels on the timeline
change.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Markup |
| `style.css` | Styling (millimetre-paper theme, light and dark) |
| `app.js` | All app logic |
| `sw.js` | Offline cache. Bump `VERSION` when files change |
| `manifest.json`, `icon.svg` | App install metadata and icon |
| `tools/` | Screenshot script and phone preview page |
| `docs/` | Generated screenshots |
| `.github/workflows/pages.yml` | GitHub Pages deployment |

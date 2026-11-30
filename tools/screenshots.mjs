#!/usr/bin/env node
// Regenerates the README screenshots in docs/ from the built-in demo data (index.html?demo)
// using a locally installed headless Chrome, Chromium or Edge. No dependencies.
//
//   node tools/screenshots.mjs            (set CHROME=/path/to/browser to pick a browser)
//
// The demo data is relative to "now", so durations are identical on every run; only the
// clock labels on the timeline differ.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'docs');
mkdirSync(out, { recursive: true });

const candidates = [
  process.env.CHROME,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge',
].filter(Boolean);

const runs = (bin) => {
  try { execFileSync(bin, ['--version'], { stdio: 'ignore', timeout: 15_000 }); return true; } catch { return false; }
};
const browser = candidates.find((c) => (path.isAbsolute(c) ? existsSync(c) : runs(c)));
if (!browser) {
  console.error('No Chrome/Chromium/Edge found. Set CHROME=/path/to/browser.');
  process.exit(1);
}

const page = (rel) => pathToFileURL(path.join(root, rel)).href;
const shots = [
  { file: 'desktop-light.png', url: page('index.html') + '?demo&theme=light', size: '1000,1440' },
  { file: 'desktop-dark.png', url: page('index.html') + '?demo&theme=dark', size: '1000,1440' },
  { file: 'phone.png', url: page('tools/phone.html'), size: '820,868' },
];

for (const s of shots) {
  const profile = mkdtempSync(path.join(tmpdir(), 'tapp-shot-'));
  const target = path.join(out, s.file);
  rmSync(target, { force: true }); // so a failed run is not mistaken for success
  const args = [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${profile}`, '--force-device-scale-factor=1', '--virtual-time-budget=2500',
    `--window-size=${s.size}`, `--screenshot=${target}`, s.url,
  ];
  let ok = false;
  for (let attempt = 0; attempt < 3 && !ok; attempt++) {
    try { execFileSync(browser, args, { stdio: 'ignore', timeout: 60_000 }); } catch {}
    ok = existsSync(target);
  }
  rmSync(profile, { recursive: true, force: true });
  console.log(ok ? `wrote docs/${s.file}` : `FAILED docs/${s.file}`);
}

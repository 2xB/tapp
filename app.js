'use strict';

// Each stopwatch: { id, name, hue, segs: [[start, end|null], ...], laps: [{ at, total }] }
// Elapsed time = sum of segment lengths; running if last segment has no end.
// A lap (round) stores its wall-clock time `at`, the elapsed `total` at that moment and an optional `name`.
// `cur` is the optional name of the round currently in progress.
// Tabs ("sets"): { tabs: [{ id, name, watches: [...] }], active: id }. `watches` (below) is always
// the active tab's list; save() writes it back into the tab before storing.
const KEY = 'stopwatches.v2';
const KEY_V1 = 'stopwatches.v1'; // single-set data from before tabs; migrated into the first tab
const $ = (s) => document.querySelector(s);
const list = $('#list');
const tpl = $('#item');
const canvas = $('#roll');
const ctx = canvas.getContext('2d');

// index.html?demo shows built-in sample data (in memory only: nothing is saved, the real data
// stays untouched); &theme=light|dark forces a theme for that visit. Used for the README screenshots.
const params = new URLSearchParams(location.search);
const DEMO = params.has('demo');

let state = DEMO ? demoState(Date.now()) : load();
let watches = activeTab().watches;
let rafId = 0;

function activeTab() {
  return state.tabs.find((t) => t.id === state.active) || state.tabs[0];
}
function newId() { return crypto.randomUUID?.() ?? String(Date.now() + Math.random()); }

function demoState(n) {
  const M = 60_000;
  const race = [
    { id: 'race1', num: 1, name: 'Mia', hue: 0, cur: '', segs: [[n - 3.2 * M, null]], laps: [{ at: n - 1.5 * M, total: 1.7 * M }] },
    { id: 'race2', num: 2, name: 'Noah', hue: 0, cur: '', segs: [[n - 3.2 * M, n - 0.4 * M]], laps: [{ at: n - 1.6 * M, total: 1.6 * M }] },
  ];
  return {
    tabs: [
      { id: 'demoA', name: 'Training', watches: demoData(n) },
      { id: 'demoB', name: 'Race day', watches: race },
    ],
    active: 'demoA',
  };
}

function demoData(n) {
  const M = 60_000;
  const mk = (num, name, segs, laps, cur = '') => ({ id: `demo${num}`, num, name, hue: 0, segs, laps, cur });
  return [
    mk(1, 'Anna', [[n - 62 * M, n - 49 * M], [n - 12 * M, null]], [
      { at: n - 58 * M, total: 4 * M, name: 'Warm-up' },
      { at: n - 53.5 * M, total: 8.5 * M },
      { at: n - 49 * M, total: 13 * M },
      { at: n - 6.8 * M, total: 18.2 * M },
    ]),
    mk(2, 'Ben', [[n - 60 * M, n - 47 * M], [n - 20 * M, n - 8 * M]], [
      { at: n - 55.6 * M, total: 4.4 * M, name: 'Warm-up' },
      { at: n - 51 * M, total: 9 * M },
      { at: n - 14 * M, total: 19 * M },
    ]),
    mk(3, 'Cleo', [[n - 9 * M, null]], [{ at: n - 5 * M, total: 4 * M, name: 'Warm-up' }]),
    mk(4, 'Dev', [[n - 61 * M, n - 50 * M]], [
      { at: n - 56.5 * M, total: 4.5 * M, name: 'Warm-up' },
      { at: n - 52 * M, total: 9 * M },
    ]),
  ];
}

function normalize(ws) {
  ws.forEach((w, i) => { w.laps ||= []; w.cur ||= ''; w.num ??= i + 1; }); // older data: number by position
  return ws.sort((a, b) => a.num - b.num);
}

function load() {
  let st = null;
  try { st = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (!st || !Array.isArray(st.tabs) || !st.tabs.length) {
    let ws = [];
    try { ws = JSON.parse(localStorage.getItem(KEY_V1)) || []; } catch {}
    st = { tabs: [{ id: newId(), name: 'Set 1', watches: ws }] };
  }
  st.tabs.forEach((t) => { t.watches = normalize(Array.isArray(t.watches) ? t.watches : []); t.name ||= 'Set'; });
  if (!st.tabs.some((t) => t.id === st.active)) st.active = st.tabs[0].id;
  return st;
}
function save() {
  activeTab().watches = watches;
  if (DEMO) return; // demo data is never stored
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    saveFailed = false;
  } catch {
    // Private mode, blocked site data or a full quota: tell the user once.
    if (!saveFailed) { saveFailed = true; updateStorageNote(); }
  }
}

// ---------- persistent storage ----------
// Without this the browser may evict localStorage under storage pressure (and Safari
// wipes it after 7 days of non-use for non-installed sites). Chrome/Edge decide
// silently (usually yes for installed or frequently used apps), Firefox asks the user,
// Safari 17+ supports it. We ask at startup when there is data, and once more on the
// first Start per session, since some browsers only honour/prompt after a user gesture.

let saveFailed = false;
let persisted = null; // null = unknown / API unavailable, true / false = browser's answer
let askedOnGesture = false;
let noteDismissed = false;

async function requestPersistence(fromGesture) {
  const s = navigator.storage;
  if (!s?.persist || persisted) return;
  if (fromGesture) {
    if (askedOnGesture) return;
    askedOnGesture = true;
  }
  try {
    persisted = (await s.persisted()) || (await s.persist());
  } catch {
    persisted = false;
  }
  updateStorageNote();
}

function updateStorageNote() {
  const note = $('#storageNote');
  let msg = '';
  if (noteDismissed) {
    msg = '';
  } else if (saveFailed) {
    msg = 'This browser isn’t letting the app save (private window or blocked site data?). Timings will be lost when the page closes — use “Copy all” to keep them.';
  } else if (persisted === false && watches.length) {
    msg = 'The browser hasn’t agreed to keep this data permanently, so it may delete these timings if storage runs low. Installing the app usually fixes this; “Copy all” makes a backup.';
  }
  note.querySelector('.msg').textContent = msg;
  note.hidden = !msg;
}

const isRunning = (w) => w.segs.length > 0 && w.segs[w.segs.length - 1][1] == null;
const elapsed = (w, now) => w.segs.reduce((t, [a, b]) => t + ((b ?? now) - a), 0);
// Stopwatch colours: matplotlib's default colour cycle (tab10), by stopwatch number.
const TAB10 = ['#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf'];
const hexToHsl = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l * 100];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [Math.round(((h * 60) + 360) % 360), s * 100, l * 100];
};
const PALETTE = TAB10.map(hexToHsl);
const pal = (w) => PALETTE[(w.num - 1) % PALETTE.length];
// color(w) is the exact tab10 colour; color(w, l) gives a lighter/darker shade of it, with
// l relative to a nominal 47 (so 28 = noticeably darker, 50 = a touch lighter).
const color = (w, l) => {
  const [h, s, L] = pal(w);
  if (l == null) return TAB10[(w.num - 1) % TAB10.length];
  return `hsl(${h} ${s.toFixed(1)}% ${Math.min(92, Math.max(8, L + l - 47)).toFixed(1)}%)`;
};

function fmt(ms) {
  const cs = Math.floor(ms / 10) % 100;
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  const ss = String(s % 60).padStart(2, '0');
  const c = String(cs).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}.${c}` : `${m}:${ss}.${c}`;
}

// Golden-angle spacing keeps neighbouring numbers' colours distinct.
const hueFor = (num) => Math.round(((num - 1) * 137.508 + 210) % 360);

// Every stopwatch owns a fixed number (its key shortcut); the list is kept sorted by it.
const byNum = (k) => watches.find((w) => w.num === k);
function lowestFree() {
  let k = 1;
  while (byNum(k)) k++;
  return k;
}

// ---------- actions ----------

function create(num = lowestFree()) {
  const w = { id: crypto.randomUUID?.() ?? String(Date.now() + Math.random()), num, name: `Stopwatch ${num}`, hue: hueFor(num), segs: [], laps: [], cur: '' };
  watches.push(w);
  watches.sort((a, b) => a.num - b.num);
  return w;
}

// Add and start. With a mouse/trackpad, also put the cursor in the name field so a name can be
// typed right away; on touch screens that would pop up the on-screen keyboard, so don't.
function add() {
  const w = create();
  toggle(w);
  if (!matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  // Deferred: when triggered on mouse-down, the browser would otherwise move focus back to the button.
  setTimeout(() => {
    const input = list.querySelector(`[data-id="${w.id}"] .name`);
    input?.focus();
    input?.select();
  });
}

// All buttons run their action the moment they're pressed down (finger/mouse down), not on
// release. Keyboard activation (Enter/Space) still works via click; the click that follows a
// press is swallowed so the action doesn't run twice.
// `activation`: actions that browsers only allow from a "real" user activation (clipboard, file
// picker, downloads). A touch going down doesn't count as one, so on touch screens those act on
// release (the normal click); with a mouse they still act on press.
function onPress(el, fn, { activation = false } = {}) {
  let pressed = false;
  let timer = 0;
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || el.disabled) return;
    if (activation && e.pointerType !== 'mouse') return;
    pressed = true;
    clearTimeout(timer);
    // Fallback reset in case no pointerup arrives (e.g. a dialog opened and took the pointer).
    timer = setTimeout(() => { pressed = false; }, 1500);
    fn();
  });
  const release = () => { clearTimeout(timer); timer = setTimeout(() => { pressed = false; }, 600); };
  el.addEventListener('pointerup', release);
  el.addEventListener('pointercancel', release);
  el.addEventListener('click', () => {
    if (pressed) { pressed = false; return; }
    fn();
  });
}

// Number key k: if stopwatch #k doesn't exist, create just that one and start it.
function ensure(k) {
  if (byNum(k)) return false;
  toggle(create(k));
  return true;
}

// Short vibration so a tap is confirmed without looking (Android; ignored elsewhere).
const buzz = (pattern) => { try { navigator.vibrate?.(pattern); } catch {} };

function toggle(w) {
  const now = Date.now();
  if (isRunning(w)) { w.segs[w.segs.length - 1][1] = now; buzz([30, 60, 30]); }
  else { w.segs.push([now, null]); buzz(40); if (!DEMO) requestPersistence(true); }
  commit();
}

// A round can be closed any time once the stopwatch has been started, also repeatedly while
// stopped (those rounds are simply 0:00.00 long).
const canLap = (w) => w.segs.length > 0;

function lap(w) {
  if (!canLap(w)) return;
  const now = Date.now();
  // When stopped, the round ends where the stopwatch stopped (that's where its tick goes on the roll).
  const at = isRunning(w) ? now : w.segs.at(-1)[1];
  w.laps.push({ at, total: elapsed(w, now), name: w.cur || undefined });
  w.cur = '';
  buzz(15);
  commit();
}

async function reset(w) {
  if ((elapsed(w, Date.now()) > 5000 || w.laps.length)
    && !(await ask(`Reset “${w.name}”?`, 'Its time and all its rounds will be cleared.', 'Reset'))) return;
  w.segs = isRunning(w) ? [[Date.now(), null]] : [];
  w.laps = [];
  w.cur = '';
  commit();
}

async function remove(w) {
  if (elapsed(w, Date.now()) > 5000
    && !(await ask(`Delete “${w.name}”?`, 'The stopwatch, its time and its rounds will be removed.', 'Delete'))) return;
  watches = watches.filter((x) => x !== w);
  commit();
}

function pauseAll() {
  const now = Date.now();
  watches.forEach((w) => { if (isRunning(w)) w.segs[w.segs.length - 1][1] = now; });
  commit();
}

// Delete every stopwatch (after confirming; suggests downloading first).
async function clearAll() {
  if (!watches.length) return toast('Nothing to clear');
  const n = watches.length;
  if (!(await ask(`Clear “${activeTab().name}”?`,
    `All ${n} stopwatch${n > 1 ? 'es' : ''} in this set and their rounds will be deleted. This can’t be undone. Use “Download” first to keep a copy.`, 'Delete all'))) return;
  watches = [];
  openRounds.clear();
  expandedGaps.clear();
  hoverRound = null;
  commit();
  toast('Cleared');
}

// ---------- download ----------
// Everything as one readable JSON file: clock times as ISO strings, durations both
// formatted and in milliseconds. The raw stored data is included as well, so nothing is lost.
function exportData(now) {
  save(); // make sure the active tab's list is in `state`
  return {
    app: 'Tapp',
    exportedAt: new Date(now).toISOString(),
    sets: state.tabs.map((t) => ({ name: t.name, stopwatches: exportWatches(t.watches, now) })),
    raw: { tabs: state.tabs.map(({ name, watches }) => ({ name, watches })) },
  };
}

function exportWatches(ws, now) {
  const iso = (t) => (t > 1e12 ? new Date(t).toISOString() : null); // null: history compacted by an old "Clear timeline"
  return ws.map((w) => {
      const total = elapsed(w, now);
      const n = w.laps.length;
      const rounds = w.laps.map((l, i) => {
        const ms = l.total - (i ? w.laps[i - 1].total : 0);
        return { round: i + 1, name: roundName(w, i), time: fmt(ms), timeMs: ms, total: fmt(l.total), totalMs: l.total, endedAt: iso(l.at) };
      });
      if (w.segs.length) {
        const ms = total - (n ? w.laps[n - 1].total : 0);
        rounds.push({ round: n + 1, name: roundName(w, n), time: fmt(ms), timeMs: ms, total: fmt(total), totalMs: total, endedAt: null, inProgress: true });
      }
      return {
        number: w.num,
        name: w.name,
        color: color(w),
        running: isRunning(w),
        total: fmt(total),
        totalMs: total,
        rounds,
        runs: w.segs.map(([a, b]) => ({ start: iso(a), end: b == null ? null : iso(b), durationMs: (b ?? now) - a })),
      };
  });
}

// ---------- open a downloaded file ----------
// Accepts files made by "Download" (uses their `raw` part): current files hold several sets,
// older ones a single list of stopwatches. Each set is added as a new tab, so opening never
// overwrites anything. Everything is validated; ids are regenerated, numbers kept when valid and
// unique. A stopwatch that was running when the file was saved is restored as stopped at that
// moment (the file is a snapshot).
function importTabs(obj, fallbackName) {
  const savedAt = Date.parse(obj?.exportedAt) || Date.now();
  const str = (x) => (typeof x === 'string' ? x.slice(0, 40) : '');
  if (Array.isArray(obj?.raw?.tabs)) {
    const tabs = obj.raw.tabs
      .filter((t) => t && Array.isArray(t.watches))
      .map((t) => ({ name: str(t.name) || fallbackName, watches: importData(t.watches, savedAt) }));
    if (!tabs.length) throw new Error('no sets in file');
    return tabs;
  }
  return [{ name: fallbackName, watches: importData(obj, savedAt) }];
}

function importData(obj, savedAt = Date.parse(obj?.exportedAt) || Date.now()) {
  const list = Array.isArray(obj?.raw) ? obj.raw : Array.isArray(obj) ? obj : null;
  if (!list) throw new Error('not a Tapp file');
  const num = (x) => typeof x === 'number' && Number.isFinite(x);
  const str = (x) => (typeof x === 'string' ? x.slice(0, 60) : '');
  const out = [], used = new Set();
  for (const r of list) {
    if (!r || !Array.isArray(r.segs)) continue;
    const segs = r.segs
      .filter((s) => Array.isArray(s) && num(s[0]) && (s[1] == null || num(s[1])))
      .map(([a, b]) => [a, b ?? Math.max(a, savedAt)]);
    const laps = (Array.isArray(r.laps) ? r.laps : [])
      .filter((l) => l && num(l.total))
      .map((l) => ({ at: num(l.at) ? l.at : 0, total: l.total, name: str(l.name) || undefined }));
    const n = Number.isInteger(r.num) && r.num > 0 && !used.has(r.num) ? r.num : null;
    if (n) used.add(n);
    out.push({ id: crypto.randomUUID?.() ?? String(Math.random()), num: n, name: str(r.name), hue: 0, segs, laps, cur: str(r.cur) });
  }
  if (!out.length && list.length) throw new Error('no valid stopwatches in file');
  for (const w of out) {
    if (w.num == null) { let k = 1; while (used.has(k)) k++; w.num = k; used.add(k); }
    w.name ||= `Stopwatch ${w.num}`;
  }
  return out.sort((a, b) => a.num - b.num);
}

async function openFile(file) {
  if (!file) return;
  let tabs;
  try {
    tabs = importTabs(JSON.parse(await file.text()), file.name.replace(/\.json$/i, '').slice(0, 40) || 'Opened');
  } catch {
    return toast('Couldn’t open: not a Tapp file');
  }
  save();
  const added = tabs.map((t) => ({ id: newId(), name: t.name, watches: t.watches }));
  state.tabs.push(...added);
  switchTab(added[0].id);
  toast(`Opened ${added.length} set${added.length === 1 ? '' : 's'} as new tab${added.length === 1 ? '' : 's'}`);
}

function downloadData() {
  save();
  if (!state.tabs.some((t) => t.watches.length)) return toast('Nothing to download yet');
  const now = Date.now();
  const d = new Date(now);
  const p = (x) => String(x).padStart(2, '0');
  const name = `tapp-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
  const blob = new Blob([JSON.stringify(exportData(now), null, 2)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  toast('Downloaded');
}

function commit() {
  save();
  renderList();
  renderTabs();
  tick();
}

// ---------- confirmation dialog ----------
// In-app replacement for confirm(), styled like the rest of the app. Resolves true only when the
// (red, destructive) confirm button is clicked. Cancel has the focus, so Enter never deletes by
// accident; Escape and tapping outside the dialog also cancel.
const dlg = $('#dlg');
let dlgResolve = null;
let dlgPressed = null; // where the current press inside the open dialog started

function ask(title, message, okLabel = 'OK') {
  if (dlgResolve) dlgResolve(false); // only one at a time
  $('#dlgTitle').textContent = title;
  $('#dlgMsg').textContent = message;
  $('#dlgOk').textContent = okLabel;
  return new Promise((resolve) => {
    dlgResolve = resolve;
    dlgPressed = null;
    dlg.showModal();
    $('#dlgCancel').focus();
  });
}

function closeDialog(ok) {
  const r = dlgResolve;
  dlgResolve = null;
  if (dlg.open) dlg.close();
  r?.(ok);
}

// Dialog buttons act on release like regular buttons (unlike the rest of the app, which acts on
// press): a decision should be possible to abort by sliding the finger off the button.
// The dialog opens on the *press* of e.g. "Clear all"; on touch screens the release of that same
// tap is then delivered as a click to whatever is under the finger now (backdrop or even the
// confirm button). So a pointer click only counts if the press also started there after the
// dialog opened. Keyboard activation (Enter/Space, e.detail === 0) always counts.
dlg.addEventListener('pointerdown', (e) => { dlgPressed = e.target; }, true);
const pressedOn = (e, el) => e.detail === 0 || (dlgPressed && el.contains(dlgPressed));
$('#dlgOk').addEventListener('click', (e) => { if (pressedOn(e, $('#dlgOk'))) closeDialog(true); });
$('#dlgCancel').addEventListener('click', (e) => { if (pressedOn(e, $('#dlgCancel'))) closeDialog(false); });
dlg.addEventListener('cancel', (e) => { e.preventDefault(); closeDialog(false); }); // Escape
dlg.addEventListener('click', (e) => { if (e.target === dlg && dlgPressed === dlg) closeDialog(false); }); // backdrop

// ---------- tabs ----------

const tabBar = $('#tabs');
let lastSwitch = 0;

function switchTab(id) {
  save();
  lastSwitch = performance.now();
  state.active = id;
  watches = activeTab().watches;
  openRounds.clear();
  expandedGaps.clear();
  hoverRound = null;
  list.textContent = ''; // rows belong to the previous tab
  commit();
  tabBar.querySelector('.tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function addTab() {
  save();
  const names = new Set(state.tabs.map((t) => t.name));
  let k = state.tabs.length + 1;
  while (names.has(`Set ${k}`)) k++;
  const t = { id: newId(), name: `Set ${k}`, watches: [] };
  state.tabs.push(t);
  switchTab(t.id);
}

async function deleteTab(id) {
  const t = state.tabs.find((x) => x.id === id);
  if (!t || state.tabs.length < 2) return;
  const n = t.watches.length;
  if (n && !(await ask(`Delete the set “${t.name}”?`,
    `Its ${n} stopwatch${n > 1 ? 'es' : ''} and their rounds will be deleted. This can’t be undone. Use “Download” first to keep a copy.`, 'Delete set'))) return;
  if (!state.tabs.includes(t) || state.tabs.length < 2) return; // changed while the dialog was open
  const i = state.tabs.indexOf(t);
  state.tabs.splice(i, 1);
  // Point `watches` at the neighbour before switching, so nothing is saved into the wrong tab.
  const next = state.tabs[Math.max(0, i - 1)];
  state.active = next.id;
  watches = next.watches;
  switchTab(next.id);
}

function renameTab(el, t) {
  const input = Object.assign(document.createElement('input'), {
    className: 'tname-edit', value: t.name, maxLength: 40, spellcheck: false,
  });
  input.setAttribute('aria-label', 'Set name');
  const label = el.querySelector('.tlabel');
  label.replaceWith(input);
  setTimeout(() => { input.focus(); input.select(); });
  let done = false;
  const finish = (keep) => {
    if (done) return;
    done = true;
    if (keep) t.name = input.value.trim().slice(0, 40) || t.name;
    save();
    input.blur();
    renderTabs(true);
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') finish(true);
    if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

// Tab strip: tap a tab to switch to it (on press, like all buttons); tap the active tab again
// to rename it. A small play mark shows tabs with running stopwatches.
function renderTabs(force = false) {
  if (!force && tabBar.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  tabBar.textContent = '';
  for (const t of state.tabs) {
    const active = t.id === state.active;
    const tab = document.createElement('div');
    tab.className = 'tab' + (active ? ' active' : '');
    const label = document.createElement('button');
    label.className = 'tlabel';
    label.setAttribute('role', 'tab');
    label.setAttribute('aria-selected', active);
    label.title = active ? 'Rename this set' : `Switch to “${t.name}”`;
    if (t.watches.some(isRunning)) label.append(Object.assign(document.createElement('span'), { className: 'ico play', title: 'Running' }));
    label.append(t.name);
    if (active) {
      // Rename on release (it opens a text field), switching tabs is on press.
      // Ignore the click that ends the very press which switched to this tab.
      label.addEventListener('click', () => { if (performance.now() - lastSwitch > 700) renameTab(tab, t); });
    } else {
      onPress(label, () => switchTab(t.id));
    }
    tab.append(label);
    if (active && state.tabs.length > 1) {
      const close = Object.assign(document.createElement('button'), { className: 'tclose', textContent: '✕', title: `Delete set “${t.name}”` });
      close.setAttribute('aria-label', close.title);
      onPress(close, () => deleteTab(t.id));
      tab.append(close);
    }
    tabBar.append(tab);
  }
  const plus = Object.assign(document.createElement('button'), { className: 'tadd', textContent: '+', title: 'New set of stopwatches' });
  plus.setAttribute('aria-label', plus.title);
  onPress(plus, addTab);
  tabBar.append(plus);
}

// ---------- list ----------

function renderList() {
  // Reuse rows and only move/remove what changed, so a focused name field keeps focus.
  const existing = new Map([...list.children].map((li) => [li.dataset.id, li]));
  const ids = new Set(watches.map((w) => w.id));
  for (const [id, li] of existing) if (!ids.has(id)) li.remove();
  for (const [i, w] of watches.entries()) {
    let li = existing.get(w.id);
    if (!li) {
      li = tpl.content.firstElementChild.cloneNode(true);
      li.dataset.id = w.id;
      const name = li.querySelector('.name');
      name.value = w.name;
      // Enter confirms, Escape reverts, an empty name falls back to "Stopwatch N".
      let before = w.name;
      name.addEventListener('focus', () => { before = w.name; });
      name.addEventListener('input', () => { w.name = name.value; save(); renderCompare(); });
      name.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') name.blur();
        if (e.key === 'Escape') { name.value = w.name = before; name.blur(); }
      });
      name.addEventListener('blur', () => {
        const v = name.value.trim();
        name.value = w.name = v || `Stopwatch ${w.num}`;
        save();
      });
      onPress(li.querySelector('.toggle'), () => toggle(w));
      onPress(li.querySelector('.lap'), () => lap(w));
      onPress(li.querySelector('.copy'), () => copyWatch(w), { activation: true });
      onPress(li.querySelector('.reset'), () => reset(w));
      onPress(li.querySelector('.del'), () => remove(w));
      wireRoundHover(w, li.querySelector('.laps'));
    }
    li.style.setProperty('--c', color(w));
    li.style.setProperty('--ink', `hsl(${pal(w)[0]} ${Math.min(60, pal(w)[1]).toFixed(0)}% 12%)`); // dark text on the filled button, readable for every colour
    li.querySelector('.num').textContent = w.num; // matches the number-key shortcut
    const run = isRunning(w);
    li.classList.toggle('running', run);
    li.querySelector('.toggle').textContent = run ? 'Stop' : (w.segs.length ? 'Resume' : 'Start');
    li.querySelector('.lap').disabled = !canLap(w);
    li.querySelector('.copy').disabled = !w.segs.length;
    renderLaps(w, li.querySelector('.laps'));
    if (list.children[i] !== li) list.insertBefore(li, list.children[i] ?? null);
  }
  $('#empty').hidden = watches.length > 0;
  updateStorageNote();
  renderCompare();
}

const roundName = (w, i) => (i < w.laps.length ? w.laps[i].name : w.cur) || `R${i + 1}`;

// Editable round name: empty means the default "R<n>" (shown as placeholder).
function roundInput(placeholder, value, set) {
  const input = document.createElement('input');
  input.className = 'rname';
  input.type = 'text';
  input.spellcheck = false;
  input.maxLength = 60;
  input.placeholder = placeholder;
  input.value = value || '';
  input.title = 'Click to rename';
  input.setAttribute('aria-label', `Name of round ${placeholder}`);
  let before = input.value;
  input.addEventListener('focus', () => { before = input.value; });
  input.addEventListener('input', () => { set(input.value.trim()); save(); renderCompare(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.blur();
    if (e.key === 'Escape') { input.value = before; set(before.trim()); save(); input.blur(); }
  });
  input.addEventListener('blur', () => { input.value = input.value.trim(); });
  return input;
}

const span = (cls, text = '') => Object.assign(document.createElement('span'), { className: cls, textContent: text });

function row(cls, cells) {
  const li = document.createElement('li');
  if (cls) li.className = cls;
  li.append(...cells);
  return li;
}

// Rounds, newest first: name, round time, total time after that round.
// The round in progress is shown live on top (its times are filled in by updateTimes).
// Rounds during which the stopwatch was stopped and resumed get a ▸ toggle that lists the
// running stretches and the stopped gaps between them.
const openRounds = new Set(); // `${id}:${i}` of expanded rounds

function renderLaps(w, ol) {
  // Don't yank a round name that is being edited.
  if (document.activeElement?.matches('input') && ol.contains(document.activeElement)) return;
  ol.textContent = '';
  if (!w.laps.length) return;
  const now = Date.now();
  const splits = w.laps.map((l, i) => l.total - (i ? w.laps[i - 1].total : 0));
  const n = w.laps.length;

  const add = (i, cls, cells) => {
    const pieces = roundPieces(w, i, now);
    const key = `${w.id}:${i}`;
    let toggle = span('');
    if (pieces && pieces.length > 1) {
      const isOpen = openRounds.has(key);
      toggle = Object.assign(document.createElement('button'), {
        className: 'exp',
        textContent: isOpen ? '▾' : '▸',
        title: isOpen ? 'Hide gaps' : 'Show gaps',
      });
      toggle.setAttribute('aria-expanded', isOpen);
      onPress(toggle, () => {
        isOpen ? openRounds.delete(key) : openRounds.add(key);
        renderLaps(w, ol);
        updateTimes(Date.now());
      });
    }
    const r = row(cls, [toggle, ...cells]);
    r.dataset.i = i;
    ol.append(r);
    if (toggle.className === 'exp' && openRounds.has(key)) ol.append(...pieceRows(w, i, pieces));
  };

  ol.append(row('head', [span(''), span('', 'Round'), span('', 'Time'), span('', 'Total')]));
  // The round in progress looks like any other round; its times are filled in live by updateTimes.
  add(n, 'current', [roundInput(`R${n + 1}`, w.cur, (v) => { w.cur = v; }), span('t ct'), span('T cT')]);
  for (let i = n - 1; i >= 0; i--) {
    const l = w.laps[i];
    add(i, '', [
      roundInput(`R${i + 1}`, l.name, (v) => { l.name = v || undefined; }),
      span('t', fmt(splits[i])),
      span('T', fmt(l.total)),
    ]);
  }
  if (hoverRound?.id === w.id) markHoverRow();
}

// Running stretches of round i, clipped to the round's wall-clock span: [[start, end, live]].
function roundPieces(w, i, now) {
  const sp = roundSpan(w, i, now);
  if (!sp) return null;
  const [t1, t2] = sp;
  const pieces = [];
  for (const [a, b] of w.segs) {
    if (a < 1e12) continue;
    const s = Math.max(a, t1), e = Math.min(b ?? now, t2);
    if (e > s) pieces.push([s, e, b == null && i === w.laps.length]);
  }
  return pieces;
}

const clock = (t) => new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

// "<icon> 11:06:38 – 11:09:38": same typography for running and stopped rows, so times line up.
function pieceLabel(kind, text) {
  const label = span('sub-label');
  label.append(span(`ico ${kind}`), `${text} (${kind === 'play' ? 'running' : 'paused'})`);
  return label;
}

// Breakdown rows (newest first, like the rounds): running stretches and stopped gaps.
function pieceRows(w, i, pieces) {
  const out = [];
  pieces.forEach(([s, e, live], k) => {
    if (k) {
      const g1 = pieces[k - 1][1];
      out.push(row('sub gap', [span(''), pieceLabel('pause', `${clock(g1)} – ${clock(s)}`), span('t', fmt(s - g1)), span('')]));
    }
    const r = row('sub run' + (live ? ' live' : ''), [
      span(''),
      pieceLabel('play', `${clock(s)} – ${live ? 'now' : clock(e)}`),
      span('t', fmt(e - s)),
      span(''),
    ]);
    r.dataset.start = s;
    out.push(r);
  });
  for (const r of out) r.dataset.i = i; // hovering a breakdown row highlights its round
  return out.reverse();
}

// ---------- round hover → piano-roll highlight ----------

let hoverRound = null; // { id, i } — i === laps.length means the round in progress

// Wall-clock span of round i (from the previous round's end to this one's), or null if unknown.
function roundSpan(w, i, now) {
  const n = w.laps.length;
  const t1 = i ? w.laps[i - 1].at : w.segs.find(([a]) => a > 1e12)?.[0];
  const t2 = i < n ? w.laps[i].at : isRunning(w) ? now : w.segs.at(-1)?.[1];
  if (!(t1 > 1e12 && t2 > 1e12)) return null; // history compacted by an older "Clear timeline"
  return [t1, Math.max(t1, t2)];
}

function markHoverRow() {
  for (const el of list.querySelectorAll('.laps li.hl')) el.classList.remove('hl');
  if (!hoverRound) return;
  list.querySelector(`[data-id="${hoverRound.id}"] .laps li[data-i="${hoverRound.i}"]`)?.classList.add('hl');
}

function setHover(h) {
  if (h?.id === hoverRound?.id && h?.i === hoverRound?.i) return;
  hoverRound = h;
  markHoverRow();
  drawRoll(rollNow());
}

function wireRoundHover(w, ol) {
  const at = (e) => {
    const r = e.target.closest?.('li[data-i]');
    return r && ol.contains(r) ? { id: w.id, i: +r.dataset.i } : null;
  };
  ol.addEventListener('pointerover', (e) => setHover(at(e)));
  // On touch there is no hover: a tapped (focused) round name keeps its highlight.
  ol.addEventListener('pointerleave', () => { if (!ol.contains(document.activeElement)) setHover(null); });
  ol.addEventListener('focusin', (e) => setHover(at(e)));
  ol.addEventListener('focusout', (e) => { if (!ol.contains(e.relatedTarget) && !ol.matches(':hover')) setHover(null); });
}

// ---------- copy ----------

// Tab-separated so it pastes into spreadsheets as columns and still reads fine as text.
function report(w, now) {
  const t = elapsed(w, now);
  const lines = [`${w.name}\t\t${fmt(t)}`];
  if (w.laps.length) {
    lines.push('Round\tTime\tTotal');
    let prev = 0;
    w.laps.forEach((l, i) => {
      lines.push(`${roundName(w, i)}\t${fmt(l.total - prev)}\t${fmt(l.total)}`);
      prev = l.total;
    });
    if (t > prev) {
      const name = roundName(w, w.laps.length) + (isRunning(w) ? ' (running)' : '');
      lines.push(`${name}\t${fmt(t - prev)}\t${fmt(t)}`);
    }
  }
  return lines.join('\n');
}

function copyWatch(w) {
  copyText(report(w, Date.now()), `Copied “${w.name}”`);
}

function copyAll() {
  const now = Date.now();
  const used = watches.filter((w) => w.segs.length);
  if (!used.length) return toast('Nothing to copy yet');
  copyText(used.map((w) => report(w, now)).join('\n\n'), `Copied ${used.length} stopwatch${used.length > 1 ? 'es' : ''}`);
}

async function copyText(text, msg) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // Fallback for non-secure contexts (e.g. file://) and older browsers.
    const ta = Object.assign(document.createElement('textarea'), { value: text, readOnly: true });
    ta.style.cssText = 'position:fixed;opacity:0;top:0;left:0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) return toast('Copy failed');
  }
  buzz(15);
  toast(msg);
}

let toastTimer = 0;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1600);
}

function updateTimes(now) {
  for (const li of list.children) {
    const w = watches.find((x) => x.id === li.dataset.id);
    if (!w) continue;
    const t = elapsed(w, now);
    li.querySelector('.time').textContent = fmt(t);
    const n = w.laps.length;
    const cur = n ? fmt(t - w.laps[n - 1].total) : '';
    li.querySelector('.round').textContent = n ? `${roundName(w, n)}  ${cur}` : '';
    const ct = li.querySelector('.laps .ct');
    if (ct) { ct.textContent = cur; li.querySelector('.laps .cT').textContent = fmt(t); }
    const live = li.querySelector('.laps .sub.live .t');
    if (live) live.textContent = fmt(now - +live.parentNode.dataset.start);
    if (n) setLengthBars(li, w, t);
  }
  fillCompare(now);
}

// ---------- compare rounds across stopwatches ----------
// Rows = rounds, columns = stopwatches (those with completed rounds), aligned by round number.
// A row label shows the custom name when all its rounds share it; otherwise each cell shows its own.

function compareData(now) {
  const cols = watches.filter((w) => w.segs.length);
  const count = Math.max(0, ...cols.map((w) => w.laps.length + 1));
  const rows = [];
  for (let i = 0; i < count; i++) {
    const cells = new Map(), names = new Map();
    for (const w of cols) {
      const n = w.laps.length;
      if (i > n) continue;
      const end = i < n ? w.laps[i].total : elapsed(w, now); // i === n: round in progress
      cells.set(w.id, end - (i ? w.laps[i - 1].total : 0));
      const name = i < n ? w.laps[i].name : w.cur;
      if (name) names.set(w.id, name);
    }
    const distinct = new Set([...names.values()].map((s) => s.toLowerCase()));
    const shared = distinct.size === 1 && names.size === cells.size ? [...names.values()][0] : '';
    rows.push({ label: shared ? `R${i + 1} · ${shared}` : `R${i + 1}`, cells, names: shared ? new Map() : names });
  }
  return { cols, rows };
}

// Table skeleton (columns, row labels) is rebuilt on changes; the cells are (re)filled by
// fillCompare, which also runs every frame while something is running.
function renderCompare() {
  const box = $('#compare');
  const now = Date.now();
  const { cols, rows } = compareData(now);
  box.hidden = cols.length < 2;
  if (box.hidden) return;
  const table = $('#cmpTable');
  table.textContent = '';
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text ?? '' });

  const head = el('tr');
  head.append(el('th', 'rl', 'Round'));
  for (const w of cols) {
    const th = el('th', 'col');
    th.style.setProperty('--c', color(w));
    th.append(el('span', 'num', w.num), ' ', el('span', 'cname', w.name));
    th.title = w.name;
    head.append(th);
  }
  table.append(el('thead'));
  table.tHead.append(head);

  const body = el('tbody');
  rows.forEach((r, ri) => {
    const tr = el('tr');
    tr.append(el('th', 'rl', r.label));
    for (const w of cols) {
      const td = el('td');
      td.style.setProperty('--c', color(w));
      td.dataset.r = ri;
      td.dataset.w = w.id;
      tr.append(td);
    }
    body.append(tr);
  });
  const tot = el('tr', 'total');
  tot.append(el('th', 'rl', 'Total'));
  for (const w of cols) {
    const td = el('td', 'tot');
    td.dataset.total = w.id;
    tot.append(td);
  }
  body.append(tot);
  table.append(body);
  fillCompare(now);
}

function fillCompare(now) {
  const box = $('#compare');
  if (box.hidden || !box.open) return;
  const { rows } = compareData(now);
  const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text ?? '' });
  for (const td of $('#cmpTable').querySelectorAll('td[data-r]')) {
    const r = rows[+td.dataset.r];
    const v = r?.cells.get(td.dataset.w);
    td.textContent = '';
    td.className = '';
    if (v === undefined) {
      td.append(el('span', 'none', '–'));
      continue;
    }
    const vals = [...r.cells.values()];
    const timed = vals.filter((x) => x > 0);
    const best = Math.min(...timed), worst = Math.max(...timed);
    const marks = timed.length > 1;
    td.style.setProperty('--w', `${(v / (Math.max(...vals) || 1)) * 100}%`);
    td.classList.add('val');
    if (marks && v === best) td.classList.add('best');
    else if (marks && v === worst) td.classList.add('worst');
    if (r.names.has(td.dataset.w)) td.append(el('span', 'rn', r.names.get(td.dataset.w)));
    td.append(el('span', 'v', fmt(v)));
    if (marks && v > best) td.append(el('span', 'diff', `+${fmt(v - best)}`));
  }
  for (const td of $('#cmpTable').querySelectorAll('td[data-total]')) {
    const w = watches.find((x) => x.id === td.dataset.total);
    if (w) td.textContent = fmt(elapsed(w, now));
  }
}

function copyCompare() {
  const now = Date.now();
  const { cols, rows } = compareData(now);
  const lines = [['Round', ...cols.map((w) => w.name)].join('\t')];
  for (const r of rows) lines.push([r.label, ...cols.map((w) => (r.cells.has(w.id) ? fmt(r.cells.get(w.id)) : ''))].join('\t'));
  lines.push(['Total', ...cols.map((w) => fmt(elapsed(w, now)))].join('\t'));
  copyText(lines.join('\n'), 'Copied comparison');
}

// Per round (the one in progress included, live): grey length bar behind the name relative
// to the longest round, and fastest/slowest colouring. Zero-length rounds (from pressing Round
// repeatedly while stopped) don't count for fastest/slowest.
function setLengthBars(li, w, t) {
  const n = w.laps.length;
  const splits = w.laps.map((l, i) => l.total - (i ? w.laps[i - 1].total : 0));
  splits.push(t - w.laps[n - 1].total); // round in progress
  const max = Math.max(...splits) || 1;
  const timed = splits.filter((v) => v > 0);
  const marks = timed.length > 1;
  const best = Math.min(...timed), worst = Math.max(...timed);
  for (const r of li.querySelectorAll('.laps li[data-i]:not(.sub)')) {
    const v = splits[+r.dataset.i];
    r.style.setProperty('--w', `${(v / max) * 100}%`);
    r.classList.toggle('best', marks && v === best);
    r.classList.toggle('worst', marks && v === worst && v !== best);
  }
}

// ---------- piano roll ----------

const ROW = 6, GAP = 2, AXIS = 13, MIN_SPAN = 60_000;
const STEPS = [1, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200].map((s) => s * 1000);
// Idle stretches (no stopwatch running) longer than this get squeezed into a fixed-width break.
const BREAK_PX = 6, MARGIN_PX = 8, COLLAPSE_MIN = 30_000, COLLAPSE_FRAC = 0.1;

const fmtGap = (ms) => {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`;
};

// Piecewise time → x mapping: linear pieces for active time, fixed-width pieces for collapsed gaps.
function timeScale(now, width) {
  const iv = [];
  for (const w of watches) for (const [a, b] of w.segs) if (a > 1e12) iv.push([a, b ?? now]);
  iv.sort((p, q) => p[0] - q[0]);
  const merged = [];
  for (const [a, b] of iv) {
    const m = merged[merged.length - 1];
    if (m && a <= m[1]) m[1] = Math.max(m[1], b);
    else merged.push([a, b]);
  }

  const start = merged.length ? merged[0][0] : now;
  const limit = Math.max(COLLAPSE_MIN, (now - start) * COLLAPSE_FRAC);
  // Each long idle stretch is keyed by the moment it began (stable across frames), so a
  // gap the user expanded stays expanded. Expanded ones are simply drawn at true scale.
  const gaps = [], open = [];
  merged.forEach(([, end], i) => {
    const next = i + 1 < merged.length ? merged[i + 1][0] : now; // trailing idle time counts too
    if (next - end <= limit) return;
    const g = { g1: end, g2: next, key: end, len: next - end };
    (expandedGaps.has(end) ? open : gaps).push(g);
  });

  const gapSum = () => gaps.reduce((sum, g) => sum + (g.g2 - g.g1), 0);
  const linW = Math.max(width - gaps.length * BREAK_PX, 1);
  let t0 = start;
  let linear = Math.max(now - start - gapSum(), MIN_SPAN);

  // Keep a little idle time (~MARGIN_PX on screen) on both sides of each gap so the
  // roll visibly continues before it breaks. The trailing gap (up to now) gets it on the left only.
  const margin = (MARGIN_PX * linear) / linW;
  for (const g of gaps) {
    const m = Math.min(margin, g.len / 4);
    g.g1 += m;
    if (g.g2 < now) g.g2 -= m;
  }
  linear = now - start - gapSum();
  if (linear < MIN_SPAN) { t0 -= MIN_SPAN - linear; linear = MIN_SPAN; }

  const k = linW / linear;
  const pieces = [];
  let t = t0, px = 0;
  for (const { g1, g2, key, len } of gaps) {
    pieces.push({ t1: t, t2: g1, x1: px, x2: (px += (g1 - t) * k) });
    pieces.push({ t1: g1, t2: g2, x1: px, x2: (px += BREAK_PX), gap: true, key, len });
    t = g2;
  }
  pieces.push({ t1: t, t2: now, x1: px, x2: px + (now - t) * k });

  const x = (tt) => {
    for (const p of pieces) {
      if (tt <= p.t2) {
        const f = p.t2 > p.t1 ? (Math.max(tt, p.t1) - p.t1) / (p.t2 - p.t1) : 0;
        return p.x1 + f * (p.x2 - p.x1);
      }
    }
    return width;
  };
  return { x, pieces, open, linear, linW };
}

// ---------- expandable gaps ----------

const expandedGaps = new Set(); // keys (idle-start times) of gaps the user opened
let rollHits = []; // [{ l, r, key, expanded }] in CSS px, refreshed on every draw

function rollHitAt(e) {
  const px = e.clientX - canvas.getBoundingClientRect().left;
  return rollHits.find((h) => px >= h.l && px <= h.r);
}

canvas.addEventListener('click', (e) => {
  const hit = rollHitAt(e);
  if (!hit) return;
  if (hit.expanded) expandedGaps.delete(hit.key);
  else expandedGaps.add(hit.key);
  buzz(10);
  drawRoll(rollNow());
});

canvas.addEventListener('pointermove', (e) => {
  const hit = rollHitAt(e);
  canvas.style.cursor = hit ? (hit.expanded ? 'zoom-out' : 'zoom-in') : '';
  canvas.title = hit ? (hit.expanded ? 'Collapse gap' : 'Expand gap') : '';
});

function drawRoll(now) {
  const rows = Math.max(watches.length, 1);
  const cssH = rows * (ROW + GAP) + AXIS;
  const cssW = canvas.clientWidth;
  const dpr = window.devicePixelRatio || 1;
  canvas.style.height = cssH + 'px';
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);

  const css = getComputedStyle(document.documentElement);
  const lineC = css.getPropertyValue('--line').trim();
  const mutedC = css.getPropertyValue('--muted').trim();

  const { x, pieces, open, linear, linW } = timeScale(now, cssW);
  const rollH = rows * (ROW + GAP);

  // Grid lines, one set per active piece
  const step = STEPS.find((s) => linear / s <= Math.max(2, linW / 70)) ?? STEPS[STEPS.length - 1];
  const ticks = [];
  ctx.strokeStyle = lineC;
  ctx.lineWidth = 1;
  for (const p of pieces) {
    if (p.gap) continue;
    for (let t = Math.ceil(p.t1 / step) * step; t <= p.t2; t += step) {
      const px = Math.round(x(t)) + 0.5;
      ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, rollH); ctx.stroke();
      ticks.push([t, px]);
    }
  }

  // Bars
  watches.forEach((w, i) => {
    const y = i * (ROW + GAP);
    ctx.fillStyle = color(w, 50);
    ctx.globalAlpha = 0.12;
    ctx.fillRect(0, y, cssW, ROW);
    ctx.globalAlpha = 1;
    ctx.fillStyle = color(w);
    const bars = [];
    for (const [a, b] of w.segs) {
      if (a < 1e12) continue; // compacted history has no wall-clock position
      const x1 = x(a), x2 = x(b ?? now);
      const bw = Math.max(x2 - x1, 1.5);
      ctx.fillRect(x1, y, bw, ROW);
      bars.push([a, b ?? now, x1, bw]);
    }
    // Round boundaries: a 1px dark tick in the stopwatch's own colour, kept inside the bar it
    // belongs to; skipped when the bar is too narrow to show both (the bar itself stays visible).
    ctx.fillStyle = color(w, 28);
    for (const l of w.laps) {
      if (l.at < 1e12) continue;
      const bar = bars.find(([a, b]) => l.at >= a && l.at <= b);
      if (!bar || bar[3] < 3) continue;
      const [, , x1, bw] = bar;
      const tx = Math.min(Math.max(x(l.at) - 0.5, x1), x1 + bw - 1);
      ctx.fillRect(tx, y, 1, ROW);
    }
  });

  // Hovered round: highlighted only on that stopwatch's own track — a light band over the
  // round's span with its bars darkened inside it, and edge ticks at round start / end.
  const hw = hoverRound && watches.find((w) => w.id === hoverRound.id);
  const hs = hw && roundSpan(hw, hoverRound.i, now);
  if (hs) {
    const y = watches.indexOf(hw) * (ROW + GAP);
    const x1 = x(hs[0]), x2 = Math.max(x(hs[1]), x1 + 1);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x1, y, x2 - x1, ROW);
    ctx.clip();
    ctx.fillStyle = color(hw, 50);
    ctx.globalAlpha = 0.3;
    ctx.fillRect(x1, y, x2 - x1, ROW);
    ctx.globalAlpha = 1;
    ctx.fillStyle = color(hw, 38);
    for (const [a, b] of hw.segs) {
      if (a < 1e12) continue;
      const bx = x(a);
      ctx.fillRect(bx, y, Math.max(x(b ?? now) - bx, 1.5), ROW);
    }
    ctx.fillStyle = color(hw, 28);
    ctx.fillRect(x1, y, 1, ROW);
    ctx.fillRect(x2 - 1, y, 1, ROW);
    ctx.restore();
  }

  // Collapsed gaps: blank band with a "||" break mark
  rollHits = [];
  ctx.fillStyle = mutedC;
  for (const p of pieces) {
    if (!p.gap) continue;
    ctx.clearRect(p.x1, 0, p.x2 - p.x1, rollH);
    // Lines sit on the band's edges, flush against the bars on either side.
    ctx.fillRect(Math.floor(p.x1), 0, 1, rollH);
    ctx.fillRect(Math.ceil(p.x2) - 1, 0, 1, rollH);
    const mid = (p.x1 + p.x2) / 2;
    rollHits.push({ l: mid - 14, r: mid + 14, key: p.key, expanded: false }); // finger-sized target
  }

  // Expanded gaps: faint tinted band with edge lines; tapping inside collapses it again.
  for (const g of open) {
    const x1 = x(g.g1), x2 = x(g.g2);
    ctx.globalAlpha = 0.08;
    ctx.fillRect(x1, 0, x2 - x1, rollH);
    ctx.globalAlpha = 0.5;
    ctx.fillRect(Math.floor(x1), 0, 1, rollH);
    if (g.g2 < now) ctx.fillRect(Math.ceil(x2) - 1, 0, 1, rollH);
    ctx.globalAlpha = 1;
    rollHits.push({ l: x1, r: x2, key: g.key, expanded: true });
  }

  // Hovered round on the time axis: tinted band + edge marks in the stopwatch's colour
  // (its start/end clock times are labelled below, before all other labels).
  let hx = null;
  if (hs) {
    const x1 = x(hs[0]), x2 = Math.max(x(hs[1]), x1 + 1);
    ctx.fillStyle = color(hw, 50);
    ctx.globalAlpha = 0.25;
    ctx.fillRect(x1, rollH, x2 - x1, AXIS);
    ctx.globalAlpha = 1;
    ctx.fillStyle = color(hw, 28);
    ctx.fillRect(x1, rollH, 1, AXIS);
    ctx.fillRect(x2 - 1, rollH, 1, AXIS);
    hx = [x1, x2];
  }

  // Labels: gap durations first (they matter most), then clock times where there's room.
  ctx.font = `10px ${css.getPropertyValue('--font')}`;
  ctx.textBaseline = 'top';
  const taken = [];
  const label = (text, cx, colour, clamp) => {
    const tw = ctx.measureText(text).width;
    let left = cx - tw / 2;
    if (clamp) left = Math.min(Math.max(left, 0), cssW - tw);
    else if (left < 0 || left + tw > cssW) return;
    if (taken.some(([l, r]) => left < r + 4 && left + tw > l - 4)) return;
    taken.push([left, left + tw]);
    ctx.fillStyle = colour;
    ctx.fillText(text, left, rollH + 2);
  };
  if (hx) {
    // Start/end of the hovered round: inside the band at its edges, or one combined label
    // ("start – end") centred on it when the band is too narrow for both.
    const a = clock(hs[0]), b = hs[1] >= now - 1 ? 'now' : clock(hs[1]);
    const place = (text, left) => {
      const tw = ctx.measureText(text).width;
      left = Math.min(Math.max(left, 0), cssW - tw);
      taken.push([left, left + tw]);
      ctx.fillText(text, left, rollH + 2);
    };
    ctx.font = `600 10px ${css.getPropertyValue('--font')}`;
    ctx.fillStyle = css.getPropertyValue('--text').trim();
    const wa = ctx.measureText(a).width, wb = ctx.measureText(b).width;
    if (hx[1] - hx[0] >= wa + wb + 12) {
      place(a, hx[0] + 3);
      place(b, hx[1] - 3 - wb);
    } else {
      const text = `${a} – ${b}`;
      place(text, (hx[0] + hx[1]) / 2 - ctx.measureText(text).width / 2);
    }
    ctx.font = `10px ${css.getPropertyValue('--font')}`;
  }
  for (const p of pieces) if (p.gap) label(fmtGap(p.len), (p.x1 + p.x2) / 2, mutedC, true);
  for (const g of open) label(`◂ ${fmtGap(g.len)} ▸`, (x(g.g1) + x(g.g2)) / 2, mutedC, true);
  const opts = step < 60_000 ? { hour: '2-digit', minute: '2-digit', second: '2-digit' } : { hour: '2-digit', minute: '2-digit' };
  for (const [t, px] of ticks) label(new Date(t).toLocaleTimeString([], opts), px, mutedC, false);

  // "Now" marker
  ctx.fillStyle = mutedC;
  ctx.fillRect(cssW - 1, 0, 1, rollH);
}

// ---------- loop ----------

// The roll's right edge ("now"). It only advances while something runs or when a frame is
// triggered by a change (start/stop/round/…); redraws for hover, gap toggles or resizing
// reuse it, so the timeline doesn't creep while you're just looking at it.
let rollTime = Date.now();
const rollNow = () => (watches.some(isRunning) ? Date.now() : rollTime);

function frame() {
  const now = Date.now();
  rollTime = now;
  updateTimes(now);
  drawRoll(now);
  rafId = watches.some(isRunning) ? requestAnimationFrame(frame) : 0;
}

function tick() {
  if (!rafId) frame();
}

// ---------- wiring ----------

onPress($('#add'), add);
onPress($('#stopAll'), pauseAll);
onPress($('#copyAll'), copyAll, { activation: true });
onPress($('#copyCmp'), copyCompare, { activation: true });

// ---------- theme: system → light → dark ----------
const THEME_KEY = 'stopwatches.theme';
const THEMES = {
  auto: { label: 'System', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/></svg>' },
  light: { label: 'Light', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/></svg>' },
  dark: { label: 'Dark', icon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>' },
};
let theme = 'auto';
try { theme = THEMES[localStorage.getItem(THEME_KEY)] ? localStorage.getItem(THEME_KEY) : 'auto'; } catch {}
const forcedTheme = params.get('theme');
if (THEMES[forcedTheme]) theme = forcedTheme; // ?theme=… for this visit only

function applyTheme() {
  const root = document.documentElement;
  if (theme === 'auto') delete root.dataset.theme;
  else root.dataset.theme = theme;
  const btn = $('#theme');
  const next = { auto: 'light', light: 'dark', dark: 'auto' }[theme];
  btn.innerHTML = THEMES[theme].icon;
  btn.title = `Theme: ${THEMES[theme].label} — click for ${THEMES[next].label}`;
  btn.setAttribute('aria-label', btn.title);
  // Browser/PWA chrome follows the paper colour.
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(root).getPropertyValue('--bg').trim());
  drawRoll(rollNow()); // the canvas reads its colours from CSS
}

onPress($('#theme'), () => {
  theme = { auto: 'light', light: 'dark', dark: 'auto' }[theme];
  if (!DEMO) try {
    if (theme === 'auto') localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch {}
  applyTheme();
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
applyTheme();
// Remember whether the comparison is open (per browser; purely a convenience).
try { $('#compare').open = DEMO || localStorage.getItem('stopwatches.compareOpen') === '1'; } catch {}
$('#compare').addEventListener('toggle', () => {
  if ($('#compare').open) fillCompare(Date.now());
  if (!DEMO) try { localStorage.setItem('stopwatches.compareOpen', $('#compare').open ? '1' : '0'); } catch {}
});
onPress($('#clear'), clearAll);
onPress($('#download'), downloadData, { activation: true });
onPress($('#open'), () => $('#file').click(), { activation: true });
$('#file').addEventListener('change', (e) => {
  openFile(e.target.files[0]);
  e.target.value = ''; // allow opening the same file again
});
// Drag & drop a downloaded file anywhere onto the window.
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
document.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
document.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  openFile(e.dataTransfer.files[0]);
});
window.addEventListener('resize', () => drawRoll(rollNow()));
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
window.addEventListener('storage', (e) => {
  if (e.key !== KEY || DEMO) return;
  state = load();
  watches = activeTab().watches;
  list.textContent = '';
  commit();
});
document.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'INPUT' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'c') { copyAll(); return; }
  // Use e.code so Shift+digit works on any keyboard layout (e.key would be "!", "\"", "+", …).
  const m = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
  if (m) {
    e.preventDefault();
    const k = +m[1];
    if (!ensure(k)) e.shiftKey ? lap(byNum(k)) : toggle(byNum(k));
    return;
  }
  // preventDefault so the "n" itself doesn't land in the newly focused name field.
  if (e.key === 'n' || e.key === '+') { e.preventDefault(); add(); }
  if (e.key === 'r') watches.filter(isRunning).forEach(lap);
});

if (DEMO) openRounds.add('demo2:2'); // show a round breakdown in the demo
renderList();
renderTabs();
tick();
if (state.tabs.some((t) => t.watches.length) && !DEMO) requestPersistence(false);
onPress($('#storageNote .dismiss'), () => { noteDismissed = true; updateStorageNote(); });

// ---------- updates ----------
// An installed app on Android stays alive in the background and is resumed, not reloaded, so
// it would never pick up a new version. Check for one whenever the app comes to the foreground,
// and when a new version has taken over, reload once (deferred while a text field is being
// edited). All data is in localStorage and running stopwatches are timestamps, so a reload
// loses nothing.
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller; // false on the very first install
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) reg.update().catch(() => {});
    });
  }).catch(() => {});
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    const go = () => {
      try { sessionStorage.setItem('tapp.updated', '1'); } catch {}
      location.reload();
    };
    const a = document.activeElement;
    if (a?.tagName === 'INPUT') a.addEventListener('blur', go, { once: true });
    else go();
  });
  try {
    if (sessionStorage.getItem('tapp.updated')) {
      sessionStorage.removeItem('tapp.updated');
      setTimeout(() => toast('Updated to the latest version'), 300);
    }
  } catch {}
}

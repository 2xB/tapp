'use strict';

// Each stopwatch: { id, name, hue, segs: [[start, end|null], ...], laps: [{ at, total }] }
// Elapsed time = sum of segment lengths; running if last segment has no end.
// A lap (round) stores its wall-clock time `at`, the elapsed `total` at that moment and an optional `name`.
// `cur` is the optional name of the round currently in progress.
const KEY = 'stopwatches.v1';
const $ = (s) => document.querySelector(s);
const list = $('#list');
const tpl = $('#item');
const canvas = $('#roll');
const ctx = canvas.getContext('2d');

let watches = load();
let rafId = 0;

function load() {
  let ws = [];
  try { ws = JSON.parse(localStorage.getItem(KEY)) || []; } catch {}
  ws.forEach((w, i) => { w.laps ||= []; w.cur ||= ''; w.num ??= i + 1; }); // older data: number by position
  ws.sort((a, b) => a.num - b.num);
  return ws;
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(watches));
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
const color = (w, l = 58) => `hsl(${w.hue} 70% ${l}%)`;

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

// Add, start, and put the cursor in the name field so the user can type a name right away.
function add() {
  const w = create();
  toggle(w);
  const input = list.querySelector(`[data-id="${w.id}"] .name`);
  input?.focus();
  input?.select();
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
  else { w.segs.push([now, null]); buzz(40); requestPersistence(true); }
  commit();
}

function lap(w) {
  if (!isRunning(w)) return;
  const now = Date.now();
  w.laps.push({ at: now, total: elapsed(w, now), name: w.cur || undefined });
  w.cur = '';
  buzz(15);
  commit();
}

function reset(w) {
  if ((elapsed(w, Date.now()) > 5000 || w.laps.length) && !confirm(`Reset “${w.name}”?`)) return;
  w.segs = isRunning(w) ? [[Date.now(), null]] : [];
  w.laps = [];
  w.cur = '';
  commit();
}

function remove(w) {
  if (elapsed(w, Date.now()) > 5000 && !confirm(`Delete “${w.name}”?`)) return;
  watches = watches.filter((x) => x !== w);
  commit();
}

function pauseAll() {
  const now = Date.now();
  watches.forEach((w) => { if (isRunning(w)) w.segs[w.segs.length - 1][1] = now; });
  commit();
}

function clearTimeline() {
  // Keep every total, but compact history into a [0, total] segment that has
  // no wall-clock position (so it isn't drawn) and restart the roll from now.
  const now = Date.now();
  watches.forEach((w) => {
    const run = isRunning(w);
    const t = elapsed(w, now);
    w.segs = t ? [[0, t]] : [];
    if (run) w.segs.push([now, null]);
    w.laps.forEach((l) => { l.at = 0; }); // keep rounds, drop their roll position
  });
  commit();
}

function commit() {
  save();
  renderList();
  tick();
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
      name.addEventListener('input', () => { w.name = name.value; save(); });
      name.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') name.blur();
        if (e.key === 'Escape') { name.value = w.name = before; name.blur(); }
      });
      name.addEventListener('blur', () => {
        const v = name.value.trim();
        name.value = w.name = v || `Stopwatch ${w.num}`;
        save();
      });
      li.querySelector('.toggle').addEventListener('click', () => toggle(w));
      li.querySelector('.lap').addEventListener('click', () => lap(w));
      li.querySelector('.copy').addEventListener('click', () => copyWatch(w));
      li.querySelector('.reset').addEventListener('click', () => reset(w));
      li.querySelector('.del').addEventListener('click', () => remove(w));
    }
    li.style.setProperty('--c', color(w));
    li.style.setProperty('--ink', `hsl(${w.hue} 80% 12%)`); // dark text on the filled button, readable for every hue
    li.querySelector('.num').textContent = w.num; // matches the number-key shortcut
    const run = isRunning(w);
    li.classList.toggle('running', run);
    li.querySelector('.toggle').textContent = run ? 'Stop' : (w.segs.length ? 'Resume' : 'Start');
    li.querySelector('.lap').disabled = !run;
    li.querySelector('.copy').disabled = !w.segs.length;
    renderLaps(w, li.querySelector('.laps'));
    if (list.children[i] !== li) list.insertBefore(li, list.children[i] ?? null);
  }
  $('#empty').hidden = watches.length > 0;
  updateStorageNote();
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
  input.addEventListener('input', () => { set(input.value.trim()); save(); });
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
function renderLaps(w, ol) {
  if (ol.contains(document.activeElement)) return; // don't yank a round name being edited
  ol.textContent = '';
  if (!w.laps.length) return;
  const splits = w.laps.map((l, i) => l.total - (i ? w.laps[i - 1].total : 0));
  const marks = splits.length > 1;
  const best = Math.min(...splits), worst = Math.max(...splits);
  const n = w.laps.length;
  ol.append(
    row('head', [span('', 'Round'), span('', 'Time'), span('', 'Total')]),
    row('current', [roundInput(`R${n + 1}`, w.cur, (v) => { w.cur = v; }), span('ct'), span('cT')]),
  );
  for (let i = n - 1; i >= 0; i--) {
    const l = w.laps[i];
    const cls = marks && splits[i] === best ? 'best' : marks && splits[i] === worst ? 'worst' : '';
    ol.append(row(cls, [
      roundInput(`R${i + 1}`, l.name, (v) => { l.name = v || undefined; }),
      span('t', fmt(splits[i])),
      span('T', fmt(l.total)),
    ]));
  }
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
  }
}

// ---------- piano roll ----------

const ROW = 6, GAP = 2, AXIS = 12, MIN_SPAN = 60_000;
const STEPS = [1, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200].map((s) => s * 1000);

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
  const panelC = css.getPropertyValue('--panel').trim();
  const mutedC = css.getPropertyValue('--muted').trim();

  // Time window: earliest real start (wall-clock) → now.
  let t0 = now;
  for (const w of watches) for (const [a] of w.segs) if (a > 1e12 && a < t0) t0 = a;
  const span = Math.max(now - t0, MIN_SPAN);
  t0 = now - span;
  const x = (t) => ((t - t0) / span) * cssW;
  const rollH = rows * (ROW + GAP);

  // Grid + labels
  const step = STEPS.find((s) => span / s <= Math.max(2, cssW / 70)) ?? STEPS[STEPS.length - 1];
  ctx.font = '9px system-ui, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillStyle = mutedC;
  ctx.strokeStyle = lineC;
  ctx.lineWidth = 1;
  for (let t = Math.ceil(t0 / step) * step; t <= now; t += step) {
    const px = Math.round(x(t)) + 0.5;
    ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, rollH); ctx.stroke();
    const d = new Date(t);
    const label = step < 60_000
      ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      : d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const tw = ctx.measureText(label).width;
    if (px + tw / 2 < cssW && px - tw / 2 > 0) ctx.fillText(label, px - tw / 2, rollH + 2);
  }

  // Bars
  watches.forEach((w, i) => {
    const y = i * (ROW + GAP);
    ctx.fillStyle = color(w, 50);
    ctx.globalAlpha = 0.12;
    ctx.fillRect(0, y, cssW, ROW);
    ctx.globalAlpha = 1;
    ctx.fillStyle = color(w);
    for (const [a, b] of w.segs) {
      if (a < 1e12) continue; // compacted history has no wall-clock position
      const x1 = x(a), x2 = x(b ?? now);
      ctx.fillRect(x1, y, Math.max(x2 - x1, 1.5), ROW);
    }
    // Round boundaries: a thin notch cut into the bar.
    ctx.fillStyle = panelC;
    for (const l of w.laps) {
      if (l.at < 1e12) continue;
      ctx.fillRect(x(l.at) - 0.75, y, 1.5, ROW);
    }
  });

  // "Now" marker
  ctx.fillStyle = mutedC;
  ctx.fillRect(cssW - 1, 0, 1, rollH);
}

// ---------- loop ----------

function frame() {
  const now = Date.now();
  updateTimes(now);
  drawRoll(now);
  rafId = watches.some(isRunning) ? requestAnimationFrame(frame) : 0;
}

function tick() {
  if (!rafId) frame();
}

// ---------- wiring ----------

$('#add').addEventListener('click', add);
$('#stopAll').addEventListener('click', pauseAll);
$('#copyAll').addEventListener('click', copyAll);
$('#clear').addEventListener('click', clearTimeline);
window.addEventListener('resize', () => drawRoll(Date.now()));
document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
window.addEventListener('storage', (e) => { if (e.key === KEY) { watches = load(); list.textContent = ''; commit(); } });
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

renderList();
tick();
if (watches.length) requestPersistence(false);
$('#storageNote .dismiss').addEventListener('click', () => { noteDismissed = true; updateStorageNote(); });

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

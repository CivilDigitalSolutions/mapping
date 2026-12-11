// The time bar: a see-through strip on the right of the map with the data's
// times down it, earliest at the top. Turned on with "Time window" in the top
// bar, it limits the map (and everything else) to a window of time, one hour
// to start with, shown as a band on the bar.
//
//  - Scroll the mouse wheel over the bar to move the window (down = later);
//    one notch moves it a quarter of its length.
//  - Drag the band, or click the bar to centre the window there.
//  - + and − make the window bigger or smaller, around its middle.
//  - With the band focused: arrow keys move a quarter, Page Up / Page Down a
//    whole window, Home / End go to either end, + and − change the size.
//
// The bar spans the visible data that passes the filter, and the window can't
// leave it. It's hidden during replay, which plays everything the filter shows.

import { displayTimeZone, formatShort } from './dates.js';
import { activeWindow, drawnWindowKey, onReplayToggle, refreshAll, replay, timeBarRange } from './mapview.js';
import { updateFilterSummary } from './filter-ui.js';
import { hooks, onChange, prefs, savePrefs } from './state.js';
import { clampStart, effectiveSpan, niceTicks, resize, spanChoices, spanIndex, spanLabel, spanWords } from './timewindow.js';
import { $, announce } from './util.js';

const bar = $('#timebar');
const btn = $('#btn-timebar');
const track = $('#tb-track');
const band = $('#tb-window');
const ticksEl = $('#tb-ticks');
const plus = $('#tb-plus');
const minus = $('#tb-minus');
const spanOut = $('#tb-span');
const fromOut = $('#tb-from');
const toOut = $('#tb-to');

const win = () => prefs.timeWindow;
let range = null;   // { min, max } the bar spans, or null when nothing in view has a time

// ------------------------------------------------------------------ labels

let fmtCache = { zone: null };
function formatters() {
  const zone = displayTimeZone();
  if (fmtCache.zone !== zone) {
    const make = (opts) => { try { return new Intl.DateTimeFormat(undefined, { ...opts, timeZone: zone }); } catch { return new Intl.DateTimeFormat(undefined, opts); } };
    fmtCache = { zone, time: make({ hour: '2-digit', minute: '2-digit' }), day: make({ day: 'numeric', month: 'short' }), month: make({ month: 'short', year: 'numeric' }) };
  }
  return fmtCache;
}

function drawTicks() {
  ticksEl.textContent = '';
  if (!range || range.max <= range.min) return;
  const h = track.clientHeight || 300;
  const ticks = niceTicks(range.min, range.max, Math.max(2, Math.floor(h / 34)), displayTimeZone());
  const f = formatters();
  const longSpan = range.max - range.min > 120 * 86400000;
  const frag = document.createDocumentFragment();
  for (const tk of ticks) {
    const el = document.createElement('span');
    el.className = `tb-tick${tk.day ? ' tb-day' : ''}`;
    el.style.top = `${((tk.t - range.min) / (range.max - range.min)) * 100}%`;
    el.textContent = !tk.day ? f.time.format(tk.t) : longSpan ? f.month.format(tk.t) : f.day.format(tk.t);
    frag.appendChild(el);
  }
  ticksEl.appendChild(frag);
}

// ------------------------------------------------------------------ showing the window

function bounds() {
  if (!range) return null;
  const len = effectiveSpan(win().span, range);
  const from = clampStart(win().start, win().span, range);
  return { from, to: from + len };
}

function drawBand() {
  const b = bounds();
  const extent = range ? range.max - range.min : 0;
  band.hidden = !b;
  if (b) {
    band.style.top = extent ? `${((b.from - range.min) / extent) * 100}%` : '0%';
    band.style.height = extent ? `${Math.max(((b.to - b.from) / extent) * 100, 0)}%` : '100%';
    fromOut.textContent = formatShort(b.from, true);
    toOut.textContent = formatShort(b.to, true);
    band.setAttribute('aria-valuemin', String(range.min));
    band.setAttribute('aria-valuemax', String(Math.max(range.min, range.max - (b.to - b.from))));
    band.setAttribute('aria-valuenow', String(b.from));
    band.setAttribute('aria-valuetext', `${spanWords(win().span && win().span < extent ? win().span : 0)}: ${formatShort(b.from, true)} to ${formatShort(b.to, true)}`);
  } else {
    fromOut.textContent = 'No times in view';
    toOut.textContent = '';
  }
  const choices = spanChoices(range);
  const i = spanIndex(win().span, range);
  spanOut.textContent = spanLabel(choices[i]);
  minus.disabled = !range || i <= 0;
  plus.disabled = !range || i >= choices.length - 1;
  bar.classList.toggle('is-whole', !!range && !choices[i]);
}

// ------------------------------------------------------------------ changing the window

let applyFrame = 0;
let announceTimer = 0;
/** Redraw the map for the window: at most once a frame, however fast the wheel turns. */
function scheduleApply({ speak = true } = {}) {
  if (!applyFrame) {
    applyFrame = requestAnimationFrame(() => {
      applyFrame = 0;
      apply();
    });
  }
  if (speak) {
    clearTimeout(announceTimer);
    announceTimer = setTimeout(() => {
      const b = activeWindow();
      if (b) announce(`Showing ${formatShort(b.from, true)} to ${formatShort(b.to, true)}.`);
      else if (win().on && range) announce('Time window covers the whole span.');
    }, 700);
  }
}

function windowKey() {
  const b = activeWindow();
  return b ? `${b.from}-${b.to}` : '';
}

function apply() {
  savePrefs();
  refreshAll(); // redraws every dataset; the panel then updates through onChange
}

/** Set the window's start (clamped to the data) and redraw. */
function moveTo(start) {
  if (!range) return;
  const s = clampStart(start, win().span, range);
  if (s === win().start) return;
  win().start = s;
  drawBand();
  scheduleApply();
}

function moveBy(ms) {
  if (!range) return;
  moveTo(clampStart(win().start, win().span, range) + ms);
}

function changeSize(dir) {
  if (!range) return;
  const next = resize(win(), dir, range);
  if (next.span === win().span && next.start === win().start) return;
  Object.assign(win(), next);
  drawBand();
  scheduleApply();
}

function quarter() { return effectiveSpan(win().span, range) / 4; }

// ------------------------------------------------------------------ on and off

function setOn(on) {
  if (on === win().on) return;
  win().on = on;
  if (on) {
    readRange();
    if (range) win().start = clampStart(win().start ?? range.min, win().span, range);
  }
  btn.setAttribute('aria-pressed', String(on));
  showBar();
  apply();
  if (on) {
    band.focus({ preventScroll: true });
    const b = activeWindow();
    announce(`Time window on${b ? `: ${formatShort(b.from, true)} to ${formatShort(b.to, true)}` : ''}. Scroll over the bar or use the arrow keys to move through time, and plus or minus to change the size.`);
  } else {
    btn.focus();
    announce('Time window off. Showing all times.');
  }
}

function showBar() {
  bar.hidden = !win().on || replay.active;
  document.body.classList.toggle('has-timebar', !bar.hidden);
  if (!bar.hidden) { drawTicks(); drawBand(); }
}

/** Work out the range again, and keep the window inside it. */
function readRange() {
  range = timeBarRange();
  if (range && win().start !== null) win().start = clampStart(win().start, win().span, range);
}

/** After data, the filter or visibility change: update the bar, and redraw if the window moved. */
function update() {
  btn.disabled = replay.active || !replay.hasTimedData();
  btn.setAttribute('aria-pressed', String(win().on));
  if (!win().on) { bar.hidden = true; document.body.classList.remove('has-timebar'); return; }
  readRange();
  showBar();
  if (windowKey() !== drawnWindowKey()) scheduleApply({ speak: false }); // only redraw when the window really moved
}

// ------------------------------------------------------------------ pointer, wheel and keys

function timeAtY(clientY) {
  const r = track.getBoundingClientRect();
  const f = Math.min(Math.max((clientY - r.top) / (r.height || 1), 0), 1);
  return range.min + f * (range.max - range.min);
}

bar.addEventListener('wheel', (e) => {
  e.preventDefault(); // the page and map don't scroll or zoom while the pointer is over the bar
  if (!range) return;
  const px = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 800 : e.deltaY;
  // One notch of a mouse wheel (about 100px) moves a quarter of the window; touchpads glide
  moveBy((px / 100) * quarter());
}, { passive: false });

let drag = null;
track.addEventListener('pointerdown', (e) => {
  if (!range || e.button !== 0) return;
  e.preventDefault();
  const len = effectiveSpan(win().span, range);
  if (e.target !== band) moveTo(timeAtY(e.clientY) - len / 2); // jump: centre the window here
  drag = { id: e.pointerId, y: e.clientY, start: clampStart(win().start, win().span, range) };
  track.setPointerCapture(e.pointerId);
  bar.classList.add('is-dragging');
  band.focus({ preventScroll: true });
});
track.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const h = track.getBoundingClientRect().height || 1;
  moveTo(drag.start + ((e.clientY - drag.y) / h) * (range.max - range.min));
});
const endDrag = (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  drag = null;
  bar.classList.remove('is-dragging');
};
track.addEventListener('pointerup', endDrag);
track.addEventListener('pointercancel', endDrag);

band.addEventListener('keydown', (e) => {
  if (!range) return;
  const len = effectiveSpan(win().span, range);
  const keys = {
    ArrowDown: () => moveBy(quarter()),
    ArrowRight: () => moveBy(quarter()),
    ArrowUp: () => moveBy(-quarter()),
    ArrowLeft: () => moveBy(-quarter()),
    PageDown: () => moveBy(len),
    PageUp: () => moveBy(-len),
    Home: () => moveTo(range.min),
    End: () => moveTo(range.max),
    '+': () => changeSize(1),
    '=': () => changeSize(1),
    '-': () => changeSize(-1),
  };
  const fn = keys[e.key];
  if (!fn) return;
  e.preventDefault();
  e.stopPropagation(); // keep the map from panning or zooming too
  fn();
});

plus.addEventListener('click', () => { changeSize(1); announce(`Time window ${spanWords(spanChoices(range)[spanIndex(win().span, range)])}.`); });
minus.addEventListener('click', () => { changeSize(-1); announce(`Time window ${spanWords(spanChoices(range)[spanIndex(win().span, range)])}.`); });
$('#tb-close').addEventListener('click', () => setOn(false));
btn.addEventListener('click', () => setOn(!win().on));
bar.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOn(false); } });

// The labels depend on the bar's height
new ResizeObserver(() => { if (!bar.hidden) drawTicks(); }).observe(track);

onChange(update);
onReplayToggle(update);
hooks.visibility = update;

/** Called once the saved data has been drawn. */
export function initTimeBar() {
  update();
  updateFilterSummary();
}

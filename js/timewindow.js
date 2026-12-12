// The time window: a stretch of time (one hour to start with) that limits the
// map to the points recorded within it. It's moved along with the time bar on
// the right of the map (see timebar.js), and works on top of the filter: the
// bar spans only the times the filter lets through, and the window narrows
// those further. Points without a time aren't affected by it.
//
// This module is the arithmetic: window sizes, keeping the window inside the
// data, which points it shows and where the bar's labels go.

import { wallClock, wallToUtc } from './dates.js';

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** The window sizes + and − step through, smallest first. After the last comes "the whole span" (0). */
export const SPANS = [5 * MIN, 15 * MIN, 30 * MIN, HOUR, 3 * HOUR, 6 * HOUR, 12 * HOUR, DAY, 7 * DAY];

/** on: whether the window is in use; span: its length in ms (0 = the whole span); start: epoch ms, or null before first use. */
export const DEFAULT_WINDOW = { on: false, span: HOUR, start: null };

/** Fill in and check saved window settings. */
export function cleanWindow(w) {
  const out = { ...DEFAULT_WINDOW };
  if (w && typeof w === 'object') {
    if (typeof w.on === 'boolean') out.on = w.on;
    if (w.span === 0 || SPANS.includes(w.span)) out.span = w.span;
    if (Number.isFinite(w.start)) out.start = w.start;
  }
  return out;
}

/** "5 min", "1 hr", "12 hr", "1 day", "1 week", "Whole span". */
export function spanLabel(span) {
  if (!span) return 'Whole span';
  if (span >= 7 * DAY && span % (7 * DAY) === 0) { const n = span / (7 * DAY); return `${n} week${n === 1 ? '' : 's'}`; }
  if (span >= DAY && span % DAY === 0) { const n = span / DAY; return `${n} day${n === 1 ? '' : 's'}`; }
  if (span >= HOUR && span % HOUR === 0) return `${span / HOUR} hr`;
  return `${Math.round(span / MIN)} min`;
}

/** The same as spanLabel, in words for screen readers ("1 hour", "30 minutes"). */
export function spanWords(span) {
  if (!span) return 'the whole span';
  const label = spanLabel(span);
  if (label === '1 hr') return '1 hour';
  return label.replace(/ hr$/, ' hours').replace(/ min$/, ' minutes');
}

/** The window length that actually applies: a span as long as the data (or "whole") covers all of it. */
export function effectiveSpan(span, range) {
  if (!range) return 0;
  const extent = range.max - range.min;
  return !span || span >= extent ? extent : span;
}

/** Keep the window inside the data: its start between the first time and (last time − span). */
export function clampStart(start, span, range) {
  if (!range) return start;
  const s = effectiveSpan(span, range);
  const hi = range.max - s;
  if (!Number.isFinite(start)) return range.min;
  return Math.min(Math.max(start, range.min), hi);
}

/** The sizes on offer for data spanning `range`: those shorter than it, then the whole span (0). */
export function spanChoices(range) {
  const extent = range ? range.max - range.min : 0;
  return [...SPANS.filter((s) => s < extent), 0];
}

/** Position of `span` in spanChoices(range). A size too big for the data counts as the whole span. */
export function spanIndex(span, range) {
  const list = spanChoices(range);
  if (!span) return list.length - 1;
  const i = list.indexOf(span);
  if (i >= 0) return i;
  const bigger = list.findIndex((s) => s && s > span);
  return bigger >= 0 ? bigger : list.length - 1;
}

/** The next size up (dir 1) or down (dir −1), stopping at either end. */
export function stepSpan(span, dir, range) {
  const list = spanChoices(range);
  const i = Math.min(Math.max(spanIndex(span, range) + dir, 0), list.length - 1);
  return list[i];
}

/**
 * Resize the window around its middle, so what you're looking at stays in view.
 * Returns { span, start }.
 */
export function resize(win, dir, range) {
  const span = stepSpan(win.span, dir, range);
  if (!range) return { span, start: win.start };
  const oldLen = effectiveSpan(win.span, range);
  const mid = clampStart(win.start, win.span, range) + oldLen / 2;
  const newLen = effectiveSpan(span, range);
  return { span, start: clampStart(mid - newLen / 2, span, range) };
}

/** { from, to } of the window (both included), or null when it covers everything. */
export function windowBounds(win, range) {
  if (!win || !win.on || !range) return null;
  const len = effectiveSpan(win.span, range);
  if (len >= range.max - range.min) return null; // the whole span: nothing is left out
  const from = clampStart(win.start, win.span, range);
  return { from, to: from + len };
}

/**
 * Which of a dataset's points are inside the window bounds (1 = shown), or null when
 * none are left out. Points without a time are always shown.
 */
export function windowMask(ds, bounds) {
  if (!bounds) return null;
  const pts = ds.points;
  const mask = new Uint8Array(pts.length);
  let all = true;
  for (let i = 0; i < pts.length; i++) {
    const t = pts[i].t;
    const ok = t === null || t === undefined || (t >= bounds.from && t <= bounds.to);
    mask[i] = ok ? 1 : 0;
    if (!ok) all = false;
  }
  return all ? null : mask;
}

/** Both masks together (a point must pass each). Either can be null, meaning "all shown". */
export function combineMasks(a, b) {
  if (!a) return b;
  if (!b) return a;
  const out = new Uint8Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] & b[i];
  return out;
}

/** Earliest and latest time among a dataset's points that pass `mask`, or null if none have a time. */
export function maskedTimeRange(ds, mask) {
  let min = Infinity, max = -Infinity;
  ds.points.forEach((p, i) => {
    if (p.t === null || p.t === undefined || (mask && !mask[i])) return;
    if (p.t < min) min = p.t;
    if (p.t > max) max = p.t;
  });
  return min <= max ? { min, max } : null;
}

/** The span covering every range given (nulls skipped), or null. */
export function unionRange(ranges) {
  let min = Infinity, max = -Infinity;
  for (const r of ranges) if (r) { if (r.min < min) min = r.min; if (r.max > max) max = r.max; }
  return min <= max ? { min, max } : null;
}

// Gaps between labels on the bar: minutes up to 12 hours, then days, then months
const TICK_STEPS = [
  ...[1, 2, 5, 10, 15, 30, 60, 120, 180, 360, 720].map((n) => ({ unit: 'min', n, ms: n * MIN })),
  ...[1, 2, 7, 14].map((n) => ({ unit: 'day', n, ms: n * DAY })),
  ...[1, 3, 6, 12, 24, 60, 120].map((n) => ({ unit: 'month', n, ms: n * 30.44 * DAY })),
];

/**
 * Times for the labels along the bar, at round wall-clock times in `zone`, with no
 * more than `maxTicks` of them. Each is { t, day } where `day` marks a midnight
 * (labelled with the date rather than the time).
 */
export function niceTicks(min, max, maxTicks, zone) {
  if (!(max > min) || maxTicks < 1) return [];
  const extent = max - min;
  const step = TICK_STEPS.find((s) => extent / s.ms <= maxTicks) || TICK_STEPS[TICK_STEPS.length - 1];
  const w = wallClock(min, zone);
  const baseMonth = w.mo - (w.mo % Math.min(step.n, 12)); // months count from January, so labels land on round values
  const at = (k) => {
    if (step.unit === 'min') return wallToUtc(w.y, w.mo, w.d, 0, k * step.n, 0, 0, zone); // minutes count from midnight
    if (step.unit === 'day') return wallToUtc(w.y, w.mo, w.d + k * step.n, 0, 0, 0, 0, zone);
    return wallToUtc(w.y, baseMonth + k * step.n, 1, 0, 0, 0, 0, zone);
  };
  let k = 0;
  const out = [];
  for (let guard = 0; guard < 5000 && out.length <= maxTicks + 1; guard++, k++) {
    const t = at(k);
    if (t > max) break;
    if (t < min) continue;
    const c = wallClock(t, zone);
    out.push({ t, day: c.h === 0 && c.mi === 0 });
  }
  return out;
}

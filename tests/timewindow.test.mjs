// The time window's arithmetic: sizes, keeping it inside the data, masks and bar labels.
// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SPANS, DEFAULT_WINDOW, cleanWindow, spanLabel, spanWords, effectiveSpan, clampStart, spanChoices, stepSpan,
  resize, windowBounds, windowMask, combineMasks, maskedTimeRange, unionRange, niceTicks,
} from '../js/timewindow.js';

const MIN = 60000, HOUR = 60 * MIN, DAY = 24 * HOUR;
const T0 = Date.UTC(2024, 2, 14, 8, 0); // 14 Mar 2024 08:00 UTC
const range = { min: T0, max: T0 + 6 * HOUR + 30 * MIN };

test('defaults: off, one hour', () => {
  assert.deepEqual(DEFAULT_WINDOW, { on: false, span: HOUR, start: null });
  assert.deepEqual(cleanWindow(undefined), DEFAULT_WINDOW);
  assert.deepEqual(cleanWindow({ on: true, span: 15 * MIN, start: T0 }), { on: true, span: 15 * MIN, start: T0 });
  assert.deepEqual(cleanWindow({ on: 'yes', span: 1234, start: 'soon' }), DEFAULT_WINDOW, 'odd saved values are replaced');
  assert.equal(cleanWindow({ span: 0 }).span, 0, 'the whole span is kept');
});

test('size labels', () => {
  assert.deepEqual(SPANS.map(spanLabel), ['5 min', '15 min', '30 min', '1 hr', '3 hr', '6 hr', '12 hr', '1 day', '1 week']);
  assert.equal(spanLabel(0), 'Whole span');
  assert.equal(spanWords(HOUR), '1 hour');
  assert.equal(spanWords(3 * HOUR), '3 hours');
  assert.equal(spanWords(30 * MIN), '30 minutes');
  assert.equal(spanWords(0), 'the whole span');
});

test('the window stays inside the data', () => {
  assert.equal(clampStart(T0 - DAY, HOUR, range), range.min);
  assert.equal(clampStart(range.max, HOUR, range), range.max - HOUR, 'the end of the window stops at the last time');
  assert.equal(clampStart(T0 + HOUR, HOUR, range), T0 + HOUR);
  assert.equal(clampStart(null, HOUR, range), range.min, 'first use starts at the beginning');
  assert.equal(clampStart(T0 + HOUR, DAY, range), range.min, 'a window longer than the data covers all of it');
  assert.equal(effectiveSpan(0, range), range.max - range.min);
  assert.equal(effectiveSpan(DAY, range), range.max - range.min);
});

test('+ and − step through the sizes, up to the whole span', () => {
  assert.deepEqual(spanChoices(range), [5 * MIN, 15 * MIN, 30 * MIN, HOUR, 3 * HOUR, 6 * HOUR, 0]);
  assert.equal(stepSpan(HOUR, 1, range), 3 * HOUR);
  assert.equal(stepSpan(HOUR, -1, range), 30 * MIN);
  assert.equal(stepSpan(6 * HOUR, 1, range), 0, 'after the largest size that fits comes the whole span');
  assert.equal(stepSpan(0, 1, range), 0, 'and it stops there');
  assert.equal(stepSpan(5 * MIN, -1, range), 5 * MIN, 'and stops at 5 minutes');
  assert.equal(stepSpan(DAY, -1, range), 6 * HOUR, 'a saved size too big for this data counts as the whole span');
});

test('resizing keeps the middle of the window in place', () => {
  const r = resize({ span: HOUR, start: T0 + 2 * HOUR }, -1, range);
  assert.deepEqual(r, { span: 30 * MIN, start: T0 + 2 * HOUR + 15 * MIN });
  const big = resize({ span: HOUR, start: T0 + 2 * HOUR }, 1, range);
  assert.deepEqual(big, { span: 3 * HOUR, start: T0 + HOUR });
  const edge = resize({ span: HOUR, start: range.max - HOUR }, 1, range);
  assert.equal(edge.start, range.max - 3 * HOUR, 'but not past the end of the data');
});

test('bounds: only while on, and not when the window covers everything', () => {
  assert.equal(windowBounds({ on: false, span: HOUR, start: T0 }, range), null);
  assert.deepEqual(windowBounds({ on: true, span: HOUR, start: T0 + HOUR }, range), { from: T0 + HOUR, to: T0 + 2 * HOUR });
  assert.equal(windowBounds({ on: true, span: 0, start: T0 }, range), null);
  assert.equal(windowBounds({ on: true, span: HOUR, start: T0 }, null), null);
});

test('mask: points inside the window, and every point without a time', () => {
  const ds = { points: [{ t: T0 }, { t: T0 + 30 * MIN }, { t: T0 + HOUR }, { t: T0 + 2 * HOUR }, { t: null }] };
  assert.deepEqual([...windowMask(ds, { from: T0 + 30 * MIN, to: T0 + HOUR })], [0, 1, 1, 0, 1]);
  assert.equal(windowMask(ds, { from: T0 - DAY, to: T0 + DAY }), null, 'nothing left out');
  assert.equal(windowMask(ds, null), null);
});

test('masks combine, and ranges follow them', () => {
  const a = Uint8Array.from([1, 1, 0, 1]), b = Uint8Array.from([0, 1, 1, 1]);
  assert.deepEqual([...combineMasks(a, b)], [0, 1, 0, 1]);
  assert.equal(combineMasks(null, b), b);
  assert.equal(combineMasks(a, null), a);
  assert.equal(combineMasks(null, null), null);
  const ds = { points: [{ t: T0 + HOUR }, { t: null }, { t: T0 }, { t: T0 + 3 * HOUR }] };
  assert.deepEqual(maskedTimeRange(ds, null), { min: T0, max: T0 + 3 * HOUR });
  assert.deepEqual(maskedTimeRange(ds, Uint8Array.from([1, 1, 0, 0])), { min: T0 + HOUR, max: T0 + HOUR });
  assert.equal(maskedTimeRange({ points: [{ t: null }] }, null), null);
  assert.deepEqual(unionRange([null, { min: 5, max: 9 }, { min: 2, max: 6 }]), { min: 2, max: 9 });
  assert.equal(unionRange([null]), null);
});

test('bar labels land on round times, and midnights are marked', () => {
  const ticks = niceTicks(T0 + 7 * MIN, T0 + 6 * HOUR, 14, 'UTC');
  assert.deepEqual(ticks.map((tk) => new Date(tk.t).toISOString().slice(11, 16)),
    ['08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '13:00', '13:30', '14:00']);
  const days = niceTicks(T0, T0 + 3 * DAY, 8, 'UTC');
  assert.ok(days.length <= 8);
  assert.ok(days.some((tk) => tk.day), 'midnight is a day label');
  for (const tk of days.filter((d) => d.day)) assert.equal(new Date(tk.t).toISOString().slice(11, 16), '00:00');
  // In London the clocks went forward on 31 Mar 2024: labels stay on the hour of local time
  const bst = niceTicks(Date.UTC(2024, 2, 31, 0, 0), Date.UTC(2024, 2, 31, 4, 0), 6, 'Europe/London');
  assert.ok(bst.length >= 3);
  for (const tk of bst) assert.equal(new Date(tk.t).getUTCMinutes(), 0);
  const months = niceTicks(Date.UTC(2023, 0, 10), Date.UTC(2024, 11, 1), 10, 'UTC');
  assert.ok(months.length >= 4 && months.length <= 10);
  for (const tk of months) assert.equal(new Date(tk.t).getUTCDate(), 1);
  assert.deepEqual(niceTicks(T0, T0, 5, 'UTC'), []);
});

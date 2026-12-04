// Splitting points into a new dataset.
// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insidePolygon, splitName, splitPoints, splitStyle } from '../js/split.js';

const PALETTE = ['#a', '#b', '#c', '#d'];
const SHAPES = ['circle', 'square', 'pin'];

test('the new dataset gets a name that is not taken', () => {
  assert.equal(splitName('Van A', ['Van A']), 'Van A (split)');
  assert.equal(splitName('Van A', ['Van A', 'Van A (split)']), 'Van A (split 2)');
  assert.equal(splitName('Van A', ['Van A (split)', 'Van A (split 2)']), 'Van A (split 3)');
});

test('the new dataset gets an unused colour and the next shape', () => {
  const style = { color: '#a', shape: 'circle', size: 30 };
  const s = splitStyle(style, [{ style: { color: '#a' } }, { style: { color: '#b' } }], PALETTE, SHAPES);
  assert.equal(s.color, '#c');
  assert.equal(s.shape, 'square');
  assert.equal(s.size, 30, 'other style settings are kept');
  assert.equal(style.color, '#a', "the original's style is not changed");
  // Every colour taken: the next one round the palette
  const all = PALETTE.map((c) => ({ style: { color: c } }));
  assert.equal(splitStyle({ color: '#d', shape: 'pin' }, all, PALETTE, SHAPES).color, '#a');
  assert.equal(splitStyle({ color: '#d', shape: 'pin' }, all, PALETTE, SHAPES).shape, 'circle');
  // A custom colour not in the palette
  assert.equal(splitStyle({ color: '#123456', shape: 'circle' }, [], PALETTE, SHAPES).color, '#a');
});

test('splitting keeps file order and refuses to empty the dataset', () => {
  const points = Array.from({ length: 20 }, (_, i) => ({ lat: i, lon: 0 }));
  const ds = { points };
  const chosen = new Set(points.slice(10).reverse());
  const r = splitPoints(ds, chosen);
  assert.deepEqual(r.keep, points.slice(0, 10));
  assert.deepEqual(r.move, points.slice(10));
  assert.match(splitPoints(ds, new Set()).error, /Select some points/);
  assert.match(splitPoints(ds, new Set(points)).error, /every point/);
});

test('point in polygon', () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  assert.equal(insidePolygon([5, 5], square), true);
  assert.equal(insidePolygon([15, 5], square), false);
  // A C shape: the gap in the middle is outside
  const c = [[0, 0], [10, 0], [10, 3], [3, 3], [3, 7], [10, 7], [10, 10], [0, 10]];
  assert.equal(insidePolygon([1, 5], c), true);
  assert.equal(insidePolygon([6, 5], c), false);
});

// Annotations are typed in by hand and can arrive in a project file, so every
// value is checked before it is drawn (the text and colour end up inside an SVG).
// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANNO_DEFAULT_COLOR, MAX_ANNOTATIONS, MAX_RING, MAX_TEXT,
  annoBounds, annoSummary, cleanAnnotation, cleanAnnotations,
} from '../js/annotations.js';
import { readProject } from '../js/project.js';

const label = (over = {}) => ({ kind: 'label', at: { lat: 51.5, lon: -0.1 }, text: 'Gate', ...over });
const arrow = (over = {}) => ({ kind: 'arrow', from: { lat: 51.5, lon: -0.1 }, to: { lat: 51.6, lon: 0.1 }, ...over });
const area = (over = {}) => ({ kind: 'area', ring: [{ lat: 51, lon: -1 }, { lat: 52, lon: -1 }, { lat: 52, lon: 0 }], ...over });

test('annotations: only values the app understands get through', () => {
  // A colour is the one value that could break out of the markup around it
  assert.equal(cleanAnnotation(label({ color: '#abc' })).color, ANNO_DEFAULT_COLOR, 'short hex refused');
  assert.equal(cleanAnnotation(label({ color: 'red;background:url(x)' })).color, ANNO_DEFAULT_COLOR);
  assert.equal(cleanAnnotation(label({ color: '#000"><script>x</script>' })).color, ANNO_DEFAULT_COLOR);
  assert.equal(cleanAnnotation(label({ color: '#AbCdEf' })).color, '#AbCdEf', 'a real hex colour is kept');

  // Text stays text: it is kept verbatim and escaped where it is drawn
  assert.equal(cleanAnnotation(label({ text: '  Gate left open \n' })).text, 'Gate left open', 'trimmed');
  assert.equal(cleanAnnotation(label({ text: 'one\ntwo\ttitle' })).text, 'one two title', 'laid out on one line');
  assert.equal(cleanAnnotation(label({ text: 'x'.repeat(500) })).text.length, MAX_TEXT, 'long text cut short');
  assert.equal(cleanAnnotation(label({ text: 42 })), null, 'a label needs words, and a number is not text');
  assert.equal(cleanAnnotation(label({ text: '   ' })), null, 'a label of only spaces says nothing');

  assert.equal(cleanAnnotation(null), null);
  assert.equal(cleanAnnotation({ kind: 'spell' }), null, 'unknown kind refused');
  assert.equal(cleanAnnotation({ ...label(), kind: 'LABEL' }), null, 'kind is case sensitive');
  assert.equal(cleanAnnotation(label({ id: { toString: 1 } })).id.length > 0, true, 'a damaged id is replaced');
  assert.equal(cleanAnnotation(label({ id: 'x'.repeat(99) })).id.length <= 32, true, 'a huge id is replaced');
});

test('annotations: positions have to be real places', () => {
  assert.equal(cleanAnnotation(label({ at: { lat: 95, lon: 0 } })), null, 'latitude past the pole');
  assert.equal(cleanAnnotation(label({ at: { lat: 0, lon: 200 } })), null, 'longitude past the date line');
  assert.equal(cleanAnnotation(label({ at: { lat: 'nope', lon: 0 } })), null);
  assert.equal(cleanAnnotation(label({ at: null })), null);
  // Numbers as text are fine: they come back from JSON that way
  assert.deepEqual(cleanAnnotation(label({ at: { lat: '51.5', lon: '-0.1' } })).at, { lat: 51.5, lon: -0.1 });
  // A label written flat, without an `at`, still works
  assert.deepEqual(cleanAnnotation({ kind: 'label', lat: 1, lon: 2, text: 'x' }).at, { lat: 1, lon: 2 });
});

test('annotations: an arrow needs two different ends', () => {
  const a = cleanAnnotation(arrow({ text: 'the van turned here' }));
  assert.deepEqual(a.from, { lat: 51.5, lon: -0.1 });
  assert.deepEqual(a.to, { lat: 51.6, lon: 0.1 });
  assert.equal(cleanAnnotation(arrow({ to: null })), null, 'no end to point at');
  assert.equal(cleanAnnotation(arrow({ to: { lat: 51.5, lon: -0.1 } })), null, 'an arrow of no length has no direction');
  assert.equal(cleanAnnotation(arrow({ text: '' })).text, '', 'an arrow may have no words');
});

test('annotations: an area needs three corners', () => {
  assert.equal(cleanAnnotation(area()).ring.length, 3);
  assert.equal(cleanAnnotation(area({ ring: [{ lat: 1, lon: 1 }, { lat: 2, lon: 2 }] })), null, 'two corners is a line');
  assert.equal(cleanAnnotation(area({ ring: 'not a ring' })), null);
  // Bad corners are dropped, and what is left still has to be enough
  assert.equal(cleanAnnotation(area({ ring: [{ lat: 1, lon: 1 }, { lat: 99, lon: 1 }, { lat: 2, lon: 2 }] })), null);
  const big = cleanAnnotation(area({ ring: Array.from({ length: MAX_RING + 50 }, (_, i) => ({ lat: 51 + i / 1000, lon: 0 })) }));
  assert.equal(big.ring.length, MAX_RING, 'a huge ring is cut to the limit');
  // Corners may be given as [lat, lon] pairs, as GeoJSON-ish data often is
  assert.equal(cleanAnnotation(area({ ring: [[51, -1], [52, -1], [52, 0]] })).ring.length, 3);
});

test('annotations: a whole list is cleaned and limited', () => {
  assert.deepEqual(cleanAnnotations(null), []);
  assert.deepEqual(cleanAnnotations('nope'), []);
  assert.equal(cleanAnnotations([label(), { kind: 'spell' }, arrow(), null, area()]).length, 3, 'unusable ones dropped');
  assert.equal(cleanAnnotations(Array.from({ length: MAX_ANNOTATIONS + 20 }, () => label())).length, MAX_ANNOTATIONS);
});

test('annotations: where they are, and what to call them', () => {
  assert.equal(annoBounds([]), null, 'nothing to frame');
  // South-west is the area's corner, north is the area's top, east is the arrow's head
  assert.deepEqual(annoBounds(cleanAnnotations([label(), arrow(), area()])), [[51, -1], [52, 0.1]]);
  assert.deepEqual(annoBounds(cleanAnnotations([label()])), [[51.5, -0.1], [51.5, -0.1]], 'one label is a point');

  assert.equal(annoSummary([]), '');
  assert.equal(annoSummary(cleanAnnotations([label()])), '1 label');
  assert.equal(annoSummary(cleanAnnotations([label(), label(), arrow()])), '2 labels · 1 arrow');
  assert.equal(annoSummary(cleanAnnotations([area(), arrow(), label()])), '1 label · 1 arrow · 1 area', 'always in the same order');
});

test('annotations in a project file are checked like everything else', () => {
  const { annotations } = readProject({
    format: 'data-mapper-project',
    version: 1,
    datasets: [{ name: 'X', points: [{ lat: 51.5, lon: -0.1 }] }],
    annotations: [
      label({ color: 'javascript:alert(1)' }),
      { kind: 'label', at: { lat: 0, lon: 0 } },  // no words
      arrow(),
      'not an annotation',
    ],
  }, () => ({ shape: 'circle', color: '#0072B2', size: 26, showLine: false, lineOrder: 'file', lineStyle: 'solid', showArrows: true, numbered: false, colourBy: 'none', speedUnit: 'mph' }));
  assert.equal(annotations.length, 2, 'the unusable ones are left out');
  assert.equal(annotations[0].color, ANNO_DEFAULT_COLOR);
  assert.equal(annotations[1].kind, 'arrow');
});

test('a project file with no annotations gives an empty list, not undefined', () => {
  const { annotations } = readProject({
    format: 'data-mapper-project', version: 1,
    datasets: [{ name: 'X', points: [{ lat: 1, lon: 1 }] }],
  }, () => ({ shape: 'circle', color: '#0072B2', size: 26, showLine: false, lineOrder: 'file', lineStyle: 'solid', showArrows: true, numbered: false, colourBy: 'none', speedUnit: 'mph' }));
  assert.deepEqual(annotations, []);
});

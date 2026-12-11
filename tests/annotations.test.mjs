// Annotations are typed in by hand and can arrive in a project file, so every
// value is checked before it is drawn (the text and colour end up inside an SVG).
// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ANNO_DEFAULT_COLOR, MAX_ANNOTATIONS, MAX_RING, MAX_TEXT,
  annoBounds, annoMeasure, annoMeasureText, annoSummary, cleanAnnotation, cleanAnnotations,
} from '../js/annotations.js';
import { MAX_CIRCLE_RADIUS } from '../js/measure.js';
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

const circle = (over = {}) => ({ kind: 'circle', at: { lat: 51.5, lon: -0.1 }, radius: 1200, ...over });
const line = (over = {}) => ({ kind: 'line', points: [{ lat: 51, lon: 0 }, { lat: 51.01, lon: 0 }, { lat: 51.01, lon: 0.01 }], ...over });

test('annotations: a circle needs a real centre and a size', () => {
  const c = cleanAnnotation(circle({ measure: true }));
  assert.deepEqual(c.at, { lat: 51.5, lon: -0.1 });
  assert.equal(c.radius, 1200);
  assert.equal(c.measure, true);
  assert.equal(cleanAnnotation(circle({ radius: 0 })), null, 'no size');
  assert.equal(cleanAnnotation(circle({ radius: -5 })), null);
  assert.equal(cleanAnnotation(circle({ radius: 'big' })), null);
  assert.equal(cleanAnnotation(circle({ at: { lat: 99, lon: 0 } })), null);
  assert.equal(cleanAnnotation(circle({ radius: 1e9 })).radius, MAX_CIRCLE_RADIUS, 'a huge one is cut down to size');
  // The bounds reach right round it
  const b = annoBounds([c]);
  assert.ok(b[0][0] < 51.5 - 0.01 && b[1][0] > 51.5 + 0.01, 'north and south of the centre');
});

test('annotations: a line needs two different points', () => {
  assert.equal(cleanAnnotation(line()).points.length, 3);
  assert.equal(cleanAnnotation(line({ points: [{ lat: 1, lon: 1 }] })), null, 'one point is not a line');
  assert.equal(cleanAnnotation(line({ points: [{ lat: 1, lon: 1 }, { lat: 1, lon: 1 }] })), null, 'nor is one point twice');
  assert.equal(cleanAnnotation(line({ points: [{ lat: 1, lon: 1 }, { lat: 1, lon: 1 }, { lat: 2, lon: 2 }] })).points.length, 2, 'a repeated click is dropped');
  const many = Array.from({ length: 500 }, (_, i) => ({ lat: 0, lon: i / 100 }));
  assert.equal(cleanAnnotation(line({ points: many })).points.length, MAX_RING);
});

test('annotations: "show measurements" is only for shapes that have them, and is off for old saves', () => {
  assert.equal(cleanAnnotation(area()).measure, false, 'an area saved before measuring keeps its look');
  assert.equal(cleanAnnotation(area({ measure: true })).measure, true);
  assert.equal(cleanAnnotation(area({ measure: 'yes' })).measure, false, 'only true means true');
  assert.equal('measure' in cleanAnnotation(label()), false);
  assert.equal('measure' in cleanAnnotation(arrow()), false);
});

test('annotations: measurements in words', () => {
  const c = annoMeasure(cleanAnnotation(circle()));
  assert.deepEqual(c.rows.map((r) => r.name), ['Centre', 'Radius', 'Diameter', 'Area', 'Circumference']);
  assert.equal(c.rows[0].value, '51.500000, -0.100000');
  assert.equal(c.rows[2].value, '2.40 km (1.49 mi)');
  assert.equal(c.rows[3].value, '4.52 km² (1.75 sq mi)');
  assert.deepEqual(c.tag, ['Ø 2.40 km (1.49 mi)', '4.52 km² (1.75 sq mi)']);

  const l = annoMeasure(cleanAnnotation(line()));
  assert.equal(l.rows[0].name, 'Length');
  assert.deepEqual(l.rows.filter((r) => r.name.startsWith('Leg')).length, 2, 'each leg');
  assert.equal(l.tag.length, 1);

  const a = annoMeasure(cleanAnnotation(area()));
  assert.deepEqual(a.rows.map((r) => r.name), ['Area', 'Perimeter', 'Centre']);
  assert.equal(a.warning, '');
  // A figure of eight has no meaningful area
  const bowtie = annoMeasure(cleanAnnotation(area({ ring: [{ lat: 0, lon: 0 }, { lat: 1, lon: 1 }, { lat: 1, lon: 0 }, { lat: 0, lon: 1 }] })));
  assert.match(bowtie.warning, /crosses over itself/);
  assert.equal(bowtie.rows[0].value, 'Unclear');

  assert.equal(annoMeasure(cleanAnnotation(label())).rows[0].name, 'Position');
  assert.match(annoMeasure(cleanAnnotation(arrow())).brief, /km/);

  const text = annoMeasureText(cleanAnnotation(circle({ text: 'Search area' })));
  assert.match(text, /^Circle: Search area\nCentre: 51\.500000, -0\.100000\nRadius: /);
});

test('annotations: circles and lines travel in project files', () => {
  const p = readProject({ format: 'data-mapper-project', version: 1, datasets: [{ name: 'X', points: [{ lat: 51.5, lon: -0.1 }] }], annotations: [circle({ measure: true }), line(), { kind: 'circle', at: { lat: 0, lon: 0 } }] },
  () => ({ shape: 'circle', color: '#0072B2', size: 26, showLine: false, lineOrder: 'file', lineStyle: 'solid', showArrows: true, numbered: false, colourBy: 'none', speedUnit: 'mph' }));
  assert.equal(p.annotations.length, 2, 'a circle with no radius is dropped');
  assert.equal(p.annotations[0].kind, 'circle');
  assert.equal(p.annotations[1].kind, 'line');
  assert.equal(annoSummary(p.annotations), '1 line · 1 circle');
});

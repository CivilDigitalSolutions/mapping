// Map annotations: labels, arrows, measured lines, shaded areas and circles that
// you place yourself, so a report can point at something or show how big it is. They are not imported from a file: they make
// up their own layer, built by clicking the map.
//
// This module holds the data and the checks on it, and knows nothing about the
// page or the map. Drawing lives in annotationlayer.js, the controls in
// annotations-ui.js, and the PDF/video drawing in capture.js.

import * as store from './store.js';
import { uid } from './util.js';
import {
  MAX_CIRCLE_RADIUS, circleArea, circleCircumference, circleRing, distance, formatArea, formatLatLon,
  formatLength, lineLength, ringArea, ringCentroid, ringCrosses, ringPerimeter, segmentLengths,
} from './measure.js';

/** Colours that read well on street, topographic and satellite backgrounds. */
export const ANNO_PALETTE = ['#b42318', '#1f2937', '#0072B2', '#009E73', '#E69F00', '#7B3294'];

export const ANNO_DEFAULT_COLOR = ANNO_PALETTE[0];

export const ANNO_KINDS = ['label', 'arrow', 'line', 'area', 'circle'];

/** What each kind is called in the panel and in messages. */
export const KIND_LABELS = { label: 'Label', arrow: 'Arrow', line: 'Line', area: 'Area', circle: 'Circle' };

/** The kinds that can show their measurements on the map. */
export const MEASURED_KINDS = ['line', 'area', 'circle'];

export const MAX_ANNOTATIONS = 500;
export const MAX_TEXT = 120;
export const MAX_RING = 200;

/**
 * The annotation layer. `items` are drawn in order, so a later one sits on top.
 * `visible` hides the whole layer without throwing anything away.
 */
export const annotations = { items: [], visible: true };

const HEX = /^#[0-9a-f]{6}$/i;

const validLat = (v) => Number.isFinite(v) && Math.abs(v) <= 90;
const validLon = (v) => Number.isFinite(v) && Math.abs(v) <= 180;

/** A latitude/longitude pair from unknown input, or null. */
function cleanPoint(p) {
  const lat = Number(Array.isArray(p) ? p[0] : p?.lat);
  const lon = Number(Array.isArray(p) ? p[1] : p?.lon);
  return validLat(lat) && validLon(lon) ? { lat, lon } : null;
}

/** Short text, safe to put on the map (it ends up inside an SVG label). */
function cleanText(v) {
  return typeof v === 'string' ? v.replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_TEXT) : '';
}

function cleanColor(v) {
  return typeof v === 'string' && HEX.test(v) ? v : ANNO_DEFAULT_COLOR;
}

/**
 * One annotation made safe to use, or null if it can't be drawn. Everything read
 * from a project file or from an old save goes through here first.
 */
export function cleanAnnotation(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const kind = ANNO_KINDS.includes(raw.kind) ? raw.kind : null;
  if (!kind) return null;
  const base = { id: typeof raw.id === 'string' && raw.id.length <= 32 ? raw.id : uid(), kind, text: cleanText(raw.text), color: cleanColor(raw.color) };
  if (kind === 'label') {
    const at = cleanPoint(raw.at ?? raw);
    // A label with no words has nothing to say
    return at && base.text ? { ...base, at } : null;
  }
  if (MEASURED_KINDS.includes(kind)) base.measure = raw.measure === true; // older saves had none, and keep their look
  if (kind === 'circle') {
    const at = cleanPoint(raw.at);
    const radius = Number(raw.radius);
    if (!at || !Number.isFinite(radius) || radius <= 0) return null;
    return { ...base, at, radius: Math.min(MAX_CIRCLE_RADIUS, radius) };
  }
  if (kind === 'line') {
    const pts = Array.isArray(raw.points) ? raw.points.map(cleanPoint).filter(Boolean) : [];
    // Clicking the same spot twice adds nothing to a line
    const points = pts.filter((p, i) => i === 0 || p.lat !== pts[i - 1].lat || p.lon !== pts[i - 1].lon).slice(0, MAX_RING);
    return points.length >= 2 ? { ...base, points } : null;
  }
  if (kind === 'arrow') {
    const from = cleanPoint(raw.from), to = cleanPoint(raw.to);
    if (!from || !to) return null;
    // A zero-length arrow has no direction to draw
    if (from.lat === to.lat && from.lon === to.lon) return null;
    return { ...base, from, to };
  }
  const ring = Array.isArray(raw.ring) ? raw.ring.map(cleanPoint).filter(Boolean).slice(0, MAX_RING) : [];
  return ring.length >= 3 ? { ...base, ring } : null;
}

/** Validate a whole list, dropping anything unusable. */
export function cleanAnnotations(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_ANNOTATIONS).map(cleanAnnotation).filter(Boolean);
}

/** Every corner of an annotation, for working out where it is. */
export function annoPoints(a) {
  if (a.kind === 'label') return [a.at];
  if (a.kind === 'arrow') return [a.from, a.to];
  if (a.kind === 'line') return a.points;
  if (a.kind === 'circle') return circleRing(a.at, a.radius, 32);
  return a.ring;
}

/**
 * The bounds of every annotation as [[south, west], [north, east]], or null when
 * there are none. Used by "Zoom to" and when framing the PDF map.
 */
export function annoBounds(items = annotations.items) {
  let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity;
  for (const a of items) {
    for (const p of annoPoints(a)) {
      if (p.lat < s) s = p.lat;
      if (p.lat > n) n = p.lat;
      if (p.lon < w) w = p.lon;
      if (p.lon > e) e = p.lon;
    }
  }
  return Number.isFinite(s) ? [[s, w], [n, e]] : null;
}

/** "2 labels · 1 arrow" for the panel, or '' when there are none. */
export function annoSummary(items = annotations.items) {
  const counts = Object.fromEntries(ANNO_KINDS.map((k) => [k, 0]));
  for (const a of items) counts[a.kind]++;
  const words = { label: ['label', 'labels'], arrow: ['arrow', 'arrows'], line: ['line', 'lines'], area: ['area', 'areas'], circle: ['circle', 'circles'] };
  return ANNO_KINDS
    .filter((k) => counts[k])
    .map((k) => `${counts[k]} ${words[k][counts[k] === 1 ? 0 : 1]}`)
    .join(' · ');
}

// ------------------------------------------------------------------ measurements

/**
 * Everything worth knowing about an annotation's size and place, worked out
 * from its shape every time (so nothing stored can go out of date):
 *  - rows:    [{ name, value }] for the edit dialog and for copying
 *  - brief:   one line for the panel list
 *  - tag:     the lines written beside it on the map, when its measurements are shown
 *  - centre:  the point the words and the tag sit on (areas and circles)
 *  - warning: something to know before trusting the figures, or ''
 */
export function annoMeasure(a) {
  const out = { rows: [], brief: '', tag: [], centre: null, warning: '' };
  if (a.kind === 'label') {
    out.rows.push({ name: 'Position', value: formatLatLon(a.at) });
    return out;
  }
  if (a.kind === 'arrow') {
    const len = formatLength(distance(a.from, a.to));
    out.rows.push({ name: 'Length', value: len }, { name: 'From', value: formatLatLon(a.from) }, { name: 'To', value: formatLatLon(a.to) });
    out.brief = len;
    return out;
  }
  if (a.kind === 'line') {
    const len = formatLength(lineLength(a.points));
    out.rows.push({ name: 'Length', value: len });
    const legs = segmentLengths(a.points);
    if (legs.length > 1 && legs.length <= 12) legs.forEach((d, i) => out.rows.push({ name: `Leg ${i + 1}`, value: formatLength(d) }));
    else if (legs.length > 12) out.rows.push({ name: 'Legs', value: String(legs.length) });
    out.rows.push({ name: 'Starts at', value: formatLatLon(a.points[0]) }, { name: 'Ends at', value: formatLatLon(a.points[a.points.length - 1]) });
    out.brief = len;
    out.tag = [len];
    return out;
  }
  if (a.kind === 'circle') {
    const diameter = formatLength(2 * a.radius), area = formatArea(circleArea(a.radius, a.at));
    out.centre = a.at;
    out.rows.push(
      { name: 'Centre', value: formatLatLon(a.at) },
      { name: 'Radius', value: formatLength(a.radius) },
      { name: 'Diameter', value: diameter },
      { name: 'Area', value: area },
      { name: 'Circumference', value: formatLength(circleCircumference(a.radius, a.at)) },
    );
    out.brief = `Ø ${diameter} · ${area}`;
    out.tag = [`Ø ${diameter}`, area];
    return out;
  }
  // An area
  out.centre = ringCentroid(a.ring);
  if (ringCrosses(a.ring)) {
    out.warning = 'The outline crosses over itself, so its area can\'t be measured. Redraw it without crossing lines.';
    out.rows.push({ name: 'Area', value: 'Unclear' });
    out.brief = 'Area unclear (outline crosses itself)';
    out.tag = ['Area unclear'];
  } else {
    const area = formatArea(ringArea(a.ring));
    out.rows.push({ name: 'Area', value: area });
    out.brief = area;
    out.tag = [area];
  }
  out.rows.push({ name: 'Perimeter', value: formatLength(ringPerimeter(a.ring)) }, { name: 'Centre', value: formatLatLon(out.centre) });
  return out;
}

/** The measurements as plain text, for copying into a report or an email. */
export function annoMeasureText(a) {
  const m = annoMeasure(a);
  const head = a.text ? `${KIND_LABELS[a.kind]}: ${a.text}` : KIND_LABELS[a.kind];
  return [head, ...m.rows.map((r) => `${r.name}: ${r.value}`), ...(m.warning ? [m.warning] : [])].join('\n');
}

/** The ones that should be drawn right now. */
export function shownAnnotations() {
  return annotations.visible ? annotations.items : [];
}

export function findAnnotation(id) {
  return annotations.items.find((a) => a.id === id) || null;
}

// ------------------------------------------------------------------ changing them

const listeners = [];

/** Run `fn` whenever an annotation is added, changed or removed. */
export function onAnnoChange(fn) { listeners.push(fn); }

function announceChange() { listeners.forEach((fn) => fn()); }

export function saveAnnotations() {
  store.set('annotations', { items: annotations.items, visible: annotations.visible });
}

/** Add one, already checked. Returns it, or null if it was unusable or there is no room. */
export function addAnnotation(raw) {
  if (annotations.items.length >= MAX_ANNOTATIONS) return null;
  const a = cleanAnnotation({ ...raw, id: uid() });
  if (!a) return null;
  annotations.items.push(a);
  changedAnnotations();
  return a;
}

/** Change the text or colour of one. Returns true if anything changed. */
export function updateAnnotation(id, changes) {
  const a = findAnnotation(id);
  if (!a) return false;
  const next = cleanAnnotation({ ...a, ...changes });
  if (!next) return false;
  Object.assign(a, next, { id: a.id });
  changedAnnotations();
  return true;
}

/** Remove one. Returns { item, index } so it can be put back, or null. */
export function removeAnnotation(id) {
  const index = annotations.items.findIndex((a) => a.id === id);
  if (index < 0) return null;
  const [item] = annotations.items.splice(index, 1);
  changedAnnotations();
  return { item, index };
}

/** Put a removed one back where it was (for Undo). */
export function restoreAnnotation(item, index) {
  annotations.items.splice(Math.min(index, annotations.items.length), 0, item);
  changedAnnotations();
}

/** Remove them all. Returns the old list so it can be put back. */
export function clearAnnotations() {
  const old = annotations.items.slice();
  annotations.items.length = 0;
  changedAnnotations();
  return old;
}

/** Put a whole list back (for Undo after Clear, and when opening a project file). */
export function setAnnotations(items) {
  annotations.items.length = 0;
  annotations.items.push(...cleanAnnotations(items));
  changedAnnotations();
}

/** Save and tell the rest of the app. */
export function changedAnnotations() {
  saveAnnotations();
  announceChange();
}

/** Read the saved annotations back when the app starts. */
export async function loadAnnotations() {
  const saved = await store.get('annotations');
  if (!saved || typeof saved !== 'object') return;
  annotations.items.push(...cleanAnnotations(saved.items));
  annotations.visible = saved.visible !== false;
}

/* global L */
// Splitting points out into a new dataset: the shared step used by the Table
// view's "Split to new dataset" button, and the map's lasso tool, which lets
// you draw round points on the map to select them.

import { PALETTE } from './icons.js';
import { map, removeLayers, renderDataset, replay, startPick, stopPick } from './mapview.js';
import { SHAPE_ORDER, changed, datasets, layers, save } from './state.js';
import { insidePolygon, splitName, splitPoints, splitStyle } from './split.js';
import { $, announce, esc, toast, uid } from './util.js';

/**
 * Ask for the new dataset's name, then split. Nothing changes until Split is
 * pressed; Cancel leaves the selection as it was. `before()` runs once Split is
 * pressed (e.g. to close the table), `after(part)` once the split is done.
 * Returns false (and shows why) if these points can't be split off.
 */
export function confirmSplit(ds, chosen, { before = () => {}, after = () => {} } = {}) {
  const res = splitPoints(ds, chosen);
  if (res.error) { toast(res.error, 'error'); return false; }
  const dlg = $('#dlg-split');
  const n = res.move.length;
  $('#split-summary').textContent = `Move ${n.toLocaleString()} of the ${ds.points.length.toLocaleString()} points in "${ds.name}" into a new dataset. ${(ds.points.length - n).toLocaleString()} will stay in "${ds.name}".`;
  const name = $('#split-name');
  name.value = splitName(ds.name, datasets.map((d) => d.name));
  $('#split-form').onsubmit = (e) => {
    e.preventDefault();
    dlg.close();
    before();
    const part = splitOut(ds, chosen, name.value.trim());
    if (part) after(part);
  };
  dlg.showModal();
  name.focus();
  name.select();
  return true;
}

/**
 * Move `chosen` (a Set of point objects) out of `ds` into a new dataset placed
 * just after it, with its own colour and shape. Offers Undo.
 * Returns the new dataset, or null if it couldn't be done (a message is shown).
 */
export function splitOut(ds, chosen, name = '') {
  const res = splitPoints(ds, chosen);
  if (res.error) { toast(res.error, 'error'); return null; }
  const before = ds.points.slice();
  const part = {
    ...ds,
    id: uid(),
    name: name || splitName(ds.name, datasets.map((d) => d.name)),
    points: res.move,
    skipped: [],
    style: splitStyle(ds.style, datasets, PALETTE, SHAPE_ORDER),
    createdAt: Date.now(),
    ...(ds.cell ? { cell: { ...ds.cell } } : {}),
  };
  ds.points.length = 0;
  ds.points.push(...res.keep);
  datasets.splice(datasets.indexOf(ds) + 1, 0, part);
  map.closePopup();
  renderDataset(ds);
  renderDataset(part);
  changed();
  save();
  replay.refresh();
  const msg = `Moved ${res.move.length.toLocaleString()} point${res.move.length === 1 ? '' : 's'} into a new dataset, "${part.name}". Use its Style button to change its colour and markers.`;
  const undo = toast(msg, 'info', {
    duration: 15000,
    action: {
      label: 'Undo',
      onClick: () => {
        const k = datasets.indexOf(part);
        if (k >= 0) datasets.splice(k, 1);
        removeLayers(part.id);
        ds.points.length = 0;
        ds.points.push(...before);
        renderDataset(ds);
        changed();
        save();
        replay.refresh();
        announce(`Split undone. The points are back in ${ds.name}.`);
      },
    },
  });
  announce(`${msg} Press Undo to put them back.`);
  undo.focus();
  return part;
}

// ===================================================================== the lasso

const lasso = {
  on: false,
  drawing: false,
  pts: [],          // container pixels of the line being drawn
  svg: null,        // the line while drawing
  shape: null,      // the finished outline, on the map
  marks: null,      // rings round the selected points
  picked: new Map(), // dataset id -> Set of points
};

const LASSO = '#e6007e'; // magenta: not used for datasets, and clear on any background
const MAX_RINGS = 3000; // more than this and the rings would slow the map down
const ringRenderer = L.canvas({ padding: 0.2, pane: 'dmEvents' });

function setButton(on) {
  const b = $('#btn-lasso');
  b.setAttribute('aria-pressed', String(on));
  b.title = on ? 'Stop selecting with the lasso' : 'Lasso: draw round points to select them, then split them into a new dataset';
}

export function startLasso() {
  if (replay.active) { toast('Close the replay first to select points with the lasso.'); return; }
  if (!datasets.some((d) => d.visible)) { toast('There are no points on the map to select.'); return; }
  lasso.on = true;
  setButton(true);
  map.closePopup();
  map.dragging.disable();
  map.boxZoom.disable();
  map.getContainer().classList.add('is-lassoing');
  // Map clicks select nothing while the lasso is on (and whoever else was picking stops)
  startPick('lasso', () => {}, () => stopLasso({ quiet: true }));
  showBar('draw');
  announce('Lasso on. Draw round the points you want, with the mouse or a finger. Press Escape to stop.');
}

export function stopLasso({ quiet = false } = {}) {
  if (!lasso.on) return;
  lasso.on = false;
  lasso.drawing = false;
  clearSelection();
  map.dragging.enable();
  map.boxZoom.enable();
  map.getContainer().classList.remove('is-lassoing');
  stopPick('lasso');
  setButton(false);
  $('#lasso-bar').hidden = true;
  if (!quiet) announce('Lasso off.');
}

function clearSelection() {
  lasso.svg?.remove();
  lasso.svg = null;
  if (lasso.shape) map.removeLayer(lasso.shape);
  if (lasso.marks) map.removeLayer(lasso.marks);
  lasso.shape = lasso.marks = null;
  lasso.picked = new Map();
  lasso.pts = [];
}

function showBar(step) {
  const bar = $('#lasso-bar');
  bar.hidden = false;
  $('#lasso-draw-hint').hidden = step !== 'draw';
  $('#lasso-result').hidden = step !== 'result';
}

function containerXY(e) {
  const r = map.getContainer().getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}

function onDown(e) {
  if (!lasso.on || e.button > 0) return;
  // Leave the map's own buttons (zoom, layers, this bar) working
  if (e.target.closest('.leaflet-control, .lasso-bar, .leaflet-popup')) return;
  e.preventDefault();
  e.stopPropagation();
  clearSelection();
  showBar('draw');
  lasso.drawing = true;
  lasso.pts = [containerXY(e)];
  map.getContainer().setPointerCapture?.(e.pointerId);
  const ns = 'http://www.w3.org/2000/svg';
  lasso.svg = document.createElementNS(ns, 'svg');
  lasso.svg.setAttribute('class', 'lasso-line');
  lasso.svg.setAttribute('aria-hidden', 'true');
  lasso.svg.appendChild(document.createElementNS(ns, 'polyline'));
  map.getContainer().appendChild(lasso.svg);
}

function onMove(e) {
  if (!lasso.drawing) return;
  e.preventDefault();
  e.stopPropagation();
  const p = containerXY(e);
  const last = lasso.pts[lasso.pts.length - 1];
  if (Math.hypot(p[0] - last[0], p[1] - last[1]) < 3) return;
  lasso.pts.push(p);
  lasso.svg.firstChild.setAttribute('points', lasso.pts.map((q) => q.join(',')).join(' '));
}

function onUp(e) {
  if (!lasso.drawing) return;
  e.preventDefault();
  e.stopPropagation();
  lasso.drawing = false;
  map.getContainer().releasePointerCapture?.(e.pointerId);
  lasso.svg?.remove();
  lasso.svg = null;
  if (lasso.pts.length < 3) { lasso.pts = []; return; }
  selectInside(lasso.pts);
}

/** Select the points shown on the map (visible, passing the filter) inside a polygon of container pixels. */
export function selectInside(poly) {
  clearSelection();
  lasso.pts = poly;
  const xs = poly.map((p) => p[0]), ys = poly.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  for (const ds of datasets) {
    const l = layers.get(ds.id);
    if (!ds.visible || !l || !map.hasLayer(l.group)) continue;
    const set = new Set();
    for (const i of [...l.order, ...l.untimed]) {
      const p = ds.points[i];
      const c = map.latLngToContainerPoint([p.lat, p.lon]);
      if (c.x < minX || c.x > maxX || c.y < minY || c.y > maxY) continue;
      if (insidePolygon([c.x, c.y], poly)) set.add(p);
    }
    if (set.size) lasso.picked.set(ds.id, set);
  }
  // Keep the outline on the map (in map coordinates, so it moves with the map)
  // Magenta with a white edge: it stands out on street, satellite and topographic maps alike
  const outline = poly.map(([x, y]) => map.containerPointToLatLng([x, y]));
  lasso.shape = L.layerGroup([
    L.polygon(outline, { pane: 'dmEvents', interactive: false, color: '#fff', weight: 6, opacity: 0.9, fillColor: LASSO, fillOpacity: 0.15 }),
    L.polygon(outline, { pane: 'dmEvents', interactive: false, color: LASSO, weight: 3, dashArray: '8 6', fill: false }),
  ]).addTo(map);
  lasso.marks = L.layerGroup().addTo(map);
  let n = 0;
  for (const set of lasso.picked.values()) {
    for (const p of set) {
      if (n++ >= MAX_RINGS) break;
      L.circleMarker([p.lat, p.lon], { renderer: ringRenderer, radius: 13, color: '#fff', weight: 7, fill: false, interactive: false }).addTo(lasso.marks);
      L.circleMarker([p.lat, p.lon], { renderer: ringRenderer, radius: 13, color: LASSO, weight: 4, fill: false, interactive: false }).addTo(lasso.marks);
    }
  }
  showResult();
}

function showResult() {
  showBar('result');
  const entries = [...lasso.picked].map(([id, set]) => ({ ds: datasets.find((d) => d.id === id), set })).filter((x) => x.ds);
  const total = entries.reduce((s, x) => s + x.set.size, 0);
  const sel = $('#lasso-ds');
  const go = $('#lasso-split');
  if (!total) {
    $('#lasso-count').textContent = 'No points inside that shape. Draw round some points.';
    $('#lasso-ds-field').hidden = true;
    go.disabled = true;
    announce('No points selected.');
    return;
  }
  entries.sort((a, b) => b.set.size - a.set.size);
  $('#lasso-count').textContent = entries.length === 1
    ? `${total.toLocaleString()} point${total === 1 ? '' : 's'} selected in ${entries[0].ds.name}.`
    : `${total.toLocaleString()} points selected in ${entries.length} datasets.`;
  // Points from one dataset at a time: choose which when the shape caught more than one
  $('#lasso-ds-field').hidden = entries.length < 2;
  sel.innerHTML = entries.map((x) => `<option value="${esc(x.ds.id)}">${esc(x.ds.name)} (${x.set.size.toLocaleString()} point${x.set.size === 1 ? '' : 's'})</option>`).join('');
  go.disabled = false;
  announce(`${$('#lasso-count').textContent} Choose Split to new dataset to move them into a dataset of their own.`);
  go.focus();
}

function splitSelection() {
  const id = $('#lasso-ds').value;
  const ds = datasets.find((d) => d.id === id);
  const set = lasso.picked.get(id);
  if (!ds || !set) return;
  confirmSplit(ds, set, { after: () => stopLasso({ quiet: true }) });
}

function init() {
  const el = map.getContainer();
  // Capture phase, so the lasso sees the pointer before Leaflet starts dragging the map
  el.addEventListener('pointerdown', onDown, true);
  el.addEventListener('pointermove', onMove, true);
  el.addEventListener('pointerup', onUp, true);
  el.addEventListener('pointercancel', onUp, true);
  $('#btn-lasso').addEventListener('click', () => (lasso.on ? stopLasso() : startLasso()));
  $('#lasso-split').addEventListener('click', splitSelection);
  $('#lasso-clear').addEventListener('click', () => { clearSelection(); showBar('draw'); announce('Selection cleared. Draw round the points you want.'); });
  $('#lasso-cancel').addEventListener('click', () => { stopLasso(); $('#btn-lasso').focus(); });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && lasso.on && !document.querySelector('dialog[open]')) { stopLasso(); $('#btn-lasso').focus(); }
  });
}

init();

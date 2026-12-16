/* global L */
// The "Annotations" box in the Datasets panel: place a label, an arrow, a
// measured line, a shaded area or a circle by clicking the map, then edit its
// words and colour. Lines, areas and circles are measured as they are drawn, and
// can carry their measurements on the map. The
// annotations make up their own layer, kept with the project and drawn on the
// PDF report and in videos.
//
// Can be switched off with ?annotations=0 (see FEATURES in config.js).

import {
  ANNO_DEFAULT_COLOR, ANNO_KINDS, ANNO_PALETTE, KIND_LABELS, MAX_ANNOTATIONS, MAX_RING, MEASURED_KINDS,
  addAnnotation, annoBounds, annoMeasure, annoMeasureText, annoSummary, annotations, changedAnnotations,
  cleanAnnotation, clearAnnotations, findAnnotation, onAnnoChange, removeAnnotation, restoreAnnotation,
  setAnnotations, shownAnnotations, updateAnnotation,
} from './annotations.js';
import { drawAnnoLayer } from './annotationlayer.js';
import { MAX_CIRCLE_RADIUS, circleArea, circleRing, distance, formatArea, formatLength, lineLength, ringArea, ringCrosses } from './measure.js';
import { FEATURES } from './config.js';
import { map, mapClick, startPick, stopPick } from './mapview.js';
import { $, announce, closePanelOnMobile, esc, toast } from './util.js';

const OWNER = 'anno';

/** How each kind is placed, and what to say while it is being placed. */
const FLOW = {
  label: { clicks: 1, hint: 'Click the spot you want to label. Press Escape to cancel.' },
  arrow: { clicks: 2, hint: 'Click where the arrow should start, then where it should point. Press Escape to cancel.' },
  line: { clicks: Infinity, min: 2, finish: 'Finish the line', hint: 'Click where the line starts, then each point along it, then press "Finish the line". Press Escape to cancel.' },
  area: { clicks: Infinity, min: 3, finish: 'Finish the area', hint: 'Click each corner of the area, then press "Finish the area". Press Escape to cancel.' },
  circle: { clicks: 2, hint: 'Click the centre of the circle, then a point on its edge. Press Escape to cancel.' },
};

let group = null;      // the drawn annotations
let ghost = null;      // the preview while one is being placed
let mode = null;       // the kind being placed, or null
let picked = [];       // the points clicked so far
let editing = null;    // { kind, existing, draft } while the dialog is open
let cursor = null;     // where the mouse is while placing, for the live measurements
let moveFrame = 0;
const readoutTip = L.tooltip({ direction: 'right', offset: [16, 0], opacity: 0.95, className: 'dm-anno-readout' });

// ------------------------------------------------------------------ drawing

function redraw() {
  if (group) { map.removeLayer(group); group = null; }
  const items = shownAnnotations();
  if (items.length) group = drawAnnoLayer(map, items, { onClick: openEditor });
}

function clearGhost() {
  if (ghost) { map.removeLayer(ghost); ghost = null; }
}

/** The points clicked so far, plus where the mouse is now (when it adds anything). */
function pointsWithCursor() {
  if (!cursor || !picked.length || picked.length >= FLOW[mode].clicks) return picked;
  return [...picked, cursor];
}

/** Show what has been clicked so far, and where the next click would go, so it is clear what is being built. */
function drawGhost() {
  clearGhost();
  if (!mode || !picked.length) return;
  const pts = pointsWithCursor();
  const latlngs = pts.map((p) => [p.lat, p.lon]);
  const line = { color: '#6d28d9', weight: 2, dashArray: '6 5', interactive: false };
  const parts = picked.map((p) => L.circleMarker([p.lat, p.lon], {
    radius: 5, color: '#6d28d9', weight: 2, fillColor: '#8b5cf6', fillOpacity: 0.9, interactive: false,
  }));
  if ((mode === 'arrow' || mode === 'line') && latlngs.length > 1) parts.push(L.polyline(latlngs, { ...line, weight: 3 }));
  if (mode === 'area' && latlngs.length > 1) {
    parts.push(latlngs.length > 2
      ? L.polygon(latlngs, { ...line, fillColor: '#8b5cf6', fillOpacity: 0.12 })
      : L.polyline(latlngs, line));
  }
  if (mode === 'circle' && pts.length > 1) {
    const r = Math.min(MAX_CIRCLE_RADIUS, distance(pts[0], pts[1]));
    if (r > 0) {
      parts.push(L.polygon(circleRing(pts[0], r).map((p) => [p.lat, p.lon]), { ...line, fillColor: '#8b5cf6', fillOpacity: 0.12 }));
      parts.push(L.polyline(latlngs, { ...line, weight: 1.5 })); // the radius
    }
  }
  ghost = L.layerGroup(parts).addTo(map);
}

/** The size of what is being placed, in words: "Radius 1.20 km (3,937 ft) · Area 4.52 km² (1.75 sq mi)". */
export function readoutFor(kind, pts) {
  if (kind === 'circle' && pts.length > 1) {
    const r = Math.min(MAX_CIRCLE_RADIUS, distance(pts[0], pts[1]));
    return r > 0 ? `Radius ${formatLength(r)} · Area ${formatArea(circleArea(r, pts[0]))}` : '';
  }
  if (kind === 'area' && pts.length > 2) {
    return ringCrosses(pts)
      ? 'The outline crosses itself'
      : `Area ${formatArea(ringArea(pts))} · Perimeter ${formatLength(lineLength([...pts, pts[0]]))}`;
  }
  if ((kind === 'line' || kind === 'arrow' || kind === 'area') && pts.length > 1) return `Length ${formatLength(lineLength(pts))}`;
  return '';
}

/** Show the live measurements beside the mouse and in the panel. */
function showReadout() {
  const text = mode ? readoutFor(mode, pointsWithCursor()) : '';
  $('#anno-readout').textContent = text;
  $('#anno-readout').hidden = !text;
  if (text && cursor) {
    readoutTip.setLatLng([cursor.lat, cursor.lon]).setContent(esc(text));
    if (!map.hasLayer(readoutTip)) readoutTip.openOn(map);
  } else if (map.hasLayer(readoutTip)) {
    map.closeTooltip(readoutTip);
  }
}

function onMapMove(e) {
  if (!mode) return;
  cancelAnimationFrame(moveFrame);
  moveFrame = requestAnimationFrame(() => {
    if (!mode) return;
    cursor = { lat: e.latlng.lat, lon: e.latlng.lng };
    drawGhost();
    showReadout();
  });
}

// ------------------------------------------------------------------ placing

function startMode(kind) {
  mode = kind;
  picked = [];
  startPick(OWNER, onMapPick, cancelMode);
  map.getContainer().classList.add('is-picking');
  closePanelOnMobile();
  syncPicking();
  announce(FLOW[kind].hint);
}

/** Stop placing, throwing away anything half-built. */
function cancelMode() {
  mode = null;
  picked = [];
  stopPick(OWNER);
  map.getContainer().classList.remove('is-picking');
  cursor = null;
  cancelAnimationFrame(moveFrame);
  clearGhost();
  showReadout();
  syncPicking();
}

function onMapPick(ll) {
  if (!mode) return;
  const p = { lat: ll.lat, lon: ll.lng };
  // A circle's edge on its own centre would have no size
  if (mode === 'circle' && picked.length === 1 && distance(picked[0], p) === 0) { announce('Click a little way from the centre to set the size.'); return; }
  picked.push(p);
  cursor = null; // until the mouse moves again, measure only what was clicked
  drawGhost();
  showReadout();
  const want = FLOW[mode].clicks;
  if (picked.length >= want) { finishMode(); return; }
  if ((mode === 'area' || mode === 'line') && picked.length >= MAX_RING) { finishMode(); return; }
  syncPicking();
  const sofar = readoutFor(mode, picked);
  announce(mode === 'arrow' ? 'Now click where the arrow should point.'
    : mode === 'circle' ? 'Now click a point on the edge of the circle.'
      : mode === 'line' ? `${picked.length} point${picked.length === 1 ? '' : 's'} so far${sofar ? `. ${sofar}` : ''}. Press "Finish the line" when it is right.`
        : `${picked.length} corner${picked.length === 1 ? '' : 's'} so far${sofar ? `. ${sofar}` : ''}. Press "Finish the area" when the shape is right.`);
}

/** Enough points: ask for the words and colour. */
function finishMode() {
  if (!mode) return;
  if (mode === 'area' && picked.length < 3) { announce('An area needs at least three corners.'); return; }
  if (mode === 'line' && picked.length < 2) { announce('A line needs at least two points.'); return; }
  const drafts = {
    label: () => ({ kind: 'label', at: picked[0] }),
    arrow: () => ({ kind: 'arrow', from: picked[0], to: picked[1] }),
    line: () => ({ kind: 'line', points: picked.slice(), measure: true }),
    area: () => ({ kind: 'area', ring: picked.slice(), measure: true }),
    circle: () => ({ kind: 'circle', at: picked[0], radius: distance(picked[0], picked[1]), measure: true }),
  };
  const draft = drafts[mode]();
  const kind = mode;
  cancelMode();
  openDialog({ kind, draft });
}

/** The buttons and the hint line, kept in step with what is being placed. */
function syncPicking() {
  const on = !!mode;
  ANNO_KINDS.forEach((k) => $(`#anno-add-${k}`).setAttribute('aria-pressed', String(mode === k)));
  $('#anno-hint').hidden = !on;
  $('#anno-hint').textContent = on ? FLOW[mode].hint : '';
  $('#anno-pick-actions').hidden = !on;
  const finish = on && FLOW[mode].finish;
  $('#anno-finish').hidden = !finish;
  if (finish) $('#anno-finish').textContent = finish;
  $('#anno-finish').disabled = !!finish && picked.length < FLOW[mode].min;
  $('#anno-back').hidden = !on || mode === 'label';
  $('#anno-back').disabled = !picked.length;
}

// ------------------------------------------------------------------ the dialog

function colourRadios(selected) {
  const inPalette = ANNO_PALETTE.some((c) => c.toLowerCase() === String(selected).toLowerCase());
  return ANNO_PALETTE.map((c, i) => `
    <label class="color-opt" title="Colour ${i + 1}">
      <input type="radio" name="anno-colour" value="${c}" ${c.toLowerCase() === String(selected).toLowerCase() ? 'checked' : ''}>
      <span class="color-dot" style="background:${c}"></span><span class="sr-only">${c}</span>
    </label>`).join('') +
    `<label class="color-custom"><span>Custom</span><input type="color" id="anno-colour-custom" value="${inPalette ? ANNO_DEFAULT_COLOR : selected}"></label>`;
}

/**
 * Open the words-and-colour dialog, either for something just placed (`draft`)
 * or for one already on the map (`existing`).
 */
function openDialog({ kind, draft = null, existing = null }) {
  editing = { kind, draft, existing };
  const text = existing ? existing.text : '';
  const colour = existing ? existing.color : ANNO_DEFAULT_COLOR;
  $('#anno-dlg-title').textContent = existing ? `Edit ${KIND_LABELS[kind].toLowerCase()}` : KIND_LABELS[kind];
  $('#anno-text').value = text;
  $('#anno-text-err').hidden = true;
  $('#anno-text').removeAttribute('aria-invalid');
  // An arrow or an area can speak for itself; a label is only words
  $('#anno-text-opt').hidden = kind === 'label';
  $('#anno-text-hint').textContent = kind === 'label'
    ? 'Keep it short so it reads on the map.'
    : 'Keep it short so it reads on the map. Leave it empty for no words at all.';
  $('#anno-colours').innerHTML = colourRadios(colour);
  // What it measures, worked out from the shape as placed
  const shape = existing || cleanAnnotation(draft);
  const m = shape ? annoMeasure(shape) : { rows: [], warning: '' };
  $('#anno-figures').innerHTML = m.rows.map((r) => `<dt>${esc(r.name)}</dt><dd>${esc(r.value)}</dd>`).join('');
  $('#anno-measure-box').hidden = !m.rows.length;
  $('#anno-measure-warn').hidden = !m.warning;
  $('#anno-measure-warn').textContent = m.warning;
  $('#anno-measure-show-row').hidden = !MEASURED_KINDS.includes(kind);
  $('#anno-measure-show').checked = existing ? !!existing.measure : true;
  $('#anno-copy').textContent = 'Copy measurements';
  $('#anno-delete').hidden = !existing;
  $('#dlg-anno').showModal();
  $('#anno-text').focus();
}

function chosenColour() {
  const picked = $('#anno-colours').querySelector('input[name="anno-colour"]:checked');
  return picked ? picked.value : $('#anno-colour-custom').value;
}

function onSubmit(e) {
  if (!editing) return;
  const text = $('#anno-text').value.trim();
  if (editing.kind === 'label' && !text) {
    e.preventDefault(); // a label is nothing but its words
    $('#anno-text-err').hidden = false;
    $('#anno-text').setAttribute('aria-invalid', 'true');
    $('#anno-text').focus();
    return;
  }
  const color = chosenColour();
  const measure = MEASURED_KINDS.includes(editing.kind) ? { measure: $('#anno-measure-show').checked } : {};
  if (editing.existing) {
    updateAnnotation(editing.existing.id, { text, color, ...measure });
    announce(`${KIND_LABELS[editing.kind]} updated`);
  } else if (annotations.items.length >= MAX_ANNOTATIONS) {
    toast(`You can have up to ${MAX_ANNOTATIONS} annotations. Remove one before adding another.`, 'error');
  } else if (addAnnotation({ ...editing.draft, text, color, ...measure })) {
    announce(`${KIND_LABELS[editing.kind]} added`);
  } else {
    toast("That annotation couldn't be added.", 'error');
  }
  editing = null;
}

/** Copy the figures shown in the dialog, with the words as they are typed now. */
async function copyFigures() {
  if (!editing) return;
  const shape = cleanAnnotation({ ...(editing.existing || editing.draft), text: $('#anno-text').value });
  if (!shape) return;
  try {
    await navigator.clipboard.writeText(annoMeasureText(shape));
    $('#anno-copy').textContent = 'Copied';
    announce('Measurements copied');
  } catch {
    toast("The measurements couldn't be copied. Select them in the box and copy them instead.", 'error');
  }
}

function openEditor(id) {
  const a = findAnnotation(id);
  if (a) openDialog({ kind: a.kind, existing: a });
}

function deleteEditing() {
  if (!editing?.existing) return;
  const id = editing.existing.id;
  const kind = editing.kind;
  editing = null;
  $('#dlg-anno').close();
  const gone = removeAnnotation(id);
  if (!gone) return;
  toast(`${KIND_LABELS[kind]} removed.`, 'info', {
    action: { label: 'Undo', onClick: () => { restoreAnnotation(gone.item, gone.index); announce(`${KIND_LABELS[kind]} put back`); } },
  });
}

// ------------------------------------------------------------------ the list

function renderAnnoList() {
  const list = $('#anno-list');
  const items = annotations.items;
  const summary = annoSummary();
  $('#anno-summary').textContent = summary || 'None yet';
  $('#anno-actions').hidden = !items.length;
  list.innerHTML = items.map((a, i) => `
    <li class="anno-item">
      <span class="anno-swatch" style="background:${esc(a.color)}" aria-hidden="true"></span>
      <span class="anno-text">
        <span class="anno-kind">${esc(KIND_LABELS[a.kind])}</span>
        <span class="anno-words">${a.text ? esc(a.text) : '<span class="muted">No words</span>'}</span>
        ${(() => { const b = annoMeasure(a).brief; return b ? `<span class="anno-figure">${esc(b)}</span>` : ''; })()}
      </span>
      <button type="button" class="link-btn" data-anno-show="${i}">Show</button>
      <button type="button" class="link-btn" data-anno-edit="${i}">Edit</button>
    </li>`).join('');
}

/** Bring one into view. */
function showAnnotation(a) {
  const b = annoBounds([a]);
  if (!b) return;
  const bounds = L.latLngBounds(b);
  if (a.kind === 'label') map.setView([a.at.lat, a.at.lon], Math.max(map.getZoom(), 15));
  else map.fitBounds(bounds, { padding: [60, 60], maxZoom: 17 });
  closePanelOnMobile();
}

// ------------------------------------------------------------------ start-up

function refresh() {
  redraw();
  renderAnnoList();
}

function init() {
  $('#anno-box').hidden = false;

  ANNO_KINDS.forEach((k) => {
    $(`#anno-add-${k}`).addEventListener('click', () => (mode === k ? cancelMode() : startMode(k)));
  });
  map.on('mousemove', onMapMove);
  map.on('mouseout', () => { if (mode) { cursor = null; drawGhost(); showReadout(); } });
  $('#anno-copy').addEventListener('click', copyFigures);
  $('#anno-finish').addEventListener('click', finishMode);
  $('#anno-back').addEventListener('click', () => {
    picked.pop();
    drawGhost();
    showReadout();
    syncPicking();
    announce(picked.length ? `${picked.length} point${picked.length === 1 ? '' : 's'} left` : 'All points removed');
  });
  $('#anno-cancel').addEventListener('click', () => { cancelMode(); announce('Cancelled'); });

  $('#anno-show').addEventListener('change', (e) => {
    annotations.visible = e.target.checked;
    changedAnnotations();
    announce(`Annotations ${annotations.visible ? 'shown' : 'hidden'}`);
  });

  $('#anno-zoom').addEventListener('click', () => {
    const b = annoBounds();
    if (!b) return;
    map.fitBounds(L.latLngBounds(b), { padding: [60, 60], maxZoom: 17 });
    closePanelOnMobile();
  });

  $('#anno-clear').addEventListener('click', () => {
    const n = annotations.items.length;
    if (!n) return;
    const old = clearAnnotations();
    toast(`${n} annotation${n === 1 ? '' : 's'} removed.`, 'info', {
      action: { label: 'Undo', onClick: () => { setAnnotations(old); announce('Annotations put back'); } },
    });
  });

  $('#anno-list').addEventListener('click', (e) => {
    const show = e.target.closest('[data-anno-show]');
    const edit = e.target.closest('[data-anno-edit]');
    if (show) { const a = annotations.items[Number(show.dataset.annoShow)]; if (a) showAnnotation(a); }
    if (edit) { const a = annotations.items[Number(edit.dataset.annoEdit)]; if (a) openDialog({ kind: a.kind, existing: a }); }
  });

  $('#anno-form').addEventListener('submit', onSubmit);
  $('#anno-delete').addEventListener('click', deleteEditing);
  $('#dlg-anno').addEventListener('close', () => { editing = null; });
  // Choosing a custom colour should select it, not leave a palette colour ticked
  $('#anno-colours').addEventListener('input', (e) => {
    if (e.target.type !== 'color') return;
    const checked = $('#anno-colours').querySelector('input[name="anno-colour"]:checked');
    if (checked) checked.checked = false;
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mapClick.owner === OWNER) { cancelMode(); announce('Cancelled'); }
  });

  onAnnoChange(refresh);
  syncPicking();
}

if (FEATURES.annotations) init();

/** Draw the annotations saved from last time, once they have been read back. */
export function showSavedAnnotations() {
  if (!FEATURES.annotations) return;
  $('#anno-show').checked = annotations.visible;
  refresh();
}

// For other parts of the app and for tests
export const annoUi = { get mode() { return mode; }, startMode, cancelMode, refresh };

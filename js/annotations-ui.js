/* global L */
// The "Annotations" box in the Datasets panel: place a label, an arrow or a
// shaded area by clicking the map, then edit its words and colour. The
// annotations make up their own layer, kept with the project and drawn on the
// PDF report and in videos.
//
// Only shown when the annotations preview is switched on (see FEATURES in config.js).

import {
  ANNO_DEFAULT_COLOR, ANNO_PALETTE, KIND_LABELS, MAX_ANNOTATIONS, MAX_RING,
  addAnnotation, annoBounds, annoSummary, annotations, changedAnnotations, clearAnnotations,
  findAnnotation, onAnnoChange, removeAnnotation, restoreAnnotation, setAnnotations, shownAnnotations,
  updateAnnotation,
} from './annotations.js';
import { drawAnnoLayer } from './annotationlayer.js';
import { FEATURES } from './config.js';
import { map, mapClick, startPick, stopPick } from './mapview.js';
import { $, announce, closePanelOnMobile, esc, toast } from './util.js';

const OWNER = 'anno';

/** How each kind is placed, and what to say while it is being placed. */
const FLOW = {
  label: { clicks: 1, hint: 'Click the spot you want to label. Press Escape to cancel.' },
  arrow: { clicks: 2, hint: 'Click where the arrow should start, then where it should point. Press Escape to cancel.' },
  area: { clicks: Infinity, hint: 'Click each corner of the area, then press "Finish the area". Press Escape to cancel.' },
};

let group = null;      // the drawn annotations
let ghost = null;      // the preview while one is being placed
let mode = null;       // the kind being placed, or null
let picked = [];       // the points clicked so far
let editing = null;    // { kind, existing, draft } while the dialog is open

// ------------------------------------------------------------------ drawing

function redraw() {
  if (group) { map.removeLayer(group); group = null; }
  const items = shownAnnotations();
  if (items.length) group = drawAnnoLayer(map, items, { onClick: openEditor });
}

function clearGhost() {
  if (ghost) { map.removeLayer(ghost); ghost = null; }
}

/** Show what has been clicked so far, so it is clear what is being built. */
function drawGhost() {
  clearGhost();
  if (!mode || !picked.length) return;
  const latlngs = picked.map((p) => [p.lat, p.lon]);
  const parts = picked.map((p) => L.circleMarker([p.lat, p.lon], {
    radius: 5, color: '#6d28d9', weight: 2, fillColor: '#8b5cf6', fillOpacity: 0.9, interactive: false,
  }));
  if (mode === 'arrow' && latlngs.length > 1) parts.push(L.polyline(latlngs, { color: '#6d28d9', weight: 3, dashArray: '6 5', interactive: false }));
  if (mode === 'area' && latlngs.length > 1) {
    parts.push(latlngs.length > 2
      ? L.polygon(latlngs, { color: '#6d28d9', weight: 2, dashArray: '6 5', fillColor: '#8b5cf6', fillOpacity: 0.12, interactive: false })
      : L.polyline(latlngs, { color: '#6d28d9', weight: 2, dashArray: '6 5', interactive: false }));
  }
  ghost = L.layerGroup(parts).addTo(map);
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
  clearGhost();
  syncPicking();
}

function onMapPick(ll) {
  if (!mode) return;
  picked.push({ lat: ll.lat, lon: ll.lng });
  drawGhost();
  const want = FLOW[mode].clicks;
  if (picked.length >= want) { finishMode(); return; }
  if (mode === 'area' && picked.length >= MAX_RING) { finishMode(); return; }
  syncPicking();
  announce(mode === 'arrow'
    ? 'Now click where the arrow should point.'
    : `${picked.length} corner${picked.length === 1 ? '' : 's'} so far. Press "Finish the area" when the shape is right.`);
}

/** Enough points: ask for the words and colour. */
function finishMode() {
  if (!mode) return;
  if (mode === 'area' && picked.length < 3) { announce('An area needs at least three corners.'); return; }
  const draft = mode === 'label' ? { kind: 'label', at: picked[0] }
    : mode === 'arrow' ? { kind: 'arrow', from: picked[0], to: picked[1] }
      : { kind: 'area', ring: picked.slice() };
  const kind = mode;
  cancelMode();
  openDialog({ kind, draft });
}

/** The buttons and the hint line, kept in step with what is being placed. */
function syncPicking() {
  const on = !!mode;
  ['label', 'arrow', 'area'].forEach((k) => $(`#anno-add-${k}`).setAttribute('aria-pressed', String(mode === k)));
  $('#anno-hint').hidden = !on;
  $('#anno-hint').textContent = on ? FLOW[mode].hint : '';
  $('#anno-pick-actions').hidden = !on;
  $('#anno-finish').hidden = mode !== 'area';
  $('#anno-finish').disabled = mode === 'area' && picked.length < 3;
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
  if (editing.existing) {
    updateAnnotation(editing.existing.id, { text, color });
    announce(`${KIND_LABELS[editing.kind]} updated`);
  } else if (annotations.items.length >= MAX_ANNOTATIONS) {
    toast(`You can have up to ${MAX_ANNOTATIONS} annotations. Remove one before adding another.`, 'error');
  } else if (addAnnotation({ ...editing.draft, text, color })) {
    announce(`${KIND_LABELS[editing.kind]} added`);
  } else {
    toast("That annotation couldn't be added.", 'error');
  }
  editing = null;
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

  ['label', 'arrow', 'area'].forEach((k) => {
    $(`#anno-add-${k}`).addEventListener('click', () => (mode === k ? cancelMode() : startMode(k)));
  });
  $('#anno-finish').addEventListener('click', finishMode);
  $('#anno-back').addEventListener('click', () => {
    picked.pop();
    drawGhost();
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

/* global L */
// "How far in…?" in the Datasets panel: travel time areas (isochrones).
// Choose a starting place, how someone travels and how fast, and up to four
// times, and the map is shaded with everywhere they could get to.
//
// Following roads asks a routing service (REACH_SERVICE in config.js), sending
// only the starting place and the settings. A rough estimate is worked out
// here and sends nothing. The working out itself is in reach.js.
//
// Can be switched off with ?reach=0 (see FEATURES in config.js).

import { trackEvent } from './analytics.js';
import { FEATURES, REACH_SERVICE } from './config.js';
import { parseCombined } from './coords.js';
import { formatArea, formatLength } from './measure.js';
import { map, mapClick, startPick, stopPick } from './mapview.js';
import {
  BAND_COLOURS, BAND_FILL_OPACITY, DETOUR, MODES, bandArea, bandLabel, checkSettings, cleanResult, cleanSettings,
  MIN_ASK_GAP, describe, estimateBands, estimateKmh, formatSpeed, fromUnit, longestMinutes, parseMinutes, reach, reachBounds, reachCredit,
  reachGeoJSON, readServiceAnswer, serviceUrl, timeFactor, toUnit,
} from './reach.js';
import { DEFAULT_SPEED_UNIT } from './state.js';
import * as store from './store.js';
import { $, $$, announce, closePanelOnMobile, download, esc } from './util.js';

/** Under the data, so markers and routes stay on top of the shading. */
const PANE = 'dmReach';
const PANE_Z = 350;
const TIMEOUT = 30000;

const online = () => !!REACH_SERVICE;
/** Settings tidied, and kept to rough estimates when no routing service is set up. */
const tidy = (s) => { const t = cleanSettings(s); if (!online()) t.method = 'estimate'; return t; };

let settings = tidy({ unit: DEFAULT_SPEED_UNIT });
let place = null;     // { lat, lon }: the starting place, before or after working out
let layer = null;     // the shaded areas and the start marker
let busy = null;      // AbortController while asking the routing service
let renderer = null;
let lastAsk = 0;      // when the routing service was last asked

// ------------------------------------------------------------------ the form

/**
 * The typed values (percent, speed, minutes) read into the settings. The speed box
 * always shows the speed for the way of travelling chosen, in the units chosen,
 * because those two are taken in as soon as they change (see onFormChange).
 */
function readForm() {
  const s = { ...settings, speeds: { ...settings.speeds } };
  const pc = Number($('#rc-percent').value);
  if ($('#rc-percent').value.trim() !== '' && Number.isFinite(pc)) s.percent = pc;
  const sp = Number($('#rc-speed').value);
  const speedShown = s.mode !== 'car' || s.carSpeed === 'fixed';
  if (speedShown && $('#rc-speed').value.trim() !== '' && Number.isFinite(sp) && sp > 0) s.speeds[s.mode] = fromUnit(sp, s.unit);
  const mins = parseMinutes($('#rc-minutes').value);
  if (mins.minutes) s.minutes = mins.minutes;
  return { s: tidy(s), minutesError: mins.error || null };
}

function fillForm() {
  const s = settings;
  $$('input[name=rc-mode]').forEach((r) => { r.checked = r.value === s.mode; });
  $$('input[name=rc-method]').forEach((r) => { r.checked = r.value === (online() ? s.method : 'estimate'); });
  $('#rc-car-speed').value = s.carSpeed;
  $('#rc-unit').value = s.unit;
  $('#rc-percent').value = String(s.percent);
  $('#rc-minutes').value = s.minutes.join(', ');
  showSpeed();
}

/** Show the speed controls that apply to the way of travelling chosen. */
function showSpeed() {
  const s = settings;
  const car = s.mode === 'car';
  const m = MODES[s.mode];
  $('#rc-car-speed-row').hidden = !car;
  $('#rc-percent-row').hidden = !(car && s.carSpeed === 'percent');
  $('#rc-speed-row').hidden = car && s.carSpeed !== 'fixed';
  const v = toUnit(s.speeds[s.mode], s.unit);
  $('#rc-speed').value = String(Math.round(v * 10) / 10);
  $('#rc-speed').min = String(Math.ceil(toUnit(m.min, s.unit)));
  $('#rc-speed').max = String(Math.floor(toUnit(m.max, s.unit)));
  $('#rc-speed').setAttribute('aria-label', `${m.label} speed`);
  const both = (kmh) => `${formatSpeed(kmh, 'mph')} (${formatSpeed(kmh, 'kmh')})`;
  const est = s.method === 'estimate';
  let hint = '';
  if (s.mode === 'walk') hint = `An everyday walking pace is about ${both(5)}; a brisk walk ${both(6.5)}, a jog about ${both(10)}.`;
  else if (s.mode === 'cycle') hint = `An everyday cyclist rides at about ${both(18)}; a fast one ${both(28)}.`;
  else if (s.carSpeed === 'roads') hint = est ? `A rough estimate assumes an average of ${both(estimateKmh(s))}.` : 'The usual speed for each kind of road, from its speed limit and type, with no traffic.';
  else if (s.carSpeed === 'percent') hint = `20 is 20% faster than usual everywhere (e.g. 60 in a 50 limit); a minus number such as −30 is slower, as in heavy traffic.${est ? ` A rough estimate starts from an average of ${both(48)}, so this is ${both(estimateKmh(s))}.` : ''}`;
  else hint = 'Every road, from side streets to motorways, is driven at this average speed.';
  $('#rc-speed-hint').textContent = hint;
  $('#rc-minutes-hint').textContent = `Up to 4 times, e.g. 10, 20, 30, each with its own shade. The longest is ${longestMinutes(s)} minutes${est ? '' : timeFactor(s) !== 1 ? ' at this speed' : ''}.`;
}

function setError(msg, { offerEstimate = false } = {}) {
  const el = $('#rc-error');
  el.hidden = !msg;
  el.textContent = msg || '';
  if (msg && offerEstimate) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-sm rc-fallback';
    b.textContent = 'Use a rough estimate instead';
    b.addEventListener('click', () => {
      const r = $('input[name=rc-method][value=estimate]');
      r.checked = true;
      onFormChange({ target: r });
      go();
    });
    el.append(' ', b);
  }
}

function setBusy(text) {
  $('#rc-busy').hidden = !text;
  $('#rc-busy').textContent = text || '';
  $('#rc-go').disabled = !!text;
}

// ------------------------------------------------------------------ the start

function showPlace() {
  const p = $('#rc-place');
  p.hidden = !place;
  p.innerHTML = place ? `Starting from <span class="mono">${place.lat.toFixed(5)}, ${place.lon.toFixed(5)}</span>` : '';
}

/**
 * Choosing a start never sends it anywhere by itself: following roads waits for
 * "Show travel areas" (as Help → Privacy promises). Once areas are shown, moving
 * the start works them out again, and a rough estimate (which sends nothing) is
 * worked out straight away.
 */
function setPlace(lat, lon) {
  place = { lat, lon };
  stopPicking();
  showPlace();
  draw();
  if (reach.result || settings.method === 'estimate') go();
  else announce('Starting place chosen. Press Show travel areas to work them out.');
}

function startPicking() {
  startPick('reach', (ll) => { setPlace(ll.lat, ll.lng); $('#rc-pick').focus(); }, stopPicking);
  $('#rc-pick').setAttribute('aria-pressed', 'true');
  $('#rc-pick').textContent = 'Click the map… (Esc to cancel)';
  map.getContainer().classList.add('is-picking');
  closePanelOnMobile();
  announce('Click the map to choose where to start from. Press Escape to cancel.');
}

function stopPicking() {
  stopPick('reach');
  $('#rc-pick').setAttribute('aria-pressed', 'false');
  $('#rc-pick').textContent = 'Pick on the map';
  map.getContainer().classList.remove('is-picking');
}

// ------------------------------------------------------------------ working it out

async function go() {
  const { s, minutesError } = readForm();
  settings = s;
  saveSettings();
  if (minutesError) { setError(minutesError); $('#rc-minutes').setAttribute('aria-invalid', 'true'); $('#rc-minutes').focus(); return; }
  $('#rc-minutes').removeAttribute('aria-invalid');
  if (!place) { setError('Choose a starting place first: pick it on the map, use the map centre or type its coordinates.'); return; }
  const problem = checkSettings(s);
  if (problem) { setError(problem); return; }
  setError('');
  busy?.abort();

  busy = null;
  setBusy('');
  if (s.method === 'estimate') {
    show({ place: { ...place }, settings: s, method: 'estimate', made: Date.now(), bands: estimateBands(place, s) });
    return;
  }

  const ctl = new AbortController();
  busy = ctl;
  const timer = setTimeout(() => ctl.abort('timeout'), TIMEOUT);
  setBusy('Working out the areas along roads and paths…');
  try {
    // Kind to the free service: never more than one request a second, however fast the start is dragged about
    const wait = lastAsk + MIN_ASK_GAP - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (busy !== ctl) return;
    lastAsk = Date.now();
    let res;
    try {
      res = await fetch(serviceUrl(REACH_SERVICE, place, s), { signal: ctl.signal, referrerPolicy: 'no-referrer', credentials: 'omit' });
    } catch (e) {
      if (ctl.signal.aborted && ctl.signal.reason !== 'timeout') return; // replaced by a newer request
      throw Object.assign(new Error(ctl.signal.reason === 'timeout'
        ? 'The routing service took too long to answer. It may be busy; try again in a minute, or use a rough estimate.'
        : "The routing service couldn't be reached. You may be offline, or it may be down for a while."), { offerEstimate: true });
    }
    if (res.status === 429) throw Object.assign(new Error('The routing service is busy (it limits how often it can be asked). Try again in a minute, or use a rough estimate.'), { offerEstimate: true });
    let json = null;
    try { json = await res.json(); } catch { /* not JSON: dealt with below */ }
    if (busy !== ctl) return;
    if (!json) throw Object.assign(new Error(`The routing service didn't give a usable answer (error ${res.status}).`), { offerEstimate: true });
    const bands = readServiceAnswer(json, s);
    show({ place: { ...place }, settings: s, method: 'roads', made: Date.now(), bands });
  } catch (e) {
    if (busy !== ctl) return;
    setError(e.message || 'Something went wrong working out the areas.', { offerEstimate: !!e.offerEstimate });
    announce(e.message || 'Something went wrong');
  } finally {
    clearTimeout(timer);
    if (busy === ctl) { busy = null; setBusy(''); }
  }
}

function show(result) {
  reach.result = result;
  draw();
  list();
  store.set('reach', result);
  trackEvent(result.method === 'estimate' ? 'reach-estimate' : 'reach');
  const b = reachBounds(result);
  if (b && !map.getBounds().contains(L.latLngBounds(b))) map.fitBounds(L.latLngBounds(b), { padding: [40, 40], maxZoom: 16 });
  announce(`Travel areas shown: ${result.bands.map((x) => bandLabel(x.minutes).toLowerCase()).join(', ')}, ${describe(result.settings).toLowerCase()}.`);
}

// ------------------------------------------------------------------ the map

function ensurePane() {
  if (!map.getPane(PANE)) map.createPane(PANE).style.zIndex = PANE_Z;
  renderer = renderer || L.svg({ pane: PANE, padding: 0.5 });
}

function draw() {
  if (layer) layer.remove();
  layer = null;
  const r = reach.result;
  const parts = [];
  if (r && reach.visible) {
    ensurePane();
    // Longest time first, so the shorter ones sit on top and the shading deepens towards the start
    [...r.bands].reverse().forEach((b) => {
      const k = r.bands.indexOf(b);
      const color = BAND_COLOURS[k % BAND_COLOURS.length];
      // The credit goes into the map's attribution line, and so onto the PDF and videos too
      const style = { color, weight: 1.5, opacity: 0.9, fillColor: color, fillOpacity: BAND_FILL_OPACITY, interactive: false, pane: PANE, renderer, dashArray: r.method === 'estimate' ? '6 5' : null, attribution: reachCredit(r) || null };
      for (const poly of b.polys) {
        const shape = L.polygon(poly.map((ring) => ring.map((p) => [p.lat, p.lon])), style);
        shape.dmReach = { minutes: b.minutes, band: k }; // capture.js draws these on the PDF and videos
        shape.dmStyle = style;
        parts.push(shape);
      }
    });
  }
  const at = place || r?.place;
  if (at && (reach.visible || !r)) {
    const start = L.marker([at.lat, at.lon], {
      draggable: true, keyboard: false, title: 'Starting place for travel areas (drag to move it)',
      icon: L.divIcon({ className: 'rc-start', html: '<span></span>', iconSize: [18, 18], iconAnchor: [9, 9] }),
    });
    start.dmReach = { start: true };
    start.on('dragend', () => { const ll = start.getLatLng(); setPlace(ll.lat, ll.lng); });
    parts.push(start);
  }
  if (parts.length) layer = L.layerGroup(parts).addTo(map);
}

function list() {
  const r = reach.result;
  const box = $('#rc-results');
  $('#rc-actions').hidden = !r;
  $('#reach-box').classList.toggle('is-on', !!r);
  if (!r) {
    box.innerHTML = '';
    $('#reach-summary').textContent = 'Travel time areas';
    return;
  }
  const times = r.bands.map((b) => b.minutes);
  $('#reach-summary').textContent = `${times.join(', ')} min ${MODES[r.settings.mode].how}${r.method === 'estimate' ? ' (estimate)' : ''}`;
  const rows = r.bands.map((b, k) => {
    const color = BAND_COLOURS[k % BAND_COLOURS.length];
    const extra = r.method === 'estimate' ? ` · up to ${esc(formatLength(b.radius))} away` : '';
    return `<li><span class="rc-swatch" style="--c:${color}" aria-hidden="true"></span><span class="rc-band">${esc(bandLabel(b.minutes))}</span><span class="rc-area">${esc(formatArea(bandArea(b)))}${extra}</span></li>`;
  }).join('');
  const how = r.method === 'estimate'
    ? `Rough estimate: ${esc(formatSpeed(estimateKmh(r.settings), r.settings.unit))} for the time, as the crow flies, × ${DETOUR} for roads that wind about. Real areas follow the roads, so they're never this round.`
    : `Following roads and paths (© OpenStreetMap contributors, worked out by Valhalla), with no traffic and no waiting at junctions.${timeFactor(r.settings) !== 1 ? ` Worked out as the areas for ${r.bands.map((b) => Math.round(b.minutes * timeFactor(r.settings) * 10) / 10).join(', ')} minutes at usual speeds.` : ''}`;
  box.innerHTML = `<p class="rc-what">${esc(describe(r.settings))}</p><ul class="rc-list">${rows}</ul><p class="hint">${how}</p>`;
}

// ------------------------------------------------------------------ saving

function saveSettings() { store.set('reach-settings', settings); }

function saveGeoJSON() {
  const r = reach.result;
  if (!r) return;
  const name = `travel-areas-${r.settings.mode}-${r.bands.map((b) => b.minutes).join('-')}min.geojson`;
  download(name, JSON.stringify(reachGeoJSON(r), null, 1), 'application/geo+json');
  announce('Travel areas saved as GeoJSON');
}

function clear() {
  busy?.abort();
  busy = null;
  setBusy('');
  reach.result = null;
  place = null;
  store.set('reach', null);
  stopPicking();
  setError('');
  showPlace();
  draw();
  list();
  announce('Travel areas cleared');
  $('#rc-pick').focus();
}

function onFormChange(e) {
  const t = e?.target;
  settings = readForm().s; // keep what has been typed so far
  if (t?.name === 'rc-mode') settings.mode = t.value;
  else if (t?.name === 'rc-method') settings.method = online() ? t.value : 'estimate';
  else if (t?.id === 'rc-car-speed') settings.carSpeed = t.value;
  else if (t?.id === 'rc-unit') settings.unit = t.value; // speeds are kept in km/h, so they're just shown again
  settings = tidy(settings);
  showSpeed();
  saveSettings();
}

// ------------------------------------------------------------------ start-up

function init() {
  $('#reach-box').hidden = false;
  if (!online()) {
    // Only rough estimates: no routing service is set up
    $$('.rc-method, .rc-method-note').forEach((el) => { el.hidden = true; });
    $$('.rc-method')[1].hidden = false;
    $$('.rc-method-note')[1].hidden = false;
  } else {
    $('#help-reach-privacy').hidden = false;
    try { $('#rc-service-host').textContent = new URL(REACH_SERVICE).host; } catch { $('#rc-service-host').textContent = REACH_SERVICE; }
  }
  fillForm();
  $('#rc-pick').addEventListener('click', () => (mapClick.owner === 'reach' ? stopPicking() : startPicking()));
  $('#rc-centre').addEventListener('click', () => { const c = map.getCenter(); setPlace(c.lat, c.lng); });
  const typed = () => {
    const ll = parseCombined($('#rc-coords').value);
    const err = $('#rc-coords-err');
    err.hidden = !!ll;
    err.textContent = ll ? '' : "Those coordinates couldn't be read. Try latitude, longitude, e.g. 51.5074, -0.1278.";
    $('#rc-coords').toggleAttribute('aria-invalid', !ll);
    if (!ll) { $('#rc-coords').focus(); return; }
    setPlace(ll[0], ll[1]);
    if (!map.getBounds().contains([ll[0], ll[1]])) map.panTo([ll[0], ll[1]]);
  };
  $('#rc-coords-go').addEventListener('click', typed);
  $('#rc-coords').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); typed(); } });
  $('#reach-form').addEventListener('change', (e) => { if (e.target.id !== 'rc-coords' && e.target.id !== 'rc-show') onFormChange(e); });
  $('#reach-form').addEventListener('submit', (e) => { e.preventDefault(); go(); });
  $('#rc-show').addEventListener('change', () => {
    reach.visible = $('#rc-show').checked;
    draw();
    announce(`Travel areas ${reach.visible ? 'shown' : 'hidden'}`);
  });
  $('#rc-zoom').addEventListener('click', () => {
    const b = reachBounds(reach.result);
    if (!b) return;
    map.fitBounds(L.latLngBounds(b), { padding: [40, 40], maxZoom: 16 });
    closePanelOnMobile();
  });
  $('#rc-geojson').addEventListener('click', saveGeoJSON);
  $('#rc-clear').addEventListener('click', clear);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && mapClick.owner === 'reach') { stopPicking(); announce('Picking cancelled'); } });
}

/**
 * Show travel areas from a project file, or take them away (null). The file's
 * settings come with them, so the panel matches what's drawn. Nothing is sent.
 */
export function setReach(result) {
  busy?.abort();
  busy = null;
  if (FEATURES.reach) { setBusy(''); setError(''); stopPicking(); }
  reach.result = result || null;
  place = result ? { ...result.place } : null;
  if (result) { settings = tidy(result.settings); saveSettings(); }
  store.set('reach', reach.result);
  if (!FEATURES.reach) return;
  fillForm();
  showPlace();
  draw();
  list();
}

/** Put back the settings and the areas from the last visit. */
export async function showSavedReach() {
  if (!FEATURES.reach) return;
  const saved = await store.get('reach-settings');
  if (saved) { settings = tidy(saved); fillForm(); }
  const r = cleanResult(await store.get('reach'));
  if (r) {
    reach.result = r;
    place = { ...r.place };
    showPlace();
    draw();
    list();
  }
}

if (FEATURES.reach) init();

// For other parts of the app (and tests)
export const travelAreas = { setPlace, go, get result() { return reach.result; }, get place() { return place; } };

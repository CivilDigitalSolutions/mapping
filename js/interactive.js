// Save the map as one interactive HTML file a client can open in any browser:
// zoom, click points, see tables and play the replay, with nothing to install.
// Leaflet, the viewer (viewer/) and the data are all inside the file; only the
// map background is loaded from the internet when it's opened.

import { MAX_SECTORS, cellActive, cellSectors, sectorOutline, sectorsExtent } from './cellsites.js';
import { BASEMAPS, FILE_STREET_MAP } from './config.js';
import { binColour, getScale, NO_VALUE, RAMP_CSS } from './colour.js';
import { displayTimeZone } from './dates.js';
import { anchorFor, markerSvg } from './icons.js';
import { layers } from './state.js';
import { shownAnnotations } from './annotations.js';
import { annoParts } from './annotationlayer.js';
import { BAND_COLOURS, BAND_FILL_OPACITY, bandArea, bandLabel, reachBounds, reachCredit, resultTitle, shownReach } from './reach.js';
import { formatArea } from './measure.js';

const ASSETS = ['vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'viewer/viewer.js', 'viewer/viewer.css'];

async function fetchText(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`Couldn't load ${path}`);
  return res.text();
}

/** Text that is safe inside a <script> or <style> element. */
const inScript = (s) => s.replace(/<\/(script|style)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
const escHtml = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** One dataset as the viewer needs it: only the points the filter shows. */
function datasetData(ds) {
  const l = layers.get(ds.id);
  const mask = l?.mask;
  const keep = [];
  const newIndex = new Map();
  ds.points.forEach((p, i) => { if (!mask || mask[i]) { newIndex.set(i, keep.length); keep.push(i); } });
  const scale = getScale(ds);
  const coloured = scale && Number.isFinite(scale.min);
  const colours = coloured ? [...new Set(keep.map((i) => binColour(scale.bins[i])))] : null;
  const colourIdx = coloured ? new Map(colours.map((c, k) => [c, k])) : null;
  const fields = [...new Set(keep.flatMap((i) => Object.keys(ds.points[i].props || {})))];
  const st = ds.style;
  const pts = keep.map((i) => {
    const p = ds.points[i];
    return [+p.lat.toFixed(7), +p.lon.toFixed(7), p.t ?? null, p.label || '', coloured ? colourIdx.get(binColour(scale.bins[i])) : 0];
  });
  const vals = keep.map((i) => (fields.length ? fields.map((f) => ds.points[i].props?.[f] ?? '') : 0));
  const order = (l?.order || []).map((i) => newIndex.get(i)).filter((i) => i !== undefined);
  const untimed = (l?.untimed || []).map((i) => newIndex.get(i)).filter((i) => i !== undefined);
  const track = pts.map((_, i) => i).filter((i) => pts[i][2] != null).sort((a, b) => pts[a][2] - pts[b][2] || a - b);
  // Marker pictures: one per colour, with templates for numbers of 1 to 5 digits
  const digits = st.numbered ? String(Math.max(1, order.length)).length : 0;
  const icons = {};
  for (const c of [st.color, ...(colours || [])]) {
    icons[c] = [markerSvg({ shape: st.shape, color: c, size: st.size })];
    for (let n = 1; n <= digits; n++) icons[c][n] = markerSvg({ shape: st.shape, color: c, size: st.size, label: '0'.repeat(n) });
  }
  // Cell sectors go into the file as ready-made outlines, so the viewer draws exactly what the app does
  let cell = null;
  if (cellActive(ds)) {
    const { sectors } = cellSectors(ds, mask);
    const shown = sectors.slice(0, MAX_SECTORS);
    const r5 = (n) => +n.toFixed(5);
    cell = {
      count: shown.length,
      capped: sectors.length > shown.length,
      bounds: sectorsExtent(shown),
      shapes: shown.map((s) => [newIndex.get(s.i), sectorOutline(s.lat, s.lon, s.az, s.beam, s.radius).map(([la, lo]) => [r5(la), r5(lo)])]),
    };
  }
  return {
    name: ds.name,
    color: st.color,
    shape: st.shape,
    size: st.size,
    anchor: anchorFor(st.shape, st.size),
    numbered: !!st.numbered,
    showLine: !!st.showLine,
    dash: st.lineStyle === 'dashed' ? '10 8' : st.lineStyle === 'dotted' ? '2 7' : null,
    icons,
    colours,
    scale: coloured ? { title: scale.title, min: `${scale.clipped ? '≤ ' : ''}${scale.format(scale.min)}`, max: `${scale.clipped ? '≥ ' : ''}${scale.format(scale.max)}`, css: RAMP_CSS, missing: keep.some((i) => scale.bins[i] === NO_VALUE) } : null,
    fields,
    pts,
    vals,
    order,
    untimed,
    track,
    cell,
    range: track.length ? [pts[track[0]][2], pts[track[track.length - 1]][2]] : null,
  };
}

const r6 = (n) => +n.toFixed(6);
const r6ll = (p) => [r6(p[0]), r6(p[1])];

/**
 * The annotations shown on the map, as the same ready-made shapes the app draws
 * (see annoParts), in drawing order. The viewer only has to place them.
 */
function annotationData() {
  return shownAnnotations().map((a) => annoParts(a).map((part) => ({
    ...part,
    ...(part.ring ? { ring: part.ring.map(r6ll) } : {}),
    ...(part.points ? { points: part.points.map(r6ll) } : {}),
    ...(part.at ? { at: r6ll(part.at) } : {}),
  })));
}

/** The travel time areas shown on the map, with their key. */
function reachData() {
  const r = shownReach();
  if (!r) return null;
  const ring = (pts) => pts.map((p) => [r6(p.lat), r6(p.lon)]);
  return {
    title: resultTitle(r),
    estimate: r.method === 'estimate',
    credit: !!reachCredit(r), // areas that follow roads carry OpenStreetMap's credit (the viewer has the words)
    start: [r6(r.place.lat), r6(r.place.lon)],
    bounds: reachBounds(r),
    fillOpacity: BAND_FILL_OPACITY,
    bands: r.bands.map((b, k) => ({
      label: bandLabel(b.minutes),
      area: formatArea(bandArea(b)),
      color: BAND_COLOURS[k % BAND_COLOURS.length],
      polys: b.polys.map((poly) => poly.map(ring)),
    })),
  };
}

/**
 * Build the file. opts: { title, branding, basemap, view: null | { center, zoom }, filterText }
 * Returns a Blob (text/html).
 */
export async function buildInteractiveMap(datasets, opts) {
  if (!datasets.length) throw new Error('Switch on at least one dataset to include in the map.');
  const [leafletJs, leafletCss, viewerJs, viewerCss] = await Promise.all(ASSETS.map(fetchText));
  const data = {
    title: opts.title || 'Map',
    org: opts.branding?.name || '',
    logo: opts.branding?.logo || '',
    tz: displayTimeZone(),
    saved: Date.now(),
    filterText: opts.filterText || '',
    basemap: opts.basemap || BASEMAPS[0].id,
    basemaps: BASEMAPS.map((b) => (b.id === FILE_STREET_MAP.id ? FILE_STREET_MAP : b))
      .map((b) => ({ id: b.id, name: b.name, url: b.url, options: b.options })),
    view: opts.view || null,
    datasets: datasets.map(datasetData),
    annotations: annotationData(),
    reach: reachData(),
  };
  const json = JSON.stringify(data).replace(/</g, '\\u003c');
  const title = escHtml(data.title);
  const html = `<!doctype html>
<html lang="${escHtml(document.documentElement.lang || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Data Mapper">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https://tile.openstreetmap.org https://*.tile.opentopomap.org https://server.arcgisonline.com; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>${title}</title>
<style>${inScript(leafletCss)}</style>
<style>${inScript(viewerCss)}</style>
</head>
<body>
<div class="v-app">
  <aside id="v-panel" aria-label="Map key and options">
    <button type="button" class="v-btn v-btn-sm v-close" id="v-close">Close</button>
    <header class="v-head">
      <div id="v-brand"></div>
      <div id="v-org"></div>
      <h1 id="v-title">${title}</h1>
      <p id="v-meta"></p>
    </header>
    <div class="v-row">
      <button type="button" class="v-btn" id="v-replay-open" aria-pressed="false">Replay</button>
      <button type="button" class="v-btn" id="v-fit">Fit all</button>
    </div>
    <label class="v-field">Background <select id="v-base"></select></label>
    <section aria-labelledby="v-list-title">
      <h2 id="v-list-title" class="v-sr">Datasets</h2>
      <ul class="v-list" id="v-list"></ul>
    </section>
    <section class="v-extras" id="v-extras" aria-labelledby="v-extras-title" hidden>
      <h2 id="v-extras-title" class="v-h2">Also on this map</h2>
      <div id="v-reach"></div>
      <div id="v-anno"></div>
    </section>
    <p class="v-foot">Made with Data Mapper <button type="button" class="v-info-btn" popovertarget="v-info" aria-label="About this map">i</button></p>
    <div popover id="v-info" class="v-info-pop" role="dialog" aria-labelledby="v-info-title">
      <div class="v-info-head"><h2 id="v-info-title">About this map</h2><button type="button" class="v-btn v-btn-sm" popovertarget="v-info" popovertargetaction="hide">Close</button></div>
      <p>Click a marker for its details. <em>Table</em> lists a dataset's points; <em>Replay</em> plays the routes back over time.</p>
      <p>The data is stored in this file. The map background needs an internet connection.</p>
      <p id="v-info-reach" hidden></p>
    </div>
  </aside>
  <main class="v-map-wrap">
    <h2 class="v-sr">Map</h2>
    <button type="button" class="v-btn v-toggle" id="v-toggle" aria-expanded="false" aria-controls="v-panel">Key &amp; options</button>
    <div id="map" role="region" aria-label="Map"></div>
    <div class="v-replay" id="v-replay" role="group" aria-label="Replay" hidden>
      <div id="v-clock" aria-live="off"></div>
      <button type="button" class="v-btn v-btn-sm" id="v-play" aria-label="Play">Play</button>
      <input type="range" id="v-slider" min="0" max="1000" value="0" aria-label="Replay time">
      <button type="button" class="v-btn v-btn-sm" id="v-replay-close">Close</button>
      <div class="v-replay-opts">
        <label>Whole route in <select id="v-speed"><option value="60">1 min</option><option value="30" selected>30 s</option><option value="15">15 s</option></select></label>
      </div>
    </div>
  </main>
</div>
<dialog class="v-dlg" id="v-table-dlg" aria-labelledby="v-table-title">
  <div class="v-dlg-head"><h2 id="v-table-title">Points</h2><button type="button" class="v-btn v-btn-sm" id="v-table-close">Close</button></div>
  <div class="v-dlg-body"><table id="v-table"></table></div>
</dialog>
<script type="application/json" id="dm-data">${json}</script>
<script>${inScript(leafletJs)}</script>
<script>${inScript(viewerJs)}</script>
</body>
</html>
`;
  return new Blob([html], { type: 'text/html' });
}

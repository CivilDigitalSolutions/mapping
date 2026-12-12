/* global L */
// Time slider / route replay.
//
// While replay is on, each visible dataset that has dates and times is drawn
// "as of" the slider time: the points reached so far, the route up to that
// moment and a pulsing head marker interpolated between points. Datasets with
// no dates stay on the map as normal.

import { markerSvg, anchorFor, textLabel } from './icons.js';
import { formatDateTime, formatDuration } from './dates.js';
import { getScale, binColour } from './colour.js';
import { cellActive } from './cellsites.js';
import { unwrapLon } from './coords.js';
import { addSectors } from './sectorlayer.js';

const SLIDER_STEPS = 1000;

/**
 * @param {object} ctx
 * @param {L.Map} ctx.map
 * @param {() => Array} ctx.getDatasets
 * @param {Map} ctx.layers  dataset id -> { group, points }
 * @param {(msg: string) => void} ctx.announce
 * @param {() => void} [ctx.onActiveChange]  called as replay opens (before the tracks are built) and closes
 */
export function createReplay({ map, getDatasets, layers, announce, onActiveChange = () => {} }) {
  const bar = document.getElementById('replay-bar');
  const btn = document.getElementById('btn-replay');
  const playBtn = document.getElementById('rp-play');
  const slider = document.getElementById('rp-slider');
  const timeOut = document.getElementById('rp-time');
  const speedSel = document.getElementById('rp-speed');
  const trailSel = document.getElementById('rp-trail');
  const followChk = document.getElementById('rp-follow');
  const prevBtn = document.getElementById('rp-prev');
  const nextBtn = document.getElementById('rp-next');
  const startOut = document.getElementById('rp-start');
  const endOut = document.getElementById('rp-end');

  // Replay lines are redrawn every frame, so draw them on canvas (much faster than SVG for long routes)
  const lineRenderer = L.canvas({ padding: 0.2, pane: 'tracks' });

  const state = {
    active: false,
    playing: false,
    t: 0,
    min: 0,
    max: 0,
    tracks: [],      // [{ ds, pts: [{i, lat, lon, t}], points: PointLayer, line, casing, head, group }]
    events: [],      // sorted unique times across all tracks, for step buttons
    raf: 0,
    lastFrame: 0,
    lastFollow: 0,
  };

  // ------------------------------------------------------------- building

  function timedTracks() {
    return getDatasets()
      .filter((ds) => ds.visible)
      .map((ds) => ({
        ds,
        mask: layers.get(ds.id)?.mask || null, // points hidden by the filter don't replay
      }))
      .map(({ ds, mask }) => ({
        ds,
        pts: ds.points
          .map((p, i) => ({ i, lat: p.lat, lon: p.lon, t: p.t }))
          .filter((p) => p.t !== null && p.t !== undefined && (!mask || mask[p.i]))
          .sort((a, b) => a.t - b.t || a.i - b.i)
          // Cross the date line the short way (see unwrapLon)
          .map((p, k, arr) => { if (k) p.lon = unwrapLon(arr[k - 1].lon, p.lon); return p; }),
      }))
      .filter((tr) => tr.pts.length > 0);
  }

  /** True if the visible data has at least two different times (so there's something to play). */
  function hasTimeSpan() {
    let lo = Infinity, hi = -Infinity;
    for (const ds of getDatasets()) {
      if (!ds.visible) continue;
      for (const p of ds.points) if (p.t != null) { if (p.t < lo) lo = p.t; if (p.t > hi) hi = p.t; }
    }
    return hi > lo;
  }

  function hasTimedData() {
    return getDatasets().some((ds) => ds.points.some((p) => p.t !== null && p.t !== undefined));
  }

  function clearTracks() {
    for (const tr of state.tracks) {
      map.removeLayer(tr.group);
      if (tr.points) {
        map.removeLayer(tr.points);
        tr.points.setTimeWindow(null, null);
      }
    }
    state.tracks = [];
  }

  function build() {
    clearTracks();
    const tracks = timedTracks();
    const replayIds = new Set(tracks.map((t) => t.ds.id));

    // Normal layers: hide those being replayed, show the rest as usual
    for (const ds of getDatasets()) {
      const l = layers.get(ds.id);
      if (!l) continue;
      if (replayIds.has(ds.id) || !ds.visible) map.removeLayer(l.group);
      else l.group.addTo(map);
    }

    state.tracks = tracks.map((tr) => {
      const st = tr.ds.style;
      const group = L.layerGroup().addTo(map);
      // A dataset that is replayed is hidden as a whole, so its cell sectors are kept on the map here
      if (cellActive(tr.ds)) addSectors(tr.ds, group, layers.get(tr.ds.id)?.mask);
      const dash = st.lineStyle === 'dashed' ? '10 8' : st.lineStyle === 'dotted' ? '2 7' : null;
      const casing = L.polyline([], { renderer: lineRenderer, color: '#fff', weight: 7, opacity: 0.8, interactive: false, lineCap: 'round', lineJoin: 'round' }).addTo(group);
      const line = L.polyline([], { renderer: lineRenderer, color: st.color, weight: 4, opacity: 1, dashArray: dash, interactive: false, lineCap: 'round', lineJoin: 'round' }).addTo(group);
      const size = Math.round(st.size * 1.35);
      const head = L.marker([tr.pts[0].lat, tr.pts[0].lon], {
        icon: L.divIcon({
          className: 'dm-head',
          html: `<span class="dm-head-ring" style="--c:${st.color}"></span>${markerSvg({ shape: st.shape, color: st.color, size })}`,
          iconSize: [size, size],
          iconAnchor: anchorFor(st.shape, size),
        }),
        keyboard: false,
        interactive: false,
        zIndexOffset: 1000,
      }).addTo(group);
      // The dataset's own marker layer, limited to the points reached so far
      const points = layers.get(tr.ds.id)?.points || null;
      if (points) map.addLayer(points);
      const lls = tr.pts.map((q) => L.latLng(q.lat, q.lon)); // made once, reused every frame
      // Coloured by value: one line per run of legs that share a colour (a leg takes
      // the colour of the point it arrives at, as on the map)
      const scale = getScale(tr.ds);
      const runs = [];
      if (scale && tr.pts.length > 1) {
        for (let k = 0; k < tr.pts.length - 1; k++) {
          const colour = binColour(scale.bins[tr.pts[k + 1].i]);
          const last = runs[runs.length - 1];
          if (last && last.colour === colour) last.b = k + 1;
          else runs.push({ a: k, b: k + 1, colour, key: '' });
        }
        for (const r of runs) r.line = L.polyline([], { renderer: lineRenderer, color: r.colour, weight: 4.5, opacity: 1, dashArray: dash, interactive: false, lineCap: 'round', lineJoin: 'round' }).addTo(group);
      }
      // Stops found for this dataset, for the "Stopped 6m" label
      const stops = layers.get(tr.ds.id)?.analysis?.stops || [];
      return { ...tr, group, line, casing, head, points, lls, runs, stops, headSize: size, stopMarker: null, stopText: '' };
    });

    const times = tracks.flatMap((t) => t.pts.map((p) => p.t));
    state.min = times.length ? Math.min(...times) : 0;
    state.max = times.length ? Math.max(...times) : 0;
    state.events = [...new Set(times)].sort((a, b) => a - b);
    state.t = Math.min(Math.max(state.t, state.min), state.max);
    startOut.textContent = times.length ? formatDateTime(state.min) : '';
    endOut.textContent = times.length ? formatDateTime(state.max) : '';
    slider.disabled = !times.length || state.min === state.max;
    playBtn.disabled = slider.disabled;
    draw();
  }

  // ------------------------------------------------------------- drawing

  function trailWindow() {
    const v = trailSel.value;
    return v === 'all' ? Infinity : Number(v) * 60000;
  }

  function draw() {
    const t = state.t;
    const from = t - trailWindow();
    const followPts = [];

    for (const tr of state.tracks) {
      const { pts } = tr;
      // Index of the last point at or before t
      let k = upperBound(pts, t) - 1;
      const path = tr.lls.slice(lowerBound(pts, from), k + 1);

      // Interpolated head position
      let head = null;
      if (k >= 0 && k < pts.length - 1) {
        const a = pts[k], b = pts[k + 1];
        const f = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t);
        head = [a.lat + (b.lat - a.lat) * f, a.lon + (b.lon - a.lon) * f];
        if (path.length) path.push(head);
        else if (from > a.t) {
          // Trail window starts part-way along this segment
          const g = Math.max(0, (from - a.t) / (b.t - a.t));
          path.push([a.lat + (b.lat - a.lat) * g, a.lon + (b.lon - a.lon) * g], head);
        }
      } else if (k === pts.length - 1) {
        head = [pts[k].lat, pts[k].lon];
      }

      tr.casing.setLatLngs(path);
      if (tr.runs.length) drawRuns(tr, lowerBound(pts, from), k, head);
      else tr.line.setLatLngs(path);
      drawStopLabel(tr, t, head);
      if (head) {
        tr.head.setLatLng(head);
        if (!tr.group.hasLayer(tr.head)) tr.group.addLayer(tr.head);
        followPts.push(head);
      } else if (tr.group.hasLayer(tr.head)) {
        tr.group.removeLayer(tr.head); // not started yet
      }

      // Show the points reached so far (they keep their normal popups)
      tr.points?.setTimeWindow(from, t);
    }

    // Slider + readout
    const span = state.max - state.min;
    slider.value = span ? Math.round(((t - state.min) / span) * SLIDER_STEPS) : 0;
    const label = state.tracks.length ? formatDateTime(t) : 'No dated points to replay';
    timeOut.textContent = label;
    slider.setAttribute('aria-valuetext', label);
    bar.style.setProperty('--progress', `${span ? ((t - state.min) / span) * 100 : 0}%`);

    if (followChk.checked && followPts.length && state.playing) {
      const now = performance.now();
      if (now - state.lastFollow > 400) {
        state.lastFollow = now;
        const b = L.latLngBounds(followPts);
        const view = map.getBounds().pad(-0.15);
        if (!view.contains(b)) {
          if (followPts.length === 1) map.panTo(followPts[0], { animate: true, duration: 0.4 });
          else map.fitBounds(b, { padding: [80, 80], maxZoom: map.getZoom(), animate: true });
        }
      }
    }
  }

  function lowerBound(pts, t) {
    let lo = 0, hi = pts.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pts[mid].t < t) lo = mid + 1; else hi = mid; }
    return lo;
  }

  /**
   * Coloured route: show the part of each run between point j0 and point k,
   * plus the leg in progress up to the moving marker. Runs whose visible part
   * hasn't changed since the last frame are left alone.
   */
  function drawRuns(tr, j0, k, head) {
    for (const r of tr.runs) {
      const lo = Math.max(r.a, j0), hi = Math.min(r.b, k);
      const withHead = !!head && k >= r.a && k < r.b && k >= j0;
      const key = hi > lo || withHead ? `${lo}:${hi}:${withHead}` : '';
      if (key === r.key && !withHead) continue;
      r.key = key;
      if (!key) { r.line.setLatLngs([]); continue; }
      const ll = tr.lls.slice(lo, hi + 1);
      if (withHead) ll.push(head);
      r.line.setLatLngs(ll);
    }
  }

  /** "Stopped 6m" beside the moving marker while the vehicle is in one of its stops. */
  function drawStopLabel(tr, t, head) {
    const stop = head && tr.stops.find((s) => t >= s.from && t <= s.to);
    if (!stop) {
      if (tr.stopMarker) { tr.group.removeLayer(tr.stopMarker); tr.stopMarker = null; tr.stopText = ''; }
      return;
    }
    const text = `Stopped ${formatDuration(Math.max(0, t - stop.from))}`;
    if (!tr.stopMarker) {
      tr.stopMarker = L.marker(head, { pane: 'dmEvents', interactive: false, keyboard: false, zIndexOffset: 2000 }).addTo(tr.group);
    }
    tr.stopMarker.setLatLng(head);
    if (text !== tr.stopText) {
      tr.stopText = text;
      // Plain outlined text just to the right of the moving marker
      const { svg, w, h } = textLabel(text);
      tr.stopMarker.setIcon(L.divIcon({ className: 'dm-event dm-replay-stop', html: svg, iconSize: [w, h], iconAnchor: [-(tr.headSize * 0.8), h / 2] }));
    }
  }

  function upperBound(pts, t) {
    let lo = 0, hi = pts.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (pts[mid].t <= t) lo = mid + 1; else hi = mid; }
    return lo;
  }

  // ------------------------------------------------------------- playback

  /** Data milliseconds per real second. */
  function speed() {
    const v = speedSel.value;
    if (v.startsWith('auto')) {
      const seconds = Number(v.split(':')[1]);
      return Math.max(1, (state.max - state.min) / seconds);
    }
    return Number(v);
  }

  function frame(now) {
    if (!state.playing) return;
    const dt = Math.min(now - state.lastFrame, 100) / 1000;
    state.lastFrame = now;
    state.t = Math.min(state.max, state.t + dt * speed());
    draw();
    if (state.t >= state.max) { pause(); announce('Replay finished'); return; }
    state.raf = requestAnimationFrame(frame);
  }

  function play() {
    if (!state.tracks.length || state.min === state.max) return;
    if (state.t >= state.max) state.t = state.min;
    state.playing = true;
    state.lastFrame = performance.now();
    setPlayButton();
    state.raf = requestAnimationFrame(frame);
  }

  function pause() {
    state.playing = false;
    cancelAnimationFrame(state.raf);
    setPlayButton();
  }

  function setPlayButton() {
    playBtn.setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
    playBtn.querySelector('.rp-icon-play').hidden = state.playing;
    playBtn.querySelector('.rp-icon-pause').hidden = !state.playing;
  }

  function seek(t) {
    state.t = Math.min(Math.max(t, state.min), state.max);
    draw();
  }

  function step(dir) {
    pause();
    const ev = state.events;
    if (!ev.length) return;
    let target;
    if (dir > 0) target = ev.find((x) => x > state.t + 0.5) ?? state.max;
    else target = [...ev].reverse().find((x) => x < state.t - 0.5) ?? state.min;
    seek(target);
    announce(formatDateTime(state.t));
  }

  // ------------------------------------------------------------- open / close

  function open() {
    if (!hasTimedData()) { announce('None of the datasets have dates and times to replay.'); return false; }
    state.active = true;
    onActiveChange();
    bar.hidden = false;
    btn.setAttribute('aria-pressed', 'true');
    document.body.classList.add('is-replaying');
    map.closePopup();
    state.t = -Infinity;
    build();
    seek(state.min);
    playBtn.focus();
    announce('Replay mode. Press play, or use the slider to move through time.');
    return true;
  }

  function close() {
    pause();
    clearTracks();
    state.active = false;
    onActiveChange();
    bar.hidden = true;
    btn.setAttribute('aria-pressed', 'false');
    document.body.classList.remove('is-replaying');
    for (const ds of getDatasets()) {
      const l = layers.get(ds.id);
      if (l && ds.visible) l.group.addTo(map);
    }
    announce('Replay closed. All points shown.');
    btn.focus();
  }

  /** Call whenever datasets are added, removed, restyled or toggled. */
  function refresh() {
    btn.disabled = !hasTimedData();
    if (!state.active) return;
    if (!hasTimedData()) { close(); return; }
    const wasPlaying = state.playing;
    pause();
    build();
    if (wasPlaying) play();
  }

  // ------------------------------------------------------------- events

  btn.addEventListener('click', () => (state.active ? close() : open()));
  document.getElementById('rp-close').addEventListener('click', close);
  playBtn.addEventListener('click', () => (state.playing ? pause() : play()));
  prevBtn.addEventListener('click', () => step(-1));
  nextBtn.addEventListener('click', () => step(1));
  slider.addEventListener('input', () => {
    pause();
    seek(state.min + (Number(slider.value) / SLIDER_STEPS) * (state.max - state.min));
  });
  trailSel.addEventListener('change', draw);
  bar.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); close(); }
    // Space on the slider toggles play, like a media player
    if (e.key === ' ' && e.target === slider) { e.preventDefault(); state.playing ? pause() : play(); }
  });

  return {
    open, close, refresh, pause, seek,
    get active() { return state.active; },
    get range() { return { min: state.min, max: state.max }; },
    /** Datasets currently being replayed (visible ones with dates). */
    get datasets() { return state.tracks.map((t) => t.ds); },
    hasTimedData,
    hasTimeSpan,
    /** Current positions of the moving markers: [{ ds, latlng }]. */
    heads() {
      return state.tracks.filter((tr) => tr.group.hasLayer(tr.head)).map((tr) => ({
        ds: tr.ds,
        latlng: tr.head.getLatLng(),
        done: state.t >= tr.pts[tr.pts.length - 1].t, // reached its last point
      }));
    },
    setTrail(v) { trailSel.value = v; draw(); },
    get trail() { return trailSel.value; },
  };
}

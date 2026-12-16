// Travel time areas (isochrones): how far someone could get from a place in a
// given time, walking, cycling or driving, at a speed they choose.
//
// Two ways of working it out:
//  - "roads": along real roads and paths, by asking a routing service
//    (Valhalla, see REACH_SERVICE in config.js). Only the chosen place and
//    these settings are sent; never any of the data on the map.
//  - "estimate": a circle worked out here in the browser from the speed and
//    the time, allowing for roads not running straight. Nothing is sent.
//
// Driving faster (or slower) than usual: if every road is driven the same
// percentage faster, then in T minutes you get exactly as far as you normally
// would in T × (1 + percent / 100) minutes. So the routing service is asked
// for the longer time, and the answer is labelled with the time asked for.
//
// Everything here is plain logic with no page or map, so it can be tested on
// its own. Speeds are kept in km/h and converted only for showing.

import { circleRing, ringArea } from './measure.js';

export const KMH_PER_MPH = 1.609344;

/** How each way of travelling is asked for, and the speeds allowed (km/h). */
export const MODES = {
  walk: { label: 'Walking', costing: 'pedestrian', option: 'walking_speed', kmh: 5, min: 1, max: 25, how: 'walking' },
  cycle: { label: 'Cycling', costing: 'bicycle', option: 'cycling_speed', kmh: 18, min: 5, max: 50, how: 'cycling' },
  car: { label: 'Driving', costing: 'auto', option: 'fixed_speed', kmh: 48, min: 5, max: 250, how: 'driving' },
};

/** How a car's speed is chosen. */
export const CAR_SPEEDS = ['roads', 'percent', 'fixed'];

/** The routing service answers for up to 4 times, of up to 2 hours each. */
export const MAX_BANDS = 4;
export const SERVICE_MAX_MINUTES = 120;
export const MAX_ESTIMATE_MINUTES = 600;
export const MIN_PERCENT = -75;
export const MAX_PERCENT = 200;

/**
 * Roads wind about, so in a given time you get less far in a straight line than
 * the distance you travel. Across a town or a country's road network the route
 * is usually 1.2 to 1.4 times the straight-line distance; 0.75 sits in the middle.
 */
export const DETOUR = 0.75;

/** For a rough estimate at "usual road speeds": a typical average over a mix of town and main roads, 30 mph. */
export const ESTIMATE_ROAD_KMH = 48;

/** Darkest for the shortest time, so the nearest area stands out. Colour-blind friendly, and readable on all three backgrounds. */
export const BAND_COLOURS = ['#0b3d91', '#1f78b4', '#4fa3d1', '#8ccbe8'];
export const BAND_FILL_OPACITY = 0.16;

export const DEFAULT_SETTINGS = {
  mode: 'car',
  speeds: { walk: 5, cycle: 18, car: 48 }, // km/h
  carSpeed: 'roads',
  percent: 20,
  unit: 'mph',
  minutes: [10, 20, 30],
  method: 'roads',
};

/**
 * Areas that follow roads are made from OpenStreetMap data (ODbL), so wherever
 * they're shown, saved or exported they carry OpenStreetMap's credit, whatever
 * map background is chosen. A rough estimate uses no outside data and needs none.
 */
export const REACH_CREDIT_HTML = 'Travel areas &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, routed by Valhalla';
export const REACH_CREDIT_TEXT = 'Travel time areas: © OpenStreetMap contributors (data under the Open Database Licence, https://www.openstreetmap.org/copyright); routing by Valhalla (https://valhalla.github.io/valhalla/)';

/** The credit a result needs, as HTML for a map's attribution, or '' for a rough estimate. */
export function reachCredit(result) {
  return result?.method === 'roads' ? REACH_CREDIT_HTML : '';
}

/** The routing service is asked at most this often (also by dragging the start about). */
export const MIN_ASK_GAP = 1000;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, fallback) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Fill in and tidy settings, whatever was saved. */
export function cleanSettings(s = {}) {
  const d = DEFAULT_SETTINGS;
  const mode = Object.hasOwn(MODES, s?.mode) ? s.mode : d.mode;
  const speeds = {};
  for (const [k, m] of Object.entries(MODES)) speeds[k] = clamp(num(s?.speeds?.[k], d.speeds[k]), m.min, m.max);
  const mins = Array.isArray(s?.minutes) ? s.minutes.filter((v) => Number.isFinite(v) && v > 0) : [];
  return {
    mode,
    speeds,
    carSpeed: CAR_SPEEDS.includes(s?.carSpeed) ? s.carSpeed : d.carSpeed,
    percent: Math.round(clamp(num(s?.percent, d.percent), MIN_PERCENT, MAX_PERCENT)),
    unit: s?.unit === 'kmh' || s?.unit === 'mph' ? s.unit : d.unit,
    minutes: mins.length ? [...new Set(mins.map((v) => Math.round(clamp(v, 1, MAX_ESTIMATE_MINUTES))))].sort((a, b) => a - b).slice(0, MAX_BANDS) : [...d.minutes],
    method: s?.method === 'estimate' ? 'estimate' : 'roads',
  };
}

/** Read "10, 20, 30" (or "10 20 30") as minutes. Returns { minutes } or { error }. */
export function parseMinutes(text) {
  const parts = String(text ?? '').replace(/(\d)\s*(minutes|mins|min|m)\b/gi, '$1').split(/[\s,;]+/).filter(Boolean);
  if (!parts.length) return { error: 'Type at least one time in minutes, e.g. 10, 20, 30.' };
  const out = [];
  for (const p of parts) {
    const v = Number(p);
    if (!Number.isFinite(v) || v <= 0 || !Number.isInteger(v)) return { error: `"${p}" isn't a whole number of minutes.` };
    if (v > MAX_ESTIMATE_MINUTES) return { error: `${v} minutes is too long. The longest is ${MAX_ESTIMATE_MINUTES} minutes (10 hours).` };
    out.push(v);
  }
  const minutes = [...new Set(out)].sort((a, b) => a - b);
  if (minutes.length > MAX_BANDS) return { error: `Up to ${MAX_BANDS} times at once, please.` };
  return { minutes };
}

export function toUnit(kmh, unit) { return unit === 'mph' ? kmh / KMH_PER_MPH : kmh; }
export function fromUnit(v, unit) { return unit === 'mph' ? v * KMH_PER_MPH : v; }
export function formatSpeed(kmh, unit) {
  const v = toUnit(kmh, unit);
  return `${v.toLocaleString('en-GB', { maximumFractionDigits: v < 10 ? 1 : 0 })} ${unit === 'mph' ? 'mph' : 'km/h'}`;
}

/** How many times longer than the time asked for the routing service must be asked. */
export function timeFactor(s) {
  return s.mode === 'car' && s.carSpeed === 'percent' ? 1 + s.percent / 100 : 1;
}

/** The longest time, in minutes, that can be asked for with these settings. */
export function longestMinutes(s) {
  if (s.method === 'estimate') return MAX_ESTIMATE_MINUTES;
  return Math.floor(SERVICE_MAX_MINUTES / timeFactor(s));
}

/** Why these settings can't be worked out, or null if they can. */
export function checkSettings(s) {
  const longest = longestMinutes(s);
  const top = Math.max(...s.minutes);
  if (top <= longest) return null;
  if (s.method === 'estimate') return `The longest time is ${longest} minutes.`;
  if (timeFactor(s) !== 1) {
    return `Following roads, the longest time at ${percentText(s.percent)} is ${longest} minutes (the routing service goes up to ${SERVICE_MAX_MINUTES} minutes of usual driving). Choose shorter times, or a rough estimate.`;
  }
  return `Following roads, the longest time is ${SERVICE_MAX_MINUTES} minutes (2 hours). Choose shorter times, or a rough estimate.`;
}

const percentText = (p) => (p >= 0 ? `${p}% faster than usual` : `${-p}% slower than usual`);

/** "Driving 20% faster than usual road speeds", "Walking at 3.1 mph". */
export function describe(s) {
  const m = MODES[s.mode];
  if (s.mode === 'car') {
    if (s.carSpeed === 'roads') return 'Driving at usual road speeds';
    if (s.carSpeed === 'percent') {
      if (s.percent === 0) return 'Driving at usual road speeds';
      return `Driving ${Math.abs(s.percent)}% ${s.percent > 0 ? 'faster' : 'slower'} than usual road speeds`;
    }
    return `Driving at a steady ${formatSpeed(s.speeds.car, s.unit)}`;
  }
  return `${m.label} at ${formatSpeed(s.speeds[s.mode], s.unit)}`;
}

/** The average speed a rough estimate uses, in km/h. */
export function estimateKmh(s) {
  if (s.mode !== 'car') return s.speeds[s.mode];
  if (s.carSpeed === 'fixed') return s.speeds.car;
  return ESTIMATE_ROAD_KMH * timeFactor(s);
}

// ------------------------------------------------------------------ routing service

/** What to ask the Valhalla routing service for. */
export function serviceRequest(place, s) {
  const m = MODES[s.mode];
  const f = timeFactor(s);
  const options = {};
  if (s.mode !== 'car') options[m.costing] = { [m.option]: round1(s.speeds[s.mode]) };
  else if (s.carSpeed === 'fixed') options.auto = { fixed_speed: Math.round(s.speeds.car) };
  return {
    locations: [{ lat: round6(place.lat), lon: round6(place.lon) }],
    costing: m.costing,
    ...(Object.keys(options).length ? { costing_options: options } : {}),
    contours: s.minutes.map((t) => ({ time: round1(t * f) })),
    polygons: true,
    denoise: 0.3,
    generalize: 30,
  };
}

/** The address to fetch: Valhalla takes the request as JSON in the address, which needs no special permission from the browser. */
export function serviceUrl(base, place, s) {
  return `${String(base).replace(/\/+$/, '')}/isochrone?json=${encodeURIComponent(JSON.stringify(serviceRequest(place, s)))}`;
}

const round6 = (v) => Math.round(v * 1e6) / 1e6;
const round1 = (v) => Math.round(v * 10) / 10;

const MAX_FEATURES = 12;
const MAX_VERTICES = 200000;

const okLatLon = (c) => Array.isArray(c) && c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1]) && Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90;

/**
 * Read the routing service's answer: a GeoJSON FeatureCollection with one
 * Polygon or MultiPolygon per time. Everything in it is checked, because it
 * comes from outside the app. Returns bands, shortest time first:
 * [{ minutes, polys: [[outer, hole, ...], ...] }] with rings as [{ lat, lon }].
 * Throws an Error with a message for people if it can't be used.
 */
export function readServiceAnswer(json, s) {
  if (!json || typeof json !== 'object') throw new Error("The routing service's answer couldn't be read.");
  if (json.error || json.error_code) {
    const why = typeof json.error === 'string' ? json.error.slice(0, 200) : '';
    // 171: no route from here (e.g. the place is in the sea, or far from any road)
    if (json.error_code === 171 || /no suitable edges|unable to find/i.test(why)) throw new Error("There are no roads or paths near that place for the routing service to start from. Try a place nearer a road.");
    throw new Error(`The routing service couldn't work this out${why ? `: ${why}` : '.'}`);
  }
  if (json.type !== 'FeatureCollection' || !Array.isArray(json.features)) throw new Error("The routing service's answer couldn't be read.");
  if (json.features.length > MAX_FEATURES) throw new Error("The routing service's answer had more areas than expected.");
  const f = timeFactor(s);
  const asked = s.minutes.map((t) => t * f);
  let vertices = 0;
  const bands = new Map();
  for (const feat of json.features) {
    const g = feat?.geometry;
    if (!g || (g.type !== 'Polygon' && g.type !== 'MultiPolygon') || !Array.isArray(g.coordinates)) continue;
    const contour = Number(feat.properties?.contour);
    if (!Number.isFinite(contour)) continue;
    // Which of the times asked for this is (the nearest one)
    let k = 0;
    asked.forEach((a, i) => { if (Math.abs(a - contour) < Math.abs(asked[k] - contour)) k = i; });
    const polys = [];
    for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
      if (!Array.isArray(poly)) continue;
      const rings = [];
      for (const ring of poly) {
        if (!Array.isArray(ring) || !ring.every(okLatLon)) continue;
        const pts = ring.map((c) => ({ lat: round6(c[1]), lon: round6(c[0]) }));
        const a = pts[0], b = pts[pts.length - 1];
        if (pts.length > 1 && a.lat === b.lat && a.lon === b.lon) pts.pop(); // GeoJSON repeats the first corner at the end
        if (pts.length < 3) continue;
        vertices += pts.length;
        if (vertices > MAX_VERTICES) throw new Error("The routing service's answer was too detailed to draw.");
        rings.push(pts);
      }
      if (rings.length) polys.push(rings);
    }
    if (polys.length) bands.set(k, [...(bands.get(k) || []), ...polys]);
  }
  if (!bands.size) throw new Error('The routing service found nowhere reachable in that time. Try a longer time, or a place nearer a road.');
  return s.minutes.map((minutes, i) => ({ minutes, polys: bands.get(i) || [] })).filter((b) => b.polys.length);
}

// ------------------------------------------------------------------ rough estimate

/** Circles around the place, one per time, from the speed and the time. */
export function estimateBands(place, s) {
  const kmh = estimateKmh(s);
  return s.minutes.map((minutes) => {
    const radius = (kmh * 1000 * minutes * DETOUR) / 60;
    return { minutes, radius, polys: [[circleRing(place, Math.min(radius, 2000000), 120)]] };
  });
}

// ------------------------------------------------------------------ results

/** The area a band covers, in square metres (holes taken out). */
export function bandArea(band) {
  let a = 0;
  for (const [outer, ...holes] of band.polys) a += ringArea(outer) - holes.reduce((s, h) => s + ringArea(h), 0);
  return Math.max(0, a);
}

/** The south-west and north-east corners around every band, or null. */
export function reachBounds(result) {
  if (!result?.bands?.length) return null;
  let s = Infinity, w = Infinity, n = -Infinity, e = -Infinity;
  for (const b of result.bands) {
    for (const poly of b.polys) {
      for (const p of poly[0]) {
        if (p.lat < s) s = p.lat;
        if (p.lat > n) n = p.lat;
        if (p.lon < w) w = p.lon;
        if (p.lon > e) e = p.lon;
      }
    }
  }
  return Number.isFinite(s) ? [[s, w], [n, e]] : null;
}

/** "Within 10 min", or "Within 1 h 30 min". */
export function bandLabel(minutes) {
  if (minutes < 60) return `Within ${minutes} min`;
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return `Within ${h} h${m ? ` ${m} min` : ''}`;
}

/** What a result shows, for the legend, the panel and file names. */
export function resultTitle(result) {
  return `${describe(result.settings)}${result.method === 'estimate' ? ' (rough estimate)' : ''}`;
}

/**
 * Check a saved result before drawing it: it is only ever written by this app,
 * but saved data can be changed outside it.
 */
export function cleanResult(r) {
  if (!r || typeof r !== 'object') return null;
  const place = r.place;
  if (!place || !Number.isFinite(place.lat) || !Number.isFinite(place.lon) || Math.abs(place.lat) > 90 || Math.abs(place.lon) > 180) return null;
  if (!Array.isArray(r.bands) || !r.bands.length || r.bands.length > MAX_BANDS) return null;
  let vertices = 0;
  const okPt = (p) => p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 360;
  const bands = [];
  for (const b of r.bands) {
    if (!Number.isFinite(b?.minutes) || b.minutes <= 0 || !Array.isArray(b.polys)) return null;
    const polys = [];
    for (const poly of b.polys) {
      if (!Array.isArray(poly)) return null;
      const rings = poly.filter((ring) => Array.isArray(ring) && ring.length >= 3 && ring.every(okPt)).map((ring) => ring.map((p) => ({ lat: p.lat, lon: p.lon })));
      vertices += rings.reduce((s, ring) => s + ring.length, 0);
      if (vertices > MAX_VERTICES) return null;
      if (rings.length) polys.push(rings);
    }
    if (polys.length) bands.push({ minutes: b.minutes, polys, ...(Number.isFinite(b.radius) ? { radius: b.radius } : {}) });
  }
  if (!bands.length) return null;
  return {
    place: { lat: place.lat, lon: place.lon },
    settings: cleanSettings(r.settings),
    method: r.method === 'estimate' ? 'estimate' : 'roads',
    made: Number.isFinite(r.made) ? r.made : 0,
    bands,
  };
}

/** The areas as GeoJSON, for opening in other mapping software. */
export function reachGeoJSON(result) {
  const ring = (pts) => [...pts.map((p) => [p.lon, p.lat]), [pts[0].lon, pts[0].lat]];
  return {
    type: 'FeatureCollection',
    features: [
      ...result.bands.map((b) => ({
        type: 'Feature',
        properties: {
          minutes: b.minutes,
          label: bandLabel(b.minutes),
          travel: describe(result.settings),
          method: result.method === 'estimate' ? `rough estimate (straight line × ${DETOUR} at ${formatSpeed(estimateKmh(result.settings), result.settings.unit)})` : 'following roads and paths (Valhalla, OpenStreetMap data)',
          area_km2: Math.round(bandArea(b) / 1e4) / 100,
          ...(result.method === 'roads' ? { source: REACH_CREDIT_TEXT } : {}),
        },
        geometry: { type: 'MultiPolygon', coordinates: b.polys.map((poly) => poly.map(ring)) },
      })),
      { type: 'Feature', properties: { label: 'Starting place' }, geometry: { type: 'Point', coordinates: [result.place.lon, result.place.lat] } },
    ],
  };
}

/**
 * The travel areas on the map now, for the exports (which frame and label them).
 * Set by reach-ui.js; `visible` is the "Show on the map" box.
 */
export const reach = { result: null, visible: true };

export function shownReach() {
  return reach.visible && reach.result ? reach.result : null;
}

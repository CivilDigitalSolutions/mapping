// Measuring what you draw: lengths, areas, circles and centre points, worked out
// on the Earth's real shape rather than on the flat map. (The map is stretched more
// the further you go from the equator: in the UK a shape measured on the flat
// map would come out about two and a half times too big.)
//
// The Earth is measured as the WGS84 ellipsoid, the shape GPS coordinates are
// given on, using GeographicLib (Karney's geodesic algorithms, accurate to a few
// nanometres). Treating it as a perfect sphere would be out by up to 0.3% for
// distances and 0.5% for areas, which shows in the third figure of a measurement.
//
// Everything here is plain maths on { lat, lon } points, with no page or map,
// so it can be tested on its own. Distances are metres and areas square metres
// until they are written out for people, in metres or kilometres alongside
// miles (feet only for 50 ft or less).

import geodesic from '../vendor/geographiclib/geodesic.mjs';

const WGS84 = geodesic.Geodesic.WGS84;
const G = geodesic.Geodesic;

export const EARTH_RADIUS = 6371008.8; // metres, the mean radius (only used for laying shapes flat, below)
export const MAX_CIRCLE_RADIUS = 1000000; // 1,000 km: past that a "circle" on a flat map is a strange shape

const RAD = Math.PI / 180;
const M_PER_FOOT = 0.3048;
const M_PER_MILE = 1609.344;

/** The shortest distance over the ground between two points, in metres (on the WGS84 ellipsoid). */
export function distance(a, b) {
  return WGS84.Inverse(a.lat, a.lon, b.lat, b.lon, G.DISTANCE).s12;
}

/** The length of each leg of a line, in metres. */
export function segmentLengths(points) {
  const out = [];
  for (let i = 1; i < points.length; i++) out.push(distance(points[i - 1], points[i]));
  return out;
}

/** The whole length of a line through `points`, in metres. */
export function lineLength(points) {
  return segmentLengths(points).reduce((s, d) => s + d, 0);
}

/** The distance right round an outline, back to where it started. */
export function ringPerimeter(ring) {
  return ring.length < 2 ? 0 : lineLength([...ring, ring[0]]);
}

/** A longitude difference brought within ±180°, so a shape over the date line is measured the short way. */
const lonStep = (d) => ((d + 540) % 360) - 180;

/**
 * The area inside an outline on the ground, in square metres (on the WGS84
 * ellipsoid). The outline closes itself; which way round it was drawn doesn't
 * matter, and neither does crossing the date line.
 */
export function ringArea(ring) {
  if (ring.length < 3) return 0;
  const poly = WGS84.Polygon(false);
  for (const p of ring) poly.AddPoint(p.lat, p.lon);
  return Math.abs(poly.Compute(false, true).area);
}

/**
 * The outline laid flat around its first corner, in metres east and north of it.
 * Fine for finding a centre or crossing lines on anything up to a few hundred
 * kilometres across, which is what people draw by hand.
 */
function flatten(ring) {
  const lat0 = ring[0].lat, lon0 = ring[0].lon;
  const k = Math.cos(lat0 * RAD);
  return ring.map((p) => ({ x: lonStep(p.lon - lon0) * RAD * EARTH_RADIUS * k, y: (p.lat - lat0) * RAD * EARTH_RADIUS }));
}

/**
 * The centre of an outline: its centre of mass, not just the average of its
 * corners (which drifts towards wherever the corners are bunched up).
 */
export function ringCentroid(ring) {
  if (!ring.length) return null;
  const flat = flatten(ring);
  let a2 = 0, cx = 0, cy = 0;
  for (let i = 0; i < flat.length; i++) {
    const p = flat[i], q = flat[(i + 1) % flat.length];
    const cross = p.x * q.y - q.x * p.y;
    a2 += cross;
    cx += (p.x + q.x) * cross;
    cy += (p.y + q.y) * cross;
  }
  // A shape with no area (all corners in a row) has no centre of mass: use the average instead
  if (Math.abs(a2) < 1e-6) {
    cx = flat.reduce((s, p) => s + p.x, 0) / flat.length;
    cy = flat.reduce((s, p) => s + p.y, 0) / flat.length;
  } else {
    cx /= 3 * a2;
    cy /= 3 * a2;
  }
  const k = Math.cos(ring[0].lat * RAD);
  const lat = ring[0].lat + cy / (EARTH_RADIUS * RAD);
  const lon = ring[0].lon + cx / (EARTH_RADIUS * RAD * (k || 1));
  return { lat, lon: lonStep(lon) };
}

/** True when two flat segments p1–p2 and p3–p4 cross (touching at an end doesn't count). */
function segmentsCross(p1, p2, p3, p4) {
  const d = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/**
 * True when an outline crosses over itself, like a figure of eight. Its area
 * then means nothing, so it is reported as unclear rather than as a number.
 */
export function ringCrosses(ring) {
  const n = ring.length;
  if (n < 4) return false;
  const f = flatten(ring);
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue; // these two share the closing corner
      if (segmentsCross(f[i], f[(i + 1) % n], f[j], f[(j + 1) % n])) return true;
    }
  }
  return false;
}

/**
 * A circle on an ellipsoid has no neat formula, so its area and circumference
 * are measured round a 720-sided outline, then scaled up by how much a regular
 * 720-sided shape falls short of its circle (about 1 part in 80,000 for the
 * area). What's left over is far below the last figure shown.
 */
const FINE = 720;
const AREA_SHORT = (FINE / (2 * Math.PI)) * Math.sin((2 * Math.PI) / FINE); // polygon area ÷ circle area
const ROUND_SHORT = (FINE / Math.PI) * Math.sin(Math.PI / FINE);           // polygon perimeter ÷ circumference
const MID = { lat: 45, lon: 0 };

/** The area of a circle on the ground, in square metres. Give its centre for the exact figure there (it varies by under 0.5% from equator to pole). */
export function circleArea(radius, centre = MID) {
  return ringArea(circleRing(centre, radius, FINE)) / AREA_SHORT;
}

/** The distance round a circle on the ground, in metres. */
export function circleCircumference(radius, centre = MID) {
  return ringPerimeter(circleRing(centre, radius, FINE)) / ROUND_SHORT;
}

/**
 * The point `metres` from `from` along the compass bearing `deg` (on the WGS84
 * ellipsoid). Its longitude carries on past ±180° rather than jumping back, so a
 * shape over the date line stays in one piece on the map.
 */
export function destination(from, deg, metres) {
  const r = WGS84.Direct(from.lat, from.lon, deg, metres, G.LATITUDE | G.LONGITUDE | G.LONG_UNROLL);
  return { lat: r.lat2, lon: r.lon2 };
}

/** The outline of a circle as `n` points, for drawing it on the map. */
export function circleRing(centre, radius, n = 96) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(destination(centre, (360 * i) / n, radius));
  return out;
}

// ------------------------------------------------------------------ writing them out

/** A number to about three significant figures, with thousands separators. */
export function roundNum(v) {
  if (v > 0 && v < 1) return v.toLocaleString('en-GB', { maximumSignificantDigits: 3 }); // 0.528, 0.0124
  const digits = v >= 100 ? 0 : v >= 10 ? 1 : 2;
  return v.toLocaleString('en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** Feet are only used for short distances, up to this many. */
export const MAX_FEET = 50;

/**
 * "850 m (0.528 mi)" or "2.41 km (1.50 mi)". Metres below a kilometre, then
 * kilometres; miles alongside, or feet for 50 ft or less.
 */
export function formatLength(m) {
  if (!Number.isFinite(m)) return '';
  const metric = m < 1000 ? `${roundNum(m)} m` : `${roundNum(m / 1000)} km`;
  const feet = m / M_PER_FOOT;
  const imperial = feet <= MAX_FEET ? `${roundNum(feet)} ft` : `${roundNum(m / M_PER_MILE)} mi`;
  return `${metric} (${imperial})`;
}

/** "45,000 m² (0.0174 sq mi)" or "4.52 km² (1.75 sq mi)": square metres below a square kilometre. */
export function formatArea(m2) {
  if (!Number.isFinite(m2)) return '';
  const metric = m2 < 1e6 ? `${roundNum(m2)} m²` : `${roundNum(m2 / 1e6)} km²`;
  return `${metric} (${roundNum(m2 / (M_PER_MILE * M_PER_MILE))} sq mi)`;
}

/** "51.507400, -0.127800" — six decimal places is about 10 cm. */
export function formatLatLon(p) {
  return p ? `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}` : '';
}

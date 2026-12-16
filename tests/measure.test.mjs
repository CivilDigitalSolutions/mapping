// Measurements of what you draw: checked against shapes whose size is known.
// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  circleArea, circleCircumference, circleRing, destination, distance, formatArea,
  formatLatLon, formatLength, lineLength, ringArea, ringCentroid, ringCrosses, ringPerimeter,
  segmentLengths,
} from '../js/measure.js';

const near = (actual, expected, tolerance, msg) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${msg}: got ${actual}, expected ${expected} ± ${tolerance}`);
// Reference figures for the WGS84 ellipsoid, worked out here from its definition
// (not from the library the app uses), so the app's measurements are checked independently.
const A = 6378137, F = 1 / 298.257223563, E2 = F * (2 - F), E = Math.sqrt(E2), B = A * (1 - F);
const RAD = Math.PI / 180;
const ALONG_EQUATOR = A * RAD;          // one degree along the equator, a circle of radius a: 111,319.491 m
const MERIDIAN_DEGREE_0 = 110574.389;   // the first degree of latitude from the equator (published WGS84 figure)
/** The area between two parallels and two meridians (authalic latitude formula). */
function graticuleArea(lat1, lat2, dLon) {
  const q = (p) => { const s = Math.sin(p * RAD); return s / (1 - E2 * s * s) + (1 / (2 * E)) * Math.log((1 + E * s) / (1 - E * s)); };
  return (B * B * dLon * RAD / 2) * Math.abs(q(lat2) - q(lat1));
}
/** How far along a parallel one degree of longitude is (the geodesic is a hair shorter). */
const parallelDegree = (lat) => (A * Math.cos(lat * RAD) / Math.sqrt(1 - E2 * Math.sin(lat * RAD) ** 2)) * RAD;

/** A square `side` metres across, with its south-west corner at `sw`, drawn on the ground. */
function groundSquare(sw, side) {
  const se = destination(sw, 90, side);
  const ne = destination(se, 0, side);
  const nw = destination(sw, 0, side);
  return [sw, se, ne, nw];
}

test('measure: distances along the ground, on the WGS84 ellipsoid', () => {
  near(distance({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }), MERIDIAN_DEGREE_0, 0.001, 'one degree north from the equator');
  near(distance({ lat: 0, lon: 0 }, { lat: 0, lon: 1 }), ALONG_EQUATOR, 0.001, 'one degree along the equator');
  near(distance({ lat: 60, lon: 0 }, { lat: 60, lon: 1 }), parallelDegree(60), 1, 'one degree east at 60°N');
  // London to Paris: 343.92 km on the ellipsoid (a sphere would say 343.56 km)
  near(distance({ lat: 51.5074, lon: -0.1278 }, { lat: 48.8566, lon: 2.3522 }), 343923, 1, 'London to Paris');
  // Across the date line, the short way
  near(distance({ lat: 0, lon: 179.5 }, { lat: 0, lon: -179.5 }), ALONG_EQUATOR, 0.001, 'over the date line');

  const pts = [{ lat: 0, lon: 0 }, { lat: 1, lon: 0 }, { lat: 1, lon: 1 }];
  assert.equal(segmentLengths(pts).length, 2);
  near(lineLength(pts), MERIDIAN_DEGREE_0 + parallelDegree(1), 1, 'two legs');
  near(ringPerimeter(pts), lineLength(pts) + distance(pts[2], pts[0]), 0.001, 'a perimeter closes the shape');
  assert.equal(lineLength([pts[0]]), 0);
});

test('measure: areas are measured on the ground, not on the stretched map', () => {
  // Boxes between parallels and meridians have an exact area on the ellipsoid.
  // (Their north and south edges are parallels, not the shortest lines, so allow for that on big boxes.)
  const box = [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 1, lon: 1 }, { lat: 1, lon: 0 }];
  near(ringArea(box), graticuleArea(0, 1, 1), graticuleArea(0, 1, 1) * 1e-4, 'equator box, 1°');
  near(ringArea([...box].reverse()), ringArea(box), 1e-3, 'drawn the other way round');
  const small = [{ lat: 51.5, lon: -0.12 }, { lat: 51.5, lon: -0.11 }, { lat: 51.51, lon: -0.11 }, { lat: 51.51, lon: -0.12 }];
  near(ringArea(small), graticuleArea(51.5, 51.51, 0.01), 0.5, 'London box, 0.01°, to half a square metre');

  // A one-kilometre square in London is one square kilometre, not 2.5
  near(ringArea(groundSquare({ lat: 51.5, lon: -0.12 }, 1000)), 1e6, 1e6 * 0.002, 'London square');
  near(ringArea(groundSquare({ lat: 66, lon: 20 }, 5000)), 25e6, 25e6 * 0.003, 'Arctic square');

  // A shape over the date line measures the same as one anywhere else
  const shifted = box.map((p) => ({ lat: p.lat, lon: p.lon + 179.5 > 180 ? p.lon + 179.5 - 360 : p.lon + 179.5 }));
  near(ringArea(shifted), ringArea(box), 1e-3, 'over the date line');

  assert.equal(ringArea(box.slice(0, 2)), 0, 'two corners have no area');
});

test('measure: circles', () => {
  // Small circles are flat to within a hair
  near(circleArea(1000), Math.PI * 1e6, 1, 'one kilometre radius');
  near(circleArea(1000, { lat: 51.5, lon: 0 }), Math.PI * 1e6, 1, 'one kilometre radius, in London');
  near(circleCircumference(1000), 2 * Math.PI * 1000, 0.001, 'circumference');
  // The drawn outline encloses (nearly) the same area, and every point is on the edge
  const centre = { lat: 53.48, lon: -2.24 };
  const ring = circleRing(centre, 2500);
  assert.equal(ring.length, 96);
  ring.forEach((p) => near(distance(centre, p), 2500, 0.001, 'on the edge, to the millimetre'));
  near(ringArea(ring), circleArea(2500, centre), circleArea(2500, centre) * 0.001, 'outline area');
  // Centred on the circle
  const c = ringCentroid(ring);
  near(distance(c, centre), 0, 1, 'centre of the outline');
  // North is north: the first point is due north of the centre, the quarter point due east
  near(ring[0].lon, centre.lon, 1e-9, 'first point due north');
  near(ring[24].lat, centre.lat, 1e-4, 'quarter point due east (a hair south, as a geodesic curves)');

  // Over the date line the outline stays in one piece (no jump of 360°)
  const wrap = circleRing({ lat: 0, lon: 179.99 }, 5000, 36);
  for (let i = 1; i < wrap.length; i++) assert.ok(Math.abs(wrap[i].lon - wrap[i - 1].lon) < 1, 'no jump round the world');
});

test('measure: the centre of a shape is its centre of mass, not the average of its corners', () => {
  // A square with extra corners bunched along its east side
  const sq = [
    { lat: 0, lon: 0 }, { lat: 0, lon: 0.01 },
    { lat: 0.002, lon: 0.01 }, { lat: 0.004, lon: 0.01 }, { lat: 0.006, lon: 0.01 }, { lat: 0.008, lon: 0.01 },
    { lat: 0.01, lon: 0.01 }, { lat: 0.01, lon: 0 },
  ];
  const c = ringCentroid(sq);
  near(c.lat, 0.005, 1e-6, 'centre latitude');
  near(c.lon, 0.005, 1e-5, 'centre longitude');
  const average = sq.reduce((s, p) => s + p.lon, 0) / sq.length;
  assert.ok(average > 0.006, 'the corner average would be pulled east');

  // Corners all in a row: no area, so fall back to their average
  const flat = ringCentroid([{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 0, lon: 2 }]);
  near(flat.lon, 1, 1e-9, 'a line of corners');

  // A shape over the date line has its centre on the date line, not at 0°
  const dl = ringCentroid([{ lat: 0, lon: 179 }, { lat: 0, lon: -179 }, { lat: 1, lon: -179 }, { lat: 1, lon: 179 }]);
  near(Math.abs(dl.lon), 180, 1e-6, 'over the date line');
});

test('measure: an outline that crosses itself is spotted', () => {
  const square = [{ lat: 0, lon: 0 }, { lat: 0, lon: 1 }, { lat: 1, lon: 1 }, { lat: 1, lon: 0 }];
  assert.equal(ringCrosses(square), false);
  const bowtie = [{ lat: 0, lon: 0 }, { lat: 1, lon: 1 }, { lat: 1, lon: 0 }, { lat: 0, lon: 1 }];
  assert.equal(ringCrosses(bowtie), true, 'figure of eight');
  // A dent is fine
  const dented = [{ lat: 0, lon: 0 }, { lat: 0, lon: 2 }, { lat: 2, lon: 2 }, { lat: 1, lon: 1 }, { lat: 2, lon: 0 }];
  assert.equal(ringCrosses(dented), false, 'concave');
  assert.equal(ringCrosses(square.slice(0, 3)), false, 'a triangle cannot cross itself');
});

test('measure: figures are in metres, kilometres and miles; feet only for 50 ft or less', () => {
  assert.equal(formatLength(850), '850 m (0.528 mi)');
  assert.equal(formatLength(2414), '2.41 km (1.50 mi)');
  assert.equal(formatLength(150000), '150 km (93.2 mi)');
  assert.equal(formatLength(12.3), '12.3 m (40.4 ft)', 'short enough for feet');
  assert.equal(formatLength(15.24), '15.2 m (50.0 ft)', 'exactly 50 ft is still feet');
  assert.equal(formatLength(15.3), '15.3 m (0.00951 mi)', 'past 50 ft it is miles');

  // No hectares, acres or square feet
  assert.equal(formatArea(500), '500 m² (0.000193 sq mi)');
  assert.equal(formatArea(45000), '45,000 m² (0.0174 sq mi)');
  assert.equal(formatArea(4.52e6), '4.52 km² (1.75 sq mi)');
  assert.equal(formatArea(1234.5e6), '1,235 km² (477 sq mi)');
  for (const v of [1, 500, 45000, 4.52e6]) assert.doesNotMatch(formatArea(v), /ha|acre|ft/);

  assert.equal(formatLatLon({ lat: 51.5074, lon: -0.1278 }), '51.507400, -0.127800');
  assert.equal(formatLength(NaN), '');
  assert.equal(formatLatLon(null), '');
});

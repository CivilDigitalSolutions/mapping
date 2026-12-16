// Travel time areas: settings, what is asked of the routing service, reading its answer, estimates.
// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DETOUR, MAX_BANDS, SERVICE_MAX_MINUTES, bandArea, bandLabel, checkSettings, cleanResult, cleanSettings, describe,
  estimateBands, estimateKmh, fromUnit, longestMinutes, parseMinutes, reachBounds, reachGeoJSON, readServiceAnswer,
  serviceRequest, serviceUrl, timeFactor,
} from '../js/reach.js';
import { distance } from '../js/measure.js';

const LONDON = { lat: 51.5074, lon: -0.1278 };
const car = (o = {}) => cleanSettings({ mode: 'car', minutes: [10, 20], ...o });

test('minutes are read from a typed list, sorted, with duplicates dropped', () => {
  assert.deepEqual(parseMinutes('30, 10 20,10').minutes, [10, 20, 30]);
  assert.deepEqual(parseMinutes('15 min').minutes, [15]);
  assert.match(parseMinutes('').error, /at least one/);
  assert.match(parseMinutes('10, ten').error, /"ten"/);
  assert.match(parseMinutes('7.5').error, /whole number/);
  assert.match(parseMinutes('5 10 15 20 25').error, new RegExp(`Up to ${MAX_BANDS}`));
  assert.match(parseMinutes('601').error, /too long/);
});

test('saved settings are tidied: unknown values fall back, speeds stay in range', () => {
  const s = cleanSettings({ mode: 'hovercraft', speeds: { walk: 900, cycle: -3 }, carSpeed: 'warp', percent: 5000, unit: 'furlongs', minutes: ['x', 5, 5, 3] });
  assert.equal(s.mode, 'car');
  assert.equal(s.speeds.walk, 25);
  assert.equal(s.speeds.cycle, 5);
  assert.equal(s.carSpeed, 'roads');
  assert.equal(s.percent, 200);
  assert.equal(s.unit, 'mph');
  assert.deepEqual(s.minutes, [3, 5]);
  assert.equal(s.method, 'roads');
});

test('walking and cycling send their own speed; a car at road speeds sends none', () => {
  const walk = serviceRequest(LONDON, cleanSettings({ mode: 'walk', speeds: { walk: 6.4 }, minutes: [15] }));
  assert.equal(walk.costing, 'pedestrian');
  assert.deepEqual(walk.costing_options, { pedestrian: { walking_speed: 6.4 } });
  assert.deepEqual(walk.contours, [{ time: 15 }]);
  assert.equal(walk.polygons, true);
  assert.deepEqual(walk.locations, [{ lat: 51.5074, lon: -0.1278 }]);

  const bike = serviceRequest(LONDON, cleanSettings({ mode: 'cycle', speeds: { cycle: 22 }, minutes: [10] }));
  assert.deepEqual(bike.costing_options, { bicycle: { cycling_speed: 22 } });

  const roads = serviceRequest(LONDON, car());
  assert.equal(roads.costing, 'auto');
  assert.equal(roads.costing_options, undefined);
  assert.deepEqual(roads.contours, [{ time: 10 }, { time: 20 }]);
});

test('a steady average speed is sent as a fixed speed for every road', () => {
  const s = car({ carSpeed: 'fixed', speeds: { car: fromUnit(70, 'mph') } });
  assert.deepEqual(serviceRequest(LONDON, s).costing_options, { auto: { fixed_speed: 113 } });
  assert.match(describe(s), /^Driving at a steady 70 mph$/);
});

test('driving faster than usual asks for the longer time it would normally take', () => {
  // 20% faster everywhere: in 10 minutes you get as far as you usually would in 12
  const s = car({ carSpeed: 'percent', percent: 20 });
  assert.equal(timeFactor(s), 1.2);
  assert.deepEqual(serviceRequest(LONDON, s).contours, [{ time: 12 }, { time: 24 }]);
  assert.equal(describe(s), 'Driving 20% faster than usual road speeds');
  const slow = car({ carSpeed: 'percent', percent: -30 });
  assert.deepEqual(serviceRequest(LONDON, slow).contours, [{ time: 7 }, { time: 14 }]);
  assert.equal(describe(slow), 'Driving 30% slower than usual road speeds');
  // The percentage only applies to the "faster or slower" choice
  assert.equal(timeFactor(car({ carSpeed: 'fixed', percent: 50 })), 1);
  assert.equal(timeFactor(cleanSettings({ mode: 'walk', carSpeed: 'percent', percent: 50 })), 1);
});

test("times past the routing service's limit are refused, allowing for the speed-up", () => {
  assert.equal(checkSettings(car({ minutes: [SERVICE_MAX_MINUTES] })), null);
  assert.match(checkSettings(car({ minutes: [121] })), /longest time is 120 minutes/);
  const fast = car({ carSpeed: 'percent', percent: 50, minutes: [90] });
  assert.equal(longestMinutes(fast), 80);
  assert.match(checkSettings(fast), /50% faster than usual is 80 minutes/);
  // A rough estimate has no service, so it can go further
  assert.equal(checkSettings({ ...fast, method: 'estimate' }), null);
});

test('the request travels in the address, as JSON', () => {
  const url = serviceUrl('https://valhalla.example.org/', LONDON, car());
  assert.match(url, /^https:\/\/valhalla\.example\.org\/isochrone\?json=/);
  const sent = JSON.parse(decodeURIComponent(url.split('json=')[1]));
  assert.equal(sent.costing, 'auto');
});

const square = (lat, lon, d) => [[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]];

test("the routing service's answer is read into bands, labelled with the times asked for", () => {
  const s = car({ carSpeed: 'percent', percent: 20 });
  const answer = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { contour: 24, metric: 'time' }, geometry: { type: 'Polygon', coordinates: [square(51.5, -0.12, 0.2), square(51.5, -0.12, 0.01)] } },
      { type: 'Feature', properties: { contour: 12, metric: 'time' }, geometry: { type: 'MultiPolygon', coordinates: [[square(51.5, -0.12, 0.1)], [square(51.9, -0.12, 0.02)]] } },
    ],
  };
  const bands = readServiceAnswer(answer, s);
  assert.deepEqual(bands.map((b) => b.minutes), [10, 20], 'shortest first, in the minutes asked for (not 12 and 24)');
  assert.equal(bands[0].polys.length, 2, 'both parts of the MultiPolygon');
  assert.equal(bands[1].polys[0].length, 2, 'the hole is kept');
  assert.equal(bands[1].polys[0][0].length, 4, 'the repeated closing corner is dropped');
  assert.deepEqual(bands[1].polys[0][0][0], { lat: 51.3, lon: -0.32 });
  // The hole is taken out of the area
  const outer = bandArea({ polys: [[bands[1].polys[0][0]]] });
  assert.ok(bandArea(bands[1]) < outer);
});

test("the routing service's errors are turned into plain messages", () => {
  const s = car();
  assert.throws(() => readServiceAnswer({ error_code: 171, error: 'No suitable edges near location', status_code: 400 }, s), /no roads or paths near/);
  assert.throws(() => readServiceAnswer({ error_code: 999, error: 'Something odd' }, s), /couldn't work this out: Something odd/);
  assert.throws(() => readServiceAnswer('<html>', s), /couldn't be read/);
  assert.throws(() => readServiceAnswer({ type: 'FeatureCollection', features: [] }, s), /nowhere reachable/);
});

test("anything odd in the routing service's answer is left out, never drawn", () => {
  const s = car({ minutes: [10] });
  const bands = readServiceAnswer({
    type: 'FeatureCollection',
    features: [
      { geometry: { type: 'Point', coordinates: [0, 0] }, properties: { contour: 10 } },
      { geometry: { type: 'Polygon', coordinates: [[[0, 0], ['<img>', 1], [1, 1]]] }, properties: { contour: 10 } },
      { geometry: { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [999, 1]]] }, properties: { contour: 10 } },
      { geometry: { type: 'Polygon', coordinates: [square(10, 10, 1)] }, properties: { contour: 10 } },
    ],
  }, s);
  assert.equal(bands.length, 1);
  assert.equal(bands[0].polys.length, 1);
  const huge = { type: 'FeatureCollection', features: [{ geometry: { type: 'Polygon', coordinates: [Array.from({ length: 200001 }, (_, i) => [i / 1e4, 1])] }, properties: { contour: 10 } }] };
  assert.throws(() => readServiceAnswer(huge, s), /too detailed/);
});

test('a rough estimate is a circle: speed × time × the allowance for winding roads', () => {
  const s = cleanSettings({ mode: 'walk', speeds: { walk: 6 }, minutes: [10, 30], method: 'estimate' });
  const [ten, thirty] = estimateBands(LONDON, s);
  assert.equal(ten.radius, 1000 * DETOUR); // 6 km/h for 10 minutes is 1 km
  assert.equal(thirty.radius, 3000 * DETOUR);
  const edge = ten.polys[0][0][0];
  assert.ok(Math.abs(distance(LONDON, edge) - 750) < 0.5);
  // A car at "usual road speeds" assumes 30 mph, and the percentage still applies
  assert.equal(estimateKmh(car({ method: 'estimate' })), 48);
  assert.ok(Math.abs(estimateKmh(car({ carSpeed: 'percent', percent: 25 })) - 60) < 1e-9);
  assert.equal(estimateKmh(car({ carSpeed: 'fixed', speeds: { car: 100 } })), 100);
});

test('labels, bounds and the GeoJSON file', () => {
  assert.equal(bandLabel(45), 'Within 45 min');
  assert.equal(bandLabel(60), 'Within 1 h');
  assert.equal(bandLabel(90), 'Within 1 h 30 min');
  const s = cleanSettings({ mode: 'walk', minutes: [10], method: 'estimate' });
  const r = { place: LONDON, settings: s, method: 'estimate', made: 1, bands: estimateBands(LONDON, s) };
  const [[south, west], [north, east]] = reachBounds(r);
  assert.ok(south < LONDON.lat && north > LONDON.lat && west < LONDON.lon && east > LONDON.lon);
  const gj = reachGeoJSON(r);
  assert.equal(gj.features.length, 2);
  assert.equal(gj.features[0].geometry.type, 'MultiPolygon');
  const ring = gj.features[0].geometry.coordinates[0][0];
  assert.deepEqual(ring[0], ring[ring.length - 1], 'GeoJSON rings are closed');
  assert.equal(gj.features[0].properties.minutes, 10);
  assert.match(gj.features[0].properties.method, /rough estimate/);
  assert.equal(gj.features[0].properties.source, undefined, 'an estimate uses no outside data, so needs no credit');
  assert.deepEqual(gj.features[1].geometry.coordinates, [LONDON.lon, LONDON.lat]);
});

test('a saved result is checked before it is drawn', () => {
  const s = cleanSettings({ mode: 'walk', minutes: [10], method: 'estimate' });
  const good = { place: LONDON, settings: s, method: 'estimate', made: 1, bands: estimateBands(LONDON, s) };
  const back = cleanResult(JSON.parse(JSON.stringify(good)));
  assert.equal(back.bands.length, 1);
  assert.equal(back.bands[0].polys[0][0].length, 120);
  assert.equal(cleanResult(null), null);
  assert.equal(cleanResult({ ...good, place: { lat: 200, lon: 0 } }), null);
  assert.equal(cleanResult({ ...good, bands: [] }), null);
  assert.equal(cleanResult({ ...good, bands: [{ minutes: 'soon', polys: [] }] }), null);
  const odd = cleanResult({ ...good, bands: [{ minutes: 10, polys: [[[{ lat: 'x', lon: 1 }, { lat: 1, lon: 1 }, { lat: 1, lon: 2 }]], good.bands[0].polys[0]] }] });
  assert.equal(odd.bands[0].polys.length, 1, 'the bad ring is dropped, the good one kept');
});

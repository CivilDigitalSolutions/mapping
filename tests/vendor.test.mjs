// Checks on the bundled libraries in vendor/.
// Run with: npm test (after npm ci)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

// The copy in vendor/ -> the file it comes from in the npm package
const COPIES = {
  'vendor/leaflet/leaflet.js': 'leaflet/dist/leaflet.js',
  'vendor/leaflet/leaflet.css': 'leaflet/dist/leaflet.css',
  'vendor/papaparse.min.js': 'papaparse/papaparse.min.js',
  'vendor/jspdf/jspdf.umd.min.js': 'jspdf/dist/jspdf.umd.min.js',
  'vendor/jspdf/jspdf.plugin.autotable.min.js': 'jspdf-autotable/dist/jspdf.plugin.autotable.min.js',
  'vendor/mp4-muxer/mp4-muxer.mjs': 'mp4-muxer/build/mp4-muxer.mjs',
};
const GEODESIC = 'geographiclib-geodesic/geographiclib-geodesic.min.js';

// The unit tests can run without npm ci, but the automatic tests must never miss this check
const installed = fs.existsSync(path.join(ROOT, 'node_modules/papaparse'));
const skip = !installed && !process.env.CI ? 'run npm ci first' : false;

test('the bundled libraries are the versions listed in package.json', { skip }, () => {
  for (const [copy, source] of Object.entries(COPIES)) {
    assert.ok(read(copy) === read(`node_modules/${source}`), `${copy} differs from node_modules/${source}: copy the new version across`);
  }
  // GeographicLib's ending is changed to export it as a module; everything before that must match
  const upstream = read(`node_modules/${GEODESIC}`);
  const start = upstream.indexOf('(function(cb)');
  const end = upstream.indexOf("if(typeof module==='object'");
  assert.ok(start >= 0 && end > start, 'the GeographicLib package has changed shape: check it by hand');
  const library = upstream.slice(start, end).replace(/\}\)\(function\(geo\)\{$/, '');
  assert.ok(read('vendor/geographiclib/geodesic.mjs').includes(library), `vendor/geographiclib/geodesic.mjs differs from node_modules/${GEODESIC}`);
});

test('a crafted CSV of stray quotes and spaces does not freeze the parser', () => {
  // GHSA-2m3w-6mh6-8j3w: PapaParse before 5.7.1 takes several seconds over this, and minutes over 1 MB
  const context = vm.createContext({});
  vm.runInContext(read('vendor/papaparse.min.js'), context);
  const text = `name,lat,lon\n"${'"a'.repeat(25000)}${' '.repeat(50000)}\n`;
  const started = performance.now();
  context.Papa.parse(text, { skipEmptyLines: 'greedy', delimitersToGuess: [',', '\t', ';', '|'] });
  const took = performance.now() - started;
  assert.ok(took < 1500, `took ${Math.round(took)} ms`);
});

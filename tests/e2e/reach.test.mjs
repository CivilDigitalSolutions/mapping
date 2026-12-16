// "How far in…?": travel time areas following roads (with a stand-in routing
// service, so the tests never touch the internet) and rough estimates.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { startServer, launch, openApp, loadSamples, waitForText, download, settle } from './helpers.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser.close(); await server.close(); });

const SERVICE = /valhalla1\.openstreetmap\.de\/isochrone/;

/** A square either side of a point, as GeoJSON [lon, lat] corners (closed). */
const square = (lat, lon, d) => [[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]];

/**
 * Answer like Valhalla does: one Polygon per time asked for, bigger for longer
 * times. Every request is kept in `asked` so the test can see what was sent.
 */
async function standInService(page, { answer } = {}) {
  const asked = [];
  await page.context().route(SERVICE, (r) => {
    const req = JSON.parse(new URL(r.request().url()).searchParams.get('json'));
    asked.push(req);
    if (answer) { answer(r, req); return; }
    const { lat, lon } = req.locations[0];
    const features = [...req.contours].reverse().map((c) => ({
      type: 'Feature',
      properties: { contour: c.time, metric: 'time' },
      geometry: { type: 'Polygon', coordinates: [square(lat, lon, c.time / 1000)] },
    }));
    r.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ type: 'FeatureCollection', features }) });
  });
  return asked;
}

async function openBox(page) {
  if (!(await page.locator('#reach-box').evaluate((d) => d.open))) await page.click('#reach-box > summary');
}

const areaPaths = (page) => page.locator('.leaflet-dmReach-pane path').count();

test('driving 20% faster than usual: asks for the longer times, shades the map, saves GeoJSON and survives a reload', async () => {
  const page = await openApp(browser, server);
  const asked = await standInService(page);
  await loadSamples(page);
  await openBox(page);
  assert.equal(await page.locator('input[name=rc-mode][value=car]').isChecked(), true, 'driving is the default');

  await page.selectOption('#rc-car-speed', 'percent');
  assert.ok(await page.locator('#rc-percent-row').isVisible());
  assert.ok(await page.locator('#rc-speed-row').isHidden(), 'no speed box at road speeds');
  await page.fill('#rc-percent', '20');
  await page.fill('#rc-minutes', '10, 20');
  await page.fill('#rc-coords', '51.5074, -0.1278');
  await page.click('#rc-coords-go');
  // Choosing the start sends nothing: following roads waits to be asked (Help → Privacy says so)
  await settle(page);
  await page.waitForTimeout(300);
  assert.equal(asked.length, 0, 'nothing sent on choosing a place');
  assert.match(await page.locator('#rc-place').innerText(), /Starting from 51\.50740, -0\.12780/);
  await page.click('#rc-go');

  await waitForText(page.locator('#reach-summary'), /^10, 20 min driving$/);
  assert.equal(asked.length, 1, 'one request');
  assert.equal(asked[0].costing, 'auto');
  assert.deepEqual(asked[0].contours, [{ time: 12 }, { time: 24 }], '20% faster: as far as 12 and 24 minutes usually get you');
  assert.deepEqual(asked[0].locations, [{ lat: 51.5074, lon: -0.1278 }], 'only the starting place is sent');

  const panel = await page.locator('#rc-results').innerText();
  assert.match(panel, /Driving 20% faster than usual road speeds/);
  assert.match(panel, /Within 10 min[\s\S]*km²[\s\S]*Within 20 min/);
  assert.match(panel, /Worked out as 12, 24 min at usual speeds/);
  assert.equal(await areaPaths(page), 2, 'both areas are drawn');

  // GeoJSON for other mapping software
  await page.locator('#rc-actions').scrollIntoViewIfNeeded();
  const file = await download(page, () => page.click('#rc-geojson'));
  assert.equal(file.name, 'travel-areas-car-10-20min.geojson');
  const gj = JSON.parse(file.bytes.toString('utf8'));
  assert.deepEqual(gj.features.map((f) => f.properties.minutes ?? 'start'), [10, 20, 'start']);
  assert.equal(gj.features[0].properties.travel, 'Driving 20% faster than usual road speeds');
  assert.match(gj.features[0].properties.source, /© OpenStreetMap contributors \(data under the Open Database Licence/, 'carries OpenStreetMap\'s credit');

  // Hide and show
  await page.uncheck('#rc-show');
  assert.equal(await areaPaths(page), 0);
  await page.check('#rc-show');
  assert.equal(await areaPaths(page), 2);

  // The interactive map file credits OpenStreetMap for them
  await page.click('#btn-export');
  await page.check('[name=exportkind][value=map]');
  const mapFile = (await download(page, () => page.click('#ex-go'))).bytes.toString('utf8');
  assert.match(mapFile, /"credit":true/);
  if (await page.locator('#dlg-export[open]').count()) await page.keyboard.press('Escape');

  // The PDF draws them, with their own key, without errors
  await page.click('#btn-export');
  await page.fill('#ex-title', 'Travel areas');
  const pdf = await download(page, () => page.click('#ex-go'));
  assert.equal(pdf.bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(pdf.bytes.length > 40000);

  // Kept between visits, settings included, without asking the service again
  await page.waitForTimeout(300);
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#reach-summary')?.textContent.includes('min driving'));
  assert.equal(await areaPaths(page), 2);
  assert.equal(await page.inputValue('#rc-percent'), '20');
  assert.equal(await page.inputValue('#rc-minutes'), '10, 20');
  assert.equal(asked.length, 1);

  // Clear takes everything away, and it stays away
  await openBox(page);
  await page.click('#rc-clear');
  assert.equal(await areaPaths(page), 0);
  assert.equal(await page.locator('#reach-summary').innerText(), 'Travel time areas');
  assert.deepEqual(page.errors, []);
});

test('walking and cycling send their speed; a steady car speed is sent as a fixed speed', async () => {
  const page = await openApp(browser, server, { locale: 'en-GB' });
  const asked = await standInService(page);
  await openBox(page);
  await page.check('input[name=rc-mode][value=walk]');
  assert.ok(await page.locator('#rc-car-speed-row').isHidden());
  assert.equal(await page.inputValue('#rc-unit'), 'mph');
  assert.equal(await page.inputValue('#rc-speed'), '3.1', '5 km/h shown in mph');
  await page.fill('#rc-speed', '4');
  await page.dispatchEvent('#rc-speed', 'change');
  await page.fill('#rc-minutes', '15');
  await page.click('#rc-centre');
  await page.click('#rc-go');
  await waitForText(page.locator('#reach-summary'), /^15 min walking$/);
  assert.equal(asked[0].costing, 'pedestrian');
  assert.ok(Math.abs(asked[0].costing_options.pedestrian.walking_speed - 6.4) < 0.05, '4 mph is 6.4 km/h');
  assert.match(await page.locator('#rc-results').innerText(), /Walking at 4 mph/);

  // Changing units shows the same speed in the new units
  await page.selectOption('#rc-unit', 'kmh');
  assert.equal(await page.inputValue('#rc-speed'), '6.4');

  // Each way of travelling keeps its own speed
  await page.check('input[name=rc-mode][value=cycle]');
  assert.equal(await page.inputValue('#rc-speed'), '18');
  await page.check('input[name=rc-mode][value=walk]');
  assert.equal(await page.inputValue('#rc-speed'), '6.4');

  await page.check('input[name=rc-mode][value=car]');
  await page.selectOption('#rc-car-speed', 'fixed');
  await page.selectOption('#rc-unit', 'mph');
  await page.fill('#rc-speed', '70');
  await page.click('#rc-go');
  await waitForText(page.locator('#reach-summary'), /^15 min driving$/);
  assert.deepEqual(asked[1].costing_options, { auto: { fixed_speed: 113 } });
  assert.match(await page.locator('#rc-results').innerText(), /Driving at a steady 70 mph/);
  assert.deepEqual(page.errors, []);
});

test("problems are explained, and a rough estimate is offered when the service can't be reached", async () => {
  const page = await openApp(browser, server);
  let mode = 'no-roads';
  const asked = await standInService(page, {
    answer: (r) => {
      if (mode === 'down') { r.abort(); return; }
      r.fulfill({ status: 400, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: JSON.stringify({ error_code: 171, error: 'No suitable edges near location', status_code: 400 }) });
    },
  });
  await openBox(page);

  // Nothing is asked until there is somewhere to start from, and the times make sense
  await page.click('#rc-go');
  assert.match(await page.locator('#rc-error').innerText(), /Choose a starting place first/);
  await page.fill('#rc-minutes', '10, soon');
  await page.fill('#rc-coords', '50.0, -30.0');
  await page.click('#rc-coords-go');
  await page.click('#rc-go');
  assert.match(await page.locator('#rc-error').innerText(), /"soon" isn't a whole number/);
  await page.fill('#rc-minutes', '150');
  await page.click('#rc-go');
  assert.match(await page.locator('#rc-error').innerText(), /longest time is 120 minutes/);
  assert.equal(asked.length, 0);

  // In the middle of the Atlantic there are no roads
  await page.fill('#rc-minutes', '30');
  await page.click('#rc-go');
  await waitForText(page.locator('#rc-error'), /no roads or paths near that place/);

  // The service is down: say so, and offer an estimate instead
  mode = 'down';
  await page.click('#rc-go');
  await waitForText(page.locator('#rc-error'), /couldn't be reached/);
  await page.click('.rc-fallback');
  await waitForText(page.locator('#reach-summary'), /^30 min driving \(estimate\)$/);
  assert.equal(await page.locator('input[name=rc-method][value=estimate]').isChecked(), true);
  assert.match(await page.locator('#rc-results').innerText(), /Estimate: 30 mph, as the crow flies × 0\.75/);
  assert.match(await page.locator('#rc-results').innerText(), /up to 18\.0 km \(11\.2 mi\) away/);
  assert.deepEqual(page.errors, []);
});

test('a rough estimate sends nothing, and moving the start works it out again', async () => {
  const page = await openApp(browser, server);
  const asked = await standInService(page);
  const outside = [];
  page.on('request', (r) => { if (!r.url().startsWith(server.url) && !/tile\.openstreetmap/.test(r.url())) outside.push(r.url()); });
  await openBox(page);
  await page.check('input[name=rc-method][value=estimate]');
  await page.check('input[name=rc-mode][value=cycle]');
  await page.fill('#rc-minutes', '20, 40');
  await page.fill('#rc-coords', '53.4808, -2.2426');
  await page.click('#rc-coords-go');
  await waitForText(page.locator('#reach-summary'), /^20, 40 min cycling \(estimate\)$/);
  assert.equal(await areaPaths(page), 2);

  // Drag the starting place: worked out again from the new place
  const before = await page.evaluate(() => JSON.stringify(document.querySelector('#rc-place').textContent));
  const start = page.locator('.rc-start');
  const box = await start.boundingBox();
  await page.mouse.move(box.x + 9, box.y + 9);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + 40, { steps: 5 });
  await page.mouse.up();
  await settle(page);
  assert.notEqual(await page.evaluate(() => JSON.stringify(document.querySelector('#rc-place').textContent)), before);
  assert.equal(await areaPaths(page), 2);

  assert.equal(asked.length, 0, 'the routing service was never asked');
  assert.deepEqual(outside.filter((u) => !/goatcounter/.test(u)), []);
  assert.deepEqual(page.errors, []);
});

test('with no routing service set up, only estimates are offered and nothing is fetched', async () => {
  const page = await openApp(browser, server);
  // Serve config.js with REACH_SERVICE = '' (and remember saved "roads" settings from before)
  await page.context().route(/\/js\/config\.js$/, async (r) => {
    const res = await r.fetch();
    r.fulfill({ response: res, body: (await res.text()).replace(/REACH_SERVICE = '[^']*'/, "REACH_SERVICE = ''") });
  });
  const fetched = [];
  page.on('request', (r) => { if (/isochrone/.test(r.url())) fetched.push(r.url()); });
  await page.evaluate(() => new Promise((ok) => {
    const req = indexedDB.open('map-data-overlay', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => { const tx = req.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put({ method: 'roads', mode: 'car', minutes: [10] }, 'reach-settings'); tx.oncomplete = ok; };
  }));
  await page.reload();
  await page.waitForFunction(() => document.querySelector('#storage-status')?.textContent.length > 0);
  await openBox(page);
  assert.ok(await page.locator('input[name=rc-method][value=roads]').isHidden());
  assert.ok(await page.locator('#help-reach-privacy').isHidden(), 'no routing service to describe in Help');
  await page.click('#rc-centre');
  await waitForText(page.locator('#reach-summary'), /^10 min driving \(estimate\)$/);
  assert.deepEqual(fetched, []);
  assert.deepEqual(page.errors, []);
});

test('can be switched off with ?reach=0', async () => {
  const page = await openApp(browser, server, { query: '?reach=0' });
  assert.ok(await page.locator('#reach-box').isHidden());
  const back = await openApp(browser, server, { query: '?reach=1' });
  assert.ok(await back.locator('#reach-box').isVisible());
});

test('the security policy lets the app reach only the routing service it is set up for', async () => {
  const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const csp = html.match(/connect-src ([^;]+);/)[1].trim();
  assert.equal(csp, "'self' https://valhalla1.openstreetmap.de");
  const config = fs.readFileSync(new URL('../../js/config.js', import.meta.url), 'utf8');
  assert.match(config, /REACH_SERVICE = 'https:\/\/valhalla1\.openstreetmap\.de'/, 'config.js and the policy name the same service');
});

test('travel areas go into project files, and come back without asking the service again', async () => {
  const a = await openApp(browser, server);
  const asked = await standInService(a);
  await loadSamples(a);
  await openBox(a);
  await a.check('input[name=rc-mode][value=cycle]');
  await a.fill('#rc-minutes', '15, 30');
  await a.fill('#rc-coords', '51.5074, -0.1278');
  await a.click('#rc-coords-go');
  await a.click('#rc-go');
  await waitForText(a.locator('#reach-summary'), /^15, 30 min cycling$/);
  // OpenStreetMap's credit is on the map (and so on the PDF and videos) whatever the background
  assert.match(await a.locator('.leaflet-control-attribution').innerText(), /Travel areas © OpenStreetMap contributors, routed by Valhalla/);
  const saved = await download(a, () => a.click('#btn-save-project'));
  const project = JSON.parse(saved.bytes.toString('utf8'));
  assert.equal(project.reach.method, 'roads');
  assert.deepEqual(project.reach.bands.map((b) => b.minutes), [15, 30]);
  assert.equal(project.reach.settings.mode, 'cycle');

  // Another computer: the areas and their settings come back, and nothing is sent
  const b = await openApp(browser, server);
  const askedB = await standInService(b);
  await b.setInputFiles('#project-input', saved.path);
  await b.waitForFunction(() => document.querySelectorAll('.ds-card').length === 3);
  await waitForText(b.locator('#reach-summary'), /^15, 30 min cycling$/);
  assert.equal(await areaPaths(b), 2);
  assert.equal(await b.locator('input[name=rc-mode][value=cycle]').isChecked(), true);
  assert.equal(askedB.length, 0);

  // Adding a second project keeps the areas already there, and says so
  const estimate = JSON.parse(JSON.stringify(project));
  estimate.reach.method = 'estimate';
  estimate.reach.bands = [{ minutes: 5, polys: project.reach.bands[0].polys }];
  const other = saved.path.replace(/\.json$/, '-2.json');
  fs.writeFileSync(other, JSON.stringify(estimate));
  await b.setInputFiles('#project-input', other);
  await b.click('#confirm-buttons button[value=add]');
  await waitForText(b.locator('#toast'), /travel time areas weren't added/);
  assert.match(await b.locator('#reach-summary').innerText(), /^15, 30 min cycling$/);

  // Replacing takes the file's areas, or none if it has none
  await b.setInputFiles('#project-input', []);
  await b.setInputFiles('#project-input', other);
  await b.click('#confirm-buttons button[value=replace]');
  await waitForText(b.locator('#reach-summary'), /^5 min cycling \(estimate\)$/);
  assert.doesNotMatch(await b.locator('.leaflet-control-attribution').innerText(), /Travel areas/, 'an estimate needs no credit');
  delete estimate.reach;
  fs.writeFileSync(other, JSON.stringify(estimate));
  await b.setInputFiles('#project-input', []);
  await b.setInputFiles('#project-input', other);
  await b.click('#confirm-buttons button[value=replace]');
  await waitForText(b.locator('#reach-summary'), /^Travel time areas$/);
  assert.equal(await areaPaths(b), 0);

  // A damaged travel area in a file is left out; the rest of the project still opens
  estimate.reach = { place: { lat: 999, lon: 0 }, bands: [{ minutes: 5, polys: '<script>' }] };
  fs.writeFileSync(other, JSON.stringify(estimate));
  await b.setInputFiles('#project-input', []);
  await b.setInputFiles('#project-input', other);
  await b.click('#confirm-buttons button[value=replace]');
  await waitForText(b.locator('#toast'), /Opened 3 datasets/);
  assert.equal(await areaPaths(b), 0);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
});

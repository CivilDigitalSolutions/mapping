// Annotations and travel time areas in every export: PDF report, video and the
// interactive map file. The travel areas here are rough estimates, so nothing
// is sent anywhere.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { startServer, launch, openApp, loadSamples, download, settle } from './helpers.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser.close(); await server.close(); });

const HOSTILE = '<img src=x onerror="window.__pwned=1">Gate';

async function clickMap(page, fx, fy) {
  const b = await page.locator('#map').boundingBox();
  await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
}

async function saveDialog(page, text) {
  await page.waitForSelector('#dlg-anno[open]');
  await page.fill('#anno-text', text);
  await page.click('#anno-form button[type=submit]');
  await page.waitForSelector('#dlg-anno[open]', { state: 'detached' }).catch(() => {});
  await settle(page);
}

/** The sample data, a label, an arrow and an area, and walking areas (an estimate) from the map centre. */
async function withOverlays() {
  const page = await openApp(browser, server);
  await loadSamples(page);
  await page.click('#anno-box > summary');
  await page.click('#anno-add-label');
  await clickMap(page, 0.3, 0.3);
  await saveDialog(page, HOSTILE);
  await page.click('#anno-add-arrow');
  await clickMap(page, 0.6, 0.5);
  await clickMap(page, 0.7, 0.6);
  await saveDialog(page, 'Way in');
  await page.click('#anno-add-area');
  await clickMap(page, 0.2, 0.6);
  await clickMap(page, 0.4, 0.6);
  await clickMap(page, 0.3, 0.8);
  await page.click('#anno-finish');
  await saveDialog(page, '<b>Yard</b>');
  await page.click('#anno-box > summary');

  await page.click('#reach-box > summary');
  await page.check('input[name=rc-method][value=estimate]');
  await page.check('input[name=rc-mode][value=walk]');
  await page.fill('#rc-minutes', '5, 10');
  await page.click('#rc-centre');
  await page.locator('.rc-list').waitFor();
  await page.click('#reach-box > summary');
  await settle(page);
  return page;
}

test('the PDF and video drawing includes both, with the travel areas under the data', async () => {
  const page = await withOverlays();
  // Draw the overlays the way the exports do, onto a blank canvas, and look for each one's colour
  const found = await page.evaluate(async () => {
    const { drawOverlays, currentViewCamera, drawReachKey } = await import('./js/capture.js');
    const { map } = await import('./js/mapview.js');
    const { shownReach } = await import('./js/reach.js');
    const cam = currentViewCamera(map, 800, 500, 1);
    const c = document.createElement('canvas');
    c.width = 800; c.height = 500;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 800, 500);
    await drawOverlays(ctx, map, cam);
    const px = ctx.getImageData(0, 0, 800, 500).data;
    let anno = 0, reach = 0;
    for (let i = 0; i < px.length; i += 4) {
      const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
      if (r > 150 && g < 90 && b < 90) anno++;             // the annotations' red
      if (b > 150 && r < 120 && b - r > 60 && g < 200) reach++; // the travel areas' blues (lines and the start)
    }
    return { anno, reach, keyH: drawReachKey(ctx, shownReach(), 1) };
  });
  // Hover text on the map shows the words as text, never as HTML
  const tips = await page.evaluate(async () => {
    const { map } = await import('./js/mapview.js');
    const out = [];
    map.eachLayer((l) => { if (l.dmAnno && l.getTooltip?.()) out.push(l.getTooltip().getContent()); });
    return out;
  });
  assert.ok(tips.some((t) => t.includes('&lt;b&gt;Yard&lt;/b&gt;')), JSON.stringify(tips));
  assert.ok(!tips.some((t) => t.includes('<b>')));
  assert.ok(found.anno > 200, `annotations drawn (${found.anno} red pixels)`);
  assert.ok(found.reach > 200, `travel areas drawn (${found.reach} blue pixels)`);
  assert.ok(found.keyH > 50, 'the travel areas have a key');

  await page.click('#btn-export');
  const pdf = await download(page, () => page.click('#ex-go'));
  assert.equal(pdf.bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  await page.waitForSelector('#dlg-export[open]', { state: 'detached' }).catch(() => {});

  await page.click('#btn-export');
  await page.check('[name=exportkind][value=video]');
  await page.evaluate(() => document.getElementById('ex-length').add(new Option('3 seconds (test)', '3')));
  await page.selectOption('#ex-length', '3');
  const video = await download(page, () => page.click('#ex-go'));
  assert.ok(video.bytes.length > 20000, 'a video was made');
  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.deepEqual(page.errors, []);
});

test('the interactive map file shows both, each with a key and a switch, and runs nothing from the words', async () => {
  const app = await withOverlays();
  const appShapes = await app.locator('.leaflet-dmAnno-pane path').count();
  await app.click('#btn-export');
  await app.check('[name=exportkind][value=map]');
  await app.fill('#ex-title', 'With extras');
  const file = await download(app, () => app.click('#ex-go'));
  assert.deepEqual(app.errors, []);

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-GB' });
  let other = 0;
  await ctx.route(/^https?:/, (r) => {
    if (/server\.arcgisonline\.com/.test(r.request().url())) return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"/>' });
    other++;
    return r.abort();
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(pathToFileURL(file.path).href);
  await page.waitForFunction(() => window.dmViewer);
  await settle(page);

  // Travel areas: two areas and the start, with the key
  assert.equal(await page.locator('.leaflet-dmReach-pane path').count(), 3);
  const key = await page.locator('#v-reach').innerText();
  assert.doesNotMatch(await page.locator('.leaflet-control-attribution').innerText(), /Travel areas/, 'an estimate needs no OpenStreetMap credit');
  assert.match(key, /Travel time areas[\s\S]*Walking at [\d.]+ mph \(rough estimate\)[\s\S]*Within 5 min[\s\S]*Within 10 min/);
  // Annotations: the area and the arrow's shaft as shapes, as in the app; the words, dots and arrowhead as pictures
  assert.ok(appShapes >= 2);
  assert.equal(await page.locator('.leaflet-dmAnno-pane path').count(), appShapes);
  assert.ok(await page.locator('.leaflet-dmAnno-pane .dm-anno-head').count() === 1, 'the arrowhead');
  const words = await page.locator('.leaflet-dmAnno-pane .dm-anno-label').allTextContents();
  assert.ok(words.some((w) => w.includes(HOSTILE)), 'the label is shown as text');
  assert.ok(words.some((w) => w.includes('Way in')) && words.some((w) => w.includes('<b>Yard</b>')));
  assert.equal(await page.locator('.leaflet-dmAnno-pane img').count(), 0, 'nothing in the words became HTML');
  assert.match(await page.locator('#v-anno').innerText(), /Annotations[\s\S]*3 annotations/);

  // Each can be switched off and on
  await page.uncheck('#v-reach-show');
  assert.equal(await page.locator('.leaflet-dmReach-pane path').count(), 0);
  await page.check('#v-reach-show');
  assert.equal(await page.locator('.leaflet-dmReach-pane path').count(), 3);
  await page.uncheck('#v-anno-show');
  assert.equal(await page.locator('.leaflet-dmAnno-pane path').count(), 0);
  await page.check('#v-anno-show');
  await page.click('#v-reach-zoom');

  assert.equal(await page.evaluate(() => window.__pwned), undefined);
  assert.equal(other, 0, 'no outside requests');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('with neither, the map file has no extras section', async () => {
  const app = await openApp(browser, server);
  await loadSamples(app);
  await app.click('#btn-export');
  await app.check('[name=exportkind][value=map]');
  const file = await download(app, () => app.click('#ex-go'));
  const page = await (await browser.newContext()).newPage();
  await page.route(/^https?:/, (r) => r.abort());
  await page.goto(pathToFileURL(file.path).href);
  await page.waitForFunction(() => window.dmViewer);
  assert.ok(await page.locator('#v-extras').isHidden());
});

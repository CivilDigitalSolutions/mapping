// Annotations (preview): place a label, an arrow and a shaded area by clicking
// the map, edit them, and keep them with the project and in the PDF.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openApp, loadSamples, settle, waitForText, download, writeTemp } from './helpers.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser.close(); await server.close(); });

/** Open the app with sample data on the map and the Annotations box open. */
async function openWithAnnotations(browser_, server_, opts = {}) {
  const page = await openApp(browser_, server_, opts);
  await loadSamples(page);
  if (!(await page.locator('#anno-box').evaluate((d) => d.open))) await page.click('#anno-box > summary');
  return page;
}

/** Click the map at a fraction across and down its box. */
async function clickMap(page, fx, fy) {
  const b = await page.locator('#map').boundingBox();
  await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
}

/** Fill in the words-and-colour dialog and save. */
async function saveDialog(page, text) {
  await page.waitForSelector('#dlg-anno[open]');
  if (text !== null) await page.fill('#anno-text', text);
  await page.click('#anno-form button[type=submit]');
  await page.waitForSelector('#dlg-anno[open]', { state: 'detached' }).catch(() => {});
  await settle(page);
}

test('annotations are there for everyone, and can be switched off', async () => {
  const plain = await openApp(browser, server);
  assert.equal(await plain.locator('#anno-box').isVisible(), true, 'on by default');
  assert.equal(await plain.locator('#anno-box .badge-preview').count(), 0, 'no longer a preview');

  const off = await openApp(browser, server, { query: '?annotations=0' });
  assert.equal(await off.locator('#anno-box').isVisible(), false);
  // The choice is remembered for this browser, so the next visit needs no address
  const again = await off.context().newPage();
  await again.goto(server.url);
  await again.waitForFunction(() => document.querySelector('#storage-status')?.textContent.length > 0);
  assert.equal(await again.locator('#anno-box').isVisible(), false, 'remembered');
  // And it can be turned back on
  await again.goto(`${server.url}?annotations=1`);
  await again.waitForFunction(() => document.querySelector('#storage-status')?.textContent.length > 0);
  assert.equal(await again.locator('#anno-box').isVisible(), true);
  assert.deepEqual(plain.errors, []);
  assert.deepEqual(off.errors, []);
});

test('place a label by clicking the map; it needs words', async () => {
  const page = await openWithAnnotations(browser, server);
  await page.click('#anno-add-label');
  assert.equal(await page.getAttribute('#anno-add-label', 'aria-pressed'), 'true');
  assert.ok(await page.locator('#anno-hint').isVisible(), 'says what to do next');

  await clickMap(page, 0.5, 0.5);
  await page.waitForSelector('#dlg-anno[open]');
  // Placing is over as soon as the spot is chosen
  assert.equal(await page.getAttribute('#anno-add-label', 'aria-pressed'), 'false');

  // A label is nothing but its words, so an empty one is refused rather than saved
  await page.click('#anno-form button[type=submit]');
  assert.ok(await page.locator('#dlg-anno').evaluate((d) => d.open), 'the dialog stays open');
  assert.ok(await page.locator('#anno-text-err').isVisible());

  await saveDialog(page, 'Gate left open');
  assert.equal(await page.locator('.dm-anno-label').count(), 1, 'drawn on the map');
  await waitForText(page.locator('#anno-summary'), /^1 label$/);
  assert.match(await page.locator('.anno-item').innerText(), /label[\s\S]*Gate left open/i);
  // The words are on the map, as text rather than markup
  assert.match(await page.locator('.dm-anno-label svg').innerHTML(), /Gate left open/);
  assert.deepEqual(page.errors, []);
});

test('an arrow takes two clicks and gets a head; an area takes three and can be undone', async () => {
  const page = await openWithAnnotations(browser, server);

  await page.click('#anno-add-arrow');
  await clickMap(page, 0.3, 0.3);
  assert.equal(await page.locator('#dlg-anno').evaluate((d) => d.open), false, 'one click is not an arrow');
  await clickMap(page, 0.6, 0.6);
  await saveDialog(page, 'the van turned here');
  assert.equal(await page.locator('.dm-anno-head').count(), 1, 'the pointing end is drawn');
  assert.equal(await page.locator('path.dm-anno-shaft').count(), 1);
  assert.equal(await page.locator('.dm-anno-label').count(), 1, 'the words sit at the tail');

  await page.click('#anno-add-area');
  await clickMap(page, 0.2, 0.7);
  await clickMap(page, 0.4, 0.7);
  assert.equal(await page.locator('#anno-finish').isDisabled(), true, 'two corners is not an area');
  await clickMap(page, 0.4, 0.85);
  assert.equal(await page.locator('#anno-finish').isDisabled(), false);
  // Undo takes back the last corner
  await page.click('#anno-back');
  assert.equal(await page.locator('#anno-finish').isDisabled(), true);
  await clickMap(page, 0.3, 0.85);
  await page.click('#anno-finish');
  await saveDialog(page, '');
  assert.equal(await page.locator('path.dm-anno-area').count(), 1);
  await waitForText(page.locator('#anno-summary'), /1 arrow · 1 area/);
  assert.deepEqual(page.errors, []);
});

test('Escape and Cancel drop a half-built annotation', async () => {
  const page = await openWithAnnotations(browser, server);
  await page.click('#anno-add-area');
  await clickMap(page, 0.3, 0.3);
  await clickMap(page, 0.5, 0.3);
  await page.keyboard.press('Escape');
  assert.equal(await page.getAttribute('#anno-add-area', 'aria-pressed'), 'false');
  assert.equal(await page.locator('#anno-hint').isVisible(), false);
  assert.equal(await page.locator('path.dm-anno-area').count(), 0, 'nothing was kept');

  await page.click('#anno-add-arrow');
  await clickMap(page, 0.3, 0.3);
  await page.click('#anno-cancel');
  assert.equal(await page.getAttribute('#anno-add-arrow', 'aria-pressed'), 'false');
  await waitForText(page.locator('#anno-summary'), /None yet/);
  assert.deepEqual(page.errors, []);
});

test('placing an annotation does not disturb "Who was here?"', async () => {
  const page = await openWithAnnotations(browser, server);
  await page.click('#nearby-box > summary');
  await page.click('#nb-pick');
  assert.equal(await page.getAttribute('#nb-pick', 'aria-pressed'), 'true');
  // Annotations take over the map clicks, and put the other button back
  await page.click('#anno-add-label');
  await waitForText(page.locator('#nb-pick'), /Pick on the map/);
  assert.equal(await page.getAttribute('#nb-pick', 'aria-pressed'), 'false');
  assert.equal(await page.getAttribute('#anno-add-label', 'aria-pressed'), 'true');

  await clickMap(page, 0.5, 0.4);
  await saveDialog(page, 'Depot');
  // And "Who was here?" works again afterwards
  await page.click('#nb-pick');
  await clickMap(page, 0.5, 0.5);
  await page.waitForSelector('.nb-centre');
  assert.deepEqual(page.errors, []);
});

test('edit from the map, hide the layer, delete with Undo', async () => {
  const page = await openWithAnnotations(browser, server);
  await page.click('#anno-add-label');
  await clickMap(page, 0.5, 0.5);
  await saveDialog(page, 'First try');

  // Clicking the label on the map opens it for editing
  await page.click('.dm-anno-label');
  await page.waitForSelector('#dlg-anno[open]');
  assert.equal(await page.inputValue('#anno-text'), 'First try');
  await page.locator('#anno-colours input[type=radio]').nth(2).check();
  await saveDialog(page, 'Second try');
  await waitForText(page.locator('.anno-item'), /Second try/);
  assert.equal(await page.locator('.dm-anno-label').count(), 1, 'changed, not added to');

  // The whole layer can be hidden without losing anything
  await page.uncheck('#anno-show');
  await settle(page);
  assert.equal(await page.locator('.dm-anno-label').count(), 0);
  await waitForText(page.locator('#anno-summary'), /^1 label$/); // still listed
  await page.check('#anno-show');
  await settle(page);
  assert.equal(await page.locator('.dm-anno-label').count(), 1);

  // Delete, then Undo puts it back
  await page.click('.dm-anno-label');
  await page.waitForSelector('#dlg-anno[open]');
  await page.click('#anno-delete');
  await settle(page);
  assert.equal(await page.locator('.dm-anno-label').count(), 0);
  await page.click('#toast button');
  await settle(page);
  assert.equal(await page.locator('.dm-anno-label').count(), 1, 'back after Undo');
  assert.deepEqual(page.errors, []);
});

test('annotations survive a reload and travel in a project file', async () => {
  const page = await openWithAnnotations(browser, server);
  await page.click('#anno-add-label');
  await clickMap(page, 0.45, 0.45);
  await saveDialog(page, 'Kept across reloads');

  await page.reload();
  await page.waitForFunction(() => document.querySelector('#storage-status')?.textContent.length > 0);
  await settle(page);
  assert.equal(await page.locator('.dm-anno-label').count(), 1, 'read back from this browser');

  // Into a project file...
  const file = await download(page, () => page.click('#btn-save-project'));
  const saved = JSON.parse(file.bytes.toString('utf8'));
  assert.equal(saved.annotations.length, 1);
  assert.equal(saved.annotations[0].text, 'Kept across reloads');

  // ...and out again, into a browser that has never seen it
  const fresh = await openApp(browser, server);
  await fresh.setInputFiles('#project-input', writeTemp('anno-project.json', JSON.stringify(saved)));
  await fresh.waitForSelector('.dm-anno-label');
  if (!(await fresh.locator('#anno-box').evaluate((d) => d.open))) await fresh.click('#anno-box > summary');
  await waitForText(fresh.locator('#anno-summary'), /^1 label$/);
  assert.deepEqual(page.errors, []);
  assert.deepEqual(fresh.errors, []);
});

test('annotations are drawn on the PDF report', async () => {
  const page = await openWithAnnotations(browser, server);
  await page.click('#anno-add-arrow');
  await clickMap(page, 0.35, 0.35);
  await clickMap(page, 0.55, 0.55);
  await saveDialog(page, 'Point of entry');
  await page.click('#anno-add-area');
  await clickMap(page, 0.2, 0.6);
  await clickMap(page, 0.4, 0.6);
  await clickMap(page, 0.3, 0.8);
  await page.click('#anno-finish');
  await saveDialog(page, 'Compound');

  await page.click('#btn-export');
  await page.fill('#ex-title', 'With annotations');
  const pdf = await download(page, () => page.click('#ex-go'));
  assert.equal(pdf.bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  // The map is drawn as one image, so the words can't be read out of the file;
  // what matters is that the drawing ran without errors and produced a report.
  assert.ok(pdf.bytes.length > 40000, `the report looks too small (${pdf.bytes.length} bytes)`);
  assert.deepEqual(page.errors, []);
});

test('the Annotations box has no accessibility faults', async () => {
  const page = await openWithAnnotations(browser, server);
  await page.click('#anno-add-label');
  await clickMap(page, 0.5, 0.5);
  await saveDialog(page, 'Checked by axe');
  await page.addScriptTag({ url: '/node_modules/axe-core/axe.min.js' });
  const box = await page.evaluate(async () => (await window.axe.run('#anno-box', { resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.length}`));
  assert.deepEqual(box, []);
  // And the dialog people type into
  await page.click('.anno-item [data-anno-edit]');
  await page.waitForSelector('#dlg-anno[open]');
  const dlg = await page.evaluate(async () => (await window.axe.run('#dlg-anno', { resultTypes: ['violations'] })).violations.map((x) => `${x.id}: ${x.nodes.length}`));
  assert.deepEqual(dlg, []);
  assert.deepEqual(page.errors, []);
});

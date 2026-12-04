// Splitting points into a new dataset: from the table, and with the lasso on the map.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openApp, loadSamples, cardCount, cardMeta, settle } from './helpers.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser.close(); await server.close(); });

const names = (page) => page.locator('.ds-name').allInnerTexts();
const pointCount = async (page, i) => Number((await cardMeta(page, i)).match(/^(\d+) points?/)[1]);

test('split ticked table rows into a new dataset, named first; cancel and undo', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  const iconBefore = await page.locator('.ds-card').nth(0).locator('.ds-icon').innerHTML();
  await page.locator('.ds-card').nth(0).locator('[data-act=table]').click();
  await page.waitForSelector('#dlg-table[open]');
  assert.equal(await page.locator('#tbl-split').isDisabled(), true, 'nothing selected yet');
  // Tick points 6 to 10 of the 10
  for (let k = 5; k < 10; k++) await page.check(`#data-table [data-row="${k}"]`);
  assert.equal(await page.locator('#tbl-split').innerText(), 'Split 5 to new dataset');

  // It asks for a name first; Cancel changes nothing and goes back to the table
  await page.click('#tbl-split');
  await page.waitForSelector('#dlg-split[open]');
  assert.equal(await page.inputValue('#split-name'), 'Sample: Vehicle 1 (ISO date-times) (split)', 'a name is suggested');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'split-name');
  assert.match(await page.locator('#split-summary').innerText(), /Move 5 of the 10 points .* 5 will stay/);
  await page.locator('#dlg-split [data-close]').last().click();
  assert.equal(await page.locator('#dlg-table[open]').count(), 1, 'back in the table');
  assert.match(await page.locator('#tbl-status').innerText(), /5 selected/);
  assert.equal(await cardCount(page), 3);

  // Name it and split
  await page.click('#tbl-split');
  await page.fill('#split-name', 'Afternoon');
  await page.click('#split-go');
  await page.waitForFunction(() => document.querySelectorAll('.ds-card').length === 4);
  assert.equal(await page.locator('#dlg-table[open]').count(), 0, 'the table closes');
  assert.deepEqual((await names(page)).slice(0, 2), ['Sample: Vehicle 1 (ISO date-times)', 'Afternoon'], 'the new dataset sits just below the original');
  assert.equal(await pointCount(page, 0), 5);
  assert.equal(await pointCount(page, 1), 5);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'toast-action', 'focus goes to Undo');
  // Its own colour and marker shape
  assert.notEqual(await page.locator('.ds-card').nth(1).locator('.ds-icon').innerHTML(), iconBefore);

  // Undo: the new dataset goes and the same points are back in the original, in order
  const timesBefore = async (card) => {
    await page.locator('.ds-card').nth(card).locator('[data-act=table]').click();
    await page.waitForSelector('#dlg-table[open]');
    const t = await page.locator('#data-table tbody tr td:nth-child(5)').allInnerTexts();
    await page.keyboard.press('Escape');
    return t;
  };
  const original = await timesBefore(0);
  const moved = await timesBefore(1);
  await page.locator('.ds-card').nth(0).locator('[data-act=table]').click();
  await page.waitForSelector('#dlg-table[open]');
  await page.check('#data-table [data-row="0"]');
  await page.click('#tbl-split');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.ds-card').length === 5);
  assert.equal(await pointCount(page, 0), 4);
  await page.click('#toast-action');
  await page.waitForFunction(() => document.querySelectorAll('.ds-card').length === 4);
  assert.equal(await pointCount(page, 0), 5);
  assert.deepEqual(await timesBefore(0), original, 'the same 5 points are back');
  assert.deepEqual(await timesBefore(1), moved);

  // The split is saved: still there after a reload
  await settle(page);
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('.ds-card').length === 4);
  assert.equal((await names(page))[1], 'Afternoon');
  assert.deepEqual(page.errors, []);
});

test('undo puts every point back after the original route is split in the middle', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  await page.locator('.ds-card').nth(0).locator('[data-act=table]').click();
  await page.waitForSelector('#dlg-table[open]');
  const all = await page.locator('#data-table tbody tr td:nth-child(5)').allInnerTexts();
  for (const k of [2, 3, 4]) await page.check(`#data-table [data-row="${k}"]`);
  await page.click('#tbl-split');
  await page.click('#split-go');
  await page.waitForFunction(() => document.querySelectorAll('.ds-card').length === 4);
  assert.equal(await pointCount(page, 0), 7);
  await page.click('#toast-action');
  await page.waitForFunction(() => document.querySelectorAll('.ds-card').length === 3);
  await page.locator('.ds-card').nth(0).locator('[data-act=table]').click();
  await page.waitForSelector('#dlg-table[open]');
  assert.deepEqual(await page.locator('#data-table tbody tr td:nth-child(5)').allInnerTexts(), all);
  // and it stays undone after a reload
  await page.keyboard.press('Escape');
  await settle(page);
  await page.waitForTimeout(500);
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('.ds-card').length === 3);
  assert.equal(await pointCount(page, 0), 10);
  assert.deepEqual(page.errors, []);
});

test('every point selected: nothing is split', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  await page.locator('.ds-card').nth(2).locator('[data-act=table]').click();
  await page.waitForSelector('#dlg-table[open]');
  await page.click('#tbl-select-all');
  await page.click('#tbl-split');
  assert.match(await page.locator('#toast-msg').innerText(), /every point/);
  assert.equal(await cardCount(page), 3);
});

test('lasso round points on the map and split them off', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  // Only the vehicle on the map, zoomed to it
  for (const i of [1, 2]) await page.locator('.ds-card').nth(i).locator('.switch').click();
  await page.locator('.ds-card').nth(0).locator('[data-act=zoom]').click();
  await settle(page);

  await page.click('#btn-lasso');
  assert.equal(await page.getAttribute('#btn-lasso', 'aria-pressed'), 'true');
  assert.equal(await page.locator('#lasso-bar').isVisible(), true);

  // Draw round the right-hand (eastern) half of the map: the end of the route
  const box = await page.locator('#map').boundingBox();
  const x0 = box.x + box.width * 0.55, x1 = box.x + box.width - 5, y0 = box.y + 60, y1 = box.y + box.height - 5;
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  for (const [x, y] of [[x1, y0], [x1, y1], [x0, y1], [x0, y0 + 2]]) await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
  const text = await page.locator('#lasso-count').innerText();
  const m = text.match(/^(\d+) points? selected in Sample: Vehicle 1/);
  assert.ok(m, JSON.stringify(text));
  const picked = Number(m[1]);
  assert.ok(picked > 0 && picked < 10, `picked ${picked}`);
  assert.equal(await page.locator('#lasso-ds-field').isVisible(), false, 'one dataset: no need to choose');
  assert.equal(await page.locator('.leaflet-popup').count(), 0, 'drawing does not open a point');

  await page.click('#lasso-split');
  await page.waitForSelector('#dlg-split[open]');
  await page.fill('#split-name', 'East end');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelectorAll('.ds-card').length === 4);
  assert.equal((await names(page))[1], 'East end');
  assert.equal(await pointCount(page, 0), 10 - picked);
  assert.equal(await pointCount(page, 1), picked);
  assert.equal(await page.getAttribute('#btn-lasso', 'aria-pressed'), 'false', 'the lasso turns off');
  assert.equal(await page.locator('#lasso-bar').isVisible(), false);
  assert.deepEqual(page.errors, []);
});

test('lasso catching two datasets asks which to split; Escape stops it', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  await settle(page);
  await page.click('#btn-lasso');
  const box = await page.locator('#map').boundingBox();
  await page.mouse.move(box.x + 60, box.y + 60);
  await page.mouse.down();
  for (const [x, y] of [[box.x + box.width - 5, box.y + 60], [box.x + box.width - 5, box.y + box.height - 5], [box.x + 60, box.y + box.height - 5], [box.x + 60, box.y + 62]]) await page.mouse.move(x, y, { steps: 8 });
  await page.mouse.up();
  assert.match(await page.locator('#lasso-count').innerText(), /selected in 3 datasets/);
  assert.equal(await page.locator('#lasso-ds-field').isVisible(), true);
  assert.equal(await page.locator('#lasso-ds option').count(), 3);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#lasso-bar').isVisible(), false);
  assert.equal(await page.getAttribute('#btn-lasso', 'aria-pressed'), 'false');
  assert.equal(await cardCount(page), 3);
  // The map drags again
  assert.equal(await page.locator('#map.is-lassoing').count(), 0);
  assert.deepEqual(page.errors, []);
});

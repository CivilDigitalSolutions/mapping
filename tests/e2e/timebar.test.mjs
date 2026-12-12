// The time window and its bar on the right of the map: turning it on, scrolling,
// dragging, keys, + and −, working with the filter, replay and exports.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openApp, loadSamples, cardMeta, download, waitForText, settle } from './helpers.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser.close(); await server.close(); });

// The samples: Vehicle 1 has 10 points 08:00–09:04, the survey crew 8 points 09:10–14:30
// (both 14 Mar 2024, London time) and the third dataset 4 points with no times.
const summary = (page) => page.locator('#filter-summary');
const text = (page, sel) => page.locator(sel).innerText();

async function turnOn(page) {
  await page.click('#btn-timebar');
  await page.locator('#timebar').waitFor({ state: 'visible' });
  await settle(page);
}

test('off until turned on; then one hour from the start, with the times down the bar', async () => {
  const page = await openApp(browser, server);
  assert.ok(await page.locator('#btn-timebar').isDisabled(), 'nothing to show without data');
  await loadSamples(page);
  assert.ok(await page.locator('#timebar').isHidden());
  assert.match(await cardMeta(page, 0), /^10 points/);

  await turnOn(page);
  assert.equal(await page.locator('#btn-timebar').getAttribute('aria-pressed'), 'true');
  assert.equal(await text(page, '#tb-span'), '1 hr');
  assert.equal(await text(page, '#tb-from'), '14 Mar, 08:00');
  assert.equal(await text(page, '#tb-to'), '14 Mar, 09:00');
  await waitForText(summary(page), /^13 of 22 points: time window 14 Mar, 08:00 to 14 Mar, 09:00$/);
  assert.match(await cardMeta(page, 0), /^9 of 10 points shown/);
  assert.match(await cardMeta(page, 1), /^0 of 8 points shown/);
  assert.match(await cardMeta(page, 2), /^4 points/, 'points without a time stay on the map');
  const ticks = await page.locator('.tb-tick').allInnerTexts();
  assert.equal(ticks[0], '08:00');
  assert.equal(ticks.at(-1), '14:30', 'the bar spans the data and no more');
  assert.equal(await page.locator('#filter-box.is-on').count(), 0, 'the filter itself is still off');

  // Kept between visits
  await page.waitForTimeout(400);
  await page.reload();
  await page.waitForFunction(() => document.querySelectorAll('.ds-card').length === 3);
  await page.locator('#timebar').waitFor({ state: 'visible' });
  await waitForText(summary(page), /^13 of 22 points/);
  assert.deepEqual(page.errors, []);
});

test('the mouse wheel over the bar moves the window, and the map doesn\'t zoom', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  await turnOn(page);
  const zoom = await page.evaluate(() => document.querySelector('.leaflet-proxy')?.style.transform);
  const box = await page.locator('#tb-track').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, 100); // four notches: a whole window later
  await waitForText(page.locator('#tb-from'), /^14 Mar, 09:00$/);
  assert.equal(await text(page, '#tb-to'), '14 Mar, 10:00');
  await waitForText(summary(page), /^7 of 22 points: time window 14 Mar, 09:00 to 14 Mar, 10:00$/);
  assert.match(await cardMeta(page, 0), /^1 of 10 points shown/, '09:04');
  assert.match(await cardMeta(page, 1), /^2 of 8 points shown/, '09:10 and 09:32');

  // It stops at the last time
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, 300);
  await waitForText(page.locator('#tb-to'), /^14 Mar, 14:30$/);
  assert.equal(await text(page, '#tb-from'), '14 Mar, 13:30');
  // and at the first
  for (let i = 0; i < 40; i++) await page.mouse.wheel(0, -300);
  await waitForText(page.locator('#tb-from'), /^14 Mar, 08:00$/);
  await settle(page);
  assert.equal(await page.evaluate(() => document.querySelector('.leaflet-proxy')?.style.transform), zoom, 'the map kept its zoom');
  assert.deepEqual(page.errors, []);
});

test('+ and − change the size around the middle, up to the whole span', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  await turnOn(page);
  await page.click('#tb-minus');
  assert.equal(await text(page, '#tb-span'), '30 min');
  assert.equal(await text(page, '#tb-from'), '14 Mar, 08:15');
  assert.equal(await text(page, '#tb-to'), '14 Mar, 08:45');
  await page.click('#tb-minus');
  await page.click('#tb-minus');
  assert.equal(await text(page, '#tb-span'), '5 min');
  assert.ok(await page.locator('#tb-minus').isDisabled(), '5 minutes is the smallest');

  for (let i = 0; i < 5; i++) await page.click('#tb-plus');
  assert.equal(await text(page, '#tb-span'), '6 hr');
  await page.click('#tb-plus');
  assert.equal(await text(page, '#tb-span'), 'Whole span', 'the data covers 6½ hours, so a day would be everything');
  assert.ok(await page.locator('#tb-plus').isDisabled());
  await waitForText(summary(page), /^Showing everything$/);
  assert.match(await cardMeta(page, 1), /^8 points/);
  assert.deepEqual(page.errors, []);
});

test('drag the band, click the bar to jump, and the keys', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  await turnOn(page);
  const track = await page.locator('#tb-track').boundingBox();
  // Click near the bottom: the window is centred there, as far as the data allows
  await page.mouse.click(track.x + track.width / 2, track.y + track.height - 2);
  await waitForText(page.locator('#tb-to'), /^14 Mar, 14:30$/);
  // Drag the band up by half the bar: about 3¼ hours earlier
  const band = await page.locator('#tb-window').boundingBox();
  await page.mouse.move(band.x + band.width / 2, band.y + band.height / 2);
  await page.mouse.down();
  await page.mouse.move(band.x + band.width / 2, band.y + band.height / 2 - track.height / 2, { steps: 5 });
  await page.mouse.up();
  await waitForText(page.locator('#tb-from'), /^14 Mar, 10:1\d$/);

  // Keys, with the band focused (turning on focuses it)
  assert.equal(await page.evaluate(() => document.activeElement.id), 'tb-window');
  await page.keyboard.press('Home');
  await waitForText(page.locator('#tb-from'), /^14 Mar, 08:00$/);
  await page.keyboard.press('PageDown');
  await waitForText(page.locator('#tb-from'), /^14 Mar, 09:00$/);
  await page.keyboard.press('ArrowUp');
  await waitForText(page.locator('#tb-from'), /^14 Mar, 08:45$/);
  await page.keyboard.press('-');
  assert.equal(await text(page, '#tb-span'), '30 min');
  await page.keyboard.press('End');
  await waitForText(page.locator('#tb-to'), /^14 Mar, 14:30$/);
  assert.match(await page.locator('#tb-window').getAttribute('aria-valuetext'), /^30 minutes: 14 Mar, 14:00 to 14 Mar, 14:30$/);
  await page.keyboard.press('Escape');
  assert.ok(await page.locator('#timebar').isHidden(), 'Escape turns it off');
  await waitForText(summary(page), /^Showing everything$/);
  assert.equal(await page.evaluate(() => document.activeElement.id), 'btn-timebar');
  assert.deepEqual(page.errors, []);
});

test('works on top of the filter, and spans only what the filter and visible datasets show', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  await page.click('#filter-box > summary');
  await page.fill('#flt-from', '2024-03-14T08:30');
  await waitForText(summary(page), /^13 of 22 points/);
  await turnOn(page);
  assert.equal(await text(page, '#tb-from'), '14 Mar, 08:34', 'the bar starts at the first time the filter shows');
  await waitForText(summary(page), /^7 of 22 points: from 14 Mar, 08:30 · time window 14 Mar, 08:34 to 14 Mar, 09:34$/);
  assert.match(await cardMeta(page, 0), /^5 of 10 points shown/);

  // Hide Vehicle 1: the bar now starts with the survey crew
  await page.locator('.ds-card').first().locator('[data-act=toggle]').uncheck({ force: true });
  await waitForText(page.locator('#tb-from'), /^14 Mar, 09:10$/);
  assert.equal((await page.locator('.tb-tick').allInnerTexts())[0], '09:30');
  assert.deepEqual(page.errors, []);
});

test('set aside during replay, and back afterwards', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  await turnOn(page);
  await page.click('#btn-replay');
  assert.ok(await page.locator('#timebar').isHidden());
  assert.ok(await page.locator('#btn-timebar').isDisabled());
  assert.equal(await page.locator('#rp-end').innerText(), '14 Mar 2024, 14:30:00 GMT', 'the replay plays everything');
  await page.click('#rp-close');
  await page.locator('#timebar').waitFor({ state: 'visible' });
  await waitForText(summary(page), /^13 of 22 points/);
  assert.deepEqual(page.errors, []);
});

test('tables and exports follow the window, and say so', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  await turnOn(page);
  const card = page.locator('.ds-card').first();
  await card.locator('[data-act=table]').click();
  assert.equal(await page.locator('#data-table tbody tr').count(), 9);
  await page.keyboard.press('Escape');
  await card.locator('summary').click();
  const csv = await download(page, () => card.locator('[data-act=export-csv]').click());
  assert.equal(csv.bytes.toString('utf8').trim().split(/\r?\n/).length, 10, 'header + 9 rows');

  await page.click('#btn-export');
  const pdf = await download(page, () => page.click('#ex-go'));
  assert.match(pdf.bytes.toString('latin1'), /Filtered to: time window 14 Mar, 08:00 to 14 Mar, 09:00/);
  assert.deepEqual(page.errors, []);
});

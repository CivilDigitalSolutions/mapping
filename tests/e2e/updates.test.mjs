// When a new version of the app is published, an open page picks it up: it reloads
// by itself, or offers a Reload button if the person is part-way through something.
// The server here changes sw.js on demand, which is what a new deploy looks like to the browser.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { launch, openApp, ROOT } from './helpers.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.mjs': 'text/javascript' };

let server, url, browser, release = 1;
before(async () => {
  server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    let file = path.join(ROOT, decodeURIComponent(u.pathname));
    if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
    if (file.endsWith(path.sep)) file = path.join(file, 'index.html');
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404).end(); return; }
      // A different cache name each "release", so the service worker counts as a new version
      if (u.pathname === '/sw.js') data = Buffer.from(data.toString().replace(/const VERSION = '[^']*';/, `const VERSION = 'test-${release}';`));
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }).end(data);
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}/`;
  browser = await launch();
});
after(async () => { await browser.close(); await new Promise((r) => server.close(r)); });

/** Open the app with the service worker running and in control of the page. */
async function openControlled() {
  const page = await openApp(browser, { url }, { serviceWorkers: 'allow' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The first visit isn't controlled; reload once so the worker is in charge, as on any later visit
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.waitForSelector('#btn-lasso');
  await page.evaluate(() => { window.__sameLoad = true; });
  return page;
}

/** Publish a new release and ask the browser to look for it. */
async function publishNewRelease(page) {
  release++;
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r.update()));
}

test('a new version reloads an idle page by itself', async () => {
  release = 1;
  const page = await openControlled();
  await publishNewRelease(page);
  await page.waitForFunction(() => !window.__sameLoad, null, { timeout: 15000 });
  await page.waitForSelector('#btn-lasso');
  assert.equal(await page.locator('#toast').isVisible(), false, 'no message: it just reloaded');
  // And the page works after the reload
  await page.click('#btn-add');
  await page.waitForSelector('#dlg-import[open]');
  assert.deepEqual(page.errors, []);
});

test('with a window open it waits, then offers a Reload button', async () => {
  release = 1;
  const page = await openControlled();
  await page.click('#btn-add');
  await page.waitForSelector('#dlg-import[open]');
  await publishNewRelease(page);
  await page.waitForTimeout(3000); // long enough for the new version to take over
  assert.equal(await page.evaluate(() => window.__sameLoad), true, 'the page was left alone');
  assert.equal(await page.locator('#dlg-import[open]').count(), 1, 'the window is still open');
  assert.equal(await page.locator('#toast').isVisible(), false, 'no button yet: the window would block it');
  await page.keyboard.press('Escape'); // finished with the window
  await page.waitForSelector('#toast:not([hidden])', { timeout: 15000 });
  assert.match(await page.locator('#toast-msg').innerText(), /new version/i);
  assert.equal(await page.evaluate(() => window.__sameLoad), true, 'still not reloaded');
  await page.click('#toast-action');
  await page.waitForFunction(() => !window.__sameLoad, null, { timeout: 15000 });
  assert.deepEqual(page.errors, []);
});

test('the very first visit does not reload', async () => {
  release = 1;
  const page = await openApp(browser, { url }, { serviceWorkers: 'allow' });
  await page.evaluate(() => { window.__sameLoad = true; });
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.waitForTimeout(1500);
  assert.equal(await page.evaluate(() => window.__sameLoad), true, 'no reload while the first worker settles in');
  assert.deepEqual(page.errors, []);
});

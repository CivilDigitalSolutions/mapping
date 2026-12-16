// The "i" explanations: short labels on screen, the longer story one click away.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launch, openApp, loadSamples } from './helpers.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser.close(); await server.close(); });

async function violations(page) {
  if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ url: '/node_modules/axe-core/axe.min.js' });
  return page.evaluate(async () => (await window.axe.run(document, { resultTypes: ['violations'] }))
    .violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')})`));
}

const isOpen = (page, id) => page.locator(`#${id}`).evaluate((e) => e.matches(':popover-open'));

test('every "i" button has an explanation with a heading, and nothing is nested where HTML would break it', async () => {
  const page = await openApp(browser, server);
  const facts = await page.evaluate(() => [...document.querySelectorAll('.info-btn')].map((b) => {
    const pop = document.getElementById(b.getAttribute('popovertarget'));
    return {
      id: pop?.id,
      label: b.getAttribute('aria-label'),
      parent: pop?.parentElement.tagName,
      heading: pop?.querySelector('.info-head h3')?.textContent,
      role: pop?.getAttribute('role'),
      words: pop?.textContent.length,
    };
  }));
  assert.ok(facts.length >= 10, `${facts.length} explanations`);
  for (const f of facts) {
    assert.ok(f.id, `${f.label} opens something`);
    assert.match(f.label, /^About /);
    assert.ok(!/^(P|SPAN|H3|LABEL|LEGEND|BUTTON)$/.test(f.parent), `${f.id} is not inside a ${f.parent}`);
    assert.ok(f.heading, `${f.id} has a heading`);
    assert.equal(f.role, 'dialog');
    assert.ok(f.words > 60, `${f.id} explains something`);
  }
});

test('the side panel boxes explain themselves without opening or closing the box', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  await page.click('#reach-box > summary');
  assert.ok(await page.locator('#reach-box .box-info').isVisible());
  await page.click('#reach-box .box-info');
  assert.equal(await isOpen(page, 'info-reach'), true);
  assert.match(await page.locator('#info-reach').innerText(), /Rough estimate[\s\S]*sends nothing/);
  assert.equal(await page.locator('#reach-box').evaluate((d) => d.open), true, 'the box stays open');
  assert.deepEqual(await violations(page), [], 'with an explanation open');
  await page.keyboard.press('Escape');
  assert.equal(await isOpen(page, 'info-reach'), false, 'Escape closes it');

  await page.click('#anno-box > summary');
  await page.click('#anno-box .box-info');
  assert.equal(await isOpen(page, 'info-anno'), true);
  await page.click('#info-anno .info-close');
  assert.equal(await isOpen(page, 'info-anno'), false, 'the close button closes it');
  // A closed box hides its "i" with everything else
  await page.click('#anno-box > summary');
  assert.equal(await page.locator('#anno-box .box-info').isVisible(), false);
});

test('inside a dialog the explanation opens over it, and closing it leaves the dialog open', async () => {
  const page = await openApp(browser, server);
  await loadSamples(page);
  await page.click('#btn-export');
  await page.locator('#dlg-export').waitFor({ state: 'visible' });
  await page.click('[popovertarget="info-brand"]');
  assert.equal(await isOpen(page, 'info-brand'), true);
  assert.match(await page.locator('#info-brand').innerText(), /transparent background/);
  await page.click('#info-brand .info-close');
  assert.equal(await isOpen(page, 'info-brand'), false);
  assert.equal(await page.locator('#dlg-export').evaluate((d) => d.open), true, 'the Export dialog is still open');
});

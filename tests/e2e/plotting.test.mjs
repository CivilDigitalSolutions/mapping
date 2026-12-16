// Points are drawn where they really are: the map, its background tiles, the
// PDF and video renderer and the interactive map file are all checked against
// the Web Mercator formula worked out here, at places all over the world.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { startServer, launch, openApp, pasteData, finishImport, download } from './helpers.mjs';

let server, browser;
before(async () => { server = await startServer(); browser = await launch(); });
after(async () => { await browser.close(); await server.close(); });

test('markers, tiles, exports and map files put each point in the right place', async () => {
  const page = await openApp(browser, server, { deviceScaleFactor: 1 });
  const PTS = [['London Eye', 51.503324, -0.119543], ['Sydney Opera House', -33.856784, 151.215297], ['Tromso', 69.649208, 18.955324], ['Fiji east', -17.0, 179.995], ['Fiji west', -17.0, -179.995], ['Quito', -0.180653, -78.467834], ['Ushuaia', -54.801912, -68.302951]];
await pasteData(page, 'name,lat,lon\n' + PTS.map((p) => p.join(',')).join('\n'));
await finishImport(page, 1);
const res = await page.evaluate(async (PTS) => {
  const { map } = await import('./js/mapview.js');
  const { currentViewCamera, drawOverlays, tilesFor, tileSource } = await import('./js/capture.js');
  const merc = (lat, lon, z) => { const s = 256 * 2 ** z, r = lat * Math.PI / 180; return { x: s * (lon + 180) / 360, y: s * (1 - Math.log(Math.tan(Math.PI / 4 + r / 2)) / Math.PI) / 2 }; };
  const out = [];
  const box = map.getContainer().getBoundingClientRect();
  const canvas = document.querySelector('.dm-point-canvas');
  const wait = () => new Promise((r) => setTimeout(r, 400));
  map.setView([0, 0], 3, { animate: false }); await new Promise((r) => setTimeout(r, 1500));
  for (const [name, lat, lon] of PTS) {
    const z = 15;
    // Centre the view a little away from the point, so it isn't trivially in the middle
    map.setView([lat + 0.002, lon - 0.003], z, { animate: false });
    await wait();
    const c = map.getCenter();
    const gp = merc(lat, lon, z), gc = merc(c.lat, c.lng, z);
    let dx = gp.x - gc.x; if (dx > 128 * 2 ** z) dx -= 256 * 2 ** z; if (dx < -128 * 2 ** z) dx += 256 * 2 ** z;
    const want = { x: box.width / 2 + dx, y: box.height / 2 + (gp.y - gc.y) };
    const leaflet = map.latLngToContainerPoint([lat, lon]);
    // The marker colour on the point canvas, at the expected spot
    const cb = canvas.getBoundingClientRect();
    const k = canvas.width / cb.width;
    const px = canvas.getContext('2d').getImageData(Math.round((box.left + want.x - cb.left) * k), Math.round((box.top + want.y - cb.top) * k), 1, 1).data;
    // The map tile under the spot: its z/x/y and where in it the spot falls
    const tile = [...document.querySelectorAll('.leaflet-tile-loaded')].find((t) => { const r = t.getBoundingClientRect(); return box.left + want.x >= r.left && box.left + want.x < r.right && box.top + want.y >= r.top && box.top + want.y < r.bottom; });
    const m = tile?.src.match(/(\d+)\/(\d+)\/(\d+)\.png/);
    const tr = tile?.getBoundingClientRect();
    const tileOk = m && +m[1] === z && +m[2] === Math.floor((((gp.x % (256 * 2 ** z)) + 256 * 2 ** z) % (256 * 2 ** z)) / 256) && +m[3] === Math.floor(gp.y / 256);
    const inTile = tr && { x: box.left + want.x - tr.left - (gp.x % 256), y: box.top + want.y - tr.top - (gp.y % 256) };
    // The export renderer (PDF and video) at the same view
    const cam = currentViewCamera(map, box.width, box.height, 1);
    const cp = cam.toPoint([lat, lon]);
    const ec = document.createElement('canvas'); ec.width = box.width; ec.height = box.height;
    const ectx = ec.getContext('2d'); ectx.fillStyle = '#fff'; ectx.fillRect(0, 0, ec.width, ec.height);
    await drawOverlays(ectx, map, cam);
    const epx = ectx.getImageData(Math.round(want.x), Math.round(want.y), 1, 1).data;
    const et = tilesFor(cam, tileSource(map)).find((t) => want.x >= t.sx && want.x < t.sx + t.size && want.y >= t.sy && want.y < t.sy + t.size);
    const em = et?.url.match(/(\d+)\/(\d+)\/(\d+)\.png/);
    out.push({ name, leafletErr: Math.hypot(leaflet.x - want.x, leaflet.y - want.y).toFixed(3), markerPixel: [...px].slice(0, 3).join(','), tileOk, inTileErr: inTile ? Math.hypot(inTile.x, inTile.y).toFixed(3) : 'none', exportErr: Math.hypot(cp.x - want.x, cp.y - want.y).toFixed(3), exportPixel: [...epx].slice(0, 3).join(','), exportTile: em ? em.slice(1).join('/') === m?.slice(1).join('/') : false });
  }
  return out;
}, PTS);
  for (const r of res) {
    // Leaflet places the map on whole pixels, so allow one pixel (about 3 m at this zoom in London)
    assert.ok(Number(r.leafletErr) <= 1, `${r.name}: the map is ${r.leafletErr} px out`);
    assert.equal(r.markerPixel, '0,114,178', `${r.name}: the marker is drawn on the spot`);
    assert.ok(r.tileOk, `${r.name}: the right map tile is under it`);
    assert.ok(Number(r.inTileErr) <= 1, `${r.name}: the tile is placed within a pixel`);
    assert.ok(Number(r.exportErr) <= 0.01, `${r.name}: PDF and video put it in exactly the right place`);
    assert.equal(r.exportPixel, '0,114,178', `${r.name}: PDF and video draw the marker on the spot`);
    assert.ok(r.exportTile, `${r.name}: PDF and video use the same tile`);
  }
  // Interactive map file: each marker icon's anchor point vs the formula
await page.click('#btn-export'); await page.check('[name=exportkind][value=map]');
const f = await download(page, () => page.click('#ex-go'));
const v = await (await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })).newPage();
await v.route(/^https?:/, (r) => r.abort());
await v.goto(pathToFileURL(f.path).href); await v.waitForFunction(() => window.dmViewer);
const vr = await v.evaluate(async (PTS) => {
  const { map, data } = window.dmViewer;
  const merc = (lat, lon, z) => { const s = 256 * 2 ** z, r = lat * Math.PI / 180; return { x: s * (lon + 180) / 360, y: s * (1 - Math.log(Math.tan(Math.PI / 4 + r / 2)) / Math.PI) / 2 }; };
  const box = map.getContainer().getBoundingClientRect();
  const ds = data.datasets[0];
  const out = [];
  for (const [name, lat, lon] of PTS) {
    map.setView([lat + 0.002, lon - 0.003], 15, { animate: false });
    await new Promise((r) => setTimeout(r, 200));
    const c = map.getCenter(); const z = 15;
    const gp = merc(lat, lon, z), gc = merc(c.lat, c.lng, z);
    let dx = gp.x - gc.x; if (dx > 128 * 2 ** z) dx -= 256 * 2 ** z; if (dx < -128 * 2 ** z) dx += 256 * 2 ** z;
    const want = { x: box.left + box.width / 2 + dx, y: box.top + box.height / 2 + (gp.y - gc.y) };
    // The icon whose title names this point; its anchor is at (left + anchor x, top + anchor y)
    const icon = [...document.querySelectorAll('.leaflet-marker-icon.v-marker')].find((el) => el.title.includes(name));
    const r = icon.getBoundingClientRect();
    const at = { x: r.left + ds.anchor[0], y: r.top + ds.anchor[1] };
    out.push({ name, viewerErr: Math.hypot(at.x - want.x, at.y - want.y).toFixed(3) });
  }
  return out;
}, PTS);
  for (const r of vr) assert.ok(Number(r.viewerErr) <= 1, `${r.name}: the map file is ${r.viewerErr} px out`);
  assert.deepEqual(page.errors, []);
});

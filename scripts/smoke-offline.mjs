#!/usr/bin/env node
// Real first install. Stop a loopback server before reloading so even a browser
// that bypasses service workers in simulated offline mode has to use its cache.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const playwright = await import(process.env.NANOODLE_PLAYWRIGHT
  ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : 'playwright');
const engine = process.env.NANOODLE_TEST_BROWSER || 'chromium';
assert(['chromium', 'firefox', 'webkit'].includes(engine));
const root = new URL('../', import.meta.url);
const json = async path => JSON.parse(await readFile(new URL(path, root)));
const notes = (await json('articles.json')).length;
const changes = (await json('updates.json')).length;
const song = await json('scripts/fixtures/mcp/sing.json');
const field = await json('examples/field-notes/clay-kitten.json');
const beetle = await json('examples/field-notes/quad-beetle.json');
const library = await json('examples/library/humanize-comment.json');
const types = { '.html':'text/html', '.css':'text/css', '.js':'text/javascript', '.mjs':'text/javascript',
  '.json':'application/json', '.webmanifest':'application/manifest+json', '.woff2':'font/woff2',
  '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.ico':'image/x-icon', '.wasm':'application/wasm' };

// file: is different from a cached site. In WebKit the worker could not open a Blob stream in
// the downloaded page. Draw a small swatch with the exported worker and block every HTTP request.
async function downloadedQr(origin) {
  const dir = await mkdtemp(resolve(tmpdir(), 'nanoodle-qr-'));
  const context = await browser.newContext({ locale:'en-US' });
  try {
    const recipe = { v:3, a:172, b:-1, pattern:.5, surface:.5, wear:1, seed:1, size:256 };
    const graph = { v:1, nodes:[
      { id:'sheet', type:'upload', x:40, y:80, fields:{ texture:{ ...recipe, a:535 } } },
      { id:'q', type:'qr', x:380, y:80, fields:{ text:'nanoodle.com', codeTexture:recipe } }
    ], links:[{ from:{ node:'sheet', port:'image' }, to:{ node:'q', port:'image' } }] };
    const page = await context.newPage(), weights = [], outside = [];
    let disconnected = false;
    await context.addInitScript(() => { delete Navigator.prototype.serviceWorker; });
    await context.route(/^https?:/, route => {
      const u = new URL(route.request().url());
      if (disconnected) { outside.push(u.origin + u.pathname); return route.abort(); }
      if (u.origin !== origin || route.request().method() !== 'GET') return route.abort();
      if (u.pathname.includes('/texture-net')) weights.push(u.pathname);
      return route.continue();
    });
    await page.goto(origin + '/play#g=' + gzipSync(JSON.stringify(graph)).toString('base64url'));
    const app = page.frameLocator('#appframe');
    await app.locator('.file-prev img').waitFor();
    assert.deepEqual(weights, ['/vendor/texture/texture-net-2.json'], 'the Image input draws the sheet');
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#export').click()]);
    const file = resolve(dir, 'qr.html');
    await download.saveAs(file);
    assert.deepEqual(weights, ['/vendor/texture/texture-net-2.json'], 'the QR export reuses the same weights');
    await page.close();
    disconnected = true;
    const copy = await context.newPage();
    await copy.goto(pathToFileURL(file).href);
    const width = await copy.evaluate(async () => {
      const texture = await window.NoodleQr.texture();
      return (await texture.render({ net:2, particle:172, size:32 })).width;
    });
    assert.equal(width, 32);
    assert.deepEqual(outside, []);
    console.log(engine, 'downloaded QR app draws offline with only network 2');
  } finally {
    await context.close();
    await rm(dir, { recursive:true, force:true });
  }
}

async function test({ graph, width, hash, id, stalled = false, altered = false, installDelay = 0, texture = false, early = false, language, upgrade = false }) {
  let tag = '1111111';
  const requests = new Map();
  const pathForHash = hash.startsWith('#field=') ? '/examples/field-notes/' + hash.slice(7) + '.json'
    : hash.startsWith('#library=') ? '/examples/library/humanize-comment.json' : null;
  // Hold the very first installation until the named download is checked.
  // This keeps the race reproducible even on a very fast server.
  const install = Promise.withResolvers();
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (req.method !== 'GET' || !/^\/(?:[\w.-]+|apps\/|guide\/guide\.css|(?:brand|vendor|i18n|apps)\/[\w./-]+|examples\/(?:field-notes\/(?:clay-kitten|quad-beetle)|library\/humanize-comment)\.json)?$/.test(path)
      || path.includes('..')) return res.writeHead(404).end();
    requests.set(path, (requests.get(path) || 0) + 1);
    if ((stalled || early || pathForHash) && path === '/sw.js') await install.promise;
    const file = ({ '/':'index.html', '/apps/':'apps/index.html', '/play':'play.html', '/legal':'legal.html' })[path] || path.slice(1);
    try {
      const data = altered && path === pathForHash ? JSON.stringify({ ...graph, links:[] })
        : await readFile(new URL(file, root));
      if (upgrade) res.setHeader('X-Deploy', tag);
      res.writeHead(200, {
        'Content-Type': types[extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': "connect-src 'self' data: blob:; img-src 'self' data: blob:; media-src 'self' data: blob:; font-src 'self' data:",
      });
      res.end(upgrade && path === '/sw.js'
        ? data.toString().replace(/const CACHE = "[^"]*";/, 'const CACHE = "nanoodle-' + tag + '";') : data);
    } catch { res.writeHead(404).end(); }
  });
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  const origin = 'http://localhost:' + server.address().port;
  const context = await browser.newContext({ viewport:{ width, height:860 }, reducedMotion:'reduce', hasTouch:width < 600, locale:language || 'en-US' });
  const page = await context.newPage();
  const errors = [];
  // WebKit also logs a request the worker could not answer, and Playwright hands that line over as a page error although
  // the editor handled it. Only the offline language switch below makes one. An unhandled error is marked as such.
  let refused = false;
  page.on('pageerror', e => {
    if (refused && e.message === 'Response served by service worker is an error' && !/Unhandled/.test(e.name + e.stack)) return;
    errors.push(e.message);
  });
  await context.route(url => url.origin !== origin, route => route.abort());
  const ready = () => page.waitForFunction(n => appWorkspaceReady && !wsRestorePending &&
    document.querySelectorAll('#wires .wire').length === n, graph.links.length);
  // Each response has an independent cache write, including imports of
  // deoverlap.mjs. A cached parent module alone cannot restore the editor.
  const required = [
    '/articles.json', '/updates.json', '/vendor/njs-engine.js',
    '/vendor/next-action/deoverlap.mjs', '/vendor/next-action/auto-tidy.mjs',
    '/vendor/next-action/collision-nudge.mjs', '/vendor/next-action/branch.mjs', '/vendor/next-action/branch-data.mjs',
    '/brand/nanoodle-v1.2.0/identity.css', '/icon-maskable.png',
    '/brand/pages.css', '/brand/nanoodle-v1.2.0/connector.svg', '/guide/guide.css',
  ];
  if (upgrade) required.push('/', '/play', '/vendor/next-action/schema.json',
    ...['anti-slop', 'frequency-tables', 'model-suggest', 'port-suggest', 'recipes']
      .map(name => '/vendor/next-action/corpus/' + name + '.json'));
  if (pathForHash && !altered) required.push(pathForHash);
  const words = '/i18n/' + language + '.js';
  if (language) required.push(words);
  const translated = () => page.evaluate(() => [document.documentElement.lang, LANG === 'en' || t('Examples') !== 'Examples', $('langbtn').title]);
  const diagnose = async error => {
    const state = await page.evaluate(async files => {
      const missing = [];
      for (const path of files) if (!await caches.match(path)) missing.push(path);
      return { missing, layout:typeof planDeoverlap, engine:!!window.NanoodleEngine,
        articles:articlesCache?.length, updates:updatesCache?.length,
        controlled:!!navigator.serviceWorker.controller };
    }, required);
    throw new Error('Offline readiness ' + JSON.stringify({ ...state, errors }), { cause:error });
  };
  const helpers = () => page.waitForFunction(([notes, changes]) =>
    typeof planDeoverlap === 'function' && window.NanoodleEngine &&
    articlesCache?.length === notes && updatesCache?.length === changes,
    [notes, changes], {timeout:15000, polling:100}).catch(diagnose);
  const layout = () => page.evaluate(() => graph.nodes.map(n => [n.id, n.x, n.y, n.fields.model]));
  // The texture maker downloads about 900 kB, and only for someone who opens it.
  const textures = ['/vendor/texture/texture.mjs', '/vendor/texture/texture-net-2.json', '/vendor/texture/shelf-2.webp'];
  const openStudio = () => page.evaluate(() => { const n = addNode('upload', 0, 0); n.el.querySelector('[data-up=tex]').click(); });
  const drawTexture = async (open = true) => {
    if (open) await openStudio();
    await page.locator('#texstudio [data-tx=use]:enabled').waitFor({ timeout:60000 });
    await page.evaluate(() => { const { n } = textureMaker; closeTextureMaker(); removeNode(n.id); });
  };
  try {
    await page.goto(origin + '/' + hash, { waitUntil:'load' });
    if (altered) {
      await page.locator('#linkproblem[open]').waitFor();
      install.resolve();
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await helpers();
      assert.equal(await page.evaluate(async path => !!await caches.match(path), pathForHash), false);
      assert.equal(requests.get(pathForHash), 1);
      assert.deepEqual(errors, []);
      console.log(engine, width, 'Rejected the changed download and kept it out of the cache');
      return;
    }
    await ready();
    // Each visitor gets the texts of their own language, before the first card is drawn. English is in the page.
    assert.deepEqual([...requests.keys()].filter(path => path.startsWith('/i18n/')), language ? [words] : []);
    const spoken = await translated();
    assert.deepEqual(spoken.slice(0, 2), [language || 'en', true]);
    if (early) {
      // The studio is opened before any worker controls the page, and the worker arrives once the files are on their
      // way. It never saw them, so the editor has to pass them through it afterwards.
      await openStudio();
      while (!textures.every(path => requests.has(path))) await new Promise(done => setTimeout(done, 20));
      assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), false);
      install.resolve();
      await drawTexture(false);
    }
    if (pathForHash) {
      assert.equal(requests.get(pathForHash), 1);
      // The canvas should work immediately, even if the worker needs more
      // than two seconds to take control on the very first visit.
      if (installDelay) await new Promise(resolve => setTimeout(resolve, installDelay));
      install.resolve();
    }
    assert.equal(await page.locator('#egtoggle').getAttribute('aria-expanded'), 'false');
    const input = page.locator(`[data-id="${id}"] textarea[data-f="text"]`);
    const edit = 'Keep my edit when I return.';
    await input.fill(edit);
    await input.blur();
    await helpers();
    assert.deepEqual(errors, []);
    for (const path of ['/articles.json', '/updates.json', '/vendor/njs-engine.js', '/vendor/next-action/deoverlap.mjs']) {
      assert.equal(requests.get(path), 1, 'downloaded ' + path + ' more than once');
    }
    if (stalled) {
      assert.equal(requests.get('/sw.js'), 1);
      console.log(engine, width, 'Editor works with a stalled install');
      return;
    }
    if (!early) for (const path of textures) assert.equal(requests.get(path), undefined, 'downloaded ' + path + ' before it was asked for');
    if (texture) { if (!early) await drawTexture(); required.push(...textures); }
    // Cache writes can outlive networkidle. Poll the resolved result here.
    // waitForFunction treats the promise from an async predicate as truthy.
    const waitForCache = () => page.evaluate(async files => {
      const deadline = performance.now() + 15000;
      do {
        if (navigator.serviceWorker.controller &&
            (await Promise.all(files.map(path => caches.match(path)))).every(Boolean)) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      } while (performance.now() < deadline);
      throw new Error('Incomplete first-install cache');
    }, required).catch(diagnose);
    await waitForCache();
    await page.waitForLoadState('networkidle');
    assert.deepEqual([...requests.keys()].filter(path => path.startsWith('/apps/')), [],
      'visiting the editor must not download the directory');
    assert.ok(await page.evaluate(() => !!flushSave()));
    const before = await layout();
    const title = await page.locator('#egtitle').textContent();
    assert.ok(title);
    if (texture && !early) await downloadedQr(origin);
    if (upgrade) {
      // Exercise tomorrow’s scene and its shared renderer on any calendar date.
      await page.evaluate(async () => { await import('/vendor/holidays/new-year.mjs'); });
      required.push('/vendor/holidays/new-year.mjs', '/vendor/holidays/stage.mjs');
      // A visit to Apps opts in to its separate offline assets.
      const apps = await context.newPage();
      await apps.goto(origin + '/apps/');
      await apps.locator('#save[href]').waitFor();
      required.push('/apps/', '/apps/apps.mjs', '/apps/patch.jpg', '/apps/catalog.mjs',
        '/apps/languages.mjs', '/apps/apps.css', '/vendor/lettering/lettering.mjs',
        '/vendor/lettering/fonts/pacifico-latin.woff2');
      await waitForCache();
      await apps.close();
      // Replace the controlling worker without another online visit. A copy of the old
      // engine under a new cache name is just as wrong as a missing engine.
      const old = await page.evaluateHandle(() => navigator.serviceWorker.controller);
      tag = '2222222';
      await page.evaluate(async () => { await (await navigator.serviceWorker.ready).update(); });
      await page.waitForFunction(old => navigator.serviceWorker.controller !== old &&
        navigator.serviceWorker.controller?.state === 'activated', old);
      assert.deepEqual(await page.evaluate(() => caches.keys()), ['nanoodle-' + tag]);
      const deployed = await page.evaluate(files => Promise.all(files.map(async path =>
        (await caches.match(path))?.headers.get('X-Deploy'))), required);
      required.forEach((path, i) => assert.equal(deployed[i], tag, path + ' missing or stale after upgrade'));
    }
    await new Promise(done => { server.close(done); server.closeAllConnections(); });
    const response = await page.reload({ waitUntil:'domcontentloaded' });
    assert.equal(response.status(), 200);
    assert.ok(response.fromServiceWorker());
    await ready();
    await helpers();
    assert.deepEqual(await layout(), before);
    assert.equal(await input.inputValue(), edit);
    assert.equal(await page.locator('.node header svg.step-symbol').count(),graph.nodes.length);
    await page.locator('#top .logo img').evaluate(img=>img.decode());
    assert.equal(await page.locator('#egtitle').textContent(), title);
    assert.deepEqual(await translated(), spoken);
    if (language) {
      // Another language cannot be fetched now. The editor must stay as it is rather than reload into English.
      refused = engine === 'webkit';
      await page.evaluate(() => $('langpop').querySelector('[data-lang=de]').click());
      await page.locator('#toast.show').filter({ hasText:await page.evaluate(() => t('The download failed. Check your connection and try again.')) }).waitFor();
      assert.deepEqual(await translated(), spoken);
      assert.equal(await page.evaluate(() => localStorage.getItem('noodle_lang')), null);
    }
    if (pathForHash) {
      // The original download stays untouched by private edits to the open tab.
      const source = await page.evaluate(async h => {
        try { return (await namedExample(h)).json; } catch { return null; }
      }, hash);
      assert.ok(source, hash + ' unavailable offline after first visit');
      assert.deepEqual(JSON.parse(source), graph);
    }
    assert.equal(await page.locator('#egtoggle').getAttribute('aria-expanded'), 'false');
    await page.locator('#egtoggle').click();
    await page.locator('#eglist .eg-name').first().click();
    assert.ok(await page.locator('#wires .eg-trace').count());
    await page.keyboard.press('Escape');
    assert.deepEqual(errors, []);
    if (texture) { await drawTexture(); assert.deepEqual(errors, []); }
    // The text is cached. Video, image and external article bodies remain on demand.
    if (!await page.locator('#updates').isVisible()) await page.locator('#morebtn').click();
    await page.locator('#updates').press('Enter');
    const older = page.locator('.update-group[data-group="articles"] .update-more');
    await page.locator('#updateslist .field-note').first().waitFor();
    while (await older.count()) await older.press('Enter');
    await page.waitForFunction(n => document.querySelectorAll('#updateslist .field-note').length === n, notes);
    if (upgrade) {
      // Reopen Apps after an upgrade and render new lettering offline.
      const apps = await context.newPage();
      const response = await apps.goto(origin + '/apps/?lang=es');
      assert.ok(response.fromServiceWorker(), 'missing offline app directory');
      await apps.locator('#save[href$="patch.jpg"]').waitFor();
      assert.equal(await apps.locator('html').getAttribute('lang'), 'es');
      await apps.locator('#words').fill('Café');
      await apps.locator('#save[href^="data:image/jpeg"]').waitFor();
      assert.equal(await apps.locator('#picture').getAttribute('alt'), 'Café');
      assert.ok(await apps.locator('#cards a').count());
      assert.equal(await apps.locator('html').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(11, 13, 18)');
      const legal = await apps.goto(origin + '/legal');
      assert.ok(legal.fromServiceWorker(), 'missing offline legal page');
      assert.equal(await apps.locator('html').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(11, 13, 18)');
      assert.match(await apps.locator('a.logo').evaluate(el => getComputedStyle(el, '::before').backgroundImage), /connector\.svg/);
      await apps.close();
      console.log(engine, 'edited a new patch and opened the styled Apps and legal pages offline');
    }
    console.log(engine, width, title, 'restored with', notes, 'field notes', upgrade ? 'after upgrade' : 'after one visit');
  } finally {
    install.resolve();
    await context.close();
    if (server.listening) { server.close(); server.closeAllConnections(); }
  }
}

const browser = await playwright[engine].launch({
  executablePath: engine === 'chromium' ? process.env.NANOODLE_CHROMIUM : undefined, headless:true,
});
try {
  const mcp = {graph:song, width:390, hash:'#g=' + gzipSync(JSON.stringify(song)).toString('base64url'), id:'n1'};
  await test({ ...mcp, texture:true });
  await test({ ...mcp, texture:true, early:true });
  const article = { graph:field, width:1366, hash:'#field=clay-kitten', id:'shotprompt' };
  await test(article);
  await test({ graph:beetle, width:390, hash:'#field=quad-beetle', id:'prompt', installDelay:2200 });
  await test({ graph:library, width:390, hash:'#library=humanize-comment', id:'draft' });
  await test({ graph:library, width:1366, hash:'#library=humanize-comment', id:'draft', language:'es' });
  await test({ ...article, altered:true });
  await test({ ...mcp, stalled:true });
  await test({ ...mcp, upgrade:true });
} finally {
  await browser.close();
}

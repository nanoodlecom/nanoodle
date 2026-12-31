#!/usr/bin/env node
// Browse the generated examples under the production content policies.
// Local fixture requests only. Test the optional search and the static fallback.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { samples, articles, posts, libraryWorkflows, galleryStarters, beforeRunning, json } from './lib/workflow-catalog.mjs';

import { base, site, serveExamples } from './lib/static-example-page.mjs';
import { PAGES } from './gen-lang-pages.mjs';

const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT
  ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : 'playwright');
const browser = await chromium.launch({ executablePath: process.env.NANOODLE_CHROMIUM, headless: true });
const guides = readdirSync(resolve(base, 'guide')).filter(f => f.endsWith('.html'))
  .map(f => '/guide/' + (f === 'index.html' ? '' : f.slice(0, -5)));
const projects = [...samples.map(s => s.slug), 'iron-verdict'];
const artifacts = process.env.NANOODLE_SMOKE_ARTIFACTS;

async function checkLayerDownload(page) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.locator('#download-layers').click(),
  ]);
  assert.equal(download.suggestedFilename(), 'statue-layers.svg');
  const svg = readFileSync(await download.path(), 'utf8');
  assert(svg.includes('viewBox="0 0 720 1440"'));
  const matches = [...svg.matchAll(/<g id="([^"]+)" inkscape:groupmode="layer"[^>]*><image x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"[^>]* xlink:href="data:image\/png;base64,([^"]+)"\/><\/g>/g)];
  assert.deepEqual(matches.map(m => m[1]), ['base-plate', 'layer-background', 'layer-bust', 'layer-pedestal']);
  assert.deepEqual(matches.map(m => m.slice(2, 6).map(Number)), [
    [0, 0, 720, 1440], [0, 0, 720, 1359], [0, 85, 720, 1269], [77, 1310, 568, 130],
  ]);
  for (const m of matches) {
    const png = readFileSync(resolve(base, 'examples/gallery/photo-to-editable-layers', m[1] + '.png'));
    assert(png.equals(Buffer.from(m[6], 'base64')), 'Changed PNG for ' + m[1]);
  }
  await download.delete();
}

async function checkGameControls(page) {
  // Exercise the real launch button without starting the game engine.
  const path = '/examples/gallery/idea-to-playable-game/game.html';
  let opened = 0;
  await page.route(site + path, route => {
    opened++;
    return route.fulfill({ contentType: 'text/html', body: '<p>Game preview</p>' });
  });
  const preview = page.locator('#idea-to-playable-game .playable');
  const toggle = preview.getByRole('button');
  await toggle.press('Enter');
  await preview.frameLocator('iframe').getByText('Game preview').waitFor();
  assert.equal(opened, 1);
  assert.equal(await preview.locator('iframe').getAttribute('sandbox'), 'allow-scripts');
  assert.equal(await toggle.textContent(), 'Stop game');
  await toggle.press('Enter');
  assert.equal(await preview.locator('iframe').count(), 0);
  assert(await preview.locator('img').isVisible());
  await page.unroute(site + path);
  // A browser without WebGL 2 should keep its poster and usable downloads.
  const game = page.locator('#build-a-3d-game');
  await game.locator('.playable button').evaluate(button => {
    const prototype = HTMLCanvasElement.prototype;
    const getContext = prototype.getContext;
    try {
      prototype.getContext = () => null;
      button.click();
    } finally {
      prototype.getContext = getContext;
    }
  });
  assert.match(await game.locator('.playable [role="status"]').textContent(), /WebGL 2/);
  assert.equal(await game.locator('a[href$=".glb"][download]').count(), 2);
  assert.equal(await game.locator('iframe').count(), 0);
}

async function browse(width, scripts) {
  const failures = [];
  const context = await browser.newContext({ javaScriptEnabled: scripts,
    viewport: { width, height: width < 600 ? 780 : 960 },
    isMobile: width < 600, hasTouch: width < 600, reducedMotion: 'reduce' });
  await serveExamples(context, failures);
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on('pageerror', e => failures.push(e.message));
  page.on('console', m => { if (m.type() === 'error') failures.push(m.text().slice(0, 240)); });
  const visible = css => page.locator(css + ':visible').count();
  async function fit(expand = false) {
    const bad = await page.evaluate(async expand => {
      if (expand) document.querySelectorAll('details').forEach(d => { d.open = true; });
      const errors = [];
      await document.fonts.ready;
      for (const el of document.images) {
        const example = /^\/(guide\/examples|examples\/gallery)\//.test(location.pathname);
        if (example && el.loading === 'lazy' && !(+el.getAttribute('width') > 0 && +el.getAttribute('height') > 0)) {
          errors.push('missing image dimensions: ' + el.getAttribute('src'));
        }
        // Force lazy images on the individual guides. Keep the long gallery lazy.
        if (!expand && !el.complete) continue;
        if (!expand && el.loading === 'lazy' && !el.naturalWidth) continue;
        if (expand) el.loading = 'eager';
        let timer;
        try {
          await Promise.race([el.decode(), new Promise((_, fail) => { timer = setTimeout(fail, 7000); })]);
          if (example && el.loading === 'lazy' && (el.naturalWidth !== +el.getAttribute('width') ||
              el.naturalHeight !== +el.getAttribute('height'))) errors.push('incorrect image size: ' + el.getAttribute('src'));
        } catch { errors.push(el.getAttribute('src')); }
        finally { clearTimeout(timer); }
      }
      const { clientWidth, scrollWidth } = document.documentElement;
      if (scrollWidth > clientWidth + 1 || clientWidth > innerWidth + 1) {
        errors.push('horizontal overflow ' + scrollWidth + ' / ' + clientWidth);
      }
      if (document.querySelector('nav.crumbs, .wf-page')) {
        const areas = [...document.querySelectorAll('nav')].map(el => el.getAttribute('aria-label')?.trim());
        if (areas.some(name => !name) || new Set(areas).size !== areas.length) errors.push('unnamed or repeated navigation');
        for (const link of document.querySelectorAll('p:not(.cta) a, figcaption a, td a, li a')) {
          // A project card underlines the title, leaving the task and cost as plain text.
          const label = link.matches('.howto-card') ? link.querySelector('b') : link;
          if (!label?.textContent.trim() || !getComputedStyle(label).textDecorationLine.includes('underline')) {
            errors.push('link identified by color alone: ' + link.textContent.trim().slice(0, 40));
          }
        }
        for (const block of document.querySelectorAll('pre')) {
          if (block.scrollWidth > block.clientWidth + 1) errors.push('code requires sideways scrolling');
        }
        for (const table of document.querySelectorAll('.tablewrap')) {
          const name = document.getElementById(table.getAttribute('aria-labelledby'));
          if (table.tabIndex !== 0 || !name?.textContent.trim()) errors.push('table needs a name and a tab stop');
          if (getComputedStyle(table.querySelector('td')).overflowWrap !== 'normal') errors.push('table splits words');
        }
      }
      const ids = [...document.querySelectorAll('[id]')].map(el => el.id);
      if (new Set(ids).size !== ids.length) errors.push('duplicate anchor');
      for (const link of document.querySelectorAll('a[href^="#"]')) {
        const id = link.getAttribute('href').slice(1);
        if (id && !ids.includes(id)) errors.push('missing #' + id);
      }
      return errors;
    }, expand);
    assert.deepEqual([...bad, ...failures], [], width + 'px ' + page.url() + ' ' + [...bad, ...failures].join(' '));
  }
  async function visit(path, expand) {
    await page.goto(site + path, { waitUntil: 'load' });
    await fit(expand);
  }
  // Query each distinct label and each paragraph of the worked examples.
  // Several recipes may use the same model.
  async function checkIndex() {
    const missing = await page.evaluate(() => {
      const index = new Map();
      for (const card of document.querySelectorAll('.wf-card')) {
        const labels = [card.querySelector('h3').textContent, card.querySelector('cite')?.textContent];
        for (const el of card.querySelectorAll('.wf-example p, .wf-models li')) labels.push(el.textContent);
        for (const label of labels.filter(Boolean)) {
          if (!index.has(label)) index.set(label, []);
          index.get(label).push(card);
        }
      }
      const search = document.getElementById('wf-search');
      const errors = [];
      for (const [label, cards] of index) {
        search.value = label;
        search.dispatchEvent(new Event('input'));
        for (const card of cards) if (card.closest('[hidden]')) errors.push([card.id, label]);
      }
      document.getElementById('wf-clear').click();
      return errors;
    });
    assert.deepEqual(missing, [], 'Missing search result for a title, model, observation or exercise');
  }
  async function directoryHelp() {
    const intro = page.locator('.callout details');
    assert.equal(await intro.count(), 1);
    assert.equal(await page.locator('#wf-filters').isVisible(), scripts);
    if (scripts) {
      assert(await page.locator('#wf-search').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight),
        'Search should be visible on arrival');
    }
    const help = intro.locator('summary');
    await help.press('Enter');
    assert(await intro.locator('p').first().isVisible(), 'Show the instructions without JavaScript');
    await fit();
    await help.press('Enter');
    assert(await intro.locator('p').first().isHidden());
  }
  async function characterExample() {
    await visit('/guide/examples/iron-verdict');
    const link = page.getByRole('link', { name: 'Compare the eight walking poses' });
    assert.equal(await link.count(), 1);
    assert.equal(await link.getAttribute('href'), '/examples/iron-verdict/assets/preview');
    const sheet = page.getByRole('link', { name: 'view all 32 poses in one image' });
    assert.equal(await sheet.getAttribute('href'), '/examples/iron-verdict/assets/atlas.png');
    if (!scripts) {
      await sheet.click();
      const image = page.locator('img');
      await image.evaluate(el => el.decode());
      assert.deepEqual(await image.evaluate(el => [el.naturalWidth, el.naturalHeight]), [2048, 1024]);
      await visit('/examples/iron-verdict/');
      assert(await sheet.isVisible());
      assert.equal(await sheet.getAttribute('href'), 'assets/atlas.png');
      assert(await page.locator('#start').isHidden());
      return;
    }

    await link.click();
    await page.waitForFunction(() => document.getElementById('status')?.textContent.includes('IDLE'));
    const toolbar = page.getByRole('group', { name: 'Animation', exact: true });
    assert(await toolbar.getByRole('button', { name: 'Play', exact: true }).isVisible(), 'start paused with reduced motion');
    const walk = toolbar.getByRole('button', { name: 'Walk' });
    await walk.press('Enter');
    await page.keyboard.press('Tab');
    await page.getByRole('slider', { name: 'Speed' }).press('ArrowLeft');
    assert.equal(await walk.getAttribute('aria-pressed'), 'true', 'keep Walk through keyboard navigation');
    const strip = page.getByRole('group', { name: 'Walk · animation frames' });
    assert.equal(await strip.getByRole('button').count(), 8);
    const samples = [];
    for (const n of [3, 7]) {
      const pose = strip.getByRole('button', { name: 'Frame ' + n });
      if (width < 600) await pose.tap();
      else await pose.press('Enter');
      await page.waitForFunction(n => document.getElementById('status').textContent.includes('walk_0' + (n-1) + '.png'), n);
      assert.equal(await pose.getAttribute('aria-pressed'), 'true');
      samples.push(await page.locator('#stage').evaluate(c => c.toDataURL()));
    }
    assert(samples[0] !== samples[1], 'poses 3 and 7 must show a different stride');
    await toolbar.getByRole('button', { name: 'Jump poses' }).click();
    assert.equal(await page.getByRole('group', { name: 'Jump · animation frames' }).getByRole('button').count(), 8);
    await fit();

    await visit('/guide/examples/iron-verdict');
    await page.locator('.cta .secondary').click();
    const start = page.locator('#start');
    await page.waitForFunction(() => window.__arena?.snapshot().state === 'ready');
    await fit();
    assert(await page.locator('#touch').isHidden(), 'avoid presenting controls behind the start screen');
    await page.locator('#sound').click();
    assert.equal(await page.locator('#sound').getAttribute('aria-pressed'), 'false');
    await start.click();
    await page.waitForFunction(() => window.__arena.snapshot().state === 'playing');
    const score = page.getByRole('group', { name: 'Game status' });
    await score.waitFor();
    const buttons = page.getByRole('group', { name: 'Touch controls' }).getByRole('button');
    if (width < 600) {
      assert.equal(await buttons.count(), 6);
      assert.deepEqual(await score.evaluate(el => {
        const labels = [...el.querySelectorAll('span')];
        return labels.filter(item => parseFloat(getComputedStyle(item).fontSize) < 12 ||
          item.getBoundingClientRect().right > innerWidth).map(item => item.id);
      }), []);
      assert.deepEqual(await buttons.evaluateAll(items => items.filter(button => {
        const { width, height, left, right } = button.getBoundingClientRect();
        return width < 44 || height < 44 || left < 0 || right > innerWidth ||
          !button.getAttribute('aria-label')?.toLowerCase().includes(button.innerText.toLowerCase().replace(/[^a-z]/g, ''));
      }).map(b => b.innerText)), []);
      await page.getByRole('button', { name: 'Jump', exact: true }).tap();
    } else {
      assert.equal(await buttons.count(), 0);
      assert(await score.evaluate(el => el.classList.contains('canvas-labels')));
      await page.locator('#sound').focus();
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'game',
        'return to the arena after adjusting sound');
      await page.keyboard.press('Space');
    }
    await page.waitForFunction(() => window.__arena.snapshot().events.jumps === 1);
    // Compare the reader-facing counter after a real round starts.
    await page.waitForFunction(() => window.__arena.snapshot().wave > 0);
    const { actual, expected } = await page.evaluate(() => {
      const { player, wave, events } = window.__arena.snapshot();
      return {
        actual: ['round', 'armor', 'defeated'].map(id => document.getElementById(id).textContent),
        expected: ['Round ' + wave + '/3', 'Armor ' + Math.ceil(player.hp), events.kills + '/9 down'],
      };
    });
    assert.deepEqual(actual, expected);
    assert.equal(await page.locator('.brand').getAttribute('href'), 'assets/preview.html');
    await fit();
  }
  async function checkDrawings() {
    await visit('/guide/check-a-drawing');
    const card = graph => graph.nodes.find(n => n.id === 'director').fields.system;
    const map = card(json('library/dijkstra-check.json')).split('CARD: COPPER LINE\n')[1].split('\nKEEP:')[0];
    const tree = card(json('library/bst-check.json')).split('CARD: COPPER BEECH\n')[1].split('\nTREE: ')[1].split('\n')[0];
    assert.equal(await page.locator('a[href="/#library=bst-check"]').innerText(), 'Open the archived tree workflow');
    assert.equal(await page.locator('a[href="/#library=dijkstra-check"]').innerText(), 'Open the archived map workflow');
    // Read actual endpoints in SVG coordinates. A horizontal line has zero
    // bounding-box height even when its stroke is clearly visible.
    const drawing = name => page.locator('.' + name + ' svg').evaluate(svg => {
      const point = e => [e.transform.baseVal.getItem(0).matrix.e, e.transform.baseVal.getItem(0).matrix.f];
      const stations = new Map([...svg.querySelectorAll('.stations g')].map(e => [point(e).join(), e.textContent]));
      const at = (x, y) => stations.get([x, y].join()) || '?';
      const shown = e => getComputedStyle(e).display !== 'none';
      const lines = [...svg.querySelectorAll('line')].filter(shown).map(e =>
        at(e.x1.baseVal.value, e.y1.baseVal.value) + '-' + at(e.x2.baseVal.value, e.y2.baseVal.value));
      const prices = [...svg.querySelectorAll('[data-price]')].map(e => {
        const [x, y] = point(e);
        const line = svg.querySelector('[data-pair="' + [...e.dataset.price].join('-') + '"]');
        const a = line.x1.baseVal.value, b = line.y1.baseVal.value;
        const dx = line.x2.baseVal.value - a, dy = line.y2.baseVal.value - b;
        const t = ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy);
        const onLine = t > 0 && t < 1 && Math.hypot(a + t * dx - x, b + t * dy - y) < 1;
        return (onLine ? line.dataset.pair : '?') + ' ' + e.textContent;
      });
      const paths = [...svg.querySelectorAll('polyline')].filter(shown)
        .map(e => Array.from(e.points, p => at(p.x, p.y)).join('-'));
      return { stations: [...stations.values()], lines, prices, paths };
    });
    const edges = map.split('\n')[0].slice('EDGES: '.length).split(', ');
    const original = await drawing('route');
    assert.equal(original.stations.length, 6);
    assert.deepEqual(original.prices, edges);
    assert.deepEqual(original.lines, edges.map(x => x.split(' ')[0]));
    assert.deepEqual(await page.locator('.drawing label').evaluateAll(items =>
      items.filter(el => el.getBoundingClientRect().height < 44 || el.scrollWidth > el.clientWidth + 1)
        .map(el => el.innerText)), []);
    for (const [value, kind] of [['direct', 'FEWEST'], ['greedy', 'GREEDY'], ['best', 'CHEAPEST']]) {
      const radio = page.locator('[name=trip][value=' + value + ']');
      await radio.check();
      const [path, total] = map.split(kind + ': ')[1].split('\n')[0].split(', TOTAL ');
      assert.deepEqual((await drawing('route')).paths, [path]);
      const caption = await page.locator('.route figcaption span:visible').innerText();
      const stops = path.split('-');
      const costs = stops.slice(1).map((station, i) => {
        const pair = [stops[i], station].sort().join('-');
        return Number(edges.find(row => row.startsWith(pair + ' ')).split(' ')[1]);
      });
      assert.equal(costs.reduce((a, b) => a + b), Number(total));
      assert(caption.includes(stops.join(' → ')) && caption.includes(costs.join(' + ')) && caption.includes(total), caption);
    }
    const chosen = await drawing('route');
    const toggle = page.locator('#map-error');
    const position = () => page.locator('[data-price=DE]').evaluate(e => e.getCTM().e);
    const correct = await position();
    await toggle.check();
    assert.deepEqual((await drawing('route')).lines, original.lines.filter(pair => pair !== 'D-E'));
    assert(await position() < correct, 'the misplaced price should move to the direct line');
    await toggle.press('Space');
    assert.equal(await position(), correct);
    assert.deepEqual(await drawing('route'), chosen);

    const pairs = [];
    for (const [, parent, left, right] of tree.matchAll(/(\d+) LEFT (\d+|NONE) RIGHT (\d+|NONE)/g)) {
      for (const child of [left, right]) if (child !== 'NONE') pairs.push(parent + '-' + child);
    }
    assert.equal(pairs.length, 6);
    const full = await drawing('tree');
    assert.equal(full.stations.length, 7);
    assert.deepEqual(full.lines, pairs);
    await page.locator('#tree-error').check();
    assert.deepEqual(await drawing('tree'), { ...full, lines: pairs.filter(pair => pair !== '28-41') });
    assert((await page.locator('.tree figcaption').innerText()).includes('only five'));
    await fit();
  }

  try {
    // Read the lesson and compare both stills with scripting disabled too.
    for (const language of Object.keys(PAGES)) {
      await visit('/' + language + '/', true);
      assert.equal(await page.locator('.cta').getAttribute('href'), '/?lang=' + language + '#library=join-two-shots');
      const entry = await page.locator('.cta').evaluate(link => {
        const rect = link.getBoundingClientRect();
        const style = getComputedStyle(link);
        return rect.bottom < innerHeight && rect.height - parseFloat(style.paddingBlockStart) -
          parseFloat(style.paddingBlockEnd) < 1.5 * parseFloat(style.lineHeight);
      });
      assert.ok(entry, language + ' first action wraps or starts off screen');
      assert.equal(await page.locator('ol > li strong').count(), 3);
      assert.deepEqual(await page.locator('.shots figure').evaluateAll(figures => figures.map(figure => {
        const img = figure.querySelector('img');
        return !!figure.querySelector('figcaption')?.innerText.trim() && img.naturalWidth === +img.getAttribute('width') &&
          img.naturalHeight === +img.getAttribute('height');
      })), [true, true], language + ' sample stills');
      await page.locator('a[href="/guide/local-edits#join-two-shots"]').click();
      await page.waitForURL(site + '/guide/local-edits#join-two-shots');
      assert.equal(await page.locator('figure[data-preview=train] track').getAttribute('srclang'), 'en');
    }
    await characterExample();
    await checkDrawings();
    await visit('/examples/library/');
    await directoryHelp();
    assert.equal(await page.locator('#bst-check, #dijkstra-check').count(), 0, 'archived exercise is still listed');
    for (const [section, text] of [['map', 'Route map'], ['tree', 'Search tree']]) {
      const path = '/guide/check-a-drawing#' + section;
      const link = page.locator('footer [href="' + path + '"]');
      assert(await link.isVisible(), path);
      assert.equal(await link.innerText(), text);
    }
    const library = '.wf-card';
    assert.equal(await visible(library), libraryWorkflows.length);
    const reminders = await page.locator(library).evaluateAll(cards => cards.map(card => [
      card.id, card.querySelector('.wf-caution')?.textContent || '', card.querySelector('.wf-result')?.textContent || '',
      card.querySelector('.wf-links a[href^="/guide/local-edits#"]')?.getAttribute('href') ?? null,
    ]));
    assert.deepEqual(reminders, libraryWorkflows.map(({ slug, copy }) => [
      slug, beforeRunning(copy) || '', copy.practice ? 'With the sample ' + copy.practice.result : '',
      copy.practice ? '/guide/local-edits#' + slug : null,
    ]));
    if (scripts) {
      await checkIndex();
      const archived = page.locator('#wf-archive');
      assert(await archived.isHidden());
      await page.evaluate(() => { location.hash = 'dijkstra-check'; });
      await archived.waitFor({ state: 'visible' });
      assert.equal(await archived.locator('a').getAttribute('href'), '/#library=dijkstra-check');
      await page.evaluate(() => { location.hash = 'unknown-workflow'; });
      await archived.waitFor({ state: 'hidden' });
      const search = page.getByRole('searchbox', { name: 'Find a workflow' });
      await search.fill('Recipe');
      assert.equal(await visible('#fridge-to-feast'), 1);
      assert.equal(await visible('#mesh-diet'), 0, 'Ignore the Recipe link on every card');
      assert(await page.locator('#menu-to-plate .wf-example p').first().isVisible());
      await search.fill('HYPER3D  mesh');
      assert(await page.locator('#mesh-diet .wf-models').isVisible());
      const observation = page.locator('#mesh-diet .wf-example p').first();
      const models = page.locator('#mesh-diet .wf-models');
      const names = await models.locator('li').allTextContents();
      assert(names.includes('hyper3d/lowpoly') && names.length === 4, 'Each model has its own line');
      assert(await observation.isHidden());
      await search.fill('whiskers mesh');
      assert(await observation.isVisible());
      assert(await models.isHidden());
      await search.fill('whiskers HYPER3D');
      assert(await observation.isVisible() && await models.isVisible(), 'terms in two different sections');
      const summary = page.locator('#mesh-diet .wf-example summary');
      await summary.click();
      await summary.click();
      await page.locator('#wf-clear').click();
      assert(await observation.isVisible() && await models.isHidden(), 'preserve the manually opened worked check');
      await summary.click();
      await search.fill('HYPER3D mesh');
      await page.locator('#wf-kind').selectOption('video');
      assert.equal(await visible('#mesh-diet'), 0);
      await search.fill('no-such-word-93401');
      assert.equal(await visible(library), 0);
      assert.ok(await page.locator('#wf-count').isVisible());
      await page.locator('#wf-clear').click();
      assert.equal(await visible(library), libraryWorkflows.length);
      await search.fill('no-such-word-93401');
      await page.evaluate(() => { location.hash = 'mesh-diet'; });
      await page.locator('#mesh-diet').waitFor({ state: 'visible' });
      assert.equal(await search.inputValue(), '');
      const video = page.locator('.callout a[href="#topic-local-video-editing"]');
      await video.click();
      await search.fill('no-such-word-93401');
      assert.equal(await visible('#topic-local-video-editing'), 0);
      await video.click();
      await page.locator('#topic-local-video-editing').waitFor({ state: 'visible' });
      assert.equal(await search.inputValue(), '');
      await visit('/examples/library/#find=HYPER3D+mesh');
      assert.equal(await search.inputValue(), 'HYPER3D mesh');
      assert(await page.locator('#mesh-diet .wf-models').isVisible());
      await page.locator('#wf-clear').click();
      assert.equal(await page.evaluate(() => location.hash), '');
    }
    const mesh = page.locator('#mesh-diet');
    const worked = mesh.locator('.wf-example summary');
    await worked.click();
    assert(await mesh.locator('.wf-example p').first().isVisible());
    assert(await mesh.locator('a[href$="mesh-diet.md#check-the-result"]').isVisible());
    await worked.click();
    await mesh.getByText('Models and files', { exact: true }).click();
    assert.equal(await visible('#mesh-diet a[download]'), 1);
    await fit();
    // The first lessons should also be reachable with scripting turned off.
    for (const target of ['graph-format#greeting', 'run-headless#render-3d', 'local-edits#inspect-four-frames',
      'local-edits#save-a-sound-bite', 'graph-format#choose-a-writer']) {
      await visit('/guide/');
      const path = '/guide/' + target;
      await page.locator('a[href="' + path + '"]').click();
      await page.waitForURL(site + path);
      const heading = page.locator('h2#' + target.split('#')[1]);
      await heading.waitFor({ state:'visible' });
      assert(await heading.evaluate(el => {
        const box = el.getBoundingClientRect();
        return box.bottom > 0 && box.top < innerHeight;
      }), 'The lesson title should be in view at ' + path);
      if (target === 'local-edits#inspect-four-frames') {
        const help = page.locator('#video-help');
        await help.locator('summary').click();
        assert.match(await help.innerText(), /Stop.*Run/s);
        assert.match(await help.innerText(), /another browser/);
        assert.equal(await visible('#video-help a[href="/guide/run-headless#media-tools"]'), 1);
        await fit();
        await help.locator('summary').click();
        const frames = page.locator('img[src^="/guide/lighthouse-"]');
        assert.equal(await frames.count(), 4);
        for (const frame of await frames.all()) {
          await frame.scrollIntoViewIfNeeded();
          assert.deepEqual(await frame.evaluate(async img => {
            await img.decode();
            return [img.naturalWidth, img.naturalHeight, !!img.alt.trim()];
          }), [640, 360, true]);
        }
      }
      if (target === 'local-edits#save-a-sound-bite') {
        for (const [suffix, seconds] of [['cut',3],['sentence',4.4]]) {
          const clip = page.locator('audio[src="/guide/train-' + suffix + '.wav"]');
          assert(await clip.getAttribute('aria-label'));
          assert.equal(await clip.getAttribute('preload'), 'none');
          assert.equal(await clip.evaluate(a => a.readyState), 0, 'Audio loaded before Play');
          const duration = await clip.evaluate(async a => {
            await Promise.race([a.play(),new Promise((_, reject) =>
              setTimeout(() => reject(Error('Guide audio did not start')), 10000))]);
            a.pause();
            return a.duration;
          });
          assert(Math.abs(duration - seconds) < 0.01, 'Unexpected audio duration ' + duration);
        }
      }
      await fit(true);
    }
    for (const [path, lesson] of [['/base', '/guide/graph-format#greeting'], ['/legal', '/guide/local-edits']]) {
      await visit(path);
      await page.locator('a[href="' + lesson + '"]').press('Enter');
      await page.waitForURL(site + lesson);
      await fit();
    }
    // Follow the second link to an actual worked result, even without JavaScript.
    // The first link opens an exercise covered by the editor journeys.
    for (const path of ['/comfyui-alternative', '/comfyui-alternative-no-gpu',
        '/nanoodle-vs-comfyui', '/nanoodle-vs-n8n']) {
      await visit('/guide/');
      await page.locator('main a[href="' + path + '"]').press('Enter');
      await page.waitForURL(site + path);
      await fit();
      const lesson = page.locator('.tool-lesson');
      assert.equal(await lesson.locator('.cta a:visible').count(), 2);
      assert(await lesson.locator('a.primary').evaluate(el => {
        const box = el.getBoundingClientRect();
        return box.height >= 44 && box.bottom <= innerHeight;
      }), path + ' first exercise should fit on screen');
      const mismatches = await page.evaluate(() => {
        const issues = [];
        const entries = JSON.parse(document.querySelector('script[type="application/ld+json"]').textContent).mainEntity;
        const questions = Array.from(document.querySelectorAll('#faq h3'));
        const text = element => element.textContent.replace(/\s+/g, ' ').trim();
        if (questions.length !== entries.length) issues.push('number of questions');
        for (const [i, h] of questions.entries()) {
          if (text(h) !== entries[i]?.name || text(h.nextElementSibling) !== entries[i]?.acceptedAnswer.text) {
            issues.push(text(h));
          }
        }
        for (const el of document.querySelectorAll('th,td,.tool-table,.tool-lesson')) {
          if (el.scrollWidth > el.clientWidth + 1) issues.push(el.textContent.slice(0, 60));
        }
        return issues;
      });
      assert.deepEqual(mismatches, [], path + ' FAQ or width');
      const more = lesson.locator('a.secondary');
      const href = await more.getAttribute('href');
      assert(href.startsWith('/guide/') && href.includes('#'));
      await more.press('Enter');
      await page.waitForURL(site + href);
      await page.locator('#' + href.split('#')[1]).waitFor({ state: 'visible' });
      await fit();
    }
    // Check the route on a phone where the complete update history appears
    // before the article list. The jump and disclosures use native controls.
    await visit('/changelog');
    const headline = page.locator('.log li:has(.note-links)').first();
    await headline.locator('summary').press('Enter');
    assert(await headline.locator('details a').isVisible());
    const post = await headline.locator('.note-links a').first().getAttribute('href');
    const original = articles.find(x => x.copy.url === post);
    assert(original, 'The announced article should be in Field notes');
    assert.equal(await headline.locator('.note-links a').last().getAttribute('href'),
      '/guide/field-notes/#' + original.slug);
    await fit();
    await page.locator('.feedrow a[href="#fieldnotes"]').press('Enter');
    await page.waitForURL(site + '/changelog#fieldnotes');
    assert(await page.locator('#fieldnotes-title').evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.bottom > 0 && box.top < innerHeight;
    }), 'The article list should be reachable above a long changelog');
    assert.equal(await visible('.fn-card'), articles.length + posts.length);
    const clipped = await page.locator('.fn-card :is(.fn-chip, h3, p, .fn-read)').evaluateAll(nodes =>
      nodes.filter(el => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
        .map(el => el.textContent));
    assert.deepEqual(clipped, [], 'Show the full topic, title and summary on each field note');
    await fit();
    await visit('/guide/field-notes/');
    await directoryHelp();
    await visit('/guide/field-notes/#fox-beach');
    assert.equal(await visible(library), articles.length);
    await page.locator('#fox-beach summary').click();
    assert.equal(await page.locator('#fox-beach .wf-open').getAttribute('href'), '/#field=fox-beach');
    assert.equal(await visible('#fox-beach a[download]'), 1);
    assert.equal(await page.locator('.wf-card cite').count(), articles.length);
    if (scripts) {
      await checkIndex();
      const search = page.getByRole('searchbox', { name: 'Find a field note' });
      const count = page.locator('#wf-count');
      const note = articles.find(x => x.slug === 'rocket-ride');
      await page.evaluate(title => {
        location.hash = new URLSearchParams({ find: title });
      }, note.copy.articleTitle);
      await page.locator('#rocket-ride cite').waitFor({ state: 'visible' });
      assert.equal(await search.inputValue(), note.copy.articleTitle);
      assert.equal(await visible(library), 1);
      assert.equal(await count.textContent(), '1 field note found');
      assert(await page.locator('#rocket-ride cite').isVisible(), 'show the matching article name');
      assert.equal(await visible('.wf-jumps a'), 1);
      assert.equal(await page.locator('.wf-jumps a:visible span').innerText(), '1');
      await fit();
      await search.fill('KLEIN  rocket edit-image');
      assert.equal(await page.evaluate(() => location.hash), '');
      assert(await page.locator('#rocket-ride .wf-models').isVisible(), 'show the matching model');
      await page.locator('#wf-clear').press('Enter');
      assert(await search.evaluate(el => el === document.activeElement));
      assert(await count.isHidden());
      assert(await page.locator('#rocket-ride cite').isHidden(), 'collapse details opened by search');
      assert(await page.locator('#fox-beach cite').isVisible(), 'keep manually opened details');
      assert.equal(await visible(library), articles.length);
      // Related workflows and alternate recordings also have searchable model names.
      for (const { slug } of articles.filter(x => !x.file)) {
        const models = page.locator('#' + slug + ' .wf-models');
        const item = models.locator('li').first();
        // The disclosure can still be closed when we read the search term.
        const first = (await item.textContent()).trim();
        assert(first.length && !first.includes('://'), slug + ' expected a model name');
        await search.fill(first);
        assert.equal(await visible('#' + slug), 1, slug + ' not found by model');
        assert(await item.isVisible(), slug + ' kept the matched model hidden');
        assert.equal(await item.innerText(), first);
      }
      await search.fill('no-such-run-93401');
      assert.equal(await visible(library), 0);
      assert.match(await count.textContent(), /No matches/);
      await page.evaluate(() => { location.hash = 'rocket-ride'; });
      await page.locator('#rocket-ride').waitFor({ state: 'visible' });
      assert.equal(await search.inputValue(), '');
      assert.equal(await visible(library), articles.length);
    }
    await fit();
    await visit('/guide/examples/');
    const topics = page.getByRole('navigation', { name: 'Browse by project' }).getByRole('link');
    const names = await topics.allTextContents();
    assert(names.length > 0, 'missing project topics');
    assert.equal(await visible('.howto-grid'), names.length);
    let total = 0;
    for (const name of names) {
      const list = page.getByRole('list', { name, exact: true });
      assert.equal(await list.count(), 1, 'expected one list for ' + name);
      const items = await list.getByRole('listitem').count();
      assert(items > 0, name + ' has no guides');
      assert.equal(await list.locator('li > a.howto-card:only-child:visible').count(), items, name);
      total += items;
    }
    assert.equal(total, projects.length);
    await page.locator('a[href="/guide/examples/slice-3d"].howto-card').click();
    await page.locator('.input-list').waitFor({ state: 'visible' });
    await page.waitForLoadState('load'); // The list can be visible before guide.css sizes the video.
    assert.match(await page.locator('.cta .primary').getAttribute('href'), /^https:\/\/nanoodle\.com\/#g=/);
    await fit(true);
    if (scripts) {
      const paths = [...guides, ...projects.map(s => '/guide/examples/' + s)];
      for (const [i, path] of paths.entries()) {
        if (i && i % 15 === 0) console.log(width + 'px: ' + i + ' guide pages opened');
        await visit(path, true);
      }
    }
    // Arrow keys must pan the wide port reference on a narrow screen.
    if (width < 600) {
      await visit('/guide/graph-format');
      const table = page.getByRole('region', { name: 'Node types', exact: true });
      assert(await table.evaluate(el => el.scrollWidth > el.clientWidth));
      // Bring the tall table into view before focus. Sending an arrow
      // during the focus scroll can drop the first key in headless Chromium.
      await table.evaluate(el => el.scrollIntoView({block:'start', behavior:'instant'}));
      await table.focus();
      await table.scrollIntoViewIfNeeded();
      assert(await table.evaluate(el => el === document.activeElement), 'Table lost keyboard focus');
      // Pan several columns as a reader would. A key sent while the mobile
      // viewport is settling can arrive before the scroller is ready.
      for (let step = 0; step < 3; step++) await page.keyboard.press('ArrowRight', { delay: 80 });
      // Poll from the test process. Page timers do not run with scripting off.
      const moved = () => table.evaluate(el => el === document.activeElement && el.scrollLeft > 0);
      const deadline = Date.now() + 5000;
      while (!await moved() && Date.now() < deadline) await new Promise(done => setTimeout(done, 50));
      assert(await moved(), 'ArrowRight should scroll the focused table');
    }
    await visit('/examples/gallery/');
    assert.equal(await visible('.archive-link'), 0);
    if (!scripts) {
      await visit('/examples/gallery/#image-model-arena--previous');
      assert.equal(await visible('.archive-link'), 1);
      await page.locator('a.archive-link:visible').click();
      await page.waitForURL(site + '/guide/examples/image-model-arena#previous');
      await visit('/examples/gallery/');
    }
    await page.locator('.hero a[href="#workflow-index"]').click();
    assert.equal(await visible('.directory-list li'), samples.length);
    assert.equal(await visible('.task-starter .starter-open'), galleryStarters.length);
    assert.equal(await page.locator('.directory-tools').isVisible(), scripts);
    assert.equal(await page.locator('#download-layers').isVisible(), scripts);
    assert.equal(await page.locator('.playable iframe').count(), 0);
    assert.equal(await visible('.playable button'), scripts ? 2 : 0);
    assert.equal(await page.locator('#photo-to-editable-layers a[download][href$="/layers.json"]').count(), 1);
    if (scripts) {
      await checkGameControls(page);
      await page.locator('#workflow-input').selectOption('video');
      assert.equal(await visible('section.sample'), 2);
      await page.locator('#workflow-search').fill('sound effects');
      assert.equal(await visible('.directory-list li'), 1);
      const filtered = new URL(page.url());
      assert.deepEqual(Object.fromEntries(filtered.searchParams), { q: 'sound effects', from: 'video' });
      assert.equal(filtered.hash, '#workflow-index');
      await page.reload({ waitUntil: 'load' });
      assert.equal(await page.locator('#workflow-input').inputValue(), 'video');
      assert.equal(await page.locator('#workflow-search').inputValue(), 'sound effects');
      assert.equal(await page.locator('section.sample:visible').getAttribute('id'), 'tiny-world-film');
      await page.locator('.directory-list li:visible a').press('Enter');
      await page.waitForFunction(() => document.activeElement.id === 'tiny-world-film');
      await page.locator('#tiny-world-film .back-link').click();
      await page.locator('#workflow-clear').click();
      assert.equal(await visible('section.sample'), samples.length);
      assert.equal(await page.locator('#workflow-input').inputValue(), '');
      assert.equal(await page.locator('#workflow-search').inputValue(), '');
      assert.equal(new URL(page.url()).search, '');
      if (width === 1440) await checkLayerDownload(page);
      await page.locator('#workflow-search').fill('mesh diet');
      assert.equal(await visible('.directory-list li'), 1);
      await page.locator('#workflow-type').selectOption('audio');
      assert.equal(await visible('.directory-list li'), 0);
      assert.equal(await visible('section.sample'), 0);
      assert.match(await page.locator('.directory-status').textContent(), /No matching workflows/);
      await page.locator('#workflow-type').selectOption('model3d');
      await page.locator('.directory-list a[href="#mesh-diet"]').click();
      await page.waitForFunction(() => document.activeElement.id === 'mesh-diet');
      const id = 'sketch-to-svg--camp-badge';
      await page.evaluate(id => { location.hash = id; }, id);
      await page.locator('#' + id + '[open]').waitFor();
      assert.match(await page.locator('#' + id + ' .primary').getAttribute('href'), /^https:\/\/nanoodle\.com\/#g=/);
      assert.equal(await page.locator('img[data-animated-src]').evaluateAll(images =>
        images.length > 0 && images.every(img => img.getAttribute('src') === img.dataset.stillSrc)), true);
      await fit();
    }
    // The gallery opens with the most useful tasks first. Static pages retain every active result.
    const rankings = '/examples/gallery/ranking/?sort=utility&order=desc';
    await page.locator('a[href="' + rankings + '"]').click();
    await page.waitForURL(site + rankings);
    const ranked = page.locator('#examples > li');
    assert.equal(await ranked.count(), samples.length);
    assert.equal(await page.locator('#tools').isVisible(), scripts);
    await fit();
    if (scripts) {
      assert.equal(await page.locator('#metric').inputValue(), 'utility');
      const scores = await ranked.evaluateAll(rows => rows.map(r => [r.querySelectorAll('meter')[1].value, +r.dataset.rank]));
      assert.deepEqual(scores, [...scores].sort((a, b) => b[0] - a[0] || b[1] - a[1]));
      assert(await ranked.first().locator('.sample-title').isVisible());
      await page.locator('#query').fill('wind-up robot');
      assert.equal(await ranked.count(), 1);
      await page.locator('#blockout-to-shot a[href="/examples/gallery/#blockout-to-shot--recorded"]').click();
      await page.locator('#blockout-to-shot--recorded[open] .sample-top').waitFor();
      assert.match(await page.locator('#blockout-to-shot--recorded h2').innerText(), /wind-up robot/);
      await fit();
      await page.locator('#blockout-to-shot--recorded a[href$="#result"]').click();
      await page.locator('details[open] #result').waitFor();
      assert(await page.getByRole('link', { name: 'Open recorded version', exact: false }).isVisible());
      await fit();
    }
    await page.goto(site + rankings + '#image-model-arena', { waitUntil: 'commit' });
    if (!scripts) await page.locator('#image-model-arena.archived-result').click();
    await page.waitForURL(site + '/guide/examples/image-model-arena#result');
    assert(await page.locator('#result').isVisible());
    console.log(`${width}px: ${scripts ? guides.length + projects.length + ' guides, both searches and saved alternatives' : 'directories, gallery, first project and table without JavaScript'} passed`);
  } catch (e) {
    if (artifacts) {
      mkdirSync(artifacts, { recursive: true });
      await page.screenshot({ path: resolve(artifacts, `examples-pages-${width}.png`) }).catch(() => {});
    }
    throw new Error(`${width}px ${page.url()} ${[...failures, e.message].join(', ')}`, { cause: e });
  } finally {
    await context.close();
  }
}

try {
  const results = await Promise.allSettled([browse(1440, true), browse(320, true), browse(390, false)]);
  const failures = results.filter(r => r.status === 'rejected').map(r => r.reason.stack);
  assert.equal(failures.length, 0, failures.join('\n'));
} finally {
  await browser.close();
}

#!/usr/bin/env node
// Browse the generated examples under the production content policies.
// Local fixture requests only. Test the optional search and the static fallback.
import assert from 'node:assert/strict';
import { mkdirSync, existsSync, readdirSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { samples, articles, libraryWorkflows, root, read } from './lib/workflow-catalog.mjs';

const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT
  ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : 'playwright');
const browser = await chromium.launch({ executablePath: process.env.NANOODLE_CHROMIUM, headless: true });
const base = resolve(root, '..'), site = 'https://nanoodle.com';
const headers = read('../_headers');
const policy = path => {
  const row = headers.split('\n/' + path + '/*\n')[1]?.split('\n')[0].trim();
  assert.match(row, /^Content-Security-Policy:/);
  return { 'Content-Security-Policy': row.slice(row.indexOf(':') + 1).trim() };
};
const guideHeaders = policy('guide'), exampleHeaders = policy('examples');
const guides = readdirSync(resolve(base, 'guide')).filter(f => f.endsWith('.html'))
  .map(f => '/guide/' + (f === 'index.html' ? '' : f.slice(0, -5)));
const projects = [...samples.map(s => s.slug), 'iron-verdict'];
const artifacts = process.env.NANOODLE_SMOKE_ARTIFACTS;

async function browse(width, scripts) {
  const failures = [];
  const context = await browser.newContext({ javaScriptEnabled: scripts,
    viewport: { width, height: width < 600 ? 780 : 960 },
    isMobile: width < 600, hasTouch: width < 600, reducedMotion: 'reduce' });
  await context.route('**/*', route => {
    const req = route.request(), u = new URL(req.url());
    let path = resolve(base, '.' + u.pathname + (u.pathname.endsWith('/') ? 'index.html' : ''));
    if (!extname(path)) path += '.html';
    if (u.origin !== site || req.method() !== 'GET' || !path.startsWith(base + sep) || !existsSync(path)) {
      failures.push(req.method() + ' ' + u.origin + u.pathname);
      return route.abort();
    }
    const headers = extname(path) === '.html'
      ? u.pathname.startsWith('/guide/') ? guideHeaders : exampleHeaders : {};
    return route.fulfill({ path, headers });
  });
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
        // Force lazy images on the individual guides. Keep the long gallery lazy.
        if (!expand && !el.complete) continue;
        if (!expand && el.loading === 'lazy' && !el.naturalWidth) continue;
        if (expand) el.loading = 'eager';
        let timer;
        try {
          await Promise.race([el.decode(), new Promise((_, fail) => { timer = setTimeout(fail, 7000); })]);
        } catch { errors.push(el.getAttribute('src')); }
        finally { clearTimeout(timer); }
      }
      const { clientWidth, scrollWidth } = document.documentElement;
      if (scrollWidth > clientWidth + 1 || clientWidth > innerWidth + 1) {
        errors.push('horizontal overflow ' + scrollWidth + ' / ' + clientWidth);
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
  try {
    await visit('/examples/library/');
    const library = '.wf-card';
    assert.equal(await visible(library), libraryWorkflows.length);
    assert.equal(await page.locator('#wf-filters').isVisible(), scripts);
    if (scripts) {
      const search = page.locator('#wf-search');
      await search.fill('HYPER3D  mesh');
      assert.equal(await visible('#mesh-diet'), 1);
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
    }
    await page.locator('#mesh-diet summary').click();
    assert.equal(await visible('#mesh-diet a[download]'), 1);
    await fit();
    await visit('/guide/field-notes/#fox-beach');
    assert.equal(await visible(library), articles.length);
    await page.locator('#fox-beach summary').click();
    assert.equal(await page.locator('#fox-beach .wf-open').getAttribute('href'), '/#field=fox-beach');
    assert.equal(await visible('#fox-beach a[download]'), 1);
    await fit();
    await visit('/guide/examples/');
    assert.equal(await visible('.howto-card'), projects.length);
    await page.locator('a[href="/guide/examples/slice-3d"].howto-card').click();
    await page.locator('.input-list').waitFor({ state: 'visible' });
    assert.match(await page.locator('.cta .primary').getAttribute('href'), /^https:\/\/nanoodle\.com\/#g=/);
    await fit(true);
    if (scripts) {
      const paths = [...guides, ...projects.map(s => '/guide/examples/' + s)];
      for (const [i, path] of paths.entries()) {
        if (i && i % 15 === 0) console.log(width + 'px: ' + i + ' guide pages opened');
        await visit(path, true);
      }
    }
    await visit('/examples/gallery/');
    await page.locator('summary').first().click();
    assert.equal(await visible('.directory-list li'), samples.length);
    if (scripts) {
      await page.locator('#workflow-search').fill('mesh diet');
      assert.equal(await visible('.directory-list li'), 1);
      await page.locator('#workflow-type').selectOption('audio');
      assert.equal(await visible('.directory-list li'), 0);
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
    console.log(`${width}px: ${scripts ? guides.length + projects.length + ' guides, both searches and saved alternatives' : 'both directories, gallery and first project without JavaScript'} passed`);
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

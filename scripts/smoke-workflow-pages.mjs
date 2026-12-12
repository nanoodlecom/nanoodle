#!/usr/bin/env node
// Browse the generated examples under the production content policies.
// Local fixture requests only. Test the optional search and the static fallback.
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { samples, articles, libraryWorkflows, beforeRunning } from './lib/workflow-catalog.mjs';

import { base, site, serveExamples } from './lib/static-example-page.mjs';

const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT
  ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : 'playwright');
const browser = await chromium.launch({ executablePath: process.env.NANOODLE_CHROMIUM, headless: true });
const guides = readdirSync(resolve(base, 'guide')).filter(f => f.endsWith('.html'))
  .map(f => '/guide/' + (f === 'index.html' ? '' : f.slice(0, -5)));
const projects = [...samples.map(s => s.slug), 'iron-verdict'];
const artifacts = process.env.NANOODLE_SMOKE_ARTIFACTS;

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
          if (!getComputedStyle(link).textDecorationLine.includes('underline')) {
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
  try {
    await visit('/examples/library/');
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
      await table.press('ArrowRight', {delay:80});
      // Poll from the test process. Page timers do not run with scripting off.
      const moved = () => table.evaluate(el => el === document.activeElement && el.scrollLeft > 0);
      const deadline = Date.now() + 5000;
      while (!await moved() && Date.now() < deadline) await new Promise(done => setTimeout(done, 50));
      assert(await moved(), 'ArrowRight should scroll the focused table');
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

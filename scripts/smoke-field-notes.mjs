#!/usr/bin/env node
// Optional live check for public articles. Keep this separate from the offline
// editor tests. A site outage should not block unrelated changes to the app.
//   node scripts/smoke-field-notes.mjs [--play] [--desktop] [slug ...]
// See CONTRIBUTING.md for browser setup and the scope of the checks.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { articles, samples, libraryWorkflows, openWorkflow } from './lib/workflow-catalog.mjs';

const args = new Set(process.argv.slice(2));
const playback = args.delete('--play');
const desktop = args.delete('--desktop');
const notes = args.size ? articles.filter(a => args.has(a.slug)) : articles;
for (const slug of args) assert(notes.some(a => a.slug === slug), 'Unknown field note ' + slug);
assert(notes.length, 'No field notes');
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT
  ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : 'playwright');
const origin = 'https://nanoodle.com';
const publisher = 'https://subnano.ai';
const media = new Set([origin, 'https://media.nanoodle.com', 'https://wrjtxwhfkvunmtkpjfkz.supabase.co']);
const browser = await chromium.launch({ executablePath: process.env.NANOODLE_CHROMIUM, args: ['--mute-audio'] });
const files = new Map(libraryWorkflows.map(w => [w.href, w.file]));
for (const s of samples) files.set('/#example=' + s.slug, 'gallery/' + openWorkflow(s).workflow);

// The editor loads its own two sample files. The standalone download
// carries them inline, so opening the JSON also works before a site deploy.
const release = 'https://media.nanoodle.com/subnano/2026-12-14-grimpack-v2/';
const portable = 'https://nanoodle.com/grimpack-v2/grimpack-v2.noodle-graph.json';
function destinations({ copy, href, file, slug }) {
  if (slug === 'grimpack-v2') return [origin + href, portable, copy.game,
    copy.game + '?mode=vigil&seed=255', release + 'launch.mp4'];
  if (copy.variants) return copy.variants.map(id => origin + '/examples/gallery/#' + id);
  const path = file || files.get(href);
  assert(path && href, 'No download for ' + copy.title);
  return [origin + href, origin + '/examples/' + path];
}

// Some posts linked the complete graph before the editor had a named
// field note. Both the visible link and the public download must still
// contain exactly the graph whose guide was reviewed.
async function checkPublishedGraph(page, { slug, copy }, links) {
  const { url, sha256 } = copy.published;
  assert.match(url, /^https:\/\/media\.nanoodle\.com\/subnano\/[a-z0-9-]+\/graph\.json$/);
  assert(links.includes(url), 'Missing original download');
  const bytes = readFileSync(new URL('./fixtures/subnano/' + slug + '.json', import.meta.url));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sha256);
  const prefix = origin + '/#g=';
  const shares = links.filter(href => href.startsWith(prefix));
  assert.equal(shares.length, 1, 'Expected one portable workflow');
  const payload = Buffer.from(shares[0].slice(prefix.length), 'base64url');
  assert(gunzipSync(payload, { maxOutputLength: bytes.length }).equals(bytes), 'Published editor link changed');
  const file = await page.request.get(url, { maxRedirects: 0 });
  assert.equal(file.status(), 200, url);
  assert((await file.body()).equals(bytes), 'Published JSON changed');
}

async function checkKnightDownload(page, graph) {
  const response = await page.request.get(portable, { maxRedirects: 0 });
  assert.equal(response.status(), 200, portable);
  assert.match(response.headers()['content-type'], /^application\/json\b/i);
  const saved = await response.json();
  for (const [id, field, type] of [['actor', 'model', 'model/gltf-binary'], ['glass', 'image', 'image/png']]) {
    const file = graph.nodes.find(n => n.id === id).fields[field];
    const data = saved.nodes.find(n => n.id === id).fields;
    const encoded = readFileSync(new URL('../' + file, import.meta.url)).toString('base64');
    assert(data[field] === 'data:' + type + ';base64,' + encoded, 'Wrong embedded asset for ' + id);
    data[field] = file;
  }
  assert.deepEqual(saved, graph, 'Download differs from the editor workflow');
}

async function playClips(page, urls) {
  for (const [i, url] of urls.entries()) {
    const label = `Clip ${i + 1} at ${url}`;
    const button = page.locator('article button:visible').filter({ hasText: /Play video/i }).first();
    await button.click();
    // A plain GET can succeed when a cross-site <video> is still blocked.
    const result = await page.waitForFunction(src => {
      const v = [...document.querySelectorAll('article video')].find(el => el.src === src || el.currentSrc === src);
      if (!v) return false;
      if (v.error) return v.error.message || 'Media error ' + v.error.code;
      if (v.videoWidth && v.currentTime > 0) {
        v.pause();
        return 'playing';
      }
      return false;
    }, url);
    assert.equal(await result.jsonValue(), 'playing', label);
  }
}

async function inspect(page, note) {
  const url = note.copy.url;
  assert(/^https:\/\/subnano\.ai\/@nano_maxi\/[a-z0-9-]+$/.test(url), 'Unexpected article URL ' + url);
  const response = await page.goto(url, { waitUntil: 'domcontentloaded' });
  assert.equal(response?.status(), 200, url);
  await page.locator('article a[href^="https://nanoodle.com/"]').first().waitFor({ state: 'attached' });
  await page.evaluate(() => document.fonts.ready);
  const article = page.locator('article').first();
  // Subnano renders the links first. Its client adds the inline player
  // after page load, which can also change the article's mobile layout.
  const buttons = article.locator('button:visible').filter({ hasText: /Play video/i });
  const clips = await article.getByRole('link', { name: 'Open video', exact: true }).count();
  if (clips) await buttons.nth(clips - 1).waitFor({ state: 'visible' });
  const data = await article.evaluate(a => {
    const links = [...a.querySelectorAll('a[href]')].filter(el => el.getClientRects().length && el.innerText.trim());
    return {
      title: a.querySelector('h1')?.innerText.trim(),
      headings: [...a.querySelectorAll('h1,h2,h3')].map(el => el.innerText.trim()),
      links: links.map(el => el.href),
      clips: links.filter(el => el.innerText.trim() === 'Open video').map(el => el.href),
      wide: document.documentElement.scrollWidth > innerWidth + 1 || [...a.querySelectorAll('table')].some(t =>
        t.parentElement.scrollWidth > t.parentElement.clientWidth + 1),
    };
  });
  assert(data.title && data.headings.filter(h => h === data.title).length === 1, 'Missing or repeated title');
  assert.equal(data.title, note.copy.articleTitle, 'Refresh the searchable title for ' + note.slug);
  assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), url, 'Wrong canonical URL');
  assert(!data.wide, 'Page or table needs horizontal scrolling');
  if (note.copy.published) await checkPublishedGraph(page, note, data.links);
  else for (const link of destinations(note)) assert(data.links.includes(link), 'Missing visible link to ' + link);
  assert(!data.clips.some(src => !media.has(new URL(src).origin)), 'Unexpected video host');
  assert.equal(await buttons.count(), data.clips.length, 'Play buttons and video links disagree');
  // The author header and purchase card have their own avatars.
  const pictures = article.locator('.post-content img');
  const count = await pictures.count();
  assert(count || data.clips.length, 'Missing article media');
  for (let i = 0; i < count; i++) {
    const image = pictures.nth(i);
    assert((await image.getAttribute('alt'))?.trim(), 'Missing image description');
    if (playback) {
      await image.scrollIntoViewIfNeeded();
      await image.evaluate(el => Promise.race([
        el.decode(),
        new Promise((_, reject) => setTimeout(() => reject(Error('Image decode timeout')), 30000)),
      ]));
    }
  }
  if (playback && note.slug === 'grimpack-v2') await checkKnightDownload(page, note.graph);
  if (playback) await playClips(page, data.clips);
  return `${data.clips.length} videos, ${count} images`;
}

const failures = [];
try {
  const context = await browser.newContext({
    viewport: desktop ? { width: 1440, height: 960 } : { width: 390, height: 844 },
    isMobile: !desktop, hasTouch: !desktop, locale: 'en-US', serviceWorkers: 'block',
  });
  if (playback) {
    const test = await context.newPage();
    const h264 = await test.evaluate(() =>
      document.createElement('video').canPlayType('video/mp4; codecs="avc1.640028"'));
    await test.close();
    assert(h264, 'Use NANOODLE_CHROMIUM to select a browser with H.264 playback, or omit --play');
  }
  // A clean signed-out browser, static page assets and public media only.
  // Routing disables the browser cache. Reuse immutable Nuxt bundles within this run.
  const bundles = new Map();
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (!['GET', 'HEAD'].includes(req.method())) return route.abort();
    if (url.origin === publisher) {
      if (req.method() === 'GET' && url.pathname.startsWith('/_nuxt/')
          && ['script', 'stylesheet', 'font'].includes(req.resourceType())) {
        if (!bundles.has(req.url())) {
          const response = await route.fetch({ maxRetries: 2, maxRedirects: 0 }).catch(() => null);
          if (!response?.ok()) return route.continue();
          bundles.set(req.url(), response);
        }
        return route.fulfill({ response: bundles.get(req.url()) });
      }
      return route.continue();
    }
    if (media.has(url.origin) && (req.resourceType() === 'image' || (playback && req.resourceType() === 'media'))) {
      return route.continue();
    }
    return route.abort();
  });
  for (const note of notes) {
    const page = await context.newPage();
    try {
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      const summary = await inspect(page, note);
      assert.deepEqual(errors, [], 'Page script failed');
      console.log('✓', note.slug, summary);
    } catch (error) {
      console.error('✗', note.slug, error.message.split('\n')[0]);
      failures.push(note.slug);
    } finally { await page.close(); }
  }
  await context.unrouteAll({ behavior: 'wait' });
} finally { await browser.close(); }
console.log(`${notes.length} field notes, ${failures.length} failures (${desktop ? 'desktop' : 'phone'}, ${playback ? 'with playback' : 'links and layout'})`);
if (failures.length) process.exitCode = 1;

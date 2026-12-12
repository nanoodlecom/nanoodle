#!/usr/bin/env node
// Check the original files and the native controls on static hosting without
// byte ranges. Never use a network service or start a generation.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkPlayback } from './lib/recording-check.mjs';
import { samples } from './lib/workflow-catalog.mjs';
import { site, serveExamples } from './lib/static-example-page.mjs';

const playwright = await import(process.env.NANOODLE_PLAYWRIGHT
  ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : 'playwright');
const engine = process.env.NANOODLE_TEST_BROWSER || 'chromium';
assert(['chromium', 'firefox', 'webkit'].includes(engine));
const browser = await playwright[engine].launch({
  executablePath: engine === 'chromium' ? process.env.NANOODLE_CHROMIUM : undefined, headless: true,
});
const artifacts = process.env.NANOODLE_SMOKE_ARTIFACTS;
const gallery = '/examples/gallery/';
const guides = samples.map(s => '/guide/examples/' + s.slug);

async function checkPages(width, paths, scripts) {
  const phone = width < 600;
  const ctx = await browser.newContext({ viewport: {width, height: phone ? 844 : 920},
    javaScriptEnabled: scripts, ...(engine === 'firefox' ? {} : {isMobile: phone}), hasTouch: phone });
  const failures = [], requests = [], files = [];
  await serveExamples(ctx, failures, requests);
  const page = await ctx.newPage();
  page.on('pageerror', e => failures.push(e.message));
  try {
    for (const path of paths) {
      await page.goto(site + path, {waitUntil: 'load'});
      await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
      const clips = page.locator('figure video, figure audio');
      const count = await clips.count();
      assert.equal(await page.locator('.recording button').count(), scripts ? count : 0, path);
      assert.deepEqual(requests, [], path + ' downloaded media before Play');
      for (let i = 0; i < count; i++) {
        const clip = clips.nth(i);
        const file = await clip.evaluate(el => {
          const url = el.querySelector('source').src;
          if (el.closest('figure').querySelector('a[download]').href !== url) throw new Error('Download does not match the preview');
          return new URL(url).pathname;
        });
        assert(file.startsWith(gallery));
        files.push(file);
        if (scripts) {
          const button = clip.locator('..').getByRole('button', {name: /^Play (video|audio)/});
          // Center before tapping. A gallery can span hundreds of screens,
          // and the touch target must be clear of the sticky header.
          await button.evaluate(async el => {
            el.scrollIntoView({ block: 'center', behavior: 'instant' });
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            const box = el.getBoundingClientRect();
            if (box.height < 44 || document.elementFromPoint(box.x + box.width/2, box.y + box.height/2) !== el)
              throw new Error('Play control obscured');
            if (el.previousElementSibling.tagName === 'VIDEO' && !(Number(getComputedStyle(el).zIndex) > 0))
              throw new Error('Play needs to sit above the native poster');
          });
          if (i === 0) {
            await button.focus();
            await button.press('Enter');
          } else if (phone) await button.tap();
          else await button.click();
          assert.equal(await clip.evaluate(checkPlayback, file), file);
          assert.deepEqual(requests.splice(0), [file], file + ' should be read once');
        } else {
          assert(await clip.evaluate(el => el.controls && el.preload === 'none'), file);
        }
        if (files.length % 15 === 0) console.log(`${width}px ${engine}: ${files.length} ${scripts ? 'played' : 'native controls'}`);
      }
      assert.deepEqual(failures, []);
    }
    return files.sort();
  } catch (error) {
    if (artifacts) {
      mkdirSync(artifacts, {recursive:true});
      await page.screenshot({path:resolve(artifacts, `recording-${engine}-${width}.png`)}).catch(() => {});
    }
    throw new Error(`${page.url()} recording ${files.at(-1)}: ${error.message}`, {cause:error});
  } finally {
    await ctx.close();
  }
}

try {
  const originals = await checkPages(390, [gallery], false);
  assert(originals.length > 0);
  assert.deepEqual(await checkPages(390, [gallery], true), originals);
  assert.deepEqual(await checkPages(1440, guides, true), originals);
  console.log(`✓ ${engine}: ${originals.length} recordings start, seek and replay in the gallery and guides`);
} finally {
  await browser.close();
}

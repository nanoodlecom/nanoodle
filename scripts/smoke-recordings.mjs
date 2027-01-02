#!/usr/bin/env node
// Check the original files and the native controls on static hosting without
// byte ranges. Never use a network service or start a generation.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkPlayback } from './lib/recording-check.mjs';
import { archivedGallery, reruns, samples } from './lib/workflow-catalog.mjs';
import { recordings, localPreviews, readCues } from './lib/recording-notes.mjs';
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

// Run this in the actual player after the switch to an in-memory source.
// A linked VTT alone doesn't guarantee the browser can parse and show it.
async function checkCaptions(el) {
  const track = el.querySelector('track');
  const until = async (test, message) => {
    const deadline = performance.now() + 10000;
    while (!test()) {
      if (track.readyState === 3 || performance.now() > deadline) {
        const active = track.track.activeCues?.[0];
        const info = { seeking: el.seeking, readyState: el.readyState, active: active ? [active.startTime, active.endTime] : null };
        throw new Error(message + ' at ' + el.currentTime + 's, track state ' + track.readyState + ' ' + JSON.stringify(info));
      }
      await new Promise(resolve => setTimeout(resolve, 30));
    }
  };
  track.track.mode = 'showing';
  await until(() => track.readyState === 2 && track.track.cues?.length, 'No English captions');
  const cues = Array.from(track.track.cues);
  for (const cue of new Set([cues[0], cues.at(-1)])) {
    el.currentTime = (cue.startTime + cue.endTime) / 2;
    await until(() => !el.seeking && track.track.activeCues?.[0] === cue, 'Caption did not become active');
  }
  return cues.map(c => ({start: Math.round(c.startTime * 1000), end: Math.round(c.endTime * 1000), text: c.text.replaceAll('\n', ' ')}));
}

// Lazy photos above the voice track used to push Play off the
// phone screen. Hold them back until the user has scrolled to the button.
async function openSlowGallery(page, release) {
  try {
    await page.goto(site + gallery, {waitUntil: 'domcontentloaded'});
    const voice = page.locator('#creator-ad .audio-player:has(source[src="creator-ad/voice.mp3"]) button');
    const measure = move => voice.evaluate(async (el, move) => {
      const sample = el.closest('#creator-ad');
      if (move) {
        sample.querySelectorAll('details').forEach(d => { d.open = true; });
        // WebKit can defer document.fonts.ready until the page loads.
        // Wait for the fonts in use without waiting for the held images.
        el.getBoundingClientRect();
        await Promise.all([...document.fonts].filter(f => f.status === 'loading').map(f => f.loaded));
        const photos = sample.querySelectorAll('.other-outputs img');
        if (![...photos].some(img => !img.complete)) throw new Error('Expected delayed photos');
        el.scrollIntoView({block: 'center', behavior: 'instant'});
      } else {
        await Promise.all([...sample.querySelectorAll('img')].map(img => {
          img.loading = 'eager';
          return img.decode();
        }));
      }
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      return el.getBoundingClientRect().top - sample.getBoundingClientRect().top;
    }, move);
    const before = await measure(true);
    release();
    const after = await measure(false);
    assert(Math.abs(after - before) < 1, 'Late images moved Play by ' + (after - before) + 'px');
    await page.waitForLoadState('load');
  } finally {
    release();
  }
}

async function checkPages(width, paths, scripts) {
  const phone = width < 600;
  const ctx = await browser.newContext({ viewport: {width, height: phone ? 844 : 920},
    javaScriptEnabled: scripts, ...(engine === 'firefox' ? {} : {isMobile: phone}), hasTouch: phone });
  const failures = [], requests = [], files = [];
  const slow = scripts && paths.includes(gallery);
  const {promise: images, resolve: release} = Promise.withResolvers();
  const photos = ['product', 'creator', 'selfie-frame'].map(name => gallery + 'creator-ad/' + name + '.webp');
  const delay = path => photos.includes(path) ? images : undefined;
  await serveExamples(ctx, failures, requests, slow ? delay : undefined);
  const page = await ctx.newPage();
  page.on('pageerror', e => failures.push(e.message));
  try {
    for (const path of paths) {
      if (slow && path === gallery) await openSlowGallery(page, release);
      else await page.goto(site + path, {waitUntil: 'load'});
      await page.evaluate(() => document.querySelectorAll('details').forEach(d => { d.open = true; }));
      if (path === gallery) {
        assert.equal(await page.locator('.playable iframe').count(), 0, 'Opening recording notes started a game');
      }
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
        const note = recordings[file.slice(gallery.length)];
        assert(note, file);
        const cues = note.captions ? readCues(note.captions) : [];
        const href = note.captions ? gallery + note.captions : null;
        const text = await clip.evaluate(el => {
          const box = el.closest('figure').querySelector('figcaption .recording-notes');
          const title = box.querySelector('summary');
          const label = title.getAttribute('aria-label');
          if (!title.textContent || !label?.startsWith(title.textContent + ' · ')) throw new Error('Missing recording title');
          if (title.getBoundingClientRect().height < 44 || box.scrollWidth > box.clientWidth + 1) throw new Error('Clipped recording notes');
          return {
            description: box.querySelector('p').textContent,
            lines: [...box.querySelectorAll('li')].map(li => [li.querySelector('time').dateTime, li.querySelector('span').textContent]),
            tracks: [...el.querySelectorAll('track')].map(t => [t.getAttribute('src'), t.kind, t.srclang, t.label]),
            captions: box.querySelector('a[download]')?.getAttribute('href') ?? null,
          };
        });
        assert.deepEqual(text, {
          description: note.description, lines: cues.map(c => ['PT' + c.start / 1000 + 'S', c.text]),
          tracks: href ? [[href, 'captions', 'en', 'English']] : [], captions: href,
        }, file);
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
          if (href) assert.deepEqual(await clip.evaluate(checkCaptions), cues, href);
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

// The practice guides use the same player as the gallery. The first-run
// film and speech live at the site root and each loads only on request.
async function checkPracticeGuides(width, scripts) {
  const phone = width < 600;
  const ctx = await browser.newContext({ viewport: {width, height: phone ? 844 : 920},
    javaScriptEnabled: scripts, ...(engine === 'firefox' ? {} : {isMobile: phone}), hasTouch: phone });
  const failures = [], requests = [];
  try {
    await serveExamples(ctx, failures, requests);
    const page = await ctx.newPage();
    page.on('pageerror', e => failures.push(e.message));
    await page.goto(site + '/guide/last-crossing');
    const crops = await page.locator('.covers img').evaluateAll(images => images.map(img => {
      const style = getComputedStyle(img);
      return [img.getAttribute('src'), img.naturalWidth, img.clientWidth === img.clientHeight,
        style.objectFit, style.objectPosition];
    }));
    assert.deepEqual(crops, ['50%', '78%'].map(x => ['/demo-sample.jpg', 1140, true, 'cover', x + ' 50%']),
      'the cover guide shows the same print at the initial and edited positions');
    assert.deepEqual(requests, [], 'Starter loaded before Play');
    for (const [kind, file] of [['video', '/demo-sample.mp4'], ['audio', '/demo-narration.mp3']]) {
      const clip = page.locator('figure ' + kind);
      assert.equal(await clip.locator('source').getAttribute('src'), file);
      if (!scripts) {
        assert(await clip.evaluate(el => el.controls && el.preload === 'none'), file);
        continue;
      }
      const play = clip.locator('..').getByRole('button', {name: new RegExp('^Play ' + kind)});
      if (phone) await play.tap();
      else await play.press('Enter');
      assert.equal(await clip.evaluate(checkPlayback, file), file);
      assert.deepEqual(requests.splice(0), [file], file + ' should be read once');
    }
    assert.deepEqual(failures, []);
    await page.goto(site + '/guide/local-edits');
    assert.deepEqual(requests, [], 'Preview loaded before Play');
    assert.equal(await page.locator('figure video').count(), 3);
    for (const {name, src} of localPreviews) {
      const path = 'local-edits/' + name;
      const file = gallery + path + '.mp4';
      const clip = page.locator('figure video').filter({ has: page.locator('source[src="' + file + '"]') });
      const figure = clip.locator('xpath=ancestor::figure[1]');
      assert.equal(await figure.getByRole('link', {name:'Save the preview'}).getAttribute('href'), file);
      const notes = figure.locator('details.recording-notes');
      await notes.locator('summary').click();
      const cues = readCues(path + '.en.vtt');
      assert.equal(await notes.locator('p').innerText(), recordings[src].description);
      assert.deepEqual(await notes.locator('li span').allTextContents(), cues.map(c => c.text));
      assert.equal(await notes.locator('a[download]').getAttribute('href'), gallery + path + '.en.vtt');
      await notes.locator('summary').click();
      assert.equal(await clip.locator('track[kind=captions][srclang=en]').getAttribute('src'), gallery + path + '.en.vtt');
      assert(await clip.getAttribute('aria-label'));
      if (!scripts) {
        assert(await clip.evaluate(el => el.controls && el.preload === 'none'), file);
        continue;
      }
      const button = figure.getByRole('button', {name: /^Play video/});
      await button.evaluate(b => b.scrollIntoView({block: 'center', behavior: 'instant'}));
      if (phone) await button.tap();
      else await button.click();
      assert.equal(await clip.evaluate(checkPlayback, file), file);
      assert.deepEqual(await clip.evaluate(checkCaptions), cues, file);
      assert(Math.abs(await clip.evaluate(el => el.duration) - cues.at(-1).end / 1000) < .1, file);
      assert.deepEqual(requests.splice(0), [file], file + ' should be read once');
    }
    const sounds = {'train-cut':3, 'train-sentence':4.4, 'local-media/rain-loop':1.011, 'local-media/rain-tail':1.011};
    assert.equal(await page.locator('figure audio').count(), Object.keys(sounds).length);
    for (const [name, seconds] of Object.entries(sounds)) {
      const sound = page.locator('figure audio[src="/guide/' + name + '.wav"]');
      assert(await sound.evaluate(el => el.controls && el.preload === 'none' && !!el.getAttribute('aria-label')), name);
      if (!scripts) continue;
      const duration = await sound.evaluate(async el => {
        const started = new Promise(resolve => el.addEventListener('timeupdate', () => {
          if (el.currentTime > .04) resolve();
        }));
        await Promise.race([Promise.all([el.play(), started]), new Promise((_, reject) =>
          setTimeout(() => reject(Error('Failed to play ' + el.src)), 10000))]);
        el.pause();
        return el.duration;
      });
      assert(Math.abs(duration - seconds) < .01, name + ' duration ' + duration);
    }
    assert.deepEqual(failures, []);
    console.log(`${width}px ${engine}: starter film and voice, 3 practice previews and 4 sound comparisons (${scripts ? 'playback' : 'native controls'})`);
  } finally {
    await ctx.close();
  }
}

try {
  await checkPracticeGuides(390, false);
  for (const width of [390, 1440]) await checkPracticeGuides(width, true);
  const originals = await checkPages(390, [gallery], false);
  assert(originals.length > 0);
  // Unlisted recordings and variations keep the player and notes on the original guide.
  const unlisted = archivedGallery.map(({sample}) => '/guide/examples/' + sample.slug);
  const archived = await checkPages(390, unlisted, false);
  assert.deepEqual(archived, archivedGallery.flatMap(({sample}) =>
    [sample, ...(sample.alternates || []), ...(reruns[sample.slug] ? [reruns[sample.slug]] : [])])
    .flatMap(take => take.outputs)
    .filter(o => ['audio', 'video'].includes(o.kind)).map(o => gallery + o.src).sort());
  assert.deepEqual([...originals, ...archived, ...localPreviews.map(p => gallery + p.src)].sort(),
    Object.keys(recordings).map(src => gallery + src).sort());
  assert.deepEqual(await checkPages(390, [gallery], true), originals);
  assert.deepEqual(await checkPages(390, unlisted, true), archived);
  assert.deepEqual(await checkPages(1440, [...guides, ...unlisted], true), [...originals, ...archived].sort());
  console.log(`✓ ${engine}: ${originals.length} gallery and ${archived.length} archived recordings start, seek and replay with matching notes and captions`);
} finally {
  await browser.close();
}

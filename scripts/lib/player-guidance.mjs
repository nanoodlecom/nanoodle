import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { durationOf } from './recording-check.mjs';
import { edits } from './practice.mjs';
import { root, read, json, cards as teaching, otherWorkflows } from './workflow-catalog.mjs';
import { greetingTutorial, foxTutorial, writerTutorial } from './workflow-tutorial.mjs';
import { loadEngine } from '../play-engine.mjs';

const local = 'Runs on this device. No model charge.';
const endpoint = 'Check the custom endpoint URL before sending data.';
const editor = '3D generation runs in the editor. Use a 3D input to build an app with an uploaded model.';
const packed = data => gzipSync(JSON.stringify(data)).toString('base64url');
const frame = page => page.frameLocator('#appframe');
const motionApps = ['moon-jelly', 'particle-backdrop', 'direct-a-sprite'];
const gameApps = ['idea-to-playable-game', 'build-a-3d-game', 'game-video'];
const runnerGuide = read('../guide/run-headless.html').split('id="media-runner"')[1]?.split('</section>')[0];
const depthSettings = [
  { model: 'microsoft/moge-3', modelOpts: { num_refinement_steps: 2, resolution_level: 7 } },
  { shiftX: 18, shiftY: -4, fps: 12, frames: 30 },
];

// Simulate a saved photo and depth map alongside the settings the CLI needs.
function depthGraph() {
  const image = 'data:image/png;base64,' + readFileSync(resolve(root, '../favicon-16.png')).toString('base64');
  return { v: 1, nodes: [
    { id: 'photo', type: 'upload', name: 'Photo', fields: { image } },
    { id: 'map', type: 'model3d', fields: { ...depthSettings[0], image } },
    { id: 'film', type: 'depthshift', fields: { ...depthSettings[1], depth: image } },
  ], links: [
    { id: 'source', from: { node: 'photo', port: 'image' }, to: { node: 'map', port: 'image' } },
    { id: 'still', from: { node: 'photo', port: 'image' }, to: { node: 'film', port: 'image' } },
    { id: 'depth', from: { node: 'map', port: 'depth' }, to: { node: 'film', port: 'depth' } },
  ] };
}

// Playwright can lose the app's frame when Firefox opens or reloads a page. The
// app is on screen, but its frame never answers. Load the page again only then.
// A frame that answers without the app is a real failure, which the test reports.
export async function keepAppFrame(load) {
  for (let left = 3; ; left--) {
    const page = await load();
    if (!left || page.context().browser().browserType().name() !== 'firefox') return page;
    if (await frame(page).locator('#app-output').waitFor({ state: 'attached', timeout: 10000 }).then(() => true, () => false)) return page;
    const answers = await Promise.race([
      page.frames().find(f => f.parentFrame())?.evaluate(() => true).catch(() => false),
      new Promise(done => setTimeout(done, 5000, false)),
    ]);
    if (answers) return page;
    console.log('Firefox: the app frame does not answer. Loading the page again.');
  }
}

// A matching, freshly sliced sheet should reach the renderer without a
// second PNG decode per pose. Count real requests in this disposable page.
// The regular decoder stays available so a miss gives an actionable count.
export function countPoseReads() {
  window.poseReads = 0;
  window.DecompressionStream = class extends window.DecompressionStream {
    constructor(format) {
      super(format);
      if (format === 'deflate') window.poseReads++;
    }
  };
}

// Exercise the actual Copy handlers without touching a system clipboard.
// Even with a synthetic signed-in credential, only the portable graph
// belongs in a command. The form may have unsaved edits and private uploads.
async function checkCommands(page, graph, needs, slug) {
  const more = page.locator('#barmore'), button = page.locator('#agentbtn');
  // Shared apps keep Agent visible on a phone. A creator's workspace
  // has more actions and still puts it in the overflow menu.
  const inMenu = await more.isVisible() && !await button.isVisible();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.copied = text; } } });
    localStorage.setItem('ngpt_key', 'fake-credential-for-copy-test');
  });
  if (inMenu) await more.click();
  await button.click();
  const mode = page.locator('#agentmode');
  const copy = page.locator('#agentcopy');
  await mode.waitFor();
  await page.locator('#agentcopy:enabled').waitFor();
  assert.equal(await mode.inputValue(), needs.local ? 'run' : 'inspect');
  assert(await mode.locator('option[value="run"]').isEnabled(), slug + ' must support Run');
  const stepChoices = page.locator('#agentstepchoices');
  if (!needs.local) assert(await page.locator('#agentsteps').isHidden(), slug + ' inspect must not offer files');
  // Fold Check feeds an image to Decide, which uses FFmpeg in the CLI.
  const media = ['slice-3d', 'grimpack-v2', 'moon-scout', 'pip-radio', 'photo-to-video', 'product-photo-to-hero-ad', 'product-shot-to-3d',
    'fox-view', 'fold-check', 'depth-shift', ...motionApps, ...gameApps, ...edits.map(edit => edit.slug)].includes(slug);
  async function copied() {
    await copy.click();
    const text = await page.evaluate(() => window.copied);
    assert.equal(await page.locator('#agentraw').textContent(), text);
    assert.doesNotMatch(text, /NANOGPT_API_KEY|fake-credential|your-key|…|\n/);
    const command = text.match(/^(npx nanoodle@[\d.]+) (inspect|run) "https:\/\/nanoodle\.com\/play#a=([\w-]+)"(.*)$/);
    assert(command, slug + ' must use a pinned npm command');
    const [, runner, action, payload, args] = command;
    assert.equal(runner, 'npx nanoodle@0.34.1', slug);
    assert((await page.locator('#agentcmd').innerText()).startsWith(runner + ' ' + action));
    assert.equal(await page.locator('#agentmedia').isVisible(), media, slug);
    if (media) {
      const link = page.locator('#agentmedia a');
      assert.equal(await link.getAttribute('href'), '/guide/run-headless#media-runner');
      assert.equal(await link.innerText(), 'Runner requirements');
      assert(runnerGuide?.includes(runner), 'The guide must explain the same release');
    }
    const spec = JSON.parse(gunzipSync(Buffer.from(payload, 'base64url')));
    assert.equal(action, await mode.inputValue());
    const steps = g => Array.from(g.nodes, n => [n.id, n.type]);
    assert.deepEqual(steps(spec.graph), steps(graph), slug + ' copied steps');
    assert.deepEqual(spec.graph.links, structuredClone(graph.links));
    assert.equal(spec.samples, undefined);
    assert.equal(spec.files, undefined);
    for (const n of spec.graph.nodes) {
      const input = { upload: 'image', vupload: 'video', aupload: 'audio', mupload: 'model', dupload: 'document', endpoint: 'auth' }[n.type];
      if (input) assert.equal(n.fields[input], '', n.id);
    }
    if (slug === 'greeting' || slug === 'game-video') assert.deepEqual(spec.graph, graph);
    if (slug === 'product-shot-to-3d') assert.equal(spec.graph.nodes.find(n => n.id === 'm3').fields.model, 'tripo3d/v2.5');
    if (slug === 'depth-shift') {
      assert.deepEqual(spec.graph.nodes.slice(1).map(n => n.fields), depthSettings);
      assert.doesNotMatch(JSON.stringify(spec), /data:image/);
    }
    if (action === 'inspect') assert.equal(args, '');
    return args;
  }
  if (!needs.local) {
    await copied();
    await mode.selectOption('run');
  }
  const args = await copied();
  if (slug === 'greeting') assert.equal(args, '');
  if (slug === 'join-two-shots') assert.equal(args, ' --input "First shot=@video1.mp4" --input "Second shot=@video2.mp4"');
  if (slug === 'game-video') assert.equal(args, ' --input "Clip=@video1.mp4"');
  if (slug === 'slice-3d') assert.equal(args, ' --input "3D file=@model1.glb"');
  if (slug === 'product-shot-to-3d') assert.match(args, /--input "Teapot photo=@image1\.png"/);
  if (slug === 'pip-radio') {
    assert.match(args, /@model1\.glb"/);
    assert.match(args, /@audio1\.mp3"/);
  }
  if (slug === 'moon-scout') assert.doesNotMatch(args, /@(model|audio)/);
  if (slug === 'depth-shift') assert.equal(args, ' --input "Photo=@image1.png"');
  assert.equal(await page.locator('#agent3d').isVisible(), slug === 'fox-view');
  if (slug === 'product-photo-to-hero-ad') assert.match(args, /--input "mask\.image=@image1\.png"/);
  assert.equal(args.includes('--video-models video-models.json'), await page.locator('#agentvideo').isVisible());
  const hint = await page.locator('#agenthint').innerText();
  assert.equal(hint.includes('NANOGPT_API_KEY'), needs.models);
  assert.equal(hint.includes(endpoint), needs.endpoint);
  assert.equal(hint.includes('Runs locally'), needs.local);
  if (motionApps.includes(slug) || slug === 'game-video') assert.match(hint, /FFmpeg and ffprobe/);
  if (motionApps.includes(slug) || gameApps.includes(slug)) assert.match(hint, /Chrome or Chromium/);
  if (gameApps.includes(slug) || ['direct-a-sprite', 'moon-scout', 'pip-radio'].includes(slug)) assert.match(hint, /sandbox enabled/);
  const review = page.locator('#agentreview summary');
  await review.click();
  await page.locator('#agentraw').waitFor();
  await review.click();
  if (['greeting', 'named-inputs', 'fold-check'].includes(slug)) {
    await page.locator('#agentsteps summary').click();
    if (slug === 'greeting') {
      assert.deepEqual(await stepChoices.locator('label span').allTextContents(), ['First text', 'Second text']);
    }
    if (slug === 'named-inputs') {
      // Only plain IDs can go into the command. A name is display text.
      assert.deepEqual(await stepChoices.locator('label span').allTextContents(), ['Who & where?']);
      assert.deepEqual(await stepChoices.locator('code').allTextContents(), ['n2']);
    }
    const targets = slug === 'fold-check' ? ['paint', 'fix'] : ['n2'];
    const choices = await stepChoices.locator('input').evaluateAll(els => els.map(el => el.value));
    const used = new Set(graph.links.map(l => l.from.node));
    assert(choices.every(id => used.has(id)), slug + ' final results are already kept');
    for (const id of targets) {
      const box = stepChoices.locator('input[value="' + id + '"]');
      await box.focus();
      await box.press('Space');
      assert(await box.isChecked(), slug + ' ' + id);
      assert(await box.evaluate(el => el === document.activeElement), 'keep focus on the selected step');
    }
    const kept = await copied();
    assert.equal(kept, args + targets.map(id => ' --save-step ' + id).join(''));
    await mode.selectOption('inspect');
    assert.equal(await copied(), '');
    assert(await page.locator('#agentsteps').isHidden());
    await mode.selectOption('run');
    assert.equal(await copied(), kept);
    await page.keyboard.press('Escape');
    if (inMenu) await more.click();
    await button.click();
    if (!needs.local) await mode.selectOption('run');
    assert.equal(await copied(), args, 'do not carry a selection into a new panel');
    assert.equal(await stepChoices.locator(':checked').count(), 0);
  }
  if (slug === 'join-two-shots') assert(await page.locator('#agentsteps').isHidden(), 'no upload or final file choices');
  await page.locator('#agentmcp summary').click();
  const install = page.getByRole('group', { name: 'MCP install command' });
  assert(await install.locator('#agentmcpcmd').isVisible());
  await install.getByRole('button', { name: 'Copy' }).click();
  assert.equal(await page.evaluate(() => window.copied), 'claude mcp add nanoodle -- npx -y nanoodle-mcp --graphs ~/noodles');
  // Safari can leave focus on the body after a mouse click on Copy.
  if (slug === 'greeting' && process.platform !== 'darwin') await page.evaluate(() => {
    if (document.activeElement !== document.body) document.activeElement.blur();
  });
  const fits = await page.locator('#agentpop').evaluate(el =>
    el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().bottom <= innerHeight);
  assert(fits, slug + ' command panel');
  await page.keyboard.press('Escape');
  await page.locator('#agentpop').waitFor({ state: 'hidden' });
  assert(await (inMenu ? more : button).evaluate(el => document.activeElement === el));
  await page.evaluate(() => localStorage.removeItem('ngpt_key'));
}

// Follow an edited result from Share to the clipboard and each social
// link. A late response from a shortener must not undo the user's choice.
async function checkSharedResult(page, graph) {
  const more = page.locator('#barmore'), share = page.locator('#share');
  const mobile = await more.isVisible();
  await page.getByRole('main').waitFor();
  await page.getByRole('region', { name: /Customize this app/ }).waitFor();
  if (mobile) await more.click();
  await share.click();
  const dialog = page.getByRole('dialog', { name: 'Share this app' });
  const feedback = dialog.getByRole('status');
  const include = dialog.getByRole('checkbox', { name: 'Include sample results' });
  const hasFocus = el => el.evaluate(e => e === document.activeElement);
  await dialog.waitFor();
  assert(await hasFocus(dialog.locator('#sm-copy')));
  assert(await dialog.evaluate(el => el.matches(':modal')), 'Share keeps background controls out of the tab order');
  assert(await page.locator('#sm-edits').isVisible());
  assert(await include.isChecked());
  assert(await page.locator('#sm-preview').isHidden());
  assert(await dialog.evaluate(box => box.scrollWidth <= box.clientWidth + 1 &&
    box.getBoundingClientRect().bottom <= innerHeight + 1), 'Share panel fits the screen');

  async function checkLink(withSample) {
    const url = await dialog.locator('#sm-url').inputValue();
    const hash = new URL(url).hash;
    assert(hash.startsWith('#a='));
    const data = JSON.parse(gunzipSync(Buffer.from(hash.slice(3), 'base64url')));
    assert.deepEqual(data.graph, graph);
    assert.deepEqual(data.samples?.map(s => s.v), withSample ? ['Hello, everyone!'] : undefined);
    assert.equal(await page.evaluate(() => window.copied), url);
    const targets = await dialog.locator('a[data-soc]').evaluateAll(links => links.map(a => a.href));
    assert.equal(targets.length, 4);
    for (const href of targets) assert(decodeURIComponent(href).includes(url));
    assert.equal(await feedback.innerText(), withSample ? 'Copied with sample results.' : 'Copied without sample results.');
    return url;
  }

  const full = await checkLink(true);
  // Mock only this explicit click. All other requests still go through
  // the GET-only test router and the page is reloaded after this check.
  await page.evaluate(() => {
    const original = window.fetch;
    window.fetch = (url, options) => {
      if (url !== 'https://da.gd/shorten') return original(url, options);
      window.requestedLink = new URLSearchParams(options.body).get('url');
      return new Promise(resolve => {
        window.finishShortLink = () => resolve(new Response('https://example.invalid/stale'));
      });
    };
  });
  const shorten = dialog.locator('button[data-svc="dagd"]');
  await shorten.click();
  assert.equal(await page.evaluate(() => window.requestedLink), full);
  await include.press('Space');
  const bare = await checkLink(false);
  assert.notEqual(bare, full);
  await page.evaluate(() => window.finishShortLink());
  await shorten.filter({ hasText: 'da.gd' }).waitFor();
  assert.equal(await checkLink(false), bare);
  await include.check();
  assert.equal(await checkLink(true), full);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert(await hasFocus(mobile ? more : share));
  // With clipboard access denied, the fallback is a selectable URL.
  // In particular, a reload must not import a second copy of this app.
  const address = page.url();
  await page.evaluate(() => {
    navigator.clipboard.writeText = async () => { throw new Error('Clipboard disabled'); };
    document.execCommand = () => false;
  });
  if (mobile) await more.click();
  await share.click();
  await dialog.waitFor();
  assert.equal(await feedback.innerText(), 'Select the link above and copy it.');
  assert.equal(page.url(), address);
  await include.uncheck();
  await feedback.filter({ hasText: 'Select the link above and copy it.' }).waitFor();
  assert.equal(await dialog.locator('#sm-url').inputValue(), bare);
  assert.equal(page.url(), address);
  await page.mouse.click(4, 15);
  await dialog.waitFor({ state: 'hidden' });
  return { full, bare };
}

// Open exactly what the sender copied in a fresh context. Only the
// sample should change. The recipient still runs the saved greeting.
async function checkReceivedGreeting(open, { full, bare }) {
  for (const url of [bare, full]) {
    const name = url === bare ? 'without-sample' : 'with-sample';
    const page = await open('greeting-' + name, '/play' + new URL(url).hash);
    const app = frame(page);
    const sample = app.locator('#app-output .nd-sample');
    const run = app.locator('#app-run');
    await run.waitFor();
    assert.equal(await app.getByLabel('Second text').inputValue(), 'world!');
    if (url === bare) assert.equal(await sample.count(), 0);
    else await sample.getByText('Hello, everyone!', { exact: true }).waitFor();
    await run.click();
    await app.locator('#app-output .nd-latest').getByText('Hello, world!', { exact: true }).waitFor();
  }
}

// Exercise the same files as the editor, through the generated app's
// file controls. Keep this allowlist separate from the UI's cost hints.
async function checkLocal(app, slug, graph, inputs) {
  if (slug === 'pip-radio') {
    const index = id => inputs.findIndex(input => input.nodeId === id);
    await app.locator('#in_' + index('mood')).selectOption({ label: 'worried' });
    for (const [id, file] of [['rig', 'pip-rig.glb'], ['voice', 'pip.wav']]) {
      await app.locator('#in_' + index(id)).setInputFiles(resolve(root, 'face', file));
    }
    await app.locator('#app-run').click();
    const stage = app.locator('#app-output [data-craftstage]').first();
    await stage.waitFor({ timeout: 120000 }).catch(async () => {
      throw Error('Pip: ' + await app.locator('#app-status').innerText());
    });
    const scrub = stage.locator('input[type=range]').first();
    assert(Math.abs(Number(await scrub.getAttribute('max')) - 7.95) < 0.001);
    assert(await stage.locator('canvas').first().isVisible());
    return;
  }
  if (slug === 'grimpack-v2') {
    assert.deepEqual(graph.nodes.map(n => n.type),
      ['comment', 'mupload', 'upload', 'slice-3d', 'sprite-stack-render', 'sprite-stack-render']);
    const paths = { actor: '64-knight.glb', glass: '64-enamel.png' };
    for (const [id, name] of Object.entries(paths)) {
      const index = inputs.findIndex(input => input.nodeId === id);
      assert.notEqual(index, -1, id);
      await app.locator('#in_' + index).setInputFiles(resolve(root, 'field-notes/media', name));
    }
    await app.locator('#app-run').click();
    await app.locator('#app-run:not(.stop)').waitFor({ timeout: 120000 });
    const results = app.locator('#app-output .card.nd-latest');
    assert.equal(await results.count(), 2, slug + ': ' + await app.locator('#app-status').innerText());
    const movies = results.locator('video');
    const first = await durationOf(movies.nth(0));
    const second = await durationOf(movies.nth(1));
    assert(first > 0 && Math.abs(first - second) < 0.04, 'Both views must show the same walk');
    assert.equal(await results.getByRole('button', { name: /Save still/ }).count(), 2);
    return;
  }
  const fox = slug === 'slice-3d';
  const edit = edits.find(item => item.slug === slug);
  if (fox) assert.deepEqual(Array.from(graph.nodes, n => n.type), ['mupload', 'slice-3d', 'sprite-stack-render']);
  else assert.deepEqual(graph, edit?.graph, slug + ': unexpected local workflow');
  const paths = fox ? { fox: 'examples/gallery/slice-3d/Fox.glb' } : edit.paths;
  for (const [node, path] of Object.entries(paths)) {
    const index = inputs.findIndex(input => input.nodeId === node);
    assert.notEqual(index, -1, node);
    if (!fox) {
      const type = inputs[index].kind;
      const prompt = type === 'video' ? 'Choose a video.' : 'Choose an audio file.';
      assert.equal(await app.locator('[data-prev="in_' + index + '"]').innerText(), prompt);
    }
    await app.locator('#in_' + index).setInputFiles(resolve(root, '..', path));
    if (!fox) await app.locator('[data-prev="in_' + index + '"] [src^="data:"]').waitFor();
  }
  assert.equal(await app.locator('[data-st^="__upsize_"]').count(), 0, slug + ' local file warning');
  // A sprite stack can make a still or a movie. A frame sampler has
  // several outputs. Neither should promise one image before the run.
  if (fox || edit.kind === 'images') {
    assert.match(await app.locator('#app-output-empty').innerText(), /Your results will appear here/);
  }
  const latest = app.locator('#app-output .card.nd-latest');
  if (fox) {
    await app.locator('#app-status').evaluate(countPoseReads);
    // Record step changes as they happen. If WebKit stops responding,
    // a later poll or screenshot may never see the last active step.
    await app.locator('#app-status').evaluate(box => {
      const runners = window.NanoodleEngine.RUNNERS;
      const render = runners['sprite-stack-render'];
      runners['sprite-stack-render'] = async (...args) => {
        const result = await render(...args);
        console.log('[fox] Movie encoded');
        return result;
      };
      const results = document.getElementById('app-output');
      for (const type of ['loadeddata', 'ended', 'error']) {
        results.addEventListener(type, event => {
          if (event.target.tagName === 'VIDEO') console.log('[fox] Video ' + type);
        }, true);
      }
      let last;
      new MutationObserver(() => {
        const step = box.querySelector('.prog-node')?.textContent;
        if (step && step !== last) console.log('[fox] ' + step);
        last = step;
      }).observe(box, { childList: true, subtree: true });
    });
  }
  const trials = fox ? [['Walk', 0.7084], ['Run', 1.1584]] : [['', edit.expected]];
  for (const [clipName, expected] of trials) {
    if (fox) {
      console.log('Starting fox animation ' + clipName);
      await app.locator('details.opt > summary').click();
      const clip = app.getByLabel('Animation clip', { exact: true });
      if (clipName === 'Walk') assert.equal(await clip.inputValue(), clipName);
      else await clip.fill(clipName);
      await app.locator('details.opt > summary').click();
    }
    const start = Date.now();
    await app.locator('#app-run').click();
    // A stalled browser may also fail to take a screenshot on timeout.
    // Keep a record of which stage was running while the tab responds.
    const slow = setTimeout(async () => {
      const status = await app.locator('#app-status').innerText({ timeout: 5000 }).catch(() => 'tab unresponsive');
      console.log(slug, clipName, 'still running', status.slice(0, 240));
    }, 20000);
    try {
      await app.locator('#app-run:not(.stop)').waitFor({ timeout: 120000 });
    } finally {
      clearTimeout(slow);
    }
    if (fox) {
      console.log('Finished fox animation', clipName, Date.now() - start, 'ms');
      assert.equal(await app.locator('#app-status').evaluate(() => window.poseReads), 0,
        clipName + ' decoded fresh poses again');
    }
    assert.equal(await latest.count(), 1, slug + ': ' + await app.locator('#app-status').innerText());
    const kind = fox ? 'video' : edit.kind;
    if (kind === 'images') {
      const images = latest.locator('.frames img');
      assert.equal(await images.count(), expected);
      assert.equal(await images.evaluateAll(async els => {
        await Promise.all(els.map(el => el.decode()));
        return new Set(els.filter(el => el.naturalWidth === 640 && el.naturalHeight === 360).map(el => el.src)).size;
      }), expected);
    } else {
      const duration = await durationOf(latest.locator(kind), fox ? 2 : 0);
      assert(Math.abs(duration - expected) < 0.04, slug + ' duration ' + duration);
    }
    if (fox) await latest.getByRole('button', { name: /Save still/ }).waitFor();
    assert(await latest.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), slug + ' result overflow');
  }
}

// A paid video step receives this file directly. Show the size warning
// before a run, then clear it as soon as the reader chooses a smaller clip.
async function checkVideoInput(app) {
  const preview = app.locator('#app-inputs .file-prev');
  // A share starts with empty upload controls even if the source graph
  // has an example photo. The reader can supply the same public files.
  assert.equal(await preview.locator('img, video').count(), 0);
  await app.locator('#app-inputs input[accept="image/*"]').setInputFiles(resolve(root, 'field-notes/media/01-frame.png'));
  await preview.locator('img').evaluate(img => img.decode());
  const file = app.locator('#app-inputs input[accept="video/*"]');
  const warning = app.locator('[data-st^="__upsize_"]');
  await file.setInputFiles(resolve(root, 'practice/take-summer-grok.mp4'));
  await warning.filter({ hasText: 'over the 4 MB send limit' }).waitFor();
  const video = preview.locator('video[src^="data:"]');
  const original = await video.elementHandle();
  await file.setInputFiles(resolve(root, 'field-notes/media/01-clip.mp4'));
  await warning.waitFor({ state: 'detached' });
  await original.waitForElementState('hidden');
  assert(Math.abs(await durationOf(video) - 5) < 0.1, 'Missing replacement video');
}

// A suggestion is an editable draft. Focusing it must not collapse the
// mobile controls or submit an edit to the model.
async function checkComposer(page) {
  const goal = page.getByRole('textbox', { name: 'Describe a change' });
  const pick = page.locator('#cust-suggest .sugg');
  const suggestion = await pick.getAttribute('title');
  await pick.click();
  assert.equal(await goal.inputValue(), suggestion);
  assert(await goal.evaluate(el => el.offsetWidth > 0 && document.activeElement === el));
  assert.match(await page.locator('#cust-fee').innerText(), /NanoGPT balance/);
  await goal.press('Shift+Enter');
  await page.keyboard.type('Keep my title.');
  assert.equal(await goal.inputValue(), suggestion + '\nKeep my title.');
  const handle = page.locator('#custtoggle');
  if (await handle.isVisible()) {
    await handle.click();
    await goal.waitFor({ state: 'hidden' });
    await handle.click();
    assert.equal(await goal.inputValue(), suggestion + '\nKeep my title.');
  }
  await goal.fill('');
  await page.getByRole('button', { name: 'Another idea' }).click();
  assert.notEqual(await pick.getAttribute('title'), suggestion);
  await page.locator('#cust-fee').waitFor({ state: 'hidden' });
}

async function checkBar(page) {
  const saved = page.viewportSize();
  for (const [width, height] of [[320, 680], [641, 740], [844, 390], [1024, 768]]) {
    await page.setViewportSize({ width, height });
    const fits = await page.locator('#bar').evaluate(async bar => {
      await document.fonts.ready;
      return bar.querySelector('.title-wrap').clientWidth >= 60 &&
        bar.querySelector('#langbtn-b select').clientWidth >= 38 && bar.scrollWidth <= innerWidth + 1;
    });
    assert(fits, 'Missing app name or controls at ' + width);
    const more = page.locator('#barmore');
    if (await more.isVisible()) {
      await more.click();
      const actions = page.locator('#baractions');
      assert(await actions.evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
      await page.locator('#agentbtn').scrollIntoViewIfNeeded();
      await more.click();
      await actions.waitFor({ state: 'hidden' });
    }
  }
  await page.setViewportSize(saved);
}

// Use the same GET-only fixture router as the editor. Only known local
// workflows may run. For every other form, stop before touching Run.
// A late catalog can change untouched settings. This used to look like a
// reader edit and block the next showcase link in the same tab.
async function checkCatalogDelay(open, nextLink) {
  const { graph } = writerTutorial();
  const name = 'Choose a writer';
  const { promise, resolve: release } = Promise.withResolvers();
  const page = await open('writer-settings', '/play#a=' + packed({ v: 1, name, graph }), promise);
  const form = frame(page);
  const prompt = form.getByLabel('Request').first();
  const original = graph.nodes.find(n => n.id === 'n1').fields.text;
  const effort = form.getByLabel('Reasoning effort').first();
  const fallback = effort.locator('option[value="default"]');
  const expectChange = changed => page.waitForFunction(expected =>
    document.getElementById('sharehint').hidden === !expected, changed);
  try {
    await form.locator('#app-title').filter({ hasText: name }).waitFor();
    await fallback.waitFor({ state: 'attached' });
    assert.equal(await prompt.inputValue(), original);
    await prompt.fill('My new question');
    await expectChange(true);
  } finally {
    release();
  }
  await fallback.waitFor({ state: 'detached' });
  assert.equal(await effort.inputValue(), 'low');
  assert.equal(await prompt.inputValue(), 'My new question');
  await expectChange(true);
  await prompt.fill(original);
  await expectChange(false);
  await form.locator('#app-inputs details.opt > summary').click();
  await effort.selectOption('high');
  await expectChange(true);
  await effort.selectOption('low');
  await expectChange(false);
  await page.goto(nextLink, { waitUntil: 'domcontentloaded' });
  await form.locator('#app-title').filter({ hasText: 'Greeting' }).waitFor();
  assert.equal(await page.locator('#linkerr').isVisible(), false);
}

export async function checkPlayerGuidance({ width, cards, open, mediaOnly = false, greetingOnly = false }) {
  const { appLink, greeting } = greetingTutorial();
  if (!mediaOnly) await checkCatalogDelay(open, appLink);
  const engine = loadEngine();
  const card = slug => cards.find(x => x.slug === slug).graph;
  const sample = (id, type) => ({ id, type, port: 'text', ptype: 'text', v: 'Hello, reader!' });
  async function shared(name, graph, samples = []) {
    const page = await open(name, '/play#a=' + packed({ v: 1, name, graph, samples }));
    const app = frame(page);
    await app.locator('#app-title').filter({ hasText: name }).waitFor();
    if (samples.length) await app.locator('#app-output .nd-sample').waitFor();
    return { page, app };
  }
  if (!mediaOnly) {
    // Normal use of an empty field or a file picker should keep this tab
    // open when another link arrives, without showing a Share warning.
    const empty = structuredClone(greeting);
    empty.nodes.find(n => n.id === 'n2').fields.text = '';
    for (const [name, graph] of [['Your greeting', empty], ['Your photo', card('restore-the-photo')]]) {
      const { page, app } = await shared(name, graph);
      await page.evaluate(() => addEventListener('message', event => {
        if (event.data?.type === '__dirty__') window.inputFlags = event.data;
      }));
      const photo = app.locator('#app-inputs input[type="file"]').first();
      const word = app.getByLabel('Second text');
      if (graph === empty) {
        assert.equal(await word.inputValue(), '');
        await word.fill('reader');
      } else {
        await photo.setInputFiles(resolve(root, 'field-notes/media/01-frame.png'));
        await app.locator('#app-inputs .file-prev img').first().waitFor();
      }
      await page.waitForFunction(() => window.inputFlags?.usage === true);
      assert.deepEqual(await page.evaluate(() => Object.keys(window.inputFlags).sort()), ['dirty', 'mount', 'type', 'usage']);
      assert.ok(await page.locator('#sharehint').evaluate(el => el.hidden), name + ' Share warning');
      await page.goto(appLink, { waitUntil: 'domcontentloaded' });
      await page.locator('#linkerr').waitFor();
      assert.equal(await app.locator('#app-title').innerText(), name);
      assert.equal(new URL(page.url()).hash, '', 'a blocked link became the active address');
      const action = page.getByRole('link', { name: 'Open the new link in another tab' });
      assert.equal(await action.getAttribute('href'), appLink);
      if (graph === empty) {
        assert.equal(await word.inputValue(), 'reader');
        await page.locator('#linkerr-x').click();
        await word.fill('');
        await page.waitForFunction(() => window.inputFlags?.usage === false);
        // Following precisely the same URL again must still trigger navigation.
        await page.goto(appLink, { waitUntil: 'domcontentloaded' });
        await app.locator('#app-title').filter({ hasText: 'Greeting' }).waitFor();
        assert.equal(await word.inputValue(), 'world!');
      } else {
        const [other] = await Promise.all([page.context().waitForEvent('page'), action.click()]);
        await frame(other).locator('#app-title').filter({ hasText: 'Greeting' }).waitFor();
        assert.ok(await other.evaluate(() => window.opener === null));
        await other.close();
        assert.equal(await photo.evaluate(el => el.files[0]?.name), '01-frame.png');
      }
    }
  }
  {
    const page = await open('greeting', '/play' + new URL(appLink).hash);
    const app = frame(page);
    await app.locator('#app-output .nd-sample').getByText('Hello, reader!', { exact: true }).waitFor();
    assert.ok(await page.locator('#recwelcome').isHidden());
    assert.equal(await app.locator('#app-auth').innerText(), local);
    assert.equal(await app.locator('.nd-sample .run-badge').innerText(), 'Sample. Run to try your inputs.');
    assert.equal(await app.getByLabel('First text').inputValue(), 'Hello');
    // Opening the link keeps a working copy. Only a deliberate, successful
    // run should add this local app to the library. It must stay unarmed.
    const savedApps = () => page.evaluate(() => JSON.parse(localStorage.getItem('noodle_apps') || '[]')
      .map(({ title, ranOnce, armed, graph }) => [title, ranOnce, armed, graph.nodes.find(n => n.id === 'n2')?.fields.text]));
    assert.deepEqual(await savedApps(), []);
    assert.match(await page.locator('#toast').textContent(), /Run to save this app in My apps/);
    if (width >= 600) {
      await keepAppFrame(async () => { await page.reload({ waitUntil: 'domcontentloaded' }); return page; });
      await app.locator('.nd-sample').waitFor();
      assert.deepEqual(await savedApps(), [], 'a reload alone must not save');
    }
    const who = app.getByLabel('Second text');
    const more = page.locator('#barmore'), library = page.locator('#myapps');
    const libraryInMenu = width <= 640;
    assert.equal(await who.inputValue(), 'world!');
    for (const word of ['world!', 'everyone!']) {
      if (word === 'world!') await app.locator('#app-run').click();
      else {
        // Firefox can miss fill() when focus returns to a scrolled app
        // frame. Type the edit and verify it before using the shortcut.
        await who.click();
        await who.press('ControlOrMeta+a');
        await who.pressSequentially(word);
        assert.equal(await who.inputValue(), word);
        await who.press('Control+Enter');
      }
      const latest = app.locator('#app-output .card.nd-latest');
      await latest.getByText('Hello, ' + word, { exact: true }).waitFor();
      assert.match(await latest.locator('.rhead').innerText(), /Greeting/);
      assert.equal(await app.locator('.nd-sample').count(), 0);
      if (libraryInMenu) await more.click();
      await library.waitFor();
      if (libraryInMenu) await more.click();
      assert.deepEqual(await savedApps(), [['Greeting', true, false, 'world!']]);
      assert(await page.locator('#toast').evaluate(el => !el.textContent || el.style.opacity === '0'));
    }
    assert.match(await app.locator('#app-output .card.nd-earlier').textContent(), /Hello, world!/);
    // The app can show the earlier word even after another local run.
    const peek = app.locator('#app-prog [data-open-lane]');
    assert.match(await peek.innerText(), /3 steps/);
    await peek.press('Enter');
    const sheet = app.getByRole('dialog', { name: 'Run steps' });
    const hasFocus = locator => locator.evaluate(el => document.activeElement === el);
    assert(await hasFocus(sheet.locator('.nd-x')));
    assert.equal(await sheet.locator('.nd-sub').innerText(), '3 steps');
    const labels = await sheet.locator('.nd-lbl').allTextContents();
    assert(labels.some(text => text.endsWith('First text')));
    assert(labels.some(text => text.endsWith('Second text')));
    const second = sheet.locator('.nd-step').filter({ hasText: 'Second text' });
    await second.locator('summary').filter({ hasText: 'everyone!' }).press('Enter');
    await sheet.locator('.text').filter({ hasText: /^everyone!$/ }).waitFor();
    await sheet.locator('summary').filter({ hasText: 'Combined text' }).press('Enter');
    await sheet.locator('.text').filter({ hasText: /^Hello, everyone!$/ }).waitFor();
    assert(await sheet.evaluate(el => Array.from(el.querySelectorAll('.nd-panel,.nd-body,.nd-step'))
      .every(box => box.scrollWidth <= box.clientWidth + 1)), 'run steps fit the screen');
    await page.keyboard.press('Escape');
    await sheet.waitFor({ state: 'hidden' });
    assert(await hasFocus(peek));
    await peek.click();
    await sheet.locator('.nd-x').click();
    await sheet.waitFor({ state: 'hidden' });
    assert(await hasFocus(peek));
    await checkCommands(page, greeting, engine.runRequirements(engine.materialize(greeting)), 'greeting');
    const links = await checkSharedResult(page, greeting);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await app.getByLabel('Second text').waitFor();
    assert.equal(await app.getByLabel('Second text').inputValue(), 'world!');
    assert.deepEqual(await savedApps(), [['Greeting', true, false, 'world!']]);
    if (libraryInMenu) await more.click();
    await library.click();
    assert.equal(await page.locator('#am-list .am-row').count(), 1);
    assert.match(await page.locator('#am-list .am-main').innerText(), /Greeting/);
    await checkReceivedGreeting(open, links);
  }
  // Exercise Copy and Escape on the same native WebKit that plays the videos.
  // The editor job also runs all the shared media workflows and checks their output.
  if (greetingOnly) {
    console.log(`${width}px: shared greeting and MCP command focus checked`);
    return;
  }
  // These public downloads are outside the app catalog. Copy the commands
  // without running any model steps, including the archived ad's mask.
  if (!mediaOnly) {
    const downloads = motionApps.map(slug => [slug, 'motion/' + slug + '.noodle-graph.json']);
    downloads.push(['product-photo-to-hero-ad', 'gallery/product-photo-to-hero-ad/workflow.json']);
    for (const [slug, path] of downloads) {
      const graph = json(path);
      const { page } = await shared(slug, graph);
      await checkCommands(page, graph, engine.runRequirements(engine.materialize(graph)), slug);
    }
    const graph = depthGraph();
    const { page, app } = await shared('Depth shift', graph);
    assert(await app.locator('#app-run').isDisabled());
    await checkCommands(page, graph, { local: false, models: true, endpoint: false }, 'depth-shift');
    graph.nodes.at(-1).type = 'future-step';
    const unknown = await shared('Unknown step', graph);
    assert(await unknown.page.locator('#agentbtn').evaluate(el => el.hidden));
  }
  if (!mediaOnly) {
    const graph = { v: 1, nodes: [
      { id: 'clip', type: 'vupload', name: 'Clip', fields: { video: '' } },
      { id: 'game', type: 'game', fields: { model: 'test-model', prompt: 'Walk to the flag.' } },
    ], links: [{ id: 'reference', from: { node: 'clip', port: 'video' }, to: { node: 'game', port: 'vid1' } }] };
    const { page } = await shared('Game', graph);
    await checkCommands(page, graph, engine.runRequirements(engine.materialize(graph)), 'game-video');
  }
  {
    const graph = structuredClone(greeting);
    graph.nodes[0].id = graph.links[0].from.node = 'first word';
    graph.nodes[1].name = 'Who & where?';
    const { page } = await shared('Named inputs', graph);
    await checkCommands(page, graph, engine.runRequirements(engine.materialize(graph)), 'named-inputs');
  }
  {
    const { graph } = foxTutorial();
    const { page } = await shared('Fox', graph);
    await checkCommands(page, graph, engine.runRequirements(engine.materialize(graph)), 'fox-view');
  }
  {
    const { page, app } = await shared('Echo', card('custom-endpoint'), [sample('n5', 'endpoint')]);
    assert.ok(await page.locator('#recwelcome').isHidden());
    assert.equal(await app.locator('#app-auth').innerText(), endpoint);
    assert.doesNotMatch(await page.locator('#toast').textContent(), /Run to save/);
    assert.equal(await app.locator('.nd-sample .run-badge').innerText(), 'Sample. Run to try your inputs.');
  }
  {
    const graph = { v: 1, nodes: [{ id: 'n1', type: 'llm', fields: { prompt: 'Say hello' } }], links: [] };
    const { page, app } = await shared('Writer', graph, [sample('n1', 'llm')]);
    await page.locator('#recwelcome-signin').waitFor();
    const login = app.locator('#auth-embed-signin');
    await login.waitFor({ state: 'hidden' });
    const original = await app.locator('.nd-sample').elementHandle();
    const badge = app.locator('.nd-sample .run-badge');
    const signedOut = 'Sample. Sign in for new results.';
    assert.equal(await badge.innerText(), signedOut);
    await page.locator('#recwelcome-x').click();
    await login.waitFor();
    // Simulate the parent announcing its state. No key enters the iframe.
    for (const signedIn of [true, false]) {
      await page.evaluate(signedIn => document.querySelector('#appframe').contentWindow.postMessage({
        type: '__auth__', signedIn, credential: signedIn ? 'opaque-fixture' : null,
      }, '*'), signedIn);
      await badge.filter({ hasText: signedIn ? 'Sample. Run to try your inputs.' : signedOut }).waitFor();
      assert.equal(await login.isVisible(), !signedIn);
      assert(await original.evaluate(el => el.isConnected && el.innerText.includes('Hello, reader!')));
    }
  }
  {
    const { page, app } = await shared('Animation', card('photo-to-video'));
    await page.locator('#recwelcome-signin').waitFor();
    await app.locator('#app-output-empty').waitFor();
    assert.match(await app.locator('#app-output-empty').innerText(), /Your video will appear here/);
    await app.locator('#app-output-empty .oe-sub').waitFor({ state: 'hidden' });
    assert.match(await page.locator('#recwelcome').innerText(), /NanoGPT balance/);
    assert.equal(await app.locator('#auth-embed-signin').count(), 0);
  }
  console.log(`${width}px: shared app samples, sign-in states, edited and reopened greetings checked`);


  // Exercise the editor's graph handoff, including files a reader pastes
  // directly into the builder. Don't send custom URLs to a live server.
  let forms = 0, blocked = 0, runs = 0;
  const radio = { kind: 'shortcut', slug: 'pip-radio', graph: json('face/pip-radio.json') };
  for (const { kind, slug, graph, copy } of [...cards, ...otherWorkflows, radio]) {
    if (mediaOnly && slug !== 'slice-3d' && slug !== 'grimpack-v2' && slug !== 'gingerbread-train' && !edits.some(edit => edit.slug === slug)) continue;
    const page = await open(kind + '-' + slug, '/play#g=' + packed(graph));
    const app = frame(page);
    const player = engine.materialize(graph);
    const needs = engine.runRequirements(player);
    const run = app.locator('#app-run');
    const auth = app.locator('#app-auth');
    // A long model prompt can be a poor title. Preserve the author's brief
    // through the handoff, even in the editor-only case.
    if (['example', 'library', 'field', 'alternate'].includes(kind)) {
      const guide = kind === 'example' ? teaching[slug] : copy;
      const title = slug === 'slice-3d' ? 'Sprite stack' : guide.title;
      assert.equal(await app.locator('#app-title').innerText(), title, slug);
      if (slug !== 'slice-3d') {
        const note = await app.locator('.app-note-b').first().innerText();
        assert(note.trim() && !note.startsWith(title + '\n'), slug + ' repeated title');
        if (!needs.blocked && slug !== 'custom-endpoint') {
          assert.equal(await app.locator('#app-tagline').innerText(), guide.task, slug);
          assert(!note.startsWith(guide.task + '\n'), slug + ' repeated task');
        }
      }
    }
    if (needs.blocked) {
      await auth.filter({ hasText: editor }).waitFor();
      assert(await run.isDisabled());
      // The CLI knows these steps even though the browser cannot run them.
      const supported = player.nodes.every(n => !n.unknown || ['model3d', 'depthshift'].includes(n.type));
      assert.equal(await page.locator('#agentbtn').evaluate(el => el.hidden), !supported, slug);
      if (slug === 'product-shot-to-3d') await checkCommands(page, graph, { ...needs, models: true }, slug);
      assert.doesNotMatch(await app.locator('#app-tagline').textContent(), /\bRun\b/);
      assert.equal(await app.locator('#app-output-empty').count(), 0);
      blocked++;
      continue;
    }
    await app.locator('#app-output-empty').waitFor();
    assert(await run.isEnabled());
    assert.ok(await page.locator('#recwelcome').isHidden());
    assert.equal(await app.locator('#auth-embed-signin').isVisible(), needs.models);
    if (needs.local || needs.endpoint) assert.equal(await auth.innerText(), needs.local ? local : endpoint);
    const separators = Array.from(engine.deriveSettings(player)).flatMap((it, i) =>
      it.field === 'sep' ? [['set_' + i, it.node.fields.sep ?? ' ']] : []);
    if (separators.length) {
      const fields = app.getByLabel('Separator between the two texts', { exact: true });
      assert.deepEqual(await fields.evaluateAll(els => els.map(el => [el.id, el.value])), separators, slug + ' Join text');
    }
    const expected = engine.deriveInputs(player).filter(i => !i.optional);
    const layout = await app.locator('#app-inputs').evaluate(async box => {
      await document.fonts.ready;
      const labels = [], issues = [];
      for (const field of box.querySelectorAll(':scope > .field')) {
        const label = field.querySelector('label[for]');
        const control = label?.control;
        if (!control || !control.offsetHeight) issues.push('unlabelled or hidden input');
        if (label) labels.push(label.innerText.trim());
      }
      if (document.documentElement.scrollWidth > innerWidth + 1) issues.push('horizontal scroll');
      if (new Set(labels).size !== labels.length) issues.push('duplicate field name');
      return { labels, issues };
    });
    assert.equal(layout.labels.length, expected.length, slug);
    assert.deepEqual(layout.issues, [], slug + ': ' + layout.issues);
    if (slug === 'gingerbread-train') await checkVideoInput(app);
    if (slug === 'join-two-shots') {
      if (width < 500) await checkBar(page);
      await checkComposer(page);
    }
    if (needs.local || ['moon-scout', 'custom-endpoint', 'photo-to-video', 'product-photo-to-hero-ad', 'fold-check', ...gameApps].includes(slug)) {
      await checkCommands(page, graph, needs, slug);
    }
    if (needs.local) {
      await checkLocal(app, slug, graph, engine.deriveInputs(player));
      runs++;
      console.log(`${width}px: played ${slug}`);
    }
    forms++;
    if (forms % 50 === 0) console.log(`${width}px: ${forms} app forms opened`);
  }
  assert.equal(runs, edits.length + (mediaOnly ? 2 : 3));
  console.log(`${width}px: ${forms} app forms and ${blocked} editor-only notices checked`);
}

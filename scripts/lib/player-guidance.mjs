import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { otherWorkflows } from './workflow-catalog.mjs';
import { greetingTutorial } from './workflow-tutorial.mjs';
import { loadEngine } from '../play-engine.mjs';

const local = 'Runs on this device. No model charge.';
const endpoint = 'Check the custom endpoint URL before sending data.';
const editor = '3D generation runs in the editor. Use a 3D input to build an app with an uploaded model.';
const packed = data => gzipSync(JSON.stringify(data)).toString('base64url');
const frame = page => page.frameLocator('#appframe');

// Use the same GET-only fixture router as the editor. Only the local text
// tutorial may run. For every other form, stop before touching Run.
export async function checkPlayerGuidance({ width, cards, open }) {
  const { appLink } = greetingTutorial();
  const card = slug => cards.find(x => x.slug === slug).graph;
  const sample = (id, type) => ({ id, type, port: 'text', ptype: 'text', v: 'Hello, reader!' });
  async function shared(name, graph, samples = []) {
    const page = await open(name, '/play#a=' + packed({ v: 1, name, graph, samples }));
    const app = frame(page);
    await app.locator('#app-title').filter({ hasText: name }).waitFor();
    if (samples.length) await app.locator('#app-output .nd-sample').waitFor();
    return { page, app };
  }
  {
    const page = await open('greeting', '/play' + new URL(appLink).hash);
    const app = frame(page);
    await app.locator('#app-output .nd-sample').getByText('Hello, reader!', { exact: true }).waitFor();
    assert.ok(await page.locator('#recwelcome').isHidden());
    assert.equal(await app.locator('#app-auth').innerText(), local);
    assert.equal(await app.locator('.nd-sample .run-badge').innerText(), 'Sample. Run to try your inputs.');
    assert.equal(await app.getByLabel('First text').inputValue(), 'Hello');
    const who = app.getByLabel('Second text');
    assert.equal(await who.inputValue(), 'world!');
    for (const word of ['world!', 'everyone!']) {
      await who.fill(word);
      await app.locator('#app-run').click();
      const latest = app.locator('#app-output .card.nd-latest');
      await latest.getByText('Hello, ' + word, { exact: true }).waitFor();
      assert.match(await latest.locator('.rhead').innerText(), /Greeting/);
      assert.equal(await app.locator('.nd-sample').count(), 0);
    }
    assert.match(await app.locator('#app-output .card.nd-earlier').textContent(), /Hello, world!/);
  }
  {
    const { page, app } = await shared('Echo', card('custom-endpoint'), [sample('n5', 'endpoint')]);
    assert.ok(await page.locator('#recwelcome').isHidden());
    assert.equal(await app.locator('#app-auth').innerText(), endpoint);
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
  console.log(`${width}px: shared app samples, sign-in states and two local greetings checked`);


  // Exercise the editor's graph handoff, including files a reader pastes
  // directly into the builder. Don't send custom URLs to a live server.
  const engine = loadEngine();
  let forms = 0, blocked = 0;
  for (const { kind, slug, graph } of [...cards, ...otherWorkflows]) {
    const page = await open(kind + '-' + slug, '/play#g=' + packed(graph));
    const app = frame(page);
    const player = engine.materialize(graph);
    const needs = engine.runRequirements(player);
    const run = app.locator('#app-run');
    const auth = app.locator('#app-auth');
    if (needs.blocked) {
      await auth.filter({ hasText: editor }).waitFor();
      assert(await run.isDisabled());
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
    forms++;
    if (forms % 50 === 0) console.log(`${width}px: ${forms} app forms opened`);
  }
  console.log(`${width}px: ${forms} app forms and ${blocked} editor-only notices checked`);
}

#!/usr/bin/env node
// Open every example in the actual editor, on both a phone and a desktop.
// Only fixture GETs are allowed. No credentials or paid generation requests.
// See first-run.yml for the development-only Playwright install.
import assert from 'node:assert/strict';
import { inspectNode, openOutline, outlineRow, zoomToNode } from './lib/example-outline.mjs';
import { checkPlayback } from './lib/recording-check.mjs';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { root, community, otherWorkflows, libraryWorkflows, fieldWorkflows, alternates, samples, archivedGallery,
  archiveBySlug, reruns, galleryStarters, openWorkflow, briefs, read, json, beforeRunning } from './lib/workflow-catalog.mjs';
import { ENDPOINTS, parseExamples } from './check-example-models.mjs';
import { workshop, handsOn, libraryInputPhotos } from './lib/example-browser.mjs';
import { playerSlugs } from './sync-recipe-players.mjs';
import { alternateEdits } from './lib/gallery-editorial.mjs';
import { mcpWorkflows } from './lib/mcp-workflows.mjs';
import { earlierGuides, earlierNotice, previousGallery, previousLibraryGuides } from './lib/earlier-guides.mjs';
import { greetingTutorial, foxTutorial, writerTutorial, tutorialWorkflows } from './lib/workflow-tutorial.mjs';

const playwright = await import(process.env.NANOODLE_PLAYWRIGHT
  ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : 'playwright');
const base = resolve(root, '..');
const origin = 'https://nanoodle.com';
const companionRoot = process.env.NANOODLE_COMPANIONS;
const companion = companionRoot && await (await import('./lib/companion-workflows.mjs'))
  .companionWorkflows(companionRoot, read('../index.html'));
const catalogs = companion?.catalogs || json('../scripts/fixtures/example-catalogs.json');
const endpoints = new Map(Object.entries(ENDPOINTS).map(([k, v]) => [v.split('?')[0], k]));
const cards = parseExamples(read('../index.html')).map(copy => ({
  slug: copy.slug, kind: 'example', graph: copy.graph, href: '/#example=' + copy.slug, copy,
}));
const browserCards = JSON.parse(read('../index.html').match(/const EXAMPLE_BROWSER = (\[[\s\S]*?\n\]);/)[1]);
const lessons = workshop.map(x => ({ ...x, href: '/#example=' + x.slug, file: '../' + x.file,
  local: !['direct-a-sprite', 'animate-a-knight', 'echo-steps', 'starport-radio', 'glimmer-reef', 'tidal-glow', 'candle-light'].includes(x.slug) }));
// Keep the full edit and preview checks on the old downloads as well.
const unlisted = archivedGallery.map(({ sample, card }) => ({
  slug: sample.slug, file: 'gallery/' + sample.workflow, graph: json('gallery/' + sample.workflow),
  href: '/#example=' + sample.slug, sample,
  copy: { ...card, worked: libraryWorkflows.find(x => x.slug === sample.slug)?.copy.worked },
}));
const savedFiles = unlisted.flatMap(({ slug, file, copy, sample }) => {
  const original = previousGallery.get(slug)?.copy || archiveBySlug.get(slug).card;
  const rows = [[file, copy], ['gallery/' + slug + '/graph.json', original]];
  for (const alt of sample.alternates || []) {
    const version = { ...archiveBySlug.get(slug).card, title: alt.title, edit: alternateEdits[alt.id],
      thumb: 'examples/gallery/' + alt.preview };
    const earlier = previousGallery.get(slug + '--' + alt.id)?.copy;
    rows.push(['gallery/' + alt.workflow, version], ['gallery/' + alt.graph, earlier || version]);
  }
  return rows.map(([file, guide]) => {
    const graph = json(file);
    // A published MCP example can be the exact original gallery capture.
    const hosted = mcpWorkflows.find(x => x.slug === slug && JSON.stringify(graph) === JSON.stringify(x.graph));
    // These original captures use retired model IDs. Their public
    // workflow downloads use replacements and must pass normal preflight.
    const retired = {
      'gallery/image-model-arena/graph.json': ['n4', 'wavespeed-ai/krea-v2/turbo'],
      'gallery/product-photo-to-hero-ad/graph.json': ['clip', 'bytedance-seedance-v1.5-pro'],
      'gallery/talking-avatar/graph.json': ['n4', 'wavespeed-ai/longcat-avatar-1.5'],
    }[file];
    const [expired, model] = retired || [];
    if (expired) assert.equal(graph.nodes.find(n => n.id === expired)?.fields.model, model, file);
    return { slug, file, expired, copy: hosted?.copy || guide, graph: expectedImport(slug, graph),
      kind: 'unlisted', href: '/#g=' + gzipSync(read(file)).toString('base64url') };
  });
});
// Test each recorded edition as an import and a portable link, including
// any published recipe that still shares its exact bytes.
for (const sample of samples.filter(s => briefs[s.slug])) {
  const { slug } = sample;
  const file = 'gallery/' + sample.workflow;
  const copy = { ...briefs[slug].recordedCard, worked: libraryWorkflows.find(x => x.slug === slug)?.copy.worked };
  savedFiles.push({ slug, file, copy, graph: json(file), kind: 'download', href: '/#g=' + gzipSync(read(file)).toString('base64url') });
}
const downloads = samples.map(s => {
  const card = cards.find(c => c.slug === s.slug);
  return { ...card, kind: 'download', href: '/#g=' + gzipSync(read('gallery/' + openWorkflow(s).workflow)).toString('base64url') };
});
// The drawing guide still opens both archived workflows by name. Keep
// testing each link, JSON download and portable share outside the active list.
const diagrams = [['bst-check', 'Chart', 'COPPER BEECH'], ['dijkstra-check', 'Map', 'COPPER LINE']].map(([slug, input, clue]) => {
  const file = 'library/' + slug + '.json', graph = json(file);
  const saved = json('../scripts/fixtures/previous-library.json')[slug];
  assert(saved.archived && saved.worked && saved.first === 'setting');
  const [title, task, last] = graph.nodes.find(n => n.name === 'Start here').fields.text.split('\n\n');
  const check = last.split('Start with ' + input + ' background. ')[1];
  assert(check.includes(clue));
  return { slug, file, graph, kind: 'library', href: '/#library=' + slug, copy: { ...saved, title, task, check },
    earlier: true, previous: true, earlierNotice, recipeRef: 'e73ce98c117c35d652573e73276ebc6b01e70530' };
});
const [archivedTree] = diagrams;
// Awesome Noodles serializes its portable links without indentation. The
// editor must recognize both those links and each pretty-printed file.
const portable = [...libraryWorkflows, ...diagrams].map(x => ({ ...x, kind: 'portable',
  href: '/#g=' + gzipSync(JSON.stringify(x.graph)).toString('base64url') }));
// Older gallery and MCP downloads have the same legacy Wan settings.
// Compare the imported fields separately, keeping the original URL intact.
function expectedImport(slug, source) {
  if (slug !== 'tiny-world-film') return source;
  const graph = structuredClone(source);
  // The 2026 capture specified the frame count and rate. Wan's current
  // catalog controls those. The editor drops the obsolete options and
  // keeps the original five seconds at 480p on the video node.
  const { fields } = graph.nodes.find(n => n.id === 'n4');
  assert.deepEqual(fields.modelOpts, { num_frames: 81, frames_per_second: 16, resolution: '480p' });
  assert.equal(fields.duration, '5');
  assert.equal(fields.resolution, '480p');
  fields.modelOpts = {};
  return graph;
}
const captured = alternates.map(x => {
  const file = 'gallery/' + x.alt.graph;
  return { ...x, file, graph: expectedImport(x.sample.slug, json(file)) };
});
const hosted = mcpWorkflows.map(x => ({ ...x, graph: expectedImport(x.slug, x.graph) }));
const oldRoot = process.env.NANOODLE_EARLIER_EXAMPLES;
const previousRoot = process.env.NANOODLE_PREVIOUS_EXAMPLES;
// Replay saved downloads against their published model metadata. Keep
// those fixtures out of the contexts that check today's model choices.
const previousCatalogs = previousRoot
  ? JSON.parse(readFileSync(resolve(previousRoot, '../scripts/fixtures/example-catalogs.json'), 'utf8'))
  : catalogs;
const catalogsFor = x => x?.earlier ? previousCatalogs : catalogs;
const released = previousRoot ? previousLibraryGuides(resolve(previousRoot)) : [];
const previous = [...(oldRoot ? earlierGuides(resolve(oldRoot), cards) : []), ...released];
const previousLinks = previous.filter(x => archiveBySlug.has(x.slug.split('--')[0]) || [
  'rewrite-check', 'luhn-check', 'fold-check', 'float-check', 'stroop-check', 'mesh-diet', 'creator-ad--workshop-lunchbox',
  'braille-check', 'reframe-the-clip', 'one-photo-whole-campaign',
].includes(x.slug)).map(x => ({ ...x, kind: 'previous', href: '/#g=' + gzipSync(JSON.stringify(x.graph)).toString('base64url') }));
const files = [...savedFiles, ...galleryStarters, ...lessons, ...tutorialWorkflows(), ...libraryWorkflows, ...diagrams, ...fieldWorkflows, ...alternates, ...captured, ...previous, ...hosted,
  ...cards.map(c => ({ ...c, file: samples.some(s => s.slug === c.slug)
    ? 'gallery/' + openWorkflow(samples.find(s => s.slug === c.slug)).workflow : 'teaching/' + c.slug + '.json' })),
].map(c => ({ ...c, kind: 'file', href: '/' }));
const links = [...savedFiles, ...galleryStarters, ...cards, ...lessons, ...otherWorkflows.filter(x => x.kind !== 'player'), ...diagrams, ...downloads, ...portable, ...hosted];
// CI gives each app viewport its own browser job. Local apps and all still cover both.
const selection = process.env.NANOODLE_TEST_GROUP || 'all';
const appWidth = selection === 'apps-desktop' ? 1440 : selection === 'apps-phone' ? 390 : null;
const group = appWidth ? 'apps' : selection;
assert.ok(['all', 'links', 'files', 'apps', 'media', 'picker'].includes(group), 'Unknown workflow test group ' + group);
const cases = group === 'files' ? [...previousLinks, ...files] : group === 'links' ? links : [...links, ...previousLinks, ...files];
const artifacts = process.env.NANOODLE_SMOKE_ARTIFACTS;
const engine = process.env.NANOODLE_TEST_BROWSER || 'chromium';
assert.ok(engine === 'chromium' || (group === 'media' && ['firefox', 'webkit'].includes(engine)));
const mediaScope = process.env.NANOODLE_TEST_MEDIA || 'all';
assert.ok(mediaScope === 'all' ||
  (group === 'media' && engine === 'webkit' && !companion && ['playback', 'editor'].includes(mediaScope)),
  'Invalid WebKit media selection ' + mediaScope);
const failures = [];

async function exercise(browser, width) {
  const phone = width < 600;
  const errors = [], requests = [];
  let context, page, label = 'start', tamper = false, delay, videoGate, audioGate;
  async function fresh(href, chatGate, lesson, fixtures = catalogs, savedTab) {
    if (context) await context.close();
    context = await browser.newContext({ viewport: { width, height: phone ? 844 : 900 },
      ...(engine === 'firefox' ? {} : { isMobile: phone }), hasTouch: phone, locale: 'en-US' });
    // Chromium can update a registered worker from the live site outside
    // Playwright's router. Remove the feature before the app starts. This
    // also avoids reading the serviceWorker getter in opaque player frames.
    await context.addInitScript(() => { delete Navigator.prototype.serviceWorker; });
    context.on('serviceworker', worker => errors.push('unexpected worker ' + worker.url()));
    await context.route('**/*', async route => {
      const req = route.request(), u = new URL(req.url());
      const kind = endpoints.get(u.pathname);
      if (req.method() !== 'GET') {
        errors.push('unexpected ' + req.method() + ' ' + u.pathname);
        return route.abort();
      }
      // WebKit sends even in-memory preview URLs through the route hook.
      if (u.protocol === 'blob:') return route.continue();
      if (u.origin === 'https://nano-gpt.com' && kind) {
        if (kind === 'video' && videoGate) await videoGate;
        if (kind === 'audio' && audioGate) await audioGate;
        if (kind === 'chat' && chatGate) await chatGate;
        return route.fulfill({ json: { data: fixtures[kind] } });
      }
      if (u.origin !== origin) {
        errors.push('unexpected external request ' + u.origin + u.pathname);
        return route.abort();
      }
      const file = resolve(base, '.' + u.pathname + (u.pathname.endsWith('/') ? 'index.html' : ''));
      if (u.pathname === '/play') return route.fulfill({ path: file + '.html' });
      if (!file.startsWith(base + sep) || !existsSync(file)) {
        errors.push('missing local file ' + u.pathname);
        return route.fulfill({ status: 404 });
      }
      if (u.pathname.startsWith('/examples/')) requests.push(u.pathname);
      if (['/examples/library/restore-the-photo.json', '/examples/face/pip-radio.json'].includes(u.pathname)) {
        if (tamper) return route.fulfill({ json: { v: 1, nodes: [], links: [] } });
        if (delay) await delay;
      }
      return route.fulfill({ path: file });
    });
    page = await context.newPage();
    if (savedTab) await page.addInitScript(saved => {
      if (window !== top || location.pathname !== '/' || localStorage.noodle_workspaces) return;
      const tabs = saved.map(({ slug, graph }, i) => {
        const id = 'w' + (i + 1);
        localStorage.setItem(i ? 'noodle_ws_' + id : 'noodle_graph', JSON.stringify(graph));
        return { id, name: 'My project ' + i, example: slug };
      });
      localStorage.noodle_workspaces = JSON.stringify({ v: 1, active: tabs[0].id, seq: tabs.length, tabs });
    }, savedTab);
    if (label === 'late-starter') await page.addInitScript(() => {
      // Reproduce the delayed font/ghost fit immediately after a file load.
      const later = window.setTimeout;
      window.setTimeout = function (fn, ms, ...args) {
        if (fn?.name === 'refitFreshStarter') window.replayFit = fn;
        return later(fn, ms, ...args);
      };
    });
    page.setDefaultTimeout(group === 'media' ? 30000 : 15000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.text().startsWith('[fox] ')) console.log(width + 'px', m.text());
      if (/Content Security Policy.*invalid source/i.test(m.text())) errors.push(m.text().slice(0, 240));
    });
    page.on('dialog', d => { errors.push(d.message()); return d.dismiss(); });
    let directions;
    if (lesson) {
      await page.goto(origin + '/' + lesson + '/');
      directions = await page.locator('ol strong').allTextContents();
      await page.locator('a.cta').click();
      await page.waitForURL(origin + href);
    } else {
      await page.goto(origin + href, { waitUntil: 'domcontentloaded' });
    }
    if (href.startsWith('/play#')) return;
    await page.waitForFunction(() => typeof appWorkspaceReady !== 'undefined' && appWorkspaceReady && !wsRestorePending);
    await page.evaluate(async pending => {
      await document.fonts.ready;
      await Promise.all(Object.keys(catalogs).filter(k => !pending.includes(k)).map(k => loadCatalog(k)));
    }, [videoGate && 'video', audioGate && 'audio'].filter(Boolean));
    if (directions) {
      await page.locator('#egsample').waitFor({ state: 'visible' });
      const labels = await page.evaluate(() => [
        $('egsample').textContent.trim(), $('run').textContent.trim().replace(/\s+/g, ' '),
        graph.nodes.find(n => n.id === 'combine').name,
      ]);
      assert.deepEqual(directions, labels, lesson + ' lesson must use the actual button and output names');
      assert.equal(await page.evaluate(() => LANG), lesson);
    }
  }
  async function open(href) {
    // The page keeps the answer. Chromium can lose the promise that evaluate waits for
    // ("Resulting promise was garbage collected") although the workflow did open.
    await page.evaluate(url => {
      history.replaceState({}, '', url);
      window.openedLink = null;
      Promise.resolve(onWorkspaceHash()).then(ok => { window.openedLink = { ok }; }, e => { window.openedLink = { error: String(e) }; });
    }, href);
    const { ok, error } = await (await page.waitForFunction(() => window.openedLink)).jsonValue();
    if (error) throw new Error(error);
    return ok;
  }
  // Rotate a guide in place. Reopening it or manually fitting the graph
  // here would hide errors in the transition between the two layouts.
  async function checkGuideAt(name, width, height) {
    await page.setViewportSize({ width, height });
    // The bottom bar can wrap during rotation. Wait for the guide to
    // frame the new editor size before checking the painted card.
    await page.waitForFunction(() => exampleGuide?.frame?.width === $('editor').clientWidth &&
      exampleGuide.frame.height === $('editor').clientHeight);
    const problems = await page.evaluate(async () => {
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const area = $('egtools'), panel = $('egpanel'), canvas = $('editor').getBoundingClientRect();
      const bar = $('controlbar').getBoundingClientRect();
      const bad = [];
      for (const el of [area, panel]) {
        if (el.hidden) continue;
        const box = el.getBoundingClientRect();
        if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1 ||
            box.left < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1 ||
            (box.right > canvas.left + 1 && box.bottom > canvas.top + 1)) bad.push(el.id);
      }
      for (const el of document.querySelectorAll('#egtools button,#egclose')) {
        if (!el.offsetHeight) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 44 || r.height < 44 || el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1 ||
            !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))) bad.push(el.id);
      }
      if (!$('egprice').offsetHeight) bad.push('run guidance');
      const zoom = exampleGuide.zoom;
      // Expanding rows keeps the whole graph in frame. After an explicit
      // zoom, the chosen box's heading must still be clear of controls.
      for (const n of zoom ? [zoom] : graph.nodes) {
        const r = n.el.getBoundingClientRect();
        const bottom = zoom ? r.top + 30 : r.bottom;
        if (r.left < canvas.left - 1 || r.right > canvas.right + 1 || r.top < canvas.top - 1 || bottom > canvas.bottom + 1 ||
            (bar.height && bottom > bar.top + 1 && r.right > bar.left + 1)) bad.push(n.id);
      }
      return bad;
    });
    assert.deepEqual(problems, [], name + ' at ' + width + '×' + height + ' ' + problems.join(', '));
    const panel = page.locator('#egpanel');
    if (await panel.isVisible()) {
      const title = await page.locator('#egtitle').textContent();
      assert.equal(await panel.getByRole('heading', { level: 2, name: title, exact: true }).count(), 1,
        name + ' workflow title missing from heading navigation');
    }
  }
  async function capture() {
    if (!artifacts || !page || page.isClosed()) return;
    mkdirSync(artifacts, { recursive: true });
    await page.screenshot({ path: resolve(artifacts, `examples-${width}-${label}.png`) }).catch(() => {});
  }
  async function inspect(x) {
    const retired = unlisted.find(e => e.slug === x.slug);
    const starter = x.file?.endsWith('/starter.json');
    // Field notes and some older MCP files share a slug with a gallery
    // example but have their own inputs and evidence.
    const archived = retired && (x.earlier || /^(gallery|library)\//.test(x.file));
    if (starter || archived) {
      const identity = await page.evaluate(async ({ graph, slug, starter }) => {
        const copy = exampleGuide?.copy;
        const hash = await exampleDigest(JSON.stringify(graph));
        const full = starter && await namedExample('#example=' + slug);
        return {
          exact: copy?.sourceKey === hash && currentExampleSource().source === hash,
          slug: copy?.slug,
          thumb: copy?.thumb,
          portable: starter && copy?.kind === 'starter' && !copy.unlisted &&
            full.copy?.slug === slug && await exampleDigest(full.json) !== hash,
        };
      }, { graph: x.graph, slug: x.slug, starter });
      assert(identity.exact && identity.slug === x.slug, x.slug + ' wrong import identity');
      if (starter) assert(identity.portable, x.slug + ' starter replaced the named example');
      else assert.equal(identity.thumb, x.copy.thumb || retired.copy.thumb, x.slug + ' wrong archived preview');
    }
    const related = x.copy.guide ? (retired || cards.find(c => c.slug === x.slug)).copy : x.copy;
    const librarySample = libraryInputPhotos(x.slug) && libraryWorkflows.some(w =>
      w.slug === x.slug && JSON.stringify(w.graph) === JSON.stringify(x.graph));
    // Motion cards decode their pictures off the DOM. Wait for a preview
    // or input hint before measuring the overview after its resize.
    if (x.graph.nodes.some(n => n.type === 'animate2d' || n.type === 'particles')) {
      await page.waitForFunction(() => graph.nodes.every(n =>
        (n.type !== 'animate2d' && n.type !== 'particles') ||
        n.el.querySelector('[data-play-particles]:not([hidden]), [data-motion-hint]:not(:empty)')));
    }
    const issues = await page.evaluate(async ({ g, expired, title, first, also, worked, slug, previous, recipeRef, hasSample, edit, check, tips, labels, traverse, runInfo, caution, article, blankInputs }) => {
      const mistakes = [];
      const expect = (value, message) => { if (!value) mistakes.push(message); };
      const paint = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
      const area = $('exampleguide');
      await Promise.all([...document.querySelectorAll('#world img[src]')].map(el => el.decode().catch(() => {})));
      await paint();
      expect(graph.nodes.length === g.nodes.length && graph.links.length === g.links.length, 'graph size changed');
      expect(!area.hidden && $('egtitle').textContent === title, 'wrong guide or title');
      expect(area.scrollWidth <= area.clientWidth + 1, 'guide overflows');
      const bounds = area.getBoundingClientRect();
      const controls = $('egtools'), toggle = $('egtoggle'), drawer = $('egpanel');
      expect(drawer.hidden && toggle.getAttribute('aria-expanded') === 'false' &&
        !area.querySelector('select') && !document.querySelector('.eg-current'), 'example opened in a walkthrough');
      for (const button of controls.querySelectorAll('button:not([hidden])')) {
        const b = button.getBoundingClientRect();
        const minimum = innerWidth <= 720 || matchMedia('(pointer:coarse)').matches ? 44 : 24;
        expect(b.width >= minimum && b.height >= minimum && b.top >= bounds.top - 1 && b.bottom <= bounds.bottom + 1 &&
          b.right <= bounds.right + 1 && b.left >= bounds.left - 1 && button.scrollWidth <= button.clientWidth + 1,
          'clipped action ' + button.id);
      }
      const extra = $('egnotice');
      expect(extra.hidden === !caution && (!caution || extra.textContent === caution), 'wrong workflow notice');
      const notice = $('egruninfo'), cost = $('egprice');
      expect(notice.textContent === runInfo && cost.title === runInfo, 'wrong run guidance');
      expect(cost.offsetHeight && cost.textContent === (runInfo.startsWith('Runs') ? 'On device' :
        runInfo.startsWith('Check') ? 'Custom URL' : 'Uses credit'), 'missing run label');
      expect($('egsample').hidden === !hasSample, 'sample button');
      expect(Number($('egcount').textContent) === graph.nodes.filter(n => n.type !== 'comment').length, 'node count');
      expect(!runningNodes.size, 'automatic run');
      const invalid = invalidWireMessage(graph.links, byId) || unconditionalInputConflict(graph.links, byId);
      if (invalid) mistakes.push(invalid);
      const rect = editor.getBoundingClientRect(), floor = rect.top;
      const nodes = graph.nodes;
      for (const [i, n] of nodes.entries()) {
        const before = g.nodes.find(m => m.id === n.id);
        const box = n.el.getBoundingClientRect();
        expect(n.type === (before?.type === 'decide-branch' ? 'decide' : before?.type) && !n._unsupportedNode, 'unknown node ' + n.id);
        const missing = blankInputs.includes(n.id) ? 'text' : '';
        expect(modelDrifted(n) === (expired === n.id) && (missingRequiredPrompt(n) || '') === missing, 'preflight ' + n.id);
        const group = n.el.getAttribute('aria-label');
        expect(n.el.getAttribute('role') === 'group' && group && (!n.name || group.includes(n.name.trim())), 'step name ' + n.id);
        for (const field of n.el.querySelectorAll('select, textarea, input:not([type=hidden])')) {
          if (field.hidden && field.matches('[data-upfile]')) continue; // opened by the upload button
          const caption = document.getElementById(field.getAttribute('aria-labelledby'));
          const named = field.getAttribute('aria-label')?.trim() || caption?.textContent.trim() ||
            [...field.labels].some(l => l.control === field && l.textContent.trim());
          expect(named, 'unnamed control at ' + n.id + ': ' + field.outerHTML.slice(0, 72));
        }
        for (const socket of n.el.querySelectorAll('.port')) {
          const label = socket.getAttribute('aria-label');
          const direction = socket.dataset.dir === 'in' ? 'Input' : 'Output';
          const name = socket.dataset.ptype === 'network' ? 'Network' : socket.dataset.port;
          expect(socket.getAttribute('role') === 'group' && label?.startsWith(direction + ' · ' + name),
            n.id + ' socket name ' + label);
          if (socket.dataset.ptype === 'network' && direction === 'Input') {
            // Game's open socket takes any kind that is still free. Train Network changes one of its own.
            const roles = n.type === 'trainnet' ? ['trained'] : socket.dataset.port === 'network' ?
              NODE_TYPES.game.inputs.filter(p => p.socket === 'network').map(p => p.name).filter(role =>
                !graph.links.some(l => l.to.node === n.id && l.to.port === role)) : [socket.dataset.port];
            expect(roles.length && roles.every(role => label?.includes(NODE_TYPES[networkMaker(role)].title)),
              n.id + ' missing network role in ' + label);
          }
          if (socket.matches('.disabled, .filled')) expect(socket.tabIndex < 0, n.id + ' inactive tab stop');
        }
        expect(box.left >= rect.left - 1 && box.right <= rect.right + 1 &&
          box.top >= floor - 1 && box.bottom <= rect.bottom + 1, 'outside overview ' + n.id);
        for (const [key, value] of Object.entries(before?.fields || {})) {
          expect(JSON.stringify(n.fields[key]) === JSON.stringify(value), 'changed ' + n.id + '.' + key);
        }
        for (const m of nodes.slice(i + 1)) {
          expect(n.x >= m.x + m.el.offsetWidth || m.x >= n.x + n.el.offsetWidth ||
            n.y >= m.y + m.el.offsetHeight || m.y >= n.y + n.el.offsetHeight, 'overlap ' + n.id + '/' + m.id);
        }
      }
      for (const l of g.links) {
        expect([...document.querySelectorAll('.wire')].some(w => w.dataset.link === l.id), 'invisible wire ' + l.id);
        for (const [dir, p] of [['out', l.from], ['in', l.to]]) {
          const ports = byId(p.node)?.el.querySelectorAll('.port') || [];
          expect([...ports].some(el => el.dataset.port === p.port && el.dataset.dir === dir && el.offsetHeight),
            'missing ' + dir + ' port ' + p.node + '.' + p.port);
        }
      }
      if (!area.hidden) {
        // All notes are accessible without opening the outline, stepping
        // through a sequence or running the workflow.
        const details = $('egdetails'), reader = $('egreader'), body = $('egtext');
        expect(details.offsetHeight >= (innerWidth < 721 ? 44 : 24), 'missing overview reader');
        details.click();
        const contents = body.textContent;
        expect(reader.open && body.scrollWidth <= body.clientWidth + 1 && !runningNodes.size &&
          contents.includes($('egsummary').textContent) && contents.includes(runInfo) &&
          (!caution || contents.includes(caution)), 'incomplete overview reader');
        const lesson = $('eglesson');
        const ref = previous ? recipeRef : 'main';
        const exampleUrl = 'https://github.com/nanoodlecom/awesome-noodles/blob/' + ref + '/recipes/' + slug + '.md#check-the-result';
        const verifyExample = () => {
          const link = body.querySelector('a');
          expect(reader.open && body.textContent.includes(worked.observation) && body.textContent.includes(worked.try)
            && body.scrollWidth <= body.clientWidth + 1 && !runningNodes.size, 'incomplete worked example');
          expect(link?.href === exampleUrl && link.target === '_blank' && link.relList.contains('noopener'), 'wrong recipe link');
        };
        if (worked) verifyExample();
        else if (article) {
          const link = body.querySelector('a');
          expect(contents.includes('About this version') && contents.includes(article.change), 'missing version note');
          expect(link?.href === article.url && link.textContent.includes(article.articleTitle)
            && link.target === '_blank' && link.relList.contains('noopener'), 'wrong Subnano article');
        } else expect(body.querySelector('a')?.href === (lesson.hidden ? undefined : lesson.href), 'wrong sample link');
        $('egreadclose').click();
        toggle.click();
        await paint();
        const board = editor.getBoundingClientRect(), side = drawer.getBoundingClientRect();
        expect(!reader.open && !drawer.hidden && toggle.getAttribute('aria-expanded') === 'true' &&
          (side.right <= board.left + 1 || side.bottom <= board.top + 1), 'outline covers canvas');
        expect(drawer.getAttribute('aria-labelledby') === 'egtitle' && drawer.querySelector('h2#egtitle') &&
          drawer.querySelector('#eglist > h3'), 'missing outline headings');
        const rows = new Map([...drawer.querySelectorAll('[data-outline-id]')].map(el => [el.dataset.outlineId, el]));
        const ids = g.nodes.filter(n => n.type !== 'comment').map(n => n.id);
        expect(rows.size === ids.length && ids.every(id => rows.has(id)), 'missing nodes');
        const name = id => byId(id).name?.trim() || labels?.[id] || NODE_TYPES[byId(id).type].title;
        const inspect = id => {
          const row = rows.get(id), el = row.querySelector('.eg-name');
          if (el.getAttribute('aria-expanded') === 'false') el.click();
          expect(el.getAttribute('aria-expanded') === 'true' && el.getAttribute('aria-current') === 'true' &&
            byId(id).el.classList.contains('eg-current') && row.querySelector('.eg-info').offsetHeight, 'inspect ' + id);
          return row.querySelector('.eg-info p').textContent;
        };
        const view = () => JSON.stringify([panX, panY, scale]);
        const workflow = () => JSON.stringify([graph.links, graph.nodes.map(n => [n.id, n.fields, n.x, n.y])]);
        const initial = workflow(), overview = view();
        expect(ids.every(id => !rows.get(id).querySelector('.eg-info').offsetHeight), 'preselected a node');
        expect(nodes.every(n => {
          const r = n.el.getBoundingClientRect();
          return r.top >= board.top - 1 && r.left >= board.left - 1 && r.right <= board.right + 1 && r.bottom <= board.bottom + 1;
        }), 'node behind outline');
        // Use the authored edits in reverse order. Opening another input must
        // leave the earlier text readable, without moving or changing the graph.
        for (const id of [first, ...also].reverse()) {
          const hint = inspect(id);
          if (edit) expect(hint === (ids.length === 1 ? edit + ' ' + check : edit), id + ' wrong edit');
          expect(contents.includes(hint), id + ' edit missing from notes');
        }
        expect([first, ...also].every(id => rows.get(id).querySelector('.eg-info').offsetHeight), 'edits closed each other');
        expect(contents.includes(check), 'result check missing from notes');
        expect([...rows.values()].some(el => {
          const tip = el.querySelector('.eg-info p').textContent;
          return tip === check || ids.length === 1 && tip.endsWith(' ' + check);
        }), 'wrong result check');
        if (traverse) {
          // Compare each row with the file, independently of grouping and
          // display order. One neighbor may be wired into multiple sockets.
          let jumped = false, read = false;
          for (const id of ids) {
            const row = rows.get(id), button = row.querySelector('.eg-name');
            if (button.getAttribute('aria-expanded') === 'true') button.click();
            const n = byId(id), hint = inspect(id);
            expect($(button.getAttribute('aria-controls')) === row.querySelector('.eg-info'), id + ' disclosure region');
            expect(button.textContent.includes(name(id)) && row.querySelector('.eg-zoom').getAttribute('aria-label') === 'Zoom to ' + name(id),
              id + ' node label');
            expect(hint && hint !== name(id) && !/undefined|\{[ab]\}/.test(hint), id + ' hint');
            if (tips?.[id]) expect(hint === tips[id], id + ' wrong tutorial tip');
            expect($('egbody').scrollWidth <= $('egbody').clientWidth + 1, id + ' outline overflow');
            const fields = [...n.el.querySelectorAll('textarea[data-f]')].filter(el =>
              ['prompt', 'system', 'q', 'question', 'text', 'sep'].includes(el.dataset.f) &&
              el.offsetHeight && !el.disabled && el.value.trim());
            if (!read && fields.some(el => el.value.length > 100)) {
              const action = row.querySelector('.eg-read');
              expect(action.offsetHeight, id + ' cannot read long text');
              action.click();
              expect(reader.open && $('egreadtitle').textContent === name(id)
                && body.scrollWidth <= body.clientWidth + 1, id + ' text panel');
              const shown = [...body.querySelectorAll('div')].map(el => el.textContent);
              expect(body.querySelectorAll('button').length === shown.length, id + ' missing copy button');
              for (const el of fields) {
                const saved = n.fields[el.dataset.f];
                if (saved) expect(shown.includes(saved.replace(/\r\n?/g, '\n')), id + '.' + el.dataset.f + ' missing text');
              }
              $('egreadclose').click();
              read = true;
            }
            const sources = g.links.filter(l => l.to.node === id);
            const targets = g.links.filter(l => l.from.node === id);
            if (n.type === 'join') {
              const input = port => sources.find(l => l.to.port === port)?.from.node;
              if (input('a') && input('b') && !tips?.[id] && hint !== check && hint !== edit)
                expect(hint.includes('“' + name(input('a')) + '” and “' + name(input('b')) + '”, in that order.'), id + ' Join order');
              expect(n.el.querySelector('textarea[data-f=sep]')?.value === (n.fields.sep ?? ' '), id + ' separator');
            }
            if (n.type === 'join' || n.type === 'combine') {
              const slot = port => port === 'a' ? 1 : port === 'b' ? 2 : Number(port.slice(3));
              sources.sort((a, b) => slot(a.to.port) - slot(b.to.port));
            }
            const expected = [];
            for (const [label, links, end] of [['Receives from', sources, 'from'], ['Sends to', targets, 'to']]) {
              for (const peer of new Set(links.map(l => l[end].node))) expected.push([label, peer, name(peer)]);
            }
            const wires = [...row.querySelectorAll('.eg-wire')];
            const listed = wires.map(w => {
              let header = w.previousElementSibling;
              while (header && header.tagName !== 'H4') header = header.previousElementSibling;
              return [header?.textContent, w.dataset.target, w.textContent];
            });
            expect(JSON.stringify(listed) === JSON.stringify(expected), id + ' connections');
            const traced = [...document.querySelectorAll('#wires .eg-trace')].map(w => w.dataset.link).sort();
            expect(JSON.stringify(traced) === JSON.stringify([...sources, ...targets].map(l => l.id).sort()), id + ' traced wires');
            if (!jumped && wires.length) {
              const jump = wires.at(-1), dest = jump.dataset.target;
              jump.click();
              expect(byId(dest).el.classList.contains('eg-current') && document.activeElement === rows.get(dest).querySelector('.eg-name') &&
                !row.querySelector('.eg-info').hidden, id + ' follow wire');
              jumped = true;
            }
            expect(view() === overview, id + ' moved the canvas');
          }
        }
        if (worked) {
          details.click();
          verifyExample();
          expect(body.textContent.includes(check), 'missing comparison in outline');
          $('egreadclose').click();
        }
        expect(view() === overview && workflow() === initial && !runningNodes.size, 'browsing changed or ran the workflow');
        // Only an explicit request to zoom should reframe a box.
        for (const id of traverse ? ids : [first]) {
          if (drawer.hidden) toggle.click();
          rows.get(id).querySelector('.eg-zoom').click();
          const r = byId(id).el.getBoundingClientRect(), frame = editor.getBoundingClientRect();
          expect(r.top >= frame.top && r.top < frame.bottom - 40 && r.left >= frame.left && r.right <= frame.right &&
            scale >= .65 && byId(id).el.classList.contains('eg-current'), id + ' unreadable zoom target');
        }
        if (!drawer.hidden) $('egclose').click();
        expect(drawer.hidden && toggle.offsetHeight && notice.textContent === runInfo && extra.hidden === !caution, 'close outline');
        expect(workflow() === initial && !runningNodes.size, 'zoom changed or ran the workflow');
      }
      return [...new Set(mistakes)];
    }, { g: x.graph, expired: x.expired, title: x.copy.title, first: x.copy.first, edit: x.copy.edit, check: x.copy.check, tips: x.copy.tips, labels: x.copy.labels,
      also: x.copy.also || [], worked: x.copy.worked, slug: x.slug, previous: x.previous, recipeRef: x.recipeRef || x.copy.recipeRef,
      caution: [beforeRunning(x.copy), x.earlierNotice].filter(Boolean).join(' '),
      blankInputs: x.blankInputs || [],
      traverse: ['file', 'community', 'artwork', 'mcp'].includes(x.kind),
      article: x.copy.articleTitle ? x.copy : undefined,
      hasSample: !!librarySample || !!related.practice || !!related.samplePdf || !!Object.keys(related.photos || {}).length ||
        !!retired?.sample.inputs.some(i => i.src),
      runInfo: x.local || related.practice || ['slice-3d', 'grimpack-v2', 'fox-view', 'greeting'].includes(x.slug) ? 'Runs on this device. No model charge.'
        : x.slug === 'custom-endpoint' ? 'Check the custom endpoint URL before sending data.'
        : 'Sign in to run models. Calls use your NanoGPT balance.' });
    const problems = [...issues, ...errors.splice(0)];
    if (problems.length) {
      failures.push(`${width} ${label}: ${problems.join(', ')}`);
      console.error(failures.at(-1));
      if (failures.length < 5) await capture();
    }
    // These buttons belong to the recorded photo, including for library
    // links whose former gallery card is no longer in the editor.
    const photos = archived ? retired.sample.inputs.filter(i => i.src) : [];
    if (photos.length) {
      await page.locator('#egsample').click();
      for (const { label, src } of photos) {
        const input = x.graph.nodes.find(n => n.type === 'upload' && n.name === label);
        const path = 'examples/gallery/' + src;
        assert.equal(await page.evaluate(id => byId(id).fields.image, input.id), path);
        const preview = page.locator('[data-id="' + input.id + '"] [data-uprev] img');
        assert.equal(await preview.evaluate(async img => { await img.decode(); return img.src; }), origin + '/' + path);
      }
      assert.equal(await page.locator('#egready').innerText(), 'Sample ready');
    }
  }

  async function checkUpdates() {
    label = 'updates';
    await fresh('/');
    const movies = [];
    page.on('request', req => {
      const path = new URL(req.url()).pathname;
      if (path.startsWith('/updates-media/') && path.endsWith('.mp4')) movies.push(path);
    });
    const trigger = page.locator('#updates');
    const more = !await trigger.isVisible();
    if (more) await page.locator('#morebtn').click();
    await trigger.press('Enter');
    await page.locator('#updateslist .field-note').first().waitFor();
    assert(await page.locator('#updatesmodal').evaluate(el => el.matches(':modal')));
    assert(await page.locator('#updatesclose').evaluate(el => document.activeElement === el));
    // Each group newest first, and nothing heavier than a picture until a line opens.
    assert.deepEqual(await page.locator('.update-group').evaluateAll(els => els.map(el => el.dataset.group)),
      ['nanoodle', 'articles', 'models', 'examples']);
    assert.equal(await page.locator('#updateslist h3').count(), 3, 'The news needs no heading');
    for (const group of await page.locator('.update-group').all()) {
      const dates = await group.locator('.update-date').evaluateAll(els => els.map(el => el.dateTime));
      assert.deepEqual(dates, [...dates].sort().reverse(), 'Newest first');
    }
    assert.equal(await page.locator('#updateslist video').count(), 0, 'Wait for a line to open');
    const older = page.locator('.update-group[data-group="articles"] .update-more');
    while (await older.count()) await older.press('Enter');
    await page.waitForFunction(n => document.querySelectorAll('.field-note').length === n,
      json('../articles.json').length);
    assert(await page.locator('#updatespanel').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    const glass = page.locator('.field-note').filter({ hasText: json('../articles.json').find(a => a.key === 'slow-mo-glass').title });
    await glass.locator('summary').press('Enter');
    await glass.locator('a[href="guide/field-notes/#slow-mo-glass"]').waitFor();
    assert.equal(await glass.locator('a[href^="https://subnano.ai/@nano_maxi/"]').count(), 1);
    assert.equal(await page.locator('#updateslist a[href*="subnano.me/"]').count(), 0);
    const source = 'updates-media/slow-mo-glass.mp4';
    assert.equal(await page.locator(`#updateslist video[data-src="${source}"]`).count(), 1);
    const clip = glass.locator('video');
    assert.deepEqual(await clip.locator('track').evaluateAll(nodes => nodes.map(n => n.srclang).sort()),
      ['de', 'en', 'es', 'fr', 'ja', 'pt']);
    await clip.scrollIntoViewIfNeeded();
    const play = glass.getByRole('button', { name: /^Play video/ });
    assert(await clip.evaluate(v => v.paused && !v.src && v.muted), 'Wait for Play');
    assert.deepEqual(movies, [], 'Opening Updates or scrolling downloaded a recording');
    if (phone) {
      await play.tap();
    } else {
      await page.route('**/' + source, route => route.fulfill({ status: 503 }), { times: 1 });
      await play.press('Enter');
      const retry = glass.getByRole('button', { name: /^Try again/ });
      await retry.waitFor();
      assert.deepEqual(movies.splice(0), ['/' + source]);
      assert(await retry.evaluate(b => b === document.activeElement && !b.hasAttribute('aria-busy')));
      await retry.press('Enter');
    }
    await clip.evaluate(checkPlayback, source);
    if (!phone) assert(await clip.evaluate(v => v === document.activeElement), 'Keyboard focus follows Play');
    assert(await clip.evaluate(v => v.muted && v.playsInline));
    assert.deepEqual(movies, ['/' + source], 'Load just the selected clip once');
    const playing = await clip.elementHandle();
    await playing.evaluate(v => v.play());
    await page.keyboard.press('Escape');
    await page.locator('#updatesmodal').waitFor({ state: 'hidden' });
    assert(await playing.evaluate(v => v.paused && !v.isConnected), 'Close stops and releases playback');
    await playing.dispose();
    assert.equal(await page.evaluate(() => document.activeElement.id), more ? 'morebtn' : 'updates');

    // The direct clip link opens only its own row, with no automatic media request.
    await page.evaluate(() => { location.hash = '#updates=moon-scout'; });
    const pip = page.locator('#updateslist details[open]');
    const pirate = pip.locator('video[data-src="updates-media/moon-scout.mp4"]');
    await pirate.waitFor();
    assert.equal(await pip.count(), 1);
    assert(await pirate.evaluate(v => !v.src && v.muted && v.paused));
    assert.deepEqual(await pirate.locator('track').evaluateAll(tracks => tracks.map(t => t.srclang).sort()),
      ['de', 'en', 'es', 'fr', 'ja', 'pt']);
    assert.equal(await pip.locator('a').first().getAttribute('href'), 'https://nanoodle.com/examples/motion/moon-scout/workflow/');
    assert.deepEqual(movies, ['/' + source]);
    await page.keyboard.press('Escape');
    await page.locator('#updatesmodal').waitFor({ state: 'hidden' });
    assert.equal(new URL(page.url()).hash, '');
  }

  async function checkPicker() {
    label = 'picker';
    const start = requests.length;
    await fresh('/#examples');
    await page.locator('#examplesmodal').waitFor();
    const visible = () => page.locator('#exampleslist article:visible').evaluateAll(cards => cards.map(c => c.dataset.slug));
    const kind = page.locator('#examplekind'), search = page.locator('#examplessearch');
    const card = slug => page.locator('#exampleslist [data-slug="' + slug + '"]');
    const topic = tag => page.locator('#exampletopics [data-topic="' + tag + '"]').click();
    const initial = await visible();
    assert.deepEqual(initial, browserCards.map(x => x.slug));
    assert.equal(new Set(initial).size, initial.length);
    assert.deepEqual(requests.slice(start).filter(p => /\/(field-notes|library)\/.*\.json$|\.mp[34]$/.test(p)), []);
    for (const [query, slug] of [['music video', 'vibemv-kid'], ['virtual staging', 'room-point'],
      ['opening titles', 'pdf-to-particle-title'], ['dubbing', 'dub-the-clip']]) {
      await search.fill(query);
      assert.equal((await visible())[0], slug, query);
    }
    await search.fill('');
    assert.deepEqual(await visible(), initial);
    for (const [slug, count, minWidth = 100] of [['one-photo-whole-campaign', 4, 800], ['lantern-night', 2, 800],
      ['restore-the-photo', 2], ['edit-with-references', 5], ['photo-to-editable-layers', 3], ['storyboard-relay', 3],
      ['stitched-holiday-cards', 4], ['bilingual-tea-poster', 1], ['same-shot-three-looks', 1],
      ['focus-check', 2], ['anamorphosis-check', 2], ['chladni-check', 2], ['scale-check', 2],
      ['rewrite-check', 2], ['constellation-check', 2], ['bar-chart-audit', 1], ['barcode-check', 1],
      ['fret-check', 1], ['metro-map-audit', 1]]) {
      await card(slug).locator('.ex-preview').click();
      const stills = page.locator('#examplephotos img');
      assert.equal(await stills.count(), count);
      assert(await stills.evaluateAll(async (nodes, width) => {
        await Promise.all(nodes.map(image => image.decode()));
        return nodes.every(image => image.naturalWidth >= width && image.closest('a').href === image.src);
      }, minWidth), slug);
      const table = page.locator('#examplephotos table');
      if (slug === 'bar-chart-audit') assert.match(await table.innerText(), /Latte\s+68/);
      else if (slug === 'barcode-check') assert.match(await table.innerText(), /Clay Soap\s+004927139027\s+004927138600/);
      else assert.equal(await table.count(), 0);
      assert(await page.locator('#examplefilm').evaluate(el => el.scrollWidth <= el.clientWidth), slug);
      await page.keyboard.press('Escape');
      assert.equal(await stills.count(), 0);
    }
    const listen = card('radio-play').getByRole('link', { name:/^Play audio/ });
    await listen.click();
    const voice = page.locator('#examplevoice audio');
    await voice.evaluate(checkPlayback, 'radio-play.mp3');
    assert.equal(await page.locator('#examplephotos:visible, #examplefilm video:visible').count(), 0);
    const [, , , [time, line]] = browserCards.find(c => c.slug === 'radio-play').audio.lines;
    const cue = page.locator('#examplelines button').nth(3);
    assert((await cue.innerText()).includes(line));
    await cue.click();
    await page.waitForFunction(t => {
      const a = document.querySelector('#examplevoice audio');
      return !a.paused && a.currentTime >= t && a.currentTime < t + 3;
    }, time);
    await page.keyboard.press('Escape');
    assert(await voice.evaluate(a => a.paused && !a.src));
    assert.equal(await page.locator('#examplelines button').count(), 0);
    assert(await listen.evaluate(el => el === document.activeElement));
    await kind.selectOption('interactive');
    assert.deepEqual((await visible()).sort(), [...playerSlugs, ...Object.keys(handsOn)].sort());
    for (const [slug, href] of Object.entries(handsOn)) {
      const sample = card(slug).locator(slug === 'film-the-flip' ? '.ex-actions a' : '.ex-preview');
      assert.equal(await sample.getAttribute('href'), href);
    }
    for (const slug of playerSlugs) {
      const sample = card(slug).getByRole('link', { name:/^Try sample/ });
      assert.equal(await sample.getAttribute('href'), 'examples/library/play/' + slug + '/');
    }
    await kind.selectOption('starter');
    assert.equal((await visible()).length, galleryStarters.length);
    await search.fill('logo svg');
    assert.deepEqual(await visible(), ['sketch-to-svg-starter']);
    await kind.selectOption('model');
    await page.locator('#examplesreset').click();
    assert.deepEqual(await visible(), initial);
    await kind.selectOption('model');
    assert((await visible()).includes('mesh-diet-starter'));
    await kind.selectOption('');
    await topic('product');
    assert((await visible()).includes('product-spin-360'));
    await topic('motion');
    assert((await visible()).includes('product-spin-360'));
    await kind.selectOption('field');
    await search.fill('moónbloom');
    assert.deepEqual(await visible(), ['pdf-to-particle-title']);
    await kind.selectOption('pdf');
    const brief = card('pdf-to-particle-title');
    assert.match(await brief.innerText(), /Uses credit/);
    const play = brief.locator('.ex-preview');
    await play.press('Enter');
    const clip = page.locator('#examplefilm video');
    await clip.evaluate(checkPlayback, 'pdf-to-particle-title.mp4');
    assert.equal(await page.locator('#examplephotos:visible, #examplevoice:visible').count(), 0);
    await page.keyboard.press('Escape');
    await page.locator('#examplefilm').waitFor({ state:'hidden' });
    assert(await clip.evaluate(v => v.paused && !v.src));
    assert(await play.evaluate(el => el === document.activeElement));
    assert.equal(await search.inputValue(), 'moónbloom');
    await play.click();
    await page.locator('#examplefilmopen').click();
    await page.locator('#egsample').click();
    const sample = readFileSync(resolve(root, 'field-notes/media/66-moonbloom.pdf')).toString('base64');
    const pdf = () => page.evaluate(() => byId('brief').fields.document);
    assert.equal((await pdf()).split(',')[1], sample);
    assert.equal(await page.locator('#egready').innerText(), 'Sample ready');
    assert.equal(new URL(page.url()).hash, '');
    await page.locator('#egtoggle').press('Control+z');
    assert.equal(await pdf(), '');
    await page.locator('#egtoggle').press('Control+Shift+z');
    assert.equal((await pdf()).split(',')[1], sample);
    const mine = await page.evaluate(() => {
      const n = byId('brief');
      const custom = n.fields.document.replace('66-moonbloom.pdf', 'different.pdf');
      setDocumentInput(n, custom);
      $('egsample').click();
      flushSave();
      openExamples();
      return custom;
    });
    assert.equal(await pdf(), mine, 'Use sample replaced a personal file');
    await kind.selectOption('local');
    await topic('sound');
    const pip = card('pip-radio');
    assert(await pip.isVisible());
    assert.match(await pip.innerText(), /Runs locally/);
    assert(await brief.isHidden());
    await pip.locator('.ex-preview').click();
    await clip.evaluate(checkPlayback, 'pip-radio.mp4');
    assert.deepEqual(await clip.locator('track').evaluateAll(ts => ts.map(t => t.srclang).sort()),
      ['de', 'en', 'es', 'fr', 'ja', 'pt']);
    await page.locator('#examplefilmclose').click();
    tamper = true;
    await pip.locator('button').click();
    await pip.locator('[role=alert]').waitFor();
    assert.equal(await pdf(), mine, 'mismatched file replaced work');
    tamper = false;
    let release;
    delay = new Promise(resolve => { release = resolve; });
    const request = page.waitForRequest('**/examples/face/pip-radio.json');
    await pip.locator('button').click();
    await request;
    await page.locator('#examplesclose').click();
    release();
    delay = null;
    await page.waitForFunction(() => !document.querySelector('#exampleslist [aria-busy]'));
    assert.equal(await pdf(), mine, 'late download replaced work');
    await page.evaluate(() => openExamples());
    await pip.locator('button').click();
    await page.waitForFunction(() => exampleGuide?.copy.slug === 'pip-radio');
    await page.evaluate(() => openExamples());
    await brief.locator('button').click();
    await page.waitForFunction(() => exampleGuide?.copy.slug === 'pdf-to-particle-title');
    assert.equal(await pdf(), mine, 'reopening the same project lost an edit');
    for (const name of ['product','design','motion','game','sound','writing']) {
      await page.evaluate(s => { location.hash = '#examples=' + s; }, name);
      await page.locator('#exampletopics [data-topic="' + name + '"][aria-pressed=true]').waitFor();
      assert.equal(await kind.inputValue(), '');
      assert.deepEqual((await visible()).sort(), browserCards.filter(x => x.topics.includes(name)).map(x => x.slug).sort());
    }
    await page.evaluate(() => { location.hash = '#examples=field'; });
    await page.locator('#exampletopics [data-topic=""][aria-pressed=true]').waitFor();
    assert.equal(await kind.inputValue(), 'field');
    assert.deepEqual((await visible()).sort(), browserCards.filter(x => x.kind === 'field' || x.related).map(x => x.slug).sort());
    await search.fill('camp badge');
    assert(await card('sketch-to-svg').locator('a[href="guide/field-notes/#three-new-inputs"]').isVisible());
    await search.fill('gemini-3.8-flash');
    assert(await brief.isVisible());
    await kind.selectOption('library');
    await search.fill('join-two-shots');
    await card('join-two-shots').locator('button').click();
    await page.waitForFunction(() => exampleGuide?.copy.slug === 'join-two-shots');
    await page.evaluate(() => openExamples());
    await search.fill('logo svg');
    await card('sketch-to-svg-starter').locator('button').click();
    await page.waitForFunction(() => exampleGuide?.copy.kind === 'starter');
    assert.equal(await page.evaluate(() => exampleGuide.copy.slug), 'sketch-to-svg');
    assert.equal(await page.evaluate(() => graph.nodes.find(n => n.type === 'upload')?.id), 'src');
    await page.evaluate(() => openExamples());
    await search.fill('film-the-flip');
    await card('film-the-flip').locator('button').click();
    await page.waitForFunction(() => exampleGuide?.copy.slug === 'film-the-flip');
    assert.equal(await page.evaluate(() => exampleGuide.copy.first), 'film');
    const angle = page.locator('#sprite-film-azimuth');
    assert.equal(await angle.inputValue(), '24');
    await angle.fill('-35');
    await angle.press('Tab');
    assert.equal(await page.evaluate(() => +byId('film').fields.azimuth), -35);
    assert.equal(await page.evaluate(() => +byId('pixels').fields.yaw), 0);
    assert.equal(await page.evaluate(() => runningNodes.size), 0);
    for (const { slug, graph: current } of fieldWorkflows.filter(x => x.copy.published)) {
      const original = readFileSync(resolve(base, 'scripts/fixtures/subnano', slug + '.json'));
      await fresh('/#g=' + gzipSync(original).toString('base64url'));
      await page.waitForFunction(name => exampleGuide?.copy.slug === name, slug);
      const size = current.nodes.find(n => n.id === 'art').fields.size;
      assert.equal(await page.evaluate(() => byId('art').fields.size), size);
      assert.equal(await page.evaluate(() => exampleGuide.copy.kind), 'field');
      assert.equal(await page.evaluate(data => linkedExample({ ...data, name:'Private edit' }), JSON.parse(original)), null);
      if (slug === 'pdf-to-particle-title') {
        await page.locator('#egsample').click();
        assert.equal((await pdf()).split(',')[1], sample);
      }
      await fresh('/');
      await page.locator('#loadfile').setInputFiles(resolve(base, 'scripts/fixtures/subnano', slug + '.json'));
      await page.waitForFunction(name => exampleGuide?.copy.slug === name, slug);
      assert.equal(await page.evaluate(() => byId('art').fields.size), size);
    }
    for (const slug of ['bar-chart-audit', 'barcode-check', 'metro-map-audit', 'fret-check']) {
      const [[id, path]] = Object.entries(libraryInputPhotos(slug));
      await page.evaluate(() => openExamples());
      await card(slug).locator('.ex-preview').click();
      await page.locator('#examplefilmopen').click();
      await page.waitForFunction(s => exampleGuide?.copy.slug === s, slug);
      assert(!await page.evaluate(id => byId(id).fields.image, id));
      await page.locator('#egsample').click();
      const input = await page.evaluate(async id => {
        const src = byId(id).fields.image;
        return [src, (await sampleInput(src, 'image')).startsWith('data:image/png;base64,'), runningNodes.size];
      }, id);
      assert.deepEqual(input, [path, true, 0], slug);
      assert(await page.locator('#egsample').isHidden());
    }
    assert.deepEqual(errors, []);
    console.log(width + 'px: project filters, playback, comparisons, sample inputs and protected workspace changes checked');
  }

  try {
    if (!companion && ['picker', 'links', 'all'].includes(group)) {
      await checkPicker();
      if (group === 'picker') return;
    }
    if (!companion && ['apps', 'all', 'media'].includes(group)) {
      // The dock changes the available width on desktop and height on a
      // phone. Even a very short transition can leave the camera or wires
      // measured from the previous layout in Firefox and WebKit.
      label = 'reduced-motion-outline';
      await fresh('/#library=bistable-check');
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.locator('#egtoggle').press('Enter');
      const output = page.locator('#eglist .eg-name').last();
      await output.press('Enter');
      for (const open of [true, false]) {
        if (!open) await output.press('Escape');
        assert.equal(await page.locator('#egpanel').isVisible(), open);
        const issues = await page.evaluate(async () => {
          await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const bad = [], frame = exampleGuide.frame;
          if (frame.width !== editor.clientWidth || frame.height !== editor.clientHeight || !graphFitsViewport(1))
            bad.push('stale canvas size');
          const wires = new Map([...document.querySelectorAll('#wires .wire')].map(w => [w.dataset.link, w]));
          const ports = [...document.querySelectorAll('.port.filled')];
          if (!graph.links.length) bad.push('empty workflow');
          for (const { id, from, to } of graph.links) {
            const wire = wires.get(id);
            if (!wire) { bad.push(id); continue; }
            for (const [p, dir, length] of [[from, 'out', 0], [to, 'in', wire.getTotalLength()]]) {
              const el = ports.find(({ dataset: d }) => d.node === p.node && d.port === p.port && d.dir === dir);
              if (!el) { bad.push(p.node + ' missing ' + p.port); continue; }
              const a = portCenter(el), b = wire.getPointAtLength(length);
              if (Math.hypot(a.x - b.x, a.y - b.y) > 1) bad.push(id + ' ' + dir);
            }
          }
          return bad;
        });
        assert.deepEqual(issues, [], 'misaligned with outline ' + (open ? 'open' : 'closed'));
      }
      assert.deepEqual(errors, []);

      const { verifyInputPreviews } = await import('./smoke-practice.mjs');
      await verifyInputPreviews({ width, requests, mediaScope, open: async (id, href) => {
        assert.deepEqual(errors, [], label);
        label = 'preview-' + id;
        console.log(width + 'px: checking input previews for ' + id);
        await fresh(href);
        return page;
      } });
      const { checkPlayerGuidance, keepAppFrame } = await import('./lib/player-guidance.mjs');
      await checkPlayerGuidance({ width, cards, mediaOnly: group === 'media',
        greetingOnly: mediaScope === 'playback', open: async (id, href, chatGate) => {
        assert.deepEqual(errors, [], label);
        label = 'app-' + id;
        console.log(width + 'px: opening shared form for ' + id);
        return keepAppFrame(async () => { await fresh(href, chatGate); return page; });
      } });
      assert.deepEqual(errors, [], label);
      if (group === 'media' && mediaScope !== 'playback') {
        await checkUpdates();
        assert.deepEqual(errors, [], label);
      }
      if (group !== 'all') return;
    }
    if (companion) {
      for (const [i, x] of companion.graphs.entries()) {
        label = x.slug.replaceAll('/', '-');
        if (i % 10 === 0) await fresh(x.href);
        else assert.equal(await open(x.href), true, label);
        const problems = await page.evaluate(async ({ graph: g, slug }) => {
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const out = [];
          const invalid = invalidWireMessage(graph.links, byId) || unconditionalInputConflict(graph.links, byId);
          if (invalid) out.push(invalid);
          if (graph.nodes.length !== g.nodes.length || graph.links.length !== g.links.length) out.push('graph size');
          for (const [j, n] of graph.nodes.entries()) {
            const expected = g.nodes.find(m => m.id === n.id);
            if (!expected || expected.type !== n.type || n._unsupportedNode) out.push(n.id + ' type');
            for (const [key, value] of Object.entries(expected?.fields || {})) {
              // The teaser repeats its size for older headless clients. The
              // editor removes only that duplicate from the extra options.
              if (key === 'modelOpts' && n.type === 'tvideo' && value.resolution === n.fields.resolution &&
                  Object.keys(value).length === 1 && JSON.stringify(n.fields[key]) === '{}') continue;
              if (JSON.stringify(n.fields[key]) !== JSON.stringify(value)) out.push(n.id + '.' + key + ' changed');
            }
            // These caller-provided inputs deliberately start blank. Check that
            // a human can fill them without changing the wiring or running a model.
            if (n.type === 'text' && missingRequiredPrompt(n)) {
              const sample = {
                'market-idea-to-image.json': ['Idea', 'A fox at a station'],
                'market-idea-to-clip.json': ['Idea', 'A train arrives at dawn'],
                'market-character.json': ['Character', 'A fox conductor'],
                'market-sing.json': ['Song idea', 'The last train home'],
                'og-card.noodle-graph.json': ['Post', 'The town library now stays open late'],
                'pr-describe.noodle-graph.json': ['Diff', '-old name\n+new name'],
                'ui-mockup.noodle-graph.json': ['Feature', 'A library search page with a list of loans'],
                'visual-judge.noodle-graph.json': ['Spec', 'Show three pricing cards and a Buy button'],
              }[slug.split('/').at(-1)];
              if (sample && n.name === sample[0]) n.fields.text = sample[1];
            }
            if (modelDrifted(n) || missingRequiredPrompt(n)) {
              out.push(n.id + ' model or prompt');
            }
            for (const m of graph.nodes.slice(j + 1)) {
              if (n.x < m.x + m.el.offsetWidth && m.x < n.x + n.el.offsetWidth &&
                  n.y < m.y + m.el.offsetHeight && m.y < n.y + n.el.offsetHeight) {
                out.push('overlap ' + n.id + '/' + m.id);
              }
            }
          }
          if (runningNodes.size) out.push('automatic run');
          if (document.querySelectorAll('.wire').length < g.links.length) out.push('hidden wires');
          return out;
        }, x);
        if (problems.length) {
          failures.push(width + ' ' + x.slug + ': ' + problems.join(', '));
          console.error(failures.at(-1));
          if (failures.length <= 4) await capture();
        }
      }
      for (const app of companion.apps) {
        label = 'showcase-' + app.slug;
        await page.goto(origin + app.href, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(name => document.getElementById('bar-title')?.textContent.includes(name)
          || document.getElementById('linkerr')?.hidden === false, app.slug);
        assert.equal(await page.locator('#linkerr').isVisible(), false, label + ' blocked');
        const form = page.frameLocator('#appframe');
        await form.locator('#app-title').filter({ hasText: app.slug }).waitFor();
        await form.locator('#app-inputs [data-ns="in"]').first().waitFor({ state: 'attached' });
        await form.locator('#app-run').waitFor();
        assert.ok(await page.locator('#sharehint').evaluate(el => el.hidden), label + ' opened as edited');
        const state = await page.evaluate(() => JSON.parse(localStorage.getItem('noodle_app_state')));
        assert.deepEqual(state.graph, app.graph, label);
      }
      const last = companion.apps.at(-1);
      for (const [i, guard] of ['dirty', 'customizing', 'armed'].entries()) {
        label = 'showcase-' + last.slug + '-' + guard;
        if (guard === 'dirty') {
          const form = page.frameLocator('#appframe');
          await form.locator('#app-inputs details.opt > summary').click();
          await form.locator('#app-inputs .modelsel').first().fill('another-model');
          await page.waitForFunction(() => !document.getElementById('sharehint').hidden);
        } else {
          // Seed the consent fixture in the new document. The previous page
          // can still autosave an unarmed draft while the reload is starting.
          if (guard === 'armed') await page.addInitScript(() => {
            if (window !== top || location.pathname !== '/play' || location.hash) return;
            const key = 'noodle_app_state', state = JSON.parse(localStorage.getItem(key));
            localStorage.setItem(key, JSON.stringify({ ...state, armed: true }));
          });
          await page.evaluate(() => history.replaceState({}, '', '/play'));
          await page.reload({ waitUntil: 'domcontentloaded' });
          await page.waitForFunction(name => document.getElementById('bar-title')?.textContent.includes(name), last.slug);
          assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('noodle_app_state')).armed),
            guard === 'armed', label + ' initial consent');
          if (guard === 'customizing') await page.locator('#goal').evaluate(n => n.value = 'A new heading');
        }
        await page.goto(origin + companion.apps[i].href);
        await page.waitForFunction(() => !document.getElementById('linkerr').hidden);
        assert.ok((await page.locator('#bar-title').textContent()).includes(last.slug), guard + ' app replaced');
        if (guard === 'dirty') {
          assert.equal(await page.frameLocator('#appframe').locator('#app-inputs .modelsel').first().inputValue(), 'another-model');
        }
      }
      assert.deepEqual(errors, []);
      console.log(`${width}px: ${companion.graphs.length} companion graphs and ${companion.apps.length} apps opened`);
      return;
    }
    // A pre-curation tab stored the slug, not the download digest. It may
    // contain the visitor's edits. Restore its outline without fetching a preset.
    if (group !== 'files') {
      label = 'reopen-unlisted-tab';
      const tabs = unlisted.map(({ slug, graph, copy }, i) => {
        const edited = structuredClone(graph);
        edited.nodes.find(n => n.id === copy.first).name = 'My edited input ' + i;
        return { slug, graph: edited };
      });
      const before = requests.length;
      await fresh('/', null, null, catalogs, tabs);
      assert.equal(await page.evaluate(() => readWorkspaces().tabs.length), tabs.length);
      for (const [i, { slug, copy, sample }] of unlisted.entries()) {
        label = 'reopen-' + slug;
        if (i) await page.evaluate(id => switchWorkspace(id), 'w' + (i + 1));
        assert.equal(await page.locator('#egtitle').textContent(), copy.title);
        assert.equal(await page.evaluate(id => byId(id).name, copy.first), 'My edited input ' + i);
        assert.equal(await page.evaluate(() => currentExampleSource().source), slug);
        assert.equal(await page.locator('#egsample').isVisible(), sample.inputs.some(input => input.src));
        const input = await inspectNode(page, copy.first);
        assert((await input.innerText()).includes(copy.edit), slug + ' archived tab lost its edit hint');
      }
      assert(!requests.slice(before).some(path => path.endsWith('.json')), 'restoring a tab fetched another graph');

      // The chooser used to save just a slug. Keep edits and instructions
      // together when a different brief takes its place on the shelf.
      const replaced = savedFiles.filter(x => x.kind === 'download' && briefs[x.slug]);
      for (const [slug, copy] of Object.entries(json('../scripts/fixtures/earlier-guides.json').teaching)) {
        // Only the opening note changed for this lesson.
        replaced.push({ slug, copy, graph: json('teaching/' + slug + '.json') });
      }
      const edited = replaced.map(({ slug, graph, copy }) => {
        const draft = structuredClone(graph);
        draft.nodes.find(n => n.id === copy.first).name = 'My ' + slug;
        return { slug, graph: draft };
      });
      label = 'reopen-replaced-tabs';
      await fresh('/', null, null, catalogs, edited);
      for (const [i, { slug, copy }] of replaced.entries()) {
        const older = 'w' + (i + 1);
        const latest = cards.find(x => x.slug === slug).copy;
        const choose = () => page.evaluate(slug => {
          loadExample(EXAMPLES.findIndex(e => e.slug === slug));
          return readWorkspaces().active;
        }, slug);
        label = 'reopen-replaced-' + slug;
        await page.evaluate(id => switchWorkspace(id), older);
        assert.equal(await page.locator('#egtitle').textContent(), copy.title);
        assert.equal(await page.evaluate(() => exampleGuide.copy.edit), copy.edit);
        const created = await choose();
        assert.notEqual(created, older, slug + ' reused the edited tab');
        assert.equal(await page.locator('#egtitle').textContent(), latest.title);
        await page.evaluate(id => switchWorkspace(id), older);
        assert.equal(await page.evaluate(id => byId(id).name, copy.first), 'My ' + slug);
        assert.equal(await page.locator('#egtitle').textContent(), copy.title);
        assert.equal(await choose(), created, slug + ' duplicated the new tab');
      }
      assert.equal(await page.evaluate(() => readWorkspaces().tabs.length), 2 * replaced.length);
      assert(!requests.slice(before).some(path => path.endsWith('.json')), 'restoring an earlier brief fetched another graph');
    }
    // Older bookmarks, portable links and local files still open with the
    // archived walkthrough. They should never reappear on the example shelf.
    if (group !== 'files') for (const saved of unlisted) {
      const { slug, href, copy, sample } = saved;
      label = 'unlisted-' + slug;
      await fresh(href);
      await inspect(saved);
      assert.equal(await page.evaluate(id => EXAMPLES.some(e => e.slug === id), slug), false);
      const guide = origin + '/guide/examples/' + slug;
      await page.route(guide, route => route.fulfill({ path: resolve(base, 'guide/examples/' + slug + '.html') }));
      if (reruns[slug]) {
        await page.goto(origin + '/examples/gallery/#' + slug + '--previous', { waitUntil: 'commit' });
        await page.waitForURL(guide + '#previous');
        assert(await page.locator('details#previous').evaluate(d => d.open), slug + ' earlier result stayed hidden');
      }
      for (const alt of sample.alternates || []) {
        const id = slug + '--' + alt.id;
        await page.goto(origin + '/examples/gallery/#' + id, { waitUntil: 'commit' });
        await page.waitForURL(guide + '#' + id);
        assert(await page.locator('details#' + id).evaluate(d => d.open));
      }
      await page.goto(origin + '/examples/gallery/#' + slug, { waitUntil: 'commit' });
      await page.waitForURL(guide + '#result');
      assert(await page.locator('#result').isVisible());
      for (const output of [...sample.outputs, ...(reruns[slug]?.outputs || [])]) {
        assert(await page.locator('a[download][href="/examples/gallery/' + output.src + '"]').count(), output.src);
      }
      await page.locator('a.primary').click();
      await page.waitForFunction(title => typeof appWorkspaceReady !== 'undefined' && appWorkspaceReady &&
        !wsRestorePending && $('egtitle').textContent === title, copy.title);
      await inspect(saved);
    }
    for (let i = 0; i < cases.length; i++) {
      const x = cases[i];
      if (i && i % 50 === 0) console.log(`${width}px: ${i} workflows opened`);
      label = (x.earlier ? 'earlier-' : '') + x.kind + '-' + x.slug;
      // Exercise cold boot, then actual same-tab hash changes with a live workspace.
      const last = cases[i - 1];
      if (i % 16 === 0 || last?.kind !== x.kind || catalogsFor(last) !== catalogsFor(x)) {
        await fresh(x.href, null, null, catalogsFor(x));
      } else if (x.kind !== 'file') assert.equal(await open(x.href), true, label);
      if (x.kind === 'file') {
        // Two files in a row can have one title, so wait for a guide that was not there before.
        const before = await page.evaluateHandle(() => exampleGuide);
        await page.locator('#loadfile').setInputFiles(resolve(root, x.file));
        await page.waitForFunction(([before, title]) => exampleGuide !== before && !$('exampleguide').hidden && $('egtitle').textContent === title, [before, x.copy.title]);
      }
      await inspect(x);
      if (x.earlier || x.kind === 'mcp' || archiveBySlug.has(x.slug) || x.file?.endsWith('/starter.json')) {
        // Wording alone must never let someone's edited file borrow a guide.
        const changed = x.kind === 'mcp' ? json(x.file) : structuredClone(x.graph);
        changed.nodes[0].x = (changed.nodes[0].x ?? 0) + 1;
        assert.equal(await page.evaluate(g => linkedExample(g), changed), null, label);
      }
    }
    console.log(`${width}px: ${cases.length} workflow imports checked`);
    if (released.length && group === 'files') {
      // Check each unlisted bookmark and each replacement. A named route
      // must accept exactly one digest, even when both guides still exist.
      for (const { slug, archived, copy, recipeRef } of released) {
        const named = await page.evaluate(async slug => (await namedExample('#library=' + slug)).copy, slug);
        assert.equal(!!named.previous, archived, slug + ' wrong named download');
        assert.equal(named.recipeRef, archived ? recipeRef : undefined, slug + ' wrong recipe release');
        const expected = archived ? copy : libraryWorkflows.find(x => x.slug === slug).copy;
        for (const field of ['title', 'first', 'also', 'edit', 'worked']) {
          assert.deepEqual(named[field], expected[field], slug + ' named ' + field);
        }
      }
    }
    if (oldRoot && group === 'files') {
      // A portable copy can reopen offline. The current named route
      // must reject the exact same bytes if a stale cache serves them.
      const archived = await page.evaluate(async () => (await namedExample('#library=luhn-check')).copy);
      assert(archived.previous && archived.worked && archived.caution);
      assert.equal(archived.first, json('../scripts/fixtures/previous-library.json')['luhn-check'].first);
      const old = previous.find(x => x.slug === 'fold-check');
      const pattern = '**/library/fold-check.json';
      const stale = route => route.fulfill({ json: old.graph });
      await page.route(pattern, stale);
      assert.equal(await page.evaluate(async () => (await namedExample('#library=fold-check')).problem), 'mismatch');
      await page.unroute(pattern, stale);
      assert.equal(await page.evaluate(async () => (await namedExample('#library=fold-check')).copy.earlierFirst), undefined);
    }
    // In CI the file and link lists run on separate workers. Only run the
    // interactive scenarios once, on the link worker or a full local run.
    if (group === 'files') return;
    // The browser consumes a shortcut. On a later visit there is no hash
    // to import, and tab history (including expanded rows) is gone.
    label = 'reopen-example';
    await fresh('/#library=restore-the-photo');
    const reopen = async () => {
      assert.equal(new URL(page.url()).hash, '');
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => appWorkspaceReady && !wsRestorePending);
      assert.equal(await page.locator('#canvashint:visible,#connecthint:visible,#egpanel:visible,.eg-current').count(), 0);
    };
    const originalTab = await page.evaluate(() => readWorkspaces().active);
    await zoomToNode(page, 'photo');
    const scan = page.locator('[data-id="photo"] .node-name');
    await scan.fill('Family album');
    await scan.blur();
    await page.waitForFunction(() => !saveT && byId('photo').name === 'Family album');
    const camera = () => page.evaluate(() => [panX, panY, scale]);
    await inspectNode(page, 'restore');
    const closeUp = await camera();
    assert.equal(await open('/#example=product-shot-to-3d'), true);
    const productTab = await page.evaluate(() => readWorkspaces().active);
    const downloadsBefore = requests.filter(path => path.endsWith('.json')).length;
    await reopen();
    await page.waitForFunction(() => graphFitsViewport(1));
    await inspectNode(page, 'img');
    await page.waitForFunction(() => graphFitsViewport(1));
    await page.evaluate(id => switchWorkspace(id), originalTab);
    assert.equal(await scan.inputValue(), 'Family album');
    assert.deepEqual(await camera(), closeUp, 'reopening moved the saved camera');
    assert.equal(await page.locator('#egpanel').isVisible(), false);
    const savedRepair = await inspectNode(page, 'restore');
    assert.equal((await savedRepair.locator('[data-target="photo"]').innerText()).trim(), 'Family album');
    assert.equal(requests.filter(path => path.endsWith('.json')).length, downloadsBefore, 'reopening fetched another graph');
    assert.ok(await page.evaluate(() => !/sourceKey|exampleFit/.test(JSON.stringify([serializeGraph(), shareableGraph()]))));
    // Replacing a recognized example with an edited file must remove its
    // association, even if both graphs have the same node IDs and names.
    label = 'reopen-private-file';
    const personal = structuredClone(libraryWorkflows.find(x => x.slug === 'restore-the-photo').graph);
    personal.nodes.find(n => n.id === 'restore').x += 1;
    const loadPrivate = async () => {
      await page.locator('#loadfile').setInputFiles({
        name: 'restore-the-photo.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(personal)),
      });
      await page.waitForFunction(() => byId('photo')?.name === 'Damaged photo' && $('exampleguide').hidden);
    };
    await loadPrivate();
    // Switch before the debounced save from Undo has fired.
    await page.evaluate(id => { undo(); switchWorkspace(id); }, productTab);
    await reopen();
    await page.evaluate(id => switchWorkspace(id), originalTab);
    assert.equal(await scan.inputValue(), 'Family album');
    assert.ok(await page.locator('#egtoggle').isVisible(), 'Undo lost its outline on reload');
    await loadPrivate();
    await reopen();
    assert.ok(await page.locator('#exampleguide').isHidden());
    assert.equal(await scan.inputValue(), 'Damaged photo');
    await page.mouse.move(1, 1);
    await page.evaluate(() => { panX += 1000; applyWorld(); redraw(); });
    await page.locator('#fit').click();
    assert.ok(await page.evaluate(() => graphFitsViewport(1)));
    // Loading the published file itself restores its notes, including on
    // a fresh visit. No network lookup is needed.
    label = 'reopen-downloaded-example';
    const writer = tutorialWorkflows().find(x => x.slug === 'choose-a-writer');
    await page.locator('#loadfile').setInputFiles(resolve(root, writer.file));
    await page.waitForFunction(() => exampleGuide?.copy.slug === 'choose-a-writer');
    const layout = () => page.evaluate(() => graph.nodes.map(n => [n.id, n.x, n.y]));
    const spaced = await layout();
    await reopen();
    assert.deepEqual(await layout(), spaced, 'reopened the file before spacing the boxes');
    await inspect({ ...writer, kind: 'file' });
    assert.equal(requests.filter(path => path.endsWith('.json')).length, downloadsBefore);
    assert.deepEqual(errors, []);
    // The hosted reply has no coordinates. Once placed, it belongs to the
    // user. Reloading must keep their positions, draft and original models.
    label = 'reopen-mcp-reply';
    const reply = hosted.find(x => x.slug === 'humanize-comment');
    await fresh(reply.href);
    await zoomToNode(page, 'draft');
    const replyDraft = page.locator('[data-id="draft"] textarea[data-f="text"]');
    await replyDraft.fill('I can bring them on Friday.');
    await replyDraft.blur();
    assert.equal(await page.evaluate(() => {
      const n = byId('draft');
      n.x -= 180;
      n.el.style.left = n.x + 'px';
      redraw();
      return !!flushSave();
    }), true);
    const editedReply = await layout();
    await reopen();
    assert.deepEqual(await layout(), editedReply, 'hosted positions replaced a saved edit');
    assert.equal(await replyDraft.inputValue(), 'I can bring them on Friday.');
    assert.equal(await page.locator('#egtitle').textContent(), reply.copy.title);
    assert.equal(await page.locator('#wires .wire').count(), reply.graph.links.length);
    assert.deepEqual(await page.evaluate(() => graph.nodes.filter(n => n.fields.model).map(n => n.fields.model)),
      reply.graph.nodes.filter(n => n.fields.model).map(n => n.fields.model));
    assert.deepEqual(errors, []);
    // A field note can use a different model from the recorded run.
    // Keep its comparison and source after a reload, outside the graph.
    label = 'reopen-field-note';
    const prequel = fieldWorkflows.find(x => x.slug === 'glass-prequel');
    await fresh(prequel.href);
    await reopen();
    await inspect(prequel);
    // "start" in the file appears as "Backward" in the editor.
    const settings = await page.locator('[data-id="before"] select').evaluateAll(els => els
      .filter(el => ['extend', 'start'].includes(el.value))
      .map(el => [el.parentElement.querySelector('label').textContent, el.selectedOptions[0].textContent]));
    assert.equal(settings.length, 2);
    for (const text of settings.flat())
      assert.ok((prequel.copy.edit + ' ' + prequel.copy.change).includes(text), 'missing visible setting ' + text);
    assert.ok(await page.evaluate(url => !JSON.stringify([serializeGraph(), shareableGraph()]).includes(url), prequel.copy.url));
    if (phone) {
      label = 'workspace-menu-over-outline';
      await fresh('/#example=restore-the-photo');
      await page.setViewportSize({ width: 320, height: 480 });
      const repair = await inspectNode(page, 'restore');
      await repair.locator('.eg-wire[data-target="photo"]').tap();
      await page.locator('#runest').waitFor({ state: 'visible' });
      // On a short screen the Run estimate used to intercept this tap.
      await page.locator('#wsdrop').tap();
      await page.locator('#wsdropmenu [data-ws="ask"]').tap();
      assert.equal(await page.evaluate(() => readWorkspaces().tabs.length), 2);
      assert.ok(await page.locator('#exampleguide').isHidden());
      await page.locator('#wsdrop').tap();
      await page.locator('#wsdropmenu .wsrow.on .wsx').tap();
      await page.locator('#egpanel').waitFor({ state: 'visible' });
      assert.equal(await page.locator('.eg-name[aria-expanded="true"]').count(), 2);
      if (await page.locator('#wsdropmenu').isHidden()) await page.locator('#wsdrop').tap();
      assert.ok(await page.evaluate(() => $('wsdropmenu').getBoundingClientRect().bottom <=
        $('wscloseundo').getBoundingClientRect().top), 'Undo covers the workspace menu');
      await page.locator('#wscloseundo-action').tap();
      assert.ok(await page.locator('#exampleguide').isHidden());
      assert.deepEqual(errors, []);
    }
    // A large graph used to scan every connector for each rebuilt input.
    // Count real DOM sweeps instead of relying on a machine-specific deadline.
    label = 'bulk-port-updates';
    await fresh(archivedTree.href);
    const sweeps = await page.evaluate(data => {
      const all = document.querySelectorAll;
      let count = 0;
      document.querySelectorAll = function (selector) {
        if (selector === '.port') count++;
        return all.call(this, selector);
      };
      const measure = fn => {
        count = 0;
        fn();
        const filled = [...document.querySelectorAll('.port.filled')];
        const port = (p, dir) => filled.find(({ dataset: d }) =>
          d.dir === dir && d.node === p.node && d.port === p.port);
        const wires = new Map([...document.querySelectorAll('#wires .wire')].map(w => [w.dataset.link, w]));
        const connected = graph.links.every(({ id, from, to }) => {
          const a = port(from, 'out'), b = port(to, 'in'), wire = wires.get(id);
          if (!a || !b || !wire) return false;
          const start = portCenter(a), end = portCenter(b);
          return wire.getAttribute('d') === wirePath(start.x, start.y, end.x, end.y);
        });
        const locked = document.querySelectorAll('textarea.wired:disabled').length;
        return { count, connected, locked };
      };
      try {
        return [measure(() => applyGraphData(data)), measure(() => refreshAllPrices())];
      } finally {
        delete document.querySelectorAll;
      }
    }, archivedTree.graph);
    for (const { count, connected, locked } of sweeps) {
      assert.ok(connected, 'wire paths must reach every connected port');
      assert.equal(locked, 9, 'the tree has nine wired text inputs');
      assert.ok(count <= 2, 'scanned every connector ' + count + ' times');
    }
    assert.deepEqual(errors, []);

    // The public directory can arrive before the model catalog. Connected video
    // sockets need to exist on that very first paint, including offline reloads.
    label = 'slow-video-catalog';
    let unblockVideo;
    videoGate = new Promise(resolve => { unblockVideo = resolve; });
    const train = fieldWorkflows.find(x => x.slug === 'gingerbread-train');
    await fresh(train.href);
    try {
      for (const slug of ['gingerbread-train', 'second-angle', 'harvest-depth', 'goldfish-loop', 'fox-beach', 'swap-the-character']) {
        // Old bookmarks still need the pending video port on first paint.
        const x = [...fieldWorkflows, ...cards, ...unlisted].find(x => x.slug === slug);
        assert(x, 'Missing slow-catalog fixture for ' + slug);
        if (x !== train) assert.equal(await open(x.href), true, slug);
        await inspect(x);
        const pending = await page.locator('.port[data-pending-video]').count();
        assert.equal(pending, slug === 'harvest-depth' ? 4 : 1, slug);
      }
      assert.equal(await open(train.href), true);
      const attempt = await page.evaluate(async () => {
        const calls = [];
        const ctx = { genImage() { calls.push('image'); }, genVideo() { calls.push('video'); } };
        await runGroup(['shot'], ctx);
        return { calls, message: byId('shot').el.querySelector('.err')?.textContent };
      });
      assert.deepEqual(attempt.calls, [], 'a paid ancestor ran before the model list arrived');
      assert.match(attempt.message, /video model list/);
      await page.evaluate(() => removeLink(graph.links.find(l => l.to.port === 'keyframe').id));
      assert.equal(await page.locator('.port[data-pending-video]').count(), 0, 'deleted wire left a placeholder');
      await page.evaluate(() => undo());
      assert.equal(await page.locator('.port[data-pending-video]').count(), 1);
    } finally {
      unblockVideo();
      videoGate = undefined;
    }
    await page.waitForFunction(() => !!catalogs.video?.length && !document.querySelector('[data-pending-video]'));
    assert.equal(await page.locator('[data-port="keyframe"][data-dir="in"]').count(), 1);
    assert.equal(await page.locator('[data-keyframetime-in]').inputValue(), '3');
    await inspect(train);
    // A shared song can open before its model metadata. It must show the
    // lyrics connection immediately and keep exactly one copy after refresh.
    label = 'slow-audio-catalog';
    const song = unlisted.find(x => x.slug === 'sing');
    const checkLyrics = async () => {
      const edge = song.graph.links.find(l => l.to.port === 'lyrics');
      const wire = page.locator(`#wires .wire[data-link="${edge.id}"]`);
      assert.equal(await wire.count(), 1, 'missing or duplicate lyrics wire');
      const gap = await wire.evaluate((line, id) => {
        const port = byId(id).el.querySelector('.port.filled[data-port="lyrics"]');
        const a = portCenter(port), b = line.getPointAtLength(line.getTotalLength());
        return Math.hypot(a.x - b.x, a.y - b.y);
      }, edge.to.node);
      assert.ok(gap <= 1, 'lyrics wire misses its input by ' + gap);
    };
    let unblockAudio;
    audioGate = new Promise(resolve => { unblockAudio = resolve; });
    try {
      // The language models arrive after the cards, the audio models later still. The first list must not wait for the last.
      await fresh(song.href, new Promise(r => setTimeout(r, 2000)));
      await page.waitForFunction(() => graph.nodes.filter(n => n.type === 'llm')
        .every(n => n.el.querySelector('[data-mp]').textContent), null, { timeout: 5000 });
      assert.equal(await page.locator('[data-pf="instrumental"]').count(), 0);
      await checkLyrics();
      const lyrics = page.locator('[data-pf="lyrics"]');
      assert.equal(await lyrics.count(), 1);
      assert.ok(await lyrics.isHidden(), 'connected field must collapse to a chip');
      await page.evaluate(() => removeLink(graph.links.find(l => l.to.port === 'lyrics').id));
      assert.ok(await lyrics.isVisible(), 'disconnecting exposes the editable words');
      // A card grows and the view is fitted again before the undo. It must still count as fitted afterwards.
      assert.ok(await page.evaluate(async () => {
        const before = scale;
        graph.nodes.find(n => n.type === 'llm').el.style.minHeight = '20000px';
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const refitted = scale !== before;
        undo();
        return refitted && stillFramed(exampleGuide);
      }), 'undo lost the fitted view');
      await checkLyrics();
    } finally {
      unblockAudio();
      audioGate = undefined;
    }
    await page.locator('[data-pf="instrumental"]').waitFor({ state: 'attached' });
    assert.equal(await page.locator('[data-pf="lyrics"]').count(), 1);
    await checkLyrics();
    await inspect(song);
    label = 'connections-after-edit';
    await fresh('/#library=humanize-comment');
    await zoomToNode(page, 'j-cg');
    const source = outlineRow(page, 'j-cg'), brief = outlineRow(page, 'j-in');
    const joined = brief.locator('.eg-wire[data-target="j-cg"]');
    const rename = page.locator('[data-id="j-cg"] .node-name');
    await rename.fill('Context for the reply');
    await rename.press('Enter');
    await inspectNode(page, 'j-cg');
    assert.equal(await source.locator('.eg-name span span').textContent(), 'Context for the reply');
    assert.match(await page.locator('.eg-current').getAttribute('aria-label'), /^Context for the reply/);
    await source.locator('.eg-wire[data-target="j-in"]').click();
    assert.equal(await joined.textContent(), 'Context for the reply');
    assert.ok(await brief.locator('.eg-name').evaluate(el => document.activeElement === el));
    const hint = brief.locator('.eg-info p');
    const connectedHint = await hint.textContent();
    assert.match(connectedHint, /“Context for the reply” and “Draft”/);
    await page.evaluate(() => removeLink(graph.links.find(l => l.to.node === 'j-in' && l.to.port === 'a').id));
    assert.equal(await joined.count(), 0);
    assert.doesNotMatch(await hint.textContent(), /Context for the reply|\{[ab]\}/);
    await page.evaluate(() => undo());
    assert.equal(await hint.innerText(), connectedHint);
    await joined.click();
    assert.equal(await rename.inputValue(), 'Context for the reply');
    // Keep literal markup inert and a late edit readable without running.
    const sep = page.locator('.eg-current textarea[data-f=sep]');
    const literal = '\n\n<em>Reader</em> & ' + 'word'.repeat(80);
    await sep.fill(literal);
    const readButton = source.locator('.eg-read');
    await readButton.click();
    const textBox = page.locator('#egtext');
    assert.equal(await textBox.locator('div').textContent(), literal);
    assert.equal(await textBox.locator('em').count(), 0);
    assert.ok(await textBox.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    // The visible value (including newlines) is the copy target. Never
    // touch a desktop clipboard in this test, including the fallback.
    await page.evaluate(() => {
      window.testCopies = [];
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => {
        if (window.testCopies.length) throw new Error('Use fallback');
        window.testCopies.push(text);
      } } });
      document.execCommand = cmd => {
        const el = document.activeElement;
        if (cmd !== 'copy' || el.tagName !== 'TEXTAREA' || !$('egreader').contains(el)) return false;
        window.testCopies.push(el.value.slice(el.selectionStart, el.selectionEnd));
        return true;
      };
    });
    const copyButton = textBox.getByRole('button', { name: 'Copy', exact: true });
    await copyButton.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.testCopies.length === 1);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.testCopies.length === 2);
    assert.deepEqual(await page.evaluate(() => window.testCopies), [literal, literal]);
    assert.equal(await textBox.locator('textarea').count(), 0);
    assert.ok(await textBox.locator('button').evaluate(el => document.activeElement === el));
    await page.evaluate(() => { delete navigator.clipboard; delete document.execCommand; delete window.testCopies; });
    await page.keyboard.press('Escape');
    await page.locator('#egreader').waitFor({ state: 'hidden' });
    assert.ok(await readButton.evaluate(el => el === document.activeElement));
    assert.equal(await sep.inputValue(), literal);
    await sep.fill('');
    assert.ok(await readButton.isHidden());
    await zoomToNode(page, 'draft');
    await page.locator('[data-id="draft"] .node-name').fill('Message to a neighbor');
    const draft = await inspectNode(page, 'draft');
    assert.equal(await draft.locator('.eg-name span span').textContent(), 'Message to a neighbor');
    assert.ok(await hint.isVisible(), 'following another branch lost the open row');
    await draft.locator('.eg-name').press('Escape');
    assert.ok(await page.locator('#egpanel').isHidden());
    assert.equal(await page.evaluate(() => document.activeElement.id), 'egtoggle');
    const workspace = page.locator('.wstab.on');
    if (phone) {
      await page.locator('#wsdrop').press('Enter');
      await page.getByRole('dialog', { name: 'Workspaces' }).waitFor();
      assert.equal(await page.evaluate(() => document.activeElement.id), 'wsdropmenu');
      await page.keyboard.press('Escape');
      assert.equal(await page.evaluate(() => document.activeElement.id), 'wsdrop');
    } else {
      const switcher = workspace.getByRole('button', { pressed: true });
      const name = await switcher.innerText();
      await switcher.press('Tab');
      const close = workspace.locator('.wsx:focus');
      assert.equal(await close.getAttribute('aria-label'), 'Close workspace · ' + name);
      await page.keyboard.press('Shift+Tab');
      assert(await switcher.evaluate(el => el === document.activeElement));
      await page.keyboard.press('F2');
      await workspace.getByLabel('Rename workspace').waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await switcher.innerText(), name);
    }
    assert.equal(await page.evaluate(() => runningNodes.size), 0);
    label = 'greeting';
    const { link } = greetingTutorial();
    for (const fromFile of [false, true]) {
      await fresh(fromFile ? '/' : '/' + new URL(link).hash);
      if (fromFile) await page.locator('#loadfile').setInputFiles(resolve(base, 'guide/greeting.json'));
      await page.waitForFunction(() => byId('n3')?.name === 'Greeting');
      if (!fromFile) {
        assert.equal(await page.locator('#egruninfo').textContent(), 'Runs on this device. No model charge.');
        assert.equal(await page.locator('#egprice').innerText(), 'On device');
      }
      const names = await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(resolve));
        const play = byId('n3').el.querySelector('[data-act=run]');
        const seen = [play.getAttribute('aria-label')];
        const observer = new MutationObserver(records => seen.push(...records.map(r => r.oldValue)));
        observer.observe(play, { attributes: true, attributeFilter: ['aria-label'], attributeOldValue: true });
        await runGroup(['n3'], {});
        observer.disconnect();
        seen.push(play.getAttribute('aria-label'));
        return seen;
      });
      assert.equal(names[0], 'Run to here, reusing unchanged results');
      assert(names.includes('Stop this branch'), 'missing stop instruction during local run');
      assert.equal(names.at(-1), 'Show current result');
      const [hello, gap] = await page.evaluate(() => {
        const a = byId('n1').el.getBoundingClientRect(), b = byId('n2').el.getBoundingClientRect();
        return [byId('n3').out?.text, b.top - a.bottom];
      });
      assert.equal(hello, 'Hello, world!');
      assert(gap > 0, 'Greeting inputs overlap');
      if (!fromFile) {
        // Go directly to the second input from the comparison page.
        await zoomToNode(page, 'n2');
        assert.equal(await page.locator('.eg-current').getAttribute('data-id'), 'n2');
        const second = page.locator('[data-id="n2"] [data-f="text"]');
        assert.equal(await second.inputValue(), 'world!');
        await second.fill('reader!');
        await second.blur();
        await page.locator('#run').click();
        await page.waitForFunction(() => byId('n3').out?.text === 'Hello, reader!' && !runningNodes.size);
      }
    }
    label = 'run-guidance';
    await fresh('/' + new URL(link).hash);
    const local = 'Runs on this device. No model charge.';
    const endpoint = 'Check the custom endpoint URL before sending data.';
    const models = 'Sign in to run models. Calls use your NanoGPT balance.';
    const changes = await page.evaluate(() => {
      const notice = () => $('egruninfo').textContent;
      const states = [notice()];
      const service = addNode('endpoint', 20, 600);
      states.push(notice());
      const chat = addNode('llm', 400, 600);
      states.push(notice());
      removeNode(service.id);
      states.push(notice());
      removeNode(chat.id);
      states.push(notice());
      return states;
    });
    assert.deepEqual(changes, [local, endpoint, models + ' ' + endpoint, models, local]);
    async function signedInMessage(id) {
      return page.evaluate(target => {
        localStorage.setItem('ngpt_key', 'test-only');
        try {
          refreshRunEstimate();
          return $(target).textContent;
        } finally {
          localStorage.removeItem('ngpt_key');
          refreshRunEstimate();
        }
      }, id);
    }
    const signedIn = 'Model calls use your NanoGPT balance.';
    await fresh('/#example=photo-to-video');
    assert.equal(await signedInMessage('egruninfo'), signedIn);
    assert.equal(await page.locator('#egruninfo').textContent(), models);
    await fresh('/');
    assert.equal(await signedInMessage('hintsample'), signedIn);
    assert.match(await page.locator('#hintsample').innerText(), /recorded sample for free/);
    for (const language of ['en', 'es', 'fr', 'de', 'pt', 'ja']) {
      label = 'workflow guidance ' + language;
      await fresh('/?lang=' + language + '#library=join-two-shots', null, language === 'en' ? null : language);
      const text = await page.locator('#egruninfo').textContent();
      if (language !== 'en') assert(text && text !== local, language + ' missing translation');
      assert.equal(text, await page.evaluate(message => t(message), local));
      assert.equal(await page.locator('#exampleguide').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
      // A title from deep in the catalog should work as a search in the
      // language the visitor is reading, with the current graph still open.
      await page.evaluate(() => openExamples());
      const project = page.locator('#exampleslist [data-slug="try-it-on"] .ex-tt');
      const query = await project.evaluate(el => el.firstChild.textContent);
      if (language !== 'en') assert.notEqual(query, 'Try on a garment', language);
      await page.locator('#examplessearch').fill(query);
      assert.equal(await page.locator('#exampleslist article:visible').first().getAttribute('data-slug'), 'try-it-on', language);
      await page.keyboard.press('Escape');
      await page.locator('#examplesmodal').waitFor({ state:'hidden' });
      if (phone) await page.setViewportSize({ width: 320, height: 670 });
      const toolbar = await page.locator('#agentbtn').evaluate(async button => {
        await document.fonts.ready;
        await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
        const label = button.innerText.trim().toLowerCase();
        const name = button.getAttribute('aria-label')?.toLowerCase();
        const bar = document.getElementById('top');
        return {
          matches: Boolean(label && name?.includes(label)),
          fits: bar.scrollWidth <= bar.clientWidth + 1,
        };
      });
      assert.deepEqual(toolbar, { matches:true, fits:true }, language + ' visible Agents label and accessible name');
      const first = await inspectNode(page, 'take');
      const combine = outlineRow(page, 'combine'), camera = outlineRow(page, 'cam-c');
      await first.locator('.eg-wire[data-target="combine"]').click();
      assert.equal(await combine.locator('.eg-name').getAttribute('aria-current'), 'true', language);
      assert.equal(await combine.locator('h4').innerText(), await page.evaluate(() => t('Receives from')));
      await combine.locator('.eg-wire[data-target="cam-c"]').click();
      assert.equal(await camera.locator('h4').innerText(), await page.evaluate(() => t('Sends to')));
      assert.equal(await camera.locator('p').innerText(), await page.evaluate(() => t(EXAMPLE_STEP_TIPS.vupload)));
      assert.equal(await page.locator('.eg-name[aria-expanded="true"]').count(), 3);
      assert.ok(await page.locator('#egbody').evaluate(el => el.scrollWidth <= el.clientWidth + 1), language);
      if (phone) {
        await page.setViewportSize({ width: 320, height: 568 });
        assert.equal(await open('/?lang=' + language + '#library=fold-check'), true, language);
        assert.ok(await page.locator('#egpanel').isHidden());
        await page.locator('#egdetails').tap();
        assert.ok(await page.locator('#egtext').evaluate(el =>
          !$('egnotice').hidden && el.textContent.includes($('egnotice').textContent) &&
          el.scrollWidth <= el.clientWidth + 1 && el.clientHeight >= 100), language + ' long reminder');
        await page.keyboard.press('Escape');
        await checkGuideAt(language + ' fold overview', 320, 480);
        await page.locator('#egtoggle').tap();
        await checkGuideAt(language + ' fold landscape', 568, 320);
        await page.locator('#egtoggle').tap();
        assert.ok(await page.locator('#egpanel').isHidden(), language + ' dismiss outline');
        assert.ok(await page.locator('#examples').isVisible(), language + ' restore example chooser');
        if (language === 'de') {
          // The longer Details label leaves just enough room for the title.
          assert(await open('/?lang=de#field=hummingbird-review'));
          await checkGuideAt('hummingbird review', 320, 480);
          await checkGuideAt('hummingbird review', 568, 320);
        }
        await page.setViewportSize({ width: 320, height: 568 });
        for (const [slug, clue, diagram] of [
          ['rewrite-check', 'A'], ['bst-check', 'COPPER BEECH', 'tree'], ['dijkstra-check', 'COPPER LINE', 'map'],
        ]) {
          const name = language + ' ' + slug;
          assert.equal(await open('/?lang=' + language + '#library=' + slug), true, name);
          const puzzle = await page.evaluate(earlier => {
            const { title, task, caution, edit, check, worked } = exampleGuide.copy;
            const guide = $('exampleguide');
            const notice = [caution, earlier].filter(Boolean).map(text => t(text)).join(' ');
            return {
              overview: $('egtitle').textContent === t(title) && $('egsummary').textContent === t(task) &&
                $('egnotice').hidden === !notice && $('egnotice').textContent === notice &&
                guide.scrollWidth <= guide.clientWidth + 1 && !runningNodes.size,
              translated: [title, task, caution, earlier, edit, check, worked.observation, worked.try, 'From an earlier run',
                'Try this check', 'Recipe and run notes'].filter(Boolean).every(text => LANG === 'en' || t(text) !== text),
              edit: t(edit), check: t(check), first: exampleGuide.ids[0], last: exampleGuide.ids.at(-1),
            };
          }, diagram ? earlierNotice : null);
          assert.ok(puzzle.overview && puzzle.translated, name + ' instructions and reminder');
          await openOutline(page);
          const drawing = '/guide/check-a-drawing#' + diagram;
          if (diagram) {
            const link = page.locator('#eglesson');
            assert.equal(await link.getAttribute('href'), drawing);
            assert(await link.isVisible() && await link.getAttribute('target') === '_blank');
            if (language !== 'en') assert(!(await link.innerText()).includes('Try the diagram'));
          }
          if (slug === 'bst-check' && language === 'en') {
            const body = page.locator('#egbody');
            assert(await body.evaluate(el => el.scrollHeight > el.clientHeight));
            await body.locator('button').first().press('End');
            await page.waitForFunction(() => {
              const el = $('egbody');
              return el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
            });
          }
          const details = page.locator('#egdetails');
          await details.focus();
          await page.keyboard.press('Enter');
          const complete = await page.locator('#egtext').evaluate(body => {
            const text = body.textContent;
            return $('egreader').open && document.activeElement === $('egreadclose') &&
              body.scrollWidth <= body.clientWidth + 1 && body.clientHeight > 100 &&
              ['egsummary', 'egnotice', 'egruninfo'].every(id => text.includes($(id).textContent)) &&
              text.includes(t(exampleGuide.copy.edit)) && text.includes(t(exampleGuide.copy.check)) &&
              text.includes(t(exampleGuide.copy.worked.observation)) && text.includes(t(exampleGuide.copy.worked.try)) &&
              body.querySelector('a')?.textContent.includes(t('Recipe and run notes')) &&
              $('eglabel').textContent === t('Details') && !runningNodes.size;
          });
          assert.ok(complete, name + ' full instructions');
          await page.keyboard.press('Escape');
          await page.locator('#egreader').waitFor({ state: 'hidden' });
          assert.ok(await details.evaluate(el => document.activeElement === el), name + ' focus after reading');
          // Start at the answer and keep it open while reading the input.
          const result = await inspectNode(page, puzzle.last);
          assert.equal(await result.locator('p').textContent(), puzzle.check, name + ' result');
          assert.ok(puzzle.check.includes(clue), name + ' worked example');
          if (slug === 'rewrite-check') assert(puzzle.check.includes('B') && puzzle.edit.includes('AB/AA'), name + ' seed');
          const input = await inspectNode(page, puzzle.first);
          assert.equal(await input.locator('p').innerText(), puzzle.edit, name + ' first edit');
          assert.ok(await result.locator('p').isVisible(), name + ' preserve expanded result');
          if (diagram) {
            assert.equal(await page.locator('#eglesson').getAttribute('href'), drawing);
            await checkGuideAt(name + ' rotate with two expanded rows', 568, 320);
            await result.locator('.eg-zoom').tap();
            await checkGuideAt(name + ' explicit zoom', 320, 568);
            await page.locator('#egtoggle').tap();
            await checkGuideAt(name + ' full canvas', 568, 320);
            await page.locator('#fit').tap();
            await checkGuideAt(name + ' return to portrait', 320, 568);
            await openOutline(page);
          }
          assert.ok(await result.evaluate(row =>
            row.querySelector('.eg-name').offsetWidth >= 100 && row.querySelector('.eg-zoom').offsetWidth >= 44 &&
            $('egbody').clientHeight >= 80 && $('egbody').scrollWidth <= $('egbody').clientWidth + 1), name + ' result controls');
          await details.click();
          if (diagram) {
            assert(await page.locator('#egtext a[href="' + drawing + '"]').isVisible());
            // At 390px the two English links used to touch and read like one sentence.
            for (const width of [390, 320]) {
              await page.setViewportSize({ width, height: 568 });
              const separate = await page.locator('#egtext').evaluate(body => {
                const links = [...body.querySelectorAll('a')].map(a => a.getBoundingClientRect());
                return links.length === 2 && links.every(r => r.height >= 44) &&
                  links[1].top - links[0].bottom >= 6 && body.scrollWidth <= body.clientWidth + 1;
              });
              assert.ok(separate, name + ' separate recipe and diagram links at ' + width);
            }
          }
          assert(await page.locator('#egtext').evaluate(body =>
            body.textContent.includes(t(exampleGuide.copy.worked.try)) && !runningNodes.size &&
            body.scrollWidth <= body.clientWidth + 1), name + ' worked example available from any row');
          await page.keyboard.press('Escape');
          await page.locator('#egreader').waitFor({ state: 'hidden' });
        }
        if (language === 'en') {
          const manual = await page.evaluate(() => {
            panX += 111;
            panY -= 70;
            scale *= .85;
            applyWorld();
            redraw();
            return [panX, panY, scale];
          });
          await page.setViewportSize({ width: 568, height: 320 });
          assert.deepEqual(await page.evaluate(async () => {
            await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
            return [panX, panY, scale];
          }), manual, 'rotation erased a manually adjusted view');
          await page.setViewportSize({ width: 320, height: 568 });
        }
        assert.equal(await open('/?lang=' + language + '#library=missing-recipe'), false);
        const usable = await page.locator('#linkproblem').evaluate(box =>
          box.open && box.scrollWidth <= box.clientWidth + 1 && $('linkrecipe').offsetWidth > 0 &&
          $('linkclose').offsetHeight >= 44 && (LANG === 'en' || !box.innerText.includes('Look for the recipe')));
        assert.ok(usable, language + ' recovery at 320px');
        await page.locator('#linkclose').click();
        await page.setViewportSize({ width: 320, height: 670 });
        assert.equal(await open('/?lang=' + language + '#library=join-two-shots'), true, language);
        await openOutline(page);
        const lesson = page.locator('#eglesson');
        const label = await lesson.innerText();
        if (language !== 'en') assert(!label.includes('See the sample result'), language);
        assert.equal(await lesson.getAttribute('href'), '/guide/local-edits#join-two-shots');
        assert(await lesson.evaluate(a => a.offsetHeight >= 32 && a.scrollWidth <= a.clientWidth + 1));
        // A sample check must describe the files the reader actually has.
        await page.locator('#egsample').click();
        assert(await lesson.isVisible());
        assert.equal(await page.locator('#egready').innerText(), await page.evaluate(() => t('Sample ready')));
        assert.equal(await page.locator('.eg-current').count(), 0, language + ' automatic focus after sample');
        const ready = await (await inspectNode(page, 'take')).locator('p').innerText();
        assert.equal(ready, await page.evaluate(() => t('Choose Run to see the result in “{name}”.').replace('{name}', byId('combine').name)));
        const untranslated = await page.evaluate(() => Object.values(EXAMPLE_LINKS)
          .flatMap(c => [c.result, c.caution]).filter(text => text && t(text) === text));
        if (language !== 'en') assert.deepEqual(untranslated, [], language);
        await inspectNode(page, 'combine');
        assert.equal(await combine.locator('p').innerText(), await page.evaluate(() => t(exampleGuide.copy.result)));
        assert(await lesson.isVisible());
        assert.equal(await lesson.innerText(), label);
        await zoomToNode(page, 'combine');
        await page.locator('[data-id="combine"] [data-f="dedup"]').check();
        await openOutline(page);
        assert.equal(await combine.locator('p').innerText(), await page.evaluate(() => t(exampleGuide.copy.check)));
        // At the transition back to desktop tabs a translated double
        // warning must still leave room for the current workspace.
        assert(await open('/?lang=' + language + '#library=restore-the-photo'));
        await checkGuideAt(language + ' mobile details', 390, 844);
        await page.evaluate(() => {
          addNode('endpoint', 820, 380);
          fitView();
        });
        await checkGuideAt(language + ' mixed costs', 721, 540);
        assert.ok(await page.evaluate(() => $('wstabs').offsetWidth >= 75 &&
          $('egprice').textContent === [t('Uses credit'), t('Custom URL')].join(' · ') &&
          $('egprice').scrollWidth <= $('egprice').clientWidth + 1), language + ' mixed costs crowd out tabs');
      }
      // The full toolbar can fit even when its Run label clips. Also test
      // the edges of the footer links, where GitHub used to cover Guide.
      await fresh('/?lang=' + language);
      const sample = await page.locator('#hintsample').innerText();
      assert(sample && (language === 'en' || !sample.includes('recorded sample')), language + ' starter');
      assert.ok(await page.locator('#hintsteps').isVisible());
      for (const w of phone ? [320, 361, 390, 416, 421, 520] : [width]) {
        await page.setViewportSize({ ...page.viewportSize(), width: w });
        const issues = await page.evaluate(async () => {
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const clipped = [], run = $('run'), original = run.innerHTML;
          for (const label of [t('▶ Run'), t('■ Stop')]) {
            run.textContent = label;
            for (const el of [run, $('top')]) {
              if (el.scrollWidth > el.clientWidth + 1) clipped.push(el.id + ' clips ' + label);
            }
          }
          run.innerHTML = original;
          for (const id of ['guidelink', 'legallink', 'examples', 'githublink', 'runest', 'hintagents', 'hintexamples', 'hintsteps', 'hintrun']) {
            const el = $(id), b = el.getBoundingClientRect();
            if (id === 'runest' && el.hidden) continue;
            if (b.height < 24 || b.left < 0 || b.right > innerWidth) clipped.push(id + ' size');
            const rows = el.closest('#sitelinks') ? [b.top + 2, b.bottom - 2] : [b.top + b.height / 2];
            for (const x of [b.left + 4, b.right - 4]) for (const y of rows) {
              if (!el.contains(document.elementFromPoint(x, y))) clipped.push(id + ' covered');
            }
          }
          return clipped;
        });
        assert.deepEqual(issues, [], language + ' editor controls at ' + w + 'px');
      }
      if (phone) {
        await page.setViewportSize({width:320, height:670});
        await page.locator('#hintsteps').click();
        assert.equal(await page.locator('.eg-name').count(), 6);
        await zoomToNode(page, await page.evaluate(() => graph.nodes.find(n => n.type === 'upload').id));
        const sketch = await page.evaluate(() => {
          const panel = $('exampleguide'), n = exampleGuide.current;
          const photo = n.el.querySelector('[data-uprev]').getBoundingClientRect();
          const upload = n.el.querySelector('[data-up=file]').getBoundingClientRect();
          return n.type === 'upload' && panel.scrollWidth <= panel.clientWidth + 1 &&
            photo.top >= panel.getBoundingClientRect().bottom && photo.width > 175 &&
            upload.bottom <= $('controlbar').getBoundingClientRect().top;
        });
        assert.ok(sketch, language + ' drawing and upload control fit on a phone');
        const tutorials = { greeting: link, 'fox-view': foxTutorial().link, 'choose-a-writer': writerTutorial().link };
        for (const { slug, copy } of tutorialWorkflows()) {
          label = slug + '-' + language;
          assert.equal(await open('/?lang=' + language + new URL(tutorials[slug]).hash), true, label);
          const issues = await page.evaluate(({ copy, language }) => {
            const guide = $('egtools');
            const issues = [];
            function checkText(el, expected) {
              const text = el.textContent;
              if (!expected || text !== t(expected) || (language !== 'en' && text === expected)) issues.push(text);
              if (guide.hidden || guide.scrollWidth > guide.clientWidth + 1) issues.push('clipped instructions');
            }
            checkText($('egtitle'), copy.title);
            checkText($('egsummary'), copy.task);
            $('egtoggle').click();
            if ($('toast').matches('.opened.show')) issues.push('workspace notice obscures outline');
            for (const row of $('eglist').querySelectorAll('li')) {
              const id = row.dataset.outlineId;
              if ($('egpanel').hidden) $('egtoggle').click();
              row.querySelector('.eg-name').click();
              if (copy.labels?.[id]) checkText(row.querySelector('.eg-name span span'), copy.labels[id]);
              const hint = id === copy.first ? copy.edit : copy.tips[id] || copy.check;
              checkText(row.querySelector('.eg-info p'), hint);
              row.querySelector('.eg-zoom').click();
              const box = byId(id).el.getBoundingClientRect();
              if (box.top < guide.getBoundingClientRect().bottom || box.left < 0 || box.right > innerWidth ||
                  box.top >= $('controlbar').getBoundingClientRect().top || scale < .65) issues.push(id);
            }
            return issues;
          }, { copy, language });
          assert.deepEqual(issues, [], label);
        }
      }
    }
    assert.deepEqual(errors, []);
    label = 'late-starter';
    await fresh('/');
    await page.waitForFunction(() => typeof window.replayFit === 'function');
    await page.locator('#loadfile').setInputFiles(resolve(root, 'library/mirror-check.json'));
    await openOutline(page);
    await page.locator('.eg-zoom').first().click();
    const viewport = await page.evaluate(() => {
      const undo = $('toast').getBoundingClientRect(), guide = $('exampleguide').getBoundingClientRect();
      const before = [scale, panX, panY];
      window.replayFit();
      return { before, after: [scale, panX, panY], covered: undo.top < guide.bottom && undo.bottom > guide.top };
    });
    assert.deepEqual(viewport.before, viewport.after, 'late starter fit took over focus');
    assert.equal(viewport.covered, false, 'Undo message covered the first edit');
    await checkUpdates();
    label = 'chooser';
    await fresh('/');
    await page.evaluate(() => openExamples());
    assert.equal(await page.locator('#exampleslist [data-slug]').count(), browserCards.length);
    assert.ok(await page.evaluate(() => $('examplespanel').scrollWidth <= $('examplespanel').clientWidth + 1));
    await page.locator('#examplekind').selectOption('lesson');
    const pip = page.locator('#exampleslist [data-slug="moon-scout"]');
    assert.equal(await pip.locator('.ex-preview').getAttribute('href'), 'examples/motion/moon-scout/');
    const toast = page.locator('#exampleslist [data-slug="toast-flip"]');
    assert.ok(await toast.isVisible());
    assert.equal(await toast.locator('.ex-preview').getAttribute('href'), 'examples/motion/toast-flip/');
    const demoURL = await toast.locator('.ex-actions a').getAttribute('href');
    assert.equal(demoURL, 'examples/motion/toast-flip/');
    // Like the public host, the route above responds with the entire MP4
    // and no byte ranges. Switching cameras must still preserve the pose.
    const demo = await context.newPage();
    await demo.emulateMedia({ reducedMotion: 'reduce' });
    await demo.goto(origin + '/' + demoURL);
    const arcade = demo.locator('#arcade');
    await demo.getByRole('button', { name: 'Arcade cam' }).waitFor();
    assert(await arcade.evaluate(v => v.src.startsWith('blob:')));
    if (await arcade.evaluate(v => v.canPlayType('video/mp4; codecs="avc1.64001f"'))) {
      await demo.waitForFunction(() => Array.from(document.querySelectorAll('video')).every(v => v.readyState >= 2));
      await demo.getByRole('slider').press('Home');
      await demo.getByRole('slider').press('PageUp');
      const time = await demo.locator('#studio').evaluate(v => v.currentTime);
      assert(time > 0, 'seeking must advance the paused preview');
      await demo.getByRole('button', { name: 'Arcade cam' }).click();
      await arcade.waitFor();
      await demo.waitForFunction(() => !document.querySelector('#arcade').seeking);
      assert(await arcade.evaluate((v, t) => v.paused && Math.abs(v.currentTime - t) < 0.03, time));
      const [still] = await Promise.all([
        demo.waitForEvent('download'),
        demo.getByRole('button', { name: 'Save frame' }).click(),
      ]);
      assert.match(still.suggestedFilename(), /^toast-arcade-[0-9.]+\.png$/);
      const png = readFileSync(await still.path());
      const [width, height] = await arcade.evaluate(v => [v.videoWidth, v.videoHeight]);
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [width, height]);
    }
    await demo.close();
    await page.locator('#examplekind').selectOption('local');
    assert.ok(await page.locator('[data-slug="slice-3d"]').isVisible());
    await page.locator('#examplessearch').fill('missing-test-model');
    assert.ok(await page.locator('#examplesnone').isVisible());
    await page.locator('#examplekind').selectOption('');
    const search = page.locator('#examplessearch');
    const total = browserCards.length + community.length;
    assert.equal(await page.locator('#examplecount').innerText(), `Showing 0 of ${total} examples`);
    assert(await page.locator('#communityshelf').isHidden(), 'Hide unrelated results when nothing matched');
    for (const [slug, brief] of Object.entries(briefs)) {
      await search.fill(brief.name);
      const card = page.locator(`#exampleslist [data-slug="${slug}"]`);
      assert(await card.isVisible(), slug + ' missing from search by project name');
      assert.equal(await page.locator('#exampleslist article:visible').first().getAttribute('data-slug'), slug, brief.name);
      assert.equal(await card.locator('.ex-preview').getAttribute('href'), 'examples/gallery/#' + slug);
      const reference = card.locator('.ex-actions a');
      await reference.waitFor({ state:'visible' });
      assert.match(await reference.innerText(), /See reference/, slug);
    }
    await page.locator('#examplekind').selectOption('photo');
    for (const [words, name] of [['téléphone', 'AI Telephone Game'], ['NanoCharts', 'RetroHandheldVision']]) {
      await search.fill(words);
      assert.equal(await page.locator('#communityshelf .cn-tt:visible').innerText(), name);
      assert(await page.locator('#examplesnone').isHidden());
      assert.equal(await page.locator('#examplecount').innerText(), `Showing 1 of ${total} examples`);
    }
    await search.fill('gemini-flash-lite-latest');
    assert.equal(await page.locator('#communityshelf .cn-tt:visible').innerText(), 'AI Telephone Game');
    await page.locator('#examplekind').selectOption('local');
    assert(await page.locator('#communityshelf').isHidden());
    await page.locator('#examplekind').selectOption('');
    // Search outside the starter set without navigating away from the graph.
    for (const [link, directory, words, result] of [
      ['exnotes', '/guide/field-notes/', 'Why I joined Subnano 🚀', '#rocket-ride cite'],
      ['exlibrary', '/examples/library/', 'HYPER3D / mesh', '#mesh-diet .wf-models'],
    ]) {
      await search.fill(words);
      const more = page.locator('#' + link);
      assert.match(await more.innerText(), /^Search /);
      const [tab] = await Promise.all([context.waitForEvent('page'), more.click()]);
      try {
        await tab.locator(result).waitFor({ state: 'visible', timeout: 12000 });
        assert.equal(await tab.locator('#wf-search').inputValue(), words);
        const destination = new URL(tab.url());
        assert.equal(destination.origin, origin);
        assert.equal(destination.pathname, directory);
        assert.equal(destination.search, '');
        assert.equal(await tab.evaluate(() => window.opener), null);
      } finally {
        await tab.close();
      }
      assert.equal(page.url(), origin + '/');
      assert.equal(await search.inputValue(), words);
    }
    await search.fill('rock & roll#? + 猫');
    const query = await page.locator('#exnotes').evaluate(el => el.hash);
    assert.deepEqual([...new URLSearchParams(query.slice(1))], [['find', 'rock & roll#? + 猫']]);
    await search.fill('mischief');
    assert.ok(await page.locator('[data-slug="photo-to-video"]').isVisible());
    await search.fill('');
    assert.equal(await page.locator('#exlibrary').evaluate(el => el.href), origin + '/examples/library/');
    assert.equal(await page.locator('#exnotes').evaluate(el => el.href), origin + '/guide/field-notes/');
    await page.locator('[data-slug="restore-the-photo"] button').click();
    await page.locator('#egsample').click();
    const photo = cards.find(c => c.slug === 'restore-the-photo').copy.photos.photo;
    assert.equal(await page.evaluate(() => byId('photo').fields.image), photo);
    assert.match(await page.evaluate(async () => (await NODE_TYPES.upload.run(byId('photo'))).image.slice(0, 11)), /^data:image\//);
    assert.ok(await page.locator('#egpanel').isHidden());
    assert.equal(await page.locator('#egready').innerText(), 'Sample ready');
    assert.ok(await page.locator('#egsample').isHidden());
    await page.locator('#egtoggle').press('Control+z');
    assert.ok(await page.locator('#egsample').isVisible());
    assert.equal(await page.locator('#egready').innerText(), '');
    await page.locator('#egtoggle').press('Control+Shift+z');
    assert.equal(await page.locator('#egready').innerText(), 'Sample ready');
    await page.evaluate(() => { flushSave(); openExamples(); });
    await page.locator('[data-slug="restore-the-photo"] button').click();
    assert.equal(await page.evaluate(() => byId('photo').fields.image), photo, 'reopening erased the chosen picture');
    label = 'explore-photo';
    // A selected input, an expanded output and the highlighted wire are
    // three independent states. Reading should never change what Delete
    // would remove or silently zoom the canvas to another branch.
    await openOutline(page);
    const photoTab = await page.evaluate(() => {
      select(byId('photo'));
      return readWorkspaces().active;
    });
    const view = () => page.evaluate(() => [scale, panX, panY]);
    const whole = await view();
    const output = await inspectNode(page, 'guide');
    await output.locator('.eg-wire[data-target="guard"]').press('Enter');
    const guard = outlineRow(page, 'guard');
    assert.ok(await guard.locator('.eg-name').evaluate(el => el === document.activeElement));
    assert.equal(await page.evaluate(() => selected?.id), 'photo');
    assert.deepEqual(await view(), whole);
    await page.keyboard.press('Delete');
    assert.equal(await page.locator('.node[data-id="photo"]').count(), 1);
    assert.ok(await page.locator('#egdetails').evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), 'selected box obscured Details');
    await guard.locator('.eg-zoom').click();
    assert.notDeepEqual(await view(), whole);
    await page.keyboard.press('f');
    await openOutline(page);
    assert.equal(await page.evaluate(() => exampleGuide.zoom), null, 'Fit kept a stale zoom target');
    assert.ok(await page.evaluate(() => graphFitsViewport(1)));
    await page.evaluate(() => chooseWorkspace('blank'));
    assert.ok(await page.locator('#exampleguide').isHidden(), 'blank tab inherited the photo outline');
    await page.evaluate(id => switchWorkspace(id), photoTab);
    assert.equal(await page.locator('#egready').innerText(), 'Sample ready');
    assert.ok(await output.locator('p').isVisible() && await guard.locator('p').isVisible(), 'lost expanded rows on tab switch');
    await page.evaluate(id => closeWorkspace(id), photoTab);
    assert.ok(await page.locator('#exampleguide').isHidden());
    await page.evaluate(() => undo());
    assert.ok(await output.locator('p').isVisible(), 'lost outline when restoring a closed workspace');
    await page.locator('#egtoggle').click();
    label = 'private-file';
    const edited = structuredClone(libraryWorkflows[0].graph);
    const renamed = edited.nodes.find(n => n.id === libraryWorkflows[0].copy.first);
    renamed.name = 'Local change';
    await page.locator('#loadfile').setInputFiles({
      name: 'personal.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(edited)),
    });
    await page.waitForFunction(id => byId(id)?.name === 'Local change', renamed.id);
    assert.equal(await page.evaluate(g => linkedExample(g), edited), null);
    assert.ok(await page.locator('#exampleguide').isHidden(), 'edited file inherited someone else’s hints');
    await page.evaluate(() => undo());
    await page.waitForFunction(() => byId('photo')?.fields.image);
    assert.equal(await page.evaluate(() => byId('photo').fields.image), photo);
    assert.equal(await page.locator('#egready').innerText(), 'Sample ready', 'undo restored the wrong example');
    await page.evaluate(() => redo());
    assert.ok(await page.locator('#exampleguide').isHidden(), 'redo put photo notes on the private file');
    await page.evaluate(() => undo());
    assert.ok(await page.locator('#egtoggle').isVisible());
    // Compare failed imports to the *saved* result of Undo. It restores
    // the gallery reference on the same autosave as the graph.
    await page.waitForFunction(() => !saveT);
    assert.equal(await page.evaluate(id => readWorkspaces().tabs.find(t => t.id === id).example, photoTab), 'restore-the-photo');
    label = 'unchanged';
    const snapshot = () => page.evaluate(() => JSON.stringify([readWorkspaces(), serializeGraph()]));
    const before = await snapshot();
    const issue = () => page.locator('#linkproblem');
    const closeProblem = async () => {
      await page.locator('#linkclose').click();
      await issue().waitFor({ state: 'hidden' });
      assert.equal(new URL(page.url()).hash, '');
    };
    const calls = requests.length;
    for (const fragment of ['#library=../private', '#example=missing', '#field=some%2Fpath',
      '#library=' + 'a'.repeat(97), '#g=truncated', '#j=broken', '#ga=truncated']) {
      assert.equal(await open('/' + fragment), false);
      assert.ok(await issue().isVisible(), fragment);
      assert.ok(await page.locator('#linktip').isHidden());
      assert.equal(await page.locator('#linkrecipe').getAttribute('href'), null);
      assert.doesNotMatch(await issue().innerText(), /private|truncated|broken|%2Fpath/);
      await closeProblem();
    }
    assert.equal(requests.length, calls, 'rejected route tried to load a file');
    tamper = true;
    const url = '/#library=restore-the-photo';
    // An edit on the previous canvas can finish saving after navigation.
    // Reproduce a visibility checkpoint during the fetch without a timer race.
    assert.equal(await page.evaluate(async url => {
      save();
      history.replaceState({}, '', url);
      const opening = onWorkspaceHash();
      await Promise.resolve();
      checkpointWorkspaceEdits();
      return opening;
    }, url), false, 'accepted a mismatched graph digest');
    assert.ok(await issue().isVisible(), 'missing download error');
    assert.equal(new URL(page.url()).hash, '#library=restore-the-photo');
    assert.match(await page.locator('#linkreason').textContent(), /doesn’t match/);
    assert.ok(await page.locator('#linkretry').isHidden());
    await closeProblem();
    tamper = false;
    assert.equal(before, await snapshot(), 'failed import replaced work');

    // Cancellation after a network error must protect this tab even if
    // the second download eventually succeeds.
    label = 'retry example';
    const pattern = '**/library/restore-the-photo.json';
    const offline = route => route.abort('internetdisconnected');
    const retryLink = page.locator('#linkretry');
    await page.route(pattern, offline);
    assert.equal(await open(url), false);
    assert.ok(await retryLink.isVisible());
    assert.match(await page.locator('#linkreason').textContent(), /download failed/);
    await retryLink.click();
    await retryLink.filter({ hasText: 'Try again' }).waitFor();
    await page.unroute(pattern, offline);
    let release;
    delay = new Promise(resolve => { release = resolve; });
    const pending = page.waitForRequest(pattern);
    await retryLink.click();
    await pending;
    assert.ok(await retryLink.isDisabled());
    await closeProblem();
    release();
    await page.waitForFunction(() => !wsHashImport);
    assert.equal(await snapshot(), before, 'dismissed retry replaced work');

    delay = new Promise(resolve => { release = resolve; });
    const waiting = page.waitForRequest(pattern);
    const slow = open(url);
    await waiting;
    await page.evaluate(() => history.replaceState({}, '', '/'));
    release();
    assert.equal(await slow, false, 'slow route replaced a newer selection');
    assert.equal(await snapshot(), before);
    delay = null;
    await page.route(pattern, offline);
    assert.equal(await open(url), false);
    await page.unroute(pattern, offline);
    await retryLink.click();
    await issue().waitFor({ state: 'hidden' });
    await page.waitForFunction(() => exampleGuide?.copy.slug === 'restore-the-photo');
    assert.equal(await page.evaluate(() => readWorkspaces().tabs.length), JSON.parse(before)[0].tabs.length + 1);

    // On a first visit, a starter can appear behind the error. Keep an
    // explanation and an explicit path to the recipe. No automatic fetch.
    label = 'unpublished recipe';
    const unpublished = 'puzzle-before-publication';
    await fresh('/#library=' + unpublished);
    assert.ok(await issue().isVisible());
    assert.equal(await page.locator('#linkdetail').textContent(), unpublished);
    assert.equal(await page.locator('#linkrecipe').getAttribute('href'),
      'https://github.com/nanoodlecom/awesome-noodles/blob/main/recipes/' + unpublished + '.md');
    assert.match(await page.locator('#linktip').innerText(), /Portable link/);
    assert.equal(await page.locator('#linklist').getAttribute('href'), '/examples/library/');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'linkclose');
    assert.ok(!requests.some(p => p.includes(unpublished)), 'unknown link requested a file');
    await page.keyboard.press('Escape');
    await issue().waitFor({ state: 'hidden' });
    assert.equal(new URL(page.url()).hash, '');

    // A clipped paste can be just the prefix. Navigating to a good link
    // should close the message and open the requested example.
    label = 'incomplete share';
    await fresh('/#g=');
    assert.match(await issue().innerText(), /incomplete/);
    await page.evaluate(() => { location.hash = '#example=photo-to-video'; });
    await issue().waitFor({ state: 'hidden' });
    await page.waitForFunction(() => exampleGuide?.copy.slug === 'photo-to-video');
    assert.deepEqual(errors, []);
    label = 'media';
    // Exercise the actual scheduler and payload builders with local stand-ins
    // for the provider. Verify what the last node would receive before a run.
    for (const [hash, target] of [
      ['example=mesh-diet', 'diet'], ['example=product-shot-to-3d', 'm3'],
      ['field=goldfish-loop', 'loop'], ['field=fox-beach', 'swap'], ['field=remix-song', 'cover'], ['field=owl', 'mix'],
    ]) {
      assert.equal(await open('/#' + hash), true);
      const calls = await page.evaluate(async id => {
        const result = [];
        const frame = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
        const model = 'https://nanoodle.com/examples/gallery/mesh-diet/model.glb';
        const clip = 'https://nanoodle.com/examples/field-notes/media/11-clip.mp4';
        const track = 'https://nanoodle.com/examples/field-notes/media/09-song.mp3';
        const ctx = {
          async genImage(prompt, name, size, refs) {
            if (id === 'mix') {
              const hashes = await Promise.all(refs.map(async uri => {
                if (!uri.startsWith('data:image/webp;base64,')) throw Error('Expected an inline owl reference');
                const data = Uint8Array.from(atob(uri.split(',')[1]), c => c.charCodeAt(0));
                const digest = await crypto.subtle.digest('SHA-256', data);
                return Array.from(new Uint8Array(digest), c => c.toString(16).padStart(2, '0')).join('');
              }));
              result.push({ name, prompt, hashes });
            }
            return [frame];
          },
          async genAudio(name, _text, extra) {
            result.push({ name, song: extra.audio_url === track && !extra.audio });
            return track;
          },
          async genVideo(name, _text, opts, image) {
            result.push({ name, mesh: opts.extra?.model_url === model && opts.extra?.input_mode === 'mesh',
              image: image?.startsWith('data:image/'), ends: image === frame && opts.last_image === frame,
              beach: opts.extra?.background_image === 'https://nanoodle.com/examples/field-notes/media/11-background.png' && !image });
            return opts.mediaKind === 'model3d' ? model : clip;
          },
        };
        if (id === 'diet') $('egsample').click();
        if (id === 'm3') byId('pick').fields.selected = 'wavespeed-ai/hunyuan-3d-v3.1-rapid';
        await runGroup([id], ctx);
        if (!byId(id).out || !Object.keys(byId(id).out).length) throw Error('No result for ' + id + ' ' + byId(id).el.textContent.slice(-200));
        return result;
      }, target);
      const last = calls.at(-1);
      if (target === 'diet') assert.ok(calls.length === 2 && calls[0].image && last.name === 'hyper3d/lowpoly' && last.mesh, JSON.stringify(calls));
      if (target === 'm3') assert.ok(last.name === 'wavespeed-ai/hunyuan-3d-v3.1-rapid' && last.image && !last.mesh, JSON.stringify(calls));
      if (target === 'swap') assert.ok(last.beach, JSON.stringify(calls));
      if (target === 'loop') assert.ok(last.ends, JSON.stringify(calls));
      if (target === 'cover') assert.ok(last.song, JSON.stringify(calls));
      if (target === 'mix') {
        const media = json('field-notes/media/sources.json');
        assert.equal(calls.length, 1);
        assert.match(last.prompt, /owl[\s\S]*scarf[\s\S]*book[\s\S]*window/);
        assert.deepEqual(last.hashes, ['owl', 'scarf', 'book', 'window'].map(name => media['51-' + name + '.webp'].sha256));
      }
    }
    assert.deepEqual(errors, []);
    label = 'sound-first';
    const clip = json('field-notes/clay-kitten.json');
    const audioUrl = clip.nodes.find(n => n.id === 'film').fields.modelOpts.reference_audios[0];
    async function listen(root) {
      const audio = root.locator('.saved-sound audio');
      await audio.waitFor({state:'attached'});
      assert.equal(await audio.getAttribute('preload'), 'none');
      assert.equal(await audio.getAttribute('src'), audioUrl);
      assert.equal(await audio.getAttribute('aria-label'), 'Saved sound for the video · Audio 1');
      // Earlier requests hit the deny-by-default handler. Only after
      // opening the page do we supply the reviewed file from disk.
      assert.deepEqual(errors, []);
      assert.equal(await audio.evaluate(a => a.readyState), 0);
      let reads = 0;
      await page.route(audioUrl, route => {
        if (route.request().method() !== 'GET') return route.fallback();
        reads++;
        return route.fulfill({ path:resolve(base, 'examples/field-notes/media/62-six-thumps.mp3') });
      });
      const duration = await audio.evaluate(async a => {
        await Promise.race([a.play(),new Promise((_, reject) =>
          setTimeout(() => reject(Error('Saved sound did not play')), 10000))]);
        a.pause();
        return a.duration;
      });
      assert(reads > 0 && Math.abs(duration - 5) < 0.08);
      if (root === page) {
        // Price and catalog refreshes can finish while a visitor is
        // listening. Replacing the player here interrupts the recording.
        const saved = await audio.elementHandle();
        await page.evaluate(() => refreshModelOpts(byId('film')));
        assert(await saved.evaluate(a => a.isConnected && a.readyState > 0), 'Saved audio lost on catalog refresh');
      }
    }
    await fresh('/#field=clay-kitten');
    await zoomToNode(page, 'film');
    await listen(page);
    assert.equal(await page.evaluate(() => workflowCost().usd.toFixed(4)), '0.7000');
    await page.locator('[data-id="film"] [data-df="resolution"]').selectOption('480p');
    assert.equal(await page.evaluate(() => workflowCost().usd.toFixed(4)), '0.3400');
    assert(await page.locator('#eglesson').isHidden());
    assert.equal(await page.locator('.saved-sound audio').count(), 1);
    await page.evaluate(() => {
      const n = byId('film');
      delete n.fields.modelOpts.reference_audios;
      refreshModelOpts(n);
    });
    assert.equal(await page.locator('.saved-sound audio').count(), 0);
    await fresh('/play#g=' + gzipSync(JSON.stringify(clip)).toString('base64url'));
    const kitten = page.frameLocator('#appframe');
    await listen(kitten);
    await kitten.locator('.rc-amt').filter({hasText:'$0.70'}).first().waitFor({state:'attached'});
    assert.deepEqual(errors, []);
    label = 'balloon-arena';
    const arena = 'grok-heygen-minimax-video-arena';
    await fresh('/#example=' + arena);
    await zoomToNode(page, 'n5');
    assert.equal(await page.evaluate(() => byId('n5').fields.model), 'minimax/h3-max-turbo');
    assert.equal(await page.locator('.eg-current [data-loraparams]').innerHTML(), '');
    // Turbo has no adapter controls. Exercise those on the published H3 download.
    label = 'style-adapter';
    const oldArena = json('../scripts/fixtures/previous-gallery.json')[arena];
    const arenaLink = '/#g=' + gzipSync(read('gallery/' + oldArena.workflow)).toString('base64url');
    await fresh(arenaLink, undefined, undefined, previousCatalogs);
    assert.equal(await page.locator('#egtitle').textContent(), oldArena.card.title);
    assert.equal(await page.evaluate(() => byId('n5').fields.model), 'minimax-h3');
    await zoomToNode(page, 'n5');
    const layers = page.locator('.eg-current [data-loraparams]');
    assert.deepEqual(await page.evaluate(() => byId('n5').fields.loras), []);
    await layers.locator('summary').click();
    const adapter = 'https://example.com/example.safetensors';
    await layers.locator('[data-lu]').fill(adapter);
    await layers.locator('[data-ladd]').click();
    assert.equal(await layers.locator('.lorarow:visible').count(), 2);
    assert.equal(await page.evaluate(() => loraParams(byId('n5')).lora_url_1), adapter);
    await layers.locator('[data-lx]').first().click();
    assert.equal(await layers.locator('.lorarow').count(), 1);
    assert.equal(await page.evaluate(() => videoLoraOn(byId('n5').fields)), false);
    assert.deepEqual(await page.evaluate(() => loraParams(byId('n5')) || {}), {});
    label = 'photo-set';
    await fresh('/#example=edit-with-references');
    const photos = cards.find(c => c.slug === 'edit-with-references').copy.photos;
    const photoInputs = Object.keys(photos);
    assert.equal(photoInputs.length, 4);
    await page.evaluate(id => byId(id)._setSamplePhoto('examples/gallery/restore-the-photo/preview.webp'), photoInputs[0]);
    await page.locator('#egsample').click();
    assert.deepEqual(await page.evaluate(ids => ids.map(id => byId(id).fields.image), photoInputs),
      ['examples/gallery/restore-the-photo/preview.webp', ...photoInputs.slice(1).map(id => photos[id])]);
    await page.evaluate(() => undo());
    assert.deepEqual(await page.evaluate(ids => ids.map(id => !!byId(id).fields.image), photoInputs),
      [true, false, false, false], 'undo should keep the first photo');
    label = 'echo';
    const echo = cards.find(c => c.slug === 'custom-endpoint').graph.nodes.find(n => n.name === 'Receipt').fields.text;
    for (const path of ['/post', '/anything']) {
      assert.equal(await open('/#example=custom-endpoint'), true);
      const result = await page.evaluate(async path => {
        const previous = window.fetch;
        let sent;
        window.fetch = async function (url, init) {
          if (!String(url).startsWith('https://httpbingo.org/')) return previous.apply(this, arguments);
          const body = JSON.parse(init.body);
          sent = { url, method: init.method, hasAuth: new Headers(init.headers).has('Authorization'), body };
          return Response.json({ url, headers: {}, data: init.body, json: body });
        };
        try {
          byId('n3').fields.selected = path;
          await runGroup(['n5'], {});
          return { sent, received: byId('n5').out?.text };
        } finally { window.fetch = previous; }
      }, path);
      assert.deepEqual(result, { sent: { url: 'https://httpbingo.org' + path, method: 'POST', hasAuth: false,
        body: { text: echo } }, received: echo });
    }
    label = 'fox-view';
    await fresh('/' + new URL(foxTutorial().link).hash);
    const cameraRow = await inspectNode(page, 'view');
    assert.match(await cameraRow.locator('p').innerText(), /Azimuth from 35 to 125/);
    await zoomToNode(page, 'view');
    const views = await page.evaluate(async () => {
      const photos = [];
      const input = byId('view').el.querySelector('[data-f="azimuth"]');
      for (const angle of ['35', '125']) {
        if (input.value !== angle) {
          input.value = angle;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
        }
        await runGroup(['view'], {});
        const view = byId('view'), pic = new Image();
        if (!view.out?.image) throw Error(view.el.textContent.slice(-180));
        pic.src = view.out.image;
        await pic.decode();
        photos.push({ width: pic.width, height: pic.height, src: pic.src });
      }
      return { sizes: photos.map(p => [p.width, p.height]), changed: photos[0].src !== photos[1].src };
    });
    assert.deepEqual(views, { sizes: [[320, 320], [320, 320]], changed: true });
    label = 'fox';
    await fresh('/#example=slice-3d');
    await zoomToNode(page, 'slice');
    const picker = page.locator('select[data-slice-picker]');
    await picker.waitFor({ state: 'visible' });
    assert.equal(await picker.inputValue(), 'Walk');
    await picker.selectOption(phone ? 'Run' : 'Survey');
    const { countPoseReads } = await import('./lib/player-guidance.mjs');
    await page.evaluate(countPoseReads);
    const fox = await page.evaluate(async () => {
      await runGroup(['render'], {});
      const slice = byId('slice'), render = byId('render');
      return { layout: slice.out?.layout && JSON.parse(slice.out.layout),
        image: render.out?.image?.slice(0, 35), video: render.out?.video?.slice(0, 35),
        info: [slice,render].map(n => n.el.textContent.slice(-192)) };
    });
    assert.equal(fox.layout?.animation?.clip, phone ? 'Run' : 'Survey', JSON.stringify(fox));
    assert.equal(fox.layout.animation.frames, 12);
    assert.equal(await page.evaluate(() => window.poseReads), 0, 'editor decoded fresh poses again');
    assert.match(fox.image, /^data:image\/png;base64,iVBOR/);
    assert.match(fox.video, /^data:video\/mp4;base64,AAAA/);
    assert.deepEqual(errors, []);
    label = 'preserve-my-clip';
    await fresh('/#library=join-two-shots');
    await page.locator('[data-id="take"] input[type=file]').setInputFiles(resolve(base, 'scripts/fixtures/clipA.mp4'));
    await page.waitForFunction(() => byId('take')?.fields.video?.startsWith('data:video/'));
    const mine = await page.evaluate(() => byId('take').fields.video);
    await page.locator('#egsample').click();
    assert.equal(await page.evaluate(() => byId('take').fields.video), mine);
    const editRow = await inspectNode(page, 'combine');
    const ownEdit = libraryWorkflows.find(x => x.slug === 'join-two-shots');
    assert.equal(await editRow.locator('p').innerText(), ownEdit.copy.check, 'custom clip should get general instructions');
    assert(await page.locator('#eglesson').isHidden(), 'comparison with unrelated footage');
    assert.equal(await page.locator('#eglesson').getAttribute('href'), null);
    const sample = 'examples/practice/cam-c-h3lite.mp4';
    assert.equal(await page.evaluate(() => byId('cam-c').fields.video), sample);
    // A failed request should be retryable. A late retry must never replace a
    // new upload in the same preview or write the old file back to the graph.
    await zoomToNode(page, 'cam-c');
    await page.route('**/' + sample, r => r.fulfill({ status: 503 }), { times: 1 });
    const retry = page.locator('[data-id="cam-c"] [data-play-sample]');
    const playLabel = await retry.getAttribute('aria-label');
    await retry.click();
    await page.locator('[data-id="cam-c"] [data-play-sample]:not([aria-busy])').waitFor();
    assert.equal(await retry.getAttribute('aria-label'), playLabel);
    const [sampleResponse, preserved] = await Promise.all([
      page.waitForResponse('**/' + sample),
      retry.evaluate(async button => {
        const node = byId('cam-c'), replacement = byId('take').fields.video;
        const pending = button.onclick(new MouseEvent('click'));
        if (!button.getAttribute('aria-label').startsWith(button.querySelector('span').textContent)) {
          throw Error('Missing loading state for the sample');
        }
        node._setSampleMedia(replacement);
        await pending;
        return node.fields.video === replacement && node.el.querySelector('[data-uprev] video').src === replacement;
      }),
    ]);
    assert(sampleResponse.ok() && preserved, 'late sample replaced the upload');
    await page.evaluate(() => undo());
    await page.waitForFunction(() => !byId('cam-c')?.fields.video);
    assert.equal(await page.evaluate(() => byId('take').fields.video), mine);
    assert.deepEqual(errors, []);
    label = 'community-player';
    const player = otherWorkflows.find(x => x.kind === 'player');
    await page.goto(origin + player.href, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('noodle_app_state'))?.graph?.nodes?.length === 2);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('noodle_app_state')).graph.nodes.find(n => n.type === 'edit')?.fields.model),
      player.graph.nodes.find(n => n.type === 'edit').fields.model);
    assert.ok((await page.locator('#bar-title').textContent()).includes(player.copy.title));
    assert.deepEqual(errors, []);
    console.log(`${width}px: player, chooser, samples, links, adapters, echo, local animation and six model input paths checked`);
  } catch (e) {
    await capture();
    throw new Error(width + ' ' + label + ' ' + e.message, { cause: e });
  } finally {
    if (context) await context.close();
  }
}
async function runWidths(...widths) {
  const browser = await playwright[engine].launch({
    executablePath: engine === 'chromium' ? process.env.NANOODLE_CHROMIUM : undefined, headless: true,
  });
  try {
    const results = await Promise.allSettled(widths.map(width => exercise(browser, width)));
    for (const r of results) if (r.status === 'rejected') failures.push(r.reason.stack + '\n' + r.reason.cause?.stack);
  } finally {
    await browser.close();
  }
}

// Keep the extra engines' media runs sequential. Release their media
// processes between viewports too. A fresh context alone shares them.
if (appWidth) {
  await runWidths(appWidth);
} else if (group === 'media') {
  await runWidths(390);
  await runWidths(1440);
} else {
  await runWidths(1440, 390);
}
assert.equal(failures.length, 0, failures.slice(0, 12).join('\n'));

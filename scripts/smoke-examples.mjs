#!/usr/bin/env node
// Open every example in the actual editor, on both a phone and a desktop.
// Only fixture GETs are allowed. No credentials or paid generation requests.
// See first-run.yml for the development-only Playwright install.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { root, community, otherWorkflows, libraryWorkflows, fieldWorkflows, alternates, samples, read, json, beforeRunning } from './lib/workflow-catalog.mjs';
import { ENDPOINTS, parseExamples } from './check-example-models.mjs';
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
const downloads = samples.map(s => {
  const card = cards.find(c => c.slug === s.slug);
  return { ...card, kind: 'download', href: '/#g=' + gzipSync(read('gallery/' + s.workflow)).toString('base64url') };
});
// Awesome Noodles serializes its portable links without indentation. The
// editor must recognize both those links and each pretty-printed file.
const portable = libraryWorkflows.map(x => ({ ...x, kind: 'portable',
  href: '/#g=' + gzipSync(JSON.stringify(x.graph)).toString('base64url') }));
// The variation pages also offer the original capture. Opening either
// download should show the edit for this version.
const captured = alternates.map(x => {
  const file = 'gallery/' + x.alt.graph;
  const graph = json(file);
  if (x.sample.slug === 'tiny-world-film') {
    // The 2026 capture specified the frame count and rate. Wan's current
    // catalog controls those. The editor drops the obsolete options and
    // keeps the original five seconds at 480p on the video node.
    const { fields } = graph.nodes.find(n => n.id === 'n4');
    assert.deepEqual(fields.modelOpts, { num_frames: 81, frames_per_second: 16, resolution: '480p' });
    assert.equal(fields.duration, '5');
    assert.equal(fields.resolution, '480p');
    fields.modelOpts = {};
  }
  return { ...x, file, graph };
});
const oldRoot = process.env.NANOODLE_EARLIER_EXAMPLES;
const previous = oldRoot ? (await import('./lib/earlier-guides.mjs')).earlierGuides(resolve(oldRoot), cards) : [];
const previousLinks = previous.filter(x => [
  'fold-check', 'float-check', 'stroop-check', 'mesh-diet', 'creator-ad--workshop-lunchbox',
].includes(x.slug)).map(x => ({ ...x, kind: 'previous', href: '/#g=' + gzipSync(JSON.stringify(x.graph)).toString('base64url') }));
const files = [...tutorialWorkflows(), ...libraryWorkflows, ...fieldWorkflows, ...alternates, ...captured, ...previous,
  ...cards.map(c => ({ ...c, file: samples.some(s => s.slug === c.slug)
    ? 'gallery/' + samples.find(s => s.slug === c.slug).workflow : 'teaching/' + c.slug + '.json' })),
].map(c => ({ ...c, kind: 'file', href: '/' }));
const links = [...cards, ...otherWorkflows.filter(x => x.kind !== 'player'), ...downloads, ...portable];
const group = process.env.NANOODLE_TEST_GROUP || 'all';
assert.ok(['all', 'links', 'files', 'apps', 'media'].includes(group), 'Unknown workflow test group ' + group);
const cases = group === 'files' ? [...previousLinks, ...files] : group === 'links' ? links : [...links, ...previousLinks, ...files];
const artifacts = process.env.NANOODLE_SMOKE_ARTIFACTS;
const engine = process.env.NANOODLE_TEST_BROWSER || 'chromium';
assert.ok(engine === 'chromium' || (group === 'media' && ['firefox', 'webkit'].includes(engine)));
const failures = [];

async function exercise(browser, width) {
  const phone = width < 600;
  const errors = [], requests = [];
  let context, page, label = 'start', tamper = false, delay, videoGate;
  async function fresh(href, chatGate, lesson) {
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
        if (kind === 'chat' && chatGate) await chatGate;
        return route.fulfill({ json: { data: catalogs[kind] } });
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
      if (u.pathname === '/examples/library/restore-the-photo.json') {
        if (tamper) return route.fulfill({ json: { v: 1, nodes: [], links: [] } });
        if (delay) await delay;
      }
      return route.fulfill({ path: file });
    });
    page = await context.newPage();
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
      await Promise.all(Object.keys(catalogs).filter(k => !pending || k !== 'video').map(k => loadCatalog(k)));
    }, !!videoGate);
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
    return page.evaluate(url => {
      history.replaceState({}, '', url);
      return onWorkspaceHash();
    }, href);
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
      const area = $('exampleguide'), copy = $('egcopy');
      const box = area.getBoundingClientRect(), canvas = $('editor').getBoundingClientRect();
      const bar = $('controlbar').getBoundingClientRect();
      const bad = [];
      if (area.scrollHeight > area.clientHeight + 1 || area.scrollWidth > area.clientWidth + 1 ||
          box.bottom > canvas.bottom + 1) bad.push('clipped panel');
      if (copy.clientHeight < Math.min(36, copy.scrollHeight) ||
          (copy.scrollHeight > copy.clientHeight + 1 && copy.tabIndex !== 0)) bad.push('instructions');
      for (const el of area.querySelectorAll('.eg-head :is(button,select), .eg-actions :is(button,select)')) {
        if (el.hidden) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 39 || r.height < 39 || !el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)))
          bad.push(el.id);
      }
      const selected = exampleGuide.current;
      if (!selected) {
        const cost = $('egruninfo').getBoundingClientRect();
        if (!cost.height || cost.bottom > $('egstart').getBoundingClientRect().top + 1) bad.push('run guidance');
      }
      // At the overview the whole graph must fit. During an edit at least
      // the selected card's heading must be clear of the guide and estimate.
      for (const n of selected ? [selected] : graph.nodes) {
        const r = n.el.getBoundingClientRect();
        const bottom = selected ? r.top + 30 : r.bottom;
        if (r.left < canvas.left - 1 || r.right > canvas.right + 1 || r.top < canvas.top - 1 || bottom > canvas.bottom + 1 ||
            (r.top < box.bottom - 1 && r.left < box.right - 1 && r.right > box.left + 1) ||
            (bar.height && bottom > bar.top + 1 && r.right > bar.left + 1)) bad.push(n.id);
      }
      return bad;
    });
    assert.deepEqual(problems, [], name + ' at ' + width + '×' + height + ' ' + problems.join(', '));
  }
  async function capture() {
    if (!artifacts || !page || page.isClosed()) return;
    mkdirSync(artifacts, { recursive: true });
    await page.screenshot({ path: resolve(artifacts, `examples-${width}-${label}.png`) }).catch(() => {});
  }
  async function inspect(x) {
    const related = x.copy.guide ? cards.find(c => c.slug === x.slug).copy : x.copy;
    const issues = await page.evaluate(async ({ g, title, first, also, worked, slug, hasSample, edit, check, tips, labels, traverse, runInfo, caution }) => {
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
      for (const button of area.querySelectorAll('.eg-actions button:not([hidden])')) {
        const box = button.getBoundingClientRect();
        expect(box.top >= bounds.top && box.bottom <= bounds.bottom + 1, 'clipped action ' + button.id);
      }
      const extra = $('egnotice');
      expect(extra.hidden === !caution && (!caution || (extra.offsetHeight && extra.textContent === caution)), 'wrong workflow notice');
      const notice = $('egruninfo');
      expect(notice.offsetHeight && notice.textContent === runInfo, 'wrong run guidance');
      const cost = notice.getBoundingClientRect();
      expect(cost.top >= bounds.top && cost.bottom <= $('egstart').getBoundingClientRect().top + 1 &&
        cost.bottom <= notice.parentElement.getBoundingClientRect().bottom + 1, 'clipped run guidance');
      expect($('egsample').hidden === !hasSample, 'sample button');
      expect($('egstep').options.length === graph.nodes.filter(n => n.type !== 'comment').length, 'incomplete step list');
      expect(!runningNodes.size, 'automatic run');
      const invalid = invalidWireMessage(graph.links, byId) || unconditionalInputConflict(graph.links, byId);
      if (invalid) mistakes.push(invalid);
      const rect = editor.getBoundingClientRect(), floor = area.getBoundingClientRect().bottom;
      const nodes = graph.nodes;
      for (const [i, n] of nodes.entries()) {
        const before = g.nodes.find(m => m.id === n.id);
        const box = n.el.getBoundingClientRect();
        expect(n.type === (before?.type === 'decide-branch' ? 'decide' : before?.type) && !n._unsupportedNode, 'unknown node ' + n.id);
        expect(!modelDrifted(n) && !missingRequiredPrompt(n), 'preflight ' + n.id);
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
          expect(socket.getAttribute('role') === 'group' && label?.startsWith(direction + ' · ' + socket.dataset.port),
            n.id + ' socket name ' + label);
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
        // The overview can be taller than the space above the graph. The
        // same task, run guidance and first/last tips must fit the reader.
        const details = $('egdetails'), reader = $('egreader'), body = $('egtext');
        expect(details.offsetHeight >= 40, 'missing overview reader');
        details.click();
        const contents = body.textContent;
        expect(reader.open && body.scrollWidth <= body.clientWidth + 1 && !runningNodes.size &&
          contents.includes($('egsummary').textContent) && contents.includes(runInfo) &&
          (!caution || contents.includes(caution)), 'incomplete overview reader');
        const lesson = $('eglesson');
        const exampleUrl = 'https://github.com/nanoodlecom/awesome-noodles/blob/main/recipes/' + slug + '.md#check-the-result';
        const verifyExample = () => {
          const link = body.querySelector('a');
          expect(reader.open && body.textContent.includes(worked.observation) && body.textContent.includes(worked.try)
            && body.scrollWidth <= body.clientWidth + 1 && !runningNodes.size, 'incomplete worked example');
          expect(link?.href === exampleUrl && link.target === '_blank' && link.relList.contains('noopener'), 'wrong recipe link');
        };
        if (worked) verifyExample();
        else expect(body.querySelector('a')?.href === (lesson.hidden ? undefined : lesson.href), 'wrong sample link');
        $('egreadclose').click();
        $('egstart').click();
        expect(!reader.open && details.hidden && contents.includes($('egsummary').textContent), 'first step in reader');
        await paint();
        const selected = byId(first);
        expect(selected?.el.classList.contains('eg-current') && $('egstep').value === first, 'first step');
        if (selected) {
          const step = selected.el.getBoundingClientRect();
          expect(step.top >= area.getBoundingClientRect().bottom && step.top < rect.bottom - 40 &&
            step.left >= rect.left && step.right <= rect.right && scale >= .65, 'unreadable first step');
        }
        expect(notice.hidden && extra.hidden, 'run reminder covers the edit');
        expect(!$('egsummary').textContent.includes('undefined') && !!$('egsummary').textContent.trim(), 'empty hint');
        if (edit) expect($('egsummary').textContent === edit, 'wrong first edit');
        expect(area.scrollWidth <= area.clientWidth + 1, 'step controls overflow');
        if (!$('egnext').disabled) {
          $('egnext').click();
          expect($('egstep').selectedIndex === 1, 'next');
          $('egprev').click();
          expect($('egstep').selectedIndex === 0, 'previous');
        }
        const steps = $('egstep');
        if (also.length) {
          for (const id of also) {
            $('egnext').click();
            expect(steps.value === id && $('egsummary').textContent === edit, 'next edit ' + id);
          }
          for (const id of [first, ...also.slice(0, -1)].reverse()) {
            $('egprev').click();
            expect(steps.value === id && $('egsummary').textContent === edit, 'previous edit ' + id);
          }
        }
        if (traverse) {
          // Use the saved wires as the reference, independent of the guide's
          // direction groups and step numbers. A source may feed several ports.
          const menu = $('egwires');
          const ids = [...steps.options].map(o => o.value);
          const name = id => byId(id).name?.trim() || labels?.[id] || NODE_TYPES[byId(id).type].title;
          const snapshot = () => JSON.stringify([graph.links, graph.nodes.map(n => n.fields)]);
          const initial = snapshot();
          const go = (el, id) => {
            el.value = id;
            el.dispatchEvent(new Event('change'));
          };
          let jumped = false, read = false;
          for (const [i, id] of ids.entries()) {
            go(steps, id);
            const n = byId(id), hint = $('egsummary').textContent.trim();
            expect(n.el.classList.contains('eg-current') && $('egtitle').textContent === name(id), id + ' heading');
            expect(hint && hint !== name(id) && !/undefined|\{[ab]\}/.test(hint), id + ' hint');
            if (tips?.[id]) expect(hint === tips[id], id + ' wrong tutorial step');
            const box = n.el.getBoundingClientRect();
            expect(area.scrollWidth <= area.clientWidth + 1 && box.top >= area.getBoundingClientRect().bottom &&
              box.top < rect.bottom - 40 && box.left >= rect.left && box.right <= rect.right && scale >= .65,
              id + ' unreadable step');
            // Read a full instructions panel in every workflow with long
            // text. Check the exact saved text, including blank lines.
            const fields = [...n.el.querySelectorAll('textarea[data-f]')].filter(el =>
              ['prompt', 'system', 'q', 'question', 'text', 'sep'].includes(el.dataset.f) &&
              el.offsetHeight && !el.disabled && el.value.trim());
            if (!read && fields.some(el => el.value.length > 100)) {
              expect(!$('egread').hidden, id + ' cannot read long text');
              $('egread').click();
              const body = $('egtext');
              expect($('egreader').open && $('egreadtitle').textContent === name(id)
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
              const portStep = p => ids.indexOf(sources.find(l => l.to.port === p)?.from.node) + 1;
              if (i && i < ids.length - 1 && !tips?.[id]) {
                expect(hint.includes('steps ' + portStep('a') + ' and ' + portStep('b') + ', in that order.'), id + ' Join order');
              }
              expect(n.el.querySelector('textarea[data-f=sep]')?.value === (n.fields.sep ?? ' '), id + ' separator');
            }
            const expected = [];
            for (const [label, links, end] of [['Receives from', sources, 'from'], ['Sends to', targets, 'to']]) {
              for (const [j, peer] of ids.entries()) {
                if (i !== j && links.some(l => l[end].node === peer)) expected.push([label, peer, (j + 1) + ' · ' + name(peer)]);
              }
            }
            const listed = [...menu.options].slice(1).map(o => [o.parentElement.label, o.value, o.textContent]);
            expect(menu.value === '' && menu.options[0].disabled && menu.hidden === (ids.length < 3 || !expected.length)
              && JSON.stringify(listed) === JSON.stringify(expected), id + ' connections');
            if (!jumped && !menu.hidden && expected.length) {
              const [, dest] = expected.find(([, peer]) => Math.abs(ids.indexOf(peer) - i) > 1) || expected[0];
              go(menu, dest);
              expect(steps.value === dest && menu.value === '' && byId(dest).el.classList.contains('eg-current'), id + ' jump');
              jumped = true;
            }
          }
          expect(snapshot() === initial && !runningNodes.size, 'navigation changed or ran the workflow');
        }
        steps.selectedIndex = steps.options.length - 1;
        steps.dispatchEvent(new Event('change'));
        expect($('egnext').disabled && !$('egprev').disabled, 'last step');
        expect($('egsummary').textContent === check, 'wrong result check');
        expect(contents.includes(check), 'result check missing from reader');
        if (worked) {
          const review = $('egreview');
          expect(details.hidden && !review.hidden && $('egnext').hidden, 'cannot compare at last step');
          const bounds = area.getBoundingClientRect();
          const copy = $('egcopy');
          expect($('egtitle').offsetWidth >= 100 && review.getBoundingClientRect().bottom <= bounds.bottom + 1 &&
            $('egstep').offsetWidth >= 40 && copy.clientHeight >= Math.min(copy.scrollHeight, 36), 'cramped final step');
          review.click();
          verifyExample();
          expect(body.textContent.includes(check), 'missing last step in reader');
          $('egreadclose').click();
        }
        $('egfit').click();
        expect(!$('egstart').hidden && notice.offsetHeight && notice.textContent === runInfo, 'overview');
        expect(extra.hidden === !caution, 'missing reminder on return to overview');
      }
      return [...new Set(mistakes)];
    }, { g: x.graph, title: x.copy.title, first: x.copy.first, edit: x.copy.edit, check: x.copy.check, tips: x.copy.tips, labels: x.copy.labels,
      also: x.copy.also || [], worked: x.copy.worked, slug: x.slug, caution: [beforeRunning(x.copy), x.earlierNotice].filter(Boolean).join(' '),
      traverse: ['file', 'community', 'artwork'].includes(x.kind),
      hasSample: !!related.practice || !!Object.keys(related.photos || {}).length,
      runInfo: related.practice || ['slice-3d', 'fox-view', 'greeting'].includes(x.slug) ? 'Runs on this device. No model charge.'
        : x.slug === 'custom-endpoint' ? 'Check the custom endpoint URL before sending data.'
        : 'Sign in to run models. Calls use your NanoGPT balance.' });
    const problems = [...issues, ...errors.splice(0)];
    if (problems.length) {
      failures.push(`${width} ${label}: ${problems.join(', ')}`);
      console.error(failures.at(-1));
      if (failures.length < 5) await capture();
    }
  }

  try {
    if (!companion && ['apps', 'all', 'media'].includes(group)) {
      const { verifyInputPreviews } = await import('./smoke-practice.mjs');
      await verifyInputPreviews({ width, requests, open: async (id, href) => {
        assert.deepEqual(errors, [], label);
        label = 'preview-' + id;
        console.log(width + 'px: checking input previews for ' + id);
        await fresh(href);
        return page;
      } });
      const { checkPlayerGuidance } = await import('./lib/player-guidance.mjs');
      await checkPlayerGuidance({ width, cards, mediaOnly: group === 'media', open: async (id, href, chatGate) => {
        assert.deepEqual(errors, [], label);
        label = 'app-' + id;
        console.log(width + 'px: opening shared form for ' + id);
        await fresh(href, chatGate);
        return page;
      } });
      assert.deepEqual(errors, [], label);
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
    for (let i = 0; i < cases.length; i++) {
      const x = cases[i];
      if (i && i % 50 === 0) console.log(`${width}px: ${i} workflows opened`);
      label = (x.earlier ? 'earlier-' : '') + x.kind + '-' + x.slug;
      // Exercise cold boot, then actual same-tab hash changes with a live workspace.
      if (i % 16 === 0 || cases[i - 1]?.kind !== x.kind) await fresh(x.href);
      else if (x.kind !== 'file') assert.equal(await open(x.href), true, label);
      if (x.kind === 'file') {
        await page.locator('#loadfile').setInputFiles(resolve(root, x.file));
        await page.waitForFunction(title => !$('exampleguide').hidden && $('egtitle').textContent === title, x.copy.title);
      }
      await inspect(x);
      if (x.earlier) {
        // Wording alone must never let someone's edited file borrow a guide.
        const changed = structuredClone(x.graph);
        changed.nodes[0].x++;
        assert.equal(await page.evaluate(g => linkedExample(g), changed), null, label);
      }
    }
    console.log(`${width}px: ${cases.length} workflow imports checked`);
    if (previous.length && group === 'files') {
      // A portable copy can reopen offline. The current named route
      // must reject the exact same bytes if a stale cache serves them.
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
    // A large graph used to scan every connector for each rebuilt input.
    // Count real DOM sweeps instead of relying on a machine-specific deadline.
    label = 'bulk-port-updates';
    const tree = libraryWorkflows.find(x => x.slug === 'bst-check');
    await fresh(tree.href);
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
    }, tree.graph);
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
        const x = [...fieldWorkflows, ...cards].find(x => x.slug === slug);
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
    label = 'connections-after-edit';
    await fresh('/#library=humanize-comment');
    await page.locator('#egstart').click();
    await page.locator('#egstep').selectOption('j-cg');
    const menu = page.locator('#egwires');
    const joined = menu.locator('option[value="j-cg"]');
    const rename = page.locator('.eg-current .node-name');
    await rename.fill('Context for the reply');
    await rename.press('Enter');
    assert.equal(await page.locator('#egtitle').textContent(), 'Context for the reply');
    assert.match(await page.locator('.eg-current').getAttribute('aria-label'), /^Context for the reply/);
    await menu.selectOption('j-in');
    assert.match(await joined.textContent(), /Context for the reply$/);
    const connectedHint = await page.locator('#egsummary').textContent();
    assert.match(connectedHint, /steps \d+ and \d+/);
    await page.evaluate(() => removeLink(graph.links.find(l => l.to.node === 'j-in' && l.to.port === 'a').id));
    assert.equal(await joined.count(), 0);
    assert.doesNotMatch(await page.locator('#egsummary').textContent(), /steps \d+|\{[ab]\}/);
    await page.evaluate(() => undo());
    assert.equal(await page.locator('#egsummary').textContent(), connectedHint);
    await menu.selectOption('j-cg');
    assert.equal(await rename.inputValue(), 'Context for the reply');
    // Keep literal markup inert and a late edit readable without running.
    const sep = page.locator('.eg-current textarea[data-f=sep]');
    const literal = '\n\n<em>Reader</em> & ' + 'word'.repeat(80);
    await sep.fill(literal);
    await page.locator('#egread').click();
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
    assert.equal(await page.evaluate(() => document.activeElement.id), 'egread');
    assert.equal(await sep.inputValue(), literal);
    await sep.fill('');
    assert.ok(await page.locator('#egread').isHidden());
    await page.locator('#egstep').selectOption('draft');
    await rename.fill('Message to a neighbor');
    await page.locator('#egfit').click();
    assert.equal(await page.locator('#egstart').textContent(), 'Start with Message to a neighbor');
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
        assert.equal(await page.locator('#egruninfo').innerText(), 'Runs on this device. No model charge.');
        assert.ok(await page.locator('#egruninfo').isVisible());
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
      assert.equal(names[0], 'run this branch');
      assert(names.includes('Stop this branch'), 'missing stop instruction during local run');
      assert.equal(names.at(-1), names[0]);
      const [hello, gap] = await page.evaluate(() => {
        const a = byId('n1').el.getBoundingClientRect(), b = byId('n2').el.getBoundingClientRect();
        return [byId('n3').out?.text, b.top - a.bottom];
      });
      assert.equal(hello, 'Hello, world!');
      assert(gap > 0, 'Greeting inputs overlap');
      if (!fromFile) {
        // The greeting on the comparison page changes the second input
        // through the walkthrough. The step picker starts out hidden.
        await page.getByRole('button', { name: 'Start with First word', exact: true }).click();
        await page.locator('#egnext').click();
        assert.equal(await page.locator('#egstep').inputValue(), 'n2');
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
    assert.equal(await page.locator('#egruninfo').innerText(), models);
    await fresh('/');
    assert.equal(await signedInMessage('hintsample'), signedIn);
    assert.match(await page.locator('#hintsample').innerText(), /recorded sample for free/);
    for (const language of ['en', 'es', 'fr', 'de', 'pt', 'ja']) {
      label = 'workflow guidance ' + language;
      await fresh('/?lang=' + language + '#library=join-two-shots', null, language === 'en' ? null : language);
      const text = await page.locator('#egruninfo').innerText();
      if (language !== 'en') assert(text && text !== local, language + ' missing translation');
      assert.equal(text, await page.evaluate(message => t(message), local));
      assert.equal(await page.locator('#exampleguide').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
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
      await page.locator('#egstart').click();
      const connections = page.getByRole('combobox', { name: await page.evaluate(() => t('Jump to a connected step')) });
      await connections.selectOption('combine');
      assert.equal(await page.locator('#egstep').inputValue(), 'combine', language);
      assert.equal(await connections.evaluate(el => el.querySelector('optgroup').label), await page.evaluate(() => t('Receives from')));
      await connections.selectOption('cam-c');
      assert.equal(await connections.evaluate(el => el.querySelector('optgroup').label), await page.evaluate(() => t('Sends to')));
      assert.equal(await page.locator('#egsummary').innerText(), await page.evaluate(() => t(EXAMPLE_STEP_TIPS.vupload)));
      assert.ok(await page.locator('#exampleguide').evaluate(el => el.scrollWidth <= el.clientWidth + 1), language);
      if (phone) {
        await page.setViewportSize({ width: 320, height: 568 });
        assert.equal(await open('/?lang=' + language + '#library=fold-check'), true, language);
        const overview = await page.locator('#exampleguide').evaluate(async area => {
          await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
          const copy = $('egcopy'), action = $('egstart').getBoundingClientRect();
          return !$('egnotice').hidden && action.bottom <= area.getBoundingClientRect().bottom + 1 &&
            action.height >= 44 && copy.clientHeight > 40 &&
            (copy.scrollHeight <= copy.clientHeight + 1 || copy.tabIndex === 0);
        });
        assert.ok(overview, language + ' start button and keyboard access to long reminders');
        await checkGuideAt(language + ' fold overview', 320, 480);
        await checkGuideAt(language + ' fold landscape', 568, 320);
        await page.locator('#egclose').tap();
        assert.ok(await page.locator('#exampleguide').isHidden(), language + ' dismiss overview');
        assert.ok(await page.locator('#examples').isVisible(), language + ' restore example chooser');
        if (language === 'de') {
          // The longer Details label leaves just enough room for the title.
          assert(await open('/?lang=de#field=hummingbird-review'));
          await checkGuideAt('hummingbird review', 320, 480);
          await checkGuideAt('hummingbird review', 568, 320);
        }
        await page.setViewportSize({ width: 320, height: 568 });
        for (const [slug, clue, diagram] of [
          ['rewrite-check', 'AAAABBA'], ['bst-check', 'COPPER BEECH', 'tree'], ['dijkstra-check', 'COPPER LINE', 'map'],
        ]) {
          const name = language + ' ' + slug;
          assert.equal(await open('/?lang=' + language + '#library=' + slug), true, name);
          const puzzle = await page.evaluate(() => {
            const { title, task, caution, edit, check, worked } = exampleGuide.copy;
            const guide = $('exampleguide');
            return {
              overview: $('egtitle').textContent === t(title) && $('egsummary').textContent === t(task) &&
                !$('egnotice').hidden && $('egnotice').textContent === t(caution) &&
                guide.scrollWidth <= guide.clientWidth + 1 && !runningNodes.size,
              translated: [title, task, caution, edit, check, worked.observation, worked.try, 'From an earlier run',
                'Try this check', 'Recipe and run notes'].every(text => LANG === 'en' || t(text) !== text),
              edit: t(edit), check: t(check), last: exampleGuide.ids.at(-1),
            };
          });
          assert.ok(puzzle.overview && puzzle.translated, name + ' instructions and reminder');
          const drawing = '/guide/check-a-drawing#' + diagram;
          if (diagram) {
            const link = page.locator('#eglesson');
            assert.equal(await link.getAttribute('href'), drawing);
            assert(await link.isVisible() && await link.getAttribute('target') === '_blank');
            if (language !== 'en') assert(!(await link.innerText()).includes('Try the diagram'));
          }
          if (slug === 'bst-check' && language === 'en') {
            const copy = page.locator('#egcopy');
            assert(await copy.evaluate(el => el.tabIndex === 0 && el.scrollHeight > el.clientHeight));
            await copy.press('End');
            await page.waitForFunction(() => {
              const el = $('egcopy');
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
              (LANG === 'en' || $('egdetails').textContent !== 'Details') && !runningNodes.size;
          });
          assert.ok(complete, name + ' full instructions');
          await page.keyboard.press('Escape');
          await page.locator('#egreader').waitFor({ state: 'hidden' });
          assert.ok(await details.evaluate(el => document.activeElement === el), name + ' focus after reading');
          await page.locator('#egstart').click();
          assert.equal(await page.locator('#egsummary').textContent(), puzzle.edit, name + ' first edit');
          assert.equal(await page.locator('#egcopy').evaluate(el => el.scrollTop), 0, name + ' start at first line');
          if (diagram) {
            assert(await page.locator('#eglesson').isHidden());
            await checkGuideAt(name + ' rotate with first step selected', 568, 320);
            await page.locator('#egnext').tap();
            await checkGuideAt(name + ' rotate back', 320, 568);
            await page.locator('#egfit').tap();
            await checkGuideAt(name + ' rotate overview', 568, 320);
            await page.locator('#egstart').tap();
          }
          await page.locator('#egstep').selectOption(puzzle.last);
          if (diagram) {
            assert.equal(await page.locator('#eglesson').getAttribute('href'), drawing);
            await checkGuideAt(name + ' final step', 568, 320);
            await checkGuideAt(name + ' return to portrait', 320, 568);
          }
          assert.equal(await page.locator('#egsummary').textContent(), puzzle.check, name + ' result');
          assert.ok(puzzle.check.includes(clue), name + ' worked example');
          const review = page.locator('#egreview');
          assert.ok(await review.evaluate(el => {
            const area = $('exampleguide');
            return $('egtitle').offsetWidth >= 100 && $('egstep').offsetWidth >= 40 &&
              $('egcopy').clientHeight >= 36 && area.scrollWidth <= area.clientWidth + 1 &&
              el.getBoundingClientRect().bottom <= area.getBoundingClientRect().bottom + 1;
          }), name + ' readable result controls');
          await review.click();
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
            body.scrollWidth <= body.clientWidth + 1), name + ' worked example at last step');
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
        const lesson = page.locator('#eglesson');
        const label = await lesson.innerText();
        if (language !== 'en') assert(!label.includes('See the sample result'), language);
        assert.equal(await lesson.getAttribute('href'), '/guide/local-edits#join-two-shots');
        assert(await lesson.evaluate(a => a.offsetHeight >= 32 && a.scrollWidth <= a.clientWidth + 1));
        // A sample check must describe the files the reader actually has.
        await page.locator('#egsample').click();
        assert(await lesson.isHidden());
        const ready = await page.locator('#egsummary').innerText();
        assert.equal(ready, await page.evaluate(() => t('The sample files are ready. Choose Run, then check the last step.')));
        const untranslated = await page.evaluate(() => Object.values(EXAMPLE_LINKS)
          .flatMap(c => [c.result, c.caution]).filter(text => text && t(text) === text));
        if (language !== 'en') assert.deepEqual(untranslated, [], language);
        await page.locator('#egstep').selectOption('combine');
        assert.equal(await page.locator('#egsummary').innerText(), await page.evaluate(() => t(exampleGuide.copy.result)));
        assert(await lesson.isVisible());
        assert.equal(await lesson.innerText(), label);
        await page.locator('[data-id="combine"] [data-f="dedup"]').check();
        await page.waitForFunction(() => $('egsummary').textContent === t(exampleGuide.copy.check));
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
        assert.equal(await page.locator('#egstep option').count(), 6);
        const sketch = await page.evaluate(() => {
          const panel = $('exampleguide'), n = byId($('egstep').value);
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
            const guide = $('exampleguide'), steps = $('egstep');
            const issues = [];
            function checkText(id, expected) {
              const text = $(id).textContent;
              if (!expected || text !== t(expected) || (language !== 'en' && text === expected)) issues.push(text);
              if (guide.hidden || guide.scrollWidth > guide.clientWidth + 1) issues.push('clipped instructions');
            }
            checkText('egtitle', copy.title);
            checkText('egsummary', copy.task);
            $('egstart').click();
            if ($('toast').matches('.opened.show')) issues.push('workspace notice obscures step');
            for (const opt of steps.options) {
              steps.value = opt.value;
              steps.dispatchEvent(new Event('change'));
              if (copy.labels?.[opt.value]) checkText('egtitle', copy.labels[opt.value]);
              const hint = opt.value === copy.first ? copy.edit : copy.tips[opt.value] || copy.check;
              checkText('egsummary', hint);
              const box = byId(opt.value).el.getBoundingClientRect();
              if (box.top < guide.getBoundingClientRect().bottom || box.left < 0 || box.right > innerWidth ||
                  box.top >= $('controlbar').getBoundingClientRect().top || scale < .65) issues.push(opt.value);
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
    await page.locator('#egstart').waitFor({ state: 'visible' });
    const viewport = await page.evaluate(() => {
      const undo = $('toast').getBoundingClientRect(), guide = $('exampleguide').getBoundingClientRect();
      $('egstart').click();
      const before = [scale, panX, panY];
      window.replayFit();
      return { before, after: [scale, panX, panY], covered: undo.top < guide.bottom && undo.bottom > guide.top };
    });
    assert.deepEqual(viewport.before, viewport.after, 'late starter fit took over focus');
    assert.equal(viewport.covered, false, 'Undo message covered the first edit');
    label = 'updates';
    await fresh('/');
    {
      const trigger = page.locator('#updates');
      const more = !await trigger.isVisible();
      if (more) await page.locator('#morebtn').click();
      await trigger.press('Enter');
      await page.locator('#updateslist .field-note').first().waitFor();
      assert(await page.locator('#updatesmodal').evaluate(el => el.matches(':modal')));
      assert(await page.locator('#updatesclose').evaluate(el => document.activeElement === el));
      const archive = page.locator('.updates-archive');
      assert.equal(await archive.locator('video').count(), 0, 'Wait for the archive to open');
      await archive.locator(':scope > summary').press('Enter');
      await page.waitForFunction(n => document.querySelectorAll('.field-note').length === n,
        json('../articles.json').length);
      assert(await page.locator('#updatespanel').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      const glass = page.locator('.field-note').filter({
        has: page.locator('a[href="guide/field-notes/#slow-mo-glass"]'),
      });
      await glass.locator('summary').press('Enter');
      assert.match(await glass.locator('details a').getAttribute('href'), /^https:\/\/subnano\.ai\/@nano_maxi\//);
      assert.equal(await page.locator('#updateslist a[href*="subnano.me/"]').count(), 0);
      const source = 'updates-media/slow-mo-glass.mp4';
      assert.equal(await page.locator(`#updateslist video[data-src="${source}"]`).count(), 1);
      const clip = glass.locator('video');
      assert.deepEqual(await clip.locator('track').evaluateAll(nodes => nodes.map(n => n.srclang).sort()),
        ['de', 'en', 'es', 'fr', 'ja', 'pt']);
      await clip.scrollIntoViewIfNeeded();
      await glass.locator('video[src]').waitFor();
      assert(await clip.evaluate(v => v.paused && v.controls && v.muted), 'Wait for Play');
      await clip.evaluate(v => Promise.race([v.play(), new Promise((_, reject) =>
        setTimeout(() => reject(Error('Field note clip did not start')), 12000))]));
      await page.keyboard.press('Escape');
      await page.locator('#updatesmodal').waitFor({ state: 'hidden' });
      assert(await clip.evaluate(v => v.paused), 'Close stops playback');
      assert.equal(await page.evaluate(() => document.activeElement.id), more ? 'morebtn' : 'updates');
    }
    label = 'chooser';
    await fresh('/');
    await page.evaluate(() => openExamples());
    assert.equal(await page.locator('#exampleslist [data-slug]').count(), cards.length);
    assert.ok(await page.evaluate(() => $('examplespanel').scrollWidth <= $('examplespanel').clientWidth + 1));
    await page.locator('#examplekind').selectOption('local');
    assert.ok(await page.locator('[data-slug="slice-3d"]').isVisible());
    await page.locator('#examplessearch').fill('missing-test-model');
    assert.ok(await page.locator('#examplesnone').isVisible());
    await page.locator('#examplekind').selectOption('');
    const search = page.locator('#examplessearch');
    const total = cards.length + community.length;
    assert.equal(await page.locator('#examplecount').innerText(), `Showing 0 of ${total} examples`);
    assert(await page.locator('#communityshelf').isHidden(), 'Hide unrelated results when nothing matched');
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
    await search.fill('h3 singularity');
    assert.ok(await page.locator('[data-slug="photo-to-video"]').isVisible());
    await search.fill('');
    assert.equal(await page.locator('#exlibrary').evaluate(el => el.href), origin + '/examples/library/');
    assert.equal(await page.locator('#exnotes').evaluate(el => el.href), origin + '/guide/field-notes/');
    await page.locator('[data-slug="restore-the-photo"] button').click();
    await page.locator('#egsample').click();
    const photo = cards.find(c => c.slug === 'restore-the-photo').copy.photos.photo;
    assert.equal(await page.evaluate(() => byId('photo').fields.image), photo);
    assert.match(await page.evaluate(async () => (await NODE_TYPES.upload.run(byId('photo'))).image.slice(0, 11)), /^data:image\//);
    await page.locator('#egfit').click();
    assert.ok(await page.locator('#egsample').isHidden());
    await page.evaluate(() => { flushSave(); openExamples(); });
    await page.locator('[data-slug="restore-the-photo"] button').click();
    assert.equal(await page.evaluate(() => byId('photo').fields.image), photo, 'reopening erased the chosen picture');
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
        const frame = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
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
    await page.locator('#egstart').click();
    await page.locator('#egstep').selectOption('film');
    await listen(page);
    assert.equal(await page.evaluate(() => workflowCost().usd), 0.55);
    await page.locator('[data-id="film"] [data-of="quality"]').selectOption('quality');
    assert.equal(await page.evaluate(() => workflowCost().usd), 0.65);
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
    await kitten.locator('.rc-amt').filter({hasText:'$0.55'}).first().waitFor({state:'attached'});
    assert.deepEqual(errors, []);
    label = 'style-adapter';
    await fresh('/#example=grok-heygen-minimax-video-arena');
    await page.locator('#egstart').click();
    await page.locator('#egstep').selectOption('n5');
    const layers = page.locator('.eg-current [data-loraparams]');
    assert.deepEqual(await page.evaluate(() => byId('n5').fields.loras), []);
    await layers.locator('summary').click();
    const adapter = 'https://example.com/example.safetensors';
    await layers.locator('[data-lu]').fill(adapter);
    await layers.locator('[data-ladd]').click();
    assert.equal(await layers.locator('.lorarow:visible').count(), 2);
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
    await page.locator('#egstart').click();
    await page.locator('#egnext').click();
    assert.match(await page.locator('#egsummary').textContent(), /Azimuth from 35 to 125/);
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
    await page.locator('#egstart').click();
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
    await page.locator('#egstep').selectOption('combine');
    const ownEdit = libraryWorkflows.find(x => x.slug === 'join-two-shots');
    assert.equal(await page.locator('#egsummary').innerText(), ownEdit.copy.check, 'custom clip should get general instructions');
    assert(await page.locator('#eglesson').isHidden(), 'comparison with unrelated footage');
    assert.equal(await page.locator('#eglesson').getAttribute('href'), null);
    const sample = 'examples/practice/cam-c-h3lite.mp4';
    assert.equal(await page.evaluate(() => byId('cam-c').fields.video), sample);
    // A failed request should be retryable. A late retry must never replace a
    // new upload in the same preview or write the old file back to the graph.
    await page.locator('#egstep').selectOption('cam-c');
    await page.route('**/' + sample, r => r.fulfill({ status: 503 }), { times: 1 });
    const retry = page.locator('[data-id="cam-c"] [data-play-sample]');
    const playLabel = await retry.getAttribute('aria-label');
    await retry.click();
    await page.locator('[data-id="cam-c"] [data-play-sample]:not([aria-busy])').waitFor();
    assert.equal(await retry.getAttribute('aria-label'), playLabel);
    const [read, preserved] = await Promise.all([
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
    assert(read.ok() && preserved, 'late sample replaced the upload');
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
if (group === 'media') {
  await runWidths(390);
  await runWidths(1440);
} else {
  await runWidths(1440, 390);
}
assert.equal(failures.length, 0, failures.slice(0, 12).join('\n'));

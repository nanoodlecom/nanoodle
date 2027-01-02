import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { isDeepStrictEqual } from 'node:util';
import { root, read, json, otherWorkflows, samples, cards, openWorkflow } from './workflow-catalog.mjs';
import { announced, workshop, starters, tutorials } from './example-browser.mjs';
export { tutorialWorkflows } from './example-browser.mjs';

// Keep the runner interface checks and the offline replays on the same
// set of published inputs. Use today's workflow files for saved results.
export function workflowFixtures(greeting = greetingTutorial().greeting) {
  const fixtures = [
    { slug: 'greeting', graph: greeting },
    { slug: 'fox-view', graph: foxTutorial().graph },
    { slug: 'starter', graph: json('../noodle-graph.json') },
    { slug: 'crossing-cover', graph: json('../guide/crossing-cover.json') },
    ...Object.keys(cards).map(slug => {
      const s = samples.find(c => c.slug === slug);
      return { slug, graph: json(s ? 'gallery/' + openWorkflow(s).workflow : 'teaching/' + slug + '.json') };
    }),
    ...otherWorkflows.map(({ kind, slug, graph }) => ({ slug: kind + '/' + slug, graph })),
  ];
  // Keep established runner names when the picker also lists a graph, e.g.
  // greeting, fox-view and crossing-cover. Object key order is immaterial.
  for (const [kind, rows] of Object.entries({ starter: starters, workshop, announced, tutorial: tutorials })) {
    for (const { slug, full, graph } of rows) {
      if (fixtures.some(f => isDeepStrictEqual(f.graph, graph))) continue;
      fixtures.push({ slug: kind === 'starter' ? 'gallery/' + full + '/starter' : kind + '/' + slug, graph });
    }
  }
  return fixtures;
}

export function additionalDownloads(current) {
  // The download beside a recording can describe an earlier run. Check that
  // people can still open it without treating its model choices as current.
  const originals = new Set([
    ...samples.flatMap(s => [
      'gallery/' + s.slug + '/graph.json',
      ...(s.alternates || []).flatMap(a => ['gallery/' + a.graph, 'gallery/' + a.sourceGraph]),
    ]),
    ...readdirSync(resolve(root, '..', 'proof/graphs')).filter(f => f.endsWith('.json')).map(f => '../proof/graphs/' + f),
  ]);
  const archived = [...originals].map(file => ({ slug: 'original/' + file, graph: json(file) }));
  // Direct downloads can outlive picker listings. Include retired cards and
  // standalone lessons in inspection without replaying old model settings.
  for (const dir of ['examples', 'guide', 'grimpack-v2']) {
    const files = readdirSync(resolve(root, '..', dir), { recursive: true, withFileTypes: true })
      .filter(f => f.isFile() && f.name.endsWith('.json'))
      .map(f => relative(root, resolve(f.parentPath, f.name)).split(sep).join('/')).sort();
    for (const file of files) {
      if (originals.has(file)) continue;
      const data = json(file);
      const graph = data?.graph?.nodes ? data.graph : data;
      if (!Array.isArray(graph?.nodes) || !Array.isArray(graph.links)) continue;
      if (!current.some(row => isDeepStrictEqual(row.graph, graph))) {
        archived.push({ slug: 'original/' + file, graph });
      }
    }
  }
  return archived;
}

export function snippets(page) {
  return Array.from(page.matchAll(/<pre><code>([\s\S]+?)<\/code><\/pre>/g), ([, body]) =>
    body.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));
}

// Validate both halves of the tutorial before passing either to an executor.
// The only workflow these checks may run is the local three-step greeting.
export function greetingTutorial() {
  const greeting = json('../guide/greeting.json');
  assert.deepEqual(greeting.nodes.map(n => [n.id, n.type, n.fields]), [
    ['n1', 'text', { text: 'Hello' }], ['n2', 'text', { text: 'world!' }], ['n3', 'join', { sep: ', ' }],
  ]);
  const format = read('../guide/graph-format.html');
  const cli = read('../guide/run-headless.html');
  assert.deepEqual(JSON.parse(snippets(format)[0]), greeting, 'JSON in the format guide differs from the download');
  const [link, also] = [cli, format].map(page => {
    assert.match(page, /href="\/guide\/greeting\.json" download/);
    const [, url, payload] = page.match(/href="(https:\/\/nanoodle\.com\/#g=([\w-]+))"/);
    const raw = gunzipSync(Buffer.from(payload, 'base64url'), { maxOutputLength: 65536 });
    assert.deepEqual(JSON.parse(raw), greeting, 'The shared greeting must match the file');
    return url;
  });
  assert.equal(link, also);
  const shares = read('../guide/share-links.html');
  const [, appLink, payload] = shares.match(/href="(https:\/\/nanoodle\.com\/play#a=([\w-]+))"/);
  const app = JSON.parse(gunzipSync(Buffer.from(payload, 'base64url'), { maxOutputLength: 65536 }));
  assert.deepEqual(app, { v: 1, name: 'Greeting', graph: greeting,
    samples: [{ id: 'n3', type: 'join', port: 'text', ptype: 'text', v: 'Hello, reader!' }] },
  'The app in the sharing guide must use the same local greeting');
  for (const who of ['reader!', 'world!', 'everyone!']) assert(shares.includes('<samp>Hello, ' + who + '</samp>'));
  return { greeting, link, cli, appLink };
}

export function writerTutorial() {
  const download = json('conditional-execution/noodle-graph.json');
  const { cases, legacy, ...graph } = download;
  const page = read('../guide/graph-format.html').split('<h2 id="choose-a-writer">')[1].split('<h2')[0];
  assert(page.includes('href="/examples/conditional-execution/noodle-graph.json" download'));
  const [, link, payload] = page.match(/href="(https:\/\/nanoodle\.com\/#g=([\w-]+))"/);
  const raw = gunzipSync(Buffer.from(payload, 'base64url'), { maxOutputLength: 65536 });
  assert.deepEqual(JSON.parse(raw), graph, 'The writer link must open the graph in the download');
  assert(page.includes(graph.nodes.find(n => n.id === 'n1').fields.text));
  for (const { output } of cases.filter(c => !c.error)) {
    const writer = graph.nodes.find(n => n.id === output);
    assert.equal(writer.type, 'llm');
    assert(page.includes('<strong>' + writer.name + '</strong>'));
  }
  return { download, cases, legacy, graph, link };
}

// Check the exact two local steps before passing the graph to the browser.
export function foxTutorial() {
  const fox = json('../guide/fox-view.json');
  const page = read('../guide/run-headless.html').split('<h2 id="render-3d">')[1].split('</section>')[0];
  const [, link, payload] = page.match(/href="(https:\/\/nanoodle\.com\/#g=([\w-]+))"/);
  const raw = gunzipSync(Buffer.from(payload, 'base64url'), { maxOutputLength: 65536 });
  assert.deepEqual(JSON.parse(raw), fox, 'The fox link must match the download');
  assert.deepEqual(fox.nodes.map(n => n.type), ['comment', 'mupload', 'render3d']);
  const [, asset, view] = fox.nodes;
  assert.equal(asset.id, 'fox');
  assert.equal(asset.fields.model, 'examples/gallery/slice-3d/Fox.glb');
  assert.equal(view.name, 'View');
  assert.equal(view.id, 'view');
  const { mode, width, height, azimuth } = view.fields;
  assert.deepEqual([mode, width, height, azimuth], ['image', '320', '320', '35']);
  assert.deepEqual(fox.links.map(l => [l.from.node, l.from.port, l.to.node, l.to.port]), [['fox','model','view','model']]);
  for (const file of ['guide/fox-view.json', asset.fields.model]) assert(page.includes('href="/' + file + '" download'));
  assert.deepEqual(snippets(page), ['npx nanoodle', 'python -m nanoodle'].map(command =>
    command + ' run fox-view.json --input fox.model=@Fox.glb --out ./fox'));
  assert(page.includes('--set view.azimuth=125'));
  return { graph: fox, link };
}

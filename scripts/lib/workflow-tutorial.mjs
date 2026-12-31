import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { read, json, otherWorkflows, samples, cards, galleryStarters, openWorkflow } from './workflow-catalog.mjs';

// Keep the runner interface checks and the offline replays on the same
// set of published inputs. Use today's workflow files for saved results.
export function workflowFixtures(greeting = greetingTutorial().greeting) {
  return [
    { slug: 'greeting', graph: greeting },
    { slug: 'fox-view', graph: foxTutorial().graph },
    { slug: 'starter', graph: json('../noodle-graph.json') },
    { slug: 'crossing-cover', graph: json('../guide/crossing-cover.json') },
    ...Object.keys(cards).map(slug => {
      const s = samples.find(c => c.slug === slug);
      return { slug, graph: json(s ? 'gallery/' + openWorkflow(s).workflow : 'teaching/' + slug + '.json') };
    }),
    // Starters take different inputs and skip steps that the full examples exercise.
    ...galleryStarters.map(({ slug, graph }) => ({ slug: 'gallery/' + slug + '/starter', graph })),
    ...otherWorkflows.map(({ kind, slug, graph }) => ({ slug: kind + '/' + slug, graph })),
  ];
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

// Keep the guided steps available on both the download and the share link.
export function tutorialWorkflows() {
  const greeting = {
    title: "Join two pieces of text", task: "Run to see “Hello, world!” Then change the second word and run again.",
    first: "n1", edit: "Read the first word. Try a different greeting here.",
    labels: { n1: "First word", n2: "Second word" },
    tips: { n2: "Replace “world!” with “reader!” and leave the greeting alone." },
    check: "Run and read the result. Look for a comma and a space between the two inputs.",
  };
  const fox = {
    title: "See a 3D model from another angle", task: "Run to draw the fox. Then turn the camera and compare.",
    first: "fox", edit: "This step supplies the fox. Keep the same model for both pictures.",
    tips: {}, check: "Change Azimuth from 35 to 125 and run again. Look for the tail.",
  };
  const writerFile = "conditional-execution/noodle-graph.json";
  const brief = "This route joins the request and one point to cover. The other briefs stay idle.";
  const writer = "Read the style instructions. This writer receives the full request if its route opens.";
  const writerGuide = {
    title: "Choose a writer for one request",
    task: "Start with Request. A phone question, a story and a shopping list should take different routes.",
    first: "n1", edit: "Try the phone question first. For a different route, ask for a story about a lost mitten.",
    tips: {
      n2: "Yes leads to a technical answer. No sends the request to the next decision.",
      n3: "This step suggests one point. Every route can use it, but it runs only once.",
      n5: "Yes picks the playful writer. No picks the direct writer.",
      n10: brief, n11: brief, n12: brief, n4: writer, n6: writer, n7: writer,
      n8: "Only the selected reply passes through. A technical answer skips this step.",
    },
    check: "Read Answer. Only one writer should have run. Did the reply cover the point from Shared context?",
  };
  return [
    { slug: "greeting", file: "../guide/greeting.json", copy: greeting },
    { slug: "fox-view", file: "../guide/fox-view.json", copy: fox },
    { slug: "choose-a-writer", file: writerFile, copy: writerGuide },
  ].map(x => ({ ...x, graph: json(x.file) }));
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

#!/usr/bin/env node
// The one-statement-per-line view of a workflow that Describe changes shows the planner, and how a reply lands on it.
// The fixtures are 22 replies a stand-in model wrote for real requests, with the change each was meant to make.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyLinesDiff, isJson, toLines } from '../vendor/describe/graph-lines.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), read = (p) => readFileSync(join(root, p), 'utf8');
const html = read('index.html'), from = html.indexOf('  function strip(fields){'), to = html.indexOf('  // Canvas coords for the NEW nodes', from);
const toSimple = new Function('MEDIA_KEYS', html.slice(from, to) + '; return toSimple;')(new Set(['image', 'audio', 'video', 'mask', 'texture']));
const gallery = readdirSync(join(root, 'examples/gallery'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `examples/gallery/${d.name}/workflow.json`);
const real = Object.fromEntries(['noodle-graph.json', ...gallery].map((p) => { try { return [p, toSimple(JSON.parse(read(p)))]; } catch (e) { if (e.code !== 'ENOENT') throw e; return [p, null]; } }).filter(([, g]) => g));

let failed = 0, passed = 0;
const test = (name, run) => { try { run(); passed++; } catch (e) { failed++; console.error(`✗ ${name}\n  ${e.message}`); } };
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a < b ? -1 : 1));
// Every node, field and wire by name. A wire's key has an arrow, because a field can have the same name as an input.
const flat = (g) => Object.assign({}, ...g.nodes.map((n) => ({ [n.id]: n.type, ...Object.fromEntries(Object.entries(n.fields).map(([k, v]) => [`${n.id}.${k}`, v])) })), ...g.links.map((l) => ({ [`${l.to} <-`]: l.from })));
const G = () => ({
  nodes: [{ id: 'n1', type: 'text', fields: { text: 'say "hi"\nthen\tgo \\ on' } }, { id: 'n2', type: 'image', fields: { size: '1:1', variations: '1' } },
    { id: 'n3', type: 'image', fields: { size: '1:1', loras: [{ a: 1 }], modelOpts: { x: { y: true } }, on: false, k: 3 } }, { id: 'n4', type: 'ivideo', fields: { duration: '5' } }],
  links: [{ from: 'n1.text', to: 'n2.prompt' }, { from: 'n1.text', to: 'n3.prompt' }, { from: 'n3.image', to: 'n4.image' }],
});
const HEAD = '--- a/noodle-graph.txt\n+++ b/noodle-graph.txt\n@@ -1 +1 @@\n';
// What a diff changes in G, by name; null = gone.
const changes = (patch, g = G()) => { const a = flat(g), b = flat(applyLinesDiff(g, patch)); return sorted(Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => [k, b[k] ?? null]))); };
const lands = (name, rows, want) => test(name, () => assert.deepEqual(changes(HEAD + rows), sorted(want)));
const refused = (rows, why) => test(`refused: ${rows}`, () => assert.throws(() => applyLinesDiff(G(), HEAD + rows), (e) => why.test(e.message) || assert.fail(e.message)));

test('every workflow in the gallery, and odd names, read back as they were written', () => {
  const odd = { nodes: [{ id: 'my node.1', type: 'text', fields: { 'a.b c': 'x', ключ: '= <- ->', text: 'node n9 image' } }, { id: 'é"q', type: 'image', fields: {} }, { id: 'node', type: 'image', fields: { size: '1' } }],
    links: [{ from: 'my node.1.text', to: 'é"q.prompt' }, { from: 'my node.1.text', to: 'node.prompt' }] };
  assert(Object.keys(real).length > 20);
  for (const [name, g] of Object.entries({ ...real, G: G(), odd })) assert.deepEqual(flat(applyLinesDiff({ nodes: [], links: [] }, toLines(g).trim().replace(/^/gm, '+'))), flat(g), name);
});
test('the given graph is not changed', () => { const g = G(); applyLinesDiff(g, HEAD + '-node n4 ivideo\n+n2.size = "2:3"'); assert.deepEqual(g, G()); });
test('only the named node changes, whatever the line numbers and context say', () => assert.deepEqual(changes(HEAD.replace('-1 +1', '-999,9 +1,1') + ' n2.size = "1:1"\n-n3.size = "9:9"\n+n3.size = "2:3"'), { 'n3.size': '2:3' }));
lands('objects, arrays, numbers and booleans stay what they are', '-n3.loras = [{"a":1}]\n+n3.loras = [{"a":2},{"b":[1]}]\n+n3.on = true\n+n3.k = 4', { 'n3.loras': [{ a: 2 }, { b: [1] }], 'n3.on': true, 'n3.k': 4 });
lands('no quotes, a comma at the end, a number where text was', '+n2.size = 16:9\n+n3.size = "4:3",\n+n4.duration = 10\n+n2.variations = "2";', { 'n2.size': '16:9', 'n3.size': '4:3', 'n4.duration': '10', 'n2.variations': '2' });
lands('bare quotes inside text', '+n1.text = "a "b" c"', { 'n1.text': 'a "b" c' });
lands('real line breaks inside text', '-n1.text = "say\n-then"\n+n1.text = "a\n+\n+b"', { 'n1.text': 'a\n\nb' });
lands('the same hunk twice', '-n2.size = "1:1"\n+n2.size = "2:3"\n@@\n-n2.size = "1:1"\n+n2.size = "2:3"', { 'n2.size': '2:3' });
lands('a removed node takes its fields and wires along', '-node n3 image', { n3: null, 'n3.size': null, 'n3.loras': null, 'n3.modelOpts': null, 'n3.on': null, 'n3.k': null, 'n3.prompt <-': null, 'n4.image <-': null });
lands('a new type keeps the rest of the node', '-node n3 image\n+node n3 edit', { n3: 'edit' });
lands('a new node after its own lines, and the other arrow', '+n100.size = "1:1"\n+n1.text -> n100.prompt\n+node n100 image', { n100: 'image', 'n100.size': '1:1', 'n100.prompt <-': 'n1.text' });
lands('an input holds one wire, so a new one replaces it', '+n4.image <- n2.image', { 'n4.image <-': 'n2.image' });
lands('CRLF and "No newline" rows', '-n2.size = "1:1"\r\n+n2.size = "2:3"\r\n\\ No newline at end of file\r\n', { 'n2.size': '2:3' });
test('additions under a /dev/null header do not replace the workflow', () => assert.deepEqual(changes('--- /dev/null\n+++ b/noodle-graph.txt\n@@ -0,0 +1 @@\n+node n100 image'), { n100: 'image' }));

for (const [rows, why] of [
  ['+n9.size = "1"', /no node n9/], ['-node n9 image', /no node n9/], ['+n4.image <- n2.image\n+n9.prompt <- n1.text', /no node n9/], ['-n2.prompt <- n3.image', /no wire n2\.prompt <- n3\.image/],
  ['+node n3 image\n+n3.size = "x"', /n3 is already taken/], ['+n2.size = "1"\n+n2.size = "2"', /two different new values for n2\.size/], ['+n2.prompt <- n3.image\n+n2.prompt <- n1.text', /two different new values for n2\.prompt/],
  ['+n1.text = "cut off', /n1\.text is cut off/], ['+n1.text = "cut off\n+n2.size = "2:3"', /cut off/], ['+n3.loras = [{"a":1}', /cut off/], ['+n1.text =', /cut off/],
  ['+      "size": "1:1",', /cannot be read: "size": "1:1"/], [' n2.size = "1:1"', /no change/], ['-node n3 image\n+n3.size = "2:3"', /no node n3/],
]) refused(rows, why);
test('refused: the whole file deleted', () => assert.throws(() => applyLinesDiff(G(), '--- a/noodle-graph.txt\n+++ /dev/null\n@@\n-node n1 text'), /deletes the whole file/));
test('a reply in the old JSON shape is told apart from a line that is only wrong', () => {
  for (const p of ['-  "size": "1:1",\n+  "size": "2:3",', '+    },\n+    {']) assert(isJson(HEAD + p), p);
  for (const p of ['+n9.size = "1"', '+n1.text = "cut off', '+n3.loras = [{"a":1}']) assert(!isJson(HEAD + p), p);
});

/* ---- the replies ---- */
const id = (i) => 'n' + i, scenes = [0, 1, 2, 3];
const made = {
  'six images': { nodes: [{ id: 'n1', type: 'text', fields: { text: 'a red fox' } }, ...[2, 3, 4, 5, 6, 7].map((i) => ({ id: id(i), type: 'image', fields: { model: 'm/a', size: '1024x1024', variations: '1' } }))], links: [2, 3, 4, 5, 6, 7].map((i) => ({ from: 'n1.text', to: id(i) + '.prompt' })) },
  film: {   // four scenes alike: text → image → video, joined
    nodes: [...scenes.flatMap((s) => [{ id: id(3 * s + 1), type: 'text', fields: { text: `Scene ${s + 1}` } }, { id: id(3 * s + 2), type: 'image', fields: { size: '1536x1024' } }, { id: id(3 * s + 3), type: 'ivideo', fields: { prompt: 'slow push in', duration: '5', aspect: '16:9', resolution: '720p' } }]), { id: 'n13', type: 'combine', fields: { dedup: true } }],
    links: scenes.flatMap((s) => [{ from: id(3 * s + 1) + '.text', to: id(3 * s + 2) + '.prompt' }, { from: id(3 * s + 2) + '.image', to: id(3 * s + 3) + '.image' }, { from: id(3 * s + 3) + '.video', to: `n13.vid${s + 1}` }]),
  },
};
const replies = JSON.parse(read('scripts/fixtures/describe-lines-replies.json'));
for (const { ask, graph, want, diff } of replies) test(`“${ask}”`, () => {
  const g = made[graph] || real[graph], got = changes(diff.join('\n'), g);
  // A node that goes takes its fields and wires along; the fixture names the node alone.
  for (const k in got) if (k.includes('.') && want[k.slice(0, k.lastIndexOf('.'))] === null) { assert.equal(got[k], null); delete got[k]; }
  // A long text is shortened in the fixture. It has to land whole, as its line in the reply says.
  for (const [k, v] of Object.entries(want)) if (typeof v === 'string' && v.endsWith('…') && got[k]?.startsWith(v.slice(0, -1)) && diff.includes(`+${k} = ${JSON.stringify(got[k])}`)) got[k] = v;
  assert.deepEqual(got, sorted(want));
});

if (failed) { console.error(`✗ describe-lines: ${failed} failed`); process.exit(1); }
console.log(`✓ describe-lines: ${passed} checks, ${replies.length} replies land as intended`);

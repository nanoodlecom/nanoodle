#!/usr/bin/env node
// The one-statement-per-line view of a workflow that Describe changes shows the planner, and how a reply lands on it.
// The fixtures are 22 replies a stand-in model wrote for real requests, with the change each was meant to make.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyLinesDiff, isJson, toLines } from '../vendor/describe/graph-lines.mjs';
import { loadEngine } from './play-engine.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), read = (p) => readFileSync(join(root, p), 'utf8');
const html = read('index.html'), from = html.indexOf('  function strip(fields, type){'), to = html.indexOf('  // Canvas coords for the NEW nodes', from);
const toSimple = new Function('MEDIA_KEYS', 'NODE_TYPES', html.slice(from, to) + '; return toSimple;')(new Set(['image', 'audio', 'video', 'mask', 'texture']), loadEngine().NODE_TYPES);
const part = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert(i >= 0 && j > i, a); return html.slice(i, j); };
const TYPES = { text: { outputs: [{ name: 'text', type: 'text' }] }, image: { outputs: [{ name: 'image', type: 'image' }] }, vframes: { outputs: (n) => [{ name: 'frame' + n.fields.frames, type: 'image' }] }, mesh: { outputs: [{ name: 'model', type: 'model3d' }] }, split: { outputs: () => [{ name: 'scenes.0.prompt', type: 'text' }] }, endpoint: {}, model3d: {} };
const settingFaults = new Function('MEDIA_KEYS', 'NODE_TYPES', part('  function outPort(', '  // ---- validation') + part('  function settingFaults(', '  // ---- semantic diff') + 'return settingFaults;')(new Set(['image', 'audio', 'video', 'mask', 'texture']), TYPES);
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

// Split text calls its outputs what was typed in it.
const S = () => ({ nodes: [{ id: 'n1', type: 'split', fields: { names: 'title\nscenes.0.prompt\nbig title' } }, { id: 'n2', type: 'image', fields: { size: '1' } }, { id: 'n3', type: 'image', fields: {} }], links: [{ from: 'n1.scenes.0.prompt', to: 'n2.prompt' }, { from: 'n1.big title', to: 'n3.prompt' }] });
test('every workflow in the gallery, and odd names, read back as they were written', () => {
  const odd = { nodes: [{ id: 'my node.1', type: 'text', fields: { 'a.b c': 'x', ключ: '= <- ->', text: 'node n9 image' } }, { id: 'é"q', type: 'image', fields: {} }, { id: 'node', type: 'image', fields: { size: '1' } }],
    links: [{ from: 'my node.1.text', to: 'é"q.prompt' }, { from: 'my node.1.text', to: 'node.prompt' }] };
  assert(Object.keys(real).length > 20);
  for (const [name, g] of Object.entries({ ...real, G: G(), odd, split: S() })) assert.deepEqual(flat(applyLinesDiff({ nodes: [], links: [] }, toLines(g).trim().replace(/^/gm, '+'))), flat(g), name);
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
test('all wires of an input stay when the caller sorts them out', () => {
  const into = (rows) => applyLinesDiff(G(), HEAD + rows, true).links.filter((l) => l.to === 'n4.image').map((l) => l.from).join();
  assert.equal(into('+n4.image <- n2.image'), 'n3.image,n2.image');
  assert.equal(into('-n4.image <- n3.image\n+n4.image <- n2.image\n+n4.image <- n3.image'), 'n2.image,n3.image');
  assert.equal(into('+n4.image <- n3.image'), 'n3.image');
});
test('an output can have dots or spaces in its name', () => {
  assert(toLines(S()).includes('\nn2.prompt <- n1.scenes.0.prompt\n') && toLines(S()).includes('\nn3.prompt <- n1."big title"\n'), toLines(S()));
  const on = (rows) => changes(HEAD + rows, S());
  for (const row of ['n9.prompt <- n1.scenes.0.prompt', 'n1.scenes.0.prompt -> n9.prompt', 'n9.prompt = n1.scenes.0.prompt', 'n9.prompt <- n1."scenes.0.prompt"']) assert.deepEqual(on(`+node n9 image\n+${row}`), { n9: 'image', 'n9.prompt <-': 'n1.scenes.0.prompt' }, row);
  assert.deepEqual(on('-n2.prompt <- n1.scenes.0.prompt\n+n2.prompt <- n1.title'), { 'n2.prompt <-': 'n1.title' });
  assert.deepEqual(on('-node n1 split'), { n1: null, 'n1.names': null, 'n2.prompt <-': null, 'n3.prompt <-': null });
  assert.throws(() => on('+n2.modelOpts.seed = "1"'), /cannot be read/);
});
lands('CRLF and "No newline" rows', '-n2.size = "1:1"\r\n+n2.size = "2:3"\r\n\\ No newline at end of file\r\n', { 'n2.size': '2:3' });
test('additions under a /dev/null header do not replace the workflow', () => assert.deepEqual(changes('--- /dev/null\n+++ b/noodle-graph.txt\n@@ -0,0 +1 @@\n+node n100 image'), { n100: 'image' }));

lands('an old value cut short does not hide the rows after it', '-n1.text = "say…\n-node n4 ivideo\n-n2.variations = "1"\n+n1.text = "a"', { 'n1.text': 'a', n4: null, 'n4.duration': null, 'n4.image <-': null, 'n2.variations': null });
test('an old text with real line breaks is no statement, whatever it says', () => { const g = G(); g.nodes[0].fields.text = 'a\nn2.size = "1:1"\nb'; assert.deepEqual(changes(HEAD + '-n1.text = "a\n-n2.size = "1:1"\n-b"\n+n1.text = "c"', g), { 'n1.text': 'c' }); });
lands('an old value that is quoted wrongly, and is nobody’s', '-n1.text = "say hi…"\n+n1.text = "a"\n-n2.size = 1x1\n+n2.size = "2:3"', { 'n1.text': 'a', 'n2.size': '2:3' });
lands('a wire written with "="', '+n4.image = n2.image\n-n3.prompt = n1.text\n+node n100 text\n+n2.prompt = n100.text', { 'n4.image <-': 'n2.image', 'n3.prompt <-': null, n100: 'text', 'n2.prompt <-': 'n100.text' });
lands('a value with a dot is no wire', '+n3.k = 1.5\n+n2.model = recraft-v4.1\n+n3.model = "a/b.c"', { 'n3.k': 1.5, 'n2.model': 'recraft-v4.1', 'n3.model': 'a/b.c' });
lands('text that only quotes a statement', '+n1.text = "a\\", n2.size = \\"b"', { 'n1.text': 'a", n2.size = "b' });
lands('context that only repeats the file', ' n2.size = "1:1"\n-n2.size = "1:1"', { 'n2.size': null });
test('a long text with real line breaks takes no time', () => {
  const rows = Array.from({ length: 20000 }, (_, i) => `line ${i} "`), from = Date.now(), text = (r) => HEAD + '+n1.text = "' + r.join('\n+') + '"';
  assert.throws(() => applyLinesDiff(G(), text(['a "b', ...rows])), /n1\.text is cut off/); assert.equal(applyLinesDiff(G(), text(rows.map((r) => r.replaceAll('"', '\\"')))).nodes[0].fields.text, rows.join('\n')); assert(Date.now() - from < 2000);
});

for (const [rows, why] of [
  ['-n4.duration = "1:1"\n+n4.duration = "9"\n-n3.text = "x"', /n3 has no field text to remove/], ['-n3.variations = "1"\n+n3.variations = "2"', /from n3\.variations is not there but in n2\.variations/],
  ['-n3.k = 4\n+n3.k = 5\n-n2.k = 3', /from n2\.k is not there but in n3\.k/], ['-node n2 image\n-n2.on = false', /from n2\.on is not there but in n3\.on/], ['-node n2 text', /node n2 is of type image, not text/],
  ['-n3.prompt = n2.image', /no wire n3\.prompt <- n2\.image/], ['- n2.size: leave this as it is\n+ n1.text: make the fox blue', /cannot be read: n2\.size: leave/], ['+n2.size: "2:3"', /cannot be read/],
  ['+n1.text = "a blue fox", n2.size = "a fort"', /n1\.text is cut off, or is not JSON on one line with nothing after it/], ['+n1.text = "a"; node n100 image, n100.size = "1"', /n1\.text/], ['+n2.size = 2:3, n3.size = 2:3', /n2\.size/], ['+n2.size = "2:3" // was "1:1"', /n2\.size/], ['+n3.k = 4 # more', /n3\.k/],
  ['+n1.text = "a\n+n2.size = b\n+c"', /n1\.text is cut off/], ['-n2.size = "1:1"\n n2.size = "2:3"', /n2\.size is removed, and its new line has no "\+" in front: n2\.size = "2:3"/],
  ['-n4.image <- n3.image\n n4.image <- n2.image', /n4\.image is removed, and its new line has no "\+"/], ['-node n3 image\n node n3 edit\n n3.size = "1:1"', /n3 is removed, and its new line/],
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

test('a wire into an option of the model stays when something else changes, and can be moved', () => {
  const g = { nodes: [{ id: 'n1', type: 'text', fields: { text: 'high' } }, { id: 'n2', type: 'image', fields: { size: '1:1' } }], links: [{ from: 'n1.text', to: 'n2.modelOpts.quality' }] };
  assert.match(toLines(g), /\nn2\.modelOpts\.quality <- n1\.text\n/);
  assert.deepEqual(applyLinesDiff(g, HEAD + '-n2.size = "1:1"\n+n2.size = "2:3"').links, g.links);
  assert.deepEqual(applyLinesDiff(g, HEAD + '-n2.modelOpts.quality <- n1.text\n+n2.modelOpts.style <- n1.text').links, [{ from: 'n1.text', to: 'n2.modelOpts.style' }]);
  assert.throws(() => applyLinesDiff(g, HEAD + '+n2.modelOpts.quality = "low"'), /cannot be read/);
});

test('a plan never sets media, a port’s name as text, or a field that a wire overrides', () => {
  const g = { nodes: [{ id: 'n1', type: 'text', fields: { text: 'a' } }, { id: 'n2', type: 'image', fields: { prompt: 'old' } }, { id: 'n3', type: 'vframes', fields: { frames: 2 } }, { id: 'n4', type: 'endpoint', fields: {} }, { id: 'n5', type: 'mesh', fields: {} }, { id: 'n6', type: 'model3d', fields: {} }, { id: 'n7', type: 'split', fields: {} }],
    links: [{ from: 'n1.text', to: 'n2.prompt' }, { from: 'n1.text', to: 'n4.url' }, { from: 'n5.model', to: 'n6.model' }] };
  const faults = (rows) => settingFaults(g, applyLinesDiff(g, HEAD + rows)).join('; ');
  for (const [rows, why] of [['+n2.image = "x"', /n2\.image holds media/], ['+n1.mask = {"a":1}', /n1\.mask holds media/], ['+node n100 image\n+n100.video = "x"', /n100\.video holds media/], ['+n2.style = "n1.text"', /n2\.style is set to the text "n1\.text", which is the name of a port/], ['+n2.style = "n3.frame2"', /name of a port/], ['+n2.style = "n7.scenes.0.prompt"', /name of a port/],
    ['+n2.prompt = "new"', /n2\.prompt gets its value from the wire n1\.text → n2\.prompt, .* Change node n1 instead, or remove that wire/]]) assert.match(faults(rows), why, rows);
  for (const rows of ['+n2.style = "n1.speed"', '+n2.style = "n3.frame3"', '+n2.style = "see n1.text"', '+n2.prompt = "new"\n-n2.prompt <- n1.text', '-n2.prompt = "old"', '+n2.size = "1"', '+n4.url = "https://a.b"', '+n6.model = "a/b"', '+node n100 image\n+n100.prompt = "x"\n+n100.prompt <- n1.text']) assert.equal(faults(rows), '', rows);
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

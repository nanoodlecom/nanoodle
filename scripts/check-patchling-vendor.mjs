#!/usr/bin/env node
// The vendored Patchling copy is complete, ships nothing unused, and parses in the browsers Nanoodle supports.
// Upstream loads its prompts with a JSON import attribute. Older Safari and Firefox reject the whole module graph for it.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { probeSite } from './lib/probe-site.mjs';

const root = probeSite(), dir = join(root, 'vendor/patchling');
const reached = new Set(), queue = [join(dir, 'index.js')];
while (queue.length) {
  const file = queue.pop();
  if (reached.has(file)) continue;
  reached.add(file);
  const name = relative(dir, file), code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [line, from] of code.matchAll(/^\s*(?:import|export)\b[^;]*?\bfrom\s+['"]([^'"]+)['"][^;\n]*;/gm)) {
    assert(!/\b(?:with|assert)\s*\{/.test(line), `${name} uses an import attribute, which older browsers cannot parse`);
    assert(from.startsWith('.'), `${name} imports ${from}, which a browser cannot resolve`);
    assert(from.endsWith('.js'), `${name} imports ${from}, which is not a JavaScript module`);
    queue.push(resolve(dirname(file), from));
  }
}
const shipped = readdirSync(dir, { recursive: true }).filter(name => name.endsWith('.js')).map(name => join(dir, name));
assert.deepEqual(shipped.filter(file => !reached.has(file)).map(file => relative(dir, file)), [], 'modules that index.js no longer reaches');

let requests = 0;
globalThis.fetch = async () => { requests++; throw new Error('Unexpected network request'); };
const api = await import(pathToFileURL(join(dir, 'index.js')));
for (const name of ['buildEnvironment', 'generateDiff', 'smartapply', 'parseDiffPerFile', 'callLlmForApply', 'applyPartial']) assert.equal(typeof api[name], 'function', name);
const editor = readFileSync(join(root, 'index.html'), 'utf8');
assert.match(editor, /patchling:\s*\(\)\s*=>\s*import\(["']\.\/vendor\/patchling\/index\.js["']\)/, 'editor Game loader');
// Someone opening a shared app never edits it, so opening one must not depend on Patchling.
const play = readFileSync(join(root, 'play.html'), 'utf8');
assert(!/^\s*import\b[^(]*?from\s*["'][^"']*patchling/m.test(play), 'play.html loads Patchling only for an edit');
// Exercise the embedded SDK itself, without a host-provided Patchling loader.
// A local page can resolve its sibling vendor directory. An exported app has only the pack.
const engine = new Function('window', readFileSync(join(root, 'vendor/njs-engine.js'), 'utf8'));
const pack = new Function('window', readFileSync(join(root, 'vendor/patchling-app.js'), 'utf8'));
const header = '--- a/index.html\n+++ b/index.html\n';
// A reply repeats the same change in a second file section and in another
// fence. After the flag has moved, its original line still matches the tree.
const row = '  at: 9000,';
const code = ['<script>', 'const tree = {', row, '};', 'const flag = {', row, '};', '</script>'].join('\n');
const moved = code.replace('flag = {\n' + row, 'flag = {\n  at: 800,');
const hunk = header + '@@ -8,2 +8,2 @@\n-' + row + '\n+  at: 800,\n };';
const diff = ['```diff', hunk, hunk, '```', 'Again:', '```diff', hunk, '```'].join('\n');
for (const packed of [false, true]) {
  const host = packed ? {} : { location: pathToFileURL(join(root, 'play.html')) };
  engine(host);
  if (packed) pack(host);
  const node = { fields: { model: 'offline', prompt: 'Orbit' } };
  const chat = async () => ['```diff', '--- a/motion.json', '+++ b/motion.json', '@@ -2 +2 @@',
    '-  "path": "drift",', '+  "path": "orbit",', '```'].join('\n');
  const { text } = await host.NanoodleEngine.RUNNERS.motiondirector(node, {}, { chat });
  assert.equal(JSON.parse(text).path, 'orbit', packed ? 'packed Patchling' : 'vendored Patchling');

  const current = packed ? host.NoodlePatchling : api;
  assert.equal(typeof current.applyPartial, 'function');
  const older = { ...current, applyPartial: undefined };
  const editGame = async (source, prompt, reply, legacy = false) => {
    if (legacy && !packed) host.NoodlePatchling = older; // the site can have an old cached pack too
    let calls = 0;
    const result = await host.NanoodleEngine.RUNNERS.game({
      fields: { model: 'offline', prompt, rounds: 1 },
    }, { game: '<!doctype html>\n<canvas id="game"></canvas>\n' + source }, {
      // An older editor may supply a loader without applyPartial. The packed
      // app has no location or sibling modules it could fall back to.
      ...(legacy && { patchling: async () => older }),
      catalog: { chat: [{ id: 'offline', capabilities: { vision: false } }] },
      chat: async () => { calls++; return reply; },
      playGame: async () => ({ plays: [], colors: 12, idle: 1, moved: 1, ok: true }),
    });
    assert.equal(calls, 1, `no repair request for ${prompt}`);
    return Buffer.from(result.game.split(',')[1], 'base64').toString();
  };
  // Only the blank context beyond the page can be dropped. Keep the empty line inside the script.
  const source = '<script>\nlet speed = 1;\n\nlet lives = 3;\n</script>\n';
  const rows = ' <script>\n let speed = 1;\n+let gold = 0;\n \n let lives = 3;\n+let level = 1;\n </script>';
  const want = '<script>\nlet speed = 1;\nlet gold = 0;\n\nlet lives = 3;\nlet level = 1;\n</script>\n';
  for (const [head, extra] of [['@@ -1,6 +1,8 @@', 1], ['@@ -1,7 +1,9 @@', 2], ['@@', 1]]) {
    const reply = ['```diff', header + head, rows + '\n '.repeat(extra), '```'].join('\n');
    const page = await editGame(source, 'Add gold and a level.', reply);
    assert(page.endsWith(want), `${packed ? 'packed' : 'vendored'} Patchling preserves the page ending for ${head}`);
  }
  for (const legacy of [false, true]) {
    const page = await editGame(code, 'Move only the flag to 800.', diff, legacy);
    assert(page.includes(moved), 'the repeated edit left the tree alone');
  }
}

// Customize keeps the edits that fit if a repair fails. The preview and
// "Try the rest" must account for every applied, unchanged and refused hunk.
const fit = play.match(/^function fitEdits\(patchling, diff, files\)\{[\s\S]*?^\}/m);
assert(fit, 'the app builder exposes its edit planner');
const host = {};
engine(host);
const fitEdits = new Function('window', 'return ' + fit[0])(host);
const files = { 'index.html': 'one\ntwo\nthree\n', 'app.css': 'body {}\n' };
const sections = [header + '@@ -1 +1 @@\n-one\n+ONE', header + '@@ -2 +2 @@\n-two\n+two',
  header + '@@ -3 +3 @@\n-missing\n+THREE', '--- a/app.css\n+++ b/app.css\n@@ -1 +1 @@\n-body {}\n+body { color: red }'];
const edits = fitEdits(api, sections.join('\n'), files);
assert.deepEqual(edits.files, { 'index.html': 'ONE\ntwo\nthree\n', 'app.css': 'body { color: red }\n' });
assert.deepEqual([edits.fit, edits.same, edits.count], [2, 1, { 'index.html': 2, 'app.css': 1 }]);
assert.deepEqual(edits.missed, [{ path: 'index.html', code: 'no_match', reason: 'no_anchor', text: sections[2].slice(header.length) }]);
assert.equal(files['index.html'], 'one\ntwo\nthree\n');
assert.equal(requests, 0);
console.log(`✓ patchling vendor: ${reached.size} modules, all reached, no import attributes, loaded on demand`);

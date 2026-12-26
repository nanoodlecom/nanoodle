// The actual JS and Python commands run in awesome-noodles. Keep the
// accepted edit syntax testable here without a sibling checkout.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkEditMarkers, recipeCommands } from './lib/replay-recipes.mjs';

const file = 'graphs/demo.noodle-graph.json';
const text = (id, text) => ({ id, type: 'text', fields: { text } });
const graph = {
  nodes: [text('a', 'Count the shapes.'), text('b', 'Count the shapes.'),
    text('c', 'Record the colors.'), { id: 'photo', type: 'upload' }],
  links: [],
};
function read(first, also, flags, media = '', data = graph, path = file) {
  const commands = ['inspect ' + path, 'run ' + path + media + ' --out ./out'];
  const page = ['## Use the terminal', ...commands.flatMap(command =>
    ['npx nanoodle', 'nanoodle-py'].map(cli => '```sh\n' + cli + ' ' + command + '\n```')),
    flags && '`' + flags + '`', 'Save the second run with `--out ./second`.'].join('\n');
  return recipeCommands(page, path, data, first, also);
}

const one = '--input a.text=@input.txt';
const pair = one + ' --input b.text=@input.txt';
const edit = pair + ' --input c.text=@input3.txt';
const media = ' --input photo.image=@photo.jpg';
assert.deepEqual(read('a', undefined, one).replacements, ['a.text=@input.txt']);
assert.deepEqual(read('a', ['b'], pair).replacements, ['a.text=@input.txt', 'b.text=@input.txt']);
assert.deepEqual(read('a', ['c'], one + ' --input c.text=@input2.txt').replacements,
  ['a.text=@input.txt', 'c.text=@input2.txt']);
assert.deepEqual(read('a', ['b', 'c'], edit).replacements,
  ['a.text=@input.txt', 'b.text=@input.txt', 'c.text=@input3.txt']);
const withPhoto = read('photo', ['a', 'b'], pair, media);
assert.deepEqual(withPhoto.inputs, ['photo.jpg']);
assert.deepEqual(withPhoto.replacements, ['a.text=@input.txt', 'b.text=@input.txt']);
assert.deepEqual(read('photo', undefined, '', media).replacements, []);
for (const bad of [one, pair + ' --extra', pair.replace('b.text', 'c.text'),
  pair.replace('@input.txt', '@../input.txt'), pair.replace('b.text=@input.txt', 'b.text=@input2.txt')]) {
  assert.throws(() => read('a', ['b'], bad), /stale text override/);
}
assert.throws(() => read('a', ['c'], pair.replace('b.text', 'c.text')), /stale text override/);
assert.throws(() => read('a', ['a'], one), /Repeated edit input/);
assert.throws(() => read('a', ['fake'], one), /file or text input/);
assert.throws(() => read('a', ['b'], pair, '', { ...graph, links: [{ to: { node: 'b', port: 'text' } }] }), /Wired input/);
assert.throws(() => read('photo', ['a'], '', media), /stale text override/);
assert.throws(() => read('photo', [], '', media.replace('photo.image', 'a.image')), /Incorrect media input/);
assert.throws(() => read('photo', [], '', media + media.replace('photo.jpg', 'other.jpg')), /Repeated media input/);
const local = media.replace('photo.jpg', 'evidence/demo/drawing.png');
assert.deepEqual(read('photo', [], '', local).inputs, ['evidence/demo/drawing.png']);
for (const bad of ['drawing.png', '../drawing.png', 'evidence/demo/drawing.mp4', 'evidence/demo/../drawing.png',
  'evidence/other/drawing.png', '/evidence/demo/drawing.png', 'evidence/demo/drawing.png?raw=1']) {
  assert.throws(() => read('photo', [], '', media.replace('photo.jpg', bad)));
}
const voice = {
  nodes: [{ id: 'raw', type: 'aupload' }, { id: 'clean', type: 'cleanvoice' }],
  links: [{ from: { node: 'raw', port: 'audio' }, to: { node: 'clean', port: 'audio' } }],
};
const hosted = 'raw.audio=https://raw.githubusercontent.com/nanoodlecom/awesome-noodles/' +
  'a'.repeat(40) + '/evidence/clean-voice-rescue/ferry-noisy.wav';
const sample = ' --input ' + hosted;
const voiceRecipe = (flags, graph = voice) =>
  read('raw', [], '', flags, graph, 'graphs/clean-voice-rescue.noodle-graph.json');
assert.deepEqual(voiceRecipe(sample).hosted, [hosted]);
assert.throws(() => read('raw', [], '', sample, voice), /different recipe/);
for (const bad of [sample.replace('https:', 'http:'), sample.replace('githubusercontent', 'example'),
  sample.replace('a'.repeat(40), 'main'), sample.replace('ferry-noisy', '../outside'), sample + '?x=1']) {
  assert.throws(() => voiceRecipe(bad), /local sample/);
}
assert.throws(() => voiceRecipe(sample + sample), /Repeated media/);
assert.throws(() => voiceRecipe(sample, { ...voice, links: [] }), /hosted voice/);

// Join a private note to a public prompt, then append a model's answer.
const dir = mkdtempSync(join(tmpdir(), 'recipe-inputs-'));
try {
  const wire = (node, target, port) => ({ from: { node, port: 'text' }, to: { node: target, port } });
  const nodes = [...graph.nodes, { id: 'writer', type: 'llm' }, { id: 'reader', type: 'llm' },
    { id: 'draft', type: 'join' }, { id: 'log', type: 'join' }];
  const links = [wire('a', 'writer', 'prompt'), wire('a', 'draft', 'a'), wire('c', 'draft', 'b'),
    wire('draft', 'log', 'a'), wire('writer', 'log', 'b')];
  const workflow = { outputs: [{ nodeId: 'log', ports: [{ type: 'text' }] }] };
  const check = (ids, received, edges = links, selected = ['writer', 'log']) =>
    checkEditMarkers('CLI', { graph: { nodes, links: edges }, selected }, workflow,
      new Map([['input.txt', { ids, text: 'marker', received }]]), dir);
  const save = (folder, node, text) => writeFileSync(join(dir, folder, 'step-' + node + '.txt'), text);
  for (const folder of ['out', 'second']) {
    mkdirSync(join(dir, folder));
    save(folder, 'writer', 'reply');
    save(folder, 'log', 'prompt and note and reply');
  }
  save('second', 'writer', 'marker');
  assert.throws(() => check(['c'], 0), /lost input.txt in step-log.txt/);
  save('second', 'writer', 'reply');
  save('second', 'log', 'prompt and marker and reply');
  check(['c'], 0);
  assert.throws(() => check(['c'], 1), /sent local input/);
  assert.throws(() => check(['c'], 0, links, ['writer']), /Missing saved text result/);
  assert.throws(() => check(['b'], 0), /Unused edit input/);
  assert.throws(() => check(['a', 'b'], 2), /Unused edit input/);
  assert.throws(() => check(['a'], 0), /expected at least 1/);
  assert.throws(() => check(['c'], 0, [...links, wire('draft', 'writer', 'system')]), /expected at least 1/);
  const shared = [...links, wire('b', 'reader', 'prompt')];
  assert.throws(() => check(['a', 'b'], 1, shared), /expected at least 2/);
  check(['a', 'b'], 2, shared);
  const joined = [wire('b', 'draft', 'a'), ...links.slice(2)];
  assert.throws(() => check(['b', 'c'], 0, joined), /lost input.txt/);
  save('second', 'log', 'marker and marker and reply');
  check(['b', 'c'], 0, joined);
  save('out', 'writer', 'marker');
  assert.throws(() => check(['c'], 0), /already in original/);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log('✓ Recipe commands keep related prompts together and retain uploaded files.');

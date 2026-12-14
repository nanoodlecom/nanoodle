// Exercise the commands readers copy from Awesome Noodles. Use the local
// entry points for npx nanoodle and nanoodle-py, without installing packages
// or running a shell. The only accepted files and flags are listed below.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { root } from './workflow-catalog.mjs';
import { withReplayServer } from './replay-runners.mjs';

const run = promisify(execFile);
const source = resolve(process.env.NANOODLE_RECIPES || resolve(root, '../../awesome-noodles'));
const python = resolve(process.env.NANOODLE_PY || resolve(root, '../../nanoodle-py'));
const read = file => readFileSync(resolve(source, file), 'utf8');

export function recipeCommands(page, file, graph, first, also = []) {
  const terminal = page.split('## Use the terminal')[1];
  assert(terminal, 'Missing terminal instructions');
  const blocks = Array.from(terminal.matchAll(/\x60\x60\x60sh\n([^\x60]+)\n\x60\x60\x60/g),
    m => m[1].replaceAll('\\\n', ' ').trim().split(/\s+/));
  assert.equal(blocks.length, 4, 'Expected one inspect and one run command per language');
  const [jsCheck, pyCheck, jsRun, pyRun] = blocks;
  assert.deepEqual(jsCheck, ['npx', 'nanoodle', 'inspect', file]);
  assert.deepEqual(pyCheck, ['nanoodle-py', 'inspect', file]);
  assert.deepEqual(jsRun.slice(0, 4), ['npx', 'nanoodle', 'run', file]);
  assert.deepEqual(pyRun, ['nanoodle-py', ...jsRun.slice(2)]);
  assert.deepEqual(jsRun.slice(-2), ['--out', './out']);

  assert.equal(jsRun.length % 2, 0, 'Expected a value after each flag');
  const selected = [], inputs = [], uploads = new Set();
  for (let i = 4; i < jsRun.length - 2; i += 2) {
    const [flag, value] = jsRun.slice(i, i + 2);
    if (flag === '--input') {
      const input = value.match(/^[\w-]+\.(image|audio|video)=@([\w-]+\.(jpg|mp3|mp4))$/);
      assert(input, 'Expected a local sample filename for ' + flag);
      const [, kind, name, ext] = input;
      assert.equal(ext, { image: 'jpg', audio: 'mp3', video: 'mp4' }[kind]);
      assert(!inputs.includes(name), 'Repeated sample ' + name);
      const id = value.split('.')[0];
      const type = { image: 'upload', audio: 'aupload', video: 'vupload' }[kind];
      assert.equal(graph.nodes.find(n => n.id === id)?.type, type, 'Incorrect media input ' + id);
      assert(!uploads.has(id), 'Repeated media input ' + id);
      uploads.add(id);
      inputs.push(name);
    } else if (flag === '--save-step') {
      assert.match(value, /^[\w-]+$/);
      assert(!selected.includes(value), 'Repeated --save-step ' + value);
      selected.push(value);
    } else {
      assert.deepEqual([flag, value], ['--video-models', 'video-models.json']);
    }
  }
  // Existing recipes start with either a single prompt or a file. An
  // expanded edit can include more files and several related prompts.
  assert(Array.isArray(also), 'Invalid list of additional inputs');
  const ids = [first, ...also];
  assert.equal(new Set(ids).size, ids.length, 'Repeated edit input');
  const prompts = [];
  const expected = [];
  for (const id of ids) {
    assert.match(id, /^[\w-]+$/, 'Invalid input ID');
    if (uploads.has(id)) continue;
    const node = graph.nodes.find(n => n.id === id);
    assert.equal(node?.type, 'text', 'Expected a file or text input ' + id);
    assert(!graph.links.some(l => l.to.node === id && l.to.port === 'text'), 'Wired input ' + id);
    const text = node.fields.text;
    assert(text?.trim(), 'Missing example text for ' + id);
    // Reuse the first file when comparing two readings of the same prompt.
    const suffix = !prompts.length || prompts[0] === text ? '' : prompts.length + 1;
    expected.push(id + '.text=@input' + suffix + '.txt');
    prompts.push(text);
  }
  const printed = Array.from(terminal.matchAll(/`--input ([^`\n]+)`/g), m => m[1]);
  assert.deepEqual(printed, expected.length ? [expected.join(' --input ')] : [],
    'Missing or stale text override');
  const replacements = printed.length ? printed[0].split(' --input ') : [];
  if (replacements.length) {
    assert(terminal.includes('`--out ./second`'), 'Missing instructions to keep the original files');
  }
  return { inspect: jsCheck.slice(2), args: jsRun.slice(2), inputs, selected, replacements };
}

function checkFiles(dir, target, out, recipe, workflow) {
  const folder = resolve(dir, target);
  const files = readdirSync(folder).sort();
  assert(files.length, 'Nothing saved in ./' + target);
  for (const file of files) {
    const info = statSync(resolve(folder, file));
    assert(info.isFile() && info.size > 0 && !file.endsWith('.bin'), 'Invalid file ' + file);
    assert(out.includes(target + '/' + file), 'Runner did not print the path to ' + file);
  }
  for (const id of recipe.selected) {
    assert(files.some(file => file.startsWith('step-' + id + '.')), 'Missing selected step ' + id);
  }

  // Local edits have a playable target on the practice page. Model recipes
  // list earlier drafts, terminal text and file prefixes in a result table.
  if (!recipe.practice) {
    const table = recipe.page.split('### Find your results')[1];
    assert(table, 'Missing results table');
    const rows = table.split('\n').filter(line => /^\| \d+\./.test(line));
    const names = rows.map(row => row.match(/· \x60([^\x60]+)\x60 \|$/)?.[1]).filter(Boolean);
    for (const prefix of names) {
      assert(files.some(name => name === prefix || name.startsWith(prefix + '.')), 'Missing file ' + prefix);
    }
    for (const file of files) {
      assert(names.some(prefix => file === prefix || file.startsWith(prefix + '.') || file.startsWith(prefix + '_frame')),
        'No table entry for ' + file);
    }
    for (const { key, ports } of workflow.outputs) {
      if (ports[0].type === 'text') {
        assert(rows.some(row => row.endsWith('. ' + key.replaceAll('|', '\\|') + ' | Read in the terminal |')),
          'Missing terminal result ' + key);
      }
    }
  }
  return files;
}

// The recipe must save the exact recording it asks a model to review.
export function checkRecordings(graph, calls, folder) {
  const listeners = [], expected = [];
  const nodes = new Map(graph.nodes.map(n => [n.id, n]));
  const fingerprint = (model, data) => model + ' ' + createHash('sha256').update(data).digest('hex');
  for (const { from, to } of graph.links) {
    const target = nodes.get(to.node);
    if (to.port !== 'audio' || target.type !== 'llm') continue;
    const model = target.fields.model;
    listeners.push(model);
    if (!['extractaudio', 'trim'].includes(nodes.get(from.node).type)) continue;
    assert.match(from.node, /^[\w-]+$/);
    const saved = readFileSync(resolve(folder, 'step-' + from.node + '.wav'));
    assert(saved.length > 44 && saved.toString('ascii', 0, 4) === 'RIFF' &&
      saved.toString('ascii', 8, 12) === 'WAVE', 'Invalid recording for ' + from.node);
    expected.push(fingerprint(model, saved));
  }
  assert.deepEqual(calls.heard.sort(), listeners.sort(), 'A chat step lost its audio input');
  const actual = calls.wav.map(({ model, data }) => fingerprint(model, Buffer.from(data, 'base64')));
  assert.deepEqual(actual.sort(), expected.sort(), 'A listener received a different WAV than the saved recording');
}

async function check(runner, recipe, workflow, options) {
  const { js, provider, catalog } = options;
  const { slug, file, graph, inspect, args, inputs, practice } = recipe;
  return withReplayServer(async ({ dir, origin, respond }) => {
    mkdirSync(resolve(dir, 'graphs'));
    writeFileSync(resolve(dir, file), JSON.stringify(graph));
    writeFileSync(resolve(dir, 'video-models.json'), JSON.stringify({ data: catalog.video }));
    for (const name of inputs) {
      const sample = practice ? 'practice/' + name : name.endsWith('.jpg') ? '../guide/lighthouse-0.jpg' : 'practice/video.mp4';
      copyFileSync(resolve(root, sample), resolve(dir, name));
    }

    const calls = { models: [], heard: [], wav: [] };
    const reply = provider('library/' + slug, calls, null, origin);
    const markers = new Map();
    for (const flag of recipe.replacements) {
      const file = flag.split('@')[1];
      assert.match(file, /^input\d*\.txt$/);
      const record = markers.get(file) || { text: 'A brass teapot for ' + slug + ' from ' + file, received: 0, expected: 0 };
      record.expected++;
      markers.set(file, record);
    }
    respond((url, options) => {
      const { body } = options;
      const values = body instanceof FormData ? [...body.values()] : [body];
      for (const record of markers.values()) {
        if (values.some(v => typeof v === 'string' && v.includes(record.text))) record.received++;
      }
      return reply(url, options);
    });
    const env = { PATH: process.env.PATH, HOME: dir, PYTHONPATH: resolve(python, 'src'),
      NANOGPT_BASE_URL: origin, PYTHONDONTWRITEBYTECODE: '1' };
    const py = runner === 'Python';
    const [executable, ...prefix] = py ? [process.env.PYTHON || 'python3', '-m', 'nanoodle']
      : [process.execPath, resolve(js, 'bin/nanoodle.mjs')];
    const execute = async flags => {
      try {
        const { stdout } = await run(executable, [...prefix, ...flags], {
          cwd: dir, env, encoding: 'utf8', timeout: 180000, maxBuffer: 32 * 1024 * 1024,
        });
        return stdout;
      } catch (error) {
        throw new Error(runner + ' ' + flags[0] + ': ' + (error.stderr || error.message).slice(-1200));
      }
    };
    const description = await execute(inspect);
    assert.equal(calls.models.length, 0, 'Inspection made a model request');
    for (const { nodeId, field } of workflow.inputs) {
      assert(description.includes(nodeId + '.' + field), runner + ' missing input ' + nodeId + '.' + field);
    }
    for (const { key } of workflow.outputs) assert(description.includes(key), runner + ' missing output ' + key);
    if (!practice) env.NANOGPT_API_KEY = 'test-only';
    const generate = async (flags, target) => {
      calls.models.length = calls.heard.length = calls.wav.length = 0;
      const out = await execute(py ? [...flags, '--base-url', origin] : flags);
      assert.deepEqual(calls.models.sort(), recipe.models, runner + ' model requests changed');
      if (py) {
        for (const { key } of workflow.outputs) assert(out.includes(key + ':'), 'Missing result ' + key);
      } else {
        const report = JSON.parse(out);
        assert.deepEqual(report.errors, []);
        assert.deepEqual(Object.keys(report.stepFiles || {}), recipe.selected);
        for (const { id, type } of graph.nodes) {
          if (type !== 'comment') assert.equal(report.nodes[id].status, 'done', id);
        }
        for (const { key } of workflow.outputs) assert(report.outputs[key] != null, 'Missing result ' + key);
      }
      checkRecordings(graph, calls, resolve(dir, target));
      return checkFiles(dir, target, out, recipe, workflow);
    };
    const files = await generate(args, 'out');
    if (markers.size) {
      for (const [file, record] of markers) {
        assert.equal(record.received, 0, 'The replacement must be distinct from the example');
        writeFileSync(resolve(dir, file), record.text);
      }
      const originals = () => readdirSync(resolve(dir, 'out')).sort().map(name => [
        name, statSync(resolve(dir, 'out', name), { bigint: true }).mtimeNs,
      ]);
      const before = originals();
      const flags = recipe.replacements.flatMap(value => ['--input', value]);
      const again = [...args.slice(0, -2), ...flags, '--out', './second'];
      assert.deepEqual(await generate(again, 'second'), files, 'Edited run saved different filenames');
      for (const [file, record] of markers) {
        assert(record.received >= record.expected, runner + ' sent ' + file + ' in only ' + record.received +
          ' requests, expected at least ' + record.expected);
      }
      assert.deepEqual(originals(), before, runner + ' changed the original files');
    }
    return files;
  });
}

export async function replayRecipes(options) {
  const { Workflow, slug: target, expectedModels } = options;
  const entries = Object.values(JSON.parse(read('catalog.json'))).flatMap(group => Object.entries(group));
  const cases = target ? entries.filter(([slug]) => slug === target) : entries;
  assert(cases.length, 'No matching recipes in ' + source);
  let count = 0, edits = 0, multi = 0, files = 0, requests = 0;
  for (const [slug, { practice, first, also }] of cases) {
    assert.match(slug, /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    try {
      const file = 'graphs/' + slug + '.noodle-graph.json';
      const graph = JSON.parse(read(file));
      assert(!JSON.stringify(graph).includes('://') && !graph.nodes.some(n => n.type === 'endpoint'),
        'Add an offline fixture for this external resource before replaying the recipe');
      const page = read('recipes/' + slug + '.md');
      const models = expectedModels(graph).sort();
      const recipe = { slug, page, file, graph, practice, models, ...recipeCommands(page, file, graph, first, also) };
      const workflow = Workflow.fromJSON(graph, { quiet: true });
      const js = await check('JavaScript', recipe, workflow, options);
      const py = await check('Python', recipe, workflow, options);
      assert.deepEqual(py, js, 'The CLIs saved different files');
      const runs = recipe.replacements.length ? 4 : 2;
      if (recipe.replacements.length) edits += 2;
      if (recipe.replacements.length && recipe.replacements.length + recipe.inputs.length > 1) multi += 2;
      files += runs * js.length;
      requests += runs * models.length;
      if (++count % 25 === 0) console.log('Checked', count, 'of', cases.length, 'recipes');
    } catch (error) {
      throw new Error(slug + ': ' + error.message.slice(0, 2000));
    }
  }
  console.log(`Checked ${count * 2} inspect and run pairs, ${edits} edits (${multi} with multiple inputs), ${files} files and ${requests} simulated model requests.`);
}

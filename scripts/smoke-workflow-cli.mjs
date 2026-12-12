#!/usr/bin/env node
// Test the actual published files in the executors. This is a development
// check, with the same sibling checkouts used to build llms-full.txt.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { edits } from './lib/practice.mjs';
import { greetingTutorial, snippets, foxTutorial } from './lib/workflow-tutorial.mjs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root, read, json, otherWorkflows, samples, cards } from './lib/workflow-catalog.mjs';

const site = resolve(root, '..');
const js = resolve(process.env.NANOODLE_JS || resolve(site, '../nanoodle-js'));
const py = resolve(process.env.NANOODLE_PY || resolve(site, '../nanoodle-py'));
const rust = process.env.NANOODLE_RS && resolve(process.env.NANOODLE_RS);
const pyBin = process.env.PYTHON || 'python3';
const env = { ...process.env, NANOGPT_API_KEY: '', PYTHONPATH: resolve(py, 'src') };
const run = (command, args, input) => execFileSync(command, args, {
  input, cwd: site, env, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8',
});
assert(existsSync(resolve(py, 'src/nanoodle/workflow.py')), 'Set NANOODLE_PY to a nanoodle-py checkout');
const { Workflow } = await import(pathToFileURL(resolve(js, 'src/index.mjs')));

const { greeting, link, cli } = greetingTutorial();
const fixtures = [
  { slug: 'greeting', graph: greeting },
  { slug: 'fox-view', graph: foxTutorial().graph },
  { slug: 'starter', graph: json('../noodle-graph.json') },
  ...Object.keys(cards).map(slug => {
    const s = samples.find(c => c.slug === slug);
    return { slug, graph: json(s ? 'gallery/' + s.workflow : 'teaching/' + slug + '.json') };
  }),
  ...otherWorkflows.map(({ kind, slug, graph }) => ({ slug: kind + '/' + slug, graph })),
];
const interfaces = {};
for (const { slug, graph } of fixtures) {
  const wf = Workflow.fromJSON(graph, { apiKey: '', quiet: true });
  assert.deepEqual(wf.warnings, [], slug);
  assert.equal(wf.graph.nodes.length, graph.nodes.length, slug);
  assert.equal(wf.graph.links.length, graph.links.length, slug);
  interfaces[slug] = {
    inputs: wf.inputs.map(({ key, nodeId, field }) => [key, nodeId, field]),
    outputs: wf.outputs.map(({ key, nodeId }) => [key, nodeId]),
  };
}
assert.equal(Object.keys(interfaces).length, fixtures.length);
const pyInterfaces = JSON.parse(run(pyBin, ['-c', `
import json, sys
from nanoodle import Workflow

checks = {}
for case in json.load(sys.stdin):
    slug, graph = case['slug'], case['graph']
    wf = Workflow.from_dict(graph, api_key='')
    if wf.warnings:
        raise ValueError((slug, wf.warnings))
    checks[slug] = {
        'inputs': [[i.key, i.node_id, i.field] for i in wf.inputs],
        'outputs': [[o.key, o.node_id] for o in wf.outputs],
    }
print(json.dumps(checks))
`], JSON.stringify(fixtures)));
for (const [slug, spec] of Object.entries(interfaces)) assert.deepEqual(pyInterfaces[slug], spec, slug);

// The same offline scene, including its license, must ship in both executors.
const scenes = [resolve(js, 'src/render3d-assets'), resolve(py, 'src/nanoodle/render3d_assets')];
const assets = dir => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(f => f.isFile()).map(f => resolve(f.parentPath, f.name).slice(dir.length + 1)).sort();
assert.deepEqual(assets(scenes[0]), assets(scenes[1]));
for (const file of assets(scenes[0])) {
  assert.ok(readFileSync(resolve(scenes[0], file)).equals(readFileSync(resolve(scenes[1], file))), file);
}

// Copy the two introductory scripts verbatim. Use an isolated project with
// no user settings, no keys, and no dependency on globally installed versions.
const project = mkdtempSync(resolve(tmpdir(), 'nanoodle-tutorial-'));
try {
  if (rust) {
    // Rust reports the node inventory and warnings on load. It has no
    // equivalent of the JS/Python named input and output inspection API.
    const file = resolve(project, 'workflow.json');
    const invoke = mode => JSON.parse(execFileSync(rust, [mode, file], {
      cwd: project, encoding: 'utf8', timeout: 30000, env: { PATH: env.PATH, HOME: project },
    }));
    for (const { slug, graph } of fixtures) {
      writeFileSync(file, JSON.stringify(graph));
      const { loadOnly, loadWarnings } = invoke('load');
      assert.deepEqual(loadWarnings, [], slug);
      assert.deepEqual(loadOnly.types, graph.nodes.map(n => n.type).sort(), slug);
    }
    for (const word of ['world!', 'reader!']) {
      const graph = structuredClone(greeting);
      graph.nodes.find(n => n.id === 'n2').fields.text = word;
      writeFileSync(file, JSON.stringify(graph));
      const result = invoke('run');
      assert.equal(result.outputs.Greeting, 'Hello, ' + word);
      assert.deepEqual(result.errors, []);
      assert.equal(result.cost, 0);
    }
    console.log(`Rust loaded ${fixtures.length} workflows and ran both greetings at zero model cost.`);
  }
  const [node, python] = snippets(cli);
  mkdirSync(resolve(project, 'node_modules'));
  symlinkSync(js, resolve(project, 'node_modules/nanoodle'), 'junction');
  writeFileSync(resolve(project, 'greeting.json'), read('../guide/greeting.json'));
  for (const [command, file, body] of [[process.execPath, 'run.mjs', node], [pyBin, 'run.py', python]]) {
    writeFileSync(resolve(project, file), body);
    const output = execFileSync(command, [file], { cwd: project, encoding: 'utf8', timeout: 30000,
      env: { PATH: env.PATH, HOME: project, PYTHONPATH: env.PYTHONPATH, PYTHONDONTWRITEBYTECODE: '1' } });
    assert.equal(output.trim(), 'Hello, world!', file);
  }
} finally {
  rmSync(project, { recursive: true, force: true });
}
for (const [command, args] of [[process.execPath, [resolve(js, 'bin/nanoodle.mjs')]], [pyBin, ['-m', 'nanoodle']]]) {
  // run-headless.html directs readers to different help screens for these two CLIs.
  const python = command === pyBin;
  const help = python ? ['inspect', '--help'] : ['--help'];
  const example = (python ? 'python -m nanoodle ' : 'npx nanoodle ') + help.join(' ');
  assert.ok(read('../guide/run-headless.html').includes('<code>' + example + '</code>'), example);
  assert.match(run(command, [...args, ...help]), /--video-models\b/, example);
  for (const graph of ['guide/fox-view.json', foxTutorial().link]) {
    const info = run(command, [...args, 'inspect', graph]);
    for (const key of ['fox.model', 'view.azimuth', 'View', 'render3d']) assert.ok(info.includes(key), key);
  }
  for (const graph of ['guide/greeting.json', link]) {
    const report = run(command, [...args, 'inspect', graph]);
    assert.match(report, /Greeting/);
    for (const { args: override, expected } of [
      { args: [], expected: 'Hello, world!' },
      { args: ['--input', 'n2.text=reader!'], expected: 'Hello, reader!' },
    ]) {
      const result = JSON.parse(run(command, [...args, 'run', graph, ...override, '--json']));
      assert.deepEqual(result.outputs, { Greeting: expected });
      assert.equal(result.costUsd, 0);
      assert.deepEqual(result.errors, []);
    }
  }
}
console.log(`${fixtures.length} workflow interfaces match. JavaScript and Python ran the greeting file and share link with and without an override.`);


// Replay the public edits against the same local video and sound files as
// the editor. Exercise the real CLIs and probe the files they actually saved.
// A second edit exercises each input with different material. In particular,
// reversing the cameras must change which frame shape the output inherits.
const sample = Object.fromEntries(edits.map(e => [e.slug, e.paths]));
const train = sample['join-two-shots'];
const seasons = sample['score-three-scenes'];
const longTake = sample['inspect-four-frames'].take;
const alt = {
  'join-two-shots': {
    paths: { take:train['cam-c'], 'cam-c':train.take },
    dimensions:[864, 480],
  },
  'score-three-scenes': {
    paths: { ...seasons, take:train['cam-c'], winter:seasons.take, autumn:train.take },
    frames:364, expected:364/24, dimensions:[864,480],
  },
  'loop-a-soundtrack': {
    paths: { ...sample['loop-a-soundtrack'], loop:longTake },
    frames:241, expected:241/24, dimensions:[640,360],
  },
  'inspect-four-frames': { paths: { take:sample['save-a-sound-bite'].source } },
  'save-a-sound-bite': { paths: { source:longTake } },
};
const shapes = {
  'join-two-shots':[848,480], 'score-three-scenes':[1280,720], 'loop-a-soundtrack':[480,480],
};
const cases = edits.flatMap(e => [
  { ...e, dimensions:shapes[e.slug], version:'sample' },
  { ...e, ...alt[e.slug], version:'changed' },
]);
// The Rust runner takes media in the graph and returns a data URL for
// each primary output. Put that file through the same checks as --out.
function rustEdit({graph, paths, kind, sink}, dir) {
  const input = structuredClone(graph);
  for (const [id, path] of Object.entries(paths)) {
    const [field, mime] = path.endsWith('.mp3') ? ['audio', 'audio/mpeg'] : ['video', 'video/mp4'];
    const node = input.nodes.find(n => n.id === id);
    node.fields[field] = 'data:' + mime + ';base64,' + readFileSync(resolve(site, path), 'base64');
  }
  const file = resolve(work, 'edit.json');
  writeFileSync(file, JSON.stringify(input));
  const result = JSON.parse(execFileSync(rust, ['run', file], {
    cwd:work, encoding:'utf8', timeout:180000, maxBuffer:128 * 1024 * 1024,
    env:{PATH:env.PATH, HOME:work},
  }));
  assert.deepEqual(result.loadWarnings, []);
  assert.deepEqual(result.errors, []);
  assert.equal(result.cost, 0);
  const [ext, mime] = { images:['jpg','image/jpeg'], video:['mp4','video/mp4'], audio:['wav','audio/wav'] }[kind];
  const [header, data] = result.outputs[sink].split(',');
  assert.equal(header, 'data:' + mime + ';base64');
  const primary = resolve(dir, 'result.' + ext);
  mkdirSync(dir, { recursive:true });
  writeFileSync(primary, Buffer.from(data, 'base64'));
  return { primary };
}

function runEdit(edit, lang, dir) {
  if (lang === 'rs') return rustEdit(edit, dir);
  const {file, paths} = edit;
  const [cmd, ...args] = lang === 'js'
    ? [process.execPath, resolve(js, 'bin/nanoodle.mjs')]
    : [pyBin, '-m', 'nanoodle'];
  args.push('run', 'examples/' + file, '--json');
  for (const [id, path] of Object.entries(paths)) {
    args.push('--input', id + (path.endsWith('.mp3') ? '.audio' : '.video') + '=@' + path);
  }
  const result = JSON.parse(execFileSync(cmd, [...args, '--out', dir], {
    cwd: site, encoding: 'utf8', timeout: 150000,
    env: { PATH:env.PATH, HOME:work, PYTHONPATH:env.PYTHONPATH, PYTHONDONTWRITEBYTECODE:'1' },
  }));
  assert.deepEqual(result.errors, []);
  assert.equal(result.costUsd, 0);
  const [key] = Object.keys(result.outputs);
  const primary = lang === 'js' ? result.outputs[key] : result.outputs[key].file;
  return { primary, list:result.frameFiles?.[key] };
}

const runners = rust ? ['js', 'py', 'rs'] : ['js', 'py'];
const work = mkdtempSync(resolve(tmpdir(), 'nanoodle-practice-'));
try {
  const originals = new Map();
  for (const edit of cases) {
    const {slug, kind, expected, frames, dimensions, version} = edit;
    for (const lang of runners) {
      const dir = resolve(work, slug, lang, version);
      const { primary, list } = runEdit(edit, lang, dir);
      const files = readdirSync(dir).map(name => resolve(dir, name));
      const id = slug + '/' + lang;
      if (version === 'sample') originals.set(id, primary);
      else assert(!readFileSync(primary).equals(readFileSync(originals.get(id))), id + ' ignored a changed input');
      if (kind === 'images') {
        // Rust exposes the remaining ports on RunResult.nodes. Its crate
        // tests verify all four frames in the lighthouse example.
        if (lang === 'rs') {
          assert.deepEqual(files, [primary]);
          run('ffmpeg', ['-v','error','-xerror','-i',primary,'-f','null','-']);
          continue;
        }
        assert.equal(list.length, expected);
        assert.equal(list[0], primary);
        assert.deepEqual([...list].sort(), files.sort());
        assert.equal(new Set(files.map(f => readFileSync(f, 'base64'))).size, expected);
      } else {
        assert.deepEqual(files, [primary]);
        const { streams } = JSON.parse(run('ffprobe', ['-v','error','-of','json',
          '-show_entries','stream=codec_type,duration,nb_frames,width,height',primary]));
        const sound = Number(streams.find(s => s.codec_type === 'audio').duration);
        assert(Math.abs(sound - expected) < 0.15, slug + ' ' + lang + ' audio duration ' + sound);
        // Inspect decoded samples too. A declared duration can hide a silent tail.
        const tail = execFileSync('ffmpeg', ['-v','error','-xerror','-i',primary,'-map','0:a:0',
          '-ac','1','-ar','8000','-f','s16le','pipe:1']);
        assert(tail.length / 16000 > expected - 0.15, id + ' short audio');
        let peak = 0;
        for (let i = tail.length - 16000; i < tail.length; i += 2) {
          peak = Math.max(peak, Math.abs(tail.readInt16LE(i)));
        }
        assert(peak > 3, id + ' silent last second');
        if (kind === 'video') {
          const video = streams.find(s => s.codec_type === 'video');
          assert.deepEqual([video.width, video.height], dimensions, id + ' frame shape');
          assert.equal(Number(video.nb_frames), frames, slug + ' ' + lang);
          const picture = Number(video.duration);
          assert(Math.abs(picture - sound) < 0.08, slug + ' audio/video mismatch');
        }
      }
    }
  }
  console.log(`${runners.join(', ')} ran ${edits.length} local edits with original and alternate inputs at zero model cost.`);
} finally {
  rmSync(work, { recursive:true, force:true });
}

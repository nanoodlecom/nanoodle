#!/usr/bin/env node
// Test the actual published files in the executors. This is a development
// check, with the same sibling checkouts used to build llms-full.txt.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { edits } from './lib/practice.mjs';
import { greetingTutorial, snippets, foxTutorial, workflowFixtures } from './lib/workflow-tutorial.mjs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root, read, json, samples } from './lib/workflow-catalog.mjs';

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
// The download beside a recording can describe an earlier run. Check that
// people can still open it without treating its model choices as current.
const archived = [
  ...samples.flatMap(s => [
    'gallery/' + s.slug + '/graph.json',
    ...(s.alternates || []).flatMap(a => ['gallery/' + a.graph, 'gallery/' + a.sourceGraph]),
  ]),
  ...readdirSync(resolve(site, 'proof/graphs')).filter(f => f.endsWith('.json')).map(f => '../proof/graphs/' + f),
];
const fixtures = [
  ...workflowFixtures(greeting),
  ...archived.map(file => ({ slug: 'original/' + file, graph: json(file) })),
  { slug: 'conditional-execution', graph: json('conditional-execution/noodle-graph.json') },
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
      // A saved decide-branch loads as a Decide with its branch option on.
      assert.deepEqual(loadOnly.types, graph.nodes.map(n => n.type === 'decide-branch' ? 'decide' : n.type).sort(), slug);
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
    console.log(`Rust loaded ${fixtures.length} cases, including ${archived.length} original files, and ran both greetings at zero model cost.`);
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
console.log(`${fixtures.length} workflow interfaces match, including ${archived.length} original files. JavaScript and Python ran the greeting file and share link with and without an override.`);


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
// The Rust CLI takes media in the graph and returns data URLs. Put the
// primary result and all remaining frames through the same checks as --out.
function rustEdit({graph, paths, kind, sink, expected}, dir) {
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
  const urls = [result.outputs[sink]];
  if (kind === 'images') {
    const rest = result.extraOutputs[sink];
    assert.equal(Object.keys(rest).length, expected - 1);
    for (let i = 2; i <= expected; i++) urls.push(rest['frame' + i]);
  }
  mkdirSync(dir, { recursive:true });
  const list = urls.map((url, i) => {
    const [header, data] = url.split(',');
    assert.equal(header, 'data:' + mime + ';base64');
    const file = resolve(dir, 'result' + (i + 1) + '.' + ext);
    writeFileSync(file, Buffer.from(data, 'base64'));
    return file;
  });
  return { primary: list[0], list };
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

// The fox has a fixed camera and a moving rig. A successful process and a
// saved PNG can still mean the runner silently lost the actual animation.
function spriteMovie(lang, clip) {
  const graph = json('gallery/slice-3d/graph.json');
  assert.deepEqual(graph.nodes.map(n => n.type), ['mupload', 'slice-3d', 'sprite-stack-render']);
  const model = resolve(root, 'gallery/slice-3d/Fox.glb');
  const dir = resolve(work, lang + '-' + clip);
  mkdirSync(dir);
  const options = { cwd: dir, encoding: 'utf8', timeout: 120000,
    env: { PATH: env.PATH, HOME: work, PYTHONPATH: env.PYTHONPATH, PYTHONDONTWRITEBYTECODE: '1' } };
  if (lang === 'rs') {
    graph.nodes[0].fields.model = 'data:model/gltf-binary;base64,' + readFileSync(model, 'base64');
    graph.nodes[1].fields.clip = clip;
    writeFileSync(resolve(dir, 'fox.json'), JSON.stringify(graph));
    const report = JSON.parse(execFileSync(rust, ['run', 'fox.json'], options));
    assert.deepEqual(report.errors, []);
    assert.equal(report.cost, 0);
    assert.match(report.outputs.render, /^data:image\/png;base64,/);
    const [header, bytes] = report.extraOutputs.render.video.split(',');
    assert.equal(header, 'data:video/mp4;base64');
    const movie = resolve(dir, 'fox.mp4');
    writeFileSync(movie, Buffer.from(bytes, 'base64'));
    return movie;
  }
  const [cmd, ...args] = lang === 'js' ? [process.execPath, resolve(js, 'bin/nanoodle.mjs')] : [pyBin, '-m', 'nanoodle'];
  args.push('run', resolve(root, 'gallery/slice-3d/graph.json'), '--input', 'fox.model=@' + model, '--out', dir, '--json');
  if (clip !== 'Walk') args.push('--set', 'slice.clip=' + clip);
  const report = JSON.parse(execFileSync(cmd, args, options));
  assert.deepEqual(report.errors, []);
  assert.equal(report.costUsd, 0);
  const poster = report.outputs['Sprite stack render'];
  assert.equal(readFileSync(lang === 'js' ? poster : poster.file).toString('ascii', 1, 4), 'PNG');
  const video = report.extraOutputs.render.video;
  return lang === 'js' ? video : video.file;
}

function foxFrames(path, duration) {
  const { streams: [v] } = JSON.parse(run('ffprobe', ['-v', 'error', '-of', 'json',
    '-show_entries', 'stream=duration,width,height', path]));
  assert.deepEqual([v.width, v.height], [368, 394], path);
  assert(Math.abs(Number(v.duration) - duration) < 0.002, path + ' duration');
  const decoded = run('ffmpeg', ['-v', 'error', '-xerror', '-i', path, '-f', 'framemd5', '-']);
  const frames = decoded.trim().split('\n').filter(l => !l.startsWith('#')).map(l => l.split(',').at(-1).trim());
  assert.equal(frames.length, 12, path);
  assert.equal(new Set(frames).size, 12, path + ' repeated poses');
  return frames;
}

const runners = rust ? ['js', 'py', 'rs'] : ['js', 'py'];
const work = mkdtempSync(resolve(tmpdir(), 'nanoodle-practice-'));
try {
  const walk = foxFrames(resolve(root, 'gallery/slice-3d/walk.mp4'), 0.7084);
  let runFrames;
  for (const lang of runners) {
    assert.deepEqual(foxFrames(spriteMovie(lang, 'Walk'), 0.7084), walk, lang + ' fox gallery mismatch');
    const changed = foxFrames(spriteMovie(lang, 'Run'), 1.1584);
    assert.notDeepEqual(changed, walk, lang + ' clip selection');
    runFrames ??= changed;
    assert.deepEqual(changed, runFrames, lang + ' fox Run clip mismatch');
  }
  console.log(`${runners.join(', ')} saved both fox posters and all 12 poses of Walk and Run.`);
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
        assert.equal(list.length, expected);
        assert.equal(list[0], primary);
        assert.deepEqual([...list].sort(), files.sort());
        assert.equal(new Set(files.map(f => readFileSync(f, 'base64'))).size, expected);
        for (const f of files) run('ffmpeg', ['-v','error','-xerror','-i',f,'-f','null','-']);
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
          // The rain file loops after 5 s. Repeating MP3 timestamps
          // can leave holes in AAC playback even when the end time fits.
          if (slug === 'loop-a-soundtrack') {
            const { packets } = JSON.parse(run('ffprobe', ['-v','error','-of','json',
              '-select_streams','a:0','-show_entries','packet=duration',primary]));
            assert(packets.length > 200 && packets.slice(1, -1).every(p => +p.duration === 1024),
              id + ' gap in the rain at the MP3 seam');
          }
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

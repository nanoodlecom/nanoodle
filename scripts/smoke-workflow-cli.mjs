#!/usr/bin/env node
// Test the actual published files in the executors. This is a development
// check, with the same sibling checkouts used to build llms-full.txt.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { edits, changes } from './lib/practice.mjs';
import { differences, preview } from './executors/contract.mjs';
import { inspectedWithout, lacks, plain, uses } from './executors/gaps.mjs';
import { greetingTutorial, snippets, foxTutorial, workflowFixtures } from './lib/workflow-tutorial.mjs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root, read, json, samples } from './lib/workflow-catalog.mjs';

const interfacesOnly = process.argv.includes('--interfaces-only');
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
const { CONTRACT } = await import(pathToFileURL(resolve(js, 'bin/report.mjs')));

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
];
// Opening a graph never runs its steps. Include every example, even when
// the separate execution tests run its code-writing steps in JavaScript only.
const interfaces = {};
for (const { slug, graph } of fixtures) {
  const wf = Workflow.fromJSON(graph, { apiKey: '', quiet: true });
  assert.deepEqual(wf.warnings, [], slug);
  assert.equal(wf.graph.nodes.length, graph.nodes.length, slug);
  assert.equal(wf.graph.links.length, graph.links.length, slug);
  // Compare the JSON that inspect exposes, including option order, defaults,
  // bounds, conditions, locks and every output port. Omit undefined values.
  interfaces[slug] = JSON.parse(JSON.stringify({
    contract: CONTRACT, inputs: wf.inputs, outputs: wf.outputs, settings: wf.settings,
    nodes: wf.graph.nodes.map(({ id, type, name = null }) => ({ id, type, name })),
    warnings: wf.loadWarnings,
  }));
}
assert.equal(Object.keys(interfaces).length, fixtures.length);
// The steps on the list of known gaps have to be unknown there, and everything else of the workflow still has to match.
const gaps = { py: new Set() };
if (rust) gaps.rs = new Set();
for (const [name, slugs] of Object.entries(gaps)) for (const { slug, graph } of fixtures) if (uses(graph, lacks(name))) slugs.add(slug);
const compare = (name, { slug, graph }, report) => differences({ py: 'python.', rs: 'rust.' }[name] + slug,
  ...(gaps[name].has(slug) ? [inspectedWithout(name, graph, interfaces[slug]), plain(report)] : [interfaces[slug], report]), mismatches);
const pyInterfaces = JSON.parse(run(pyBin, ['-c', `
import json, sys
from nanoodle import Workflow
from nanoodle.cli.report import inspect_report

checks = {}
for case in json.load(sys.stdin):
    slug, graph = case['slug'], case['graph']
    wf = Workflow.from_dict(graph, api_key='')
    if wf.warnings and not case['gap']:
        raise ValueError((slug, wf.warnings))
    checks[slug] = inspect_report(wf)
print(json.dumps(checks))
`], JSON.stringify(fixtures.map(f => ({ ...f, gap: gaps.py.has(f.slug) })))));
const mismatches = [];
for (const f of fixtures) compare('py', f, pyInterfaces[f.slug]);

// The same offline scene, including its license, must ship in both executors.
const scenes = [resolve(js, 'src/render3d-assets'), resolve(py, 'src/nanoodle/render3d_assets')];
const assets = dir => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter(f => f.isFile()).map(f => resolve(f.parentPath, f.name).slice(dir.length + 1)).sort();
assert.deepEqual(assets(scenes[0]), assets(scenes[1]));
for (const file of assets(scenes[0])) {
  assert.ok(readFileSync(resolve(scenes[0], file)).equals(readFileSync(resolve(scenes[1], file))), file);
}

// Isolate each CLI from user settings and globally installed versions.
function withProject(check) {
  const project = mkdtempSync(resolve(tmpdir(), 'nanoodle-tutorial-'));
  try { check(project); }
  finally { rmSync(project, { recursive: true, force: true }); }
}
if (rust) withProject(project => {
  // Keep the load checks as well as the CLI's full inspection report.
  const file = resolve(project, 'workflow.json');
  const invoke = (mode, ...args) => JSON.parse(execFileSync(rust, [mode, file, ...args], {
    cwd: project, encoding: 'utf8', timeout: 30000, maxBuffer: 16 * 1024 * 1024,
    env: { PATH: env.PATH, HOME: project },
  }));
  for (const { slug, graph } of fixtures) {
    writeFileSync(file, JSON.stringify(graph));
    compare('rs', { slug, graph }, invoke('inspect', '--json'));
    const { loadOnly, loadWarnings } = invoke('load');
    const unknown = graph.nodes.filter(n => lacks('rs').includes(n.type));
    assert.equal(loadWarnings.length, unknown.length, slug);
    for (const [i, { id, type }] of unknown.entries()) assert.ok(loadWarnings[i].startsWith(`unknown node type "${type}" (node ${id})`), slug);
    // A saved decide-branch loads as a Decide with its branch option on.
    assert.deepEqual(loadOnly.types, graph.nodes.map(n => n.type === 'decide-branch' ? 'decide' : n.type).sort(), slug);
  }
  if (interfacesOnly) return;
  for (const word of ['world!', 'reader!']) {
    const graph = structuredClone(greeting);
    graph.nodes.find(n => n.id === 'n2').fields.text = word;
    writeFileSync(file, JSON.stringify(graph));
    const result = invoke('run');
    assert.equal(result.outputs.Greeting, 'Hello, ' + word);
    assert.deepEqual(result.errors, []);
    assert.equal(result.cost, 0);
  }
  console.log('Rust ran both greetings at zero model cost.');
});
if (mismatches.length) {
  const brief = value => JSON.stringify(value)?.slice(0, 120) ?? '(absent)';
  for (const { path, change, before, after } of preview(mismatches)) {
    console.error(`${change} ${path}  ${brief(before)} → ${brief(after)}`);
  }
  assert.fail(`${mismatches.length} workflow interface differences from JavaScript`);
}
for (const [name, slugs] of Object.entries(gaps)) for (const slug of slugs) {
  const { graph } = fixtures.find(f => f.slug === slug);
  const missing = lacks(name).filter(type => uses(graph, [type]));
  const runner = name === 'py' ? 'Python' : 'Rust';
  console.log(`Known gap  ${slug}: ${runner} answers unknown-node-type for ${missing.join(', ')}. See scripts/executors/gaps.mjs.`);
}
const runnersChecked = rust ? 'JavaScript, Python and Rust' : 'JavaScript and Python';
console.log(`${fixtures.length} workflow interfaces match across ${runnersChecked}, including ${archived.length} original files.`);
if (interfacesOnly) process.exit(0);

// Copy the two introductory scripts verbatim.
withProject(project => {
  const [node, python] = snippets(cli);
  const keep = snippets(cli.split('<h2 id="save-step">')[1].split('</section>')[0]);
  assert.equal(keep.length, 2);
  mkdirSync(resolve(project, 'node_modules'));
  symlinkSync(js, resolve(project, 'node_modules/nanoodle'), 'junction');
  writeFileSync(resolve(project, 'greeting.json'), read('../guide/greeting.json'));
  for (const [command, file, body] of [[process.execPath, 'run.mjs', node], [pyBin, 'run.py', python]]) {
    writeFileSync(resolve(project, file), body);
    const output = execFileSync(command, [file], { cwd: project, encoding: 'utf8', timeout: 30000,
      env: { PATH: env.PATH, HOME: project, PYTHONPATH: env.PYTHONPATH, PYTHONDONTWRITEBYTECODE: '1' } });
    assert.equal(output.trim(), 'Hello, world!', file);

    const py = command === pyBin;
    const prefix = py ? 'python -m nanoodle' : 'npx nanoodle';
    const args = ['run', 'greeting.json', '--input', 'n2.text=reader!', '--save-step', 'n2', '--out', './review'];
    if (py) args.push('--json');
    assert.equal(keep[py ? 1 : 0], prefix + ' ' + args.join(' ').replace(args[3], '"' + args[3] + '"'));
    const bin = py ? ['-m', 'nanoodle'] : [resolve(js, 'bin/nanoodle.mjs')];
    const report = JSON.parse(execFileSync(command, [...bin, ...args], { cwd: project, encoding: 'utf8',
      timeout: 30000, env: { PATH: env.PATH, HOME: project, PYTHONPATH: env.PYTHONPATH }, stdio: ['ignore', 'pipe', 'pipe'] }));
    assert.equal(report.costUsd, 0);
    assert.equal(report.outputs.Greeting, 'Hello, reader!');
    const path = resolve(project, report.stepFiles.n2.text);
    assert.equal(path, resolve(project, 'review/step-n2.txt'));
    assert.equal(readFileSync(path, 'utf8'), 'reader!');
    rmSync(resolve(project, 'review'), { recursive: true });
  }
});
for (const [command, args] of [[process.execPath, [resolve(js, 'bin/nanoodle.mjs')]], [pyBin, ['-m', 'nanoodle']]]) {
  // run-headless.html directs readers to different help screens for these two CLIs.
  const python = command === pyBin;
  const help = python ? ['run', '--help'] : ['--help'];
  const example = (python ? 'python -m nanoodle ' : 'npx nanoodle ') + help.join(' ');
  assert.ok(read('../guide/run-headless.html').includes('<code>' + example + '</code>'), example);
  const usage = run(command, [...args, ...help]);
  assert.match(usage, /--video-models\b/, example);
  assert.match(usage, /--save-step ID\b/, example);
  const settings = run(command, [...args, 'inspect', 'examples/library/inspect-four-frames.json']);
  const stride = settings.split('\n').find(s => s.trim().startsWith('frames.stride '));
  assert(stride, 'The runner must support frame selection');
  assert(!stride.includes('current'), 'The lighthouse uses a gap in seconds. Stride is unset.');
  assert.match(settings, /frames\.gap.*current[:=]\s*['"]2\.5['"]/);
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
console.log('JavaScript and Python ran the greeting file and share link with and without an override.');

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
  { ...e, dimensions:shapes[e.slug], ...changes[e.slug], version:'settings' },
]);
// The Rust CLI takes media in the graph and returns data URLs. Put the
// primary result and all remaining frames through the same checks as --out.
function rustEdit({graph, paths, kind, sink, expected, set}, dir) {
  const input = structuredClone(graph);
  for (const [key, value] of Object.entries(set || {})) {
    const [id, field] = key.split('.');
    input.nodes.find(n => n.id === id).fields[field] = value;
  }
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
  for (const [key, value] of Object.entries(edit.set || {})) args.push('--set', key + '=' + value);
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

function peak(samples) {
  let value = 0;
  for (let i = 0; i < samples.length; i += 2) value = Math.max(value, Math.abs(samples.readInt16LE(i)));
  return value;
}

// A small image comparison tolerates differences in JPEG encoders while
// catching a stale illustration, a missed seek or two pictures swapped.
function matchPicture(file, example, id) {
  const pixels = f => execFileSync('ffmpeg', ['-v','error','-xerror','-i',f,
    '-frames:v','1','-vf','scale=32:18','-pix_fmt','rgb24','-f','rawvideo','pipe:1']);
  const a = pixels(file), b = pixels(example);
  assert.equal(a.length, 32 * 18 * 3);
  assert.equal(a.length, b.length);
  const difference = a.reduce((sum, v, i) => sum + Math.abs(v - b[i]), 0) / a.length;
  assert(difference < 4, id + ' does not match ' + example + ' (mean difference ' + difference + ')');
}

// Compare every frame in the smaller guide videos to the local run. At
// this scale a recompression is minor, but changing shots or moving a cut
// changes an entire frame. Also check the poster and the decoded soundtrack.
function matchPreview(edit, file, audio, id) {
  const path = resolve(root, 'gallery/local-edits/' + edit.preview);
  const pixels = f => execFileSync('ffmpeg', ['-v','error','-xerror','-threads','2','-i',f,
    '-vf','scale=16:12','-pix_fmt','rgb24','-threads','2','-f','rawvideo','pipe:1']);
  const frameSize = 16 * 12 * 3, original = pixels(file), preview = pixels(path + '.mp4');
  assert.equal(original.length, frameSize * edit.frames, id);
  assert.equal(preview.length, original.length, id + ' preview length');
  const match = (i, frame, limit) => {
    assert.equal(frame.length, frameSize);
    const offset = i * frameSize;
    const mean = frame.reduce((sum, v, j) => sum + Math.abs(v - original[offset + j]), 0) / frameSize;
    assert(mean < limit, id + ' preview differs at frame ' + i + ' by ' + mean);
  };
  for (let i = 0; i < edit.frames; i++) match(i, preview.subarray(i * frameSize, (i + 1) * frameSize), 4);
  match(edit.posterFrame, pixels(path + '.jpg'), 6);
  const sound = decodeSound(path + '.mp4');
  assert(Math.abs(sound.length - audio.length) < 800, id + ' preview audio length');
  // FFmpeg releases make slightly different AAC encoding decisions.
  // Compare half-second windows at 8 kHz against the energy of the
  // recording. A single threshold for the whole file misses short gaps
  // and penalizes loud music more than quiet rain.
  const length = Math.min(sound.length, audio.length);
  assert(length >= 8000, id + ' missing audio');
  for (let start = 0; start < length; start += 8000) {
    const end = Math.min(start + 8000, length);
    let error = 0, energy = 0;
    for (let i = end - 8000; i < end; i += 2) {
      const sample = sound.readInt16LE(i);
      energy += sample ** 2;
      error += (sample - audio.readInt16LE(i)) ** 2;
    }
    assert(error <= energy * .04 + 4000 * 8 ** 2, id + ' soundtrack differs near ' + end / 16000 + 's');
  }
}

function decodeSound(file) {
  return execFileSync('ffmpeg', ['-v','error','-xerror','-i',file,'-map','0:a:0',
    '-ac','1','-ar','8000','-f','s16le','pipe:1']);
}

function matchSound(audio, guide, id) {
  assert.equal(audio.length, guide.length, id + ' guide duration');
  let error = 0;
  for (let i = 0; i < audio.length; i += 2) error += Math.abs(audio.readInt16LE(i) - guide.readInt16LE(i));
  const mean = error * 2 / audio.length;
  assert(mean < 32, id + ' guide audio differs by ' + mean + ' per sample');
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
  const originals = new Map(), stills = new Map(), excerpts = new Map();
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
        if (version === 'sample') {
          stills.set(id, list);
          list.forEach((file, i) => matchPicture(file, resolve(site, 'guide/lighthouse-' + i + '.jpg'), id));
        }
        if (version === 'settings') {
          const reversed = stills.get(id).slice(1).reverse();
          assert.equal(list.length, reversed.length, id);
          list.forEach((file, i) => assert(readFileSync(file).equals(readFileSync(reversed[i])),
            id + ' reverse selection at index ' + i));
        }
      } else {
        assert.deepEqual(files, [primary]);
        const { streams } = JSON.parse(run('ffprobe', ['-v','error','-of','json',
          '-show_entries','stream=codec_type,duration,nb_frames,width,height',primary]));
        const sound = Number(streams.find(s => s.codec_type === 'audio').duration);
        assert(Math.abs(sound - expected) < 0.15, slug + ' ' + lang + ' audio duration ' + sound);
        // Inspect decoded samples too. A declared duration can hide a silent tail.
        const tail = decodeSound(primary);
        assert(tail.length / 16000 > expected - 0.15, id + ' short audio');
        assert(peak(tail.subarray(-16000)) > 3, id + ' silent last second');
        if (kind === 'audio') {
          if (version !== 'changed') {
            const guide = resolve(site, version === 'sample' ? 'guide/train-cut.wav' : 'guide/train-sentence.wav');
            matchSound(tail, decodeSound(guide), id);
            if (lang !== 'rs') assert(primary.endsWith('/Three-second_clip.wav'), primary);
          }
          if (version === 'sample') excerpts.set(id, tail);
          if (version === 'settings') {
            // The new cut starts 0.6s later. Allow the resampler to settle
            // before checking the overlap at 8 kHz and a quiet end.
            const initial = excerpts.get(id).subarray(9600);
            assert(initial.subarray(800, -800).equals(tail.subarray(800, initial.length - 800)), id + ' shifted line');
            assert(peak(tail.subarray(3.5*16000, 3.7*16000)) > 300 && peak(tail.subarray(-4000)) < 8,
              id + ' expected the end of the sentence followed by quiet');
          }
        }
        if (slug === 'loop-a-soundtrack' && version !== 'changed') {
          const excerpt = version === 'sample' ? 'rain-loop.wav' : 'rain-tail.wav';
          const guide = decodeSound(resolve(site, 'guide/local-media', excerpt));
          const audible = samples => peak(samples.subarray(-1200)) > 3;
          assert(peak(guide.subarray(0, 8000)) > 3 && audible(guide) === audible(tail), id + ' wrong rain comparison');
          const end = peak(tail.subarray(-1200));
          assert(version === 'sample' ? end > 3 : end <= 3, id + ' rain ending ' + version + ': ' + end);
        }
        if (kind === 'video') {
          // The rain file loops after 5 s. Repeating MP3 timestamps
          // can leave holes in AAC playback even when the end time fits.
          if (slug === 'loop-a-soundtrack') {
            const { packets } = JSON.parse(run('ffprobe', ['-v','error','-of','json',
              '-select_streams','a:0','-show_entries','packet=duration',primary]));
            assert(packets.length > 200 && packets.slice(1, -1).every(p => +p.duration === 1024),
              id + ' gap in the rain at the MP3 seam');
          }
          if (version === 'sample') matchPreview(edit, primary, tail, id);
          const video = streams.find(s => s.codec_type === 'video');
          assert.deepEqual([video.width, video.height], dimensions, id + ' frame shape');
          assert.equal(Number(video.nb_frames), frames, slug + ' ' + lang);
          const picture = Number(video.duration);
          assert(Math.abs(picture - sound) < 0.08, slug + ' audio/video mismatch');
        }
      }
    }
  }
  console.log(`${runners.join(', ')} ran ${edits.length} local edits with original inputs, alternate files and revised settings at zero model cost.`);
} finally {
  rmSync(work, { recursive:true, force:true });
}

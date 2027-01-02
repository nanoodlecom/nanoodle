// Give the Python SDK and the Rust CLI the same provider responses as the
// JavaScript replay. The file and server live only for this example.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { root } from './workflow-catalog.mjs';

const site = resolve(root, '..');
const python = resolve(process.env.NANOODLE_PY || resolve(site, '../nanoodle-py'));
const rust = process.env.NANOODLE_RS && resolve(process.env.NANOODLE_RS);
const run = promisify(execFile);

async function forward(req, res, fetch) {
  const url = new URL(req.url, 'http://127.0.0.1');
  const { method, headers } = req;
  const file = method === 'GET' && !url.pathname.startsWith('/api/');
  const echo = url.pathname === '/post';
  if (file || echo) {
    assert(!headers.authorization && !headers['x-api-key'], 'provider key sent to a file or custom endpoint');
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks);
  const body = headers['content-type']?.startsWith('multipart/form-data')
    ? await new Response(raw, { headers }).formData() : raw.toString();
  const host = echo ? 'https://httpbingo.org' : file ? 'https://assets.invalid' : 'https://models.invalid';
  const answer = await fetch(host + url.pathname + url.search, { method, body });
  const bytes = Buffer.from(await answer.arrayBuffer());
  res.writeHead(answer.status, { ...Object.fromEntries(answer.headers), 'content-length': bytes.length });
  res.end(bytes);
}

// Replay only these checked-in site assets from disk. The isolated Python
// and Rust working directories have no editor origin for relative paths.
export const localInputs = new Map([
  ['demo-sample.jpg', 'image/jpeg'],
  ['examples/field-notes/media/64-knight.glb', 'model/gltf-binary'],
  ['examples/field-notes/media/64-enamel.png', 'image/png'],
  ['examples/face/pip-rig.glb', 'model/gltf-binary'],
  ['examples/face/pip.wav', 'audio/wav'],
  ['examples/humanoid/bracken.glb', 'model/gltf-binary'],
  ['examples/atelier/samples/apricot.glb', 'model/gltf-binary'],
  ['examples/motion/toast-flip/studio-flip.glb', 'model/gltf-binary'],
  ['examples/gallery/add-snow-to-a-clip/plain.mp4', 'video/mp4'],
]);

// Keep the sewn-name fabrics and the optional skyline in last-train-home.
// An explicit test upload still wins, e.g. to check reference order.
export function needsReplayInput(fields, field, upload) {
  if (fields[field]) return false;
  if (field === 'image' && upload == null && (fields.texture || fields.optional === true)) return false;
  return true;
}

// Clean voice opens a hosted recording. Point it and the original transcript
// at the same test file, using this runner's own provider origin.
export function replayUploads(graph, origin, uploads = {}) {
  const result = { ...uploads };
  for (const { from, to } of graph.links) {
    if (to.port === 'audio' && graph.nodes.some(n => n.id === to.node && n.type === 'cleanvoice') &&
        graph.nodes.some(n => n.id === from.node && n.type === 'aupload')) {
      result[from.node] = origin + '/voice.wav';
    }
  }
  return result;
}

function prepare(graph, origin, inline, uploads) {
  const copy = structuredClone(graph);
  const media = { upload: 'image', aupload: 'audio', vupload: 'video', mupload: 'model', dupload: 'document' };
  for (const { id, type, fields } of copy.nodes) {
    // The Rust CLI reads the fields directly. Keep the saved article
    // references sent to models and supply the bundled fox for local 3D.
    const field = media[type];
    const siteFile = fields.url?.replace(/^https:\/\/nanoodle\.com\//, '');
    if (field && !fields[field] && localInputs.has(siteFile)) {
      fields[field] = siteFile;
      delete fields.url;
    }
    if (field && needsReplayInput(fields, field, uploads[id])) {
      fields[field] = uploads[id] ?? inline[field === 'model' ? 'model3d' : field];
    }
    if (type === 'mupload' && fields.model === 'examples/gallery/slice-3d/Fox.glb') {
      fields.model = inline.model3d;
    }
    if (field && localInputs.has(fields[field])) {
      const path = fields[field];
      fields[field] = 'data:' + localInputs.get(path) + ';base64,' + readFileSync(resolve(site, path)).toString('base64');
    }
    if (type === 'endpoint') {
      assert.equal(fields.url, 'https://httpbingo.org');
      fields.url = origin;
    }
  }
  return copy;
}

export function checkReplayStep(language, id, step, skipped) {
  const idle = skipped?.has(id);
  assert.equal(step?.status, idle ? 'skipped' : 'done', language + ' step ' + id);
  if (idle) assert.equal(step.skipReason, 'branch', language + ' skip reason ' + id);
}

async function check(language, dir, origin, graph, expected) {
  const file = resolve(dir, 'workflow.json');
  const catalog = resolve(site, 'scripts/fixtures/example-catalogs.json');
  const env = { PATH: process.env.PATH, HOME: dir, PYTHONPATH: resolve(python, 'src'),
    NANOODLE_CHROME: process.env.NANOODLE_CHROME };
  // These three lessons play checked-in assets using only built-in pages.
  // Never extend this CI exception to a graph that can run authored code.
  const localLesson = (step, ...parts) => graph.nodes.some(n => n.type === step) &&
    graph.nodes.every(n => n.type === 'comment' || n.type === step || parts.includes(n.type));
  if (localLesson('lipsync3d', 'choice', 'mupload', 'aupload') ||
      localLesson('moveset', 'mupload', 'localskeleton') ||
      localLesson('livingworlds', 'choice', 'mupload', 'spellforge')) {
    env.NANOODLE_CHROME_NO_SANDBOX = process.env.NANOODLE_CHROME_NO_SANDBOX;
  }
  const command = language === 'Python'
    ? [process.env.PYTHON || 'python3', resolve(site, 'scripts/lib/replay-workflow.py'), file, catalog, origin]
    : [rust, 'run', file, '--base-url', origin, '--catalog', catalog, '--api-key', 'test-only'];
  // Rust's default report omits the reason a step was skipped.
  const branchReport = language === 'Rust' && expected.skipped?.size > 0;
  if (branchReport) command.push('--json');
  let report;
  try {
    const { stdout } = await run(command[0], command.slice(1), {
      cwd: dir, env, encoding: 'utf8', timeout: 200000, maxBuffer: 128 * 1024 * 1024,
    });
    report = JSON.parse(stdout);
  } catch (error) {
    // Failed Rust runs can include many megabytes of completed outputs.
    let reason = error.stderr || error.message;
    if (language === 'Rust' && error.stdout) {
      try { reason = JSON.parse(error.stdout).runError || reason; } catch { /* keep process error */ }
    }
    throw new Error(language + ': ' + reason.slice(-2000));
  }
  assert.deepEqual(branchReport ? report.warnings : report.loadWarnings, []);
  assert.deepEqual(report.errors, []);
  assert.equal(branchReport ? report.costUsd : report.cost, 0);
  for (const { type, id } of graph.nodes) {
    if (type !== 'comment') checkReplayStep(language, id, report.nodes[id], expected.skipped);
  }
  if (expected.answer) assert.equal(report.outputs.Answer, expected.answer, language + ' selected writer');
  assert(Object.keys(report.outputs).length, language + ' produced no results');
  for (const [key, value] of Object.entries(report.outputs)) assert(value, language + ' missing result ' + key);
}

// Give a replay a fresh workspace and a loopback provider. Prefer errors
// from request validation over the generic HTTP failure seen by a runner.
export async function withReplayServer(exercise) {
  const dir = mkdtempSync(resolve(tmpdir(), 'nanoodle-replay-'));
  let fetch, failure;
  const server = createServer((req, res) => {
    forward(req, res, fetch).catch(error => {
      failure ||= error;
      res.writeHead(400).end();
    });
  });
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const origin = 'http://127.0.0.1:' + server.address().port;
    const result = await exercise({ dir, origin, respond: handler => { fetch = handler; } });
    if (failure) throw failure;
    return result;
  } catch (error) {
    throw failure || error;
  } finally {
    server.close();
    server.closeAllConnections();
    rmSync(dir, { recursive: true, force: true });
  }
}

export async function replayRunners(graph, inline, expected, provider, uploads = {}) {
  assert(rust && existsSync(rust), 'Set NANOODLE_RS to a compiled nanoodle-rs binary');
  assert(existsSync(resolve(python, 'src/nanoodle/workflow.py')), 'Set NANOODLE_PY to a nanoodle-py checkout');
  await withReplayServer(async ({ dir, origin, respond }) => {
    writeFileSync(resolve(dir, 'workflow.json'), JSON.stringify(prepare(graph, origin, inline, replayUploads(graph, origin, uploads))));
    for (const language of ['Python', 'Rust']) {
      const calls = { models: [], heard: [] };
      respond(provider(calls, origin));
      await check(language, dir, origin, graph, expected);
      assert.deepEqual(calls.models.sort(), expected.models, language + ' model requests or branch changed');
      assert.deepEqual(calls.heard.sort(), expected.heard, language + ' lost a wired recording');
    }
  });
}

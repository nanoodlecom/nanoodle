#!/usr/bin/env node
// Run the same files as smoke-workflow-cli, using the real scheduler,
// request builders, joins and local codecs. The responses below exercise
// delivery of results to downstream steps. They cannot grade model quality.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { rehearsal } from './face/crew.mjs';
import { captain } from './face/costumes.mjs';
import { checkMessages, replies, portraitReply } from './face/recording.mjs';
import { root, json, read, codeStep } from './lib/workflow-catalog.mjs';
import { ENDPOINTS } from './check-example-models.mjs';
import { workflowFixtures } from './lib/workflow-tutorial.mjs';
import { checkReplayStep, localInputs, needsReplayInput, replayRunners, replayUploads } from './lib/replay-runners.mjs';
import { toastFlip } from './fixtures/toast-flip.mjs';
import { WALKER } from './fixtures/small-craft.mjs';
import { examplesReply, gameReply, checkTrainedBrief } from './fixtures/trained-game.mjs';
import { changeScarf, referencePictures } from './lib/replay-references.mjs';
import { workshopWriter, checkWorkshopMotion } from './lib/replay-workshop-motion.mjs';

const [mode, slug] = process.argv.slice(2);
const compare = mode === '--all-runners';
const recipes = mode === '--recipes';
const usage = 'usage: smoke-workflow-runs.mjs [--all-runners | --recipes [slug]]';
assert(process.argv.length === 2 || (compare && process.argv.length === 3) || (recipes && process.argv.length <= 4), usage);

// The Game step plays the page from scripts/fixtures, not one that a model wrote. CI and most containers cannot start Chromium's sandbox.
process.env.NANOODLE_CHROME_NO_SANDBOX ??= '1';
const unexpected = [];
globalThis.fetch = async () => {
  unexpected.push('global fetch');
  throw new Error('All requests must go through the offline provider');
};
const js = resolve(process.env.NANOODLE_JS || resolve(root, '../../nanoodle-js'));
const { Workflow } = await import(pathToFileURL(resolve(js, 'src/index.mjs')));
const catalog = json('../scripts/fixtures/example-catalogs.json');
const portal = json('atelier/helium.json')['thunder-gate'];
const catalogPaths = new Map(Object.entries(ENDPOINTS).map(([kind, url]) => [url.split('?')[0], kind]));
const api = 'https://models.invalid';
const media = 'https://assets.invalid';
const samples = {
  document: 'field-notes/media/66-moonbloom.pdf',
  image: 'gallery/slice-3d/preview.png',
  video: 'practice/video.mp4',
  audio: 'practice/score-mureka-head20s.mp3',
  model3d: 'gallery/slice-3d/Fox.glb',
};
const mime = {
  pdf: 'application/pdf',
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', glb: 'model/gltf-binary',
  mp4: 'video/mp4', wav: 'audio/wav', mp3: 'audio/mpeg',
};
const bytes = file => readFileSync(resolve(root, file));
const type = file => mime[file.split('.').at(-1)];
const inline = Object.fromEntries(Object.entries(samples).map(([kind, file]) =>
  [kind, 'data:' + type(file) + ';base64,' + bytes(file).toString('base64')]));
const voice = '../guide/train-sentence.wav';

function asset(file, knight) {
  const data = bytes(file);
  if (knight && file === samples.model3d) {
    // The knight requests a clip called "walk". Reuse the fox's motion
    // in the response with the requested name. Same byte count in the
    // JSON chunk, no changes to the source file or the workflow.
    const at = data.indexOf('"name":"Walk"');
    assert(at >= 20 && at < 20 + data.readUInt32LE(12));
    data.write('"name":"walk"', at);
  }
  return new Response(data, { headers: { 'content-type': type(file) } });
}

const ok = payload => Response.json({ usage: { cost: 0 }, ...payload });
function decide(question) {
  const { type, criteria } = question;
  if (type === 'choice') {
    const choice = Object.keys(criteria)[0];
    assert(choice);
    return { type, choice, confidence: 1, probabilities: { [choice]: 1 } };
  }
  if (type === 'score') return { type, score: 0, confidence: 1 };
  assert.equal(type, 'noul');
  return { type, noul: 1, confidence: 1 };
}

/** What a model that writes code could answer: its page or 3D model once, then that it is done. */
function coder(graph, slug, calls) {
  const writer = workshopWriter(slug, graph);
  if (writer) return writer;
  if (slug === 'workshop/tidal-glow') {
    const training = graph.nodes.find(n => n.type === 'trainnet');
    const game = graph.nodes.find(n => n.type === 'game');
    assert.equal(training.fields.training, 'normal');
    // Train Network writes its examples and reviews them once. Only then
    // should Game get the guide to the network learned from those examples.
    const turns = [[training, examplesReply], [training, 'DONE'], [game, gameReply]];
    return (messages, model) => {
      assert(turns.length, 'unexpected additional model turn');
      const [node, reply] = turns.shift();
      assert.equal(model, node.fields.model);
      const text = messages.flatMap(m => m.content).map(p => typeof p === 'string' ? p : p.text).join('\n');
      assert(text.includes(node.fields.prompt));
      if (node === training) {
        assert(text.includes('window.examples'));
        if (reply === 'DONE') assert(text.includes('Camp fire'));
      } else {
        assert(text.includes('window.game'));
        checkTrainedBrief(text);
      }
      return reply;
    };
  }
  if (slug === 'moon-scout') {
    const { drawing, game } = rehearsal('pirate');
    const script = [drawing, 'DONE', replies[2], game];
    return (messages, model) => {
      calls.chats.push({ messages, model });
      assert(script.length, 'unexpected additional model turn');
      return script.shift();
    };
  }
  const waiting = graph.nodes.filter(codeStep).map(n => n.type), page = read('../scripts/fixtures/small-game.html');
  return waiting.length ? messages => {
    const text = JSON.stringify(messages);
    const type = text.includes('window.sculpture') ? 'build3d' : text.includes('window.game') ? 'game' :
      text.includes('motion.json') ? 'animated' : null;
    const at = waiting.indexOf(type);
    if (!type) return null;
    if (at < 0) return 'DONE';
    waiting.splice(at, 1);
    if (type === 'animated') {
      for (const name of ['Lever', 'Slice', 'Crumbs_1', 'Crumbs_2', 'Crumbs_3']) {
        assert(text.includes(name), 'Animated needs the original ' + name + ' part');
      }
      return toastFlip();
    }
    return type === 'game' ? '```html\n' + page + '\n```' : '```js\n' + WALKER + '\n```';
  } : null;
}

// The tutorial publishes the expected route for each decision. Replay its default phone question here.
// smoke-workflow-requests.py also tries the two alternate requests from the guide.
function technicalWriter(graph) {
  const route = graph.cases.find(c => c.name === 'yes');
  assert.deepEqual(route.calls, ['n2', 'n3', 'n4']);
  assert.equal(route.output, 'n4');
  const fields = Object.fromEntries(graph.nodes.map(n => [n.id, n.fields]));
  const request = fields.n1.text;
  return {
    models: route.calls.map(id => fields[id].model),
    skipped: new Set(route.skipped),
    answer: route.output,
    reply(path, body) {
      if (path === '/api/v1/decisions') {
        assert.equal(body.model, fields.n2.model);
        assert.equal(body.state, request);
        assert.deepEqual(body.questions, { answer: { type: 'noul', instructions: fields.n2.question } });
        return ok({ answers: { answer: { type: 'noul', noul: route.answers[0], confidence: 1 } } });
      }
      assert.equal(path, '/api/v1/chat/completions');
      const step = body.model === fields.n3.model ? 'n3' : route.output;
      assert.equal(body.model, fields[step].model);
      assert.deepEqual(body.messages, [
        { role: 'system', content: fields[step].system },
        { role: 'user', content: step === 'n3' ? request : request + '\n\nPoint to cover\nn3' },
      ]);
      return ok({ choices: [{ message: { content: step } }] });
    },
  };
}

function provider(slug, { models, heard, wav, speech, portraits, writer }, checkBrief, files = media, reference, code) {
  const jobs = new Map();
  const knight = slug === 'field/knight-sprite-stack';
  return async (url, options = {}) => {
    const { origin, pathname, searchParams } = new URL(url);
    const method = options.method || 'GET';
    if (method === 'GET' && origin === media && Object.hasOwn(samples, pathname.slice(1))) {
      return asset(samples[pathname.slice(1)], knight);
    }
    if (method === 'GET' && origin === media && pathname === '/voice.wav') return asset(voice);
    if (method === 'GET' && url === 'https://nanoodle.com' + pathname && localInputs.has(pathname.slice(1))) {
      return asset('..' + pathname);
    }
    if (slug === 'workshop/animate-a-knight' && method === 'GET' &&
        url === 'https://nanoodle.com/examples/gallery/build-a-3d-game/knight.glb') {
      return asset('gallery/build-a-3d-game/knight.glb');
    }
    if (method === 'GET' && origin === 'https://nanoodle.com' && pathname === '/examples/motion/toast-flip/studio.glb') {
      return asset('motion/toast-flip/studio.glb');
    }
    if (method === 'GET' && origin === 'https://nanoodle.com' && pathname === '/examples/' + samples.model3d) {
      return asset(samples.model3d);
    }
    if (method === 'GET' && origin === 'https://nanoodle.com' &&
        /^\/examples\/field-notes\/media\/\d{2}-[a-z0-9-]+\.(?:mp3|wav|mp4|png|webp|jpg|glb)$/.test(pathname)) {
      return asset(pathname.slice('/examples/'.length));
    }
    if (method === 'POST' && origin === 'https://httpbingo.org' && slug === 'custom-endpoint') {
      assert.equal(pathname, '/post');
      return Response.json({ json: JSON.parse(options.body), data: options.body });
    }
    assert.equal(origin, api);
    // Recipe commands supply only the video catalog. Let a runner check
    // other limits, such as the transcription upload size, against fixtures.
    if (method === 'GET' && catalogPaths.has(pathname)) {
      return Response.json({ data: catalog[catalogPaths.get(pathname)] });
    }
    if (method === 'GET' && pathname === '/api/video/status') {
      const model = jobs.get(searchParams.get('requestId'));
      assert(model, 'unknown job');
      const mesh = catalog.model3d.some(m => m.id === model);
      const output = mesh
        ? { kind: '3d', model_url: files + '/model3d', model_mesh: { url: files + '/model3d' } }
        : { video: { url: files + '/video' } };
      return ok({ status: 'COMPLETED', output });
    }
    assert.equal(method, 'POST');
    const body = options.body instanceof FormData ? Object.fromEntries(options.body) : JSON.parse(options.body);
    assert(body.model && body.model !== 'undefined', pathname + ' missing model');
    models.push(body.model);
    if (writer) return writer.reply(pathname, body);
    switch (pathname) {
      case '/api/v1/chat/completions':
        assert(body.messages?.length);
        if (checkBrief) checkBrief(body.messages);
        if (slug === 'field/pdf-to-particle-title') {
          const file = body.messages.flatMap(m => m.content).find(p => p?.type === 'file');
          assert.equal(file?.file.file_data, inline.document, 'reader lost the sample brief');
          const content = JSON.stringify({ title: 'MOONBLOOM', prompt: 'A ceramic peony under a crescent moon.' });
          return ok({ choices: [{ message: { content } }] });
        }
        if (slug === 'foxglove') {
          assert.equal(body.model, portal.fields.model);
          if (body.messages.some(m => m.role === 'user' && m.content.includes(portal.fields.prompt))) {
            return ok({ choices: [{ message: { content: portal.reply } }] });
          }
          // Give Build 3D the authored example, after it has received the portal reference.
          assert(JSON.stringify(body.messages).includes('window.sculpture'));
          const parts = body.messages.flatMap(m => Array.isArray(m.content) ? m.content : []);
          assert(parts.some(p => p.type === 'image_url' && p.image_url.url.startsWith('data:image/')));
          return ok({ choices: [{ message: { content: '```js\n' + read('atelier/apricot.js') + '\n```' } }] });
        }
        for (const { content } of body.messages) {
          if (!Array.isArray(content)) continue;
          for (const part of content.filter(p => p.type === 'input_audio')) {
            const { format, data } = part.input_audio;
            // Recipe runs can send the result of an extraction. Compare it
            // with the CLI's saved WAV once that command finishes.
            if (slug === 'library/foley-the-clip' || (wav && format === 'wav')) {
              assert.equal(format, 'wav');
              const clip = Buffer.from(data, 'base64');
              assert(clip.length > 44 && clip.toString('ascii', 0, 4) === 'RIFF' && clip.toString('ascii', 8, 12) === 'WAVE',
                'listener did not receive the extracted audio');
              wav?.push({ model: body.model, data });
            } else {
              assert.equal(format, 'mp3');
              assert(data === inline.audio.split(',')[1], 'model received a different recording');
            }
            heard.push(body.model);
          }
        }
        return ok({ choices: [{ message: { content: code?.(body.messages, body.model) ?? 'Sample reply ' + models.length } }] });
      case '/api/v1/decisions':
        return ok({ answers: { answer: decide(body.questions.answer) } });
      case '/v1/images/generations':
        if (slug === 'field/pdf-to-particle-title' && body.model === 'meta/muse-image-2') {
          assert.equal(body.prompt, 'A ceramic peony under a crescent moon.', 'Split text lost the art direction');
        }
        if (slug === 'moon-scout') {
          portraits.push(body);
          return ok(portraitReply('pirate'));
        }
        return ok({ data: Array.from({ length: body.n || 1 }, () => ({
          b64_json: reference?.image(body) ?? inline.image.split(',')[1],
        })) });
      case '/api/generate-video': {
        if (slug === 'field/clay-kitten') {
          assert.equal(body.model, 'alibaba/happy-wan/prime');
          assert.equal(body.mode, 'reference-to-video');
          assert.equal(body.quality, undefined);
          assert.equal(body.resolution, '720p');
          assert.equal(Number(body.duration), 5);
          assert.equal(body.aspect_ratio, '16:9');
          assert.match(body.prompt, /audio 1/i);
          assert.deepEqual(body.reference_audios, [
            'https://media.nanoodle.com/subnano/2026-12-12-let-the-sound-direct/input-audio1-six-hits-elevenlabs-sfx-v3.mp3',
          ]);
        }
        if (knight && body.model === 'speridlabs/idol/max/turbo') {
          assert.equal(body.rig, true);
          assert.deepEqual(body.animations, ['walk', 'idle']);
        }
        const runId = 'job-' + (jobs.size + 1);
        jobs.set(runId, body.model);
        return ok({ runId });
      }
      case '/api/v1/audio/speech':
        if (slug === 'moon-scout') {
          speech.push(body);
          assert.equal(body.input, captain);
          return asset('face/captain.wav');
        }
        if (body.model === 'veed/clean-audio') {
          assert.equal(body.audio, files + '/voice.wav', 'missing source for voice isolation');
        }
        return ok({ url: files + '/audio' });
      case '/api/v1/audio/transcriptions':
        // HTTPS sources travel as JSON. Trimmed or extracted files and HTTP
        // loopback fixtures travel as bytes in a multipart upload.
        if (options.body instanceof FormData) {
          assert(body.file?.size > 0 && !Object.hasOwn(body, 'file_url'), 'missing transcription upload');
        } else {
          assert.equal(files, media);
          assert.equal(body.file_url, files + (slug === 'library/clean-voice-rescue' ? '/voice.wav' : '/audio'));
          assert(!Object.hasOwn(body, 'file'));
        }
        return ok({ transcription: 'A voice in the room.' });
      default:
        throw new Error('unexpected endpoint ' + pathname);
    }
  };
}

// Fill only empty media inputs through the public run interface.
// Keep the author's default text and published article inputs intact.
function mediaInputs(workflow, uploads = {}) {
  const inputs = {};
  for (const { key, kind, nodeId, field } of workflow.inputs) {
    if (!Object.hasOwn(samples, kind)) continue;
    const { fields } = workflow.graph.nodes.find(n => n.id === nodeId);
    if (!fields.url && needsReplayInput(fields, field, uploads[nodeId])) inputs[key] = uploads[nodeId] ?? inline[kind];
  }
  return inputs;
}

function checkJoin(graph, result, node, skipped) {
  const source = port => {
    const wire = graph.links.find(l => l.to.node === node.id && l.to.port === port);
    assert(wire, node.id + ' missing input ' + port);
    if (skipped?.has(wire.from.node)) return '';
    const value = result.nodes[wire.from.node].out[wire.from.port];
    assert.equal(typeof value, 'string', node.id + ' input ' + port);
    return value;
  };
  const separator = (node.fields.sep ?? ' ').replace(/\\n/g, '\n');
  const text = [source('a'), source('b')].filter(Boolean).join(separator);
  assert.equal(result.nodes[node.id].out.text, text, node.id + ' changed text or spacing');
}

// A choice or decision can override the stored model name at run time.
// Picture comparisons send both orders, so expect two requests for a pick.
function expectedModels(graph, result) {
  const models = [];
  for (const node of graph.nodes) {
    if (!node.fields?.model || node.type === 'mupload') continue;
    const selection = graph.links.find(l => l.to.node === node.id && l.to.port === 'model' && l.from.port === 'text');
    const id = selection ? result.nodes[selection.from.node].out.text : node.fields.model;
    models.push(id);
    if (node.type === 'decide' && node.fields.mode === 'pick') models.push(id);
  }
  return models;
}

// Try the first edit in the README. The three CLI checks cover the
// published defaults. Make sure every writer and the judge see the edit.
function oneSentence(graph) {
  const fields = id => graph.nodes.find(n => n.id === id).fields;
  const Guidance = 'Keep the reply to one sentence.';
  assert.notEqual(fields('guidance').text, Guidance);
  const brief = fields('context').text + '\n\n[GUIDANCE]\n' + Guidance + '\n\n[ORIGINAL]\n' + fields('draft').text;
  return {
    inputs: { Guidance },
    checkBrief(messages) {
      const content = messages.find(m => m.role === 'user').content;
      assert(content === brief || content.startsWith(brief + '\n\n[A]\n'), 'lost the Guidance edit');
    },
  };
}

async function replay(example) {
  if (example.slug !== 'workshop/candle-light') return runGraph(example);
  const { replayCandle } = await import('./lib/replay-candle.mjs');
  return replayCandle(js, example.graph, candle => runGraph(example, candle));
}

async function runGraph({ slug, graph }, candle) {
  const writer = slug === 'tutorial/choose-a-writer' ? technicalWriter(graph) : null;
  const calls = { models: [], heard: [], writer };
  const edit = slug === 'field/rocket-ride' ? changeScarf(graph) :
    slug === 'library/humanize-comment' || slug === 'field/five-writers' ? oneSentence(graph) : {};
  const pictures = referencePictures(slug, graph, edit.inputs);
  if (slug === 'moon-scout') Object.assign(calls, { chats: [], speech: [], portraits: [] });
  const fetch = provider(slug, calls, edit.checkBrief, media, pictures, candle?.answer ?? coder(graph, slug, calls)), codes = graph.nodes.some(codeStep);
  const workflow = Workflow.fromJSON(graph, {
    apiKey: 'test-only', baseUrl: api, fetch, catalog, quiet: true, circuitKit: candle?.kit,
    pollIntervals: { video: 1, model3d: 1, audio: 1 }, timeouts: { video: 8000, model3d: 8000 },
  });
  assert.deepEqual(workflow.warnings, []);
  const inputs = { ...mediaInputs(workflow, replayUploads(graph, media, pictures?.uploads)), ...edit.inputs };
  // Normal training alone can take three minutes, before the Game playtest.
  const lengthy = slug === 'moon-scout' || slug === 'workshop/tidal-glow';
  const result = await workflow.run(inputs, { timeoutMs: lengthy ? 360000 : 120000 });
  assert.deepEqual(result.errors, []);
  assert.equal(result.costUsd, 0);
  candle?.check(result);
  const listeners = graph.links.filter(l => l.to.port === 'audio').map(l =>
    graph.nodes.find(n => n.id === l.to.node)).filter(n => n.type === 'llm');
  const expected = {
    models: (writer?.models ?? expectedModels(graph, result)).sort(),
    heard: listeners.map(n => n.fields.model).sort(),
    skipped: writer?.skipped,
    answer: writer?.answer,
  };
  // A step that writes code asks its model again until it is done.
  const asked = list => codes ? [...new Set(list)] : list;
  assert.deepEqual(asked(calls.models.sort()), asked(expected.models), 'model requests or branch changed');
  assert.deepEqual(calls.heard.sort(), expected.heard, 'a chat step lost its audio input');
  const steps = graph.nodes.filter(n => n.type !== 'comment');
  for (const n of steps) {
    const step = result.nodes[n.id];
    checkReplayStep('JavaScript', n.id, step, expected.skipped);
    if (expected.skipped?.has(n.id)) continue;
    assert(Object.keys(step.out).length, n.id + ' produced no outputs');
    if (n.type === 'join') checkJoin(graph, result, n, expected.skipped);
  }
  if (writer) {
    assert.equal(result.nodes.n2.out.decision.branch, 'yes');
    assert.equal(result.get('Answer'), writer.answer);
  }
  if (slug === 'moon-scout') {
    const pilot = rehearsal('pirate');
    checkMessages(pilot.graph, calls.chats, calls.speech, calls.portraits, pilot.contract);
    assert.equal(result.nodes.line.out.text, captain);
    assert.match(result.nodes.sync.out.report, /Dialogue-guided/);
    const { audio, model, controls, cues } = result.nodes.sync.out;
    assert.deepEqual(JSON.parse(controls), json('face/captain.controls.json'));
    assert(Buffer.from(audio.split(',')[1], 'base64').equals(bytes('face/captain.wav')));
    assert(Buffer.from(model.split(',')[1], 'base64').equals(bytes('face/captain-speech.glb')));
    assert(JSON.parse(cues).mouthCues.some(c => c.value === 'mbp'));
  }
  if (slug === 'foxglove') {
    assert.equal(calls.models.length, 2);
    assert.deepEqual(JSON.parse(result.nodes.design.out.plan), portal.plan);
    assert.deepEqual(JSON.parse(result.nodes.spell.out.plan), portal.plan);
    assert.match(JSON.parse(result.nodes.world.out.plan).color, /^#[0-9a-f]{6}$/i);
    const model = Buffer.from(result.nodes.fox.out.model.split(',')[1], 'base64');
    assert.equal(model.toString('ascii', 0, 4), 'glTF');
    const gltf = JSON.parse(model.toString('utf8', 20, 20 + model.readUInt32LE(12)));
    assert.deepEqual(gltf.animations.map(a => a.name).sort(), ['Idle', 'Jump', 'Run']);
  }
  if (slug === 'toast-flip') {
    assert.equal(calls.models.length, 1);
    const model = Buffer.from(result.nodes.flip.out.model.split(',')[1], 'base64');
    assert(model.equals(bytes('motion/toast-flip/studio-flip.glb')), 'Saved flip differs from the scripted Patchling take');
    const { animation } = JSON.parse(result.nodes.poses.out.layout);
    assert.equal(animation.frames, 24);
    assert.equal(animation.clip, 'Toast Flip');
    assert(Math.abs(animation.duration - 2.4) < 0.0001);
    for (const id of ['film', 'pixels']) assert(result.nodes[id].out.video.startsWith('data:video/mp4;'));
  }
  checkWorkshopMotion(slug, calls, result);
  if (slug === 'workshop/tidal-glow') {
    assert.equal(calls.models.length, 3);
    const { jellyfish, dive } = result.nodes;
    assert.match(jellyfish.out.report, /^finished: every check holds/);
    assert.match(dive.out.report, /^finished: every check holds/);
    const { unpackGame } = await import(pathToFileURL(resolve(js, 'src/game-kit.mjs')));
    const { readTrained } = await import(pathToFileURL(resolve(js, 'src/trainnet/network.mjs')));
    const page = Buffer.from(dive.out.game.split(',')[1], 'base64').toString();
    const { networks, html } = unpackGame(page);
    assert(html.includes('kitNetwork.trained.make('));
    assert.deepEqual(readTrained(networks.trained), readTrained(jellyfish.out.network));
    assert(!Object.hasOwn(JSON.parse(networks.trained), 'source'));
  }
  assert(workflow.outputs.length, 'workflow has no result');
  for (const { key } of workflow.outputs) assert(result.get(key), 'missing result ' + key);
  if (compare && !codes) {
    const defaults = referencePictures(slug, graph);
    await replayRunners(graph, inline, expected, (record, files) =>
      provider(slug, { ...record, writer }, null, files, defaults), defaults?.uploads);
  }
  return { steps: steps.filter(n => result.nodes[n.id].status === 'done').length, requests: calls.models.length, codes };
}

if (recipes) {
  const { replayRecipes } = await import('./lib/replay-recipes.mjs');
  await replayRecipes({ Workflow, js, provider, expectedModels, catalog, slug });
} else {
  const fixtures = workflowFixtures();
  let steps = 0, requests = 0, writers = 0;
  for (const [i, example] of fixtures.entries()) {
    if (i && i % 50 === 0) console.log(`Replayed ${i}/${fixtures.length} workflows`);
    try {
      const counts = await replay(example);
      steps += counts.steps;
      requests += counts.requests;
      if (counts.codes) writers++;
    } catch (error) {
      const details = error.result?.errors?.map(e => e.nodeId + ': ' + e.message).join(', ');
      // A failed run can carry megabytes of media in its partial result.
      const reason = (details || error.stack || String(error)).slice(0, 3000);
      throw new Error(example.slug + ': ' + reason);
    }
  }
  console.log(`Replayed ${fixtures.length} workflows, ${steps} steps and ${requests} simulated model requests offline.`);
  if (compare) console.log(`Python and Rust matched model selection and audio wiring in ${fixtures.length - writers} workflows. ${writers} workflows that write code ran in JavaScript only.`);
}
assert.deepEqual(unexpected, []);

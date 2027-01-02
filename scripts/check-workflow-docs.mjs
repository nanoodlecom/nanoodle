#!/usr/bin/env node
// Exercise both local echo servers straight from the guide. No external calls.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { read, json } from './lib/workflow-catalog.mjs';
import { ENDPOINTS } from './lib/model-endpoints.mjs';
import { edits, changes } from './lib/practice.mjs';
import { nodeKinds } from './check-example-models.mjs';
import { terminalNodeCheck } from './play-engine.mjs';
import { snippets, greetingTutorial, foxTutorial, writerTutorial } from './lib/workflow-tutorial.mjs';

const { cli } = greetingTutorial();
foxTutorial();
writerTutorial();
const home = read('../guide/index.html');
const format = read('../guide/graph-format.html');
// Keep the editing instructions in sync with the canvas and the named
// connections. Retired menu labels can otherwise survive a regeneration.
for (const file of [
  'README.md', 'guide/index.html', 'guide/graph-format.html', 'guide/local-edits.html', 'guide/last-crossing.html',
  'guide/examples/index.html', 'examples/library/index.html', 'guide/field-notes/index.html',
  'guide/check-a-drawing.html', 'nanoodle-vs-n8n.html', 'nanoodle-vs-comfyui.html', 'comfyui-alternative.html',
]) {
  const text = read('../' + file);
  assert(text.includes('Outline'), file + ' missing outline instructions');
  assert.doesNotMatch(text, /(?:<(?:b|strong)>|\*\*)(?:Next|Previous|Overview|Connections|Start with [^*<]+)(?:<\/\w+>|\*\*)|step (?:menu|picker|list)\b/i, file);
}
// The README shows a completed local edit. Its labels and sample must stay
// available without a model call, including both wires shown in Outline.
const intro = read('../README.md').split('## Try one change')[0];
const rain = edits.find(e => e.slug === 'loop-a-soundtrack');
assert(intro.includes('https://nanoodle.com/#library=' + rain.slug + ')'));
assert(intro.includes('recipes/' + rain.slug + '.md)'));
assert(intro.includes('**Use sample**') && intro.includes('**Run**') && intro.includes('**Receives from**'));
const alt = intro.match(/!\[([^\]]+)\]\(docs\/readme-hero\.png\)/)?.[1];
assert(alt && readFileSync(new URL('../docs/readme-hero.png', import.meta.url)).readUInt32BE(0) === 0x89504e47);
const mix = rain.graph.nodes.find(n => n.id === rain.sink);
assert(mix.type === 'soundtrack' && mix.fields.loop && intro.includes('**' + mix.name + '**'));
for (const port of ['video', 'audio']) {
  const edge = rain.graph.links.find(l => l.to.node === mix.id && l.to.port === port);
  const input = rain.graph.nodes.find(n => n.id === edge.from.node);
  assert(rain.paths[input.id] && alt.includes(input.name), 'README soundtrack input ' + port);
}

const train = edits.find(e => e.slug === 'join-two-shots').graph;
for (const id of ['combine', 'cam-c']) {
  const { name } = train.nodes.find(n => n.id === id);
  assert(home.includes('<strong>' + name + '</strong>'), 'Guide should refer to ' + name);
}
assert(home.includes('<strong>Receives from</strong>') &&
  train.links.some(l => l.from.node === 'cam-c' && l.to.node === 'combine'), 'Two-camera input direction');
for (const section of ['greeting', 'choose-a-writer']) {
  const path = '/guide/graph-format#' + section;
  assert(format.includes('<h2 id="' + section + '">'), path);
  assert(home.includes('href="' + path + '"'), 'Guide link to ' + section);
  for (const file of ['README.md', 'llms.txt']) {
    assert(read('../' + file).includes('https://nanoodle.com' + path + ')'), file + ' link to ' + section);
  }
}
assert(home.includes('href="/guide/run-headless#render-3d"'));
const shares = read('../guide/share-links.html');
assert(shares.includes('href="/guide/run-headless#save-step"'));
assert(shares.includes('<samp>Copied without sample results.</samp>'));
assert(shares.includes('id="missing-example"'));
for (const link of ['/examples/library/', '/guide/field-notes/']) {
  assert(shares.includes('href="' + link + '"'), 'Missing list of examples at ' + link);
}
for (const label of ['3 steps', 'Second text', 'Combined text', 'Greeting', 'My apps',
  'Include sample results', 'Keep the preview image in the link', 'Copy', 'Export', 'da.gd', 'Portable link', 'Try again']) {
  assert(shares.includes('<strong>' + label + '</strong>'), 'Missing app instruction for ' + label);
}
// The Agent button, examples and installation snippets use one tested release.
const version = '0.43.3';
const runner = 'npx nanoodle@' + version;
const player = read('../play.html');
// The CLI also accepts Depth Shift, which is absent from the editor palette.
const hidesNode = terminalNodeCheck(player);
const registered = new Set([...Object.keys(nodeKinds(read('../index.html'))), 'depthshift']);
const faceSteps = ['facerig', 'lipsync3d', 'voicenet'];
const hostedTypes = 72, localOnly = ['trainnet'];
// A hosted Circuit or Case also needs the operator's kit.
const circuitSteps = ['circuit', 'case', 'program'];
assert.equal(registered.size, hostedTypes + localOnly.length, 'Review the command checks for any new node types');
for (const type of localOnly) assert(registered.has(type), 'Missing local-only step ' + type);
const circuits = cli.split('id="circuit-kit"')[1]?.split('<h3')[0];
for (const type of circuitSteps) {
  assert(registered.has(type) && circuits?.includes('<code>' + type + '</code>'), 'Missing circuit guidance for ' + type);
}
for (const term of ['/examples/hardware/candle-light.json', 'JavaScript 0.42.0+', 'NANOODLE_CIRCUIT_KIT', 'sandbox', 'NOT AS ASKED',
  'NOT FULLY CHECKED', 'NOT COMPARED', 'NOT FINISHED', 'Nobody has built a board', 'jlcsearch.tscircuit.com',
  'Python and Rust do not run these steps', 'nanoodle-mcp 0.28.0', 'server declines the quote', 'without executing it']) {
  assert(circuits.includes(term), 'Missing circuit guidance for ' + term);
}
const training = cli.split('id="train-network"')[1]?.split('<h3')[0];
for (const term of ['<code>trainnet</code>', 'JavaScript 0.43.0+', 'Python 0.29.1+', 'Rust 0.24.1+', 'Hosted MCP', 'kitNetwork.trained.make', '32 × 32',
  '/#example=tidal-glow', '/examples/tidal-glow/tidal-glow.json']) {
  assert(training?.includes(term), 'Missing Train Network guidance for ' + term);
}
const networks = ['collisionnet','effectsnet','steeringnet','voicenet'];
const networkGuide = cli.split('id="game-networks"')[1]?.split('<h3')[0];
for (const type of networks) {
  assert(registered.has(type) && networkGuide?.includes('<code>' + type + '</code>'), 'Missing game network guidance for ' + type);
  assert(networkGuide.includes('kitNetwork.' + type.slice(0,-3) + '('));
}
for (const term of ['JavaScript 0.36.1+', 'Python 0.23.1+', 'Rust 0.17.1+', 'JavaScript 0.37.0+', 'Python 0.24.0+', 'Rust 0.18.0+', 'JavaScript 0.38.0+', 'Python 0.25.0+', 'Rust 0.20.0+', 'JavaScript 0.39.0+', 'Python 0.26.0+', 'Rust 0.21.0+', 'JavaScript 0.41.0+', 'Python 0.28.0+', 'Rust 0.23.0+', 'starport-radio/compare/', 'window.kitNetwork', 'axis-aligned box', 'dt - hit.time', 'model credit'])
  assert(networkGuide?.includes(term), 'Missing game network requirement ' + term);
const makers = cli.split('id="asset-makers"')[1]?.split('<h3')[0];
// The deploy excludes README files. Link to the published guide from the workshop.
assert(read('atelier/index.html').includes('href="/guide/run-headless#asset-makers"'));
for (const type of ['build3d','spellforge','livingworlds','artdirector']) {
  assert(registered.has(type) && makers?.includes('<code>' + type + '</code>'), 'Missing maker guidance for ' + type);
}
for (const term of ['JavaScript 0.34.0+', 'Python 0.21.0+', 'Rust 0.15.0+', 'three paid steps', runner + ' run trio-local.json']) {
  assert(makers.includes(term), 'Missing game asset runner guidance for ' + term);
}
const faceGuide = cli.split('id="face-rig"')[1]?.split('<h3')[0];
for (const type of faceSteps) {
  assert(registered.has(type) && faceGuide?.includes('<code>' + type + '</code>'), 'Missing face step ' + type);
}
for (const term of [runner, 'voice-local.json', 'voice-game.json', 'pip-dialogue.json', 'pip-dialogue-local.json', 'mode=game',
  'moon-scout/workflow/', 'starport-radio/', 'starport-radio.json', 'Python 0.29.2', 'Rust 0.24.2', 'pip-local.json', 'pip-upload.json', 'Game model'])
  assert(faceGuide?.includes(term), 'Missing face guidance for ' + term);
assert(player.includes('const runner = "' + runner + '"'));
assert(networkGuide.includes(runner + ' --version'));
assert(read('../llms.txt').includes(runner));
assert(registered.has('animated'));
for (const type of ['skeleton', 'localskeleton', 'moveset']) assert(registered.has(type));
const humanoid = cli.split('id="humanoid"')[1].split('</h3>')[1].split('<h3')[0];
for (const term of ['0.36.1', '0.23.1', '0.17.1', '192', '<code>localskeleton</code>', 'fit-locally.noodle-graph.json', 'Agent', 'sandbox']) {
  assert(humanoid.includes(term), 'Missing humanoid guidance for ' + term);
}
for (const type of [...registered, 'particlemorph', 'inktransition', 'audio', 'decide-branch']) {
  assert(!hidesNode({ type }), 'Missing terminal runner for ' + type);
}
for (const type of ['never-seen', 'constructor']) assert(hidesNode({ type }), 'Unknown step ' + type);
const action = cli.split('id="github-actions"')[1].split('</section>')[0];
assert.deepEqual(snippets(action), [
  '- uses: nanoodlecom/run-noodle-action@v1.3.0\n  with:\n    graph: greeting.json\n    nanoodle-version: "' + version + '"',
]);
assert(action.includes('v1.1.0 or later, omit <code>api-key</code>'));
const inputs = action.split('v1.2.0 or later')[1];
for (const name of ['save-step', 'catalog', 'video-models']) {
  assert(inputs?.includes('<code>' + name + '</code>'), 'Missing Action input ' + name);
}
const setup = cli.split('id="current-runner"')[1].split('</section>')[0];
const chatSettings = cli.split('id="chat-settings"')[1]?.split('</section>')[0];
assert(chatSettings?.includes('href="https://api.nano-gpt.com' + ENDPOINTS.chat + '"'));
for (const part of ['data', 'chat', '--catalog models.json']) assert(chatSettings.includes('<code>' + part + '</code>'));
const app = cli.split('id="app-command"')[1].split('</section>')[0];
const requirements = cli.split('id="media-runner"')[1].split('<h2')[0];
assert.deepEqual(snippets(setup), [
  'npm install --no-save nanoodle@' + version,
  'python -m pip install "nanoodle[render3d]==0.29.2"',
  'cargo install nanoodle --locked --version 0.24.2',
]);
assert(setup.includes('href="https://docs.rs/crate/nanoodle/0.24.2">Rust 0.24.2</a>'));
assert(cli.includes('<code>.noodle</code>') && cli.includes('<code>.json</code>'));
assert(cli.includes('npx nanoodle -- run posters.json --input "Shared test brief=@brief.txt" --env-file .env'));
assert(setup.includes('href="https://github.com/nanoodlecom/nanoodle-py/releases/tag/v0.29.2">Python 0.29.2</a>'));
const gameAssets = cli.split('id="game-assets"')[1]?.split('<h3')[0];
for (const term of ['window.artInfo', 'kitSprite', 'artInfo.image.animation.durations', 'kit3d.bounds',
  'artInfo.model.clips', 'artInfo.audio.cues', 'artInfo.video.changes', 'sheet']) {
  assert(gameAssets?.includes(term), 'Missing Game asset guidance for ' + term);
}
const patchling = cli.split('id="patchling"')[1].split('<h3')[0];
for (const term of ['JavaScript 0.27.0+', 'Python 0.16.0+', 'Rust 0.10.0+', 'sandbox', 'temporary path',
  'Chrome on Linux', 'JavaScript 0.29.0+', 'Python 0.16.1+', 'Rust 0.10.1+']) {
  assert(patchling.includes(term), 'Missing Patchling guidance for ' + term);
}
const animated = cli.split('id="animated"')[1]?.split('<h3')[0];
for (const term of ['animate-a-knight.noodle-graph.json', '<code>mesh</code>', 'JavaScript 0.30.0+',
  'Python 0.17.0+', 'Rust 0.11.0+', '<code>sheet</code>', '<code>report</code>']) {
  assert(animated?.includes(term), 'Missing Animated guidance for ' + term);
}
assert(snippets(app).includes(runner + ' inspect "$link"'));
assert.deepEqual([...new Set(player.match(/npx nanoodle\b(?:@[\w.-]+)?/g))], [runner], 'Keep the app and guide in sync');
// The browser smoke scripts copy real Agent commands. Check their release
// pins here too, before a slower video journey encounters a stale assertion.
for (const test of ['lib/player-guidance', 'lib/transition-smoke', 'face/browser', 'check-agent-mesh']) {
  const pins = read('../scripts/' + test + '.mjs').match(/npx nanoodle@[\w.-]+/g);
  assert.deepEqual([...new Set(pins)], [runner], 'Keep ' + test + ' in sync with the Agent command');
}
assert(player.includes('href="/guide/run-headless#media-runner"'));
assert(requirements.includes('href="https://github.com/nanoodlecom/nanoodle-js/releases/tag/v' + version + '"'));
assert(requirements.includes('href="#animated">Animated</a> require the browser sandbox'));
assert(requirements.includes('href="#circuit-kit">Circuit and Case</a> also need the circuit kit') && player.includes('href="/guide/run-headless#circuit-kit"'));
for (const term of [runner, 'ffmpeg', 'ffprobe', 'Chromium', 'NANOODLE_CHROME', 'Motion Director', 'example.invalid', 'model3d', 'depthshift']) {
  assert(requirements.includes(term), 'Missing runner requirement ' + term);
}
const hosted = cli.split('id="hosted-mcp"')[1].split('id="hosted-inputs"')[0];
for (const term of ['href="#game-assets"', '0.18.1 or later', 'href="#asset-makers"', 'nanoodle-mcp 0.28.0 or later',
  hostedTypes + ' of the ' + registered.size + ' executor', 'href="#circuit-kit">Circuit, Case and Program', '0.23.0 supports 69',
  'local stdio for Train Network', '<code>trained</code>', ...localOnly.map(type => '<code>' + type + '</code>'),
  'href="#humanoid">Local Skeleton, Skeleton and Moveset', 'href="#game-networks">Collision, Effects, Steering and Voice',
  'including Animated, Face Rig and Lip Sync 3D', '0.17.0', '0.16.0', '0.16.1']) {
  assert(hosted.includes(term), 'Missing hosted workflow guidance for ' + term);
}
const hostedInputs = cli.split('id="hosted-inputs"')[1].split('<h3')[0];
for (const term of ['0.16.2', 'hosted-execution.md#speech-samples', 'voiceSample', 'required', 'delivery', 'tts.audio',
  '0.16.3', 'hosted-execution.md#multiple-views-of-one-object', 'image2']) {
  assert(hostedInputs.includes(term), 'Missing hosted input guidance for ' + term);
}
const index = read('../llms.txt');
assert(index.includes(runner) && index.includes('https://nanoodle.com/guide/run-headless#media-runner'));
for (const [file, text] of [['app', player], ['guide', cli], ['index', index]]) {
  assert(!/nanoodle-(?:js|py)\/archive\/|npx --package=/.test(text), file + ' refers to an obsolete archive');
}
// The browser and the three CLI tests rerun the same edits. Keep the
// commands, downloads and expected results readers see in sync with them.
const lessons = read('../guide/local-edits.html');
assert(home.includes('href="/guide/local-edits"'));
assert(cli.includes('href="/guide/local-edits"'));
for (const file of ['README.md','llms.txt']) {
  assert(read('../' + file).includes('https://nanoodle.com/guide/local-edits)'), file + ' link to local edits');
}
const folders = {
  'join-two-shots':['both','trimmed'],
  'inspect-four-frames':['stills','backward'],
  'save-a-sound-bite':['short','sentence'],
  'loop-a-soundtrack':['loop','quiet'],
  'score-three-scenes':['score','all-frames'],
};
for (const { slug, file, paths, graph, sink, kind, expected, copy, frames, preview } of edits) {
  const [first, second] = folders[slug];
  assert(lessons.includes('href="#' + slug + '"'));
  assert(lessons.includes('href="/guide/field-notes/#' + copy.practice.story + '"'));
  const page = lessons.split('<h2 id="' + slug + '">')[1].split('</section>')[0];
  const name = graph.nodes.find(n => n.id === sink).name;
  assert(page.includes('href="/#library=' + slug + '"'));
  assert(page.includes('<strong>' + name + '</strong>'));
  for (const path of ['examples/' + file, ...Object.values(paths)]) assert(page.includes('href="/' + path + '" download'));
  const run = ' run ' + file.split('/').pop() + Object.entries(paths).map(([id, path]) =>
    ' --input ' + id + (path.endsWith('.mp3') ? '.audio' : '.video') + '=@' + path.split('/').pop()).join('');
  const replacement = Object.entries(changes[slug].set).map(pair => '--set ' + pair.join('=')).join(' ');
  assert.deepEqual(snippets(page), [
    'npx nanoodle' + run + ' --out ./' + first,
    'python -m nanoodle' + run + ' --out ./' + first,
    replacement + ' --out ./' + second,
  ], slug + ' terminal instructions');
  if (kind === 'images') {
    for (const command of ['npx nanoodle', 'python -m nanoodle']) {
      assert(page.includes('<code>' + command + ' inspect inspect-four-frames.json</code>'));
    }
    assert(page.includes('href="/guide/run-headless#current-runner"'));
    assert(page.includes('frames.stride'));
    const pictures = [...page.matchAll(/src="\/guide\/lighthouse-(\d+)\.jpg" alt="[^"]+"/g)];
    assert.deepEqual(pictures.map(m => Number(m[1])), Array.from({length:expected}, (_, i) => i));
    assert.equal(changes[slug].expected, 3);
  } else if (kind === 'video') {
    const path = '/examples/gallery/local-edits/' + preview;
    assert(page.includes('poster="' + path + '.jpg"'));
    assert(page.includes('<source src="' + path + '.mp4" type="video/mp4">'));
    assert(page.includes('src="' + path + '.en.vtt"'));
    assert(read('..' + path + '.en.vtt').startsWith('WEBVTT'));
    if (sink !== 'mix') {
      assert(page.includes(String(frames)));
      assert(page.includes(String(changes[slug].frames)));
    }
  } else {
    for (const [take, seconds] of [['cut', expected], ['sentence', changes[slug].expected]]) {
      const path = '/guide/train-' + take + '.wav';
      assert(page.includes('src="' + path + '"'));
      const audio = readFileSync(new URL('..' + path, import.meta.url));
      assert.equal(audio.toString('ascii', 0, 4), 'RIFF');
      assert.equal(audio.toString('ascii', 8, 12), 'WAVE');
      assert.equal((audio.length - 44) / audio.readUInt32LE(28), seconds);
    }
  }
}
assert(format.includes('<samp>Hello, reader!</samp>'));
// The article's original six-second run stays separate from the smaller
// workflow whose eight frames are shown in the guide, including the rear.
const kettle = json('field-notes/seed3d-kettle.json').nodes.find(n => n.type === 'render3d');
const { duration, fps, turntable, width, height, azimuth } = kettle.fields;
assert.deepEqual([duration, fps, turntable, width, height, azimuth].map(Number), [2, 4, 315, 360, 360, 0]);
const images = ['fox-35', 'fox-125', 'kettle-views'].map((name, i) => {
  const bytes = readFileSync(new URL('../guide/' + name + '.png', import.meta.url));
  assert(cli.includes('src="/guide/' + name + '.png" alt="'));
  assert.equal(bytes.toString('hex', 0, 8), '89504e470d0a1a0a', name);
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], i < 2 ? [320, 320] : [1440, 720], name);
  return bytes;
});
assert(!images[0].equals(images[1]), 'The camera angles should show different views');
const endpoint = read('../guide/custom-endpoint.html');
const sample = json('teaching/custom-endpoint.json');
const fields = type => sample.nodes.find(n => n.type === type).fields;
assert.match(endpoint, /href="\/#example=custom-endpoint"/);
assert.deepEqual(fields('endpoint'), { url: 'https://httpbingo.org', mode: 'json' });
assert.deepEqual(fields('choice'), { options: '/post\n/anything', selected: '/post' });
assert.match(fields('text').text, /umbrella/i);
for (const [file, slug, brief] of [['song', 'sing', 'Song idea'], ['posters', 'image-model-arena', 'Shared test brief']]) {
  const path = 'gallery/' + slug + '/workflow.json';
  assert(cli.includes('href="/examples/' + path + '" download="' + file + '.json"'));
  assert(cli.includes('--input "' + brief + '='));
  const nodes = json(path).nodes;
  assert(nodes.some(n => n.name === brief && n.type === 'text'));
  if (file === 'posters') {
    assert.equal(nodes.filter(n => n.type === 'image').length, 4);
    assert(nodes.some(n => n.name === 'Contender 1' && n.id === 'n3' && n.fields.size));
  }
}

const [node, python] = snippets(endpoint);
// Keep the printed server code unchanged except for assigning and reporting
// a free port. Never send a request to an existing service on the user's port.
const listen = '.listen(8787, "127.0.0.1");';
const serve = 'HTTPServer(("127.0.0.1", 8787), Echo).serve_forever()';
assert(node.includes(listen) && python.includes(serve));
for (const [exe, args] of [
  [process.execPath, ['--input-type=module', '-e', node.replace(listen,
    '.listen(0, "127.0.0.1", function () { console.log(this.address().port); });')]],
  [process.env.PYTHON || 'python3', ['-I', '-c', python.replace(serve,
    'server = HTTPServer(("127.0.0.1", 0), Echo)\nprint(server.server_port, flush=True)\nserver.serve_forever()')]],
]) {
  const server = spawn(exe, args, { stdio: ['ignore', 'pipe', 'inherit'], env: { PATH: process.env.PATH } });
  const done = once(server, 'exit');
  const limit = setTimeout(() => server.kill(), 20000);
  try {
    const first = await Promise.race([once(server.stdout, 'data'), done.then(() => assert.fail('Server exited before listening'))]);
    const port = Number(first[0]);
    assert(Number.isInteger(port) && port > 0 && port <= 65535, 'Server failed to report its port');
    const origin = 'https://nanoodle.com';
    const url = 'http://127.0.0.1:' + port + '/v1/chat/completions';
    async function send(body, status) {
      const r = await fetch(url, {
        method: body === undefined ? 'OPTIONS' : 'POST', body,
        headers: { Origin: origin, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(5000),
      });
      assert.equal(r.status, status);
      assert.equal(r.headers.get('access-control-allow-origin'), origin);
      assert.match(r.headers.get('access-control-allow-headers'), /content-type/i);
      assert.match(r.headers.get('access-control-allow-methods'), /POST/);
      return r.text();
    }
    await send(undefined, 204);
    for (const malformed of ['{', 'null', '{}', '{"messages":[]}', '{"messages":[{"content":3}]}']) await send(malformed, 400);
    await send('X'.repeat(65537), 413);
    for (const content of ['umbrella', '旅の傘 ☂️']) {
      const reply = await send(JSON.stringify({ messages: [{ content: 'earlier' }, { role: 'user', content }] }), 200);
      assert.deepEqual(JSON.parse(reply), { choices: [{ message: { content: 'echo: ' + content } }] });
    }
  } finally {
    clearTimeout(limit);
    if (server.pid) server.kill();
    await done;
  }
}
console.log('Greeting, fox, video frames, audio cuts, three writers, editor links, CLI downloads and both echo servers checked.');

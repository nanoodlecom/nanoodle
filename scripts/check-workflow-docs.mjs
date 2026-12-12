#!/usr/bin/env node
// Exercise both local echo servers straight from the guide. No external calls.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { read, json } from './lib/workflow-catalog.mjs';
import { snippets, greetingTutorial, foxTutorial, writerTutorial } from './lib/workflow-tutorial.mjs';

const { cli } = greetingTutorial();
foxTutorial();
writerTutorial();
const home = read('../guide/index.html');
const format = read('../guide/graph-format.html');
for (const section of ['greeting', 'choose-a-writer']) {
  const path = '/guide/graph-format#' + section;
  assert(format.includes('<h2 id="' + section + '">'), path);
  assert(home.includes('href="' + path + '"'), 'Guide link to ' + section);
  for (const file of ['README.md', 'llms.txt']) {
    assert(read('../' + file).includes('https://nanoodle.com' + path + ')'), file + ' link to ' + section);
  }
}
assert(home.includes('href="/guide/run-headless#render-3d"'));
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
console.log('Greeting, fox, three writers, editor links, CLI downloads and JavaScript and Python echo servers checked.');

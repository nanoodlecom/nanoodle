import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { read, json } from './workflow-catalog.mjs';

export function snippets(page) {
  return Array.from(page.matchAll(/<pre><code>([\s\S]+?)<\/code><\/pre>/g), ([, body]) =>
    body.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));
}

// Validate both halves of the tutorial before passing either to an executor.
// The only workflow these checks may run is the local three-step greeting.
export function greetingTutorial() {
  const greeting = json('../guide/greeting.json');
  assert.deepEqual(greeting.nodes.map(n => [n.id, n.type, n.fields]), [
    ['n1', 'text', { text: 'Hello' }], ['n2', 'text', { text: 'world!' }], ['n3', 'join', { sep: ', ' }],
  ]);
  const format = read('../guide/graph-format.html');
  const cli = read('../guide/run-headless.html');
  assert.deepEqual(JSON.parse(snippets(format)[0]), greeting, 'JSON in the format guide differs from the download');
  const [link, also] = [cli, format].map(page => {
    assert.match(page, /href="\/guide\/greeting\.json" download/);
    const [, url, payload] = page.match(/href="(https:\/\/nanoodle\.com\/#g=([\w-]+))"/);
    const raw = gunzipSync(Buffer.from(payload, 'base64url'), { maxOutputLength: 65536 });
    assert.deepEqual(JSON.parse(raw), greeting, 'The shared greeting must match the file');
    return url;
  });
  assert.equal(link, also);
  return { greeting, link, cli };
}

#!/usr/bin/env node
// All game code is local. The two immutable video files use the same
// first-party media host as the story, which supports seeking by byte range.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const game = read('grimpack-v2/index.html');
const film = read('grimpack-v2/v2/index.html');
const origin = 'https://media.nanoodle.com/subnano/2026-12-14-grimpack-v2/';
const movies = [origin + 'launch.mp4', origin + 'play/v2/grimpack-v2.webm'];
assert.match(game, /id="nano-credit" href="https:\/\/nanoodle\.com\/#field=grimpack-v2"/);
assert.match(game, /id="btn-trailer"[^>]*href="v2\/"/);
assert.match(film, /<video\b[^>]*preload="none"/);
assert.match(film, /class="seed" href="\.\.\/\?mode=vigil&amp;seed=255"/);
assert.deepEqual(Array.from(film.matchAll(/<source\b[^>]*src="([^"]+)"/g), m => m[1]), movies);
// The gallery is on the media host. Both the normal exit from a replay
// and the recovery path must return there with the selected fight.
const study = origin + 'play/ashglass/fights.html';
assert(read('grimpack-v2/ashglass/handoff.mjs').includes("location.replace('" + study + "'"));
assert(read('grimpack-v2/game-v2.js').includes('location.replace("' + study + '#"'));
assert(film.includes('href="score.noodle-graph.json" download="grimpack-v2-score.noodle-graph.json"'));
assert(film.includes('three paid audio requests'));
const score = JSON.parse(read('grimpack-v2/v2/score.noodle-graph.json'));
assert.equal(score.nodes.filter(n => n.type === 'music').length, 3);
assert(!/<a\b[^>]*href="https?:[^>]*\bdownload\b/i.test(film), 'Cross-origin downloads can open in the tab');
assert(film.includes('href="' + origin + 'play/v2/grimpack-v2.mp4" target="_blank" rel="noopener"'));
const headers = read('_headers');
const policy = headers.split('\n/grimpack-v2/*\n')[1].split('\n')[0];
assert.match(policy, /script-src 'self';/);
assert.match(policy, /connect-src 'self';/);
assert.deepEqual(policy.match(/media-src ([^;]+)/)[1].split(' ').filter(v => v.startsWith('https:')), movies);
assert.equal(read('grimpack-v2/v2/grimpack-v2.en.vtt').match(/-->/g).length, 18);

// An ordinary link from the Subnano article must download the portable
// graph without navigating away from the story into a JSON viewer.
const file = 'grimpack-v2.noodle-graph.json';
const attachment = headers.split(`\n/grimpack-v2/${file}\n`)[1]?.split('\n\n')[0];
assert(attachment?.includes(`Content-Disposition: attachment; filename="${file}"`),
  'Serve the portable GRIMPACK workflow as an attachment');
const graph = JSON.parse(read('grimpack-v2/' + file));
for (const [id, field, digest] of [
  ['actor', 'model', 'f13d187609e06131ea206ba720d3ff653c5078af27cf9bfc15b99291694786ae'],
  ['glass', 'image', 'f2d94c259878272b12bbb9c41cb85953a43e007a470d24736c6308886aa6be8b']
]) {
  const data = graph.nodes.find(n => n.id === id).fields[field];
  assert.match(data, /^data:(model\/gltf-binary|image\/png);base64,/);
  assert.equal(createHash('sha256').update(Buffer.from(data.split(',')[1], 'base64')).digest('hex'), digest);
}
console.log('Verified game credit, replays, trailer, score, route policy, captions, opening draw link and portable knight.');

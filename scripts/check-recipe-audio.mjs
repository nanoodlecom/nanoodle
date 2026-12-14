#!/usr/bin/env node
// The CLI recipe replay must check the recording, not just the file extension.
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkRecordings } from './lib/replay-recipes.mjs';

const folder = mkdtempSync(join(tmpdir(), 'recipe-audio-'));
try {
  const pair = (id, type, model) => ({
    nodes: [{ id, type }, { id: id + '-chat', type: 'llm', fields: { model } }],
    link: { from: { node: id, port: 'audio' }, to: { node: id + '-chat', port: 'audio' } },
  });
  const pairs = [pair('raw', 'extractaudio', 'first'), pair('short', 'trim', 'second'), pair('song', 'music', 'music')];
  const graph = { nodes: pairs.flatMap(p => p.nodes), links: pairs.map(p => p.link) };
  const sample = new URL('../guide/train-sentence.wav', import.meta.url);
  const cut = new URL('../guide/train-cut.wav', import.meta.url);
  const path = id => join(folder, 'step-' + id + '.wav');
  copyFileSync(sample, path('raw'));
  copyFileSync(cut, path('short'));
  const heard = ['music', 'second', 'first'];
  const wav = [{ model: 'second', data: readFileSync(cut, 'base64') },
    { model: 'first', data: readFileSync(sample, 'base64') }];
  const check = (recordings = wav, models = heard) => checkRecordings(graph, { heard: [...models], wav: recordings }, folder);
  check();
  assert.throws(() => check(wav, heard.slice(1)), /lost its audio input/);
  assert.throws(() => check(wav.slice(1)), /different WAV/);
  assert.throws(() => check([...wav, wav[0]]), /different WAV/);
  assert.throws(() => check([{ ...wav[0], data: wav[1].data }, wav[1]]), /different WAV/);
  assert.throws(() => check([{ ...wav[0], model: 'music' }, wav[1]]), /different WAV/);
  writeFileSync(path('raw'), Buffer.alloc(1024));
  assert.throws(() => check(), /Invalid recording/);
  console.log('Recipe listeners match the saved recording and model, including extracted and trimmed audio.');
} finally {
  rmSync(folder, { recursive: true, force: true });
}

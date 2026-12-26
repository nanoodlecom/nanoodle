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
  // Six 24 kHz stereo frames downmix to [8, 2, -9, -8, 20, 40].
  // Sampling every 1.5 frames gives [8, -3.5, -8, 30] before rounding.
  const pcm = (rate, channels, samples) => {
    const bytes = Buffer.alloc(44 + samples.length * 2);
    readFileSync(sample).copy(bytes, 0, 0, 44);
    bytes.writeUInt32LE(bytes.length - 8, 4);
    bytes.writeUInt16LE(channels, 22);
    bytes.writeUInt32LE(rate, 24);
    bytes.writeUInt32LE(rate * 2 * channels, 28);
    bytes.writeUInt16LE(2 * channels, 32);
    bytes.writeUInt32LE(samples.length * 2, 40);
    samples.forEach((value, i) => bytes.writeInt16LE(value, 44 + 2 * i));
    return bytes;
  };
  const master = pcm(24000, 2, [10, 6, 1, 3, -8, -10, -9, -7, 18, 22, 41, 39]);
  writeFileSync(path('raw'), master);
  const sent = data => check([wav[0], { ...wav[1], data: data.toString('base64') }]);
  sent(pcm(16000, 1, [8, -3, -8, 30]));
  assert.throws(() => sent(pcm(16000, 1, [8, -4, -8, 30])), /different WAV/);
  assert.throws(() => sent(master), /different WAV/);
  writeFileSync(path('raw'), Buffer.alloc(1024));
  assert.throws(() => check(), /Invalid recording/);
  console.log('Recipe listeners match the saved recording and model, including extracted and trimmed audio.');
} finally {
  rmSync(folder, { recursive: true, force: true });
}

#!/usr/bin/env node
// A human reviews the words, images and cue timing. Pin those recordings
// and make a missing take, broken transcript or overlong track a CI failure.
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { archivedGallery, root, samples, reruns, briefRecordings } from './lib/workflow-catalog.mjs';
import { recordings, localPreviews, readCues, recordingNotes } from './lib/recording-notes.mjs';

const dir = join(root, 'gallery');
const media = [...samples, ...Object.values(reruns), ...archivedGallery.map(a => a.sample)].flatMap(s => [s, ...(s.alternates || [])])
  .flatMap(take => take.outputs.filter(o => ['audio', 'video'].includes(o.kind)));
assert(media.length);
media.push(...localPreviews, ...briefRecordings);
assert.deepEqual(Object.keys(recordings).sort(), media.map(o => o.src).sort(), 'Match every recording to exactly one note');
const tracks = new Set();
const probe = spawnSync('ffprobe', ['-version']).status === 0;
if (!probe) {
  assert(!process.env.CI, 'Install ffprobe to check caption timing in CI');
  console.warn('⊘ Install ffprobe to compare caption timing with audio and video streams');
}
for (const output of media) {
  const { src, kind, sha256 } = output;
  const path = join(dir, src);
  const note = recordings[src];
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), sha256, src + ' changed. Review the recording notes and timing');
  const { track, notes } = recordingNotes(output);
  assert(notes && Boolean(track) === (note.kind !== 'silent'), src);
  let end = 0;
  if (note.captions) {
    assert(note.captions.startsWith(src.split('/')[0] + '/'), src + ' links to another project');
    tracks.add(note.captions);
    end = readCues(note.captions).at(-1).end;
  }
  if (!probe) continue;
  const info = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries',
    'format=duration:stream=codec_type,duration', '-of', 'json', path], {encoding: 'utf8'}));
  const audio = info.streams.find(s => s.codec_type === 'audio');
  const video = info.streams.find(s => s.codec_type === 'video');
  assert.equal(Boolean(audio), note.kind !== 'silent', src + ' sound');
  assert.equal(Boolean(video), kind === 'video', src + ' picture');
  assert(info.format.duration > 0, src);
  if (audio) {
    const duration = Math.min(Number(audio.duration), Number(info.format.duration));
    assert(end <= Math.round(duration * 1000), src + ' captions run past the recording');
  }
}
const files = readdirSync(dir, {recursive:true}).filter(f => f.endsWith('.vtt')).map(f => f.replaceAll('\\', '/'));
assert.deepEqual(files.sort(), [...tracks].sort(), 'Unused or missing WebVTT');
console.log(`✓ ${media.length} recording notes and ${tracks.size} English caption files checked`);

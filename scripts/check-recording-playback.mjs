#!/usr/bin/env node
// Exercise the same playback check as the real browsers. Advance a private
// clock instead of waiting 15 seconds for each deliberately broken player.
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { checkPlayback } from './lib/recording-check.mjs';

async function check(mode) {
  let now = 0, time = 0.12, finishRewind;
  const media = Object.assign(new EventTarget(), {
    controls: true, src: 'data:video/mp4;base64,AA==', readyState: 4, paused: false,
    tagName: 'VIDEO', videoWidth: 1280, videoHeight: 720, duration: 5,
    seekable: { length: 1, start: () => 0 },
    pause() { this.paused = true; this.dispatchEvent(new Event('pause')); },
    async play() {
      if (mode === 'denied') throw new Error('Playback denied');
      if (mode === 'pending') return new Promise(() => {});
      if (mode === 'resume') finishRewind();
      this.paused = false;
    },
  });
  let frame;
  if (mode === 'audio') {
    media.tagName = 'AUDIO';
    media.requestVideoFrameCallback = () => assert.fail('Audio has no video frames');
  } else if (mode.startsWith('frame-')) {
    media.requestVideoFrameCallback = fn => { frame = fn; return 1; };
    media.cancelVideoFrameCallback = () => { frame = undefined; };
  }
  Object.defineProperty(media, 'currentTime', {
    get: () => time,
    set(value) {
      time = value; // The getter can reflect the target before a seek completes.
      media.seeking = true;
      const finish = () => {
        media.seeking = false;
        media.dispatchEvent(new Event('seeked'));
      };
      if (value > 0) return finish();
      finishRewind = finish;
      if (mode === 'resume' || mode === 'stuck') return;
      if (mode === 'missed') time = 3.5;
      if (mode === 'lead-in') time = 0.083;
      finish();
    },
  });
  const run = runInNewContext('(' + checkPlayback.toString() + ')', {
    performance: { now: () => now },
    setTimeout(fn, ms) {
      now += ms;
      if (!media.paused && !media.seeking && !(finishRewind && mode === 'frozen')) time += ms / 1000;
      // The clock can advance without a picture, or present a pre-seek frame.
      if (frame && mode !== 'frame-missing') {
        const render = frame;
        frame = undefined;
        render(now, { mediaTime: mode === 'frame-stale' && time >= 3.5 ? 0.12 : time });
      }
      queueMicrotask(fn);
    },
  });
  return run(media, mode);
}

for (const mode of ['normal', 'lead-in', 'resume', 'audio', 'frame-ok']) assert.equal(await check(mode), mode);
for (const mode of ['missed', 'stuck', 'pending', 'frozen']) {
  await assert.rejects(check(mode), /failed at (rewind|replay)/, mode);
}
await assert.rejects(check('denied'), /Playback denied/);
await assert.rejects(check('frame-missing'), /failed at first play/);
await assert.rejects(check('frame-stale'), /failed at seek/);
console.log('✓ Playback requires a completed rewind, successful Play and a moving clock.');

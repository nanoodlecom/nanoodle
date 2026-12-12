// One plain-text WebVTT file supplies both the native caption track and
// the readable transcript. Render it at build time, even for audio-only
// recordings and browsers that don't expose a captions menu.
import assert from 'node:assert/strict';
import { json, read } from './workflow-catalog.mjs';

export const recordings = json('gallery/recordings.json');
// The shorter comparisons on the local editing page have no gallery card.
// Check and render them with the same notes and cue reader as the originals.
export const localPreviews = Object.entries(recordings)
  .filter(([src]) => src.startsWith('local-edits/'))
  .map(([src, note]) => {
    const name = src.match(/^local-edits\/([a-z-]+)\.mp4$/)?.[1];
    assert(name && note.kind === 'scene' && note.label && note.caption, src);
    assert.equal(note.captions, 'local-edits/' + name + '.en.vtt');
    return {src, name, kind:'video', label:note.label, caption:note.caption, sha256:note.sha256};
  });
const labels = {
  voice: 'Read the transcript',
  song: 'Read the lyrics and sound cues',
  scene: 'Follow the picture and sound',
  silent: 'Silent clip · What to watch',
};
const esc = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function millis(value) {
  assert.match(value, /^\d{2}:[0-5]\d:[0-5]\d\.\d{3}$/);
  const [h, m, s, ms] = value.split(/[:.]/).map(Number);
  return ((h * 60 + m) * 60 + s) * 1000 + ms;
}

export function readCues(path) {
  assert.match(path, /^(?:[\w-]+\/)+[\w-]+\.en\.vtt$/);
  const [header, ...blocks] = read('gallery/' + path).trimEnd().split(/\r?\n\r?\n/);
  assert(header === 'WEBVTT' && blocks.length, path);
  let previous = 0;
  return blocks.map((block, i) => {
    const label = path + ' cue ' + (i + 1);
    const [times, ...lines] = block.split(/\r?\n/);
    const bounds = times.split(' --> ');
    assert.equal(bounds.length, 2, label);
    const [start, end] = bounds.map(millis);
    assert(start >= previous && end > start, label + ' is out of order or overlaps');
    previous = end;
    assert(lines.length && lines.length <= 2 && lines.every(line => line.trim() && line.length <= 42), label + ' too many lines or characters');
    const text = lines.join(' ');
    assert(!/[<>&]/.test(text), label + ' use plain text so the caption matches the transcript');
    assert(text.length * 1000 <= (end - start) * 20, label + ' exceeds 20 characters per second');
    return { start, end, text };
  });
}

export function recordingNotes(output) {
  const note = recordings[output.src];
  assert(note && Object.hasOwn(labels, note.kind) && note.description.trim(), output.src + ' needs a recording note');
  const { kind, description, captions } = note;
  const summary = labels[kind];
  const label = esc(summary + ' · ' + output.label.split(' · ')[0]);
  let track = '', transcript = '';
  if (kind === 'silent') {
    assert(output.kind === 'video' && !captions, output.src);
  } else {
    const cues = readCues(captions);
    const href = '/examples/gallery/' + captions;
    track = `<track src="${href}" kind="captions" srclang="en" label="English">`;
    const lines = cues.map(({start, text}) => {
      const seconds = start / 1000;
      const stamp = cues.at(-1).end < 60000 ? seconds.toFixed(1) + 's'
        : Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
      return `<li><time datetime="PT${seconds}S">${stamp}</time><span>${esc(text)}</span></li>`;
    });
    transcript = `<ol>${lines.join('\n')}</ol><a href="${href}" download>Download English captions (.vtt)</a>`;
  }
  const notes = `<details class="recording-notes"><summary aria-label="${label}">${summary}</summary><p>${esc(description)}</p>${transcript}</details>`;
  return { track, notes };
}

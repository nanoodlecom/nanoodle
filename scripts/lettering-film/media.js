// Reading a clip, writing the MP4, reading a sound.
import { readWebm } from './webm.js';

/* ---------- a clip behind the words ---------- */

const UNREADABLE = 'Couldn’t read the connected video. Try another one.';

const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
// Waits for something that a browser may never answer: gives up after ms, or when the run is stopped.
export function within(promise, ms, signal, message = UNREADABLE) {
  return new Promise((ok, no) => {
    const stop = () => end(no, signal.reason), late = setTimeout(() => end(no, new Error(message)), ms);
    const end = (f, v) => { clearTimeout(late); signal?.removeEventListener('abort', stop); f(v); };
    if (signal?.aborted) return stop();
    signal?.addEventListener('abort', stop); promise.then((v) => end(ok, v), (e) => end(no, e));
  });
}

// The boxes of an MP4: inside(box) lists the ones in it, find(box, ...names) goes down by name.
function boxes(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const inside = ({ from, to }) => {
    const all = [];
    for (let at = from; at + 8 <= to;) {
      let size = v.getUint32(at), head = 8;
      if (size === 1 && at + 16 <= to) { size = Number(v.getBigUint64(at + 8)); head = 16; } else if (size === 0) size = to - at;
      if (size < head || at + size > to) break;
      all.push({ kind: String.fromCharCode(...bytes.subarray(at + 4, at + 8)), from: at + head, to: at + size });
      at += size;
    }
    return all;
  };
  const find = (box, ...path) => path.reduce((b, kind) => b && inside(b).find((x) => x.kind === kind), box), movie = find({ from: 0, to: bytes.length }, 'moov');
  const tracks = (kind) => inside(movie ?? { from: 0, to: 0 }).filter((b) => { const what = b.kind === 'trak' && find(b, 'mdia', 'hdlr'); return what && String.fromCharCode(...bytes.subarray(what.from + 8, what.from + 12)) === kind; });
  return { v, find, movie, tracks };
}
// Phones write a tall clip lying down and note in its track header how to turn it: quarter turns to the right.
// Throws for a picture that is mirrored or stretched, which only the browser's player shows as it should be.
export function turnsOf(bytes) {
  const { v, find, tracks } = boxes(bytes), [track] = tracks('vide'), head = track && find(track, 'tkhd');
  const turn = head && head.to - head.from >= 44 ? ['1,0,0,1', '0,1,-1,0', '-1,0,0,-1', '0,-1,1,0'].indexOf([0, 4, 12, 16].map((i) => v.getInt32(head.to - 44 + i) / 65536).join()) : -1;
  if (turn < 0) throw new Error(UNREADABLE);
  return turn;
}
// Seconds of pause before the sound of an MP4 begins.
export function pauseOf(bytes) {
  const { v, find, movie, tracks } = boxes(bytes), [track] = tracks('soun'), list = track && find(track, 'edts', 'elst'), head = movie && find(movie, 'mvhd');
  if (!list || !head) return 0;
  const long = v.getUint8(list.from) === 1, scale = v.getUint32(head.from + (v.getUint8(head.from) === 1 ? 20 : 12)); let sum = 0;
  for (let i = 0, at = list.from + 8; i < v.getUint32(list.from + 4) && at + (long ? 20 : 12) <= list.to; i++, at += long ? 20 : 12) {
    if (v.getInt32(at + (long ? 12 : 4)) !== -1) break;
    sum += long ? Number(v.getBigUint64(at)) : v.getUint32(at);
  }
  return sum / scale || 0;
}
// Does this file say that it has sound? Yes when it can't be told.
export function sounds(bytes) {
  if (bytes[0] === 0x1a) return /A_[A-Z]/.test(String.fromCharCode(...bytes.subarray(0, 65536)));
  const { movie, tracks } = boxes(bytes);
  return !movie || tracks('soun').length > 0;
}

// Reads an H.264 MP4 picture by picture with nanoodle's own sample tables (MP4CAT.parseMp4) and
// WebCodecs, the way browser-mp4.mjs does, or a WebM. At most a few decoded pictures are kept.
export class Clip {
  static async open(bytes, mp4, signal) {
    const clip = new Clip(); clip.signal = signal;
    if (bytes[0] === 0x1a) {
      const film = readWebm(bytes);
      Object.assign(clip, { bytes, ...film, turns: 0, scale: 1, fps: film.samples.length / film.seconds, audio: null });
    } else clip.unpack(bytes, mp4);
    if (!(await VideoDecoder.isConfigSupported(clip.config)).supported) throw new Error('this browser cannot read that clip');
    clip.rewind();
    try { await clip.at(0); } catch (e) { clip.close(); throw e; } // some browsers say yes and then can't
    return clip;
  }
  unpack(bytes, mp4) {
    const tracks = mp4.parseMp4(bytes, true).tracks, v = tracks.find(t => t.kind === 'video'), cfg = v?.codecCfg;
    if (!cfg || String.fromCharCode(...cfg.subarray(4, 8)) !== 'avcC') throw new Error('needs an H.264 MP4');
    const turns = v.transformed ? turnsOf(bytes) : 0, lying = turns % 2 === 1;
    let dts = 0;
    const samples = v.samples.map(s => { const pts = dts + s.cts; dts += s.dur; return { ...s, pts }; });
    const start = Math.max(v.edit?.start ?? 0, Math.min(...samples.map(s => s.pts)));
    const end = Math.min(v.edit?.end ?? Infinity, Math.max(...samples.map(s => s.pts + s.dur)));
    Object.assign(this, { bytes, samples, start, scale: 1e6 / v.timescale, turns, width: lying ? v.height : v.width, height: lying ? v.width : v.height, seconds: (end - start) / v.timescale,
      fps: v.timescale * samples.length / samples.reduce((n, s) => n + s.dur, 0),
      config: { codec: 'avc1.' + [...cfg.subarray(9, 12)].map(b => b.toString(16).padStart(2, '0')).join(''), description: cfg.subarray(8) } });
    // The movie's audio as it is: no second generation. parseMp4 without the picture filter keeps it. Only the kinds that belong
    // in an MP4 and start with the picture: a camera's raw sound, or one that comes in later, is written again.
    try { this.audio = mp4.parseMp4(bytes).tracks.find(t => t.kind === 'audio' && !t.edit?.complex && /^(mp4a|Opus)$/.test(String.fromCharCode(...t.stsdRaw.subarray(20, 24)))); } catch { this.audio = null; }
  }
  rewind() {
    this.close(); this.shown = null;
    this.queue = []; this.next = 0; this.done = this.flushed = false; this.failure = null;
    this.decoder = new VideoDecoder({ output: f => { this.queue.push(f); this.wake?.(); }, error: e => { this.failure = e; this.wake?.(); } });
    this.decoder.configure(this.config);
    this.decoder.ondequeue = () => this.wake?.();
  }
  // The picture on screen at time t, the right way up. Ask in rising order. After the end it holds the last one.
  async at(t) {
    const picture = await this.frame(t);
    if (!this.turns) return picture;
    if (this.shown !== picture) {
      const { width: w, height: h, turns } = this, [a, b] = turns % 2 ? [h, w] : [w, h];
      this.upright ??= Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { alpha: false });
      this.upright.setTransform(1, 0, 0, 1, w / 2, h / 2); this.upright.rotate(turns * Math.PI / 2);
      this.upright.drawImage(picture, -a / 2, -b / 2, a, b);
      this.shown = picture;
    }
    return this.upright.canvas;
  }
  async frame(t) {
    const us = Math.round(t * 1e6) + 500, q = this.queue;
    for (let idle = 0, was = ''; ;) {
      this.signal?.throwIfAborted();
      if (this.failure) throw new Error(UNREADABLE);
      const now = [this.next, q.length, q[0]?.timestamp, this.decoder.decodeQueueSize].join();
      if (now !== was) { was = now; idle = 0; } else if (++idle > 150) throw new Error(UNREADABLE); // half a minute without a picture
      while (q.length > 1 && q[1].timestamp <= us) q.shift().close();
      if (q.length > 1 || (this.done && q.length)) return q[0];
      if (this.done) throw new Error(UNREADABLE);
      const waiting = new Promise(r => { this.wake = r; setTimeout(r, 200); });
      if (this.next < this.samples.length) {
        if (this.decoder.decodeQueueSize < 6 && q.length < 6) {
          const s = this.samples[this.next++];
          this.decoder.decode(new EncodedVideoChunk({ type: s.sync ? 'key' : 'delta', timestamp: Math.round((s.pts - this.start) * this.scale), data: this.bytes.subarray(s.offset, s.offset + s.size) }));
          continue;
        }
      } else if (!this.flushed) { this.flushed = true; const own = this.decoder; own.flush().then(() => { if (own === this.decoder) this.done = true; this.wake?.(); }, e => { if (own === this.decoder) this.failure = e; this.wake?.(); }); }
      await waiting;
    }
  }
  close() { this.queue?.forEach(f => f.close()); this.queue = []; if (this.decoder && this.decoder.state !== 'closed') this.decoder.close(); }
}
// The same for anything the browser can play but WebCodecs cannot read (HEVC, AV1, a WebM with see-through parts).
export class PlayedClip {
  static async open(blob, signal) {
    const clip = new PlayedClip(), v = clip.video = document.createElement('video'); clip.signal = signal;
    Object.assign(v, { muted: true, playsInline: true, preload: 'auto', crossOrigin: 'anonymous', src: clip.url = typeof blob === 'string' ? blob : URL.createObjectURL(blob) });
    const told = (event) => within(new Promise((ok, no) => { v['on' + event] = ok; v.onerror = () => no(new Error(UNREADABLE)); }), 3e4, signal);
    try {
      await told('loadeddata');
      // A clip recorded in a browser doesn't say how long it is until its end has been seen.
      if (!Number.isFinite(v.duration)) { const end = told('durationchange'); v.currentTime = 1e9; await end; if (!Number.isFinite(v.duration)) throw new Error(UNREADABLE); }
    } catch (e) { clip.close(); throw e; }
    return Object.assign(clip, { width: v.videoWidth, height: v.videoHeight, seconds: v.duration, fps: 30 });
  }
  rewind() {}
  async at(t) {
    const v = this.video, to = Math.min(t + .001, Math.max(0, v.duration - .001)); let id, soon;
    if (v.error) throw new Error(UNREADABLE);
    if (Math.abs(v.currentTime - to) > 1e-4) try {
      await within(new Promise((ok, no) => { // a damaged clip may answer with an error, or not at all
        id = v.requestVideoFrameCallback?.(ok); v.onerror = () => no(new Error(UNREADABLE)); v.onseeked = () => { soon = setTimeout(ok, 60); };
        v.currentTime = to;
      }), 1e4, this.signal);
    } finally { clearTimeout(soon); v.onseeked = v.onerror = null; if (id) v.cancelVideoFrameCallback(id); }
    return v;
  }
  close() { this.video.onerror = null; this.video.removeAttribute('src'); this.video.load(); URL.revokeObjectURL(this.url); }
}

/* ---------- the file ---------- */

// High profile first: about a fifth smaller for the same picture. The last one is what nanoodle uses today.
export const codecs = ['avc1.64002A', 'avc1.4D002A', 'avc1.42E034'];
export async function pickEncoder(width, height, fps, bitrate, list = codecs) {
  if (!globalThis.VideoEncoder || !globalThis.VideoFrame) return null;
  for (const codec of list) {
    const config = { codec, width, height, framerate: fps, bitrate, hardwareAcceleration: 'prefer-software', latencyMode: 'quality', avc: { format: 'avc' } };
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return config; } catch {}
  }
  return null;
}
export class Mp4File {
  constructor(config, mp4, signal) {
    Object.assign(this, { config, mp4, signal, samples: [], bytes: 0, failure: null });
    const failed = (why) => { this.failure ??= Object.assign(new Error(why), { encoder: true }); this.wake?.(); }; this.failed = failed;
    this.encoder = new VideoEncoder({ error: e => failed(e.message), output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) this.description = new Uint8Array(meta.decoderConfig.description);
      // One picture in, one out, in order (nanoodle's encodeShots makes the same check). No B-frames.
      if (Math.abs(chunk.timestamp - Math.round(this.samples.length * 1e6 / config.framerate)) > 1) failed('Unexpected encoder frame order');
      const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data);
      this.samples.push({ data, sync: chunk.type === 'key' }); this.bytes += data.length; this.wake?.();
    } });
    try { this.encoder.configure(config); } catch (e) { failed(e.message); }
    this.encoder.ondequeue = () => this.wake?.();
  }
  async add(canvas, i, key) {
    if (this.failure) throw this.failure;
    const { framerate: fps } = this.config, at = n => Math.round(n * 1e6 / fps);
    const frame = new VideoFrame(canvas, { timestamp: at(i), duration: at(i + 1) - at(i), alpha: 'discard' });
    try { this.encoder.encode(frame, { keyFrame: key }); } finally { frame.close(); }
    for (let idle = 0, was = -1; this.encoder.encodeQueueSize > 4 && !this.failure;) {
      this.signal?.throwIfAborted();
      if (was !== this.samples.length) { was = this.samples.length; idle = 0; } else if (++idle > 60) this.failed('the encoder stopped'); // half a minute without a picture
      await new Promise(r => { this.wake = r; setTimeout(r, 500); });
    }
    if (this.failure) throw this.failure;
  }
  // audio: { track, bytes } copied from another MP4 without touching it, or from encodeSound.
  async finish(frames, audio) {
    await within(this.encoder.flush(), 6e4, this.signal, 'the encoder stopped').catch(e => { if (e.name === 'AbortError' && this.signal?.aborted) throw e; this.failed(e.message); });
    this.close();
    if (!this.failure && (this.samples.length !== frames || !this.description)) this.failed('the encoder lost pictures');
    if (this.failure) throw this.failure;
    const { box, fullbox, u16, u32, writeMp4 } = this.mp4.writer, { width, height, framerate } = this.config, scale = framerate * 512;
    const avc1 = box('avc1', new Uint8Array(6), u16(1), new Uint8Array(16), u16(width), u16(height), u32(0x480000), u32(0x480000), u32(0), u16(1), new Uint8Array(32), u16(24), u16(0xffff), box('avcC', this.description));
    const buffers = this.samples.map(s => s.data);
    const tracks = [{ kind: 'video', width, height, timescale: scale, stsdRaw: fullbox('stsd', 0, 0, u32(1), avc1), samples: this.samples.map((s, i) => ({ bufIdx: i, offset: 0, size: s.data.length, dur: 512, cts: 0, sync: s.sync })) }];
    if (audio) {
      // Encoded sound begins with a little run-in that players skip; without this offset it would play 21 to 32 ms late.
      const start = audio.track.edit?.start || 0, from = buffers.push(audio.bytes) - 1, room = frames / framerate * audio.track.timescale + start;
      let at = 0; const samples = [];
      for (const s of audio.track.samples) { if (at >= room) break; samples.push({ ...s, bufIdx: from }); at += s.dur; }
      tracks.push({ kind: 'audio', timescale: audio.track.timescale, stsdRaw: audio.track.stsdRaw, start, samples });
    }
    return writeMp4(buffers, tracks, true);
  }
  close() { if (this.encoder.state !== 'closed') this.encoder.close(); }
}
const SILENT = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
const LOUD = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,opus', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
export const recordable = (sound) => HTMLCanvasElement.prototype.captureStream && (sound ? LOUD : SILENT).find(m => globalThis.MediaRecorder?.isTypeSupported(m));
// Where a file can't be written picture by picture, finished pictures are played into the browser's recorder at their own speed.
// show(i) puts picture i on the canvas. It must be quick: nothing is drawn from scratch while the recorder runs.
export async function record(canvas, frames, fps, show, { signal, progress, bitrate, voice } = {}) {
  const mime = recordable(!!voice), message = voice ? 'This browser can’t add the sound.' : 'This browser can’t save this video.';
  if (!mime) throw new Error(message);
  const stream = canvas.captureStream(0), [track] = stream.getVideoTracks(), chunks = [], tick = () => (track.requestFrame ? track : stream).requestFrame();
  let ac, src, rec;
  try {
    await show(0);
    if (voice) {
      ac = new AudioContext(); await within(ac.resume(), 1500, signal).catch(() => signal?.throwIfAborted());
      const to = ac.createMediaStreamDestination(); src = ac.createBufferSource(); src.buffer = voice; src.connect(to); stream.addTrack(to.stream.getAudioTracks()[0]);
    }
    rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: Math.max(3e6, bitrate) });
    rec.ondataavailable = e => e.data?.size && chunks.push(e.data);
    const stopped = new Promise((ok, no) => { rec.onstop = ok; rec.onerror = e => no(new Error(message, { cause: e.error })); }); stopped.catch(() => {});
    rec.start(); src?.start(); tick();
    const began = performance.now();
    for (let i = 1; i < frames; i++) {
      signal?.throwIfAborted();
      await show(i); await sleep(began + i * 1000 / fps - performance.now()); // never less than a breath, or the recorder gets no turn
      tick(); progress?.(i / frames);
    }
    await sleep(1000 / fps + 60);
    rec.stop(); await within(stopped, 3e4, signal, message);
    return { blob: new Blob(chunks, { type: mime.split(';')[0] }) };
  } finally {
    if (rec && rec.state !== 'inactive') rec.stop();
    for (const t of stream.getTracks()) t.stop();
    ac?.close().catch(() => {});
  }
}

/* ---------- sound ---------- */

const RATE = 48000, OPUS = { codec: 'opus', sampleRate: RATE, numberOfChannels: 2, bitrate: 160000 };
export const soundWritable = async () => !!globalThis.AudioEncoder && !!document.createElement('video').canPlayType('video/mp4;codecs="avc1.42E01E,opus"') && !!(await AudioEncoder.isConfigSupported(OPUS).catch(() => null))?.supported;
// A sound as an MP4 track (Opus, 20 ms a piece, as nanoodle's Soundtrack card writes it). Null where the browser can't.
export async function encodeSound(cut, { box, fullbox, u16, u32 }, signal) {
  if (!(await soundWritable())) return null;
  const data = [], samples = [], many = Math.ceil(cut.length / 960); let failure, skip, size = 0;
  const encoder = new AudioEncoder({ error: e => { failure = e; }, output(chunk, meta) {
    const head = meta?.decoderConfig?.description;
    if (head) skip = ArrayBuffer.isView(head) ? new DataView(head.buffer, head.byteOffset).getUint16(10, true) : new DataView(head).getUint16(10, true); // OpusHead is little endian
    if (samples.length >= many) return;
    const piece = new Uint8Array(chunk.byteLength); chunk.copyTo(piece); data.push(piece);
    samples.push({ offset: size, size: piece.length, dur: Math.min(960, cut.length - samples.length * 960), cts: 0, sync: true }); size += piece.length;
  } });
  try {
    encoder.configure(OPUS);
    const pcm = new Float32Array(1920);
    for (let at = 0; at < cut.length && !failure; at += 960) {
      for (let idle = 0; encoder.encodeQueueSize >= 32 && !failure; idle++) { signal?.throwIfAborted(); if (idle > 6000) return null; await sleep(5); }
      pcm.fill(0); for (let c = 0; c < 2; c++) cut.copyFromChannel(pcm.subarray(960 * c, 960 * c + 960), c, at);
      const piece = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: 960, numberOfChannels: 2, timestamp: at * 1e6 / RATE, data: pcm });
      try { encoder.encode(piece); } finally { piece.close(); }
    }
    if (!failure) await within(encoder.flush(), 3e4, signal);
  } catch (e) { signal?.throwIfAborted(); failure ??= e; } finally { if (encoder.state !== 'closed') encoder.close(); }
  if (failure || skip == null || samples.length !== many) return null;
  const bytes = new Uint8Array(size); data.forEach((piece, i) => bytes.set(piece, samples[i].offset));
  const entry = box('Opus', new Uint8Array(6), u16(1), new Uint8Array(8), u16(2), u16(16), u32(0), u32(RATE * 65536), box('dOps', Uint8Array.of(0, 2), u16(skip), u32(RATE), u16(0), Uint8Array.of(0)));
  return { bytes, track: { timescale: RATE, stsdRaw: fullbox('stsd', 0, 0, u32(1), entry), samples } };
}
// A sound from start on, seconds long. late: it begins this long after the picture. own: the clip's own sound, which is never faded.
export async function decodeSound(bytes, start = 0, seconds = Infinity, { late = 0, own = false } = {}) {
  const all = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(bytes.slice().buffer);
  const from = Math.round((start - late) * RATE), length = Math.max(1, Math.min(all.length - from, Math.round(seconds * RATE)));
  const cut = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: RATE });
  for (let c = 0; c < 2; c++) {
    const part = new Float32Array(length); part.set(all.getChannelData(Math.min(c, all.numberOfChannels - 1)).subarray(Math.max(0, from), Math.max(0, from + length)), Math.max(0, -from));
    // 8 ms in and up to .6 s out, only where the song is really cut.
    if (from > 0 && !own) for (let i = 0; i < 384 && i < length; i++) part[i] *= i / 384;
    const out = Math.min(.6 * RATE, length / 6) | 0;
    if (from + length < all.length - 1 && !own) for (let i = 0; i < out; i++) part[length - 1 - i] *= i / out;
    cut.copyToChannel(part, c);
  }
  const mono = new Float32Array(length), a = cut.getChannelData(0), b = cut.getChannelData(1);
  for (let i = 0; i < length; i++) mono[i] = .5 * (a[i] + b[i]);
  return { cut, mono, rate: RATE };
}
// The sound of a clip whose bytes can't be read or decoded: written down while the clip plays, unheard. An app's preview may play a
// clip from another address and not read it. Takes as long as the clip. Null when it is silent or won't play.
export async function heardSound(url, seconds, signal) {
  const kind = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(m => globalThis.MediaRecorder?.isTypeSupported(m)), v = document.createElement('video'), laps = [], chunks = [];
  if (!kind) return null;
  let ac, rec;
  try {
    ac = new AudioContext(); await within(ac.resume(), 1500, signal);
    Object.assign(v, { crossOrigin: 'anonymous', playsInline: true, preload: 'auto' });
    await within(new Promise((ok, no) => { v.oncanplaythrough = ok; v.onerror = no; v.src = url; }), 3e4, signal);
    const to = ac.createMediaStreamDestination(), hum = ac.createConstantSource(); hum.offset.value = 0; hum.connect(to); hum.start(); // keeps the recorder running before and after
    ac.createMediaElementSource(v).connect(to);
    rec = new MediaRecorder(to.stream, { mimeType: kind, audioBitsPerSecond: 256000 }); rec.ondataavailable = e => e.data?.size && chunks.push(e.data);
    const stopped = new Promise(r => { rec.onstop = r; }), started = new Promise(r => { rec.onstart = r; });
    rec.start(); const began = performance.now(); await within(started, 5000, signal);
    // Where in the recording the clip began: read off again and again while it plays.
    const over = new Promise((ok, no) => { v.onended = ok; v.onerror = no; }), look = setInterval(() => { if (!v.paused && v.currentTime > .05) laps.push(performance.now() - began - 1000 * v.currentTime); }, 40);
    try { await within(v.play(), 5000, signal); await within(over, 1000 * seconds + 2e4, signal); } finally { clearInterval(look); }
    await sleep(80); rec.stop(); await within(stopped, 1e4, signal);
    const lag = laps.sort((a, b) => a - b)[laps.length >> 1] ?? 0, heard = await decodeSound(new Uint8Array(await new Blob(chunks).arrayBuffer()), 0, seconds, { late: -lag / 1000, own: true });
    return heard.mono.some(x => Math.abs(x) > 1e-4) ? heard : null;
  } catch { signal?.throwIfAborted(); return null; } finally {
    if (rec && rec.state !== 'inactive') rec.stop();
    v.onerror = v.onended = null; v.pause(); v.removeAttribute('src'); v.load(); ac?.close().catch(() => {});
  }
}

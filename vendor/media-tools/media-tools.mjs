// The free media steps that need more than a few lines: Composite images, Mask, Mix audio, Trim video and Soundtrack's sound. They run on the visitor's own device.
// One module without imports, shared by the editor and the player. A downloaded app holds it as a plain script (packMediaTools).
// `load` is how a page reads a web address: fetch, or the player's fetchFile where fetch may not reach other sites.

const MAX_SIDE = 8192;
const number = (value, fallback) => Number.isFinite(parseFloat(value)) ? parseFloat(value) : fallback;
const clamp = (v, low, high) => Math.min(high, Math.max(low, v));

/* ---------- Composite images ---------- */

// Where each picture goes, as in the nanoodle libraries: { width, height, places:[{ x, y, w, h }] }.
//   layer  the first picture keeps its size and every other one is laid on it
//   over   one under the other, all as wide as the widest
//   row    side by side, all as tall as the tallest
//   grid   in cells as large as the largest picture
export function compositePlan(sizes, fields = {}) {
  const gap = Math.max(0, Math.round(number(fields.gap, 0))), layout = fields.layout;
  if (layout === "layer") {
    const [base, ...rest] = sizes, k = clamp(number(fields.scale, 50), 1, 1000) / 100;
    const across = number(fields.x, 50) / 100, down = number(fields.y, 50) / 100;
    return { width: base.w, height: base.h, places: [{ x: 0, y: 0, w: base.w, h: base.h }, ...rest.map((s) => {
      const fit = Math.min(base.w / s.w, base.h / s.h) * k;   // 100% is as large as fits on the first picture
      const w = Math.max(1, Math.round(s.w * fit)), h = Math.max(1, Math.round(s.h * fit));
      return { x: Math.round((base.w - w) * across), y: Math.round((base.h - h) * down), w, h };
    })] };
  }
  const W = Math.max(...sizes.map((s) => s.w)), H = Math.max(...sizes.map((s) => s.h)), places = [];
  if (layout === "row") {
    let x = 0;
    for (const s of sizes) { const w = Math.max(1, Math.round((s.w * H) / s.h)); places.push({ x, y: 0, w, h: H }); x += w + gap; }
    return { width: x - gap, height: H, places };
  }
  if (layout === "grid") {
    const cols = Math.ceil(Math.sqrt(sizes.length)), rows = Math.ceil(sizes.length / cols);
    sizes.forEach((s, i) => {
      const fit = Math.min(W / s.w, H / s.h), w = Math.max(1, Math.round(s.w * fit)), h = Math.max(1, Math.round(s.h * fit));
      places.push({ x: (i % cols) * (W + gap) + Math.round((W - w) / 2), y: Math.floor(i / cols) * (H + gap) + Math.round((H - h) / 2), w, h });
    });
    return { width: cols * (W + gap) - gap, height: rows * (H + gap) - gap, places };
  }
  let y = 0;
  for (const s of sizes) { const h = Math.max(1, Math.round((s.h * W) / s.w)); places.push({ x: 0, y, w: W, h }); y += h + gap; }
  return { width: W, height: y - gap, places };
}

function openPicture(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn’t read one of the pictures."));
    img.src = src;
  });
}
// toData turns a picture on the web into a data URL, so that the browser lets the canvas be read again.
async function readPicture(url, toData, signal) {
  const src = /^(data|blob):/i.test(url) ? url : await toData(url).catch((e) => {
    signal?.throwIfAborted();
    throw new Error("Couldn’t download one of the pictures. Save it to your device and add it with an Image input.", { cause: e });
  });
  const img = await openPicture(src);
  signal?.throwIfAborted();
  return img;
}
function canvasOf(width, height) {
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  // A canvas over this browser's limit (phones) ignores every stroke: see whether one dot stays.
  ctx?.fillRect(width - 1, height - 1, 1, 1);
  if (ctx?.getImageData(width - 1, height - 1, 1, 1).data[3] !== 255) throw new Error("The result is too large for this device. Make the pictures smaller with Resize / crop first.");
  ctx.clearRect(width - 1, height - 1, 1, 1);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}
const BACKGROUNDS = { dark: "rgb(24,26,32)", light: "rgb(242,243,245)" };

export async function composite(urls, fields, { toData, signal } = {}) {
  if (urls.length < 2) throw new Error("Connect at least two pictures.");
  const pictures = [];
  for (const url of urls) pictures.push(await readPicture(url, toData, signal));
  const { width, height, places } = compositePlan(pictures.map((p) => ({ w: p.naturalWidth || 1, h: p.naturalHeight || 1 })), fields);
  if (width > MAX_SIDE || height > MAX_SIDE) throw new Error("The result would be larger than 8192 pixels. Make the pictures smaller with Resize / crop first.");
  const { canvas, ctx } = canvasOf(width, height), named = String(fields.background || "").trim();
  const color = BACKGROUNDS[named] || (/^#?[0-9a-f]{6}$/i.test(named) ? "#" + named.replace("#", "") : "");
  if (color) { ctx.fillStyle = color; ctx.fillRect(0, 0, width, height); }
  pictures.forEach((p, i) => ctx.drawImage(p, places[i].x, places[i].y, places[i].w, places[i].h));
  return canvas.toDataURL("image/png");
}

/* ---------- Mask ---------- */

// Every place within `reach` pixels of a marked one. A straight line up and down first, then across each row.
function spread(on, w, h, reach) {
  const far = new Uint16Array(w * h).fill(reach + 1), out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    for (let y = 0, d = reach + 1; y < h; y++) { d = on[y * w + x] ? 0 : Math.min(reach + 1, d + 1); far[y * w + x] = d; }
    for (let y = h - 1, d = reach + 1; y >= 0; y--) { d = Math.min(far[y * w + x], d + 1); far[y * w + x] = d; }
  }
  for (let y = 0; y < h; y++) {
    const edges = new Int32Array(w + 1);
    for (let x = 0; x < w; x++) {
      const d = far[y * w + x]; if (d > reach) continue;
      const half = Math.floor(Math.sqrt(reach * reach - d * d));
      edges[Math.max(0, x - half)]++; edges[Math.min(w, x + half + 1)]--;
    }
    for (let x = 0, inside = 0; x < w; x++) { inside += edges[x]; out[y * w + x] = inside > 0 ? 1 : 0; }
  }
  return out;
}
// 1 where the mask is white. `data` holds the picture's red, green, blue and alpha.
//   from    transparency: how solid a pixel is · brightness: how bright it is (see-through counts as dark)
//   level   white from this percentage on · invert: swap black and white · grow: then widen the white by so many pixels (less than 0 narrows it)
export function maskOf(data, width, height, fields = {}) {
  const bright = fields.from === "brightness", least = clamp(number(fields.level, 50), 1, 100) * 2.55, invert = fields.invert === true || fields.invert === "true";
  let on = new Uint8Array(width * height), solid = true;
  for (let i = 0; i < on.length; i++) {
    const at = i * 4, alpha = data[at + 3];
    if (alpha < 255) solid = false;
    const value = bright ? (0.299 * data[at] + 0.587 * data[at + 1] + 0.114 * data[at + 2]) * alpha / 255 : alpha;
    on[i] = value + 1e-6 >= least !== invert ? 1 : 0;
  }
  if (!bright && solid) throw new Error("This picture has no see-through parts. Connect a cutout, or go by brightness instead.");
  const grow = Math.round(clamp(number(fields.grow, 0), -1000, 1000));
  if (grow > 0) on = spread(on, width, height, grow);
  if (grow < 0) on = spread(on.map((v) => 1 - v), width, height, -grow).map((v) => 1 - v);
  if (!on.includes(1)) throw new Error("Nothing is white in this mask. Change the cut-off, or swap black and white.");
  return on;
}
export async function mask(url, fields, { toData, signal } = {}) {
  if (!url) throw new Error("Connect a picture.");
  const picture = await readPicture(url, toData, signal), width = picture.naturalWidth || 1, height = picture.naturalHeight || 1;
  if (width > MAX_SIDE || height > MAX_SIDE) throw new Error("The result would be larger than 8192 pixels. Make the pictures smaller with Resize / crop first.");
  const { canvas, ctx } = canvasOf(width, height);
  ctx.drawImage(picture, 0, 0, width, height);
  const pixels = ctx.getImageData(0, 0, width, height), on = maskOf(pixels.data, width, height, fields);
  for (let i = 0; i < on.length; i++) { pixels.data[i * 4] = pixels.data[i * 4 + 1] = pixels.data[i * 4 + 2] = on[i] * 255; pixels.data[i * 4 + 3] = 255; }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}

/* ---------- Mix audio, and the sound a Soundtrack keeps ---------- */

const NO_BYTES = "Couldn’t download this video. Save it to your device and add it with a Video input.";
const LONGEST = 20 * 60;   // seconds; a mix is held in memory, uncompressed
const percent = (value) => clamp(number(value, 100), 0, 400) / 100;

// The bytes behind a data:, blob: or web address. The site does not let a page fetch a data: address.
async function bytesOf(url, signal, sorry, load = fetch) {
  if (/^data:/i.test(url)) {
    const comma = url.indexOf(","), body = url.slice(comma + 1);
    const text = /;base64$/i.test(url.slice(0, comma)) ? atob(body) : decodeURIComponent(body), out = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
    return out.buffer;
  }
  try {
    const r = await load(url, { signal });
    if (r.ok) return await r.arrayBuffer();
  } catch (e) { if (e?.name === "AbortError") throw e; }
  throw new Error(sorry);
}
function offlineAudio(channels, frames, rate) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Offline) throw new Error("This browser can’t edit sound. Use a current version of Chrome, Edge, Firefox or Safari.");
  return new Offline(channels, frames, rate);
}
async function readSound(url, rate, signal, load) {
  const bytes = await bytesOf(url, signal, "Couldn’t download one of the sounds. Save it to your device and add it with an Audio input.", load);
  signal?.throwIfAborted();
  const sound = await offlineAudio(1, 1, rate).decodeAudioData(bytes).catch(() => { throw new Error("Couldn’t read one of the sounds. Use an MP3 or WAV file."); });
  signal?.throwIfAborted();
  return sound;
}
// Adds the parts up. parts: [{ sound, at (seconds), gain, loop }]. A sum louder than full scale is turned down as a whole.
async function addUp(parts, seconds, rate, channels) {
  const context = offlineAudio(channels, Math.max(1, Math.round(seconds * rate)), rate);
  for (const { sound, at = 0, gain = 1, loop = false } of parts) {
    const source = context.createBufferSource(), level = context.createGain();
    source.buffer = sound; source.loop = loop; level.gain.value = gain;
    source.connect(level).connect(context.destination); source.start(at);
  }
  return wavUrl(await context.startRendering());
}
function wavUrl(sound) {
  const channels = sound.numberOfChannels, frames = sound.length, tracks = Array.from({ length: channels }, (_, i) => sound.getChannelData(i));
  let peak = 1;
  for (const track of tracks) for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(track[i]));
  const out = new DataView(new ArrayBuffer(44 + frames * channels * 2)), word = (at, text) => { for (let i = 0; i < 4; i++) out.setUint8(at + i, text.charCodeAt(i)); };
  word(0, "RIFF"); out.setUint32(4, out.byteLength - 8, true); word(8, "WAVE"); word(12, "fmt ");
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, channels, true); out.setUint32(24, sound.sampleRate, true);
  out.setUint32(28, sound.sampleRate * channels * 2, true); out.setUint16(32, channels * 2, true); out.setUint16(34, 16, true);
  word(36, "data"); out.setUint32(40, out.byteLength - 44, true);
  const full = 32767 / peak;
  for (let i = 0, at = 44; i < frames; i++) for (const track of tracks) { out.setInt16(at, Math.round(track[i] * full), true); at += 2; }
  return URL.createObjectURL(new Blob([out], { type: "audio/wav" }));
}

// When each sound starts and how loud it is. The sockets audio, audio2, audio3… go with the fields volume, volume2… and start, start2…
export function mixPlan(sounds, fields = {}) {
  let end = 0;
  const parts = sounds.map(({ port, seconds }) => {
    const nth = port.slice("audio".length), at = fields.mode === "sequence" ? end : Math.max(0, number(fields["start" + nth], 0));
    end = Math.max(end, at + seconds);
    return { at, gain: percent(fields["volume" + nth]) };
  });
  return { seconds: end, parts };
}
export async function mixAudio(inputs, fields, { load, signal } = {}) {
  const rate = 44100, slot = (port) => +(port.slice("audio".length) || 1), sounds = [];
  for (const port of Object.keys(inputs).filter((k) => /^audio\d*$/.test(k)).sort((a, b) => slot(a) - slot(b)))
    for (const url of [inputs[port]].flat().filter(Boolean)) { const sound = await readSound(url, rate, signal, load); sounds.push({ port, sound, seconds: sound.duration }); }
  if (!sounds.length) throw new Error("Connect at least one sound.");
  const { seconds, parts } = mixPlan(sounds, fields);
  if (seconds > LONGEST) throw new Error("The result would be longer than 20 minutes. Use shorter sounds.");
  const url = await addUp(parts.map((p, i) => ({ ...p, sound: sounds[i].sound })), seconds, rate, sounds.some((s) => s.sound.numberOfChannels > 1) ? 2 : 1);
  if (signal?.aborted) { URL.revokeObjectURL(url); signal.throwIfAborted(); }
  return url;
}

// How long a video plays. A recording made in the browser says so only once it was read to its end.
function videoSeconds(src, signal) {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video"), stop = () => finish(signal.reason), late = setTimeout(() => finish(new Error("Couldn’t read this video.")), 30000);
    const finish = (error) => {
      const { duration } = video; clearTimeout(late); signal?.removeEventListener("abort", stop);
      video.onloadedmetadata = video.ondurationchange = video.onerror = null; video.removeAttribute("src"); video.load();
      if (error) reject(error); else resolve(duration);
    };
    const look = () => { if (Number.isFinite(video.duration) && video.duration > 0) finish(); else video.currentTime = 1e7; };
    signal?.addEventListener("abort", stop);
    video.muted = true; video.preload = "metadata";
    video.onloadedmetadata = video.ondurationchange = look;
    video.onerror = () => finish(new Error("Couldn’t read this video."));
    video.src = src;
  });
}
// Does the file name a sound track? Told from its header, for a file whose sound could not be read.
function namesSound(buffer) {
  const u8 = new Uint8Array(buffer), says = (at, text) => { for (let i = 0; i < text.length; i++) if (u8[at + i] !== text.charCodeAt(i)) return false; return true; };
  for (let i = 0; i < u8.length - 16; i++) if ((u8[i] === 104 && says(i, "hdlr") && says(i + 12, "soun")) || (u8[i] === 65 && i < 65536 && (says(i, "A_OPUS") || says(i, "A_VORBIS")))) return true;
  return false;
}
// The video's own sound with the new one over it, exactly as long as the video.
export async function soundtrackMix(src, audio, { loop = false, videoVolume, audioVolume, signal } = {}) {
  const rate = 48000, seconds = await videoSeconds(src, signal);
  if (seconds > LONGEST) throw new Error("This video is longer than 20 minutes. Use a shorter one to keep its own sound.");
  const bytes = await bytesOf(src, signal, NO_BYTES), copy = bytes.slice(0);
  const own = await offlineAudio(1, 1, rate).decodeAudioData(bytes).catch(() => null);   // a silent video has none
  if (!own && namesSound(copy)) throw new Error("Couldn’t read the video’s own sound. Turn off “keep the video’s own sound”, or use an MP4 file.");
  signal?.throwIfAborted();
  const parts = [{ sound: await readSound(audio, rate, signal), gain: percent(audioVolume), loop }];
  if (own) parts.push({ sound: own, gain: percent(videoVolume) });
  return addUp(parts, seconds, rate, 2);
}

/* ---------- Trim video ---------- */

const SEND_BYTES = 3e6;   // a request holds about 4.4 MB of text, and a file grows by a third in it: 3 MB leaves room for pictures and a prompt
const SIDES = [1920, 1280, 1024, 854, 640, 480, 360];
const AT_MOST = 10 * 60;   // seconds
const even = (v) => Math.max(2, 2 * Math.round(v / 2));
const NO_VIDEO = "This browser can’t trim videos. Use a current version of Chrome, Edge or Safari.";
const TOO_LONG = "This part is too long to fit in 3 MB. Choose a shorter length, or another size.";

// The size, frame rate and bits per second of the result. sound: the bytes its sound takes.
export function trimPlan({ width, height, fps = 30, seconds, size = "send", sound = 0, room = SEND_BYTES }) {
  const fit = (side) => { const k = Math.min(1, side / Math.max(width, height)); return { width: even(width * k), height: even(height * k) }; };
  const good = (at, rate, share) => clamp(at.width * at.height * rate * share, 2e5, 4e7);
  if (size !== "send") {
    const at = fit(size === "keep" ? 4096 : number(size, 1280)), rate = Math.min(60, fps);
    return { ...at, fps: rate, most: 60, bitrate: Math.round(good(at, rate, .2)) };   // as Combine encodes
  }
  // The largest picture that still looks right with the bits there are.
  const rate = Math.min(30, fps), bits = (room * .92 - sound) * 8 / seconds;
  for (const side of SIDES) {
    const at = fit(side), need = at.width * at.height * rate * (side === SIDES.at(-1) ? .03 : .07);
    if (bits >= need) return { ...at, fps: rate, most: 30, bitrate: Math.round(Math.min(bits, good(at, rate, .5))) };
  }
  throw new Error(TOO_LONG);
}

const pause = (ms) => new Promise((r) => setTimeout(r, ms));
// Waits for work that can hang inside the browser: gives up when Stop is pressed, or when nothing moved for 20 seconds.
async function patient(work, signal, moved = () => 0, stuck = "stalled") {
  let over = false; const done = work.finally(() => { over = true; });
  done.catch(() => {});
  for (let was = moved(), since = performance.now(); !over;) {
    await Promise.race([done.catch(() => {}), pause(100)]);
    signal?.throwIfAborted();
    if (moved() !== was) { was = moved(); since = performance.now(); }
    if (!over && performance.now() - since > 20000) throw new Error(stuck);
  }
  return done;
}
const drained = async (full, signal) => { while (full()) { await pause(4); signal?.throwIfAborted(); } };

function childBoxes(dv, from, to) {
  const out = [];
  for (let p = from; p + 8 <= to;) {
    let size = dv.getUint32(p), head = 8;
    if (size === 1 && p + 16 <= to) { size = Number(dv.getBigUint64(p + 8)); head = 16; } else if (size === 0) size = to - p;
    if (size < head || p + size > to) break;
    out.push({ type: String.fromCharCode(dv.getUint8(p + 4), dv.getUint8(p + 5), dv.getUint8(p + 6), dv.getUint8(p + 7)), body: p + head, end: p + size });
    p += size;
  }
  return out;
}
// A phone films sideways and notes how far to turn the picture. Returns the quarter turns, or null for any other change.
function quarterTurns(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), inside = (b, type) => (b ? childBoxes(dv, b.body, b.end).filter((c) => c.type === type) : []);
  const moov = childBoxes(dv, 0, u8.length).find((b) => b.type === "moov");
  const film = inside(moov, "trak").find((t) => { const h = inside(inside(t, "mdia")[0], "hdlr")[0]; return h && dv.getUint32(h.body + 8) === 0x76696465; }), head = inside(film, "tkhd")[0];
  if (!head || head.end - head.body < 44) return null;
  const at = (i) => dv.getInt32(head.end - 44 + 4 * i) / 65536, turn = [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]].findIndex((m) => m.every((v, i) => at([0, 1, 3, 4][i]) === v));
  return turn < 0 ? null : turn;
}

// Pictures handed over by the browser's decoder, straight from the file.
async function decodeFrames(u8, track, config, { start, end, signal }, add, busy) {
  const { samples, timescale } = track, zero = track.edit ? track.edit.start : samples[0].cts, us = (t) => Math.round(t * 1e6);
  let at = 0; const shown = samples.map((s) => { const t = (at + s.cts - zero) / timescale; at += s.dur; return t; });
  const order = [...shown].sort((a, b) => a - b), until = new Map(order.map((t, i) => [us(t), order[i + 1] ?? t + samples.at(-1).dur / timescale]));
  const first = samples.findLastIndex((s, i) => s.sync && shown[i] <= start + 1e-4), last = shown.findLastIndex((t) => t < end - 1e-4);
  let failure, out = 0;
  const decoder = new VideoDecoder({ error: (e) => { failure ??= e; }, output(frame) {
    out++;
    try { const from = frame.timestamp / 1e6, to = until.get(frame.timestamp); if (!failure && to > start + 1e-3 && from < end - 1e-3) add(frame, from, to); }
    catch (e) { failure ??= e; } finally { frame.close(); }
  } });
  try {
    decoder.configure(config);
    for (let i = Math.max(0, first); i <= last; i++) {
      const full = () => !failure && (decoder.decodeQueueSize > 8 || busy() > 8);
      if (full()) await patient(drained(full, signal), signal, () => out);
      signal?.throwIfAborted(); if (failure) throw failure;
      const s = samples[i];
      decoder.decode(new EncodedVideoChunk({ timestamp: us(shown[i]), type: s.sync ? "key" : "delta", data: u8.subarray(s.offset, s.offset + s.size) }));
    }
    await patient(decoder.flush(), signal, () => out);
    if (failure) throw failure;
  } finally { if (decoder.state !== "closed") decoder.close(); }
}
// The other way, for files only the browser's player reads: play the part once and take every picture it shows.
async function playFrames(video, { start, end, signal }, add, busy) {
  let seen = 0, failure, over = false;
  const frame = async (now, { mediaTime }) => {
    seen++;
    try {
      if (over || mediaTime >= end - 1e-3) { over = true; return; }
      if (mediaTime > start - .05) add(video, mediaTime, mediaTime + 1 / 30);
      if (busy() > 8) { video.pause(); await drained(() => busy() > 2, signal); if (!video.ended) await video.play(); }
      video.requestVideoFrameCallback(frame);
    } catch (e) { failure ??= e; }
  };
  video.onended = () => { over = true; };
  video.currentTime = start;
  await patient(new Promise((r) => { if (video.seeking) video.onseeked = r; else r(); }), signal);
  try {
    video.requestVideoFrameCallback(frame); await video.play();
    await patient((async () => { while (!over && !failure) await pause(30); })(), signal, () => seen, "Keep this tab in front while the video is trimmed, then run it again.");
  } finally { over = true; video.pause(); }
  if (failure) throw failure;
}

async function encodePictures(feed, plan, turn, { start, end, signal }, { box, fullbox, u16, u32 }) {
  const { width, height } = plan, canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext("2d", { alpha: false });
  const chunks = [], times = [], scale = 90000; let description, failure, ends = 0;
  const encoder = new VideoEncoder({ error: (e) => { failure ??= e; }, output(chunk, meta) {
    if (meta?.decoderConfig?.description) description = new Uint8Array(meta.decoderConfig.description.slice?.(0) ?? meta.decoderConfig.description);
    const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes); chunks.push({ bytes, sync: chunk.type === "key" });
  } });
  try {
    encoder.configure(encoding(plan));
    ctx.imageSmoothingQuality = "high";
    await feed((picture, from, to) => {
      if (failure) throw failure;
      const at = times.length ? from - start : 0;
      if (times.length && at - times.at(-1) < .97 / plan.most - .0005) return;   // more pictures a second than allowed. Some files count in milliseconds
      const asIs = !turn && picture instanceof VideoFrame && picture.displayWidth === width && picture.displayHeight === height;
      if (!asIs) {
        const [w, h] = turn % 2 ? [height, width] : [width, height];
        ctx.setTransform(1, 0, 0, 1, width / 2, height / 2); ctx.rotate(turn * Math.PI / 2);
        ctx.drawImage(picture, -w / 2, -h / 2, w, h);
      }
      const frame = new VideoFrame(asIs ? picture : canvas, { timestamp: Math.round(at * 1e6) });
      try { encoder.encode(frame, { keyFrame: times.length % 60 === 0 }); } finally { frame.close(); }
      times.push(at); ends = Math.min(to, end) - start;
    }, () => encoder.encodeQueueSize);
    await patient(encoder.flush(), signal, () => chunks.length);
  } finally { if (encoder.state !== "closed") encoder.close(); }
  if (failure) throw failure;
  if (!times.length || chunks.length !== times.length || !description) throw new Error("Couldn’t read this video.");
  const ticks = [...times, Math.max(ends, times.at(-1) + .001)].map((t) => Math.round(t * scale)), entry = box("avc1", new Uint8Array(6), u16(1), new Uint8Array(16),
    u16(width), u16(height), u32(0x480000), u32(0x480000), u32(0), u16(1), new Uint8Array(32), u16(24), u16(0xffff), box("avcC", description));
  return { kind: "video", width, height, timescale: scale, stsdRaw: fullbox("stsd", 0, 0, u32(1), entry), chunks, durs: chunks.map((_, i) => ticks[i + 1] - ticks[i]) };
}
const encoding = ({ width, height, fps, bitrate }) => ({ codec: "avc1.42E034", width, height, framerate: fps, bitrate, avc: { format: "avc" }, latencyMode: "quality" });

// The packets of an AAC track that are heard in the part, unchanged. The track says how far into the first one it begins.
function keptSound(u8, track, start, end) {
  const { samples, timescale, stsdRaw, codecCfg } = track, word = new DataView(stsdRaw.buffer, stsdRaw.byteOffset);
  if (!codecCfg || String.fromCharCode(...codecCfg.subarray(4, 8)) !== "esds" || track.edit?.complex || word.getUint16(32) !== 0) return null;
  const zero = track.edit?.start || 0, stop = Math.min(end * timescale + zero, track.edit?.end ?? Infinity), from = start * timescale + zero;
  const chunks = [], durs = []; let at = 0, begins = 0;
  samples.forEach((s, i) => {
    // one packet more in front: a decoder needs it to get the next one right
    if (at + s.dur + (samples[i + 1]?.dur || 0) > from && at < stop) { if (!chunks.length) begins = at; chunks.push({ bytes: u8.subarray(s.offset, s.offset + s.size), sync: true }); durs.push(s.dur); }
    at += s.dur;
  });
  if (!chunks.length || begins > from) return chunks.length ? null : { chunks };
  return { kind: "audio", timescale, stsdRaw, chunks, durs, start: Math.round(from - begins) };
}
async function encodeSound(sound, start, end, bitrate, signal, { box, fullbox, u16, u32 }) {
  const rate = 48000, channels = Math.min(2, sound.numberOfChannels), settings = { codec: "opus", sampleRate: rate, numberOfChannels: channels, bitrate };
  if (!globalThis.AudioEncoder || !(await AudioEncoder.isConfigSupported(settings)).supported) return null;
  const context = offlineAudio(channels, Math.max(1, Math.round((end - start) * rate)), rate), source = context.createBufferSource();
  source.buffer = sound; source.connect(context.destination); source.start(0, start);
  const cut = await context.startRendering(), chunks = [], block = 960; let failure, skip = 312;
  const encoder = new AudioEncoder({ error: (e) => { failure ??= e; }, output(chunk, meta) {
    const head = meta?.decoderConfig?.description;
    if (head) { const v = ArrayBuffer.isView(head) ? new DataView(head.buffer, head.byteOffset) : new DataView(head); skip = v.getUint16(10, true); }
    const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes); chunks.push({ bytes, sync: true });
  } });
  try {
    encoder.configure(settings);
    for (let at = 0; at < cut.length; at += block) {
      const full = () => !failure && encoder.encodeQueueSize > 32;
      if (full()) await patient(drained(full, signal), signal, () => chunks.length);
      signal?.throwIfAborted(); if (failure) throw failure;
      const data = new Float32Array(block * channels);
      for (let c = 0; c < channels; c++) cut.copyFromChannel(data.subarray(c * block, (c + 1) * block), c, at);
      const piece = new AudioData({ format: "f32-planar", sampleRate: rate, numberOfFrames: block, numberOfChannels: channels, timestamp: Math.round(at * 1e6 / rate), data });
      try { encoder.encode(piece); } finally { piece.close(); }
    }
    await patient(encoder.flush(), signal, () => chunks.length);
  } finally { if (encoder.state !== "closed") encoder.close(); }
  if (failure) throw failure;
  const count = Math.ceil(cut.length / block), entry = box("Opus", new Uint8Array(6), u16(1), new Uint8Array(8), u16(channels), u16(16), u32(0), u32(rate * 65536),
    box("dOps", Uint8Array.of(0, channels), u16(skip), u32(rate), u16(0), Uint8Array.of(0)));
  return { kind: "audio", timescale: rate, stsdRaw: fullbox("stsd", 0, 0, u32(1), entry), chunks: chunks.slice(0, count), durs: chunks.slice(0, count).map((_, i) => Math.min(block, cut.length - i * block)) };
}
const weight = (track) => (track ? track.chunks.reduce((sum, c) => sum + c.bytes.length, 0) + track.chunks.length * 16 : 0);
function writeMp4(tracks, mp4) {
  const buffers = [];
  return mp4.writer.writeMp4(buffers, tracks.map(({ chunks, durs, ...track }) => ({ ...track, samples: chunks.map((c, i) => ({ bufIdx: buffers.push(c.bytes) - 1, offset: 0, size: c.bytes.length, dur: durs[i], cts: 0, sync: c.sync })) })), true);
}
async function openVideo(src, signal) {
  const video = document.createElement("video");
  video.muted = true; video.playsInline = true; video.preload = "auto";
  await patient(new Promise((resolve, reject) => { video.onloadeddata = resolve; video.onerror = () => reject(new Error("Couldn’t read this video.")); video.src = src; }), signal, undefined, "Couldn’t read this video.");
  return video;
}

// fields: start and length in seconds, an empty length for the rest, and size: "send", "keep" or the longest side in pixels.
// mp4 is the engine's MP4CAT. Returns the address of an MP4, or the given one when there is nothing to change.
// The browser encodes a video a little differently each time, and a paid step after this one finds the job it already
// paid for by exactly what it sent. So the same part of the same video is made once, and returned again.
const made = new Map();
export async function trimVideo(url, fields, { mp4, load, signal } = {}) {
  if (!globalThis.VideoEncoder || !globalThis.VideoDecoder || !globalThis.OffscreenCanvas) throw new Error(NO_VIDEO);
  const u8 = new Uint8Array(await bytesOf(url, signal, NO_BYTES, load));
  const part = { start: Math.max(0, number(fields.start, 0)), length: Math.max(0, number(fields.length, 0)), size: String(fields.size || "send") };
  const key = new Uint8Array(await crypto.subtle.digest("SHA-256", u8)).join() + JSON.stringify(part);
  for (let known; (known = made.get(key));) {   // several runs of one app at once want the same part: one makes it
    signal?.throwIfAborted();
    try { return await Promise.race([known, new Promise((_, stop) => signal?.addEventListener("abort", () => stop(signal.reason), { once: true }))]); }
    catch (e) { signal?.throwIfAborted(); if (e?.name !== "AbortError") throw e; }   // the other run was stopped, this one was not
  }
  signal?.throwIfAborted();
  const work = cutVideo(url, u8, part, mp4, signal);
  made.set(key, work);
  // Only a new file is kept, not the address of a video that was fine as it is.
  work.then((out) => { if (out === url) made.delete(key); }, () => made.delete(key));
  return work;
}
async function cutVideo(url, u8, { start, length, size }, mp4, signal) {
  const local = URL.createObjectURL(new Blob([u8], { type: "video/mp4" }));
  let video;
  try {
    // The file's own list of pictures and sounds, when it is an MP4 this can read.
    let film = null, sound = null, config = null, turn = null, whole;
    if (mp4.isMp4(u8)) try {
      const { tracks } = mp4.parseMp4(u8); film = tracks.find((t) => t.kind === "video"); sound = tracks.find((t) => t.kind === "audio") || null;
      const cfg = film?.codecCfg; turn = quarterTurns(u8);
      if (cfg && !film.edit?.complex && turn !== null && film.width && film.height && String.fromCharCode(...cfg.subarray(4, 8)) === "avcC") {
        config = { codec: "avc1." + [...cfg.subarray(9, 12)].map((n) => n.toString(16).padStart(2, "0")).join(""), description: cfg.subarray(8) };
        // A video of less than 720 lines that does not name its colors is played as BT.601. Chrome's decoder takes it for BT.709 unless told.
        if (film.height < 720 && globalThis.navigator?.userAgentData) config.colorSpace = { matrix: "smpte170m", primaries: "smpte170m", transfer: "smpte170m", fullRange: false };
        if (!(await VideoDecoder.isConfigSupported(config)).supported) config = null;
      }
    } catch (e) { if (e?.name === "AbortError") throw e; film = config = null; }
    let width, height, fps = 30;
    if (config) {
      const total = film.samples.reduce((sum, s) => sum + s.dur, 0) / film.timescale;
      whole = Math.min(total, film.edit ? (film.edit.end - film.edit.start) / film.timescale : Infinity);
      [width, height] = turn % 2 ? [film.height, film.width] : [film.width, film.height]; fps = film.samples.length / total;
    } else {
      whole = await videoSeconds(local, signal); video = await openVideo(local, signal);
      if (!video.requestVideoFrameCallback) throw new Error(NO_VIDEO);
      width = video.videoWidth; height = video.videoHeight;
      if (!width || !height) throw new Error("Couldn’t read this video.");
    }
    if (start >= whole - .01) throw new Error("The start is after the end of this video.");
    const end = length > 0 ? Math.min(whole, start + length) : whole, seconds = end - start, all = start < .01 && end > whole - .01;
    if (all && mp4.isMp4(u8) && (size === "keep" || (size === "send" ? u8.length <= SEND_BYTES : Math.max(width, height) <= number(size, 1280)))) return url;
    if (seconds > AT_MOST) throw new Error("The result would be longer than 10 minutes. Choose a shorter length.");

    // Sound: the packets as they are, or encoded again when they would take more than a quarter of the room or are not AAC.
    const quarter = size === "send" ? SEND_BYTES / 4 : Infinity;
    let heard = sound && keptSound(u8, sound, start, end);
    if (heard && !heard.chunks.length) heard = null, sound = null;   // the part lies after the last sound
    if ((sound || !film) && (!heard || weight(heard) > quarter)) {
      const decoded = await offlineAudio(1, 1, 48000).decodeAudioData(u8.slice().buffer).catch(() => null);
      signal?.throwIfAborted();
      if (!decoded && !heard && (sound || namesSound(u8.buffer))) throw new Error("Couldn’t read this video’s sound. Save it as an MP4 file and try again.");
      const smaller = decoded && await encodeSound(decoded, start, end, Math.round(clamp(quarter * 8 / seconds, 24000, 128000)), signal, mp4.writer);
      if (decoded && !smaller && !heard) throw new Error("This browser can’t shorten this video’s sound. Use a current version of Chrome or Edge.");
      heard = smaller || heard;
    }

    const part = { start, end, signal };
    for (let room = SEND_BYTES, tries = 0; ; tries++) {
      const plan = trimPlan({ width, height, fps, seconds, size, sound: weight(heard), room });
      if (!(await VideoEncoder.isConfigSupported(encoding(plan))).supported) throw new Error(NO_VIDEO);
      let film2;
      if (config) try { film2 = await encodePictures((add, busy) => decodeFrames(u8, film, config, part, add, busy), plan, turn, part, mp4.writer); }
      catch (e) { signal?.throwIfAborted(); config = null; }   // the player may still read it
      if (!film2) { video ??= await openVideo(local, signal); film2 = await encodePictures((add, busy) => playFrames(video, part, add, busy), plan, 0, part, mp4.writer); }
      const bytes = writeMp4(heard ? [film2, heard] : [film2], mp4);
      signal?.throwIfAborted();
      if (size !== "send" || bytes.length <= SEND_BYTES) return URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
      if (tries > 2) throw new Error(TOO_LONG);
      room *= .92 * SEND_BYTES / bytes.length;
    }
  } finally { if (video) { video.pause(); video.removeAttribute("src"); video.load(); } URL.revokeObjectURL(local); }
}

// The free media steps that need more than a few lines: Composite images, Mask, Mix audio, Trim video, Overlay video and Soundtrack's sound. They run on the visitor's own device.
// One module without imports, shared by the editor and the player. A downloaded app holds it as a plain script (packMediaTools).
// `load` is how a page reads a web address: fetch, or the player's fetchFile where fetch may not reach other sites.

const MAX_SIDE = 8192;
// Use the same complete numeric values as the executors. A blank field
// inherits its default, while "0" explicitly selects the edge.
const number = (value, fallback) => {
  if (typeof value !== "number" && !(typeof value === "string" && value.trim())) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};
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
    const [base, ...rest] = sizes;
    // Keep the original socket when a blank optional input drops out. Old graphs
    // have only the shared scale, x and y. Each layer inherits them until edited.
    const places = rest.map((s, i) => {
      const slot = s.slot ?? i + 2, value = (key) => number(fields[key + slot], number(fields[key], 50));
      const fit = Math.min(base.w / s.w, base.h / s.h) * (clamp(value("scale"), 1, 1000) / 100);
      const w = Math.max(1, Math.round(s.w * fit)), h = Math.max(1, Math.round(s.h * fit));
      return { x: Math.round((base.w - w) * (value("x") / 100)), y: Math.round((base.h - h) * (value("y") / 100)), w, h };
    });
    const rank = rest.map((s, i) => number(fields["z" + (s.slot ?? i + 2)], (s.slot ?? i + 2) - 1));
    const order = rank.map((_, i) => i + 1).sort((a, b) => rank[a - 1] - rank[b - 1]);
    return { width: base.w, height: base.h, places: [{ x: 0, y: 0, w: base.w, h: base.h }, ...places], order: [0, ...order] };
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
export async function readPicture(url, toData, signal) {
  signal?.throwIfAborted();
  const src = /^(data|blob):/i.test(url) ? url : await patient(toData(url), signal).catch((e) => {
    signal?.throwIfAborted();
    throw new Error("Couldn’t download one of the pictures. Save it to your device and add it with an Image input.", { cause: e });
  });
  signal?.throwIfAborted();
  return patient(openPicture(src), signal, undefined, "Couldn’t read one of the pictures.");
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

function drawComposite(ctx, pictures, fields, { width, height, places, order }) {
  const named = String(fields.background || "").trim();
  const color = BACKGROUNDS[named] || (/^#?[0-9a-f]{6}$/i.test(named) ? "#" + named.replace("#", "") : "");
  ctx.setTransform(ctx.canvas.width / width, 0, 0, ctx.canvas.height / height, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (color) { ctx.fillStyle = color; ctx.fillRect(0, 0, width, height); }
  for (const i of order || pictures.keys()) {
    const { x, y, w, h } = places[i];
    ctx.drawImage(pictures[i], x, y, w, h);
  }
}

// Both local previews use the final picture's geometry and draw at most 640 px.
export function previewComposite(canvas, pictures, slots, fields) {
  const plan = compositePlan(pictures.map((p, i) => ({ w: p.naturalWidth || 1, h: p.naturalHeight || 1, slot: slots[i] })), fields);
  const scale = Math.min(1, 640 / plan.width, 640 / plan.height);
  const width = Math.max(1, Math.round(plan.width * scale)), height = Math.max(1, Math.round(plan.height * scale));
  if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  drawComposite(ctx, pictures, fields, plan);
  return plan;
}

export async function composite(inputs, fields, { toData, signal } = {}) {
  // Older workflows can supply a whole list on one socket. Keep those pictures
  // together in list order. A plain list of URLs still works for direct callers.
  const entries = Array.isArray(inputs) ? inputs.map((url, i) => ({ url, slot: i + 1 })) :
    Object.keys(inputs).filter((port) => /^image\d*$/.test(port)).map((port) => ({ port, slot: +port.slice(5) || 1 }))
      .sort((a, b) => a.slot - b.slot).flatMap(({ port, slot }) => [].concat(inputs[port]).filter(Boolean).map((url) => ({ url, slot })));
  if (entries.length < 2) throw new Error("Connect at least two pictures.");
  const pictures = [];
  for (const { url } of entries) pictures.push(await readPicture(url, toData, signal));
  const plan = compositePlan(pictures.map((p, i) => ({ w: p.naturalWidth || 1, h: p.naturalHeight || 1, slot: entries[i].slot })), fields);
  if (plan.width > MAX_SIDE || plan.height > MAX_SIDE) throw new Error("The result would be larger than 8192 pixels. Make the pictures smaller with Resize / crop first.");
  const { canvas, ctx } = canvasOf(plan.width, plan.height);
  drawComposite(ctx, pictures, fields, plan);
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
// Adds the parts up. parts: [{ sound, at (seconds), gain, loop, most (seconds of it that are heard) }]. A sum louder than full scale
// is turned down as a whole.
function addedUp(parts, seconds, rate, channels) {
  const context = offlineAudio(channels, Math.max(1, Math.round(seconds * rate)), rate);
  for (const { sound, at = 0, gain = 1, loop = false, most } of parts) {
    const source = context.createBufferSource(), level = context.createGain();
    source.buffer = sound; source.loop = loop; level.gain.value = gain;
    source.connect(level).connect(context.destination);
    if (most == null) source.start(at); else source.start(at, 0, most);
  }
  return context.startRendering();
}
const addUp = async (...how) => wavUrl(await addedUp(...how));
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
const NO_SOUND = "Couldn’t read this video’s sound. Save it as an MP4 file and try again.";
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
// The first track of a kind ("vide" or "soun") of an MP4, and a way to look into its boxes.
function trackOf(u8, kind) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), inside = (b, type) => (b ? childBoxes(dv, b.body, b.end).filter((c) => c.type === type) : []);
  const moov = childBoxes(dv, 0, u8.length).find((b) => b.type === "moov");
  return { dv, inside, moov, track: inside(moov, "trak").find((t) => { const h = inside(inside(t, "mdia")[0], "hdlr")[0]; return h && String.fromCharCode(...u8.subarray(h.body + 8, h.body + 12)) === kind; }) };
}
// A phone films sideways and notes how far to turn the picture. Returns the quarter turns, or null for any other change.
function quarterTurns(u8) {
  const { dv, inside, track } = trackOf(u8, "vide"), head = inside(track, "tkhd")[0];
  if (!head || head.end - head.body < 44) return null;
  const at = (i) => dv.getInt32(head.end - 44 + 4 * i) / 65536, turn = [[1, 0, 0, 1], [0, 1, -1, 0], [-1, 0, 0, -1], [0, -1, 1, 0]].findIndex((m) => m.every((v, i) => at([0, 1, 3, 4][i]) === v));
  return turn < 0 ? null : turn;
}
// The movie clock includes sound before or after the picture track. An
// empty edit delays the sound, which decodeAudioData alone would miss.
function movieTiming(u8) {
  const { dv, inside, moov, track } = trackOf(u8, "soun"), list = inside(inside(track, "edts")[0], "elst")[0], head = inside(moov, "mvhd")[0];
  if (!head) return { late: 0, presentation: 0 };
  const wide = dv.getUint8(head.body) === 1, at = head.body + (wide ? 20 : 12), scale = dv.getUint32(at);
  const ticks = wide ? Number(dv.getBigUint64(at + 4)) : dv.getUint32(at + 4);
  const presentation = scale && ticks !== (wide ? Number(0xffffffffffffffffn) : 0xffffffff) ? ticks / scale : 0;
  if (!list || !scale) return { late: 0, presentation };
  const long = dv.getUint8(list.body) === 1, step = long ? 20 : 12; let wait = 0;
  for (let at = list.body + 8; at + step <= list.end && (long ? dv.getBigInt64(at + 8) : dv.getInt32(at + 4)) < 0; at += step) wait += long ? Number(dv.getBigUint64(at)) : dv.getUint32(at);
  return { late: wait / scale, presentation };
}

// When each picture of a track shows, in seconds, in the order of the file.
function shownAt({ samples, timescale, edit }) {
  const zero = edit ? edit.start : samples[0].cts; let at = 0;
  return samples.map((s) => { const t = (at + s.cts - zero) / timescale; at += s.dur; return t; });
}
// Pictures handed over by the browser's decoder, straight from the file. idle: a number that changes while nobody needs the next
// picture, for being ahead is not being stuck.
async function decodeFrames(u8, track, config, { start, end, signal, idle = () => 0 }, add, busy) {
  const { samples, timescale } = track, us = (t) => Math.round(t * 1e6), shown = shownAt(track);
  const order = [...shown].sort((a, b) => a - b), until = new Map(order.map((t, i) => [us(t), order[i + 1] ?? t + samples.at(-1).dur / timescale]));
  const first = samples.findLastIndex((s, i) => s.sync && shown[i] <= start + 1e-4), last = shown.findLastIndex((t) => t < end - 1e-4);
  let failure, out = 0; const moved = () => out + idle();
  const decoder = new VideoDecoder({ error: (e) => { failure ??= e; }, output(frame) {
    out++;
    try { const from = frame.timestamp / 1e6, to = until.get(frame.timestamp); if (!failure && to > start + 1e-3 && from < end - 1e-3) add(frame, from, to); }
    catch (e) { failure ??= e; } finally { frame.close(); }
  } });
  try {
    decoder.configure(config);
    for (let i = Math.max(0, first); i <= last; i++) {
      const full = () => !failure && (decoder.decodeQueueSize > 8 || busy() > 8);
      if (full()) await patient(drained(full, signal), signal, moved);
      signal?.throwIfAborted(); if (failure) throw failure;
      const s = samples[i];
      decoder.decode(new EncodedVideoChunk({ timestamp: us(shown[i]), type: s.sync ? "key" : "delta", data: u8.subarray(s.offset, s.offset + s.size) }));
    }
    await patient(decoder.flush(), signal, moved);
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
      // Each next timestamp ends the previous picture. Hold the last one to the
      // chosen end, even if presentation callbacks skipped frames on a busy tab.
      if (mediaTime > start - .05) add(video, mediaTime, end);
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

// A Firefox encoder writes two copies of the NAL header in each parameter
// set in avcC, even though its first encoded picture has the right bytes.
// The movie can play in a video element but fail in Video → frames. Only
// replace this exact record when the picture confirms both sets in full.
function encoderDescription(record, sample) {
  if (record[0] !== 1 || record[4] !== 3 || record[5] !== 1 || !sample) return record;
  const data = new DataView(sample.buffer, sample.byteOffset, sample.byteLength);
  const matches = (p, q, header) => {
    if (p + 2 > record.length) return 0;
    const size = record[p] * 256 + record[p + 1] - 1;
    if (size < 2 || q + 4 + size > sample.length || data.getUint32(q) !== size ||
        record[p + 2] !== header || sample[q + 4] !== header) return 0;
    for (let i = 0; i < size; i++) if (record[p + 3 + i] !== sample[q + 4 + i]) return 0;
    return size;
  };
  const sps = matches(6, 0, 0x67);
  if (sps < 4 || record[9 + sps] !== 1) return record;
  const pps = matches(10 + sps, 4 + sps, 0x68);
  if (!pps || 13 + sps + pps !== record.length) return record;
  return new Uint8Array([1, sample[5], sample[6], sample[7], 0xff, 0xe1,
    sps >> 8, sps & 255, ...sample.subarray(4, 4 + sps), 1,
    pps >> 8, pps & 255, ...sample.subarray(8 + sps, 8 + sps + pps)]);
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
      if (typeof picture === "function") picture(ctx);   // draws it itself
      else if (!asIs) {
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
  if (chunks[0].sync) description = encoderDescription(description, chunks[0].bytes);
  const ticks = [...times, Math.max(ends, times.at(-1) + .001)].map((t) => Math.round(t * scale)), entry = box("avc1", new Uint8Array(6), u16(1), new Uint8Array(16),
    u16(width), u16(height), u32(0x480000), u32(0x480000), u32(0), u16(1), new Uint8Array(32), u16(24), u16(0xffff), box("avcC", description));
  return { kind: "video", width, height, timescale: scale, stsdRaw: fullbox("stsd", 0, 0, u32(1), entry), chunks, durs: chunks.map((_, i) => ticks[i + 1] - ticks[i]) };
}
const encoding = ({ width, height, fps, bitrate }) => ({ codec: "avc1.42E034", width, height, framerate: fps, bitrate, avc: { format: "avc" }, latencyMode: "quality" });

// Local animations draw frames directly into the same encoder and muxer as Overlay video.
// Probe this before starting a paid step that would feed the renderer.
export async function animationReady(size) {
  if (typeof OffscreenCanvas === "undefined" || typeof VideoFrame === "undefined" || !globalThis.VideoEncoder?.isConfigSupported ||
      !(await VideoEncoder.isConfigSupported(encoding(trimPlan({ ...size, size: "keep" })))).supported)
    throw new Error("Rendering this animation needs an H.264 video encoder. Open this workflow in a recent version of Chrome, Edge or Safari.");
}

// An unchanged animation should give a downstream paid step the same bytes
// on retry, even when a browser would encode the pictures differently.
export async function animateFrames(size, draw, { mp4, signal, progress, recipe, pictures }) {
  const files = [];
  for (const picture of pictures) {
    signal?.throwIfAborted();
    // A data URL may hold SVG with literal percentages or Unicode text.
    // Preserve its serialized form, including the MIME type and charset.
    files.push(/^data:/i.test(picture.src) ? new TextEncoder().encode(picture.src)
      : await bytesOf(picture.src, signal, "Couldn’t read one of the pictures."));
  }
  return madeOnce(files, { animate2d: recipe, size }, signal, () => encodeAnimation(size, draw, mp4, signal, progress));
}
async function encodeAnimation(size, draw, mp4, signal, progress) {
  const plan = trimPlan({ ...size, size: "keep" }), count = Math.round(size.seconds * plan.fps);
  const video = await encodePictures(async (add, busy) => {
    for (let i = 0; i < count; i++) {
      signal?.throwIfAborted();
      for (const start = performance.now(); busy() > 5;) {
        if (performance.now() - start > 20000) throw new Error("The video encoder stopped responding. Try a shorter animation.");
        await pause(4);
        signal?.throwIfAborted();
      }
      add((ctx) => draw(ctx, i / count, i / plan.fps), i / plan.fps, (i + 1) / plan.fps);
      if ((i + 1) % 6 === 0 || i + 1 === count) {
        progress?.((i + 1) / count);
        await pause(0);
      }
    }
  }, plan, 0, { start: 0, end: count / plan.fps, signal }, mp4.writer);
  signal?.throwIfAborted();
  return URL.createObjectURL(new Blob([writeMp4([video], mp4)], { type: "video/mp4" }));
}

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
// A start below 0 leaves it silent until the sound begins.
async function encodeSound(sound, start, end, bitrate, signal, { box, fullbox, u16, u32 }) {
  const rate = 48000, channels = Math.min(2, sound.numberOfChannels), settings = { codec: "opus", sampleRate: rate, numberOfChannels: channels, bitrate };
  if (!globalThis.AudioEncoder || !(await AudioEncoder.isConfigSupported(settings)).supported) return null;
  const context = offlineAudio(channels, Math.max(1, Math.round((end - start) * rate)), rate), source = context.createBufferSource();
  source.buffer = sound; source.connect(context.destination); source.start(Math.max(0, -start), Math.max(0, start));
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
// files: what the video is made of; plan: how. asIs: an address that make() may hand back, which is no new file and is not kept.
async function madeOnce(files, plan, signal, make, asIs) {
  let key = JSON.stringify(plan);
  for (const u8 of files) key += new Uint8Array(await crypto.subtle.digest("SHA-256", u8)).join() + ";";
  for (let known; (known = made.get(key));) {   // several runs of one app at once want the same part: one makes it
    signal?.throwIfAborted();
    try { return await Promise.race([known, new Promise((_, stop) => signal?.addEventListener("abort", () => stop(signal.reason), { once: true }))]); }
    catch (e) { signal?.throwIfAborted(); if (e?.name !== "AbortError") throw e; }   // the other run was stopped, this one was not
  }
  signal?.throwIfAborted();
  const work = make();
  made.set(key, work);
  work.then((out) => { if (out === asIs) made.delete(key); }, () => made.delete(key));
  return work;
}
export async function trimVideo(url, fields, { mp4, load, signal } = {}) {
  if (!globalThis.VideoEncoder || !globalThis.VideoDecoder || !globalThis.OffscreenCanvas) throw new Error(NO_VIDEO);
  const u8 = new Uint8Array(await bytesOf(url, signal, NO_BYTES, load));
  const part = { start: Math.max(0, number(fields.start, 0)), length: Math.max(0, number(fields.length, 0)), size: String(fields.size || "send") };
  return madeOnce([u8], part, signal, () => cutVideo(url, u8, part, mp4, signal), url);
}
const BT601 = { matrix: "smpte170m", primaries: "smpte170m", transfer: "smpte170m", fullRange: false };
// The file's own list of pictures and sounds, when it is an MP4 this can read. Without a config only the browser's player may read it.
async function readMp4(u8, mp4) {
  let film = null, sound = null, config = null, turn = null, late = 0, presentation = 0;
  if (mp4.isMp4(u8)) try {
    ({ late, presentation } = movieTiming(u8));
    const { tracks } = mp4.parseMp4(u8); film = tracks.find((t) => t.kind === "video"); sound = tracks.find((t) => t.kind === "audio") || null;
    const cfg = film?.codecCfg; turn = quarterTurns(u8);
    if (cfg && !film.edit?.complex && turn !== null && film.width && film.height && String.fromCharCode(...cfg.subarray(4, 8)) === "avcC") {
      config = { codec: "avc1." + [...cfg.subarray(9, 12)].map((n) => n.toString(16).padStart(2, "0")).join(""), description: cfg.subarray(8) };
      // A video of less than 720 lines that does not name its colors is played as BT.601. Chrome's decoder takes it for BT.709 unless told.
      if (film.height < 720 && globalThis.navigator?.userAgentData) config.colorSpace = BT601;
      if (!(await VideoDecoder.isConfigSupported(config)).supported) config = null;
    }
  } catch (e) { if (e?.name === "AbortError") throw e; film = config = null; }
  if (!config) return { film, sound, late };
  const total = film.samples.reduce((sum, s) => sum + s.dur, 0) / film.timescale, [width, height] = turn % 2 ? [film.height, film.width] : [film.width, film.height];
  return { film, sound, late, presentation: sound ? presentation : 0, config, turn, width, height, fps: film.samples.length / total,
    seconds: Math.min(total, film.edit ? (film.edit.end - film.edit.start) / film.timescale : Infinity) };
}
// The sound of a part of a video: the packets as they are, or encoded again when they would take more than `most` bytes or are not
// AAC, or begin `late`. null when there is none.
async function ownSound(u8, { film, sound, late = 0 }, start, end, most, mp4, signal) {
  let heard = sound && keptSound(u8, sound, start, end);
  if (heard && !heard.chunks.length) heard = null, sound = null;   // the part lies after the last sound
  if ((sound || !film) && (!heard || weight(heard) > most)) {
    const decoded = await offlineAudio(1, 1, 48000).decodeAudioData(u8.slice().buffer).catch(() => null);
    signal?.throwIfAborted();
    if (!decoded && !heard && (sound || namesSound(u8.buffer))) throw new Error(NO_SOUND);
    const smaller = decoded && await encodeSound(decoded, start - late, end - late, Math.round(clamp(most * 8 / (end - start), 24000, 128000)), signal, mp4.writer);
    if (decoded && !smaller && !heard) throw new Error("This browser can’t shorten this video’s sound. Use a current version of Chrome or Edge.");
    heard = smaller || heard;
  }
  return heard;
}
async function cutVideo(url, u8, { start, length, size }, mp4, signal) {
  const local = URL.createObjectURL(new Blob([u8], { type: "video/mp4" }));
  let video;
  try {
    const read = await readMp4(u8, mp4);
    let { film, config, turn, width, height, fps = 30, seconds: whole } = read;
    if (!config) {
      whole = await videoSeconds(local, signal); video = await openVideo(local, signal);
      if (!video.requestVideoFrameCallback) throw new Error(NO_VIDEO);
      width = video.videoWidth; height = video.videoHeight;
      if (!width || !height) throw new Error("Couldn’t read this video.");
    }
    if (start >= whole - .01) throw new Error("The start is after the end of this video.");
    const end = length > 0 ? Math.min(whole, start + length) : whole, seconds = end - start, all = start < .01 && end > whole - .01;
    if (all && mp4.isMp4(u8) && (size === "keep" || (size === "send" ? u8.length <= SEND_BYTES : Math.max(width, height) <= number(size, 1280)))) return url;
    if (seconds > AT_MOST) throw new Error("The result would be longer than 10 minutes. Choose a shorter length.");

    const heard = await ownSound(u8, read, start, end, size === "send" ? SEND_BYTES / 4 : Infinity, mp4, signal);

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

/* ---------- Overlay video ---------- */

const UNREAD_VIDEO = "Couldn’t read one of the videos. Use an MP4 file.";

// Where the upper video goes on the lower one, in pixels: { x, y, w, h }. Its size is a percentage of the width, whatever its shape, so a
// tall one may reach over the edge. Fit inside only shrinks one that would be cut off. place names one of nine spots.
// x and y take its place: 0 is the left or top edge, 50 the middle and 100 the other edge, as in Composite images.
export function overlayPlan(below, top, fields = {}) {
  const { x, y, scale, fitInside } = overlaySpot(fields);
  let w = Math.max(1, Math.round(below.width * scale / 100)), h = Math.max(1, Math.round(w * top.height / top.width));
  if (fitInside && (w > below.width || h > below.height)) {
    const k = Math.min(below.width / top.width, below.height / top.height);
    w = Math.max(1, Math.round(top.width * k)); h = Math.max(1, Math.round(top.height * k));
  }
  return { x: Math.round((below.width - w) * x / 100), y: Math.round((below.height - h) * y / 100), w, h };
}
const overlaySpot = ({ place, x, y, scale, fitInside }) => {
  const spot = String(place || "bottom right"), at = (value, low, high) => clamp(number(value, low.test(spot) ? 0 : high.test(spot) ? 100 : 50), 0, 100);
  return { x: at(x, /left/, /right/), y: at(y, /top/, /bottom/), scale: clamp(number(scale, 30), 1, 400), fitInside: /^(true|1)$/i.test(String(fitInside)) };
};

// A placement check needs only the picture where the two videos first meet. Keep a small still for edits to size and
// position, and release both players as soon as the pictures arrive. The input owns its URL.
async function overlayStill(src, time, signal) {
  const video = document.createElement("video");
  video.muted = true; video.playsInline = true; video.preload = "auto";
  // WebKit can deliver frame callbacks but draw only transparent pixels
  // for a detached video or one with display:none.
  video.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;visibility:hidden;pointer-events:none";
  let callback, fallback;
  try {
    document.body.append(video);
    await patient(new Promise((ok, no) => {
      // loadeddata and seeked can both fire before drawImage has a picture.
      // Listen before loading, since the first frame can also come first.
      let ready = false, shown = false;
      const frame = () => { shown = true; if (ready) ok(); };
      const finish = () => {
        ready = true;
        if (shown) ok();
        // Paused background tabs and seeks within the same frame may send no callback.
        else fallback = setTimeout(ok, 200);
      };
      video.onerror = no;
      callback = video.requestVideoFrameCallback?.(frame);
      video.onloadeddata = () => {
        if (time === "end") time = Number.isFinite(video.duration) ? Math.max(0, video.duration - 1 / 60) : 0;
        if (!time || time >= video.duration) return finish();
        if (callback != null) video.cancelVideoFrameCallback(callback);
        shown = false;
        const sought = (_, { mediaTime }) => {
          if (mediaTime <= 0 || mediaTime > time + 1e-6) callback = video.requestVideoFrameCallback(sought);
          else frame();
        };
        callback = video.requestVideoFrameCallback?.(sought);
        video.onseeked = finish; video.currentTime = time;
      };
      video.src = src;
    }), signal);
    const { videoWidth: width, videoHeight: height, duration } = video, image = document.createElement("canvas");
    if (!width || !height) throw new Error(UNREAD_VIDEO);
    const k = Math.min(1, 640 / Math.max(width, height));
    image.width = Math.max(1, Math.round(width * k)); image.height = Math.max(1, Math.round(height * k));
    image.getContext("2d").drawImage(video, 0, 0, image.width, image.height);
    return { width, height, image, duration };
  } finally {
    clearTimeout(fallback);
    if (callback != null) video.cancelVideoFrameCallback(callback);
    video.onloadeddata = video.onseeked = video.onerror = null;
    video.remove(); video.removeAttribute("src"); video.load();
  }
}

// The white line is the exported frame. Show the whole top picture, hatching only the part outside that frame.
function showOverlay(box, low, high, fields, t) {
  const { width, height } = trimPlan({ ...low, size: "keep" }), { x, y, w, h } = overlayPlan({ width, height }, high, fields);
  const left = Math.max(0, -x), up = Math.max(0, -y), right = Math.max(0, x + w - width), down = Math.max(0, y + h - height);
  const cuts = [["Top", up], ["Bottom", down], ["Left", left], ["Right", right]].filter(([, px]) => px > 0);
  const W = left + width + right, H = up + height + down, k = Math.min(640 / W, 336 / H);
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d");
  canvas.width = Math.ceil(W * k) + 8; canvas.height = Math.ceil(H * k) + 8;
  canvas.style.cssText = "display:block;max-width:100%;max-height:172px;margin:.25rem auto;border-radius:.35rem";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", t("Video below") + " " + width + " × " + height + " px · " + t("Video on top") + " x " + x + " y " + y + " px");
  g.fillStyle = "#161924"; g.fillRect(0, 0, canvas.width, canvas.height);
  g.translate(4 + left * k, 4 + up * k); g.scale(k, k);
  g.fillStyle = "#000"; g.fillRect(0, 0, width, height);
  g.drawImage(low.image, 0, 0, width, height);
  g.drawImage(high.image, x, y, w, h);
  if (cuts.length) {
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.beginPath(); g.rect(-left, -up, W, H); g.rect(0, 0, width, height); g.clip("evenodd");
    g.resetTransform();
    g.fillStyle = "#16081970"; g.fillRect(0, 0, canvas.width, canvas.height);
    g.beginPath();
    for (let i = -canvas.height; i < canvas.width; i += 18) { g.moveTo(i, canvas.height); g.lineTo(i + canvas.height, 0); }
    g.strokeStyle = "#ffcb68c0"; g.lineWidth = 4; g.stroke();
    g.restore();
  }
  g.strokeStyle = "#70eaff"; g.lineWidth = 2 / k; g.strokeRect(x, y, w, h);
  g.strokeStyle = "#fff"; g.lineWidth = 3 / k; g.strokeRect(0, 0, width, height);
  const caption = t("Video on top") + " · " + w + " × " + h + " px";
  const note = document.createElement("strong");
  note.textContent = cuts.length ? "⚠ " + t("Cut off (striped)") + " · " + cuts.map(([edge, px]) => t(edge) + " " + px + " px").join(" · ") : t("Fully visible");
  box.replaceChildren(canvas, caption, document.createElement("br"), note);
}

// One view per editor card or app setting. A new clip, a wire going away, or a different start cancels the old read.
export function overlayPreview(box, t) {
  let current;
  return (sources, fields) => {
    const start = Math.max(0, number(fields?.start, 0)), spot = fields && overlaySpot(fields);
    if (spot && current && current.start === start && sources.every((src, i) => src === current.sources[i])) {
      if (Object.keys(spot).some((key) => spot[key] !== current.spot[key])) { current.spot = spot; current.paint?.(); }
      return;
    }
    current?.stop.abort(); current = null;
    box.hidden = true; box.replaceChildren();
    if (!fields || !sources.every((src) => typeof src === "string" && /^(data|blob):/i.test(src))) return;
    const view = current = { sources, spot, start, stop: new AbortController() };
    Promise.all(sources.map((src, i) => overlayStill(src, i ? 0 : start, view.stop.signal))).then(([low, high]) => {
      if (current !== view || !box.isConnected) return;
      box.hidden = false;
      if (start >= low.duration - .01) { box.textContent = t("The video on top starts after the other one has ended. Set an earlier start."); return; }
      view.paint = () => showOverlay(box, low, high, view.spot, t);
      view.paint();
    }).catch(() => {
      if (current !== view || !box.isConnected) return;
      view.stop.abort(); box.hidden = false; box.textContent = t("Placement preview unavailable.");
    });
  };
}

// Which moment of the upper video shows at time t of the lower one, or null when it isn't there. After its end the last picture
// stays, or it starts again ("loop"), or it is gone ("leave").
export function overlayMoment(t, { start = 0, ending, seconds }) {
  const at = t - start;
  return at < 0 || (at >= seconds && ending === "leave") ? null : at < seconds ? at : ending === "loop" ? at % seconds : seconds;
}
// From when to when each picture of the result shows. There is one for every picture of the lower video, which starts at one of
// `starts`, and more in between when the upper one has more a second, so that neither jerks.
export function overlayTimes(starts, seconds, rate) {
  const at = [0, ...new Set(starts.filter((t) => t > 1e-4 && t < seconds - 1e-4))].sort((a, b) => a - b);
  return at.flatMap((from, i) => {
    const long = (at[i + 1] ?? seconds) - from, n = Math.max(1, Math.round(long * rate));
    return Array.from({ length: n }, (_, k) => [from + long * k / n, from + long * (k + 1) / n]);
  });
}

// The pictures of a WebM with VP8 or VP9, as decodeFrames reads them, or null for another file. Transparency is a second picture beside
// each one, whose brightness says how solid it is: `clear` lists those. The file is a tree of [name, size, content]. Reading it flat,
// from one name to the next, also works for a recording that was never finished. late: how many seconds after the pictures its sound begins.
const WEBM_OPEN = new Set([0x18538067, 0x1549a966, 0x1654ae6b, 0xae, 0xe0, 0x1f43b675, 0xa0, 0x75a1, 0xa6]);   // Segment, Info, Tracks, TrackEntry, Video, Cluster, BlockGroup, BlockAdditions, BlockMore
export function readWebm(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), tracks = [], shots = [];
  if (u8.length < 64 || dv.getUint32(0) !== 0x1a45dfa3) return null;
  const num = (at, size) => { let n = 0; for (let i = 0; i < size; i++) n = n * 256 + u8[at + i]; return n; };
  let scale = 1e6, length = 0, cluster = 0, video, sound = null, mine = false;
  for (let at = 0; at + 2 <= u8.length;) {
    const a = Math.clz32(u8[at]) - 23, id = num(at, a); at += a;
    if (a > 4 || at >= u8.length) break;
    const b = Math.clz32(u8[at]) - 23;
    if (b > 8 || at + b > u8.length) break;
    let size = u8[at] & (0xff >> b), endless = size === 0xff >> b;
    for (let i = 1; i < b; i++) { size = size * 256 + u8[at + i]; endless &&= u8[at + i] === 0xff; }
    at += b;
    if (id === 0xae) tracks.push({});
    if (WEBM_OPEN.has(id)) continue;
    if (endless || at + size > u8.length) break;   // cut off: what came before still counts
    const track = tracks.at(-1);
    if (id === 0x2ad7b1) scale = num(at, size);
    else if (id === 0x4489) length = size === 4 ? dv.getFloat32(at) : size === 8 ? dv.getFloat64(at) : 0;
    else if (id === 0xd7) track.number = num(at, size);
    else if (id === 0x83) track.kind = num(at, size);
    else if (id === 0x86) track.codec = String.fromCharCode(...u8.subarray(at, at + size));
    else if (id === 0xb0) track.width = num(at, size);
    else if (id === 0xba) track.height = num(at, size);
    else if (id === 0x54b0) track.wide = num(at, size);   // the size to show it in
    else if (id === 0x54ba) track.high = num(at, size);
    else if (id === 0x54b2) track.unit = num(at, size);
    else if (id === 0x6d80) track.packed = true;
    else if (id === 0xe7) cluster = num(at, size);
    else if (id === 0xfb && mine) shots.at(-1).sync = false;   // this block leans on another one
    else if (id === 0xa5 && mine) shots.at(-1).clear = { offset: at, size };
    else if (id === 0xa3 || id === 0xa1) {
      video ??= tracks.find((t) => t.kind === 1);
      const n = Math.clz32(u8[at]) - 23, whose = num(at, n) - 2 ** (7 * n), flags = u8[at + n + 2];
      if (n > 8 || size < n + 3) break;
      const from = Math.round((cluster + dv.getInt16(at + n)) * scale / 1000);
      mine = whose === video?.number;
      if (!mine && sound == null && tracks.some((t) => t.kind === 2 && t.number === whose)) sound = from;
      if (mine && flags & 6) return null;
      if (mine) shots.push({ from, offset: at + n + 3, size: size - n - 3, cts: 0, sync: id === 0xa1 || !!(flags & 0x80) });
    }
    at += size;
  }
  if (!/^V_VP[89]$/.test(video?.codec) || video.packed || !video.width || !video.height || !shots[0]?.sync || shots.some((s, i) => i && s.from < shots[i - 1].from)) return null;
  const first = shots[0].from, last = shots.at(-1).from, step = shots.length > 1 ? (last - first) / (shots.length - 1) : 1e6 / 30, end = last - first + step, whole = length * scale / 1000 - first;
  const seconds = (whole > end + step ? whole : end) / 1e6;   // the file's own length may count a sound that goes on for a moment
  shots.forEach((s, i) => { s.dur = (shots[i + 1]?.from ?? first + seconds * 1e6) - s.from; });
  const key = u8.subarray(shots[0].offset), old = video.codec === "V_VP8", profile = key[0] >> 5 & 1 | key[0] >> 3 & 2, shown = video.unit ? {} : video;
  const config = { codec: old ? "vp8" : `vp09.0${profile}.10.${profile > 1 ? 10 : "08"}` };
  // As in readMp4, Chrome's decoder has to be told about BT.601. Its player takes a VP9 that doesn't name its colors for it at any size.
  if ((old ? video.height < 720 : profile < 1 && [0, 1, 3].includes(key[4] >> 5)) && globalThis.navigator?.userAgentData) config.colorSpace = BT601;
  const track = (samples) => ({ samples, timescale: 1e6 }), clear = shots.filter((s) => s.clear).map((s) => ({ ...s, ...s.clear, sync: s === shots[0] }));
  return { track: track(shots), clear: clear.length ? track(clear) : null, config, turn: 0, width: shown.wide || video.width, height: shown.high || video.height, fps: 1e6 / step, seconds,
    late: sound == null ? 0 : Math.max(0, sound - first) / 1e6,
    lead: sound == null ? 0 : Math.max(0, first - sound) / 1e6,
    presentation: sound != null && length > 0 ? length * scale / 1e9 : 0 };
}

// The pictures of a track one after another: at(t) gives { frame, from } for the one that shows at time t. Ask in rising order. An earlier
// time starts the track again. A picture lasts until the next call.
function reel(u8, track, config, seconds, signal) {
  let queue = [], last = Infinity, over, failure, wake, own, asked = false, calm = 0;
  const close = () => { own?.abort(); queue.forEach((p) => p.frame.close()); queue = []; }, begin = () => {
    close(); over = false; failure = null;
    const now = own = new AbortController(), done = (e) => { if (now === own) { over = true; failure = e; wake?.(); } };
    decodeFrames(u8, track, config, { start: 0, end: seconds, signal: now.signal, idle: () => asked ? calm : ++calm }, (frame, from) => { if (!now.signal.aborted) { queue.push({ frame: frame.clone(), from }); wake?.(); } }, () => queue.length > 2 ? 9 : 0).then(() => done(), done);
  };
  const stop = () => { own?.abort(signal.reason); wake?.(); };
  signal?.addEventListener("abort", stop);
  return {
    async at(t) {
      if (t < last) begin();
      for (last = t; ;) {
        signal?.throwIfAborted(); if (failure) throw failure;
        while (queue.length > 1 && queue[1].from <= t) queue.shift().frame.close();
        if (queue.length > 1 || over && queue.length) return queue[0];
        if (over) throw new Error(UNREAD_VIDEO);
        calm++; asked = true; await new Promise((r) => { wake = r; }); asked = false;
      }
    },
    close() { signal?.removeEventListener("abort", stop); close(); own = null; },
  };
}
// One picture with the colors of the first and as solid as the second is bright.
async function seeThrough(colors, solid) {
  const { width, height } = colors.visibleRect, size = colors.allocationSize(), all = new Uint8Array(size + width * height), other = new Uint8Array(solid.allocationSize());
  if (colors.format !== "I420" || solid.visibleRect.width !== width || solid.visibleRect.height !== height) throw new Error(UNREAD_VIDEO);
  await Promise.all([colors.copyTo(all.subarray(0, size)), solid.copyTo(other)]);
  all.set(other.subarray(0, width * height), size);
  return new VideoFrame(all, { format: "I420A", codedWidth: width, codedHeight: height, timestamp: 0, colorSpace: colors.colorSpace });
}
// A video as the two are read here: at(t) fetches the picture that shows at a moment, draw() puts it on a canvas. read is what
// readWebm or readMp4 found. Without a config, or byPlayer, the browser's player looks up every picture. That is slow, but reads more files.
async function openLayer(u8, read, byPlayer, signal) {
  if (read.config && !byPlayer) {
    const { film, track = film, clear, turn, seconds } = read, config = clear ? { ...read.config, hardwareAcceleration: "prefer-software" } : read.config;
    const colors = reel(u8, track, config, seconds, signal), solid = clear && reel(u8, clear, config, seconds, signal); let from = null, picture = null;
    return { ...read, starts: shownAt(track),
      async at(t) {
        const now = await colors.at(t);
        if (!solid) { picture = now.frame; return; }
        if (now === from) return;
        const how = await solid.at(t), next = how.from === now.from ? await seeThrough(now.frame, how.frame) : now.frame.clone();
        picture?.close(); picture = next; from = now;
      },
      draw(ctx, x, y, w, h) {
        const [a, b] = turn % 2 ? [h, w] : [w, h];
        ctx.save(); ctx.translate(x + w / 2, y + h / 2); ctx.rotate(turn * Math.PI / 2); ctx.drawImage(picture, -a / 2, -b / 2, a, b); ctx.restore();
      },
      close() { colors.close(); solid?.close(); if (solid) picture?.close(); picture = null; },
    };
  }
  const src = URL.createObjectURL(new Blob([u8])); let video, call = 0;
  const close = () => { if (video) { video.onerror = video.onseeked = null; video.removeAttribute("src"); video.load(); } URL.revokeObjectURL(src); };
  try {
    const seconds = await videoSeconds(src, signal); video = await openVideo(src, signal);
    const { videoWidth: width, videoHeight: height } = video;
    if (!width || !height || !video.requestVideoFrameCallback) throw new Error(UNREAD_VIDEO);
    return { width, height, fps: 30, seconds, starts: Array.from({ length: Math.ceil(seconds * 30) }, (_, i) => i / 30),
      async at(t) {
        const to = Math.min(t, Math.max(0, seconds - .001)), was = video.currentTime;
        if (Math.abs(was - to) < 1e-4) return;
        video.cancelVideoFrameCallback(call);
        await patient(new Promise((ok, no) => {
          // "seeked" can come before the new picture does, and a call for the old one may still be on its way. None comes when the picture stays the same.
          const look = (_, { mediaTime }) => { if (mediaTime > to + 1e-6 || to > was && mediaTime <= was) call = video.requestVideoFrameCallback(look); else ok(); };
          call = video.requestVideoFrameCallback(look);
          video.onseeked = () => setTimeout(ok, 60); video.onerror = () => no(new Error(UNREAD_VIDEO));
          video.currentTime = to;
        }), signal, undefined, UNREAD_VIDEO);
      },
      draw(ctx, x, y, w, h) { ctx.drawImage(video, x, y, w, h); }, close };
  } catch { close(); signal?.throwIfAborted(); throw new Error(UNREAD_VIDEO); }
}

// Lays one video over another and returns the address of an MP4 as long and as large as the lower one. fields: place, x, y, scale, fitInside, start,
// ending ("stay", "loop" or "leave") and sound ("below", "top" or "both"). progress(k) is told how much is done, from 0 to 1.
export async function overlayVideo(below, top, fields, { mp4, load, signal, progress } = {}) {
  if (!globalThis.VideoEncoder || !globalThis.VideoDecoder || !globalThis.OffscreenCanvas) throw new Error(NO_OVERLAY);
  if (!below) throw new Error("Connect the video below.");
  if (!top) throw new Error("Connect the video on top.");
  const files = []; for (const url of [below, top]) files.push(new Uint8Array(await bytesOf(url, signal, NO_BYTES, load)));
  const how = { ...overlaySpot(fields), start: Math.max(0, number(fields.start, 0)), ending: String(fields.ending || "stay"), sound: String(fields.sound || "below") };   // only what counts: with both numbers a place changes nothing
  return madeOnce(files, how, signal, () => layOver(files, how, mp4, signal, progress));
}
const NO_OVERLAY = "This browser can’t lay one video over another. Use a current version of Chrome, Edge or Safari.";
// Both operations open, decode and close the same two layers. A browser
// player can still read some files the direct decoder cannot.
async function videoPair(files, mp4, signal, render) {
  const reads = []; for (const u8 of files) reads.push(readWebm(u8) || await readMp4(u8, mp4));
  for (const read of reads) if (read.config && !(await VideoDecoder.isConfigSupported(read.config)).supported) read.config = null;
  for (let byPlayer = false; ; byPlayer = true) {
    const layers = [];
    try {
      for (let i = 0; i < 2; i++) layers.push(await openLayer(files[i], reads[i], byPlayer, signal));
      if (layers.some((l) => l.seconds > AT_MOST)) throw said("Each video can be 10 minutes long at most. Shorten it with a Trim video step.");
      const { pictures, heard } = await render(layers, reads);
      const bytes = writeMp4(heard ? [pictures, heard] : [pictures], mp4);
      signal?.throwIfAborted();
      return URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
    } catch (e) {
      signal?.throwIfAborted();
      if (byPlayer || e?.said) throw e;   // else the player may still read them
    } finally { layers.forEach((l) => l.close()); }
  }
}
async function layOver(files, how, mp4, signal, progress) {
  return videoPair(files, mp4, signal, async (layers, reads) => {
    const [low, high] = layers, { seconds } = low, when = { ...how, seconds: high.seconds };
    if (how.start >= seconds - .01) throw said("The video on top starts after the other one has ended. Set an earlier start.");
    const plan = trimPlan({ width: low.width, height: low.height, fps: Math.max(low.fps, high.fps), seconds, size: "keep" }), at = overlayPlan(plan, high, how);
    if (!(await VideoEncoder.isConfigSupported(encoding(plan))).supported) throw said(NO_OVERLAY);
    const heard = await overlaySound(files, reads, when, seconds, mp4, signal);
    const pictures = await encodePictures(async (add, busy) => {
      for (const [from, to] of overlayTimes(low.starts, seconds, plan.fps)) {
        const middle = (from + to) / 2, moment = overlayMoment(middle, when);   // the middle: a start that is off by a thousandth, as in a WebM, picks no other picture
        await low.at(middle); if (moment != null) await high.at(moment);
        signal?.throwIfAborted();
        add((ctx) => {
          ctx.fillRect(0, 0, plan.width, plan.height); low.draw(ctx, 0, 0, plan.width, plan.height);
          if (moment != null) high.draw(ctx, at.x, at.y, at.w, at.h);
        }, from, to);
        progress?.(to / seconds);
        if (busy() > 8) await patient(drained(() => busy() > 8, signal), signal, busy);
      }
    }, plan, 0, { start: 0, end: seconds, signal }, mp4.writer);
    return { pictures, heard };
  });
}
const said = (text) => Object.assign(new Error(text), { said: true });
// The sound of the lower video as it is, or both or the upper one written again. The upper one is heard while it shows.
async function overlaySound(files, reads, { start, ending, sound, seconds: long }, seconds, mp4, signal) {
  const decode = async (i) => {
    const heard = await offlineAudio(1, 1, 48000).decodeAudioData(files[i].slice().buffer).catch(() => null);
    signal?.throwIfAborted();
    if (!heard && namesSound(files[i].buffer)) throw said(NO_SOUND);
    return heard;
  };
  const above = /^(top|both)$/.test(sound) && await decode(1);
  if (!above) return sound === "top" ? null : ownSound(files[0], reads[0], 0, seconds, Infinity, mp4, signal);
  const parts = [], [wait, late] = reads.map((read) => read.late || 0), other = sound === "both" && await decode(0);
  if (other) parts.push({ sound: other, at: wait });
  for (let at = start; at < seconds; at += long) {
    if (late < long) parts.push({ sound: above, at: at + late, most: long - late });
    if (ending !== "loop") break;
  }
  if (!parts.length) return null;
  const sum = await addedUp(parts, seconds, 48000, parts.some((p) => p.sound.numberOfChannels > 1) ? 2 : 1), tracks = Array.from({ length: sum.numberOfChannels }, (_, c) => sum.getChannelData(c));
  signal?.throwIfAborted();
  let peak = 1; for (const track of tracks) for (const v of track) peak = Math.max(peak, Math.abs(v));
  if (peak > 1) for (const track of tracks) for (let i = 0; i < track.length; i++) track[i] /= peak;   // turned down as a whole, not cut off
  const heard = await encodeSound(sum, 0, seconds, 128000, signal, mp4.writer);
  if (!heard) throw said("This browser can’t write this sound. Keep the sound of the video below, or use a current version of Chrome or Edge.");
  return heard;
}

// Two clips, with a crossfade or a moving edge over their overlap. Keep the
// first clip's shape and fit the second inside it, with black at the edges.
const NO_TRANSITION = "This browser can’t blend videos. Use a current version of Chrome, Edge or Safari.";
export function transitionTiming(first, second, duration) {
  const a = Math.round(first * 30), b = Math.round(second * 30);
  if (!(a >= 2 && b >= 2)) throw said("Use two clips at least two frames long.");
  const overlap = Math.min(Math.round(duration * 30), a - 1, b - 1);
  return { overlap, start: a - overlap, frames: a + b - overlap };
}

function joinSettings(fields) {
  const effect = fields.effect == null || fields.effect === "" ? "crossfade" : fields.effect;
  const raw = fields.duration == null || fields.duration === "" ? 1 : fields.duration;
  const duration = typeof raw === "number" || typeof raw === "string" ? Number(raw) : NaN;
  if (!["crossfade", "wipeleft", "wiperight", "wipeup", "wipedown"].includes(effect)) throw new Error("Choose Crossfade or a wipe direction.");
  if (!(duration >= .1 && duration <= 10)) throw new Error("Set the overlap from 0.1 to 10 seconds.");
  return { effect, duration };
}

// The second frame includes any black bars. Composite it the same way
// when scrubbing two still frames as when exporting the full movie.
function blendFrame(ctx, next, effect, p) {
  const { width, height } = next;
  if (!p) return;
  ctx.save();
  if (effect === "crossfade") ctx.globalAlpha = p;
  else {
    const horizontal = effect === "wipeleft" || effect === "wiperight";
    const wide = horizontal ? Math.round(width * p) : width, tall = horizontal ? height : Math.round(height * p);
    ctx.beginPath();
    ctx.rect(effect === "wipeleft" ? width - wide : 0, effect === "wipeup" ? height - tall : 0, wide, tall);
    ctx.clip();
  }
  ctx.drawImage(next, 0, 0);
  ctx.restore();
}

function secondFrame({ width, height }, b) {
  const scale = Math.min(width / b.width, height / b.height);
  const w = even(b.width * scale), h = even(b.height * scale);
  return [(width - w) / 2, (height - h) / 2, w, h];
}

// Local stills only. Seeking two paused videos on every pointer movement
// would make the slider lag and could leave two video decoders open.
export function clipTransitionPreview(box, t) {
  let current;
  return (sources, fields) => {
    let how;
    if (fields && sources.every(src => typeof src === "string" && /^(data|blob):/i.test(src))) {
      try { how = joinSettings(fields); } catch { /* an unfinished entry hides the preview */ }
    }
    if (how && current && sources.every((src, i) => src === current.sources[i])) {
      current.how = how;
      current.paint?.();
      return;
    }
    current?.stop.abort(); current = null;
    box.hidden = true; box.replaceChildren();
    if (!how) return;
    const view = current = { sources, how, stop: new AbortController() };
    Promise.all(sources.map((src, i) => overlayStill(src, i ? 0 : "end", view.stop.signal))).then(([a, b]) => {
      if (current !== view || !box.isConnected) return;
      if (![a, b].every(clip => Number.isFinite(clip.duration) && clip.duration <= AT_MOST && Math.round(clip.duration * 30) >= 2)) return;
      const canvas = document.createElement("canvas"), next = document.createElement("canvas");
      const { width, height } = trimPlan({ ...a, size: 640 });
      canvas.width = next.width = width; canvas.height = next.height = height;
      canvas.style.cssText = "display:block;max-width:100%;max-height:154px;margin:.25rem auto;border-radius:.4rem";
      canvas.setAttribute("aria-hidden", "true");
      const pen = next.getContext("2d"), ctx = canvas.getContext("2d");
      pen.fillRect(0, 0, width, height);
      pen.drawImage(b.image, ...secondFrame(canvas, b));
      const slider = document.createElement("input"), timing = document.createElement("div");
      slider.type = "range"; slider.value = "50";
      slider.style.cssText = "display:block;width:100%;margin:0;padding:0;cursor:ew-resize;touch-action:pan-y;accent-color:var(--accent,#808cff)";
      const label = t("Preview on still frames");
      slider.setAttribute("aria-label", label);
      const draw = () => {
        ctx.drawImage(a.image, 0, 0, width, height);
        blendFrame(ctx, next, view.how.effect, +slider.value / 100);
      };
      slider.oninput = e => { e.stopPropagation(); draw(); };
      slider.onchange = e => e.stopPropagation();
      view.paint = () => {
        const { frames, overlap } = transitionTiming(a.duration, b.duration, view.how.duration);
        const seconds = count => (count / 30).toLocaleString(undefined, { maximumFractionDigits: 2 });
        timing.textContent = t("{a} s overlap · {b} s total").replace("{a}", seconds(overlap)).replace("{b}", seconds(frames));
        draw();
      };
      box.append(label, canvas, slider, timing);
      box.hidden = false;
      view.paint();
    }).catch(() => {
      if (current !== view || !box.isConnected) return;
      view.stop.abort(); box.hidden = false; box.textContent = t("Transition preview unavailable.");
    });
  };
}

export async function transitionVideo(first, second, fields, { mp4, load, signal, progress } = {}) {
  signal?.throwIfAborted();
  if (!first) throw new Error("Connect the first clip.");
  if (!second) throw new Error("Connect the second clip.");
  const { effect, duration } = joinSettings(fields);
  if (!globalThis.VideoEncoder || !globalThis.VideoDecoder || !globalThis.OffscreenCanvas) throw new Error(NO_TRANSITION);
  const files = [];
  for (const url of [first, second]) files.push(new Uint8Array(await bytesOf(url, signal, NO_BYTES, load)));
  return madeOnce(files, { transition: effect, duration }, signal, () => videoPair(files, mp4, signal, async ([a, b], reads) => {
    // A player already uses the movie clock. Direct decoders start at the
    // first picture, so hold the nearest frame when only sound is playing.
    const length = clip => Math.max(clip.seconds + (clip.lead || 0), clip.presentation || 0);
    if (length(a) > AT_MOST || length(b) > AT_MOST) throw said("Each video can be 10 minutes long at most. Shorten it with a Trim video step.");
    const timing = transitionTiming(length(a), length(b), duration), { start, overlap, frames } = timing;
    const plan = trimPlan({ width: a.width, height: a.height, size: 1920, fps: 30, seconds: frames / 30 });
    if (!(await VideoEncoder.isConfigSupported(encoding(plan))).supported) throw said(NO_TRANSITION);
    const heard = await transitionSound(files, reads, timing, mp4, signal);
    const { width, height } = plan, placement = secondFrame(plan, b);
    const next = new OffscreenCanvas(width, height), pen = next.getContext("2d", { alpha: false });
    pen.imageSmoothingQuality = "high";
    const pictures = await encodePictures(async (add, busy) => {
      for (let i = 0; i < frames; i++) {
        signal?.throwIfAborted();
        const p = clamp((i - start) / overlap, 0, 1);
        if (p < 1) await a.at(Math.max(0, (i + .5) / 30 - (a.lead || 0)));
        if (p > 0) {
          await b.at(Math.max(0, (i - start + .5) / 30 - (b.lead || 0)));
          pen.fillRect(0, 0, width, height);
          b.draw(pen, ...placement);
        }
        add((ctx) => {
          if (p < 1) { ctx.fillRect(0, 0, width, height); a.draw(ctx, 0, 0, width, height); }
          blendFrame(ctx, next, effect, p);
        }, i / 30, (i + 1) / 30);
        progress?.((i + 1) / frames);
        if (busy() > 8) await patient(drained(() => busy() > 8, signal), signal, busy);
      }
    }, plan, 0, { start: 0, end: frames / 30, signal }, mp4.writer);
    return { pictures, heard };
  }));
}

// Every visual transition fades sound over the same interval. A missing
// track is silence, and two silent inputs produce no audio track.
async function transitionSound(files, reads, { start, overlap, frames }, mp4, signal) {
  const sounds = [];
  for (const [i, file] of files.entries()) {
    if (reads[i].film && !reads[i].sound) continue;
    const sound = await offlineAudio(1, 1, 48000).decodeAudioData(file.slice().buffer).catch(() => null);
    signal?.throwIfAborted();
    if (!sound && (reads[i].sound || namesSound(file.buffer))) throw said(NO_SOUND);
    if (sound) sounds.push({ i, sound });
  }
  if (!sounds.length) return null;
  const mix = offlineAudio(2, frames * 1600, 48000), from = start / 30, to = (start + overlap) / 30;
  for (const { i, sound } of sounds) {
    const source = mix.createBufferSource(), level = mix.createGain();
    source.buffer = sound;
    level.gain.setValueAtTime(i ? 0 : 1, from);
    level.gain.linearRampToValueAtTime(i ? 1 : 0, to);
    source.connect(level).connect(mix.destination);
    source.start((i ? from : 0) + (reads[i].late || 0));
  }
  const audio = await mix.startRendering();
  signal?.throwIfAborted();
  const heard = await encodeSound(audio, 0, frames / 30, 128000, signal, mp4.writer);
  if (!heard) throw said("This browser can’t write this sound. Use a current version of Chrome or Edge.");
  return heard;
}

/* ---------- Long sounds: a part of a file, quiet places, Opus, parts put together ---------- */

// A long recording is never decoded at once: an hour would take over a gigabyte. A WAV, MP3 or M4A can be cut into files of
// their own instead, and only the piece that is needed is decoded.
const PIECE = 300;   // seconds that are decoded at a time
const MP3_KBPS = [[0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160]];
// What an MP3 frame says about itself: { rate, samples, mono, first: of MPEG 1, size in bytes }, or null when none begins here.
function mp3Frame(u8, at) {
  if (at + 4 > u8.length || u8[at] !== 0xff || (u8[at + 1] & 0xe6) !== 0xe2) return null;   // the marker of an MPEG frame, Layer III
  const version = (u8[at + 1] >> 3) & 3, first = version === 3, kbps = MP3_KBPS[first ? 0 : 1][u8[at + 2] >> 4], hz = [44100, 48000, 32000][(u8[at + 2] >> 2) & 3];
  if (version === 1 || !kbps || !hz) return null;
  const rate = first ? hz : version === 2 ? hz / 2 : hz / 4, samples = first ? 1152 : 576;
  return { rate, samples, mono: u8[at + 3] >> 6 === 3, first, size: Math.floor((samples / 8) * kbps * 1000 / rate) + ((u8[at + 2] >> 1) & 1) };
}
const textAt = (u8, at, length = 4) => String.fromCharCode(...u8.subarray(at, at + length));
// The frames of an MP3: { rate, samples (in each), mono, first, at: where each one begins, size: how long it is }, or null. A first frame
// that only describes the file is left out. When it says how many samples the encoder put before and after the sound: before, after.
function mp3Frames(u8) {
  let at = textAt(u8, 0, 3) === "ID3" ? 10 + ((u8[6] << 21) | (u8[7] << 14) | (u8[8] << 7) | u8[9]) + (u8[5] & 16 ? 10 : 0) : 0;
  const same = (a, b) => a && b && a.rate === b.rate && a.first === b.first, start = Math.min(u8.length, at + 65536), out = { at: [], size: [] };
  let head = null;
  for (; at < start; at++) { head = mp3Frame(u8, at); if (head && same(head, mp3Frame(u8, at + head.size))) break; head = null; }
  if (!head) return null;
  const tag = at + 4 + (head.first ? (head.mono ? 17 : 32) : head.mono ? 9 : 17);
  let before = 0, after = 0;
  if (/^(Xing|Info)$/.test(textAt(u8, tag))) {
    const has = u8[tag + 7], own = tag + 8 + (has & 1 ? 4 : 0) + (has & 2 ? 4 : 0) + (has & 4 ? 100 : 0) + (has & 8 ? 4 : 0), [a, b, c] = u8.subarray(own + 21, own + 24);
    if (/^(LAME|Lav[cf])$/.test(textAt(u8, own))) { before = ((a << 4) | (b >> 4)) + 529; after = (((b & 15) << 8) | c) - 529; }   // a decoder adds 529 of its own
    at += head.size;
  } else if (textAt(u8, at + 36) === "VBRI") at += head.size;
  for (let frame, lost = 0; at < u8.length && lost < 65536;) {
    frame = mp3Frame(u8, at);
    if (!same(head, frame) || at + frame.size > u8.length) { at++; lost++; continue; }
    out.at.push(at); out.size.push(frame.size); at += frame.size; lost = 0;
  }
  return out.at.length ? Object.assign(out, { rate: head.rate, samples: head.samples, mono: head.mono, first: head.first, before, after }) : null;
}
// The format and the samples of a WAV: { head: its fmt chunk, bytes: a second takes, block: a sample takes, rate, channels, data }, or null.
function wavParts(u8) {
  if (textAt(u8, 0) !== "RIFF" || textAt(u8, 8) !== "WAVE") return null;
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  for (let at = 12, head = null; at + 8 <= u8.length;) {
    const size = dv.getUint32(at + 4, true), name = textAt(u8, at);
    if (name === "fmt ") head = u8.slice(at, at + 8 + size);
    if (name === "data") {
      if (!head || head.length < 24) return null;
      const fmt = new DataView(head.buffer), bytes = fmt.getUint32(16, true), block = fmt.getUint16(20, true);
      return bytes && block ? { head, bytes, block, channels: fmt.getUint16(10, true), rate: fmt.getUint32(12, true), data: u8.subarray(at + 8, Math.min(u8.length, size && size < 0xffffffff - 64 ? at + 8 + size : u8.length)) } : null;
    }
    at += 8 + size + (size & 1);
  }
  return null;
}
// Only integer PCM is safe to send unchanged to a PCM-only transcription model.
// Count complete sample frames in the actual data chunk, not seconds inferred from file size or MIME type.
export function pcmWavSeconds(buffer) {
  const raw = new Uint8Array(buffer), wav = wavParts(raw);
  if (!wav) return null;
  const { head, rate, channels, block, bytes, data } = wav, fmt = new DataView(head.buffer), bits = fmt.getUint16(22, true);
  const header = new DataView(raw.buffer);
  if (header.getUint32(4, true) !== raw.length - 8 || header.getUint32(data.byteOffset - 4, true) !== data.length) return null;
  if (fmt.getUint16(8, true) !== 1 || ![8, 16, 24, 32].includes(bits) || !rate || !channels ||
      block !== channels * bits / 8 || bytes !== rate * block || data.length % block) return null;
  return data.length / block / rate;
}
function wavFile(head, data) {
  const size = data.reduce((sum, d) => sum + (d.size ?? d.length), 0), top = new Uint8Array(20 + head.length), dv = new DataView(top.buffer);
  top.set([82, 73, 70, 70]); dv.setUint32(4, 12 + head.length + size, true); top.set([87, 65, 86, 69], 8); top.set(head, 12);
  top.set([100, 97, 116, 97], 12 + head.length); dv.setUint32(16 + head.length, size, true);
  return [top, ...data];
}
// What stands in front of every AAC packet when it travels without its MP4, or null for a kind of AAC that can't. esds: the box with the settings.
function adtsHead(esds) {
  const u8 = esds.subarray(12); let at = 0;
  const open = () => { const tag = u8[at++]; let size = 0, byte; do { byte = u8[at++]; size = (size << 7) | (byte & 127); } while (byte & 128); return { tag, end: at + size }; };
  while (at < u8.length) {
    const { tag, end } = open();
    if (tag === 3) at += 3; else if (tag === 4) at += 13;
    else if (tag === 5) {
      const bits = (u8[at] << 16) | (u8[at + 1] << 8) | u8[at + 2], kind = bits >> 19, rate = (bits >> 15) & 15, channels = (bits >> 11) & 15, profile = kind === 5 || kind === 29 ? 1 : kind - 1;
      if (profile < 0 || profile > 3 || rate > 12 || !channels || channels > 7) return null;
      return Object.assign((length) => { const n = length + 7; return Uint8Array.of(0xff, 0xf1, (profile << 6) | (rate << 2) | (channels >> 2), ((channels & 3) << 6) | (n >> 11), (n >> 3) & 255, ((n & 7) << 5) | 31, 0xfc); }, { channels: Math.min(2, channels) });
    } else at = end;
  }
  return null;
}
const joined = (chunks) => { const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0)); let at = 0; for (const c of chunks) { out.set(c, at); at += c.length; } return out; };
// A long WAV, MP3, M4A or MP4: { seconds, rate, channels, part(start, seconds) }. part gives { bytes, offset }, a small file and where in it
// the part begins. null for any other file: that is decoded at once, so it may not be too long. mp4 is the engine's MP4CAT, seconds what the
// browser says about its length, if anything.
export function longSound(buffer, mp4, seconds) {
  const u8 = new Uint8Array(buffer), wav = wavParts(u8);
  if (wav) return { seconds: wav.data.length / wav.bytes, rate: wav.rate, channels: wav.channels, part(start, seconds) {   // a tenth of a second more on both sides, for a clean change of rate
    const at = (t) => Math.max(0, Math.floor(t * wav.bytes / wav.block) * wav.block), from = at(start - .1);
    return { bytes: joined(wavFile(wav.head, [wav.data.subarray(from, at(start + seconds + .1))])).buffer, offset: start - from / wav.bytes };
  } };
  // Frames or packets in a row. A few more on both sides: a decoder needs the ones before to get the first right.
  const row = (rate, channels, count, long, zero, all, bytes) => ({ rate, channels, seconds: all, part(start, seconds) {
    const from = Math.max(0, Math.floor((start + zero) / long) - 12), to = Math.min(count, Math.ceil((start + zero + seconds) / long) + 3);
    return { bytes: bytes(from, to).buffer, offset: start + zero - from * long };
  } });
  if (mp4?.isMp4(u8)) try {
    const track = mp4.parseMp4(u8).tracks.find((t) => t.kind === "audio"), cfg = track?.codecCfg, first = track?.samples[0]?.dur;
    const head = cfg && textAt(cfg, 4) === "esds" && !track.edit?.complex && track.samples.every((s, i) => s.dur === first || i === track.samples.length - 1) && adtsHead(cfg);
    if (head) return row(track.timescale >= 8000 && track.timescale <= 96000 ? track.timescale : 48000, head.channels, track.samples.length, first / track.timescale, (track.edit?.start || 0) / track.timescale,
      (Math.min(track.samples.length * first, track.edit?.end ?? Infinity) - (track.edit?.start || 0)) / track.timescale,
      (from, to) => joined(track.samples.slice(from, to).flatMap((s) => [head(s.size), u8.subarray(s.offset, s.offset + s.size)])));
  } catch {}
  const mp3 = !mp4?.isMp4(u8) && mp3Frames(u8);
  if (mp3) return row(mp3.rate, mp3.mono ? 1 : 2, mp3.at.length, mp3.samples / mp3.rate, mp3.before / mp3.rate, (mp3.at.length * mp3.samples - mp3.before - mp3.after) / mp3.rate, (from, to) => u8.slice(mp3.at[from], mp3.at[to - 1] + mp3.size[to - 1]));
  const film = /V_(VP|AV|MPEG)/.test(textAt(u8, 0, 4096));   // a WebM with pictures: its size says nothing about its sound
  if (seconds > 2700 || (!seconds && u8.length > 3e7 && !film)) throw new Error("This recording is too long to open in this format. Save it as an MP3, M4A or WAV file and try again.");
  return null;
}
const UNREAD = "Couldn’t read this sound. Use an MP3 or WAV file.";
// Any sound, to be read in parts. A file that can't be cut is decoded at once, at the low rate of speech.
export async function openSound(buffer, { mp4, seconds, signal } = {}) {
  const long = longSound(buffer, mp4, seconds);
  if (long) return long;
  const sound = await offlineAudio(1, 1, 16000).decodeAudioData(buffer).catch(() => { throw new Error(UNREAD); });
  signal?.throwIfAborted();
  return { seconds: sound.duration, sound };
}
// `seconds` of it from `start` on, at this rate and with so many channels.
async function readPart(from, start, seconds, rate, channels, signal) {
  const small = from.sound ? { offset: start } : from.part(start, seconds);
  // Web Audio rejects very low sample rates. A PCM piece from wavFile has its fmt chunk first.
  // Decode at the output rate and slow playback by the same factor, preserving pitch and timing.
  let speed = 1;
  if (from.rate < 3000 && small.bytes && pcmWavSeconds(small.bytes) != null) {
    const fmt = new DataView(small.bytes);
    fmt.setUint32(24, rate, true);
    fmt.setUint32(28, rate * fmt.getUint16(32, true), true);
    speed = from.rate / rate;
  }
  const sound = from.sound || await offlineAudio(1, 1, rate).decodeAudioData(small.bytes).catch(() => { throw new Error(UNREAD); });
  signal?.throwIfAborted();
  const context = offlineAudio(channels, Math.max(1, Math.round(seconds * rate)), rate), source = context.createBufferSource();
  if (speed !== 1) source.playbackRate.value = speed;
  source.buffer = sound; source.connect(context.destination); source.start(0, Math.max(0, small.offset) * speed);
  return context.startRendering();
}
const wavHead = (rate, channels) => { const dv = new DataView(new ArrayBuffer(24)); [102, 109, 116, 32].forEach((c, i) => dv.setUint8(i, c)); dv.setUint32(4, 16, true); dv.setUint16(8, 1, true); dv.setUint16(10, channels, true);
  dv.setUint32(12, rate, true); dv.setUint32(16, rate * channels * 2, true); dv.setUint16(20, channels * 2, true); dv.setUint16(22, 16, true); return new Uint8Array(dv.buffer); };
function pcm(sound) {
  const channels = sound.numberOfChannels, out = new Int16Array(sound.length * channels);
  for (let c = 0; c < channels; c++) { const from = sound.getChannelData(c); for (let i = 0, at = c; i < from.length; i++, at += channels) { const v = Math.max(-1, Math.min(1, from[i])); out[at] = v < 0 ? v * 0x8000 : v * 0x7fff; } }
  return new Uint8Array(out.buffer);
}
// A part of a long sound as a WAV file, five minutes at a time.
export async function cutLongSound(sound, start, seconds, rate, channels, signal) {
  const data = [];
  for (let at = 0; at < seconds - 1e-6; at += PIECE) data.push(new Blob([pcm(await readPart(sound, start + at, Math.min(PIECE, seconds - at), rate, channels, signal))]));   // a Blob may leave the memory
  return new Blob(wavFile(wavHead(rate, channels), data), { type: "audio/wav" });
}

// The middle of the quietest third of a second. Of several that are as quiet, the one nearest to the middle of the samples.
export function quietPlace(samples, rate) {
  const step = Math.round(rate / 20), loud = [];
  for (let at = 0; at + step <= samples.length; at += step) { let sum = 0; for (let i = at; i < at + step; i++) sum += samples[i] * samples[i]; loud.push(sum / step); }
  let best = Math.floor(samples.length / 2), least = Infinity, far = Infinity;
  for (let i = 0; i + 6 <= loud.length; i++) {
    const sum = Math.max(1e-7, loud.slice(i, i + 6).reduce((a, b) => a + b, 0)), off = Math.abs(i + 3 - loud.length / 2);   // below that everything counts as silence
    if (sum < least || (sum === least && off < far)) { least = sum; far = off; best = (i + 3) * step; }
  }
  return best;
}

const OGG_CRC = new Uint32Array(256).map((_, i) => { let v = i << 24; for (let k = 0; k < 8; k++) v = v & 0x80000000 ? (v << 1) ^ 0x04c11db7 : v << 1; return v >>> 0; });
// Opus packets of 20 ms each as an OGG file. skip and length count samples at 48 kHz: what the decoder drops first, and the sound itself.
export function oggFile(packets, length, skip = 312) {
  const text = (s) => [...s].map((c) => c.charCodeAt(0)), u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24], out = [];
  const page = (list, granule, kind) => {
    const laces = list.flatMap((p) => [...Array(Math.floor(p.length / 255)).fill(255), p.length % 255]);
    const bytes = joined([Uint8Array.of(...text("OggS"), 0, kind, ...u32(granule >>> 0), ...u32(Math.floor(granule / 2 ** 32)), ...u32(1), ...u32(out.length), 0, 0, 0, 0, laces.length, ...laces), ...list]);
    let crc = 0; for (const b of bytes) crc = ((crc << 8) ^ OGG_CRC[(crc >>> 24) ^ b]) >>> 0;
    bytes.set(u32(crc), 22); out.push(bytes);
  };
  page([Uint8Array.of(...text("OpusHead"), 1, 1, skip & 255, skip >> 8, ...u32(16000), 0, 0, 0)], 0, 2);
  page([Uint8Array.of(...text("OpusTags"), 8, 0, 0, 0, ...text("nanoodle"), 0, 0, 0, 0)], 0, 0);
  for (let i = 0; i < packets.length; i += 50) {
    const last = i + 50 >= packets.length;
    page(packets.slice(i, i + 50), last ? skip + length : (i + 50) * 960, last ? 4 : 0);
  }
  return new Blob(out, { type: "audio/ogg" });
}
// Mono sound at 16 kHz as Opus in an OGG file, about 180 kB a minute.
async function encodeSpeech(samples, signal) {
  const block = 320, packets = []; let failure, skip = 312;
  const encoder = new AudioEncoder({ error: (e) => { failure ??= e; }, output(chunk, meta) {
    const head = meta?.decoderConfig?.description;
    if (head) { const v = ArrayBuffer.isView(head) ? new DataView(head.buffer, head.byteOffset, head.byteLength) : new DataView(head); if (v.byteLength >= 12) skip = v.getUint16(10, true); }
    const bytes = new Uint8Array(chunk.byteLength); chunk.copyTo(bytes); packets.push(bytes);
  } });
  try {
    encoder.configure({ codec: "opus", sampleRate: 16000, numberOfChannels: 1, bitrate: 24000 });
    for (let at = 0; at < samples.length + block; at += block) {   // one block more, because the decoder drops the first few milliseconds
      const full = () => !failure && encoder.encodeQueueSize > 64;
      if (full()) await patient(drained(full, signal), signal, () => packets.length);
      signal?.throwIfAborted(); if (failure) throw failure;
      const data = new Float32Array(block); data.set(samples.subarray(at, Math.min(at + block, samples.length)));
      const piece = new AudioData({ format: "f32-planar", sampleRate: 16000, numberOfFrames: block, numberOfChannels: 1, timestamp: Math.round(at * 1e6 / 16000), data });
      try { encoder.encode(piece); } finally { piece.close(); }
    }
    await patient(encoder.flush(), signal, () => packets.length);
  } finally { if (encoder.state !== "closed") encoder.close(); }
  if (failure) throw failure;
  return oggFile(packets, samples.length * 3, skip);
}
// One part of a recording for a speech model: { file, start, end }. plan: { count, length of each part in seconds, give, ogg }. The place of a
// cut may move by half of give to either side, to where it is quiet, and it is always the same place, so a part can be made again. ogg: as
// Opus in an OGG file, else as WAV.
export async function speechPart(sound, plan, nth, signal) {
  const rate = 16000, cut = async (i) => {
    if (i <= 0) return 0; if (i >= plan.count) return sound.seconds;
    if (!plan.give) return i * plan.length;
    const from = i * plan.length - plan.give / 2, near = await readPart(sound, from, plan.give, rate, 1, signal);
    return from + quietPlace(near.getChannelData(0), rate) / rate;
  };
  const start = await cut(nth), end = await cut(nth + 1), pieces = [];
  for (let at = start; at < end - 1e-6; at += PIECE) pieces.push(await readPart(sound, at, Math.min(PIECE, end - at), rate, 1, signal));
  if (!plan.ogg) return { file: new Blob(wavFile(wavHead(rate, 1), pieces.map(pcm)), { type: "audio/wav" }), start, end };
  const samples = new Float32Array(pieces.reduce((sum, p) => sum + p.length, 0)); let at = 0;
  for (const p of pieces) { samples.set(p.getChannelData(0), at); at += p.length; }
  return { file: await encodeSpeech(samples, signal), start, end };
}

// A name for a file or a text that costs little: the same bytes get the same one.
export function mark(data) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data); let a = 0x811c9dc5, b = 5381;
  for (let i = 0; i < bytes.length; i++) { a = Math.imul(a ^ bytes[i], 0x01000193); b = (Math.imul(b, 33) + bytes[i]) | 0; }
  return [bytes.length, a >>> 0, b >>> 0].map((v) => v.toString(36)).join("-");
}
// Paid requests that make one result together, sent one after another. What is paid for stays in `kept` (a Map) under `key` until finish()
// has made the result, so after a Stop or a failed part the next run sends only the rest. Stop does not end a request that is on its way:
// its answer is kept too. send(i) sends part i, step(i) tells that it begins, last(part) says whether the rest is of no use, t translates.
export async function inParts({ kept, key, count, send, finish, step, last, signal, t = (s) => s }) {
  if (!kept.has(key)) kept.set(key, []);
  const done = kept.get(key), stopped = new Promise((_, no) => signal?.addEventListener("abort", () => no(signal.reason), { once: true }));
  stopped.catch(() => {});
  for (let i = 0; i < count;) {
    signal?.throwIfAborted();
    if (!done[i]) { step?.(i); const sent = send(i).catch((e) => { if (done[i] === sent) delete done[i]; throw e; }); done[i] = sent; }
    try { const part = await Promise.race([done[i], stopped]); i++; if (last?.(part)) break; }
    catch (e) {
      if (signal?.aborted) throw e;
      if (e?.name === "AbortError") continue;   // it belonged to the run before and never left
      if (count > 1) try { e.message += " " + t("Part {i} of {n} failed. Run this step again: it sends only the parts that are missing.").replace("{i}", i + 1).replace("{n}", count); } catch {}
      throw e;
    }
  }
  const out = await finish(await Promise.all(done.filter(Boolean)));
  kept.delete(key);
  return out;
}

// Sounds of the same kind as one file, one after another: a Speech model's answers. MP3s and WAVs that match are put together as they are.
// Others are decoded and become a WAV.
export async function joinSounds(files) {
  const all = await Promise.all(files.map(async (f) => new Uint8Array(await f.arrayBuffer()))), alike = (list, ...keys) => list.every((x) => x && keys.every((k) => String(x[k]) === String(list[0][k])));
  const wavs = all.map(wavParts);
  if (alike(wavs, "head")) return new Blob(wavFile(wavs[0].head, wavs.map((w) => w.data)), { type: "audio/wav" });
  const mp3s = all.map((u8, i) => wavs[i] ? null : mp3Frames(u8));
  if (alike(mp3s, "rate", "first", "mono")) return new Blob(mp3File(mp3s.map((m, i) => ({ ...m, u8: all[i] }))), { type: "audio/mpeg" });
  try {
    const sounds = []; for (const u8 of all) sounds.push(await offlineAudio(1, 1, 48000).decodeAudioData(u8.slice().buffer));
    const channels = Math.min(2, Math.max(...sounds.map((s) => s.numberOfChannels))), data = [];
    for (const sound of sounds) data.push(new Blob([pcm(await readPart({ sound }, 0, sound.duration, 48000, channels))]));
    return new Blob(wavFile(wavHead(48000, channels), data), { type: "audio/wav" });
  } catch { return new Blob(files, { type: files[0].type }); }   // sound without a header, or nothing this browser can read: still all of it
}
// The frames of several MP3s, with a first frame that tells players how long it all is and where to find a place in it.
function mp3File(list) {
  const frames = list.flatMap((m) => m.at.map((at, i) => m.u8.subarray(at, at + m.size[i]))), { first, mono } = list[0], side = 4 + (first ? (mono ? 17 : 32) : mono ? 9 : 17);
  const head = frames[0].slice(0, 4); head[1] |= 1;   // no checksum
  for (let kbps = 1; kbps < 15; kbps++) { head[2] = (kbps << 4) | (head[2] & 12); if (mp3Frame(head, 0).size >= side + 116) break; }
  const top = new Uint8Array(mp3Frame(head, 0).size), dv = new DataView(top.buffer), total = top.length + frames.reduce((sum, f) => sum + f.length, 0);
  top.set(head); top.set([73, 110, 102, 111, 0, 0, 0, 7], side); dv.setUint32(side + 8, frames.length); dv.setUint32(side + 12, total);   // "Info", then: frames, bytes and places follow
  for (let i = 0, n = 0, at = top.length; i < 100; i++) { for (; n < Math.floor(i * frames.length / 100); n++) at += frames[n].length; top[side + 16 + i] = Math.min(255, Math.floor(at * 256 / total)); }
  return [top, ...frames];
}

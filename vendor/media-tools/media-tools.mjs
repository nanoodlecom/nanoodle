// The free media steps that need more than a few lines: Composite images, Mix audio and Soundtrack's sound. They run on the visitor's own device.
// One module without imports, shared by the editor and the player. A downloaded app holds it as a plain script (packMediaTools).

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

/* ---------- Mix audio, and the sound a Soundtrack keeps ---------- */

const LONGEST = 20 * 60;   // seconds; a mix is held in memory, uncompressed
const percent = (value) => clamp(number(value, 100), 0, 400) / 100;

// The bytes behind a data:, blob: or web address. The site does not let a page fetch a data: address.
async function bytesOf(url, signal, sorry) {
  if (/^data:/i.test(url)) {
    const comma = url.indexOf(","), body = url.slice(comma + 1);
    const text = /;base64$/i.test(url.slice(0, comma)) ? atob(body) : decodeURIComponent(body), out = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
    return out.buffer;
  }
  try {
    const r = await fetch(url, { signal });
    if (r.ok) return await r.arrayBuffer();
  } catch (e) { if (e?.name === "AbortError") throw e; }
  throw new Error(sorry);
}
function offlineAudio(channels, frames, rate) {
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext;
  if (!Offline) throw new Error("This browser can’t edit sound. Use a current version of Chrome, Edge, Firefox or Safari.");
  return new Offline(channels, frames, rate);
}
async function readSound(url, rate, signal) {
  const bytes = await bytesOf(url, signal, "Couldn’t download one of the sounds. Save it to your device and add it with an Audio input.");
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
export async function mixAudio(inputs, fields, { signal } = {}) {
  const rate = 44100, slot = (port) => +(port.slice("audio".length) || 1), sounds = [];
  for (const port of Object.keys(inputs).filter((k) => /^audio\d*$/.test(k)).sort((a, b) => slot(a) - slot(b)))
    for (const url of [inputs[port]].flat().filter(Boolean)) { const sound = await readSound(url, rate, signal); sounds.push({ port, sound, seconds: sound.duration }); }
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
// The video's own sound with the new one over it, exactly as long as the video. src and audio are data: or blob: addresses.
export async function soundtrackMix(src, audio, { loop = false, videoVolume, audioVolume, signal } = {}) {
  const rate = 48000, seconds = await videoSeconds(src, signal);
  if (seconds > LONGEST) throw new Error("This video is longer than 20 minutes. Use a shorter one to keep its own sound.");
  const bytes = await bytesOf(src, signal, "Couldn’t read this video."), copy = bytes.slice(0);
  const own = await offlineAudio(1, 1, rate).decodeAudioData(bytes).catch(() => null);   // a silent video has none
  if (!own && namesSound(copy)) throw new Error("Couldn’t read the video’s own sound. Turn off “keep the video’s own sound”, or use an MP4 file.");
  signal?.throwIfAborted();
  const parts = [{ sound: await readSound(audio, rate, signal), gain: percent(audioVolume), loop }];
  if (own) parts.push({ sound: own, gain: percent(videoVolume) });
  return addUp(parts, seconds, rate, 2);
}

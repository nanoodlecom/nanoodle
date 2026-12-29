// Lettering for video: words + finish + (a video, a picture or a colour) + (a sound) -> an MP4.
// Every picture is worked out from its number, so nothing runs in real time and the same card gives the same film.
import { castPen, castFor, freePath } from './cast/engine.js';
import { casts } from './cast/casts.js';
import { install, missing } from './cast/archive.js';
import { start as START } from './cast/colours.js';
import { behindWords, ease, edgeFor, luma, meter, ownLight, paintFor, shadeFor, steady, thinFor } from './light.js';
import { listen, perform } from './listen.js';
import { cutWords, drawWords, edged, lightOfLetters } from './cloth.js';
import { Clip, PlayedClip, Mp4File, codecs, decodeSound, encodeSound, heardSound, pauseOf, pickEncoder, record, recordable, sounds, soundWritable } from './media.js';

const unit = (x) => Math.min(1, Math.max(0, x));
const share = (percent) => { const v = parseFloat(percent); return Number.isFinite(v) ? unit(v / 100) : null; };
// Where the middle of something goes: at its spot, or as near to it as leaves it whole inside the edges.
const inside = (at, long, edge, all) => (2 * edge + long >= all ? all / 2 : Math.min(all - edge - long / 2, Math.max(edge + long / 2, at * all)));
const even = (x) => Math.max(16, 2 * Math.round(x / 2));
const LONGEST = 180, FRAMES = 5400, CLOTH = ['patch', 'thread', 'inlay'];
// Phones show tall films at 1080 wide. Without a graphics chip the smaller ones are drawn, or it would take minutes.
const SHAPES = { '16:9': [1280, 720], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350] };
const SMALLER = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [720, 720], '4:5': [720, 900] };
// How tall letters may get, and how tall they should at least be before a row is cut in two: shares of the height or, in a tall film, of the width.
const SIZES = { large: [.46, 9], medium: [.3, .15], small: [.17, .07] };
// Which of Lettering's fonts lends a letter that a finish's own typeface lacks.
const LENDS = { script: 'script', brush: 'script', italic: 'serif', display: 'serif', western: 'western', stone: 'slab', deco: 'retro', marquee: 'retro', wide: 'retro' };
// Beside thin letters a borrowed one must be thin too, and all of Lettering's fonts are heavy: these borrow from the device, in this weight.
const THIN = { tube: 500, round: 500, hairline: 300 };
// Letters that every typeface here lacks, such as Greek or Japanese, come from the device.
const OTHERS = 'ui-rounded, "SF Pro Rounded", "Arial Rounded MT Bold", "Hiragino Maru Gothic ProN", "Segoe UI", system-ui, "Noto Sans", sans-serif';

/* ---------- words ---------- */

// What a row may be cut into: words with the space after them, and in scripts that write no spaces (Japanese, Chinese, Thai) their words
// too. A very long word, such as a link, may be cut after a slash, a dot or a dash.
const UNSPACED = /[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]|[\ud840-\ud87f]/;
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'word' }) : null;
export const pieces = (row) => row.match(/\S+\s*/g)?.flatMap((word) => {
  if (!UNSPACED.test(word) || /[\uac00-\ud7af]/.test(word)) return word.length > 24 ? word.split(/(?<=[/\-_.?&=])(?=[^\s/\-_.?&=])/) : [word];
  const out = [];
  // A full stop, a comma or a closing bracket stays with the word before it, an opening bracket with the one after.
  for (const { segment, isWordLike } of segmenter ? segmenter.segment(word) : [...word].map((segment) => ({ segment, isWordLike: true }))) if (out.length && (!isWordLike && !/^[(（「『【〈《]/.test(segment) || /[(（「『【〈《]$/.test(out.at(-1)))) out[out.length - 1] += segment; else out.push(segment);
  return out;
}) ?? [];
const joinUp = (list) => list.join('').trim();
// How long a text reads: a Japanese or Chinese letter is as wide as two.
const lengthOf = (s) => [...s].reduce((n, c) => n + (/[\u1100-\u11ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uff60]/.test(c) || c > '\u{20000}' ? 2 : 1), 0);

// An empty line starts a new page. A row that starts with a time, such as [0:12] or 0:12-0:15, starts one at that moment. SRT and LRC work too.
export function pagesFrom(text) {
  const clock = (s) => s.replace(',', '.').split(':').reduce((sum, v) => 60 * sum + parseFloat(v), 0), time = String.raw`\d{1,2}(?::\d{1,2}){1,2}(?:[.,]\d{1,3})?`;
  const clean = String(text ?? '').normalize('NFC').replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(/[^\S\n]+/g, ' ');
  if (new RegExp(`${time} *--> *${time}`).test(clean)) return inOrder(clean.trim().split(/\n\s*\n/).flatMap((block) => {
    const m = block.match(new RegExp(`(${time})\\s*-->\\s*(${time})[^\\n]*\\n([\\s\\S]+)`));
    return m ? [{ rows: m[3].replace(/<[^>]+>/g, '').split('\n').map((r) => r.trim()).filter(Boolean), from: clock(m[1]), to: clock(m[2]) }] : [];
  }).filter((p) => p.rows.length));
  const span = `(${time})(?:\\s*[-–]\\s*(${time}))?`, plain = new RegExp(`^${span}(?:\\s+|$)(.*)$`), square = new RegExp(`^\\[${span}\\]\\s*(.*)$`), bracketed = /^\s*\[\d/m.test(clean), pages = [];
  let page = null;
  for (const line of clean.split('\n')) {
    const row = line.trim();
    if (!row) { page = null; continue; }
    if (bracketed && /^\[(ti|ar|al|au|by|re|ve|la|length|offset|tool|#):.*\]$/i.test(row)) continue; // a lyrics file names its song and singer this way
    // "7:30 pm" on a poster is not a moment. Without brackets a time only counts when every line has one.
    const m = bracketed ? row.match(square) : clean.split('\n').filter((l) => l.trim()).every((l) => plain.test(l.trim())) && clean.trim().includes('\n') ? row.match(plain) : null;
    if (m) pages.push(page = { rows: m[3].trim() ? [m[3].trim()] : [], from: clock(m[1]), ...(m[2] ? { to: clock(m[2]) } : {}) });
    else if (page) page.rows.push(row);
    else pages.push(page = { rows: [row], ...(pages.at(-1)?.from != null ? { from: pages.at(-1).to ?? pages.at(-1).from + 3 } : {}) });
  }
  // A line of lyrics with a time and no words ends the one before it.
  pages.forEach((p, i) => { if (p.from != null && !p.rows.length && pages[i - 1]?.rows.length) pages[i - 1].to ??= p.from; });
  return inOrder(pages.filter((p) => p.rows.length));
}
// By time, and more than fits one page goes on to the next. Nothing is dropped.
function inOrder(pages) {
  if (pages.some((p) => p.from != null)) pages = pages.toSorted((a, b) => (a.from ?? 0) - (b.from ?? 0));
  return pages.flatMap((p) => {
    const letters = lengthOf(p.rows.join(''));
    if (letters <= 100 && p.rows.length <= 5) return [p];
    const words = pieces(p.rows.join(' ')), n = Math.ceil(letters / 75), size = letters / n, out = [[]];
    let k = 0;
    for (const w of words) { if (k > size && out.length < n) { out.push([]); k = 0; } out.at(-1).push(w); k += lengthOf(w.trim()); }
    const end = p.to, step = p.from != null && end != null ? (end - p.from) / out.length : null;
    return out.map((w, i) => ({ rows: [joinUp(w)], ...(p.from != null ? { from: p.from + i * (step ?? 3) } : {}), ...(step ? { to: p.from + (i + 1) * step } : {}) }));
  });
}
// Words cut into exactly n rows, as even as possible.
function split(words, n) {
  const size = (a, b) => lengthOf(joinUp(words.slice(a, b)));
  let best = null, cost = Infinity;
  const walk = (at, left, rows, sum) => {
    if (sum >= cost) return;
    if (left === 1) { const s = size(at, words.length) ** 2 + sum; if (s < cost) { cost = s; best = [...rows, joinUp(words.slice(at))]; } return; }
    for (let i = at + 1; i <= words.length - left + 1; i++) walk(i, left - 1, [...rows, joinUp(words.slice(at, i))], sum + size(at, i) ** 2);
  };
  if (words.length >= n) walk(0, n, [], 0);
  return best;
}

/* ---------- timing ---------- */

const pace = (living) => { const c = living ? castFor(living) : { rise: .7, fall: .45 }; return { rise: 2 * c.rise, fall: 1.9 * c.fall }; };
export function plan({ pages, own, seconds, fps, ending, over, start = 'arrive' }) {
  const frames = Math.max(2, Math.round(seconds * fps)), blank = 2 / fps, timed = pages.some((p) => p.from != null);
  const acts = pages.map((page, i) => {
    let from, to;
    if (timed) { from = page.from ?? 0; to = page.to ?? pages.slice(i + 1).find((p) => p.from != null)?.from ?? seconds; }
    else { from = (i * seconds) / pages.length; to = ((i + 1) * seconds) / pages.length; }
    // Over a long clip a title that leaves has left after eight seconds.
    if (!timed && over && ending === 'leave' && to - from > 10) to = from + 8;
    to = Math.min(seconds, Math.max(from + .4, to));
    const last = to >= seconds - 1e-6, long = to - from;
    if (ending === 'loop' && pages.length === 1) return { ...page, from, to, rise: 0, fall: 0, loop: true };
    const stay = ending === 'stay' && i === pages.length - 1;
    // Room to read first: a second, or 20 letters a second for long captions. What is left goes to the moves.
    const spare = Math.max(0, long - Math.max(1, [...page.rows.join('')].length / 20));
    const there = start === 'there' && i === 0 && from < 1 / fps; // complete in the very first picture
    const rise = there ? 0 : Math.min(own.rise, (stay ? .45 : .36) * long, Math.max(.35, .6 * spare)), fall = stay ? 0 : Math.min(own.fall, .26 * long, Math.max(.25, .4 * spare));
    return { ...page, from: there ? 0 : from, to: stay ? seconds + 1 : last ? to - blank : to, rise, fall, stay, there };
  }).filter((a) => a.from < seconds);
  return { fps, frames, seconds: frames / fps, acts, own };
}
function takeAt(act, own, t) {
  const at = t - act.from;
  if (act.loop) return { enter: 1, exit: 0, age: own.rise + 4 + at, held: 4 + at };
  if (act.there) return at < 0 || t >= act.to ? null : { enter: 1, exit: act.fall ? unit((t - (act.to - act.fall)) / act.fall) : 0, age: own.rise + 2 + at, held: 2 + at };
  if (at < 0 || t >= act.to) return null;
  const enter = act.rise ? unit(at / act.rise) : 1, exit = act.fall ? unit((t - (act.to - act.fall)) / act.fall) : 0;
  return { enter, exit, age: at < act.rise ? enter * own.rise : own.rise + at - act.rise, held: Math.max(0, at - act.rise) };
}

const rgbOf = (hex, plain) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || '') ?? [, plain], n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };

/* ---------- the film ---------- */

const breathe = () => new Promise((r) => setTimeout(r, 2));
const motif = Int8Array.from({ length: 1536 }, (_, i) => { const k = i >> 1, r = Math.sqrt((k + .5) / 768), a = k * 2.39996; return 95 * r * (i & 1 ? Math.sin(a) : Math.cos(a)); });
const key = (v) => String(v ?? '').toLowerCase().replace(/[^a-z]/g, '');
const ALSO = { northernlights: 'aurora', patchwork: 'patch' }; // names on the card that differ from the name in the workflow
export const packed = {}; // finishes that an app carries with it, as the text of their files
let pen; // one canvas on the graphics chip for the page

function finishOf(value) { const k = key(value) || 'patch'; return ALSO[k] ?? k; }
const HOME = import.meta.url; // once only: an app that carries this module puts its own address here
async function load(name) {
  if (!/^[a-z]+$/.test(name)) throw new Error('This finish isn’t known. Pick another one.');
  if (casts[name]) return name;
  let text = packed[name];
  if (!text) {
    const r = await Promise.resolve().then(() => fetch(new URL(`film/${name}.json`, HOME))).catch(() => null);
    if (r?.status === 404) throw new Error('This finish isn’t known. Pick another one.');
    text = r?.ok ? await r.text().catch(() => null) : null;
    if (!text) throw new Error('Couldn’t load the finish. Check your connection and run it again.');
  }
  return install(name, text);
}
// Asked before a run, so that nothing is paid for a film that can't be made: loads what the finish and the words need, draws a letter,
// and looks whether this browser can write a video, with sound if a sound is connected. duration: only where nothing connected sets it.
export async function ready({ finish, font, text, audio, duration }, { lettering }) {
  const k = finishOf(finish), living = CLOTH.includes(k) ? null : await load(k), seconds = parseFloat(duration), pages = pagesFrom(text);
  if (seconds > 0 && pages.length && pages.every((p) => (p.from ?? 0) >= Math.min(LONGEST, seconds))) throw new Error(TOO_LATE);
  await typefaces(living, font, pages.flatMap((p) => p.rows).join('') || 'A', lettering);
  if (living) {
    const own = penFor(); let page = null;
    for (let i = 0; i < 1500 && !page && !own.failed; i++) { page = own.prepare(living, ['A'], 48, performance.now() + 20); if (!page) await breathe(); }
    if (!page) throw new Error(CANT_DRAW);
  }
  if (!(await pickEncoder(1280, 720, 30, 4e6)) && !recordable()) throw new Error('This browser can’t save this video.');
  if (audio && !(await soundWritable()) && !recordable(true)) throw new Error('This browser can’t add the sound.');
}
const TOO_LATE = 'The words start after the video ends. Give them earlier times.', CANT_DRAW = 'This finish can’t be drawn here. Try Patch, Thread or Inlay.';
function penFor() {
  if (!pen || pen.failed) pen = castPen(document.createElement('canvas'), { software: true });
  if (!pen) throw new Error('This finish needs WebGL, which is off here. Patch, Thread and Inlay work without it.');
  return pen;
}
// The typefaces for these words in order: the finish's own, or one of Lettering's fonts. A letter that it lacks, and only that one, comes
// from the next in the list.
async function typefaces(living, font, all, lettering) {
  const chosen = fontFor(font, !!living), family = async (name) => (await lettering.loadFont(name, all), `"Lettering ${name}"`), stack = [chosen ? await family(chosen) : castFor(living).family];
  const thin = !chosen && THIN[castFor(living).face];
  if (!thin && (chosen || missing(living, all))) for (const name of [!chosen && LENDS[castFor(living).face], 'rounded']) if (name && name !== chosen) stack.push(await family(name));
  return { chosen, thin, stack };
}
// The pages' security header allows no fetch of a data URL, so those are read here, a piece at a time: a clip may be very large.
async function bytesOf(url, signal) {
  const data = /^data:[^,]*?(;base64)?,/i.exec(url);
  if (!data) return new Uint8Array(await (await fetch(url, { signal })).arrayBuffer());
  let body = url.slice(data[0].length);
  if (!data[1]) return new TextEncoder().encode(decodeURIComponent(body));
  if (/[^\w+/=]/.test(body)) body = decodeURIComponent(body).replace(/\s+/g, '');
  const PIECE = 1 << 20, out = new Uint8Array(Math.floor(body.length * 3 / 4)); let at = 0;
  for (let i = 0; i < body.length; i += PIECE) { const part = atob(body.slice(i, i + PIECE)); for (let k = 0; k < part.length; k++) out[at++] = part.charCodeAt(k); if (i % (32 * PIECE) === 0 && i) { await breathe(); signal?.throwIfAborted(); } }
  return out.subarray(0, at);
}
async function pictureOf(url) {
  const img = new Image();
  try {
    img.src = url;
    await img.decode();
    // Chrome marks a bitmap made straight from an SVG with foreignObject as unreadable.
    // Draw its data URL as an image first so the light meter can sample the resulting pixels.
    if (/^data:image\/svg\+xml[;,]/i.test(url)) {
      const canvas = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
      canvas.getContext('2d').drawImage(img, 0, 0);
      return await createImageBitmap(canvas);
    }
    return await createImageBitmap(img);
  } catch { throw new Error('Couldn’t read a connected picture. Try another one.'); }
}

const fontFor = (font, living) => { const k = key(font); return /^(rounded|varsity|slab|serif|script|western|blackletter|retro)$/.test(k) ? k : living ? '' : 'rounded'; };

// o: text, finish, font, color, backgroundColor, aspect, crop, place, x, y, size, start, duration, ending, and as URLs: video, background, material, audio
// tools: { lettering: the module beside this one, engine: window.NanoodleEngine }
// held.behind is what has to be closed again, however this ends.
async function prepare(o, { lettering, engine }, held) {
  const pages = pagesFrom(o.text);
  if (!pages.length) throw new Error('Type some words first.');
  const finish = finishOf(o.finish), living = CLOTH.includes(finish) ? null : await load(finish), { signal } = o;
  if (living) penFor();
  // The spot for the middle of the words, as shares of the picture. A place is a height, and Y takes over from it.
  const spotX = share(o.x) ?? .5, spotY = share(o.y) ?? (key(o.place) === 'top' ? 0 : key(o.place) === 'bottom' ? 1 : .5);
  const ending = /^(stay|loop)$/.test(key(o.ending)) ? key(o.ending) : 'leave', start = key(o.start) === 'there' ? 'there' : 'arrive', size = Object.hasOwn(SIZES, key(o.size)) ? key(o.size) : 'medium';
  const shape = (living && pen.slow ? SMALLER : SHAPES)[o.aspect];
  let data = null, behind = null, isVideo = false, [width, height] = shape ?? SHAPES['16:9'], fps = 30, seconds = Math.min(LONGEST, Math.max(0, parseFloat(o.duration) || 0));
  if (o.video) {
    // An app's frame may show a clip from another address without being allowed to read its bytes.
    data = await bytesOf(o.video, signal).catch((e) => { if (e?.name === 'AbortError') throw e; return null; });
    try { behind = await Clip.open(data, engine.MP4CAT, signal); }
    catch { signal?.throwIfAborted(); try { behind = await PlayedClip.open(data ? new Blob([data]) : o.video, signal); } catch { signal?.throwIfAborted(); throw new Error('Couldn’t read the connected video. Try another one.'); } }
    isVideo = true; held.behind = behind;
    // The words move smoothly even over a clip with few pictures a second: each of those is then shown two or more times.
    const own = Math.max(1, Math.round(behind.fps)); fps = Math.min(30, own < 20 ? own * Math.ceil(24 / own) : own);
    seconds = Math.floor(behind.seconds * fps + 1e-3) / fps;
    if (seconds > LONGEST) throw new Error('That video is longer than 3 minutes. Use a shorter one.');
  } else if (o.background) {
    behind = held.behind = await pictureOf(o.background);
  }
  if (behind && !(o.crop && shape)) { // its own shape; at least 720 on the short side, so that the words are sharp even over a small clip
    const k = Math.min(Math.max(1, 720 / Math.min(behind.width, behind.height)), Math.sqrt((1920 * 1080) / (behind.width * behind.height)));
    width = even(behind.width * k); height = even(behind.height * k);
  }
  let voice = null, sound = null;
  // A clip whose own sound can't be copied as it is (WebM, say) has it written again. Where it can't even be read, it is heard.
  const itsSound = async () => {
    if (data && !sounds(data)) return null;
    const late = !data ? 0 : behind.late ?? (data[0] === 0x1a ? 0 : pauseOf(data)), read = data && await decodeSound(data, 0, seconds, { late, own: true }).catch(() => null);
    if (read) return read;
    const url = data ? URL.createObjectURL(new Blob([data])) : o.video;
    try { return await heardSound(url, seconds, signal); } finally { if (data) URL.revokeObjectURL(url); }
  };
  if (o.audio) {
    try { voice = await decodeSound(await bytesOf(o.audio, signal), 0, seconds || LONGEST); } catch (e) { if (e?.name === 'AbortError') throw e; throw new Error('Couldn’t read the connected sound. Try another one.'); }
    seconds ||= Math.floor(voice.cut.duration * fps) / fps;
    sound = listen(voice.mono, voice.rate, seconds);
  } else if (isVideo && !behind.audio) voice = await itsSound();
  const timedEnd = Math.max(0, ...pages.map((p) => p.to ?? (p.from != null ? p.from + 3 : 0)));
  seconds ||= Math.min(LONGEST, Math.max(5, 3 * pages.length, timedEnd));
  const own = pace(living), film = plan({ pages, own, seconds, fps, ending, start, over: isVideo });
  if (film.frames > FRAMES) throw new Error('That video is longer than 3 minutes. Use a shorter one.');
  if (!film.acts.length) throw new Error(TOO_LATE);
  const show = perform(sound, film.frames, fps, 1);

  const { chosen, thin, stack } = await typefaces(living, o.font, pages.flatMap((p) => p.rows).join(''), lettering);
  const letters = (thin ? thin + ' ' : '') + [...stack, OTHERS].join(', ');
  if (living) {
    pen.wear(living, { letters, spread: chosen ? 0 : castFor(living).tracking });
    pen.resize({ width, height });
  }
  const probe = document.createElement('canvas').getContext('2d'), upper = living ? castFor(living).upper : chosen === 'varsity';
  probe.font = `800 100px ${stack.join(', ')}, ${OTHERS}`;
  const measure = (rows) => living ? pen.measure(living, rows) : Math.max(...rows.map((r) => probe.measureText(upper ? r.toUpperCase() : r).width)) / 100;

  // Rows: the writer's own. A long one is cut in two where that makes the letters clearly larger, until they are large enough.
  const tall = height > width, side = Math.min(height, .9 * width), [most, enough] = SIZES[size], lead = living ? castFor(living).leading : 1.12;
  // Beside an edge there is less room, so that the words can stand there: they get smaller or take more rows. At the top and the
  // bottom that also keeps the middle free, where faces are.
  const big = size === 'large', across = tall ? .88 : .84, room = (most, least, at) => Math.max(least, most - Math.abs(2 * at - 1));
  const roomW = width * room(across, .4, spotX), high = room(big ? .8 : .7, big ? .5 : .32, spotY) * height;
  const fit = (rows) => Math.min(roomW / Math.max(.1, measure(rows)), side * most, high / (.3 + lead * rows.length));
  const wanted = side * (tall || width < 1.2 * height ? 1.15 : 1) * enough;
  for (const act of film.acts) {
    let rows = act.rows, best = fit(rows);
    if (rows.length === 1) { const words = pieces(rows[0]); for (let n = 2; n <= Math.min(5, words.length) && best < wanted; n++) { const r = split(words, n), s = fit(r); if (s > best * 1.22) { rows = r; best = s; } } }
    else for (let n = rows.length; n < 5 && best < wanted; n++) {
      const wide = rows.map((r) => measure([r])), i = wide.indexOf(Math.max(...wide)), two = split(pieces(rows[i]), 2);
      if (!two) break;
      const r = rows.toSpliced(i, 1, ...two), s = fit(r);
      if (s <= best * 1.22) break;
      rows = r; best = s;
    }
    act.rows = rows; act.em = best;
  }
  // Pages look like one family, but a short page beside a long one need not be as small: it goes part of the way to its own size.
  if (film.acts.length) {
    const sorted = film.acts.map((a) => a.em).sort((a, b) => a - b), base = sorted[Math.floor((sorted.length - 1) / 3)];
    for (const act of film.acts) { const more = act.em / base; act.em = Math.max(8, more < 1 ? act.em : more < 1.3 ? base : base * Math.min(1.7, 1.1 * Math.sqrt(more))); }
  }
  const margin = (tall ? .09 : .055) * height; // phones lay their own buttons over the edges of a tall film
  for (const act of film.acts) {
    const { rows, em } = act, n = rows.length, block = (.3 + lead * n) * em, wide = Math.min(width, measure(rows) * em);
    act.middle = inside(spotY, block, margin, height); act.across = inside(spotX, wide, (1 - across) / 2 * width, width);
    act.box = [act.across - wide / 2, Math.max(0, act.middle - block / 2), wide, Math.min(height, block)];
  }
  const back = rgbOf(o.backgroundColor, '101522');
  await lightOf(film, { behind, isVideo, width, height, back, signal });
  const lit = living ? (behind ? meter(isVideo ? await behind.at(0) : behind, behind.width, behind.height, back) : ownLight(castFor(living).tone, castFor(living).flare)) : null;
  const grain = Math.sqrt((width * height) / 921600);
  for (const act of film.acts) {
    const { rows, em, middle, across: centre } = act;
    if (living) {
      let first = null;
      for (let i = 0; i < 6000 && !first; i++) { signal?.throwIfAborted(); first = pen.prepare(living, rows, em, performance.now() + 20); if (!first) { if (pen.failed) break; await breathe(); } }
      if (!first) throw cantDraw();
      act.draw = (ctx, k, take, music) => {
        const page = pen.prepare(living, rows, em, Infinity); // made again if it had to make room for others
        if (!page) throw cantDraw();
        const e = em * (1 + .05 * k), spot = { em: e, seed: 7, path: new Float32Array(132), cx: centre, cy: middle + .32 * e, lamp: [-page.width * .3, 1.6], grain: grain * Math.min(1.7, Math.max(.6, Math.sqrt(em / 170 / grain))) };
        freePath(spot, page.width, spot.path);
        pen.show(living, page, spot, take, music);
      };
      act.edge = act.shade = 0;
      if (act.seen > .22) { // draw the words once as they stand, to see how light they are
        const at = act.loop || act.there ? 2 : own.rise + 1.5; pen.begin({ light: lit, motif, layered: true, ground: 1 });
        act.draw(null, 0, { enter: 1, exit: 0, age: at, held: 1.5, amount: 1, wave: 0, force: 0 }, { time: START + at, clock: START + at, bass: 0, level: .25, air: 0, flash: 0, voice: new Float32Array(8) });
        act.light = pen.lightness(living); act.edge = edgeFor(act.seen, act.light); act.shade = shadeFor(act.seen, act.light);
      }
    } else {
      let page = await cutWords(lettering, { rows: upper ? rows.map((r) => r.toUpperCase()) : rows, font: chosen, family: letters, em, finish, material: o.material, color: o.color || '#efe6d2', signal });
      const own = lightOfLetters(page); page = edged(page, own, edgeFor(act.seen, luma(own)) * ease((act.seen - .3) / .25));
      act.draw = (ctx, k, take) => drawWords(ctx, page, centre, middle, { ...take, sway: take.loop, kick: .05 * k });
    }
  }
  const layered = !!living && film.acts.some((a) => a.most > .004 || a.shade > .01 || thinFor(a.seen) > .01);
  if (isVideo) behind.rewind();
  let floor = null;
  if (!behind && !living) { const f = await lettering.cloth({ width, height, color: o.backgroundColor || '#101522', signal }); floor = document.createElement('canvas'); Object.assign(floor, { width, height }).getContext('2d').putImageData(new ImageData(f.data, width, height), 0, 0); }
  const sway = living && /uTime|uAge/.test((castFor(living).pose ?? '') + (castFor(living).warp ?? ''));
  return { ...film, living, finish, width, height, behind, isVideo, floor, lit, layered, sway, show, voice, itsSound, color: `rgb(${back})` };
}
// How light is it behind every page, from its first moment to its last? Finishes that glow were made for the dark.
async function lightOf(film, { behind, isVideo, width, height, back, signal }) {
  if (!behind) { for (const act of film.acts) { act.seen = luma(back); act.most = steady([act.seen], 1)(0); act.ground = () => act.most; } return; }
  const k = Math.max(width / behind.width, height / behind.height), box = ([x, y, w, h]) => [(x - (width - behind.width * k) / 2) / k, (y - (height - behind.height * k) / 2) / k, w / k, h / k];
  if (!isVideo) { for (const act of film.acts) { act.seen = behindWords(behind, box(act.box), back); act.most = steady([act.seen], 1)(0); act.ground = () => act.most; } return; }
  const looks = [];
  for (const act of film.acts) {
    const from = Math.max(0, act.from), to = Math.min(film.seconds, act.to), n = Math.max(2, Math.min(behind instanceof PlayedClip ? 8 : 80, Math.ceil((to - from) * 5) + 1));
    act.step = (to - from) / (n - 1); act.since = from; act.readings = [];
    for (let i = 0; i < n; i++) looks.push([from + i * act.step, act]);
  }
  looks.sort((a, b) => a[0] - b[0]);
  for (const [t, act] of looks) { signal?.throwIfAborted(); act.readings.push(behindWords(await behind.at(Math.min(t, film.seconds - .5 / film.fps)), box(act.box), back)); }
  for (const act of film.acts) {
    const need = steady(act.readings, act.step), sorted = [...act.readings].sort((a, b) => a - b);
    act.seen = sorted[Math.floor(.85 * (sorted.length - 1))]; act.ground = (t) => need(t - act.since); act.most = Math.max(...act.readings.map((_, i) => need(i * act.step)));
  }
  behind.rewind();
}

function words(film, ctx, i, shift = 0) {
  const { show, living } = film, k = Math.min(film.frames - 1, Math.max(0, i));
  let t = i / film.fps + shift, any = 0;
  // A loop of swimming letters goes there and back: melting two positions into each other would show double edges.
  if (film.acts[0]?.loop && film.sway) { t = (film.seconds / 4) * (1 - Math.cos((2 * Math.PI * i) / film.frames)); shift = t - i / film.fps; }
  const now = film.acts.map((act) => [act, takeAt(act, film.own, t)]).filter(([, take]) => take), last = now.at(-1)?.[0], ground = living && last ? last.ground(i / film.fps) : 0;
  if (living) pen.begin({ light: film.lit, motif, layered: film.layered, ground, shade: last?.shade });
  for (const [act, take] of now) {
    any = Math.max(any, ease(take.enter * 1.6) * ease((1 - take.exit) * 1.6));
    act.draw(ctx, show.kick[k], { ...take, loop: act.loop ? i / film.frames : null, amount: ease(take.enter * 2.15) * ease((1 - take.exit) * 2.4), wave: show.wave[k], force: show.force[k] },
      { time: t + START, clock: show.clock[k] + shift + START, bass: show.bass[k], level: show.level[k], air: show.air[k], flash: show.flash[k], voice: new Float32Array(8) });
  }
  if (living && last) pen.end(living, { ground, edge: last.edge, paint: paintFor(last.seen), shade: last.shade, thin: thinFor(last.seen) });
  return any;
}

const cantDraw = () => Object.assign(new Error(CANT_DRAW), { lost: !!pen?.lost });
let mixer;
async function paint(film, i, ctx) {
  const { width, height, behind, living } = film;
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = film.color; ctx.fillRect(0, 0, width, height); // shows through a see-through picture, and clears the last one
  if (behind) { // fills the picture, whatever is too much is cut off evenly
    const picture = film.isVideo ? await behind.at(i / film.fps) : behind, k = Math.max(width / behind.width, height / behind.height), w = behind.width * k, h = behind.height * k;
    ctx.imageSmoothingQuality = 'high'; ctx.drawImage(picture, (width - w) / 2, (height - h) / 2, w, h);
  } else if (film.floor) ctx.drawImage(film.floor, 0, 0);
  if (!living) return words(film, ctx, i);
  const loop = film.acts[0]?.loop && !film.sway, over = loop ? Math.min(1.2, film.seconds / 3) : 0, late = i / film.fps - (film.seconds - over);
  if (loop && late > 0) { // the end melts into the seconds before the start: same letters, other sparks
    mixer ??= document.createElement('canvas').getContext('2d');
    if (mixer.canvas.width !== width || mixer.canvas.height !== height) Object.assign(mixer.canvas, { width, height });
    const k = ease(late / over);
    mixer.globalCompositeOperation = 'copy'; mixer.globalAlpha = 1 - k; words(film, null, i); mixer.drawImage(pen.canvas, 0, 0);
    mixer.globalCompositeOperation = 'lighter'; mixer.globalAlpha = k; words(film, null, i, -film.seconds); mixer.drawImage(pen.canvas, 0, 0);
    ctx.drawImage(mixer.canvas, 0, 0);
  } else if (words(film, null, i)) {
    const t = i / film.fps, now = film.acts.filter((a) => !a.loop && !a.there && t >= a.from && t < a.to);
    if (now.length === 1) ctx.globalAlpha = ease((t - now[0].from) / .2);
    ctx.drawImage(pen.canvas, 0, 0); ctx.globalAlpha = 1;
  }
}

let busy = Promise.resolve(); // films share one canvas on the graphics chip, so they wait for each other
export function film(o, tools) {
  const before = busy, { signal } = o, stopped = new Promise((_, no) => { if (signal?.aborted) no(signal.reason); else signal?.addEventListener('abort', () => no(signal.reason), { once: true }); });
  const mine = Promise.race([before, stopped]).then(() => make(o, tools));
  busy = Promise.allSettled([before, mine]); return mine;
}
async function make(o, tools, again = false) {
  const held = {}; let lost = false;
  try { return await write(o, tools, await prepare(o, tools, held)); }
  catch (e) { if (!e?.lost || again) throw e; lost = true; } // the system took the graphics chip away: once more, on a new canvas
  finally { held.behind?.close(); if (pen && !pen.failed) pen.rest(); }
  if (lost) return make(o, tools, true);
}
async function write(o, tools, ready) {
  const { signal } = o, { MP4CAT } = tools.engine, { width, height, fps, frames, isVideo, behind, acts, living } = ready;
  const bitrate = Math.min(12e6, Math.round(width * height * fps * .14), (8 * 90e6) / ready.seconds);
  const a = acts[0], still = a ? Math.min(frames - 1, Math.round((a.loop ? 0 : a.from + a.rise + .5 * Math.max(0, Math.min(a.to, ready.seconds) - a.fall - a.from - a.rise)) * fps)) : 0;
  let poster = '', made = null, share = 1;
  const snap = (canvas) => { const k = 480 / Math.max(width, height), c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(canvas, 0, 0, c.width, c.height); poster = c.toDataURL('image/jpeg', .8); };
  const canvas = Object.assign(document.createElement('canvas'), { width, height }), ctx = canvas.getContext('2d', { alpha: false });
  const draw = async (i) => {
    signal?.throwIfAborted(); await paint(ready, i, ctx);
    if (living && pen.failed) throw cantDraw(); // it leaves the letters out without a word
    if (i === still) snap(canvas);
    if (i % 5 === 0) o.progress?.(share * i / frames);
  };
  // The usual way: an H.264 file, with the clip's own sound copied, or a sound written beside it. Then a plainer H.264, for an encoder
  // that says yes and then fails.
  const best = await pickEncoder(width, height, fps, bitrate), voice = ready.voice?.cut, loud = best && voice ? await encodeSound(voice, MP4CAT.writer, signal) : null;
  const beside = loud ?? (!voice && isVideo && behind.audio ? { track: behind.audio, bytes: behind.bytes } : null);
  if (!best || (voice && !loud)) share = .6; // the rest is for the recorder
  for (const config of best ? [best, await pickEncoder(width, height, fps, bitrate, codecs.slice(-1))] : []) {
    if (made || !config) continue;
    const file = new Mp4File(config, MP4CAT, signal);
    try { for (let i = 0; i < frames; i++) { await draw(i); await file.add(canvas, i, i % (2 * fps) === 0); } made = await file.finish(frames, beside); }
    catch (e) { if (!e?.encoder) throw e; if (isVideo) behind.rewind(); } finally { file.close(); }
  }
  let blob = made && new Blob([made], { type: 'video/mp4' });
  if (!made || (voice && !loud)) blob = await recorded();
  // Finished pictures, from the file without sound or else kept one by one, are played into the browser's recorder.
  async function recorded() {
    if (isVideo) ready.voice ??= await ready.itsSound();
    const sound = ready.voice?.cut, shots = [], next = []; let asked = 0, back = null;
    if (!recordable(!!sound)) throw new Error(sound && made ? 'This browser can’t add the sound.' : 'This browser can’t save this video.');
    if (made) back = await Clip.open(made, MP4CAT, signal);
    else for (let i = 0; i < frames; i++) { await draw(i); shots.push(await new Promise((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error('This browser can’t save this video.'))), 'image/jpeg', .95))); }
    const show = async (i) => {
      if (back) return ctx.drawImage(await back.at(i / fps), 0, 0, width, height);
      while (next.length < 8 && asked < frames) next.push(createImageBitmap(shots[asked++]));
      const picture = await next.shift(); ctx.drawImage(picture, 0, 0); picture.close();
    };
    try { return (await record(canvas, frames, fps, show, { signal, bitrate, voice: sound, progress: (k) => o.progress?.(share + (1 - share) * k) })).blob; }
    finally { back?.close(); for (const p of next) p.then((b) => b.close(), () => {}); }
  }
  return { video: URL.createObjectURL(blob), poster, sound: !!(ready.voice || (isVideo && behind.audio)), width, height, fps, frames, seconds: ready.seconds, rows: acts.map((a) => a.rows), em: Math.round(acts[0]?.em ?? 0), ems: acts.map((a) => Math.round(a.em)), behind: acts.map((a) => +(a.seen ?? 0).toFixed(2)), treated: acts.map((a) => +(a.most ?? 0).toFixed(2)), shade: acts.map((a) => +(a.shade ?? 0).toFixed(2)), bytes: blob.size };
}
// One picture of the film, for the little pictures in the picker and for tests.
export async function picture(o, tools, at = .5) {
  const held = {}, ready = await prepare(o, tools, held).catch((e) => { held.behind?.close(); throw e; }), c = Object.assign(document.createElement('canvas'), { width: ready.width, height: ready.height }), i = Math.min(ready.frames - 1, Math.round(at * ready.frames));
  try { await paint(ready, i, c.getContext('2d')); } finally { held.behind?.close(); }
  return c;
}

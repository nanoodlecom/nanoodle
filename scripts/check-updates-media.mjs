#!/usr/bin/env node
// Guard: usage clips on 📣 Updates entries (updates.json `media`) exist, ship, and
// stay small.
//
// An entry may carry media:{ src:"updates-media/<name>.mp4", poster:"updates-media/
// <name>.webp", w, h } — the PR's real-editor usage GIF, re-encoded. The editor's
// Updates panel loads it on Play. changelog.html shows a linked poster.
// Editorial rule (CONTRIBUTING.md, not machine-checkable): attach a clip ONLY when
// the change is substantial + user-visible AND the clip clearly, accurately shows
// exactly that entry's change. Tiny changes (price/estimate fixes, default swaps)
// get none. Removing a clip = delete `media` + its files (the orphan rule below).
// This check pins, offline and with Node built-ins only:
//
//  1. every referenced src/poster exists under updates-media/ (a deployed folder —
//     NOT docs/, which .assetsignore keeps off the site) and isn't asset-ignored;
//  2. size caps: clip ≤ 1 MB, poster ≤ 100 KB (never ship a raw multi-MB GIF);
//  3. the clip is a real MP4 with `moov` before `mdat` (+faststart, so it starts
//     playing before the whole file arrives); an audio track only on narrated clips
//     (media.audio, AAC, ≤ 1.5 MB, with WebVTT captions — scripts/make-update-clip.mjs);
//  4. the poster's real pixel size matches media.w × media.h (no layout shift);
//  5. no orphans: every file in updates-media/ is referenced by some entry.
//  6. only the two public article videos permit cross-site playback.
//
// Recipe (from a PR's docs/media/<feature>.gif or raw recording):
//   ffmpeg -i in.gif -an -vf "fps=12,scale='min(720,iw)':-2:flags=lanczos,format=yuv420p" \
//     -c:v libx264 -preset veryslow -crf 23 -tune animation -movflags +faststart updates-media/x.mp4
//   ffmpeg -i updates-media/x.mp4 -frames:v 1 -c:v libwebp -quality 72 updates-media/x.webp
//
//   node scripts/check-updates-media.mjs
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { imageSize } from "./lib/image-dimensions.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIR = "updates-media";
const MAX_CLIP = 1_000_000;          // silent loop
const MAX_NARRATED = 1_500_000;     // with voiceover (AAC) + logo intro/outro
const MAX_VTT = 20_000;
const MAX_POSTER = 100_000;
const MEDIA_RE = /^updates-media\/[a-z0-9][a-z0-9._-]*\.(mp4|webp|png|jpg|vtt)$/;
let failed = 0;
const fail = (msg) => { console.error("✗ check-updates-media: " + msg); failed++; };

const updates = JSON.parse(readFileSync(join(root, "updates.json"), "utf8"));
const articles = JSON.parse(readFileSync(join(root, "articles.json"), "utf8"));
const list = [...updates, ...articles];

// .assetsignore: the folder must ship (a docs/-style ignore would 404 every clip).
const ignore = readFileSync(join(root, ".assetsignore"), "utf8").split("\n").map(s => s.trim()).filter(s => s && !s.startsWith("#"));
const ignored = (p) => ignore.some(g => {
  const re = new RegExp("^" + g.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*") + "(/.*)?$");
  return re.test(p);
});
if (ignored(DIR) || ignored(DIR + "/x.mp4")) fail(`.assetsignore excludes ${DIR}/ — clips would 404 on nanoodle.com`);

// Top-level MP4 boxes in order (size/type headers only).
function mp4Boxes(buf) {
  const out = [];
  for (let off = 0; off + 8 <= buf.length;) {
    let size = buf.readUInt32BE(off);
    const type = buf.toString("latin1", off + 4, off + 8);
    if (size === 1) size = Number(buf.readBigUInt64BE(off + 8));
    else if (size === 0) size = buf.length - off;
    if (size < 8) break;
    out.push({ type, off, size });
    off += size;
  }
  return out;
}
const referenced = new Set();
let clips = 0;
list.forEach((e, i) => {
  const m = e && e.media;
  if (m === undefined) return;
  const where = `${i < updates.length ? "updates.json" : "articles.json"}[${i < updates.length ? i : i-updates.length}] (${e.date})`;
  if (!m || !MEDIA_RE.test(m.src || "") || !/\.mp4$/.test(m.src) || !MEDIA_RE.test(m.poster || "")) {
    fail(`${where}: media must be { src:"${DIR}/<name>.mp4", poster:"${DIR}/<name>.webp", w, h }`); return;
  }
  clips++;
  const caps = (m.captions && typeof m.captions === "object") ? Object.values(m.captions) : [];
  for (const p of [m.src, m.poster, ...caps]) {
    referenced.add(p);
    if (ignored(p)) fail(`${where}: ${p} is excluded by .assetsignore`);
  }
  const src = join(root, m.src), poster = join(root, m.poster);
  if (!existsSync(src)) fail(`${where}: ${m.src} does not exist`);
  else {
    const size = statSync(src).size, cap = m.audio === true ? MAX_NARRATED : MAX_CLIP;
    if (size > cap) fail(`${where}: ${m.src} is ${size} bytes (cap ${cap}${m.audio ? ", narrated" : ""}) — re-encode smaller (crf/fps/width)`);
    const boxes = mp4Boxes(readFileSync(src));
    const types = boxes.map(b => b.type);
    if (types[0] !== "ftyp") fail(`${where}: ${m.src} is not an MP4 (first box ${types[0] || "none"})`);
    const moov = types.indexOf("moov"), mdat = types.indexOf("mdat");
    if (moov < 0 || mdat < 0) fail(`${where}: ${m.src} is missing moov/mdat`);
    else if (moov > mdat) fail(`${where}: ${m.src} has moov after mdat — re-encode with -movflags +faststart`);
    else {
      const b = boxes[moov], moovBuf = readFileSync(src).subarray(b.off, b.off + b.size);
      const hasAudio = moovBuf.includes(Buffer.from("soun"));
      // The panel loop is always muted; sound is only for the enlarged view, and only
      // when the entry says so (media.audio) — which also requires captions.
      if (hasAudio && m.audio !== true) fail(`${where}: ${m.src} has an audio track but media.audio isn't true — encode silent clips with -an`);
      if (!hasAudio && m.audio === true) fail(`${where}: media.audio is true but ${m.src} has no audio track`);
      if (hasAudio && !moovBuf.includes(Buffer.from("mp4a"))) fail(`${where}: ${m.src} audio must be AAC (mp4a) — every browser plays it`);
    }
  }
  for (const f of caps) {
    const p = join(root, f);
    if (!existsSync(p)) { fail(`${where}: ${f} does not exist`); continue; }
    const txt = readFileSync(p, "utf8");
    if (statSync(p).size > MAX_VTT) fail(`${where}: ${f} is over ${MAX_VTT} bytes`);
    if (!/^WEBVTT(\s|$)/.test(txt)) fail(`${where}: ${f} must start with "WEBVTT"`);
    if (!/\d\d:\d\d:\d\d\.\d{3} --> \d\d:\d\d:\d\d\.\d{3}/.test(txt)) fail(`${where}: ${f} has no cues`);
  }
  if (!existsSync(poster)) fail(`${where}: ${m.poster} does not exist`);
  else {
    const size = statSync(poster).size;
    if (size > MAX_POSTER) fail(`${where}: ${m.poster} is ${size} bytes (cap ${MAX_POSTER})`);
    const dim = imageSize(readFileSync(poster));
    if (!dim) fail(`${m.poster}: unrecognized image header (use .webp, .png or .jpg)`);
    if (dim && (dim.w !== m.w || dim.h !== m.h)) fail(`${where}: media.w×h ${m.w}×${m.h} ≠ poster ${dim.w}×${dim.h}`);
  }
});

if (existsSync(join(root, DIR))) {
  for (const f of readdirSync(join(root, DIR))) {
    if (!referenced.has(`${DIR}/${f}`)) fail(`${DIR}/${f} is not referenced by any update or article (orphans still deploy) — attach it or delete it`);
  }
}

// Subnano embeds each file in a cross-site <video>. An HTTP 200 with a
// same-origin resource policy still fails to play. Cloudflare applies these
// rules in order, so the exception must detach the wildcard's value first.
const comparison = "updates-media/same-workflow-different-input.mp4";
if (!referenced.has(comparison)) fail(`Subnano still embeds ${comparison}`);
// The long cut lives outside the Updates panel and is never precached.
// Allow only this captioned movie as a second embed, preserving the small
// file limit on every clip in Updates.
const trailer = "media/grimpack-v2/launch.mp4";
if (ignored(trailer) || !existsSync(join(root, trailer))) fail(`Missing public film: ${trailer}`);
else {
  const buf = readFileSync(join(root, trailer));
  if (buf.length > 20_000_000) fail("Keep the full launch film below 20 MB");
  const boxes = mp4Boxes(buf);
  const meta = boxes.find(b => b.type === "moov"), data = boxes.find(b => b.type === "mdat");
  const codecs = meta && buf.subarray(meta.off, meta.off + meta.size);
  if (boxes[0]?.type !== "ftyp" || !meta || !data || meta.off > data.off ||
      !codecs.includes("avc1") || !codecs.includes("mp4a")) fail("The launch film needs a fast-start H.264/AAC MP4");
}
const policies = [];
let route;
for (const line of readFileSync(join(root, "_headers"), "utf8").split(/\r?\n/)) {
  if (!line.trim() || line.trim().startsWith("#")) continue;
  if (!/^\s/.test(line)) route = line.trim();
  else if (/^!?\s*cross-origin-resource-policy\b/i.test(line.trim())) {
    policies.push([route, line.trim().toLowerCase().replace(/\s+/g, " ").replace(/: */g, ": ")]);
  }
}
const policy = "cross-origin-resource-policy";
const expected = [
  ["/*", policy + ": same-origin"],
  ...[comparison, trailer].flatMap(file => [
    ["/" + file, "! " + policy],
    ["/" + file, policy + ": cross-origin"],
  ]),
];
if (JSON.stringify(policies) !== JSON.stringify(expected)) {
  fail(`Keep the default same-origin policy and allow only the two exact Subnano movie paths. Found ${JSON.stringify(policies)}`);
}

// The renderers must keep reading the field (a silent drop would hide every clip).
const idx = readFileSync(join(root, "index.html"), "utf8");
if (!/function updClip\(e\)/.test(idx) || !/updClip\(e\)/.test(idx.split("function updClip(e)")[0])) fail("index.html openUpdates() no longer renders media via updClip(e)");
if (!/preload = "none"/.test(idx) || !/IntersectionObserver/.test(idx)) fail("index.html update clips must stay lazy (preload none + IntersectionObserver)");
if (!/clipVid\.controls = true/.test(idx)) fail("index.html clips need native inline controls");
// The observer may load posters and pause a clip. Only a reader's Play
// action should request an MP4 or start the clock (see smoke-examples).
const clipCode = idx.slice(idx.indexOf("function updClipObserver()"), idx.indexOf("function closeUpdates()"));
const beforePlay = clipCode.split(/play\.onclick\s*=/)[0];
if (!beforePlay || beforePlay === clipCode || /\.play\(|\.autoplay\s*=|loadSampleDataUrl\(|(?:v|clipVid)\.src\s*=/.test(beforePlay)) {
  fail("Wait for Play before loading Updates recordings");
}
if (!/clipVid\.muted = true/.test(idx)) fail("index.html panel clips must stay muted (autoplay-safe)");
const gen = readFileSync(join(root, "scripts", "gen-changelog.mjs"), "utf8");
if (!/clipHtml\(e\)/.test(gen) || !/loading="lazy"/.test(gen)) fail("gen-changelog.mjs no longer renders lazy clip posters");

if (failed) process.exit(1);
console.log(`✓ check-updates-media: ${clips} update clip${clips === 1 ? "" : "s"} exist, ship, are faststart MP4s (≤ ${MAX_CLIP / 1e6} MB silent, ≤ ${MAX_NARRATED / 1e6} MB narrated + captioned) with posters ≤ ${MAX_POSTER / 1e3} KB`);

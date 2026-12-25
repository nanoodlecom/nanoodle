#!/usr/bin/env node
// PixVerse VibeMV on the Avatar / lipsync node (found live 2026-12-10, Nano Maxi's "Song in,
// music video out" share). VibeMV (audio→video, catalogued 2026-12-10) turns one track into a
// styled, beat-synced music video — but on nanoodle it could only be authored as raw graph
// JSON, for three reasons, each pinned below:
//   1. normVideo classified audio→video rows as avatars only when tagged avatar/lip-sync, so
//      VibeMV never appeared in the node's model picker. It is now classified musicVideo
//      (audio→video + the track on a required audio_url param) and offered via passesFilter —
//      but it is NOT an avatar and never the node's default (check-avatar-classify pins that).
//   2. lyrics (type "text", 5000-char cap) rendered as a one-line input — a song doesn't fit.
//      Long-form text params (lyrics key, or a ≥1000-char cap) now render as a textarea.
//   3. The catalog row carries no duration rate (only a $0.60 minimum), so the run estimate
//      could not price it. VIDEO_QUOTE_PER_SECOND now carries its published rates
//      ($0.06/s 720p, $0.09/s 1080p) in index.html and play.html.
// Also pinned: the style/genre selects and the lip-sync switch surface in ⚙️ Model options,
// the media URL params (audio_url / image_url / style_image_url) stay OUT of the knob box
// (audio is the wired port; the reference-image URLs remain a known gap — see the PR body),
// and resolution/aspect are node dims with no duration dim (length follows the track).
//
// Offline (node:vm, fake DOM box), zero API spend. Fixture = the live catalog row
// (GET /api/v1/video-models, snap 2026-12-10), trimmed to the fields the code reads.
import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IDX = readFileSync(join(ROOT, "index.html"), "utf8");
const PLAY = readFileSync(join(ROOT, "play.html"), "utf8");

let failed = 0;
const ok = (c, m) => { if (c) console.log("  ✓ " + m); else { failed++; console.log("  ✗ " + m); } };

function extractFn(src, name) {
  const start = src.indexOf("function " + name + "(");
  if (start === -1) throw new Error(name + "() not found");
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error("could not brace-match " + name + "()");
}
function extractConstObj(src, name) {
  const start = src.indexOf("const " + name + " = {");
  if (start === -1) throw new Error(name + " not found");
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1) + ";";
  }
  throw new Error("could not brace-match " + name);
}
const grab = (src, re, what) => {
  const m = src.match(re);
  if (!m) throw new Error(what + " not found");
  return m[0];
};

// ---- the live VibeMV catalog row (snap 2026-12-10), fields the editor reads ----
const sel = (value, label) => ({ value, label: label ?? value });
const VIBEMV = {
  params: {
    resolution: { type: "select", label: "Resolution", default: "720p", options: [sel("720p", "720p ($0.06/second)"), sel("1080p", "1080p ($0.09/second)")] },
    aspect_ratio: { type: "select", label: "Aspect Ratio", default: "16:9", options: [sel("16:9"), sel("9:16"), sel("1:1"), sel("4:3"), sel("3:4")] },
    style: { type: "select", label: "Visual Style", default: "Cinematic", options: [
      "Custom", "Cinematic", "Lo-fi", "Dreamscape", "Woolen Felt", "Candy", "Golden Age", "Voxel",
      "Retro Game", "Claymation", "Woodland Tale", "Impressionism", "Decadence", "Futuristic",
      "Chromatic Clash", "Holiday"].map((v) => sel(v)) },
    image_url: { type: "string", description: "Optional character reference image." },
    style_image_url: { type: "string", description: "Style reference image. Required when the visual style is Custom." },
    music_style: { type: "select", label: "Music Genre", default: "", options: [
      sel("", "Automatic"), sel("Pop"), sel("Rock"), sel("Hip Hop"), sel("R&B"), sel("Jazz"),
      sel("Reggae"), sel("Country"), sel("Folk"), sel("Electronic"), sel("Classical"), sel("Soul"),
      sel("Funk"), sel("Metal"), sel("Ambient"), sel("Others")] },
    lyrics: { type: "text", label: "Lyrics (optional guidance)", default: "", max: 5000 },
    lip_sync_switch: { type: "switch", label: "Lip Sync", default: false },
    audio_url: { type: "string", required: true, description: "MP3 or WAV, 10 seconds to 6 minutes." },
  },
  defaults: { resolution: "720p", aspect_ratio: "16:9", style: "Cinematic", image_url: "", style_image_url: "", music_style: "", lyrics: "", lip_sync_switch: false },
  pricing: { currency: "USD", minimum: 0.6 },
};
const CAT = { "pixverse/music-video/vibemv": VIBEMV };

// ---- ⚙️ Model options + dims bundle (same harness shape as check-model-opts-string-enum) ----
const bundle = [
  grab(IDX, /const esc = \(s\)=>[^\n]*;/, "esc"),
  grab(IDX, /const VIDEO_OPT_NODES = \{[^}]*\};/, "VIDEO_OPT_NODES"),
  grab(IDX, /const PRICE_OR_DIM_PARAM = \/[^\n]*;/, "PRICE_OR_DIM_PARAM"),
  grab(IDX, /const VIDEO_IMG_ROLE_KEYS = \{[^}]*\};/, "VIDEO_IMG_ROLE_KEYS"),
  grab(IDX, /const VIDEO_REF_PRICE_KEYS = \[[^\]]*\];/, "VIDEO_REF_PRICE_KEYS"),
  grab(IDX, /const videoRefsModePriced = \(p\)=>[\s\S]*?;/, "videoRefsModePriced"),
  grab(IDX, /const videoRefsModeOpt = \(m\)=>\{[^}]*\};/, "videoRefsModeOpt"),
  grab(IDX, /const videoRefsPriced = \(m\)=> \{[^}]*\};/, "videoRefsPriced"),
  grab(IDX, /const ASPECT_FALLBACK\s*= [^\n]*;/, "ASPECT_FALLBACK"),
  grab(IDX, /const DURATION_FALLBACK\s*= [^\n]*;/, "DURATION_FALLBACK"),
  extractFn(IDX, "selOpts"),
  extractFn(IDX, "paramDef"),
  extractFn(IDX, "rangeDurOpts"),
  extractFn(IDX, "numRangeDim"),
  extractFn(IDX, "clampNumDim"),
  extractFn(IDX, "videoMultiplierDim"),
  extractFn(IDX, "videoFreetextSkip"),
  extractFn(IDX, "videoOptDefs"),
  extractFn(IDX, "showWhenOK"),
  extractFn(IDX, "savedVideoSounds"),
  extractFn(IDX, "pruneModelOpts"), extractFn(IDX, "refreshModelOpts"),
  extractFn(IDX, "dimDefs"),
  "globalThis.__t = { videoOptDefs, refreshModelOpts, dimDefs };",
].join("\n");

function fakeBox() {
  const box = { _html: "", _els: [] };
  Object.defineProperty(box, "innerHTML", {
    get() { return this._html; },
    set(h) {
      this._html = h;
      this._els = [...h.matchAll(/<(select|textarea|input)([^>]*?)data-of="([^"]+)"([^>]*)>/g)].map((m) => {
        const tm = (m[2] + m[4]).match(/type="([^"]+)"/);
        return { tag: m[1], type: m[1] === "select" ? "select-one" : m[1] === "textarea" ? "textarea" : (tm ? tm[1] : "text"),
          dataset: { of: m[3] }, value: "", checked: false, _l: {},
          addEventListener(ev, fn) { this._l[ev] = fn; } };
      });
    },
  });
  box.querySelectorAll = () => box._els;
  return box;
}
function fakeNode(model, type = "lipsync") {
  const box = fakeBox();
  return { type, fields: { model, modelOpts: {} }, el: { querySelector: () => box }, box };
}
const keys = (n) => n.box._els.map((e) => e.dataset.of);
const ctl = (n, key) => n.box._els.find((e) => e.dataset.of === key);
const fire = (n, key, value) => {
  const el = ctl(n, key);
  if (!el) throw new Error("no control for " + key);
  if (el.type === "checkbox") el.checked = value; else el.value = value;
  el._l[el.type === "checkbox" ? "change" : "input"]();
};

const ctx = {
  NODE_TYPES: { lipsync: { modelKind: "video", modelFilter: "avatar" } },
  catItem: (_kind, id) => CAT[id] || null,
  nearestDimOption: (v, pairs, dflt) => dflt,
  t: (s) => s, translateTree: () => {},
  updateNodePrice: () => {}, refreshRunEstimate: () => {}, save: () => {},
};
vm.createContext(ctx);
new vm.Script(bundle, { filename: "index.html#vibemv" }).runInContext(ctx);
const T = ctx.__t;

console.log("videoOptDefs — VibeMV on the Avatar / lipsync node");
const defs = T.videoOptDefs("pixverse/music-video/vibemv", "lipsync");
const byKey = Object.fromEntries(defs.map((d) => [d.key, d]));
ok(byKey.style && byKey.style.type === "select" && byKey.style.options.length === 16
  && byKey.style.options.some((o) => o.value === "Woolen Felt"),
  "style surfaces as a select with all 16 catalog looks (incl. Woolen Felt)");
ok(byKey.music_style && byKey.music_style.type === "select"
  && byKey.music_style.options.some((o) => o.value === "Pop"),
  "music_style (genre) surfaces as a select");
ok(byKey.lip_sync_switch && byKey.lip_sync_switch.type === "bool" && byKey.lip_sync_switch.def === false,
  "lip_sync_switch surfaces as a switch, default off");
ok(byKey.lyrics && byKey.lyrics.type === "textarea",
  "lyrics surfaces as a TEXTAREA (multi-line), not a one-line box");
ok(!byKey.audio_url && !byKey.image_url && !byKey.style_image_url,
  "audio_url / image_url / style_image_url stay out of the knob box (audio is the wired port)");
ok(!byKey.resolution && !byKey.aspect_ratio, "resolution/aspect stay node-owned dims, not knobs");

console.log("dimDefs — VibeMV dims on lipsync");
const dims = T.dimDefs("lipsync", "pixverse/music-video/vibemv", {});
const dimByF = Object.fromEntries(dims.map((d) => [d.f, d]));
ok(dimByF.resolution && dimByF.resolution.options.some((o) => o[0] === "720p")
  && dimByF.resolution.options.some((o) => o[0] === "1080p"), "resolution dim offers 720p + 1080p");
ok(dimByF.aspect && dimByF.aspect.options.some((o) => o[0] === "16:9"), "aspect dim offers 16:9");
ok(!dimByF.duration, "no duration dim — the length follows the track");

console.log("refreshModelOpts — authoring Nano Maxi's exact graph by clicking");
const n = fakeNode("pixverse/music-video/vibemv");
T.refreshModelOpts(n);
ok(ctl(n, "style") && ctl(n, "style").tag === "select", "style renders as a <select>");
ok(ctl(n, "lyrics") && ctl(n, "lyrics").tag === "textarea", "lyrics renders as a <textarea>");
ok(ctl(n, "lip_sync_switch") && ctl(n, "lip_sync_switch").type === "checkbox", "lip sync renders as a checkbox");
fire(n, "style", "Woolen Felt");
fire(n, "music_style", "Pop");
fire(n, "lyrics", "Rain, rain, carry me home\nOver the rooftops, I'm never alone");
fire(n, "lip_sync_switch", true);
ok(n.fields.modelOpts.style === "Woolen Felt" && n.fields.modelOpts.music_style === "Pop"
  && n.fields.modelOpts.lip_sync_switch === true
  && n.fields.modelOpts.lyrics === "Rain, rain, carry me home\nOver the rooftops, I'm never alone",
  "modelOpts now carries exactly the share graph's {style, music_style, lyrics, lip_sync_switch}");

// ---- pricing: quote-table entry (both twins) + the merged estimate ----
console.log("pricing — VIDEO_QUOTE_PER_SECOND carries VibeMV's published rates");
const priceBundle = [
  grab(IDX, /const EST = \{[^}]*\};/, "EST"),
  grab(IDX, /const _num = \(x\)=>[^\n]*;/, "_num"),
  extractConstObj(IDX, "VIDEO_QUOTE_PER_SECOND"),
  extractFn(IDX, "pickByRes"),
  extractFn(IDX, "pickObjByRes"),
  extractFn(IDX, "pickDur"),
  extractFn(IDX, "videoPricingHasDurationRate"),
  extractFn(IDX, "applyVideoQuotePricing"),
  extractFn(IDX, "videoAudioOn"),
  extractFn(IDX, "videoDefaultFields"),
  extractFn(IDX, "videoLoraOn"),
  extractFn(IDX, "pricingMultiplier"),
  extractFn(IDX, "inputVideoSecondRate"),
  extractFn(IDX, "videoBaseUsd"),
  extractFn(IDX, "videoUnitUsd"),
  "globalThis.__p = { VIDEO_QUOTE_PER_SECOND, applyVideoQuotePricing, videoUnitUsd };",
].join("\n");
const pctx = {};
vm.createContext(pctx);
new vm.Script(priceBundle, { filename: "index.html#vibemv-pricing" }).runInContext(pctx);
const P = pctx.__p;
const q = P.VIDEO_QUOTE_PER_SECOND["pixverse/music-video/vibemv"];
ok(q && q.per_second_by_resolution["720p"] === 0.06 && q.per_second_by_resolution["1080p"] === 0.09,
  "index.html quote table: 720p $0.06/s, 1080p $0.09/s");
const playQ = extractConstObj(PLAY, "VIDEO_QUOTE_PER_SECOND");
ok(playQ.includes('"pixverse/music-video/vibemv"') && playQ.includes('"720p":0.06') && playQ.includes('"1080p":0.09'),
  "play.html quote table carries the same VibeMV entry (twin parity)");
const merged = P.applyVideoQuotePricing("pixverse/music-video/vibemv", { currency: "USD", minimum: 0.6 });
ok(merged.per_second_by_resolution && merged.per_second_by_resolution["720p"] === 0.06 && merged.minimum === 0.6,
  "applyVideoQuotePricing merges the rates in and keeps the catalog's $0.60 minimum");
const actx = { params: VIBEMV.params, defaults: VIBEMV.defaults };
const est = (res, secs) => P.videoUnitUsd(merged, { resolution: res, duration: secs }, false, false, "avatar", actx);
ok(Math.abs(est("720p", 12) - 0.72) < 1e-9, "estimate: 12 s track @720p = $0.72 (the share's real bill)");
ok(Math.abs(est("720p", 10) - 0.60) < 1e-9, "estimate: 10 s floor @720p = $0.60 (the minimum)");
ok(Math.abs(est("1080p", 12) - 1.08) < 1e-9, "estimate: 12 s track @1080p = $1.08");

console.log(failed ? `\n✗ ${failed} vibemv-lipsync check(s) failed` : "\n✓ vibemv lipsync support ok");
process.exit(failed ? 1 : 0);

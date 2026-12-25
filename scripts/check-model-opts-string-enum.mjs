#!/usr/bin/env node
// Closed choices typed "string" in ⚙️ Model options (found live 2026-12-09 on the Video edit
// node with Alibaba HappyWan). NanoGPT's catalog types HappyWan's `mode` and `direction` as
// type:"string" WITH an options list — not type:"select" — so videoOptDefs surfaced them as
// free-text boxes: extend-backward meant typing the exact magic strings "extend" and "backward"
// with no list, no clamping to valid values, and no node pruning of the mode list. The fix
// surfaces a string/text param carrying ≥2 real options as the select it is (number/integer
// params keep their numeric control even when the catalog lists example values).
//
// Pins, offline (node:vm, fake DOM box), zero API spend:
//   * HappyWan mode/direction defs come back type "select" with the catalog's options + labels
//   * the mode select keeps the node pruning (vedit: extend/edit in, text-to-video out;
//     tvideo: extend/edit out, text-to-video in)
//   * direction renders only once mode is "extend" (its catalog showWhen), appears the moment
//     the mode select flips, and its stored value is pruned when mode leaves extend
//   * a saved graph's mode/direction survive load; generate_audio stays a switch; a plain
//     string param (negative_prompt) stays a text box; an integer param WITH options (seed)
//     stays a number box
import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IDX = readFileSync(join(ROOT, "index.html"), "utf8");

let failed = 0;
const ok = (c, m) => { if (c) console.log("  ✓ " + m); else { failed++; console.log("  ✗ " + m); } };

function extractFn(src, name) {
  const start = src.indexOf("function " + name + "(");
  if (start === -1) throw new Error(name + "() not found in index.html");
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error("could not brace-match " + name + "()");
}
const grab = (re, what) => {
  const m = IDX.match(re);
  if (!m) throw new Error(what + " not found in index.html");
  return m[0];
};

const bundle = [
  grab(/const esc = \(s\)=>[^\n]*;/, "esc"),
  grab(/const VIDEO_OPT_NODES = \{[^}]*\};/, "VIDEO_OPT_NODES"),
  grab(/const PRICE_OR_DIM_PARAM = \/[^\n]*;/, "PRICE_OR_DIM_PARAM"),
  grab(/const VIDEO_IMG_ROLE_KEYS = \{[^}]*\};/, "VIDEO_IMG_ROLE_KEYS"),
  grab(/const VIDEO_REF_PRICE_KEYS = \[[^\]]*\];/, "VIDEO_REF_PRICE_KEYS"),
  grab(/const videoRefsModePriced = \(p\)=>[\s\S]*?;/, "videoRefsModePriced"),
  grab(/const videoRefsModeOpt = \(m\)=>\{[^}]*\};/, "videoRefsModeOpt"),
  grab(/const videoRefsPriced = \(m\)=> \{[^}]*\};/, "videoRefsPriced"),
  extractFn(IDX, "videoFreetextSkip"),
  extractFn(IDX, "videoOptDefs"),
  extractFn(IDX, "showWhenOK"),
  extractFn(IDX, "savedVideoSounds"),
  extractFn(IDX, "pruneModelOpts"), extractFn(IDX, "refreshModelOpts"),
  "globalThis.__t = { videoOptDefs, showWhenOK, refreshModelOpts };",
].join("\n");

// Live catalog shape (GET /api/v1/video-models, snap 2026-12-09), trimmed to the params that
// matter here. mode/direction are type "string" WITH options — the whole point of this check.
const sel = (value, label) => ({ value, label });
const HAPPYWAN = {
  params: {
    mode: { type: "string", label: "Mode", default: "auto", options: [
      sel("auto", "Auto-detect"), sel("text-to-video", "Text to Video"), sel("image-to-video", "Image to Video"),
      sel("reference-to-video", "Reference to Video"), sel("edit", "Edit Video"), sel("extend", "Extend Video"),
      sel("motion-control", "Motion Control"), sel("talking-avatar", "Talking Avatar") ] },
    resolution: { type: "string", label: "Resolution", default: "720p", options: [sel("480p"), sel("720p"), sel("1080p")] },
    duration: { type: "integer", default: 5 },
    aspect_ratio: { type: "string", label: "Aspect ratio", default: "adaptive", options: [sel("adaptive"), sel("16:9"), sel("9:16")] },
    direction: { type: "string", label: "Extend direction", default: "forward", showWhen: { mode: ["extend"] }, options: [
      sel("forward", "Forward (after source)"), sel("backward", "Backward (before source)"), sel("both", "Both directions") ] },
    generate_audio: { type: "boolean", label: "Generate audio", default: true },
    negative_prompt: { type: "string", label: "Negative prompt" },
    seed: { type: "integer", label: "Seed", options: [{ value: 1 }, { value: 2 }, { value: 3 }] },
    prompt: { type: "string" },
    videoUrl: { type: "string" },
    reference_images: { type: "array" },
  },
  defaults: { mode: "auto", resolution: "720p", duration: 5, aspect_ratio: "adaptive", direction: "forward", generate_audio: true },
};
const CAT = { "alibaba/happy-wan": HAPPYWAN };

// Minimal DOM: the box keeps its innerHTML and hands back one fake control per data-of attribute.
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
function fakeNode(model, type = "vedit") {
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
  NODE_TYPES: {
    tvideo: { modelKind: "video", modelFilter: "t2v", refInputs: true },
    ivideo: { modelKind: "video", modelFilter: "i2v", endFrame: true },
    vedit: { modelKind: "video", modelFilter: "v2v", refInputs: true },
  },
  catItem: (_kind, id) => CAT[id] || null,
  nearestDimOption: (v, pairs, dflt) => dflt,
  t: (s) => s, translateTree: () => {},
  updateNodePrice: () => {}, refreshRunEstimate: () => {}, save: () => {},
};
vm.createContext(ctx);
new vm.Script(bundle, { filename: "index.html#model-opts-string-enum" }).runInContext(ctx);
const T = ctx.__t;

console.log("videoOptDefs — HappyWan string-typed choices");
const defs = T.videoOptDefs("alibaba/happy-wan", "vedit");
const byKey = Object.fromEntries(defs.map((d) => [d.key, d]));
ok(byKey.mode && byKey.mode.type === "select", "mode (type string + options) surfaces as a select");
ok(byKey.mode && byKey.mode.options.some((o) => o.value === "extend") && byKey.mode.options.some((o) => o.value === "edit"),
  "vedit mode select offers edit + extend");
ok(byKey.mode && !byKey.mode.options.some((o) => o.value === "text-to-video" || o.value === "image-to-video"),
  "vedit mode select still prunes the modes the node can't feed");
ok(byKey.mode && byKey.mode.options.find((o) => o.value === "backward") === undefined
  && byKey.direction && byKey.direction.type === "select", "direction surfaces as a select");
ok(byKey.direction && JSON.stringify(byKey.direction.options.map((o) => o.value)) === JSON.stringify(["forward", "backward", "both"]),
  "direction options are forward/backward/both");
ok(byKey.direction && byKey.direction.options[1].label === "Backward (before source)", "catalog option labels ride along");
ok(byKey.generate_audio && byKey.generate_audio.type === "bool", "generate_audio stays a switch");
ok(byKey.negative_prompt && byKey.negative_prompt.type === "textarea", "a plain string param stays free text (textarea for prompt-like keys)");
ok(byKey.seed && byKey.seed.type === "number", "an integer param WITH options stays a number box (not an enum)");
ok(!byKey.resolution && !byKey.duration && !byKey.aspect_ratio, "resolution/duration/aspect stay node-owned dims");
const tdefs = T.videoOptDefs("alibaba/happy-wan", "tvideo");
const tmode = tdefs.find((d) => d.key === "mode");
ok(tmode && tmode.options.some((o) => o.value === "text-to-video") && !tmode.options.some((o) => o.value === "extend" || o.value === "edit"),
  "tvideo mode select offers text-to-video, prunes edit/extend");

console.log("refreshModelOpts — extend-backward on the Video edit node");
const n = fakeNode("alibaba/happy-wan");
T.refreshModelOpts(n);
ok(ctl(n, "mode") && ctl(n, "mode").tag === "select", "mode renders as a <select>, not a text input");
ok(!keys(n).includes("direction"), `direction hidden while mode is auto (${keys(n).join(",")})`);
fire(n, "mode", "extend");
ok(keys(n).includes("direction") && ctl(n, "direction").tag === "select",
  `flipping Mode to Extend reveals the direction select immediately (${keys(n).join(",")})`);
fire(n, "direction", "backward");
ok(n.fields.modelOpts.mode === "extend" && n.fields.modelOpts.direction === "backward",
  "modelOpts now carries mode:'extend', direction:'backward' — what every send path forwards");
fire(n, "mode", "edit");
ok(!keys(n).includes("direction") && !("direction" in n.fields.modelOpts),
  "leaving extend hides direction and prunes its stored value");

console.log("refreshModelOpts — saved graph keeps its authored values");
const s = fakeNode("alibaba/happy-wan");
s.fields.modelOpts = { mode: "extend", direction: "both" };
T.refreshModelOpts(s);
ok(keys(s).includes("direction") && s.fields.modelOpts.direction === "both",
  "an authored extend graph renders direction with its value intact");

console.log(failed ? `\n✗ ${failed} model-opts string-enum check(s) failed` : "\n✓ model-opts string-enum surfacing ok");
process.exit(failed ? 1 : 0);

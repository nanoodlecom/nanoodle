#!/usr/bin/env node
// End-to-end delegation check for the EDITOR (replace-prep Phase F): index.html's
// njs shim with the njs_engine flag ON must route NETWORK nodes through the
// vendor/njs-engine.js bundle and produce byte-identical NanoGPT request bodies
// (and node outputs) to the flag-OFF built-in runners.
//
// Twin of check-njs-delegation.mjs (which proves the same for play.html's
// runGraph). Here we extract the REAL shim (njsOn/njsCtx/njsRunFor) plus the
// REAL built-in pieces it must match — CTX.genChat/genImage and the llm/image/
// edit node runners — into a node:vm sandbox with a recording fetch, then run
// each scenario down both paths and literal-compare every paid request.
// Also proves: flag off → no delegation; no API key → no delegation; the mdl()
// drift preflight still blocks a delegated run BEFORE any paid request.
//
// Offline; skips cleanly when vendor/njs-engine.js is absent.

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";
import vm from "node:vm";
import { editorForSite } from "./lib/editor-runtime.mjs";
import { probeSite } from "./lib/probe-site.mjs";
import { ROOT } from "./play-engine.mjs";

const site = probeSite();
const { editorSource: SRC, videoRules } = editorForSite(site);
const VENDOR = join(site, "vendor", "njs-engine.js");

if (!existsSync(VENDOR)) {
  if (site !== ROOT) throw new Error("Missing " + VENDOR);
  console.log("⊘ skip njs-editor-delegation: vendor/njs-engine.js missing (run scripts/gen-js-engine.mjs)");
  process.exit(0);
}

/* ---- extraction helpers (same technique as check-image-ports.mjs) -------- */

function braceMatch(src, start, open) {
  let depth = 0;
  for (let j = src.indexOf(open, start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error("could not brace-match from: " + src.slice(start, start + 60));
}
function extractFn(name) {
  const at = SRC.search(new RegExp("(async )?function " + name + "\\("));
  if (at === -1) throw new Error(`function ${name}() not found in index.html`);
  return braceMatch(SRC, at, "{");
}
function extractConst(name) {
  const at = SRC.indexOf(`const ${name} = `);
  if (at === -1) throw new Error(`const ${name} not found in index.html`);
  return braceMatch(SRC, at, "{") + ";";
}
// a NODE_TYPES entry's REAL run() — object-literal method, renamed standalone via a wrapper object
const NODE_TYPES_AT = SRC.indexOf("const NODE_TYPES = {");
function extractNodeRun(type) {
  const anchor = SRC.indexOf(`\n  ${type}: {`, NODE_TYPES_AT);
  if (anchor === -1) throw new Error(`${type} node literal not found in index.html`);
  const rs = SRC.indexOf("async run(", anchor);
  if (rs === -1) throw new Error(`${type}.run() not found in index.html`);
  return `({ ${braceMatch(SRC, rs, "{")} }).run`;
}
const grab = (re, what) => { const m = SRC.match(re); if (!m) throw new Error(what + " not found in index.html"); return m[0]; };

/* ---- the real bundle, spy-wrapped so we can prove delegation ran ---------- */

const w = {};
new Function("window", readFileSync(VENDOR, "utf8"))(w);
const ENGINE = w.NanoodleEngine;
assert.ok(ENGINE && ENGINE.RUNNERS && ENGINE.NanoClient, "bundle exposes RUNNERS + NanoClient");

/* ---- canned NanoGPT + recording fetch ------------------------------------ */

const IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const PNG_B64 = IMG.slice(IMG.indexOf(",") + 1);
const GIF_MODELS = ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst'];
// RAW catalog (the library's payload gates read supported_parameters)
const RAW_CAT = {
  "/api/v1/models?detailed=true": [{ id: "x" }],
  "/api/v1/image-models": [{ id: "x", supported_parameters: { max_input_images: 9, max_output_images: 9 } },
    ...GIF_MODELS.map(id => ({ id, supported_parameters: { resolutions: ['1k', '2k', '4k'] } }))],
  "/api/v1/video-models": [],
  "/api/v1/audio-models": [],
};
const calls = [];
const respond = (json) => ({
  ok: true, status: 200,
  json: async () => json,
  text: async () => JSON.stringify(json),
  headers: { get: () => null },
});
function fakeFetch(url, opts = {}) {
  // page-local media (urlToDataUrl on a blob: source) — served, not recorded (not an API call)
  if (/^blob:/.test(String(url))) {
    return Promise.resolve({
      ok: true, status: 200, headers: { get: () => null },
      blob: async () => new Blob([new TextEncoder().encode("fake-audio-bytes")], { type: "audio/wav" }),
      arrayBuffer: async () => new TextEncoder().encode("fake-audio-bytes").buffer,
    });
  }
  const path = String(url).replace(/^https?:\/\/[^/]+/i, "");
  const raw = RAW_CAT[path];
  if (raw) return Promise.resolve(respond({ data: raw }));
  calls.push({ url: path, body: opts.body });
  if (/audio\/speech/.test(path)) return Promise.resolve(Response.json({ url: "https://cdn.example/cover.mp3" }));
  if (/chat\/completions/.test(path)) return Promise.resolve(respond({ choices: [{ message: { content: "ok" } }] }));
  if (/images\/generations/.test(path)) {
    const n = JSON.parse(opts.body).n || 1;
    return Promise.resolve(respond({ data: Array.from({ length: n }, () => ({ b64_json: PNG_B64 })) }));
  }
  return Promise.reject(new Error("unexpected fetch in test: " + path));
}

/* ---- assemble the sandbox: real shim + real built-in pieces + leaf stubs -- */

const REAL = [
  extractFn("njsOn"), extractFn("njsCatalogRaw"), extractFn("njsCatalogs"),
  extractFn("njsCtx"), extractFn("njsRunFor"), extractFn("assertRunCredential"),
  extractFn("pendingMediaJobs"), extractFn("pollAudio"),
  extractFn("remixRun"), extractFn("remixSourceAudio"), extractFn("addRemixTrack"), extractFn("collectAudioParams"),
  extractFn("assertGenerateSongLyrics"), extractConst("AUDIO_PARAMS"),
  grab(/const runSignal = [\s\S]+?\n};/, "runSignal"),
  extractFn("urlToDataUrl"), extractFn("mediaFetchError"),
  extractFn("canvasHasAlpha"), SRC.slice(SRC.indexOf("const PICTURE_ROOM = "), SRC.indexOf("// The pictures this step will really send")),
  // genImage resolves provider content URLs before returning them. data:/https no-ops here;
  // the helpers must be in the sandbox or a b64 image response throws before the body compare.
  extractFn("isContentApiPath"), extractFn("contentApiBase"), extractFn("contentDataUrlWouldExceed"),
  extractFn("scrubContentSecrets"), extractFn("contentAuthHeaders"), extractFn("drainContentBody"),
  extractFn("contentResponseMime"), extractFn("sniffContentMime"), extractFn("contentBytesToDataUrl"),
  extractFn("resolveProviderMediaUrl"), extractFn("resolveContentMedia"),
  extractFn("isOpaqueContentRedirect"), extractFn("contentBearerHeaders"),
  extractFn("readContentFile"), extractFn("isSignedContentLink"), extractFn("contentFetchForEngine"),
  extractFn("opaqueContentError"), extractFn("deliverResolvedMedia"),
  extractFn("videoSourceOpts"), extractFn("audioSourceOpts"),
  grab(/const NJS_TYPES = \{[^\n]*\};/, "NJS_TYPES"),
  grab(/const REF_PORT_RE = \/[^\n]*;/, "REF_PORT_RE"),
  videoRules, SRC.slice(SRC.indexOf("const videoLink = "), SRC.indexOf("const sendVideoWires = ")),
  grab(/const IMG_INPUT_ROLES = \{[^\n]*\};/, "IMG_INPUT_ROLES"),   // njsRunFor's role-model veto reads it
  extractFn("withLocale"), extractFn("collectImageInputs"), extractFn("llmOpts"),
  extractFn("chatModelCan"), extractFn("modelSupportsImages"), extractFn("modelSupportsAudio"), extractFn("modelSupportsVideo"), extractFn("videoInputPart"), extractFn("audioInputPart"),
  extractConst("IMAGE_ASPECT"), extractFn("aspectFromParams"), extractFn("imageAspectSpec"),
  extractFn("imageAspectExtra"), extractFn("takesNoPrompt"),
  extractFn("imageKnobSpec"), extractFn("imageKnobExtra"),
  extractFn("imageModelOpts"), extractFn("imgExtra"), extractFn("picturesAsked"), extractFn("b64ImageMime"), extractFn("sourceArea"), extractFn("wiredPictureSize"), extractFn("pricesWithOpts"), extractFn("imageUnitUsd"),
  extractFn("normalizeLoraUrl"), extractFn("loraFamily"), extractFn("loraKind"),
  extractFn("imageTakesLora"), extractFn("modelTakesLora"), extractFn("loraCap"),
  extractFn("nodeLoras"), extractFn("loraBodyFor"), extractFn("loraParams"),
  extractFn("authHeaders"), extractFn("sigHash"),
  grab(/const catItem = [^\n]*/, "catItem"),
  grab(/const SIZE_FALLBACK\s+= [^\n]*;/, "SIZE_FALLBACK"),
  grab(/const ASPECT_FALLBACK\s+= [^\n]*;/, "ASPECT_FALLBACK"),
  grab(/const DURATION_FALLBACK = [^\n]*;/, "DURATION_FALLBACK"),
  grab(/const dimNum = [^\n]*;/, "dimNum"),
  extractConst("DIM_TIER_PX"),
  extractFn("dimShape"), extractFn("sizeInShape"), extractFn("nearestDimOption"), extractFn("applyDimFields"),
  extractFn("selOpts"), extractFn("paramDef"), extractFn("shapeChoices"), extractFn("dimDefs"), extractFn("videoDimParams"), extractFn("videoLoraOn"), extractFn("rangeDurOpts"), extractFn("checkAvatarAudio"),
  extractFn("numRangeDim"), extractFn("clampNumDim"), extractFn("videoMultiplierDim"),   // number-range duration + Samples dims (SFX 2.0)
  extractFn("audioIsSfx"), extractFn("audioMultiplierSpec"), extractFn("audioUploadFormat"),   // njsRunFor's SFX veto
  grab(/const portIdx = [^\n]*/, "portIdx"),
  grab(/const IMG_PORT_RE = \/[^\n]*;/, "IMG_PORT_RE"),
  grab(/const NANOGPT = "[^\n]*;/, "NANOGPT"),
  grab(/const IMG_ENDPOINT  = [^\n]*;/, "IMG_ENDPOINT"),
  grab(/const CHAT_ENDPOINT = [^\n]*;/, "CHAT_ENDPOINT"),
  "const mdl = " + braceMatch(SRC, SRC.indexOf("(n, ctx)=>{", SRC.indexOf("const mdl = ")), "{") + ";",
  "let _njsCat = null; const _njsRaw = {};",
  extractConst("CATALOG"),
  extractConst("CTX"),
  "globalThis.builtIn = CTX;",
  "const RUN = { llm:" + extractNodeRun("llm") + ", image:" + extractNodeRun("image") + ", edit:" + extractNodeRun("edit") + ", remix:remixRun };",
].join("\n");

function makeCtx({ flagOn, key = "test-api-key", drifted = false, spy = [], directive = null }) {
  const ctx = {
    console, URL, URLSearchParams, JSON, Promise, Object, Array, Math, Number, String, isNaN, isFinite, parseInt, parseFloat, Error, DOMException,
    Uint8Array, TextEncoder, TextDecoder, btoa, atob,
    // urlToDataUrl support: real Blob + a minimal FileReader (readAsDataURL like Chrome)
    Blob,
    FileReader: class {
      readAsDataURL(blob) {
        blob.arrayBuffer().then(
          (ab) => {
            this.result = "data:" + (blob.type || "application/octet-stream") + ";base64," + Buffer.from(ab).toString("base64");
            this.onload && this.onload();
          },
          (e) => { this.onerror && this.onerror(e); },
        );
      }
    },
    fetch: fakeFetch,
    location: { search: "" },
    localStorage: { getItem: (k) => (k === "ngpt_key" ? key : k === "njs_engine" ? (flagOn ? "1" : "0") : null), setItem() {}, removeItem() {} },   // flag defaults ON, so "off" is the explicit "0" opt-out
    getKey: () => key,
    window: null,                                  // set below (self-reference)
    // leaf stubs — UI / i18n / registries the extracted code touches but the scenarios don't exercise
    t: (s) => s, toast() {}, flagAuth() {}, accrue() {}, setNodeProgress() {},
    sleep: async () => {}, applyPollSettlement() {}, fmtPollHeadline: (text) => text,
    localeDirective: () => directive,              // null = default locale (withLocale passthrough); a string = non-English UI
    modelDrifted: () => drifted,
    httpRunError: (st, tx) => new Error(st + ": " + tx),
    nodeWork: new Map(), liveAborts: new Set(), runAbort: null,
    workspaceMediaJobs: new Map(), wsCanvasOwner: { id: "w1" }, readWorkspaces: () => null,
    get PENDING_VIDEO() { return this.pendingMediaJobs().video; },
    get PENDING_AUDIO() { return this.pendingMediaJobs().audio; },
    maskToSource: (m) => m,
    imgSpec: () => ({ re: /^image\d*$/, cap: 9 }),
    normChat: (x) => x, normDecision: (x) => x, normImg: (x) => x, normVideo: (x) => x, normAudio: (x) => x, norm3d: (x) => x,
    SIZES: [["1024x1024", "square"]],
    EST: { chatImageUsd: 0.14 },
    NODE_TYPES: { llm: { imageInputs: "vision", audioInput: "audio_input", modelKind: "chat" }, image: { modelKind: "image" }, edit: { modelKind: "image" } },
    // normalized catalog (the editor helpers' view): capability flags flattened, maxOut for the gallery clamp
    catalogs: { chat: [{ id: "x" }], image: [{ id: "x", maxOut: 9, sizePrices: {} }, { id: "moss-image", maxOut: 4, sizePrices: {}, knobs: { negative: true, steps: { min: 1, max: 100, def: 50 }, guidance: { min: 0, max: 10, def: 3 }, expand: { def: true } } },
      ...GIF_MODELS.map(id => ({ id, maxOut: 1, sizePrices: {}, resolutions: ['1k', '2k', '4k'] }))], video: [], audio: [] },
    // loraParams comes from the extracted index.html helpers above (Anima/H3/
    // qwen21 numbered slots). needsCustomCivitai stays stubbed — no AIR fixtures here.
    needsCustomCivitai: () => false, airModelTakesNegative: () => false,
    MEDIA_INLINE_MAX: 4.4 * 1024 * 1024,
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  new vm.Script(REAL).runInContext(ctx);
  if (flagOn) {
    const wrapped = { ...ENGINE, RUNNERS: {} };
    for (const [k, fn] of Object.entries(ENGINE.RUNNERS)) wrapped.RUNNERS[k] = (...a) => { spy.push(k); return fn(...a); };
    ctx.NanoodleEngine = wrapped;
  }
  return ctx;
}

/* ---- scenarios: run built-in vs delegated, literal-compare --------------- */

const SCENARIOS = [
  ...GIF_MODELS.map(model => [model + ' compatible GIF body', 'image', {
    model, prompt: 'one loop', size: '960x960', variations: '1',
    modelOpts: { output_format: 'gif', frame_count: 7, frame_duration_ms: 100, background: 'opaque' },
  }, {}, null, { must: { model, size: '960x960', n: 1, output_format: 'gif', frame_count: 7, frame_duration_ms: 100, background: 'opaque' } }]),
  ["vector convert protects request fields", "edit", { model: "ideogram/vector", prompt: "", modelOpts: {
    vector_operation: "convert", mode: "default", model: "wrong", prompt: "wrong", n: 99,
    imageDataUrl: "wrong", response_format: "url", api_key: "wrong", endpoint: "https://wrong.example"
  } }, { image: IMG }, null, {
    must: { model: "ideogram/vector", n: 1, imageDataUrl: IMG, vector_operation: "convert", mode: "default", response_format: "b64_json" },
    forbid: ["prompt", "api_key", "endpoint"],
  }],
  ["image forwards safe model options", "image", { model: "ideogram/vector", prompt: "an icon", modelOpts: {
    vector_operation: "generate", mode: "default", prompt: "wrong", n: 99
  } }, {}, null, {
    must: { model: "ideogram/vector", prompt: "an icon", n: 1, vector_operation: "generate", mode: "default" }, forbid: [],
  }],
  ["MiniMax Cover wired MP3", "remix", { model: "minimax/music-cover", prompt: "lo-fi cover" },
    { audio: "https://cdn.example/source.mp3" }, null, {
      endpoint: /audio\/speech/, must: { audio_url: "https://cdn.example/source.mp3" }, forbid: ["audio"],
    }],
  ["MiniMax Cover keeps manual audio_url", "remix", { model: "minimax/music-cover", prompt: "lo-fi cover",
    extraJson: '{"audio_url":"https://cdn.example/manual.mp3"}' }, { audio: "https://cdn.example/source.mp3" }, null, {
      endpoint: /audio\/speech/, must: { audio_url: "https://cdn.example/manual.mp3" }, forbid: ["audio"],
    }],
  // [name, type, fields, inp, directive] — directive simulates a non-English UI (withLocale must fire on BOTH paths)
  ["llm chat", "llm", { model: "x", system: "You are terse.", prompt: "Hello" }, {}, null],
  ["llm chat localized", "llm", { model: "x", system: "You are terse.", prompt: "Hola" }, {}, "Respond in Spanish."],
  ["image seed", "image", { model: "x", prompt: "a fox", seed: "7" }, {}, null],
  ["image fibo aspect", "image", { model: "bria/fibo-generate-1.5/text-to-image", prompt: "studio still", size: "1mp", aspect: "16:9" }, {}, null],
  ["edit multi-ref", "edit", { model: "x", prompt: "merge" }, { image: IMG, image2: IMG }, null],
  // blob: audio must reach the model as base64 BYTES on both paths: built-in inlines via
  // urlToDataUrl, the shim materializes before the library runner ("y" is catalog-absent, so
  // the audio-input gate stays permissive on both engines)
  ["llm blob audio inlined", "llm", { model: "y", system: "", prompt: "what is said?" }, { audio: "blob:vm/clip" }, null],
  // Anima / MOSS / H3 image LoRA: editor built-in (#548) and njs-engine (#571) must both
  // POST numbered slots. Equality alone still passes if both regress to flux.
  ...["anima", "moss-image"].map(id => [id + " image 3-lora", "image", { model: `wavespeed-ai/${id}/text-to-image-lora`, prompt: "a fox", variations: "1", loras: [
    { url: "https://huggingface.co/x/y/resolve/main/a.safetensors", strength: "1" },
    { url: "https://huggingface.co/x/y/resolve/main/b.safetensors", strength: "0.8" },
    { url: "https://huggingface.co/x/y/resolve/main/c.safetensors", strength: "0.5" },
  ] }, {}, null, {
    must: {
      lora_url_1: "https://huggingface.co/x/y/resolve/main/a.safetensors", lora_scale_1: 1,
      lora_url_2: "https://huggingface.co/x/y/resolve/main/b.safetensors", lora_scale_2: 0.8,
      lora_url_3: "https://huggingface.co/x/y/resolve/main/c.safetensors", lora_scale_3: 0.5,
    },
    forbid: ["lora_url", "lora_strength"],
  }]),
  ["h3 image lora (ids lack 'lora')", "image", { model: "wavespeed-ai/minimax-h3/text-to-image", prompt: "a fox", variations: "1", loras: [
    { url: "https://huggingface.co/x/y/resolve/main/a.safetensors", strength: "1" },
  ] }, {}, null, {
    must: { lora_url_1: "https://huggingface.co/x/y/resolve/main/a.safetensors", lora_scale_1: 1 },
    forbid: ["lora_url", "lora_strength"],
  }],
  // Qwen Image 2.1 LoRA (2026-09-21): editor built-in + njs-engine must both
  // POST numbered slots. Equality alone still passes if both regress to flux.
  ["qwen21 t2i 3-lora", "image", { model: "wavespeed-ai/qwen-image-2.1/text-to-image-lora", prompt: "a fox", variations: "1", loras: [
    { url: "https://huggingface.co/x/y/resolve/main/a.safetensors", strength: "1" },
    { url: "https://huggingface.co/x/y/resolve/main/b.safetensors", strength: "0.8" },
    { url: "https://huggingface.co/x/y/resolve/main/c.safetensors", strength: "0.5" },
  ] }, {}, null, {
    must: {
      lora_url_1: "https://huggingface.co/x/y/resolve/main/a.safetensors", lora_scale_1: 1,
      lora_url_2: "https://huggingface.co/x/y/resolve/main/b.safetensors", lora_scale_2: 0.8,
      lora_url_3: "https://huggingface.co/x/y/resolve/main/c.safetensors", lora_scale_3: 0.5,
    },
    forbid: ["lora_url", "lora_strength", "lora_url_4"],
  }],
  ["qwen21 edit 2-lora", "edit", { model: "wavespeed-ai/qwen-image-2.1/edit-lora", prompt: "restyle", loras: [
    { url: "https://huggingface.co/x/y/resolve/main/a.safetensors", strength: "1" },
    { url: "https://huggingface.co/x/y/resolve/main/b.safetensors", strength: "0.8" },
  ] }, { image: IMG }, null, {
    must: {
      lora_url_1: "https://huggingface.co/x/y/resolve/main/a.safetensors", lora_scale_1: 1,
      lora_url_2: "https://huggingface.co/x/y/resolve/main/b.safetensors", lora_scale_2: 0.8,
    },
    forbid: ["lora_url", "lora_strength", "lora_url_3"],
  }],
  // catalog knobs (MOSS Image): the shim stamps imageKnobExtra so both engines post them
  ["moss t2i posts negative/steps/guidance/expansion", "image", { model: "moss-image", prompt: "a menu board", variations: "1", size: "1024x1024",
    negativePrompt: "watermark", steps: "30", guidance: "4.5", promptExpansion: false }, {}, null, {
    must: { negative_prompt: "watermark", num_inference_steps: 30, guidance_scale: 4.5, enable_prompt_expansion: false },
    forbid: [],
  }],
  ["x t2i never gets leftover moss knobs", "image", { model: "x", prompt: "a fox", variations: "1", negativePrompt: "watermark", steps: "30" }, {}, null, {
    must: {},
    forbid: ["negative_prompt", "num_inference_steps"],
  }],
  ["plain qwen21 t2i sends no LoRA", "image", { model: "wavespeed-ai/qwen-image-2.1/text-to-image", prompt: "a fox", variations: "1", loras: [
    { url: "https://huggingface.co/x/y/resolve/main/a.safetensors", strength: "1" },
  ] }, {}, null, {
    must: {},
    forbid: ["lora_url", "lora_url_1", "lora_strength"],
  }],
  // FLUX.3 Klein t2i (catalog lora_url_1..3, 2026-10-27). The generated engine
  // still rejects both ids (nanoodle-js imageTakesLora, #732), and delegation is
  // the default — the shim must still put the numbered slots on the paid body.
  ["flux3 klein t2i lora reaches delegated request", "image", { model: "blackforestlabs/flux-3/klein/text-to-image", prompt: "a fox", variations: "1", loras: [
    { url: "https://huggingface.co/x/y/resolve/main/a.safetensors", strength: "1" },
  ] }, {}, null, {
    must: { lora_url_1: "https://huggingface.co/x/y/resolve/main/a.safetensors", lora_scale_1: 1 },
    forbid: ["lora_url", "lora_strength"],
  }],
  ["flux3 klein base t2i lora reaches delegated request", "image", { model: "blackforestlabs/flux-3/klein/base/text-to-image", prompt: "a fox", variations: "1", loras: [
    { url: "https://huggingface.co/x/y/resolve/main/a.safetensors", strength: "1" },
  ] }, {}, null, {
    must: { lora_url_1: "https://huggingface.co/x/y/resolve/main/a.safetensors", lora_scale_1: 1 },
    forbid: ["lora_url", "lora_strength"],
  }],
];
const norm = (c) => JSON.stringify(c);

let failed = 0;
for (const [name, type, fields, inp, directive, pin] of SCENARIOS) {
  const n = { id: "n1", type, fields };

  calls.length = 0;
  const off = makeCtx({ flagOn: false, directive });
  assert.equal(off.njsRunFor(type, n, inp, n), null, "flag off → njsRunFor null");
  const outOff = await new vm.Script(`RUN[${JSON.stringify(type)}](${JSON.stringify(n)}, ${JSON.stringify(inp)}, CTX)`).runInContext(off);
  const reqOff = calls.map(norm).sort();

  calls.length = 0;
  const spy = [];
  const on = makeCtx({ flagOn: true, spy, directive });
  const run = on.njsRunFor(type, n, inp, n);
  if (!run) { failed++; console.log(`✗ ${name}: delegation did not engage (njsRunFor returned null)`); continue; }
  const outOn = await run();
  const reqOn = calls.map(norm).sort();

  if (!spy.includes(type)) { failed++; console.log(`✗ ${name}: library runner never ran (spy: ${spy.join(",") || "nothing"})`); continue; }
  if (directive && !reqOn.some((r) => r.includes(directive))) {
    failed++; console.log(`✗ ${name}: delegated request lost the locale directive`); continue;
  }
  if (JSON.stringify(reqOff) !== JSON.stringify(reqOn)) {
    failed++;
    console.log(`✗ ${name}: flag-on requests differ from flag-off\n  off: ${reqOff.join("\n       ")}\n  on:  ${reqOn.join("\n       ")}`);
    continue;
  }
  if (JSON.stringify(outOff) !== JSON.stringify(outOn)) {
    failed++;
    console.log(`✗ ${name}: node output differs\n  off: ${JSON.stringify(outOff)}\n  on:  ${JSON.stringify(outOn)}`);
    continue;
  }
  if (pin) {
    const request = calls.find((x) => (pin.endpoint || /images\/generations/).test(x.url));
    const body = request && JSON.parse(request.body);
    if (!body) { failed++; console.log(`✗ ${name}: no provider POST to inspect`); continue; }
    const badMust = Object.entries(pin.must || {}).find(([k, v]) => body[k] !== v);
    if (badMust) { failed++; console.log(`✗ ${name}: ${badMust[0]} expected ${JSON.stringify(badMust[1])}, got ${JSON.stringify(body[badMust[0]])}`); continue; }
    const leaked = (pin.forbid || []).find((k) => Object.prototype.hasOwnProperty.call(body, k));
    if (leaked) { failed++; console.log(`✗ ${name}: forbidden ${leaked}=${JSON.stringify(body[leaked])} still posted`); continue; }
  }
  console.log(`✓ ${name} (${reqOn.length} req byte-identical, out identical, delegated: ${[...new Set(spy)].join(",")})`);
}

// Catalog aspect_ratio (separate from size) must be posted by BOTH engines. The library's
// imgExtra only special-cases FIBO; the shim stamps imageAspectExtra so the bodies match.
{
  const QWEN = "qwen-image-2.1/text-to-image";
  const ratios = ["1:1", "16:9", "9:16"];
  const aspect = { options: ratios.map((v) => [v, v]), def: "1:1" };
  const cases = [
    { name: "qwen21 t2i aspect 16:9", fields: { model: QWEN, prompt: "a fox", variations: "1", size: "1k", aspect: "16:9" }, want: "16:9" },
    { name: "qwen21 t2i aspect defaults to 1:1", fields: { model: QWEN, prompt: "a fox", variations: "1", size: "1k" }, want: "1:1" },
    { name: "normalized aspect:null does not send leftover", fields: { model: "bria/fibo-edit-1.5/edit", prompt: "restyle", size: "16:9", aspect: "16:9" }, want: undefined, type: "edit", inp: { image: IMG }, norm: { id: "bria/fibo-edit-1.5/edit", resolutions: ["auto", "1:1", "16:9"], maxOut: 1, sizePrices: {}, aspect: null } },
  ];
  for (const c of cases) {
    const norm = c.norm || { id: QWEN, resolutions: ["1k", "1.5k", "2k"], maxOut: 1, sizePrices: {}, aspect };
    const type = c.type || "image";
    const inp = c.inp || {};
    const fields = { ...c.fields };

    calls.length = 0;
    const off = makeCtx({ flagOn: false });
    off.catalogs.image = [norm];
    await new vm.Script(`RUN.${type}({ id:"n1", type:${JSON.stringify(type)}, fields:${JSON.stringify(fields)} }, ${JSON.stringify(inp)}, CTX)`).runInContext(off);
    const offImg = calls.filter((x) => /images\/generations/.test(x.url)).map((x) => JSON.parse(x.body));

    calls.length = 0;
    const spy = [];
    const on = makeCtx({ flagOn: true, spy });
    on.catalogs.image = [norm];
    const node = { id: "n1", type, fields: { ...fields } };
    const run = on.njsRunFor(type, node, inp, node);
    if (!run) { failed++; console.log(`✗ ${c.name}: njsRunFor returned null`); continue; }
    await run();
    const onImg = calls.filter((x) => /images\/generations/.test(x.url)).map((x) => JSON.parse(x.body));

    if (!spy.includes(type)) { failed++; console.log(`✗ ${c.name}: library runner never ran`); continue; }
    if (!offImg.length || !onImg.length) { failed++; console.log(`✗ ${c.name}: no image POST`); continue; }
    const offA = offImg[0].aspect_ratio, onA = onImg[0].aspect_ratio;
    if (offA !== onA) { failed++; console.log(`✗ ${c.name}: engines disagreed off=${JSON.stringify(offA)} on=${JSON.stringify(onA)}`); continue; }
    if (c.want === undefined) {
      if (onA != null) { failed++; console.log(`✗ ${c.name}: aspect_ratio leaked ${JSON.stringify(onA)}`); continue; }
    } else if (onA !== c.want) {
      failed++; console.log(`✗ ${c.name}: aspect_ratio expected ${JSON.stringify(c.want)}, got ${JSON.stringify(onA)}`); continue;
    }
    console.log(`✓ ${c.name} → ${c.want === undefined ? "omitted" : c.want} on both engines`);
  }
}

// leftover size on the DEFAULT (njs) paid path: #414 snapped built-in image.run, but njs
// posts fields.size raw. Catalog lists must match live v1 pins (qwen WxH, FIBO 1mp/4mp).
{
  const prevRaw = RAW_CAT["/api/v1/image-models"];
  const leftoverCases = [
    {
      name: "leftover 2k → qwen-image-3",
      id: "qwen-image-3",
      size: "2k",
      raw: { id: "qwen-image-3", supported_parameters: { resolutions: ["auto", "1024x1024", "512x512", "768x1024"], max_output_images: 1 } },
      norm: { id: "qwen-image-3", resolutions: ["auto", "1024x1024", "512x512", "768x1024"], maxOut: 1, sizePrices: {} },
    },
    {
      name: "leftover 1024x1024 → FIBO 1.5",
      id: "bria/fibo-generate-1.5/text-to-image",
      size: "1024x1024",
      raw: { id: "bria/fibo-generate-1.5/text-to-image", supported_parameters: { resolutions: ["1mp", "4mp"], max_output_images: 1 } },
      norm: { id: "bria/fibo-generate-1.5/text-to-image", resolutions: ["1mp", "4mp"], maxOut: 1, sizePrices: {} },
    },
  ];
  try {
    for (const c of leftoverCases) {
      RAW_CAT["/api/v1/image-models"] = [c.raw];
      const fields = { model: c.id, prompt: "a fox", size: c.size };
      const listed = c.norm.resolutions;

      calls.length = 0;
      const off = makeCtx({ flagOn: false });
      off.catalogs.image = [c.norm];
      await new vm.Script(`RUN.image({ id:"n1", type:"image", fields:${JSON.stringify(fields)} }, {}, CTX)`).runInContext(off);
      const offImg = calls.filter((x) => /images\/generations/.test(x.url)).map((x) => JSON.parse(x.body));

      calls.length = 0;
      const spy = [];
      const on = makeCtx({ flagOn: true, spy });
      on.catalogs.image = [c.norm];
      const run = on.njsRunFor("image", { id: "n1", type: "image", fields: { ...fields } }, {}, { id: "n1", type: "image", fields: { ...fields } });
      if (!run) { failed++; console.log(`✗ ${c.name}: njsRunFor returned null`); continue; }
      await run();
      const onImg = calls.filter((x) => /images\/generations/.test(x.url)).map((x) => JSON.parse(x.body));

      if (!spy.includes("image")) { failed++; console.log(`✗ ${c.name}: library runner never ran`); continue; }
      if (!offImg.length || !onImg.length) { failed++; console.log(`✗ ${c.name}: no image POST`); continue; }
      if (offImg.some((b) => String(b.size) === c.size) || onImg.some((b) => String(b.size) === c.size)) {
        failed++;
        console.log(`✗ ${c.name}: leftover ${c.size} still posted (off=${offImg.map((b) => b.size)} on=${onImg.map((b) => b.size)})`);
        continue;
      }
      if (offImg.some((b) => !listed.includes(String(b.size))) || onImg.some((b) => !listed.includes(String(b.size)))) {
        failed++;
        console.log(`✗ ${c.name}: snapped size not in catalog (off=${offImg.map((b) => b.size)} on=${onImg.map((b) => b.size)})`);
        continue;
      }
      if (JSON.stringify(offImg.map((b) => b.size)) !== JSON.stringify(onImg.map((b) => b.size))) {
        failed++;
        console.log(`✗ ${c.name}: engines disagreed (off=${offImg.map((b) => b.size)} on=${onImg.map((b) => b.size)})`);
        continue;
      }
      console.log(`✓ ${c.name} → ${onImg[0].size} on both engines (leftover ${c.size} not posted)`);
    }
  } finally {
    RAW_CAT["/api/v1/image-models"] = prevRaw;
  }
}

// A length and resolution left from another video model are snapped before the library posts them (the built-in
// senders do it in videoDimParams, see check-model-knob-clamp).
{
  const pick = (...values) => ({ type: "select", options: values.map((value) => ({ value, label: value })), default: values[0] });
  const prevRaw = RAW_CAT["/api/v1/video-models"];
  try {
    // Kling 4.5 Preview lists its resolutions as a bare enum
    for (const resolutions of [pick("480p", "720p"), { type: "string", enum: ["480p", "720p"], default: "720p" }])
    for (const [type, inp] of [["tvideo", {}], ["ivideo", { image: IMG }], ["vedit", { video: "https://cdn.example.test/in.mp4" }], ["lipsync", { image: IMG, audio: "https://cdn.example.test/in.mp3" }]]) {
      const parameters = { duration: pick("5", "10"), resolution: resolutions };
      RAW_CAT["/api/v1/video-models"] = [{ id: "short-clips", capabilities: { image_to_video: true }, supported_parameters: { parameters } }];
      const n = { id: "n1", type, fields: { model: "short-clips", prompt: "walk", duration: "20", resolution: "4k" } };
      calls.length = 0;
      const ctx = makeCtx({ flagOn: true });
      ctx.catalogs.video = [{ id: "short-clips", i2v: true, params: parameters, defaults: {} }];
      await ctx.njsRunFor(type, n, inp, n)().catch(() => {});   // only the request matters here
      const post = calls.find((x) => /generate-video$/.test(x.url) && x.body);
      assert.ok(post, type + " posted a request");
      const { duration, resolution } = JSON.parse(post.body);
      assert.ok(["5", "10", undefined].includes(duration && String(duration)) && ["480p", "720p"].includes(resolution), `${type} posted leftover sizes: ${post.body}`);
    }
    console.log("✓ leftover 20 s 4k is snapped for every video step before the library posts it");
  } finally {
    RAW_CAT["/api/v1/video-models"] = prevRaw;
  }
}

// guards: keyless session never delegates; drift preflight blocks BEFORE any paid request
{
  const keyless = makeCtx({ flagOn: true, key: null });
  assert.equal(keyless.njsRunFor("llm", { id: "n1", type: "llm", fields: {} }, {}, { id: "n1" }), null);
  console.log("✓ no API key → built-in path (njsRunFor null)");

  calls.length = 0;
  const dr = makeCtx({ flagOn: true, drifted: true, spy: [] });
  let threw = null;
  await dr.njsRunFor("llm", { id: "n1", type: "llm", fields: { model: "gone", prompt: "hi" } }, {}, { id: "n1" })().catch((e) => { threw = e; });
  assert.ok(threw, "drifted model must throw");
  assert.equal(calls.length, 0, "drift preflight must block before any paid request");
  console.log("✓ drifted model id blocked by mdl() preflight before any paid request");
}

for (const [status, challenge] of [[401, false], [403, false], [403, true]]) {
  const on = makeCtx({ flagOn: true, key: "submitted-key" });
  const rejected = [];
  on.flagAuth = (response, key) => rejected.push([response.status, key]);
  on.fetch = (url, opts) => opts?.method !== "POST" ? fakeFetch(url, opts) : challenge
    ? new Response("<!doctype html><title>Vercel Security Checkpoint</title>", { status })
    : Response.json({ error: "invalid fixture key" }, { status });
  const node = { id: "auth", type: "llm", fields: { model: "x", prompt: "test" } };
  await assert.rejects(on.njsRunFor(node.type, node, {}, node), { code: challenge ? "blocked" : "auth", status });
  assert.deepEqual(rejected, challenge ? [] : [[status, "submitted-key"]]);
}
console.log("✓ editor routes delegated submission auth errors to the owning key's sign-in controls");

// vetoes: per-run shapes the library doesn't yet match must stay on the built-in path
{
  const on = makeCtx({ flagOn: true });
  const rf = (type, fields, inp, node) => on.njsRunFor(type, { id: "n1", type, fields }, inp, node || { id: "n1", type, fields });
  assert.equal(rf("image", { model: "x", prompt: "p", variations: "2" }, {}), null, "image variations>1 must not delegate (library skips the clamp on catalog miss)");
  assert.notEqual(rf("image", { model: "x", prompt: "p", variations: "1" }, {}), null, "image variations=1 still delegates");
  assert.equal(rf("tvideo", { model: "x", prompt: "p" }, { ref1: IMG }), null, "tvideo with wired refs must not delegate (editor is permissive-OFF on catalog miss, library permissive-ON)");
  assert.notEqual(rf("tvideo", { model: "x", prompt: "p" }, {}), null, "tvideo without refs still delegates");
  assert.equal(rf("vedit", { model: "x", prompt: "p" }, { video: IMG, ref1: IMG }), null, "vedit with wired refs must not delegate (same permissive-OFF reasoning as tvideo)");
  assert.notEqual(rf("vedit", { model: "x", prompt: "p" }, { video: IMG }), null, "vedit without refs delegates (library ref/dims parity landed)");
  assert.notEqual(rf("remix", { model: "x", prompt: "p" }, { audio: "blob:null/abc" }), null, "blob: media delegates (the shim materializes it to a data: URL)");
  assert.notEqual(rf("lipsync", { model: "x" }, {}), null, "lipsync delegates (library ladder + ctx.trimAudio landed)");
  assert.equal(rf("lipsync", { model: "x", modelOpts: { mode: "talking-avatar" } }, {}), null, "the talking-avatar mode must not delegate (the library sends neither its sizes nor its names)");
  assert.equal(rf("vedit", { model: "x", modelOpts: { mode: "layout-to-render" } }, {}), null, "nor the layout-to-render mode (the library would send a size and a shape)");
  // vision gate (live #563 follow-up: mistral-small-24b-instruct-2501 400'd "does not support
  // image inputs" when the pre-#566 library POSTed wired images verbatim). The library knows the
  // same chatModelCan(..., "vision"), so — unlike tvideo/vedit refs, where the editor stays
  // permissive-OFF — llm+images DELEGATES on every catalog state. Since 0.17.0 the library refuses
  // the step before paying instead of leaving the image out (proven end-to-end by
  // check-njs-delegation.mjs, not by a veto here).
  on.catalogs.chat.push({ id: "mistralai/mistral-small-24b-instruct-2501" });
  on.catalogs.chat.push({ id: "vision-yes", vision: true });
  assert.notEqual(rf("llm", { model: "mistralai/mistral-small-24b-instruct-2501", prompt: "p" }, { img1: IMG }), null, "llm with wired images on a known text-only model delegates (the library refuses it before paying)");
  assert.notEqual(rf("llm", { model: "vision-yes", prompt: "p" }, { img1: IMG }), null, "llm with wired images on a vision model still delegates");
  assert.notEqual(rf("llm", { model: "typed-in-id", prompt: "p" }, { img1: IMG }), null, "llm with wired images on an uncatalogued model still delegates (permissive on miss)");
  assert.notEqual(rf("llm", { model: "mistralai/mistral-small-24b-instruct-2501", prompt: "p" }, {}), null, "llm without wired images still delegates even on a text-only model (nothing to strip)");
  on.PENDING_VIDEO.set("n1", { sig: 1, runId: "r1" });   // a BUILT-IN engine's pending job (no njs tag)
  assert.equal(rf("ivideo", { model: "x", prompt: "p" }, { image: IMG }), null, "a built-in pending job keeps the node on the built-in engine (resume, don't re-submit)");
  on.PENDING_VIDEO.set("n1", { sig: 1, runId: "r1", njs: true });
  assert.notEqual(rf("ivideo", { model: "x", prompt: "p" }, { image: IMG }), null, "an njs-tagged pending job still delegates (this engine can resume it)");
  console.log("✓ vetoes: gallery clamp / wired video refs / foreign pending jobs fall back to built-in (blob: media and lipsync delegate)");
}

{
  const on = makeCtx({ flagOn: true });
  delete on.NanoodleEngine.runResumableMedia;
  for (const type of ["ivideo", "music", "llm"]) {
    const node = { id: "n1", type, fields: { model: "x" } };
    const run = on.njsRunFor(type, node, {}, node);
    assert.equal(typeof run === "function", type === "llm", `older cached bundle delegation for ${type}`);
  }
  console.log("✓ older cached bundle falls back for resumable media and still delegates text");
}

// A poll failure leaves the accepted job resumable unless the provider says the job itself failed.
// Drive the real njsCtx wrappers with a fake NanoClient.
{
  const on = makeCtx({ flagOn: true });
  on.assertGenerateSongLyrics = () => {};
  for(const [kind, jobs] of [["video", on.PENDING_VIDEO], ["audio", on.PENDING_AUDIO]]){
    for (const [label, err, expectKept] of [
      ["abort", Object.assign(new Error("run aborted"), { code: "aborted" }), true],
      ["DOM abort", Object.assign(new Error("Aborted"), { name: "AbortError" }), true],
      ["poll timeout", Object.assign(new Error("timed out"), { code: "timeout" }), true],
      ["poll auth failure", Object.assign(new Error("unauthorized"), { code: "auth", status: 401 }), true],
      ["poll transport failure", new TypeError("Failed to fetch"), true],
      ["genuine job failure", Object.assign(new Error("content policy"), { code: "job-failed" }), false],
    ]) {
      jobs.clear();
      const ctx = on.njsCtx({ ...ENGINE, NanoClient: class {
        video(m, p, o, i, io) { io.onRunId("job-1"); return Promise.reject(err); }
        audio(m, input, extra, io) { io.onRunId({ runId: "job-1", cost: 0.25 }); return Promise.reject(err); }
      } }, { id: "n1" });
      on.flagAuth = () => assert.fail("a pending job error cannot invalidate credentials");
      await assert.rejects(() => ctx.runNode(() => ctx[kind]("m", "p", {})), (e) => e === err);
      assert.equal(jobs.has("n1"), expectKept, `${kind} ${label}: expected pending entry=${expectKept}`);
    }
  }
  console.log("✓ editor video/audio pending jobs survive auth, transport, Stop and timeout errors");
}

for(const delegated of [false, true]){
  for(const kind of ["video", "audio"]){
    const on = makeCtx({ flagOn: delegated });
    on.assertGenerateSongLyrics = () => {};
    let credential = "first-fixture-key";
    on.getKey = () => credential;
    // The shared index can already point elsewhere while this browser still displays w1.
    on.readWorkspaces = () => ({active:"w2"});
    const client = { ...ENGINE, NanoClient: class extends ENGINE.NanoClient {
      constructor(opts){ super({...opts, pollIntervals:{[kind]:1}}); }
    } };
    const nodeId = "n1", submits = [], polls = [];
    let stopNextPoll = true, ctl;
    const media = (id) => `https://fixtures.invalid/${id}.${kind === "video" ? "mp4" : "mp3"}`;
    on.fetch = async (value, init) => {
      const url = new URL(value);
      const key = new Headers(init.headers).get("x-api-key");
      if(init.method === "POST"){
        const id = `paid-${submits.length + 1}`;
        submits.push([id, key]);
        return Response.json({runId:id});
      }
      const id = url.searchParams.get(kind === "video" ? "requestId" : "runId");
      assert.ok(id, `unexpected fixture fetch: ${url}`);
      polls.push([id, key]);
      if(stopNextPoll){ stopNextPoll = false; ctl.abort(); throw ctl.signal.reason; }
      return Response.json({status:"COMPLETED", audioUrl:media(id), output:{url:media(id)}});
    };
    const start = async () => {
      ctl = new AbortController();
      on.nodeWork.set(nodeId, {ctl});
      if(delegated){
        const ctx = on.njsCtx(client, {id:nodeId, _runCtl:ctl});
        return ctx[kind]("m", "same prompt", {});
      }
      return kind === "video"
        ? on.builtIn.genVideo("m", "same prompt", {runKey:nodeId})
        : on.builtIn.genAudio("m", "same prompt", {}, undefined, nodeId);
    };
    await assert.rejects(start, {name:"AbortError"});
    const registry = on.pendingMediaJobs()[kind];
    assert.ok(registry.has(nodeId));
    on.wsCanvasOwner = {id:"w2"};
    assert.equal(await start(), media("paid-2"));
    assert.ok(registry.has(nodeId), "completion in the second workspace must not clear the first job");
    on.wsCanvasOwner = {id:"w1"};
    credential = null;
    assert.equal(on.pendingMediaJobs()[kind].size, 0, "sign-out cannot access a paid job");
    credential = "second-fixture-key";
    assert.equal(await start(), media("paid-3"), "new credentials submit their own job on the same node");
    assert.ok(registry.has(nodeId), "a different credential's completion preserves the original job");
    credential = "first-fixture-key";
    assert.equal(await start(), media("paid-1"));
    assert.deepEqual(submits, [["paid-1", "first-fixture-key"], ["paid-2", "first-fixture-key"], ["paid-3", "second-fixture-key"]]);
    assert.deepEqual(polls, [...submits, submits[0]]);
  }
}
console.log("✓ editor built-in and delegated media resume with the owning workspace and credential");

for(const delegated of [false, true]){
  for(const kind of ["video", "audio"]){
    const on = makeCtx({flagOn:delegated});
    on.assertGenerateSongLyrics = () => {};
    let credential = "first-fixture-key";
    on.getKey = () => credential;
    const requests = [];
    const asset = "https://fixtures.invalid/paid-media";
    const content = kind === "audio" ? "/api/tts/content" : "/api/generate-video/content";
    const client = {...ENGINE, NanoClient: class extends ENGINE.NanoClient {
      constructor(opts){ super({...opts, pollIntervals:{[kind]:1}}); }
    }};
    on.fetch = async (value, init) => {
      const {pathname} = new URL(value);
      const headers = new Headers(init.headers);
      requests.push([init.method || "GET", pathname, headers.get("authorization"), headers.get("x-api-key")]);
      if(init.method === "POST"){
        credential = "second-fixture-key";
        return Response.json({runId:"paid-while-switching"});
      }
      if(pathname === content) return Response.redirect(asset);
      return Response.json({status:"COMPLETED", audioUrl:content, output:{url:content}});
    };
    const nodeId = "n1";
    const start = () => delegated
      ? on.njsCtx(client, {id:nodeId})[kind]("m", "prompt", {})
      : kind === "video"
        ? on.builtIn.genVideo("m", "prompt", {runKey:nodeId})
        : on.builtIn.genAudio("m", "prompt", {}, undefined, nodeId);
    await assert.rejects(start(), {code:"credential-changed"});
    assert.equal(requests.length, 1, "a replaced credential cannot continue polling the accepted job");
    credential = "first-fixture-key";
    assert.ok(on.pendingMediaJobs()[kind].has(nodeId), "the old account can resume its accepted job");
    assert.equal(await start(), asset);
    assert.equal(requests.length, 3, "paid run submits, polls and resolves its content");
    assert.ok(requests.every(([, , bearer]) => bearer === "Bearer first-fixture-key"));
    assert.deepEqual(requests.map(([, , , key]) => key), ["first-fixture-key", "first-fixture-key", null]);
  }
}
console.log("✓ a credential switch pauses the accepted job for the owning account to resume");

{
  const on = makeCtx({flagOn:true});
  let credential = "first-fixture-key";
  on.getKey = () => credential;
  const node = {id:"n1", type:"tvideo", fields:{model:"m", prompt:"test"}};
  on.pendingMediaJobs().video.set(node.id, {runId:"old-built-in-job"});
  assert.equal(on.njsRunFor(node.type, node, {}, node), null);
  credential = "second-fixture-key";
  const run = on.njsRunFor(node.type, node, {}, node);
  assert.equal(typeof run, "function", "another credential's pending built-in job cannot veto delegation");
  on.njsCatalogs = async () => {
    credential = "third-fixture-key";
    return {};
  };
  on.NanoodleEngine.RUNNERS.tvideo = () => assert.fail("a stale delegated context cannot start paid work");
  await assert.rejects(run, {code:"credential-changed"});
}
console.log("✓ editor delegation checks the credential before starting paid work");

// The editor may have cached an older, more permissive row. Exercise the
// real wire checks with the catalog seen by the SDK just before it runs.
{
  const spy = [], on = makeCtx({ flagOn: true, spy });
  const helpers = ["catalogEntry", "normChat", "chatRate", "chatPromptCap", "chatUnitUsd", "imgSpec", "refusedWire"];
  vm.runInContext(helpers.map(extractFn).join("\n") + "\nCATALOG.chat.norm = normChat;", on);
  on.catalogs.chat = [{ id: "x", name: "Cached", vision: true, audio_input: true }];
  on.liveNodeLabel = () => ({ name: "LLM" });
  on.byId = id => ({ id, type: id === "sound" ? "aupload" : "upload", fields: {} });
  on.optNode = () => false;
  const n = { id: "ask", type: "llm", fields: { model: "x", prompt: "Describe" } };
  const send = (port, value) => {
    const from = port === "audio" ? { node: "sound", port } : { node: "picture", port: "image" };
    return on.njsRunFor(n.type, n, { [port]: value }, n)([{ from, to: { node: n.id, port } }]);
  };
  calls.length = 0;
  on.njsCatalogs = async () => ({ chat: [{ id: "x", name: "Current", capabilities: {} }] });
  await assert.rejects(send("img1", IMG), /can’t send “image 1” to Current/);
  await assert.rejects(send("audio", "data:audio/wav;base64,QUJD"), /can’t send “audio” to Current/);
  assert.deepEqual([spy.length, calls.length], [0, 0], "identify the wire before delegation or payment");
  on.njsCatalogs = async () => ({ chat: [{ id: "x", name: "Unspecified" }] });
  await send("img1", IMG);
  assert.deepEqual(spy, ["llm"]);
  assert.deepEqual(calls.map(c => JSON.parse(c.body).messages[0].content[1].image_url.url), [IMG]);
  console.log("✓ editor uses the delegated catalog for media wires and keeps pictures when flags are absent");
}

// The library runs on the settings this page resolved: no aspect for a model that lists none, a combined size it does
// not know yet, and nothing at all when the audio is longer than the avatar takes.
{
  const on = makeCtx({flagOn:true}), seen = [];
  const size = {type:"select", default:"720p_16:9", options:[{value:"720p_16:9"}, {value:"720p_9:16"}]};
  on.catalogs.video = [{id:"fixed", params:{}}, {id:"sized", params:{size}}, {id:"avatar", params:{}, i2v:true, audioMax:30}];
  on.njsCtx = () => ({ runNode:(run) => run(), video:(model, prompt, opts) => { seen.push(opts); return "https://cdn.example/clip.mp4"; } });
  on.NanoodleEngine.RUNNERS.tvideo = (n, inp, ctx) => ctx.video(n.fields.model, "", { aspect_ratio:n.fields.aspect, extra:{ size:"stale" } });
  on.NanoodleEngine.RUNNERS.lipsync = () => { seen.push("avatar"); };
  const run = (type, fields, inp = {}) => { const n = {id:"n1", type, fields}; return on.njsRunFor(type, n, inp, n)().then(() => n); };
  const n = await run("tvideo", {model:"fixed", aspect:"9:16"});
  assert.equal(seen[0].aspect_ratio, "", "an aspect the model does not list never reaches the library");
  assert.equal(n.fields.aspect, "9:16", "the graph keeps it");
  await run("tvideo", {model:"unknown", aspect:"9:16"});
  assert.equal(seen[1].aspect_ratio, "9:16", "an unknown model still gets it");
  await run("tvideo", {model:"sized", size:"720p_9:16"});
  assert.equal(seen[2].extra.size, "720p_9:16");
  await run("tvideo", {model:"sized", aspect:"9:16"});
  assert.equal(seen[3].extra.size, "720p_9:16", "a saved portrait shape carries over to the size");
  on.cleanVoiceMediaSeconds = async () => 31;
  await assert.rejects(run("lipsync", {model:"avatar"}, {audio:"https://cdn.example/voice.mp3"}), /31|takes up to/);
  assert.equal(seen.length, 4, "a too long track sends nothing");
  on.cleanVoiceMediaSeconds = async () => null;
  await run("lipsync", {model:"avatar"}, {audio:"https://cdn.example/voice.mp3"});
  assert.equal(seen[4], "avatar", "a length the browser cannot read goes to the model");
}
console.log("✓ editor delegation leaves out an unlisted aspect, adds a combined size and stops at a too long track");

// The library alone gives up after 60 checks in a row that fail. The editor waits, like its built-in poll.
{
  const on = makeCtx({flagOn:true});
  let submits = 0, polls = 0;
  on.fetch = async (url, init) => {
    if(init.method === "POST"){ submits++; return Response.json({runId:"paid-video"}); }
    if(++polls < 70) throw new TypeError("Failed to fetch");
    return Response.json({status:"COMPLETED", output:{url:"https://fixtures.invalid/a.mp4"}});
  };
  const quick = {...ENGINE, NanoClient:class extends ENGINE.NanoClient {
    constructor(opts){ super({...opts, pollIntervals:{video:1}}); }
  }};
  assert.equal(await on.njsCtx(quick, {id:"n1"}).video("m", "p", {}), "https://fixtures.invalid/a.mp4");
  assert.deepEqual([submits, polls], [1, 70]);
}
console.log("✓ editor video polling outlasts a long outage without a second submit");

// Two live nodes make the old global fallback choose the second node's signal.
// Stop the first both between polls and during an accepted job's content read.
for(const stopAt of ["poll sleep", "content read"]){
  const on = makeCtx({flagOn:false});
  const owner = new AbortController(), other = new AbortController();
  const ready = Promise.withResolvers(), finish = Promise.withResolvers();
  const nodeId = "n1", paths = [];
  const audio = "/api/tts/content?runId=paid-audio";
  on.nodeWork.set(nodeId, {ctl:owner});
  on.nodeWork.set("n2", {ctl:other});
  on.runAbort = other;
  if(stopAt === "poll sleep") on.sleep = () => { ready.resolve(); return finish.promise; };
  on.fetch = async (value, init) => {
    const url = new URL(value);
    paths.push(url.pathname);
    assert.equal(init.signal, owner.signal, `${url.pathname} belongs to the audio node`);
    if(init.method === "POST") return Response.json({runId:"paid-audio"});
    if(url.pathname === "/api/tts/status") return Response.json({status:"COMPLETED", audioUrl:audio});
    ready.resolve();
    // Even if a response races Stop and the adapter still resolves, the record stays resumable.
    await finish.promise;
    return new Response(new Uint8Array([0x49,0x44,0x33]), {headers:{"Content-Type":"audio/mpeg"}});
  };
  const running = on.builtIn.genAudio("m", "an accepted job", {}, undefined, nodeId);
  await Promise.race([ready.promise, running]);
  owner.abort();
  finish.resolve();
  await assert.rejects(running, {name:"AbortError"});
  assert.equal(other.signal.aborted, false, "a different node is not stopped");
  const pending = on.pendingMediaJobs().audio.get(nodeId);
  assert.equal(pending.job.runId, "paid-audio");
  if(stopAt === "poll sleep") assert.deepEqual(paths, ["/api/v1/audio/speech"]);
  else assert.equal(pending.resultUrl, audio, "Stop during delivery preserves the finished URL");
}
console.log("✓ editor built-in audio Stop follows its own signal through polling and delivery");

// Browser fetch with redirect:manual is opaque. The editor shim must not POST the
// user key to nanoodle.com. A manual content read drops x-api-key. When Location
// is hidden, the page resolver throws and the finished job stays pending.
{
  const on = makeCtx({ flagOn: false });
  const seen = [];
  on.fetch = async (url, init = {}) => {
    seen.push({ url: String(url), redirect: init.redirect, headers: init.headers || {} });
    return {
      ok: false, status: 0, type: "opaqueredirect",
      headers: { get: () => null },
      text: async () => "",
      arrayBuffer: async () => new ArrayBuffer(0),
      body: { cancel: async () => {} },
    };
  };
  const contentUrl = "https://nano-gpt.com/api/generate-video/content?runId=grok1";
  const r = await on.contentFetchForEngine(contentUrl, {
    redirect: "manual",
    headers: { Authorization: "Bearer test-api-key", "x-api-key": "test-api-key" },
  });
  assert.equal(r.status, 0, "an opaque content fetch stays opaque");
  assert.equal(r.type, "opaqueredirect");
  assert.equal(seen.length, 1, "the wrapper performs one fetch");
  assert.equal(seen[0].redirect, "manual", "the content GET stays redirect:manual");
  assert.equal(seen[0].headers.Authorization, "Bearer test-api-key", "the content GET keeps Authorization");
  assert.equal(seen[0].headers["x-api-key"], undefined, "the content GET drops x-api-key");
  assert.equal(seen.some((s) => {
    try {
      const host = new URL(s.url).hostname;
      const h = s.headers || {};
      return (host === "nanoodle.com" || host.endsWith(".nanoodle.com")) && (h.Authorization || h.authorization || h["x-api-key"]);
    } catch { return false; }
  }), false, "no request carrying a user key goes to a nanoodle.com origin");
  await assert.rejects(
    () => on.resolveProviderMediaUrl(contentUrl, {
      baseUrl: "https://nano-gpt.com",
      apiKey: "test-api-key",
      authHeaders: { Authorization: "Bearer test-api-key", "x-api-key": "test-api-key" },
      fetch: on.fetch,
    }),
    (err) => /hid the provider file link/.test(err && err.message)
      && !/finished job is saved/.test(err && err.message)
      && !/new paid request/.test(err && err.message)
      && !String(err && err.message).includes("test-api-key"),
    "the shared handler does not promise the job was saved",
  );
  const contentGets = seen.filter((s) => String(s.url).includes("/api/generate-video/content"));
  assert.ok(contentGets.every((s) => s.headers["x-api-key"] == null), "content reads never send x-api-key");
  let submits = 0;
  const ctx = on.njsCtx({
    ...ENGINE,
    NanoClient: class {
      constructor() {}
      video() {
        submits++;
        return Promise.resolve("/api/generate-video/content?runId=grok1");
      }
    },
  }, { id: "n1" });
  await assert.rejects(() => ctx.video("m", "a boat", {}, undefined), /finished job is saved/);
  await assert.rejects(() => ctx.video("m", "a boat", {}, undefined), /finished job is saved/);
  assert.equal(submits, 1, "a second run does not submit the video again");
  assert.equal(on.PENDING_VIDEO.has("n1"), true, "the finished job stays pending");
  assert.equal(on.PENDING_VIDEO.get("n1").resultUrl, "/api/generate-video/content?runId=grok1");
  let imagePosts = 0;
  const img = on.njsCtx({
    ...ENGINE,
    NanoClient: class {
      constructor() {}
      image() {
        imagePosts++;
        return this.resolveContentUrl("/api/images/content?runId=img1");
      }
    },
  }, { id: "img" });
  await assert.rejects(
    () => img.image({}),
    (err) => /new paid request/.test(err && err.message) && !/finished job is saved/.test(err && err.message),
    "an opaque image says a second run is a new paid request",
  );
  await assert.rejects(() => img.image({}), /new paid request/);
  assert.equal(imagePosts, 2, "an image retry submits again");
  console.log("✓ editor refuses an opaque redirect without sending the key to nanoodle.com");
}

if (failed) { console.log(`\n${failed}/${SCENARIOS.length} editor delegation scenarios failed`); process.exit(1); }
console.log(`\n✓ njs-editor-delegation: flag-gated editor delegation matches the built-in runners (${SCENARIOS.length} scenarios + veto/pending guards)`);

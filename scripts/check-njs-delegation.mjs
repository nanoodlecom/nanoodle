#!/usr/bin/env node
// End-to-end delegation check (replace-prep Phase E): play.html's runGraph with
// the njs_engine flag ON must route NETWORK nodes through the embedded
// window.NanoodleEngine bundle and produce byte-identical NanoGPT request
// bodies to the flag-OFF (built-in runner) path.
//
// This is one level above check-js-parity.mjs: parity drives Workflow.run and
// NoodleApp.runGraph separately; this drives ONE runGraph twice and flips only
// the flag, so it exercises njsRunFor/njsCtx — the real delegation shim.
//
// Offline; skips cleanly when the njs-engine block is absent.

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { loadEngine, calls, catalog, recordingFetch } from "./play-engine.mjs";

// Seed audio ids before any fetch caches a non-empty catalog. "x" is the remix
// placeholder already in GRAPHS — once audio is non-empty it must be listed too.
catalog.audio.push(
  { id: "x", supported_parameters: {} },
  { id: "minimax/music-cover", supported_parameters: {} },
  { id: "mureka-ai/mureka-v9.5/prompt-to-song", supported_parameters: {} },
  { id: "mureka-ai/mureka-v9.5/generate-song", supported_parameters: {} },
  { id: "mureka-ai/mureka-v9.5/generate-bgm", supported_parameters: {} },
);

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const html = readFileSync(join(ROOT, "play.html"), "utf8");

const m = /<script id="njs-engine"[^>]*>\n([\s\S]*?)\n<\/script>/.exec(html);
if (!m) {
  console.log("⊘ skip njs-delegation: no njs-engine block in play.html (run scripts/gen-js-engine.mjs)");
  process.exit(0);
}

// Materialize the bundle with a plain object standing in for window.
const w = {};
new Function("window", m[1])(w);
const ENGINE = w.NanoodleEngine;
assert.ok(ENGINE && ENGINE.RUNNERS && ENGINE.NanoClient, "bundle exposes RUNNERS + NanoClient");

const IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

const node = (id, type, fields) => ({ id, type, x: 0, y: 0, fields: fields || {} });
let _l = 0;
const link = (from, fromPort, to, toPort) =>
  ({ id: "l" + (++_l), from: { node: from, port: fromPort }, to: { node: to, port: toPort } });

const LORA_A = "https://huggingface.co/x/y/resolve/main/a.safetensors";
const LORA_B = "https://huggingface.co/x/y/resolve/main/b.safetensors";
const LORA_C = "https://huggingface.co/x/y/resolve/main/c.safetensors";
const LORA_D = "https://huggingface.co/x/y/resolve/main/d.safetensors";
const LORA_STACK1 = [{ url: LORA_A, strength: "1" }];
const LORA_STACK3 = [
  { url: LORA_A, strength: "1" },
  { url: LORA_B, strength: "0.8" },
  { url: LORA_C, strength: "0.5" },
];
const LORA_STACK4 = [...LORA_STACK3, { url: LORA_D, strength: "0.2" }];
// Exact billed keys: flag-on === flag-off still passes if BOTH engines regress
// to flux `lora_url`/`lora_strength` and drop slots 2-3, so pin the keys too.
const PIN_NUMBERED3 = {
  must: {
    lora_url_1: LORA_A, lora_scale_1: 1,
    lora_url_2: LORA_B, lora_scale_2: 0.8,
    lora_url_3: LORA_C, lora_scale_3: 0.5,
  },
  forbid: ["lora_url", "lora_strength", "lora_url_4"],
};
const PIN_QWEN21_EDIT2 = {
  must: {
    lora_url_1: LORA_A, lora_scale_1: 1,
    lora_url_2: LORA_B, lora_scale_2: 0.8,
  },
  forbid: ["lora_url", "lora_strength", "lora_url_3"],
};
const PIN_H3_IMAGE = {
  must: { lora_url_1: LORA_A, lora_scale_1: 1 },
  forbid: ["lora_url", "lora_strength"],
};
const PIN_H3_VIDEO = {
  must: {
    lora_url_1: LORA_A, lora_scale_1: 1,
    lora_url_2: LORA_B, lora_scale_2: 0.8,
  },
  forbid: ["lora_url", "lora_strength", "lora_url_3"],
};
const PIN_FLUX_SINGLE = {
  must: { lora_url: LORA_A, lora_strength: 1 },
  forbid: ["lora_url_1", "lora_scale_1", "lora_url_2"],
};
const PIN_NO_LORA = { forbid: ["lora_url", "lora_url_1", "lora_strength"] };

const GRAPHS = [
  ["llm chat", {
    nodes: [node("t1", "text", { text: "Hello" }), node("m1", "llm", { model: "x", system: "You are terse." })],
    links: [link("t1", "text", "m1", "prompt")],
  }, ["llm"]],
  ["edit multi-ref", {
    nodes: [node("u1", "upload", { image: IMG }), node("u2", "upload", { image: IMG }), node("e1", "edit", { model: "x", prompt: "merge" })],
    links: [link("u1", "image", "e1", "image"), link("u2", "image", "e1", "image2")],
  }, ["edit"]],
  ["image single", {
    nodes: [node("i1", "image", { model: "x", prompt: "a fox", variations: "1" })],
    links: [],
  }, ["image"]],
  // play (unlike the editor) delegates wired video refs: built-in and library are BOTH
  // permissive-ON on a catalog miss, so bodies agree in every catalog state
  ["tvideo wired refs", {
    nodes: [node("u1", "upload", { image: IMG }), node("v1", "tvideo", { model: "x", prompt: "pan" })],
    links: [link("u1", "image", "v1", "ref1")],
  }, ["tvideo"]],
  ["vedit with wired ref", {
    nodes: [node("s1", "vupload", { video: IMG }), node("u1", "upload", { image: IMG }), node("v1", "vedit", { model: "x", prompt: "restyle" })],
    links: [link("s1", "video", "v1", "video"), link("u1", "image", "v1", "ref1")],
  }, ["vedit"]],
  // blob: media delegates too: the shim materializes page-local object URLs into data: URLs with
  // the same urlToDataUrl the built-in senders use, so bodies stay identical
  ...[
    ["MiniMax Cover wired MP3", "https://cdn.example/source.mp3", ""],
    ["MiniMax Cover preserves manual audio_url", "https://cdn.example/manual.mp3", '{"audio_url":"https://cdn.example/manual.mp3"}'],
  ].map(([name, expected, extraJson]) => [name, {
    nodes: [node("a1", "aupload", { audio: "https://cdn.example/source.mp3" }),
      node("r1", "remix", { model: "minimax/music-cover", prompt: "lo-fi cover", extraJson })],
    links: [link("a1", "audio", "r1", "audio")],
  }, ["remix"], { must: { audio_url: expected }, forbid: ["audio"] }]),
  ["remix from a blob: source (Trim output)", {
    nodes: [node("a1", "aupload", { audio: "blob:null/trimmed" }), node("r1", "remix", { model: "x", prompt: "lo-fi cover" })],
    links: [link("a1", "audio", "r1", "audio")],
  }, ["remix"]],
  ["llm hears a blob: clip (inlined to bytes on both paths)", {
    nodes: [node("a1", "aupload", { audio: "blob:null/clip" }), node("t1", "text", { text: "what is said?" }), node("m1", "llm", { model: "x", system: "" })],
    links: [link("a1", "audio", "m1", "audio"), link("t1", "text", "m1", "prompt")],
  }, ["llm"]],
  ["lipsync happy path (library ladder submits as-is first)", {
    nodes: [node("u1", "upload", { image: IMG }), node("a1", "aupload", { audio: IMG }), node("l1", "lipsync", { model: "x" })],
    links: [link("u1", "image", "l1", "image"), link("a1", "audio", "l1", "audio")],
  }, ["lipsync"]],
  ["music prompt-to-song (prompt key, not input)", {
    nodes: [node("m1", "music", { model: "mureka-ai/mureka-v9.5/prompt-to-song", prompt: "dreamy synthwave" })],
    links: [],
  }, ["music"]],
  ["music generate-song (prompt + lyrics)", {
    nodes: [node("m1", "music", { model: "mureka-ai/mureka-v9.5/generate-song", prompt: "pop ballad", lyrics: "[Verse]\nhi" })],
    links: [],
  }, ["music"]],
  ["music generate-bgm (prompt key, not input)", {
    nodes: [node("m1", "music", { model: "mureka-ai/mureka-v9.5/generate-bgm", prompt: "lofi cafe rain" })],
    links: [],
  }, ["music"]],
  // Anima / H3 LoRA: catalog advertises lora_url_1..3. The generated njs-engine
  // used to classify *-lora as flux (cap 1) and drop H3 entirely (no "lora" in
  // the id) — default-ON delegation then billed a wrong payload. Pin both
  // engines to the numbered-slot shape, and pin the keys themselves: flag-on
  // === flag-off still passes if BOTH engines regress to flux `lora_url`.
  ["anima image 3-lora (lora_url_1..3)", {
    nodes: [node("i1", "image", { model: "wavespeed-ai/anima/text-to-image-lora", prompt: "a fox", variations: "1", loras: LORA_STACK3 })],
    links: [],
  }, ["image"], PIN_NUMBERED3],
  ["MOSS sends three adapters and drops the fourth", {
    nodes: [node("i1", "image", { model: "wavespeed-ai/moss-image/text-to-image-lora", prompt: "a fox", variations: "1", loras: LORA_STACK4 })],
    links: [],
  }, ["image"], PIN_NUMBERED3],
  ["MOSS single adapter also uses numbered slots", {
    nodes: [node("i1", "image", { model: "moss-image/text-to-image-lora", prompt: "a fox", variations: "1", loras: LORA_STACK1 })],
    links: [],
  }, ["image"], PIN_H3_IMAGE],
  ["h3 image lora (ids lack 'lora')", {
    nodes: [node("i1", "image", { model: "wavespeed-ai/minimax-h3/text-to-image", prompt: "a fox", variations: "1", loras: LORA_STACK1 })],
    links: [],
  }, ["image"], PIN_H3_IMAGE],
  ["anima tvideo 3-lora (lora_url_1..3)", {
    nodes: [node("v1", "tvideo", { model: "wavespeed-ai/anima/image-to-video-lora", prompt: "pan", loras: LORA_STACK3 })],
    links: [],
  }, ["tvideo"], PIN_NUMBERED3],
  ["h3 video 2-lora", {
    nodes: [node("v1", "tvideo", { model: "minimax-h3", prompt: "pan", loras: LORA_STACK3.slice(0, 2) })],
    links: [],
  }, ["tvideo"], PIN_H3_VIDEO],
  // #578 catalog sync: Singularity / reference-to-video LoRA ids contain
  // "minimax-h3" so they stay on numbered slots. A tighter regex that only
  // matches the bare video id falls through to flux and silently drops
  // adapters 2-3 (same billed-wrong-payload class as qwen21 / Anima).
  ["h3 singularity i2v 3-lora", {
    nodes: [node("v1", "tvideo", { model: "minimax-h3-singularity/image-to-video-lora", prompt: "pan", loras: LORA_STACK3 })],
    links: [],
  }, ["tvideo"], PIN_NUMBERED3],
  ["h3 reference-to-video 2-lora", {
    nodes: [node("v1", "tvideo", { model: "minimax-h3/reference-to-video-lora", prompt: "pan", loras: LORA_STACK3.slice(0, 2) })],
    links: [],
  }, ["tvideo"], PIN_H3_VIDEO],
  ["anima image 4th lora dropped (cap 3)", {
    nodes: [node("i1", "image", { model: "wavespeed-ai/anima/text-to-image-lora", prompt: "a fox", variations: "1", loras: LORA_STACK4 })],
    links: [],
  }, ["image"], PIN_NUMBERED3],
  ["flux-lora stays single-slot (not numbered)", {
    nodes: [node("i1", "image", { model: "flux-lora", prompt: "a fox", variations: "1", loras: LORA_STACK3 })],
    links: [],
  }, ["image"], PIN_FLUX_SINGLE],
  ["plain anima/text-to-image sends no LoRA", {
    nodes: [node("i1", "image", { model: "anima/text-to-image", prompt: "a fox", variations: "1", loras: LORA_STACK1 })],
    links: [],
  }, ["image"], PIN_NO_LORA],
  ["spicy H3 image sends no LoRA", {
    nodes: [node("i1", "image", { model: "wavespeed-ai/minimax-h3/text-to-image-spicy", prompt: "a fox", variations: "1", loras: LORA_STACK1 })],
    links: [],
  }, ["image"], PIN_NO_LORA],
  // Qwen Image 2.1 LoRA (2026-09-21): catalog advertises lora_url_1..3 on both
  // *-lora ids. Same flux-fallthrough class as Anima — UI slot count (loraCap)
  // and the njs body must agree on numbered slots on every path (t2i + edit).
  ["qwen21 t2i 3-lora (lora_url_1..3)", {
    nodes: [node("i1", "image", { model: "wavespeed-ai/qwen-image-2.1/text-to-image-lora", prompt: "a fox", variations: "1", loras: LORA_STACK3 })],
    links: [],
  }, ["image"], PIN_NUMBERED3],
  ["qwen21 edit 2-lora (lora_url_1..2)", {
    nodes: [node("u1", "upload", { image: IMG }), node("e1", "edit", { model: "wavespeed-ai/qwen-image-2.1/edit-lora", prompt: "restyle", loras: LORA_STACK3.slice(0, 2) })],
    links: [link("u1", "image", "e1", "image")],
  }, ["edit"], PIN_QWEN21_EDIT2],
  ["plain qwen21 text-to-image sends no LoRA", {
    nodes: [node("i1", "image", { model: "wavespeed-ai/qwen-image-2.1/text-to-image", prompt: "a fox", variations: "1", loras: [{ url: LORA_A, strength: "1" }] })],
    links: [],
  }, ["image"], PIN_NO_LORA],
  // FLUX.3 Klein t2i (catalog lora_url_1..3, 2026-10-27). The generated engine
  // still rejects both ids (nanoodle-js imageTakesLora, #732), and delegation is
  // the default — the shim must still put the numbered slots on the paid body.
  ["flux3 klein t2i lora reaches delegated request", {
    nodes: [node("i1", "image", { model: "blackforestlabs/flux-3/klein/text-to-image", prompt: "a fox", variations: "1", loras: LORA_STACK1 })],
    links: [],
  }, ["image"], PIN_H3_IMAGE],
  ["flux3 klein base t2i lora reaches delegated request", {
    nodes: [node("i1", "image", { model: "blackforestlabs/flux-3/klein/base/text-to-image", prompt: "a fox", variations: "1", loras: LORA_STACK1 })],
    links: [],
  }, ["image"], PIN_H3_IMAGE],
  ["flux3 klein edit lora reaches delegated request", {
    nodes: [node("u1", "upload", { image: IMG }), node("e1", "edit", { model: "blackforestlabs/flux-3/klein/edit-image", prompt: "a fox", loras: LORA_STACK1 })],
    links: [link("u1", "image", "e1", "image")],
  }, ["edit"], { must: { lora_url_1: LORA_A, lora_scale_1: 1 }, forbid: ["lora_url", "lora_strength"] }],
];

// Veto shapes (mirrors check-njs-editor-delegation.mjs): the library doesn't yet match the
// built-in for these, so the shim must fall back — the spy must NOT see the type, and the
// flag-on request set must still equal flag-off (both ran the built-in runner).
const VETO_GRAPHS = [
  ["image variations>1 vetoed (gallery clamp)", {
    nodes: [node("i1", "image", { model: "x", prompt: "a fox", variations: "2" })],
    links: [],
  }, ["image"]],
];

function flaggedEngine(on, spy, extend) {
  let captured;
  const app = loadEngine((ctx) => {
    captured = ctx;
    if (extend) extend(ctx);
    ctx.URLSearchParams = URLSearchParams; // njsOn() parses location.search
    ctx.localStorage = ctx.sessionStorage = {
      getItem: (k) => (k === "ngpt_key" ? "test-api-key" : k === "njs_engine" ? (on ? "1" : "0") : null),   // flag defaults ON, so "off" is the explicit "0" opt-out
      setItem() {}, removeItem() {},
    };
  });
  if (on) {
    // hand the vm the REAL bundle, with each runner wrapped so we can prove delegation ran
    const wrapped = { ...ENGINE, RUNNERS: {} };
    for (const [k, fn] of Object.entries(ENGINE.RUNNERS)) {
      wrapped.RUNNERS[k] = (...a) => { spy.push(k); return fn(...a); };
    }
    captured.NanoodleEngine = wrapped;
  }
  return app;
}

for (const [status, scenario] of [[401, "current"], [403, "current"], [401, "replacement"], [403, "challenge"]]) {
  let key = "submitted-key";
  const app = loadEngine(ctx => {
    ctx.URLSearchParams = URLSearchParams;
    ctx.NanoodleEngine = ENGINE;
    ctx.localStorage.getItem = name => name === "ngpt_key" ? key : null;
    ctx.localStorage.removeItem = name => { if (name === "ngpt_key") key = null; };
    ctx.fetch = (url, opts) => {
      if (opts?.method !== "POST") return recordingFetch(url, opts);
      if (scenario === "replacement") key = "new-key";
      if (scenario === "challenge") return new Response("<!doctype html><title>Vercel Security Checkpoint</title>", { status });
      return Response.json({ error: "invalid fixture key" }, { status });
    };
  });
  const n = node("auth", "llm", { model: "x", prompt: "test" });
  const delegate = app.__njs.runFor(n.type, n, {}, n.id);
  await assert.rejects(() => delegate(n, {}, () => {}, n.id), { code: scenario === "challenge" ? "blocked" : "auth", status });
  assert.equal(key, scenario === "current" ? null : scenario === "replacement" ? "new-key" : "submitted-key");
}
console.log("✓ player only clears the currently used credential after its submission is rejected");

// Use the real bundled client with a mock provider. Only an explicit terminal
// status lets the same input submit another paid job.
for (const [type, kind, statusPath, idParam] of [
  ["tvideo", "video", "/api/video/status", "requestId"],
  ["music", "audio", "/api/tts/status", "runId"],
]) {
  let phase = "auth", submits = 0;
  const polls = [];
  const media = `https://cdn.example/fixture.${kind === "video" ? "mp4" : "mp3"}`;
  const app = loadEngine(ctx => {
    ctx.URLSearchParams = URLSearchParams;
    ctx.localStorage.removeItem = () => assert.fail("a paid job's status response cannot invalidate credentials");
    ctx.NanoodleEngine = { ...ENGINE, NanoClient: class extends ENGINE.NanoClient {
      constructor(opts) { super({ ...opts, pollIntervals: { [kind]: 1 } }); }
    } };
    ctx.fetch = (rawUrl, options = {}) => {
      const url = new URL(rawUrl);
      if (url.pathname === "/api/generate-video" || url.pathname === "/api/v1/audio/speech") {
        assert.equal(options.method, "POST");
        return Response.json({ runId: `job-${++submits}`, cost: 0.25, paymentSource: "balance", isApiRequest: true });
      }
      if (url.pathname !== statusPath) return recordingFetch(rawUrl, options);
      polls.push(url.searchParams.get(idParam));
      if (kind === "audio") assert.equal(url.searchParams.get("paymentSource"), "balance");
      if (phase === "auth") return Response.json({ error: "no access to job status" }, { status: 401 });
      if (phase === "outage") {
        if (polls.length < 70) throw new TypeError("Failed to fetch");
        phase = "complete";
      }
      if (phase === "missing URL") return Response.json({ status: "COMPLETED" });
      if (phase === "terminal") return Response.json({ status: "FAILED", error: "job is finished" });
      return Response.json({ status: "COMPLETED", audioUrl: media, output: { url: media } });
    };
  });
  const pending = kind === "video" ? app.__njs.PENDING_VIDEO : app.__njs.PENDING_AUDIO;
  const run = (prompt = "a trial") => {
    const n = node("job-node", type, { model: "x", prompt });
    const runFor = app.__njs.runFor(type, n, {}, n.id);
    assert.ok(runFor, `${type} takes the delegated path`);
    return runFor(n, {}, () => {}, n.id);
  };
  await assert.rejects(() => run(), err => err.code === "auth");
  phase = "missing URL";
  await assert.rejects(() => run(), /completed but no (audio|video) url/);
  phase = "complete";
  assert.equal((await run())[kind], media);
  assert.equal(submits, 1, `${type}: neither poll error charges again`);
  assert.deepEqual(polls, ["job-1", "job-1", "job-1"]);
  assert.equal(pending.size, 0, "successful delivery clears the entry");
  phase = "terminal";
  await assert.rejects(() => run(), err => err.code === "job-failed");
  assert.equal(pending.size, 0, "confirmed provider failure clears the entry");
  phase = "auth";
  await assert.rejects(() => run(), err => err.code === "auth");
  phase = "complete";
  assert.equal((await run("edited request"))[kind], media);
  assert.equal(submits, 4, `${type}: a confirmed failure or edited request can submit a fresh job`);
  assert.deepEqual(polls.slice(-3), ["job-2", "job-3", "job-4"]);
  // The library alone gives up after 60 checks in a row that fail. The page waits, like its built-in poll.
  phase = "outage";
  polls.length = 0;
  assert.equal((await run("during an outage"))[kind], media);
  assert.deepEqual([submits, polls.length], [5, 70], `${type}: a long outage neither ends nor repeats a paid job`);
  console.log(`✓ ${type} polls the accepted job on retry and renews it after a terminal failure or edit`);
}

const paid = (c) => /\/(chat\/completions|images\/generations|generate-video|audio\/speech|transcriptions)/.test(c.url);
// JSON object key order is not part of the request contract.
const canonical = (v) => Array.isArray(v) ? v.map(canonical)
  : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
const norm = (c) => JSON.stringify({ url: String(c.url).replace(/^https?:\/\/[^/]+/i, ""), body: canonical(c.body) });

function pinRequestBody(name, reqs, pin) {
  if (!pin) return true;
  if (!reqs.length) {
    failed++;
    console.log(`✗ ${name}: no paid request to inspect`);
    return false;
  }
  const body = JSON.parse(reqs[0]).body || {};
  for (const [k, v] of Object.entries(pin.must || {})) {
    if (body[k] !== v) {
      failed++;
      console.log(`✗ ${name}: ${k} expected ${JSON.stringify(v)}, got ${JSON.stringify(body[k])}`);
      return false;
    }
  }
  for (const k of pin.forbid || []) {
    if (Object.prototype.hasOwnProperty.call(body, k)) {
      failed++;
      console.log(`✗ ${name}: forbidden ${k}=${JSON.stringify(body[k])} still posted`);
      return false;
    }
  }
  return true;
}

let failed = 0;
for (const [name, data, expectTypes, pin] of GRAPHS) {
  calls.length = 0;
  const offApp = flaggedEngine(false, []);
  await offApp.runGraph(offApp.materialize(data), {}).catch(() => {});
  const offReqs = calls.filter(paid).map(norm).sort();

  calls.length = 0;
  const spy = [];
  const onApp = flaggedEngine(true, spy);
  await onApp.runGraph(onApp.materialize(data), {}).catch(() => {});
  const onReqs = calls.filter(paid).map(norm).sort();

  const missing = expectTypes.filter((t) => !spy.includes(t));
  if (missing.length) {
    failed++;
    console.log(`✗ ${name}: delegation did not engage for ${missing.join(", ")} (spy saw: ${spy.join(", ") || "nothing"})`);
    continue;
  }
  if (JSON.stringify(offReqs) !== JSON.stringify(onReqs)) {
    failed++;
    console.log(`✗ ${name}: flag-on requests differ from flag-off\n  off: ${offReqs.join("\n       ")}\n  on:  ${onReqs.join("\n       ")}`);
    continue;
  }
  if (!pinRequestBody(name, onReqs, pin)) continue;
  console.log(`✓ ${name} (${onReqs.length} req, delegated: ${[...new Set(spy)].join(", ")})`);
}

for (const [name, data, vetoTypes] of VETO_GRAPHS) {
  calls.length = 0;
  const offApp = flaggedEngine(false, []);
  await offApp.runGraph(offApp.materialize(data), {}).catch(() => {});
  const offReqs = calls.filter(paid).map(norm).sort();

  calls.length = 0;
  const spy = [];
  const onApp = flaggedEngine(true, spy);
  await onApp.runGraph(onApp.materialize(data), {}).catch(() => {});
  const onReqs = calls.filter(paid).map(norm).sort();

  const leaked = vetoTypes.filter((t) => spy.includes(t));
  if (leaked.length) {
    failed++;
    console.log(`✗ ${name}: delegation engaged for ${leaked.join(", ")} — the veto did not hold`);
    continue;
  }
  if (JSON.stringify(offReqs) !== JSON.stringify(onReqs)) {
    failed++;
    console.log(`✗ ${name}: flag-on requests differ from flag-off\n  off: ${offReqs.join("\n       ")}\n  on:  ${onReqs.join("\n       ")}`);
    continue;
  }
  console.log(`✓ ${name} (built-in path, ${onReqs.length} req identical)`);
}

// Direct veto matrix on the REAL shim (NoodleApp.__njs), including the pending-job guard the
// graph scenarios can't reach — twin of check-njs-editor-delegation.mjs's veto block.
{
  const spy = [];
  const app = flaggedEngine(true, spy);
  const { runFor, PENDING_VIDEO, PENDING_AUDIO } = app.__njs;
  const rn = (type, fields) => ({ id: "n1", type, fields: fields || {} });
  assert.equal(runFor("image", rn("image", { model: "x", prompt: "p", variations: "2" }), {}, "n1"), null, "image variations>1 must not delegate");
  assert.notEqual(runFor("image", rn("image", { model: "x", prompt: "p", variations: "1" }), {}, "n1"), null, "image variations=1 still delegates");
  assert.notEqual(runFor("tvideo", rn("tvideo", { model: "x", prompt: "p" }), { ref1: IMG }, "n1"), null, "tvideo with wired refs delegates on play (both engines permissive-ON)");
  assert.notEqual(runFor("vedit", rn("vedit", { model: "x", prompt: "p" }), { video: IMG, ref1: IMG }, "n1"), null, "vedit with wired refs delegates on play");
  assert.notEqual(runFor("remix", rn("remix", { model: "x", prompt: "p" }), { audio: "blob:null/abc" }, "n1"), null, "blob: media delegates (the shim materializes it to a data: URL)");
  assert.notEqual(runFor("lipsync", rn("lipsync", { model: "x" }), {}, "n1"), null, "lipsync delegates (library ladder + ctx.trimAudio landed)");
  assert.equal(runFor("lipsync", rn("lipsync", { model: "x", modelOpts: { mode: "talking-avatar" } }), {}, "n1"), null, "the talking-avatar mode must not delegate");
  assert.equal(runFor("vedit", rn("vedit", { model: "x", modelOpts: { mode: "layout-to-render" } }), {}, "n1"), null, "nor the layout-to-render mode");
  PENDING_VIDEO.set("n1", { sig: 1, runId: "r1" });   // a BUILT-IN engine's pending job (no njs tag)
  assert.equal(runFor("ivideo", rn("ivideo", { model: "x", prompt: "p" }), { image: IMG }, "n1"), null, "a built-in pending video job keeps the node on the built-in engine");
  PENDING_VIDEO.set("n1", { sig: 1, runId: "r1", njs: true });
  assert.notEqual(runFor("ivideo", rn("ivideo", { model: "x", prompt: "p" }), { image: IMG }, "n1"), null, "an njs-tagged pending video job still delegates");
  PENDING_VIDEO.delete("n1");
  PENDING_AUDIO.set("n1", { sig: 1, job: { runId: "r1" } });
  assert.equal(runFor("music", rn("music", { model: "x", prompt: "p" }), {}, "n1"), null, "a built-in pending audio job keeps the node on the built-in engine");
  PENDING_AUDIO.set("n1", { sig: 1, job: { runId: "r1" }, njs: true });
  assert.notEqual(runFor("music", rn("music", { model: "x", prompt: "p" }), {}, "n1"), null, "an njs-tagged pending audio job still delegates");
  PENDING_AUDIO.delete("n1");
  console.log("✓ vetoes: gallery clamp / foreign pending jobs fall back to built-in (wired video refs, blob: media and lipsync delegate)");
}

// Image aspect_ratio is a separate wire from size on Qwen Image 2.1 / Anima (v1 lists the
// array; resolutions are megapixel tiers). Both engines must POST it. A list that only
// repeats the size options must NOT be sent again as aspect_ratio.
{
  const prevImg = catalog.image.slice();
  const QWEN = {
    id: "qwen-image-2.1/text-to-image",
    supported_parameters: {
      resolutions: ["1k", "1.5k", "2k"],
      aspect_ratio: ["1:1", "16:9", "9:16"],
      max_output_images: 1,
    },
  };
  const QWEN_EDIT = {
    id: "qwen-image-2.1/edit",
    supported_parameters: {
      resolutions: ["1k", "2k"],
      aspect_ratio: ["auto", "1:1", "16:9"],
      max_input_images: 10,
      max_output_images: 1,
    },
  };
  const REDUNDANT = {
    id: "bria/fibo-edit-1.5/edit",
    supported_parameters: {
      resolutions: ["auto", "1:1", "16:9"],
      aspect_ratio: ["", "auto", "1:1", "16:9"],
      max_input_images: 4,
      max_output_images: 1,
    },
  };
  const cases = [
    ["qwen21 t2i aspect 16:9", {
      nodes: [node("i1", "image", { model: QWEN.id, prompt: "a fox", variations: "1", size: "1k", aspect: "16:9" })],
      links: [],
    }, [QWEN], "image", "16:9"],
    ["qwen21 t2i aspect defaults to 1:1", {
      nodes: [node("i1", "image", { model: QWEN.id, prompt: "a fox", variations: "1", size: "1k" })],
      links: [],
    }, [QWEN], "image", "1:1"],
    ["qwen21 edit aspect defaults to auto", {
      nodes: [node("u1", "upload", { image: IMG }), node("e1", "edit", { model: QWEN_EDIT.id, prompt: "restyle", size: "1k" })],
      links: [link("u1", "image", "e1", "image")],
    }, [QWEN_EDIT], "edit", "auto"],
    ["ratio-sized edit does not also send aspect_ratio", {
      nodes: [node("u1", "upload", { image: IMG }), node("e1", "edit", { model: REDUNDANT.id, prompt: "restyle", size: "16:9", aspect: "16:9" })],
      links: [link("u1", "image", "e1", "image")],
    }, [REDUNDANT], "edit", undefined],
  ];
  try {
    for (const [name, data, raw, expectType, want] of cases) {
      catalog.image = raw;
      calls.length = 0;
      const offApp = flaggedEngine(false, []);
      await offApp.runGraph(offApp.materialize(data), {}).catch((e) => { failed++; console.log(`✗ ${name}: flag-off threw ${e && e.message}`); });
      const bodyOf = (c) => (c.body && typeof c.body === "object") ? c.body : (() => { try { return JSON.parse(c.body); } catch { return {}; } })();
      const offPaid = calls.filter(paid).map(bodyOf);

      calls.length = 0;
      const spy = [];
      const onApp = flaggedEngine(true, spy);
      await onApp.runGraph(onApp.materialize(data), {}).catch((e) => { failed++; console.log(`✗ ${name}: flag-on threw ${e && e.message}`); });
      const onPaid = calls.filter(paid).map(bodyOf);

      if (!spy.includes(expectType)) {
        failed++;
        console.log(`✗ ${name}: delegation did not engage (spy: ${spy.join(", ") || "nothing"})`);
        continue;
      }
      const aspectOf = (rows) => rows.map((b) => b.aspect_ratio);
      if (JSON.stringify(offPaid.map(canonical)) !== JSON.stringify(onPaid.map(canonical))) {
        failed++;
        console.log(`✗ ${name}: flag-on body differs\n  off: ${JSON.stringify(aspectOf(offPaid))}\n  on:  ${JSON.stringify(aspectOf(onPaid))}`);
        continue;
      }
      const got = onPaid[0] && onPaid[0].aspect_ratio;
      if (want === undefined) {
        if (onPaid.some((b) => b.aspect_ratio != null)) {
          failed++;
          console.log(`✗ ${name}: aspect_ratio was posted (${JSON.stringify(got)})`);
          continue;
        }
      } else if (got !== want) {
        failed++;
        console.log(`✗ ${name}: aspect_ratio expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
        continue;
      }
      console.log(`✓ ${name} → ${want === undefined ? "omitted" : want} on both engines`);
    }
  } finally {
    catalog.image = prevImg;
  }
}

// leftover size on the DEFAULT (njs) paid path — #414 snapped built-in image.run; library posts raw.
{
  const prevImg = catalog.image.slice();
  const leftoverGraphs = [
    ["leftover 2k → qwen-image-3", {
      nodes: [node("i1", "image", { model: "qwen-image-3", prompt: "a fox", variations: "1", size: "2k" })],
      links: [],
    }, {
      id: "qwen-image-3",
      supported_parameters: { resolutions: ["auto", "1024x1024", "512x512", "768x1024"] },
    }, "2k"],
    ["leftover 1024x1024 → FIBO 1.5", {
      nodes: [node("i1", "image", { model: "bria/fibo-generate-1.5/text-to-image", prompt: "a still", variations: "1", size: "1024x1024" })],
      links: [],
    }, {
      id: "bria/fibo-generate-1.5/text-to-image",
      supported_parameters: { resolutions: ["1mp", "4mp"] },
    }, "1024x1024"],
  ];
  try {
    for (const [name, data, raw, leftover] of leftoverGraphs) {
      catalog.image = [raw];
      const listed = raw.supported_parameters.resolutions;

      calls.length = 0;
      const offApp = flaggedEngine(false, []);
      await offApp.runGraph(offApp.materialize(data), {}).catch(() => {});
      const bodyOf = (c) => (c.body && typeof c.body === "object") ? c.body : (() => { try { return JSON.parse(c.body); } catch { return {}; } })();
      const offPaid = calls.filter(paid);
      const offSizes = offPaid.map((c) => bodyOf(c).size);

      calls.length = 0;
      const spy = [];
      const onApp = flaggedEngine(true, spy);
      await onApp.runGraph(onApp.materialize(data), {}).catch(() => {});
      const onPaid = calls.filter(paid);
      const onSizes = onPaid.map((c) => bodyOf(c).size);

      if (!spy.includes("image")) {
        failed++;
        console.log(`✗ ${name}: delegation did not engage (spy: ${spy.join(", ") || "nothing"})`);
        continue;
      }
      if (!offSizes.length || !onSizes.length) {
        failed++;
        console.log(`✗ ${name}: no image POST (off=${offSizes} on=${onSizes})`);
        continue;
      }
      if (offSizes.includes(leftover) || onSizes.includes(leftover)) {
        failed++;
        console.log(`✗ ${name}: leftover ${leftover} still posted (off=${offSizes} on=${onSizes})`);
        continue;
      }
      if (offSizes.some((s) => !listed.includes(String(s))) || onSizes.some((s) => !listed.includes(String(s)))) {
        failed++;
        console.log(`✗ ${name}: snapped size not in catalog (off=${offSizes} on=${onSizes})`);
        continue;
      }
      if (JSON.stringify(offPaid.map(norm).sort()) !== JSON.stringify(onPaid.map(norm).sort())) {
        failed++;
        console.log(`✗ ${name}: flag-on requests differ from flag-off`);
        continue;
      }
      console.log(`✓ ${name} → ${onSizes[0]} on both engines (leftover ${leftover} not posted)`);
    }
  } finally {
    catalog.image = prevImg;
  }
}

// A preset-only live/cache catalog must not turn the current custom GIF frames
// back into 1k. Record complete built-in/delegated request bodies, without a network.
{
  const previous = catalog.image;
  try {
    for (const model of ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']) {
      catalog.image = [{ id: model, supported_parameters: { resolutions: ['1k', '2k', '4k'] } }];
      const data = { nodes: [node('gif', 'image', { model, prompt: 'one loop', size: '960x960', variations: '1',
        modelOpts: { output_format: 'gif', frame_count: 7, frame_duration_ms: 100, background: 'opaque' } })], links: [] };
      const requests = [];
      for (const flag of [false, true]) {
        calls.length = 0;
        const spy = [], app = flaggedEngine(flag, spy);
        await app.runGraph(app.materialize(data), {});
        const body = calls.filter(paid).map(norm).sort();
        assert.equal(body.length, 1, model + ': one image request');
        assert.ok(pinRequestBody(model + ' GIF', body, { must: { model, size: '960x960', n: 1,
          output_format: 'gif', frame_count: 7, frame_duration_ms: 100, background: 'opaque' } }));
        if (flag) assert.ok(spy.includes('image'), 'default library runner engaged');
        requests.push(body);
      }
      assert.deepEqual(requests[0], requests[1], model + ': complete GIF bodies match');
      console.log('✓ ' + model + ' GIF: built-in/delegated bodies preserve custom size and animation settings');
    }
  } finally { catalog.image = previous; }
}

// vision gate on the DEFAULT (njs) paid path: a wired image must never be posted to a KNOWN
// text-only model — live 400 "does not support image inputs" on
// mistralai/mistral-small-24b-instruct-2501 (Choice-wired model). The built-in runner leaves the
// image out and sends the text. The library (0.17.0+) refuses instead, so nobody pays for an answer
// about a picture the model never saw: no request, and an error that says how to go on.
{
  const prevChat = catalog.chat.slice();
  const MISTRAL = "mistralai/mistral-small-24b-instruct-2501";
  const data = {
    nodes: [node("u1", "upload", { image: IMG }), node("t1", "text", { text: "Describe" }), node("m1", "llm", { model: MISTRAL, prompt: "hi" })],
    links: [link("u1", "image", "m1", "img1"), link("t1", "text", "m1", "prompt")],
  };
  const imgParts = (c) => (c.body.messages || [])
    .flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((p) => p.type === "image_url");
  try {
    catalog.chat = [{ id: MISTRAL, capabilities: {} }];   // present, no vision flag = known text-only (the live shape)
    const problems = [];
    for (const flag of [false, true]) {
      calls.length = 0;
      const spy = [], errors = [];
      const app = flaggedEngine(flag, spy);
      await app.runGraph(app.materialize(data), { onStatus: (id, kind, msg) => { if (kind === "error") errors.push([id, msg]); } }).catch(() => {});
      const chat = calls.filter(paid);
      if (chat.some((c) => imgParts(c).length)) problems.push("an image_url part was posted to a text-only model");
      if (!flag) {
        if (chat.length !== 1) problems.push("the built-in runner did not send the text (" + chat.length + " POSTs)");
      } else {
        if (!spy.includes("llm")) problems.push("the library runner never ran");
        if (chat.length) problems.push("the library paid for an answer without the image");
        if (errors.length !== 1 || errors[0][0] !== "m1" || errors[0][1] !== MISTRAL + " cannot see images — pick a model that can, or remove the image wire")
          problems.push("the refusal is not shown on the step: " + JSON.stringify(errors));
      }
    }
    if (problems.length) { failed++; console.log("✗ llm wired image on text-only: " + problems.join("; ")); }
    else console.log("✓ llm wired image on text-only → built-in sends the text alone, the library refuses before paying and says why");
  } finally {
    catalog.chat = prevChat;
  }
}

// A portrait left over from another avatar model: the editor and the built-in step run without it, so an exported app
// must too. The library would refuse the step. Video edit stops before it pays: check-stop-before-paying.mjs.
{
  const previous = catalog.video;
  const row = (id, input_modalities, image_to_video) => ({ id, architecture: { modality: input_modalities.join("+") + "->video", input_modalities }, capabilities: { image_to_video } });
  const picture = node("u1", "upload", { image: IMG });
  const avatar = (model) => ({
    nodes: [picture, node("a1", "aupload", { audio: IMG }), node("s1", "lipsync", { model })],
    links: [link("u1", "image", "s1", "image"), link("a1", "audio", "s1", "audio")],
  });
  const restyle = (model) => ({
    nodes: [picture, node("v1", "vupload", { video: IMG }), node("s1", "vedit", { model, prompt: "restyle" })],
    links: [link("u1", "image", "s1", "image"), link("v1", "video", "s1", "video")],
  });
  try {
    catalog.video = [row("preset", ["audio"], false), row("portrait", ["image", "audio"], true), row("replace", ["image", "video"], false)];
    for (const [data, sends] of [[avatar("preset"), false], [avatar("portrait"), true], [restyle("replace"), true]]) {
      const { type, fields: { model } } = data.nodes[2], bodies = [];
      for (const flag of [false, true]) {
        calls.length = 0;
        const spy = [], app = flaggedEngine(flag, spy);
        await app.runGraph(app.materialize(structuredClone(data)), {}).catch(() => {});
        bodies.push(calls.filter(paid).map(norm));
        if (flag) assert.ok(spy.includes(type), type + " " + model + ": delegated");
      }
      assert.equal(bodies[0].length, 1, type + " " + model + ": one paid request");
      assert.equal(bodies[0][0].includes("imageDataUrl"), sends, type + " " + model + ": image sent");
      assert.deepEqual(bodies[1], bodies[0], type + " " + model + ": built-in and delegated requests match");
    }
    console.log("✓ a leftover portrait is left out on both engines, and a wanted picture is sent");
  } finally { catalog.video = previous; }
}

// Choice→model on the DEFAULT (njs) paid path: runGraph must merge the Choice
// output into rn.fields.model before either runner sees the node. Flag-on ===
// flag-off is not enough — both can regress to leftover fields.model and still
// agree. #574 removed the teaching card that used to click this path.
{
  const LEFTOVER = "anthropic/claude-fable-5.1";
  const PICKED = "z-ai/glm-5.3-flash";
  const data = {
    nodes: [
      node("c1", "choice", { options: LEFTOVER + "\n" + PICKED, selected: PICKED }),
      node("m1", "llm", { model: LEFTOVER, prompt: "hi" }),
    ],
    links: [link("c1", "text", "m1", "model")],
  };
  const models = {};
  let ran = true;
  for (const flag of [false, true]) {
    calls.length = 0;
    const spy = [];
    const app = flaggedEngine(flag, spy);
    await app.runGraph(app.materialize(data), {}).catch(() => {});
    const chat = calls.filter((c) => /\/chat\/completions/.test(c.url));
    if (!chat.length) {
      failed++;
      console.log(`✗ Choice→model send (flag ${flag ? "on" : "off"}): no chat POST`);
      ran = false;
      break;
    }
    models[flag ? "on" : "off"] = chat.map((c) => c.body && c.body.model);
    if (flag && !spy.includes("llm")) {
      failed++;
      console.log("✗ Choice→model send: library runner never ran (merge must happen before njsRunFor)");
      ran = false;
    }
  }
  if (ran) {
    const sent = [...(models.off || []), ...(models.on || [])];
    if (sent.some((m) => m !== PICKED)) {
      failed++;
      console.log(`✗ Choice→model send: leftover ${LEFTOVER} billed instead of ${PICKED} (off=${models.off} on=${models.on})`);
    } else if (JSON.stringify(models.off) !== JSON.stringify(models.on)) {
      failed++;
      console.log(`✗ Choice→model send: flag-on model differs from flag-off (off=${models.off} on=${models.on})`);
    } else {
      console.log("✓ Choice→model send → billed model is Choice.selected on both engines (leftover picker id not posted)");
    }
  }
}

const total = GRAPHS.length + VETO_GRAPHS.length;

// Classifier lockstep: index.html + play RUNTIME (not the generated njs-engine
// block) must agree on Anima/H3/qwen21 family, cap, image gate, and body shape.
// Twin-drift only hashes source lines — deleting a family from BOTH files still
// updates the baseline. These pins name the billed contract.
{
  function extractFn(src, name, deps = []) {
    const grab = (n) => {
      const decl = new RegExp("function\\s+" + n + "\\s*\\(");
      const m = decl.exec(src);
      if (!m) throw new Error(n + "() not found");
      const open = src.indexOf("{", m.index);
      let depth = 0;
      for (let i = open; i < src.length; i++) {
        if (src[i] === "{") depth++;
        else if (src[i] === "}" && --depth === 0) return src.slice(m.index, i + 1);
      }
      throw new Error(n + "(): unbalanced braces");
    };
    return new Function([...deps, name].map(grab).join("\n") + "\nreturn " + name + ";")();
  }
  const playSrc = html.replace(/<!-- NJS-ENGINE:BEGIN[\s\S]*?NJS-ENGINE:END -->/, "");
  const indexSrc = readFileSync(join(ROOT, "index.html"), "utf8");
  const load = (src) => ({
    loraFamily: extractFn(src, "loraFamily"),
    loraCap: extractFn(src, "loraCap", ["loraFamily"]),
    imageTakesLora: extractFn(src, "imageTakesLora"),
    loraBodyFor: extractFn(src, "loraBodyFor", ["loraFamily"]),
  });
  const surfaces = [
    ["play RUNTIME", load(playSrc)],
    ["index.html", load(indexSrc)],
  ];
  const items3 = [
    { url: LORA_A, scale: 1 },
    { url: LORA_B, scale: 0.8 },
    { url: LORA_C, scale: 0.5 },
  ];
  const wantBody3 = {
    lora_url_1: LORA_A, lora_scale_1: 1,
    lora_url_2: LORA_B, lora_scale_2: 0.8,
    lora_url_3: LORA_C, lora_scale_3: 0.5,
  };
  let clfFail = 0;
  for (const [label, fns] of surfaces) {
    const checks = [
      [fns.loraFamily("wavespeed-ai/anima/text-to-image-lora") === "anima", "anima *-lora is anima, not flux"],
      [fns.loraFamily("anima/text-to-image") == null, "plain anima/text-to-image is not a LoRA family"],
      [fns.loraFamily("wavespeed-ai/minimax-h3/text-to-image") === "h3", "H3 image id (no 'lora' token) is h3"],
      [fns.loraFamily("minimax-h3") === "h3", "minimax-h3 video id is h3"],
      [fns.loraFamily("minimax-h3-singularity/image-to-video-lora") === "h3", "H3 Singularity i2v-lora is h3, not flux"],
      [fns.loraFamily("minimax-h3/reference-to-video-lora") === "h3", "H3 reference-to-video-lora is h3, not flux"],
      [fns.loraFamily("wavespeed-ai/minimax-h3/text-to-image-spicy") == null, "spicy H3 is excluded"],
      [fns.loraFamily("wavespeed-ai/qwen-image-2.1/text-to-image-lora") === "qwen21", "qwen21 t2i-lora is qwen21, not flux"],
      [fns.loraFamily("wavespeed-ai/qwen-image-2.1/edit-lora") === "qwen21", "qwen21 edit-lora is qwen21, not flux"],
      [fns.loraFamily("qwen-image-2.1/text-to-image-lora") === "qwen21", "v1-form qwen21 t2i-lora is qwen21"],
      [fns.loraFamily("wavespeed-ai/qwen-image-2.1/text-to-image") == null, "plain qwen21 t2i is not a LoRA family"],
      [fns.loraFamily("wavespeed-ai/qwen-image-2.1/edit") == null, "plain qwen21 edit is not a LoRA family"],
      [fns.loraFamily("flux-lora") === "flux", "flux-lora stays flux"],
      [fns.loraCap("wavespeed-ai/anima/text-to-image-lora") === 3, "anima cap is 3"],
      [fns.loraCap("wavespeed-ai/minimax-h3/text-to-image") === 3, "h3 cap is 3"],
      [fns.loraCap("minimax-h3-singularity/image-to-video-lora") === 3, "H3 Singularity cap is 3"],
      [JSON.stringify(fns.loraBodyFor("minimax-h3-singularity/image-to-video-lora", items3)) === JSON.stringify(wantBody3), "H3 Singularity body is lora_url_1..3"],
      [JSON.stringify(fns.loraBodyFor("minimax-h3/reference-to-video-lora", items3)) === JSON.stringify(wantBody3), "H3 reference-to-video body is lora_url_1..3"],
      [fns.loraCap("wavespeed-ai/qwen-image-2.1/edit-lora") === 3, "qwen21 cap is 3"],
      [fns.loraFamily("moss-image") == null, "plain MOSS has no adapters"],
      [fns.loraFamily("wavespeed-ai/moss-image/text-to-image-lora") === "moss", "MOSS has its own family"],
      [fns.loraCap("moss-image/text-to-image-lora") === 3, "MOSS cap is 3"],
      [JSON.stringify(fns.loraBodyFor("moss-image/text-to-image-lora", items3)) === JSON.stringify(wantBody3), "MOSS uses lora_url_1..3"],
      [fns.loraCap("flux-lora") === 1, "flux-lora cap is 1"],
      [fns.imageTakesLora("wavespeed-ai/anima/text-to-image-lora") === true, "anima *-lora shows the LoRA box"],
      [fns.imageTakesLora("anima/text-to-image") === false, "plain anima hides the LoRA box"],
      [fns.imageTakesLora("wavespeed-ai/minimax-h3/text-to-image") === true, "H3 image shows the LoRA box"],
      [fns.imageTakesLora("wavespeed-ai/qwen-image-2.1/edit-lora") === true, "qwen21 edit-lora shows the LoRA box"],
      [fns.imageTakesLora("wavespeed-ai/qwen-image-2.1/text-to-image") === false, "plain qwen21 t2i hides the LoRA box"],
      [JSON.stringify(fns.loraBodyFor("wavespeed-ai/anima/text-to-image-lora", items3)) === JSON.stringify(wantBody3), "anima body is lora_url_1..3"],
      [JSON.stringify(fns.loraBodyFor("wavespeed-ai/minimax-h3/text-to-image", items3)) === JSON.stringify(wantBody3), "h3 body is lora_url_1..3"],
      [JSON.stringify(fns.loraBodyFor("wavespeed-ai/qwen-image-2.1/text-to-image-lora", items3)) === JSON.stringify(wantBody3), "qwen21 t2i body is lora_url_1..3"],
      [JSON.stringify(fns.loraBodyFor("wavespeed-ai/qwen-image-2.1/edit-lora", items3)) === JSON.stringify(wantBody3), "qwen21 edit body is lora_url_1..3"],
      [JSON.stringify(fns.loraBodyFor("flux-lora", items3.slice(0, 1))) === JSON.stringify({ lora_url: LORA_A, lora_strength: 1 }), "flux-lora body is lora_url/lora_strength"],
    ];
    for (const [ok, msg] of checks) {
      if (!ok) {
        clfFail++;
        console.log(`✗ ${label}: ${msg}`);
      }
    }
  }
  failed += clfFail;
  if (!clfFail) console.log("✓ Anima/H3/qwen21 classifier + body shape lockstep (index.html ↔ play RUNTIME)");
}

// Settings a catalogued model does not list must not go out, on either engine: an aspect saved for another model, a
// language the card filled in by itself, and an avatar run whose audio is longer than the model takes.
{
  const prev = { video: catalog.video.slice(), audio: catalog.audio.slice() };
  const opts = (...values) => ({ type: "select", options: values.map((value) => ({ value })) });
  const size = { ...opts("360p_16:9", "360p_9:16", "1080p_16:9", "1080p_9:16"), default: "1080p_16:9" };
  catalog.video.push(
    { id: "fixed-shape", supported_parameters: { parameters: { style: opts("anime") } } },
    { id: "enum-shape", supported_parameters: { parameters: { aspect_ratio: { type: "string", enum: ["16:9", "9:16"] } } } },
    { id: "sized", supported_parameters: { parameters: { size, duration: { type: "select", options: [{ value: "5" }, { value: "8", showWhen: { size: ["360p_16:9", "360p_9:16"] } }] } } } },
    { id: "pixels", supported_parameters: { parameters: { size: { ...opts("1280*720", "720*1280"), default: "1280*720" } } } },
    { id: "short-avatar", capabilities: { image_to_video: true, audio_input: true }, description: "Requires an image and an audio file. Supports up to 30 seconds; audio duration determines cost.", supported_parameters: { parameters: {} } });
  catalog.audio.push({ id: "voice", supported_parameters: { language: { values: ["ar", "de"], autodetect_when_omitted: true } } });
  const video = (fields) => ({ nodes: [node("v1", "tvideo", { prompt: "pan", ...fields })], links: [] });
  const avatar = { nodes: [node("u1", "upload", { image: IMG }), node("a1", "aupload", { audio: "https://cdn.example/voice.mp3" }), node("l1", "lipsync", { model: "short-avatar" })],
    links: [link("u1", "image", "l1", "image"), link("a1", "audio", "l1", "audio")] };
  const clip = (seconds) => (ctx) => {
    const wait = ctx.setTimeout;
    ctx.setTimeout = (fn, ms) => (/fin\(null\)/.test(fn) ? 0 : wait(fn, ms));   // the length arrives before the reader gives up
    ctx.__createElement = (tag) => tag === "audio" && { duration: seconds, removeAttribute() {}, load() {}, set src(url) { this.onloadedmetadata(); } };
  };
  // [name, graph, node type, body keys to see (null = must be absent) or null = nothing may be sent, page]
  const cases = [
    ["aspect saved on a model that lists none", video({ model: "fixed-shape", aspect: "9:16", duration: "5" }), "tvideo", { aspect_ratio: null, duration: "5" }],
    ["aspect while the catalog is out of reach", video({ model: "fixed-shape", aspect: "9:16", duration: "5" }), "tvideo", { aspect_ratio: "9:16" }, "offline"],
    ["aspect listed without options", video({ model: "enum-shape", aspect: "9:16", duration: "5" }), "tvideo", { aspect_ratio: "9:16" }],
    ["combined size, untouched", video({ model: "sized", duration: "8" }), "tvideo", { size: "1080p_16:9", aspect_ratio: null, duration: "5" }],
    ["combined size, saved as portrait", video({ model: "sized", aspect: "9:16", duration: "8" }), "tvideo", { size: "1080p_9:16", aspect_ratio: null, duration: "5" }],
    ["combined size, saved in a shape it lacks", video({ model: "sized", aspect: "21:9" }), "tvideo", { size: "1080p_16:9", aspect_ratio: null }],
    ["combined size in pixels, saved as portrait", video({ model: "pixels", aspect: "9:16" }), "tvideo", { size: "720*1280", aspect_ratio: null }],
    ["combined size left from another model", video({ model: "pixels", aspect: "16:9", size: "360p_9:16" }), "tvideo", { size: "720*1280" }],
    ["combined size, picked", video({ model: "sized", size: "360p_9:16", duration: "8" }), "tvideo", { size: "360p_9:16", duration: "8" }],
    ["first language filled in by the card", { nodes: [node("s1", "tts", { model: "voice", prompt: "hi", language: "ar" })], links: [] }, "tts", { language: null }],
    ["31 s of audio for a 30 s avatar", avatar, "lipsync", null, clip(31)],
    ["30 s of audio for a 30 s avatar", avatar, "lipsync", { model: "short-avatar" }, clip(30.05)],
    ["audio of unknown length", avatar, "lipsync", { model: "short-avatar" }],
  ];
  const body = (c) => typeof c.body === "string" ? JSON.parse(c.body) : c.body;
  try {
    for (const [name, graph, type, want, page] of cases) for (const on of [false, true]) {
      calls.length = 0;
      const rows = catalog.video;
      if (page === "offline") catalog.video = [];
      const spy = [], app = flaggedEngine(on, spy, typeof page === "function" && page), said = [];
      await app.runGraph(app.materialize(structuredClone(graph)), { onStatus: (id, state, message) => said.push(message) }).catch((e) => said.push(e.message));
      catalog.video = rows;
      const sent = calls.filter(paid).map(body)[0], where = `${name} (${on ? "library" : "built-in"})`;
      const wrong = want ? (!sent ? ["nothing sent: " + said.at(-1)] : Object.keys(want).filter((k) => (sent[k] ?? null) !== want[k]).map((k) => `${k} ${JSON.stringify(sent[k])}`))
        : sent ? ["a paid request was sent"] : said.some((m) => /takes up to 30 s/.test(m)) ? [] : ["no reason given: " + said.at(-1)];
      if (on && want && !spy.includes(type)) wrong.push("delegation did not engage");
      if (wrong.length) { failed++; console.log(`✗ ${where}: ${wrong.join(", ")}`); } else console.log("✓ " + where);
    }
  } finally {
    Object.assign(catalog, prev);
  }
}

if (failed) {
  console.log(`\n${failed}/${total} delegation scenarios failed`);
  process.exit(1);
}
console.log(`\n✓ njs-delegation: flag-gated runGraph delegation matches the built-in path (${GRAPHS.length} scenarios + ${VETO_GRAPHS.length} veto scenarios)`);

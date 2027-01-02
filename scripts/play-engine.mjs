// Shared test harness: load play.html's run engine in a node:vm sandbox so a
// checker can drive the REAL runGraph()/materialize()/NODE_TYPES with no browser
// and no network. This module has NO top-level side effects — importing it only
// defines functions — so several check-*.mjs can reuse it without re-running each
// other's assertions.
//
// Technique (same as check-export.mjs):
//   1. Pull play.html's builder <script> out as text.
//   2. Run it in a node:vm context with inert DOM stubs; injectEngineForBuilder()
//      appends a <script> whose text is RUNTIME_JS, which we execute in-context so
//      window.NoodleApp { runGraph, materialize, NODE_TYPES, … } actually exists.
//   3. Throw a sentinel at the "// SHARE: pack" anchor to halt before the editor's
//      DOM wiring, then hand the engine back.

import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

// Steps that the version in the terminal command does not have yet. The player hides the command for them
// (agentHidesNode in play.html). Empty both when the command gets a version that has them.
export const newSteps = ["trainnet"];

// Use the player's embedded CLI engine. It marks unsupported steps during
// materialization, so checking raw editor nodes would miss a hidden command.
export function terminalNodeCheck(player){
  if (!/agent\.hidden = .*cli\.nodes\.some\(agentHidesNode\)/.test(player))
    throw new Error("The terminal visibility check no longer consults agentHidesNode");
  const engine = player.match(/<script id="njs-engine"[^>]*>([\s\S]*?)<\/script>/);
  const check = player.match(/function agentHidesNode\(n\)[\s\S]+?\n\}/);
  if (!engine || !check) throw new Error("Missing the player engine or its terminal visibility check");
  const window = {};
  vm.runInNewContext(engine[1], { window, TextEncoder, TextDecoder, URL, btoa, atob });
  const hides = vm.runInNewContext("(" + check[0] + ")", { window });
  return (...steps) => {
    const nodes = steps.map((step, i) => ({ id:"n" + i, fields:{}, ...step }));
    return window.NanoodleEngine.materialize({ v:1, nodes, links:[] }).nodes.some(hides);
  };
}

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// ---- extract the builder module that injects the engine -------------------
function extractScript(html) {
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    if (!/\bsrc=/i.test(m[1]) && /\bfunction bundle\s*\(/.test(m[2])) return m[2];
  }
  throw new Error("could not find the inline <script> defining bundle() in play.html");
}

// ---- make it runnable under node:vm, exposing the engine ------------------
function prepare(code) {
  const anchor = "// SHARE: pack";
  const at = code.indexOf(anchor);
  if (at === -1)
    throw new Error("anchor '// SHARE: pack' not found in play.html — update scripts/play-engine.mjs");
  // By the anchor, injectEngineForBuilder() has run RUNTIME_JS → window.NoodleApp exists.
  const hook =
    ";globalThis.__runTest = { app: window.NoodleApp };" +
    "throw new Error('__RUN_TEST_HOOK_READY__');\n";
  return code.slice(0, at) + hook + code.slice(at);
}

// A self-returning, primitive-coercible, non-thenable proxy that absorbs DOM
// access the top-of-module code makes before our hook fires.
function inert() {
  const fn = () => p;
  const p = new Proxy(fn, {
    get(_t, prop) {
      if (prop === Symbol.toPrimitive) return () => "";
      if (prop === Symbol.iterator) return function* () {};
      if (prop === "then") return undefined;
      return p;
    },
    set: () => true, has: () => true, construct: () => p, apply: () => p,
  });
  return p;
}

// The builder defines window.NoodleApp by appending a <script> whose text is
// RUNTIME_JS (injectEngineForBuilder). Run that script's text in the sandbox so
// the engine — and runGraph/NODE_TYPES — actually exist for us to drive.
function scriptAwareDocument(ctx, prepareRuntime) {
  const base = inert();
  const run = (el) => {
    const text = el && el.__text;
    if (text) new vm.Script(prepareRuntime ? prepareRuntime(text) : text, { filename: "play.html#runtime" }).runInContext(ctx);
  };
  const head = { appendChild: (el) => (run(el), el), append: (el) => (run(el), el) };
  return new Proxy(base, {
    get(_t, prop) {
      if (prop === "createElement")
        return (tag) => {
          const t = String(tag).toLowerCase();
          if (t === "script")
            return { set textContent(v) { this.__text = v; }, setAttribute() {}, style: {} };
          // a checker can supply real elements (e.g. a pixel-backed canvas shim
          // for maskToSource) via loadEngine(extend) setting ctx.__createElement
          const custom = ctx.__createElement && ctx.__createElement(t);
          return custom || inert();
        };
      if (prop === "head" || prop === "body") return head;
      return base[prop];
    },
  });
}

// ---- recording fetch: no network, canned NanoGPT responses ----------------
// Shared `calls` log; a caller resets it with `calls.length = 0` before a run.
export const calls = [];
// Seedable model catalogs (default empty → identical to no-catalog behavior). A capability test seeds
// `catalog.chat = [{ id, capabilities:{…} }]` before a run so the engine's catalog-driven gates
// (chatModelCan / rawCatItem) see real flags for the model ids it drives. The edit node's
// max_input_images cap reads catalog.image the same way — seed it to exercise the send-cap.
export const catalog = { chat: [], image: [], video: [], audio: [] };
export function recordingFetch(url, opts = {}) {
  let body = null;
  try { body = opts.body ? JSON.parse(opts.body) : null; } catch { body = opts.body; }
  calls.push({ url: String(url), body });
  let json = {};
  if (/\/chat\/completions/.test(url)) json = { choices: [{ message: { content: "CHAT_REPLY", reasoning: "THINK_TRACE" } }] };
  else if (/\/api\/v1\/models/.test(url)) json = { data: catalog.chat };
  else if (/\/api\/v1\/image-models/.test(url)) json = { data: catalog.image };
  else if (/\/api\/v1\/video-models/.test(url)) json = { data: catalog.video };
  else if (/\/api\/v1\/audio-models/.test(url)) json = { data: catalog.audio };
  else if (/\/images\/generations/.test(url)) {
    // honor the requested batch size so a variations=N graph gets N images back (the real API does this)
    const cnt = Math.max(1, (body && Number(body.n)) || 1);
    json = { data: Array.from({ length: cnt }, (_, i) => ({ b64_json: "IMG" + i })) };
  }
  // audio/video/transcribe: leave generic — those run()s may throw, runGraph isolates them.
  // Real NanoGPT responses carry the live balance on the x-remaining-balance header (and x-cost on
  // binary paths); mirror that so the engines' header-balance capture is exercised, not skipped.
  const hdr = { "x-remaining-balance": "9.87", "x-cost": "0" };
  // media downloads (urlToDataUrl on blob:/https sources): non-API URLs serve stable fake
  // audio bytes so both engines inline the SAME data: URL and body parity stays literal
  const isApi = /\/(api|v1)\//.test(url) || /\/api\/v1\//.test(url);
  if (!isApi) hdr["content-type"] = "audio/mpeg";
  const mediaBytes = () => new TextEncoder().encode("fake-audio-bytes");
  return Promise.resolve({
    ok: true, status: 200,
    headers: { get: (k) => hdr[String(k).toLowerCase()] ?? null },
    json: async () => json,
    text: async () => JSON.stringify(json),
    arrayBuffer: async () => mediaBytes().buffer,
    blob: async () => new Blob([mediaBytes()], { type: isApi ? "" : "audio/mpeg" }),
  });
}

// extend(ctx): optional hook to add globals (Image, __createElement, …) to the
// vm context before the engine script runs — see check-js-parity.mjs's canvas shim.
export function loadEngine(extend, { prepareRuntime, site = ROOT } = {}) {
  const code = prepare(extractScript(readFileSync(join(site, "play.html"), "utf8")));
  const localStorage = {
    _k: "test-api-key",
    getItem(k) { return k === "ngpt_key" ? this._k : null; },
    setItem() {}, removeItem() {},
  };
  const ctx = {
    localStorage, sessionStorage: localStorage,
    location: { origin: "", pathname: "", hash: "", href: "", replace() {} },
    navigator: { clipboard: { writeText: async () => {} } },
    addEventListener() {}, removeEventListener() {},
    setTimeout: (fn) => fn && fn(), clearTimeout() {},
    fetch: recordingFetch,
    console, TextEncoder, TextDecoder, URL, btoa, atob, crypto, performance: { now: () => 0 },
    DOMException: globalThis.DOMException || class DOMException extends Error {},
    // urlToDataUrl support: real Blob + a minimal FileReader (readAsDataURL like Chrome:
    // typeless blobs surface as application/octet-stream)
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
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.window.parent = ctx; // parent===window → EMBEDDED false
  ctx.document = scriptAwareDocument(ctx, prepareRuntime);
  if (extend) extend(ctx);
  vm.createContext(ctx);
  try {
    new vm.Script(code, { filename: "play.html#module" }).runInContext(ctx);
  } catch (e) {
    if (!String(e && e.message).includes("__RUN_TEST_HOOK_READY__")) throw e;
  }
  if (!ctx.__runTest || !ctx.__runTest.app) throw new Error("run-test hook did not initialize");
  return ctx.__runTest.app;
}

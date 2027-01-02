#!/usr/bin/env node
// A saved/shared graph names its models by id (fields.model). NanoGPT renames and retires ids over
// time, so a graph can carry a model the live catalog no longer has. A dead id must NEVER reach a
// paid sender: both engines run a preflight that blocks the node BEFORE any request (no opaque 4xx,
// no charge on a dead id). This pins that contract offline by extracting the REAL helpers from both
// files and driving them — the editor's mdl()/modelDrifted() and play's assertModelAvailable():
//
//   unknown model id + LOADED catalog  → throws (no send)
//   known model id                     → passes
//   empty/unavailable catalog          → permissive (typed-in id + offline runs never false-block)
//   primed-but-unrevalidated catalog   → permissive (a localStorage prime predating a model's
//                                          launch must not false-block it; "loaded" in the editor
//                                          means refreshCatalog set catalogFetchedAt this session)
//
// Offline node:vm, no network, no API spend. Mirrors check-stale-input-charge's extraction technique.
import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IDX = readFileSync(join(ROOT, "index.html"), "utf8");
const PLAY = readFileSync(join(ROOT, "play.html"), "utf8");

let failed = 0;
const fail = (m) => { console.error("✗ " + m); failed++; };
const ok = (m) => console.log("✓ " + m);

// Brace-match a block starting at `anchor` (through its balanced closing "}").
function block(src, anchor) {
  const start = src.indexOf(anchor);
  if (start === -1) throw new Error("anchor not found: " + anchor);
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error("unbalanced braces for: " + anchor);
}
const line = (src, needle) => {
  const i = src.indexOf(needle);
  if (i === -1) throw new Error("line not found: " + needle);
  return src.slice(i, src.indexOf("\n", i));
};

const videoAliases = (src) => src.slice(src.indexOf("const MAGIXX_VIDEO ="), src.indexOf("function magixxTextLimit(row){"));

// ---- EDITOR: mdl() + modelDrifted() + catItem() ---------------------------
{
  const mdlSrc = block(IDX, "const mdl = (n, ctx)=>{");
  const driftSrc = block(IDX, "function modelDrifted(n){");
  const catItemSrc = line(IDX, "const catItem = (kind,id)=>");
  const ctx = {
    t: (s) => s,
    NODE_TYPES: { llm: { modelKind: "chat" } },
    catalogs: {},
    catalogFetchedAt: {},
    console,
  };
  vm.createContext(ctx);
  // top-level const/let don't bind onto a vm context — only var/function do; rewrite so the
  // extracted helpers are reachable as ctx.mdl / ctx.catItem (verbatim bodies, only the keyword changes).
  vm.runInContext(videoAliases(IDX) + catItemSrc.replace("const catItem", "var catItem") + "\n" + driftSrc + "\n" + mdlSrc.replace("const mdl", "var mdl"), ctx);

  const node = (model) => ({ type: "llm", fields: { model } });
  const throws = (fn) => { try { fn(); return false; } catch (e) { return true; } };

  // catalog LOADED (revalidated this session) with only the live id
  ctx.catalogs.chat = [{ id: "good-model" }];
  ctx.catalogFetchedAt.chat = Date.now();
  if (throws(() => ctx.mdl(node("good-model")))) fail("editor: live model id was blocked");
  else ok("editor: live model id passes preflight");

  let blocked = false, ret;
  try { ret = ctx.mdl(node("dead-model-v1")); } catch (e) { blocked = true; }
  if (!blocked) fail("editor: drifted id '" + ret + "' reached the sender (no preflight throw)");
  else ok("editor: drifted model id throws before any send");

  // catalog UNAVAILABLE (offline / not yet fetched) → must stay permissive
  ctx.catalogs.chat = [];
  if (throws(() => ctx.mdl(node("dead-model-v1")))) fail("editor: empty catalog false-blocked a typed-in id (offline regression)");
  else ok("editor: empty catalog stays permissive (no false block)");

  // catalog PRIMED from cache but never revalidated this session → must stay permissive:
  // the prime can predate the model's launch day, so its absence proves nothing yet
  ctx.catalogs.chat = [{ id: "good-model" }];
  ctx.catalogFetchedAt.chat = 0;
  if (throws(() => ctx.mdl(node("dead-model-v1")))) fail("editor: stale prime false-blocked an unlaunched-at-prime-time id");
  else ok("editor: primed-but-unrevalidated catalog stays permissive (no stale-prime false block)");

  // empty model still reports the original 'pick a model first'
  ctx.catalogs.chat = [{ id: "good-model" }];
  ctx.catalogFetchedAt.chat = Date.now();
  let msg = "";
  try { ctx.mdl(node("")); } catch (e) { msg = e.message; }
  if (!/pick a model/.test(msg)) fail("editor: empty model no longer prompts to pick one");
  else ok("editor: empty model still prompts 'pick a model first'");

  // Exercise the real sample-capable node runners against the actual prerecorded context.
  // Both the chat and image models are retired in these catalogs: samples must still render,
  // and switching to a paid context afterwards must still stop before a sender is invoked.
  Object.assign(ctx, {
    CTX: {},
    collectImageInputs: () => [], modelSupportsImages: () => false, modelSupportsAudio: () => false, modelSupportsVideo: () => false,
    llmOpts: () => ({ response_format: { type: "json_object" } }), chatModelCan: () => false,
    applyDimFields: () => {}, dimDefs: () => [], SIZES: [["1k"]], imgExtra: () => ({}), picturesAsked: () => 1,
    videoDimParams: () => ({}), loraParams: () => ({}), shotsForPrompt: () => false, sendVideoWires: async (n, opts) => opts,
    demoPause: async () => {}, demoImage: async () => "sample-image",
    demoClip: async () => "sample-video", demoVideoNode: () => ({ id: "sample" }),
    demoDeny: async () => { throw new Error("unsupported sample"); },
    DEMO_LLM_TEXT: "sample prompt",
  });
  ctx.NODE_TYPES.image = { modelKind: "image" };
  ctx.NODE_TYPES.ivideo = { modelKind: "video" };
  ctx.catalogs.image = [{ id: "live-image" }];
  ctx.catalogs.video = [{ id: "live-video" }];
  ctx.catalogFetchedAt.image = Date.now();
  ctx.catalogFetchedAt.video = Date.now();
  vm.runInContext(block(IDX, "const DEMO_CTX = {").replace("const DEMO_CTX", "var DEMO_CTX"), ctx);
  let paidSends = 0;
  const paid = { demo: true, genChat: async () => { paidSends++; }, genImage: async () => { paidSends++; }, genVideo: async () => { paidSends++; } };
  for (const type of ["llm", "image", "ivideo"]) {
    const body = IDX.slice(IDX.indexOf(`\n  ${type}: {`, IDX.indexOf("const NODE_TYPES = {")));
    const runner = block(body, "async run(n, inp, ctx){").replace("async run(", "async function(");
    vm.runInContext("var sampleRunner = " + runner, ctx);
    const n = { id: "sample", type, fields: { model: "retired-model", prompt: "a ramen shop", size: "1k" } };
    try {
      const out = await ctx.sampleRunner(n, { image: "sample-image" }, ctx.DEMO_CTX);
      if (!out.text && !out.image && !out.video) fail(`editor ${type}: prerecorded sample produced no output`);
      else ok(`editor ${type}: prerecorded sample survives a retired model`);
    } catch (e) { fail(`editor ${type}: prerecorded sample was blocked: ${e.message}`); }
    let err = "";
    try { await ctx.sampleRunner(n, { image: "sample-image" }, paid); } catch (e) { err = e.message; }
    if (!/no longer available/.test(err)) fail(`editor ${type}: paid context after a sample escaped drift validation: ${err}`);
    else ok(`editor ${type}: arbitrary demo flag cannot bypass paid preflight`);
  }
  if (paidSends) fail(`editor: ${paidSends} paid sends escaped model validation`);
  else ok("editor: sample runs never weaken subsequent paid sends");
}

// ---- PLAY (exported app): assertModelAvailable() --------------------------
{
  const src = block(PLAY, "async function assertModelAvailable(n){");
  let RAW = null;   // stubbed catalog the extracted fn awaits via loadCatalogRaw
  // Deliberately OMIT inpaint from the stub map — it's absent from the real SETTING_MODEL_KIND too.
  // The fn must still resolve inpaint's kind ("image") via its explicit fallback, or a drifted inpaint
  // model would slip past the play preflight while the editor's mdl() still blocks it (parity gap).
  const ctx = {
    SETTING_MODEL_KIND: { llm: "chat", tvideo: "video" },
    checkVideoSource() {},
    loadCatalogRaw: async () => RAW,
    console,
  };
  vm.createContext(ctx);
  vm.runInContext(videoAliases(PLAY) + src, ctx);

  const node = (model) => ({ type: "llm", fields: { model } });
  const rejects = async (n) => { try { await ctx.assertModelAvailable(n); return false; } catch (e) { return e.message || true; } };

  for(const [listed, model] of [["magixx", "wavespeed-ai/magixx"], ["wavespeed-ai/magixx", "magixx"]]){
    RAW = [{ id:listed }];
    const clip = { type:"tvideo", fields:{ model } };
    if(await rejects(clip) || clip.fields.model!==model) fail("play: a MAGIXX alias was blocked or rewrote the graph");
    if(!await rejects(node(model))) fail("play: a video alias unblocked a drifted chat model");
  }
  RAW = [{ id: "good-model" }];
  if (await rejects(node("good-model"))) fail("play: live model id was blocked");
  else ok("play: live model id passes preflight");

  const msg = await rejects(node("dead-model-v1"));
  if (!msg) fail("play: drifted id reached the sender (no preflight throw)");
  else if (!/updating by its creator/.test(msg)) fail("play: drift error must tell the app user the creator needs to update it");
  else ok("play: drifted id throws with a 'creator needs to update' message before any send");

  RAW = [];   // catalog unavailable/offline
  if (await rejects(node("dead-model-v1"))) fail("play: empty catalog false-blocked a typed-in id (offline regression)");
  else ok("play: empty catalog stays permissive (no false block)");

  // inpaint is a paid image sender that's absent from SETTING_MODEL_KIND → its kind must still resolve
  // so a drifted inpaint model is blocked in play too (parity with the editor's mdl() guard).
  RAW = [{ id: "good-model" }];
  const inpaintNode = (model) => ({ type: "inpaint", fields: { model } });
  if (await rejects(inpaintNode("good-model"))) fail("play: live inpaint model was blocked");
  else ok("play: live inpaint model passes preflight");
  if (!(await rejects(inpaintNode("dead-inpaint-v0")))) fail("play: drifted inpaint model slipped past the preflight (parity gap with editor)");
  else ok("play: drifted inpaint model throws before any send");
}

if (failed) { console.error("\ncheck-drifted-model: " + failed + " failure(s)"); process.exit(1); }
console.log("\ncheck-drifted-model: OK");

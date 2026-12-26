#!/usr/bin/env node
// Unit-tests the editor's dynamic image-input port logic by extracting the REAL
// functions from index.html and running them in a node:vm sandbox with tiny
// stubs for the globals they touch (graph, NODE_TYPES, catItem). No browser.
//
// Covers:
//   • imageInputDefs   — grows one empty trailing slot on vision models; a single
//                        disabled stub on text-only models; permissive on unknown ids.
//   • recompactImageLinks — renumbers surviving image links so removing the source
//                        of a middle port (img2) leaves NO hole (the reported bug).
//   • collectImageInputs — pulls wired image ports out of a run in index order.
//   • fixed_image_count  — dimDefs locks the variations control, image.run() requests the
//                        forced count, and livePrice shows the ×N run price, all off fixed>1.

import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = readFileSync(join(ROOT, "index.html"), "utf8");

// Slice a top-level `function name(...) { ... }` out of the source by brace-matching.
function extractFn(src, name) {
  const start = src.indexOf("function " + name + "(");
  if (start === -1) throw new Error(`function ${name}() not found in index.html`);
  let i = src.indexOf("{", start), depth = 0;
  for (let j = i; j < src.length; j++) {
    const c = src[j];
    if (c === "{") depth++;
    else if (c === "}") { if (--depth === 0) return src.slice(start, j + 1); }
  }
  throw new Error(`could not brace-match ${name}()`);
}

// The verbatim const lines the extracted functions close over (regex + index helper + edit family).
const grab = (re, what) => { const m = SRC.match(re); if (!m) throw new Error(what + " declaration not found in index.html"); return m[0]; };
const reLine      = grab(/const IMG_PORT_RE = \/[^\n]*;/, "IMG_PORT_RE");
const editReLine  = grab(/const EDIT_IMG_RE = \/[^\n]*;/, "EDIT_IMG_RE");
const portIdxLine = grab(/const portIdx = [^\n]*;/, "portIdx");
// The REAL curated role map, so the min-input tests run against the shipped model list, not a mock.
const rolesLine   = grab(/const IMG_INPUT_ROLES = \{[^\n]*\};/, "IMG_INPUT_ROLES");
// dimension fallbacks the REAL dimDefs closes over (SIZE_FALLBACK reads the SIZES stub below).
const sizeFbLine  = grab(/const SIZE_FALLBACK\s+= [^\n]*;/, "SIZE_FALLBACK");
const aspectFbLine= grab(/const ASPECT_FALLBACK\s+= [^\n]*;/, "ASPECT_FALLBACK");
const durFbLine   = grab(/const DURATION_FALLBACK = [^\n]*;/, "DURATION_FALLBACK");
const imgAspLine  = grab(/const IMAGE_ASPECT = \{[\s\S]*?\n\};/, "IMAGE_ASPECT");

// A node's REAL run() — an object-literal method, so brace-match from `async run(` (the first one
// after the `<type>: {` marker) and rename it to a standalone callable. This lets us drive the
// actual editor code (edit's max_input_images capping + drop-toast, image's fixed-count request),
// not a reimplementation.
function extractNodeRun(src, type, alias) {
  const anchor = src.indexOf("\n  " + type + ": {\n");   // the node literal, not the same-named CATALOGS entry
  if (anchor === -1) throw new Error(type + " node literal not found in index.html");
  const rs = src.indexOf("async run(", anchor);
  if (rs === -1) throw new Error(type + ".run() not found in index.html");
  let depth = 0;
  for (let j = src.indexOf("{", rs); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0)
      return src.slice(rs, j + 1).replace(/^async run/, "async function " + alias);
  }
  throw new Error("could not brace-match " + type + ".run()");
}

const bundle =
  reLine + "\n" + editReLine + "\n" + portIdxLine + "\n" + rolesLine + "\n" +
  sizeFbLine + "\n" + aspectFbLine + "\n" + durFbLine + "\n" + imgAspLine + "\n" +
  ["modelSupportsImages", "takesNoPrompt", "promptOptional", "imgSpec", "imageInputDefs", "collectImageInputs", "compactInputSlots", "pictureCard", "recompactImageLinks",
   "selOpts", "paramDef", "dimShape", "nearestDimOption", "applyDimFields", "imageAspectSpec", "shapeChoices", "shapeFloor", "sourceArea", "wiredPictureSize", "pricesWithOpts", "matchFloor", "costsMore", "dimDefs", "picturesAsked", "imageOutputIsGif", "livePrice"]
    .map((n) => extractFn(SRC, n)).join("\n") + "\n" + readFileSync(join(ROOT, "scripts/lib/image-settings.js"), "utf8") +
  grab(/const dimNum = [^\n]*;/, "dimNum") + "\n" +
  (() => {
    const at = SRC.indexOf("const DIM_TIER_PX = {");
    if (at === -1) throw new Error("DIM_TIER_PX not found in index.html");
    let depth = 0;
    for (let j = SRC.indexOf("{", at); j < SRC.length; j++) {
      if (SRC[j] === "{") depth++;
      else if (SRC[j] === "}" && --depth === 0) return SRC.slice(at, j + 2);
    }
    throw new Error("could not brace-match DIM_TIER_PX");
  })() + "\n" +
  extractNodeRun(SRC, "edit", "__editRun") + "\n" +
  extractNodeRun(SRC, "image", "__imageRun") + "\n" +
  "globalThis.__t = { imageInputDefs, collectImageInputs, recompactImageLinks, modelSupportsImages, imgSpec, dimDefs, livePrice, editRun: __editRun, imageRun: __imageRun };";

// ---- stubs for the globals the extracted code closes over -----------------
// vision flag for the llm family; maxIn (max_input_images) for the edit family. Unknown id → undefined.
// "flux-pro/v1/vto" is the REAL id from index.html's IMG_INPUT_ROLES — normImg derives minIn/roles
// from that map, so the stub mirrors what the live catalog entry normalizes to (max_input_images 2).
// fix4model mirrors midjourney/text-to-image + higgsfield-soul (fixed_image_count 4); batch4model is the
// ordinary generate-N model; fix1model is the fixed_image_count:1 shape that must behave like no fix at all.
const MODELS = {
  vmodel: { vision: true }, tmodel: { vision: false }, emodel: { maxIn: 4 }, e1model: { maxIn: 1 },
  "flux-pro/v1/vto": { maxIn: 2, minIn: 2, roles: ["person", "garment"] },
  fix4model:   { maxOut: 4, fixedCount: 4, sizePrices: { "1024x1024": 0.02 } },
  batch4model: { maxOut: 4, fixedCount: 0, sizePrices: { "1024x1024": 0.02 } },
  fix1model:   { maxOut: 4, fixedCount: 1, sizePrices: { "1024x1024": 0.02 } },
};
const toasts = [];   // edit.run pushes a warn toast here when it drops over-cap references
const ctx = {
  console,
  graph: { links: [] },
  NODE_TYPES: { llm: { imageInputs: "vision", modelKind: "chat" }, edit: { imageInputs: { multi: true }, modelKind: "image" }, text: {}, upload: {} },
  catItem: (_kind, id) => MODELS[id],
  withEffectiveModel: (n) => n,   // no model is wired in here
  // stubs the extracted edit.run() closes over (toast + t + the send-path helpers)
  toast: (msg, kind) => toasts.push({ msg, kind }),
  t: (s) => s,
  MEDIA_INLINE_MAX: 4 * 1024 * 1024,
  mdl: (n) => n.fields.model,
  SIZES: [["1024x1024", "1024×1024"]],
  imgExtra: () => ({}),
};
vm.createContext(ctx);
new vm.Script(bundle, { filename: "index.html#image-ports" }).runInContext(ctx);
const T = ctx.__t;

// ---- helpers --------------------------------------------------------------
const failures = [];
const ok = (cond, msg) => { if (!cond) failures.push(msg); };
const llm = (model) => ({ id: "m1", type: "llm", fields: { model } });
const setLinks = (...pairs) => { ctx.graph.links = pairs.map(([from, port], i) => ({ id: "l" + i, from: { node: from, port: "image" }, to: { node: "m1", port } })); };
const names = (n) => T.imageInputDefs(n).map((d) => d.name);
const disabledNames = (n) => T.imageInputDefs(n).filter((d) => d.disabled).map((d) => d.name);
const imgLinks = () => ctx.graph.links.filter((l) => l.to.node === "m1" && /^img\d+$/.test(l.to.port)).map((l) => l.from.node + "->" + l.to.port).sort();

// ---- A. growth on a vision model ------------------------------------------
const v = llm("vmodel");
setLinks(); ok(JSON.stringify(names(v)) === '["img1"]', `vision/no-wire: want [img1], got ${JSON.stringify(names(v))}`);
setLinks(["u1", "img1"]); ok(JSON.stringify(names(v)) === '["img1","img2"]', `one wired: want [img1,img2], got ${JSON.stringify(names(v))}`);
setLinks(["u1", "img1"], ["u2", "img2"]); ok(JSON.stringify(names(v)) === '["img1","img2","img3"]', `two wired: want 3 slots, got ${JSON.stringify(names(v))}`);

// ---- B. disabled stub on a text-only model --------------------------------
const t = llm("tmodel");
setLinks(); ok(JSON.stringify(disabledNames(t)) === '["img1"]', `text model: want one disabled stub, got defs ${JSON.stringify(T.imageInputDefs(t))}`);
ok(T.modelSupportsImages(llm("unknown-id")) === true, "unknown/typed-in model id should be permissive (supported)");
ok(T.modelSupportsImages(t) === false, "a known text-only model must report unsupported");

// ---- C. THE BUG: removing a middle source must leave no hole ---------------
// img1 + img3 wired (img2's source was removed). Without compaction, imageInputDefs
// reports [img1,img2,img3,img4] — a hole at img2 and an extra slot.
setLinks(["u1", "img1"], ["u3", "img3"]);
ok(JSON.stringify(names(v)) === '["img1","img2","img3","img4"]', `pre-compaction (documents the hole): got ${JSON.stringify(names(v))}`);
T.recompactImageLinks(v);
ok(JSON.stringify(imgLinks()) === '["u1->img1","u3->img2"]', `recompact must renumber to contiguous & keep order, got ${JSON.stringify(imgLinks())}`);
ok(JSON.stringify(names(v)) === '["img1","img2","img3"]', `after compaction: want img1,img2 wired + img3 empty, got ${JSON.stringify(names(v))}`);

// multiple holes collapse too (img1,img4 → img1,img2)
setLinks(["u1", "img1"], ["u9", "img4"]);
T.recompactImageLinks(v);
ok(JSON.stringify(imgLinks()) === '["u1->img1","u9->img2"]', `multi-hole compaction failed, got ${JSON.stringify(imgLinks())}`);

setLinks(["u1", "img3"], ["u2", "img3"], ["u9", "img5"]);
T.recompactImageLinks(v);
ok(JSON.stringify(imgLinks()) === '["u1->img1","u2->img1","u9->img2"]',
  `one indexed input retains its competing or conditional wires when slots compact, got ${JSON.stringify(imgLinks())}`);

// recompaction must not touch other nodes' links, and no-op on non-image nodes
ctx.graph.links = [
  { id: "x", from: { node: "u1", port: "image" }, to: { node: "m1", port: "img3" } },
  { id: "y", from: { node: "u2", port: "image" }, to: { node: "other", port: "img2" } },
];
T.recompactImageLinks(v);
ok(ctx.graph.links.find((l) => l.id === "x").to.port === "img1", "single surviving image link should become img1");
ok(ctx.graph.links.find((l) => l.id === "y").to.port === "img2", "recompaction must not touch a different node's links");
T.recompactImageLinks({ id: "n", type: "text", fields: {} }); // must not throw / mutate

// ---- D. collectImageInputs order ------------------------------------------
ok(JSON.stringify(T.collectImageInputs({ img2: "B", prompt: "x", img1: "A", img10: "J" })) === '["A","B","J"]',
  "collectImageInputs must return images in numeric port order");

// ---- E. edit node: max_input_images-gated multi-reference ports -----------
// ports keep the legacy name "image" for slot 1 (so already-wired graphs load), then image2,image3,…
const edit = (model) => ({ id: "e1", type: "edit", fields: { model } });
const editLinks = (...ports) => { ctx.graph.links = ports.map((port, i) => ({ id: "e" + i, from: { node: "u" + i, port: "image" }, to: { node: "e1", port } })); };
const editWires = () => ctx.graph.links.filter((l) => l.to.node === "e1" && /^image\d*$/.test(l.to.port)).map((l) => l.from.node + "->" + l.to.port).sort();

const e4 = edit("emodel");   // a model that composites up to 4 references
editLinks(); ok(JSON.stringify(names(e4)) === '["image"]', `edit/no-wire: want [image], got ${JSON.stringify(names(e4))}`);
editLinks("image"); ok(JSON.stringify(names(e4)) === '["image","image2"]', `edit one wired: want [image,image2], got ${JSON.stringify(names(e4))}`);
editLinks("image", "image2", "image3", "image4");
ok(JSON.stringify(names(e4)) === '["image","image2","image3","image4"]', `edit must STOP at maxIn=4 (no trailing slot), got ${JSON.stringify(names(e4))}`);

// a single-image model keeps exactly one port even when wired — identical to the old static behavior
const e1 = edit("e1model");
editLinks("image"); ok(JSON.stringify(names(e1)) === '["image"]', `edit maxIn=1: want single [image], got ${JSON.stringify(names(e1))}`);

// recompaction renumbers to image,image2 (slot 1 keeps the bare "image" name)
editLinks("image", "image3"); T.recompactImageLinks(e4);
ok(JSON.stringify(editWires()) === '["u0->image","u1->image2"]', `edit recompact must renumber to image,image2, got ${JSON.stringify(editWires())}`);

// collectImageInputs over the edit family pulls image,image2,… in order
ok(JSON.stringify(T.collectImageInputs({ image2: "B", prompt: "x", image: "A", image10: "J" }, e4)) === '["A","B","J"]',
  "collectImageInputs(edit) must return images in port order image,image2,…");

// ---- F. edit.run() caps the SEND to the model's max_input_images ----------
// THE BUG: a model downgrade hides the surplus ports (imageInputDefs), but their LINKS survive and
// still collect at run time — so the paid call carried MORE references than the model composites.
// Drive the real edit.run() with 3 wired references and assert it never sends more than maxIn, and
// warns the user when it drops some. genImage is spied; no network.
const editRun = async (model, inp) => {
  let sent;
  toasts.length = 0;
  const out = await T.editRun(
    { id: "e1", type: "edit", fields: { model, prompt: "compose" } },
    inp,
    { genImage: (_p, _m, _s, src) => { sent = src; return "OUT"; } },
  );
  return { sent, out };
};
const threeRefs = { image: "A", image2: "B", image3: "C" };

// maxIn=1: three wired refs, only the first is sent — and as a STRING (single-image shape, unchanged)
const r1 = await editRun("e1model", threeRefs);
ok(r1.sent === "A", `edit maxIn=1 must send only the first ref as a string, got ${JSON.stringify(r1.sent)}`);
ok(toasts.length === 1 && /2/.test(toasts[0].msg) && toasts[0].kind === "warn",
  `dropping 2 refs must warn once ("...2..."), got ${JSON.stringify(toasts)}`);

// maxIn=4: three refs are under the cap → all three sent as an ARRAY in order, no warning
const r4 = await editRun("emodel", threeRefs);
ok(Array.isArray(r4.sent) && r4.sent.length === 3 && r4.sent[0] === "A" && r4.sent[2] === "C",
  `edit maxIn=4 must send all 3 refs in order, got ${JSON.stringify(r4.sent)}`);
ok(toasts.length === 0, `no drop under the cap → no toast, got ${JSON.stringify(toasts)}`);

// unknown/typed-in model: imgSpec is permissive (cap 14) → all refs kept, no warning (today's behavior)
const rU = await editRun("typed-in-id", threeRefs);
ok(Array.isArray(rU.sent) && rU.sent.length === 3, `an uncatalogued model must keep all refs, got ${JSON.stringify(rU.sent)}`);
ok(toasts.length === 0, `uncatalogued model must not warn, got ${JSON.stringify(toasts)}`);

// ---- G. role-ordered models need every slot: ports + a PRE-CHARGE refusal --
// flux-pro/v1/vto 400s upstream unless it gets [person, garment] in that order (live-verified
// 2026-07-31, uncharged). Both slots must RENDER the moment the model is picked — a lone "image"
// port is the UI failing to ask for the second image — and edit.run() must refuse before genImage.
const vto = edit("flux-pro/v1/vto");
editLinks();
ok(JSON.stringify(names(vto)) === '["image","image2"]', `role model must render BOTH ports unwired, got ${JSON.stringify(names(vto))}`);
const vtoLabels = T.imageInputDefs(vto).map((d) => d.label);
ok(JSON.stringify(vtoLabels) === '["person","garment"]', `role model ports must carry role labels, got ${JSON.stringify(vtoLabels)}`);
editLinks("image", "image2");
ok(JSON.stringify(names(vto)) === '["image","image2"]', `role model must not grow past its roles, got ${JSON.stringify(names(vto))}`);
// a normal edit model still has no labels (the generic "image N" rendering is unchanged)
editLinks("image"); ok(T.imageInputDefs(e4).every((d) => !d.label), "non-role edit models must not gain port labels");

// recompaction must NOT renumber a role model: promoting image3 → image would silently move the
// garment photo into the person slot and ship a wrong-but-plausible paid render.
editLinks("image3");
T.recompactImageLinks(vto);
ok(JSON.stringify(editWires()) === '["u0->image3"]', `role model must NOT be recompacted (slot = role), got ${JSON.stringify(editWires())}`);
editLinks("image", "image4", "image6");
T.recompactImageLinks(vto);   // the places after the labelled ones have no meaning of their own, so a gap there closes
ok(JSON.stringify(editWires()) === '["u0->image","u1->image3","u2->image4"]', `a role model keeps its labelled slots and packs the rest, got ${JSON.stringify(editWires())}`);
editLinks("image3");
T.recompactImageLinks(e4);   // …while a normal edit model still packs down to slot 1
ok(JSON.stringify(editWires()) === '["u0->image"]', `non-role edit model must still recompact, got ${JSON.stringify(editWires())}`);

// edit.run() throws BEFORE any genImage call when a role slot is empty (zero spend).
const runRole = async (inp) => {
  let called = 0, err = null;
  try {
    await T.editRun({ id: "e1", type: "edit", fields: { model: "flux-pro/v1/vto", prompt: "try it on" } }, inp,
      { genImage: () => { called++; return "OUT"; } });
  } catch (e) { err = e; }
  return { called, err };
};
const only1 = await runRole({ image: "PERSON" });
ok(only1.called === 0, "vto with 1 image must NOT reach genImage (pre-charge refusal)");
ok(only1.err && /2 images/.test(only1.err.message) && /person/.test(only1.err.message) && /garment/.test(only1.err.message),
  `vto 1-image error must name the count and both roles, got ${only1.err && only1.err.message}`);
// a HOLE (image + image3) is 2 images by length but leaves the garment slot empty — must still refuse
const holed = await runRole({ image: "PERSON", image3: "GARMENT" });
ok(holed.called === 0, "vto with a hole (image+image3) must NOT reach genImage — length is not slot coverage");
// both roles wired → the run proceeds and sends the pair as an ARRAY, person first
let vtoSent;
await T.editRun({ id: "e1", type: "edit", fields: { model: "flux-pro/v1/vto", prompt: "try it on" } },
  { image: "PERSON", image2: "GARMENT" }, { genImage: (_p, _m, _s, src) => { vtoSent = src; return "OUT"; } });
ok(Array.isArray(vtoSent) && vtoSent[0] === "PERSON" && vtoSent[1] === "GARMENT",
  `vto must send [person, garment] in that order, got ${JSON.stringify(vtoSent)}`);
// An older graph can wire a step's list of pictures into a slot: one picture fills it, several must not spill into the next role.
ok((await runRole({ image: ["PERSON", "PERSON 2"], image2: "GARMENT" })).called === 0, "vto with two pictures in one slot must NOT reach genImage");
await T.editRun({ id: "e1", type: "edit", fields: { model: "flux-pro/v1/vto", prompt: "try it on" } },
  { image: ["PERSON"], image2: "GARMENT 2" }, { genImage: (_p, _m, _s, src) => { vtoSent = src; return "OUT"; } });
ok(JSON.stringify(vtoSent) === '["PERSON","GARMENT 2"]', `a list of one fills its slot, got ${JSON.stringify(vtoSent)}`);

// ---- H. fixed_image_count: the control, the request and the price must agree
// midjourney/higgsfield ALWAYS return (and bill) 4 images whatever `n` says. Three sites carry that
// fact and they have to stay in lockstep — a picker that says "1", a request for 1, or a "$0.020/img"
// chip each turn a 4× charge into a surprise. All three keyed on fixed>1 (fixed:1 is not a forced
// count: it must fall through to the normal variations clamp, or a 3-variation run bills 3 and quotes 1).
const dimVar = (model) => T.dimDefs("image", model).find((d) => d.f === "variations");

// (a) the variations control is LOCKED to the forced number — one option, that number, marked locked
const lockedVar = dimVar("fix4model");
ok(lockedVar && lockedVar.locked === 4 && lockedVar.def === "4",
  `fixed_image_count must lock the variations control to 4, got ${JSON.stringify(lockedVar)}`);
ok(lockedVar && JSON.stringify(lockedVar.options) === '[["4","4"]]',
  `a locked variations control must offer ONLY the forced count (no 1..N picker), got ${JSON.stringify(lockedVar && lockedVar.options)}`);
// an ordinary batch model still gets the full 1..maxOut picker, defaulting to 1 and NOT locked
const batchVar = dimVar("batch4model");
ok(batchVar && !batchVar.locked && batchVar.def === "1" && batchVar.options.length === 4,
  `a non-fixed model must keep the 1..4 picker unlocked, got ${JSON.stringify(batchVar)}`);
// fixed_image_count:1 is NOT a forced count — same unlocked picker (the fixed>1 invariant)
const fix1Var = dimVar("fix1model");
ok(fix1Var && !fix1Var.locked && fix1Var.options.length === 4,
  `fixed_image_count:1 must not lock the control (fixed>1 is the predicate), got ${JSON.stringify(fix1Var)}`);
// Edit has the control too, but a saved card without a number keeps none (blank)
ok(T.dimDefs("edit", "batch4model").find((d) => d.f === "variations")?.blank === true, "edit offers its variations without writing one into a saved card");

// (b) image.run() REQUESTS the forced count, even with a stale variations:"1" stored on the node
const imageRun = async (model, fields) => {
  let opts, n = null;
  await T.imageRun({ id: "i1", type: "image", fields: { model, prompt: "a red panda", size: "1024x1024", ...fields } }, {},
    { genImage: (_p, _m, _s, _src, _mask, _extra, o) => { opts = o; n = o && o.n; return ["U1", "U2", "U3", "U4"]; } });
  return { opts, n };
};
ok((await imageRun("fix4model", { variations: "1" })).n === 4,
  "fixed_image_count must request the forced count even when the stored variations say 1 (send must match the invoice)");
ok((await imageRun("fix4model", {})).n === 4, "fixed_image_count must request N with no stored variations at all");
ok((await imageRun("batch4model", { variations: "3" })).n === 3, "a non-fixed model must request the picked variations");
ok((await imageRun("batch4model", { variations: "9" })).n === 4, "an over-set variations count must clamp to max_output_images");
ok((await imageRun("fix1model", { variations: "3" })).n === 3,
  "fixed_image_count:1 must honour the picked variations (fixed>1 is the predicate)");
ok((await imageRun("fix4model", { variations: "1" })).opts.multi === true,
  "the image run must always take the multi path so every paid image survives");

// (c) the node chip prices a RUN, not an image, and says where the multiplier comes from
const lp4 = T.livePrice("image", { model: "fix4model", size: "1024x1024" });
ok(/×4/.test(lp4) && /\/run/.test(lp4) && /0\.080/.test(lp4),
  `fixed_image_count chip must read "$0.080/run ×4", got ${JSON.stringify(lp4)}`);
ok(/0\.020\/img/.test(T.livePrice("image", { model: "batch4model", size: "1024x1024" })),
  "a non-fixed model must keep the per-image chip");
ok(/0\.020\/img/.test(T.livePrice("image", { model: "fix1model", size: "1024x1024" })),
  "fixed_image_count:1 must keep the per-image chip (fixed>1 is the predicate)");

// ---- report ---------------------------------------------------------------
if (failures.length) {
  process.stderr.write("✗ image-port logic is wrong:\n\n- " + failures.join("\n- ") + "\n");
  process.exit(1);
}
process.stdout.write("✓ image-input port logic holds (growth, disabled stub, hole-free compaction, order, max_input_images send-cap, role-ordered min-input refusal, fixed_image_count lock+request+price).\n");

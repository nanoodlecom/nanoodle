#!/usr/bin/env node
// A wire that picks the model (Choice / Text into a card's model field) decides the ports, sizes and options of
// that card, on the card and in the request. A wire into a port the model lacks keeps a visible, disabled end.
// The run side (nothing paid once such a wire is found) is in check-stale-input-charge.mjs.
// Offline: the editor's own functions in node:vm, and play.html's engine with a recording fetch. No API spend.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { editorForSite } from "./lib/editor-runtime.mjs";
import { probeSite } from "./lib/probe-site.mjs";
import { ROOT, loadEngine, calls, catalog } from "./play-engine.mjs";

const site = probeSite();
const { editorSource, editorVM, videoRules } = editorForSite(site);

const same = (got, want, msg) => assert.deepEqual(JSON.parse(JSON.stringify(got)), want, msg);
const IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const CHAT = [
  { id: "reads", name: "Reads", capabilities: {} },
  { id: "watches", name: "Watches", capabilities: { video_input: true, audio_input: true, vision: true } },
  { id: "unknown" },
  { id: "CHAT_REPLY", capabilities: {} },   // a model named by a previous LLM
];
const select = (...values) => ({ type: "select", options: values.map((value) => ({ value, label: value })), default: values[0] });
// The three other ways the catalog states a value: one listed job, a bare enum, and lastImageUrl for the end frame.
const job = (value) => ({ type: "string", enum: [value], options: [{ value, label: value }] });
const bare = (...values) => ({ type: "string", enum: values, default: values.at(-1) });
const lastImage = (...aliases) => ({ type: "string", aliases });

// The same video models in the shape NanoGPT lists them.
const VIDEO = {
  long: { duration: select("10", "20"), resolution: select("720p", "4k"), enable_prompt_expansion: { type: "switch", default: false }, seed: { type: "number" },
    reference_images: { type: "array", maxItems: 2 }, last_image: { type: "text" }, task: select("generate", "edit", "extend") },
  short: { duration: select("5", "8"), resolution: select("480p", "720p"), quality: select("draft", "final"),
    polish: { type: "switch", default: false, showWhen: { quality: "final" } }, seed: { type: "number" }, task: job("generate") },
  plain: { resolution: bare("480p", "1080p"), aspect_ratio: bare("9:16", "16:9"), provider: bare("auto", "fast"), lastImageUrl: lastImage("last_image", "end_image") },
  other: { lastImageUrl: lastImage("end_image_url") },   // Kling 4.0
  ends: { end_image: lastImage("endImageUrl", "lastImageUrl") },   // P-Video 2 Pro
  none: {},
};

/* ---- editor: what the card shows and what a run would refuse ---- */
{
  const catalogs = { image: [{ id: "one", name: "One", maxIn: 1 }, { id: "many", name: "Many", maxIn: 4 }], video: Object.entries(VIDEO).map(([id, params]) => ({ id, name: id.toUpperCase(), params, defaults: {}, t2v: true, i2v: true })),
    chat: [] };
  const NODE_TYPES = { tvideo: { modelKind: "video", refInputs: true, modelFilter: "t2v" }, edit: { modelKind: "image", imageInputs: { multi: true } }, ivideo: { modelKind: "video", endFrame: true, modelFilter: "i2v" }, llm: { modelKind: "chat", imageInputs: "vision", audioInput: "audio_input", videoInput: "video_input" },
    choice: {}, text: {}, upload: {} };
  const graph = { nodes: [], links: [] };
  const byId = (id) => graph.nodes.find((n) => n.id === id);
  // Everything that reads the catalog is the editor's own code, so a listing it doesn't understand shows up here.
  const consts = ["REF_PORT_RE", "IMG_PORT_RE", "EDIT_IMG_RE", "IMG_INPUT_ROLES", "VIDEO_OPT_NODES", "DIM_TIER_PX",
    "PRICE_OR_DIM_PARAM", "ASPECT_FALLBACK", "DURATION_FALLBACK", "portIdx", "dimNum"].map((name) => {
    const m = editorSource.match(new RegExp("^const " + name + "\\s*= [\\s\\S]*?;[ \\t]*(?://[^\\n]*)?$", "m"));
    if (!m) throw new Error("Missing editor constant " + name);
    return m[0];
  }).join("\n") + "\n" + videoRules;   // how a model says which inputs it takes
  const E = editorVM(["quietWire", "wiredFieldValue", "fitModelFields", "dropOldImageOpts", "keepAutoShape", "fitImageOpts", "shapeChoices", "effectiveModelFields", "withEffectiveModel", "plannedModel", "modelVideoPort", "pendingVideoPort",
    "videoExtraPorts", "withVideoJob", "missingVideoInput", "refusedWire", "refreshUnusedVideoPorts", "pruneModelOpts", "showWhenOK", "applyDimFields", "nearestDimOption", "dimShape", "clampNumDim",
    "dimDefs", "selOpts", "paramDef", "rangeDurOpts", "numRangeDim", "videoMultiplierDim", "videoLoraOn", "videoOptDefs", "videoFreetextSkip", "modelHasImageRole", "videoRefSpec",
    "imgSpec", "imageInputDefs", "modelSupportsImages", "modelSupportsAudio", "modelSupportsVideo", "modelTakesCharacter", "videoTakesBackground",
    "normChat", "chatRate", "chatPromptCap", "chatUnitUsd", "chatModelCan"], {
    graph, byId, catalogs, optNode: (n) => n.fields.optional === true, NODE_TYPES, t: (s) => s, esc: String, refreshPortFills() {},
    catItem: (kind, id) => (catalogs[kind] || []).find((m) => m.id === id) || null,
    modelLabel: (n) => catalogs[NODE_TYPES[n.type].modelKind].find((m) => m.id === n.fields.model)?.name || n.fields.model,
    liveNodeLabel: (n) => ({ name: n.id }), meshSource: () => false, imageAspectSpec: () => null, SIZE_FALLBACK: [["1k", "1k"]],
  }, consts);
  catalogs.chat = CHAT.map(E.normChat);

  const build = (nodes, links) => {
    graph.nodes = nodes; graph.links = links.map(([a, ap, b, bp], i) => ({ id: "l" + i, from: { node: a, port: ap }, to: { node: b, port: bp } }));
    return nodes.at(-1);
  };
  const pic = { id: "pic", type: "upload", fields: {} };
  const pick = (selected, options = "long\nshort") => ({ id: "pick", type: "choice", fields: { options, selected } });

  let v = build([pic, { id: "clip", type: "tvideo", fields: { model: "short" } }], [["pic", "image", "clip", "ref1"]]);
  assert.equal(E.refusedWire(E.plannedModel(v), "ref1"), "clip: nanoodle can’t send “ref 1” to SHORT. Remove that wire or pick another model.");
  assert.equal(E.refusedWire(v, "prompt"), "", "ordinary ports are never refused");
  v.fields.model = "long";
  assert.equal(E.refusedWire(v, "ref2"), "");
  v = build([pic, { id: "none", type: "upload", fields: { optional: true } }, { id: "clip", type: "tvideo", fields: { model: "long" } }], [["pic", "image", "clip", "ref1"], ["pic", "image", "clip", "ref2"], ["pic", "image", "clip", "ref3"]]);
  assert.match(E.refusedWire(v, "ref3"), /nanoodle’s picture limit for LONG is 2\. Remove the wire to “ref 3”/);
  graph.links[0].from.node = "none";
  assert.equal(E.refusedWire(v, "ref3"), "", "an empty optional input takes no place");
  graph.links.shift();
  assert.equal(E.refusedWire(v, "ref3"), "", "and neither does a gap");
  v.fields.model = "not-listed";
  assert.equal(E.refusedWire(v, "ref1"), "", "a model missing from the catalog is reported by the model check instead");
  v = build([pic, { id: "clip", type: "ivideo", fields: { model: "short" } }], [["pic", "image", "clip", "endframe"]]);
  assert.match(E.refusedWire(v, "endframe"), /can’t send “end frame” to SHORT/);
  v.fields.model = "plain";
  assert.equal(E.refusedWire(v, "endframe"), "", "lastImageUrl counts when the entry takes the name the request uses");
  for (const model of ["other", "ends"]) {
    v.fields.model = model;
    assert.equal(E.refusedWire(v, "endframe"), "", "a model that has a name of its own for the end frame gets it under that name");
  }
  v.fields.model = "none";
  assert.match(E.refusedWire(v, "endframe"), /can’t send “end frame” to NONE/);
  v = build([pic, { id: "notes", type: "llm", fields: { model: "reads" } }], [["pic", "video", "notes", "video"]]);
  assert.match(E.refusedWire(v, "video"), /can’t send “video” to Reads/);
  v.fields.model = "watches";
  assert.equal(E.refusedWire(v, "video"), "");
  for (const [port, flag] of [["video", "video_input"], ["audio", "audio_input"], ["img1", "vision"]]) {
    for (const model of ["reads", "watches", "unknown", "unlisted"]) {
      v.fields.model = model;
      assert.equal(!E.refusedWire(v, port), model !== "reads", model + " wire " + port);
      assert.equal(E.chatModelCan(model, flag), model !== "reads", model + " capability " + flag);
    }
  }
  for (const flag of ["structured_output", "pdf_upload"]) assert.equal(E.chatModelCan("unknown", flag), false);
  console.log("ok a wire the model can't use is named, with the port and what to do");

  const rows = (n) => {
    const html = [];
    n.el = { querySelector: () => ({ querySelectorAll: () => [], insertAdjacentHTML: (_where, row) => html.push(row) }) };
    E.refreshUnusedVideoPorts(n);
    return html.map((row) => [row.match(/data-port="([^"]*)"/)[1], /class="port image disabled"/.test(row), /data-pending-video/.test(row)]);
  };
  v = build([pic, { id: "clip", type: "tvideo", fields: { model: "short" } }], [["pic", "image", "clip", "ref1"], ["pic", "image", "clip", "prompt"]]);
  same(rows(v), [["ref1", true, false]], "a leftover wire ends in a disabled port");
  v.fields.model = "not-listed";
  same(rows(v), [["ref1", true, false]], "also when the saved model is gone from the catalog");
  v.fields.model = "long";
  same(rows(v), [], "a port the model has is drawn by its own row");
  const listed = catalogs.video; catalogs.video = [];
  same(rows(v), [["ref1", true, true]], "and it waits while the model list is missing");
  catalogs.video = listed;
  console.log("ok a wire without a port keeps a visible disabled end");

  // The Edit card: pictures over the limit of the model that runs, typed or wired.
  const ends = (n) => E.imageInputDefs(E.withEffectiveModel(n)).map((d) => d.name + (d.disabled ? " off" : ""));
  const wires = [["pic", "image", "fix", "image"], ["pic", "image", "fix", "image2"], ["pic", "image", "fix", "image3"]];
  v = build([pic, { id: "fix", type: "edit", fields: { model: "many" } }], wires);
  same(ends(v), ["image", "image2", "image3", "image4"]);
  assert.equal(E.refusedWire(v, "image3"), "");
  v.fields.model = "one";
  same(ends(v), ["image", "image2 off", "image3 off"], "every wired picture over the limit keeps an end");
  assert.equal(E.refusedWire(v, "image"), "");
  assert.equal(E.refusedWire(v, "image2"), "fix: nanoodle’s picture limit for One is 1. Remove the wire to “image 2” or pick another model.");
  v = build([pic, pick("one", "one\nmany"), { id: "fix", type: "edit", fields: { model: "many" } }], [...wires, ["pick", "text", "fix", "model"]]);
  same(ends(v), ["image", "image2 off", "image3 off"], "also when a wire picked the model");
  assert.match(E.refusedWire(E.plannedModel(v), "image2"), /picture limit for One is 1/);
  console.log("ok pictures over an Edit model's limit keep a visible end and are named");

  const typed = { model: "long", duration: "20", resolution: "4k", modelOpts: { enable_prompt_expansion: true, seed: 4 } };
  v = build([pic, pick("short"), { id: "clip", type: "tvideo", fields: structuredClone(typed) }], [["pic", "image", "clip", "ref1"], ["pick", "text", "clip", "model"]]);
  const shown = E.effectiveModelFields(v);
  assert.equal(shown.model, "short");
  assert.ok(["5", "8"].includes(shown.duration) && ["480p", "720p"].includes(shown.resolution), "sizes come from the wired model: " + JSON.stringify(shown));
  same(shown.modelOpts, { seed: 4 }, "options the wired model doesn't list are left out");
  same(v.fields, typed, "what is saved for the typed model stays");
  assert.match(E.refusedWire(E.plannedModel(v), "ref1"), /can’t send “ref 1” to SHORT/, "ports follow the wired model");
  graph.nodes[1].fields.selected = "long";
  assert.equal(E.refusedWire(E.plannedModel(v), "ref1"), "");
  graph.nodes[1].fields = { options: "short\nlong", selected: "removed" };
  assert.equal(E.effectiveModelFields(v).model, "short", "a pick that is no longer listed runs as the first option");
  graph.nodes[1] = { id: "pick", type: "llm", fields: { model: "reads" }, out: { text: "short" } };
  assert.equal(E.plannedModel(v), null, "a model an earlier step names is not known before the run");
  console.log("ok a wired model decides ports, sizes and options");

  const fit = (modelOpts) => E.fitModelFields({ type: "tvideo", fields: { modelOpts } }, "short").modelOpts;
  same(fit({ quality: "ultra" }), { quality: "draft" }, "a choice the model doesn't offer moves to one it does");
  same(fit({ quality: "final", polish: true }), { quality: "final", polish: true });
  same(fit({ quality: "draft", polish: true }), { quality: "draft" }, "an option hidden by another one is not sent");
  same(E.fitModelFields({ type: "tvideo", fields: { modelOpts: { anything: 1 } } }, "not-listed").modelOpts, { anything: 1 });
  same(fit({ task: "extend" }), {}, "a model that lists one value is not sent another one");
  same(fit({ task: "generate" }), { task: "generate" });
  const plain = (fields) => E.fitModelFields({ type: "tvideo", fields }, "plain");
  same(plain({ resolution: "720p", aspect: "9:21" }).resolution, "1080p", "a bare list of values is a list too");
  assert.equal(plain({ aspect: "9:21" }).aspect, "16:9");
  same(plain({ modelOpts: { provider: "slow" } }).modelOpts, { provider: "fast" });
  same(plain({ modelOpts: { provider: "auto" } }).modelOpts, { provider: "auto" });
}

/* ---- app player: built-in sender and library engine send the same fitted request ---- */
const html = readFileSync(join(site, "play.html"), "utf8");
const bundle = /<script id="njs-engine"[^>]*>\n([\s\S]*?)\n<\/script>/.exec(html);
const win = {};
if (!bundle && site !== ROOT) throw new Error("Missing embedded njs-engine in " + join(site, "play.html"));
if (bundle) new Function("window", bundle[1])(win);
catalog.video = Object.entries(VIDEO).map(([id, parameters]) => ({ id, name: id, supported_parameters: { parameters }, capabilities: { text_to_video: true, image_to_video: true }, pricing: {} }));

const link = (from, fromPort, to, toPort) => ({ id: from + to + toPort, from: { node: from, port: fromPort }, to: { node: to, port: toPort } });
for (const library of bundle ? [false, true] : [false]) {
  const used = [];
  const engine = (extend) => loadEngine((ctx) => {
    ctx.URLSearchParams = URLSearchParams;
    ctx.localStorage = ctx.sessionStorage = { getItem: (k) => k === "ngpt_key" ? "test-api-key" : k === "njs_engine" ? (library ? "1" : "0") : null, setItem() {}, removeItem() {} };
    if (library) ctx.NanoodleEngine = { ...win.NanoodleEngine, RUNNERS: Object.fromEntries(Object.entries(win.NanoodleEngine.RUNNERS).map(([k, fn]) => [k, (...a) => { used.push(k); return fn(...a); }])) };
    extend?.(ctx);
  }, { site });
  const app = engine();
  const send = async (graph) => {
    const notes = [];
    calls.length = 0;
    await app.runGraph(app.materialize(graph), { onStatus: (id, status, message) => { if (message) notes.push(message); } }).catch((e) => { notes.push(e.message); });
    return { body: calls.find((c) => c.body && /generate-video/.test(c.url))?.body, notes };
  };
  const clip = (type, fields, ...links) => ({ nodes: [{ id: "pic", type: "upload", fields: { image: IMG } }, { id: "pick", type: "choice", fields: { options: "short", selected: "short" } },
    { id: "clip", type, fields: { prompt: "walk", ...fields } }], links });
  const typed = { model: "long", duration: "20", resolution: "4k", modelOpts: { enable_prompt_expansion: true, seed: 4, quality: "ultra", polish: true, task: "extend" } };
  const by = library ? "library" : "built-in";

  let { body } = await send(clip("tvideo", typed, link("pick", "text", "clip", "model")));
  assert.equal(body?.model, "short");
  assert.ok(["5", "8"].includes(String(body.duration)) && ["480p", "720p"].includes(body.resolution), by + " sends sizes the wired model lists: " + JSON.stringify(body));
  assert.ok(!("enable_prompt_expansion" in body) && !("polish" in body) && !("task" in body), by + " drops options the wired model doesn't take: " + JSON.stringify(body));
  assert.equal(body.quality, "draft");
  assert.equal(body.seed, 4);

  ({ body } = await send(clip("tvideo", { model: "short", duration: "20", resolution: "4k" })));
  assert.ok(["5", "8"].includes(String(body.duration)) && ["480p", "720p"].includes(body.resolution), by + " snaps sizes left from another typed model: " + JSON.stringify(body));

  for (const wired of [false, true]) {
    const r = await send(clip("ivideo", { model: wired ? "long" : "short" }, link("pic", "image", "clip", "image"), link("pic", "image", "clip", "endframe"),
      ...(wired ? [link("pick", "text", "clip", "model")] : [])));
    assert.equal(r.body, undefined, by + " pays for no clip without its end frame");
    assert.ok(r.notes.includes("Image→Video: nanoodle can’t send “end frame” to short. Remove that wire or pick another model."), by + " says what is in the way: " + r.notes.join(" | "));
  }
  // values listed as a bare enum, and an end frame listed as lastImageUrl
  const to = (selected) => { const g = clip("ivideo", { ...typed, aspect: "9:21", modelOpts: { provider: "slow", task: "generate" } }, link("pic", "image", "clip", "image"), link("pic", "image", "clip", "endframe"), link("pick", "text", "clip", "model"));
    g.nodes[1].fields = { options: selected, selected }; return g; };
  ({ body } = await send(to("plain")));
  same([body?.model, body?.resolution, body?.aspect_ratio, body?.provider, body?.task ?? null, !!body?.last_image], ["plain", "1080p", "16:9", "fast", null, true], by + " fits values listed as an enum: " + JSON.stringify(body));
  ({ body } = await send(to("other")));
  same([body?.model, body?.lastImageUrl, "last_image" in body], ["other", IMG, false], by + " sends the end frame under the name the model lists");
  ({ body } = await send(to("ends")));
  same([body?.model, body?.end_image, "last_image" in body], ["ends", IMG, false], by + " sends the end frame as end_image where that is the name");
  ({ body } = await send(to("none")));
  assert.equal(body, undefined, by + " pays for no clip without the end frame the model doesn't list");
  if (library) assert.ok(used.includes("tvideo") && used.includes("ivideo"), "the library engine ran these steps");
  console.log("ok app player (" + by + ") fits sizes, options and the end frame to the model that runs");

  const media = async (engine, nodes, links) => {
    const errors = [];
    calls.length = used.length = 0;
    await engine.runGraph(engine.materialize({ nodes, links }), {
      onStatus(id, state, message) { if (state === "error") errors.push(message); },
    }).catch(e => errors.push(e.message));
    return { errors, sent: calls.filter(c => c.body).map(c => c.body) };
  };
  const sound = { id: "sound", type: "aupload", fields: { audio: "data:audio/wav;base64,QUJD" } };
  const voice = link("sound", "audio", "tell", "audio");
  const movie = { id: "movie", type: "vupload", fields: { video: "data:video/mp4;base64,AAAA" } };
  const video = link("movie", "video", "tell", "video");
  const tell = model => ({ id: "tell", type: "llm", fields: { model, prompt: "Transcribe" } });
  const write = { id: "write", type: "llm", fields: { model: "watches", prompt: "Pick" } };
  const file = { id: "pic", type: "upload", fields: { image: IMG } };
  const edit = { id: "edit", type: "edit", fields: { model: "pair", prompt: "Mix" } };
  const pictures = ["image3", "image", "image2"].map(p => link("pic", "image", "edit", p));
  const pair = { id: "pair", name: "Pair", supported_parameters: { max_input_images: 2 } };
  catalog.chat = CHAT;
  catalog.image = [pair, { id: "single" }];
  const player = engine();
  let result = await media(player, [sound, write, tell("reads")], [voice, link("write", "text", "tell", "prompt")]);
  same(result, { errors: ["LLM: nanoodle can’t send “audio” to Reads. Remove that wire or pick another model."], sent: [] },
    by + " stops before even buying the prompt");
  result = await media(player, [movie, tell("reads")], [video]);
  same(result, { errors: ["LLM: nanoodle can’t send “video” to Reads. Remove that wire or pick another model."], sent: [] },
    by + " checks the clip even when it uses the built-in sender");
  result = await media(player, [sound, write, tell("watches")], [voice, link("write", "text", "tell", "model")]);
  same(result.sent.map(r => r.model), ["watches"], by + " checks a model named at run time");
  assert.match(result.errors[0], /can’t send “audio” to CHAT_REPLY/);
  result = await media(player, [file, edit], pictures);
  same(result, { errors: ["Edit: nanoodle’s picture limit for Pair is 2. Remove the wire to “image 3” or pick another model."], sent: [] },
    by + " checks picture numbers independently of the wire order");
  result = await media(player, [file, { ...edit, fields: { ...edit.fields, model: "single" } }], pictures.slice(1));
  assert.match(result.errors[0], /picture limit for single is 1/);
  same(result.sent, [], by + " a listed edit model without a limit takes one picture");
  // The first picture over the limit is the second by port number, including when there are gaps.
  for (const [ports, first] of [[["image3", "image", "image2"], "image 2"], [["image10", "image3", "image"], "image 3"]]) {
    result = await media(player, [file, { ...edit, fields: { ...edit.fields, model: "single" } }], ports.map(p => link("pic", "image", "edit", p)));
    same(result, { errors: ["Edit: nanoodle’s picture limit for single is 1. Remove the wire to “" + first + "” or pick another model."], sent: [] },
      by + " names the first excess picture in port order");
  }
  const empty = { id: "empty", type: "upload", fields: { optional: true } };
  result = await media(player, [file, empty, edit], [...pictures.slice(0, 2), link("empty", "image", "edit", "image2")]);
  same(result.sent[0]?.imageDataUrl, [IMG, IMG], by + " an empty optional picture takes no place");
  if (library) assert.ok(used.includes("edit"), "the library sent the edit");
  result = await media(player, [{ ...sound, fields: { optional: true } }, tell("reads")], [voice]);
  assert.equal(result.sent[0]?.messages[0].content, "Transcribe", by + " an empty optional recording leaves text alone");
  // The public list can fail during preflight, then become available before the actual send.
  let reads = 0;
  const recovering = engine((ctx) => {
    const record = ctx.fetch;
    ctx.fetch = (url, opts) => /\/api\/v1\/models/.test(url) && !reads++ ? Promise.resolve({ ok: false }) : record(url, opts);
  });
  result = await media(recovering, [sound, tell("reads")], [voice]);
  assert.match(result.errors[0], /can’t send “audio” to Reads/);
  same(result.sent, [], by + " honors the model list if a retry succeeds");
  // Recover only inside the sender. The delegated path creates its client
  // just before njsCatalogs reads the lists. Both paths must use the same
  // localized wire message, even when preflight had no catalog at all.
  for (const [type, nodes, links, message] of [
    ["llm", [sound, tell("reads")], [voice], /no puede enviar «audio» a Reads/],
    ["llm", [file, tell("reads")], [link("pic", "image", "tell", "img1")], /no puede enviar «imagen 1» a Reads/],
    ["edit", [file, edit], pictures, /límite de imágenes de nanoodle para Pair es 2.*«imagen 3»/],
    ["edit", [file, edit], pictures.slice(0, 2), null],   // image and image3 fit despite the gap
  ]) {
    let ready = false, misses = 0;
    const late = engine(ctx => {
      ctx.NOODLE_LANG = "es";
      const record = ctx.fetch;
      ctx.fetch = (url, opts) => {
        if (!ready && /\/api\/v1\/(image-)?models/.test(url)) { misses++; return Promise.resolve({ ok: false }); }
        return record(url, opts);
      };
      if (library) ctx.NanoodleEngine.NanoClient = class extends win.NanoodleEngine.NanoClient {
        constructor(...args) { super(...args); ready = true; }
      };
    });
    if (!library) {
      const run = late.NODE_TYPES[type].run;
      late.NODE_TYPES[type].run = (...args) => { ready = true; return run(...args); };
    }
    result = await media(late, nodes, links);
    assert.ok(ready && misses >= 2, by + " retries after graph and step preflight both missed");
    if (!message) {
      same(result.errors, []);
      same(result.sent.map(body => body.imageDataUrl), [[IMG, IMG]], by + " sends both pictures once after recovery");
      if (library) assert.ok(used.includes(type), "the valid edit still delegates");
      continue;
    }
    assert.match(result.errors[0], message);
    same(result.sent, [], by + " " + type + " never drops a wire if only the last catalog lookup succeeds");
    assert.ok(!used.includes(type), "the localized refusal precedes the SDK runner");
  }
  const keepsMedia = async (target, id) => {
    const { sent } = await media(target, [sound, file, tell(id)], [voice, link("pic", "image", "tell", "img1")]);
    const parts = sent[0]?.messages[0].content;
    assert.equal(parts?.[1]?.image_url?.url, IMG, by + " keeps the picture for " + id);
    assert.equal(parts?.[2]?.input_audio?.data, "QUJD", by + " keeps audio for " + id);
    if (library) assert.ok(used.includes("llm"), "the library sent the message");
    const clip = await media(target, [movie, tell(id)], [video]);
    assert.equal(clip.sent[0]?.messages[0].content[1]?.video_url?.url, movie.fields.video, by + " keeps the clip for " + id);
  };
  await keepsMedia(player, "unknown"); // a real catalog row with no capability metadata
  catalog.chat = [];
  catalog.image = [];
  const offline = engine();
  await keepsMedia(offline, "unlisted");
  result = await media(offline, [file, edit], pictures);
  same(result.sent[0]?.imageDataUrl, [IMG, IMG, IMG], by + " keeps every picture while the catalog is unavailable");
  console.log("ok app player (" + by + ") refuses incompatible media and keeps unknown and optional inputs usable");
}
console.log("check-wired-ports: OK");

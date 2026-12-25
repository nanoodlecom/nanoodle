#!/usr/bin/env node
// A wire that picks the model (Choice / Text into a card's model field) decides the ports, sizes and options of
// that card, on the card and in the request. A wire into a port the model lacks keeps a visible, disabled end.
// The run side (nothing paid once such a wire is found) is in check-stale-input-charge.mjs.
// Offline: the editor's own functions in node:vm, and play.html's engine with a recording fetch. No API spend.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { editorSource, editorVM } from "./lib/editor-vm.mjs";
import { loadEngine, calls, catalog } from "./play-engine.mjs";

const same = (got, want, msg) => assert.deepEqual(JSON.parse(JSON.stringify(got)), want, msg);
const IMG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const select = (...values) => ({ type: "select", options: values.map((value) => ({ value, label: value })), default: values[0] });

// The same video models in the shape NanoGPT lists them.
const VIDEO = {
  long: { duration: select("10", "20"), resolution: select("720p", "4k"), enable_prompt_expansion: { type: "switch", default: false }, seed: { type: "number" },
    reference_images: { type: "array", maxItems: 2 }, last_image: { type: "text" } },
  short: { duration: select("5", "8"), resolution: select("480p", "720p"), quality: select("draft", "final"),
    polish: { type: "switch", default: false, showWhen: { quality: "final" } }, seed: { type: "number" } },
};

/* ---- editor: what the card shows and what a run would refuse ---- */
{
  const catalogs = { video: Object.entries(VIDEO).map(([id, params]) => ({ id, name: id.toUpperCase(), params, defaults: {}, t2v: true, i2v: true })),
    chat: [{ id: "reads", name: "Reads", caps: {} }, { id: "watches", name: "Watches", caps: { video_input: true } }] };
  const NODE_TYPES = { tvideo: { modelKind: "video", refInputs: true }, ivideo: { modelKind: "video", endFrame: true }, llm: { modelKind: "chat", imageInputs: true, audioInput: true, videoInput: true },
    choice: {}, text: {}, upload: {} };
  const graph = { nodes: [], links: [] };
  const byId = (id) => graph.nodes.find((n) => n.id === id);
  const consts = ["REF_PORT_RE", "IMG_PORT_RE", "VIDEO_OPT_NODES", "DIM_TIER_PX"].map((name) => {
    const m = editorSource.match(new RegExp("^const " + name + " = [^;]*;", "m"));
    if (!m) throw new Error("Missing editor constant " + name);
    return m[0];
  }).join("\n");
  const E = editorVM(["wiredFieldValue", "fitModelFields", "effectiveModelFields", "withEffectiveModel", "plannedModel", "modelVideoPort", "pendingVideoPort",
    "modelPortName", "refusedWire", "refreshUnusedVideoPorts", "pruneModelOpts", "showWhenOK", "applyDimFields", "nearestDimOption", "dimShape"], {
    graph, byId, catalogs, NODE_TYPES, t: (s) => s, esc: String, refreshPortFills() {},
    catItem: (kind, id) => (catalogs[kind] || []).find((m) => m.id === id) || null,
    modelLabel: (n) => catalogs[NODE_TYPES[n.type].modelKind].find((m) => m.id === n.fields.model)?.name || n.fields.model,
    liveNodeLabel: (n) => ({ name: n.id }), portIdx: (p) => +(p.match(/\d+$/) || [1])[0], meshSource: () => false,
    dimDefs: (_type, model) => Object.entries(VIDEO[model] || {}).filter(([f]) => f === "duration" || f === "resolution")
      .map(([f, d]) => ({ f, label: f, known: true, def: d.default, options: d.options.map((o) => [o.value, o.value]) })),
    videoOptDefs: (model) => Object.entries(VIDEO[model] || {}).filter(([f]) => !/duration|resolution|reference_images|last_image/.test(f))
      .map(([key, d]) => ({ key, type: d.type, options: d.options, def: d.default, sw: d.showWhen })),
    modelHasImageRole: (n, role) => !!VIDEO[n.fields.model]?.[role === "refs" ? "reference_images" : "last_image"],
    videoRefSpec: (n) => VIDEO[n.fields.model]?.reference_images ? { key: "reference_images", cap: 2 } : null,
    modelSupportsVideo: (n) => !!catalogs.chat.find((m) => m.id === n.fields.model)?.caps.video_input,
    modelSupportsImages: () => true, modelSupportsAudio: () => true, modelTakesCharacter: () => false, videoTakesBackground: () => false,
  }, consts);

  const build = (nodes, links) => {
    graph.nodes = nodes; graph.links = links.map(([a, ap, b, bp], i) => ({ id: "l" + i, from: { node: a, port: ap }, to: { node: b, port: bp } }));
    return nodes.at(-1);
  };
  const pic = { id: "pic", type: "upload", fields: {} };
  const pick = (selected, options = "long\nshort") => ({ id: "pick", type: "choice", fields: { options, selected } });

  let v = build([pic, { id: "clip", type: "tvideo", fields: { model: "short" } }], [["pic", "image", "clip", "ref1"]]);
  assert.equal(E.refusedWire(E.plannedModel(v), "ref1"), "clip: SHORT does not use “ref 1”. Remove that wire or pick another model.");
  assert.equal(E.refusedWire(v, "prompt"), "", "ordinary ports are never refused");
  v.fields.model = "long";
  assert.equal(E.refusedWire(v, "ref2"), "");
  assert.match(E.refusedWire(v, "ref3"), /LONG takes up to 2 reference images\. Remove the wire to “ref 3”/);
  v.fields.model = "not-listed";
  assert.equal(E.refusedWire(v, "ref1"), "", "a model missing from the catalog is reported by the model check instead");
  v = build([pic, { id: "clip", type: "ivideo", fields: { model: "short" } }], [["pic", "image", "clip", "endframe"]]);
  assert.match(E.refusedWire(v, "endframe"), /SHORT does not use “end frame”/);
  v = build([pic, { id: "notes", type: "llm", fields: { model: "reads" } }], [["pic", "video", "notes", "video"]]);
  assert.match(E.refusedWire(v, "video"), /Reads does not use “video”/);
  v.fields.model = "watches";
  assert.equal(E.refusedWire(v, "video"), "");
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

  const typed = { model: "long", duration: "20", resolution: "4k", modelOpts: { enable_prompt_expansion: true, seed: 4 } };
  v = build([pic, pick("short"), { id: "clip", type: "tvideo", fields: structuredClone(typed) }], [["pic", "image", "clip", "ref1"], ["pick", "text", "clip", "model"]]);
  const shown = E.effectiveModelFields(v);
  assert.equal(shown.model, "short");
  assert.ok(["5", "8"].includes(shown.duration) && ["480p", "720p"].includes(shown.resolution), "sizes come from the wired model: " + JSON.stringify(shown));
  same(shown.modelOpts, { seed: 4 }, "options the wired model doesn't list are left out");
  same(v.fields, typed, "what is saved for the typed model stays");
  assert.match(E.refusedWire(E.plannedModel(v), "ref1"), /SHORT does not use/, "ports follow the wired model");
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
}

/* ---- app player: built-in sender and library engine send the same fitted request ---- */
const html = readFileSync(new URL("../play.html", import.meta.url), "utf8");
const bundle = /<script id="njs-engine"[^>]*>\n([\s\S]*?)\n<\/script>/.exec(html);
const win = {};
if (bundle) new Function("window", bundle[1])(win);
catalog.video = Object.entries(VIDEO).map(([id, parameters]) => ({ id, name: id, supported_parameters: { parameters }, capabilities: { text_to_video: true, image_to_video: true }, pricing: {} }));

const link = (from, fromPort, to, toPort) => ({ id: from + to + toPort, from: { node: from, port: fromPort }, to: { node: to, port: toPort } });
for (const library of bundle ? [false, true] : [false]) {
  const used = [];
  const app = loadEngine((ctx) => {
    ctx.URLSearchParams = URLSearchParams;
    ctx.localStorage = ctx.sessionStorage = { getItem: (k) => k === "ngpt_key" ? "test-api-key" : k === "njs_engine" ? (library ? "1" : "0") : null, setItem() {}, removeItem() {} };
    if (library) ctx.NanoodleEngine = { ...win.NanoodleEngine, RUNNERS: Object.fromEntries(Object.entries(win.NanoodleEngine.RUNNERS).map(([k, fn]) => [k, (...a) => { used.push(k); return fn(...a); }])) };
  });
  const send = async (graph) => {
    const notes = [];
    calls.length = 0;
    await app.runGraph(app.materialize(graph), { onStatus: (id, status, message) => { if (message) notes.push(message); } }).catch(() => {});
    return { body: calls.find((c) => c.body && /generate-video/.test(c.url))?.body, notes };
  };
  const clip = (type, fields, ...links) => ({ nodes: [{ id: "pic", type: "upload", fields: { image: IMG } }, { id: "pick", type: "choice", fields: { options: "short", selected: "short" } },
    { id: "clip", type, fields: { prompt: "walk", ...fields } }], links });
  const typed = { model: "long", duration: "20", resolution: "4k", modelOpts: { enable_prompt_expansion: true, seed: 4, quality: "ultra", polish: true } };
  const by = library ? "library" : "built-in";

  let { body } = await send(clip("tvideo", typed, link("pick", "text", "clip", "model")));
  assert.equal(body?.model, "short");
  assert.ok(["5", "8"].includes(String(body.duration)) && ["480p", "720p"].includes(body.resolution), by + " sends sizes the wired model lists: " + JSON.stringify(body));
  assert.ok(!("enable_prompt_expansion" in body) && !("polish" in body), by + " drops options the wired model doesn't take: " + JSON.stringify(body));
  assert.equal(body.quality, "draft");
  assert.equal(body.seed, 4);

  ({ body } = await send(clip("tvideo", { model: "short", duration: "20", resolution: "4k" })));
  assert.ok(["5", "8"].includes(String(body.duration)) && ["480p", "720p"].includes(body.resolution), by + " snaps sizes left from another typed model: " + JSON.stringify(body));

  for (const wired of [false, true]) {
    const r = await send(clip("ivideo", { model: wired ? "long" : "short" }, link("pic", "image", "clip", "image"), link("pic", "image", "clip", "endframe"),
      ...(wired ? [link("pick", "text", "clip", "model")] : [])));
    assert.equal(r.body?.model, "short");
    assert.ok(!("last_image" in r.body), by + " leaves out an end frame the model can't use");
    assert.ok(r.notes.some((m) => /end frame ignored/.test(m)), by + " says the end frame was ignored: " + r.notes.join(" | "));
  }
  if (library) assert.ok(used.includes("tvideo") && used.includes("ivideo"), "the library engine ran these steps");
  console.log("ok app player (" + by + ") fits sizes, options and the end frame to the model that runs");
}
console.log("check-wired-ports: OK");

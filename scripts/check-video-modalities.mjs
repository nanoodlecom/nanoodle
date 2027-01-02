#!/usr/bin/env node
// A saved graph or a model wire can select a model outside the picker.
// Exercise editor preflight, both real quotes and the exported app's public
// run path. The mock stops each allowed request at submission.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";
import { editorForSite } from "./lib/editor-runtime.mjs";
import { probeSite } from "./lib/probe-site.mjs";
import { calls, catalog, loadEngine, recordingFetch } from "./play-engine.mjs";

const site = probeSite();
const { editorVM, editorSource, videoRules } = editorForSite(site);
const row = (id, input, capabilities, parameters = {}, more = {}) => ({
  id, name: id, architecture: { modality: input + "->video", input_modalities: input.split("+") },
  capabilities, supported_parameters: { parameters }, pricing: { per_second: .1 }, ...more,
});
const source = { video_to_video: true, audio_input: true, image_to_video: false };
const words = { text_to_video: true, image_to_video: false, audio_input: false, video_to_video: false };
const multi = { text_to_video: true, image_to_video: true, video_to_video: true };
const kling = "kling-lipsync-a2v", text = "pruna-ai/p-video/text-to-video";
const portrait = "longcat-avatar-1.6", still = "pruna-ai/p-video/image-to-video";
catalog.chat = [{ id: "writer", capabilities: {} }];
catalog.video = [
  row(kling, "video+audio", source),
  row("veed/lipsync-v2", "", source, {}, { architecture: { input_modalities: ["video", "audio"] } }),
  row("3d-to-video", "image+video", multi, { videoUrl: { required: true } }),
  row("pruna-ai/p-video/edit", "text+image+video", multi, { task: { options: [{ value: "edit" }] } }),
  row(text, "text", words, { save_audio: { type: "boolean" } }), row(still, "image", { image_to_video: true, text_to_video: false }),
  row(portrait, "image+audio", { image_to_video: true, audio_input: true }),
  row("minimax/h3-max/recast", "text+video", { video_to_video: true }, {},
    { description: "Replace the main people in a video using 1–4 reference photos." }),
  row("unknown", "text", { text_to_video: true }),
  row("legacy", "text", words, {}, { i2v: true }),
  row("partial", "image", { image_to_video: true }),
  row("voice-mode", "text", words, { inputAudio: {} }),
  row("source-mode", "text", words, { input: { aliases: ["videoDataUrl"] } }),
  row("mixed", "text", words, {}, { architecture: { modality: "text->video", input_modalities: ["text", "image"] } }),
  row("extra", "text", words, { conditioning: { aliases: ["photo"] } }),
  row("alternate", "text", words, { mode: { options: [{ value: "reference-to-video" }] } }),
  row("priced", "text", words, {}, { pricing: { per_second: .1, included_reference_images: 2 } }),
  row("reference-to-video", "text", words),
];

const graph = { nodes: [], links: [] }, catalogs = {};
const byId = id => graph.nodes.find(n => n.id === id);
const NODE_TYPES = Object.fromEntries([
  ["tvideo", "Text→Video", "t2v"], ["ivideo", "Image→Video", "i2v"],
  ["vedit", "Video edit", "v2v"], ["lipsync", "Avatar / lipsync", "avatar"],
].map(([type, title, modelFilter]) => [type, { title, modelFilter, modelKind: "video" }]));
const prices = editorSource.slice(editorSource.indexOf("function inputVideoSecondRate("), editorSource.indexOf("// chat: $ per 1M tokens"));
const constants = ["_num", "portIdx", "REF_PORT_RE", "wiredStep"].map(name =>
  editorSource.match(new RegExp("^const " + name + " = .+$", "m"))[0]).join("\n");
const E = editorVM(["normVideo", "avatarAudioMax", "passesFilter", "misplacedModel", "plannedModel",
  "effectiveModelFields", "wiredFieldValue", "withEffectiveModel", "withVideoJob", "avatarAudioEstSeconds",
  "avatarClampSecs", "videoSettingDefault", "videoDefaultFields", "videoAudioOn", "pickDur", "pickByRes", "pickObjByRes",
  "videoLoraOn", "videoPriceFields", "pricingMultiplier", "nodeUnitUsd", "runGroup", "malformedNodeRecordError", "ancestors", "cardProblem", "stepProblem"], {
  graph, byId, NODE_TYPES, t: String, EST: { videoFps: 30 }, catItem: (kind, id) => catalogs[kind]?.find(m => m.id === id),
  inputVideoMeasuredSecs: () => null, avatarMeasuredSecs: () => 4, applyVideoQuotePricing: (_id, price) => price,
  openedLink: () => "", quietWire: () => false, liveNodeLabel: n => ({ name: n.type }),
  CTX: {}, getKey: () => "fixture", seedRuns: new Set(), declaresWireInput: () => true, declaresWireOutput: () => true, unconditionalInputConflict: () => "",
  pendingVideoPort: () => false, optNode: () => false, refusedWire: () => "", runningNodes: new Set(),
  lockRunIds: () => assert.fail("editor proceeded past preflight"), setStatus(n, status, msg) { if (status === "error") n.error = msg; },
}, [constants, prices, videoRules].join("\n"));
catalogs.video = catalog.video.map(E.normVideo);

function player(engine, unavailable) {
  return loadEngine(ctx => {
    Object.assign(ctx, { AbortController, AbortSignal, URLSearchParams, structuredClone, NanoodleEngine: engine });
    ctx.fetch = async (url, options) => {
      const response = await recordingFetch(url, options);
      if (String(url).includes("/video-models") && unavailable?.()) {
        response.json = async () => ({ data: [] });
        response.text = async () => JSON.stringify(await response.json());
      }
      if (!String(url).endsWith("/generate-video")) return response;
      return { ...response, ok: false, status: 400, text: async () => "mock submission" };
    };
  }, { site, prepareRuntime: code => code.replace("return { mount, runGraph,",
    "return { mount, runGraph, quote(graph){STATE={graph}; return nodeUnitUsdPlay(graph.byId('v'));},") });
}
const app = player();

function workflow(type, model, wire, unrelated) {
  const nodes = [{ id: "v", type, fields: { model, prompt: "Soft rain" } }], links = [];
  const add = (port, kind, fields) => {
    nodes.push({ id: port, type: kind, fields });
    links.push({ id: port, from: { node: port, port: kind === "text" ? "text" : port }, to: { node: "v", port } });
  };
  if (wire) add("model", "text", { text: wire });
  if (type === "vedit") add("video", "vupload", { url: "https://fixture.example/clip.mp4", duration: 4 });
  if (type === "lipsync" || type === "vedit" && model === kling) add("audio", "aupload", { url: "https://fixture.example/sample.wav", duration: 4 });
  if (type === "lipsync" || type === "ivideo") add("image", "upload", { image: "https://fixture.example/pic.png" });
  if (unrelated) nodes.push({ id: "other", type: "llm", fields: { model: "writer", prompt: "independent" } });
  return { v: 1, nodes, links };
}
const clip = /needs a video.*Video edit/, noFrame = /takes text only.*Text→Video/;
for (const [type, saved, wire, reason] of [
  ["lipsync", kling, "", clip], ["lipsync", portrait, "veed/lipsync-v2", clip], ["lipsync", "3d-to-video", "", clip],
  ["tvideo", still, "", /needs a picture/], ["tvideo", portrait, "", /needs a sound/],
  ["ivideo", portrait, "", /needs a sound/], ["vedit", portrait, "", /needs a sound/],
  ["vedit", "minimax/h3-max/recast", "", /needs a reference picture/],
  ["vedit", text, "", noFrame], ["lipsync", text, "", noFrame],
  ["ivideo", text, "", noFrame], ["ivideo", still, text, noFrame],
  ["ivideo", "pruna-ai/p-video/edit", "", clip], ["tvideo", "pruna-ai/p-video/edit", "", clip],
]) {
  const data = workflow(type, saved, wire, true);
  Object.assign(graph, data);
  assert.equal(E.nodeUnitUsd(byId("v")), null, "editor priced " + (wire || saved));
  await E.runGroup(["v", "other"]);
  assert.match(byId("v").error, reason);
  assert.match(byId("other").error, reason, "editor must also stop the unrelated writer");
  const g = app.materialize(data);
  assert.equal(await app.quote(g), null, "player priced " + (wire || saved));
  calls.length = 0;
  await assert.rejects(app.runGraph(g), reason);
  assert.equal(calls.filter(c => c.body).length, 0, "player posted before reporting the incompatible model");
}

for (const [type, saved, wire, keys] of [
  ["vedit", "source-mode", "", ["videoUrl"]], ["lipsync", "voice-mode", "", ["audioUrl"]],
  ["vedit", kling, "", ["audioUrl", "videoUrl"]], ["lipsync", kling, portrait, ["audioUrl", "imageDataUrl"]],
  ["tvideo", "partial", "", []], ["tvideo", text, "", []], ["ivideo", text, still, ["imageDataUrl"]],
  ...["unknown", "legacy", "mixed", "extra", "alternate", "priced", "reference-to-video"].map(id => ["ivideo", id, "", ["imageDataUrl"]]),
]) {
  const data = workflow(type, saved, wire, false);
  Object.assign(graph, data);
  assert.equal(E.misplacedModel(E.plannedModel(byId("v"))), "");
  assert.ok(E.nodeUnitUsd(byId("v")) > 0, "editor omitted price for " + (wire || saved));
  const g = app.materialize(data);
  assert.ok(await app.quote(g) > 0, "player omitted price for " + (wire || saved));
  calls.length = 0;
  const errors = [];
  await app.runGraph(g, { onStatus(id, state, note) { if (state === "error") errors.push(note); } });
  const bodies = calls.filter(c => c.url.endsWith("/generate-video")).map(c => c.body);
  assert.equal(bodies.length, 1, "expected one request for " + (wire || saved) + " " + errors.join(" "));
  assert.equal(bodies[0].model, wire || saved);
  assert.deepEqual(["audioUrl", "imageDataUrl", "videoUrl"].filter(key => bodies[0][key]), keys);
}
// The catalog can recover during dimension and wire lookups, after the
// main checks. Count lookups on a miss, then make just the last one work.
const window = {};
const inline = readFileSync(join(site, "play.html"), "utf8").match(/<script id="njs-engine"[^>]*>([\s\S]*?)<\/script>/)[1];
vm.runInNewContext(inline, { window, URL, AbortController, AbortSignal, TextEncoder, TextDecoder,
  crypto, performance, structuredClone, atob, btoa, setTimeout, clearTimeout });
assert.ok(window.NanoodleEngine?.RUNNERS?.ivideo);
for (const engine of [null, window.NanoodleEngine]) {
  for (const [type, model] of [["ivideo", text], ["lipsync", kling], ["vedit", text]]) {
    let lookups = 0;
    const missing = player(engine, () => { lookups++; return true; });
    calls.length = 0;
    await missing.runGraph(missing.materialize(workflow(type, model)));
    assert.equal(calls.filter(c => c.body).length, 1, "an unavailable list alone must not reject " + type);
    assert.ok(lookups > 0);
    const recovered = player(engine, () => --lookups > 0);
    calls.length = 0;
    await recovered.runGraph(recovered.materialize(workflow(type, model)));
    assert.equal(calls.filter(c => c.body).length, 0, "late catalog allowed " + type + " delegated=" + !!engine);
  }
}
console.log("✓ Video input compatibility — editor and player preflight, prices, saved and wired models, request media");

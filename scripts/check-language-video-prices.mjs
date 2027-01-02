// The editor and the exported app must use the wired clip, even after switching models.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { pagePrices } from "./executors/estimates.mjs";
import { videoRuleConstants } from "./lib/editor-vm.mjs";

const root = resolve(import.meta.dirname, "..");
const row = (id, pricing, parameters = {}) => ({ id, pricing, supported_parameters: { parameters } });
const dub = row("veed/dubbing", { pricePerSecond: 0.11, maxSeconds: 600 });
const pro = row("veed/dubbing/pro", { pricePerSecond: 0.18, maxSeconds: 600 });
const reframe = row("veed/reframe", { pricePerMinute: 0.5, maxSeconds: 600 });
const translator = row("ai-video-editor/video-translator", { pricePerMinute: 0.425, maxMinutes: 120 });
const captioner = row("ai-video-editor/video-captioner", { pricePerMinute: 0.08, maxMinutes: 120 });
const subtitles = row("veed/subtitles", {
  unit: "USD/input_video_second", base_price_per_minute: 0.1, minimum_billable_seconds: 60,
  maximum_billable_seconds: 600, above_1080p_multiplier: 2, dynamic_preset_multiplier: 2, translation_surcharge_per_minute: 0.2,
}, { preset: { default: "simple", options: [{ value: "simple", label: "simple" }, { value: "glass", label: "glass (dynamic, 2x)" }] } });
const cases = [
  [dub, 8.1, 0.99], [pro, 8.1, 1.62], [dub, null, null], [pro, 600.1, null],
  [reframe, 60.1, 0.50], [reframe, 60.5, 1], [translator, 60.1, 0.85], [translator, 7201, null], [captioner, 7201, 9.6],
  [subtitles, 123, 0.41], [subtitles, 123, 1.23, { resolution: "4k" }, { preset: "glass", translation_language: "es" }],
  [subtitles, 60.1, 61 * 0.1 / 60, { width: 1080, height: 1920 }], [subtitles, 600.1, null],
].map(([model, duration, usd, size, modelOpts]) => {
  const clip = { id: "clip", type: "vupload", fields: { video: "blob:clip", duration, ...size } };
  const edit = { id: "v", type: "vedit", fields: { model: model.id, duration: "3", modelOpts } };
  const links = [{ from: { node: "clip", port: "video" }, to: { node: "v", port: "video" } }];
  return { graph: { nodes: [clip, edit], links }, model, usd };
});

for (const [page, name] of [["editor", "index.html"], ["player", "play.html"]]) {
  const prices = await pagePrices(root, page, cases);
  for (const [i, { usd, error }] of prices.entries()) {
    assert.ifError(error);
    const expected = cases[i].usd;
    assert.ok(usd === expected || (usd != null && expected != null && Math.abs(usd - expected) < 1e-9), page + " " + i);
  }
  // One metadata event gives both dimensions and duration, overriding stale source settings.
  const src = readFileSync(resolve(root, name), "utf8");
  const block = src.slice(src.indexOf("const EST = {"), src.indexOf(page === "editor" ? "const fmtUsd =" : "let _runCostToken =", src.indexOf("const EST = {")));
  const media = src.slice(src.lastIndexOf("function cleanVoiceMediaSeconds("), src.lastIndexOf("async function cleanVoiceRun("));
  let opened = 0;
  const ctx = {
    NODE_TYPES: {}, graph: { nodes: [] }, refreshRunEstimate() {}, refreshRunCost() {}, setTimeout() {},
    document: { createElement: () => ({
      videoWidth: 1920, videoHeight: 1080, duration: 123, removeAttribute() {}, load() {},
      set src(url) { assert.equal(url, "blob:clip"); opened++; this.onloadedmetadata(); },
    }) },
  };
  const api = runInNewContext(videoRuleConstants + block + media + "\n;({inputVideoFieldsForNode,videoUnitUsd,videoSourceFloor})", ctx);
  const { graph } = cases.find(c => c.model === subtitles);
  const [clip, edit] = graph.nodes;
  clip.fields = { video: "blob:clip", duration: 5, resolution: "4k" };
  const fields = () => api.inputVideoFieldsForNode(subtitles.pricing, edit.fields, edit, graph);
  fields();
  await Promise.resolve();
  const price = api.videoUnitUsd(subtitles.pricing, fields(), false, true, "v2v", { params: subtitles.supported_parameters.parameters });
  assert.ok(Math.abs(price - 0.205) < 1e-9, page + " measured size and duration");
  assert.equal(opened, 1);
  assert.equal(api.videoSourceFloor(subtitles.pricing, {}, subtitles.id, subtitles), 0.10);
  clip.fields = { video: "blob:clip", duration: 123 };
}
console.log("Editor and player use source durations, subtitle tiers and measured video sizes.");

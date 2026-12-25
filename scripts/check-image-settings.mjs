#!/usr/bin/env node
/**
 * The table of picture settings that NanoGPT's model list leaves out (scripts/lib/image-settings.js): every row can be read, no row
 * offers what is left out on purpose, every label is translated, and the script that writes it takes over what it should.
 * What the cards do with it is in check-image-steps.mjs.
 */
import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
import { buildTable } from "./gen-image-settings.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8"), source = read("./lib/image-settings.js");
const lib = vm.runInNewContext(source + "; ({ table: MORE_IMAGE_SETTINGS, of: moreImageSettings, cost: imageSettingCost, fit: fitImageOpts })");
const PLAY = read("../play.html"), plain = (x) => JSON.parse(JSON.stringify(x));

// Choices that are names or numbers, the same in every language. Any other word needs its translations.
const NAMES = /^([\d.:]+(-pro)?|jpe?g|png|webp|xhigh|max|inferno|turbo|Kodak Film|Hard Flash|Hazy Dreamy|Rough Realism)$/;
const ids = Object.values(lib.table).flatMap((x) => x.split(" "));
assert.equal(new Set(ids).size, ids.length, "a model is in one row only");
assert(ids.length > 100, "the table is filled");
for (const id of ids) for (const [key, d] of Object.entries(lib.of(id))) {
  const what = `${id}: ${key}`;
  assert(!/safety|token|_url|url$|lora|^seed$|webhook|sync/i.test(key), what + " must not be offered");
  assert(/^[A-Z][^_]*$/.test(d.label), `${what} has a plain label, not ${d.label}`);
  for (const text of [d.label, d.description].filter(Boolean)) assert(inAllLanguages(text), `"${text}" is not in all five languages`);
  if (d.type !== "text") assert(PLAY.includes(`  ${JSON.stringify(d.label)}:{es:`), `"${d.label}" is not in the player's table: it names the setting when a wire brings a text that doesn't fit`);
  if (d.type === "select") {
    const values = d.options.map((o) => o.value);
    assert(values.length > 1 && new Set(values).size === values.length && values.every((v) => typeof v === typeof values.at(-1) && !/[*?$|=#]/.test(v)), what + ": " + values);
    for (const { label } of d.options) assert(NAMES.test(label) || inAllLanguages(label), `${what}: the choice "${label}" is not in all five languages`);
    assert(d.default === undefined ? values[0] === "" : values.includes(d.default) && !values.includes(""), `${what} starts on ${d.default}`);
  } else if (d.type === "integer" || d.type === "number") assert(d.min < d.max && d.step > 0 && (d.default === undefined || d.default >= d.min && d.default <= d.max), what + ": " + JSON.stringify(d));
  else assert(d.type === "text" || d.type === "boolean" && typeof d.default === "boolean", what + ": " + JSON.stringify(d));
  for (const [on, only] of Object.entries(d.showWhen || {})) {
    const by = lib.of(id)[on];
    assert(on === "size" || by && only.every((v) => by.type === "boolean" ? /^(true|false)$/.test(v) : by.options.some((o) => String(o.value) === v)), `${what} waits for ${on} = ${only}`);
  }
  for (const v of Object.keys(d.cost || {})) assert(d.type === "boolean" ? v === "true" : d.options.some((o) => String(o.value) === v), `${what} has a price for ${v}`);
}

// What the settings do to a price.
const cost = (id, opts) => plain(lib.cost(id, opts));
assert.deepEqual(cost("flux-kontext", {}), { times: 1, plus: 0, more: false });
assert.deepEqual(cost("flux-kontext", { kontext_max_mode: true }), { times: 2, plus: 0, more: false });
assert.deepEqual(cost("krea/v3/lora", { reasoning_level: "high" }), { times: 1, plus: 0.04, more: false });
assert.deepEqual(cost("ideogram/vector", { quality: "high" }), { times: 1.25, plus: 0, more: true });
for (const [level, more] of [["low", false], ["medium", false], ["high", true]]) assert.equal(cost("ideogram/v4.6", { quality: level }).more, more, level);
for (const [mp, more] of [[2, false], ["4", false], [5, true]]) assert.equal(cost("clarity-ai-pro-upscaler", { target_megapixels: mp }).more, more, String(mp));

// Conditions the public list states in words only. The two stops of the Upscaler are numbers.
{ const q = plain(lib.of("ideogram/v4.6")); assert.deepEqual([q.quality.options.map((o) => o.value), q.background.showWhen, q.edit_precision.showWhen], [["low", "medium", "high"], { edit_precision: ["regular"] }, { size: ["auto"] }]); }
assert.equal(lib.of("luma/agent/uni-1/v1").enable_web_search.only, "-");
assert.deepEqual(plain(lib.of("Upscaler")).upscaling_resize.options.map((o) => o.value), [2, 4]);

// Another model gets a value it takes, in its own type, and no half steps where it counts whole ones.
{ const whole = { type: "integer", min: 1, max: 4 }, fit = (v, d) => plain(lib.fit({ f: v }, { f: d }, "scale")).f;
  assert.deepEqual([fit(2.5, whole), fit("3", whole), fit(5, whole), fit("", whole), fit(2.5, { ...whole, type: "number" }), fit(2, { options: [{ value: "2" }] }), fit(true, { type: "boolean" })], [undefined, 3, undefined, undefined, 2.5, "2", true]); }

// Both pages: what the model list declares wins, and a plain number there is a limit.
for (const page of ["index.html", "play.html"]) {
  const html = read("../" + page), from = html.indexOf("function imageParams("), to = html.indexOf("// The largest picture a model takes", from);
  const params = vm.runInNewContext(source + html.slice(from, to) + "; imageParams"), of = (sp, id) => plain(params(sp, id));
  assert.deepEqual(Object.keys(of({ guidance_scale: { min: 1, max: 9 } }, "flux-kontext")), ["kontext_max_mode"], page + ": a declared setting is not offered twice");
  assert.deepEqual(of({ kontext_max_mode: ["a", "b"] }, "flux-kontext").kontext_max_mode.options.length, 3, page + ": the declared choices win");
  assert.equal(of({ max_images: 1 }, "bytedance/seedream-v5.5/layer-decomposition").max_images.default, 30, page);
  assert.deepEqual(of(undefined, "no/such-model"), {}, page);
}

// The script: only models of the API's list, only what that list doesn't declare, and only names that are taken over.
const model = (id, sp = {}, picture = false) => ({ id, supported_parameters: sp, capabilities: { image_to_image: picture } });
const entry = (id, additionalParams) => ({ model: id, additionalParams });
const steps = { type: "number", min: 1, max: 50, step: 1, default: 20 }, strength = { type: "number", min: 0, max: 1, step: 0.05, default: 0.8 };
const files = { type: "select", options: [{ value: "jpeg" }, { value: "png" }], default: "png" }, safety = { type: "switch", default: true };
assert.deepEqual(buildTable({ models: { image: [
  entry("wavespeed-ai/a", { num_inference_steps: steps, enable_safety_checker: safety, seed: { type: "number" }, strength }), entry("b", { num_inference_steps: steps }),
  entry("declares", { num_inference_steps: steps, output_format: files }), entry("hidden", { num_inference_steps: steps, brand_new: files }), entry("edits", { strength, output_format: files, mode: { type: "select", options: [{ value: "one" }], default: "one" } }),
] } }, { data: [model("a"), model("b"), model("declares", { num_inference_steps: { min: 1, max: 9 } }), model("edits", { output_format: false }, true)] }), [
  ["num_inference_steps=1..50@20", "a b"], ["output_format=jpeg|*png", "declares"], ["+strength=0..1/0.05@0.8;output_format=jpeg|*png", "edits"]]);
{ const unknown = new Set(); buildTable({ models: { image: [entry("a", { brand_new: files, enable_safety_checker: safety, lora_url_1: files })] } }, { data: [model("a")] }, unknown); assert.deepEqual([...unknown], ["brand_new"], "a new name is reported, not taken over"); }
assert.throws(() => buildTable({ models: { image: [entry("a", { stylize: { type: "number" } })] } }, { data: [model("a")] }), /can't write/);
console.log(`✓ check-image-settings: ${Object.keys(lib.table).length} rows, ${ids.length} models`);

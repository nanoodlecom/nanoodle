#!/usr/bin/env node
// Test the independent price checks offline. No browser, SDK checkout or key.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { differences } from "./executors/contract.mjs";
import { checkPrices, estimateCases, pagePrices } from "./executors/estimates.mjs";
import { catalogUrl, checkProvider, readVideoTerms, reviewedVideo } from "./executors/provider.mjs";
import { markdown } from "./executors/summary.mjs";
import { formatIndex, reviewInventory, videoInventory } from "./executors/video-inventory.mjs";
import { priceInventory, videoPrices } from "./executors/video-prices.mjs";

const tables = reviewedVideo(), standard = "bytedance/seedance-2.6", flash = standard + "-flash";
const rows = Object.values(tables);
const catalog = data => async (url, options) => {
  assert.equal(url, "https://api.nano-gpt.com/api/v1/video-models");
  assert.equal(options.method ?? "GET", "GET");
  assert.equal(options.body, undefined);
  assert.deepEqual(Object.keys(options.headers), ["User-Agent"]);
  assert.equal(options.redirect, "error");
  assert.equal(options.cache, "no-cache");
  assert(options.signal instanceof AbortSignal);
  return Response.json({ data, meta: { count: data.length } });
};
assert.equal(new URL(catalogUrl).protocol, "https:");
assert.equal(rows.length, 14);
const translated = structuredClone(rows.reverse());
translated.find(m => m.id === standard).supported_parameters.parameters.resolution.options[0].label = "HD";
translated.push({ id: "unrelated", pricing: { currency: "USD", unit: "clip" } });
assert.deepEqual(await readVideoTerms(tables, catalog(translated)), tables);
assert.deepEqual(await readVideoTerms({}, catalog(rows)), tables, "recognize new entries by their pricing rules");
await assert.rejects(readVideoTerms(tables, catalog([...rows, rows[0]])), /Duplicate/);
await assert.rejects(readVideoTerms(tables, catalog([null])), /Invalid video model/);
await assert.rejects(readVideoTerms(tables, catalog([])), /incomplete/);
for (const partial of [{ meta: undefined }, { meta: { count: 1000 } }, { meta: { count: rows.length, total: 250 } },
  { meta: { count: rows.length, has_more: true } }, { links: { next: "https://example.invalid/" } },
  { has_more: true }, { next_cursor: "abc" }, { pagination: { next: 2 } }]) {
  await assert.rejects(readVideoTerms(tables, () => Response.json({ data: rows, meta: { count: rows.length }, ...partial })),
    /incomplete/);
}
await assert.rejects(readVideoTerms(tables, () => new Response("x".repeat(2 ** 21 + 1))), /file too large/);
await assert.rejects(readVideoTerms(tables, () => new Response("", { status: 302 })), /HTTP 302/);

// Every model contributes to the change index. Keep unreviewed additions
// visible without assigning them an invented price or running a generation.
const indexText = readFileSync(new URL("./executors/video-index.json", import.meta.url), "utf8");
const index = JSON.parse(indexText);
assert.equal(formatIndex(index), indexText);
const retained = Object.fromEntries(Object.keys(tables).map(id => {
  const { text, ...terms } = index[id];
  assert.match(text.description, /^sha256-[\w-]{43}$/);
  return [id, terms];
}));
assert.deepEqual(videoInventory(rows), retained, "the selected public terms also appear in the catalog index");
let reviewed;
await readVideoTerms(tables, catalog(translated), snapshot => { reviewed = reviewInventory(snapshot, undefined, retained); });
assert.equal(reviewed.models, rows.length + 1);
assert.deepEqual(reviewed.changes.map(change => change.path).sort(), ["videoCatalog." + standard + ".text", "videoCatalog.unrelated"].sort());
assert.deepEqual(reviewed.snapshot[standard].text, { parameters: { resolution: { optionLabels: { 0: "HD" } } } });

// A limit can be specified only in prose, and the same option value can
// stop accepting a text wire after a label change. Neither edits a rate.
const named = structuredClone(rows);
const original = named.find(r => r.id === standard);
Object.assign(original, { description: "Audio up to 30 seconds", tags: ["avatar"], category: "avatars" });
const res = original.supported_parameters.parameters.resolution;
Object.assign(res, { label: "Resolution", description: "Pick a resolution" });
res.options[1].label = "Detailed";
let firstText, secondText;
assert.deepEqual(await readVideoTerms(tables, catalog(named), s => { firstText = reviewInventory(s, null, retained); }), tables);
Object.assign(original, { description: "Audio up to 4 seconds", tags: ["video-edit"], category: "editing" });
Object.assign(res, { label: "LoRA Resolution", description: "Used only for LoRA" });
res.options[1].label = "Sharp";
assert.deepEqual(await readVideoTerms(tables, catalog(named), s => { secondText = reviewInventory(s, firstText, firstText.snapshot); }), tables);
assert.deepEqual(secondText.changes, secondText.duringRun);
assert.deepEqual([...new Set(secondText.changes.map(c => c.path))].sort(), [
  "category", "tags", "description", "parameters.resolution.label", "parameters.resolution.description",
  "parameters.resolution.optionLabels.1",
].map(key => "videoCatalog." + standard + ".text." + key).sort());
assert(!JSON.stringify(secondText).includes("Audio up to"));
original.created = 42;
res.options[1].description = "Display copy";
await readVideoTerms(tables, catalog(named), s => assert.deepEqual(s, secondText.snapshot));
const extra = translated.at(-1);
extra.pricing.unit = "second";
extra.reference_images = { max_edge: 5760 };
extra.supported_qualities = ["draft", "full"];
extra.new_output = { type: "audio" };
extra.supported_parameters = { parameters: { length: { type: "integer", min: 3 } } };
let later;
await readVideoTerms(tables, catalog(translated), snapshot => { later = reviewInventory(snapshot, reviewed, retained); });
assert.deepEqual(later.snapshot.unrelated.other, {
  reference_images: { max_edge: 5760 }, supported_qualities: ["draft", "full"], new_output: { type: "audio" },
});
const revised = structuredClone(translated);
revised.at(-1).reference_images.max_edge = 8192;
revised.at(-1).supported_qualities.reverse();
delete revised.at(-1).new_output;
let changedFields;
await readVideoTerms(tables, catalog(revised), snapshot => { changedFields = differences("catalog", later.snapshot, snapshot); });
for (const key of ["reference_images.max_edge", "supported_qualities", "new_output"]) {
  assert(changedFields.some(change => change.path.startsWith("catalog.unrelated.other." + key)), key);
}
assert(later.duringRun.some(change => change.path.endsWith(".unrelated.pricing.unit")));
assert(later.duringRun.some(change => change.path.endsWith(".unrelated.parameters")));
const options = { type: "integer", min: 3, options: Array.from({ length: 20 }, (_, i) => ({ value: i })) };
extra.supported_parameters.parameters.length = options;
const one = videoInventory([extra]);
extra.supported_parameters.parameters.length = { options: options.options, min: 3, type: "integer" };
assert.deepEqual(videoInventory([extra]), one);
options.options.reverse();
assert.notDeepEqual(videoInventory([extra]), one);

const failures = [];
const compare = area => (path, want, got) => differences(area + "." + path, want, got, failures);
assert.equal(await checkProvider(tables, compare("provider"), () => new Response("", { status: 503 })), null);
assert.match(failures.pop().after, /HTTP 503/);
const changed = reviewedVideo();
changed[standard].pricing.video_edit.per_second_by_resolution["720p"] = 0.50;
changed[standard].pricing.video_extend.billing = "new";
changed[standard].supported_parameters.parameters.resolution.options.push({ value: "8k" });
changed[standard].supported_parameters.defaults.duration = "7";
changed[standard].architecture.input_modalities.push("depth");
changed[standard].architecture.output_modalities.push("audio");
changed[standard].capabilities.audio_input = false;
changed[standard].supported_qualities = ["draft"];
changed[standard].supported_parameters.parameters.label = { type: "text", label: "Label" };
changed[standard].supported_parameters.defaults.description = "clip";
delete changed[flash];
const added = standard + "-new";
changed[added] = { ...changed[standard], id: added };
await checkProvider(tables, compare("provider"), catalog(Object.values(changed)));
for (const suffix of ["pricing.video_edit.per_second_by_resolution.720p", "pricing.video_extend.billing",
  "supported_parameters.parameters.resolution.options[3]", "supported_parameters.defaults.duration",
  "architecture.input_modalities", "architecture.output_modalities", "capabilities.audio_input",
  "supported_qualities", "supported_parameters.parameters.label", "supported_parameters.defaults.description"]) {
  assert(failures.some(f => f.path === "provider.video." + standard + "." + suffix), suffix);
}
assert(failures.some(f => f.path === "provider.video." + flash && f.change === "removed"));
assert(failures.some(f => f.path === "provider.video." + added && f.change === "added"));

const cases = Array.from(videoPrices(tables)), byId = new Map(cases.map(row => [row.id, row]));
const inventory = priceInventory(cases);
assert.equal(byId.size, 38458);
assert.deepEqual(Object.keys(inventory).sort(), Object.keys(tables).sort());
assert.throws(() => priceInventory([cases[0], cases[0]]), /Duplicate/);
assert.notDeepEqual(priceInventory(cases.slice(1)), inventory);
assert.throws(() => Array.from(videoPrices({ [added]: changed[added] })), /Unreviewed/);
const partial = reviewedVideo();
delete partial[standard].pricing.video_edit.per_second_by_resolution["720p"];
assert.throws(() => Array.from(videoPrices(partial)), /Missing/);

function quote(id, usd) {
  const row = byId.get(id);
  assert(row, id);
  assert.deepEqual(row.expected, { usd, basis: usd === null ? null : "catalog" }, id);
  return row;
}
const voice = quote(standard + "/talking-avatar/1080p/audio-8.15", 3.42);
quote(standard + "/talking-avatar/720p/audio-4", 1.52);
quote(standard + "/talking-avatar/720p/audio-4.00025", 1.90);
quote(flash + "/talking-avatar/720p/audio-0.25", 0.64);
quote(flash + "/talking-avatar/1080p/audio-120.125", 19.20);
assert.deepEqual(byId.get(flash + "/talking-avatar/720p/audio-null").expected, { usd: 0.80, basis: "guess" });
assert.equal(voice.graph.nodes[0].fields.duration, "7");
const wav = Buffer.from(voice.graph.nodes[0].fields.audio.split(",")[1], "base64");
assert.equal(wav.readUInt32LE(40) / wav.readUInt32LE(28), 8.15);

// Replay a real catalog change without changing the checked-in prices. A
// second quote for the same ID must use its new rate, even within one batch.
const repriced = reviewedVideo();
repriced[standard].pricing.talking_avatar.per_second_by_resolution["720p"] = 0.46;
repriced[flash].pricing.talking_avatar.per_second_by_resolution["720p"] = 0.19;
const alerts = [];
await checkProvider(tables, (key, a, b) => differences(key, a, b, alerts), catalog(Object.values(repriced)));
assert.deepEqual(alerts.map(row => row.path).sort(), [standard, flash].map(id =>
  "video." + id + ".pricing.talking_avatar.per_second_by_resolution.720p").sort());
const other = quote(flash + "/talking-avatar/720p/audio-8.15", 1.44);
const updated = new Map(Array.from(videoPrices(repriced), row => [row.id, row]));
const sequence = [voice, updated.get(voice.id), voice, other, updated.get(other.id), other];
assert.deepEqual(sequence.map(row => row.expected.usd), [3.42, 4.14, 3.42, 1.44, 1.71, 1.44]);
for (const name of ["editor", "player"]) {
  const result = await pagePrices(fileURLToPath(new URL("../", import.meta.url)), name, sequence);
  assert.deepEqual(checkPrices(name, sequence, result, compare("avatar")), { pass: sequence.length, fail: 0 });
}
const newTerms = reviewedVideo();
newTerms[standard].pricing.talking_avatar.billing = "floor(audio)";
assert.throws(() => Array.from(videoPrices(newTerms)), /Review talking avatar/);


const example = quote(flash + "/video-extend/720p/new-10/source-5", 1.615);
quote(standard + "/video-extend/720p/new-30/source-31", 13.8);
quote(standard + "/reference-to-video/720p/new-5/source-9.1", 3.45);
quote(flash + "/reference-to-video/720p/new-5/source-9.1", 1.425);
quote(flash + "/reference-to-video/720p/new-5/source-1", 0.855);
quote(standard + "/reference-to-video/4k/new-30/source-30", 55.2);
quote(standard + "/reference-to-video/720p/new-5/source-30.25", null);
quote(flash + "/reference-to-video/720p/new-5/source-null", null);
quote(standard + "/reference-to-video/720p/new-5/source-9.1/extra-reference", null);
quote(standard + "/video-edit/720p/new-10/source-5.1", 2.76);
quote(standard + "/motion-control/4k/new-4/source-5", null);
quote("bytedance/seedance-2.5/video-edit/720p/new-5/source-10", 3.3);
quote("bytedance/seedance-2.5-turbo/edit/720p/new-5/source-10", 1.95);
quote("bytedance/seedance-2.5/video-extend/720p/new-5/source-10", null);
quote("bytedance/seedance-2.5/edit/720p/new-5/source-10", 3.3);
quote("bytedance/seedance-2.5-turbo/720p/new-5/source-10", 1.95);
assert.deepEqual(byId.get("bytedance/seedance-2.5/video-edit/720p/new-5/source-5.1").expected, { usd: 2.222, basis: "guess" });
quote("bytedance/seedance-2.5-flash/video-edit/720p/new-10/source-5.1", null);
quote("bytedance/seedance-2.5-flash/video-extend/720p/new-10/source-1", 2.55);
quote("bytedance-seedance-2-0-video-edit-turbo/720p/new-5/source-10", 1.425);
quote("bytedance-seedance-2-0-video-edit-turbo/1080p/new-15/source-1", 1.875);
quote("bytedance-seedance-2-0-mini-video-edit/standard/1080p/new-5/source-1", 1.3125);
quote("bytedance-seedance-2-0-mini-video-edit/turbo/720p/new-5/source-1", 0.57);
quote("kandinsky/video-sr-2.0/1080p/source-9.1", 0.4);
const unavailable = quote("kandinsky/video-sr-2.0/1080p/source-120.01", null);
quote("depth-pro-2/video/source-120.01", 1.2);
quote("bytedance/dreamactor-v2/source-30.25", null);
quote("sand-ai/magi-2.5/video-edit/source-5.1", 0.6);
quote("sand-ai/magi-2.5/video-extend/new-10/source-5.1", 1);

// Four implementations agreeing on exactly the same wrong quote must fail
// independently, including the previous $1.90 result for this extension.
const surfaces = {};
for (const name of ["js", "py", "editor", "player"]) {
  const check = compare("estimates");
  assert.equal(checkPrices(name, [voice], [{ usd: 1.90, basis: "catalog" }], check).fail, 1);
  surfaces[name] = checkPrices(name, [example], [{ usd: 1.90, basis: "catalog" }], check);
  assert.deepEqual(surfaces[name], { pass: 0, fail: 1 });
  assert(failures.some(f => f.path === "estimates." + name + "." + example.id + ".usd"));
  assert.equal(checkPrices(name, [example], [{ usd: 1.615 + 1e-15, basis: "catalog" }], check).pass, 1);
  assert.equal(checkPrices(name, [unavailable], [unavailable.expected], check).pass, 1);
  for (const usd of [false, 0, undefined, NaN, Infinity, "0"]) {
    assert.equal(checkPrices(name, [unavailable], [{ usd, basis: null }], check).fail, 1);
  }
  assert.equal(checkPrices(name, [example], [], check).fail, 1);
}
assert.equal(checkPrices("js", [example], [{ usd: 1.615, basis: "guess" }], compare("estimates")).fail, 1);
const summary = markdown({ ok: false, changes: [], revisions: {}, counts: {}, failures,
  provider: tables, videoCatalog: later, estimates: { shared: 1, sourceVideo: cases.length, surfaces } });
assert.match(summary, /Provider specifications/);
assert.match(summary, /Price forecasts/);
assert.match(summary, /Catalog changes during verification/);
assert.match(summary, /38458/);
assert.match(summary, /Rust has no estimator/);

// Changing coverage or rewiring an intermediate step must change the review
// digest. Editing a note alone must not.
const dir = mkdtempSync(join(tmpdir(), "nanoodle-price-test-"));
try {
  const base = join(dir, "conformance/estimates");
  mkdirSync(base, { recursive: true });
  const step = { type: "vedit", fields: {}, usd: 1, basis: "catalog",
    wires: { video: { type: "trim", output: "video", fields: {}, wires: { video: "vupload" } } } };
  const group = { name: "trim", model: { id: "m" }, steps: [step] };
  const load = (entries = [group]) => {
    writeFileSync(join(base, "video.json"), JSON.stringify(entries));
    return estimateCases(dir);
  };
  const before = load();
  assert.equal(before.cases[0].graph.links.length, 2);
  step.note = "reviewed";
  assert.deepEqual(load(), before);
  step.wires.video.fields.start = 2;
  assert.notDeepEqual(load().groups, before.groups);
  assert.throws(() => load([group, group]), /duplicate/);
  step.usd = "1";
  assert.throws(() => load(), /Malformed/);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
console.log("Checked " + cases.length + " independent video price cases, catalog changes and shared errors on four surfaces.");

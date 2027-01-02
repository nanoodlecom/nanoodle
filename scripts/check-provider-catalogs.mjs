#!/usr/bin/env node
// Public list verification, including two reads during a run, entirely offline.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ENDPOINTS } from "./lib/model-endpoints.mjs";
import { readModels } from "./executors/provider.mjs";
import { catalogDifferences, differences, preview } from "./executors/contract.mjs";
import { catalogArea } from "./executors/report.mjs";
import { catalogKinds, checkCatalogs, formatCatalogs, reviewedChat, reviewedIndex } from "./executors/model-inventory.mjs";
import { formatIndex } from "./executors/video-inventory.mjs";
import { markdown } from "./executors/summary.mjs";

const indexText = readFileSync(new URL("./executors/model-index.json", import.meta.url), "utf8");
const index = JSON.parse(indexText);
assert.deepEqual(catalogKinds, ["chat", "image", "audio", "model3d", "decision"]);
assert.deepEqual(Object.keys(index), catalogKinds);
assert.equal(formatCatalogs(index), indexText);
const legacyText = readFileSync(new URL("./executors/chat-legacy.json", import.meta.url), "utf8");
const legacy = JSON.parse(legacyText);
assert.equal(formatIndex(legacy), legacyText);
assert.deepEqual(reviewedChat(), { ...index.chat, ...legacy });
assert.deepEqual(Object.keys(reviewedChat({ z: {}, a: {} }, { b: {} })), ["a", "b", "z"]);
assert.throws(() => reviewedChat({ z: {} }, { z: {} }), /both active and legacy lists: z/);
assert.throws(() => reviewedChat({}, []), /Invalid chat model index/);
assert.throws(() => reviewedChat(null, {}), /Invalid chat model index/);
for (const [kind, rows] of Object.entries(index)) {
  assert(Object.keys(rows).length > 0);
  for (const [id, entry] of Object.entries(rows)) {
    assert(id.trim() && entry.architecture && entry.pricing && entry.supported_parameters, id);
    assert(!("created" in entry));
    if (["image", "audio", "model3d"].includes(kind)) assert.match(entry.description, /^sha256-[\w-]{43}$/);
    else assert(!("description" in entry));
  }
}

const base = {
  chat: [{ id: "writer", supported_parameters: ["temperature", "tools"], providers: ["blue", "red"],
    sampling_parameters: { providers: [{ provider: "blue", constraints: { max: 1 } }, { provider: "red" }] } }],
  image: [{ id: "paint", supported_parameters: { size: { options: [{ label: "Big", value: 512 }] },
    defaults: { type: "ink", label: "real parameter", enabled: false } } }, { id: "retired" }],
  audio: [{ id: "speech", supported_parameters: { voices: ["A", "B"] }, pricing: { per_second: 0.02 } }],
  model3d: [{ id: "mesh", output_count: 1, output_formats: ["glb"], supported_parameters: {
    parameters: { style: { label: "Style", options: [{ description: "Details", value: "real" }] } }, defaults: { quality: 0 } } }],
  decision: [{ id: "writer", architecture: { input_modalities: ["text"], output_modalities: ["decisions"] },
    supported_endpoints: ["/v1/decisions"], decision_input: { image_input: false } }],
};

const calls = [], failures = [];
const reject = (...args) => failures.push(args);
const request = (rows, broken = {}) => async (url, options) => {
  const kind = catalogKinds.find(k => url === "https://api.nano-gpt.com" + ENDPOINTS[k]);
  assert(kind);
  assert.equal(options.method ?? "GET", "GET");
  assert.equal(options.redirect, "error");
  assert.equal(options.body, undefined);
  assert.deepEqual(Object.keys(options.headers), ["User-Agent"]);
  assert(options.signal instanceof AbortSignal);
  calls.push(kind);
  if (Object.hasOwn(broken, kind)) return broken[kind];
  const data = rows[kind], page = { object: "list", data };
  if (!["chat", "decision"].includes(kind)) page.meta = { count: data.length };
  return Response.json(page);
};

const { snapshot } = await checkCatalogs(reject, null, request(base), {});
assert.deepEqual(calls, catalogKinds);
assert.deepEqual(failures, []);
const same = structuredClone(base);
same.audio[0].created = 123;
same.image.reverse();
same.image[1].supported_parameters.size.options[0].label = "Large";
same.model3d[0].supported_parameters.parameters.style.options[0].description = "More details";
same.model3d[0].label = "Look";
same.chat[0].description = "Display copy";
same.chat[0].sampling_parameters.providers.reverse();
const first = await checkCatalogs(reject, null, request(same), snapshot);
assert.deepEqual(first.changes, []);
assert.deepEqual(first.snapshot, snapshot);
assert.deepEqual(JSON.parse(formatCatalogs(snapshot)), snapshot);

// A relisting must be visible even if its saved price is unchanged.
const relisted = structuredClone(base);
for (const [id, { pricing }] of Object.entries(legacy)) relisted.chat.push({ id, pricing });
const returned = await checkCatalogs(reject, null, request(relisted));
for (const id of Object.keys(legacy)) {
  const path = "modelCatalogs.chat." + id;
  assert.equal(returned.changes.find(d => d.path === path)?.change, "added", id);
}

// These fields look like display text. They can require a picture, select
// sound-effect settings, name an output or reorder the reference pictures.
const described = structuredClone(base);
Object.assign(described.image[0], { tags: ["text-to-image"], description: "One megapixel per block" });
Object.assign(described.audio[0], { name: "Music", category: "audio_music", description: "Generate music" });
described.model3d[0].description = "Returns a depth image";
described.model3d[0].supported_parameters.parameters.images = { type: "array", description: "Views: front, left, right" };
const before = await checkCatalogs(reject, null, request(described), snapshot);
const edited = structuredClone(described);
Object.assign(edited.image[0], { tags: ["image-edit"], description: "Four megapixels per block" });
Object.assign(edited.audio[0], { name: "Sound Effects", category: "audio_processing", description: "Remix an audio clip" });
edited.model3d[0].description = "Returns a normal map";
edited.model3d[0].supported_parameters.parameters.images.description = "Views: front, right, left";
edited.model3d[0].supported_parameters.parameters.style.label = "Reference Mode";
const after = await checkCatalogs(reject, before.snapshot, request(edited), before.snapshot);
assert.deepEqual(after.changes, after.duringRun);
assert.deepEqual([...new Set(after.changes.map(c => c.path))].sort(), [
  "image.paint.tags", "image.paint.description", "audio.speech.name", "audio.speech.category", "audio.speech.description",
  "model3d.mesh.description", "model3d.mesh.supported_parameters.parameters.images.description",
  "model3d.mesh.supported_parameters.parameters.style.label",
].map(key => "modelCatalogs." + key).sort());
assert(!JSON.stringify(after).includes("Views: front"));

const next = structuredClone(base);
next.image.pop();
next.image[0].supported_parameters.size.options[0].value = 256;
next.image[0].supported_parameters.defaults.label = "changed";
next.image[0].supported_parameters.defaults.enabled = true;
next.chat[0].providers.unshift("gold");
next.chat[0].sampling_parameters.providers.unshift({ provider: "gold", status: "unknown" });
next.chat[0].sampling_parameters.providers[1].constraints.max = 2;
next.chat[0].supported_parameters.pop();
next.chat[0].retirement_date = "2028-01-01";
next.audio[0].supported_parameters.voices.reverse();
next.audio[0].pricing.per_second = 0;
next.audio.push({ id: "new-voice", enabled: false });
next.model3d[0].output_formats.push("obj");
next.model3d[0].supported_parameters.defaults.quality = 1;
next.decision[0].supported_endpoints.push("/v2/decisions");
next.decision[0].architecture.input_modalities.push("audio");
next.decision[0].decision_input.image_input = true;
const latest = await checkCatalogs(reject, first.snapshot, request(next), snapshot);
assert.deepEqual(latest.changes, latest.duringRun);
assert.deepEqual(failures, []);
assert.deepEqual(latest.changes.map(c => c.path.slice("modelCatalogs.".length)).sort(), [
  "image.retired", "image.paint.supported_parameters.size.options[0].value",
  "image.paint.supported_parameters.defaults.label", "image.paint.supported_parameters.defaults.enabled",
  "chat.writer.providers", "chat.writer.sampling_parameters.providers.gold",
  "chat.writer.sampling_parameters.providers.blue.constraints.max", "chat.writer.supported_parameters", "chat.writer.retirement_date",
  "audio.speech.supported_parameters.voices", "audio.speech.pricing.per_second", "audio.new-voice",
  "model3d.mesh.output_formats", "model3d.mesh.supported_parameters.defaults.quality",
  "decision.writer.supported_endpoints", "decision.writer.architecture.input_modalities", "decision.writer.decision_input.image_input",
].sort());
const report = { ok: true, revisions: {}, counts: {}, changes: [], failures: [],
  modelCatalogs: { ...first, initial: first.models }, checkedAtEnd: { modelCatalogs: first.models } };
assert.equal(reviewedIndex(report), formatCatalogs(snapshot));
assert.throws(() => reviewedIndex({ ...report, ok: false }), /stable/);
assert.throws(() => reviewedIndex({ ...report, checkedAtEnd: {} }), /stable/);
assert.throws(() => reviewedIndex({ ...report, modelCatalogs: { ...latest, initial: latest.models } }), /stable/);
const summary = markdown({ ...report, modelCatalogs: latest });
assert.match(summary, /Other model changes for review/);
assert.match(summary, /Other model changes during verification/);
for (const category of ["Model listings", "Model rates", "Model options", "Routes and availability",
  "Model inputs and outputs", "Model features"]) assert(summary.includes("| " + category + " |"), category);
assert(summary.includes("removed modelCatalogs.image.retired"));
assert(summary.includes("added modelCatalogs.audio.new-voice"));
assert(summary.includes("modelCatalogs.audio.speech.pricing.per_second` `0.02` → `0`"));

// A model name and a nested field can create the same dotted path. Preserve
// both records, even after many provider changes push them off the first page.
const a = { x: { pricing: { prompt: 0.15 } }, "x.pricing.prompt": { providers: ["r"] } };
const b = { x: { pricing: { prompt: 0.6 } } };
for (let i = 0; i < 90; i++) {
  a["a." + i] = { providers: ["route"] };
  b["a." + i] = { providers: [] };
  b["b." + i] = { pricing: { prompt: 0.1 } };
}
for (const path of ["modelCatalogs.chat", "videoCatalog"]) {
  const rows = catalogDifferences(path, a, b);
  const offers = catalogDifferences(path, { model: { pricing_adjustments: [{ multiplier: 0.5 }] } },
    { model: { pricing_adjustments: [{ multiplier: 0.75 }] } });
  assert.equal(offers[0].field, "pricing_adjustments[0].multiplier");
  assert.equal(catalogArea(offers[0]), "Model rates");
  assert.deepEqual(rows.map(({ model, field, ...rest }) => rest), differences(path, a, b));
  const colliding = rows.filter(d => d.path === path + ".x.pricing.prompt");
  assert.deepEqual(colliding.map(d => [d.model, d.field, catalogArea(d)]), [
    ["x", "pricing.prompt", "Model rates"], ["x.pricing.prompt", "", "Model listings"],
  ]);
  assert(colliding.every(d => preview(rows).includes(d)));
  const catalogs = { changes: rows, models: path === "videoCatalog" ? 181 : { chat: 181 }, duringRun: [] };
  const rendered = markdown({ ...report, [path.split(".")[0]]: catalogs });
  assert(rendered.includes("removed " + path + ".x.pricing.prompt"));
  assert(rendered.includes("`0.15` → `0.6`"));
  assert(rendered.includes("| Model listings | 90 | 1 | 0 |"));
  assert(rendered.includes("| Routes and availability | 0 | 90 | 0 |"));
}
// The first or last extra video field needs the same classification as a
// change to an existing one. A new model is still one new listing.
const bare = { "v.1": { text: { parameters: { prompt: { label: "Text" } } } } };
const extended = { "v.1": { text: { parameters: { prompt: { label: "Caption" } } },
  other: { reference_images: { max_edge: 5760 }, supported_qualities: ["draft", "full"], unknown: 0 } } };
for (const [from, to, action] of [[bare, extended, "added"], [extended, bare, "removed"]]) {
  const rows = catalogDifferences("videoCatalog", from, to);
  assert.deepEqual(rows.map(row => [row.field, row.change, catalogArea(row)]), [
    ["other.reference_images", action, "Model inputs and outputs"],
    ["other.supported_qualities", action, "Model options"],
    ["other.unknown", action, "Other model fields"],
    ["text.parameters.prompt.label", "changed", "Model options"],
  ]);
}
assert.deepEqual(catalogDifferences("videoCatalog", {}, extended).map(catalogArea), ["Model listings"]);
const adjusted = structuredClone(extended);
adjusted["v.1"].other.reference_images.max_edge = 8192;
adjusted["v.1"].other.supported_qualities.reverse();
assert.deepEqual(catalogDifferences("videoCatalog", extended, adjusted).map(catalogArea),
  ["Model inputs and outputs", "Model options"]);
assert.deepEqual(catalogDifferences("modelCatalogs.chat", { x: {} },
  { x: { aliases: ["old"], open_weights: false } }).map(catalogArea), ["Routes and availability", "Model features"]);
const outage = markdown({ ...report, ok: false, failures: [
  { path: "freshness.provider.catalogs.chat", change: "changed" },
  { path: "freshness.provider.video", change: "changed" },
] });
assert.match(outage, /Model catalogs/);
assert.match(outage, /Provider specifications/);
assert.doesNotMatch(outage, /Revisions/);

const unavailable = await checkCatalogs(reject, snapshot, request(next, {
  image: new Response("", { status: 503 }), chat: Response.json({ object: "list", data: base.chat, has_more: true }),
  audio: Response.json({ data: next.audio.slice(1), meta: { count: 1, previous_cursor: "first" } }),
}), snapshot);
assert.deepEqual(failures.map(([key]) => key), ["catalogs.chat", "catalogs.image", "catalogs.audio"]);
assert.deepEqual(Object.keys(unavailable.models), ["model3d", "decision"]);
for (const list of [unavailable.changes, unavailable.duringRun]) {
  assert(list.length && !list.some(c => /\.(chat|image|audio)\./.test(c.path)));
}
const altered = structuredClone(base);
altered.chat[0].sampling_parameters.providers = snapshot.chat.writer.sampling_parameters.providers;
const malformed = await checkCatalogs(reject, snapshot, request(altered), snapshot);
assert.match(failures.at(-1)[2], /sampling provider list/);
assert(!("chat" in malformed.models));
for (const response of [
  { object: "list", data: [] }, { data: base.chat }, { object: "list", data: [null] },
  { object: "list", data: [{ id: "x\ny" }] }, { object: "list", data: [...base.chat, ...base.chat] },
  { object: "list", data: base.chat, meta: { count: 2 } },
  { object: "list", data: [{ id: " padded" }] },
  { object: "list", data: base.chat, meta: { pagination: { total_pages: 2 } } },
  { object: "list", data: base.chat, nextPageToken: "second" },
  { object: "list", data: base.chat, nextPage: 2 },
  { object: "list", data: base.chat, has_next: true },
  { object: "list", data: base.chat, meta: { pagination: { total_count: 27 } } },
  { object: "list", data: base.chat, meta: { totalCount: 10 } },
  { object: "list", data: base.chat, pageInfo: { hasNextPage: true } },
  { object: "list", data: base.chat, previous: "first" },
  { object: "list", data: base.chat, meta: { previous_cursor: "first" } },
  { object: "list", data: base.chat, pagination: { current_page: 2 } },
  { object: "list", data: base.chat, meta: { pagination: { last_page: 2 } } },
  { object: "list", data: base.chat, pagination: { next_page_url: "page2" } },
  { object: "list", data: base.chat, meta: { pagination: { prev_page_url: "page1" } } },
  { object: "list", data: base.chat, meta: { page_info: { has_previous_page: true } } },
  { object: "list", data: base.chat, meta: { offset: 1 } },
  { object: "list", data: base.chat, pagination: { links: { next: "https://example.invalid/" } } },
]) await assert.rejects(readModels("chat", () => Response.json(response)), /incomplete|Invalid|Duplicate/);
const withHeaders = headers => () => Response.json({ object: "list", data: base.chat }, { headers });
for (const headers of [
  { Link: '<https://example.invalid/p2>; rel="next"' },
  { Link: '<p2>; rel=prev, <p4>; rel="alternate next"' },
  { "X-Total-Count": "17" }, { "X-Next-Page": "2" }, { "X-Total-Pages": "3" },
  { "X-Page": "2" }, { "X-Previous-Page": "1" }, { "X-Current-Page": "3" }, { "X-Offset": "1" },
  { "Content-Range": "items 0-0/2" }, { "Content-Range": "1-1/2" }, { "Content-Range": "items 0-1/2" },
  { "Content-Range": "items 0-0/*" }, { "Content-Range": "bytes 0-100/123" },
]) await assert.rejects(readModels("chat", withHeaders(headers)), /incomplete/);
assert.equal((await readModels("chat", withHeaders({
  Link: '<docs>; rel="help"', "X-Total-Count": "1", "X-Total-Pages": "1", "X-Next-Page": "",
}))).size, 1);
// A last page can look like a complete list, even on endpoints with a count.
for (const kind of Object.keys(ENDPOINTS)) {
  const data = [{ id: "one", supported_parameters: { next: true, page: 4, count: 5 } }];
  const page = { object: "list", data, meta: { count: 1 }, pageInfo: { hasNextPage: false } };
  await assert.rejects(readModels(kind, () => Response.json({ ...page, pageInfo: { hasPreviousPage: true } })), /incomplete/);
  const complete = { ...page, pagination: { current_page: 1, prev_page_url: null, next_page_url: null } };
  const rows = await readModels(kind, () => Response.json(complete, { headers: { "Content-Range": "items 0-0/1" } }));
  assert.deepEqual([...rows.keys()], ["one"]);
}
await assert.rejects(readModels("model3d", () => Response.json({ data: base.model3d })), /incomplete/);
await assert.rejects(readModels("chat", () => new Response("", { headers: { "Content-Length": 8 * 1024 ** 2 + 1 } })), /too large/);
await assert.rejects(readModels("constructor", () => assert.fail("unknown family sent a request")), /Unknown/);
console.log("Verified public chat, image, audio, 3D and decision catalog comparisons without network access.");

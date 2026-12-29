#!/usr/bin/env node
// Check the billed steps and their inputs offline. The model catalog can
// accept a more expensive recipe even when the gallery promises a short demo.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseExamples } from "./check-example-models.mjs";
import { previousGallery } from "./lib/earlier-guides.mjs";
import { archiveBySlug, json, samples, openWorkflow } from "./lib/workflow-catalog.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const examples = parseExamples(readFileSync(join(ROOT, "index.html"), "utf8"));

let failed = 0;
const fail = (m) => { console.error("✗ " + m); failed++; };
const ok = (m) => console.log("✓ " + m);

function example(slug) {
  const ex = examples.find((e) => e.slug === slug);
  if (!ex) {
    fail(slug + " missing from EXAMPLES");
    return null;
  }
  return ex;
}

function byType(ex, type) {
  return (ex.graph.nodes || []).filter((n) => n.type === type);
}

{
  const ex = example("idea-to-3d-model");
  if (ex) {
    const llm = byType(ex, "llm");
    const image = byType(ex, "image");
    const mesh = byType(ex, "model3d");
    const ids = (ex.graph.nodes || []).map((n) => n.fields && n.fields.model).filter(Boolean);
    if (llm.length !== 1 || llm[0].fields.model !== "z-ai/glm-5.3-flash")
      fail("idea-to-3d-model must keep one GLM 5.3 Flash writer, got " + JSON.stringify(llm.map((n) => n.fields && n.fields.model)));
    else if (image.length !== 1 || image[0].fields.model !== "meta/muse-image/text-to-image" || image[0].fields.size !== "1:1")
      fail("idea-to-3d-model concept must stay Muse T2I at 1:1, got " + JSON.stringify(image[0] && image[0].fields));
    else if (mesh.length !== 1 || mesh[0].fields.model !== "wavespeed-ai/trellis-2/image-to-3d")
      fail("idea-to-3d-model must stay TRELLIS.2, got " + JSON.stringify(mesh[0] && mesh[0].fields));
    else if (
      !mesh[0].fields.modelOpts ||
      String(mesh[0].fields.modelOpts.resolution) !== "1024" ||
      String(mesh[0].fields.modelOpts.texture_size) !== "1024" ||
      Number(mesh[0].fields.modelOpts.target_face_count) !== 80000
    )
      fail("TRELLIS.2 demo must stay 1024 geom / 1024 tex / 80k faces, got " + JSON.stringify(mesh[0].fields.modelOpts));
    else if (ids.length !== 3)
      fail("idea-to-3d-model must stay a three-paid-call graph, got " + ids.join(", "));
    else ok("idea-to-3d-model keeps GLM Flash → Muse 1:1 → TRELLIS.2 1024/80k");
  }
}

// Previous downloads are pinned by file path and digest in earlier-guides.
// Compare the editor with the actual download before checking the recipe.
function versions(slug, unlisted = false) {
  const sample = unlisted ? archiveBySlug.get(slug).sample : samples.find(s => s.slug === slug);
  const old = previousGallery.get(slug);
  assert.equal(old.file, "gallery/" + slug + "/workflow.json");
  assert.equal(sample.workflow, slug + "/2026-12-26/workflow.json");
  const graph = json("gallery/" + openWorkflow(sample).workflow);
  if (unlisted) assert(!examples.some(e => e.slug === slug), slug + " still on the shelf");
  else assert.deepEqual(structuredClone(example(slug).graph), graph, slug + " editor and download disagree");
  return [old.graph, graph];
}

// Account for every request. A new writer, variation, model option or LoRA
// can change the bill even with the original model names and dimensions.
function checkCalls(graph, contract) {
  const paid = graph.nodes.filter(n => n.fields?.model || !["comment", "text", "join", "upload"].includes(n.type));
  assert.deepEqual(paid.map(n => n.id).sort(), Object.keys(contract).sort(), "unexpected paid steps");
  for (const { id, type, fields } of paid) {
    const [kind, model, settings] = contract[id];
    assert.equal(type, kind, id);
    assert.equal(fields.model, model, id);
    for (const [key, value] of Object.entries(settings)) assert.equal(fields[key], value, id + "." + key);
    assert.equal(String(fields.variations ?? 1), "1", id + " must make one output");
    assert.deepEqual(fields.modelOpts ?? {}, {}, id + " unexpected model options");
    assert.deepEqual(fields.loras ?? [], [], id + " unexpected LoRA");
  }
}

function checkWires(graph, expected) {
  const edges = graph.links.map(({ from, to }) => from.node + "." + from.port + " -> " + to.node + "." + to.port);
  assert.deepEqual(edges.sort(), expected.sort(), "check the prompt and media connections");
  // Check the type at the source end too. The shared brief has to be editable.
  for (const { from } of graph.links.filter(l => l.from.port === "text")) {
    const source = graph.nodes.find(n => n.id === from.node);
    if (graph.links.some(l => l.to.node === from.node)) assert.equal(source.type, "join", from.node);
    else assert(source.type === "text" && source.fields.text?.trim(), from.node + " needs editable text");
  }
}

const muse = "meta/muse-image-2";
const mischief = "tbc/mischief-1";
const wide = { size: "16:9" };
const shortClip = { duration: "3", resolution: "480p" };

{
  const [archived, current] = versions("blockout-to-shot");
  const writer = ["llm", "z-ai/glm-5.3-flash", {}];
  checkCalls(archived, {
    "blockout-writer": writer, "look-writer": writer, "motion-writer": writer,
    blockout: ["image", "meta/muse-image/text-to-image", wide],
    look: ["edit", "meta/muse-image/edit", wide],
    shot: ["ivideo", "seedance-lite-video", { duration: "5", resolution: "720p" }],
  });
  const recorded = json('gallery/blockout-to-shot/2026-12-26/workflow.json');
  for (const graph of [recorded, current]) checkCalls(graph, {
    blockout: ["image", muse, wide],
    look: ["edit", muse, wide],
    shot: ["ivideo", mischief, shortClip],
  });
  ok("blockout keeps the six-call archive and three current calls including a three-second shot");
}

{
  const [archived, current] = versions("add-snow-to-a-clip");
  for (const graph of [archived, current]) {
    const old = graph === archived;
    checkCalls(graph, {
      still: ["image", old ? "meta/muse-image/text-to-image" : muse, wide],
      plain: ["ivideo", old ? "minimax/h3-max-turbo" : mischief,
        old ? { duration: "5", resolution: "480p" } : { ...shortClip, aspect: "16:9" }],
      fx: ["vedit", "blackforestlabs/flux-3/edit-video", {}],
    });
    checkWires(graph, [
      "p-still.text -> still.prompt", "still.image -> plain.image", "p-move.text -> plain.prompt",
      "plain.video -> fx.video", "p-fx.text -> fx.prompt",
    ]);
  }
  ok("both snow workflows animate the still and edit the resulting clip");
}

{
  const slug = "image-model-arena";
  const [posters, ducks] = versions(slug, true);
  const original = json("gallery/" + slug + "/graph.json");
  const workshop = model => ({
    n3: ["image", "meta/muse-image/text-to-image", { size: "1:1" }],
    n4: ["image", model, { size: "1k" }],
    n5: ["image", "xai/grok-imagine-image/v2.0/text-to-image", { size: "1:1" }],
    n6: ["image", "recraft-v4", { size: "1024x1024" }],
  });
  checkCalls(original, workshop("wavespeed-ai/krea-v2/turbo"));
  checkCalls(posters, workshop("openai/gpt-image-2.5/flare/text-to-image"));
  checkCalls(ducks, {
    n3: ["image", muse, { size: "1:1" }],
    n4: ["image", "blackforestlabs/flux-3.1/image", { size: "1k", aspect: "1:1" }],
    n5: ["image", "kwaivgi/kling-image-o3", { size: "1k" }],
    n6: ["image", "recraft/v4.1/flash/v2/text-to-image", { size: "1024x1024" }],
  });
  for (const graph of [original, posters, ducks]) {
    checkWires(graph, ["n2.text -> n3.prompt", "n2.text -> n4.prompt", "n2.text -> n5.prompt", "n2.text -> n6.prompt"]);
  }
  ok("Krea capture, Flare download and duck comparison keep their four image calls and shared brief");
}

{
  const [archived, current] = versions("grok-heygen-minimax-video-arena", true);
  const demo = { duration: "5", aspect: "16:9", resolution: "480p" };
  for (const graph of [archived, current]) {
    checkCalls(graph, {
      n3: ["tvideo", "grok-imagine-video-1.5-lite", demo],
      n4: ["tvideo", "heygen/heygen-video-1", demo],
      n5: graph === archived ? ["tvideo", "minimax-h3", { duration: "5", aspect: "16:9" }]
        : ["tvideo", "minimax/h3-max-turbo", demo],
    });
    checkWires(graph, ["n2.text -> n3.prompt", "n2.text -> n4.prompt", "n2.text -> n5.prompt"]);
  }
  ok("both video arenas send a single editable brief directly to three five-second calls");
}

{
  const [archived, graph] = versions("one-photo-whole-campaign");
  const reader = ["vision", "google/gemini-3.8-flash", {}];
  const edit = ["edit", "bytedance/seedream-v5.5/edit", { size: "1k" }];
  checkCalls(archived, {
    anchors: reader, edit1: edit, edit2: edit, edit3: edit, reread: reader,
    checker: ["llm", "z-ai/glm-5.3-flash", { maxTokens: 500 }],
  });
  const photo = graph.nodes.find(n => n.id === "src");
  assert.equal(photo.type, "upload");
  assert.equal(photo.name, "Product photo");
  checkCalls(graph, {
    edit1: ["edit", muse, { size: "1:1" }],
    edit2: ["edit", muse, wide],
    edit3: ["edit", muse, { size: "2:3" }],
  });
  const wires = ["step1.text -> brief.a", "step2.text -> brief.b"];
  for (const i of [1, 2, 3]) {
    wires.push("brief.text -> copy" + i + ".a", "step3.text -> copy" + i + ".b",
      "copy" + i + ".text -> edit" + i + ".prompt", "src.image -> edit" + i + ".image");
  }
  checkWires(graph, wires);
  ok("three ad formats reuse the original product photo, set, props and offer");
}

if (failed) {
  console.error("\n✗ check-gallery-spend-edges: " + failed + " failed");
  process.exit(1);
}
console.log("\n✓ check-gallery-spend-edges");

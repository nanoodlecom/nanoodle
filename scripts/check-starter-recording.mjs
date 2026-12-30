#!/usr/bin/env node
// Keep the signed-out recording paired with the inputs that produced it.
// This check is offline. Moving a card or editing a note needs no new run.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { editorSource, editorVM } from "./lib/editor-vm.mjs";

const read = file => readFileSync(new URL("../" + file, import.meta.url));
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const graph = JSON.parse(read("noodle-graph.json"));
const receipt = JSON.parse(read("scripts/evidence/2026-12-30/last-crossing.json"));
const recipe = {
  nodes:graph.nodes.filter(n => n.type !== "comment").map(({id,type,fields}) => ({id,type,fields})),
  links:graph.links.map(({from,to}) => ({from,to})),
};
assert.equal(sha(JSON.stringify(recipe)), receipt.recipeSha256,
  "Starter inputs, settings or wires changed. Review the recording before shipping.");
assert.deepEqual(Object.keys(receipt.steps), recipe.nodes.map(n => n.id));
for (const {id, type, fields} of recipe.nodes) {
  const step = receipt.steps[id];
  assert.equal(fields.model, step.model, id);
  if (step.asset) {
    const bytes = read(step.asset);
    assert.equal(sha(bytes), step.assetSha256 || step.captureSha256, step.asset);
    if (type === "upload") {
      assert(fields.image === "data:image/jpeg;base64," + bytes.toString("base64"),
        "The editor and standalone sketch differ");
    }
  } else {
    const key = {vision:"DEMO_VISION_TEXT", llm:"DEMO_LLM_TEXT"}[type];
    const text = JSON.parse(editorSource.match(new RegExp("const " + key + " = (.*);"))[1]);
    assert.equal(sha(text), step.captureSha256, key);
    if (type === "llm") assert.equal(text.length, receipt.voiceEstimate.characters);
  }
}

// Exercise seed() itself, including its trusted relative sketch path.
let fallback;
const {seed, demoShapeSig} = editorVM(["seed","mountStarterGraph","demoShapeSig"], {
  applyGraphData:g => { fallback = g; },
  byId:id => fallback.nodes.find(n => n.id === id),
  showUploadImage:n => assert.equal(n.fields.image, "demo-seed.jpg"),
});
seed();
const expected = structuredClone(graph);
expected.nodes.find(n => n.type === "upload").fields.image = "demo-seed.jpg";
assert.deepEqual(JSON.parse(JSON.stringify(fallback)), expected, "standalone starter matches the editor");

// The earlier recording had the same wires and sequential node IDs. Opening
// the new sample must leave saved tabs on that version alone.
const earlier = structuredClone(graph);
earlier.nodes.find(n => n.type === "comment").id = "n1";
assert.notEqual(demoShapeSig(earlier), demoShapeSig(graph));
assert.equal(demoShapeSig(fallback), demoShapeSig(graph));
console.log("✓", receipt.title, "– starter graph, standalone fallback and all recorded outputs match");

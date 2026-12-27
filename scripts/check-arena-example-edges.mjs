#!/usr/bin/env node
// Pin each arena's scene, catalog IDs and demo settings. The gallery spend
// check separately verifies the billed steps, wiring and editor/download match.
import { parseExamples } from "./check-example-models.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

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

function modelNodes(ex) {
  return (ex.graph.nodes || []).filter((n) => n.fields && n.fields.model);
}

function sameSet(actual, expected) {
  const a = [...actual].sort();
  const b = [...expected].sort();
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

{
  // Existing shares still open the reviewed five-way comparison.
  const slug = "flux3-seedream-ideogram-arena";
  const { sample } = JSON.parse(readFileSync(join(ROOT, "examples/gallery", slug, "archive.json"), "utf8"));
  const ex = { graph: JSON.parse(readFileSync(join(ROOT, "examples/gallery", sample.workflow), "utf8")) };
  if (examples.some(e => e.slug === slug)) fail("the archived poster arena is still on the shelf");
  const ids = modelNodes(ex).map((n) => n.fields.model);
  const want = [
    "black-forest-labs/flux-3/text-to-image",
    "bytedance/seedream-v5.0-flash",
    "ideogram/v4.5",
    "recraft-ai/recraft-v4.1-flash/text-to-image",
    "moss-image",
  ];
  if (!sameSet(ids, want))
    fail("flux3 arena ids drifted: " + ids.join(", "));
  else if (modelNodes(ex).some((n) => n.type !== "image"))
    fail("flux3 arena must stay image-only");
  else if (modelNodes(ex).some((n) => n.fields.size !== "1k" && n.fields.size !== "1024x1024"))
    fail("flux3 arena must stay on the 1k / 1024 poster size");
  else ok("flux3 arena keeps the five poster ids at 1k / 1024");
}

function checkVideoArena(ex, earlier) {
  const label = earlier ? "earlier ramen arena" : "balloon arena";
  const models = modelNodes(ex);
  const ids = models.map(n => n.fields.model);
  const want = [
    "grok-imagine-video-1.5-lite",
    "heygen/heygen-video-1",
    earlier ? "minimax-h3" : "minimax/h3-max-turbo",
  ];
  if (!sameSet(ids, want)) return fail(label + " ids drifted: " + ids.join(", "));
  for (const { type, fields } of models) {
    // Original H3 used its default resolution. Turbo must explicitly request 480p.
    const resolution = fields.model === "minimax-h3" ? undefined : "480p";
    if (type !== "tvideo" || fields.duration !== "5" || fields.resolution !== resolution || fields.aspect !== "16:9")
      return fail(label + " changed video settings: " + JSON.stringify(fields));
  }
  const briefs = ex.graph.nodes.filter(n => n.type === "text");
  const subject = earlier ? [/ramen/i] : [/balloon/i, /\bred\b/i, /\bblue\b/i];
  if (briefs.length !== 1 || !subject.every(re => re.test(briefs[0].fields.text)) || models.some(n => n.fields.prompt))
    return fail(label + " must use one shared scene without per-model prompts");
  ok(label + " keeps one scene, three models and the reviewed five-second settings");
}

{
  const slug = "grok-heygen-minimax-video-arena";
  const current = example(slug);
  if (current) checkVideoArena(current, false);
  const file = join(ROOT, "examples/gallery", slug, "workflow.json");
  checkVideoArena({ graph: JSON.parse(readFileSync(file, "utf8")) }, true);
}

if (failed) {
  console.error("\n✗ check-arena-example-edges: " + failed + " failed");
  process.exit(1);
}
console.log("\n✓ check-arena-example-edges");

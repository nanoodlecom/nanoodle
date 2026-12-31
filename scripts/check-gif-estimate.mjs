#!/usr/bin/env node
// GIF image nodes must NOT be exact-priced from still sizePrices.
//
// GPT Image 2.6 Flare/Sunburst can return animated GIFs via modelOpts.output_format=gif.
// Catalog sizePrices are still-image rates; NanoGPT settles GIF runs from token usage.
// Presenting "$X.XXX/img" (or treating GIF as exact in workflowCost) is a false estimate.
// This pins: imageOutputIsGif, nodeUnitUsd/livePrice (editor), nodeUnitUsdPlay (play),
// and the pre-Run warnGifUnknownCost / play status twin.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { parseExamples } from "./check-example-models.mjs";
import { previousGallery } from "./lib/earlier-guides.mjs";
import { samples, openWorkflow } from "./lib/workflow-catalog.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const IDX = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const PLAY = fs.readFileSync(path.join(ROOT, "play.html"), "utf8");
const GUIDE_SRC = fs.readFileSync(path.join(ROOT, "scripts/sync-guide-examples.mjs"), "utf8");
const GUIDE_PAGE = fs.readFileSync(path.join(ROOT, "guide/examples/one-prompt-looping-gif.html"), "utf8");

let failed = 0;
const ok = (c, m) => { if (c) console.log("  ✓ " + m); else { failed++; console.error("  ✗ " + m); } };
const fail = (m) => { failed++; console.error("  ✗ " + m); };

function matchBrace(src, openIdx) {
  let i = openIdx, depth = 0, inStr = null, esc = false;
  for (; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (esc) { esc = false; continue; }
      if (c === "\\") { esc = true; continue; }
      if (c === inStr) inStr = null;
      continue;
    }
    if (c === "'" || c === '"' || c === "`") { inStr = c; continue; }
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) return i;
  }
  throw new Error("unbalanced brace from " + openIdx);
}
function extractFn(src, name) {
  const sig = new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\(");
  const m = sig.exec(src);
  if (!m) throw new Error("function " + name + "() not found");
  const open = src.indexOf("{", m.index);
  return src.slice(m.index, matchBrace(src, open) + 1);
}

console.log("\nstatic pins");
ok(IDX.includes("function imageOutputIsGif("), "index.html defines imageOutputIsGif");
ok(IDX.includes("function warnGifUnknownCost("), "index.html defines warnGifUnknownCost");
ok(/warnLowBalance\(buy\);\s*warnGifUnknownCost\(buy\);/.test(IDX), "runAll warns GIF cost before firing");
ok(/const buy = runPlan\(\)\.buy\.filter\(step=> branch\.has\(step\.id\)\);\s*warnLowBalance\(buy\);\s*warnGifUnknownCost\(buy\);\s*runGroup\(\[n\.id\]\)/.test(IDX), "per-node ▶ warns GIF cost before runGroup");
ok(PLAY.includes("function imageOutputIsGif("), "play.html defines imageOutputIsGif (twin)");
ok(PLAY.includes("graphHasGifImageNodesPlay("), "play.html defines graphHasGifImageNodesPlay");
ok(PLAY.includes("__gifcost__"), "play run() emits GIF cost status warning");
ok(!/max_request_pixels/.test(IDX + PLAY + GUIDE_SRC + GUIDE_PAGE), "no max_request_pixels assertion in guide/editor/play");

// Guide must not claim frame_count / frame_duration_ms are Image-node UI knobs.
const editMatch = GUIDE_SRC.match(/"one-prompt-looping-gif":\s*\{[\s\S]*?edit:\s*"([^"]*(?:\\.[^"]*)*)"/);
if (!editMatch) fail("could not read one-prompt-looping-gif edit: from sync-guide-examples.mjs");
else {
  const edit = editMatch[1].replace(/\\"/g, '"');
  ok(/modelOpts/.test(edit) && /exported or saved graph JSON/.test(edit),
    "guide edit: tells users to edit GIF knobs in modelOpts JSON");
  ok(!/Open the model options on either Image node to change <em>frame_count<\/em>/.test(edit),
    "guide edit: no longer claims frame_count is an Image-node options control");
  ok(!/Quality may be changed via the Image node's model options/.test(edit),
    "guide edit: does not claim quality is an Image-node UI control");
  ok(/<em>quality<\/em>/.test(edit) && /modelOpts/.test(edit),
    "guide edit: includes quality in the JSON-editing instructions with the other GIF knobs");
}
ok(/still-image catalog price is not the GIF bill/.test(GUIDE_SRC),
  "guide costHow: still catalog price is not the GIF bill");
ok(/padded frame-sheet layouts/.test(GUIDE_SRC),
  "guide costHow: padded sheet limits include unused cells");
ok(/modelOpts/.test(GUIDE_PAGE) && /exported or saved graph JSON/.test(GUIDE_PAGE)
  && ["frame_count", "frame_duration_ms", "quality"].every(key => GUIDE_PAGE.includes("<em>" + key + "</em>")),
  "regenerated guide page names all three settings in the JSON-editing instructions");

console.log("\neditor behavioural");
try {
  // nodeUnitUsd is too large/brace-dense to extract cleanly; pin its GIF gate in source and
  // run livePrice + imageOutputIsGif in a sandbox (same pattern as check-h3-lora-ref-chip).
  ok(/if\(kind==="image"\)\{\s*\/\/[\s\S]*?if\(imageOutputIsGif\(fields\)\) return null;/.test(IDX)
    || /if\(imageOutputIsGif\(fields\)\) return null;/.test(IDX.slice(IDX.indexOf("function nodeUnitUsd("), IDX.indexOf("function nodeUnitUsd(") + 800)),
    "nodeUnitUsd returns null for GIF (source pin)");
  const costCtx = {
    graph: { nodes: [{ id: "gif", type: "image" }] },
    NODE_TYPES: { image: { modelKind: "image" } },
    nodeUnitUsd: () => null,
  };
  vm.createContext(costCtx);
  vm.runInContext(extractFn(IDX, "workflowCost") + "\nthis.workflowCost=workflowCost;", costCtx);
  const unknownCost = costCtx.workflowCost();
  ok(unknownCost.unpriced === 1 && unknownCost.priced === 0 && unknownCost.usd === 0,
    "workflowCost treats null nodeUnitUsd as unpriced");

  const bundle = [
    extractFn(IDX, "imageOutputIsGif"),
    extractFn(IDX, "sourceArea"), extractFn(IDX, "wiredPictureSize"), extractFn(IDX, "pricesWithOpts"), extractFn(IDX, "matchFloor"), fs.readFileSync(path.join(ROOT, "scripts/lib/image-settings.js"), "utf8"), extractFn(IDX, "costsMore"), extractFn(IDX, "livePrice"),
    "function catItem(kind, id){ return (catalogs[kind]||[]).find(function(m){ return m.id===id; }); }",
    "function t(s){ return s; }",
    "var catalogs = { image: [{ id: 'gpt-image-2.6-flare', sizePrices: { '1024x1024': 0.04 }, maxOut: 1, fixedCount: 0 }] };",
    "function videoUnitUsd(){ return null; }",
    "function applyVideoQuotePricing(_id, p){ return p; }",
    "function videoPriceFields(){ return {}; }",
    "function modelHasImageRole(){ return false; }",
    "function model3dPriceLabels(){ return { card: '' }; }",
    "function nodeUnitUsd(){ return null; }",
    "var NODE_TYPES = {}, graph = { links: [] }, REF_PORT_RE = /^ref\\d+$/;",
    "this.imageOutputIsGif=imageOutputIsGif; this.livePrice=livePrice;",
  ].join("\n");
  const sb = {};
  vm.createContext(sb);
  vm.runInContext(bundle, sb);

  ok(sb.imageOutputIsGif({ modelOpts: { output_format: "gif" } }) === true, "imageOutputIsGif: gif");
  ok(sb.imageOutputIsGif({ modelOpts: { output_format: "GIF" } }) === true, "imageOutputIsGif: GIF case-insensitive");
  ok(sb.imageOutputIsGif({ modelOpts: { output_format: "png" } }) === false, "imageOutputIsGif: png is not gif");
  ok(sb.imageOutputIsGif({ modelOpts: {} }) === false, "imageOutputIsGif: empty opts");
  ok(sb.imageOutputIsGif({}) === false, "imageOutputIsGif: no modelOpts");

  const stillFields = { model: "gpt-image-2.6-flare", size: "1024x1024" };
  const gifFields = { model: "gpt-image-2.6-flare", size: "1024x1024", modelOpts: { output_format: "gif", frame_count: 12 } };
  ok(/0\.040\/img/.test(sb.livePrice("image", stillFields)), "livePrice: still shows $/img from sizePrices");
  const gifChip = sb.livePrice("image", gifFields);
  ok(gifChip === "GIF · billed on tokens", "livePrice: GIF chip is honest (" + JSON.stringify(gifChip) + ")");
  ok(!/\/img/.test(gifChip) && !/0\.040/.test(gifChip),
    "livePrice: GIF chip does not show the still sizePrices figure");
} catch (e) {
  fail("editor behavioural harness: " + (e && e.stack || e.message));
}

console.log("\nplay behavioural");
try {
  // Extract only the pure GIF predicate + image branch pattern from play RUNTIME.
  ok(/if\(imageOutputIsGif\(f\)\) return null;/.test(PLAY),
    "play nodeUnitUsdPlay returns null for GIF");
  const fn = extractFn(PLAY, "imageOutputIsGif");
  const sb = {};
  vm.createContext(sb);
  vm.runInContext(fn + "\nthis.imageOutputIsGif=imageOutputIsGif;", sb);
  ok(sb.imageOutputIsGif({ modelOpts: { output_format: "gif" } }) === true, "play imageOutputIsGif: gif");
  ok(sb.imageOutputIsGif({ modelOpts: { output_format: "webp" } }) === false, "play imageOutputIsGif: webp");
} catch (e) {
  fail("play behavioural harness: " + (e && e.message));
}


console.log("\naggregate chip honesty (LLM + GIF)");
try {
  const chipAt = IDX.indexOf("function refreshRunEstimate("), CHIP = IDX.slice(chipAt, IDX.indexOf("\nfunction ", chipAt));   // the whole function, however long
  // refreshRunEstimate / paintRunCost must not present a priced subtotal as a complete total
  // when GIF image nodes make part of the bill unknown.
  ok(/const gifUnknown = graphHasGifImageNodes\(buy \|\| graph\.nodes\);/.test(IDX),
    "editor refreshRunEstimate computes gifUnknown");
  ok(/subtotal \+ unknown GIF/.test(IDX),
    "editor chip labels GIF graphs as subtotal + unknown GIF");
  ok(/gifUnknown[\s\S]*?subtotal \+ unknown GIF[\s\S]*?t\("to run"\)/.test(CHIP),
    "editor uses subtotal label when GIF unknown (not plain 'to run')");
  ok(/const gifUnknown = await graphHasGifImageNodesPlay\(\)[\s\S]{0,300}_runCost = \{[^}]*gifUnknown/.test(PLAY),
    "play refreshRunCost stamps gifUnknown on the forecast");
  ok(/const gifUnknown = !!rc\.gifUnknown;/.test(PLAY),
    "play paintRunCost reads gifUnknown from the forecast (harness-extractable)");
  const chip = {};
  const sb = {
    RUNS_N: 1,
    _runCost: { usd: 0.04, priced: 1, exact: false },
    ensureRunCostEl: () => chip,
    fmtUsd: () => "$0.04",
    t: value => value,
  };
  vm.createContext(sb);
  const paintStart = PLAY.indexOf("function paintRunCost(");
  const paintEnd = PLAY.indexOf("\n  function ensureRunCostEl(", paintStart);
  vm.runInContext(PLAY.slice(paintStart, paintEnd), sb);
  for (const [gifUnknown, branching, label] of [
    [false, false, "/run"],
    [false, true, "all branches"],
    [true, false, "subtotal + unknown GIF"],
    [true, true, "subtotal + unknown GIF"],
  ]) {
    Object.assign(sb._runCost, { gifUnknown, branching });
    sb.paintRunCost();
    ok(chip.innerHTML.includes('class="rc-lbl">' + label + "</span>"),
      "play cost chip shows " + label + (branching ? " in a branch graph" : ""));
  }

  // A partial estimate must keep its scope. The branching writer example
  // has prices for writing but no price for its decisions.
  Object.assign(sb._runCost, { gifUnknown: false, branching: true, unpriced: 2 });
  sb.paintRunCost();
  ok(chip.innerHTML.includes("subtotal · some prices unknown · all branches"),
    "unpriced decisions and branch scope are both visible");
  ok(!chip.innerHTML.includes("/run"), "a partial estimate never claims a full run total");

  // Behavioural: a graph with LLM + GIF must not paint a confident total that omits GIF unknown.
  // Pin via source: when gifUnknown, the suffix is the subtotal label (never bare "to run").
  const refreshSlice = CHIP;
  ok(/gifUnknown[\s\S]*?t\("subtotal \+ unknown GIF"\)[\s\S]*?t\("with live models"\)[\s\S]*?t\("to run"\)/.test(refreshSlice),
    "editor: GIF path uses subtotal label; non-GIF keeps 'to run'");
  ok(!/el\.innerHTML = demo \? amt \+ `\$\{esc\(t\("with live models"\)\)\}` : amt \+ `\$\{esc\(t\("to run"\)\)\}`;/.test(refreshSlice),
    "editor: no longer always paints confident 'to run' total (regression gate)");
} catch (e) {
  fail("aggregate chip honesty: " + (e && e.message));
}

console.log("\npost-run GIF fallback (no still settlement)");
try {
  // When response omits settled cost, GIF must NOT fall back to still imageUnitUsd / estImageUsd.
  ok(/const gifOut = !!\(extra && typeof extra==="object" && String\(extra\.output_format\|\|""\)\.toLowerCase\(\)==="gif"\);/.test(IDX),
    "editor genImage detects gifOut from extra.output_format");
  ok(/const unit = gifOut \? null : imageUnitUsd\(model, size, extra,/.test(IDX),
    "editor genImage: GIF leaves unit null (no still imageUnitUsd fallback)");
  ok(/const gifOut = !!\(extra && typeof extra==="object" && String\(extra\.output_format\|\|""\)\.toLowerCase\(\)==="gif"\);/.test(PLAY),
    "play genImage detects gifOut from extra.output_format");
  ok(/if\(c\.usd==null && !gifOut\)\{ const est = await estImageUsd/.test(PLAY),
    "play genImage: skips estImageUsd still fallback when gifOut");

  // Sandbox: mirror the genImage fallback decision without pulling the whole CTX.
  const bundle = [
    extractFn(IDX, "imageOutputIsGif"),
    "function gifFallbackUnit(extra, stillUnit){ var gifOut = !!(extra && typeof extra===\"object\" && String(extra.output_format||\"\").toLowerCase()===\"gif\"); return gifOut ? null : stillUnit; }",
    "this.imageOutputIsGif=imageOutputIsGif; this.gifFallbackUnit=gifFallbackUnit;",
  ].join("\n");
  const sb = {};
  vm.createContext(sb);
  vm.runInContext(bundle, sb);
  ok(sb.gifFallbackUnit({ output_format: "gif" }, 0.04) === null,
    "fallback: GIF + missing settlement → null (not still 0.04)");
  ok(sb.gifFallbackUnit({ output_format: "GIF" }, 0.04) === null,
    "fallback: GIF case-insensitive → null");
  ok(sb.gifFallbackUnit({ output_format: "png" }, 0.04) === 0.04,
    "fallback: still png keeps catalog unit");
  ok(sb.gifFallbackUnit({}, 0.04) === 0.04,
    "fallback: no output_format keeps catalog unit");
} catch (e) {
  fail("post-run GIF fallback: " + (e && e.stack || e.message));
}

console.log("\npadded-sheet-compatible preset");
try {
  const slug = "one-prompt-looping-gif";
  const sample = samples.find(s => s.slug === slug);
  const previous = previousGallery.get(slug);
  const card = parseExamples(IDX).find(e => e.slug === slug);
  const BUDGET = 8294400;
  function download(file, digest) {
    const bytes = fs.readFileSync(path.join(ROOT, "examples/gallery", file));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), digest, file);
    return JSON.parse(bytes);
  }

  // Require the actual two calls. A missing model used to pass an empty image loop.
  function checkPair(graph, size, count, ms, source) {
    const nodes = graph.nodes.filter(n => n.type !== "comment");
    const expected = ["idea", "flare", "sunburst"];
    const wires = ["flare", "sunburst"].map(id => source + ".text -> " + id + ".prompt");
    if (source === "brief") {
      expected.push("brief");
      wires.push("idea.text -> brief.prompt");
      const writer = nodes.find(n => n.id === "brief");
      assert.equal(writer.type, "llm");
      assert.equal(writer.fields.model, "z-ai/glm-5.3-flash");
    }
    assert.deepEqual(nodes.map(n => n.id).sort(), expected.sort(), "GIF steps");
    const idea = nodes.find(n => n.id === "idea");
    assert(idea.type === "text" && idea.fields.text.trim(), "GIF needs one editable idea");
    assert.deepEqual(graph.links.map(({ from, to }) =>
      from.node + "." + from.port + " -> " + to.node + "." + to.port).sort(),
      wires.sort(), "both GIFs must get the same prompt");
    for (const id of ["flare", "sunburst"]) {
      const n = nodes.find(n => n.id === id);
      assert.equal(n.type, "image", id);
      assert.equal(n.fields.model, "gpt-image-2.6-" + id);
      assert.equal(String(n.fields.variations ?? 1), "1");
      assert.equal(n.fields.size, size + "x" + size);
      assert.deepEqual(n.fields.modelOpts, {
        output_format: "gif", frame_count: count, frame_duration_ms: ms,
        background: "opaque", quality: "medium",
      }, id + " GIF settings");
      if (count === 12) {
        assert(count * size * size <= BUDGET, "original GIF exceeded the pixel budget");
      } else {
        for (const [w, h] of [[4 * size, 2 * size], [2 * size, 4 * size]]) {
          assert(Math.max(w, h) <= 3840 && w * h <= BUDGET, id + " padded sheet exceeds budget");
          assert.equal(w * h, 7372800, id + " must include the unused eighth cell");
        }
      }
    }
  }

  checkPair(download(slug + "/graph.json", sample.graphSha256), 512, 12, 100, "brief");
  assert.equal(previous.file, "gallery/" + slug + "/workflow.json");
  checkPair(previous.graph, 960, 7, 100, "brief");
  assert.match(previous.copy.task, /7-frame looping/);
  console.log("  ✓ Original 12-frame run and the previous seven-frame writer workflow are intact");

  assert.equal(sample.workflow, slug + "/2026-12-26/workflow.json");
  checkPair(download(sample.workflow, sample.workflowSha256), 960, 7, 150, "idea");
  const brief = openWorkflow(sample);
  const current = download(brief.workflow, brief.workflowSha256);
  checkPair(current, 960, 7, 150, "idea");
  assert.deepEqual(structuredClone(card.graph), current, "editor and current GIF download disagree");
  assert.equal(card.first, "idea");
  const prompt = current.nodes.find(n => n.id === "idea").fields.text;
  assert.match([card.title, card.desc, prompt].join(" "), /\b(?:7|seven)[ -]frames?\b/i);
  console.log("  ✓ Flare and Sunburst share one direct prompt and seven 960-square frames at 150 ms");
  // The former seven-frame area sum fit, but padding made its sheet invalid.
  ok(7 * 1024 * 1024 <= BUDGET && 8 * 1024 * 1024 > BUDGET && 4*1024 > 3840,
    "regression: seven 1024-square frames fail both padded area and edge limits");
} catch (e) {
  fail("pixel-budget preset: " + (e && e.stack || e.message));
}


if (failed) {
  console.error("\n✗ gif-estimate: " + failed + " failure(s)");
  process.exit(1);
}
console.log("\n✓ GIF nodes are unpriced / warned; aggregate chips honest; post-run fallback leaves GIF unknown; preset fits pixel budget.");

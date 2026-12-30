#!/usr/bin/env node
// Run with matching website and JS checkouts. No HTTP server or provider key.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(process.env.NANOODLE_JS || resolve(import.meta.dirname, "../../../../nanoodle-js"));
const folder = pathToFileURL(resolve(root, "src/atelier/spell") + "/");
const { draw, generate } = await import(new URL("index.mjs", folder));
const { score } = await import(new URL("score.mjs", folder));
const { SPELL_NET: net } = await import(new URL("net.mjs", folder));
const { renderSpell } = await import(new URL("../render.mjs", folder));
const expected = JSON.parse(readFileSync(new URL("results.json", import.meta.url)));
const file = readFileSync(new URL("net.mjs", folder));
assert.equal(file.length, expected.file_bytes);
assert(file.length <= 32 * 1024);
assert.equal(createHash("sha256").update(file).digest("hex"), expected.file_sha256);
const bytes = Buffer.from(net.data, "base64");
assert.equal(createHash("sha256").update(bytes).digest("hex"), expected.sha256);
assert.equal(bytes.length, expected.byte_count);

const reference = process.argv[2] && readFileSync(resolve(process.argv[2], "reference.f32"));
if (reference) assert.equal(reference.length, net.rows * net.outputs * 4);
let delta = 0;
const distinct = new Set();
for (let seed = 0; seed <= 9999; seed++) {
  const x = score(seed);
  assert.equal(x.length, 64);
  assert(x.every((v) => Number.isFinite(v) && v >= -1 && v <= 1));
  distinct.add(Buffer.from(Float32Array.from(x).buffer).toString("base64"));
  if (reference && seed < net.rows) {
    for (const [j, v] of x.entries()) {
      const py = reference.readFloatLE(4 * (net.outputs * seed + j));
      delta = Math.max(delta, Math.abs(v - py));
    }
  }
}
assert.equal(distinct.size, 10000);
if (reference) assert(delta < 0.00001);
console.log("Spell Forge", { scores: distinct.size, bytes: bytes.length, referenceMaxError: reference ? delta : null });

const names = ["portal", "fireball", "lightning", "bloom", "frost", "nova", "void", "tide"];
const plans = [];
for (const plan of [{ seed: -1 }, { seed: 10000 }, { blend: 3.7 }, { color: "#DDD" }, { spell: "constructor" },
  { blendWith: "toString" }, { intensity: 101 }]) {
  assert.throws(() => generate(plan), /Spell Forge settings/);
}
assert.deepEqual(generate({ seed: "1", intensity: "65" }), generate());
assert.equal(generate({ color: "#ABCDEF" }).colors.main, "#abcdef");
for (const [i, spell] of names.entries()) {
  const blendWith = names[(i + 3) % names.length];
  const base = generate({ spell });
  assert.deepEqual(generate(base.dna), base);
  const end = generate({ spell, blendWith, blend: 100 });
  assert.deepEqual(end.colors, generate({ spell: blendWith }).colors);
  plans.push(
    { spell, seed: 1 },
    { spell, seed: 572 + i, intensity: 0, color: i % 2 ? "#fff8ed" : "#0354c7" },
    { spell, seed: 9999 - i, intensity: 100, blendWith, blend: 47 },
  );
}
const portal = { spell: "portal", blendWith: "lightning", blend: 20, intensity: 82, seed: 17, color: "#2ee6d6", frames: 24 };
plans.push(portal);

// Use the maker's real page on the first draw. Some accelerated canvases
// give a few edges different antialiasing on a cold start and a replay.
async function atlas(browser) {
  const page = await browser.newPage();
  async function play(html, method, args) {
    await page.setContent(html);
    return page.evaluate(([key, values]) => window.__kit[key](...values), [method, args]);
  }
  const run = () => renderSpell(play, draw, generate(portal), portal.frames);
  const first = await run(), replay = await run();
  for (const key of ["sheet", "image"]) {
    const png = Buffer.from(first[key].split(",")[1], "base64");
    const width = key === "sheet" ? 256 * portal.frames : 768;
    assert.equal(png.readUInt32BE(16), width);
    assert.equal(png.readUInt32BE(20), key === "sheet" ? 256 : 768);
    assert(first[key] === replay[key], "A second run in the same browser changed the " + key + " PNG.");
  }
  await page.close();
}

function inspect({ source, other, count, large, endpoint }) {
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
  function render(t, spell = source) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    window.draw(ctx, t, spell);
    return ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  }
  function coverage(frame) {
    const w = canvas.width;
    let filled = 0;
    for (let i = 0; i < w * w; i++) {
      const a = frame[4 * i + 3];
      if (a > 0 && (i < w || i >= w * (w - 1) || i % w === 0 || i % w === w - 1)) {
        throw new Error("Paint touched the edge of a sprite.");
      }
      if (a > 32) filled++;
    }
    return filled / (w * w);
  }
  function distance(a, b) {
    let total = 0;
    for (let i = 0; i < a.length; i += 4) {
      const alpha = a[i + 3] / 255, beta = b[i + 3] / 255;
      total += Math.abs(alpha - beta) * 255;
      for (let j = i; j < i + 3; j++) total += Math.abs(a[j] * alpha - b[j] * beta);
    }
    return total / (a.length * 255);
  }
  canvas.width = canvas.height = 192;
  const initial = render(0);
  const activity = [], fractions = [coverage(initial)];
  let last = initial;
  for (let i = 1; i < count; i++) {
    const next = render(i / count);
    activity.push(distance(last, next));
    fractions.push(coverage(next));
    last = next;
  }
  if (distance(render(1), initial) || distance(render(0), initial)) throw new Error("A cycle failed to replay exactly.");
  const seam = distance(last, initial);
  const middle = render(0.5), substitute = distance(middle, render(0.5, other));
  if (endpoint && distance(middle, render(0.5, endpoint))) throw new Error("Blend at 100% changed the second spell.");
  if (large) {
    canvas.width = canvas.height = 768;
    fractions.push(coverage(render(0.5)));
  }
  return {
    leastInk: Math.min(...fractions), mostInk: Math.max(...fractions),
    maxStep: Math.max(...activity), seam, substitute,
  };
}

const engine = process.env.SPELL_BROWSER || "chromium";
const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const browser = await pw[engine].launch({
  executablePath: process.env.SPELL_EXECUTABLE ||
    (engine === "chromium" ? process.env.NANOODLE_CHROME || process.env.NANOODLE_CHROMIUM : undefined),
  timeout: 120000,
});
try {
  await atlas(browser);
  const page = await browser.newPage();
  await page.addScriptTag({ content: "window.draw = " + draw.toString() });
  const rows = [];
  for (const plan of plans) {
    const source = generate(plan);
    // Change only the learned output. Keep the enum, scatter seed, tint and
    // intensity identical, to check that the model actually influences pixels.
    const other = { ...source, controls: score((plan.seed + 103) % 10000) };
    const endpoint = plan.seed === 1 ? generate({
      ...plan, spell: names[(names.indexOf(plan.spell) + 3) % names.length], blendWith: plan.spell, blend: 100,
    }) : null;
    const row = await page.evaluate(inspect, { source, other, count: plan.frames || 16, large: plan.seed <= 17, endpoint });
    const what = JSON.stringify({ plan, row });
    assert(row.leastInk > 0.01 && row.mostInk < 0.8, what);
    assert(row.maxStep > 0.001 && row.seam < row.maxStep * 1.65 + 0.002, what);
    assert(row.substitute > 0.001, what);
    rows.push(row);
  }
  console.log(engine, browser.version(), {
    plans: plans.length, smallestCoverage: Math.min(...rows.map((r) => r.leastInk)),
    largestCoverage: Math.max(...rows.map((r) => r.mostInk)),
    largestSeamRatio: Math.max(...rows.map((r) => r.seam / r.maxStep)),
    smallestSwapDifference: Math.min(...rows.map((r) => r.substitute)),
  });
} finally {
  await browser.close();
}

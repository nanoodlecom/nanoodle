#!/usr/bin/env node
/** Recheck the trained payload and the maps carried by the exported GLBs. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const js = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../../nanoodle-js/", import.meta.url));
const src = (name) => pathToFileURL(resolve(js, "src", name)).href;
const world = (name) => src("atelier/world/" + name);
const { count, widths, weights } = await import(world("net.mjs"));
const { profile, terrainProfile, worldProfile } = await import(world("profile.mjs"));
const { generate } = await import(world("index.mjs"));
const { stageKit } = await import(src("stage-kit.mjs"));
const { unpackGlb } = await import(src("gltf-scene.mjs"));
const { gltfData } = await import(src("gltf-data.mjs"));
const validator = process.env.GLTF_VALIDATOR_MODULE
  ? await import(pathToFileURL(resolve(process.env.GLTF_VALIDATOR_MODULE)))
  : null;
const receipt = JSON.parse(readFileSync(new URL("./results.json", import.meta.url)));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const payload = Buffer.from(weights, "base64");
const moduleText = readFileSync(new URL(world("net.mjs")));
assert.deepEqual(widths, [16, 96, 35]);
assert.equal(count, 2048);
assert.equal(receipt.steps, 9000);
assert.equal(receipt.seed, 0);
assert.equal(receipt.recipe, "unified_v22");
assert.equal(receipt.payload_bytes, payload.length);
assert.equal(receipt.javascript_bytes, moduleText.length);
assert.ok(payload.length <= 58000 && moduleText.length <= 82000);
assert.equal(sha(payload), receipt.payload_sha256);
assert.equal(sha(moduleText), receipt.javascript_sha256);
assert.ok(receipt.decoder_max_abs_error < 1e-5);
assert.ok(receipt.all_seeds_max_abs_error < 1e-5);
for (const [fn, expected, n] of [
  [profile, receipt.profile_sha256, count],
  [terrainProfile, receipt.terrain_sha256, count],
  [(seed) => worldProfile(seed).p, receipt.worlds_sha256, 10000],
]) {
  const rows = new Set(),
    data = Buffer.alloc(4 * n * widths[2]);
  for (let i = 0; i < n; i++) {
    const v = fn(i);
    assert.equal(v.length, widths[2]);
    for (const [k, x] of v.entries()) {
      assert.ok(Number.isFinite(x) && (fn === profile || Math.abs(x) <= 1));
      data.writeInt32LE(Math.floor(x * 100000 + 0.5), (i * v.length + k) * 4);
    }
    rows.add(v.join(","));
  }
  assert.equal(sha(data), expected);
  assert.equal(rows.size, n);
}

// Independently rasterize the actual terrain triangles at the map's reported
// coordinates. A transposed map, flipped Z axis or wrong diagonal must fail.
function compareHeights({ json, bin }, map) {
  const { accessor } = gltfData(json, [bin]);
  const hills = json.meshes.find((m) => m.name === "Hills").primitives[0];
  assert.equal(hills.indices, undefined);
  const xyz = accessor(hills.attributes.POSITION, ["VEC3"]).data;
  const covered = new Set();
  const [x0, z0] = map.origin;
  const col = (x) => (x - x0) / map.step,
    row = (z) => (z - z0) / map.step;
  for (let i = 0; i < xyz.length; i += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = xyz.subarray(i, i + 9);
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    assert.ok(Math.abs(d) > 1e-7);
    const minU = Math.ceil(col(Math.min(ax, bx, cx))),
      maxU = Math.floor(col(Math.max(ax, bx, cx)));
    const minV = Math.ceil(row(Math.min(az, bz, cz))),
      maxV = Math.floor(row(Math.max(az, bz, cz)));
    for (let v = minV; v <= maxV; v++)
      for (let u = minU; u <= maxU; u++) {
        if (map.tiles[v]?.[u] !== ".") continue;
        const x = x0 + u * map.step,
          z = z0 + v * map.step;
        const a = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
        const b = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
        if (a < -1e-6 || b < -1e-6 || a + b > 1 + 1e-6) continue;
        const y = ay * a + by * b + cy * (1 - a - b);
        assert.ok(Math.abs(y - map.heights[v][u] / 100) < 0.0051);
        covered.add(v * map.tiles[0].length + u);
      }
  }
  assert.equal(covered.size, map.tiles.join("").split(".").length - 1);
}

const scratch = {};
stageKit(scratch);
const kit = scratch.kit3d;
const summary = {
  worlds: 0,
  bridges: 0,
  maxApproachCm: 0,
  minConnectedCells: Infinity,
  maxTriangles: 0,
  maxBytes: 0,
  closure: 0,
  validated: 0,
};
function crossing(map) {
  if (!map.bridge) return;
  summary.bridges++;
  const [x, , z] = map.bridge;
  const u = Math.round((x - map.origin[0]) / map.step),
    v = Math.round((z - map.origin[1]) / map.step);
  const row = map.tiles[v],
    heights = map.heights[v];
  const w = row.indexOf("="),
    e = row.lastIndexOf("=");
  assert.equal(row[u], "=");
  assert.equal(row[w - 1], ".");
  assert.equal(row[e + 1], ".");
  const rise = Math.max(Math.abs(heights[w] - heights[w - 1]), Math.abs(heights[e] - heights[e + 1]));
  assert.ok(rise <= 8);
  summary.maxApproachCm = Math.max(summary.maxApproachCm, rise);
  const queue = [[u, v]],
    seen = new Set([v * row.length + u]);
  for (const [i, j] of queue)
    for (const [a, b] of [
      [i - 1, j],
      [i + 1, j],
      [i, j - 1],
      [i, j + 1],
    ]) {
      const key = b * row.length + a;
      if (seen.has(key) || !".=".includes(map.tiles[b]?.[a])) continue;
      seen.add(key);
      queue.push([a, b]);
    }
  assert.ok(seen.size >= 40);
  summary.minConnectedCells = Math.min(summary.minConnectedCells, seen.size);
}

async function check(settings, detailed) {
  const { model, map, dna, report } = generate(settings);
  const { json, bin } = unpackGlb(model);
  const { map: embedded, ...controls } = json.asset.extras.nanoodleWorld;
  assert.equal(JSON.stringify(map), JSON.stringify(embedded));
  assert.deepEqual(dna, controls);
  assert.equal(json.buffers.length, 1);
  assert.equal(json.buffers[0].uri, undefined);
  assert.equal(json.buffers[0].byteLength, bin.byteLength);
  const tiles = map.tiles.join("");
  assert.ok(tiles.includes("."));
  assert.equal(map.version, 1);
  assert.ok(map.tiles.length === 35 && map.tiles.every((row) => row.length === 49));
  assert.ok(map.heights.length === 35 && map.heights.every((row) => row.length === 49 && row.every(Number.isInteger)));
  assert.ok([...tiles].every((s) => Object.hasOwn(map.key, s)));
  assert.equal(map.buildings.length > 0, dna.village > 0);
  assert.equal(map.river.length > 0, dna.river > 0);
  assert.equal(Boolean(map.bridge), Boolean(dna.village && dna.river));
  assert.equal(tiles.includes("T"), dna.forest > 0);
  assert.ok(report.includes("Breeze"));
  crossing(map);
  const triangles = json.meshes.reduce((n, m) => n + json.accessors[m.primitives[0].attributes.POSITION].count / 3, 0);
  assert.ok(Number.isInteger(triangles) && triangles > 4000 && triangles < 64000);
  assert.ok(model.length < 3200000);
  summary.maxTriangles = Math.max(summary.maxTriangles, triangles);
  summary.maxBytes = Math.max(summary.maxBytes, model.length);
  summary.worlds++;
  if (!detailed) return;
  if (validator) {
    const { issues } = await validator.validateBytes(model);
    assert.equal(issues.numErrors + issues.numWarnings, 0, JSON.stringify(issues.messages.slice(0, 5)));
    summary.validated++;
  }
  assert.equal(sha(generate(dna).model), sha(model));
  compareHeights({ json, bin }, map);
  const m = kit.model(model);
  assert.equal(m.triangles, triangles);
  assert.equal(m.clips.length, 1);
  const [clip] = m.clips;
  assert.ok(clip.name === "Breeze" && clip.loop && clip.seconds === 8);
  for (const piece of m.parts) {
    assert.ok(piece.pos.every(Number.isFinite));
    assert.ok(piece.color.every((x) => x >= 0 && x <= 1));
  }
  const pose = (t) => kit.pose(m, { clip: "Breeze", time: t, loop: false });
  const start = pose(0);
  function displacement(t) {
    return Math.max(...pose(t).map((p, i) => Math.max(...p.map((v, k) => Math.abs(v - start[i][k])))));
  }
  assert.ok(displacement(1) > 0.2);
  summary.closure = Math.max(summary.closure, displacement(8));
  assert.ok(summary.closure < 1e-5);
}

const biomes = ["meadow", "alpine", "sakura", "ember", "lagoon", "frost"];
for (const bad of [
  { seed: 10000 },
  { biome: "stone" },
  { color: "#123" },
  { forest: 4.5 },
  { relief: -1 },
  { village: 101 },
  { river: NaN },
]) {
  assert.throws(() => generate(bad), /Living Worlds/);
}
for (const biome of biomes) {
  for (const n of [0, 55, 100])
    await check({ biome, seed: n === 100 ? 9999 : 1, forest: n, river: n, village: n, relief: n }, true);
}
await check({ biome: "sakura", seed: 31, relief: 55, forest: 80, village: 30, river: 80, color: "#c85a32" }, true);

const reference = generate();
for (const tweak of [
  { seed: 2 },
  { biome: "alpine" },
  { color: "#456abc" },
  { forest: 0 },
  { village: 0 },
  { river: 0 },
  { relief: 0 },
]) {
  const updated = generate(tweak);
  assert.notEqual(sha(unpackGlb(reference.model).bin), sha(unpackGlb(updated.model).bin));
  if (tweak.color) assert.deepEqual(updated.map, reference.map);
}
if (process.argv.includes("--wide")) {
  for (let i = 0; i < 300; i++) {
    const seed = (i * 4771) % 10000;
    await check(
      {
        seed,
        biome: biomes[i % 6],
        forest: i % 3 === 0 ? 100 : i % 17 === 0 ? 0 : 38 + (seed % 60),
        relief: i % 4 === 0 ? 100 : i % 7 === 0 ? 0 : 15 + (seed % 80),
        village: i % 5 === 0 ? 100 : i % 16 === 0 ? 0 : 15 + (seed % 80),
        river: i % 3 === 1 ? 100 : i % 19 === 0 ? 0 : 4 + (seed % 90),
      },
      false,
    );
  }
}
// Python and Rust execute a sealed copy of the modules. Exercise the actual
// packed imports and exported names after regenerating the makers page.
if (process.argv.includes("--sealed")) {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.NANOODLE_CHROME || undefined,
  });
  try {
    const page = await browser.newPage({ offline: true });
    await page.setContent(readFileSync(new URL(src("page-assets/makers/page.html")), "utf8"));
    for (const [i, biome] of biomes.entries()) {
      const settings = { biome, seed: (i * 2777) % 10000 };
      const model = await page.evaluate((settings) => {
        const { model } = modules["atelier/world/index.mjs"].generate(settings);
        let s = "";
        for (let i = 0; i < model.length; i += 8192) s += String.fromCharCode(...model.subarray(i, i + 8192));
        return btoa(s);
      }, settings);
      assert.equal(sha(Buffer.from(model, "base64")), sha(generate(settings).model), biome);
    }
    summary.sealed = biomes.length;
  } finally {
    await browser.close();
  }
}
console.log("✓ Living Worlds", JSON.stringify(summary));

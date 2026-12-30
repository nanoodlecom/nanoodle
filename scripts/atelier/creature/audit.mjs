/**
 * Check all learned rows and a small set of animated forms using the Game
 * reader. Set NANOODLE_JS or place the nanoodle-js checkout beside nanoodle.
 * An optional directory receives sample GLBs for an external glTF validator
 * and can contain the reference.f32 written by export.py.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const base = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../../nanoodle-js", import.meta.url));
const load = (file) => import(pathToFileURL(resolve(base, "src", file + ".mjs")));
const { stageKit } = await load("stage-kit");
const { build, generate, readParent } = await load("atelier/creature/index");
const { particle } = await load("atelier/creature/infer");
const { FAMILIES } = await load("atelier/creature/parent");
const { DATA, ROWS, LAYERS, FAMILIES: labels } = await load("atelier/creature/net");
const { faceFile } = await load("face/file");
const { checkedPlan, proposal } = await load("face/fit");
const { rigFace } = await load("face/rig");
const folder = process.argv[2];
if (folder) mkdirSync(folder, { recursive: true });
const scope = {};
stageKit(scope);
const k = scope.kit3d;
assert.deepEqual(FAMILIES, labels);
const count = ROWS * FAMILIES.length;
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const raw = Buffer.from(DATA, "base64");
const digest = sha(raw);
const moduleBytes = readFileSync(resolve(base, "src/atelier/creature/net.mjs"));
const cardFile = new URL("results.json", import.meta.url);
const metrics = JSON.parse(readFileSync(cardFile));
assert.equal(sha(readFileSync(new URL("train.py", import.meta.url))), metrics.train_sha256);
assert.equal(digest, metrics.sha256);
assert.equal(sha(moduleBytes), metrics.module_sha256);
assert.equal(raw.length, metrics.bytes);
assert.equal(moduleBytes.length, metrics.module_bytes);
assert.ok(moduleBytes.length <= 81000 && raw.length === 59392);
assert.equal(count, metrics.retained);
assert.deepEqual(LAYERS, metrics.architecture);
assert.ok(FAMILIES.every((family) => {
  const m = metrics.families[family];
  return m.selected === ROWS && m.median_coverage < m.median_coverage_family_mean;
}));

const file = folder && join(folder, "reference.f32");
const reference = file && existsSync(file) ? readFileSync(file) : null;
if (reference) assert.equal(reference.length, count * LAYERS.at(-1) * 4);
let error = 0;
for (let row = 0; row < count; row++) {
  const x = particle(row);
  assert.ok(x.every(Number.isFinite));
  const scores = x.slice(-FAMILIES.length);
  assert.equal(scores.indexOf(Math.max(...scores)), Math.floor(row / ROWS));
  if (reference) {
    x.forEach((v, j) => {
      error = Math.max(error, Math.abs(v - reference.readFloatLE((row * x.length + j) * 4)));
    });
  }
}
assert.ok(error < 0.00001);
const expr = (settings) => generate(settings).dna;
const text = (dna) => JSON.stringify(dna);
const forms = FAMILIES.map((family) => expr({ family }));
const traits = new Set();
for (const family of FAMILIES) {
  for (let seed = 1; seed <= ROWS; seed++) {
    const p = expr({ family, seed, mutation: 0 });
    assert.equal(p.family, family);
    assert.deepEqual(readParent(text(p)), p);
    traits.add(text(p.traits));
  }
}
assert.equal(traits.size, count);
const distinctSeeds = new Set();
for (let seed = 0; seed <= 9999; seed++) distinctSeeds.add(text(expr({ seed })));
assert.equal(distinctSeeds.size, 10000);
for (const a of forms) {
  for (const b of forms) {
    const parentA = text(a), parentB = text(b), plain = { parentA, parentB, mutation: 0 };
    assert.deepEqual(expr({ parentA, mutation: 0 }), a);
    assert.deepEqual(expr({ parentB, mutation: 0 }), b);
    assert.deepEqual(expr({ ...plain, blend: 0 }), a);
    assert.deepEqual(expr({ ...plain, blend: 100 }), b);
    const child = expr(plain);
    assert.deepEqual(child.traits, a.traits.map((v, i) => Math.round((v + b.traits[i]) / 2) + 0));
    if (a !== b) {
      const fromA = ["family", "crown", "ears", "tail"].filter((key) => child[key] === a[key]);
      assert.equal(fromA.length, 2);
    }
  }
}
let lineage = forms[0];
for (let seed = 0; seed < 300; seed++) {
  const next = expr({ seed, parentA: text(lineage), parentB: text(forms[seed % forms.length]) });
  assert.ok(text(next).length < 512);
  assert.deepEqual(readParent(text(next)), next);
  lineage = next;
}
const good = forms[0];
// On an exact half-step between -1 and 0 rounding can otherwise return -0,
// which loses its sign when serialized and breaks strict DNA round trips.
const half = expr({
  parentA: text({ ...good, traits: Array(24).fill(-1) }),
  parentB: text({ ...good, traits: Array(24).fill(0) }),
  mutation: 0,
});
assert.deepEqual(half.traits, Array(24).fill(0));
for (const bad of [
  null, "", "null", "[]", "{}", "not DNA", text(good).replace('{"kind"', '{"v":1,"kind"'),
  text(good) + " ".repeat(2048), text({ ...good, color: "data:image/png" }),
  text({ ...good, traits: ["3", ...good.traits.slice(1)] }), text({ ...good, traits: good.traits.slice(1) }),
  text({ ...good, traits: Array(24).fill(10001) }), text({ ...good, family: "toString" }),
  text({ ...good, v: 2 }), text({ ...good, extra: "url" }),
]) assert.throws(() => readParent(bad), /DNA/);
assert.equal(expr({ ears: 0 }).traits[15], -10000);
assert.equal(expr({ ears: 100 }).traits[15], 10000);
assert.equal(expr({ color: "#bAda55" }).color, "#bada55");
assert.notDeepEqual(expr({ seed: 17, mutation: 100 }), expr({ seed: 17, mutation: 0 }));
console.log("Checked synthetic family scores and inheritance on " + count + " quantized rows.");

function inspect(m) {
  // The Chromium loop and the Node host must send identical preview bytes.
  // Enforce float32 rest transforms and remove signed pole noise in meshes.
  for (const node of m.json.nodes) {
    for (const key of ["translation", "rotation", "scale"]) {
      assert.deepEqual(node[key], node[key].map(Math.fround));
    }
  }
  for (const mesh of m.json.meshes) for (const primitive of mesh.primitives) {
    for (const key of ["POSITION", "NORMAL"]) {
      const accessor = m.json.accessors[primitive.attributes[key]];
      const view = m.json.bufferViews[accessor.bufferView];
      const values = new Float32Array(m.bin.buffer, m.bin.byteOffset + view.byteOffset, accessor.count * 3);
      assert.ok(values.every((v) => Object.is(v, 0) || Math.abs(v) >= 1e-10));
    }
  }
  assert.deepEqual(m.clips.map((c) => c.name), ["Idle", "Run", "Jump", "Cast"]);
  assert.deepEqual(m.clips.map((c) => c.loop), [true, true, false, false]);
  const feet = ["LeftFoot", "RightFoot"].map((name) => m.nodes.findIndex((n) => n.name === name));
  const root = m.nodes.findIndex((n) => n.name === "Root");
  const report = generate({ parentA: text(m.json.asset.extras.nanoodleCreature), mutation: 0 }).report;
  const speed = Number(/at ([0-9.]+) m\/s/.exec(report)[1]);
  const predictedJump = Number(/about ([0-9.]+) m/.exec(report)[1]);
  const stance = [[], []];
  let floor = Infinity, lift = 0, jumpHeight = 0, poses = 0, closureError = 0;
  for (const clip of m.clips) {
    let motion = 0;
    const keys = clip.tracks[0].times;
    // Sample every exported key and every midpoint after loading the file.
    for (let i = 0; i < 2 * keys.length - 1; i++) {
      const time = 0.5 * (keys[Math.floor(i / 2)] + keys[Math.ceil(i / 2)]);
      const w = k.pose(m, { clip: clip.name, time, loop: false });
      let bottom = Infinity;
      for (const part of m.parts) {
        const mat = w[part.node], { pos } = part;
        for (let j = 0; j < pos.length; j += 3) {
          const y = pos[j] * mat[1] + pos[j + 1] * mat[5] + pos[j + 2] * mat[9] + mat[13];
          if (y < bottom) bottom = y;
        }
      }
      assert.ok(Number.isFinite(bottom));
      floor = Math.min(floor, bottom);
      if (clip.name === "Idle" || clip.name === "Cast") lift = Math.max(lift, bottom);
      if (clip.name === "Jump") jumpHeight = Math.max(jumpHeight, w[root][13]);
      if (clip.name === "Run") {
        const phase = time / clip.seconds;
        for (const [j, foot] of feet.entries()) {
          const t = phase - j * 0.5;
          if (t >= 0 && t <= 0.39) {
            stance[j].push(w[foot][14] + speed * time);
            lift = Math.max(lift, bottom);
          }
        }
      }
      poses++;
    }
    for (const { w, values } of clip.tracks) {
      assert.ok(values.every(Number.isFinite));
      for (let j = 0; j < values.length; j++)
        motion = Math.max(motion, Math.abs(values[j] - values[j % w]));
      if (clip.loop) for (let j = 0; j < w; j++) {
        closureError = Math.max(closureError, Math.abs(values[j] - values[values.length - w + j]));
      }
    }
    assert.ok(motion > 0.025, "stationary clip: " + clip.name);
  }
  const drift = Math.max(...stance.map((phases) => {
    assert.ok(phases.length >= 4);
    return Math.max(...phases) - Math.min(...phases);
  }));
  assert.ok(drift < 0.005, "stance drift at the reported speed " + drift);
  assert.ok(lift < 0.002, "above the floor during stance by " + lift);
  assert.ok(jumpHeight > 0.25 && Math.abs(predictedJump - jumpHeight) < 0.015);
  assert.ok(closureError < 0.00001);
  assert.ok(floor > -0.002, "below the floor by " + Math.abs(floor));
  return { poses, floor, lift, jumpHeight, closureError, drift };
}

const hybrids = FAMILIES.map((family, i) => expr({
  seed: 23 + i, parentA: text(forms[i]), parentB: text(forms[(i + 3) % forms.length]),
  family, ears: i % 2 ? 100 : 0, mutation: 24,
}));
const rows = [];
for (const [i, dna] of [...forms, ...hybrids].entries()) {
  const name = i < forms.length ? labels[i] : "hybrid-" + (i - forms.length + 1);
  const bytes = build(k, dna), model = k.model(bytes);
  assert.deepEqual(model.json.asset.extras.nanoodleCreature, dna);
  assert.ok(bytes.length < 1500000 && model.triangles > 10000 && model.triangles < 45000);
  if (folder) writeFileSync(join(folder, name + ".glb"), bytes);
  const checked = inspect(model);
  if (!i) assert.equal(sha(bytes), sha(build(k, expr({ parentA: text(dna), mutation: 0 }))));
  const source = faceFile(bytes);
  const fit = checkedPlan(JSON.stringify({ fit: proposal(source) }), source);
  assert.deepEqual(Object.keys(fit.parts).sort(), ["head", "leftBrow", "leftEye", "mouth", "rightBrow", "rightEye"]);
  const rigged = k.model(rigFace(source, fit).bytes);
  assert.ok(rigged.face?.gestures.includes("blink") && rigged.clips.length === 4);
  rows.push({ name, bytes: bytes.length, triangles: model.triangles, ...checked });
  console.log(name, bytes.length, "bytes,", checked.poses, "poses,", checked.floor.toFixed(7), "m lowest");
}
// Hand-edited DNA at the corners of the accepted domain. Long tails on a
// low winged body used to clip the floor during the Cast windup and release.
for (const tail of ["storm", "reef"]) {
  const traits = Array(24).fill(-10000);
  for (const gene of [13, 15, 18, 19, 20, 21, 22, 23]) traits[gene] = 10000;
  const test = readParent(text({ ...good, family: "ember", tail, traits }));
  inspect(k.model(build(k, test)));
}
const result = {
  net: digest, rows: count, distinct: traits.size, distinctSeeds: distinctSeeds.size, maxReferenceError: reference ? error : null,
  models: rows.length, poses: rows.reduce((n, r) => n + r.poses, 0), floor: Math.min(...rows.map((r) => r.floor)),
  maxLoopDifference: Math.max(...rows.map((r) => r.closureError)),
  maxStanceDrift: Math.max(...rows.map((r) => r.drift)),
  maxStanceLift: Math.max(...rows.map((r) => r.lift)),
  maxBytes: Math.max(...rows.map((r) => r.bytes)), maxTriangles: Math.max(...rows.map((r) => r.triangles)),
};
console.log(JSON.stringify(result, null, 2));
if (folder) writeFileSync(join(folder, "audit.json"), JSON.stringify({ result, rows }, null, 2) + "\n");

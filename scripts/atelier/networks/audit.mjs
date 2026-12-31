// node scripts/atelier/networks/audit.mjs [absolute or relative path to runs/]
// Optional reference.f32 files come directly from export.py on training hosts.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const src = resolve(process.env.NANOODLE_JS || resolve(import.meta.dirname, "../../../../nanoodle-js"), "src");
const moduleAt = name => import(pathToFileURL(resolve(src, name + ".mjs")));
const { unpackGenerator } = await moduleAt("atelier/particle-generator");
const { gameKit, gameNetwork } = await moduleAt("game-networks");
const { gamePage, unpackGame } = await moduleAt("game-kit");
const digest = b => createHash("sha256").update(b).digest("hex");
const kinds = ["collision", "effects", "steering"];
const networks = Object.fromEntries(kinds.map(k => [k, gameNetwork(k + "net").network]));
const kit = gameKit(networks);
const html = gamePage("<!doctype html><canvas></canvas>", { networks });
assert.deepEqual(unpackGame(html).networks, networks);
assert(Buffer.byteLength(html) < 72 * 1024, "Combined standalone Game helper size");

for (const kind of kinds) {
  const name = "atelier/networks/" + kind;
  const receipt = JSON.parse(readFileSync(resolve(import.meta.dirname, "results", kind + ".json"), "utf8"));
  const net = (await moduleAt(name))[kind.toUpperCase() + "_NET"];
  const bytes = readFileSync(resolve(src, name + ".mjs"));
  assert.equal(digest(bytes), receipt.file_sha256);
  assert.equal(digest(Buffer.from(net.data, "base64")), receipt.sha256);
  assert.equal(bytes.length, receipt.file_bytes);
  assert(bytes.length <= 16 * 1024);
  assert.equal(receipt.steps, receipt.step);
  assert.equal(receipt.served_rows, net.rows);
  assert(html.includes(net.data));
  const ref = process.argv[2] && readFileSync(resolve(process.argv[2], kind, "reference.f32"));
  if (ref) assert.equal(ref.length, net.rows * net.outputs * 4);
  const generate = unpackGenerator(net, { clamp: false, retain: Math.sqrt(.96) });
  let worst = 0;
  const seen = new Set();
  for (let seed = 0; seed < 10000; seed++) {
    const profile = generate(seed);
    assert(profile.every(Number.isFinite));
    seen.add(digest(Buffer.from(Float32Array.from(profile).buffer)));
    if (ref && seed < net.rows) for (let j = 0; j < net.outputs; j++) {
      const expected = ref.readFloatLE(4 * (seed * net.outputs + j));
      worst = Math.max(worst, Math.abs(profile[j] - expected) / Math.max(1, Math.abs(expected)));
    }
  }
  assert.equal(seen.size, 10000);
  assert(worst < .0001, kind + " diverged from Python: " + worst);
  console.log(kind, seen.size, "distinct profiles,", bytes.length, "source bytes",
    ref ? "max scaled difference " + worst.toPrecision(3) : "(no float reference supplied)");
}

// Exercise actual gameplay over all seeds, including higher banks of the prior.
// Check the intended ordering over the population, never require a single trajectory.
const avg = values => values.reduce((a,b)=>a+b,0) / values.length;
const samples = Object.fromEntries(["rubber","stone","gel","sparks","dust","bloom"].map(style => [style, []]));
const point = { x: 0, y: 0, r: 12, vx: 180, vy: 6 };
const post = { x: 23, y: 0, r: 12, mass: 0 };
for (let seed = 0; seed < 10000; seed++) {
  for (const style of ["rubber", "stone", "gel"]) {
    const hit = kit.collision(point, post, { seed, style, strength: 100 });
    assert(hit.restitution >= 0 && hit.restitution <= 1);
    assert(hit.squash >= 0 && hit.squash <= .45);
    assert(hit.a.vx <= 0 && hit.a.x === -1 && hit.b.x === post.x);
    assert(Math.hypot(hit.a.vx, hit.a.vy) <= Math.hypot(point.vx, point.vy) + 1e-6);
    samples[style].push(hit.restitution);
  }
  for (const style of ["sparks","dust","bloom"]) {
    const particles = kit.effects(point, { style, seed, strength: 100 });
    assert(particles.length > 0 && particles.length <= 64);
    for (const p of particles) {
      assert(p.life > 0 && p.life <= 1.6 && p.delay <= .32);
      assert(Number.isFinite(p.vx + p.vy + p.ax + p.ay) && p.size > 0);
    }
    samples[style].push(avg(particles.map(p=>Math.hypot(p.vx, p.vy))));
  }
  for (const style of ["seek", "orbit", "evade"]) {
    const v = kit.steering(point, post, { seed, style, speed: 100, time: seed / 240 });
    assert(Math.hypot(v.vx, v.vy) <= 100 + 1e-8);
  }
}
const means = Object.fromEntries(Object.entries(samples).map(([name, values])=>[name, Number(avg(values).toFixed(4))]));
assert(means.rubber > means.stone && means.stone > means.gel);
assert(means.sparks > means.bloom && means.bloom > means.dust);
console.log("Average restitution and average particle speed across all seeds", means);
console.log("Standalone bytes including all three kits and a blank canvas", Buffer.byteLength(html));

// A single turn can look correct while an orbit slowly drifts. Simulate
// eight seconds per style and seed, cycling through three update rates.
const destination = { x: 0, y: 0 };
const styles = ["seek", "orbit", "evade"];
const distances = Object.fromEntries(styles.map(style => [style, []]));
for (let seed = 0; seed < 10000; seed++) {
  const fps = [30, 60, 120][seed % 3];
  const dt = 1 / fps;
  for (const style of styles) {
    const actor = { x: 185, y: 0, vx: 0, vy: 0 };
    const options = { style, seed, speed: 92, radius: 70, strength: 70, dt, time: 0 };
    for (let tick = 0; tick < 8 * fps; tick++) {
      options.time = tick * dt;
      const v = kit.steering(actor, destination, options);
      assert(v.vx ** 2 + v.vy ** 2 <= options.speed ** 2 + 1e-6);
      actor.vx = v.vx;
      actor.vy = v.vy;
      actor.x += dt * v.vx;
      actor.y += dt * v.vy;
    }
    distances[style].push(Math.hypot(actor.x, actor.y));
  }
}
for (const [style, values] of Object.entries(distances)) {
  values.sort((a, b) => a - b);
  const median = (values[4999] + values[5000]) / 2;
  console.log(style, "distance at 8 seconds (min, median, max)",
    ...[values[0], median, values.at(-1)].map(d => d.toFixed(3)));
  if (style === "seek") assert(values.at(-1) < 1);
  if (style === "evade") assert(values[0] > 450);
  if (style === "orbit") {
    assert(values[0] > 60 && values.at(-1) < 80);
    assert(Math.abs(median - 70) < 1);
  }
}

// Compare the analytic sweep against a numerical minimum of the signed
// distance along the path. This oracle never uses the solver's edge or arc times.
function auditSweeps(count) {
  let state = 43, hits = 0, swept = 0;
  function between(lo, hi) {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return lo + (hi - lo) * (state / 4294967296);
  }
  const energy = (a, m) => m * (a.vx ** 2 + a.vy ** 2);
  const shape = box => box ? {w: between(2, 42), h: between(2, 52)} : {r: between(.25, 27)};
  for (let i = 0; i < count; i++) {
    const dt = between(.002, .22);
    const a = { x: between(-95, 95), y: between(-85, 85), vx: between(-850, 850),
      vy: between(-800, 800), mass: between(.1, 5), ...shape(i & 1) };
    const b = { x: 0, y: 0, ...shape(i & 2), ...((i & 4) ?
      { mass: between(.1, 5), vx: between(-180, 180), vy: between(-180, 180) } : { mass: 0, vx: 0, vy: 0 }) };
    const w = ((a.w || 0) + (b.w || 0)) / 2, h = ((a.h || 0) + (b.h || 0)) / 2;
    const r = (a.r || 0) + (b.r || 0);
    function distance(a, b, t) {
      const x = Math.abs(a.x - b.x + (a.vx - b.vx) * t) - w;
      const y = Math.abs(a.y - b.y + (a.vy - b.vy) * t) - h;
      return Math.hypot(Math.max(x, 0), Math.max(y, 0)) + Math.min(Math.max(x, y), 0) - r;
    }
    let lo = 0, hi = dt;
    for (let j = 0; j < 72; j++) {
      const left = (lo * 2 + hi) / 3, right = (lo + hi * 2) / 3;
      if (distance(a, b, left) < distance(a, b, right)) hi = right;
      else lo = left;
    }
    const closest = (lo + hi) / 2;
    const options = { dt, seed: i % 10000, style: ["rubber", "stone", "gel"][i % 3] };
    const hit = kit.collision(a, b, options);
    assert.equal(!!hit, distance(a, b, closest) <= 0, "Missed or false contact at pair " + i);
    if (!hit) continue;
    hits++;
    lo = 0; hi = closest;
    for (let j = 0; j < 55; j++) {
      const mid = (hi + lo) / 2;
      if (distance(a, b, mid) > 0) lo = mid;
      else hi = mid;
    }
    assert(Math.abs(hit.time - hi) < 1e-8);
    if (hit.time > 0) swept++;
    assert(Math.abs(distance(hit.a, hit.b, 0)) < 1e-7);
    assert(Math.abs(Math.hypot(hit.nx, hit.ny) - 1) < 1e-8);
    assert(energy(hit.a, a.mass) + energy(hit.b, b.mass) <= energy(a, a.mass) + energy(b, b.mass) + 1e-6);
    const reverse = kit.collision(b, a, options);
    for (const key of ["vx","vy"]) {
      if (b.mass) assert(Math.abs((hit.a[key] - a[key]) * a.mass + (hit.b[key] - b[key]) * b.mass) < 1e-7);
      assert(Math.abs(hit.a[key] - reverse.b[key]) < 1e-7);
      assert(Math.abs(hit.b[key] - reverse.a[key]) < 1e-7);
    }
  }
  console.log(count, "random pairs,", hits, "contacts,", swept, "after motion");
}
auditSweeps(50000);

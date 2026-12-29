#!/usr/bin/env node
// The inference modules live on the editor side of the Game boundary. Check
// the assets, public face vocabulary, demo graph and saved fit without chat.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { GENERATORS } from "../vendor/face/gestures.mjs";

// If the matching JS checkout is present, also check the two generated
// pages and the game template against the same sources as the offline kit.
if (process.env.NANOODLE_JS || existsSync(new URL("../../nanoodle-js/src/game-kit.mjs", import.meta.url))) {
  const { syncSite } = await import("./face/sync-site.mjs");
  await syncSite({ check: true });
}
const read = (name) => readFileSync(new URL("../" + name, import.meta.url));
const text = (name) => read(name).toString("utf8").trim();
const example = (name) => JSON.parse(text("examples/face/" + name + ".json"));
const hashes = text("vendor/face/SHA256SUMS")
  .split("\n")
  .map((line) => line.split("  "));
assert.deepEqual(
  hashes.map(([, file]) => file),
  ["acoustic.mjs", "gestures.mjs", "opening.mjs", "words.mjs"],
);
let total = 0;
for (const [expected, file] of hashes) {
  const bytes = read("vendor/face/" + file);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), expected, file);
  total += bytes.length;
}
assert(total <= 512 * 1024, "Review inference size before shipping larger face models");
assert.equal(GENERATORS.length, 18);
for (const g of GENERATORS) {
  assert.equal(g.labels.length, 1, "One network per gesture");
  assert.equal(g.takes, 8);
  assert.equal(Buffer.from(g.particles, "base64").length, g.takes * g.z * 4);
}
const schema = example("game-interface.schema"),
  api = example("pip-speech.controls");
assert.equal(schema.additionalProperties, false);
assert.deepEqual(Object.keys(schema.properties), ["version", "front", "controls", "gestures", "clip", "seconds"]);
assert.deepEqual(Object.keys(api), Object.keys(schema.properties));
assert.deepEqual(
  GENERATORS.map((g) => g.labels[0]),
  schema.properties.gestures.items.enum,
);
assert.deepEqual(api.gestures, schema.properties.gestures.items.enum);
assert.equal(api.version, 1);
assert.equal(api.controls.length, 13);
assert(api.controls.every((k) => schema.properties.controls.items.enum.includes(k)));
assert.equal(new Set(api.controls).size, 13);
assert.equal(api.clip, "Speech");
assert.equal(Buffer.byteLength(JSON.stringify(api)), 348);
function readModel(name) {
  const bytes = read("examples/face/" + name + ".glb");
  assert.equal(bytes.readUInt32LE(0), 0x46546c67);
  assert.equal(bytes.readUInt32LE(8), bytes.length);
  return JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString());
}
const gltf = readModel("pip-rig");
const rig = gltf.asset.extras.nanoodleFace;
assert.equal(rig.version, api.version);
assert.equal(rig.front, api.front);
assert.equal(rig.clip, undefined);
assert(gltf.animations.some((a) => a.name === "Idle"));
assert.deepEqual(new Set(rig.bindings.flatMap(([, keys]) => keys.filter(Boolean))), new Set(api.controls));
assert.deepEqual(new Set(Object.keys(rig.poses)), new Set(api.gestures));
assert.doesNotMatch(JSON.stringify(rig), /particles|layers|context|mouthCues/);
function checkAudio(name, contract) {
  const wav = read("examples/face/" + name + ".wav");
  assert.equal(wav.toString("ascii", 8, 12), "WAVE");
  const data = wav.indexOf("data", 12);
  assert(data > 12);
  const size = wav.readUInt32LE(data + 4);
  assert(data + 8 + size <= wav.length);
  assert.equal(size / wav.readUInt32LE(28), contract.seconds);
}
checkAudio("pip", api);

// Instant play packages the baked output of the pirate graph. Check it even
// in a website-only checkout, where the full SDK replay isn't available.
const captain = example("captain.controls");
assert.deepEqual(captain, { ...api, seconds: 8.3 });
assert.equal(Buffer.byteLength(JSON.stringify(captain)), 347);
checkAudio("captain", captain);
const ship = readModel("captain-speech");
const face = ship.asset.extras.nanoodleFace;
for (const key of ["version", "front", "clip", "seconds"]) assert.equal(face[key], captain[key]);
assert.deepEqual(new Set(face.bindings.flatMap(([, keys]) => keys.filter(Boolean))), new Set(captain.controls));
assert.deepEqual(new Set(Object.keys(face.poses)), new Set(captain.gestures));
assert.doesNotMatch(JSON.stringify(face), /particles|layers|context|mouthCues/);
assert(ship.animations.some((a) => a.name === "Idle"));
const speech = ship.animations.find((a) => a.name === captain.clip);
assert(speech.channels.some((c) => c.target.path === "weights"));
const duration = Math.max(...speech.samplers.map((s) => ship.accessors[s.input].max[0]));
assert(Math.abs(duration - captain.seconds) < 1e-5);
const intro = text("guide/run-headless.html").split('id="face-rig"')[1].split("<h3")[0];
const launch = intro.match(/href="\/play#g=([\w-]+)"/)?.[1];
assert(launch, "The guide needs a local example");
assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(launch, "base64url"))), { v: 1, ...example("pip-local") });
for (const [, file] of intro.matchAll(/href="\/(examples\/face\/[^"]+)"/g)) assert(read(file).length > 0);
const full = example("pip-complete");
assert.deepEqual(new Set(full.nodes.map((n) => n.type)), new Set(["image", "build3d", "facerig", "tts", "lipsync3d", "game"]));
const inputs = (id) =>
  full.links
    .filter((l) => l.to.node === id)
    .map((l) => l.from.node + "." + l.from.port + ">" + l.to.port)
    .sort();
assert.equal(full.nodes.find((n) => n.id === "portrait").fields.model, "meta/muse-image-2");
for (const id of ["draw", "rig", "game"])
  assert.equal(full.nodes.find((n) => n.id === id).fields.model, "google/gemini-4-helium");
assert.deepEqual(inputs("draw"), ["portrait.image>image"]);
assert.deepEqual(inputs("rig"), ["draw.model>mesh"]);
assert.deepEqual(inputs("sync"), ["rig.model>mesh", "voice.audio>audio"]);
assert.deepEqual(inputs("game"), ["sync.audio>audio", "sync.model>mesh"]);
assert.doesNotMatch(JSON.stringify(full), /data:|nanoodleFace|particles|mouthCues/);
console.log(
  "✓ Face Rig and Lip Sync 3D. Checked the public interface, Pip, six-step graph and " +
    total +
    " bytes of inference modules.",
);

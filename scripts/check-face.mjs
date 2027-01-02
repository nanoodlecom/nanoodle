#!/usr/bin/env node
// The inference modules live on the editor side of the Game boundary. Check
// the assets, public face vocabulary, demo graph and saved fit without chat.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { inlineWordmark, syncConnector } from "./lib/brand-icons.mjs";
import { GENERATORS } from "../vendor/face/gestures.mjs";
import { PHONES } from "../vendor/face/phones.mjs";
import { VOICE } from "../vendor/face/voice.mjs";

// If the matching JS checkout is present, also check the two generated
// pages and the game template against the same sources as the offline kit.
if (process.env.NANOODLE_JS || existsSync(new URL("../../nanoodle-js/src/game-kit.mjs", import.meta.url))) {
  const { syncSite } = await import("./face/sync-site.mjs");
  await syncSite({ check: true });
  await import("./voice/motion.mjs");
}
const read = (name) => readFileSync(new URL("../" + name, import.meta.url));
const text = (name) => read(name).toString("utf8").trim();
const example = (name) => JSON.parse(text("examples/face/" + name + ".json"));
const hashes = text("vendor/face/SHA256SUMS")
  .split("\n")
  .map((line) => line.split("  "));
assert.deepEqual(
  hashes.map(([, file]) => file),
  ["acoustic.mjs", "gestures.mjs", "opening.mjs", "phones.mjs", "voice.mjs", "words.mjs"],
);
let total = 0, voiceBytes = 0;
for (const [expected, file] of hashes) {
  const bytes = read("vendor/face/" + file);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), expected, file);
  total += bytes.length;
  if (file === "phones.mjs" || file === "voice.mjs") voiceBytes += bytes.length;
}
// The recorded-line models stay in the editor. Only the new pronunciation
// and synthesis data ship in games that can say new words.
assert(total - voiceBytes <= 512 * 1024, "Review inference size before shipping larger face models");
assert(voiceBytes <= 1240 * 1024, "Review offline game voice size before adding more data");
const pronunciation = JSON.parse(text("vendor/face/phones.json"));
assert.equal(pronunciation.sha256, createHash("sha256").update(read("vendor/face/phones.mjs")).digest("hex"));
assert.equal(PHONES.phones[0], "pau");
assert.equal(PHONES.shapes.length, PHONES.phones.length);
const voice = JSON.parse(text("vendor/face/voice.json"));
const report = JSON.parse(text("scripts/voice/particles-test.json"));
assert.equal(report.model, voice.sha256, "Measure the exported generators for this release");
assert.equal(report.split, "test");
assert.equal(voice.sha256, createHash("sha256").update(read("vendor/face/voice.mjs")).digest("hex"));
assert.equal(VOICE.hz, 16000);
assert.match(VOICE.notice, /ten conditional ParticleGANs on CMU ARCTIC speech and one on CMUdict/);
assert.deepEqual(VOICE.profiles, ["bright", "warm", "clear", "deep"]);
assert.equal(voice.words, VOICE.common.trim().split(/\s+/).length / 2);
assert.equal(VOICE.readout.centers.length, VOICE.profiles.length);
assert.equal(VOICE.readout.head.length, VOICE.profiles.length);
assert(VOICE.readout.width > 0);
const voiceGroups = { pulses: 128, fricatives: 512, delivery: 204, accents: 32, phonation: 128 };
const sequences = {
  phones: PHONES, filter: VOICE.filter, affinity: VOICE.accents.affinity,
  render: VOICE.render, stability: VOICE.stability, subband: VOICE.subband,
};
const temporal = JSON.parse(text("scripts/voice/sequence-report.json"));
assert.equal(temporal.model, voice.sha256);
assert.equal(temporal.spelling, pronunciation.sha256);
const previous = JSON.parse(text("scripts/voice/studio4.json"));
const release = JSON.parse(text("scripts/voice/studio5.json"));
assert.deepEqual(release.models.studio4, previous.models.studio4);
assert.equal(release.models.studio5.voice, voice.sha256);
assert.equal(release.models.studio5.phones, pronunciation.sha256);
assert.equal(release.models.studio5.bytes, voiceBytes);
assert.deepEqual(release.models.studio5.testWords, temporal.int8Test);
assert.equal(release.game.lines, createHash("sha256").update(read("scripts/voice/watch.json")).digest("hex"));
assert.equal(release.selection.lines, createHash("sha256").update(read("scripts/voice/delivery-dev.json")).digest("hex"));
const cue = VOICE.delivery.direction;
assert.deepEqual(cue.labels, ["natural", "upbeat", "gentle"]);
const direction = voice.particlegan.delivery.direction;
checkRecipe(direction);
assert.equal(direction.config.pg, "0.20.1");
assert.equal(direction.config.hndl, "0.19.2");
assert.equal(direction.config.spec, read("scripts/voice/delivery.hndl").toString("utf8"));
assert.equal(direction.config.base, previous.models.studio4.voice);
assert.equal(direction.config.source, voice.particlegan.delivery.config.hash);
assert.equal(direction.config.locked, new Set(voice.particlegan.delivery.priorIds.flat()).size);
assert.deepEqual(direction.config.labels, cue.labels);
assert(direction.priorMAE > 0 && direction.normalizedMAE < 0.02);
assert.equal(cue.width, 16);
const shape = { input: 16 * (VOICE.delivery.z + VOICE.profiles.length + cue.labels.length),
  gate: 16 * 24, up: 16 * 24, down: 24 * 16, out: 80 * 16 };
for (const [part, count] of Object.entries(shape)) {
  const [step, packed] = cue[part];
  assert(Number.isFinite(step) && step > 0);
  const data = Buffer.from(packed, "base64");
  assert.equal(data.length, count);
  assert(data.some(v => v !== 0));
}
assert.equal(direction.parameters, Object.values(shape).reduce((n, v) => n + v, 0));
const measurements = release.delivery;
assert.equal(measurements.model, voice.sha256);
assert.equal(measurements.spec, createHash("sha256").update(read("scripts/voice/delivery.hndl")).digest("hex"));
assert.equal(measurements.split, "test");
assert.equal(measurements.step, direction.step);
assert.equal(measurements.rows, VOICE.delivery.gain.length * 2);
assert(measurements.naturalParity.max < 1e-4 && measurements.styleParity.max < 1e-4);
assert(measurements.quantiles.mean.conditioned < measurements.quantiles.mean.natural);
const selected = release.selection.trials.find(t => t.id === release.selection.selected);
assert.equal(selected.digest, voice.sha256);
assert.equal(selected.recipe.seed, direction.config.seed);
assert.equal(selected.recipe.steps, direction.config.steps);
assert.equal(selected.matched, selected.clips);
assert.equal(release.game.voice, voice.sha256);
assert.equal(release.game.phones, pronunciation.sha256);
assert.equal(release.game.reference, previous.models.studio4.voice);
assert.equal(release.game.identicalNatural, release.game.natural.clips);
assert.equal(release.fourTakes.voice, voice.sha256);
assert.equal(release.fourTakes.phones, pronunciation.sha256);
assert.equal(release.fourTakes.lines, release.game.lines);
assert.equal(release.fourTakes.pairs, 4 * release.game.natural.clips);
assert.equal(release.fourTakes.distinct, release.fourTakes.pairs);
for (const label of cue.labels.slice(1)) {
  const { current, previous } = release.game[label];
  assert.equal(current.words, previous.words);
  assert.equal(current.clips, release.game.natural.clips);
  assert.equal(current.matched, current.clips);
}
const comparison = release.spelling;
assert.equal(comparison.previous, previous.models.studio4.phones);
assert.equal(comparison.current, pronunciation.sha256);
for (const [part, count] of [[comparison.dev, temporal.int8Dev], [comparison.test, temporal.int8Test]]) {
  assert.equal(part.words, count.words);
  assert.equal(part.currentExact - part.previousExact, part.fixed - part.lost);
  assert.equal(part.currentExact, Math.round(count.exact * count.words));
}
const bestWordFit = comparison.developmentTrials[0];
assert.equal(bestWordFit.step, pronunciation.particlegan.step);
assert.equal(bestWordFit.seed, pronunciation.particlegan.config.seed);
assert.equal(bestWordFit.samples, pronunciation.particlegan.calibration.samples);
assert.equal(bestWordFit.exact, comparison.dev.currentExact);
assert.equal(bestWordFit.phoneEdits, comparison.dev.currentEdits);
assert(comparison.developmentTrials.every(t => t.exact < bestWordFit.exact ||
  (t.exact === bestWordFit.exact && t.phoneEdits >= bestWordFit.phoneEdits)));
assert.deepEqual(pronunciation.particlegan, voice.particlegan.phones);
assert.deepEqual(Object.keys(voice.particlegan).sort(), [...Object.keys(voiceGroups), ...Object.keys(sequences)].sort());
function checkRecipe(info) {
  assert(info.step > 0 && info.step <= info.config.steps && info.config.pg);
  assert.match(info.config.recipe, /model='gan'/);
  assert.match(info.config.recipe, /conditioning='conditional'/);
  assert.match(info.config.recipe, /prior_kind='particles'/);
  assert.match(info.config.recipe, /prior_update='learned'/);
  assert.match(info.config.recipe, /num_particles=20000\b/);
}
assert.equal(temporal.split, "dev");
for (const [group, model] of Object.entries(sequences)) {
  const info = voice.particlegan[group], measured = temporal[group];
  const { z, prior, gain, lift, scale } = model.latent;
  const layers = model.layers ?? [...model.encoder, model.time, model.expand, ...model.decoder, model.head, ...model.fine];
  assert.equal(info.group, group);
  assert.equal(info.config.group, group);
  assert.equal(info.step, info.fit.step);
  assert.equal(info.step, measured.step);
  checkRecipe(info);
  assert(info.shift > 0 && info.fit.projectionRms > 0);
  assert.equal(info.fit.layerRms.length, layers.length);
  assert(info.fit.layerRms.every(x => Number.isFinite(x) && x > 0), group + " has a frozen layer");
  assert(info.fit.changedRows >= measured.exported && info.fit.changedRows <= measured.prior);
  assert.equal(z, info.config.z);
  assert(gain > 0 && scale > 0 && z > 0);
  assert.equal(Buffer.from(lift, "base64").length, layers[0][2].length * z);
  assert.equal(info.rows.length, measured.exported);
  assert.equal(new Set(info.rows).size, measured.exported);
  assert(info.rows.every(i => Number.isInteger(i) && i >= 0 && i < measured.prior));
  const table = Buffer.from(prior, "base64");
  assert.equal(measured.prior, 20000);
  assert.equal(measured.exported, 64);
  assert.equal(info.changedInt8Rows, measured.exported, group + " reused an untrained particle");
  assert.equal(table.length, z * measured.exported);
  assert.equal(new Set(info.rows.map((_, i) => table.subarray(i * z, (i + 1) * z).toString("hex"))).size, measured.exported);
  assert(measured.jsMAE < 1e-4 && measured.jsParticleMAE > 1e-7 && measured.particleMAE > 0);
  assert(measured.pairedLoss <= measured.baselineLoss * 1.02, group + " regressed against the warm start");
}
for (const key of ["int8Dev", "int8Test"]) {
  assert.equal(temporal[key].words, pronunciation.initial[key].words);
  assert.equal(temporal[key].empty, 0);
  assert(temporal[key].exact >= pronunciation.initial[key].exact, "Review pronunciation accuracy");
}
assert.equal(VOICE.alternates.repeat, true);
assert.equal(VOICE.accents.syllables, voiceGroups.accents);
for (const [group, rows] of Object.entries(voiceGroups)) {
  const info = voice.particlegan[group];
  assert.equal(info.group, group);
  checkRecipe(info);
  assert(info.shift > 0 && info.quantizationMAE < 0.012);
  const net = VOICE[group];
  const measured = report[group];
  assert.equal(measured.step, info.step);
  assert.equal(measured.exported, rows);
  const readers = ["slt", "bdl", "clb", "rms"];
  const classes = group === "accents"
    ? readers.flatMap(r => ["weak", "strong", "weak-end", "strong-end"].map(s => r + "-" + s))
    : readers;
  assert.deepEqual(info.config.speakers, classes);
  assert.deepEqual(Object.keys(measured.speakers), info.config.speakers);
  assert(net.condition > 0 && net.condition === info.config.condition);
  assert.equal(net.z, info.config.z);
  const perClass = group === "delivery" || group === "accents";
  const exported = perClass ? rows * classes.length : rows;
  assert.equal(net.gain.length, exported);
  assert.equal(net.mean.length, info.config.shape[1]);
  assert.equal(net.scale.length, net.mean.length);
  assert.equal(Buffer.from(net.prior, "base64").byteLength, exported * net.z);
  const first = net.layers[0];
  if (net.counts) {
    assert.equal(net.counts.length, 256);
    assert.equal(net.counts.reduce((a, b) => a + b, 0), 4096);
    assert(net.layers.every(layer => Array.isArray(layer[4]) && Buffer.from(layer[4][1], "base64").length > 4));
  }
  const columns = net.counts ? first[4][0] : Buffer.from(first[4], "base64").byteLength;
  assert.equal(columns, first[2].length * (net.z + classes.length));
  for (const [index, speaker] of info.config.speakers.entries()) {
    const score = measured.speakers[speaker];
    assert.equal(score.training.changedRows, rows);
    assert(score.jsMAE < 0.012 && score.examples > 0);
    assert(score.exportedRows.quantiles < score.constant.quantiles, group + " must beat the speaker mean");
    if (group === "pulses") {
      const { hz, timbre, referenceGroups, correct } = score.profile;
      assert(hz > 70 && hz < 300);
      assert.equal(timbre.length, VOICE.profiles.length);
      assert.equal(timbre.indexOf(Math.max(...timbre)), index);
      assert(referenceGroups > 0 && correct >= 0.95 * referenceGroups, "Check held-out pulse identity");
    }
    if (perClass) {
      assert.equal(info.priorIds[index].length, rows);
      assert.equal(new Set(info.priorIds[index]).size, rows);
    } else assert.equal(info.priorIds, rows);
  }
  assert(net.layers.length >= 2);
}
for (const list of ["common", "alternate"]) {
  assert.equal(Object.keys(PHONES[list]).length, pronunciation[list]);
  for (const [word, ids] of Object.entries(PHONES[list])) {
    assert(ids.length && ids.every(id => Number.isInteger(id) && id > 0 && id < PHONES.phones.length), word);
    if (list === "alternate") {
      assert(Object.hasOwn(PHONES.common, word), word);
      assert.notDeepEqual(ids, PHONES.common[word], word);
    }
  }
}
assert.equal(GENERATORS.length, 18);
for (const g of GENERATORS) {
  assert.equal(g.labels.length, 1, "One network per gesture");
  assert.equal(g.takes, 8);
  assert.equal(Buffer.from(g.particles, "base64").length, g.takes * g.z * 4);
}
const schema = example("game-interface.schema"),
  api = example("pip-speech.controls");
assert.equal(schema.additionalProperties, false);
assert.deepEqual(Object.keys(schema.properties), ["version", "front", "controls", "gestures", "clip", "seconds", "dialogue"]);
assert.deepEqual(Object.keys(api), Object.keys(schema.properties).filter((key) => key !== "dialogue"));
assert.equal(schema.properties.dialogue.const, true);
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
for (const [, file] of intro.matchAll(/href="\/(examples\/face\/[^"]+)"/g)) {
  assert(read(file.endsWith("/") ? file + "index.html" : file).length > 0);
}
const interactive = example("pip-dialogue");
const local = example("pip-dialogue-local");
const facePair = g => g.nodes.slice(0, 2).map(n => ({ ...n, y: n.y - g.nodes[0].y }));
assert.equal(local.nodes.length, 2);
assert.deepEqual(facePair(local), facePair(interactive));
assert.deepEqual(local.links, interactive.links.slice(0, 1));
const [, trial, voicePreview] = [...intro.matchAll(/href="\/play#g=([\w-]+)"/g)];
assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(trial[1], "base64url"))), { v: 1, ...local });
assert.equal(interactive.nodes.find(n => n.type === "lipsync3d").fields.mode, "game");
assert.deepEqual(interactive.links.map(l => l.from.node + "." + l.from.port + ">" + l.to.node + "." + l.to.port),
  ["rig.model>sync.mesh", "sync.model>game.mesh", "voice.network>game.voice"]);
assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(voicePreview[1], "base64url"))), { v: 1, ...example("voice-local") });
assert(intro.includes('href="/examples/face/starport-radio/"'));
const radioSite = "examples/face/starport-radio/";
const comparisonPage = text(radioSite + "compare/index.html");
const radioHome = text(radioSite + "index.html");
assert(radioHome.includes('sandbox="allow-scripts"'));
assert(radioHome.includes('href="compare/"') && radioHome.includes('href="compare/delivery.mp4"'));
assert(radioHome.includes("<strong>Studio 5 videos</strong>"));
assert(comparisonPage.includes('<link rel="canonical" href="https://nanoodle.com/' + radioSite + 'compare/">'));
assert(!/%%(?:CORE|CLIENT|CREDITS)%%|<script[^>]+src=|speechSynthesis|<iframe/i.test(comparisonPage));
assert(Buffer.byteLength(comparisonPage) <= 1650 * 1024, "Share one copy of the common voice weights");
const packed = value => JSON.stringify(value).replaceAll("<", "\\u003c");
assert(comparisonPage.includes("const voice5 = " + packed(VOICE) + ";"));
assert(comparisonPage.includes("const phones5 = " + packed(PHONES) + ";"));
assert(comparisonPage.includes(text("vendor/face/NOTICE.md")));
assert(comparisonPage.includes(text("scripts/face/compare.js")));
assert(comparisonPage.includes(syncConnector('<svg data-nano-connector="26"></svg>') + inlineWordmark()));
assert(!comparisonPage.includes('rel="stylesheet"'), "The saved comparison must work without a server");
const film = read(radioSite + "compare/delivery.mp4");
assert(film.length <= 1_500_000 && film.toString("ascii", 4, 8) === "ftyp");
assert(film.indexOf("moov") > 0 && film.indexOf("moov") < film.indexOf("mdat"));
assert(film.includes("avc1") && film.includes("mp4a"));
assert(read(radioSite + "compare/delivery.webp").length <= 100_000);
const card = read(radioSite + "compare/crew.png");
assert.equal(card.readUInt32BE(16), 1200);
assert.equal(card.readUInt32BE(20), 630);
for (const language of ["en", "es", "fr", "de", "pt", "ja"]) {
  const [head, ...cues] = text(radioSite + "compare/delivery." + language + ".vtt").split("\n\n");
  assert.equal(head, "WEBVTT");
  // Keep native subtitles above the portrait, clear of the spoken words at the bottom.
  assert.deepEqual(cues.map(cue => cue.split("\n")[0]), [
    "00:00:00.400 --> 00:00:03.295 line:0",
    "00:00:03.760 --> 00:00:06.430 line:0",
    "00:00:06.880 --> 00:00:10.020 line:0",
  ]);
  assert.equal(new Set(cues.map(cue => cue.split("\n")[1])).size, 3);
  assert.equal(new Set(cues.map(cue => cue.split("\n")[2])).size, 1);
  assert(cues.every(cue => cue.split("\n")[2]?.trim()));
}
const radio = example("starport-radio");
assert.deepEqual(radio.nodes.map(n => n.type), ["voicenet", "game"]);
assert.deepEqual(radio.nodes[0].fields.cast.split("\n"), ["Pip = bright", "Sol = warm", "Lux = clear", "Moss = deep"]);
assert.deepEqual(radio.links.map(l => l.from.node + "." + l.from.port + ">" + l.to.node + "." + l.to.port), ["voice.network>game.voice"]);
assert(intro.includes('href="/examples/face/echo-steps/"'));
assert(text("examples/face/echo-steps/index.html").includes('sandbox="allow-scripts"'));
assert(text("examples/face/echo-steps/game.txt").includes("window.kitNetwork?.voice?.()"));
const narrator = example("voice-game");
assert.deepEqual(narrator.nodes.map(n => n.type), ["voicenet", "game"]);
assert.deepEqual(example("voice-local"), { nodes: [narrator.nodes[0]], links: [] });
assert.deepEqual(narrator.links.map(l => l.from.node + "." + l.from.port + ">" + l.to.node + "." + l.to.port), ["voice.network>game.voice"]);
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

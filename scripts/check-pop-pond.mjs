#!/usr/bin/env node
// Keep the numbers readers see in Updates tied to the files in the free demo.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { facts } from "../examples/motion/pop-pond/facts.js";

const site = path => readFileSync(new URL("../" + path, import.meta.url));
const dir = "examples/motion/pop-pond/";
const base = "https://nanoodle.com/" + dir;
const file = name => site(dir + name);
const entry = JSON.parse(site("updates.json")).find(e => e.workflow === base);
const graph = JSON.parse(file("pop-pond.noodle-graph.json"));
assert.equal(graph.nodes.find(n => n.type === "upload").fields.url, base + "frog.png");
assert.equal(graph.nodes.find(n => n.type === "aupload").fields.url, base + "early.wav");
const game = graph.nodes.find(n => n.type === "game");
assert.match(game.fields.prompt, /artInfo.audio.cues/);
assert.deepEqual(graph.links.filter(l => l.to.node === game.id).map(l => l.to.port).sort(), ["audio", "image"]);
assert.ok(!JSON.stringify(graph).includes("data:"));

const sheet = file("frog.png");
assert.equal(sheet.length, facts.pngBytes);
assert.equal(file("preview.jpg").length, facts.previewBytes);
assert.ok(facts.previewBytes < facts.pngBytes);
assert.ok(entry.text.includes(Math.round(facts.previewBytes / 1000) + " KB preview"));
assert.ok(entry.text.includes(Math.round(facts.pngBytes / 1000) + " KB sprite sheet"));
const layout = facts.image.sprite;
assert.deepEqual([sheet.readUInt32BE(16), sheet.readUInt32BE(20)], [facts.image.width, facts.image.height]);
const clips = Object.fromEntries(layout.clips.map(({ name, loop, ...clip }) => [name, loop ? clip : { ...clip, loop }]));
assert.ok(sheet.includes("nanoodle.sheet\0\0\0\0\0" + JSON.stringify({ cell: layout.cell, clips })));
assert.equal(clips.jump.frames, 8);
assert.equal(clips.jump.seconds, .96);
assert.ok(facts.imageNote.includes('"jump" row 1, 8 frames, 0.96 s, once'));

// The cue chunk itself contains the word "data". Walk the RIFF chunks to
// find the actual PCM and verify that the sound starts at the marker.
function recording(name, time) {
  const wav = file(name + ".wav");
  const { audio, wavBytes, note } = facts.takes[name];
  assert.equal(wav.length, wavBytes);
  const chunks = {};
  for (let i = 12; i + 8 <= wav.length;) {
    const len = wav.readUInt32LE(i + 4);
    chunks[wav.toString("ascii", i, i + 4)] = wav.subarray(i + 8, i + 8 + len);
    i += 8 + len + (len % 2);
  }
  const fmt = chunks["fmt "], marker = chunks["cue "];
  const offset = marker.readUInt32LE(24), rate = fmt.readUInt32LE(4);
  assert.equal(offset / rate, time);
  assert.equal(chunks.LIST.toString("ascii", 0, 8), "adtllabl");
  assert.equal(chunks.LIST.readUInt32LE(12), marker.readUInt32LE(4));
  assert.equal(chunks.LIST.toString("ascii", 16), "pop\0");
  assert.deepEqual(audio.cues, [{ id: 1, time, label: "pop" }]);
  assert.ok(note.includes(JSON.stringify([time, 1, "pop"])));
  assert.equal(chunks.data.length / fmt.readUInt32LE(8), audio.seconds);
  const start = offset * fmt.readUInt16LE(12);
  assert.equal(chunks.data.findIndex(b => b !== 0), start);
  return chunks.data.subarray(start, start + fmt.readUInt32LE(8));
}
assert.ok(recording("early", .8).equals(recording("late", 1.8)));
console.log("✓ Pop Pond workflow, sheet, cue times, sound and preview sizes match the example");

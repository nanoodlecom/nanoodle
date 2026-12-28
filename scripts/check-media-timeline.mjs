#!/usr/bin/env node
// Offline parity between the graphical controls, legacy fields and frame reader.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { frameSelection } from "../vendor/rotoscope-local.mjs";
import { clipRange, frameTimes, moveEndpoint } from "../vendor/media-tools/timeline.mjs";
import { fastFields, fastIndices } from "./lib/frame-check.mjs";

const read = name => readFileSync(new URL("../" + name, import.meta.url));
const window = {};
new Function("window", read("vendor/njs-engine.js").toString())(window);
const { parseMp4 } = window.NanoodleEngine.MP4CAT;
const order = file => frameSelection(parseMp4(read("scripts/fixtures/rotoscope/" + file + ".mp4"), true).tracks[0]);
const cfr = order("cfr"), vfr = order("vfr"), fast = order("fast");
const player = read("play.html").toString(), at = player.indexOf("function packMediaTools(");
const pack = new Function("return (" + player.slice(at, player.indexOf("\n}", at) + 2) + ")")();
new Function("window", pack(read("vendor/media-tools/timeline.mjs").toString(), "NoodleTimeline"))(window);

for (const timeline of [{ clipRange, frameTimes, moveEndpoint }, window.NoodleTimeline]) {
  const { clipRange: range, frameTimes: times, moveEndpoint: move } = timeline;
  assert.deepEqual(range("trim", {}, 120), { start: 0, end: 30, invalid: false });
  assert.deepEqual(range("trimvideo", { start: 2, length: "" }, 120), { start: 2, end: 120, invalid: false });
  assert.deepEqual(range("trim", { start: 2, length: 30 }, 4), { start: 2, end: 4, invalid: false });
  assert.ok(range("trim", { start: 4 }, 4).invalid);
  assert.ok(range("vframes", { startSec: 3, endSec: 2 }, 4).invalid);
  const audio = Object.freeze({ start: "0.25", length: "1.125" });
  assert.deepEqual(move("trim", audio, 3, "start", .375), { start: .375, length: 1 });
  assert.deepEqual(move("trim", audio, 3, "start", 1.75, true), { start: 1.75 }, "a wired length stays in charge");
  assert.deepEqual(move("trim", audio, 3, "end", .1), { length: .1 });
  assert.deepEqual(move("trimvideo", {}, 4, "start", 1.234), { start: 1.234, length: "" });
  assert.deepEqual(move("trimvideo", { start: "1" }, 4, "end", 2.2339), { length: 1.234 });
  assert.deepEqual(move("trimvideo", { length: "1" }, 4, "end", 5), { length: "" });
  assert.deepEqual(move("vframes", {}, 2.5, "end", 1.437), { endSec: 1.437 });
  assert.deepEqual(move("vframes", {}, 2.5, "start", 0), { startSec: "" });
  assert.deepEqual(move("vframes", {}, 31 / 6, "end", 6), { endSec: "" }, "a rounded upper bound releases the range");

  const exact = { frames: 5, dir: "start", gap: 1.2, stride: 2, startSec: .125, endSec: .292 };
  assert.deepEqual(times(exact, 2.5, cfr), [3, 5, 7].map(i => i / 24));
  assert.deepEqual(times({ ...exact, dir: "end" }, 2.5, cfr), [7, 5, 3].map(i => i / 24));
  assert.deepEqual(times({ ...exact, stride: "", gap: .1 }, 2.5, cfr), [3, 6].map(i => i / 24));
  assert.deepEqual(times({ ...exact, startSec: .126, endSec: .127 }, 2.5, cfr), []);
  assert.deepEqual(times({ frames: 5, dir: "start", gap: 1 }, 2.5, cfr), [0, 24, 48, 59, 59].map(i => i / 24));
  assert.deepEqual(times(fastFields, 1, fast), fastIndices.map(i => i / 60));
  const byDisplay = vfr.decodeOrder.map(vfr.seconds).sort((a, b) => a - b);
  assert.deepEqual(times({ frames: 5, dir: "end", stride: 2, startSec: .09, endSec: .6 }, 1, vfr), [byDisplay[5], byDisplay[3]]);
  assert.equal(times(exact, 2.5, null), null, "never guess a stride without an index");
  const gap = { frames: 4, dir: "start", startSec: .2, endSec: .8, gap: .5 };
  assert.equal(times(gap, 2.5, null), null, "no promise of exact MP4 frames without an index");
  assert.deepEqual(times(gap, 2.5, null, true), [.2, .7], "a WebM uses native seeks");
  assert.deepEqual(times({ frames: 5, dir: "start", gap: 1 }, 2.5), [0, 1, 2, 2.499, 2.499]);
  assert.equal(times({ frames: 1e9 }, 1).length, 48);
}
console.log("✓ editor and packed timeline preserve trim defaults, millisecond endpoints and exact CFR, VFR and 60 fps selections");

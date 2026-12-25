#!/usr/bin/env node
// The Game step lives in three places: the engine, the editor and the player. Keep what they must agree on equal.
// Offline, spends nothing. Run after scripts/gen-js-engine.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const editor = read("index.html"), player = read("play.html");
const window = {};
new Function("window", read("vendor/njs-engine.js"))(window);
const engine = window.NanoodleEngine;

// 1. The mark: which models build a whole game on their own.
const table = editor.match(/const GAME_BUILDERS = (\{[\s\S]*?\n\});/);
assert.ok(table, "index.html has GAME_BUILDERS");
const marked = vm.runInNewContext("(" + table[1] + ")");
assert.deepEqual(JSON.parse(JSON.stringify(marked)), JSON.parse(JSON.stringify(engine.GAME_BUILDERS)), "index.html GAME_BUILDERS and the engine's differ: copy the engine's rows");
for (const [model, row] of Object.entries(marked)) assert.ok(row.games >= 2, model + " is marked without finishing both test games");
const first = editor.match(/const RECOMMENDED_DEFAULTS = \{[\s\S]*?\n\};/)[0].match(/\bgame:\["([^"]+)"/)?.[1];
assert.ok(Object.hasOwn(marked, first), "a new Game step starts on a marked model, not " + first);

// 2. The ports, in the engine's order.
const ports = [...engine.NODE_TYPES.game.outputs].map((p) => p.name).join();
for (const [name, html] of [["index.html", editor], ["play.html", player]]) {
  const at = html.search(/\n\s+game: ?\{\s*\n?\s*em:"🎮"/);
  assert.ok(at > 0, name + " has the Game step");
  const outputs = html.slice(at, at + 2500).match(/outputs:\[(.*?)\](?=,)/s)[1];
  assert.equal([...outputs.matchAll(/name:"(\w+)"/g)].map((m) => m[1]).join(), ports, name + " has the engine's outputs");
}

// 3. A model wrote the game. Neither page may give it their own origin.
for (const [name, html] of [["index.html", editor], ["play.html", player]]) {
  const frames = [...html.matchAll(/\.srcdoc ?= ?/g)].length;
  assert.ok(frames, name + " shows a game through srcdoc");
  assert.doesNotMatch(html, /sandbox["',= ]+[^"'>]*allow-scripts[^"'>]*allow-same-origin/, name + " must not mix allow-scripts with allow-same-origin");
}

// 4. An example can bring a finished game. Its card shows it before anything is paid for, so the files must be there
// and the browser must keep the page out of this site's origin when someone opens it on its own.
const sampleRule = new RegExp(editor.match(/const GAME_SAMPLE_RE = \/(.*?)\/;/)[1]);
const samples = [...editor.matchAll(/"type":"game"[^\n]*?"sample":"([^"]+)"/g)].map((m) => m[1]);
assert.ok(samples.length, "an example shows a saved game");
for (const sample of samples) {
  assert.match(sample, sampleRule);
  assert.match(read(sample + ".html"), /<canvas[^>]*id=["']game["']/, sample + ".html is a game page");
  assert.ok(readFileSync(new URL("../" + sample + ".jpg", import.meta.url)).length, sample + ".jpg is its picture");
  for (const path of [sample, sample + ".html"]) assert.ok(read("_headers").includes("\n/" + path + "\n  Content-Security-Policy: sandbox allow-scripts\n"), "_headers keeps /" + path + " in a sandbox");
}
assert.match(editor, /mount\(n\)\{ refreshGameOpts\(n\); if\(n\.fields\.sample/, "the card shows the saved game when a workflow opens");

// 5. A packed app holds patchling as one script that defines what the step calls.
new Function("window", read("vendor/patchling-app.js"))(window);
for (const name of ["buildEnvironment", "generateDiff", "smartapply"]) assert.equal(typeof window.NoodlePatchling[name], "function", "vendor/patchling-app.js has " + name);
console.log(`✓ Game step: ${Object.keys(marked).length} marked models and ${ports.split(",").length} outputs agree in the engine, the editor and the player`);

// Run the real Game builder with an authored reply and a two-node graph.
// The same game stays playable with captions when the wire is disconnected.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const sdk = process.env.NANOODLE_JS ? pathToFileURL(resolve(process.env.NANOODLE_JS, "src")).href
  : new URL("../../../nanoodle-js/src", import.meta.url).href;
const { make } = await import(sdk + "/makers.mjs");
const { openGameHost } = await import(sdk + "/game-host.mjs");
const { RUNNERS } = await import(sdk + "/nodes.mjs");
const { unpackGame } = await import(sdk + "/game-kit.mjs");
const read = file => readFileSync(new URL(file, import.meta.url), "utf8");
const script = read("../../examples/face/echo-steps/game.txt");
const graph = JSON.parse(read("../../examples/face/voice-game.json"));
const [network, game] = graph.nodes;
const { network: voice } = await RUNNERS.voicenet(network);
const out = resolve(process.argv[2] || "face-runs");
mkdirSync(out, { recursive: true });
for (const enabled of [true, false]) {
  let calls = 0;
  const result = await make({
    type: "game", model: "replay", prompt: game.fields.prompt, rounds: 0, ports: [], ...(enabled && { networks: { voice } }),
  }, {
    open: (three, size) => openGameHost({ three, size, step: "Echo Steps" }),
    progress: console.log, live() {},
    file() { assert.fail("A narrator needs no file"); },
    async chat(messages) {
      assert.equal(++calls, 1);
      const prompt = JSON.stringify(messages);
      assert.equal(prompt.includes("kitNetwork.voice()"), enabled);
      assert.doesNotMatch(prompt, /CMUdict|base64|nanoodle-voice|data:audio/);
      return script;
    },
  });
  const page = Buffer.from(result.game.split(",")[1], "base64").toString();
  assert.deepEqual(unpackGame(page).art, {});
  assert.equal(page.includes('<script id="nanoodle-files-networks">'), enabled);
  assert.doesNotMatch(page, /speechSynthesis|<script id="nanoodle-3d">/);
  const name = enabled ? "echo-steps" : "echo-captions";
  writeFileSync(resolve(out, name + ".html"), page);
  writeFileSync(resolve(out, name + ".txt"), result.report + "\n");
  console.log(result.report);
  assert.equal(calls, 1);
  assert.match(result.report, /^finished/);
  assert.equal(/ok\s+a playtest triggers spoken dialogue with kitNetwork\.voice/.test(result.report), enabled);
}

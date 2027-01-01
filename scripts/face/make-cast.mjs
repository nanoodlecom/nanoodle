// Build Starport Radio offline through the same Game runner and its real playtest.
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
const script = read("../../examples/face/starport-radio/game.txt");
const graph = JSON.parse(read("../../examples/face/starport-radio.json"));
const [network, game] = graph.nodes;
const { network: voice } = await RUNNERS.voicenet(network);
const out = resolve(process.argv[2] || "face-runs");
mkdirSync(out, { recursive: true });
{
  let calls = 0;
  const result = await make({
    type: "game", model: "replay", prompt: game.fields.prompt, rounds: 0, ports: [], networks: { voice },
  }, {
    open: (three, size) => openGameHost({ three, size, step: "Starport Radio" }),
    progress: console.log, live() {},
    file() { assert.fail("Local dialogue needs no file"); },
    async chat(messages) {
      assert.equal(++calls, 1);
      const prompt = JSON.stringify(messages);
      assert(prompt.includes("kitNetwork.voice()"));
      for (const id of ["pip", "sol", "lux", "moss"]) assert(prompt.includes(id + " = "));
      assert.doesNotMatch(prompt, /CMUdict|base64|nanoodle-voice|data:audio/);
      return script;
    },
  });
  const page = Buffer.from(result.game.split(",")[1], "base64").toString();
  assert.deepEqual(unpackGame(page).art, {});
  assert.equal(page.split('<script id="nanoodle-files-networks">').length, 2);
  assert.doesNotMatch(page, /speechSynthesis|<script id="nanoodle-3d">/);
  const name = "starport-radio";
  writeFileSync(resolve(out, name + ".html"), page);
  writeFileSync(resolve(out, name + ".txt"), result.report + "\n");
  console.log(result.report);
  assert.equal(calls, 1);
  assert.match(result.report, /^finished/);
  assert.match(result.report, /ok\s+a playtest triggers spoken dialogue with kitNetwork\.voice/);
}

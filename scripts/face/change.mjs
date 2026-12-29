// Exercise a Game change on a finished page containing the rig and audio.
// Default to the recorded patch. --local uses an optional local model.
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const stage = resolve(process.argv[2] || "face-runs");
const sdk = resolve(process.env.NANOODLE_JS || resolve(here, "../../../nanoodle-js"));
const src = pathToFileURL(resolve(sdk, "src")).href;
const { make } = await import(src + "/makers.mjs");
const { openGameHost } = await import(src + "/game-host.mjs");
const { unpackGame } = await import(src + "/game-kit.mjs");
const patchling = await import(src + "/patchling/index.js");
const game = readFileSync(resolve(stage, "moon-scout.html"), "utf8");
const before = unpackGame(game);
const local = process.argv.includes("--local");
let calls = 0;
const prompt =
  "Edit only the line starting with '  const facial=flash>0' in play(t) in index.html. Replace the worried gesture after a wrong scan with the surprised gesture at strength 1. Keep all other characters on this line intact. Return exactly one minimal unified diff, no context lines, one deleted and one added line. Start with --- a/index.html then +++ b/index.html then @@ -152 +152 @@. Do not start the hunk at line 1.";
const result = await make(
  { type: "game", model: "local", prompt, sees: true, rounds: 1, ports: ["game"] },
  {
    file: async (k) => {
      assert.equal(k, "game");
      return game;
    },
    open: (three, size) => openGameHost({ three, size, step: "Game change" }),
    live: () => {},
    progress: console.log,
    patchling: async () => patchling,
    chat: async (messages) => {
      calls++;
      const text = JSON.stringify(messages);
      console.log(
        "Game change",
        calls,
        Buffer.byteLength(text),
        "bytes of messages for",
        Buffer.byteLength(game),
        "bytes of HTML",
      );
      assert.ok(text.includes("jawOpen") && text.includes("model.face") && text.includes("surprised"));
      assert.ok(text.length < 65000);
      assert.doesNotMatch(
        text,
        /data:(model|audio|image)|image_url|base64|nanoodle-files|window\.sculpture|Antenna|Eye\.L|mouthCues|nanoodleFace|bufferViews|rightBrow|GENERATORS/,
      );
      if (!local) return readFileSync(resolve(here, "pip-change.diff"), "utf8");
      const res = await fetch("http://127.0.0.1:18221/v1/chat/completions", {
        method: "POST",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: "qwen-local", temperature: 0, max_tokens: 1100, messages }),
      });
      const data = await res.json();
      const diff = data.choices?.[0].message.content;
      assert.ok(diff, data.error?.message || "No local answer");
      writeFileSync(resolve(stage, "game-change-" + calls + ".diff"), diff);
      return diff;
    },
  },
);
const page = Buffer.from(result.game.split(",")[1], "base64").toString("utf8");
const after = unpackGame(page);
assert.deepEqual(Object.keys(after.art), Object.keys(before.art));
for (const key of Object.keys(before.art)) assert.ok(after.art[key] === before.art[key], "Asset changed: " + key);
assert.ok(/flash\s*>\s*0\s*\?\s*\{\s*surprised\s*:\s*1/.test(after.html), "Expected a surprise on a miss");
assert.ok(after.html.includes("voice.currentTime"));
assert.ok(after.html === before.html.replace("worried:.97", "surprised:1"), "Keep all other lines intact");
assert.ok(result.report.startsWith("finished"), result.report);
assert.equal(calls, 1);
writeFileSync(resolve(stage, "moon-scout-surprise.html"), page);
console.log(result.report);

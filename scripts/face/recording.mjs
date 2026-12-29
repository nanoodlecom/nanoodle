// Replies shared by the SDK and real editor exercises. All requests stay local.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const fence = (type, file) => {
  const ticks = String.fromCharCode(96).repeat(3);
  return ticks + type + "\n" + read(file).trim() + "\n" + ticks;
};

export const replies = [fence("js", "pip.js"), "DONE", read("pip-fit.diff"), fence("html", "moon-scout.html")];

export function checkMessages(workflow, chats, tts, expected) {
  assert.equal(chats.length, 4);
  assert.equal(tts.length, 1);
  const dialogue = workflow.nodes.find((n) => n.id === "sync").fields.dialogue;
  assert.ok(JSON.stringify(tts[0]).includes(dialogue));
  const fit = JSON.stringify(chats[2]);
  assert.ok(fit.includes("Mouth") && fit.includes("motion.json"));
  assert.doesNotMatch(fit, /window\.sculpture|bufferViews|data:(model|audio)/);
  const game = JSON.stringify(chats[3]);
  assert.doesNotMatch(
    game,
    /data:(model|image|audio)|base64|image_url|window\.sculpture|nanoodleFace|mouthCues|Eye\.L|Antenna|GENERATORS/,
  );
  assert.ok(!game.includes(dialogue));
  const request = chats[3].messages.find((m) => m.role === "user").content;
  const contract = expected ?? read("../../examples/face/pip-speech.controls.json").trim();
  assert.deepEqual(
    request.split("\n").filter((s) => s.startsWith("- art.model")),
    ["- art.model · model.face = " + contract],
  );
  console.log("Game received the exact", Buffer.byteLength(contract), "byte face interface.");
}

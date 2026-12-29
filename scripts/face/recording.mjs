// Replies shared by the SDK and real editor exercises. All requests stay local.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const fence = (type, file) => {
  const ticks = String.fromCharCode(96).repeat(3);
  return ticks + type + "\n" + read(file).trim() + "\n" + ticks;
};

export const replies = [fence("js", "pip.js"), "DONE", read("pip-fit.diff"), fence("html", "moon-scout.html")];

export const imagePath = "/v1/images/generations";
export function portraitReply(style) {
  const bytes = readFileSync(new URL("../../examples/face/" + style + "-portrait.jpg", import.meta.url));
  return { data: [{ b64_json: bytes.toString("base64") }], cost: 0 };
}

export function checkMessages(workflow, chats, tts, images, expected) {
  const fields = (id) => workflow.nodes.find((n) => n.id === id).fields;
  assert.equal(images.length, 1);
  const [portrait] = images;
  assert.equal(portrait.model, "meta/muse-image-2");
  assert.equal(portrait.prompt, fields("portrait").prompt);
  assert.equal(portrait.size, "1:1");
  assert.equal(portrait.n, 1);
  assert.equal(chats.length, 4);
  assert.equal(tts.length, 1);
  for (const call of chats) assert.equal(call.model, "google/gemini-4-helium");
  const build = chats[0].messages.find((m) => m.role === "user").content;
  assert(Array.isArray(build), "Build 3D needs both a reference and instructions");
  const pictures = build.filter((p) => p.type === "image_url");
  assert.equal(pictures.length, 1);
  assert(/^data:image\/(jpeg|png);base64,.{1000}/.test(pictures[0].image_url.url), "Missing portrait pixels");
  assert(build.some((p) => p.type === "text" && p.text.includes(fields("draw").prompt)), "Missing build instructions");
  const dialogue = fields("sync").dialogue;
  assert.ok(JSON.stringify(tts[0]).includes(dialogue));
  const fit = JSON.stringify(chats[2]);
  assert.ok(fit.includes("Mouth") && fit.includes("motion.json"));
  assert.doesNotMatch(fit, /window\.sculpture|bufferViews|data:(model|audio)/);
  const game = JSON.stringify(chats[3]);
  assert.doesNotMatch(
    game,
    /data:(model|image|audio)|base64|image_url|window\.sculpture|nanoodleFace|mouthCues|Eye\.L|Antenna|GENERATORS/,
  );
  for (const privateInput of [dialogue, portrait.prompt, fields("draw").prompt]) assert(!game.includes(privateInput));
  const request = chats[3].messages.find((m) => m.role === "user").content;
  const contract = expected ?? read("../../examples/face/pip-speech.controls.json").trim();
  assert.deepEqual(
    request.split("\n").filter((s) => s.startsWith("- art.model")),
    ["- art.model face rig: " + contract],
  );
  console.log("Game received the exact", Buffer.byteLength(contract), "byte face interface.");
}

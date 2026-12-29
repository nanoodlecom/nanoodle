// Offline, graph-level test. Use the SDK's loopback mock for a portrait,
// four chat responses and the recorded WAV. Run every workflow step, including Game.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { checkMessages, replies, imagePath, portraitReply } from "./recording.mjs";
const here = dirname(fileURLToPath(import.meta.url));
const dir = resolve(process.argv[2] || "face-runs");
const sdk = pathToFileURL(resolve(process.env.NANOODLE_JS || resolve(here, "../../../nanoodle-js"))).href;
const { Workflow } = await import(sdk + "/src/index.mjs");
const { unpackGame } = await import(sdk + "/src/game-kit.mjs");
const { startMockServer, mockOpts } = await import(sdk + "/tests/harness/mock-server.mjs");
const read = (file) => readFileSync(resolve(here, file), "utf8");
const workflow = JSON.parse(read("../../examples/face/pip-complete.json"));
const pipeline = { v: 1, ...workflow };
const wav = readFileSync(resolve(dir, "pip.wav"));
const ask = "POST /api/v1/chat/completions",
  speak = "POST /api/v1/audio/speech";
const srv = await startMockServer();
try {
  assert.match(srv.url, /^http:\/\/127\.0\.0\.1:/);
  srv.script("POST " + imagePath, { json: portraitReply("scout") });
  srv.script(speak, { body: wav, headers: { "content-type": "audio/wav" } });
  let turn = 0;
  srv.script(ask, (req) => {
    const content = replies[turn++];
    console.log("Local chat replay", turn, Buffer.byteLength(JSON.stringify(req.json)));
    if (!content) return { status: 400, json: { error: "Unexpected extra chat." } };
    return { json: { choices: [{ message: { content } }], cost: 0 } };
  });
  const wf = Workflow.fromJSON(pipeline, mockOpts(srv));
  const result = await wf.run({}).catch((e) => {
    throw new Error(e.message.slice(0, 500));
  });
  const {
    nodes: { draw, rig, voice, sync, game },
  } = result;
  checkMessages(
    pipeline,
    srv.of(ask).map((r) => r.json),
    srv.of(speak).map((r) => r.json),
    srv.of("POST " + imagePath).map((r) => r.json),
  );
  for (const [id, node] of Object.entries(result.nodes)) {
    console.log(id, node.status, node.out?.report?.split("\n")[0]);
    assert.equal(node.status, "done");
  }
  const fromUrl = (u) => Buffer.from(u.split(",")[1], "base64");
  assert.ok(voice.out.audio === sync.out.audio && fromUrl(sync.out.audio).equals(wav));
  assert.match(sync.out.report, /Dialogue-guided/);
  assert.match(game.out.report, /^finished/);
  const page = fromUrl(game.out.game),
    { art } = unpackGame(page.toString("utf8"));
  assert.ok(art.audio === sync.out.audio && art.model === sync.out.model);
  for (const [name, node] of [
    ["pip", draw],
    ["pip-rig", rig],
    ["pip-guided", sync],
  ]) {
    assert.ok(
      fromUrl(node.out.model).equals(readFileSync(resolve(dir, name + ".glb"))),
      name + " must match the individual run",
    );
  }
  writeFileSync(resolve(dir, "moon-scout-guided.html"), page);
  console.log("One portrait, four chats, one speech response, six executed nodes, no external model requests.");
} finally {
  await srv.close();
}

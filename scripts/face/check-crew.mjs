// Run the exact editable graph through the SDK with loopback model responses.
// The public rehearsal uses the same portrait, sculpture, fit, voice, game and controls.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { crewGraph, rehearsal } from "./crew.mjs";
import { replies, checkMessages, imagePath, portraitReply } from "./recording.mjs";
const dir = resolve(process.argv[2] || "face-runs");
const sdk = pathToFileURL(resolve(process.env.NANOODLE_JS || "../nanoodle-js")).href;
const { Workflow } = await import(sdk + "/src/index.mjs");
const { unpackGame } = await import(sdk + "/src/game-kit.mjs");
const { startMockServer, mockOpts } = await import(sdk + "/tests/harness/mock-server.mjs");
const bytes = (url) => Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
const ask = "POST /api/v1/chat/completions",
  speak = "POST /api/v1/audio/speech";
for (const style of process.argv.length > 3 ? process.argv.slice(3) : ["pirate", "bunny", "scout"]) {
  const { drawing, game, contract, sound, graph } = rehearsal(style);
  const input = crewGraph(style);
  const wav = readFileSync(new URL("../../examples/face/" + sound + ".wav", import.meta.url));
  const folder = resolve(dir, style);
  mkdirSync(folder, { recursive: true });
  const save = (file, data) => writeFileSync(resolve(folder, file), data);
  const chat = [drawing, "DONE", replies[2], game];
  const srv = await startMockServer();
  try {
    assert.match(srv.url, /^http:\/\/127\.0\.0\.1:/);
    srv.script("POST " + imagePath, { json: portraitReply(style) });
    srv.script(speak, { body: wav, headers: { "content-type": "audio/wav" } });
    let turn = 0;
    srv.script(ask, () => {
      const content = chat[turn++];
      if (!content) return { status: 400, json: { error: "Unexpected model request." } };
      return { json: { choices: [{ message: { content } }], cost: 0 } };
    });
    const flow = Workflow.fromJSON(input, mockOpts(srv));
    const { nodes } = await flow.run({}).catch((error) => {
      throw Error(error.message.slice(0, 420));
    });
    for (const [id, n] of Object.entries(nodes)) {
      if (id === "start") continue;
      console.log(
        style,
        id,
        n.status,
        n.out?.report?.split("\n")[0],
        String(n.error?.message || n.error || "").slice(0, 190),
      );
      assert.equal(n.status, "done");
    }
    const { portrait, instructions, line, draw, rig, voice, sync, game: output } = nodes;
    assert.equal(instructions.out.text, graph.nodes.find((n) => n.id === "draw").fields.prompt);
    assert.equal(bytes(portrait.out.image).toString("base64"), portraitReply(style).data[0].b64_json);
    assert.match(output.out.report, /^finished/, output.out.report);
    const chatMessages = srv.of(ask).map((r) => r.json);
    checkMessages(
      graph,
      chatMessages,
      srv.of(speak).map((r) => r.json),
      srv.of("POST " + imagePath).map((r) => r.json),
      contract,
    );
    assert.equal(graph.nodes.find((n) => n.id === "voice").fields.prompt, line.out.text);
    assert(!JSON.stringify(chatMessages.at(-1)).includes(line.out.text));
    assert.match(sync.out.report, /Dialogue-guided/);
    assert.deepEqual(JSON.parse(sync.out.controls), JSON.parse(contract));
    assert.equal(sync.out.audio, voice.out.audio);
    assert(bytes(sync.out.audio).equals(wav));
    const html = bytes(output.out.game),
      { art } = unpackGame(html.toString("utf8"));
    assert.equal(art.model, sync.out.model);
    assert.equal(art.audio, sync.out.audio);
    for (const [name, out] of [
      ["draw", draw.out],
      ["fit", rig.out],
      ["speech", sync.out],
    ]) {
      for (const [key, ext] of Object.entries({
        model: "glb",
        image: "png",
        sheet: "jpg",
        cues: "cues.json",
        controls: "controls.json",
        report: "txt",
      })) {
        if (out[key]) save(name + "." + ext, out[key].startsWith("data:") ? bytes(out[key]) : out[key] + "\n");
      }
    }
    save("portrait.jpg", bytes(portrait.out.image));
    save("instructions.txt", instructions.out.text + "\n");
    save("moon-scout.html", html);
    save("voice.wav", wav);
    save("graph.json", JSON.stringify(input, null, 2) + "\n");
    console.log(style, "verified including bonus round,", html.length, "game bytes");
  } finally {
    await srv.close();
  }
}

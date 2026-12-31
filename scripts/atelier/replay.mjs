// Reproduce the three examples with the actual graphs, two saved replies and the authored model.
// The fetch implementation has no network path, even for a changed prompt.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const site = fileURLToPath(new URL("../../", import.meta.url));
const sdk = process.env.NANOODLE_JS || resolve(site, "../nanoodle-js");
const { Workflow } = await import(pathToFileURL(join(sdk, "src/index.mjs")));
const dir = resolve(process.argv[2] || "foxglove-assets");
const json = value => JSON.stringify(value, null, 2) + "\n";
const load = async name => JSON.parse(await readFile(join(site, "examples/atelier", name + ".json"), "utf8"));
const sum = value => createHash("sha256").update(value).digest("hex");
const receipts = await load("helium");
const names = ["apricot", "thunder-gate", "sakura"];
assert.deepEqual(Object.keys(receipts), names.slice(1));
const sculpture = await readFile(join(site, "examples/atelier/apricot.js"), "utf8");

function file(port, value) {
  if (["model", "image", "sheet"].includes(port)) {
    const glb = port === "model";
    const jpg = port === "sheet" && value.startsWith("data:image/jpeg;base64,");
    const header = glb ? "data:model/gltf-binary;base64," : jpg ? "data:image/jpeg;base64," : "data:image/png;base64,";
    assert(value.startsWith(header));
    const bytes = Buffer.from(value.slice(header.length), "base64");
    if (jpg) {
      assert.equal(bytes.readUInt16BE(), 0xffd8);
      return ["jpg", bytes];
    }
    assert.equal(bytes.toString("ascii", glb ? 0 : 1, 4), glb ? "glTF" : "PNG");
    return [glb ? "glb" : "png", bytes];
  }
  if (["plan", "layout", "map"].includes(port)) return ["json", json(JSON.parse(value))];
  assert.equal(port, "report");
  return ["txt", value.trim() + "\n"];
}

async function run(name) {
  const rec = receipts[name], graph = await load(name);
  const folder = join(dir, name);
  let calls = 0;
  const baseUrl = "https://replay.invalid";
  const wf = Workflow.fromJSON(graph, {
    apiKey: "replay", baseUrl,
    async fetch(url, init) {
      assert.equal(++calls, 1, "Only one recorded edit per workflow");
      assert.equal(String(url), baseUrl + "/api/v1/chat/completions");
      assert.equal(init.method, "POST");
      if (name === "apricot") {
        const { model, messages } = JSON.parse(init.body);
        assert.equal(model, "google/gemini-4-helium");
        assert(JSON.stringify(messages).includes("window.sculpture"));
        return Response.json({ choices: [{ message: { role: "assistant", content: "```js\n" + sculpture + "\n```" } }] });
      }
      assert.equal(sum(init.body), rec.digest, "The full request has changed");
      return Response.json({ choices: [{ message: { role: "assistant", content: rec.reply } }] });
    },
  });
  assert.deepEqual(wf.loadWarnings, []);
  const result = await wf.run();
  assert.equal(calls, 1);
  if (rec) assert.deepEqual(JSON.parse(result.nodes.design.out.plan), rec.plan);
  await mkdir(folder, { recursive: true });
  const files = {};
  for (const node of graph.nodes) {
    if (node.type === "artdirector") continue;
    assert.match(node.id, /^[a-z]+$/);
    const outs = result.nodes[node.id].out;
    if (node.type === rec?.fields.target) {
      assert.deepEqual(JSON.parse(outs.plan), rec.plan);
    }
    for (const [port, value] of Object.entries(outs)) {
      const [ext, bytes] = file(port, value);
      const path = node.id + "-" + port + "." + ext;
      await writeFile(join(folder, path), bytes);
      files[path] = sum(bytes);
    }
  }
  console.log(name, Object.keys(files).length, "files ·", rec ? "replayed one recorded Google Helium edit" : "tested the authored Build 3D example");
  return [name, files];
}
const assets = Object.fromEntries(await Promise.all(names.map(run)));
await writeFile(join(dir, "sha256.json"), json(assets));

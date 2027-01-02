#!/usr/bin/env node
// Check the real Agent popup and the graph it copies. All 3D catalog
// responses come from a fixture. No workflow is submitted.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chrome, withPage } from "./lib/chrome-page.mjs";

const models = JSON.parse(readFileSync(new URL("./fixtures/model3d-steps-20261225.json", import.meta.url), "utf8"));
const runner = "npx nanoodle@0.41.0";
const other = "test/link-only";
models.push({ ...models.find(m => m.id === "tripo3d/segment"), id: other });

function stub(rows) {
  const local = window.fetch;
  localStorage.setItem("noodle_lang", "en");
  window.lookups = [];
  window.posts = 0;
  window.fetch = async (input, init = {}) => {
    const url = new URL(input.url || input, location.href);
    if (url.origin === location.origin || /^(data|blob):$/.test(url.protocol)) return local(input, init);
    if ((init.method || input.method || "GET") !== "GET") window.posts++;
    if (url.hostname === "nano-gpt.com" && url.pathname === "/api/v1/3d-models") {
      const headers = new Headers(init.headers || input.headers);
      lookups.push({ credentials: init.credentials, auth: headers.has("authorization"), referrer: init.referrerPolicy });
      return Response.json({ data: rows });
    }
    return Response.json({ data: [] });
  };
}

const upload = { type: "mupload", fields: { url: "https://example.invalid/source.glb?private=1" } };
const build = { type: "build3d", fields: { model: "test/chat", prompt: "Make a vase" } };
const animated = { type: "animated", fields: {
  model: "test/chat", prompt: "Spin the vase", clip: "Spin", duration: "2", loop: true, rounds: 0,
} };
const skeleton = { type: "skeleton", fields: { model: "test/chat", prompt: "" } };
const localskeleton = { type: "localskeleton", fields: { prompt: "" } };
const moveset = { type: "moveset", fields: { moves: "Walk, Jump", take: "0", speed: "1.25" } };
const humanoid = type => ["skeleton", "localskeleton", "moveset"].includes(type);
const model = (id, fields) => ({ type: "model3d", fields: { model: id, ...fields } });
const segment = model("tripo3d/segment");
const saved = { image: "https://example.invalid/photo.png?private=1" };

if (!chrome) console.log("⊘ check-agent-mesh: no Chrome");
else await withPage(`(${stub})(${JSON.stringify(models)});`, async ({ open, run, until }) => {
  await open("/play.html", "!!window.NoodleApp?.mount");
  const commandReady = () => until('!document.querySelector("#agentcopy").disabled && !!document.querySelector("#agentraw").textContent', 15000);
  const command = () => run(`(async () => {
    const raw = document.getElementById("agentraw").textContent;
    const { graph } = await NanoodleEngine.decodeShareFragment(raw.match(/#a=[\\w-]+/)[0], { salvage: false });
    return { raw, graph, hint: document.getElementById("agenthint").textContent, requests: lookups, posts,
      disabled: document.querySelector('#agentmode [value="run"]').disabled };
  })()`);
  const privateFile = /source\.glb|photo\.png|private=1/;
  const cases = [
    [upload, segment, "url"],
    [upload, model("tripo3d/texture"), "url"],
    [upload, model("tripo3d/convert"), "url"],
    // These Tripo models are missing from the saved catalog. Check the
    // public-link fallback as well as the known rows above.
    ...["rig", "animate", "retopology", "smart-uv", "mesh-complete", "smart-segment/model"]
      .map(name => [upload, model("tripo3d/" + name), "url"]),
    [upload, model(other), "url"],
    [upload, model("meshy/convert"), "file"],
    [upload, { type: "render3d", fields: {} }, "file"],
    [upload, build, "file"],
    [upload, animated, "file"],
    [{ ...upload, fields: { optional: true } }, animated, "file"],
    [build, animated, "wire"],
    [null, animated, "inspect"],
    [{ type: "upload", fields: saved }, animated, "hidden"],
    [upload, { ...animated, fields: { ...animated.fields, prompt: "" } }, "motion"],
    [upload, { ...animated, fields: { ...animated.fields, prompt: "", locked: true } }, "inspect"],
    [upload, localskeleton, "file"],
    [{ ...upload, fields: { optional: true } }, localskeleton, "file"],
    [null, localskeleton, "inspect"],
    [upload, skeleton, "file"],
    [{ ...upload, fields: { optional: true } }, skeleton, "file"],
    [upload, moveset, "file"],
    [{ ...upload, fields: { optional: true } }, moveset, "file"],
    [skeleton, moveset, "wire"],
    [null, skeleton, "inspect"],
    [null, moveset, "inspect"],
    [skeleton, segment, "hosted"],
    [moveset, segment, "hosted"],
    [animated, segment, "hosted"],
    [build, segment, "hosted"],
    [build, model(other), "hosted"],
    [{ type: "model3d", fields: { model: "tripo3d/v2.5", prompt: "A vase" } }, segment, "wire"],
    // An image-only model can require a photo even when the CLI's bundled
    // defaults offer only a prompt. Preserve the ordinary keys on other inputs.
    [null, model("tripo3d/splat"), "photo"],
    [null, model("microsoft/moge-3", saved), "photo"],
    [null, model("bytedance/seed3d-3.0", { optional: true }), "photo"],
    [null, model("tripo3d/v2.5"), "image"],
    [null, model("meshy/t3-preview"), "prompt"],
    [null, model("meshy/t3-preview", saved), "inspect"],
    [null, model("tripo3d/splat", { locked: true }), "inspect"],
    [null, model("tripo3d/convert"), "inspect"],
    [{ type: "upload", fields: { locked: true } }, model("tripo3d/splat"), "inspect"],
    [{ type: "upload", fields: saved }, model("tripo3d/splat", { locked: true }), "image"],
    [{ type: "upload", fields: { optional: true } }, model("tripo3d/splat"), "image"],
  ];
  const failures = [];
  for (const [source, target, expected] of cases) {
    const name = (source?.type || "bare") + " → " + (target.fields.model || target.type) + " (" + expected + ")";
    const graph = { v: 1, nodes: [{ id: "n", ...target }], links: [] };
    if (source) {
      graph.nodes.unshift({ id: "f", ...source });
      if (source.type === "animated" || humanoid(source.type)) {
        graph.nodes.unshift({ id: "build", ...build });
        graph.links.push({ id: "mesh", from: { node: "build", port: "model" }, to: { node: "f", port: "mesh" } });
      }
      const port = source.type === "upload" ? "image" : "model";
      graph.links.push({ id: "l", from: { node: "f", port }, to: { node: "n", port: ["build3d", "animated", "skeleton", "localskeleton", "moveset"].includes(target.type) ? "mesh" : port } });
    }
    await run(`localStorage.setItem("noodle_app_handoff", ${JSON.stringify(JSON.stringify(graph))})`);
    await open("/play.html?form", "document.readyState === 'complete' && document.querySelector('#appframe')?.style.display === ''");
    assert.equal(await run('document.getElementById("agentbtn").hidden'), expected === "hidden", name);
    if (expected === "hidden") continue;
    await run('document.getElementById("agentbtn").click()');
    await commandReady();
    const local = ["localskeleton", "moveset"].includes(target.type) && source?.type === "mupload";
    if (target.type !== "render3d" && !local) {
      assert.equal(await run('document.getElementById("agentmode").value'), "inspect", name);
      const initial = await command();
      assert.deepEqual(initial.requests, [], name + " fetched the catalog during Inspect");
      assert.doesNotMatch(JSON.stringify(initial), privateFile, name);
      await run(`{ const mode = document.getElementById("agentmode");
        if (!mode.querySelector('[value="run"]').disabled) {
          mode.value = "run"; mode.dispatchEvent(new Event("change"));
        }
      } 0`);
      await commandReady();
    }
    const { raw, hint, disabled, graph: copied, requests, posts } = await command();
    try {
      assert.equal(posts, 0, "a command preview submitted a workflow");
      assert.deepEqual(copied.links, graph.links);
      assert.doesNotMatch(JSON.stringify([raw, copied, hint]), privateFile);
      if (target.type === "model3d") assert.equal(copied.nodes.at(-1).fields.model, target.fields.model);
      else assert.deepEqual(requests, []);
      const inspect = expected === "hosted" || expected === "inspect";
      assert.equal(disabled, inspect, "unexpected Run availability");
      assert.ok(raw.startsWith(runner + (inspect ? " inspect " : " run ")), "wrong command or executor version");
      const input = { photo: "n.image=@image1.png", image: "Image=@image1.png", prompt: "Prompt=YOUR_TEXT" }[expected];
      if (input || inspect) assert.deepEqual(raw.match(/--input "[^"]+"/g) || [], input ? [`--input "${input}"`] : []);
      const value = expected === "url" ? "https://example.invalid/model1.glb" : ["file", "motion"].includes(expected) ? "@model1.glb" : null;
      assert.deepEqual(raw.match(/--input "3D file=[^"]+"/g) || [], value ? [`--input "3D file=${value}"`] : []);
      if (target.type === "animated") {
        assert.deepEqual(copied.nodes.at(-1).fields, target.fields);
        assert.equal(raw.includes('--input "n.prompt=YOUR_TEXT"'), expected === "motion");
        if (!inspect) {
          assert.match(hint, /Model calls use your balance/);
          assert.match(hint, /sandbox enabled/);
          assert.doesNotMatch(hint, /FFmpeg/);
        }
      }
      if (expected === "url") assert.match(hint, /public HTTPS link/);
      if (humanoid(target.type) || humanoid(source?.type)) {
        assert.doesNotMatch(hint, /JavaScript preview/);
        if (humanoid(target.type)) {
          assert.deepEqual(copied.nodes.at(-1).fields, target.fields);
          assert.doesNotMatch(raw, /YOUR_TEXT/, "fitting notes are optional");
        }
        if (!inspect) {
          assert.match(hint, /sandbox enabled/);
          assert.match(hint, local ? /without an API key/ : /Model calls use your balance/);
          assert.equal(raw.includes("--input"), expected === "file");
        }
        if (expected === "hosted") {
          assert.match(hint, /public link/);
          assert.match(hint, /Use hosted MCP/);
        }
      } else if (expected === "hosted") assert.match(hint, /hosted MCP/);
      if (target.fields.model === other || expected === "photo") {
        assert.deepEqual(requests, [{ credentials: "omit", auth: false, referrer: "no-referrer" }]);
      }
    } catch (error) { failures.push(name + ": " + error.message); }
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("✓ check-agent-mesh: " + cases.length + " Agent commands checked");
});

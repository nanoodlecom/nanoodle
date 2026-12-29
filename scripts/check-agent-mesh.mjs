#!/usr/bin/env node
// Check the real Agent popup and the graph it copies. All 3D catalog
// responses come from a fixture. No workflow is submitted.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chrome, withPage } from "./lib/chrome-page.mjs";

const models = JSON.parse(readFileSync(new URL("./fixtures/model3d-steps-20261225.json", import.meta.url), "utf8"));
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
const model = id => ({ type: "model3d", fields: { model: id } });
const segment = model("tripo3d/segment");

if (!chrome) console.log("⊘ check-agent-mesh: no Chrome");
else await withPage(`(${stub})(${JSON.stringify(models)});`, async ({ open, run, until }) => {
  await open("/play.html", "!!window.NoodleApp?.mount");
  const commandReady = () => until('!document.querySelector("#agentcopy").disabled && !!document.querySelector("#agentraw").textContent', 15000);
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
    [build, segment, "hosted"],
    [build, model(other), "hosted"],
    [{ type: "model3d", fields: { model: "tripo3d/v2.5", prompt: "A vase" } }, segment, "wire"],
  ];
  const failures = [];
  for (const [source, target, expected] of cases) {
    const name = source.type + " → " + (target.fields.model || target.type);
    const graph = {
      v: 1, nodes: [{ id: "f", ...source }, { id: "n", ...target }],
      links: [{ id: "l", from: { node: "f", port: "model" }, to: { node: "n", port: target.type === "build3d" ? "mesh" : "model" } }],
    };
    await run(`localStorage.setItem("noodle_app_handoff", ${JSON.stringify(JSON.stringify(graph))})`);
    await open("/play.html?form", "document.readyState === 'complete' && document.querySelector('#appframe')?.style.display === ''");
    assert.equal(await run('document.getElementById("agentbtn").hidden'), false, name);
    await run('document.getElementById("agentbtn").click()');
    await commandReady();
    if (target.type !== "render3d") {
      assert.equal(await run('document.getElementById("agentmode").value'), "inspect", name);
      assert.equal(await run("lookups.length"), 0, name + " fetched the catalog during Inspect");
      await run(`{ const mode = document.getElementById("agentmode");
        if (!mode.querySelector('[value="run"]').disabled) {
          mode.value = "run"; mode.dispatchEvent(new Event("change"));
        }
      } 0`);
      await commandReady();
    }
    const { raw, hint, disabled, graph: copied, requests, posts } = await run(`(async () => {
      const raw = document.getElementById("agentraw").textContent;
      const { graph } = await NanoodleEngine.decodeShareFragment(raw.match(/#a=[\\w-]+/)[0], { salvage: false });
      return { raw, graph, hint: document.getElementById("agenthint").textContent, requests: lookups, posts,
        disabled: document.querySelector('#agentmode [value="run"]').disabled };
    })()`);
    try {
      assert.equal(posts, 0, "a command preview submitted a workflow");
      assert.deepEqual(copied.links, graph.links);
      assert.doesNotMatch(JSON.stringify([raw, copied]), /source\.glb|private=1/);
      if (target.type === "model3d") assert.equal(copied.nodes[1].fields.model, target.fields.model);
      if (target.fields.model === other) assert.deepEqual(requests, [{ credentials: "omit", auth: false, referrer: "no-referrer" }]);
      assert.equal(disabled, expected === "hosted", "unexpected Run availability");
      assert.ok(raw.includes(expected === "hosted" ? " inspect " : " run "), "wrong command");
      const value = expected === "url" ? "https://example.invalid/model1.glb" : expected === "file" ? "@model1.glb" : null;
      assert.deepEqual(raw.match(/--input "3D file=[^"]+"/g) || [], value ? [`--input "3D file=${value}"`] : []);
      if (expected === "url") assert.match(hint, /public HTTPS link/);
      if (expected === "hosted") assert.match(hint, /hosted MCP/);
    } catch (error) { failures.push(name + ": " + error.message); }
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("✓ check-agent-mesh: " + cases.length + " Agent commands checked");
});

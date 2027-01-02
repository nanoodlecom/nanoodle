#!/usr/bin/env node
// Exercise the real site and saved-app Patchling implementations offline.
// Only the host chat response is a fixture. No model or key is needed.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";
import { probeSite } from "./lib/probe-site.mjs";

let requests = 0;
globalThis.fetch = async () => { requests++; throw new Error("Unexpected network request"); };
const root = probeSite();
const read = file => readFileSync(join(root, file), "utf8");
const vendor = file => import(pathToFileURL(join(root, "vendor", file)));
const loader = read("index.html").match(/function loadMotionPatchling\(\)\s*\{\s*return import\(["']\.\/vendor\/([^"']+)["']\)/);
assert.equal(loader?.[1], "patchling/index.js", "editor Motion loader");
const site = await vendor(loader[1]);
const { particleScenes } = await vendor("motion/particles.mjs");
const { readPlan, directorPlan } = await vendor("motion/plan.mjs");
const { directMotion: siteDirector } = await vendor("motion/director.mjs");
globalThis.window = {};
await vendor("patchling-app.js");
const packed = window.NoodlePatchling;
delete globalThis.window;

const headers = "--- a/motion.json\n+++ b/motion.json\n";
const block = diff => "```diff\n" + diff + "\n```";
const pathEdit = (path, from = "drift") =>
  headers + '@@ -2 +2 @@\n-  "path": "' + from + '",\n+  "path": "' + path + '",';
const orbit = pathEdit("orbit");
const custom = pathEdit("custom") + '\n@@ -11 +11 @@\n-  "points": []\n+  "points": [[0,20,30],[65,80,70]]';
const meadow = '@@ -10 +10 @@\n-  "effect": "none",\n+  "effect": "fireflies",';
const canonical = plan => JSON.stringify(readPlan(plan), null, 2);

// Downloaded apps flatten these modules into a single plain script. Run
// that script as well, so a dependency missing from the pack fails here.
const player = read("play.html");
const start = player.indexOf("async function loadMotionPack(");
assert.notEqual(start, -1);
const script = await vm.runInNewContext("(" + player.slice(start, player.indexOf("\n}", start) + 2) + ")()", {
  loadRotoscopePlayerScript: read,
});
const frame = {};
vm.runInNewContext(script, { window: frame });

for (const [patchling, directMotion] of [[site, siteDirector], [packed, frame.NoodleMotion.directMotion]]) {
  const prompt = "Move in a circle.", model = "fixture/any-chat";
  const settings = { patchling, prompt, model };
  const plan = { size: 21, x: 44, y: 17, tilt: -33, cycles: 3, travel: 16, trail: 2 };
  const controller = new AbortController(), { signal } = controller;
  let calls = 0;
  const result = await directMotion({
    ...settings, signal, plan: JSON.stringify(plan),
    chat: async (messages, selected, options) => {
      calls++;
      assert.equal(selected, model);
      assert.equal(options.signal, signal);
      assert.equal(options.temperature, 0);
      assert.deepEqual(messages.map(m => m.role), ["system", "user"]);
      assert.match(messages[0].content, /motion\.json/);
      assert.match(messages[0].content, /figure8/);
      for (const effect of Object.keys(particleScenes))
        assert.ok(messages[0].content.includes(effect+" ("), "the director brief describes "+effect);
      assert.equal(messages[1].content, prompt + "\nFile: motion.json\nContent:\n" + canonical(plan));
      return block("diff --git a/motion.json b/motion.json\nindex 123abc..abcdef 100644\n" + orbit);
    },
  });
  assert.equal(calls, 1);
  assert.equal(result, canonical({ ...plan, path: "orbit" }));
  assert.equal(await directMotion({ ...settings, chat: async () => orbit }), canonical("orbit"));
  // The same short hunk is complete in a closed fence and cut off in an open one.
  for (const counts of ["-2,2 +2", "-2 +2,2"]) {
    const answer = block(orbit.replace("-2 +2", counts));
    assert.equal(await directMotion({ ...settings, chat: async () => answer }), canonical("orbit"));
    await reject(answer.slice(0, -4), /could not apply/);
  }
  let edits = 0;
  const together = await directMotion({ ...settings, prompt:"Orbit through fireflies.", chat:async()=>{
    edits++;
    return block(orbit + "\n" + meadow);
  } });
  assert.equal(edits, 1);
  assert.equal(together, canonical({ path:"orbit", effect:"fireflies" }));
  for (const [effect, {label}] of Object.entries(particleScenes)) {
    const edit = headers + meadow.replace("fireflies", effect);
    const changed = await directMotion({ ...settings, plan, prompt:"Switch to " + label, chat:async()=>edit });
    assert.equal(changed, canonical({ ...plan, effect }), "the scene changes without moving the subject");
  }

  // A new request starts from the given plan. Hand-drawn paths survive unrelated edits.
  const shape = await directMotion({ ...settings, plan: "", chat: async () => block(custom) });
  const path = { path: "custom", points: [[0, 20, 30], [65, 80, 70]] };
  assert.equal(shape, canonical(path));
  const tilt = headers + '@@ -7 +7 @@\n-  "tilt": 0,\n+  "tilt": -45,';
  const tilted = await directMotion({ ...settings, plan: path, chat: async () => block(tilt) });
  assert.equal(tilted, canonical({ ...path, tilt: -45 }));
  assert.equal(canonical(path), shape, "The caller's plan is unchanged");
  // A closed fence shows that the answer is whole, so a wrong line count does not look like a lost line.
  const miscounted = tilt.replace("-7 +7", "-7,3 +7,2"), tiltOnly = canonical({ tilt: -45 });
  assert.equal(await directMotion({ ...settings, chat: async () => block(miscounted) + "\nDone." }), tiltOnly);

  async function reject(response, error, overrides = {}, expectedCalls = 1) {
    let attempts = 0;
    await assert.rejects(directMotion({
      ...settings, ...overrides,
      chat: async () => {
        attempts++;
        return typeof response === "function" ? response() : response;
      },
    }), error);
    assert.equal(attempts, expectedCalls, "No extra chat, even if a diff cannot be applied");
    assert.equal(requests, 0, "Patchling must never fall back to a network client");
  }

  await reject("", /Describe how/, { prompt: " " }, 0);
  await reject("", /chat model/, { model: "" }, 0);
  await reject("", /takes text/, { prompt: "Make this orbit data:image/png;base64,AAAA" }, 0);
  await reject("", /takes text/, { prompt: "Movedata:image/png;base64,AAAA" }, 0);
  await reject("", /takes text/, { prompt: "Moveblob:https://test.invalid/local-file" }, 0);
  await reject("", /takes text/, { model: "blob:https://test.invalid/local-file" }, 0);
  await reject("", /load Motion director/, { patchling: {} }, 0);
  await reject("", /cycles/, { plan: '{"cycles":0}' }, 0);
  await reject("", /valid JSON/, { plan: "{" }, 0);
  await reject("", /Abort/, { signal: AbortSignal.abort() }, 0);
  await reject(() => { controller.abort(); return block(orbit); }, /Abort/, { signal });
  await reject(() => { throw new Error("Host quota exceeded"); }, /Host quota exceeded/);
  await reject("Nothing to change.", /no diff/);
  await reject(block(pathEdit("drift").replace('+  "path"', '+ "path"')), /did not change/);
  await reject(block(pathEdit("orbit", "bounce")), /could not apply/);
  await reject("x".repeat(16385), /16,384/);
  for (const open of [miscounted, "```diff\n" + miscounted]) await reject(open, /could not apply/);
  await reject(null, /text reply/);
  await reject(block(orbit.replaceAll("motion.json", "other.json")), /motion\.json alone/);
  await reject(block(orbit.replace("+++ b/motion.json", "+++ /dev/null")), /motion\.json alone/);
  await reject(block(orbit) + "\n" + block("--- /dev/null\n+++ b/other\n@@ -0,0 +1 @@\n+new"), /motion\.json alone/);
  await reject(block(orbit + "\n--- a/other\n+++ /dev/null\n@@ -1 +0,0 @@\n-old"), /motion\.json alone/);
  await reject(block(orbit + '\n@@ -3 +2,0 @@\n-  "x": 50,'), /removed a setting/);
  await reject(block(orbit + '\n@@ -10,2 +10 @@\n-  "effect": "none",\n-  "points": []\n+  "effect": "none"'), /removed a setting/);
  await reject(block(headers + meadow.replace("fireflies", "script")), /motion plan effect/);
  await reject(block(orbit + '\n@@ -3 +3,2 @@\n-  "x": 50,\n+  "x": 50,\n+  "x": 1,'), /repeated a setting/);
  await reject(block(orbit.replace('"orbit",', '"orbit"')), /invalid JSON/);
  await reject(block(pathEdit("script")), /Choose drift/);
  await reject(block(custom.replace("65,80", "100,80")), /2 to 16/);
  await reject(block(tilt.replace("-45", "-361")), /tilt/);
  await reject(block(orbit.replace('"orbit",', '"orbit",\n+  "code": "run()",')), /Use a motion plan/);
  for (const [target, key, from, to] of [["particlemorph","scatter",83,33], ["inktransition","detail",74,120]]) {
    const base = directorPlan(target,{ hold:5, seed:253, playback:"once" });
    const replace = value=>headers + '@@ -2 +2 @@\n-  "' + key + '": ' + from + ',\n+  "' + key + '": ' + value + ',';
    let count = 0;
    const plan = await directMotion({ ...settings, target, plan:base, chat:async messages=>{
      count++;
      assert.match(messages[0].content, new RegExp(key));
      assert.ok(messages[1].content.endsWith(JSON.stringify(base,null,2)));
      return block(replace(to));
    } });
    assert.equal(count,1);
    assert.deepEqual(JSON.parse(plan),{...base,[key]:to});
    await reject(replace(151), /150 percent/, {target});
    await reject(replace(to).replace('@@ -2 +2 @@','@@ -2 +2,2 @@')+'\n+  "hold": 9,', /repeated a setting/, {target});
    await reject("", /Use scatter|Use detail/, {target,plan:{path:"orbit"}}, 0);
  }
  // A list with one name must never send transition settings with Animate 2D instructions.
  for (const target of [["inktransition"], ["particlemorph"], ["animate2d"], null, false, "", "bad"])
    await reject("", /Choose Animate 2D/, {target}, 0);
}

// Run every reviewed Motion answer through the two page implementations and
// their SDK runners. Only a standalone site checkout can omit the SDK.
const js = process.env.NANOODLE_JS || fileURLToPath(new URL("../../nanoodle-js", import.meta.url));
if (process.env.NANOODLE_JS || existsSync(js)) {
  const cases = JSON.parse(readFileSync(join(js, "conformance/cases/provider/motion-answers.json"), "utf8"));
  const editor = { location: pathToFileURL(join(root, "play.html")) };
  new Function("window", read("vendor/njs-engine.js"))(editor);
  frame.NoodlePatchling = packed;
  const embedded = player.match(/<script id="njs-engine"[^>]*>([\s\S]*?)<\/script>/);
  assert(embedded, "player engine");
  new Function("window", embedded[1])(frame);
  const runner = host => async (n, chat) => (await host.NanoodleEngine.RUNNERS.motiondirector(n, {}, { chat })).text;
  const paths = {
    editor: (n, chat) => siteDirector({ ...n.fields, patchling: site, chat }),
    app: (n, chat) => frame.NoodleMotion.directMotion({ ...n.fields, patchling: packed, chat }),
    editorSDK: runner(editor), playerSDK: runner(frame),
  };
  let replies = 0;
  for (const { name, graph, routes, assets, expect } of cases) {
    assert.equal(routes.length, graph.nodes.length, name);
    if (expect.requestCount != null) assert.equal(expect.requestCount, routes.length, name);
    for (const [i, node] of graph.nodes.entries()) {
      assert.equal(node.type, "motiondirector");
      const route = routes[i], error = expect.errors?.find(e => e.nodeId === node.id);
      assert.equal(route.path, "chat");
      assert.equal(expect.statuses[node.id], error ? "error" : "done", node.name);
      // The length-limit fixtures count both halves of each surrogate pair.
      const reply = route.say.replace(/\{\{text:([\w.-]+)\}\}/g, (_, key) => {
        const { text, repeat = 1 } = assets[key];
        return text.repeat(repeat);
      });
      assert(!reply.includes("{{"), "unsupported fixture in " + name);
      for (const [path, run] of Object.entries(paths)) {
        const label = [path, name, node.name].join(" / ");
        const calls = [];
        const answer = run(node, async (messages, model, options) => {
          calls.push([model, options.temperature, JSON.stringify(messages).includes(route.match)]);
          return reply;
        });
        if (error) await assert.rejects(answer, { message: error.message }, label);
        else assert.equal(await answer, expect.outputs[node.name], label);
        assert.deepEqual(calls, [[node.fields.model, 0, true]], label);
      }
      replies++;
    }
  }
  assert(replies > 0, "empty Motion answer inventory");
  console.log(`✓ ${replies} Motion answers matched in all ${Object.keys(paths).length} browser paths.`);
}
assert.equal(requests, 0);
console.log("✓ Motion director applies validated single-chat edits in the site and saved app without network access.");

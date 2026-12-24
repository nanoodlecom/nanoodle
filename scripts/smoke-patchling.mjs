#!/usr/bin/env node
// Describe changes and Customize with the vendored Patchling in a real browser, from the typed request to Undo.
// Offline: every model reply is written here and streamed inside the page. No key, no network, no spending.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(process.env.NANOODLE_SMOKE_ROOT || resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".css":"text/css" };
const server = createServer((req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname), file = resolve(ROOT, "." + ({ "/":"/index.html", "/play":"/play.html" }[p] || p));
    if (!file.startsWith(ROOT + sep)) throw Error("path");
    const body = readFileSync(file);
    res.writeHead(200, { "Content-Type":mime[extname(file)] || "application/octet-stream" }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const origin = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ executablePath:process.env.NANOODLE_CHROMIUM || undefined, args:process.getuid?.() === 0 ? ["--no-sandbox"] : [] });

// A reply is { text } streamed whole. cut: the connection closes with no finish. bare: only "[DONE]" and no last line break. hang: never ends.
async function open(path, { key = "offline-key", seed } = {}) {
  const context = await browser.newContext({ viewport:{ width:1440, height:900 }, serviceWorkers:"block" });
  const replies = [], asked = [], loaded = [], errors = [];
  await context.route(url => url.origin !== origin, r => r.request().method() === "GET" && /-models$/.test(new URL(r.request().url()).pathname) ? r.fulfill({ json:{ data:[] } }) : r.abort());
  await context.exposeBinding("__reply", (_s, body) => { asked.push(body); return replies.shift() || { status:500 }; });
  await context.addInitScript(({ key, seed }) => {
    if (window.top !== window) return;
    if (!sessionStorage.seeded) { sessionStorage.seeded = 1; if (key) localStorage.ngpt_key = key; for (const k in seed || {}) localStorage[k] = seed[k]; }
    const real = window.fetch;
    window.fetch = async (url, opt = {}) => {
      if (!String(url).includes("/chat/completions")) return real(url, opt);
      const x = await window.__reply(JSON.parse(opt.body)), enc = s => new TextEncoder().encode(s), data = o => enc("data: " + JSON.stringify(o) + "\n\n");
      if (x.status) return new Response("{}", { status:x.status });
      return new Response(new ReadableStream({ start(c) {
        opt.signal?.addEventListener("abort", () => { try { c.error(opt.signal.reason); } catch {} });
        for (const part of x.text.match(/[^]{1,60}/g)) c.enqueue(data({ choices:[{ delta:{ content:part } }] }));
        if (x.hang) return;
        if (x.bare) c.enqueue(enc("data: [DONE]"));
        else if (!x.cut) c.enqueue(data({ choices:[{ delta:{}, finish_reason:"stop" }], x_nanogpt_pricing:{ costUsd:.002, inputTokens:3000, outputTokens:400 } }));
        c.close();
      } }), { headers:{ "Content-Type":"text/event-stream" } });
    };
  }, { key, seed });
  const page = await context.newPage();
  page.on("request", r => { if (r.url().includes("/vendor/patchling/")) loaded.push(r.url()); });
  page.on("pageerror", e => { if (!/sandboxed/.test(e.message)) errors.push(e.message); });
  page.on("dialog", d => d.dismiss());
  await page.goto(origin + path);
  return { page, replies, asked, loaded, errors, close:() => context.close() };
}
let failures = 0;
async function test(name, run) { try { await run(); console.log("✓ " + name); } catch (e) { failures++; console.error("✗ " + name + "\n  " + e.message); } }
const fence = diff => "Here is the change.\n```diff\n" + diff + "\n```\n";

/* ---- Describe changes ---- */
const card = (id, type, fields, x) => ({ id, type, x, y:0, fields });
const START = { v:1, nodes:[card("n1", "text", { text:"a red fox in the snow" }, 0), card("n2", "image", { model:"offline/image", size:"3:2" }, 400), card("n3", "text", { text:"unrelated" }, 800)],
  links:[{ id:"l1", from:{ node:"n1", port:"text" }, to:{ node:"n2", port:"prompt" } }] };
const e = await open("/");
await e.page.waitForFunction(() => typeof readWorkspaces === "function" && !wsRestorePending && window.describeChangeBusy);
const graphNow = () => e.page.evaluate(() => { const g = serializeGraph(); return { nodes:g.nodes.map(n => [n.id, n.type, n.fields.text ?? n.fields.size ?? ""].join(" ")), links:g.links.map(l => l.from.node + ">" + l.to.node + "." + l.to.port) }; });
const status = () => e.page.textContent("#describestatus");
async function describe(...replies) {
  await e.page.evaluate(g => { claimInitialCanvas(); applyGraphData(structuredClone(g)); resetDescribeVersions(); }, START);
  e.asked.length = e.replies.length = 0; e.replies.push(...replies);
  await e.page.fill("#describegoal", "a change"); await e.page.click("#describego");
}
const idle = () => e.page.waitForFunction(() => !describeChangeBusy());
const head = "--- a/noodle-graph.json\n+++ b/noodle-graph.json\n";
const swap = `${head}@@ -5,5 +5,5 @@\n       "type": "text",\n       "fields": {\n-        "text": "a red fox in the snow"\n+        "text": "a blue fox in the snow"\n       }\n     },`;
const kept = async pattern => { assert.match(await status(), pattern); assert.deepEqual(await graphNow(), BEFORE); assert.equal(await e.page.inputValue("#describegoal"), "a change"); assert.equal(await e.page.locator("#describeversions button").count(), 0); };
await e.page.evaluate(g => { claimInitialCanvas(); applyGraphData(structuredClone(g)); }, START);
const BEFORE = await graphNow();

await test("Describe: an edit lands without a second request, and Undo and Redo take it back and return it", async () => {
  await describe({ text:fence(swap + `\n@@ -24,5 +24,18 @@\n         "text": "unrelated"\n       }\n-    }\n+    },\n+    {\n+      "id": "n100",\n+      "type": "ivideo",\n+      "fields": {\n+        "prompt": "slow pan"\n+      }\n+    }\n   ],\n   "links": [\n     {\n       "from": "n1.text",\n       "to": "n2.prompt"\n-    }\n+    },\n+    {\n+      "from": "n2.image",\n+      "to": "n100.image"\n+    }\n   ]\n }`) });
  await idle(); assert.match(await status(), /Done/); assert.equal(e.asked.length, 1);
  const after = await graphNow();
  assert.deepEqual(after.nodes.map(n => n.split(" ").slice(0, 2).join(" ")), ["n1 text", "n2 image", "n3 text", "n100 ivideo"]); assert.match(after.nodes[0], /blue fox/); assert.deepEqual(after.links, ["n1>n2.prompt", "n2>n100.image"]);
  await e.page.evaluate(() => undo()); assert.deepEqual(await graphNow(), BEFORE);
  await e.page.evaluate(() => redo()); assert.deepEqual(await graphNow(), after);
});
await test("Describe: a reply that ends with [DONE] and no line break is complete", async () => {
  await describe({ text:fence(swap), bare:true }); await idle(); assert.match(await status(), /Done/); assert.match((await graphNow()).nodes[0], /blue fox/);
});
await test("Describe: half a reply is not applied as a whole one", async () => {
  await describe({ text:fence(swap), cut:true }); await idle(); assert.equal(e.asked.length, 1); await kept(/cut off/);
});
await test("Describe: a patch Patchling will not read is refused before a repair is paid for", async () => {
  await describe({ text:fence("diff --git a/noodle-graph.json b/graph.json\nsimilarity index 90%\nrename from noodle-graph.json\nrename to graph.json\n" + swap.replace("+++ b/noodle-graph.json", "+++ b/graph.json")) });
  await idle(); assert.equal(e.asked.length, 1); await kept(/could not be applied safely/);
});
await test("Describe: a repair that rewrites something else is refused", async () => {
  const stale = swap.replace('-        "text": "a red fox in the snow"', '-        "text": "an entirely different sentence"');
  await describe({ text:fence(stale) }, { text:'{ "nodes": [], "links": [] }' }); await idle(); assert.equal(e.asked.length, 2); await kept(/could not be applied safely/);
});
await test("Describe: Stop ends a plan that never finishes", async () => {
  await describe({ text:"```diff\n" + head, hang:true }); await e.page.waitForFunction(() => /↓ [1-9]/.test(document.querySelector("#describestatus").textContent));
  await e.page.click("#describego"); await idle(); await kept(/Stopped/);
});
assert.deepEqual(e.errors, []); await e.close();
await test("Describe: signed out, it asks to connect and sends nothing", async () => {
  const o = await open("/", { key:"" });
  await o.page.waitForFunction(() => window.describeChangeBusy && typeof readWorkspaces === "function" && !wsRestorePending);
  await o.page.fill("#describegoal", "a change"); await o.page.click("#describego");
  assert.match(await o.page.textContent("#describestatus"), /Connect NanoGPT/); assert.equal(o.asked.length, 0); assert.equal(await o.page.inputValue("#describegoal"), "a change"); await o.close();
});

/* ---- Customize ---- */
const app = { noodle_app_state:JSON.stringify({ v:1, imported:false, ranOnce:true, armed:false, graph:{ v:1, nodes:[card("n1", "llm", { model:"offline/chat", prompt:"tell a story" }, 0)], links:[] }, updated:1 }), noodle_welcome_seen:"1", noodle_make_cta_shown:"1" };
const p = await open("/play", { seed:app });
await p.page.locator("#goal").waitFor(); await p.page.frameLocator("iframe").first().locator("#app-run").waitFor();
const files = () => p.page.evaluate(() => { const s = JSON.parse(localStorage.noodle_app_state); return { css:s.files["app.css"], html:s.files["index.html"], versions:s.versions.length, cur:s.curVer }; });
const saved = cur => p.page.waitForFunction(cur => JSON.parse(localStorage.noodle_app_state).curVer === cur, cur);   // saving trails the preview a little
const said = () => p.page.textContent("#cust-status"), settled = () => p.page.waitForFunction(() => document.querySelector("#apply").textContent.includes("Apply"));
async function customize(...replies) { p.asked.length = p.replies.length = 0; p.replies.push(...replies); await p.page.fill("#goal", "make it orange"); await p.page.click("#apply"); }
await test("Customize: opening an app does not load Patchling", async () => assert.deepEqual(p.loaded, []));
const unchanged = async (pattern, was) => { assert.match(await said(), pattern); assert.deepEqual(await files(), was); assert.equal(await p.page.inputValue("#goal"), "make it orange"); };
let first;
await test("Customize: an edit of both files lands as a version, and Undo returns the first one", async () => {
  await customize({ text:"no" }); await settled(); assert.match(await said(), /No applicable change/);
  first = await p.page.evaluate(() => document.querySelector("iframe").srcdoc);
  const accent = first.match(/^  --accent:#7c8cff;.*$/m)[0], title = '<h1 id="app-title"';
  const line = first.split("\n").find(l => l.includes(title));
  const diff = `diff --git a/index.html b/index.html\n--- a/index.html\n+++ b/index.html\n@@ -20,1 +20,2 @@\n ${line}\n+<p class="by">by a fox</p>\ndiff --git a/app.css b/app.css\n--- a/app.css\n+++ b/app.css\n@@ -5,1 +5,1 @@\n-${accent}\n+${accent.replaceAll("#7c8cff", "#ff8a1f")}`;
  await customize({ text:fence(diff) }); await settled();
  assert.match(await said(), /Applied/); assert.equal(p.asked.length, 1);
  await saved(1); const now = await files(); assert.equal(now.versions, 2); assert.match(now.css, /--accent:#ff8a1f/); assert.match(now.html, /by a fox/);
  await p.page.frameLocator("iframe").first().getByText("by a fox").waitFor();
  await p.page.click("#undo"); await saved(0); const back = await files(); assert.equal(back.cur, 0); assert.doesNotMatch(back.css, /--accent:#ff8a1f/); assert.doesNotMatch(back.html, /by a fox/);
});
const cssEdit = "--- a/app.css\n+++ b/app.css\n@@ -1,1 +1,1 @@\n-:root{\n+:root {";
await test("Customize: half a reply, an edit that changes nothing and a refused repair all leave the app and the request alone", async () => {
  const was = await files();
  await customize({ text:fence(cssEdit), cut:true }); await settled(); await unchanged(/cut off/, was);
  await customize({ text:fence("--- a/app.css\n+++ b/app.css\n@@ -1,1 +1,1 @@\n-:root{\n+:root{") }); await settled(); await unchanged(/No applicable change/, was);
  await customize({ text:fence("--- a/app.css\n+++ b/app.css\n@@ -1,1 +1,1 @@\n-.not-in-this-app{ color:red; }\n+.not-in-this-app{ color:blue; }") }, { text:"body{}" }); await settled(); await unchanged(/could not be applied safely/, was);
});
await test("Customize: Stop ends a plan that never finishes", async () => {
  const was = await files(); await customize({ text:"```diff\n", hang:true }); await p.page.waitForFunction(() => document.querySelector("#apply").textContent.includes("Stop"));
  await p.page.waitForFunction(() => /↓ [1-9]/.test(document.querySelector("#cust-status").textContent)); await p.page.click("#apply"); await settled(); await unchanged(/Stopped/, was);
});
assert.deepEqual(p.errors, []); await p.close();
await browser.close(); server.close();
if (failures) { console.error(`${failures} failed`); process.exit(1); }

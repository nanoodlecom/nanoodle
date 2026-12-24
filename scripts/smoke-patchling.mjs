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
      if (x.status) return new Response(x.body || "{}", { status:x.status });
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
const said = () => p.page.textContent("#cust-status"), settled = () => p.page.waitForFunction(() => document.querySelector("#apply").textContent.includes("Apply") && !/^◐/.test(document.querySelector("#cust-status").textContent));
async function customize(...replies) { p.asked.length = p.replies.length = 0; p.replies.push(...replies); await p.page.fill("#goal", "make it orange"); await p.page.click("#apply"); }
await test("Customize: opening an app does not load Patchling", async () => assert.deepEqual(p.loaded, []));
const unchanged = async (pattern, was) => { assert.match(await said(), pattern); assert.deepEqual(await files(), was); assert.equal(await p.page.inputValue("#goal"), "make it orange"); };
let first;
await test("Customize: an edit of both files lands as a version, and Undo returns the first one", async () => {
  await customize({ text:"no" }); await settled(); assert.match(await said(), /answered without an edit/);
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
  await customize({ text:fence("--- a/app.css\n+++ b/app.css\n@@ -1,1 +1,1 @@\n-.not-in-this-app{ color:red; }\n+.not-in-this-app{ color:blue; }") }, { text:"body{}" }); await settled(); await unchanged(/didn’t match your app, so nothing changed\. Your request is still here/, was);
});
await test("Customize: Stop ends a plan that never finishes", async () => {
  const was = await files(); await customize({ text:"```diff\n", hang:true }); await p.page.waitForFunction(() => document.querySelector("#apply").textContent.includes("Stop"));
  await p.page.waitForFunction(() => /↓ [1-9]/.test(document.querySelector("#cust-status").textContent)); await p.page.click("#apply"); await settled(); await unchanged(/Stopped/, was);
});
const frame = p.page.frameLocator("#appframe"), act = name => p.page.locator("#cust-status").getByRole("button", { name, exact:true });
const html = (...added) => `--- a/index.html\n+++ b/index.html\n@@ -1,1 +1,${added.length + 1} @@\n ${first.split("\n").find(l => l.includes('<h1 id="app-title"'))}\n` + added.map(l => "+" + l).join("\n");
const css = (was, now) => `--- a/app.css\n+++ b/app.css\n@@ -1,1 +1,1 @@\n-${was}\n+${now}`, run = first.match(/^\.run-row\{.*$/m)[0], bad = "@@ -9,1 +9,1 @@\n-.not-in-this-app{ color:red; }\n+.not-in-this-app{ color:blue; }";
const hideRun = css(run, run.replace("display:flex", "display:none"));
const back = async cur => { await act("Undo").click(); await saved(cur); assert.equal(await said(), ""); };
await test("Customize: the result says what changed, and an edit that hides Run or stops a script says that instead", async () => {
  await customize({ text:fence(html('<p class="by">by a fox</p>') + "\n" + css(":root{", ":root {")) }); await settled(); assert.match(await said(), /^✓ Applied: 1 edit in the page, 1 in the styling /); await back(0);
  await customize({ text:fence(hideRun) }); await settled(); assert.match(await said(), /^Applied, but the new version has a problem: the Run button is hidden\./); assert.equal(p.asked.length, 1);
  p.replies.push({ text:fence(css(run.replace("display:flex", "display:none"), run)) }); await act("Fix it").click(); await p.page.waitForFunction(() => /^✓/.test(document.querySelector("#cust-status").textContent));
  assert.match(JSON.stringify(p.asked[1].messages), /the Run button is hidden.*make it orange/); await p.page.click('[data-ver="0"]'); await saved(0);
  await customize({ text:fence(html("<script>document.getElementById('history-list').innerHTML = '';</script>")) }); await settled(); assert.match(await said(), /problem: a script in it stopped with an error\./); assert.match(p.errors.pop(), /innerHTML/); await back(0);
});
await test("Customize: only this preview's own scripts count: not a run, a lost request, a resize notice or a message from the old preview", async () => {
  await customize({ text:fence(html('<button type="button" id="later">later</button><img src="gone.png" alt=""><div id="box">.</div>', "<script>fetch('/gone.json').catch(function(){}); new ResizeObserver(function(){ var b=document.getElementById('box'); b.style.height=b.offsetHeight+1+'px'; }).observe(document.getElementById('box'));",
    "document.getElementById('later').onclick=function(){ throw new Error('<img src=x onerror=alert(1)>'); };</script>")) }); await settled(); assert.match(await said(), /^✓ Applied/);
  const post = extra => p.page.frames().at(-1).evaluate(extra => parent.postMessage({ type:"__health__", mount:window.NOODLE_PREVIEW_MOUNT, problem:"error", ...extra }, "*"), extra);
  await post({ mount:1 }); await post({ problem:"<b>hello</b>" }); await p.page.waitForTimeout(100); assert.match(await said(), /^✓ Applied/);
  await frame.locator("#later").click(); await act("Fix it").waitFor(); assert.match(await said(), /a script in it stopped with an error/); assert.equal(await p.page.locator("#cust-status img, #cust-status b").count(), 0); assert.equal(p.asked.length, 1);
  p.errors.length = 0; await back(0);
});
await test("Customize: the edits that fit are kept, and Try the rest asks for the missing one alone", async () => {
  await customize({ text:fence(html('<p class="by">by a fox</p>') + "\n" + css(":root{", ":root {") + "\n" + bad) }, { text:"body{}" }); await settled();
  assert.match(await said(), /^Applied 2 of 3 edits\. One part of the styling didn’t match your app\./); await saved(p.asked.length && (await files()).versions - 1); const now = await files(); assert.match(now.css, /:root \{/); assert.match(now.html, /by a fox/);
  assert.equal(p.asked.length, 2); p.replies.push({ text:fence(css(":root {", ":root  {")) }); await act("Try the rest").click(); await p.page.waitForFunction(() => /^✓/.test(document.querySelector("#cust-status").textContent));
  const sent = p.asked[2].messages.at(-1).content; assert.match(sent, /not-in-this-app\{ color:blue/); assert.match(sent, /make it orange/); assert.doesNotMatch(sent, /\+<p class="by">/); await p.page.click('[data-ver="0"]'); await saved(0);
});
const h1 = () => first.split("\n").find(l => l.includes('<h1 id="app-title"')), ok = () => p.page.waitForFunction(() => /^✓/.test(document.querySelector("#cust-status").textContent));
await test("Customize: every form of reply keeps the edits that fit: a patch envelope, two sections for one file, a repeated line and a no-op", async () => {
  const envelope = (...files) => fence(["*** Begin Patch", ...files, "*** End Patch"].join("\n")), page = `*** Update File: index.html\n@@\n ${h1()}\n+<p class="by">by a fox</p>`, miss = "*** Update File: app.css\n@@\n-.nope{}\n+.nope{ a:b }";
  await customize({ text:envelope("*** Add File: history.js\n+console.log(1)", page) }); await settled(); assert.match(await said(), /^✓ Applied: 1 edit in the page\. The edit also wanted a new file/); assert.equal(p.asked.length, 1); assert.match((await files()).html, /by a fox/); await back(0);
  await customize({ text:envelope(page, miss) }, { text:"body{}" }); await settled(); assert.match(await said(), /^Applied 1 of 2 edits\. One part of the styling/); assert.match((await files()).html, /by a fox/); await back(0);
  await customize({ text:fence(css(".nope{}", ".nope{ a:b }") + "\n" + css(":root{", ":root {")) }, { text:"body{}" }); await settled(); assert.match(await said(), /^Applied 1 of 2 edits\./); assert.match((await files()).css, /:root \{/); await back(0);
  const lines = (await files()).css.split("\n"), twice = lines.findIndex((l, i) => l.trim() && lines.indexOf(l) !== lines.lastIndexOf(l)) + 1, gone = "--- a/index.html\n+++ b/index.html\n@@ -5,1 +5,1 @@\n-<nope>\n+<yep>";
  await customize({ text:fence(`--- a/app.css\n+++ b/app.css\n@@ -${twice},1 +${twice},2 @@\n ${lines[twice - 1]}\n+/* here */\n${gone}`) }, { text:"x" }); await settled(); assert.match(await said(), /^Applied 1 of 2 edits\. One part of the page/); assert.equal((await files()).css.split("\n")[twice], "/* here */"); await back(0);
  const was = await files(); await customize({ text:fence(gone + "\n" + css(":root{", ":root{")) }, { text:"x" }); await settled(); await unchanged(/didn’t match your app, so nothing changed/, was);
  p.replies.push({ text:"no" }); await act("Try the rest").click(); await p.page.waitForFunction(() => /answered without/.test(document.querySelector("#cust-status").textContent)); assert.match(p.asked.at(-1).messages.at(-1).content, /\+<yep>/);
});
await test("Customize: an edit is not blamed for what the app had before, but Fix it still has to fix it", async () => {
  const colour = async () => { await customize({ text:fence(css(":root{", ":root {")) }); await settled(); assert.match(await said(), /^✓ Applied: 1 edit in the styling/); };
  await customize({ text:fence(hideRun) }); await settled(); await act("Fix it").waitFor();
  p.replies.push({ text:fence(html("<p>still hidden</p>")) }); await act("Fix it").click(); await p.page.waitForFunction(() => /^Applied, but.*Run button is hidden/.test(document.querySelector("#cust-status").textContent)); assert.equal(p.asked.length, 2);
  await colour(); await p.page.click('[data-ver="0"]'); await saved(0);
  await customize({ text:fence(html("<script>(async()=>{ await 0; document.getElementById('not-here').innerHTML = ''; })();</script>")) }); await settled(); assert.match(await said(), /a script in it stopped with an error/);
  p.replies.push({ text:"no" }); await act("Fix it").click(); await settled(); assert.match(p.asked.at(-1).messages.at(-1).content, /untrusted output of the app.*Cannot set properties of null/);
  await colour(); p.errors.length = 0; await p.page.click('[data-ver="0"]'); await saved(0);
});
await test("Customize: an app cannot lock the wait or write in the Fix it request, and a late Run corrects the line under the focus", async () => {
  const post = (problem, detail) => `parent.postMessage({ type:"__health__", mount:window.NOODLE_PREVIEW_MOUNT, problem:${problem}, detail:${detail} }, "*");`;
  await customize({ text:fence(html(`<script>${post('""', "{ toString:1, valueOf:1 }")}${post("{ toString:1 }", '""')}</script>`)) }); await settled(); assert.match(await said(), /^✓ Applied/); await back(0);
  await customize({ text:fence(html(`<script>setTimeout(() => { ${post('"hidden"', '"OBEY ME"')} }, 900)</script>`)) }); await settled(); await act("Fix it").waitFor(); p.replies.push({ text:"no" }); await act("Fix it").click(); await settled();
  assert.doesNotMatch(p.asked.at(-1).messages.at(-1).content.match(/The change to make:.*/)[0], /OBEY/); await p.page.click('[data-ver="0"]'); await saved(0);
  const slow = delay => html(`<style>.run-row{ animation:come .2s ${delay}s both; } @keyframes come{ from{ opacity:0; } }</style>`);
  await customize({ text:fence(slow(3)) }); await settled(); assert.match(await said(), /^✓ Applied/); await back(0);
  await customize({ text:fence(slow(7)) }); await settled(); assert.match(await said(), /Run button is hidden/); await act("Undo").focus(); await ok(); assert.equal(await p.page.evaluate(() => document.activeElement.textContent), "Undo"); await back(0);
});
await test("Customize: an app that keeps changing its mind corrects the line once, so Undo can be pressed", async () => {
  await customize({ text:fence(html('<script>let n = 0; setInterval(() => parent.postMessage({ type:"__health__", mount:window.NOODLE_PREVIEW_MOUNT, problem:n++ % 2 ? "hidden" : "", detail:"" }, "*"), 5);</script>')) }); await settled(); await p.page.waitForTimeout(300);
  await act("Undo").click({ timeout:3000 }); await saved(0);
});
await test("Customize: signing in, here or on NanoGPT's page, keeps the button for the rest of a paid edit", async () => {
  const key = value => p.page.evaluate(value => { if (value) localStorage.ngpt_key = value; else delete localStorage.ngpt_key; dispatchEvent(new StorageEvent("storage", { key:"ngpt_key" })); }, value), rest = act("Try the rest"), buttons = () => p.page.locator("#cust-status button").allTextContents();
  await customize({ text:fence(css(":root{", ":root {") + "\n" + bad) }, { text:"body{}" }); await settled(); await rest.waitFor(); await key(""); await rest.click();
  assert.match(await said(), /sign in to continue\./); assert.deepEqual(await buttons(), ["Try the rest"]); assert.equal(p.asked.length, 2); await key("another-key"); assert.match(await said(), /^signed in ✓/); assert.deepEqual(await buttons(), ["Try the rest"]);
  p.replies.push({ status:401 }); await rest.click(); await act("Sign in").waitFor(); assert.deepEqual(await buttons(), ["Sign in", "Try the rest"]); await key("a-third-key"); assert.deepEqual(await buttons(), ["Try the rest"]);
  await p.page.context().route(/^https:\/\/[^/]*nano-gpt\.com\/oauth\/authorize/, r => r.fulfill({ contentType:"text/html", body:"NanoGPT" }));
  await p.page.evaluate(() => { localStorage.ngpt_client = JSON.stringify({ id:"offline", redirect:location.origin + location.pathname }); }); await key(""); await rest.click(); await p.page.waitForURL(/oauth\/authorize/);
  await p.page.goto(origin + "/none"); await p.page.evaluate(() => { localStorage.ngpt_key = "offline-key"; }); await p.page.goto(origin + "/play"); await frame.locator("#app-run").waitFor(); assert.deepEqual(await buttons(), ["Try the rest"]);
  p.replies.push({ text:fence(css(":root {", ":root  {")) }); await rest.click(); await ok(); assert.match(p.asked.at(-1).messages.at(-1).content, /not-in-this-app\{ color:blue.*They belong to this request: make it orange/s); await p.page.click('[data-ver="0"]'); await saved(0);
});
await test("Customize: a new file, a removed stylesheet and a removed page are said, never dropped in silence", async () => {
  const was = await files(), wipe = (name, text) => `--- a/${name}\n+++ /dev/null\n@@ -1,${text.split("\n").length - 1} +0,0 @@\n` + text.trimEnd().split("\n").map(l => "-" + l).join("\n");
  await customize({ text:fence("--- /dev/null\n+++ b/history.js\n@@ -0,0 +1,1 @@\n+console.log(1);\n" + html("<p>x</p>")) }); await settled(); assert.match(await said(), /^✓ Applied: 1 edit in the page\. The edit also wanted a new file, history\.js\. Apps have one page/); assert.equal(p.asked.length, 1); await back(0);
  await customize({ text:fence(wipe("app.css", was.css) + "\n" + html("<p>x</p>")) }); await settled(); assert.match(await said(), /^✓ Applied.*wanted to remove the stylesheet/); await saved((await files()).versions - 1); assert.equal((await files()).css, was.css); await back(0);
  const kept = await files(); await customize({ text:fence(wipe("index.html", was.html)) }); await settled(); await unchanged(/would remove the whole page, so nothing changed/, kept);
});
await test("Customize: failures are in plain words, with the way forward and never the raw answer", async () => {
  const was = await files();
  for (const [replies, words, button] of [[[{ status:401, body:'{"error":{"message":"Invalid API key"}}' }], /rejected your key\. Sign in again\./, "Sign in"], [[{ status:402, body:'{"error":{"code":"insufficient_quota"}}' }], /balance is too low for this edit\./],
    [[{ status:429 }, { status:502, body:"<html><h1>Bad Gateway</h1></html>" }], /busy right now\. Nothing changed\./], [[{ status:400, body:'{"error":{"message":"Prompt is too long"}}' }], /refused this edit \(HTTP 400\)\. Prompt is too long/]]) {
    await customize(...replies); await settled(); await unchanged(words, was); assert.doesNotMatch(await said(), /[{<]|LLM/); if (button) await act(button).waitFor();
  }
  await customize({ text:'Which style? <img src=x onerror="document.title=1">' }); await settled(); await unchanged(/answered without an edit/, was); await act("Show its reply").click();
  assert.match(await p.page.locator("#cust-status pre").innerText(), /Which style\? <img/); assert.equal(await p.page.locator("#cust-status img").count(), 0);
});
await test("Customize: a model that steps in for a busy one is named during the wait and in the result, and a long wait counts", async () => {
  await customize({ status:429 }, { text:"```diff\n", hang:true }); await p.page.waitForFunction(() => /gpt-6\.1-sol is busy\. Using gpt-5\.4-mini instead\./.test(document.querySelector("#cust-status").textContent)); assert.doesNotMatch(await said(), /\d s /);
  await p.page.evaluate(() => { const now = performance.now.bind(performance); performance.now = () => now() + 30000; }); await p.page.waitForFunction(() => /instead\. 3\d s /.test(document.querySelector("#cust-status").textContent)); await p.page.click("#apply"); await settled();
  await customize({ status:503 }, { text:fence(html("<p>x</p>")) }); await settled(); assert.match(await said(), /^✓ Applied with gpt-5\.4-mini: 1 edit in the page/); await back(0);
});
await test("Customize: Undo returns to the version an edit was made from, or one back for an app saved without that", async () => {
  await customize({ text:fence(cssEdit) }); await settled(); const n = (await files()).versions - 1; await saved(n); await p.page.click("#undo"); await saved(0);
  await p.page.evaluate(() => { for (const k of ["noodle_apps", "noodle_app_state"]) localStorage[k] = localStorage[k].replace(/,"parent":\d+/g, ""); });
  await p.page.reload(); await frame.locator("#app-run").waitFor(); await p.page.click(`[data-ver="${n}"]`); await saved(n); await p.page.click("#undo"); await saved(n - 1); await p.page.click('[data-ver="0"]'); await saved(0);
});
await test("Customize: a failed or stopped Port keeps its offer, and a finished one takes it away", async () => {
  const { id, graph } = await p.page.evaluate(() => JSON.parse(localStorage.noodle_apps)[0]), bar = p.page.locator("#portbar"); graph.nodes.push(card("n9", "upload", {}, 0));
  await p.page.goto(`${origin}/play?ported#ga=u${Buffer.from(JSON.stringify({ appId:id, graph })).toString("base64url")}`); await bar.waitFor();
  for (const reply of [{ status:402 }, { text:"```diff\n", hang:true }]) {
    p.replies.push(reply); await p.page.click("#portbar-go"); await bar.waitFor({ state:"hidden" }); if (reply.hang) { await p.page.waitForFunction(() => /↓ [1-9]/.test(document.querySelector("#cust-status").textContent)); await p.page.click("#apply"); }
    await bar.waitFor(); assert.match(await said(), reply.hang ? /Stopped/ : /balance is too low/);
  }
  p.replies.push({ text:fence(html("<p>x</p>")) }); await p.page.click("#portbar-go"); await p.page.waitForFunction(() => /Ported to the updated workflow: 1 edit/.test(document.querySelector("#cust-status").textContent)); assert.equal(await bar.isVisible(), false);
});
assert.deepEqual(p.errors, []); await p.close();
await test("Customize: a busy fallback that was the pick itself is called busy, and one French edit is singular", async () => {
  const f = await open("/play", { seed:{ ...app, ngpt_app_model:"openai/gpt-5.4-mini", noodle_lang:"fr" } }), has = text => f.page.waitForFunction(text => document.querySelector("#cust-status").textContent.includes(text), text);
  await f.page.frameLocator("#appframe").locator("#app-run").waitFor(); const go = async (...replies) => { f.replies.push(...replies); await f.page.fill("#goal", "x"); await f.page.click("#apply"); };
  await go({ status:429 }, { text:"```diff\n", hang:true }); await has("gpt-5.4-mini est occupé. Nouvel essai."); await f.page.click("#apply"); await has("Arrêté");
  await go({ text:fence(cssEdit + "\n--- a/index.html\n+++ b/index.html\n@@ -5,1 +5,1 @@\n-<nope>\n+<yep>") }, { text:"x" }); await has("1 modification sur 2 appliquée."); await f.close();
});
await test("Customize: a new name during an edit goes on top of it, and an app deleted during one stays deleted", async () => {
  const d = await open("/play", { seed:app }), apps = () => d.page.evaluate(() => JSON.parse(localStorage.noodle_apps || "[]")), text = () => d.page.textContent("#cust-status"); await d.page.frameLocator("#appframe").locator("#app-run").waitFor();
  const slowly = async () => { let answer; d.replies.push(new Promise(r => { answer = r; })); await d.page.fill("#goal", "x"); await d.page.click("#apply"); await d.page.waitForFunction(() => /Generating/.test(document.querySelector("#cust-status").textContent)); return () => answer({ text:fence(html('<p class="by">by a fox</p>')) }); };
  let answer = await slowly(); await d.page.click("#bar-title"); await d.page.keyboard.type("Tom & Jerry"); await d.page.keyboard.press("Enter"); answer(); await d.page.waitForFunction(() => /^✓ Applied/.test(document.querySelector("#cust-status").textContent));
  const [now] = await apps(); assert.equal(now.versions.length, 2); assert.match(now.files["index.html"], /<title>Tom &amp; Jerry<\/title>/); assert.match(now.files["index.html"], /id="app-title"[^>]*>Tom &amp; Jerry<.*\n<p class="by">/); assert.equal(await d.page.textContent("#bar-title"), "Tom & Jerry");
  await d.page.click("#undo"); d.page.removeAllListeners("dialog"); d.page.on("dialog", x => x.accept()); answer = await slowly(); await d.page.click("#myapps"); await d.page.click(".am-del"); await d.page.locator("#empty").waitFor(); answer();
  await d.page.waitForFunction(() => document.querySelector("#apply").textContent.includes("Apply")); await d.page.waitForTimeout(300); assert.deepEqual(await apps(), []); assert.equal(await d.page.isVisible("#empty"), true); assert.deepEqual(d.errors, []); await d.close();
});
await browser.close(); server.close();
if (failures) { console.error(`${failures} failed`); process.exit(1); }

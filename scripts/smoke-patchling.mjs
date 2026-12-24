#!/usr/bin/env node
// Describe changes and Customize with the vendored Patchling in a real browser, from the typed request to Undo.
// The editor is served in both formats of Describe changes, whichever DESCRIBE_FORMAT says: lines at /, JSON at /app.
// Offline: every model reply is written here and streamed inside the page. No key, no network, no spending.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { applyLinesDiff, toLines } from "../vendor/describe/graph-lines.mjs";

const ROOT = resolve(process.env.NANOODLE_SMOKE_ROOT || resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".css":"text/css" };
const server = createServer((req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname), file = resolve(ROOT, "." + ({ "/":"/index.html", "/app":"/index.html", "/play":"/play.html" }[p] || p));
    if (!file.startsWith(ROOT + sep)) throw Error("path");
    let body = readFileSync(file);
    if (file.endsWith("index.html")) body = body.toString().replace(/(const DESCRIBE_FORMAT = )"\w+"/, `$1"${p === "/app" ? "json" : "lines"}"`)
      .replace("  // ---- semantic diff", "  window.__validate = g => validate(toSimple(g)).errs;\n$&");   // for the port test
    res.writeHead(200, { "Content-Type":mime[extname(file)] || "application/octet-stream" }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const origin = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ executablePath:process.env.NANOODLE_CHROMIUM || undefined, args:process.getuid?.() === 0 ? ["--no-sandbox"] : [] });

// A reply is { text } streamed whole, or a function of the request that returns one. cut: the connection closes with no finish. bare: only "[DONE]" and no last line break. hang: never ends. finish: the finish_reason. error: the stream ends in an error.
const VIDEO = { id:"offline/clip", name:"Offline Clip", capabilities:{ image_to_video:true, text_to_video:true }, supported_parameters:{ parameters:{ duration:{ type:"select", default:"5", options:["5", "10", "12"].map(v => ({ value:v, label:v })) }, resolution:{ type:"select", default:"720p", options:["720p", "1080p", "4k"].map(v => ({ value:v, label:v })) } } } };
async function open(path, { key = "offline-key", seed } = {}) {
  const context = await browser.newContext({ viewport:{ width:1440, height:900 }, serviceWorkers:"block" });
  const replies = [], asked = [], loaded = [], errors = [];
  await context.route(url => url.origin !== origin, r => r.request().method() === "GET" && /-models$/.test(new URL(r.request().url()).pathname) ? r.fulfill({ json:{ data:[] } }) : r.abort());
  await context.route(url => /\/video-models$/.test(url.pathname), r => r.fulfill({ json:{ data:[VIDEO] } }));
  await context.exposeBinding("__reply", (_s, body) => { asked.push(body); const x = replies.shift() || { status:500 }; return typeof x === "function" ? x(body) : x; });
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
        for (const part of (x.text || "").match(/[^]{1,60}/g) || []) c.enqueue(data({ choices:[{ delta:{ content:part } }] }));
        if (x.hang) return;
        if (x.error) c.enqueue(data({ error:{ message:"upstream timeout" }, choices:[{ delta:{}, finish_reason:"error" }] }));
        else if (x.bare) c.enqueue(enc("data: [DONE]"));
        else if (!x.cut) c.enqueue(data({ choices:[{ delta:{}, finish_reason:x.finish || "stop" }], x_nanogpt_pricing:{ costUsd:.002, inputTokens:3000, outputTokens:400 } }));
        c.close();
      } }), { headers:{ "Content-Type":"text/event-stream" } });
    };
  }, { key, seed });
  const page = await context.newPage();
  page.on("request", r => { if (/\/vendor\/(patchling|describe)\//.test(r.url())) loaded.push(r.url()); });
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
const lines = await open("/"), json = await open("/app");
for (const { page } of [lines, json]) await page.waitForFunction(() => typeof readWorkspaces === "function" && !wsRestorePending && window.describeChangeBusy);
let e = lines;
const inJson = run => async () => { e = json; try { await run(); } finally { e = lines; } };   // the same test in the editor that uses JSON
const graphNow = () => e.page.evaluate(() => { const g = serializeGraph(); return { nodes:g.nodes.map(n => [n.id, n.type, n.fields.text ?? n.fields.size ?? ""].join(" ")), links:g.links.map(l => l.from.node + ">" + l.to.node + "." + l.to.port) }; });
const status = () => e.page.textContent("#describestatus");
async function load(g) {
  await e.page.evaluate(g => { claimInitialCanvas(); applyGraphData(structuredClone(g)); resetDescribeVersions(); undoStack.length = redoStack.length = 0; }, g);
  e.asked.length = e.replies.length = 0;
}
async function ask(...replies) { e.asked.length = 0; e.replies.push(...replies); await e.page.fill("#describegoal", "a change"); await e.page.click("#describego"); }
async function describe(...replies) { await load(START); await ask(...replies); }
const fileIn = body => { const text = body.messages[1].content, at = text.indexOf("{", text.indexOf("Content:")); return text.slice(at, text.indexOf("\n}", at) + 2); };
// With one statement per line no line comes twice, so comparing the lines gives the diff.
const textIn = body => body.messages[1].content.split("File: noodle-graph.txt\nContent:\n")[1]?.trimEnd().split("\n");
const planLines = (edit, old) => { const g = applyLinesDiff({ nodes:[], links:[] }, old.map(l => "+" + l).join("\n")), next = toLines(edit(g) || g).trimEnd().split("\n");
  return { text:fence([headLines + "@@", ...old.filter(l => !next.includes(l)).map(l => "-" + l), ...next.filter(l => !old.includes(l)).map(l => "+" + l)].join("\n")) }; };
// The whole file with an edit made to it.
const plan = edit => body => { if (textIn(body)) return planLines(edit, textIn(body)); const old = fileIn(body), g = JSON.parse(old), next = JSON.stringify(edit(g) || g, null, 2), a = old.split("\n"), b = next.split("\n");
  return { text:fence(`${head}@@ -1,${a.length} +1,${b.length} @@\n${a.map(l => "-" + l).join("\n")}\n${b.map(l => "+" + l).join("\n")}`) }; };
const field = (id, k, v) => plan(g => { g.nodes.find(n => n.id === id).fields[k] = v; });
const buttons = () => e.page.locator("#describestatus button").allTextContents();
const fields = id => e.page.evaluate(id => ({ ...byId(id).fields }), id);
const said1 = async () => (await e.page.locator("#describestatus .done").textContent()).trim();
const idle = () => e.page.waitForFunction(() => !describeChangeBusy());
const head = "--- a/noodle-graph.json\n+++ b/noodle-graph.json\n";
const swap = `${head}@@ -5,5 +5,5 @@\n       "type": "text",\n       "fields": {\n-        "text": "a red fox in the snow"\n+        "text": "a blue fox in the snow"\n       }\n     },`;
const headLines = "--- a/noodle-graph.txt\n+++ b/noodle-graph.txt\n";
const swapLines = headLines + `@@ -1,2 +1,2 @@\n node n1 text\n-n1.text = "a red fox in the snow"\n+n1.text = "a blue fox in the snow"`;
const kept = async pattern => { assert.match(await status(), pattern); assert.deepEqual(await graphNow(), BEFORE); assert.equal(await e.page.inputValue("#describegoal"), "a change"); assert.equal(await e.page.locator("#describeversions button").count(), 0); };
await e.page.evaluate(g => { claimInitialCanvas(); applyGraphData(structuredClone(g)); }, START);
const BEFORE = await graphNow();

await test("Describe: nothing of the engine is loaded before the first request", async () => { assert.deepEqual(lines.loaded, []); assert.deepEqual(json.loaded, []); });
const EDITS = { lines:swapLines + `\n@@ -7 +7,4 @@\n n3.text = "unrelated"\n+node n100 ivideo\n+n100.prompt = "slow pan"\n+n100.image <- n2.image`,
  json:swap + `\n@@ -24,5 +24,18 @@\n         "text": "unrelated"\n       }\n-    }\n+    },\n+    {\n+      "id": "n100",\n+      "type": "ivideo",\n+      "fields": {\n+        "prompt": "slow pan"\n+      }\n+    }\n   ],\n   "links": [\n     {\n       "from": "n1.text",\n       "to": "n2.prompt"\n-    }\n+    },\n+    {\n+      "from": "n2.image",\n+      "to": "n100.image"\n+    }\n   ]\n }` };
for (const [format, wrap] of [["lines", run => run], ["json", inJson]]) await test(`Describe (${format}): an edit lands without a second request, and Undo and Redo take it back and return it`, wrap(async () => {
  await describe({ text:fence(EDITS[format]) });
  await idle(); assert.equal(await said1(), "✓ Added Image→Video · Text: “a red fox in the snow” → “a blue fox in the snow”"); assert.equal(e.asked.length, 1);
  const after = await graphNow();
  assert.deepEqual(after.nodes.map(n => n.split(" ").slice(0, 2).join(" ")), ["n1 text", "n2 image", "n3 text", "n100 ivideo"]); assert.match(after.nodes[0], /blue fox/); assert.deepEqual(after.links, ["n1>n2.prompt", "n2>n100.image"]);
  await e.page.evaluate(() => undo()); assert.deepEqual(await graphNow(), BEFORE);
  await e.page.evaluate(() => redo()); assert.deepEqual(await graphNow(), after);
  assert.equal(e.loaded.some(url => url.endsWith("/graph-lines.mjs")), format === "lines");
}));
await test("Describe: the planner is shown one statement per line, and the ports a card really has", async () => {
  const [{ content:rules }, { content:file }] = lines.asked[0].messages, outOf = type => new RegExp(`^- ${type}: .*? out: (.*?)\\. fields: `, "m").exec(rules)[1];
  assert.match(rules, /noodle-graph\.txt, a SIMPLIFIED view .* one statement per line/); assert.doesNotMatch(rules, /noodle-graph\.json|"nodes":\[/); assert.match(file, /\nnode n2 image\nn2\.model = "offline\/image"\nn2\.size = "3:2"\nn2\.prompt <- n1\.text\n/);
  assert.match(json.asked[0].messages[0].content, /noodle-graph\.json, a SIMPLIFIED view of the graph: \{"nodes":\[/); assert.match(json.asked[0].messages[1].content, /File: noodle-graph\.json\nContent:\n\{\n  "nodes": \[/);
  const real = await e.page.evaluate(() => Object.fromEntries([["decide", { branch:true }], ["vframes", { frames:"2" }], ...["chat", "image", "video", "audio", "json"].map(mode => ["endpoint", { mode }])].map(([type, fields]) => [type + (fields.mode || ""), NODE_TYPES[type].outputs({ type, fields }).map(p => p.name + ":" + p.type)])));
  for (const port of real.decide) assert(outOf("decide").includes(port), port); assert.doesNotMatch(outOf("decide"), /frame/);
  for (const mode of ["chat", "image", "video", "audio", "json"]) assert(outOf("endpoint").includes(real["endpoint" + mode][0]), mode); assert.doesNotMatch(outOf("endpoint"), /frame/);
  assert.deepEqual(real.vframes, ["frame1:image", "frame2:image"]); assert.match(outOf("vframes"), /^image \(ports frame1,frame2/); assert.equal(outOf("image"), "image:image");
  assert.match(rules, /^- combine: .*? in: vid1:video, vid2:video/m);
});
await test("Describe: a reply that ends with [DONE] and no line break is complete", async () => {
  await describe({ text:fence(swapLines), bare:true }); await idle(); assert.match(await status(), /✓ Text: /); assert.match((await graphNow()).nodes[0], /blue fox/);
});
await test("Describe: half a reply is not applied as a whole one", async () => {
  await describe({ text:fence(swapLines), cut:true }); await idle(); assert.equal(e.asked.length, 1); await kept(/cut off/);
  await describe({ text:fence(swapLines), finish:"content_filter" }); await idle(); assert.equal(e.asked.length, 1); await kept(/stopped by a content filter/);
});
const failed = /Couldn’t make that change\. Nothing was changed, and your request is still here\./;
await test("Describe: a reply that can't be used gets one more try with the reason, in the same format, and never a third request", async () => {
  const cutOff = fence(headLines + '@@\n-n1.text = "a red fox in the snow"\n+n1.text = "a blue fox in'), unknown = fence(headLines + '@@\n-n9.size = "3:2"\n+n9.size = "1:1"');
  await describe({ text:cutOff }, { text:unknown }, { text:fence(swapLines) }); await idle(); assert.equal(e.asked.length, 2); await kept(failed);
  assert.equal(e.asked[1].model, e.asked[0].model); assert.deepEqual(e.asked[1].messages.slice(0, 2), e.asked[0].messages); assert.equal(e.asked[1].messages[2].content, cutOff);
  assert.match(e.asked[1].messages[3].content, /could not be used: the new value of n1\.text is cut off, .* noodle-graph\.txt is still .* one-statement-per-line format/);
  await e.page.click("#dbwhy"); assert.match(await e.page.textContent("#describedetail"), /cut off[^]*there is no node n9/);
});
await test("Describe (json): a patch that can't be used gets one more try with the reason, and never a third request or a repair model", inJson(async () => {
  const renamed = fence("diff --git a/noodle-graph.json b/graph.json\nsimilarity index 90%\nrename from noodle-graph.json\nrename to graph.json\n" + swap.replace("+++ b/noodle-graph.json", "+++ b/graph.json"));
  const stale = fence(swap.replace('-        "text": "a red fox in the snow"', '-        "text": "an entirely different sentence"'));
  await describe({ text:renamed }, { text:stale }, { text:fence(swap) }); await idle(); assert.equal(e.asked.length, 2); await kept(failed);
  assert.equal(e.asked[1].model, e.asked[0].model); assert.deepEqual(e.asked[1].messages.slice(0, 2), e.asked[0].messages);
  assert.deepEqual(e.asked[1].messages.slice(2).map(m => m.role), ["assistant", "user"]); assert.equal(e.asked[1].messages[2].content, renamed); assert.match(e.asked[1].messages[3].content, /could not be used/);
  assert.match(await status(), /\$0\.0040/, "both replies are in the cost");
  assert.deepEqual(await buttons(), ["Details"]); await e.page.click("#dbwhy");
  const detail = await e.page.textContent("#describedetail"); assert.match(detail, /similarity index 90%/); assert.match(detail, /an entirely different sentence/); assert.match(detail, /not in the file/);
}));
await test("Describe: the second try can still land", async () => {
  await describe({ text:"I would make the fox blue." }, { text:fence(swapLines) }); await idle();
  assert.equal(e.asked.length, 2); assert.match(await status(), /✓ Text: .*\$0\.0040/); assert.match((await graphNow()).nodes[0], /blue fox/);
});
await test("Describe: Stop and an HTTP error end the second try", async () => {
  await describe({ text:"prose" }, { text:"thinking", hang:true }); await e.page.waitForFunction(() => /The first plan didn’t fit your workflow\. Fixing it…/.test(document.querySelector("#describestatus").textContent));
  await e.page.click("#describego"); await idle(); await kept(/Stopped/);
  await describe({ text:"prose" }, { status:500 }); await idle(); assert.equal(e.asked.length, 2); await kept(/⚠ (?!Couldn’t)/);
  await describe({ status:500 }, { text:fence(swapLines) }); await idle(); assert.equal(e.asked.length, 1); e.replies.length = 0;
});
await test("Describe: one press sends two requests at most, whatever goes wrong with them", async () => {
  const empty = { error:true }, prose = { text:"prose" };
  for (const replies of [[empty, prose, empty, prose], [prose, empty, prose], [empty, empty, prose]]) { await describe(...replies); await idle(); assert.equal(e.asked.length, 2); await kept(/⚠/); }
  await describe(empty, { text:fence(swapLines) }); await idle(); assert.equal(e.asked.length, 2); assert.match(await status(), /✓ Text: /);
});
await test("Describe: a fault the workflow already had does not stand in the way of a change", async () => {
  await load({ ...START, nodes:[...START.nodes, card("n9", "future-thing", { a:1 }, 1200)], links:[...START.links, { id:"l9", from:{ node:"n1", port:"text" }, to:{ node:"n77", port:"prompt" } }] });
  await ask(field("n3", "text", "new")); await idle(); assert.equal(e.asked.length, 1); assert.equal(await said1(), "✓ Text: “unrelated” → “new”");
  const now = await graphNow(); assert.deepEqual(now.links, ["n1>n2.prompt", "n1>n77.prompt"]); assert.equal(now.nodes[3], "n9 future-thing ");
  const wrong = plan(g => { g.nodes.push({ id:"n100", type:"future-thing", fields:{} }); }); await ask(wrong, wrong); await idle(); assert.equal(e.asked.length, 2); assert.match(await status(), failed);
});
await test("Describe: every port takes what its socket on the card takes, and every example passes", async () => {
  const bad = await e.page.evaluate(() => {
    const out = [], from = { text:["text", "text"], image:["upload", "image"], audio:["aupload", "audio"], video:["vupload", "video"], model3d:["mupload", "model"] };
    for (const [type, model] of [...Object.keys(NODE_TYPES).map(k => [k]), ["model3d", "hyper3d/rigging"]]) {
      applyGraphData({ v:1, nodes:[{ id:"n1", type, x:0, y:0, fields:model ? { model } : {} }], links:[] });
      for (const { dataset:{ port, ptype } } of byId("n1").el.querySelectorAll('.port[data-dir="in"]')) {
        const errs = __validate({ nodes:[{ id:"a", type:from[ptype][0], fields:{} }, { id:"n1", type, fields:{} }], links:[{ from:{ node:"a", port:from[ptype][1] }, to:{ node:"n1", port } }] });
        if (errs.length) out.push(`${type}.${port}: ${errs}`);
      }
    }
    return out;
  });
  assert.deepEqual(bad, []);
  const at = p => resolve(ROOT, "examples", p), examples = [...readdirSync(at("gallery")).map(d => at(`gallery/${d}/workflow.json`)), ...readdirSync(at("library")).map(f => at("library/" + f))].filter(f => /\.json$/.test(f) && existsSync(f));
  let checked = 0;
  for (const file of examples) { const x = JSON.parse(readFileSync(file, "utf8")), g = x.graph || x; if (!g.nodes) continue; checked++; assert.deepEqual(await e.page.evaluate(g => __validate(g), g), [], file); }
  assert(checked > 150);
  await load(JSON.parse(readFileSync(at("gallery/mesh-diet/workflow.json"), "utf8"))); await ask(field("survey", "q", "new")); await idle(); assert.equal(e.asked.length, 1); assert.match(await status(), /✓ Survey the object: question/);
});
await test("Describe (json): a missing comma is mended without a second request", inJson(async () => {
  await describe(body => ({ text:plan(g => { g.nodes[0].fields.text = "a blue fox"; })(body).text.replace(/^\+    \},$/m, "+    }") })); await idle();
  assert.equal(e.asked.length, 1); assert.match((await graphNow()).nodes[0], /a blue fox/);
}));
const pair = (name = "Painted") => ({ v:1, nodes:[{ ...card("n1", "image", { model:"offline/image", size:"3:2" }, 0), name }, { ...card("n2", "image", { model:"offline/image", size:"3:2" }, 400), name:"Second" }], links:[] });
const size = `@@\n         "model": "offline/image",\n-        "size": "3:2"\n+        "size": "1:1"`;
await test("Describe: of two cards that are alike, the one that is named changes, whatever the line number says", async () => {
  for (const [id, name, other] of [["n2", "Second", "n1"], ["n1", "Painted", "n2"]]) {
    await load(pair()); await ask({ text:fence(`${headLines}@@ -3,1 +3,1 @@\n-${id}.size = "3:2"\n+${id}.size = "1:1"`) }); await idle();
    assert.equal(e.asked.length, 1); assert.equal(await said1(), `✓ ${name}: size 3:2 → 1:1`); assert.equal((await fields(id)).size, "1:1"); assert.equal((await fields(other)).size, "3:2");
  }
});
await test("Describe: a reply in JSON lands where it fits one place, and is asked for again in lines where it does not", async () => {
  await describe({ text:fence(swap) }); await idle(); assert.equal(e.asked.length, 1); assert.match(await status(), /✓ Text: /); assert.match((await graphNow()).nodes[0], /blue fox/);
  await load(pair()); await ask({ text:fence((head + size).replaceAll(".json", ".txt")) }, { text:fence(headLines + '@@\n-n2.size = "3:2"\n+n2.size = "1:1"') }); await idle();
  assert.equal(e.asked.length, 2); assert.match(e.asked[1].messages[3].content, /written as JSON, but the file has one statement per line/); assert.equal((await fields("n1")).size, "3:2"); assert.equal(await said1(), "✓ Second: size 3:2 → 1:1");
  // It was never shown the JSON, so a line number that happens to be one of the places settles nothing.
  const at = await e.page.evaluate(g => JSON.stringify(g, null, 2).split("\n").findIndex(l => l.includes('"size"')), { nodes:pair().nodes.map(({ id, type, fields }) => ({ id, type, fields })), links:[] });
  const numbered = { text:fence(`${head}@@ -${at} +${at} @@` + size.slice(2)) }; await load(pair()); await ask(numbered, numbered); await idle(); assert.equal(e.asked.length, 2); assert.match(await status(), failed); assert.equal((await fields("n1")).size, "3:2");
});
await test("Describe: a plan cannot empty an uploaded picture, or change a field that a wire overrides", async () => {
  const picture = "data:image/gif;base64,R0lGODlhAQABAAAAACw=", g = { v:1, nodes:[card("n1", "text", { text:"a fox" }, 0), card("n2", "upload", { image:picture }, 400), card("n3", "image", { model:"offline/image", size:"3:2", prompt:"old" }, 800)], links:[{ id:"l1", from:{ node:"n1", port:"text" }, to:{ node:"n3", port:"prompt" } }] };
  for (const [row, why] of [['+n2.image = "n3.image"', /n2\.image holds media/], ["+n2.image = n3.image", /a port “n2\.image” that a upload node doesn't have/], ['+n3.prompt = "a cat"', /from the wire n1\.text → n3\.prompt, which wins/]]) {
    await load(g); await ask({ text:fence(headLines + "@@\n" + row) }, { text:fence(headLines + '@@\n+n1.text = "a cat"') }); await idle();
    assert.match(e.asked[1].messages[3].content, why); assert.equal(await said1(), "✓ Text: “a fox” → “a cat”"); assert.equal((await fields("n2")).image, picture); assert.equal((await fields("n3")).prompt, "old");
  }
});
await test("Describe (json): a plan cannot empty an uploaded picture", inJson(async () => {
  await load({ v:1, nodes:[card("n1", "upload", { image:"data:image/gif;base64,R0lGODlhAQABAAAAACw=" }, 0)], links:[] }); const bad = field("n1", "image", "x"); await ask(bad, bad); await idle(); assert.equal(e.asked.length, 2); assert.match(await status(), failed); assert.match((await fields("n1")).image, /^data:/);
}));
await test("Describe: when its own files can't load, it says so and sends nothing", async () => {
  const o = await open("/"); await o.page.waitForFunction(() => window.describeChangeBusy && typeof readWorkspaces === "function" && !wsRestorePending);
  await o.page.route("**/vendor/describe/*", r => r.abort()); await o.page.fill("#describegoal", "a change"); await o.page.click("#describego"); await o.page.waitForFunction(() => /⚠/.test(document.querySelector("#describestatus").textContent));
  assert.match(await o.page.textContent("#describestatus"), /Part of the editor couldn’t load\. Check your connection and try again\./); assert.equal(o.asked.length, 0); assert.equal(await o.page.inputValue("#describegoal"), "a change"); await o.close();
});
await test("Describe (json): an edit that fits two cards is not put on the first one", inJson(async () => {
  await load(pair()); await ask({ text:fence(head + size) }, { text:fence(head + size.replace("@@\n", '@@\n       "id": "n2",\n       "type": "image",\n       "fields": {\n')) }); await idle();
  assert.equal(e.asked.length, 2); assert.match(e.asked[1].messages[3].content, /n1, n2/); assert.equal(await said1(), "✓ Second: size 3:2 → 1:1"); assert.equal((await fields("n1")).size, "3:2");
  await load(pair()); await ask({ text:fence(head + size) }, { text:fence(head + size) }); await idle(); assert.match(await status(), failed); assert.match(await status(), /more than one card: Painted or Second\./);
}));
await test("Describe: Undo beside the result takes back the change, Redo returns it, and the line follows the canvas", async () => {
  await load(pair()); await ask(field("n1", "size", "1:1")); await idle();
  assert.equal(await said1(), "✓ Painted: size 3:2 → 1:1"); assert.deepEqual(await buttons(), ["Undo"]);
  await e.page.click("#dbundo"); assert.equal(await said1(), "Undone."); assert.deepEqual(await buttons(), ["Redo"]); assert.equal((await fields("n1")).size, "3:2");
  assert.equal(await e.page.evaluate(() => document.activeElement.id), "dbredo");
  await e.page.click("#dbredo"); assert.equal(await said1(), "✓ Painted: size 3:2 → 1:1"); assert.equal((await fields("n1")).size, "1:1");
  await e.page.evaluate(() => document.activeElement.blur()); await e.page.keyboard.press("Control+z"); assert.equal(await said1(), "Undone."); assert.equal((await fields("n1")).size, "3:2");
  await e.page.keyboard.press("Control+y"); assert.deepEqual(await buttons(), ["Undo"]);
  await e.page.evaluate(() => document.querySelector("#undo").click()); assert.equal(await said1(), "Undone.");
});
await test("Describe: a card moved since then stays where it was put, and an edit made since then is never reverted", async () => {
  await load(pair()); await ask(field("n1", "size", "1:1")); await idle();
  await e.page.evaluate(() => { pushUndo(); byId("n2").x = 700; byId("n2").el.style.left = "700px"; save(); });
  await e.page.waitForTimeout(350); assert.deepEqual(await buttons(), ["Undo"], "moving a card is not an edit");
  await e.page.click("#dbundo"); assert.equal((await fields("n1")).size, "3:2"); assert.equal(await e.page.evaluate(() => byId("n2").x), 700);
  await e.page.click("#dbredo"); assert.equal((await fields("n1")).size, "1:1"); assert.equal(await e.page.evaluate(() => byId("n2").x), 700); assert.deepEqual(await buttons(), ["Undo"]);
  await e.page.evaluate(() => { byId("n2").w = 333; byId("n2").sizes = { prompt:200 }; save(); }); await e.page.click("#dbundo");
  assert.deepEqual(await e.page.evaluate(() => { const n = byId("n2"); return [n.w, n.sizes.prompt, n.el.style.width, n.el.querySelector('[data-f="prompt"]').style.height]; }), [333, 200, "333px", "200px"]); await e.page.click("#dbredo");
  await e.page.locator('.node textarea[data-f="prompt"]').first().fill("mine");
  await e.page.waitForFunction(() => !document.querySelector("#dbundo")); assert.match(await status(), /✓ Painted: size/); assert.equal((await fields("n1")).prompt, "mine");
  await load(START); await ask(plan(g => { g.nodes.push({ id:"n9", type:"text", fields:{ text:"new" } }); })); await idle(); assert.equal(await said1(), "✓ Added Text");
  await e.page.evaluate(() => { pushUndo(); graph.nodes.find(n => n.id === "n9").el.remove(); graph.nodes = graph.nodes.filter(n => n.id !== "n9"); save(); });
  await e.page.waitForFunction(() => !document.querySelector("#describestatus").textContent); await e.page.evaluate(() => undo()); await e.page.evaluate(() => undo()); assert.equal((await graphNow()).nodes.length, 3);
});
await test("Describe: names come from the cards and are never markup", async () => {
  await load(pair("<img src=x>")); await ask(field("n1", "prompt", "<b>pan</b>")); await idle();
  assert.equal(await said1(), "✓ <img src=x>: prompt “<b>pan</b>”"); assert.equal(await e.page.locator("#describestatus img, #describestatus b").count(), 0);
  await ask(plan(g => { g.nodes.splice(1, 1); g.nodes[0].fields.prompt = "a much longer prompt than fits on one line"; })); await idle(); assert.equal(await said1(), "✓ Removed Second · <img src=x>: prompt rewritten");
});
const CLIP = { v:1, nodes:[card("n1", "image", { model:"offline/image", size:"3:2" }, 0), { ...card("n2", "ivideo", { model:"offline/clip", duration:"5" }, 400), name:"It moves" }, card("n3", "image", { model:"offline/image", size:"3:2" }, 0), card("n4", "tts", { prompt:"hello" }, 0)],
  links:[{ id:"l1", from:{ node:"n1", port:"image" }, to:{ node:"n2", port:"image" } }] };
await test("Describe: a length the model doesn't offer goes to the nearest one, and says so", async () => {
  await load(CLIP); await ask(field("n2", "duration", "60")); await idle();
  assert.equal(await said1(), "✓ It moves: duration set to 12, the longest this model offers"); assert.equal((await fields("n2")).duration, "12");
  await ask(field("n2", "duration", "60")); await idle(); assert.match(await status(), /^Nothing changed\. It moves: duration stays 12, the longest this model offers/); assert.equal(await e.page.locator("#describeversions button").count(), 2);
  await ask(field("n2", "duration", "forever")); await idle(); assert.match(await status(), /duration stays 12, this model doesn’t offer forever/);
});
await test("Describe: a value the model offers is taken however it is written", async () => {
  for (const [k, asked, got, line] of [["resolution", "4K", "4k", "resolution 720p → 4k"], ["resolution", "1080P", "1080p", "resolution 720p → 1080p"], ["duration", "10s", "10", "duration 5 → 10"]]) {
    await load(CLIP); await e.page.evaluate(() => { byId("n2").fields.resolution = "720p"; }); await ask(field("n2", k, asked)); await idle(); assert.equal((await fields("n2"))[k], got); assert.equal(await said1(), "✓ It moves: " + line);
  }
});
await test("Describe: a plan that comes to nothing on the card leaves no version and no Undo", async () => {
  await load(CLIP); await e.page.evaluate(() => { pushUndo(); byId("n4").fields.prompt = "bye"; }); const was = await e.page.evaluate(() => JSON.stringify([undoStack.length, graph.links]));
  await ask(plan(g => { delete g.nodes[1].fields.duration; })); await idle(); assert.match(await status(), /no change was needed/); assert.deepEqual(await buttons(), []); assert.equal(await e.page.locator("#describeversions button").count(), 0);
  assert.equal(await e.page.evaluate(() => JSON.stringify([undoStack.length, graph.links])), was); assert.equal((await fields("n2")).duration, "5");
  const frames = { v:1, nodes:[card("n1", "vframes", { frames:1 }, 0), card("n2", "text", { text:"a" }, 400)], links:[] };
  await load(frames); await ask(field("n2", "text", "b")); await idle(); assert.equal(await said1(), "✓ Text: “a” → “b”"); assert.equal((await fields("n1")).frames, 1);
});
await test("Describe: a wire joins ports of one type and replaces the wire that was there", async () => {
  await load(CLIP); const audio = plan(g => { g.links.push({ from:"n4.audio", to:"n2.image" }); }); await ask(audio, audio); await idle();
  assert.equal(e.asked.length, 2); assert.match(e.asked[1].messages[3].content, /carries audio/); assert.match(await status(), failed); assert.doesNotMatch(await status(), /n2/); assert.deepEqual((await graphNow()).links, ["n1>n2.image"]);
  await load(CLIP); await ask(plan(g => { g.links.push({ from:"n3.image", to:"n2.image" }); })); await idle();
  assert.deepEqual((await graphNow()).links, ["n3>n2.image"]); assert.equal(await said1(), "✓ Connected Image to It moves · Disconnected Image from It moves");
  await load(CLIP); await ask(plan(g => { g.nodes.push({ id:"n100", type:"image", fields:{ prompt:"a cat" } }); g.links.push({ from:"n100.image", to:"n2.image" }); })); await idle();
  assert.deepEqual((await graphNow()).links, ["n100>n2.image"]); assert.equal(await said1(), "✓ Added Image · Disconnected Image from It moves");
});
await test("Describe: after Enter the field keeps the focus, and Ctrl+Z there takes back the change before the words", async () => {
  await load(pair()); e.replies.push(field("n1", "size", "1:1")); await e.page.fill("#describegoal", "a change"); await e.page.press("#describegoal", "Enter"); await idle();
  assert.equal(await e.page.evaluate(() => document.activeElement.id), "describegoal"); await e.page.keyboard.press("Control+z");
  assert.equal(await said1(), "Undone."); assert.equal(await e.page.inputValue("#describegoal"), "a change"); await e.page.keyboard.press("Control+Shift+z"); assert.equal((await fields("n1")).size, "1:1");
  // A held key gives back the words that were sent, and stops there.
  await e.page.keyboard.press("End"); await e.page.keyboard.type(" more"); await e.page.keyboard.down("Control"); for (let i = 0; i < 5; i++) await e.page.keyboard.down("z"); await e.page.keyboard.up("z"); await e.page.keyboard.up("Control");
  assert.equal(await e.page.inputValue("#describegoal"), "a change"); assert.equal((await fields("n1")).size, "1:1");
});
await test("Describe: Redo beside the result leaves the other tabs alone", async () => {
  await load(pair()); const mine = await e.page.evaluate(() => readWorkspaces().active), tabs = () => e.page.evaluate(() => readWorkspaces().tabs.length);
  const other = await e.page.evaluate(async mine => { await openWorkspaceWithGraph({ v:1, nodes:[{ id:"n1", type:"text", x:0, y:0, fields:{ text:"other" } }], links:[] }, "Other", {}); const id = readWorkspaces().active; await switchWorkspace(mine); return id; }, mine);
  await ask(field("n1", "size", "1:1")); await idle(); await e.page.click("#dbundo"); await e.page.waitForTimeout(350);
  await e.page.evaluate(async id => { await closeWorkspace(id); }, other); assert.equal(await tabs(), 1); await e.page.evaluate(() => undo()); assert.equal(await tabs(), 2); assert.equal(await said1(), "Undone.");
  await e.page.click("#dbredo"); assert.equal(await tabs(), 2); assert.equal((await fields("n1")).size, "1:1");
});
await test("Describe: a plan that takes a while shows for how long", async () => {
  await describe({ text:"```diff\n", hang:true }); await e.page.waitForFunction(() => / [5-9] s /.test(document.querySelector("#describestatus").textContent), null, { timeout:9000 }); await e.page.click("#describego"); await idle();
});
await test("Describe: Stop ends a plan that never finishes", async () => {
  await describe({ text:"```diff\n" + head, hang:true }); await e.page.waitForFunction(() => /↓ [1-9]/.test(document.querySelector("#describestatus").textContent));
  await e.page.click("#describego"); await idle(); await kept(/Stopped/);
});
for (const { errors, close } of [lines, json]) { assert.deepEqual(errors, []); await close(); }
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

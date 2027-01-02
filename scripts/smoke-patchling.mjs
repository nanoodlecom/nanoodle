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
    // The sign-in test needs a blank same-origin document. Some browsers replace a bare 404 with an error page.
    if (p === "/none") { res.writeHead(200, { "Content-Type":"text/html" }); res.end("<!doctype html>"); return; }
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
      if (x.status) return new Response(x.body || "{}", { status:x.status });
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
for (const [format, wrap] of [["lines", run => run], ["json", inJson]]) await test(`Describe (${format}) fits the generated instructions once and respects further typing`, wrap(async () => {
  const prompt = "Keep the two cyclists in profile as they ride past the lighthouse. ".repeat(20);
  await describe(plan(g => { g.nodes.push(card("n4", "ivideo", { prompt }, 1200)); g.links.push({ from:"n2.image", to:"n4.image" }); }));
  await idle();
  const box = e.page.locator('.node[data-id="n4"] textarea[data-f="prompt"]');
  const measure = () => box.evaluate(el => [el.offsetWidth, el.offsetHeight, el.scrollHeight - el.clientHeight]);
  const [width, height, overflow] = await measure();
  assert.equal(await box.inputValue(), prompt);
  assert.ok(width > 340 && height > 84 && !overflow);
  await box.fill(prompt.repeat(3)); await box.blur();
  const [w, h, more] = await measure();
  assert.ok(w === width && h === height && more > 0);
}));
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
async function editAroundUnknownCard() {
  const saved = card("n9", "future-thing", { note:"only-on-this-device", files:["https://private.invalid/sample"] }, 1200);
  const wire = { id:"l9", from:{ node:"n9", port:"image" }, to:{ node:"n2", port:"runIf" } };
  await load({ ...START, nodes:[...START.nodes, saved], links:[...START.links, wire] });
  const snapshot = () => e.page.evaluate(() => {
    const g = serializeGraph();
    return [g.nodes.find(n => n.id === "n9"), g.links.find(l => l.id === "l9")];
  });
  const before = await snapshot();
  assert.deepEqual(before[0].fields, saved.fields); assert.deepEqual(before[1], wire);
  await ask(field("n3", "text", "new")); await idle(); assert.equal(e.asked.length, 1);
  assert.doesNotMatch(JSON.stringify(e.asked), /only-on-this-device|private\.invalid/);
  assert.equal((await fields("n3")).text, "new"); assert.deepEqual(await snapshot(), before);
  const dropWire = plan(g => { g.links = g.links.filter(l => l.from !== "n9.image"); });
  await ask(dropWire, field("n9", "note", "overwrite")); await idle(); assert.equal(e.asked.length, 2);
  assert.match(await status(), failed); assert.deepEqual(await snapshot(), before);
  assert.doesNotMatch(JSON.stringify(e.asked), /only-on-this-device|private\.invalid/);
}
await test("Describe: keep an unsupported card's fields private and preserve its wire", editAroundUnknownCard);
await test("Describe (json): keep an unsupported card's fields private and preserve its wire", inJson(editAroundUnknownCard));
await test("Describe: every port takes what its socket on the card takes, and every example passes", async () => {
  const bad = await e.page.evaluate(() => {
    const out = [], from = { text:["text", "text"], image:["upload", "image"], audio:["aupload", "audio"], video:["vupload", "video"], model3d:["mupload", "model"], game:["game", "game"], network:["trainnet", "network"] };
    // The shared Network socket routes each producer to its own saved Game input.
    const networks = { collision:"collisionnet", effects:"effectsnet", steering:"steeringnet", voice:"voicenet", trained:"trainnet" };
    for (const [type, model] of [...Object.keys(NODE_TYPES).map(k => [k]), ["model3d", "hyper3d/rigging"]]) {
      applyGraphData({ v:1, nodes:[{ id:"n1", type, x:0, y:0, fields:model ? { model } : {} }], links:[] });
      for (const { dataset:{ port, ptype } } of byId("n1").el.querySelectorAll('.port[data-dir="in"]')) {
        const validate = (source, output, input=port) => __validate({
          nodes:[{ id:"a", type:source, fields:{} }, { id:"n1", type, fields:{} }],
          links:[{ from:{ node:"a", port:output }, to:{ node:"n1", port:input } }]
        });
        if (type === "game" && ptype === "network") {
          for (const [role, network] of Object.entries(networks)) {
            // A trained network may come back from a saved text. The others have a card of their own.
            if (!validate(...from.text, role).length !== (role === "trained")) out.push(`game.${role} misjudged plain text`);
            for (const source of Object.values(networks)) {
              const errors = validate(source, "network", role);
              if (source === network ? errors.length : !errors.length) out.push(`game.${role} misclassified ${source}`);
            }
          }
          continue;
        }
        const errs = validate(...from[ptype]);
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
await test("Describe: a Split text output with dots in its name can be wired and removed", async () => {
  const g = { v:1, nodes:[card("n1", "text", { text:"{}" }, 0), card("n2", "split", { names:"title\nscenes.0.prompt" }, 400), card("n3", "image", { model:"offline/image" }, 800)], links:[["n1", "text", "n2", "text"], ["n2", "scenes.0.prompt", "n3", "prompt"]].map(([a, p, b, q], i) => ({ id:"l" + i, from:{ node:a, port:p }, to:{ node:b, port:q } })) };
  const reply = rows => ({ text:fence(headLines + "@@\n" + rows) }), wired = () => e.page.evaluate(() => graph.links.filter(l => l.from.node === "n2").map(l => l.from.port + ">" + byId(l.to.node).type));
  await load(g); await ask(reply("+node n100 image\n+n100.prompt <- n2.scenes.0.prompt")); await idle(); assert.equal(e.asked.length, 1); assert.match(e.asked[0].messages[1].content, /\nn3\.prompt <- n2\.scenes\.0\.prompt\n/); assert.deepEqual(await wired(), ["scenes.0.prompt>image", "scenes.0.prompt>image"]);
  await load(g); await ask(reply("-node n2 split")); await idle(); assert.equal(e.asked.length, 1); assert.deepEqual(await e.page.evaluate(() => [graph.nodes.length, graph.links.length]), [2, 0]);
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
const saved = (cur, page = p.page) => page.waitForFunction(cur => JSON.parse(localStorage.noodle_app_state).curVer === cur, cur);   // saving trails the preview a little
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
  const d = await open("/play", { seed:app }), apps = () => d.page.evaluate(() => JSON.parse(localStorage.noodle_apps || "[]"));
  const preview = d.page.frameLocator("#appframe"), byline = preview.getByText("by a fox");
  await preview.locator("#app-run").waitFor();
  const slowly = async () => { let answer; d.replies.push(new Promise(r => { answer = r; })); await d.page.fill("#goal", "x"); await d.page.click("#apply"); await d.page.waitForFunction(() => /Generating/.test(document.querySelector("#cust-status").textContent)); return () => answer({ text:fence(html('<p class="by">by a fox</p>')) }); };
  let answer = await slowly(); await d.page.click("#bar-title"); await d.page.keyboard.type("Tom & Jerry"); await d.page.keyboard.press("Enter"); answer(); await d.page.waitForFunction(() => /^✓ Applied/.test(document.querySelector("#cust-status").textContent));
  const [now] = await apps(); assert.equal(now.versions.length, 2); assert.match(now.files["index.html"], /<title>Tom &amp; Jerry<\/title>/); assert.match(now.files["index.html"], /id="app-title"[^>]*>Tom &amp; Jerry<.*\n<p class="by">/); assert.equal(await d.page.textContent("#bar-title"), "Tom & Jerry");
  // Undo replaces the preview document. During that navigation Chrome can route the menu click to the iframe underneath.
  await byline.waitFor(); await d.page.click("#undo"); await saved(0, d.page);
  await byline.waitFor({ state:"detached" }); await preview.locator("#app-run").waitFor();
  const dialogs = [];
  d.page.removeAllListeners("dialog"); d.page.on("dialog", x => { dialogs.push(x.type()); return x.accept(); });
  answer = await slowly(); await d.page.click("#myapps"); await d.page.click(".am-del"); await d.page.locator("#empty").waitFor();
  assert.deepEqual(dialogs, ["confirm"]); answer();
  await d.page.waitForFunction(() => document.querySelector("#apply").textContent.includes("Apply")); await d.page.waitForTimeout(300); assert.deepEqual(await apps(), []); assert.equal(await d.page.isVisible("#empty"), true); assert.deepEqual(d.errors, []); await d.close();
});
await browser.close(); server.close();
if (failures) { console.error(`${failures} failed`); process.exit(1); }

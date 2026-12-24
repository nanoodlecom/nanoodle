#!/usr/bin/env node
// What a person entered in an app, the run they started and the edit they typed all survive a described edit.
// Offline: every model reply is written here. No key, no network, no spending.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(process.env.NANOODLE_SMOKE_ROOT || resolve(dirname(fileURLToPath(import.meta.url)), ".."));
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".css":"text/css" };
const server = createServer((req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname), file = resolve(ROOT, "." + ({ "/play":"/play.html" }[p] || p));
    if (!file.startsWith(ROOT + sep)) throw Error("path");
    let body = readFileSync(file);
    if (file.endsWith("play.html")) body = body.toString().replace(/\nboot\(\);\n<\/script>/, "\nboot();\nwindow.__peek = code => eval(code);\n</script>");   // the builder is a module: read its state from inside
    res.writeHead(200, { "Content-Type":mime[extname(file)] || "application/octet-stream" }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const origin = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ executablePath:process.env.NANOODLE_CHROMIUM || undefined, args:process.getuid?.() === 0 ? ["--no-sandbox"] : [] });
const temp = mkdtempSync(join(tmpdir(), "nanoodle-inputs-"));

const node = (id, type, fields = {}, name) => ({ id, type, x:0, y:0, fields, ...(name ? { name } : {}) });
const link = (from, port, to, into) => ({ id:from + to + into, from:{ node:from, port }, to:{ node:to, port:into } });
const story = { v:1, nodes:[node("n1", "text", { text:"a red fox" }), node("n2", "upload"), node("n3", "vision", { model:"offline/see", q:"What is it?" }), node("n4", "llm", { model:"offline/chat" })],
  links:[link("n1", "text", "n4", "prompt"), link("n2", "image", "n3", "image"), link("n3", "text", "n4", "system")] };
const plain = { v:1, nodes:[node("n1", "text", { text:"a red fox" }), node("n4", "llm", { model:"offline/chat" })], links:[link("n1", "text", "n4", "prompt")] };
const media = { v:1, nodes:[node("a", "aupload"), node("v", "vupload"), node("s", "soundtrack"), node("p", "inpaint", { model:"offline/paint" })], links:[link("v", "video", "s", "video"), link("a", "audio", "s", "audio")] };
const saved = (id, graph, more) => ({ id, title:id, imported:false, ranOnce:true, armed:false, graph, updated:1, ...more });
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mP8z8BQz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC", "base64");
const wav = Buffer.concat([Buffer.from("RIFF"), Buffer.from([36, 8, 0, 0]), Buffer.from("WAVEfmt "), Buffer.from([16, 0, 0, 0, 1, 0, 1, 0, 0x40, 0x1f, 0, 0, 0x40, 0x1f, 0, 0, 1, 0, 8, 0]), Buffer.from("data"), Buffer.from([0, 8, 0, 0]), Buffer.alloc(2048, 128)]);

async function open(apps, path = "/play") {
  const context = await browser.newContext({ viewport:{ width:1440, height:900 }, serviceWorkers:"block" });
  const edits = [], runs = [], errors = [];
  await context.route(url => url.origin !== origin && url.protocol !== "blob:", r => r.request().method() === "GET" && /-models$|\/models$/.test(new URL(r.request().url()).pathname) ? r.fulfill({ json:{ data:[] } }) : r.abort());
  // An edit asks for a diff; everything else sent to the chat endpoint is the app running.
  await context.exposeBinding("__reply", (_s, body) => { if (body.includes("WHAT THIS APP DOES")) return edits.shift(); const run = { body }; run.reply = new Promise(r => { run.answer = r; }); runs.push(run); return run.reply; });
  await context.addInitScript(({ apps }) => {
    if (window.top !== window) return;
    if (!sessionStorage.seeded) {
      sessionStorage.seeded = 1; localStorage.ngpt_key = "offline-key"; localStorage.noodle_welcome_seen = localStorage.noodle_make_cta_shown = "1";
      if (apps.length) { localStorage.noodle_apps = JSON.stringify(apps); localStorage.noodle_app_state = JSON.stringify({ id:apps[0].id, v:1 }); }
    }
    const real = window.fetch;
    window.fetch = async (url, opt = {}) => {
      if (String(url).endsWith("/check-balance")) return new Response("{}", { status:500 });
      if (!String(url).includes("/chat/completions")) return real(url, opt);
      const x = await Promise.race([window.__reply(opt.body), new Promise((_r, no) => opt.signal?.addEventListener("abort", () => no(opt.signal.reason)))]);
      if (x.status) return new Response("{}", { status:x.status });
      if (!JSON.parse(opt.body).stream) return new Response(JSON.stringify({ choices:[{ message:{ content:x.text } }] }), { headers:{ "Content-Type":"application/json" } });   // the app's own calls
      const data = o => "data: " + JSON.stringify(o) + "\n\n";
      return new Response(data({ choices:[{ delta:{ content:x.text } }] }) + data({ choices:[{ delta:{}, finish_reason:"stop" }] }) + "data: [DONE]\n\n", { headers:{ "Content-Type":"text/event-stream" } });
    };
  }, { apps });
  const page = await context.newPage();
  page.on("pageerror", e => { if (!/sandboxed/.test(e.message)) errors.push(e.message); });
  page.on("dialog", d => d.dismiss());
  await page.goto(origin + path);
  const app = page.frameLocator("#appframe"); await app.locator("#app-run").waitFor();
  const o = { page, app, edits, runs, errors, close:() => context.close(),
    peek:code => page.evaluate(code => window.__peek(code), code), until:code => page.waitForFunction(code => { try { return window.__peek?.(code); } catch { return false; } }, code),
    field:id => app.locator(`#${id}`),
    files:() => o.peek('({ "index.html":APP_STATE.files["index.html"], "app.css":APP_STATE.files["app.css"] })'),
    status:() => page.textContent("#cust-status"), toast:() => page.evaluate(() => { const t = document.querySelector("#toast"); return t.style.opacity === "1" ? t.textContent : ""; }),
    hush:() => page.evaluate(() => { document.querySelector("#toast").style.opacity = "0"; }),
    mount:() => o.peek("previewMount"),
    async shown(change) { const was = await o.mount(); await change(); await o.until(`previewMount > ${was} && keptMount === previewMount`); },   // the new version has its inputs back
    async ask(goal, change) {   // change edits { "index.html", "app.css" }
      const f = await o.files(), next = { ...f }; change(next);
      edits.push({ text:"```diff\n" + Object.keys(f).filter(k => f[k] !== next[k]).map(k => rewrite(k, f[k], next[k])).join("\n") + "\n```\n" });
      await page.fill("#goal", goal); await page.click("#apply");
    } };
  return o;
}
// The whole file as one hunk: which lines a real model would pick is not what this checks.
const rewrite = (name, a, b) => { const x = a.replace(/\n$/, "").split("\n"), y = b.replace(/\n$/, "").split("\n"); return `--- a/${name}\n+++ b/${name}\n@@ -1,${x.length} +1,${y.length} @@\n${x.map(l => "-" + l).join("\n")}\n${y.map(l => "+" + l).join("\n")}`; };
const restyle = f => { f["app.css"] = f["app.css"].replace("--accent:#7c8cff", "--accent:#ff8a1f"); };
const INPUTS = '<section id="app-inputs" class="inputs"></section>';
const eventually = async (read, want) => { let got; for (let n = 0; n < 60; n++) { got = await read(); try { assert.deepEqual(got, want); return; } catch {} await new Promise(r => setTimeout(r, 50)); } assert.deepEqual(got, want); };
let failures = 0;
async function test(name, run) { try { await run(); console.log("✓ " + name); } catch (e) { failures++; console.error("✗ " + name + "\n  " + e.message); } }

const LONG = "\nThe fox crosses the river at dawn.\n".repeat(200) + '<b>"&amp; \'quoted\'</b>';
const s = await open([saved("app_story", story)]);
const form = () => s.app.locator("body").evaluate(() => {
  const label = {}; for (const el of document.querySelectorAll("#app-inputs [data-ns]")) label[el.closest(".field").querySelector("label").textContent.trim() + "|" + (el.closest(".setgroup")?.querySelector(".setgroup-h").textContent.trim() || "")] = el.type === "checkbox" ? el.checked : el.type === "file" ? el.files[0]?.name || "" : el.value;
  return { label, open:document.querySelector("details.opt").open, picture:!!document.querySelector(".file-prev img") };
});
let typed;
await test("an edit that moves the form and fills it on load gives back the text, settings, model, file and open section", async () => {
  await s.field("in_0").fill(LONG); await s.field("in_1").setInputFiles({ name:"cat.png", mimeType:"image/png", buffer:png });
  await s.app.locator("details.opt > summary").click();
  await s.app.locator("#app-inputs .modelsel").last().fill("offline/other");
  await s.app.locator("#app-inputs input[type=number]").first().fill("1.4");
  await s.app.locator("#app-inputs select").first().selectOption("JSON");
  await s.app.locator("#app-inputs input[type=checkbox]").first().check();
  await s.app.locator(".file-prev img").waitFor();
  typed = await form(); assert.equal(typed.open, true); assert.ok(Object.values(typed.label).includes("cat.png")); assert.ok(Object.values(typed.label).includes(LONG));
  const exported = await s.peek("bundle(APP_STATE.files) + JSON.stringify(curEntry())");
  assert.ok(!exported.includes("crosses the river") && !exported.includes("offline/other"), "an export or a save holds what was typed");
  await s.shown(() => s.ask("move the form down", f => { restyle(f); f["index.html"] = f["index.html"].replace(INPUTS, "").replace('<section id="app-output"', '<input id="mine" value="author"><div><div>' + INPUTS + '</div></div>\n<section id="app-output"')
    .replace("<script>NoodleApp.mount();</script>", '<script>NoodleApp.mount();</script>\n<script>addEventListener("load",()=>{ const t = document.querySelector("#app-inputs textarea"); window.filled = t.value = "an example"; t.dispatchEvent(new Event("input", { bubbles:true })); });</script>'); }));
  await eventually(form, typed); assert.match(await s.status(), /Applied/);
  assert.equal(await s.app.locator("body").evaluate(() => filled), "an example"); assert.equal(await s.app.locator("#mine").inputValue(), "author"); assert.equal(await s.toast(), "");
  assert.equal(await s.peek("appDirty"), true, "Share no longer says that it uses the saved form");
});
await test("Undo, a version chip and a new name keep them too, and say nothing about a reset", async () => {
  await s.shown(() => s.page.click("#undo")); await eventually(form, typed);
  await s.shown(() => s.page.click('#versions [data-ver="1"]')); await eventually(form, typed);
  await s.shown(async () => { await s.page.click("#bar-title"); await s.page.keyboard.type("Fox story"); await s.page.keyboard.press("Enter"); }); await eventually(form, typed);
  assert.equal(await s.toast(), "");
});
await test("the app runs with what was given back", async () => {
  await s.app.locator("#app-run").click(); await eventually(async () => s.runs.length, 1);
  assert.match(s.runs[0].body, /data:image\/(png|jpeg);base64/); s.runs[0].answer({ text:"a cat" });
  await eventually(async () => s.runs.length, 2); const b = JSON.parse(s.runs[1].body);
  assert.equal(b.model, "offline/other"); assert.equal(b.temperature, 1.4); assert.ok(JSON.stringify(b).includes(JSON.stringify(LONG.trim()).slice(1, -1)));
  s.runs[1].answer({ text:'{"story":"kept"}' }); await eventually(() => s.peek("appRunning"), false);
});
await test("a changed mind stays changed: a cleared text and a closed section", async () => {
  await s.field("in_0").fill(""); await s.app.locator("details.opt > summary").click();
  await s.shown(() => s.page.click("#undo")); const want = structuredClone(typed); want.open = false; for (const k in want.label) if (want.label[k] === LONG) want.label[k] = ""; await eventually(form, want);
});
await test("a picture that can't be read any more is asked for once", async () => {
  const file = join(temp, "gone.png"); writeFileSync(file, png); await s.field("in_1").setInputFiles(file); await s.app.locator(".file-prev img").waitFor();
  writeFileSync(file, Buffer.concat([png, png])); await s.shown(() => s.page.click('#versions [data-ver="1"]'));
  await eventually(s.toast, "Choose your picture again. This version couldn't keep it."); assert.equal((await form()).picture, false);
  await s.hush(); await s.shown(() => s.page.click("#undo")); await s.page.waitForTimeout(200); assert.equal(await s.toast(), "");
});
assert.deepEqual(s.errors, []); await s.close();

await test("sound, video and a painted mask come back", async () => {
  const m = await open([saved("app_media", media)]);
  await m.app.locator("input[accept='audio/*']").setInputFiles({ name:"hum.wav", mimeType:"audio/wav", buffer:wav });
  await m.app.locator("input[accept='video/*']").setInputFiles(join(ROOT, "scripts/fixtures/clipA.mp4"));
  await m.app.locator("[data-ip-src]").setInputFiles({ name:"room.png", mimeType:"image/png", buffer:png });
  const canvas = m.app.locator(".maskwrap2 canvas"); await canvas.waitFor(); await m.app.locator(".brushrow").waitFor();
  await canvas.scrollIntoViewIfNeeded(); const box = await canvas.boundingBox(); await m.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await m.page.mouse.down(); await m.page.mouse.up();
  const state = () => m.app.locator("body").evaluate(() => { const c = document.querySelector(".maskwrap2 canvas"); return { files:[...document.querySelectorAll("input[type=file]")].map(i => i.files[0]?.name || ""), shown:document.querySelectorAll(".file-prev audio, .file-prev video, .maskwrap2 img").length, painted:!!c && c.width > 0 && c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some(x => x) }; });
  const want = { files:["hum.wav", "clipA.mp4", "room.png"], shown:3, painted:true }; await eventually(state, want);
  await m.shown(() => m.ask("orange", restyle)); await eventually(state, want);
  await m.shown(() => m.page.click("#undo")); await eventually(state, want); assert.equal(await m.toast(), ""); assert.deepEqual(m.errors, []); await m.close();
});

/* ---- a run in progress ---- */
const r = await open([saved("app_run", plain)]);
const css = () => r.peek('/--accent:#ff8a1f/.test(APP_STATE.files["app.css"])');
const start = async () => { const n = r.runs.length; await r.app.locator("#app-run").click(); await eventually(async () => r.runs.length, n + 1); return r.runs[n]; };
const HELD = "Your edit is ready. It will show when this run finishes. Show now";
await test("an edit that is ready waits for the run, then shows with the paid result still there", async () => {
  const run = await start(), was = await r.mount(); await r.ask("orange", restyle); await eventually(r.status, HELD);
  assert.equal(await r.mount(), was); assert.equal(await css(), false); assert.equal(await r.page.isDisabled("#apply"), true); assert.equal(await r.page.getAttribute("#cust-status button", "title"), "Showing it now stops the run");
  await r.page.waitForTimeout(1200); run.answer({ text:"the paid story" }); await r.until(`previewMount > ${was}`); await r.app.getByText("the paid story").first().waitFor();
  assert.equal(await css(), true); assert.match(await r.status(), /Applied in 0\.\ds/, "the wait for the run is not the edit's time"); assert.equal(await r.page.inputValue("#goal"), "");
});
await test("Undo, a version chip and a new name ask to stop the run first", async () => {
  const run = await start(), was = await r.mount(), title = await r.page.textContent("#bar-title");
  for (const act of [() => r.page.click("#undo"), () => r.page.click('#versions [data-ver="0"]'), async () => { await r.page.click("#bar-title"); await r.page.keyboard.type("Other"); await r.page.keyboard.press("Enter"); }]) {
    await r.hush(); await act(); await eventually(r.toast, "can’t change the app while it’s running — Stop first"); assert.equal(await r.mount(), was);
  }
  assert.equal(await r.page.textContent("#bar-title"), title);
  run.answer({ text:"second story" }); await eventually(() => r.peek("appRunning"), false); await r.hush(); await r.shown(() => r.page.click("#undo")); assert.equal(await css(), false);
});
await test("Stop, Show now and a failed run each show the edit", async () => {
  await start(); await r.ask("orange", restyle); await eventually(r.status, HELD); await r.shown(() => r.app.locator("#app-run").click()); assert.equal(await css(), true); assert.equal(await r.toast(), "");
  await r.shown(() => r.page.click('#versions [data-ver="0"]')); await start(); await r.ask("orange", restyle); await eventually(r.status, HELD); await r.shown(() => r.page.click("#cust-status button")); assert.equal(await css(), true); assert.equal(await r.peek("appRunning"), false);
  await r.shown(() => r.page.click('#versions [data-ver="0"]')); const run = await start(); await r.ask("orange", restyle); await eventually(r.status, HELD); await r.shown(async () => run.answer({ status:400 })); assert.equal(await css(), true); assert.match(await r.toast(), /ended with an error/);
});
await test("a result whose file is still being saved is on screen after the edit", async () => {
  await r.page.route("https://cdn.example/slow.mp4", () => {});
  await r.peek('void persistNodeOut(CUR_ID, { node:"n4", ntype:"llm", ports:{ text:{ p:"v", v:"still saving" }, extra:{ p:"u", v:"https://cdn.example/slow.mp4" } } })');
  await r.shown(() => r.peek("renderApp()")); await r.app.getByText("still saving").first().waitFor({ timeout:5000 });
});
assert.deepEqual(r.errors, []); await r.close();

await test("deleting the app while an edit waits does not bring it back", async () => {
  const d = await open([saved("app_gone", plain), saved("app_stays", plain)]);
  await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 1); await d.ask("orange", restyle); await eventually(d.status, HELD);
  await d.peek('deleteApp("app_gone")'); await eventually(() => d.peek("busy"), false);
  assert.deepEqual(await d.peek("loadApps().map(a => a.id)"), ["app_stays"]); assert.deepEqual(d.errors, []); await d.close();
});

/* ---- the typed request, and other apps ---- */
const g = await open([saved("app_one", plain), saved("app_two", plain)]);
const goal = () => g.page.inputValue("#goal"), switchTo = id => g.shown(() => g.peek(`openApp("${id}")`));
await test("a half-typed request survives a reload and stays with its app", async () => {
  await g.page.fill("#goal", "a half typed idea"); await g.page.reload(); await eventually(goal, "a half typed idea"); assert.equal(await g.status(), "");
  await switchTo("app_two"); assert.equal(await goal(), ""); await g.page.fill("#goal", "for the second"); await switchTo("app_one"); assert.equal(await goal(), "a half typed idea"); await switchTo("app_two"); assert.equal(await goal(), "for the second"); await switchTo("app_one");
  assert.ok(!(await g.peek("localStorage.noodle_apps + JSON.stringify(curEntry())")).includes("half typed"));
});
await test("a reload during an edit says so and puts the request back, once", async () => {
  g.edits.push(new Promise(() => {})); await g.page.fill("#goal", "make it orange"); await g.page.click("#apply"); await g.until("busy"); await g.page.fill("#goal", "then make it wide");
  await g.page.waitForTimeout(400); await g.page.reload(); await eventually(goal, "make it orange\nthen make it wide");
  assert.equal(await g.status(), "The last edit was interrupted by a reload. It may still have been charged. Your request is back in the box.");
  await g.page.reload(); await eventually(goal, "make it orange\nthen make it wide"); assert.equal(await g.status(), "");
});
await test("an applied request does not come back", async () => {
  await g.app.locator("#app-run").waitFor(); await g.shown(() => g.ask("orange", restyle)); await eventually(goal, ""); await g.page.reload(); await g.app.locator("#app-run").waitFor(); assert.equal(await goal(), ""); assert.equal(await g.status(), "");
});
await test("another app never gets this one's inputs, not even with the same workflow", async () => {
  await eventually(() => g.peek("keptMount === previewMount"), true);
  await g.field("in_0").fill("only for the first"); await eventually(() => g.peek("KEPT?.vals.size"), 1);
  await switchTo("app_two"); await g.page.waitForTimeout(200); assert.equal(await g.field("in_0").inputValue(), "a red fox"); assert.equal(await g.peek("KEPT"), null);
});
assert.deepEqual(g.errors, []); await g.close();

await test("a shared app keeps its own inputs, and its code can put nothing else in the builder", async () => {
  const hostile = '<!doctype html><html><head><title>Shared</title></head><body><h1 id="app-title">Shared</h1><section id="app-inputs"></section><button id="app-run">Run</button><section id="app-output"></section><script>window.got=[];addEventListener("message",e=>got.push(JSON.stringify(e.data||null)));</script></body></html>';
  const spec = Buffer.from(JSON.stringify({ v:1, graph:plain, files:{ "index.html":hostile, "app.css":"" } })).toString("base64url");
  const h = await open([], "/play#a=u" + spec); await eventually(() => h.peek("curImported && keptMount === previewMount"), true);
  await h.field("in_0").fill("mine"); await eventually(() => h.peek("KEPT?.vals.size"), 1);
  const send = m => h.app.locator("body").evaluate((_b, m) => parent.postMessage(m, "*"), m), held = () => h.peek("[...KEPT.vals.values()]");
  const before = await held(), mount = await h.mount(), set = (value, nodeId = "x", field = "f") => [{ nodeId, field, value }];
  for (const m of [{ mount:mount - 1, set:set("old mount") }, { set:set("no mount") }, { mount, set:"text" }, { mount, set:[null, 7, { nodeId:{}, field:"f", value:"x" }, { nodeId:"n".repeat(300), field:"f", value:"x" }] }, { mount, set:set({ an:"object" }) }, { mount, set:set("x".repeat(17e6)) }, { mount, lost:{ nodeId:"none", field:"f" } }]) await send({ type:"__inputs__", ...m });
  await h.page.waitForTimeout(300); assert.deepEqual(await held(), before); assert.doesNotMatch(await h.toast(), /Choose/);
  await h.app.locator("body").evaluate((_b, mount) => { for (let n = 0; n < 9; n++) parent.postMessage({ type:"__inputs__", mount, set:Array.from({ length:400 }, (_x, i) => ({ nodeId:"x" + n + "-" + i, field:"f", value:"v" })) }, "*"); }, mount);
  await h.page.waitForTimeout(200); assert.ok((await held()).length <= 1000);
  await h.shown(() => h.peek("renderApp()")); await eventually(() => h.field("in_0").inputValue(), "mine");
  assert.ok(!(await h.app.locator("body").evaluate(() => got.join())).includes("offline-key")); assert.deepEqual(h.errors, []); await h.close();
});
rmSync(temp, { recursive:true, force:true });
await browser.close(); server.close();
if (failures) { console.error(`${failures} failed`); process.exit(1); }

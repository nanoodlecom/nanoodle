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

async function open(apps, path = "/play", before) {
  const context = await browser.newContext({ viewport:{ width:1440, height:900 }, serviceWorkers:"block" });
  const edits = [], runs = [], errors = [];
  await context.route(url => url.origin !== origin && url.protocol !== "blob:", r => r.request().method() === "GET" && /-models$|\/models$/.test(new URL(r.request().url()).pathname) ? r.fulfill({ json:{ data:[] } }) : r.abort());
  // The builder streams its replies; everything else sent to the chat endpoint is the app running.
  await context.exposeBinding("__reply", (_s, body) => { if (JSON.parse(body).stream) return edits.shift(); const run = { body }; run.reply = new Promise(r => { run.answer = r; }); runs.push(run); return run.reply; });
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
  await before?.(page);
  await page.goto(origin + path);
  const app = page.frameLocator("#appframe"); await app.locator("#app-run").waitFor();
  const o = { page, app, edits, runs, errors, close:() => context.close(),
    peek:code => page.evaluate(code => window.__peek(code), code), until:code => page.waitForFunction(code => { try { return window.__peek?.(code); } catch { return false; } }, code),
    field:id => app.locator(`#${id}`),
    files:() => o.peek('({ "index.html":APP_STATE.files["index.html"], "app.css":APP_STATE.files["app.css"] })'),
    status:() => page.textContent("#cust-status"), held:async () => (await o.status()).slice(0, HELD.length), says:words => page.waitForFunction(w => new RegExp(w).test(document.querySelector("#cust-status").textContent), words.source),
    toast:() => page.evaluate(() => { const t = document.querySelector("#toast"); return t.style.opacity === "1" ? t.textContent : ""; }),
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
  const reply = s.app.locator("#app-inputs select").first(); await reply.focus(); await s.page.keyboard.type("JSON"); assert.equal(await reply.inputValue(), "JSON");   // selectOption is a script's choice, not a person's
  await s.app.locator("#app-inputs input[type=checkbox]").first().check();
  await s.app.locator(".file-prev img").waitFor();
  typed = await form(); assert.equal(typed.open, true); assert.ok(Object.values(typed.label).includes("cat.png")); assert.ok(Object.values(typed.label).includes(LONG));
  const exported = await s.peek("bundle(APP_STATE.files) + JSON.stringify(curEntry())");
  assert.ok(!exported.includes("crosses the river") && !exported.includes("offline/other"), "an export or a save holds what was typed");
  await s.shown(() => s.ask("move the form down", f => { restyle(f); f["index.html"] = f["index.html"].replace(INPUTS, "").replace('<section id="app-output"', '<input id="mine" value="author"><div><div>' + INPUTS + '</div></div>\n<section id="app-output"')
    .replace("<script>NoodleApp.mount();</script>", '<script>NoodleApp.mount();</script>\n<script>addEventListener("load",()=>{ const t = document.querySelector("#app-inputs textarea"); window.filled = t.value = "an example"; t.dispatchEvent(new Event("input", { bubbles:true })); });</script>'); }));
  await eventually(form, typed); await s.says(/^✓ Applied/);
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

await test("a mask goes with its picture: not onto the next one, and not onto one chosen while the page loads", async () => {
  const m = await open([saved("app_mask", { v:1, nodes:[node("p", "inpaint", { model:"offline/paint" })], links:[] })]), file = join(temp, "mask.png"); writeFileSync(file, png);
  const canvas = m.app.locator(".maskwrap2 canvas"), other = name => ({ name, mimeType:"image/png", buffer:png });
  const painted = () => m.app.locator("body").evaluate(() => { const c = document.querySelector(".maskwrap2 canvas"); return c ? c.getContext("2d").getImageData(0, 0, c.width, c.height).data.some(x => x) : null; });
  const paint = async () => { await m.app.locator(".brushrow").waitFor(); await canvas.scrollIntoViewIfNeeded(); const b = await canvas.boundingBox(); await m.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await m.page.mouse.down(); await m.page.mouse.up(); await eventually(painted, true); await eventually(() => m.peek('[...KEPT.vals.values()].some(r => r.field === "mask" && r.value)'), true); };
  await m.app.locator("[data-ip-src]").setInputFiles(file); await paint();
  writeFileSync(file, Buffer.concat([png, png])); await m.shown(() => m.peek("renderApp()")); await eventually(m.toast, "Choose your picture again. This version couldn't keep it.");
  await m.app.locator("[data-ip-src]").setInputFiles(other("next.png")); await eventually(painted, false);
  await paint(); await m.shown(() => m.peek("renderApp()")); await eventually(painted, true); await m.shown(() => m.peek("renderApp()")); await eventually(painted, true);
  let release; const slow = new Promise(r => { release = r; }); await m.page.context().route("https://nano-gpt.com/slow.png", async r => { await slow; await r.abort(); });
  await m.ask("a slow picture", f => { f["index.html"] = f["index.html"].replace("</body>", '<img id="slow" src="https://nano-gpt.com/slow.png"></body>'); }); await m.app.locator("#slow").waitFor({ state:"attached" });
  await m.app.locator("[data-ip-src]").setInputFiles(other("early.png")); await canvas.waitFor(); release(); await m.until("keptMount === previewMount"); await m.page.waitForTimeout(200); assert.equal(await painted(), false);
  await m.shown(() => m.peek("renderApp()")); await canvas.waitFor(); await m.page.waitForTimeout(200); assert.equal(await painted(), false); await m.close();
});
await test("a picture that can't be read leaves the one before and its mask in place", async () => {
  const m = await open([saved("app_bad", { v:1, nodes:[node("p", "inpaint", { model:"offline/paint" })], links:[] })]), canvas = m.app.locator(".maskwrap2 canvas"), source = m.app.locator("[data-ip-src]"), status = m.app.locator("#app-status");
  await source.setInputFiles({ name:"room.png", mimeType:"image/png", buffer:png }); await m.app.locator(".brushrow").waitFor(); await canvas.scrollIntoViewIfNeeded(); const b = await canvas.boundingBox();
  await m.page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await m.page.mouse.down(); await m.page.mouse.up(); await source.setInputFiles({ name:"bad.heic", mimeType:"image/heic", buffer:Buffer.from("no picture") }); await eventually(async () => m.errors.length, 1);
  await m.app.locator("#app-run").click(); await m.app.locator(".err-toggle").click(); assert.match(await status.innerText(), /no prompt/); assert.doesNotMatch(await status.innerText(), /no mask/); await m.close();
});
await test("only what the person entered is kept, not what the app's script fills in later", async () => {
  const m = await open([saved("app_fill", plain)]), fill = (text, when) => `<script>(()=>{ const go = ()=>{ const t = document.querySelector("#app-inputs textarea"); t.value = "${text}"; t.dispatchEvent(new Event("input", { bubbles:true })); }; window.filled = 0; ${when}(()=>{ go(); filled = 1; }, 100); })();</script>`, text = () => m.field("in_0").inputValue();
  const swap = (a, b) => f => { f["index.html"] = f["index.html"].replace(a, b); }, A = fill("example A", "setTimeout"), B = fill("example B", "setTimeout");
  await m.shown(() => m.ask("start with example A", swap("</body>", A + "</body>"))); await eventually(text, "example A");
  await m.shown(() => m.ask("use example B", swap(A, B))); await eventually(text, "example B");
  const chip = '<button id="chip" type="button">Try it</button><script>chip.onclick = ()=>{ const t = document.querySelector("#app-inputs textarea"); t.value = "from the chip"; t.dispatchEvent(new Event("input", { bubbles:true })); };</script>';
  await m.shown(() => m.ask("a chip instead", swap(B, chip))); await eventually(text, "a red fox");
  await m.app.locator("#chip").click(); await m.shown(() => m.ask("orange", restyle)); await eventually(text, "from the chip");
  await m.field("in_0").focus(); await m.page.keyboard.press("Control+A"); await m.page.keyboard.press("Control+X"); await m.page.keyboard.type("pasted "); await m.page.keyboard.press("Control+V");
  await m.shown(() => m.page.click("#undo")); await eventually(text, "pasted from the chip"); await m.close();
});
await test("text typed before the page has loaded is kept", async () => {
  const m = await open([saved("app_slow", plain)]); let release; const slow = new Promise(r => { release = r; }); await m.page.context().route("https://nano-gpt.com/slow.png", async r => { await slow; await r.abort(); });
  await m.field("in_0").fill("from before"); await m.ask("a slow picture", f => { f["index.html"] = f["index.html"].replace("</body>", '<img id="slow" src="https://nano-gpt.com/slow.png"></body>'); }); await m.app.locator("#slow").waitFor({ state:"attached" });
  await m.field("in_0").fill("typed early"); release(); await m.until("keptMount === previewMount"); assert.equal(await m.field("in_0").inputValue(), "typed early");
  await m.shown(() => m.page.click("#undo")); await eventually(() => m.field("in_0").inputValue(), "typed early"); await m.close();
});
await test("an exported app takes no inputs from the page around it", async () => {
  const m = await open([saved("app_out", plain)]), html = await m.peek("bundle(APP_STATE.files)"), page = await m.page.context().newPage();
  // Give the embedding page a real origin. Chrome can reject navigation to an empty 404.
  const host = origin + "/export-host";
  await page.route(host, route => route.fulfill({ contentType:"text/html", body:"<!doctype html><iframe id=f></iframe>" }));
  await page.goto(host);
  await page.evaluate(h => { document.querySelector("#f").srcdoc = h; }, html); const box = page.frameLocator("#f").locator("#in_0"); await box.waitFor();
  await page.evaluate(() => document.querySelector("#f").contentWindow.postMessage({ type:"__inputs__", set:[{ nodeId:"n1", field:"text", value:"not yours" }] }, "*")); await page.waitForTimeout(300); assert.equal(await box.inputValue(), "a red fox"); await m.close();
});

/* ---- a run in progress ---- */
const r = await open([saved("app_run", plain)]);
const css = () => r.peek('/--accent:#ff8a1f/.test(APP_STATE.files["app.css"])');
const start = async () => { const n = r.runs.length; await r.app.locator("#app-run").click(); await eventually(async () => r.runs.length, n + 1); return r.runs[n]; };
const WARNED = "The app is running. Stop it first, or do that again to change the app and lose the run.";
const HELD = "Your edit is ready. It will show when this run finishes. Show now and stop the run";
await test("an edit that is ready waits for the run, then shows with the paid result still there", async () => {
  const run = await start(), was = await r.mount(); await r.ask("orange", restyle); await eventually(r.held, HELD);
  assert.equal(await r.mount(), was); assert.equal(await r.app.locator("body").evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--accent")), "#7c8cff");
  assert.equal(await r.page.isDisabled("#apply"), true); assert.equal(await r.page.isDisabled("#undo"), true); assert.equal(await r.page.inputValue("#goal"), "");
  await r.page.waitForTimeout(1200); run.answer({ text:"the paid story" }); await r.until(`previewMount > ${was}`); await r.app.getByText("the paid story").first().waitFor();
  assert.equal(await css(), true); await r.says(/^✓ Applied: 1 edit in the styling Undo .* · 0\.\d s$/); /* the wait for the run is not the edit's time */; assert.equal(await r.page.inputValue("#goal"), "");
});
await test("Undo, a version chip and a new name ask to stop the run first", async () => {
  const run = await start(), was = await r.mount(), title = await r.page.textContent("#bar-title");
  for (const act of [() => r.page.click("#undo"), () => r.page.click('#versions [data-ver="0"]'), async () => { await r.page.click("#bar-title"); await r.page.keyboard.type("Other"); await r.page.keyboard.press("Enter"); }]) {
    await r.peek("runWarnedAt = -Infinity"); await r.hush(); await act(); await eventually(r.toast, WARNED); assert.equal(await r.mount(), was);
  }
  assert.equal(await r.page.textContent("#bar-title"), title); await r.page.click("#bar-title"); assert.equal(await r.page.textContent("#bar-title"), "Other", "the second try starts from the name typed first"); await r.page.keyboard.press("Escape"); assert.equal(await r.page.textContent("#bar-title"), title);
  run.answer({ text:"second story" }); await eventually(() => r.peek("appRunning"), false); await r.hush(); await r.shown(() => r.page.click("#undo")); assert.equal(await css(), false);
});
await test("Stop, Show now and a failed run each show the edit", async () => {
  await start(); await r.ask("orange", restyle); await eventually(r.held, HELD); await r.shown(() => r.app.locator("#app-run").click()); assert.equal(await css(), true); assert.equal(await r.toast(), "");
  await r.shown(() => r.page.click('#versions [data-ver="0"]')); await start(); await r.ask("orange", restyle); await eventually(r.held, HELD); await r.shown(() => r.page.click("#cust-status button")); assert.equal(await css(), true); assert.equal(await r.peek("appRunning"), false);
  await r.shown(() => r.page.click('#versions [data-ver="0"]')); const run = await start(); await r.ask("orange", restyle); await eventually(r.held, HELD); await r.shown(async () => run.answer({ status:400 })); assert.equal(await css(), true); assert.match(await r.toast(), /ended with an error/);
});
await test("a result whose file is still being saved is on screen after the edit", async () => {
  await r.page.route("https://cdn.example/slow.mp4", () => {});
  await r.peek('void persistNodeOut(CUR_ID, { node:"n4", ntype:"llm", ports:{ text:{ p:"v", v:"still saving" }, extra:{ p:"u", v:"https://cdn.example/slow.mp4" } } })');
  await r.shown(() => r.peek("renderApp()")); await r.app.getByText("still saving").first().waitFor({ timeout:5000 });
});
assert.deepEqual(r.errors, []); await r.close();
await test("a paid result is still there after an edit when the browser can't store it", async () => {
  for (const broken of ['IDBObjectStore.prototype.put = () => { throw new DOMException("full", "QuotaExceededError"); }', '_odbp = Promise.reject(new Error("blocked")), _odbp.catch(() => {})']) {
    const d = await open([saved("app_quota", plain)]); await d.peek("(" + broken + ", 1)"); await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 1);
    await d.ask("orange", restyle); await eventually(d.held, HELD); await d.shown(async () => d.runs[0].answer({ text:"the paid story" })); await d.app.getByText("the paid story").first().waitFor({ timeout:5000 });
    await d.shown(() => d.page.click("#undo")); await d.app.getByText("the paid story").first().waitFor({ timeout:5000 }); await d.peek('deleteApp("app_quota")'); assert.equal(await d.peek("outsOnTheWay.size"), 0); assert.deepEqual(d.errors, []); await d.close();
  }
});
await test("My apps asks before another app drops a run, and a tap on the open app only closes the list", async () => {
  const d = await open([saved("app_open", plain), saved("app_next", plain)]), pick = async name => { if (await d.page.isHidden("#appsmenu")) await d.page.click("#myapps"); await d.page.locator(".am-main", { hasText:name }).click(); };
  await d.field("in_0").fill("my own words"); await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 1); const was = await d.mount();
  await pick("app_open"); assert.equal(await d.page.isHidden("#appsmenu"), true); assert.equal(await d.toast(), "");
  await pick("app_next"); await eventually(d.toast, WARNED); assert.equal(await d.mount(), was); assert.equal(await d.field("in_0").inputValue(), "my own words");
  await d.page.waitForTimeout(800); await d.shown(() => pick("app_next")); assert.equal(await d.peek("CUR_ID"), "app_next"); assert.deepEqual(d.errors, []); await d.close();
});
await test("an Update from the workflow editor asks before it drops a run", async () => {
  const d = await open([saved("app_flow", plain)]), other = { ...plain, nodes:[node("n1", "text", { text:"a blue fox" }), plain.nodes[1]] };
  const update = () => d.page.evaluate(graph => new Promise(done => { addEventListener("message", e => { if (e.data?.type === "__appactionresult__") done([e.data.ok, e.data.error]); }); window.__graph = graph; window.__peek('dispatchAppHandoff({ type:"__appaction__", serial:1, kind:"update", appId:"app_flow", graph:window.__graph })'); }), other);
  await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 1); const was = await d.mount(), asked = []; d.page.on("dialog", x => asked.push(x.message()));
  assert.deepEqual(await update(), [false, "cancelled"]); assert.equal(await d.mount(), was); assert.equal(await d.peek("appRunning"), true); assert.deepEqual(asked, ["The app is running. Change it now and lose the run?"]);
  d.page.removeAllListeners("dialog"); d.page.on("dialog", x => x.accept()); await d.shown(async () => assert.deepEqual(await update(), [true, null])); assert.equal(await d.field("in_0").inputValue(), "a blue fox"); await d.close();
});
await test("signing in or out while an edit waits does not offer an Apply that can't work", async () => {
  const d = await open([saved("app_auth", plain)]); await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 1); await d.ask("orange", restyle); await eventually(d.held, HELD);
  await d.page.fill("#goal", "next"); await d.peek("finishSignIn()"); assert.equal(await d.page.isDisabled("#apply"), true); await d.page.click("#signout"); assert.equal(await d.page.isDisabled("#apply"), true);
  await d.shown(() => d.page.click("#cust-status button")); await eventually(() => d.peek("busy"), false); assert.equal(await d.page.isDisabled("#apply"), false); await d.close();
});

await test("deleting the app while an edit waits does not bring it back", async () => {
  const d = await open([saved("app_gone", plain), saved("app_stays", plain)]);
  await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 1); await d.ask("orange", restyle); await eventually(d.held, HELD);
  await d.peek('deleteApp("app_gone")'); await eventually(() => d.peek("busy"), false);
  assert.deepEqual(await d.peek("loadApps().map(a => a.id)"), ["app_stays"]); assert.deepEqual(d.errors, []); await d.close();
});

await test("an edit that waits is saved: opening another app or a reload keeps it", async () => {
  const d = await open([saved("app_one", plain), saved("app_two", plain)]), history = () => d.peek('loadApps().find(a => a.id === "app_one").versions?.length');
  await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 1); await d.ask("orange", restyle); await eventually(d.held, HELD); assert.equal(await history(), 2);
  await d.shown(() => d.peek('openApp("app_two")')); await eventually(() => d.peek("busy"), false); assert.equal(await d.status(), ""); assert.equal(await d.peek("APP_STATE.versions.length"), 1);
  await d.shown(() => d.peek('openApp("app_one")')); assert.equal(await d.peek("APP_STATE.curVer"), 1); assert.equal(await d.page.inputValue("#goal"), "");
  await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 2); await d.ask("back", f => { f["app.css"] = f["app.css"].replace("--accent:#ff8a1f", "--accent:#7c8cff"); }); await eventually(d.held, HELD);
  await d.page.reload(); await d.app.locator("#app-run").waitFor(); assert.equal(await d.peek("APP_STATE.curVer"), 2); assert.equal(await d.page.inputValue("#goal"), ""); assert.equal(await d.status(), "");
  assert.deepEqual(d.errors, []); await d.close();
});
await test("an edit that can't be saved says so, waits and still shows", async () => {
  const d = await open([saved("app_full", plain)]); await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 1);
  await d.page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException("full", "QuotaExceededError"); }; });
  await d.ask("orange", restyle); await eventually(d.held, HELD); const message = () => d.page.textContent("#app-transition-message"); assert.match(await message(), /App not saved/);
  await d.shown(async () => d.runs[0].answer({ text:"done" })); await eventually(d.status, ""); assert.match(await message(), /App not saved/); assert.deepEqual(d.errors, []); await d.close();
});
await test("a new name asked for twice while an edit waits shows that edit once, renamed", async () => {
  const d = await open([saved("app_name", plain)]), rename = async () => { await d.page.click("#bar-title"); await d.page.keyboard.type("Fox tales"); await d.page.keyboard.press("Enter"); };
  await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 1); await d.ask("orange", restyle); await eventually(d.held, HELD); const was = await d.mount();
  await rename(); await eventually(d.toast, WARNED); await d.page.waitForTimeout(800); await rename(); await d.app.getByText("Fox tales").first().waitFor(); await eventually(() => d.peek("busy"), false);
  assert.equal(await d.mount(), was + 1); await d.says(/^✓ Applied/); assert.equal(await d.peek("loadApps()[0].title + loadApps()[0].curVer"), "Fox tales1"); await d.close();
});
await test("Keep generating makes the pass in flight the last one when an edit waits", async () => {
  const d = await open([saved("app_keep", plain)]); await d.app.locator("#app-loop-cb").check(); await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 1);
  d.runs[0].answer({ text:"first" }); await eventually(async () => d.runs.length, 2); await d.ask("orange", restyle); await eventually(d.held, HELD);
  await d.shown(async () => d.runs[1].answer({ text:"second" })); await d.app.getByText("second").first().waitFor(); assert.equal(d.runs.length, 2); await d.close();
});
await test("a run with one good result is not called failed", async () => {
  const d = await open([saved("app_two_runs", plain)]); await d.app.locator("#app-count button", { hasText:"2" }).first().click(); await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 2);
  await d.ask("orange", restyle); await eventually(d.held, HELD); await d.shown(async () => { d.runs[0].answer({ text:"good one" }); d.runs[1].answer({ status:400 }); });
  await d.app.getByText("good one").first().waitFor(); assert.equal(await d.toast(), ""); await d.close();
});
await test("an app that reloads itself, or says it runs for good, can't lock Undo or hold an edit", async () => {
  const d = await open([saved("app_odd", plain)]), forge = () => d.app.locator("body").evaluate(() => parent.postMessage({ type:"__run__", mount:NOODLE_PREVIEW_MOUNT, on:true }, "*"));
  await d.shown(() => d.ask("orange", restyle)); await d.app.locator("#app-run").click(); await eventually(async () => d.runs.length, 1); assert.equal(await d.peek("appRunning"), true);
  await d.app.locator("body").evaluate(() => { setTimeout(() => location.reload(), 0); }); await eventually(() => d.peek("appRunning"), false);
  await d.shown(() => d.page.click("#undo")); assert.equal(await d.peek("APP_STATE.curVer"), 0);
  await forge(); await eventually(() => d.peek("appRunning"), true); await d.ask("orange", restyle); await eventually(d.held, HELD); await d.shown(() => d.page.click("#cust-status button")); await d.says(/^✓ Applied/);
  await forge(); await eventually(() => d.peek("appRunning"), true); const was = await d.mount();
  await d.page.dblclick("#undo"); await eventually(d.toast, WARNED); assert.equal(await d.mount(), was, "a double click does not drop a run");
  await d.page.waitForTimeout(800); await d.shown(() => d.page.click("#undo")); assert.equal(await d.peek("APP_STATE.curVer"), 0, "back to the version it was made from"); await d.close();
});

/* ---- what the result line says once an edit is shown ---- */
const buttons = o => o.page.locator("#cust-status button").allTextContents(), text = o => o.field("in_0").inputValue();
const busyRun = async o => { const n = o.runs.length; await o.app.locator("#app-run").click(); await eventually(async () => o.runs.length, n + 1); return o.runs[n]; };
const wait = async o => { await eventually(o.held, HELD); assert.deepEqual(await buttons(o), ["Show now and stop the run"], "an edit that waits offers nothing else"); };
const add = html => f => { f["index.html"] = f["index.html"].replace("</body>", html + "</body>"); };
await test("a waiting edit that turns out broken says so once it shows, and Undo brings back the version and the inputs", async () => {
  const d = await open([saved("app_broken", story)]), form = async () => [await text(d), await d.app.locator("body").evaluate(() => document.querySelector("#in_1")?.files[0]?.name)];
  await d.field("in_0").fill("my own words"); await d.field("in_1").setInputFiles({ name:"cat.png", mimeType:"image/png", buffer:png }); await d.app.locator(".file-prev img").waitFor();
  await d.shown(() => d.ask("orange", restyle)); await d.says(/^✓ Applied/); await d.shown(() => d.page.click('#versions [data-ver="0"]')); await eventually(form, ["my own words", "cat.png"]);
  const run = await busyRun(d); await d.ask("break it", f => { restyle(f); f["index.html"] = f["index.html"].replace(INPUTS, INPUTS + '<script>document.querySelector("#app-inputs").remove(); nothingLikeThis.start();</script>'); }); await wait(d);
  assert.equal(await d.page.inputValue("#goal"), "");
  await d.app.locator("body").evaluate(() => parent.postMessage({ type:"__health__", mount:NOODLE_PREVIEW_MOUNT, problem:"error", detail:"the old one" }, "*")); await d.page.waitForTimeout(100);
  assert.deepEqual(await d.peek("APP_STATE.versions.map(v => [...healthSeen.get(v) || []].join())"), ["error the old one", "", ""], "the preview still shows the version before"); await wait(d);
  await d.shown(async () => { run.answer({ text:"a cat" }); await eventually(async () => d.runs.length, 2); d.runs[1].answer({ text:"a story" }); });
  await d.says(/^Applied, but the new version has a problem: a script in it stopped with an error\./); assert.deepEqual(await buttons(d), ["Undo", "Fix it"]); assert.match(d.errors.pop(), /nothingLikeThis/); assert.equal(await d.field("in_0").count(), 0);
  d.edits.push({ text:"no" }); await d.page.getByRole("button", { name:"Fix it" }).click(); await d.says(/answered without an edit/); assert.deepEqual(await buttons(d), ["Show its reply", "Fix it"]);
  await d.shown(() => d.page.click("#undo")); assert.equal(await d.peek("APP_STATE.curVer"), 0); await eventually(form, ["my own words", "cat.png"]); assert.equal(await d.status(), "");
  assert.equal(await d.peek('/#ff8a1f/.test(APP_STATE.files["app.css"])'), false); assert.deepEqual(d.errors, []); await d.close();
});
await test("a waiting edit of which a part fits says all of it once it shows, and Try the rest can wait too", async () => {
  const d = await open([saved("app_part", plain)]), was = (await d.files())["app.css"], line = was.split("\n").find(l => l.includes("--accent:#7c8cff")), fence = t => ({ text:"```diff\n" + t + "\n```\n" });
  const swap = (a, b) => `@@ -1,1 +1,1 @@\n-${a}\n+${b}`, file = "--- a/app.css\n+++ b/app.css\n", orange = line.replaceAll("#7c8cff", "#ff8a1f");
  await d.field("in_0").fill("my own words"); let run = await busyRun(d);
  d.edits.push({ status:503 }, fence("--- /dev/null\n+++ b/history.js\n@@ -0,0 +1,1 @@\n+1;\n" + file + swap(line, orange) + "\n" + swap(".nope{}", ".nope{ a:b }")), { text:"x" });
  await d.page.fill("#goal", "two things"); await d.page.click("#apply"); await wait(d); assert.doesNotMatch(await d.status(), /Applied/); assert.equal(await d.page.inputValue("#goal"), "");
  await d.page.waitForTimeout(1100); await d.shown(async () => run.answer({ text:"a story" }));
  await d.says(/^Applied 1 of 2 edits with gpt-5\.4-mini\. One part of the styling didn’t match your app\. The edit also wanted a new file, history\.js\..* · 0\.\d s$/); assert.deepEqual(await buttons(d), ["Undo", "Try the rest"]); assert.equal(await text(d), "my own words");
  run = await busyRun(d); d.edits.push(fence(file + swap(orange, orange + " /* rest */"))); await d.page.getByRole("button", { name:"Try the rest" }).click(); await wait(d);
  await d.shown(async () => run.answer({ text:"another" })); await d.says(/^✓ Applied: 1 edit in the styling/); assert.equal(await text(d), "my own words");
  await d.shown(() => d.page.getByRole("button", { name:"Undo", exact:true }).last().click()); assert.equal(await d.peek("APP_STATE.curVer"), 1); await d.shown(() => d.page.click("#undo")); assert.equal(await d.peek('APP_STATE.files["app.css"]'), was); await d.close();
});
await test("the look at a new version comes after the inputs are back, and putting them back is no error of the app", async () => {
  const d = await open([saved("app_refill", story)]); await d.field("in_0").fill("my own words"); await d.field("in_1").setInputFiles({ name:"broken.png", mimeType:"image/png", buffer:Buffer.alloc(24e6, "no picture") }); await eventually(async () => d.errors.length, 1); d.errors.length = 0;
  await d.peek("healthSeen.delete(shownVersion)");   // as after a run, when the version before says nothing about it
  await d.shown(() => d.ask("listen", add('<script>addEventListener("input", () => { throw new Error("on input"); }); addEventListener("change", async () => { await 0; throw new Error("on change"); });</script>')));
  await d.says(/^✓ Applied/); await d.page.waitForTimeout(500); await d.says(/^✓ Applied/); assert.equal(await text(d), "my own words");
  await d.field("in_0").pressSequentially("!"); await d.says(/a script in it stopped with an error/); await d.shown(() => d.page.click("#undo")); assert.equal(await text(d), "my own words!"); d.errors.length = 0;
  let release; const slow = new Promise(r => { release = r; }); await d.page.context().route("https://nano-gpt.com/slow.png", async r => { await slow; await r.abort(); });
  await d.ask("hide Run", add('<img src="https://nano-gpt.com/slow.png" alt=""><script>addEventListener("input", () => { document.querySelector("#app-run").style.display = "none"; });</script>'));
  await d.page.waitForTimeout(1500); assert.match(await d.status(), /^◐ Checking the new version/); release(); await d.says(/the Run button is hidden\./); await d.close();
});
await test("opening another app or deleting this one ends the look at once", async () => {
  const d = await open([saved("app_one", plain), saved("app_two", plain)]); await d.page.context().route("https://nano-gpt.com/slow.png", () => {});
  const hang = () => d.ask("a slow picture", f => { f["index.html"] = f["index.html"].replace("</body>", '<img src="https://nano-gpt.com/slow.png"></body>'); });
  await hang(); await d.says(/^◐ Checking/); await d.peek('openApp("app_two")'); await eventually(() => d.peek("busy"), false); assert.equal(await d.status(), "");
  await hang(); await d.says(/^◐ Checking/); await d.peek('deleteApp("app_two")'); await eventually(() => d.peek("busy"), false); assert.equal(await d.peek("healthWatch"), null); await d.close();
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
await test("a reload during an edit nobody typed says no more than that, and a request made longer meanwhile is not doubled", async () => {
  await g.page.fill("#goal", ""); await g.app.locator("#app-run").waitFor(); await g.shown(() => g.ask("break it", f => { f["index.html"] = f["index.html"].replace("</body>", "<script>nothingLikeThis.start()</script></body>"); })); await g.says(/stopped with an error/); g.errors.length = 0;
  g.edits.push(new Promise(() => {})); await g.page.getByRole("button", { name:"Fix it" }).click(); await g.until("busy"); await g.page.reload(); await g.app.locator("#app-run").waitFor();
  assert.equal(await g.status(), "The last edit was interrupted by a reload. It may still have been charged."); assert.equal(await goal(), ""); g.errors.length = 0; await g.shown(() => g.page.click("#undo"));
  g.edits.push(new Promise(() => {})); await g.page.fill("#goal", "make it orange"); await g.page.click("#apply"); await g.until("busy"); await g.page.fill("#goal", "make it orange and wide"); await g.page.waitForTimeout(400); await g.page.reload(); await eventually(goal, "make it orange and wide");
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

/* ---- a picture from the Texture maker, which a link carries as its recipe ---- */
await test("a shared app draws its texture, waits for it when Run is pressed, and puts it in an export that works offline", async () => {
  const graph = { v:1, nodes:[node("t", "upload", { image:"", texture:{ v:3, a:535, b:-1, pattern:.5, surface:.5, wear:1, seed:1, size:256 } }), node("r", "resize", { mode:"exact", width:"64", height:"64" })], links:[link("t", "image", "r", "image")] };
  const csp = readFileSync(join(ROOT, "_headers"), "utf8").match(/\n\/play\n\s+Content-Security-Policy: (.+)/)[1], weights = "**/vendor/texture/texture-net-2.json";
  let let_go; const held = new Promise(r => { let_go = r; }), cut = r => r.abort();
  const x = await open([], "/play#a=u" + Buffer.from(JSON.stringify({ v:1, graph, name:"Cloth" })).toString("base64url"), async page => {
    await page.route(u => u.pathname === "/play", async r => { const response = await r.fetch(); await r.fulfill({ response, headers:{ ...response.headers(), "content-security-policy":csp } }); });   // the live site's headers
    await page.route(weights, async r => { await held; await r.abort(); });
  });
  const said = () => x.app.locator(".file-prev").innerText(), failed = "Couldn’t draw the texture. Press Run to try again, or choose an image.", cards = x.app.locator("#app-output .card:not(.nd-sample)");
  assert.equal(await said(), "Drawing the texture…");
  let_go(); await eventually(said, failed);   // the connection dropped
  await x.page.unroute(weights); await x.app.locator("#app-run").click();
  await cards.first().waitFor({ timeout:90000 }); await x.app.locator(".file-prev img").waitFor();
  const size = await x.app.locator(".file-prev img").evaluate(async i => { await i.decode(); const c = new OffscreenCanvas(16, 16).getContext("2d"); c.drawImage(i, 0, 0, 16, 16); return { w:i.naturalWidth, shades:new Set(c.getImageData(0, 0, 16, 16).data).size }; });
  assert.equal(size.w, 512); assert.ok(size.shades > 8, "a blank picture: " + size.shades);
  if (!await x.page.locator("#export").isVisible()) await x.page.locator("#barmore").click();
  const [download] = await Promise.all([x.page.waitForEvent("download"), x.page.locator("#export").click()]), file = join(temp, "cloth.html"); await download.saveAs(file);
  await x.app.locator("#app-inputs input[type=file]").setInputFiles({ name:"mine.png", mimeType:"image/png", buffer:png });   // the visitor's own picture replaces it
  await eventually(() => x.app.locator(".file-prev img").evaluate(i => i.naturalWidth), 10); await x.app.locator("#app-run").click(); await eventually(() => cards.count(), 2);
  assert.deepEqual(x.errors, []); await x.close();
  const alone = await browser.newContext({ offline:true }), page = await alone.newPage(); await page.goto(pathToFileURL(file).href);
  await eventually(() => page.locator(".file-prev img").evaluate(i => i.naturalWidth), 512);
  await page.locator("#app-run").click(); await page.locator("#app-output .card:not(.nd-sample) img").waitFor(); await alone.close();
});
rmSync(temp, { recursive:true, force:true });
await browser.close(); server.close();
if (failures) { console.error(`${failures} failed`); process.exit(1); }

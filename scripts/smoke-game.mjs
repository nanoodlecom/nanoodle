#!/usr/bin/env node
// The Game step in a real browser: a scripted model builds a game that cannot be won, the step plays it in a sandboxed
// frame, the model repairs it, and a visitor plays the result in the editor and in an app. The same for a picture from
// Draw 2D and a model from Build 3D that a 3D game uses. Offline: no key, no spending.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { BALL, WALKER } from "./fixtures/small-craft.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const only = process.argv[2]; // editor | app | language | videos | file | craftEditor | craftApp | craftFile, or all of them
const shots = process.env.NANOODLE_SMOKE_ARTIFACTS && resolve(process.env.NANOODLE_SMOKE_ARTIFACTS, "game");
if (shots) mkdirSync(shots, { recursive:true });
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".css":"text/css", ".jpg":"image/jpeg", ".png":"image/png" };
// The rules that _headers sends for a path: the frames have to work under them.
const headers = readFileSync(join(ROOT, "_headers"), "utf8").split("\n"), policy = path => headers.slice(headers.indexOf(path) + 1).find(l => /Content-Security-Policy:/.test(l)).split("Policy: ")[1];
const server = createServer((req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname), file = resolve(ROOT, "." + ({ "/":"/index.html", "/play":"/play.html" }[p] || p));
    if (!file.startsWith(ROOT + sep)) throw Error("path");
    const body = readFileSync(file);
    res.writeHead(200, { "Content-Type":mime[extname(file)] || "application/octet-stream", ...(p === "/" || p === "/play" ? { "Content-Security-Policy":policy(p) } : {}) }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const origin = `http://localhost:${server.address().port}`;
const browser = await chromium.launch({ executablePath:process.env.NANOODLE_CHROMIUM || undefined });

const GOOD = readFileSync(join(ROOT, "scripts/fixtures/small-game.html"), "utf8"), WIN = "if (p.x >= GOAL)", NEVER = "if (p.x >= 2 * GOAL && p.x < 0)";
assert.ok(GOOD.includes(WIN));
const line = GOOD.split("\n").find(l => l.includes(WIN));
const REPAIR = `--- a/index.html\n+++ b/index.html\n@@ -20,3 +20,3 @@\n     left -= dt;\n-${line.replace(WIN, NEVER)}\n+${line}\n   }\n`;
const MODEL = "offline/builder", graph = { v:1, nodes:[{ id:"g", type:"game", x:60, y:40, name:"My game", fields:{ model:MODEL, prompt:"walk to the flag" } }], links:[] };

// A ball that Draw 2D draws, a walker that Build 3D builds, and a game that shows the walker.
const in3d = [["function draw() { world();", "function draw() { world3(p.x);"], ["let scene = ", `const { group, box } = kit3d.build, view = kit3d.view(960, 540), figure = kit3d.model(window.art.model), land = kit3d.make(group({}, box([20, .2, 6], { color: "#5a9a48" }, { at: [8, -.1, 0] })));
function world3(px) { world(); x.drawImage(view.draw({ eye: [px / 60, 3, 7], look: [px / 60, .5, 0], things: [{ model: land }, { model: figure, at: [px / 60, 0, 0], turn: 90, scale: .6, clip: "walk", time: t }] }), 0, 0); }
let scene = `]].reduce((page, [a, b]) => { assert.ok(page.includes(a), a); return page.replace(a, () => b); }, GOOD);
const craftGraph = { v:1, nodes:[{ id:"d", type:"draw2d", x:40, y:40, fields:{ model:MODEL, prompt:"a bouncing ball" } }, { id:"b", type:"build3d", x:40, y:700, fields:{ model:MODEL, prompt:"a small walker" } }, { id:"g", type:"game", x:560, y:300, fields:{ model:MODEL, prompt:"walk to the flag" } }], links:[{ id:"l", from:{ node:"b", port:"model" }, to:{ node:"g", port:"mesh" } }] };
const said = body => body.messages.map(m => typeof m.content === "string" ? m.content : m.content.map(c => c.text || "").join("\n")).join("\n");
const craftAnswers = () => { const built = new Set(); return body => { const text = said(body), step = text.includes("walk to the flag") ? "g" : text.includes("a bouncing ball") ? "d" : "b"; return built.has(step) ? "DONE" : (built.add(step), step === "g" ? "```html\n" + in3d + "\n```" : "```js\n" + (step === "d" ? BALL : WALKER) + "\n```"); }; };
/** The stage shows a picture that changes by itself, and offers its clip. */
async function moves(stage, clip) {
  await stage.locator("canvas").waitFor({ timeout:30000 });
  await stage.scrollIntoViewIfNeeded(); // it rests while nobody sees it
  assert.deepEqual(await stage.locator("select option").allTextContents(), [clip]);
  const look = () => stage.locator("canvas").evaluate(c => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let sum = 0, seen = 0; for (let i = 0; i < d.length; i += 4) { sum = (sum * 31 + d[i] + d[i + 3]) >>> 0; if (d[i + 3]) seen++; } return seen ? sum : 0; });
  const all = new Set(); for (let i = 0; i < 8; i++) { all.add(await look()); await new Promise(r => setTimeout(r, 90)); }
  assert.ok(all.size > 1, clip + " moves: " + [...all] + " " + await stage.evaluate(s => s.outerHTML.replace(/data:[^"]{40,}/g, "data:…").slice(0, 900)));
}
/** The app shows its finished steps: here the ball and the game. */
async function craftInApp(app, page, asked) {
  await app.locator("#app-run").click();
  await app.locator("[data-gameplay]").waitFor({ timeout:120000 }).catch(async () => { throw Error("no game: " + (await app.locator("body").innerText()).slice(0, 900)); });
  assert.match(said(asked.find(a => said(a).includes("walk to the flag"))), /art\.model: .*"walk"/, "the game's model is told what is in the 3D file");
  await moves(app.locator('[data-node="d"] [data-craftstage]'), "bounce");
  await app.locator("[data-gameplay]").click();
  await win(page, app.frameLocator('[data-node="g"] iframe'));
}

/** The provider streams an answer when it is asked to: thoughts first, then the text in pieces.
 *  Where a test follows the phases it sets window.phase to 0, and an answer goes on once the test has seen what it needs. */
function streaming() {
  const plain = window.fetch; let answers = 0;
  window.fetch = async (url, how) => {
    const answer = await plain(url, how);
    if (!answer.ok || typeof how?.body !== "string" || !how.body.includes('"stream":true')) return answer;
    const first = ++answers === 1;
    const { choices, cost } = await answer.json(), text = choices[0].message.content, size = Math.max(1, Math.ceil(text.length / 25)), wait = ms => new Promise(r => setTimeout(r, ms)), bytes = new TextEncoder();
    const seen = async phase => { for (let i = 0; window.phase < phase && i < 1500; i++) await wait(20); };
    return new Response(new ReadableStream({ async start(out) {
      const send = piece => out.enqueue(bytes.encode(`data: ${JSON.stringify(piece)}\n\n`));
      send({ choices:[{ delta:{ reasoning:"First I think about the flag and the way to it." } }] }); await wait(900); await seen(first ? 1 : 3);
      for (let i = 0; i < text.length; i += size) { if (first && i === size * 12) await seen(2); send({ choices:[{ delta:{ content:text.slice(i, i + size) } }] }); await wait(60); }
      send({ choices:[{ delta:{}, finish_reason:"stop" }] }); send({ choices:[], cost }); out.enqueue(bytes.encode("data: [DONE]\n\n")); out.close();
    } }), { headers:{ "Content-Type":"text/event-stream" } });
  };
}
/** Tells the scripted answers of this page how far the test has followed them. */
const phases = el => async n => { for (const at of [el, el.page().locator(":root")]) await at.evaluate((_, n) => { window.phase = n; }, n); };   // an app in a frame sends its requests through the page around it
/** While a step works, its panel says what it does, shows the growing code, and then what the playtest sees. */
async function showsProgress(run, panel, shot) {
  const saw = phases(run); await saw(0); await run.click();
  await panel.getByText("words of thought").waitFor({ timeout:60000 }); await saw(1);
  await panel.locator(".nn-live-text", { hasText:/[{;]/ }).waitFor({ timeout:60000 });
  assert.match(await panel.locator(".nn-live-head").innerText(), /Writing the code · \d+ lines\s+\d+:\d\d/); await shot("writing"); await saw(2);
  await panel.locator(".nn-live-pics img").nth(2).waitFor({ timeout:60000 }); await shot("playing");
  assert.ok(+await panel.getByRole("progressbar").getAttribute("aria-valuenow") >= 66);
  await panel.getByText(/Repair 1 of 3 · \d of 9 checks hold/).waitFor({ timeout:60000 }); await shot("repairing"); await saw(3);
}

async function open(path, { graph:shown = graph, answer, locale = "en-US" } = {}) {
  const context = await browser.newContext({ viewport:{ width:1280, height:900 }, locale }), asked = [], errors = [];
  await context.addInitScript(() => { if (window.top === window) localStorage.ngpt_key = "offline-key"; });
  await context.addInitScript(streaming);
  await context.route(origin + "/sw.js", r => r.abort());   // not serviceWorkers:"block": its script fails inside the game's sandbox, and the step counts that as an error of the game
  await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, r => {
    const { pathname } = new URL(r.request().url());
    if (pathname === "/api/v1/chat/completions") {
      asked.push(r.request().postDataJSON());
      const text = answer ? answer(asked.at(-1)) : asked.length === 1 ? "```html\n" + GOOD.replace(WIN, NEVER) + "\n```" : asked.length === 2 ? "```diff\n" + REPAIR + "```" : "";
      return r.fulfill({ json:{ choices:[{ message:{ content:text } }], cost:.01 } });
    }
    return /models$/.test(pathname) ? r.fulfill({ json:{ data:/video|image|audio|3d/.test(pathname) ? [] : [{ id:MODEL, name:"Offline Builder", capabilities:{ vision:true, reasoning:true }, pricing:{ prompt:1, completion:4 } }] } }) : r.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", e => { if (!/sandboxed/.test(e.message)) errors.push(e.message); }); // Playwright looks for a service worker in every frame
  await page.goto(origin + path + "#g=" + gzipSync(JSON.stringify(shown)).toString("base64url"), { waitUntil:"domcontentloaded" });
  return { page, context, asked, errors, shot:name => shots && page.screenshot({ path:join(shots, name + ".png") }), close:() => context.close() };
}
function checkRequests(asked) {
  assert.equal(asked.length, 2, "one build and one repair");
  assert.match(asked[0].messages.at(-1).content, /walk to the flag/);
  const [text, picture] = asked[1].messages.at(-1).content;
  assert.ok(/FAIL  the recorded keys of the win play/.test(text.text), "the repair request names the failed check");
  assert.match(picture.image_url.url, /^data:image\/jpeg;base64,/);
}
/** Walk to the flag with the real keys. */
async function win(page, frame) {
  await frame.locator("canvas").click();
  await page.keyboard.press("Enter");
  await page.keyboard.down("ArrowRight");
  await frame.locator("canvas").evaluate(async () => { for (let i = 0; window.game.state().scene !== "won"; i++) { if (i > 300) throw Error("never won: " + JSON.stringify(window.game.state())); await new Promise(r => setTimeout(r, 100)); } });
  await page.keyboard.up("ArrowRight");
  const reach = await frame.locator("canvas").evaluate(async () => { const no = async f => { try { await f(); return "yes"; } catch { return "no"; } }; return [await no(() => localStorage.length), await no(() => parent.document.title), await no(() => fetch("https://nano-gpt.com/api/v1/models"))]; });
  assert.deepEqual(reach, ["no", "no", "no"], "a game reaches neither storage, the page around it, nor the network");
}

const tests = {
  async editor() {
    const e = await open("/");
    await e.page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
    const card = e.page.locator('.node[data-id="g"]');
    await card.getByText("We have not seen this model finish a game.").waitFor();
    await showsProgress(card.locator('header [data-act="run"]'), card.locator(".nn-live"), name => e.shot("editor-" + name));
    await e.page.waitForFunction(() => ["done", "error"].includes(byId("g").el.dataset.status), null, { timeout:120000 });
    assert.equal(await e.page.evaluate(() => byId("g").el.dataset.status), "done", await card.innerText());
    assert.equal(await e.page.locator(".nn-live").count(), 0, "the panel gives way to the result");
    checkRequests(e.asked);
    assert.match(await card.locator(".gamestate").innerText(), /^Finished\./);
    assert.deepEqual(await e.page.evaluate(() => Object.entries(byId("g").out).map(([k, v]) => k + " " + v.slice(0, 15))), ["game data:text/html;", "image data:image/jpeg", "map data:image/jpeg", "cast data:image/jpeg", "report finished: every"]);
    assert.equal(await e.page.locator("body > iframe").count(), 0, "the test frames are gone");
    await e.page.evaluate(() => { const n = byId("g"); scale = 1; panX = 60 - n.x; panY = 20 - n.y; applyWorld(); redraw(); });
    await e.shot("editor-result");
    await card.getByRole("button", { name:"Play" }).click();
    await win(e.page, card.frameLocator(".gamestage iframe"));
    await e.shot("editor-played");
    const [saved] = await Promise.all([e.page.waitForEvent("download"), card.getByRole("button", { name:"save game" }).click()]);
    assert.match(saved.suggestedFilename(), /\.html$/);
    assert.match(readFileSync(await saved.path(), "utf8"), /default-src 'none'[\s\S]*window\.game/);
    assert.deepEqual(e.errors, []); await e.close();
    return "built, repaired, won and saved in the editor";
  },
  async app() {
    const e = await open("/play"), app = e.page.frameLocator("#appframe");
    await showsProgress(app.locator("#app-run"), app.locator("#app-live"), name => e.shot("app-" + name));
    const play = app.getByRole("button", { name:"Play" });
    await play.waitFor({ timeout:120000 }).catch(async () => { throw Error("no game: " + (await app.locator("body").innerText()).slice(0, 600)); });
    checkRequests(e.asked);
    await e.shot("app-result");
    await play.click();
    await win(e.page, app.frameLocator("iframe"));
    await e.shot("app-played");
    assert.deepEqual(e.errors, []); await e.close();
    return "built, repaired and won in an app";
  },
  /** The panel and the line above it speak the visitor's language, in the editor and in an app. */
  async language() {
    for (const path of ["/", "/play"]) {
      const e = await open(path, { locale:"de-DE" }), app = path === "/play" ? e.page.frameLocator("#appframe") : e.page;
      if (path === "/") await e.page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
      const run = app.locator(path === "/" ? '.node[data-id="g"] header [data-act="run"]' : "#app-run"), saw = phases(run); await saw(1); await run.click();
      const panel = app.locator(".nn-live"); await panel.getByText(/Code wird geschrieben · \d+ Zeilen/).waitFor({ timeout:60000 });
      if (path === "/play") await app.locator("#app-prog").getByText(/Code wird geschrieben/).waitFor();
      await saw(2);
      await panel.getByText(/Reparatur 1 von 3 · \d von 9 Prüfungen bestanden/).waitFor({ timeout:60000 });
      assert.doesNotMatch(await panel.innerText(), /Write|Improve|Usually|Keep this page/); assert.match(await panel.innerText(), /Schreiben\s+Testen\s+Verbessern/);
      if (path === "/play") assert.doesNotMatch(await app.locator("#app-prog").innerText(), /repair|checks/i);
      await e.close();
    }
    return "progress in German";
  },
  /** Two videos on wires: the model sees pictures of them, the playtest shows those, and the finished game runs the files. */
  async videos() {
    const film = "data:video/webm;base64," + readFileSync(join(ROOT, "scripts/fixtures/clip.webm")).toString("base64");
    const shown = { v:1, nodes:[...["a", "b"].map((id, i) => ({ id, type:"vupload", x:40, y:40 + 400 * i, fields:{ video:film } })), { ...graph.nodes[0], x:520 }], links:["a", "b"].map((id, i) => ({ id:"l" + i, from:{ node:id, port:"video" }, to:{ node:"g", port:"vid" + (i + 1) } })) };
    const game = [["if (art.image) x.drawImage(art.image, 400, 40, 80, 80);", "x.drawImage(back.picture, 0, 0, 960, 540); x.drawImage(screen.picture, 400, 40, 160, 90);"], ["let scene = ", "const back = kitVideo(window.art.video).play({ loop:true, sound:false }), screen = kitVideo(window.art.video2).play({ loop:true, sound:false }); let scene = "],
      ['if (name !== "audio")', 'if (!/^(audio|video)/.test(name))'], ["({ scene,", "({ film:back.time, scene,"]].reduce((page, [a, b]) => { assert.ok(page.includes(a), a); return page.replace(a, () => b); }, GOOD);
    const told = asked => { assert.equal(asked.length, 1, said(asked.at(-1)).slice(-900)); const parts = asked[0].messages.at(-1).content; assert.match(parts[0].text, /art\.video: [\s\S]*art\.video2: /); assert.equal(parts.filter(p => p.type === "image_url").length, 2, "one sheet of stills for each clip"); };
    const runs = async (page, frame) => { await frame.locator("canvas").waitFor(); const now = () => frame.locator("canvas").evaluate(() => window.game.state().film), all = new Set(); for (let i = 0; i < 6; i++) { all.add(await now()); await page.waitForTimeout(150); } assert.ok(all.size > 2, "the film runs: " + [...all]); };
    const e = await open("/", { graph:shown, answer:() => "```html\n" + game + "\n```" }), card = e.page.locator('.node[data-id="g"]');
    await e.page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
    assert.deepEqual(await e.page.evaluate(() => [...byId("g").el.querySelectorAll('.port[data-dir="in"][data-ptype="video"]')].filter(p => p.offsetParent).map(p => p.dataset.port)), ["vid1", "vid2", "vid3"], "one free video port follows the wired ones");
    await card.locator('header [data-act="run"]').click();
    await e.page.waitForFunction(() => ["done", "error"].includes(byId("g").el.dataset.status), null, { timeout:120000 });
    assert.equal(await e.page.evaluate(() => byId("g").el.dataset.status), "done", await card.innerText()); told(e.asked);
    await e.page.evaluate(() => { const n = byId("g"); scale = 1; panX = 60 - n.x; panY = 20 - n.y; applyWorld(); redraw(); });
    await card.getByRole("button", { name:"Play" }).click(); await runs(e.page, card.frameLocator(".gamestage iframe")); await win(e.page, card.frameLocator(".gamestage iframe")); await e.shot("videos-editor");
    assert.deepEqual(e.errors, []); await e.close();
    const o = await open("/play", { graph:shown, answer:() => "```html\n" + game + "\n```" }), app = o.page.frameLocator("#appframe"), files = app.locator('input[type="file"]');
    await files.nth(1).waitFor({ state:"attached" }); for (const i of [0, 1]) await files.nth(i).setInputFiles(join(ROOT, "scripts/fixtures/clip.webm")); // a visitor brings the clips
    await app.locator("#app-run").click(); await app.getByRole("button", { name:"Play" }).waitFor({ timeout:120000 }).catch(async () => { throw Error("no game: " + (await app.locator("body").innerText()).slice(0, 600)); });
    told(o.asked); await app.getByRole("button", { name:"Play" }).click(); await runs(o.page, app.frameLocator("iframe")); await win(o.page, app.frameLocator("iframe")); await o.shot("videos-app");
    assert.deepEqual(o.errors, []); await o.close();
    return "two videos ran in a game in the editor and in an app";
  },
  /** The downloaded app: one file on the visitor's disk, with the site out of reach. */
  async file() {
    const e = await open("/play");
    await e.page.frameLocator("#appframe").locator("#app-run").waitFor();
    const [download] = await Promise.all([e.page.waitForEvent("download"), e.page.locator("#export").click()]);
    const path = await download.path().then(from => { const to = from + ".html"; copyFileSync(from, to); return to; });
    await e.context.route(url => url.origin === origin, r => { e.errors.push("the file asked the site for " + r.request().url()); return r.abort(); });
    const page = await e.context.newPage(); page.on("pageerror", x => { if (!/sandboxed/.test(x.message)) e.errors.push(x.message); });
    await page.goto(pathToFileURL(path).href);
    await page.locator("#app-run").click();
    const play = page.getByRole("button", { name:"Play" });
    await play.waitFor({ timeout:120000 }).catch(async () => { throw Error("no game: " + (await page.locator("body").innerText()).slice(0, 600)); });
    checkRequests(e.asked);
    await play.click();
    await win(page, page.frameLocator("iframe"));
    if (shots) await page.screenshot({ path:join(shots, "file-played.png") });
    assert.deepEqual(e.errors, []); await e.close();
    return "built, repaired and won in a downloaded app";
  },
  async craftEditor() {
    const e = await open("/", { graph:craftGraph, answer:craftAnswers() }), card = id => e.page.locator(`.node[data-id="${id}"]`);
    await e.page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
    const ports = () => e.page.evaluate(() => [...byId("g").el.querySelectorAll('.port[data-dir="in"][data-ptype="model3d"]')].filter(p => p.offsetParent).map(p => p.dataset.port));
    assert.deepEqual(await ports(), ["mesh", "mesh2"], "one free 3D port follows the wired one");
    await e.page.evaluate(() => runGroup(["d", "b", "g"]));
    for (const id of ["d", "b", "g"]) { await e.page.waitForFunction(id => ["done", "error"].includes(byId(id).el.dataset.status), id, { timeout:120000 }); assert.equal(await e.page.evaluate(id => byId(id).el.dataset.status, id), "done", id + ": " + await card(id).innerText()); }
    assert.match(await e.page.evaluate(() => byId("g").out.report), /^finished/);
    assert.ok(e.asked.every(a => a.reasoning_effort === (said(a).includes("walk to the flag") ? undefined : "low")), "the two steps think little unless asked");
    await e.page.evaluate(() => { scale = .6; panX = 20; panY = 0; applyWorld(); redraw(); });
    await moves(card("d").locator(".craftstage"), "bounce"); await moves(card("b").locator(".craftstage"), "walk");
    await e.shot("craft-editor");
    for (const [id, name, file] of [["d", "⬇ save sprite sheet", /-sheet\.png$/], ["d", "⬇ Save layout", /-layout\.json$/], ["b", "⬇ save", /\.glb$/]]) {
      const [saved] = await Promise.all([e.page.waitForEvent("download"), card(id).locator(".acts").getByRole("button", { name, exact:true }).evaluate(b => b.click())]).catch(x => { throw Error(id + " " + name + ": " + x.message); });
      assert.match(saved.suggestedFilename(), file);
    }
    // Where a dropped picture lands: a drawing can be changed, any other picture is what it should look like.
    const landed = await e.page.evaluate(() => { const up = addNode("upload", 40, 1300), port = n => n.el.querySelector('.port[data-dir="out"][data-ptype="image"]'), put = n => { const had = new Set(graph.nodes.map(x => x.id)); quickSpawn("draw2d", 900, 900, "out", "image", port(n)); const made = graph.nodes.find(x => !had.has(x.id)); return graph.links.find(l => l.to.node === made.id).to.port; }; return [put(up), put(byId("d"))]; });
    assert.deepEqual(landed, ["image", "drawing"]);
    assert.deepEqual(e.errors, []); await e.close();
    return "a drawing and a 3D model play in their cards, and a 3D game uses the model";
  },
  async craftApp() {
    const e = await open("/play", { graph:craftGraph, answer:craftAnswers() });
    await craftInApp(e.page.frameLocator("#appframe"), e.page, e.asked);
    await e.shot("craft-app");
    assert.deepEqual(e.errors, []); await e.close();
    return "a drawing, a 3D model and a 3D game in an app";
  },
  async craftFile() {
    const e = await open("/play", { graph:craftGraph, answer:craftAnswers() });
    await e.page.frameLocator("#appframe").locator("#app-run").waitFor();
    const [download] = await Promise.all([e.page.waitForEvent("download"), e.page.locator("#export").click()]);
    const path = await download.path().then(from => { const to = from + ".html"; copyFileSync(from, to); return to; });
    await e.context.route(url => url.origin === origin, r => { e.errors.push("the file asked the site for " + r.request().url()); return r.abort(); });
    const page = await e.context.newPage(); page.on("pageerror", x => { if (!/sandboxed/.test(x.message)) e.errors.push(x.message); });
    await page.goto(pathToFileURL(path).href);
    await craftInApp(page, page, e.asked);
    assert.deepEqual(e.errors, []); await e.close();
    return "a drawing, a 3D model and a 3D game in a downloaded app";
  },
};
let failed = 0;
await Promise.all(Object.entries(tests).filter(([name]) => !only || name === only).map(async ([name, run]) => { try { console.log("✓ Game: " + await run()); } catch (error) { failed++; console.error(`✗ Game (${name}): ${error.message}`); } }));
await browser.close(); server.close();
process.exit(failed ? 1 : 0);

#!/usr/bin/env node
// The Game step in a real browser: a scripted model builds a game that cannot be won, the step plays it in a sandboxed
// frame, the model repairs it, and a visitor plays the result in the editor and in an app. The same for a picture from
// Draw 2D and a model from Build 3D that a 3D game uses. Offline: no key, no spending.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { BALL, WALKER } from "./fixtures/small-craft.mjs";
import { knightBow } from "./fixtures/knight-bow.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const playwright = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const engine = process.env.NANOODLE_TEST_BROWSER || "chromium";
assert.ok(["chromium", "firefox", "webkit"].includes(engine));
// NANOODLE_TEST_BROWSER=firefox node scripts/smoke-game.mjs animated runs all four Animated journeys.
const only = process.argv[2]; // editor | humanoid | localSkeleton | goblin | app | networks | language | videos | file | craftEditor | craftApp | craftFile | animatedEditor | animatedFile | animatedExample | animatedWires | trainEditor | trainApp | trainFile | tidalGlow, humanoid | goblin, or all of them
const shots = process.env.NANOODLE_SMOKE_ARTIFACTS && resolve(process.env.NANOODLE_SMOKE_ARTIFACTS, "game");
if (shots) mkdirSync(shots, { recursive:true });
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".css":"text/css", ".jpg":"image/jpeg", ".png":"image/png" };
// The rules that _headers sends for a path: the frames have to work under them.
const headers = readFileSync(join(ROOT, "_headers"), "utf8").split("\n"), policy = path => headers.slice(headers.indexOf(path) + 1).find(l => /Content-Security-Policy:/.test(l)).split("Policy: ")[1];
const server = createServer((req, res) => {
  try {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname), file = resolve(ROOT, "." + ({ "/":"/index.html", "/play":"/play.html" }[p] || p));
    if (!file.startsWith(ROOT + sep)) throw Error("path");
    let body = readFileSync(file);
    // Train Network learns for a minute and more. A short training shows that it works. How well it learns is tested in nanoodle-js.
    if (/^(njs-engine\.js|play\.html)$/.test(file.split(sep).at(-1))) body = body.toString().replace("quick: { steps: 700,", () => "quick: { steps: 40,");
    res.writeHead(200, { "Content-Type":mime[extname(file)] || "application/octet-stream", ...(p === "/" || p === "/play" ? { "Content-Security-Policy":policy(p) } : {}) }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const origin = `http://localhost:${server.address().port}`;
const browser = await playwright[engine].launch({ executablePath:process.env["NANOODLE_"+engine.toUpperCase()] || undefined });

const GOOD = readFileSync(join(ROOT, "scripts/fixtures/small-game.html"), "utf8"), WIN = "if (p.x >= GOAL)", NEVER = "if (p.x >= 2 * GOAL && p.x < 0)";
assert.ok(GOOD.includes(WIN));
const line = GOOD.split("\n").find(l => l.includes(WIN));
const REPAIR = `--- a/index.html\n+++ b/index.html\n@@ -20,3 +20,3 @@\n     left -= dt;\n-${line.replace(WIN, NEVER)}\n+${line}\n   }\n`;
const MODEL = "offline/builder", graph = { v:1, nodes:[{ id:"g", type:"game", x:60, y:40, name:"My game", fields:{ model:MODEL, prompt:"walk to the flag" } }], links:[] };

// The Build 3D test wires a Draw 2D sheet too. The humanoid graph has only a model.
const in3d = ({ clip = "walk", sprite = true } = {}) => [
  ["function draw() { world();", "function draw() { world3(p.x);"],
  ["if (art.image) x.drawImage(art.image, 400, 40, 80, 80);", sprite ? 'kitSprite(window.art.image).draw(x, "bounce", t, 400, 40, 80, 80);' : ""],
  ["let scene = ", `const { group, box } = kit3d.build, view = kit3d.view(960, 540), figure = kit3d.model(window.art.model), land = kit3d.make(group({}, box([20, .2, 6], { color: "#5a9a48" }, { at: [8, -.1, 0] })));
function world3(px) { world(); x.drawImage(view.draw({ eye: [px / 60, 3, 7], look: [px / 60, .5, 0], things: [{ model: land }, { model: figure, at: [px / 60, 0, 0], turn: 90, scale: .6, clip: ${JSON.stringify(clip)}, time: t }] }), 0, 0); }
let scene = `]].reduce((page, [a, b]) => { assert.ok(page.includes(a), a); return page.replace(a, () => b); }, GOOD);
const craftGraph = { v:1, nodes:[{ id:"d", type:"draw2d", x:40, y:40, fields:{ model:MODEL, prompt:"a bouncing ball" } }, { id:"b", type:"build3d", x:40, y:700, fields:{ model:MODEL, prompt:"a small walker" } }, { id:"g", type:"game", x:560, y:300, fields:{ model:MODEL, prompt:"walk to the flag" } }], links:[{ id:"l", from:{ node:"b", port:"model" }, to:{ node:"g", port:"mesh" } }, { id:"sprite", from:{ node:"d", port:"sheet" }, to:{ node:"g", port:"image" } }] };
const said = body => body.messages.map(m => typeof m.content === "string" ? m.content : m.content.map(c => c.text || "").join("\n")).join("\n");
// Apps show only the final steps. Keep a standalone drawing alongside the one wired into Game.
const appGraph = { ...craftGraph, nodes:[...craftGraph.nodes, { id:"ball", type:"draw2d", x:560, y:940, fields:{ model:MODEL, prompt:"a second ball" } }] };
const craftAnswers = (scene = in3d()) => {
  const built = new Set();
  return body => {
    const text = said(body), step = appGraph.nodes.find(n => text.includes(n.fields.prompt))?.id;
    if (!step || built.has(step)) return "DONE";
    built.add(step);
    return step === "g" ? "```html\n" + scene + "\n```" : "```js\n" + (step === "b" ? WALKER : BALL) + "\n```";
  };
};
// A second step adds a clip without making another copy of the walk cycle or modifying the original GLB.
const animated = loop => ({
  graph:{ v:1, nodes:[
    { id:"b", type:"build3d", x:60, y:118, w:400, fields:{ model:MODEL, prompt:"a small walker", rounds:0 } },
    { id:"a", type:"animated", x:660, y:118, w:400, fields:{ model:MODEL, prompt:"take a bow", clip:"Bow", duration:"1", ...(loop ? {} : { loop:false }) } },
  ], links:[{ id:"motion", from:{ node:"b", port:"model" }, to:{ node:"a", port:"mesh" } }] },
  answer:body => said(body).includes("take a bow") ? '--- a/motion.json\n+++ b/motion.json\n@@ -1,3 +1,3 @@\n {\n-  "move": {}\n+  "move": {"whole":{"turn":[[0,[0,0,0]],[1,[45,0,0]]]}}\n }\n' : "```js\n" + WALKER + "\n```"
});
/** The stage shows a picture that changes by itself, and offers its clip. */
async function moves(stage, clip, ...other) {
  await stage.locator("canvas").waitFor({ timeout:30000 });
  await stage.scrollIntoViewIfNeeded(); // it rests while nobody sees it
  assert.deepEqual(await stage.locator("select option").allTextContents(), [clip, ...other]);
  // The first visible frame can arrive late after scrolling. Watch actual paints in
  // the stage's own frame, and never count a blank or a canvas resize as motion.
  const canvas = await stage.locator("canvas").elementHandle(), frame = await canvas.ownerFrame();
  const probe = await canvas.evaluateHandle(c => ({ c, samples:0, painted:0 }));
  try {
    await frame.waitForFunction(state => {
      const { c } = state, image = c.getContext("2d").getImageData(0, 0, c.width, c.height);
      state.samples++;
      if (!image.data.some((v, i) => i % 4 === 3 && v)) return false;
      state.painted++;
      const first = state.first;
      if (!first || first.width !== image.width || first.height !== image.height) {
        state.first = image;
        return false;
      }
      return image.data.some((v, i) => v !== first.data[i]);
    }, probe, { timeout:5000 });
  } catch (error) {
    if (!(error instanceof playwright.errors.TimeoutError)) throw error;
    const detail = await probe.evaluate(({ c, samples, painted }) =>
      `${c.width}×${c.height}, ${painted}/${samples} non-blank samples, ${c.parentElement?.querySelector("button")?.ariaLabel}`);
    assert.fail(clip + " did not show two different pictures: " + detail);
  } finally { await probe.dispose(); await canvas.dispose(); }
}
function checkArt(asked) {
  const request = asked.find(a => said(a).includes("walk to the flag"));
  assert.match(said(request), /art\.model: .*Rest bounds XYZ min .*max .*"walk" \(1 s, loop\)/);
  assert.match(said(request), /window\.artInfo/);
  assert.match(said(request), /art\.image: .*"bounce" row 0, 4 frames, 0.5 s, loop/);
  assert.match(said(request), /kitSprite/);
  assert.doesNotMatch(JSON.stringify(request), /data:model|window\.drawing|window\.sculpture/);
}
/** The app shows its finished steps: here the ball and the game. */
async function craftInApp(app, page, asked) {
  await app.locator("#app-run").click();
  await app.locator("[data-gameplay]").waitFor({ timeout:120000 }).catch(async () => { throw Error("no game: " + (await app.locator("body").innerText()).slice(0, 900)); });
  checkArt(asked);
  await moves(app.locator('[data-node="ball"] [data-craftstage]'), "bounce");
  await app.locator("[data-gameplay]").click();
  const frame = app.frameLocator('[data-node="g"] iframe');
  await win(page, frame);
  assert.equal(await frame.locator("canvas").evaluate(async () => {
    const { model, image } = window.artInfo;
    const walk = model.clips.find((clip) => clip.name === "walk");
    if (!walk?.loop || walk.seconds !== 1 || model.min.length !== 3 || model.max[1] <= model.floor ||
        image.sprite.clips[0].seconds !== .5 || image.sprite.cell[0] !== 64 || !image.palette.length) return false;
    const sprite = kitSprite(window.art.image), canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
    await sprite.ready;
    function draw(time) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      sprite.draw(ctx, "bounce", time, 0, 0);
      return canvas.toDataURL();
    }
    return draw(0) !== draw(.125);
  }), true, "the game can read bounds and clip timing and draw different frames of the sheet");
  const download = await saveGame(page, app);
  const html = readFileSync(await download.path(), "utf8");
  for (const id of ["nanoodle-files", "nanoodle-info", "nanoodle-sprite"]) {
    const block = await frame.locator("#" + id).textContent();
    assert.ok(block && html.includes(block), "the saved game kept " + id + " intact");
  }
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

async function open(path, { graph:shown = graph, answer, locale = "en-US", key=true } = {}) {
  const context = await browser.newContext({ viewport:{ width:1280, height:900 }, locale }), asked = [], errors = [];
  if (key) await context.addInitScript(() => { if (window.top === window) localStorage.ngpt_key = "offline-key"; });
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

async function saveGame(page, scope) {
  const [saved] = await Promise.all([
    page.waitForEvent("download", { timeout:30000 }),
    scope.getByRole("button", { name:/save game/i }).click({ timeout:30000 }),
  ]);
  assert.match(saved.suggestedFilename(), /\.html$/);
  assert.equal(await saved.failure(), null);
  assert.match(readFileSync(await saved.path(), "utf8"), /default-src 'none'[\s\S]*window\.game/);
  return saved;
}

// Train Network: a scripted program makes the examples, the network really learns, and a game draws with it.
const FIRE = readFileSync(join(ROOT, "scripts/fixtures/small-training.js"), "utf8");
const trainGraph = { v:1, nodes:[
  { id:"t", type:"trainnet", x:40, y:40, w:400, fields:{ model:MODEL, prompt:"flames of a camp fire", training:"quick", rounds:"0" } },
  { id:"g", type:"game", x:560, y:40, fields:{ model:MODEL, prompt:"walk to the flag", rounds:"0" } },
], links:[{ id:"w", from:{ node:"t", port:"network" }, to:{ node:"g", port:"trained" } }] };
const burning = [["function draw() { world();", "const fire = kitNetwork.trained.make({ seed: 3, height: .8 });\nfunction draw() { world(); x.drawImage(fire.picture(t % 1), 300, 150, 60, 60);"]]
  .reduce((page, [a, b]) => { assert.ok(page.includes(a), a); return page.replace(a, () => b); }, GOOD);
const trainAnswer = body => said(body).includes("flames of a camp fire") ? "```js\n" + FIRE + "\n```" : "```html\n" + burning + "\n```";
/** The preview is a page of its own. It moves, has a slider for each trait and fits into its frame. */
async function checkPreview(stage) {
  const frame = stage.frameLocator("iframe");
  await frame.locator("#view").waitFor({ timeout:30000 });
  await stage.scrollIntoViewIfNeeded();
  assert.equal(await frame.locator("#traits input").count(), 2, "a slider for each trait");
  const seen = await frame.locator("#view").evaluate(async view => {
    const shot = () => view.toDataURL(), wait = ms => new Promise(r => setTimeout(r, ms)), changes = async act => { const was = shot(); act?.(); for (let i = 0; i < 60; i++) { await wait(50); if (shot() !== was) return true; } return false; };
    const page = document.documentElement, all = [...document.querySelectorAll("canvas, input, button")].map(x => x.getBoundingClientRect());
    const out = { moves:await changes(), fits:page.scrollHeight <= innerHeight && page.scrollWidth <= innerWidth && all.every(b => b.width > 0 && b.left >= 0 && b.top >= 0 && b.right <= innerWidth + .5 && b.bottom <= innerHeight + .5), width:Math.round(all[0].width) };
    document.querySelector("#play").click(); await wait(500);
    out.rests = !await new Promise(r => { const was = shot(); setTimeout(() => r(shot() !== was), 300); });
    out.another = await changes(() => document.querySelector("#next").click());
    await wait(500);
    out.slides = await changes(() => { const knob = document.querySelector("#traits input"); knob.value = 100; knob.dispatchEvent(new Event("input")); });
    try { localStorage.length; out.sealed = false; } catch { out.sealed = true; }
    document.querySelector("#play").click();
    return out;
  });
  assert.ok(seen.width >= 200, "the picture is large enough to see: " + seen.width);
  assert.deepEqual({ ...seen, width:0 }, { moves:true, fits:true, width:0, rests:true, another:true, slides:true, sealed:true });
}
function checkTraining(asked) {
  assert.equal(asked.length, 2, "one program of examples and one game");
  const request = said(asked.find(a => said(a).includes("walk to the flag")));
  for (const words of ["kitNetwork.trained", "Camp fire", "embers to a tall blaze", "make({ seed"]) assert.ok(request.includes(words), "the Game model is told: " + words);
  assert.ok(!request.includes('"weights"') && request.length < 90000, "it gets the words, not the network");
}
async function trainInApp(app, page, asked) {
  await app.locator("#app-run").click();
  await app.locator("[data-gameplay]").waitFor({ timeout:80000 }).catch(async () => { throw Error("no game: " + (await app.locator("body").innerText()).slice(0, 900)); });
  checkTraining(asked);
  await app.locator("[data-gameplay]").click();
  const frame = app.frameLocator('[data-node="g"] iframe');
  await win(page, frame);
  assert.deepEqual(await frame.locator("canvas").first().evaluate(() => window.kitNetwork.trained.traits), ["height", "lean"]);
  await saveGame(page, app);
}

const tests = {
  async trainEditor() {
    const e = await open("/", { graph:trainGraph, answer:trainAnswer });
    await e.page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
    const card = e.page.locator('.node[data-id="t"]'), game = e.page.locator('.node[data-id="g"]');
    const files = []; e.page.on("worker", w => files.push(w.url()));
    // Each change counts: a stage can be over in a few milliseconds here.
    const told = card.evaluate(el => new Promise(done => { const seen = new Set(), watch = new MutationObserver(() => {
      const live = el.querySelector(".nn-live"); if (live) seen.add((live.querySelector(".nn-live-pics img") ? "PICTURE " : "") + live.innerText.replace(/\d+/g, "#").replace(/\s+/g, " "));
      if (["done", "error"].includes(el.dataset.status)) { watch.disconnect(); done([...seen]); }
    }); watch.observe(el, { subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:["data-status"] }); }));
    await game.locator('header [data-act="run"]').click();
    await e.page.evaluate(() => { const n = byId("t"); scale = 1; panX = 40 - n.x; panY = 20 - n.y; applyWorld(); redraw(); });
    await card.getByText(/Training · step [1-9]\d* of 40/).first().waitFor({ timeout:60000 });
    await card.locator(".nn-live-pics img").waitFor(); await e.shot("train-learning");
    await e.page.waitForFunction(() => ["done", "error"].includes(byId("t").el.dataset.status), null, { timeout:120000 });
    assert.equal(await e.page.evaluate(() => byId("t").el.dataset.status), "done", await card.innerText());
    const story = (await told).join("\n");
    for (const part of [/Writing the program that makes the examples · # lines/, /Checking the examples/, /PICTURE.*Making # examples/, /PICTURE.*Training · step # of # · #% of the way to the examples/, /Packing the network for games/]) assert.match(story, part, part + " is missing: " + story.slice(-1500));
    assert.ok(files.length && files.every(url => url === origin + "/vendor/trainnet-worker.js"), "the site's own worker file trains: " + files);
    assert.deepEqual(await e.page.evaluate(() => Object.entries(byId("t").out).map(([k, v]) => k + " " + v.slice(0, 15))), ["network {\"nanoodle\":\"tr", "preview data:text/html;", "image data:image/png;", "sheet data:image/png;", "guide Camp fire\nFlame", "report finished: every"]);
    await e.page.evaluate(() => { const n = byId("t"), stage = n.el.querySelector(".trainstage"); panX = 380 - n.x; panY += 140 - stage.getBoundingClientRect().top; applyWorld(); redraw(); });
    await checkPreview(card.locator(".trainstage"));
    assert.ok((await card.boundingBox()).width <= 401);
    await e.shot("train-result");
    await card.locator("[data-trainuse] summary").click();
    assert.match(await card.locator("[data-trainuse] pre").innerText(), /kitNetwork\.trained[\s\S]*one\.picture/);
    const [net] = await Promise.all([e.page.waitForEvent("download"), card.getByRole("button", { name:/save network/i }).click()]);
    assert.equal(JSON.parse(readFileSync(await net.path(), "utf8")).title, "Camp fire");
    await e.page.waitForFunction(() => ["done", "error"].includes(byId("g").el.dataset.status), null, { timeout:120000 });
    assert.match(await game.locator(".gamestate").innerText(), /^Finished\./);
    checkTraining(e.asked);
    await e.page.evaluate(() => { const n = byId("g"); panX = 60 - n.x; panY = 20 - n.y; applyWorld(); redraw(); });
    await game.getByRole("button", { name:"Play" }).click();
    await win(e.page, game.frameLocator(".gamestage iframe"));
    await e.shot("train-game");
    // The Network slots: each trained network takes one of four, and a Game accepts no fifth.
    assert.deepEqual(await e.page.evaluate(() => {
      const g = byId("g"), made = [1, 2, 3, 4].map(i => addNode("trainnet", -900, i * 500)), took = made.map(n => connect(n.id, "network", "g", "network"));
      const ports = graph.links.filter(l => l.to.node === "g").map(l => l.to.port), again = connect("t", "network", made[0].id, "network"), wrong = connect("t", "preview", "g", "game"), rows = [...g.el.querySelectorAll(".network-inputs .port")].map(p => p.dataset.port);
      return { took, ports, again, wrong, rows };
    }), { took:[true, true, true, false], ports:["trained", "trained2", "trained3", "trained4"], again:true, wrong:false, rows:["trained", "trained2", "trained3", "trained4", "network"] });
    assert.deepEqual(e.errors, []); await e.close();
    return "a network learns in the editor, shows itself in its card, and a game is built with it, won and saved";
  },
  async trainApp() {
    const shown = { ...trainGraph, nodes:[...trainGraph.nodes, { id:"alone", type:"trainnet", x:560, y:900, fields:{ ...trainGraph.nodes[0].fields } }] };
    const e = await open("/play", { graph:shown, answer:trainAnswer }), app = e.page.frameLocator("#appframe");
    await app.locator("#app-run").click();
    await app.locator("[data-gameplay]").waitFor({ timeout:200000 }).catch(async () => { throw Error("no game: " + (await app.locator("body").innerText()).slice(0, 900)); });
    await app.locator('[data-node="alone"] [data-trainstage]').waitFor({ timeout:120000 });
    await checkPreview(app.locator('[data-node="alone"] [data-trainstage]'));
    await e.shot("train-app");
    await app.locator("[data-gameplay]").click();
    await win(e.page, app.frameLocator('[data-node="g"] iframe'));
    assert.deepEqual(e.errors, []); await e.close();
    return "a network learns in an app, shows itself and plays in its game";
  },
  async trainFile() {
    const e = await open("/play", { graph:trainGraph, answer:trainAnswer });
    await e.page.frameLocator("#appframe").locator("#app-run").waitFor();
    const [download] = await Promise.all([e.page.waitForEvent("download"), e.page.locator("#export").click()]);
    const path = await download.path().then(from => { const to = from + ".html"; copyFileSync(from, to); return to; });
    await e.context.route(url => url.origin === origin, r => { e.errors.push("the file asked the site for " + r.request().url()); return r.abort(); });
    const page = await e.context.newPage(); page.on("pageerror", x => { if (!/sandboxed/.test(x.message)) e.errors.push(x.message); });
    await page.goto(pathToFileURL(path).href);
    await trainInApp(page, page, e.asked);
    assert.deepEqual(e.errors, []); await e.close();
    return "a network learns in a downloaded app and plays in its game";
  },
  async networks() {
    const kinds = ["collision","effects","steering"], styles = ["stone","dust","orbit"];
    const net = kinds.map((id,i)=>({id,type:id+"net",x:20,y:40+i*640,fields:{style:styles[i],seed:String(10+i)}}));
    const links = kinds.map(id=>({id:"wire-"+id,from:{node:id,port:"network"},to:{node:"g",port:id}}));
    const build = { ...graph.nodes[0], x:460, fields:{ ...graph.nodes[0].fields, rounds:"0" } };
    // Both internal playtests and the visitor's page need real network calls.
    const reply = GOOD.replace("function draw() { world();", `function draw() { world();\nconst hit = kitNetwork.collision({x:400,y:190,r:12,vx:190}, {x:422,y:190,r:11,mass:0});
const burst = kitNetwork.effects(hit);
const steer = kitNetwork.steering({x:10,y:30},{x:90,y:30});
if (!(hit.impulse > 0 && burst.length > 0 && Number.isFinite(steer.vx))) throw Error("network result");
x.fillRect(30+steer.vx,160+steer.vy,4,4);`).replace("hero(p.x, p.y, t * 12);", `hero(p.x, p.y, t * 12);
for(const dot of burst){x.fillStyle=dot.color; x.fillRect(dot.x+dot.vx*.1,dot.y+dot.vy*.1,3,3);}`);
    for(const path of ["/","/play"]){
      const e = await open(path,{graph:{v:1,nodes:[...net,build],links}, answer:()=>reply});
      const editor = path==="/", scope = editor ? e.page.locator('.node[data-id="g"]') : e.page.frameLocator("#appframe");
      if(editor) await e.page.locator('#emptycanvas[data-ready="1"]').waitFor({state:"attached"});
      await scope.locator(editor ? 'header [data-act="run"]' : '#app-run').click();
      const play = scope.locator(editor ? "[data-play]" : "[data-gameplay]");
      await play.waitFor({timeout:90000}).catch(async()=>{ throw Error("no game: "+await scope.locator(editor ? ".result" : "#app-status").innerText()); });
      assert.equal(e.asked.length,1);
      const request = said(e.asked[0]);
      for(const kind of kinds) assert.ok(request.includes("kitNetwork."+kind),"Game build omitted "+kind);
      assert.doesNotMatch(request,/data:text\/html|data:application\/octet-stream/);
      if(editor){
        assert.match(await scope.locator(".gamestate").innerText(),/^Finished\./);
        await e.shot("networks-fit");
        // The resize grip keeps a large hit area even at fit zoom. Check all
        // four save actions there, before zooming in to play.
        const buttons = e.page.locator(".node .result .acts :is([data-network-save],[data-dl])");
        assert.equal(await buttons.count(),4);
        for(const button of await buttons.all()){
          await button.click({trial:true,timeout:5000});
        }
        const [recipe] = await Promise.all([
          e.page.waitForEvent("download"),
          e.page.locator('.node[data-id="collision"] [data-network-save]').click(),
        ]);
        assert.equal(recipe.suggestedFilename(),"collisionnet.json");
        assert.deepEqual(JSON.parse(readFileSync(await recipe.path(),"utf8")),
          {version:1,kind:"collision",style:"stone",strength:70,seed:10});
        await play.hover();
        const oldWidth = (await scope.boundingBox()).width;
        for(let i=0;i<10;i++) await e.page.mouse.wheel(0,-90);
        await e.page.waitForFunction(w=>byId("g").el.getBoundingClientRect().width>w*1.6,oldWidth);
        await e.shot("networks-play");
      }
      await play.click();
      const frame = scope.frameLocator(editor ? ".gamestage iframe" : "#app-output iframe");
      const check = async (host,effect="dust")=>assert.deepEqual(await host.locator("canvas").evaluate(()=>
        Object.fromEntries(Object.entries(window.kitNetwork.settings).map(([k,v])=>[k,[v.style,v.seed]]))),
        {collision:["stone",10],effects:[effect,11],steering:["orbit",12]});
      await check(frame);
      const file = await saveGame(e.page,scope);
      const copy = await file.path().then(from=>{ const to=from+".html"; copyFileSync(from,to); return to; });
      const standalone = await e.context.newPage();
      await standalone.goto(pathToFileURL(copy).href);
      await check(standalone);
      if(editor){
        await standalone.close();
        await e.page.bringToFront();
        const run = ()=>e.page.evaluate(()=>runGroup(["g"]));
        const current = ()=>e.page.evaluate(()=>["collision","effects","steering","g"].map(id=>resultStands(byId(id))));
        await run();
        assert.equal(e.asked.length,1,"Running the same graph reuses the finished game");
        assert.deepEqual(await current(),[true,true,true,true]);
        await e.page.locator('.node[data-id="effects"] [data-f="style"]').selectOption("bloom");
        assert.deepEqual(await current(),[true,false,true,false],"Changing one recipe invalidates just that card and Game");
        await run();
        assert.equal(e.asked.length,2,"The new effect requires exactly one new Game build");
        assert.deepEqual(await current(),[true,true,true,true]);
        await play.click();
        await check(frame,"bloom");
      }
      assert.deepEqual(e.errors,[]); await e.close();
    }
    return "collision, effects and steering reach a Game build, playtest and saved game from editor and app";
  },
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
    await saveGame(e.page, card);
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
    const game = await saveGame(e.page, app);
    assert.equal(new URL(game.url()).protocol, "blob:", "Firefox and WebKit ignore data: downloads in the sandbox");
    assert.deepEqual(e.errors, []); await e.close();
    return "built, repaired, won and saved in an app";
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
    const probe = await browser.newPage();
    const [webm, mp4] = await probe.evaluate(() => ["video/webm; codecs=vp8", 'video/mp4; codecs="avc1.42E01E"'].map(type => document.createElement("video").canPlayType(type)));
    await probe.close();
    const clips = [webm ? "clip.webm" : "overlay-below.mp4", mp4 ? "overlay-below.mp4" : "clip.webm"].map(file => join(ROOT, "scripts/fixtures", file));
    const films = clips.map(file => "data:video/" + extname(file).slice(1) + ";base64," + readFileSync(file).toString("base64"));
    const shown = { v:1, nodes:[...["a", "b"].map((id, i) => ({ id, type:"vupload", x:40, y:40 + 400 * i, fields:{ video:films[i] } })), { ...graph.nodes[0], x:520 }], links:["a", "b"].map((id, i) => ({ id:"l" + i, from:{ node:id, port:"video" }, to:{ node:"g", port:"vid" + (i + 1) } })) };
    const game = [["if (art.image) x.drawImage(art.image, 400, 40, 80, 80);", "x.drawImage(back.picture, 0, 0, 960, 540); x.drawImage(screen.picture, 400, 40, 160, 90);"], ["let scene = ", "const back = kitVideo(window.art.video).play({ loop:true, sound:false }), screen = kitVideo(window.art.video2).play({ loop:true, sound:false }); let scene = "],
      ['if (name !== "audio")', 'if (!/^(audio|video)/.test(name))'], ["({ scene,", "({ film:back.time, scene,"]].reduce((page, [a, b]) => { assert.ok(page.includes(a), a); return page.replace(a, () => b); }, GOOD);
    const told = async ({ page, asked }) => {
      assert.equal(asked.length, 1, said(asked.at(-1)).slice(-900));
      const parts = asked[0].messages.at(-1).content;
      assert.match(parts[0].text, /art\.video: [\s\S]*art\.video2: /);
      assert.doesNotMatch(JSON.stringify(asked), /data:video\//, "the full video stays with the game");
      const sheets = parts.filter(p => p.type === "image_url");
      assert.equal(sheets.length, 2, "one sheet of stills for each clip");
      if (webm) {
        // clip.webm changes color along the bottom. Compare the first and
        // last picture without the timestamps or the borders of their tiles.
        const movement = await page.evaluate(async src => {
          const image = new Image(); image.src = src; await image.decode();
          const c = document.createElement("canvas"); c.width = image.width; c.height = image.height;
          const ctx = c.getContext("2d"); ctx.drawImage(image, 0, 0);
          const w = c.width / 3, h = c.height / 2;
          const first = ctx.getImageData(4, 26, w-8, h-30).data;
          const last = ctx.getImageData(2*w+4, h+26, w-8, h-30).data;
          return first.reduce((delta, value, i) => delta + Math.abs(value - last[i]), 0) / first.length;
        }, sheets[0].image_url.url);
        assert.ok(movement > 3, "Game shows the motion in the WebM clip");
      }
      if (!mp4) return;
      // overlay-below has a binary frame number along its top edge. Read the
      // actual sheet in the model request to catch a repeated green picture.
      const frames = await page.evaluate(async src => {
        const image = new Image(); image.src = src; await image.decode();
        const c = document.createElement("canvas"); c.width = image.width; c.height = image.height;
        const ctx = c.getContext("2d"); ctx.drawImage(image, 0, 0);
        return Array.from({ length:6 }, (_, i) => {
          let number = 0;
          for (let bit = 0; bit < 6; bit++) {
            const x = (i % 3 + (bit + 0.5) / 8) * c.width / 3, y = (Math.floor(i / 3) + 0.2) * c.height / 2;
            if (ctx.getImageData(x, y, 1, 1).data[0] > 127) number |= 1 << bit;
          }
          return number;
        });
      }, sheets[1].image_url.url);
      assert.deepEqual(frames, [0, 6, 13, 20, 27, 33], "Game shows the motion in the second clip");
    };
    const runs = async (page, frame) => {
      const canvas = frame.locator("canvas");
      await canvas.waitFor();
      assert.ok(await canvas.evaluate((_, films) => ["video", "video2"].every((name, i) => {
        const v = window.artInfo[name];
        return window.art[name].split(",")[1] === films[i].split(",")[1] && v.seconds > 0 &&
          v.samples === 16 && !v.stills && Array.isArray(v.changes) &&
          v.changes.every(([t, size]) => t >= 0 && t <= v.seconds && size > 0 && size <= 1);
      }), films), "original movies and sampled change times survive in the game");
      const all = new Set();
      for (let i = 0; i < 6; i++) {
        all.add(await canvas.evaluate(() => window.game.state().film));
        await page.waitForTimeout(150);
      }
      assert.ok(all.size > 2, "the film runs: " + [...all]);
    };
    const e = await open("/", { graph:shown, answer:() => "```html\n" + game + "\n```" }), card = e.page.locator('.node[data-id="g"]');
    await e.page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
    assert.deepEqual(await e.page.evaluate(() => [...byId("g").el.querySelectorAll('.port[data-dir="in"][data-ptype="video"]')].filter(p => p.offsetParent).map(p => p.dataset.port)), ["vid1", "vid2", "vid3"], "one free video port follows the wired ones");
    await card.locator('header [data-act="run"]').click();
    await e.page.waitForFunction(() => ["done", "error"].includes(byId("g").el.dataset.status), null, { timeout:120000 });
    assert.equal(await e.page.evaluate(() => byId("g").el.dataset.status), "done", await card.innerText()); await told(e);
    await e.page.evaluate(() => { const n = byId("g"); scale = 1; panX = 60 - n.x; panY = 20 - n.y; applyWorld(); redraw(); });
    await card.getByRole("button", { name:"Play" }).click(); await runs(e.page, card.frameLocator(".gamestage iframe")); await win(e.page, card.frameLocator(".gamestage iframe")); await e.shot("videos-editor");
    assert.deepEqual(e.errors, []); await e.close();
    const o = await open("/play", { graph:shown, answer:() => "```html\n" + game + "\n```" }), app = o.page.frameLocator("#appframe"), files = app.locator('input[type="file"]');
    await files.nth(1).waitFor({ state:"attached" }); for (const i of [0, 1]) await files.nth(i).setInputFiles(clips[i]); // a visitor brings the clips
    await app.locator("#app-run").click(); await app.getByRole("button", { name:"Play" }).waitFor({ timeout:120000 }).catch(async () => { throw Error("no game: " + (await app.locator("body").innerText()).slice(0, 600)); });
    await told(o); await app.getByRole("button", { name:"Play" }).click(); await runs(o.page, app.frameLocator("iframe")); await win(o.page, app.frameLocator("iframe")); await o.shot("videos-app");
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
    await saveGame(page, page);
    assert.deepEqual(e.errors, []); await e.close();
    return "built, repaired, won and saved in a downloaded app";
  },
  async animatedEditor() {
    const e = await open("/", animated(true)), card = e.page.locator('.node[data-id="a"]');
    if (await e.page.locator("#hintx").isVisible()) await e.page.locator("#hintx").click();
    await e.page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
    const loop = card.locator('[data-f="loop"]');
    for (const name of ["prompt", "clip", "duration", "loop"]) assert.equal(await card.locator('.port[data-dir="in"][data-port="' + name + '"]').count(), 1);
    assert.ok(await loop.isChecked(), "the default is a loop");
    await loop.uncheck();
    assert.equal(await e.page.evaluate(() => byId("a").fields.loop), false);
    await e.page.evaluate(() => { scale = .79; panX = 195; panY = -48; applyWorld(); redraw(); return runGroup(["b", "a"]); });
    await e.page.waitForFunction(() => ["done", "error"].includes(byId("a").el.dataset.status), null, { timeout:80000 });
    assert.equal(await card.getAttribute("data-status"), "done", await card.innerText());
    assert.equal(e.asked.length, 2, "one call to build and one for the animation");
    assert.match(said(e.asked[1]), /Play once/);
    assert.doesNotMatch(said(e.asked[1]), /data:model|window\.sculpture/);
    const stage = card.locator(".craftstage"), play = stage.getByRole("button", { name:"Play" });
    await play.waitFor({ timeout:15000 });
    assert.deepEqual(await stage.locator("select option").allTextContents(), ["Bow", "walk"]);
    await e.shot("animated-editor");
    const last = () => stage.locator("canvas").evaluate(c => c.toDataURL());
    const still = await last(); await e.page.waitForTimeout(400);
    assert.ok(still === await last(), "holds the last pose");
    // Observe the replay on animation frames. A single check after a fixed delay
    // can see the same held pose on either side of a short clip under load.
    await Promise.all([
      e.page.waitForFunction(({ view, still }) => view.querySelector('button[aria-label="pause"]') &&
        view.querySelector("canvas").toDataURL() !== still, { view:await stage.elementHandle(), still }, { timeout:15000 }),
      play.click(),
    ]);
    await play.waitFor({ timeout:15000 });
    assert.ok(still === await last(), "replay returns to the held pose");
    await stage.locator("select").selectOption("walk");
    await moves(stage, "Bow", "walk");
    const [saved] = await Promise.all([e.page.waitForEvent("download"), card.locator(".acts").getByRole("button", { name:"⬇ save", exact:true }).click()]);
    const glb = readFileSync(await saved.path()), doc = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
    assert.deepEqual(doc.animations.map(c => c.name), ["Bow", "walk"]);
    assert.equal(doc.animations[0].extras.loop, false);
    const render = await e.page.evaluate(() => {
      const start = byId("a").el.querySelector('.port[data-dir="out"][data-ptype="model3d"]');
      quickSpawn("render3d", 990, 60, "out", "model3d", start);
      const next = graph.nodes.find(n => n.type==="render3d");
      return [graph.links.some(l => l.from.node==="a" && l.to.node===next.id && l.to.port==="model"), next.fields.mode, next.fields.duration, next.fields.turntable];
    });
    assert.deepEqual(render, [true, "video", "1", "0"]);
    // Make both deliverables from the finished clip. Extra time at the
    // end of the film distinguishes a held bow from a second cycle.
    const ids = await e.page.evaluate(() => {
      const start = byId("a").el.querySelector('.port[data-dir="out"][data-ptype="model3d"]');
      quickSpawn("slice-3d", 990, 620, "out", "model3d", start);
      const film = graph.nodes.find(n => n.type==="render3d"), stack = graph.nodes.find(n => n.type==="slice-3d");
      Object.assign(film.fields, { width:128, height:128, fps:8, duration:1.75 });
      Object.assign(stack.fields, { resolution:24, slices:16, palette:0 });
      return [film.id, stack.id];
    });
    await e.page.evaluate(ids => runGroup(ids), ids);
    await e.page.waitForFunction(ids => ids.every(id => ["done", "error"].includes(byId(id).el.dataset.status)), ids, { timeout:80000 });
    const { poses, video, problems } = await e.page.evaluate(([film, stack]) => ({
      poses:byId(stack).out?.layout, video:!!byId(film).out?.video,
      problems:[film, stack].map(id => byId(id).el.innerText).join("\n"),
    }), ids);
    assert.equal(e.asked.length, 2, "the local steps reuse the finished model");
    assert.ok(poses, problems);
    const { animation } = JSON.parse(poses);
    assert.equal(animation.clip, "Bow");
    assert.equal(animation.loop, false);
    assert.equal(animation.times.length, 12);
    assert.equal(animation.times.at(-1), 1);
    if (!video) assert.match(problems, /cannot encode Render 3D MP4|cannot encode H\.264/);
    else {
      const [movement, drift] = await e.page.evaluate(async id => {
        const v = document.createElement("video"), c = document.createElement("canvas");
        c.width = c.height = 128;
        const ctx = c.getContext("2d", { willReadFrequently:true });
        const read = event => new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error("Video never reached " + event)), 15000);
          v.addEventListener(event, () => { clearTimeout(timer); resolve(); }, { once:true });
          v.onerror = () => { clearTimeout(timer); reject(Error(v.error.message)); };
        });
        const loaded = read("loadeddata");
        v.src = byId(id).out.video;
        await loaded;
        const frame = async t => {
          const ready = read("seeked");
          v.currentTime = t;
          await ready;
          ctx.drawImage(v, 0, 0);
          return ctx.getImageData(0, 0, 128, 128).data;
        };
        const start = await frame(.0625), end = await frame(1.0625), held = await frame(1.6875);
        const difference = a => a.reduce((sum, v, i) => sum + Math.abs(v - end[i]), 0) / a.length;
        return [difference(start), difference(held)];
      }, ids[0]);
      assert.ok(movement > 1 && drift < movement / 8, JSON.stringify({ movement, drift }));
    }
    assert.deepEqual(e.errors, []); await e.close();
    return "Animated adds, holds, replays, saves and slices a one-shot clip" +
      (video ? " and the MP4 holds its final pose" : " (H.264 unavailable)");
  },
  async animatedWires() {
    const job = animated(true);
    for (const [i, [port, value]] of [["clip", "Take a bow"], ["duration", "1.75"], ["loop", "off"]].entries()) {
      const id = "source" + i;
      job.graph.nodes.push({ id, x:82, y:660 + 280*i, type:"choice", fields:{ options:"other\n" + value, selected:value } });
      job.graph.links.push({ id, from:{ node:id, port:"text" }, to:{ node:"a", port } });
    }
    const e = await open("/", job), card = e.page.locator('.node[data-id="a"]');
    await e.page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
    for (const key of ["clip", "duration", "loop"]) {
      const input = card.locator('[data-f="' + key + '"]');
      assert.ok(await input.isDisabled(), key + " is driven by its wire");
      assert.ok(!await input.isVisible(), key + " is replaced by its source");
    }
    await e.page.evaluate(() => runGroup(graph.nodes.map(n => n.id)));
    await e.page.waitForFunction(() => ["done", "error"].includes(byId("a").el.dataset.status), null, { timeout:80000 });
    assert.equal(await card.getAttribute("data-status"), "done", await card.innerText());
    assert.match(said(e.asked.at(-1)), /Play once/);
    assert.match(said(e.asked.at(-1)), /1\.75 seconds/);
    assert.match(await e.page.evaluate(() => byId("a").out.report), /Take a bow, 1\.75 s, plays once/);
    const length = await e.page.evaluate(() => {
      const start = byId("a").el.querySelector('.port[data-dir="out"][data-ptype="model3d"]');
      quickSpawn("render3d", 990, 60, "out", "model3d", start);
      for (let i=0; i<3; i++) removeNode("source" + i);
      return graph.nodes.find(n => n.type==="render3d").fields.duration;
    });
    assert.equal(length, "1.75", "the new movie takes its length from the wire");
    assert.ok(await card.locator('[data-f="loop"]').isChecked(), "disconnecting restores Loop");
    assert.equal(await card.locator('[data-f="duration"]').inputValue(), "1");
    assert.equal(await card.locator('[data-f="clip"]').inputValue(), "Bow");
    assert.deepEqual(e.errors, []); await e.close();
    return "Choice wires set the name, duration and Loop without changing the saved controls";
  },
  async animatedExample() {
    const example = JSON.parse(readFileSync(join(ROOT, "examples/motion/animate-a-knight.noodle-graph.json"), "utf8"));
    example.nodes[1].fields.model = MODEL;
    const e = await open("/", { graph:example, answer:() => knightBow() });
    const card = e.page.locator('.node[data-id="bow"]'), stage = card.locator(".craftstage");
    const source = example.nodes[0].fields.url, parts = ["Courtly bow", "idle", "walk", "attack", "cheer"];
    await e.page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
    if (await e.page.locator("#hintx").isVisible()) await e.page.locator("#hintx").click();
    assert.equal(await e.page.locator("[data-mesh-link]").inputValue(), source);
    await e.page.evaluate(() => { scale = .81; panX = 270; panY = -6; applyWorld(); redraw(); });
    await moves(stage, ...parts);
    assert.equal(e.asked.length, 0, "the bundled sample plays for free");
    const sample = await e.page.evaluate(() => byId("bow").out?.model);
    assert.ok(!sample, "a sample never substitutes for a requested edit");
    await e.shot("animated-example");
    await e.context.route(source, r => r.fulfill({ contentType:"model/gltf-binary", headers:{ "access-control-allow-origin":"*" },
      body:readFileSync(join(ROOT, "examples/gallery/build-a-3d-game/knight.glb")) }));
    await e.page.evaluate(() => runGroup(["knight", "bow"]));
    await e.page.waitForFunction(() => ["done", "error"].includes(byId("bow").el.dataset.status), null, { timeout:80000 });
    assert.equal(await card.getAttribute("data-status"), "done", await card.innerText());
    assert.equal(e.asked.length, 1);
    assert.match(said(e.asked[0]), /n39 .*"plume"/);
    assert.doesNotMatch(said(e.asked[0]), /https:\/\/nanoodle.com\/examples\/|data:model|window\.sculpture/);
    await moves(stage, ...parts);
    const output = await e.page.evaluate(() => byId("bow").out.model);
    const bytes = Buffer.from(output.split(",")[1], "base64");
    assert.ok(bytes.equals(readFileSync(join(ROOT, example.nodes[1].fields.sample))), "the example matches the published GLB");
    await e.shot("animated-knight");
    assert.deepEqual(e.errors, []); await e.close();
    return "the knight sample previews without a request and the saved workflow produces the same GLB";
  },
  async animatedFile() {
    const e = await open("/play", animated(true));
    await e.page.frameLocator("#appframe").locator("#app-run").waitFor();
    const [download] = await Promise.all([e.page.waitForEvent("download"), e.page.locator("#export").click()]);
    const path = await download.path().then(from => { const to = from + ".html"; copyFileSync(from, to); return to; });
    await e.context.route(url => url.origin === origin, r => { e.errors.push("the file asked the site for " + r.request().url()); return r.abort(); });
    const page = await e.context.newPage(); page.on("pageerror", x => { if (!/sandboxed/.test(x.message)) e.errors.push(x.message); });
    await page.goto(pathToFileURL(path).href);
    const settings = page.locator("summary").filter({ hasText:"Optional settings" });
    const loop = page.locator("label.setbool").filter({ hasText:"Loop" }).locator("input");
    if (!await loop.isVisible()) await settings.click();
    assert.ok(await loop.isChecked(), "the downloaded app defaults to looping");
    await loop.uncheck();
    await loop.check();
    await page.locator("#app-run").click();
    // Re-running keeps previous previews on the results shelf.
    const stage = page.locator('.nd-latest[data-node="a"] [data-craftstage]');
    await stage.waitFor({ timeout:80000 }).catch(async () => { throw Error("no Animated result: " + (await page.locator("body").innerText()).slice(0, 650)); });
    await moves(stage, "Bow", "walk");
    assert.match(said(e.asked.at(-1)), /Loop seamlessly/);
    await page.waitForTimeout(1150);
    await stage.getByRole("button", { name:"pause" }).waitFor();
    await loop.uncheck();
    await page.locator("#app-run").click();
    await stage.locator("canvas").waitFor({ timeout:80000 }).catch(async () => { throw Error("second run: " + (await page.locator("body").innerText()).slice(-800)); });
    await stage.scrollIntoViewIfNeeded();
    assert.match(said(e.asked.at(-1)), /Play once/);
    await stage.getByRole("button", { name:"Play", exact:true }).waitFor({ timeout:20000 });
    assert.deepEqual(e.errors, []); await e.close();
    return "a downloaded app animates with bundled Patchling, then re-runs with Loop off";
  },
  async goblin() {
    const card = (id,type,y) => ({ id,type,x:500,y,w:390,fields:type==="moveset"?{moves:"All",take:"1",speed:"1"}:{model:MODEL} });
    const e = await open("/", {key:false, graph:{v:1,nodes:[card("clips","moveset",35),card("fit","skeleton",800)],links:[]}});
    try {
      const page=e.page;
      await page.locator('#emptycanvas[data-ready="1"]').waitFor({state:"attached"});
      for(const id of ["clips","fit"]){
        const button=page.locator('.node[data-id="'+id+'"] [data-bracken]');
        await button.evaluate(b=>b.click());
        await page.waitForFunction(id=>graph.links.some(l=>l.to.node===id&&l.to.port==="mesh"),id,{timeout:20000});
        assert.equal(await button.isVisible(),false);
        const name=await page.evaluate(id=>byId(graph.links.find(l=>l.to.node===id).from.node)._glbName,id);
        assert.equal(name,id==="fit"?"bracken.glb":"bracken-skeleton.glb");
      }
      // No API key is set. Loading the examples must never run a fit.
      await page.evaluate(()=>runGroup([graph.links.find(l=>l.to.node==="clips").from.node,"clips"]));
      await page.waitForFunction(()=>["error","done"].includes(byId("clips").el.dataset.status),null,{timeout:120000});
      assert.equal(await page.evaluate(()=>byId("clips").el.dataset.status),"done",await page.locator('.node[data-id="clips"]').innerText());
      assert.match(await page.evaluate(()=>byId("clips").out.report),/24 clips/);
      assert.deepEqual(e.asked,[]);
      assert.deepEqual(e.errors,[]);
      await e.shot("goblin");
      const clips=page.locator('.node[data-id="clips"]');
      await clips.locator('select[data-f="take"]').selectOption("0");
      // The user can interrupt the slowest export while motions are being
      // generated, then run the same card again with the original input.
      await clips.locator("[data-act=run]").evaluate(b=>b.click());
      const stopped=await page.waitForFunction(()=>{
        const n=byId("clips"), button=n.el.querySelector("[data-act=run]");
        if(!/\d+ of 192 motions locally/.test(n._runMsg||"") || !playBusy("clips")) return false;
        const message=n._runMsg;
        button.click();
        return message;
      },null,{polling:10,timeout:30000});
      assert.match(await stopped.jsonValue(),/of 192 motions/);
      await page.waitForFunction(()=>!playBusy("clips") && byId("clips").el.dataset.status==="idle",null,{timeout:30000});
      assert.match(await clips.innerText(),/stopped/i);
      assert.deepEqual(e.asked,[]);
      await page.evaluate(()=>runGroup([graph.links.find(l=>l.to.node==="clips").from.node,"clips"]));
      await page.waitForFunction(()=>byId("clips").out?.report?.includes("192 clips") || byId("clips").el.dataset.status==="error",null,{timeout:120000});
      assert.match(await page.evaluate(()=>byId("clips").out?.report),/192 clips · all 8 takes/);
      await clips.locator(".craftstage select").selectOption({label:"Walk 8"});
      assert.equal(await clips.locator(".craftstage select option").count(),192);
      assert.deepEqual(e.asked,[]);
      assert.deepEqual(e.errors,[]);
      return "sample goblin, stop and restart the local 192-clip export, no model calls";
    } finally { await e.close(); }
  },
  async localSkeleton() {
    // Build a portable, keyless player using the same graph a user can download.
    const graph = JSON.parse(readFileSync(join(ROOT,"examples/humanoid/fit-locally.noodle-graph.json"),"utf8"));
    const f = await open("/play",{graph});
    try {
      await f.page.frameLocator("#appframe").locator("#app-run").waitFor();
      const [file] = await Promise.all([f.page.waitForEvent("download"),f.page.locator("#export").click()]);
      const from=await file.path(), path=from+".html";
      copyFileSync(from,path);
      const ctx=await browser.newContext({ viewport:{width:1160,height:960} });
      try {
        const requested=[];
        await ctx.route(/^https?:/,r=>{requested.push(r.request().url().split("?")[0]);return r.abort();});
        const page=await ctx.newPage();
        page.on("pageerror",e=>{if(!/sandboxed/.test(e.message)) f.errors.push(e.message);});
        await page.goto(pathToFileURL(path).href);
        assert.equal(await page.locator("#app-title").innerText(),"Local Skeleton and Moveset");
        const take=page.locator('details.opt select').filter({has:page.locator("option",{hasText:"All 8 takes"})});
        assert.deepEqual(await take.locator("option").allTextContents(),["1","2","3","4","5","6","7","8","All 8 takes"]);
        await page.locator('input[type="file"][accept*="glb"]').first().setInputFiles(join(ROOT,"examples/humanoid/bracken.glb"));
        await page.locator("#app-run").click();
        const sel=page.locator('[data-node="clips"] [data-craftstage] select');
        await sel.waitFor({timeout:120000}).catch(async()=>{
          throw Error(f.errors.join("; ")+" "+(await page.locator("body").innerText()).slice(-1100));
        });
        const names = await sel.locator("option").allTextContents();
        assert.equal(names.length,24);
        for(const name of ["Idle","Walk","Run","Jump","Punch","Flinch"]) assert.ok(names.includes(name));
        await sel.selectOption({label:"Run"});
        if(shots) {
          await page.screenshot({path:join(shots,"local-skeleton.png"),fullPage:true});
          copyFileSync(path,join(shots,"Local-Skeleton.html"));
        }
        await page.locator("[data-open-lane]").first().click();
        const fit=page.locator('#noodle-steps [data-node="bones"]');
        await fit.waitFor();
        assert.match(await fit.innerText(),/Patchling fit from measurements/);
        assert.match(await fit.innerText(),/Local Skeleton/);
        const [rig] = await Promise.all([page.waitForEvent("download"),fit.locator(".dl").first().click()]);
        const bytes=readFileSync(await rig.path());
        assert.equal(bytes.readUInt32LE(0),0x46546c67);
        const skeleton=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
        assert.equal(skeleton.skins[0].joints.length,19);
        assert.equal(skeleton.animations?.length || 0,0);
        if(shots) await page.screenshot({path:join(shots,"local-steps.png")});
        await page.keyboard.press("Escape");
        await page.locator("details.opt > summary").click();
        await take.selectOption({label:"All 8 takes"});
        await page.locator("#app-run").click();
        const library=page.locator('#app-output [data-node="clips"] [data-craftstage] select').first();
        await page.waitForFunction(()=>[...document.querySelectorAll('#app-output [data-node="clips"] select')].some(s=>s.options.length===192),null,{timeout:180000});
        assert.equal(await library.locator("option").count(),192);
        await library.selectOption({label:"Run 8"});
        const card=page.locator('#app-output [data-node="clips"]').first();
        const [download]=await Promise.all([page.waitForEvent("download"),card.locator(".dlrow .dl").first().click()]);
        const full=readFileSync(await download.path());
        const animated=JSON.parse(full.subarray(20,20+full.readUInt32LE(12)).toString());
        assert.equal(animated.skins[0].joints.length,19);
        assert.equal(animated.animations.length,192);
        assert.equal(new Set(animated.animations.map(a=>a.name)).size,192);
        if(shots) await page.screenshot({path:join(shots,"local-catalog.png"),fullPage:true});
        assert.deepEqual(f.asked,[]);
        assert.deepEqual(requested,[]);
        assert.deepEqual(f.errors,[]);
      } finally { await ctx.close(); }
    } finally { await f.close(); }
    return "standing Bracken through Local Skeleton and downloads of the rig and the 192-clip catalog in an app with networking blocked";
  },

  async orchard() {
    // Export, close the creator and run the saved file with the network blocked.
    const graph = JSON.parse(readFileSync(join(ROOT,"examples/humanoid/orchard-takes.noodle-graph.json"),"utf8"));
    const tmp=shots || mkdtempSync(join(tmpdir(),"nanoodle-orchard-"));
    try {
      const f=await open("/play",{graph});
      const path=join(tmp,"Orchard-Takes.html");
      try {
        await f.page.frameLocator("#appframe").locator("#app-run").waitFor();
        const [file]=await Promise.all([f.page.waitForEvent("download"),f.page.locator("#export").click()]);
        copyFileSync(await file.path(),path);
        assert.deepEqual(f.asked,[]);
        assert.deepEqual(f.errors,[]);
      } finally { await f.close(); }
      const ctx=await browser.newContext({viewport:{width:1160,height:960}});
      try {
        const errors=[];
        await ctx.route(/^https?:/,r=>{errors.push(r.request().url().split("?")[0]);return r.abort();});
        const page=await ctx.newPage();
        page.on("pageerror",e=>{if(!/sandboxed/.test(e.message)) errors.push(e.message);});
        await page.goto(pathToFileURL(path).href);
        await page.locator('input[type="file"][accept*="glb"]').first().setInputFiles(join(ROOT,"examples/humanoid/bracken.glb"));
        await page.locator("#app-run").click();
        const card=page.locator('#app-output [data-node="clips"]').first();
        await card.locator("[data-craftstage] select").first().waitFor({timeout:180000}).catch(async()=>{
          throw Error(errors.join(", ")+" "+(await page.locator("body").innerText()).slice(-1100));
        });
        const [download]=await Promise.all([page.waitForEvent("download"),card.locator(".dlrow .dl").first().click()]);
        const bytes=readFileSync(await download.path());
        const glb=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString());
        const takes={Idle:5,Walk:3,Jump:7,Punch:4,Kick:7};
        assert.equal(glb.animations.length,24);
        assert.deepEqual(glb.animations.slice(0,6).map(c=>c.name),["Idle","Walk","Run","Jump","Punch","Kick"]);
        for (const clip of glb.animations) assert.equal(clip.extras.take,takes[clip.name] || 1);
        if(shots) await page.screenshot({path:join(shots,"orchard-picks.png"),fullPage:true});
        assert.deepEqual(errors,[]);
      } finally {
        await ctx.close();
      }
    } finally {
      if(!shots) rmSync(tmp,{force:true,recursive:true});
    }
    return "exported local character app keeps all five chosen takes in a single Moveset with no network requests";
  },

  async humanoid() {
    const node = (id,type,x,fields) => ({ id,type,x,y:45,w:374,fields });
    const mesh = (from,to) => ({id:from+"-"+to,from:{node:from,port:"model"},to:{node:to,port:"mesh"}});
    const source = node("body","mupload",30,{}), fit = node("bones","skeleton",440,{model:MODEL});
    const library = node("clips","moveset",900,{moves:"All",take:1,speed:1});
    const scene = node("g","game",1360,{model:MODEL,prompt:"walk to the flag"});
    const shown = {v:1,nodes:[source,fit,library,scene],links:[mesh("body","bones"),mesh("bones","clips"),mesh("clips","g")]};
    const edit = '--- a/motion.json\n+++ b/motion.json\n@@ -1 +1 @@\n-{"fit":null}\n+{"fit":{"facing":"+Z","hips":35,"shoulders":58,"neck":65,"wrists":34,"reach":24.3}}';
    const game = craftAnswers(in3d({clip:"Walk", sprite:false}));
    const e = await open("/", {graph:shown,answer:body=>said(body).includes("Measured candidate") ? edit : game(body)});
    const card = id => e.page.locator('.node[data-id="'+id+'"]');
    const check = async id=>{
      await e.page.waitForFunction(id=>["done","error"].includes(byId(id).el.dataset.status),id,{timeout:120000});
      const state = await card(id).evaluate(el=>[el.dataset.status,el.innerText.slice(-560)]);
      assert.equal(state[0],"done",state[1]);
    };
    try {
      await e.page.locator('#emptycanvas[data-ready="1"]').waitFor({state:"attached"});
      await e.page.evaluate(()=>{ scale=.78;panX=65;panY=98;applyWorld();redraw(); });
      await card("body").locator("input[data-upfile]").setInputFiles(join(ROOT,"examples/humanoid/bracken.glb"));
      await e.page.waitForFunction(()=>byId("body")._glbBytes || byId("body").fields.model);
      await card("clips").locator("[data-movepack]").selectOption("Starter");
      await card("clips").locator(".movecatalog summary").click();
      await card("clips").locator('[data-moveclip="Wave"]').click();
      assert.equal(await card("clips").locator("[data-movecount]").textContent(),"11 / 24");
      await card("clips").locator("[data-movepack]").selectOption("All");
      await card("clips").locator(".movecatalog summary").click();
      await card("clips").locator(".movetakes summary").click();
      await card("clips").locator("[data-orchard]").click();
      await card("clips").locator("[data-pickclip]").selectOption("Walk");
      assert.equal(await card("clips").locator("[data-picktake]").inputValue(),"3");
      await card("clips").locator("[data-picktake]").selectOption("2");
      assert.equal(await card("clips").locator('[data-f="moves"]').inputValue(),"All, Idle@5, Walk@2, Jump@7, Punch@4, Kick@7");
      await card("clips").locator("[data-clear-picks]").click();
      assert.equal(await card("clips").locator('[data-f="moves"]').inputValue(),"All");
      await card("clips").locator(".movetakes summary").click();
      await e.page.evaluate(()=>runGroup(["body","bones","clips"]));
      await check("bones");await check("clips");
      assert.equal(e.asked.length,1);
      assert.match(said(e.asked[0]),/measured candidate/i);
      assert.ok(!JSON.stringify(e.asked).includes("model/gltf-binary"),"the mesh stays out of the chat request");
      const stage = card("clips").locator(".craftstage");
      await stage.locator("select").waitFor({timeout:30000});
      const names = await stage.locator("select option").allTextContents();
      assert.equal(names.length,24);
      assert.ok(names.includes("Walk") && names.includes("Flinch"));
      await stage.locator("select").selectOption({label:"Walk"});
      await e.shot("humanoid");
      const [rig] = await Promise.all([e.page.waitForEvent("download"),card("bones").locator(".acts [data-dl]").evaluate(b=>b.click())]);
      const input = {name:"goblin.glb",mimeType:"model/gltf-binary",buffer:readFileSync(await rig.path())};
      await e.page.evaluate(()=>{
        scale=.88;panX=50-byId("clips").x*scale;panY=90;applyWorld();redraw();
        return runGroup(["g"]);
      });
      await check("g");
      assert.match(await card("g").locator(".gamestate").innerText(), /^Finished\./);
      assert.ok(e.asked.length>1);
      const brief=said(e.asked[1]);
      for(const name of names) assert.ok(brief.includes('"'+name+'" ('), name);
      assert.match(brief,/"Walk" \(1.08 s, loop, travel \[/);
      assert.match(brief,/"Jump" \(1.15 s, once\)/);
      await card("g").getByRole("button", { name:"Play" }).click();
      const frame = card("g").frameLocator(".gamestage iframe");
      await win(e.page,frame);
      const info = await frame.locator("canvas").evaluate(() => window.artInfo.model.clips);
      assert.deepEqual(info.map(c => c.name), names);
      const walk = info.find(c => c.name === "Walk"), jump = info.find(c => c.name === "Jump");
      assert.ok(walk.loop && Math.abs(walk.seconds - 1.08) < .001 && walk.travel[2] > 0);
      assert.ok(!jump.loop && Math.abs(jump.seconds - 1.15) < .001);
      await e.shot("humanoid-game");
      assert.deepEqual(e.errors,[]);
      await e.close();

      // Run a fresh saved rig in a downloaded player, with all requests blocked.
      const offline = {v:1,nodes:[source,{...library,fields:{moves:"Walk, Kick",take:3,speed:1.5}}],links:[mesh("body","clips")]};
      const f = await open("/play",{graph:offline});
      try {
        await f.page.frameLocator("#appframe").locator("#app-run").waitFor();
        const [file] = await Promise.all([f.page.waitForEvent("download"), f.page.locator("#export").click()]);
        const path = await file.path().then(from=>{const to=from+".html";copyFileSync(from,to);return to;});
        const ctx = await browser.newContext({ viewport:{width:1080,height:840} });
        const asked=[];
        await ctx.route(/^https?:/,r=>{asked.push(r.request().url().split("?")[0]);return r.abort();});
        const page=await ctx.newPage();
        page.on("pageerror",x=>{ if(!/sandboxed/.test(x.message)) f.errors.push(x.message); });
        await page.goto(pathToFileURL(path).href);
        await page.locator('input[type="file"][accept*="glb"]').first().setInputFiles(input);
        await page.locator("#app-run").click();
        const sel=page.locator('[data-node="clips"] [data-craftstage] select');
        await sel.waitFor({timeout:60000}).catch(async()=>{throw Error((await page.locator("body").innerText()).slice(-800));});
        assert.deepEqual(await sel.locator("option").allTextContents(),["Walk","Kick"]);
        assert.deepEqual(f.asked,[]);
        assert.deepEqual(f.errors,[]);
        assert.deepEqual(asked,[]);
        if(shots) await page.screenshot({path:join(shots,"moveset-offline.png")});
        await ctx.close();
      } finally { await f.close(); }
      return "one Patchling fit, 24 local clips, a playable Game, a rig download, then two new clips in an offline file";
    } catch (error) {
      console.error("humanoid errors",e.errors.slice(-2));
      if(!e.page.isClosed()) {
        await e.shot("humanoid-error");
        console.error((await e.page.locator("body").innerText()).slice(-580));
      }
      throw error;
    } finally { if(!e.page.isClosed()) await e.close(); }
  },
  async craftEditor() {
    const e = await open("/", { graph:craftGraph, answer:craftAnswers() }), card = id => e.page.locator(`.node[data-id="${id}"]`);
    await e.page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
    const ports = () => e.page.evaluate(() => [...byId("g").el.querySelectorAll('.port[data-dir="in"][data-ptype="model3d"]')].filter(p => p.offsetParent).map(p => p.dataset.port));
    assert.deepEqual(await ports(), ["mesh", "mesh2"], "one free 3D port follows the wired one");
    await e.page.evaluate(() => runGroup(["d", "b", "g"]));
    for (const id of ["d", "b", "g"]) { await e.page.waitForFunction(id => ["done", "error"].includes(byId(id).el.dataset.status), id, { timeout:120000 }); assert.equal(await e.page.evaluate(id => byId(id).el.dataset.status, id), "done", id + ": " + await card(id).innerText()); }
    assert.match(await e.page.evaluate(() => byId("g").out.report), /^finished/);
    checkArt(e.asked);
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
    const e = await open("/play", { graph:appGraph, answer:craftAnswers() });
    await craftInApp(e.page.frameLocator("#appframe"), e.page, e.asked);
    await e.shot("craft-app");
    assert.deepEqual(e.errors, []); await e.close();
    return "a drawing, a 3D model and a 3D game in an app";
  },
  async craftFile() {
    const e = await open("/play", { graph:appGraph, answer:craftAnswers() });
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
  // The recorded game of the Train Network example has a page and a test of its own.
  async tidalGlow() {
    const { stdout } = await promisify(execFile)(process.execPath, [join(ROOT, "scripts/smoke-tidal-glow.mjs")], { timeout:120000 });
    return stdout.trim();
  },
};
let failed = 0;
// Bound concurrent WebGL contexts when the complete browser suite runs in CI.
const selected = Object.entries(tests).filter(([name]) => !only || name === only || (only === "animated" && name.startsWith("animated")));
for (let i = 0; i < selected.length; i += 3) {
  await Promise.all(selected.slice(i, i + 3).map(async ([name, run]) => {
    try { console.log("✓ Game: " + await run()); }
    catch (error) { failed++; console.error(`✗ Game (${name}): ${error.message}`); }
  }));
}
await browser.close(); server.close();
process.exit(failed ? 1 : 0);

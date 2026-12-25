#!/usr/bin/env node
// The Game step in a real browser: a scripted model builds a game that cannot be won, the step plays it in a sandboxed
// frame, the model repairs it, and a visitor plays the result in the editor and in an app. Offline: no key, no spending.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const only = process.argv[2]; // editor | app | file, or all of them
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

async function open(path) {
  const context = await browser.newContext({ viewport:{ width:1280, height:900 }, serviceWorkers:"block" }), asked = [], errors = [];
  await context.addInitScript(() => { if (window.top === window) localStorage.ngpt_key = "offline-key"; });
  await context.route(url => /^https?:$/.test(url.protocol) && url.origin !== origin, r => {
    const { pathname } = new URL(r.request().url());
    if (pathname === "/api/v1/chat/completions") {
      asked.push(r.request().postDataJSON());
      const text = asked.length === 1 ? "```html\n" + GOOD.replace(WIN, NEVER) + "\n```" : asked.length === 2 ? "```diff\n" + REPAIR + "```" : "";
      return r.fulfill({ json:{ choices:[{ message:{ content:text } }], cost:.01 } });
    }
    return /models$/.test(pathname) ? r.fulfill({ json:{ data:/video|image|audio|3d/.test(pathname) ? [] : [{ id:MODEL, name:"Offline Builder", capabilities:{ vision:true, reasoning:true }, pricing:{ prompt:1, completion:4 } }] } }) : r.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", e => { if (!/sandboxed/.test(e.message)) errors.push(e.message); }); // Playwright looks for a service worker in every frame
  await page.goto(origin + path + "#g=" + gzipSync(JSON.stringify(graph)).toString("base64url"), { waitUntil:"domcontentloaded" });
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
    await card.locator('header [data-act="run"]').click();
    await e.page.waitForFunction(() => ["done", "error"].includes(byId("g").el.dataset.status), null, { timeout:120000 });
    assert.equal(await e.page.evaluate(() => byId("g").el.dataset.status), "done", await card.innerText());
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
    await app.locator("#app-run").click();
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
};
let failed = 0;
await Promise.all(Object.entries(tests).filter(([name]) => !only || name === only).map(async ([name, run]) => { try { console.log("✓ Game: " + await run()); } catch (error) { failed++; console.error(`✗ Game (${name}): ${error.message}`); } }));
await browser.close(); server.close();
process.exit(failed ? 1 : 0);

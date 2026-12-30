// Browser exercise for the editor, signed-out player and exported HTML.
// Serve the checkout on loopback. Supply the recorded model replies only in the test browser.
import assert from "node:assert/strict";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { crewGraph, rehearsal } from "./crew.mjs";
import { checkMessages, replies, imagePath, portraitReply } from "./recording.mjs";

const dir = resolve(process.argv[2] || "face-runs");
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const input = (name) => resolve(dir, name);
const read = (name) => readFileSync(resolve(root, name), "utf8");
const graph = (name) => ({ v: 1, ...JSON.parse(read("examples/face/" + name + ".json")) });
const mime = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".glb": "model/gltf-binary",
  ".wav": "audio/wav",
  ".jpg": "image/jpeg",
};
const headers = read("_headers").split("\n");
const policy = (path) =>
  headers
    .slice(headers.indexOf(path) + 1)
    .find((row) => row.includes("Content-Security-Policy:"))
    .split("Policy:")[1]
    .trim();
const server = createServer((req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    const file = resolve(root, "." + ({ "/": "/index.html", "/play": "/play.html" }[path] || path));
    if (!file.startsWith(root + sep) || !statSync(file).isFile() || path === "/sw.js") throw Error("missing");
    res
      .writeHead(200, {
        "Content-Type": mime[extname(file)] || "application/octet-stream",
        ...(path === "/" || path === "/play" ? { "Content-Security-Policy": policy(path) } : {}),
      })
      .end(readFileSync(file));
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const origin = "http://localhost:" + server.address().port;
const link = (path, draft) => origin + path + "#g=" + gzipSync(JSON.stringify(draft)).toString("base64url");
const browser = await chromium.launch({
  executablePath: process.env.NANOODLE_CHROME || undefined,
  args: ["--mute-audio", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
const model = "offline/placement";
const diff = read("scripts/face/pip-fit.diff");
const problems = [],
  requests = [];
let offline = false;
const setup = async (editor, recorded) => {
  const context = await browser.newContext({ viewport: { width: 1470, height: 1040 }, acceptDownloads: true });
  context.setDefaultTimeout(75000);
  if (editor)
    await context.addInitScript((site) => {
      if (self === top && location.origin === site) localStorage.ngpt_key = "offline-key";
    }, origin);
  await context.route(/^https?:/, (r) => {
    const request = r.request(),
      url = new URL(request.url());
    if (offline) {
      problems.push("Export went online " + url.pathname);
      return r.abort();
    }
    if (url.origin === origin) return url.pathname === "/sw.js" ? r.abort() : r.continue();
    if (request.method() === "GET" && /models$/.test(url.pathname)) {
      if (recorded && url.pathname.endsWith("/image-models")) {
        const { image } = JSON.parse(read("scripts/fixtures/example-catalogs.json"));
        return r.fulfill({ json: { data: image.filter((m) => m.id === "meta/muse-image-2") } });
      }
      if (recorded && url.pathname.endsWith("/audio-models"))
        return r.fulfill({
          json: {
            data: [
              {
                id: "gemini-3.1-flash-tts-preview",
                name: "Recorded speech",
                capabilities: { text_to_speech: true },
                supported_parameters: { voices: ["Algenib"] },
              },
            ],
          },
        });
      const data = /video|image|audio|3d/.test(url.pathname)
        ? []
        : [
            {
              id: recorded?.model || model,
              name: "Recorded fit",
              capabilities: { vision: true },
              pricing: { prompt: 1, completion: 1 },
            },
          ];
      return r.fulfill({ json: { data } });
    }
    if (editor && url.pathname === "/api/check-balance" && request.method() === "POST")
      return r.fulfill({ json: { usd_balance: 100 } });
    if (recorded && url.pathname === imagePath && request.method() === "POST") {
      recorded.images.push(request.postDataJSON());
      return r.fulfill({ json: portraitReply(recorded.pilot ? "pirate" : "scout") });
    }
    if (recorded && url.pathname === "/api/v1/audio/speech" && request.method() === "POST") {
      recorded.tts.push(request.postDataJSON());
      const wav = recorded.pilot ? resolve(root, "examples/face/captain.wav") : input("pip.wav");
      return r.fulfill({ contentType: "audio/wav", body: readFileSync(wav) });
    }
    if (editor && url.pathname === "/api/v1/chat/completions" && request.method() === "POST") {
      const body = request.postDataJSON();
      const content = recorded ? (recorded.replies || replies)[recorded.chats.length] : diff;
      if (recorded) recorded.chats.push(body);
      else requests.push(body);
      if (!content) return r.fulfill({ status: 400, json: { error: "Unexpected chat" } });
      if (!body.stream) return r.fulfill({ json: { choices: [{ message: { content } }], cost: 0.01 } });
      const sse = [
        { choices: [{ delta: { content } }] },
        { choices: [{ delta: {}, finish_reason: "stop" }] },
        { choices: [], cost: 0.01 },
      ];
      return r.fulfill({
        contentType: "text/event-stream",
        body: sse.map((row) => "data: " + JSON.stringify(row) + "\n\n").join("") + "data: [DONE]\n\n",
      });
    }
    if (request.method() !== "GET") problems.push("Unexpected " + url.pathname);
    return r.abort();
  });
  context.on("page", (page) => {
    page.on("pageerror", (e) => {
      if (!/sandboxed/.test(e.message)) {
        problems.push(e.message.slice(0, 180));
        console.error("Page", e.message.slice(0, 180));
      }
    });
    page.on("console", (m) => {
      if (m.type() === "error" && !/resource|service worker|net::ERR/i.test(m.text()))
        console.warn(m.text().slice(0, 160));
    });
  });
  return context;
};
async function play(stage) {
  await stage.locator("canvas").waitFor();
  await stage.scrollIntoViewIfNeeded();
  const scrub = stage.locator("input[type=range]");
  assert.ok(
    Math.abs(Number(await scrub.getAttribute("max")) - 7.95) < 1e-6,
    "Duration stored as a float32 glTF accessor",
  );
  const options = await stage.locator("select option").allTextContents();
  assert.equal(options[0], "Speech");
  assert.ok(options.includes("Idle"));
  const button = stage.locator("button").first();
  await button.click();
  // Pause from the page as soon as its clock advances. On software WebGL
  // the whole line can end before a second browser round-trip.
  await scrub.evaluate(async (e) => {
    const button = e.parentNode.querySelector("button");
    for (let i = 0; i < 150 && +e.value < 0.15; i++) await new Promise((done) => setTimeout(done, 100));
    if (+e.value < 0.15) throw Error("Playback never started.");
    if (button.textContent.includes("⏸")) button.click();
    if (!button.textContent.includes("▶")) throw Error("Voice did not pause.");
  });
  await scrub.evaluate((e) => {
    e.value = "2.77";
    e.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await scrub.evaluate(async (e) => {
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
    if (Math.abs(+e.value - 2.77) > 0.03) throw Error("Seek failed at " + e.value);
  });
  const seen = await stage.locator("canvas").evaluate((el) => el.toDataURL().length);
  assert.ok(seen > 4500, "Visible face expected");
  console.log("Speech, play, pause and seek passed", options.length, "clips/poses");
}

// A preview deployment must work before production has these files.
// Exercise the visible Run button, including after the transcript is edited.
async function lesson() {
  const ctx = await setup(false);
  const p = await ctx.newPage();
  const files = new Set();
  p.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/examples/face/")) files.add(url.href);
  });
  try {
    const quick = read("examples/motion/moon-scout/index.html").match(/href="(\/#g=[\w-]+)" id="edit-voice"/);
    assert(quick);
    await p.goto(origin + quick[1], { waitUntil: "domcontentloaded" });
    const card = p.locator('.node[data-id="sync"]');
    await card.waitFor();
    if (await p.locator("#hintx").isVisible()) await p.locator("#hintx").click();
    const voice = p.locator('.node[data-id="voice"] audio');
    assert.equal(await voice.getAttribute("src"), "/examples/face/pip.wav");
    await card.locator('textarea[data-f="dialogue"]').fill("ARRRRR");
    await p.locator("#run").click();
    await p.waitForFunction(() => ["done", "error"].includes(byId("sync").el.dataset.status), null, {
      timeout: 120000,
    });
    const info = await p.evaluate(() => {
      const n = byId("sync");
      return [n.fields.dialogue, n.el.dataset.status, n.out?.report || n.el.querySelector(".err")?.innerText];
    });
    assert.equal(info[0], "ARRRRR");
    assert.equal(info[1], "done", info[2]);
    assert.deepEqual(files, new Set([origin + "/examples/face/pip-rig.glb", origin + "/examples/face/pip.wav"]));
    await play(card.locator(".craftstage"));
    console.log("Signed-out lesson read the bundled rig and recording from the current deployment.");
  } finally {
    await ctx.close();
  }
}

async function editor() {
  const ctx = await setup(true),
    p = await ctx.newPage();
  const g = graph("pip-upload");
  g.nodes = g.nodes.filter((n) => n.id !== "game");
  g.links = g.links.filter((l) => l.to.node !== "game");
  g.nodes.find((n) => n.id === "rig").fields.model = model;
  const sync = g.nodes.find((n) => n.id === "sync");
  sync.fields.dialogue = graph("pip-guided").nodes.at(-1).fields.dialogue;
  try {
    await p.goto(link("/", g), { waitUntil: "domcontentloaded" });
    await p.locator('#emptycanvas[data-ready="1"]').waitFor({ state: "attached" });
    if (await p.locator("#hintx").isVisible()) await p.locator("#hintx").click();
    const card = p.locator('.node[data-id="sync"]');
    for (const field of ["take", "strength", "blink", "expression", "cues", "dialogue", "audio", "mesh"]) {
      assert.equal(await card.locator('.port[data-dir="in"][data-port="' + field + '"]').count(), 1, field);
    }
    await p.locator('.node[data-id="draw"] input[type="file"][accept*=".glb"]').first().setInputFiles(input("pip.glb"));
    await p.locator('.node[data-id="voice"] input[type="file"]').first().setInputFiles(input("pip.wav"));
    await p.waitForFunction(() => byId("voice").fields.audio && (byId("draw").fields.model || byId("draw")._glbBytes));
    await p.evaluate(() => {
      scale = 0.67;
      panX = 17;
      panY = 15;
      applyWorld();
      redraw();
    });
    console.log("Connected the uploaded face and voice");
    await p.evaluate(() => runGroup(["draw", "voice", "rig", "sync"]));
    const info = await p.evaluate(() =>
      graph.nodes.map((n) => [n.id, n.el.dataset.status, n.out?.report || n.el.querySelector(".err")?.innerText]),
    );
    console.log(info);
    assert.ok(info.every((row) => row[1] === "done"));
    assert.match(info.find((row) => row[0] === "sync")[2], /Dialogue-guided English timing/);
    assert.equal(requests.length, 1);
    const text = JSON.stringify(requests[0]);
    assert.match(text, /Mouth/);
    assert.doesNotMatch(text, /data:model|data:audio|window\.sculpture|bufferViews/);
    await play(card.locator(".craftstage"));
    await p.screenshot({ path: input("face-editor.png") });
    const ports = await p.evaluate(async () => {
      const origin = byId("sync").el.querySelector('.port[data-dir="out"][data-port="model"]');
      quickSpawn("game", 1520, 170, "out", "model3d", origin);
      for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
      const game = graph.nodes.find((n) => n.type === "game");
      return graph.links
        .filter((l) => l.from.node === "sync" && l.to.node === game?.id)
        .map((l) => l.from.port + ">" + l.to.port)
        .sort();
    });
    assert.deepEqual(ports, ["audio>audio", "model>mesh"]);
    assert.equal(requests.length, 1);
    console.log("A single drag passed the animated GLB and audio to a new Game.");
  } catch (err) {
    console.log(
      await p.evaluate(() =>
        [...document.querySelectorAll(".node")].map((n) => [
          n.dataset.id,
          n.dataset.status,
          n.querySelector(".err")?.innerText,
          [...n.querySelectorAll("input[type=file]")].map((k) => k.accept),
        ]),
      ),
    );
    await p.screenshot({ path: input("face-editor-error.png") });
    throw err;
  } finally {
    await ctx.close();
  }
}

async function startGame(page, stage) {
  const frame = stage.locator("iframe");
  const canvas = stage.frameLocator("iframe").locator("#game");
  // The canvas can appear before the sandbox has loaded the model and
  // installed the pointer listener. Wait for the title frame before tapping.
  const ready = await canvas.evaluate(async () => {
    for (let i = 0; i < 600 && !window.game?.state; i++) await new Promise((r) => setTimeout(r, 50));
    return window.game?.state().scene;
  });
  assert.equal(ready, "title");
  // The editor scales the iframe with the graph. The inner canvas reports
  // unscaled dimensions, so aim at Start using the on-screen frame bounds.
  await frame.scrollIntoViewIfNeeded();
  const box = await frame.boundingBox();
  assert(box);
  await page.mouse.click(box.x + box.width * (666 / 960), box.y + box.height * (416 / 540));
  return canvas;
}

// Exercise the published graph itself, including field-port inputs. The only
// paid endpoints are intercepted in this isolated browser context.
async function crew() {
  const pilot = rehearsal("pirate");
  const { nodes: expected } = crewGraph();
  const recorded = {
    pilot,
    model: expected.find((n) => n.id === "draw").fields.model,
    chats: [],
    tts: [],
    images: [],
    replies: [pilot.drawing, "DONE", replies[2], pilot.game],
  };
  const ctx = await setup(true, recorded),
    p = await ctx.newPage();
  try {
    await p.setViewportSize({ width: 1640, height: 1130 });
    await p.goto(origin + "/#example=moon-scout", { waitUntil: "domcontentloaded" });
    const line = p.locator('.node[data-id="line"] textarea[data-f="text"]');
    await line.waitFor();
    const text = await line.inputValue();
    assert.equal(text, expected.find((n) => n.id === "line").fields.text);
    if (await p.locator("#hintx").isVisible()) await p.locator("#hintx").click();
    // Edit each independent input. The graph must forward the revised picture
    // prompt to Image and the revised construction brief to Build 3D.
    const reference = p.locator('.node[data-id="portrait"] textarea[data-f="prompt"]');
    const instructions = p.locator('.node[data-id="instructions"] textarea[data-f="text"]');
    const imageFields = pilot.graph.nodes.find((n) => n.id === "portrait").fields;
    const buildFields = pilot.graph.nodes.find((n) => n.id === "draw").fields;
    assert.equal(await reference.inputValue(), imageFields.prompt);
    assert.equal(await instructions.inputValue(), buildFields.prompt);
    imageFields.prompt += " Give the feather a gold tip.";
    buildFields.prompt += " Keep the feather separate from the hat.";
    await reference.fill(imageFields.prompt);
    await instructions.fill(buildFields.prompt);
    await line.fill("Arrr!");
    await line.fill(text);
    await p.evaluate(() => runGroup(graph.nodes.filter((n) => n.type !== "comment").map((n) => n.id)));
    const info = await p.evaluate(() =>
      graph.nodes
        .filter((n) => n.type !== "comment")
        .map((n) => [
          n.id,
          n.el.dataset.status,
          n.out?.report?.split("\n")[0] || n.el.querySelector(".err")?.innerText?.slice(0, 160),
        ]),
    );
    console.log(info);
    assert.equal(info.length, 9);
    assert(info.every((n) => n[1] === "done"));
    assert.match(info.find((n) => n[0] === "game")[2], /^finished/);
    checkMessages(pilot.graph, recorded.chats, recorded.tts, recorded.images, pilot.contract);
    const [audio, model, controls] = await p.evaluate(() => {
      const { out } = byId("sync");
      return [out.audio, out.model, out.controls];
    });
    for (const [value, name] of [
      [audio, "captain.wav"],
      [model, "captain-speech.glb"],
    ])
      assert(
        Buffer.from(value.split(",")[1], "base64").equals(readFileSync(resolve(root, "examples/face", name))),
        name,
      );
    assert.equal(controls.trim(), pilot.contract);
    await p.evaluate(() => fitView());
    await p.screenshot({ path: input("captain-editor.png"), timeout: 150000 });
    console.log("Checked editor output. Starting the game in its sandbox.");
    // The three model previews have already been checked. Release them so
    // software WebGL only has to render the playable frame while we tap it.
    await p.locator(".craftstage").evaluateAll((stages) => stages.forEach((el) => el.remove()));
    const game = p.locator('.node[data-id="game"] .gamestage');
    await game.locator("[data-play]").click();
    assert.equal(await game.locator("iframe").getAttribute("sandbox"), "allow-scripts");
    const canvas = await startGame(p, game);
    // Fire both guesses in the same frame, before the miss reaction ends.
    const result = await canvas.evaluate(async (el) => {
      const box = el.getBoundingClientRect();
      const tap = (x, y) =>
        el.dispatchEvent(
          new PointerEvent("pointerdown", {
            clientX: box.left + (box.width * x) / 960,
            clientY: box.top + (box.height * y) / 540,
          }),
        );
      for (let i = 0; i < 150 && voice.currentTime < 0.15; i++) await new Promise((r) => setTimeout(r, 100));
      if (voice.currentTime < 0.15 || failed || scene !== "play") throw Error("Pip did not speak in " + scene + " at " + voice.currentTime);
      tap(554, 159);
      tap(795, 334);
      const win = window.game.state();
      tap(666, 397);
      tap(336, 48);
      if (!muted || !voice.muted) throw Error("Mute should stop speech and effects");
      tap(336, 48);
      if (muted || voice.muted) throw Error("Sound did not resume");
      for (let i = 0; i < 8; i++) {
        for (let frame = 0; frame < 120 && pulse > 0.47; frame++) await new Promise(requestAnimationFrame);
        if (pulse > 0.47) throw Error("The game clock stalled");
        tap(...slots[window.game.state().target]);
      }
      tap(...slots[0]);
      const score = window.game.state();
      tap(667, 430);
      if (window.game.state().scene !== "dash") throw Error("Play again did not restart Star Dash");
      return [win, score];
    });
    const [win, score] = result;
    assert.deepEqual([win.scene, win.tries], ["won", 1]);
    assert.deepEqual([score.scene, score.catches, score.best], ["loot", 8, 8]);
    console.log("Editor drew and rigged the pirate, played the shared line and caught all eight stars.");
  } catch (error) {
    await p.screenshot({ path: input("captain-error.png"), timeout: 12000 }).catch(() => {});
    throw error;
  } finally {
    await ctx.close();
  }
}

async function complete() {
  const workflow = graph("pip-complete");
  const recorded = { chats: [], tts: [], images: [], model: workflow.nodes.find((n) => n.id === "draw").fields.model };
  const ctx = await setup(true, recorded),
    p = await ctx.newPage();
  const card = (id) => p.locator('.node[data-id="' + id + '"]');
  const report = () =>
    p.evaluate(() =>
      graph.nodes.map((n) => [
        n.id,
        n.el.dataset.status,
        n.out?.report?.split("\n")[0] || n.el.querySelector(".err")?.innerText?.slice(0, 165),
      ]),
    );
  try {
    await p.setViewportSize({ width: 2240, height: 1720 });
    await p.goto(link("/", workflow), { waitUntil: "domcontentloaded" });
    await p.locator('#emptycanvas[data-ready="1"]').waitFor({ state: "attached" });
    if (await p.locator("#hintx").isVisible()) await p.locator("#hintx").click();
    await p.evaluate(() => {
      scale = 0.9;
      panX = 12;
      panY = 7;
      applyWorld();
      redraw();
      return runGroup(graph.nodes.map((n) => n.id));
    });
    const info = await report();
    console.log(info);
    assert.equal(info.length, 6);
    assert.ok(info.every((row) => row[1] === "done"));
    assert.match(info.find((row) => row[0] === "game")[2], /^finished/);
    checkMessages(workflow, recorded.chats, recorded.tts, recorded.images);
    const urls = await p.evaluate(() => ["draw", "rig", "sync"].map((id) => byId(id).out.model));
    for (const [i, name] of ["pip", "pip-rig", "pip-guided"].entries()) {
      assert.ok(Buffer.from(urls[i].split(",")[1], "base64").equals(readFileSync(input(name + ".glb"))), name);
    }
    const page = await p.evaluate(() => byId("game").out.game);
    assert.ok(Buffer.from(page.split(",")[1], "base64").equals(readFileSync(input("moon-scout-guided.html"))));
    const game = card("game");
    await game.locator(".gamestage [data-play]").click();
    const canvas = await startGame(p, game.locator(".gamestage"));
    await canvas.evaluate(async () => {
      for (let i = 0; i < 150 && voice.currentTime < 0.15; i++) await new Promise((r) => setTimeout(r, 100));
      if (voice.currentTime < 0.15 || failed || scene !== "play") throw Error("Game voice did not start");
    });
    // Capture the actual graph, without the simulated account in the test toolbar.
    if (await p.locator("#hintx").isVisible()) await p.locator("#hintx").click();
    const clip = await p.evaluate(async () => {
      for (const n of graph.nodes) for (const d of n.el.querySelectorAll("details[open]")) d.open = false;
      await new Promise(requestAnimationFrame);
      const boxes = graph.nodes.map((n) => n.el.getBoundingClientRect());
      const x = Math.floor(Math.min(...boxes.map((b) => b.x))) - 20,
        y = Math.floor(Math.min(...boxes.map((b) => b.y))) - 20;
      return {
        x,
        y,
        width: Math.ceil(Math.max(...boxes.map((b) => b.right))) + 20 - x,
        height: Math.ceil(Math.max(...boxes.map((b) => b.bottom))) + 20 - y,
      };
    });
    assert(clip.x >= 0 && clip.x + clip.width <= p.viewportSize().width, "Keep Image and Game in the capture");
    await p.screenshot({ path: input("face-workflow.png"), clip });
    console.log("The editor reproduced all six steps and played Moon Scout with the voice.");
  } catch (err) {
    console.log(await report().catch(() => []), recorded.chats.length, "chats", recorded.tts.length, "voices");
    await p.screenshot({ path: input("face-workflow-error.png") });
    throw err;
  } finally {
    await ctx.close();
  }
}

async function player() {
  const ctx = await setup(false),
    p = await ctx.newPage();
  const run = async (app, page) => {
    const m = app.locator('#app-inputs input[type="file"][accept*=".glb"]');
    await m.setInputFiles(input("pip-rig.glb"));
    await app.locator('#app-inputs input[type="file"][accept*="audio"]').setInputFiles(input("pip.wav"));
    await app.locator("#app-run").click();
    const stage = app.locator("#app-output [data-craftstage]").first();
    await stage.waitFor({ timeout: 135000 }).catch(async () => {
      throw Error((await app.locator("body").innerText()).slice(-780));
    });
    await play(stage);
    await page.screenshot({ path: input(offline ? "face-offline.png" : "face-player.png") });
  };
  try {
    await p.goto(link("/play", graph("pip-local")), { waitUntil: "domcontentloaded" });
    const f = p.frameLocator("#appframe");
    await f.locator("#app-run").waitFor();
    const frame = await p
      .locator("#appframe")
      .elementHandle()
      .then((e) => e.contentFrame());
    assert.equal(await frame.evaluate(() => self.origin), "null");
    console.log("Signed out in the player");
    await p.locator("#agentbtn").click();
    await p.locator("#agentcopy:enabled").waitFor();
    const command = await p.locator("#agentraw").textContent();
    assert.ok(command.startsWith('npx nanoodle@0.34.0 run "'));
    assert.match(command, /^npx nanoodle@[\d.]+ run "[^"]*#a=[\w-]+"/);
    assert.match(command, /--input "[^"]+=@model1\.glb"/);
    assert.match(command, /--input "[^"]+=@audio1\.mp3"/);
    assert.equal(command.match(/--input /g)?.length, 2);
    const hint = await p.locator("#agenthint").textContent();
    assert.match(hint, /without an API key/);
    assert.match(hint, /sandbox enabled/);
    assert.doesNotMatch(hint, /balance|FFmpeg/);
    await p.locator("#agentmcp summary").click();
    assert.equal(await p.locator("#agentgraphdl").isVisible(), true);
    const [graphFile] = await Promise.all([p.waitForEvent("download"), p.locator("#agentgraphdl").click()]);
    const saved = JSON.parse(readFileSync(await graphFile.path(), "utf8"));
    assert.deepEqual(saved.links, graph("pip-local").links);
    assert.equal(saved.nodes.find((n) => n.id === "sync").type, "lipsync3d");
    assert.doesNotMatch(JSON.stringify(saved), /data:|offline-key|\.wav|\.glb/);
    writeFileSync(input("face-command.txt"), command + "\n");
    await p.keyboard.press("Escape");
    console.log("Agent offered the release, both file inputs and the clean graph.");
    await run(f, p);
    const [file] = await Promise.all([p.waitForEvent("download"), p.locator("#export").click()]);
    await file.saveAs(input("face-player.html"));
    offline = true;
    const tab = await ctx.newPage();
    await tab.goto(pathToFileURL(input("face-player.html")).href);
    console.log("Exported app with network blocked");
    await run(tab, tab);
  } catch (err) {
    await p.screenshot({ path: input("face-player-error.png") });
    throw err;
  } finally {
    await ctx.close();
  }
}
try {
  const checks = { lesson, editor, complete, crew, player };
  const selected = Object.keys(checks).filter((name) => process.argv.includes("--" + name));
  for (const name of selected.length ? selected : Object.keys(checks)) await checks[name]();
  assert.deepEqual(problems, []);
  console.log("Browser checks passed");
} finally {
  await browser.close();
  server.close();
}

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
  ".txt": "text/plain",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".glb": "model/gltf-binary",
  ".wav": "audio/wav",
  ".mp4": "video/mp4",
  ".vtt": "text/vtt",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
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
    const file = resolve(root, "." + ({
      "/": "/index.html", "/play": "/play.html",
      "/examples/face/starport-radio/compare/": "/examples/face/starport-radio/compare/index.html",
    }[path] || path));
    if (!file.startsWith(root + sep) || !statSync(file).isFile() || path === "/sw.js") throw Error("missing");
    res
      .writeHead(200, {
        "Content-Type": mime[extname(file)] || "application/octet-stream",
        ...(path === "/" || path === "/play" ? { "Content-Security-Policy": policy(path) } : {}),
        ...(path.includes("/examples/face/starport-radio/") ? { "Content-Security-Policy": policy("/examples/*") } : {}),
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
  chromiumSandbox: true,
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
      if (self === top && location.origin === site) {
        localStorage.ngpt_key = "offline-key";
        localStorage.noodle_hide_holidays = "1";
      }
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
    for (const field of ["mode", "take", "strength", "blink", "expression", "cues", "dialogue", "audio", "mesh"]) {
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
    const ports = async (port) => p.evaluate(async (port) => {
      const origin = byId("sync").el.querySelector('.port[data-dir="out"][data-port="' + port + '"]');
      quickSpawn("game", 1520, 170, "out", port === "audio" ? "audio" : "model3d", origin);
      for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
      const game = graph.nodes.findLast((n) => n.type === "game");
      return graph.links
        .filter((l) => l.from.node === "sync" && l.to.node === game?.id)
        .map((l) => l.from.port + ">" + l.to.port)
        .sort();
    }, port);
    assert.deepEqual(await ports("model"), ["model>mesh"]);
    assert.deepEqual(await ports("audio"), ["audio>audio", "model>mesh"]);
    assert.equal(requests.length, 1);
    console.log("A model drag left audio free. Dragging the recording passed the GLB as well.");
    // Changing an existing recording must not silently destroy user wires.
    const snapshot = () => p.evaluate(() => ({
      nodes: graph.nodes.map(n => n.id).sort(),
      wires: graph.links.map(l => [l.from.node, l.from.port, l.to.node, l.to.port].join(".")).sort(),
      transcript: byId("sync").fields.dialogue,
    }));
    const original = await snapshot();
    const remove = card.locator("[data-unwirevoice]");
    await card.locator('select[data-f="mode"]').selectOption("game");
    assert.match(await card.locator("[data-voicecost]").innerText(), /Run all.*credits/);
    assert.deepEqual(await snapshot(), original);
    await remove.click();
    assert.equal(await remove.isVisible(), false);
    assert.equal(await card.locator("[data-voicecost]").isVisible(), false);
    const kept = original.wires.filter(w => !w.includes(".audio."));
    assert.equal(kept.length, original.wires.length - 2);
    assert.deepEqual(await snapshot(), { ...original, wires: kept });
    await p.evaluate(() => undo());
    await remove.waitFor();
    assert.deepEqual(await snapshot(), original);
    assert.equal(requests.length, 1);
    console.log("Removed both recording wires in one edit. Undo kept all nodes and the typed dialogue.");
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

// Exercise the offline path even on machines with local system voices.
function observeSpeech() {
  Object.defineProperty(window, "speechSynthesis", { value: { getVoices: () => [] } });
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    const samples = this.buffer.getChannelData(0);
    document.documentElement.dataset.voiced = String(samples.some(x => Math.abs(x) > 0.05));
    let hash = 2166136261;
    for (const value of new Uint32Array(samples.buffer, samples.byteOffset, samples.length)) hash = Math.imul(hash ^ value, 16777619);
    document.documentElement.dataset.audioHash = String(hash >>> 0);
    document.documentElement.dataset.audioLength = String(samples.length);
    return start.apply(this, args);
  };
}

// A fresh drag from an unvoiced Lip Sync card needs no recording. Run
// only the free part of this graph and try a line without changing it.
async function dialogue() {
  const ctx = await setup(true), p = await ctx.newPage();
  const g = graph("pip-dialogue-local"), before = requests.length;
  delete g.nodes[1].fields.mode;
  try {
    await p.addInitScript(observeSpeech);
    await p.goto(link("/", g), { waitUntil: "domcontentloaded" });
    await p.locator('#emptycanvas[data-ready="1"]').waitFor({ state: "attached" });
    if (await p.locator("#hintx").isVisible()) await p.locator("#hintx").click();
    const card = p.locator('.node[data-id="sync"]'), mode = card.locator('select[data-f="mode"]');
    assert.equal(await mode.inputValue(), "recording");
    // A user can wire the destination before connecting their voice source.
    await p.evaluate(() => {
      const origin = byId("sync").el.querySelector('.port[data-dir="out"][data-port="audio"]');
      quickSpawn("game", 1490, 70, "out", "audio", origin);
    });
    await p.waitForFunction(() => graph.links.length === 3);
    assert.equal(await mode.inputValue(), "recording");
    await p.evaluate(() => undo());
    await p.waitForFunction(() => graph.links.length === 1 && !graph.nodes.some(n => n.type === "game"));
    await p.evaluate(() => {
      const origin = byId("sync").el.querySelector('.port[data-dir="out"][data-port="model"]');
      quickSpawn("game", 1490, 70, "out", "model3d", origin);
    });
    await p.waitForFunction(() => byId("sync").fields.mode === "game");
    assert.equal(await mode.inputValue(), "game");
    assert.equal(await card.locator('.port[data-port="audio"]:visible').count(), 0);
    assert.equal(await card.locator('textarea[data-f="dialogue"]').isVisible(), false);
    assert.equal(await card.locator("[data-livevoice]").isVisible(), true);
    assert.equal(await p.locator('.port.network[data-dir="in"]:not(.filled)').count(), 1);
    assert.equal(await p.locator('.port[data-ptype="voice"]').count(), 0);
    const wires = await p.evaluate(() => graph.links.map(l => l.from.port + ">" + l.to.port));
    assert.deepEqual(wires, ["model>mesh", "model>mesh"]);
    await mode.selectOption("recording");
    assert.equal(await card.locator('.port[data-port="audio"]:visible').count(), 2);
    await mode.selectOption("game");
    await p.locator('.node[data-id="rig"] input[type="file"][accept*=".glb"]').first()
      .setInputFiles(resolve(root, "examples/face/pip-rig.glb"));
    await p.waitForFunction(() => byId("rig").fields.model || byId("rig")._glbBytes);
    await p.evaluate(() => {
      scale = 0.82;
      panX = -295;
      panY = 15;
      applyWorld();
      redraw();
      return runGroup(["rig", "sync"]);
    });
    const result = await p.evaluate(() => {
      const n = byId("sync");
      return [n.el.dataset.status, n.out?.report || n.el.querySelector(".err")?.innerText, Object.keys(n.out || {})];
    });
    assert.equal(result[0], "done", JSON.stringify(result));
    assert.match(result[1], /Game dialogue/);
    assert(!result[2].includes("audio") && !result[2].includes("cues"));
    const line = card.locator('.craftstage input[type="text"]');
    await line.waitFor();
    await line.fill("Look at my lips.");
    await line.press("Enter");
    await card.getByRole("button", { name:"Stop", exact:true }).waitFor();
    await card.getByRole("button", { name:"Preview lips", exact:true }).waitFor();
    assert.equal(await p.locator("html[data-voiced]").count(), 0);
    const attach = async () => {
      await p.locator('.node .port[data-dir="in"][data-port="network"]').press("/");
      await p.locator('#quickadd button[data-type="voicenet"]').click();
      await p.waitForFunction(() => graph.links.some(l => l.to.port==="voice" && byId(l.from.node).type==="voicenet" && byId(l.to.node).type==="game"));
      assert.equal(await p.locator('.node .port.network.filled').count(), 2);
    };
    await attach();
    await p.evaluate(() => undo());
    await p.waitForFunction(() => graph.links.length===2 && !graph.nodes.some(n => n.type==="voicenet"));
    await attach();
    await card.getByRole("button", { name:"Speak", exact:true }).waitFor();
    await line.fill("You found 3 stars!");
    await line.press("Enter");
    await p.locator('html[data-voiced="true"]').waitFor({ state: "attached" });
    assert.equal(await p.evaluate(() => JSON.stringify(byId("sync").fields).includes("You found")), false);
    assert.equal(requests.length, before);
    await p.screenshot({ path: input("face-dialogue.png") });
    console.log("A face alone moved silently. Adding Voice Network enabled local speech and undid in one step.");
  } catch (err) {
    await p.screenshot({ path: input("face-dialogue-error.png") });
    throw err;
  } finally {
    await ctx.close();
  }
}

// Run the full four-node graph, substituting authored HTML for one chat
// response. The game itself runs inside the editor's normal sandbox.
async function starCatcher() {
  const g = graph("pip-dialogue");
  const recorded = { model: g.nodes.at(-1).fields.model, chats: [], tts: [], images: [],
    replies: [read("scripts/face/star-catcher.html")] };
  const ctx = await setup(true, recorded);
  await ctx.addInitScript(observeSpeech);
  const p = await ctx.newPage();
  try {
    await p.setViewportSize({ width: 1700, height: 1660 });
    await p.goto(link("/", g), { waitUntil: "domcontentloaded" });
    await p.locator('#emptycanvas[data-ready="1"]').waitFor({ state: "attached" });
    if (await p.locator("#hintx").isVisible()) await p.locator("#hintx").click();
    await p.locator('.node[data-id="rig"] input[type="file"][accept*=".glb"]').first()
      .setInputFiles(resolve(root, "examples/face/pip-rig.glb"));
    await p.waitForFunction(() => byId("rig").fields.model || byId("rig")._glbBytes);
    await p.evaluate(() => {
      scale = .96;
      panX = -431;
      panY = 15;
      applyWorld();
      redraw();
      return runGroup(["rig", "sync", "voice", "game"]);
    });
    const reports = await p.evaluate(() => graph.nodes.map(n =>
      [n.id, n.el.dataset.status, n.out?.report || n.el.querySelector(".err")?.innerText]));
    assert(reports.every(row => row[1] === "done"), JSON.stringify(reports));
    const report = reports.find(([id]) => id === "game")[2];
    assert.match(report, /^finished/);
    assert.match(report, /ok\s+each Game dialogue character speaks/);
    assert.deepEqual([recorded.chats.length, recorded.tts.length, recorded.images.length], [1, 0, 0]);
    const prompt = JSON.stringify(recorded.chats[0].messages);
    assert.match(prompt, /kitNetwork\.voice/);
    assert.doesNotMatch(prompt, /data:(audio|model|image)|mouthCues|nanoodleFace|\.currentTime/);
    const stage = p.locator('.node[data-id="game"] .gamestage');
    await stage.locator("[data-play]").click();
    const game = stage.frameLocator("iframe");
    const line = game.locator("#line");
    await line.fill("Next level is 4!");
    await line.press("Enter");
    await game.locator('html[data-voiced="true"]').waitFor({ state: "attached" });
    assert.equal(await game.locator("#caption").textContent(), "Next level is 4!");
    assert(await line.evaluate(el => el.clientWidth >= 155 && document.querySelector("#game").clientWidth >= 310));
    assert.deepEqual(await line.evaluate(() => [self.origin, !!window.art.audio, window.artInfo.model.face.dialogue]),
      ["null", false, true]);
    const clip = await p.evaluate(() => {
      const boxes = graph.nodes.map(n => n.el.getBoundingClientRect());
      for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) {
        if (a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)
          throw Error("Two cards overlap after a Voice Network game run.");
      }
      const x = Math.floor(Math.min(...boxes.map(b => b.x))) - 18;
      const y = Math.floor(Math.min(...boxes.map(b => b.y))) - 18;
      return { x, y, width: Math.ceil(Math.max(...boxes.map(b => b.right))) + 18 - x,
        height: Math.ceil(Math.max(...boxes.map(b => b.bottom))) + 18 - y };
    });
    assert.ok(clip.y + clip.height < await p.locator("#describebar").evaluate(el => el.getBoundingClientRect().top));
    await p.screenshot({ path: input("star-catcher-editor.png"), clip });
    await game.locator("#game").press("m");
    await line.evaluate(() => delete document.documentElement.dataset.voiced);
    await line.fill("Silent practice");
    await game.getByRole("button", { name: "Lip sync" }).click();
    assert.deepEqual(await line.evaluate(() => [
      window.game.state().muted, document.querySelector("#caption").textContent, !!document.documentElement.dataset.voiced,
    ]), [true, "Silent practice", false]);
    console.log("Star Catcher used the connected voice in the sandbox with a fitted face and one authored Game reply.");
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

// A signed-out maker can find the reusable two-card example by its node
// name and audition a narrator before deciding to build a game.
async function narrator() {
  const ctx = await setup(false), before = requests.length;
  await ctx.addInitScript(observeSpeech);
  const p = await ctx.newPage();
  try {
    await p.goto(origin + "/#examples", { waitUntil: "domcontentloaded" });
    await p.locator("#examplessearch").fill("Voice Network");
    const card = p.locator('#exampleslist [data-slug="echo-steps"]');
    await card.waitFor();
    const play = card.locator(".ex-actions a");
    assert.equal(await play.getAttribute("href"), "examples/face/echo-steps/");
    assert.match(await play.textContent(), /Play the game/);
    await card.locator("button").click();
    await p.waitForFunction(() => exampleGuide?.copy.slug === "echo-steps");
    await p.waitForSelector('#eglesson[href="/examples/face/echo-steps/"]', { state: "attached" });
    const box = p.locator('.node[data-id="voice"]');
    await box.locator("[data-speakline]:enabled").waitFor();
    const loaded = await p.evaluate(() => ({
      types: graph.nodes.map(n => n.type), links: graph.links.map(({ from, to }) => ({ from, to })),
    }));
    const file = graph("voice-game");
    assert.deepEqual(loaded.types, ["voicenet", "game"]);
    assert.deepEqual(loaded.links, file.links.map(({ from, to }) => ({ from, to })));
    await box.locator('[data-f="speaker"]').selectOption("bright");
    await box.locator("[data-testline]").fill("Listen to these numbers.");
    await box.locator("[data-speakline]").click();
    await p.locator('html[data-voiced="true"]').waitFor({ state: "attached" });
    assert.equal(requests.length, before);
    await p.screenshot({ path: input("echo-steps-editor.png") });
    console.log("Opened the narrator example, confirmed the Network wire and auditioned a new line for free.");

    // A downloaded, edited graph has no matching gallery guide. The camera
    // should fit it on this phone unless the file saved a view explicitly.
    await p.setViewportSize({ width: 390, height: 844 });
    const game = { ...file.nodes.find(n => n.type === "game"), x: 3200, y: -1800 };
    const load = async data => {
      const prev = await p.evaluateHandle(() => graph);
      await p.locator("#loadfile").setInputFiles({
        name: "echo.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
      });
      await p.waitForFunction(old => graph !== old, prev);
      await prev.dispose();
    };
    const silent = { v: 1, nodes: [game], links: [] };
    await load(silent);
    assert(await p.evaluate(() => graphFitsViewport(1)));
    await p.locator('.node .port[data-dir="in"][data-port="network"]').press("/");
    await p.locator('#quickadd button[data-type="voicenet"]').click();
    await p.locator(".node [data-speakline]:enabled").waitFor();
    await p.locator(".node [data-testline]").fill("Another private audition.");
    await p.locator("#undo").click();
    assert.deepEqual(await p.evaluate(() => graph.nodes.map(n => n.type)), ["game"]);
    assert.equal(await p.locator('.node textarea[data-f="prompt"]').inputValue(), game.fields.prompt);
    const view = { panX: 91, panY: 33, scale: 0.75 };
    await load({ ...silent, view });
    assert.deepEqual(await p.evaluate(() => ({ panX, panY, scale })), view);
    assert.equal(requests.length, before);
    console.log("A portable file fit the phone. One Undo removed the speaker after a private audition. A saved camera stayed put.");
  } catch (err) {
    await p.screenshot({ path: input("echo-steps-error.png") });
    throw err;
  } finally {
    await ctx.close();
  }
}

// A single Voice Network is a free audition in the editor, the player and
// the exported app. Its preview text never enters a saved workflow.
async function voiceNetwork() {
  const ctx = await setup(false), before = requests.length;
  await ctx.addInitScript(observeSpeech);
  const p = await ctx.newPage();
  const g = graph("voice-local");
  const cast = "Pip = bright\nSol = warm\nLux = clear\nMoss = deep";
  const picks = ["", "pip", "sol", "lux", "moss"];
  const say = async (app, line) => {
    await line.evaluate(() => delete document.documentElement.dataset.voiced);
    await line.fill("We found nine coins.");
    await line.press("Enter");
    const speaking = app.locator('html[data-voiced="true"]');
    await speaking.waitFor({ state: "attached" });
    return speaking.getAttribute("data-audio-hash");
  };
  const audition = async (app, line, selector) => {
    await selector.waitFor({ state: "visible" });
    assert.deepEqual(await selector.locator("option").evaluateAll(options => options.map(o => o.value)), picks);
    const heard = [];
    for (const id of picks) {
      await selector.selectOption(id);
      heard.push(await say(app, line));
    }
    assert.equal(heard[0], heard[1]);
    assert.equal(new Set(heard).size, 4);
    return heard;
  };
  async function run(app) {
    await app.locator("#app-run").click();
    const line = app.locator("#app-output .voice-test input").first();
    await line.waitFor().catch(async () => { throw Error((await app.locator("body").innerText()).slice(-780)); });
    return audition(app, line, app.locator("#app-output .voice-test select").first());
  }
  try {
    await p.goto(link("/", g), { waitUntil:"domcontentloaded" });
    await p.locator('#emptycanvas[data-ready="1"]').waitFor({ state: "attached" });
    if (await p.locator("#hintx").isVisible()) await p.locator("#hintx").click();
    const box = p.locator('.node[data-id="voice"]');
    await box.locator('[data-speakline]:enabled').waitFor();
    await box.locator('[data-f="speaker"]').selectOption("bright");
    await box.locator('[data-f="delivery"]').selectOption("gentle");
    await box.locator('[data-f="pace"]').fill("85");
    const rules = box.locator('[data-f="pronunciations"]');
    await box.locator("details").filter({ has: p.locator('[data-f="pronunciations"]') }).locator("summary").click();
    await rules.fill("Nyx = nicks");
    const selector = box.locator("[data-trycast]");
    assert.equal(await selector.isVisible(), false);
    await box.locator("details").filter({ has: p.locator('[data-f="cast"]') }).locator("summary").click();
    await box.locator('[data-f="cast"]').fill(cast);
    const heard = await audition(p, box.locator("[data-testline]"), selector);
    const fields = await p.evaluate(() => byId("voice").fields);
    assert.deepEqual(fields, { speaker:"bright", delivery:"gentle", pace:"85", pronunciations:"Nyx = nicks", cast });
    await p.evaluate(() => runGroup(["voice"]));
    const result = await p.evaluate(() => byId("voice").out);
    assert.deepEqual(Object.keys(result), ["network"]);
    assert.deepEqual(JSON.parse(result.network), { version:1, kind:"voice", speaker:"bright", delivery:"gentle", pace:85, pronunciations:"nyx = nicks", cast:cast.toLowerCase() });
    g.nodes[0].fields = fields;
    await p.goto(link("/play", g), { waitUntil:"domcontentloaded" });
    assert.deepEqual(await run(p.frameLocator("#appframe")), heard);
    const [file] = await Promise.all([p.waitForEvent("download"), p.locator("#export").click()]);
    await file.saveAs(input("voice-player.html"));
    assert.doesNotMatch(readFileSync(input("voice-player.html"), "utf8"), /We found nine coins/);
    offline = true;
    const tab = await ctx.newPage();
    await tab.goto(pathToFileURL(input("voice-player.html")).href);
    assert.deepEqual(await run(tab), heard);
    assert.equal(requests.length, before);
    console.log("All four voices matched in the editor, signed-out player and offline export.");
  } catch (err) {
    await p.screenshot({ path: input("voice-player-error.png") });
    throw err;
  } finally {
    offline = false;
    await ctx.close();
  }
}

async function compare() {
  const ctx = await setup(false);
  await ctx.addInitScript(observeSpeech);
  await ctx.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async text => { window.copied = text; } },
    });
  });
  const page = await ctx.newPage();
  const errors = [], traffic = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", r => { if (/^https?:/.test(r.url())) traffic.push(r.url()); });
  const route = "/examples/face/starport-radio/compare/";
  const play = async delivery => {
    await page.locator("html").evaluate(root => delete root.dataset.voiced);
    await page.locator(`[data-delivery="${delivery}"]`).click();
    const active = page.locator('html[data-voiced="true"]');
    await active.waitFor({ state: "attached" });
    const hash = await active.getAttribute("data-audio-hash");
    // A short line may have ended before a busy browser can click Stop.
    await page.keyboard.press("Escape");
    assert(await page.locator("#stop").isDisabled());
    return hash;
  };
  try {
    await page.goto(origin + route);
    for (const width of [320, 390, 1200]) {
      await page.setViewportSize({ width, height: 840 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    const modes = ["natural", "upbeat", "gentle"];
    const samples = [];
    for (const mode of modes) samples.push(await play(mode));
    assert.equal(new Set(samples).size, 3);
    await page.click('[data-model="4"]');
    assert.equal(await play("natural"), samples[0]);
    assert.notEqual(await play("upbeat"), samples[1]);
    await page.click('[data-model="5"]');
    await page.locator("summary").first().click();
    await page.check("#disable");
    for (const mode of modes) assert.equal(await play(mode), samples[0]);
    await page.fill("#input", "My personal draft.");
    await page.click("#copy");
    assert.equal(await page.evaluate(() => window.copied), "https://nanoodle.com" + route);
    assert.deepEqual(traffic, [origin + route]);
    const [item] = await Promise.all([page.waitForEvent("download"), page.click("#offline")]);
    const copy = input("starport-compare.html");
    await item.saveAs(copy);
    assert.equal(readFileSync(copy, "utf8") === read("examples/face/starport-radio/compare/index.html"), true);
    await page.click("#watch");
    assert.equal(await page.locator("dialog[open] video track").count(), 6);
    await page.click("#close");
    offline = true;
    await page.goto(pathToFileURL(copy).href);
    assert.equal(await page.locator("#offline").isVisible(), false);
    assert.equal(await play("gentle"), samples[2]);
    assert.deepEqual(errors, []);
    console.log("Comparison uses the three learned deliveries and shares a clean link and offline page.");
  } finally {
    offline = false;
    await ctx.close();
  }
}

async function starport() {
  const ctx = await setup(false), before = requests.length;
  await ctx.addInitScript(observeSpeech);
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", e => errors.push(e.message));
  const app = p.frameLocator("#play");
  const hear = async (host, key) => {
    const text = host.locator("#line");
    await text.evaluate(() => delete document.documentElement.dataset.voiced);
    await text.fill("I found the blue flag!");
    await host.locator("#scene").focus();
    await p.keyboard.press(key);
    const active = host.locator('html[data-voiced="true"]');
    await active.waitFor({ state: "attached" });
    const hash = await active.getAttribute("data-audio-hash");
    await p.keyboard.press("Escape");
    return hash;
  };
  async function deliveries(host, natural) {
    const play = async style => {
      await host.locator("html").evaluate(node => delete node.dataset.voiced);
      const button = host.locator(`[data-style="${style}"]`);
      await button.click();
      const active = host.locator('html[data-voiced="true"]');
      await active.waitFor({ state: "attached" });
      assert.equal(await button.getAttribute("aria-pressed"), "true");
      return [await active.getAttribute("data-audio-hash"), Number(await active.getAttribute("data-audio-length"))];
    };
    const [upbeat, quick] = await play("upbeat");
    const [gentle, slow] = await play("gentle");
    const [again, regular] = await play("natural");
    assert.equal(again, natural, "Delivery should preserve the selected actor, line and take");
    assert.equal(new Set([again, gentle, upbeat]).size, 3);
    assert.ok(quick < regular && regular < slow, "Compare the duration of the three real audio buffers");
    await p.keyboard.press("Escape");
  }
  async function download(id) {
    const [file] = await Promise.all([p.waitForEvent("download"), p.locator(id).click()]);
    return readFileSync(await file.path(), "utf8");
  }
  try {
    await p.goto(origin + "/examples/face/starport-radio/index.html");
    const wiring = p.locator(".mouths summary");
    await wiring.click();
    assert(await p.getByRole("link", { name: "See the 3D wiring" }).isVisible());
    await wiring.click();
    await app.locator("#line").waitFor();
    await p.waitForFunction(() => !!document.querySelector("#play").style.height);
    await p.screenshot({ path: input("radio-desktop.png"), fullPage: true });
    const pip = await hear(app, "Digit1"), moss = await hear(app, "Digit4");
    assert.notEqual(pip, moss);
    await deliveries(app, moss);
    const takes = new Set([pip]);
    for (const value of ["2", "3", "4"]) {
      await app.locator("#take").selectOption(value);
      takes.add(await hear(app, "Digit1"));
    }
    assert.equal(takes.size, 4, "Pip should have four different readings");
    await app.locator("#take").selectOption("1");
    assert.equal(await hear(app, "Digit1"), pip);
    await p.selectOption("#pip", "3");
    assert.equal(await p.inputValue("#moss"), "0");
    await p.reload();
    assert.equal(await p.locator("#pip:enabled").inputValue(), "3");
    assert.equal(await hear(app, "Digit1"), moss);
    const graph = JSON.parse(await download("#graphFile"));
    assert.match(graph.nodes[0].fields.cast, /Pip = deep/);
    assert.doesNotMatch(JSON.stringify(graph), /blue flag/);
    const edit = await p.locator("#edit").getAttribute("href");
    assert.deepEqual(JSON.parse(Buffer.from(edit.split("#j=")[1], "base64url")), graph);
    const saved = await download("#save");
    assert.doesNotMatch(saved, /blue flag|radioHeight/);
    await p.locator("#toggle").click();
    await app.locator("#quiz:disabled").waitFor({ state: "attached" });
    assert.doesNotMatch(await download("#save"), /function voicePlayer/);
    assert.deepEqual(JSON.parse(await download("#graphFile")).links, []);
    await p.locator("#wire").click();
    await p.locator("#reset").click();
    await p.setViewportSize({ width: 390, height: 844 });
    await app.locator("#quiz:enabled").waitFor();
    assert.equal(await hear(app, "Digit1"), pip);
    assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth));
    await p.screenshot({ path: input("radio-phone.png"), fullPage: true });
    offline = true;
    writeFileSync(input("radio-saved.html"), saved);
    await p.goto(pathToFileURL(input("radio-saved.html")).href);
    assert.equal(await hear(p, "Digit4"), pip);
    await p.locator("#take").selectOption("3");
    assert.equal(await hear(p, "Digit4"), [...takes][2], "Saved games keep the selected character's takes");
    await deliveries(p, [...takes][2]);
    assert.equal(requests.length, before);
    assert.deepEqual(errors, []);
    console.log("Starport Radio swaps voices across reload, saves the new cast and disconnects to captions.");
  } catch (error) {
    await p.screenshot({ path: input("radio-error.png"), fullPage: true });
    throw error;
  } finally {
    offline = false;
    await ctx.close();
  }
}

async function player(live = false) {
  const sample = live ? "pip-dialogue-local" : "pip-local";
  const prefix = live ? "dialogue" : "face";
  const ctx = await setup(false),
    p = await ctx.newPage();
  if (live) await ctx.addInitScript(observeSpeech);
  const run = async (app, page) => {
    const m = app.locator('#app-inputs input[type="file"][accept*=".glb"]');
    await m.setInputFiles(input("pip-rig.glb"));
    const voice = app.locator('#app-inputs input[type="file"][accept*="audio"]');
    if (live) {
      assert.equal(await voice.count(), 0);
      const mode = app.locator('select:has(option[value="game"])').first();
      assert.equal(await mode.inputValue(), "game");
      const transcript = app.locator('.field:has(> label:text-is("English dialogue"))').first();
      assert.equal(await transcript.evaluate(row => row.hidden), true);
    } else await voice.setInputFiles(input("pip.wav"));
    await app.locator("#app-run").click();
    const stage = app.locator("#app-output [data-craftstage]").first();
    await stage.waitFor({ timeout: 135000 }).catch(async () => {
      throw Error((await app.locator("body").innerText()).slice(-780));
    });
    if (live) {
      const line = stage.locator('input[type="text"]');
      await line.fill("I have seven stars!");
      await stage.getByRole("button", { name: "Preview lips", exact: true }).click();
      await stage.getByRole("button", { name: "Stop", exact: true }).waitFor();
      await stage.getByRole("button", { name: "Preview lips", exact: true }).waitFor();
      assert.equal(await app.locator("html[data-voiced]").count(), 0);
    } else await play(stage);
    await page.screenshot({ path: input(prefix + (offline ? "-offline.png" : "-player.png")) });
  };
  try {
    await p.goto(link("/play", graph(sample)), { waitUntil: "domcontentloaded" });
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
    assert.ok(command.startsWith('npx nanoodle@0.41.1 run "'));
    assert.match(command, /^npx nanoodle@[\d.]+ run "[^"]*#a=[\w-]+"/);
    assert.match(command, /--input "[^"]+=@model1\.glb"/);
    if (live) assert.doesNotMatch(command, /@audio/);
    else assert.match(command, /--input "[^"]+=@audio1\.mp3"/);
    assert.equal(command.match(/--input /g)?.length, live ? 1 : 2);
    const hint = await p.locator("#agenthint").textContent();
    assert.match(hint, /without an API key/);
    assert.match(hint, /sandbox enabled/);
    assert.doesNotMatch(hint, /balance|FFmpeg/);
    await p.locator("#agentmcp summary").click();
    assert.equal(await p.locator("#agentgraphdl").isVisible(), true);
    const [graphFile] = await Promise.all([p.waitForEvent("download"), p.locator("#agentgraphdl").click()]);
    const saved = JSON.parse(readFileSync(await graphFile.path(), "utf8"));
    assert.deepEqual(saved.links, graph(sample).links);
    assert.equal(saved.nodes.find((n) => n.id === "sync").type, "lipsync3d");
    assert.doesNotMatch(JSON.stringify(saved), /data:|offline-key|\.wav|\.glb/);
    writeFileSync(input(prefix + "-command.txt"), command + "\n");
    await p.keyboard.press("Escape");
    console.log("Agent offered the release, required file inputs and the clean graph.");
    await run(f, p);
    const [file] = await Promise.all([p.waitForEvent("download"), p.locator("#export").click()]);
    await file.saveAs(input(prefix + "-player.html"));
    offline = true;
    const tab = await ctx.newPage();
    await tab.goto(pathToFileURL(input(prefix + "-player.html")).href);
    console.log("Exported app with network blocked");
    const still = tab.locator("#app-output .nd-sample img.rmain").first();
    await still.waitFor();
    await still.evaluate(img => img.decode());
    assert.ok(await still.evaluate(img => img.naturalWidth > 0 && img.src.startsWith("data:image/")));
    assert.equal(await tab.locator("#app-output [data-craftstage]").count(), 0);
    assert.doesNotMatch(await tab.locator("#app-output").innerText(), /Not finished/);
    assert.deepEqual(await tab.evaluate(() => window.NOODLE_SAMPLES.map(s => [s.type,s.port,s.ptype])),
      [["lipsync3d", "image", "image"]]);
    await run(tab, tab);
  } catch (err) {
    await p.screenshot({ path: input(prefix + "-player-error.png") });
    throw err;
  } finally {
    offline = false;
    await ctx.close();
  }
}
try {
  const checks = { lesson, editor, narrator, starport, compare, "voice-network": voiceNetwork, dialogue, "star-catcher": starCatcher, complete, crew, player, "dialogue-player": () => player(true) };
  const selected = Object.keys(checks).filter((name) => process.argv.includes("--" + name));
  for (const name of selected.length ? selected : Object.keys(checks)) await checks[name]();
  assert.deepEqual(problems, []);
  console.log("Browser checks passed");
} finally {
  await browser.close();
  server.close();
}

#!/usr/bin/env node
// Real editor, sandboxed app and downloaded HTML. Every HTTP request is
// answered here from disk or a scripted NanoGPT response, even for the file.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const root = resolve(import.meta.dirname, "..");
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const origin = "https://nanoodle.invalid", model = "google/gemini-4-helium";
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".css":"text/css", ".svg":"image/svg+xml", ".webp":"image/webp", ".png":"image/png", ".woff2":"font/woff2" };
const rules = (await readFile(join(root, "_headers"), "utf8")).split("\n");
const policy = path => rules.slice(rules.indexOf(path) + 1).find(line => line.includes("Content-Security-Policy:")).split("Policy: ")[1];
const reply = ["```diff", "--- a/motion.json", "+++ b/motion.json", "@@ -2,1 +2,1 @@",
  '-  "path": "drift",', '+  "path": "orbit",', "```"].join("\n");

const film = { id:"film", type:"animate2d", x:480, y:40, fields:{ duration:"2", aspect:"16:9" } };
const jelly = { v:1, nodes:[film], links:[] };
const into = (node, port, input) => ({ id:input, from:{ node, port }, to:{ node:"film", port:input } });
const layout = JSON.stringify({ cell:[48,48], clips:{ idle:{ row:0, frames:2, seconds:1 }, blink:{ row:1, frames:2, seconds:1 } } });
const invalid = [[{ plan:"{" }, /motion plan needs valid JSON/i], [{ rows:"{" }, /sprite layout needs valid JSON/i],
  [{ wrongWire:true }, /connect a text output/i], [{ joined:true }, /Motion director takes text/i]];
function directed({ plan, rows = layout, wrongWire, joined } = {}) {
  const nodes = [
    { id:"director", type:"motiondirector", x:20, y:20, fields:{ model, prompt:"Use an orbit", plan } },
    { id:"sprite", type:"upload", x:20, y:440, fields:{} },
    { id:"rows", type:"text", x:20, y:850, fields:{ text:rows } },
    { ...film, fields:{ ...film.fields, clip:"blink" } },
  ];
  const links = [into("director","text","plan"), into("sprite","image","image"), into("rows","text","layout")];
  const prompt = { node:"director", port:"prompt" };
  if (wrongWire) links.push({id:"wrong",from:{node:"sprite",port:"image"},to:prompt});
  if (joined) {
    // A malformed import can pass an image through an ordinary text output.
    nodes.push({id:"prefix",type:"text",x:0,y:1250,fields:{text:"Move"}}, {id:"join",type:"join",x:430,y:1250,fields:{sep:""}});
    links.push({id:"a",from:{node:"prefix",port:"text"},to:{node:"join",port:"a"}},
      {id:"b",from:{node:"sprite",port:"image"},to:{node:"join",port:"b"}},
      {id:"joined",from:{node:"join",port:"text"},to:prompt});
  }
  return { v:1, nodes, links };
}

// The chosen clip alternates red and blue. The other row must never appear.
async function sheet(page) {
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = c.height = 96;
    for (const [i, color] of ["lime", "lime", "red", "blue"].entries()) {
      g.fillStyle = color;
      g.beginPath(); g.arc(24 + 48 * (i % 2), i < 2 ? 24 : 72, 16, 0, Math.PI * 2); g.fill();
    }
    return c.toDataURL().split(",")[1];
  });
  return { name:"sprite.png", mimeType:"image/png", buffer:Buffer.from(png, "base64") };
}

// Use the same MP4 sample tables as Video → frames. Decode every picture
// in presentation order, without seeking a player or relying on wall time.
async function inspect(video, sprite) {
  const result = await video.evaluate(async el => {
    const bytes = new Uint8Array(await (await fetch(el.src)).arrayBuffer());
    const [track] = window.NanoodleEngine.MP4CAT.parseMp4(bytes, true).tracks;
    const { width, height, samples, timescale } = track, description = track.codecCfg.subarray(8);
    const codec = "avc1." + [...description.slice(1, 4)].map(n => n.toString(16).padStart(2, "0")).join("");
    const ctx = new OffscreenCanvas(160, 90).getContext("2d", { willReadFrequently:true });
    const rows = [];
    let first, failure, ticks = 0;
    const decoder = new VideoDecoder({ error:e => { failure = e; }, output(frame) {
      ctx.drawImage(frame, 0, 0, 160, 90); frame.close();
      const pixels = ctx.getImageData(0, 0, 160, 90).data;
      first ??= pixels;
      let red = 0, blue = 0, green = 0, bright = 0, x = 0, y = 0, moved = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
        if (Math.abs(r-first[i]) + Math.abs(g-first[i+1]) + Math.abs(b-first[i+2]) > 40) moved++;
        if (r > 140 && g > 170 && b > 170) bright++;
        if (g > 170 && r < 70 && b < 70) green++;
        if (r > 170 && b < 70 && g < 70) red++;
        else if (b > 170 && r < 70 && g < 70) blue++;
        else continue;
        x += i / 4 % 160; y += Math.floor(i / 640);
      }
      rows.push({ red, blue, green, bright, x:x/(red+blue || 1), y:y/(red+blue || 1), moved });
    } });
    decoder.configure({ codec, description });
    for (const s of samples) {
      decoder.decode(new EncodedVideoChunk({ type:s.sync ? "key" : "delta",
        timestamp:Math.round((ticks + s.cts) * 1e6 / timescale), data:bytes.subarray(s.offset, s.offset + s.size) }));
      ticks += s.dur;
    }
    await decoder.flush();
    if (failure) throw failure;
    decoder.close();
    return { width, height, seconds:ticks / timescale, rows };
  });
  const { width, height, seconds, rows } = result;
  assert.ok(Math.abs(width / height - 16 / 9) < .01 && Math.abs(seconds - 2) < .01, JSON.stringify({ width, height, seconds }));
  assert.equal(rows.length, 48, "two seconds at 24 fps");
  assert.ok(rows.some(r => r.moved > 80), "there is visible movement");
  if (!sprite) {
    assert.ok(rows.some(r => r.bright > 20), "the moon jelly is visible against the water");
    return;
  }
  assert.ok(rows.every(r => r.green < 10), "the idle row stayed hidden");
  assert.ok(rows.every((r, i) => i % 24 < 12 ? r.red > 50 && r.blue < 10 : r.blue > 50 && r.red < 10),
    "the blink clip switched frames every half second");
  assert.ok(rows[0].x - rows[24].x > 30 && rows[12].y - rows[36].y > 15,
    "the sprite orbited right, down, left, up");
}

const browser = await chromium.launch({ executablePath:process.env.NANOODLE_CHROMIUM || undefined });
const temp = await mkdtemp(join(tmpdir(), "nanoodle-motion-"));
async function journey(paid) {
  const context = await browser.newContext({ locale:"en-US", viewport:{ width:1280, height:900 } });
  const errors = [], asked = [];
  let file = false;
  await context.addInitScript(signed => {
    delete Navigator.prototype.serviceWorker; // inaccessible in the sandboxed player
    if (window === window.top && signed && location.protocol !== "about:") localStorage.setItem("ngpt_key", "nano-offline-fixture");
  }, paid);
  context.on("page", page => page.on("pageerror", e => errors.push(e.message)));
  await context.route(/^https?:/, async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (!file && url.origin === origin && req.method() === "GET") {
      const name = resolve(root, "." + ({ "/":"/index.html", "/play":"/play.html" }[path] || path));
      if (!name.startsWith(root + sep)) return route.abort();
      const body = await readFile(name).catch(() => null);
      if (!body) return route.fulfill({ status:404 });
      const headers = path === "/" || path === "/play" ? { "Content-Security-Policy":policy(path) } : {};
      return route.fulfill({ body, headers, contentType:mime[extname(name)] || "application/octet-stream" });
    }
    if (url.origin === "https://nano-gpt.com" && (!file || paid)) {
      const headers = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"*" };
      if (req.method() === "OPTIONS") return route.fulfill({ headers, status:204 });
      if (paid && path === "/api/check-balance") return route.fulfill({ headers, json:{ usd_balance:10 } });
      if (req.method() === "GET" && /^\/api\/v1\/(?:decision-|image-|video-|audio-)?models$/.test(path)) return route.fulfill({ headers, json:{
        data:path === "/api/v1/models" ? [{ id:model, name:"Offline director", pricing:{ prompt:1, completion:4 } }] : [] } });
      if (path === "/api/v1/chat/completions" && req.method() === "POST") {
        const body = req.postDataJSON();
        asked.push(body);
        if (body.stream) return route.fulfill({ headers, contentType:"text/event-stream",
          body:"data: " + JSON.stringify({ choices:[{ delta:{ content:reply }, finish_reason:"stop" }], cost:.01 }) + "\n\ndata: [DONE]\n\n" });
        return route.fulfill({ headers, json:{ choices:[{ message:{ content:reply } }], cost:.01 } });
      }
    }
    errors.push(req.method() + " " + url.origin + path);
    return route.abort();
  });
  const expected = paid ? directed() : jelly;
  const url = (path, graph) => origin + path + "#g=" + gzipSync(JSON.stringify(graph)).toString("base64url");
  const checkRequests = () => {
    assert.equal(asked.length, paid ? 1 : 0, "one chat for direction, none for rendering");
    if (paid) {
      const body = asked.pop();
      assert.equal(body.model, model);
      const text = body.messages.map(m => m.content).join("\n");
      assert.match(text, /Use an orbit/); assert.match(text, /motion\.json/); assert.match(text, /"path": "drift",/);
    }
    assert.deepEqual(errors, []);
  };
  try {
    const page = await context.newPage(), art = await sheet(page);
    const editor = async (graph, flash) => {
      await page.goto("about:blank");
      await page.goto(url("/?product=off&na=0", graph), { waitUntil:"domcontentloaded" });
      await page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
      assert.equal(await page.evaluate(() => byId("film")?.type), "animate2d");
      if (paid) {
        await page.locator('.node[data-id="sprite"] [data-upfile]').setInputFiles(art);
        await page.waitForFunction(() => byId("sprite").fields.image);
      }
      await page.locator("#run").click();
      if (flash) {
        await page.locator("#status").filter({ hasText:flash }).waitFor({ state:"attached" });
        return;
      }
      await page.locator('.node[data-id="film"][data-status="done"], .node[data-status="error"]').first().waitFor({ state:"attached", timeout:60000 });
    };
    if (paid) {
      for (const [bad, reason] of invalid) {
        await editor(directed(bad), bad.wrongWire && reason);
        if (!bad.wrongWire) assert.match(await page.locator('.node[data-status="error"] .result').first().innerText(), reason);
        assert.equal(asked.length, 0, "invalid static inputs stopped the director");
        assert.equal(await page.evaluate(() => !!byId("film").out?.video), false);
      }
    }
    await editor(expected);
    const card = page.locator('.node[data-id="film"]');
    assert.equal(await card.getAttribute("data-status"), "done", await card.innerText());
    if (paid) assert.equal(JSON.parse(await page.evaluate(() => byId("director").out.text)).path, "orbit");
    await inspect(card.locator(".result video").first(), paid);
    checkRequests();
    // Retrying the same output reuses its video and never repeats the chat.
    const reused = await page.evaluate(async () => {
      const video = byId("film").out.video;
      await runGroup(["film"]);
      return byId("film").el.dataset.status === "done" && byId("film").out.video === video;
    });
    assert.ok(reused, "the same inputs gave the same file");
    assert.equal(asked.length, 0);
    if (!paid) {
      const paired = await page.evaluate(() => {
        const art = addNode("draw2d", 0, 0, {});
        const port = art.el.querySelector('.port[data-dir="out"][data-port="layout"]');
        quickSpawn("animate2d", 400, 400, "out", "text", port);
        const wires = graph.links.filter(l => l.from.node === art.id).map(l => [l.from.port,l.to.port]);
        undo();
        return { wires, left:graph.links.length, types:graph.nodes.map(n=>n.type).sort() };
      });
      assert.deepEqual(paired, { wires:[["sheet","image"],["layout","layout"]], left:0, types:["animate2d","draw2d"] });
      const sources = await page.evaluate(async () => {
        const tools = await motionMedia(), { animate } = await loadMotion();
        const film = { fields:{ duration:1, path:"still" } };
        const render = async (label, width = "16") => {
          const src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="'
            + width + '" height="16" fill="white"/><text y="14">' + label + '</text></svg>';
          return (await animate(film, { image:src }, tools)).video;
        };
        return [await render("A"), await render("A"), await render("Ł"), await render("A", "100%")];
      });
      assert.equal(sources[0], sources[1]);
      assert.equal(new Set(sources).size, 3, "SVG text and literal percentages survive the cache key");
    }

    const runApp = async (app, reason) => {
      if (paid) await app.locator('#app-inputs input[type="file"]').first().setInputFiles(art);
      await app.locator("#app-run").click();
      if (reason) {
        await app.locator("#app-status").filter({ hasText:reason }).waitFor();
        assert.equal(asked.length, 0, "the app rejected invalid inputs before chat");
        return;
      }
      const video = app.locator('.card.nd-latest[data-node="film"] video').first();
      await video.waitFor({ timeout:60000 }).catch(async () => { throw Error((await app.locator("body").innerText()).slice(0, 900)); });
      await inspect(video, paid);
      checkRequests();
    };
    const player = async (graph, reason) => {
      await page.goto("about:blank");
      await page.goto(url("/play", graph), { waitUntil:"domcontentloaded" });
      await runApp(page.frameLocator("#appframe"), reason);
    };
    if (paid) for (const [bad, reason] of invalid) await player(directed(bad), reason);
    await player(expected);
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export").click()]);
    const saved = join(temp, "motion.html");
    await download.saveAs(saved);
    const html = await readFile(saved, "utf8");
    assert.ok(!html.includes("nano-offline-fixture"), "the file includes no saved key");
    file = true;
    await context.setOffline(true);
    const copy = await context.newPage();
    await copy.goto(pathToFileURL(saved).href);
    assert.equal(await copy.evaluate(() => typeof window.NoodleMotion?.animate), "function");
    await runApp(copy);
    console.log(paid ? "✓ One mocked chat per orbit, applied by Patchling in the editor, app and download"
      : "✓ Animate 2D runs signed out in the editor and app, and offline in one downloaded file");
  } finally {
    await context.close();
  }
}
try {
  await journey(false);
  await journey(true);
} finally {
  await browser.close();
  await rm(temp, { recursive:true, force:true });
}

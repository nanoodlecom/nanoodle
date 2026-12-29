// Browser journey for the local time pickers in the editor, form and offline app.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { checkFramePixels } from "./lib/frame-check.mjs";

function tone() {
  const rate = 8000, samples = 2 * rate, b = Buffer.alloc(samples * 2 + 44);
  b.write("RIFF"); b.writeUInt32LE(b.length - 8, 4); b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write("data", 36); b.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) b.writeInt16LE(Math.round(Math.sin(i / 4) * (i < rate ? 3500 : 750)), 44 + i * 2);
  return { name: "tone.wav", mimeType: "audio/wav", buffer: b };
}

const node = (id, type, x, fields = {}) => ({ id, type, x, y: id === "n2" ? 360 : 0, fields });
const wire = (from, to, port) => ({ id: "l" + to, from: { node: from, port }, to: { node: to, port } });
const graph = {
  v: 1, view: { panX: 15, panY: 145, scale: .9 },
  nodes: [
    node("n1", "aupload", 0), node("n2", "vupload", 0),
    node("n3", "trim", 320, { start: .2, length: 1.3 }),
    node("n4", "trimvideo", 640, { start: .5, length: 1, size: "keep" }),
    node("n5", "vframes", 960, { frames: 5, dir: "start", gap: 1.2, stride: 2, startSec: .125, endSec: .292 }),
  ], links: [wire("n1", "n3", "audio"), wire("n2", "n4", "video"), wire("n2", "n5", "video")],
};

async function pixels(video) {
  return video.evaluate(async v => {
    const limit = performance.now() + 8000;
    while ((v.seeking || v.readyState < 2) && performance.now() < limit) await new Promise(r => setTimeout(r, 20));
    const ctx = document.createElement("canvas").getContext("2d");
    ctx.drawImage(v, 0, 0, 1, 1);
    return ctx.getImageData(0, 0, 1, 1).data[0];
  });
}

async function audioPreview(timeline) {
  const button = timeline.locator("[data-listen]");
  await button.evaluate(el => {
    const proto = AudioBufferSourceNode.prototype, start = proto.start;
    proto.start = function(when, offset, duration) {
      proto.start = start;
      el.dataset.slice = JSON.stringify([offset, duration]);
      this.addEventListener("ended", () => { el.dataset.ended = "1"; });
      return start.call(this, when, offset, duration);
    };
  });
  await button.click();
  await timeline.locator('[data-ended="1"]').waitFor({ state: "attached", timeout: 8000 });
  assert.deepEqual(JSON.parse(await button.getAttribute("data-slice")), [.375, .75], "exact audio preview");
}

async function preview(timeline, end) {
  const button = timeline.locator("[data-listen]"), media = timeline.locator("video, audio");
  await media.evaluate(m => m.addEventListener("pause", () => m.dataset.stopped = "1", { once: true }));
  await button.click();
  await timeline.locator('[data-stopped="1"]').waitFor({ state: "attached", timeout: 8000 });
  const time = await media.evaluate(m => m.currentTime);
  assert.ok(Math.abs(time - end) < .15, "preview stopped at " + time + " instead of " + end);
}

async function exercise(page, form, clip, editor = false) {
  const scope = editor ? "#world" : "#app-inputs";
  await form.locator(scope + ' input[accept="audio/*"]').setInputFiles(tone());
  await form.locator(scope + ' input[accept="video/*"]').setInputFiles(clip);
  if (!editor) {
    const panel = form.locator("details.opt");
    if (!await panel.evaluate(el => el.open)) await panel.locator("summary").first().click();
  }
  const cards = form.locator(scope + " [data-media-timeline]");
  const audio = cards.nth(0), video = cards.nth(1), frames = cards.nth(2);
  const field = (card, key, label) => editor
    ? card.locator("..").locator('[data-f="' + key + '"]') : card.locator("..").getByLabel(label, { exact: true });
  const start = field(audio, "start", "Start (s)"), length = field(audio, "length", "Length (s)");
  const left = audio.locator('[data-edge="start"]');
  await left.waitFor({ timeout: 10000 });
  await frames.locator("[data-picks]:not([hidden])").waitFor({ timeout: 10000 });
  for (const card of [audio, video]) {
    const drawn = await card.locator("canvas").evaluate(async canvas => {
      const ctx = canvas.getContext("2d"), end = performance.now() + 10000;
      while (performance.now() < end) {
        if (ctx.getImageData(canvas.width - 4, 60, 1, 1).data[3] > 0) return true;
        await new Promise(r => setTimeout(r, 40));
      }
      return false;
    });
    assert.ok(drawn, "waveform and filmstrip draw through the end");
  }
  // The six tile centers land on frame boundaries in the 60-picture gray
  // ramp. A native seek can choose either neighbor, never the previous tile.
  const tiles = await video.locator("canvas").evaluate(canvas => {
    const ctx = canvas.getContext("2d");
    return Array.from({ length: 6 }, (_, i) => ctx.getImageData(canvas.width * (i + .5) / 6, 60, 1, 1).data[0]);
  });
  tiles.forEach((red, i) => assert.ok(Math.abs(red - (20 + 3 * (5 + i * 10))) <= 5,
    "missing or stale filmstrip tile " + (i + 1) + " in " + tiles));

  await left.scrollIntoViewIfNeeded();
  const rect = await left.boundingBox(), strip = await audio.locator(".clip-strip").boundingBox();
  const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + strip.width / 8, y, { steps: 4 });
  await page.mouse.up();
  const moved = Number(await start.inputValue());
  assert.ok(Math.abs(moved - .45) < .025, "start handle moved the start field to " + moved);
  assert.ok(Math.abs(Number(await length.inputValue()) + moved - 1.5) < .001);
  await start.fill("0.375");
  await length.fill("0.75");
  assert.equal(await left.getAttribute("aria-valuenow"), "0.375");
  assert.equal(await audio.locator('[data-edge="end"]').getAttribute("aria-valuenow"), "1.125");
  await audioPreview(audio);

  await video.locator('[data-edge="end"]').press("ArrowLeft");
  assert.equal(await field(video, "length", "Length (s)").inputValue(), "0.9");
  await preview(video, 1.4);
  const image = frames.locator("video"), values = [await pixels(image)];
  await frames.getByRole("button", { name: "Next selected frame" }).click();
  values.push(await pixels(image));
  await frames.getByRole("button", { name: "Next selected frame" }).click();
  values.push(await pixels(image));
  checkFramePixels("selected frames", "cfr", values, [3, 5, 7]);
  await field(frames, "dir", "Start from").selectOption("end");
  checkFramePixels("reverse selection", "cfr", [await pixels(image)], [7]);
  await frames.locator('[data-edge="end"]').press("ArrowRight");
  assert.equal(await field(frames, "endSec", "Range end (s)").inputValue(), "0.392");
  await field(frames, "stride", "Frame stride").fill("");
  await field(frames, "gap", "Gap between frames (s)").fill("0.1");
  assert.equal(await frames.locator(".clip-marks span").count(), 3);
  if (editor) {
    assert.deepEqual(await page.evaluate(() => [byId("n3").fields.start, byId("n3").fields.length, byId("n4").fields.length, byId("n5").fields.endSec]),
      ["0.375", "0.75", "0.9", "0.392"]);
    await page.evaluate(() => runGroup(["n3", "n4", "n5"]));
    const results = await page.evaluate(() => ["n3", "n4", "n5"].map(id => byId(id).el.dataset.status));
    assert.deepEqual(results, ["done", "done", "done"]);
    for (const [id, selector, expected] of [["n3", "audio", .75], ["n4", "video", .9]]) {
      const clip = page.locator('[data-id="' + id + '"] .result ' + selector);
      const length = await clip.evaluate(async el => {
        const limit = performance.now() + 5000;
        while (!Number.isFinite(el.duration) && performance.now() < limit) await new Promise(r => setTimeout(r, 30));
        return el.duration;
      });
      assert.ok(Math.abs(length - expected) < .05, selector + " output length " + length);
    }
    await page.evaluate(() => {
      const text = addNode("text", 100, 900, { text: "500 milliseconds" });
      connect(text.id, "text", "n3", "start");
    });
    assert.equal(await left.getAttribute("aria-valuenow"), "0.5");
    assert.equal(await left.getAttribute("aria-disabled"), "true");
    await page.evaluate(() => removeLink(graph.links.find(l => l.to.node === "n3" && l.to.port === "start").id));
    assert.equal(await left.getAttribute("aria-valuenow"), "0.375", "disconnect restores the typed start");
    await page.evaluate(() => {
      removeLink("ln3");
      Object.assign(byId("n2").fields, { video: "", url: "https://unopened.invalid/movie.mp4" });
      save();
    });
    await audio.locator("audio").waitFor({ state: "detached" });
    await video.locator("video").waitFor({ state: "detached" });
  }
}

export async function verifyMediaTimeline(browser, { origin, root }) {
  const dir = await mkdtemp(join(tmpdir(), "nanoodle-timeline-"));
  const ctx = await browser.newContext({ locale: "en-US", viewport: { width: 1400, height: 1000 } });
  const offline = await browser.newContext({ locale: "en-US", offline: true, viewport: { width: 390, height: 844 } });
  const errors = [], posts = [], clip = join(root, "scripts/fixtures/rotoscope/cfr.mp4");
  for (const context of [ctx, offline]) context.on("page", p => p.on("pageerror", e => errors.push(e.message)));
  try {
    await ctx.route("**/*", route => {
      const request = route.request(), url = new URL(request.url());
      if (request.method() === "POST" || url.hostname === "unopened.invalid") posts.push(url.pathname);
      if (url.origin !== origin || request.method() !== "GET") return route.abort();
      if (url.pathname === "/sw.js") return route.fulfill({ contentType: "text/javascript", body: "// test only" });
      return route.continue();
    });
    const page = await ctx.newPage();
    await page.goto(origin + "/editor", { waitUntil: "domcontentloaded" });
    await page.locator('#emptycanvas[data-ready="1"]').waitFor({ state: "attached" });
    await page.evaluate(g => applyGraphData(g), graph);
    await exercise(page, page, clip, true);
    const app = await ctx.newPage();
    await app.goto(origin + "/play#g=" + gzipSync(JSON.stringify(graph)).toString("base64url"), { waitUntil: "domcontentloaded" });
    await exercise(app, app.frameLocator("#appframe"), clip);
    const [download] = await Promise.all([app.waitForEvent("download"), app.locator("#export").click()]);
    const path = join(dir, "timeline.html");
    await download.saveAs(path);
    const file = await offline.newPage();
    await file.goto(pathToFileURL(path).href);
    await exercise(file, file, clip);
    assert.ok(await file.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "mobile layout fits");
    assert.deepEqual(errors, []);
    assert.deepEqual(posts, []);
    console.log("✓ editor, live app and offline mobile export show local waveforms, filmstrips, playback and chosen frames");
  } finally {
    await Promise.all([ctx.close(), offline.close()]);
    await rm(dir, { recursive: true, force: true });
  }
}

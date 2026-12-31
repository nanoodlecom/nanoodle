// Exercise a real Voice Network wire and the resulting offline downloads.
// All pages use the site's example policy and only local, read-only fixtures.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { serveExamples, site } from "./lib/static-example-page.mjs";

const pw = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const name = process.env.NANOODLE_TEST_BROWSER || "chromium";
assert(["chromium", "firefox", "webkit"].includes(name));
const executablePath = process.env["NANOODLE_" + name.toUpperCase()] || (name === "chromium" && process.env.NANOODLE_CHROME) || undefined;
const browser = await pw[name].launch({ executablePath });
const errors = [], shots = process.env.SHOTS;
const example = site + "/examples/face/echo-steps/";
async function picture(page, label) {
  if (!shots) return;
  await mkdir(shots, { recursive: true });
  await page.screenshot({ path: resolve(shots, label + ".png"), fullPage: true });
}
async function check(page) {
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  const frame = page.frames().find(f => f.parentFrame());
  await frame.waitForFunction(() => !!window.game?.state);
  await frame.waitForFunction(() => document.querySelector("#game").width === (matchMedia("(max-aspect-ratio:4/5)").matches ? 540 : 960));
  const box = await frame.evaluate(() => [innerWidth, innerHeight, document.documentElement.scrollWidth, document.documentElement.scrollHeight]);
  assert(box[2] <= box[0] && box[3] <= box[1] + 1, "Game contents overflow " + box.join(", "));
  return frame;
}
async function download(page, id, file) {
  const [item] = await Promise.all([page.waitForEvent("download"), page.click("#" + id)]);
  assert.equal(item.suggestedFilename(), file);
  return readFile(await item.path(), "utf8");
}
async function start(page, voice) {
  await page.click("#action");
  await page.waitForFunction(() => window.game.state().scene === "play");
  assert.equal(await page.evaluate(() => window.kitNetwork?.settings?.voice?.speaker), voice);
  if (voice) await page.waitForFunction(() => window.audible);
  else assert.equal(await page.evaluate(() => window.audible), false);
}
try {
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1366, height: 850 } });
  ctx.setDefaultTimeout(20000);
  await serveExamples(ctx, errors);
  ctx.on("page", page => {
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  });
  await ctx.addInitScript(() => {
    window.audible = false;
    const play = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function(...args) {
      if (this.buffer?.sampleRate === 16000 && this.buffer.getChannelData(0).some(v => Math.abs(v) > 0.02))
        window.audible = true;
      return play.apply(this, args);
    };
  });
  const page = await ctx.newPage();
  await page.goto(example);
  await page.waitForSelector("#wire:enabled");
  let frame = await check(page);
  await picture(page, "echo");
  await start(frame, "warm");
  for (const digit of [2,4,1,3]) await page.keyboard.press("Digit" + digit);
  await frame.waitForFunction(() => window.game.state().scene === "won");
  await page.selectOption("#voice", "bright");
  await page.frameLocator("#play").locator("#action").filter({ hasText: "Start" }).waitFor();
  frame = await check(page);
  await start(frame, "bright");
  const snapshot = async () => {
    const graph = JSON.parse(await download(page, "graphFile", "echo-steps.noodle"));
    const link = await page.getAttribute("#edit", "href");
    assert(link.startsWith("/#j="));
    assert.deepEqual(JSON.parse(Buffer.from(link.slice(4), "base64url")), graph);
    const game = await download(page, "save", "echo-steps.html");
    assert.equal(await page.getAttribute("#play", "srcdoc") === game, true);
    assert.doesNotMatch(game, /<script[^>]+src=|speechSynthesis/);
    assert.equal(graph.nodes[0].fields.speaker, "bright");
    return { graph, game };
  };
  const wired = await snapshot();
  assert.equal(wired.graph.links[0].to.port, "voice");
  assert(wired.game.includes("function voicePlayer"));
  await page.click("#wire");
  await page.frameLocator("#play").locator("#mute:disabled").waitFor();
  await start(await check(page));
  const silent = await snapshot();
  assert.deepEqual(silent.graph, { ...wired.graph, links: [] });
  assert(!silent.game.includes("function voicePlayer"));
  assert(Buffer.byteLength(silent.game) < 20000);
  await page.click("#wire");
  await page.frameLocator("#play").locator("#mute:enabled").waitFor();
  await start(await check(page), "bright");
  for (const [width, height] of [[320, 568], [390, 844], [720, 360], [900, 680]]) {
    await page.setViewportSize({ width, height });
    await check(page);
    await picture(page, "echo-" + width);
  }
  await ctx.setOffline(true);
  for (const [file, voice] of [[wired, "bright"], [silent, undefined]]) {
    const copy = await ctx.newPage();
    await copy.setContent(file.game);
    await start(copy, voice);
    await copy.close();
  }
  assert.deepEqual(errors, []);
  console.log("Echo Steps passed in", name, "with and without Voice.", Buffer.byteLength(wired.game), "and", Buffer.byteLength(silent.game), "bytes.");
} finally {
  await browser.close();
}

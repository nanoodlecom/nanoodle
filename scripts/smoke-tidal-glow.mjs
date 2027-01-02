// Tidal Glow: the recorded network and game play on the page, and both downloads work offline.
// All files are local. No model is called.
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
const local = file => readFile(new URL("../examples/tidal-glow/" + file, import.meta.url), "utf8");
async function picture(page, label) {
  if (!shots) return;
  await mkdir(shots, { recursive: true });
  await page.screenshot({ path: resolve(shots, label + ".png"), fullPage: true });
}
async function download(page, id, file) {
  const [item] = await Promise.all([page.waitForEvent("download"), page.click("#" + id)]);
  assert.equal(item.suggestedFilename(), file);
  return readFile(await item.path(), "utf8");
}
const scene = frame => frame.evaluate(() => window.game.state().scene);
try {
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1366, height: 850 } });
  ctx.setDefaultTimeout(30000);
  await serveExamples(ctx, errors);
  ctx.on("page", page => {
    page.on("pageerror", e => errors.push(e.message));
    page.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 200)); });
  });
  const page = await ctx.newPage();
  await page.goto(site + "/examples/tidal-glow/");
  await page.waitForSelector("#save:enabled");
  const inside = async id => (await page.locator(id).elementHandle()).contentFrame();
  const game = await inside("#play"), preview = await inside("#preview");
  await game.waitForFunction(() => window.game?.state().scene === "title");
  // Every jellyfish comes from the network, with the traits that its prompt asked for.
  assert.deepEqual(await game.evaluate(() => Object.keys(window.kitNetwork.trained.make({ seed: 1 }).traits)), ["tentacles", "color"]);
  await page.click("#stage", { position: await page.locator("#stage").evaluate(e => ({ x: e.clientWidth / 2, y: e.clientHeight * .63 })) });
  await game.waitForFunction(() => window.game.state().scene === "play");
  const from = await game.evaluate(() => window.game.state().player.x);
  await page.keyboard.down("ArrowRight");
  await game.waitForFunction(x => window.game.state().player.x > x + 120, from);
  await page.keyboard.up("ArrowRight");
  assert.equal(await scene(game), "play");
  await picture(page, "tidal-glow");
  // A slider of the preview draws another jellyfish.
  const ink = () => preview.evaluate(() => { const c = document.getElementById("view"), d = c.getContext("2d").getImageData(0, c.height * .62, c.width, c.height * .3).data; let sum = 0; for (let i = 3; i < d.length; i += 4) sum += d[i]; return sum; });
  await preview.locator("input[type=range]").first().fill("0"); await page.waitForTimeout(700); const short = await ink();
  await preview.locator("input[type=range]").first().fill("100"); await page.waitForTimeout(700); const long = await ink();
  assert(long > short * 1.3, "long tentacles should fill more of the lower part: " + short + " and " + long);
  const html = await download(page, "save", "tidal-glow.html"), graph = JSON.parse(await download(page, "graph", "tidal-glow.noodle"));
  assert.equal(html, await page.getAttribute("#play", "srcdoc"));
  assert.doesNotMatch(html, /<script[^>]+src=/);
  const [network, file] = await Promise.all([local("jellyfish-network.json"), local("tidal-glow.json").then(JSON.parse)]);
  assert.equal(graph.nodes[0].fields.text, network);
  assert.deepEqual(graph.nodes[1], file.nodes[1]);
  assert.deepEqual([graph.links[0].from, graph.links[0].to], [{ node: "network", port: "text" }, file.links[0].to]);
  for (const [width, height] of [[320, 568], [390, 844], [720, 360], [900, 680]]) {
    await page.setViewportSize({ width, height });
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "the page is too wide at " + width);
    await picture(page, "tidal-glow-" + width);
  }
  await ctx.setOffline(true);
  const copy = await ctx.newPage();
  await copy.setContent(html);
  await copy.waitForFunction(() => window.game?.state().scene === "title");
  await copy.keyboard.press("Enter");
  await copy.waitForFunction(() => window.game.state().scene === "play");
  assert.deepEqual(errors, []);
  console.log("Tidal Glow passed in", name + ".", Buffer.byteLength(html), "bytes offline.");
} finally {
  await browser.close();
}

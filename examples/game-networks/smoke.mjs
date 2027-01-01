// No model, network service or account. Run once with the offline file and once without for the static site.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { pack, sdk } from "./pack.mjs";

const playwright = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const engine = process.env.NANOODLE_TEST_BROWSER || "chromium";
assert.ok(["chromium", "firefox", "webkit"].includes(engine));
const { gameFinished, gameReport, playtestGame } = await sdk("game");
const { html, source, networks, graph } = await pack();
const { unpackGame } = await sdk("game-kit");
const { gameNetwork } = await sdk("browser");
const errors = [], origin = "https://nanoodle.invalid", folder = "/examples/game-networks/";
const siteFiles = new Map([
  ["index.html", "text/html"], ["lab/index.html", "text/html"],
  ["reef.css", "text/css"], ["lab/lab.css", "text/css"], ["../../LICENSE", "text/plain"],
  ["noodle-graph.json", "application/json"],
  ...["../../vendor/njs-engine.js", "connect.js", "art.js", "reef.js", "standalone.mjs", "lab/lab.js"]
    .map(name => [name, "text/javascript"]),
  ["../../brand/pages.css", "text/css"],
  ["../../brand/nanoodle-v1.2.0/connector.svg", "image/svg+xml"],
  ...["tokens/tokens.css", "fonts/fonts.css"].map(name => ["../../brand/nanoodle-v1.0.0/" + name, "text/css"]),
  ...["manrope-latin-variable", "ibm-plex-mono-latin-400", "righteous-latin", "righteous-latin-ext"]
    .map(name => ["../../brand/nanoodle-v1.0.0/fonts/" + name + ".woff2", "font/woff2"]),
].map(([name, type]) => [new URL(name.replace(/index\.html$/, ""), origin + folder).pathname, { name, type }]));
const offline = process.argv[2] && resolve(process.argv[2]);
const shots = process.env.SHOTS;
const address = offline ? pathToFileURL(offline).href : origin + folder;
if (offline) assert.equal(await readFile(offline, "utf8"), html);
if (shots) await mkdir(shots, { recursive: true });

const executablePath = process.env["NANOODLE_" + engine.toUpperCase()] || (engine === "chromium" && process.env.NANOODLE_CHROME) || undefined;
const browser = await playwright[engine].launch({ executablePath });
async function monitor(ctx, sandbox = false) {
  ctx.on("page", p => {
    p.setDefaultTimeout(12000);
    p.on("pageerror", e => errors.push(e.message));
    p.on("console", m => { if (m.type() === "error") errors.push(m.text().slice(0, 240)); });
  });
  let policy;
  if (!offline && !sandbox) {
    policy = (await readFile(new URL("../../_headers", import.meta.url), "utf8")).split("/examples/*\n")[1].split("\n")[0].split("Policy: ")[1];
    assert(policy);
  }
  await ctx.route("**/*", async route => {
    const url = new URL(route.request().url());
    // WebKit exposes the in-memory speech worker to request routing.
    if (url.protocol === "blob:" && route.request().method() === "GET") return route.continue();
    if (!sandbox && offline && url.href === address) return route.continue();
    if (!sandbox && !offline && url.origin === origin) {
      const file = siteFiles.get(url.pathname);
      if (file) {
        return route.fulfill({ body: await readFile(new URL(file.name, import.meta.url)), contentType: file.type,
          headers: { "Content-Security-Policy": policy } });
      }
    }
    errors.push("Unexpected " + url.protocol + " request to " + url.origin + url.pathname.slice(0, 80));
    await route.abort();
  });
}
const dimensions = async p => {
  assert(await p.evaluate(() => {
    const d = document.documentElement;
    const buttons = [...document.querySelectorAll("button,label")];
    return d.scrollWidth <= innerWidth && buttons.length === 15 && buttons.every(b => b.clientWidth >= b.scrollWidth && b.clientHeight >= 39);
  }), "the page and labels must fit at " + p.viewportSize().width + "px");
};
const picture = (p, name) => shots && p.screenshot({ path: resolve(shots, name + ".png"), fullPage: true });
const state = p => p.evaluate(() => window.game.state());
const ready = async p => {
  await p.goto(address);
  await p.waitForFunction(() => window.game?.state || !document.querySelector("#problem")?.hidden);
  assert.equal(await p.locator("#problem").isVisible(), false, errors.join("\n"));
  assert.equal((await state(p)).scene, "title");
  assert.equal(await p.title(), "Glimmer Reef · Nanoodle");
  assert.deepEqual(await p.evaluate(() => window.kitNetwork.settings), Object.fromEntries(
    Object.entries(networks).map(([kind, recipe]) => [kind, JSON.parse(recipe)])));
};
try {
  const desktop = await browser.newContext({ viewport: { width: 1340, height: 830 }, reducedMotion: "no-preference", acceptDownloads: true });
  await monitor(desktop);
  const p = await desktop.newPage();
  await ready(p);
  await dimensions(p);
  // Capture the bounce after the network readouts have all reported a sample.
  if (shots) await p.waitForFunction(() => window.game.state().bounces && window.game.state().player.y < 305);
  await picture(p, "reef");
  assert.equal(await p.textContent("#status"), "Collect all five!");
  assert.equal(await p.evaluate(() => window.kitNetwork.voice.spoken), false);
  await p.click("#repeat");
  await p.waitForFunction(() => window.kitNetwork.voice.spoken);
  await p.click("#mute");
  assert(await p.isDisabled("#repeat"));
  await p.click("#mute");
  assert(await p.isEnabled("#repeat"));
  await p.focus("#game");
  await p.keyboard.press("Enter");
  await p.keyboard.down("ArrowUp");
  await p.waitForFunction(() => window.game.state().score === 1);
  await p.keyboard.up("ArrowUp");
  if (shots) await p.waitForFunction(() => window.game.state().left < 19.31);
  await picture(p, "dive");
  await p.keyboard.press("KeyP");
  const before = await state(p);
  assert(before.paused);
  const styles = { collision: "gel", effects: "bloom", steering: "orbit" };
  for (const [kind, value] of Object.entries(styles)) await p.click('label[for="' + kind + "-" + value + '"]');
  const after = await state(p);
  assert.deepEqual(after.styles, styles);
  assert.equal(before.left, after.left);
  assert.deepEqual(before.player, after.player);
  await p.click("#tune summary");
  await p.getByLabel("Collision strength (%)").fill("92");
  await p.getByLabel("Effects seed").fill("732");
  await p.getByLabel("Steering seed").fill("12000");
  await p.getByLabel("Steering seed").press("Enter");
  assert.equal(await p.getByLabel("Steering seed").inputValue(), "9999");
  assert((await state(p)).paused, "editing a seed must not resume play");
  await dimensions(p);
  await picture(p, "tune");
  await p.click("#tune summary");
  const [download] = await Promise.all([p.waitForEvent("download"), p.click("#save")]);
  assert.equal(download.suggestedFilename(), "glimmer-reef.noodle");
  const saved = JSON.parse(await readFile(await download.path(), "utf8"));
  const expected = structuredClone(graph);
  for (const { from, to } of expected.links) {
    if (to.port !== "voice") expected.nodes.find(n => n.id === from.node).fields.style = styles[to.port];
  }
  expected.nodes.find(n => n.type === "collisionnet").fields.strength = 92;
  expected.nodes.find(n => n.type === "effectsnet").fields.seed = 732;
  expected.nodes.find(n => n.type === "steeringnet").fields.seed = 9999;
  assert.deepEqual(saved, expected);
  const edit = p.locator("#edit");
  assert.equal(await p.locator("#compare").isVisible(), !offline);
  assert.equal(await edit.isVisible(), !offline);
  if (!offline) {
    const url = new URL(await edit.getAttribute("href"), origin);
    assert.equal(url.origin, origin);
    assert.equal(url.pathname, "/");
    assert.match(url.hash, /^#j=/);
    assert.deepEqual(JSON.parse(Buffer.from(url.hash.slice(3), "base64url").toString("utf8")), saved);
  }
  await p.click("#pause");
  await p.keyboard.press("Space");
  await p.waitForFunction(() => window.game.state().charge > 0);
  await p.click("#reset");
  assert.equal((await state(p)).score, 0);
  await p.keyboard.down("ArrowRight");
  await p.waitForFunction(() => window.game.state().bounces > 0);
  await p.keyboard.up("ArrowRight");
  const meters = await p.locator("legend small").allTextContents();
  assert.match(meters[0], /^\d+% rebound$/);
  assert.match(meters[1], /^\d+ particles$/);
  assert.match(meters[2], /^\d+ px\/s$/);
  if (shots) await p.waitForFunction(() => window.game.state().left < 19.32);
  await picture(p, "bounce");
  if (!offline) {
    // The same seeded settings travel from the game to the comparison and back.
    const [lab] = await Promise.all([desktop.waitForEvent("page"), p.click("#compare")]);
    await lab.waitForSelector("#saveGame:enabled");
    assert.equal((await state(p)).paused, true);
    assert.equal(new URL(lab.url()).pathname, folder + "lab/");
    assert.equal(await lab.getByRole("link", { name: "nanoodle", exact: true }).getAttribute("href"), "/");
    assert.equal(await lab.locator("#level").inputValue(), "92");
    assert.equal(await lab.locator("input:checked").inputValue(), "gel");
    await lab.click("#pause");
    await lab.fill("#time", "560");
    assert.equal(await lab.getAttribute("#pause", "aria-label"), "Play");
    await picture(lab, "compare");
    const custom = structuredClone(saved);
    for (const [kind, style] of Object.entries({ collision: "stone", effects: "dust", steering: "evade" })) {
      const fields = custom.nodes.find(n => n.type === kind + "net").fields;
      await lab.click('[data-kind="' + kind + '"]');
      assert.equal(await lab.inputValue("#seed"), String(fields.seed));
      assert.equal(await lab.inputValue("input:checked"), fields.style);
      assert.equal(await lab.locator(".choice canvas").count(), 3);
      assert((await lab.locator(".numbers").allTextContents()).every(t => t && !/NaN|Infinity/.test(t)));
      await lab.click('label:has(input[value="' + style + '"])');
      await lab.click("#next");
      fields.style = style;
      fields.seed = (fields.seed + 1) % 10000;
    }
    const download = async (id, filename) => {
      const [file] = await Promise.all([lab.waitForEvent("download"), lab.click(id)]);
      assert.equal(file.suggestedFilename(), filename);
      return readFile(await file.path(), "utf8");
    };
    const cards = JSON.parse(await download("#download", "network-cards.noodle"));
    assert.deepEqual(cards.nodes.map(n => n.fields), custom.nodes.slice(0, 3).map(n => n.fields));
    assert.deepEqual(cards.links, []);
    const open = new URL(await lab.getAttribute("#cards", "href"), origin);
    assert.equal(open.origin, origin);
    assert.deepEqual(JSON.parse(Buffer.from(open.hash.slice(3), "base64url")), cards);
    assert.deepEqual(JSON.parse(await download("#save", "glimmer-reef.noodle")), custom);
    const chosen = {};
    for (const { from, to } of custom.links) {
      const { type, fields } = custom.nodes.find(n => n.id === from.node);
      chosen[to.port] = gameNetwork(type, fields).network;
    }
    assert.deepEqual(JSON.parse(await download("#saveOne", "steeringnet.json")), JSON.parse(chosen.steering));
    const [again] = await Promise.all([desktop.waitForEvent("page"), lab.click("#playNow")]);
    await again.waitForFunction(() => window.game?.state);
    const selected = Object.fromEntries(Object.entries(chosen).map(([key, value]) => [key, JSON.parse(value)]));
    assert.deepEqual(await again.evaluate(() => window.kitNetwork.settings), selected);
    await again.close();

    const packed = await download("#saveGame", "glimmer-reef.html");
    const restored = unpackGame(packed);
    const { voice, ...behaviors } = chosen;
    assert(voice && packed.includes("function voicePlayer"));
    assert.deepEqual(restored.networks, behaviors);
    assert.doesNotMatch(restored.html, /<script[^>]* src=|<link[^>]* href=|NanoodleEngine/);
    assert.match(restored.html, /Copyright .*nanoodle contributors/);
    const blocked = await browser.newContext({ offline: true });
    await monitor(blocked, true);
    const local = await blocked.newPage();
    await local.setContent(packed);
    assert.deepEqual(await local.evaluate(() => window.kitNetwork.settings), selected);
    assert.deepEqual(await local.evaluate(() => JSON.parse(document.getElementById("workflow").textContent)), custom);
    assert.equal(await local.isVisible("#compare"), false);
    await local.keyboard.press("Enter");
    await local.keyboard.down("ArrowUp");
    await local.waitForFunction(() => window.game.state().score === 1);
    await blocked.close();
  }
  await desktop.close();

  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" });
  await monitor(mobile);
  const phone = await mobile.newPage();
  await ready(phone);
  for (const [width, height] of [[320, 720], [768, 900], [800, 390], [390, 844]]) {
    await phone.setViewportSize({ width, height });
    await dimensions(phone);
    await phone.tap("#tune summary");
    await dimensions(phone);
    await phone.tap("#tune summary");
    await phone.evaluate(() => scrollTo(0, 0));
  }
  await picture(phone, "phone");
  await phone.tap("#game");
  const board = await phone.locator("#game").boundingBox();
  await phone.touchscreen.tap(board.x + board.width * 119 / 960, board.y + board.height * 121 / 540);
  await phone.waitForFunction(() => window.game.state().score === 1);
  assert.deepEqual(await phone.evaluate(() => [...window.kitNetwork.used].sort()), Object.keys(networks).sort());
  await phone.tap("#dash");
  await phone.waitForFunction(() => window.game.state().charge > 0);
  await phone.tap("#pause");
  assert((await state(phone)).paused);
  if (!offline) {
    await phone.goto(address + "lab/#collision=invalid.1.1&effects=dust.101.5&steering=orbit.35.2");
    await phone.waitForSelector("#saveGame:enabled");
    assert.deepEqual(await phone.locator("#selection b").allTextContents(), ["Rubber", "Sparks", "Orbit"]);
    assert.equal(await phone.getAttribute("#pause", "aria-label"), "Play");
    await phone.tap('[data-kind="effects"]');
    await phone.tap('label:has(input[value="bloom"])');
    assert.equal(await phone.inputValue("input:checked"), "bloom");
    await phone.evaluate(() => document.fonts.ready);
    for (const width of [320, 375, 390, 768, 900, 1100]) {
      await phone.setViewportSize({ width, height: 844 });
      assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "lab width " + width);
      if (width === 390) await picture(phone, "compare-phone");
    }
  }
  await mobile.close();

  // Use Game's real virtual clock, script runner and replay checks on fresh pages.
  // One page at a time keeps peak memory bounded.
  const test = await browser.newContext({ viewport: { width: 1100, height: 700 }, reducedMotion: "no-preference" });
  await monitor(test, true);
  let previous = Promise.resolve();
  function play(pageHtml, method, args) {
    const go = async () => {
      const page = await test.newPage();
      try {
        await page.setContent(pageHtml);
        return await page.evaluate(([method, args]) => window.__kit[method](...args), [method, args]);
      } finally { await page.close(); }
    };
    previous = previous.then(go, go);
    return previous;
  }
  const result = await playtestGame(play, source, { networks });
  console.log(gameReport(result));
  assert(gameFinished(result));
  assert.equal(result.passed, 6);
  assert.deepEqual(errors, []);
  console.log("Glimmer Reef passed", offline ? "offline" : "from the static site", "in", engine);
} finally {
  await browser.close();
}

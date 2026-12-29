import { readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const dir = resolve(process.argv[2] || "face-runs");
const file = (path) => resolve(dir, path);
const qa = (name) => file("studio-checks/" + name);
mkdirSync(qa(""), { recursive: true });
const sdk = resolve(process.env.NANOODLE_JS || "../nanoodle-js");
const { unpackGame } = await import(pathToFileURL(resolve(sdk, "src/game-kit.mjs")));
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const errors = [],
  network = [];
const b = await chromium.launch({
  executablePath: process.env.NANOODLE_CHROME || undefined,
  args: [
    "--use-angle=swiftshader",
    "--enable-unsafe-swiftshader",
    "--disable-background-networking",
    "--host-resolver-rules=MAP * ~NOTFOUND",
    "--mute-audio",
  ],
});
const p = await b.newPage({ viewport: { width: 1320, height: 1000 }, acceptDownloads: true });
p.setDefaultTimeout(60000);
const offline = pathToFileURL(file("voice-studio.html")).href;
p.on("pageerror", (e) => {
  console.log(e.message.slice(0, 175));
  errors.push(e.message);
});
p.on("console", (m) => {
  if (m.type() === "error") console.error(m.text().slice(0, 190));
});
await p.route("**/*", (r) => {
  const url = r.request().url();
  if (url === offline || /^blob:|^data:/.test(url)) return r.continue();
  network.push(url);
  return r.abort();
});
const $ = (s) => p.locator("#" + s);
const say = () =>
  p.evaluate(() => ({
    status: document.getElementById("status").innerText,
    ready: document.body.dataset.ready,
    cue: document.getElementById("indicator").textContent,
    view: document.getElementById("name").textContent,
    t: document.getElementById("time").value,
    overflow: document.body.scrollWidth - innerWidth,
  }));
const photo = (file) => p.screenshot({ path: qa(file + ".png"), fullPage: true });
const seek = async (t) => {
  await $("scrub").evaluate((e, t) => {
    e.value = t;
    e.dispatchEvent(new Event("input", { bubbles: true }));
  }, t);
  await p.waitForTimeout(125);
};
const download = async (id, file) => {
  const d = p.waitForEvent("download");
  await $(id).click();
  const item = await d;
  await item.saveAs(qa(file));
  return readFileSync(qa(file));
};
async function playGame(pip, toast = false) {
  await $("game").click();
  const frame = p.frameLocator("#screen iframe");
  const canvas = frame.locator("canvas#game");
  await canvas.waitFor();
  await canvas.evaluate(async () => {
    for (let i = 0; i < 5; i++) await new Promise(requestAnimationFrame);
  });
  await p.screenshot({ path: qa(pip ? "game.png" : "other-game.png") });
  await canvas.click();
  await canvas.evaluate(async () => {
    for (let i = 0; i < 160 && voice.currentTime <= 0.05; i++) await new Promise((done) => setTimeout(done, 100));
    if (voice.currentTime <= 0.05 || failed || scene !== "play") throw Error("Game preview did not play the voice");
  });
  const save = await download("saveGame", pip ? "pip-game.html" : "other-game.html");
  await $("closeGame").click();
  assert.equal(await $("preview").isVisible(), false);
  const { art, html } = unpackGame(save.toString());
  assert.deepEqual(Object.keys(art), ["audio", "model"]);
  assert.doesNotMatch(html, /GENERATORS|nanoodleFace|mouthCues|audio\/wav|data:model/);
  assert.equal(html.includes("My map blew away"), pip);
  const exact = await download("saveClip", pip ? "pip.glb" : "other.glb");
  assert.ok(Buffer.from(art.model.split(",")[1], "base64").equals(exact));
  assert.ok(Buffer.from(art.audio.split(",")[1], "base64").equals(readFileSync(file(toast ? "toast.wav" : "pip.wav"))));
  if (toast) assert.match(html, /Pop quiz!/);
  if (pip) assert.ok(save.equals(readFileSync(file("moon-scout.html"))), "Use the same Game page and kit as the SDK");
  console.log("Played and saved game", pip ? "Pip" : "imported GLB", save.length);
}
try {
  await p.goto(offline, { waitUntil: "load", timeout: 60000 });
  await p.waitForFunction(
    () => !!document.body.dataset.ready || document.getElementById("status").classList.contains("error"),
    null,
    { timeout: 45000 },
  );
  console.log(await say());
  assert.ok((await say()).ready);
  await photo("studio");
  await $("play").click();
  await p.waitForFunction(() => +document.querySelector("#scrub").value > 0.35);
  await $("play").click();
  console.log("play", await say());
  await seek(1.96);
  await photo("speaking");
  await p.locator("#mouths button").first().click();
  assert.equal((await say()).cue, "AA");
  await p.locator("#emotions button").last().click();
  assert.equal((await say()).cue, "AA + WINK");
  await $("release").click();
  const glb = await download("saveClip", "studio-speech.glb");
  const api = JSON.parse(await download("saveAPI", "studio-controls.json"));
  console.log(
    "studio",
    glb.length,
    "identical",
    glb.equals(readFileSync(file("pip-speech.glb"))),
    "controls",
    api.controls.length,
    "gestures",
    api.gestures.length,
  );
  assert.ok(glb.equals(readFileSync(file("pip-speech.glb"))));
  assert.equal(api.gestures.length, 18);
  assert.equal(api.controls.length, 13);
  await playGame(true);
  const original = await $("cues").inputValue();
  await seek(0.58);
  await $("editCue").click();
  assert.equal(await $("cueShape").inputValue(), "mbp");
  assert.equal(await $("cueBox").isVisible(), true);
  await $("nextCue").click();
  assert.equal(await $("cueShape").inputValue(), "aa");
  await $("prevCue").click();
  assert.equal(await $("cueShape").inputValue(), "mbp");
  await $("cueShape").selectOption("fv");
  await $("startCue").fill("0.551");
  await $("stopCue").fill("0.6");
  await $("setCue").click();
  const changed = JSON.parse(await $("cues").inputValue());
  assert.equal(await $("timing").inputValue(), "edit");
  assert.ok(changed.mouthCues.some((c) => c.start === 0.551 && c.end === 0.6 && c.value === "fv"));
  assert.deepEqual(changed.expressions, JSON.parse(original).expressions);
  await $("track").selectOption("expressions");
  await $("cueShape").selectOption("wink");
  await $("startCue").fill("0.6");
  await $("stopCue").fill("0.9");
  await $("setCue").click();
  const acted = JSON.parse(await $("cues").inputValue());
  assert.deepEqual(acted.mouthCues, changed.mouthCues);
  assert.ok(acted.expressions.some((c) => c.start === 0.6 && c.end === 0.9 && c.value === "wink"));
  await $("hearCue").click();
  await p.waitForFunction(
    () => +document.querySelector("#scrub").value > 1.16 && /Play/.test(document.querySelector("#play").textContent),
  );
  await $("startCue").fill("1.55");
  await $("setCue").click();
  assert.ok(await $("cueTip").evaluate((e) => e.classList.contains("error")));
  assert.deepEqual(JSON.parse(await $("cues").inputValue()), acted);
  await $("undoCue").click();
  await $("undoCue").click();
  assert.equal(await $("timing").inputValue(), "review");
  assert.equal(await $("cues").inputValue(), original);
  await $("endCue").click();
  console.log("Cue and expression edits, audition, validation and undo passed");
  await $("timing").selectOption("auto");
  console.log("auto", await $("cueCount").textContent());
  const raw = await $("cues").inputValue();
  await $("timing").selectOption("guided");
  assert.equal(await $("timing").inputValue(), "guided");
  const guided = await $("cues").inputValue();
  assert.notEqual(guided, raw);
  console.log("guided", await $("cueCount").textContent());
  await p.locator("#guide summary").click();
  const words = await $("dialogue").inputValue();
  await $("dialogue").fill("two 2");
  await $("align").click();
  assert.match((await say()).status, /numbers/);
  assert.equal(await $("cues").inputValue(), guided);
  await $("dialogue").fill(words);
  await $("align").click();
  await p.locator("#guide summary").click();
  await $("take").selectOption("6");
  assert.equal(await $("cues").inputValue(), guided);
  await $("mood").selectOption("happy");
  await $("blink").uncheck();
  await $("strength").evaluate((e) => {
    e.value = ".55";
    e.dispatchEvent(new Event("change"));
  });
  await $("timing").selectOption("review");
  await p.setViewportSize({ width: 390, height: 844 });
  await $("rewind").click();
  await p.evaluate(() => scrollTo(0, 0));
  await photo("mobile");
  assert.equal((await say()).overflow, 0);
  // Keep the face visible while testing a mouth shape or mixing a pose on a phone.
  const checkVisible = async (target) => {
    await target.evaluate((e) => e.scrollIntoView({ block: "center" }));
    await target.click();
    const stage = await $("viewer").boundingBox(),
      pad = await target.boundingBox();
    assert.ok(stage.y >= 0 && stage.y + stage.height <= pad.y && pad.y + pad.height <= 844);
  };
  await checkVisible(p.locator("#mouths button").first());
  assert.equal((await say()).cue, "AA");
  await $("manual summary").click();
  await checkVisible($("sliders input").first());
  assert.equal((await say()).cue, "MIX");
  await $("clear").click();
  await $("manual summary").click();
  await p.setViewportSize({ width: 320, height: 610 });
  console.log("small", await say());
  assert.equal((await say()).overflow, 0);
  await p.setViewportSize({ width: 1180, height: 920 });
  await $("voice").setInputFiles(file("pip.wav"));
  await p.waitForFunction(() => document.getElementById("filename").textContent === "pip.wav");
  console.log("audio", await say());
  assert.equal(await $("dialogue").inputValue(), "");
  await $("timing").selectOption("guided");
  assert.equal(await $("timing").inputValue(), "auto");
  assert.match((await say()).status, /Enter/);
  await $("mesh").setInputFiles(file("pip-rig.glb"));
  await p.waitForFunction(() => document.getElementById("name").textContent === "pip-rig");
  console.log("rig", await say());
  await $("mesh").setInputFiles(resolve(sdk, "conformance/cases/media/fixtures/block.glb"));
  await p.waitForFunction(() => document.getElementById("name").textContent === "block");
  console.log("block", await say());
  await p.locator("#mouths button").first().click();
  await photo("block");
  await p.locator("summary").filter({ hasText: "Inspect or adjust" }).click();
  await $("mouthGuide").waitFor({ state: "visible" });
  // The details toggle event prepares the guide after it becomes visible.
  await p.waitForFunction(
    () => document.querySelector("#onHead option[value='0']") && document.getElementById("anchorPos").textContent,
  );
  assert.equal(await $("onHead").inputValue(), "0");
  await $("axis").selectOption("-Z");
  await $("span").fill("45");
  const box = await $("mouthGuide").boundingBox();
  await $("mouthGuide").click({ position: { x: 0.5 * box.width, y: 0.56 * box.height } });
  await $("mouthGuide").press("ArrowRight");
  const guideFit = JSON.parse(await $("placement").inputValue()).fit;
  assert.equal(guideFit.front, "-Z");
  assert.equal(guideFit.anchor[2], 45);
  assert.ok(Math.abs(guideFit.anchor[0] - 51) < 0.95 && Math.abs(guideFit.anchor[1] - 43) < 1.3);
  await p.locator("#anchorEditor").screenshot({ path: qa("place.png") });
  await $("place").click();
  await p.waitForFunction(() => document.getElementById("rigOrigin").textContent === "Edited fit");
  assert.equal(JSON.parse(await $("interface").textContent()).front, "-Z");
  console.log("Projected mouth placed on the reverse face", guideFit.anchor);
  await p.locator("summary").filter({ hasText: "Edit mouth" }).click();
  await $("cues").fill('{"mouthCues":[{"start":0.1,"end":0.25,"value":"A"}]}');
  await $("apply").click();
  assert.equal(await $("timing").inputValue(), "edit");
  await seek(0.2);
  assert.equal((await say()).cue, "MBP");
  await playGame(false);
  await $("cues").fill("{}");
  await $("apply").click();
  assert.match((await say()).status, /mouthCues/);
  await $("toast").click();
  await p.waitForFunction(() => document.getElementById("name").textContent === "Toast Flip");
  assert.equal(await $("motion").inputValue(), "0");
  assert.equal(await $("timing").inputValue(), "guided");
  assert.match(await $("dialogue").inputValue(), /make the toast/);
  assert.ok((await download("saveClip", "toast.glb")).equals(readFileSync(file("toast-speech.glb"))));
  await seek(1.13);
  await photo("toast");
  await playGame(false, true);
  await $("motion").selectOption("-1");
  await seek(0.32);
  assert.equal((await say()).cue, "AA");
  assert.equal((await say()).overflow, 0);
  await p.setViewportSize({ width: 320, height: 700 });
  assert.equal((await say()).overflow, 0);
  await photo("toast-mobile");
  await $("reset").click();
  await p.waitForFunction(() => document.getElementById("name").textContent === "Pip");
  assert.deepEqual(network, []);
  assert.deepEqual(errors, []);
  console.log("offline ok");
} finally {
  await b.close();
}

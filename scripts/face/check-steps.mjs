// Compare a completely offline browser run with the CLI, including saved downloads.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const root = resolve(process.argv[2] || "face-runs");
const { chromium } = await import(
  process.env.NANOODLE_PLAYWRIGHT || "playwright"
);
const browser = await chromium.launch({
  executablePath: process.env.NANOODLE_CHROME || undefined,
  args: [
    "--mute-audio",
    "--enable-unsafe-swiftshader",
    "--use-angle=swiftshader",
    "--disable-background-networking",
  ],
});
const load = (name) => readFileSync(resolve(root, name));
const example = (path) =>
  readFileSync(new URL("../../examples/face/" + path, import.meta.url), "utf8");
const network = [],
  errors = [];
const ctx = await browser.newContext({
  acceptDownloads: true,
  viewport: { width: 1460, height: 1140 },
});
await ctx.route(/^https?:/i, (r) => {
  network.push(new URL(r.request().url()).origin);
  return r.abort();
});
const p = await ctx.newPage();
p.setDefaultTimeout(45000);
p.on("pageerror", (e) => errors.push(e.message.slice(0, 180)));
p.on("console", (msg) => {
  if (
    msg.type() === "error" &&
    /content security policy|uncaught/i.test(msg.text())
  )
    errors.push(msg.text().slice(0, 180));
});
const el = (id) => p.locator("#" + id);
const go = el("go");
const status = async () => [
  await el("stage").innerText(),
  await el("notice").innerText(),
  await el("bytes").innerText(),
];
async function dimensions(width) {
  await p.setViewportSize({ width, height: 1000 });
  const overflow = await p.evaluate(
    () =>
      Math.max(
        document.documentElement.scrollWidth,
        document.body.scrollWidth,
      ) - innerWidth,
  );
  assert.ok(overflow <= 1, "Page overflows by " + overflow + "px at " + width);
}
async function pull(name, ref) {
  const item = p.locator("a[download='" + name + "']").first();
  const [download] = await Promise.all([
    p.waitForEvent("download"),
    item.click(),
  ]);
  assert.equal(download.suggestedFilename(), name);
  const data = readFileSync(await download.path());
  if (ref) assert.ok(data.equals(load(ref)), name + " differs from " + ref);
  await download.delete();
  return data;
}
async function complete(timing = "guided") {
  await el("timing").selectOption(timing);
  await go.click();
  await p.locator("#go[data-busy=false]").waitFor({ timeout: 480000 });
  console.log(timing, ...(await status()));
  assert.equal(await p.locator(".node[data-state=done]").count(), 6);
  assert.equal(
    await el("interface").textContent(),
    example("pip-speech.controls.json").trim(),
  );
  assert.equal(await el("notice").textContent(), "All six steps complete");
  assert.equal(await el("meter").evaluate((e) => e.value), 6);
  const request = JSON.parse(await el("request").textContent());
  const wire = request.messages
    .find((m) => m.role === "user")
    .content.split("\n")
    .filter((l) => l.startsWith("- art.model"));
  assert.deepEqual(wire, [
    "- art.model face rig: " + example("pip-speech.controls.json").trim(),
  ]);
  const text = JSON.stringify(request);
  assert.doesNotMatch(
    text,
    /authorization|data:(audio|image|model)|mouthCues|offline-replay|window\.sculpture|Eye\.L|Antenna|base64|Hey, pilot/i,
  );
  assert.equal(
    await el("display").locator("iframe").getAttribute("sandbox"),
    "allow-scripts",
  );
}
try {
  await p.goto(pathToFileURL(resolve(root, "six-steps.html")).href);
  await p.evaluate(() => document.fonts.ready);
  for (const w of [1450, 958, 768, 760, 390, 320, 1460]) await dimensions(w);
  assert.equal(await p.locator(".node:disabled").count(), 6);
  // Cancel after an actual stage has begun. A fresh attempt must still work.
  await go.click();
  await p.locator(".node[data-state=active]").first().waitFor();
  await go.click();
  await p.locator("#go[data-busy=false]").waitFor();
  assert.equal(await el("notice").textContent(), "Stopped");
  await complete();
  await pull("moon-scout.html", "moon-scout-guided.html");
  await pull("pip-speech.glb", "pip-guided.glb");
  await pull("pip-speech.controls.json", "pip-guided.controls.json");
  await pull("pip-speech.cues.json", "pip-guided.cues.json");
  await pull("pip.wav", "pip.wav");
  assert.deepEqual(
    JSON.parse((await pull("game-request.json")).toString("utf8")),
    JSON.parse(await el("request").textContent()),
  );
  const game = p.frameLocator("#display iframe").locator("#game");
  await game.click();
  await game.evaluate(async () => {
    for (let i = 0; i < 160 && voice.currentTime < 0.15; i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    if (voice.currentTime < 0.15 || failed || scene !== "play")
      throw Error("No voice in the embedded game");
  });
  console.log("Game played with sound. Guided outputs and request matched.");
  const graph = JSON.parse(example("pip-complete.json"));
  const prompt = (id) => graph.nodes.find((n) => n.id === id).fields.prompt;
  await el("portrait").click();
  assert.deepEqual(
    await pull("pip-portrait.jpg"),
    readFileSync(new URL("../../examples/face/scout-portrait.jpg", import.meta.url)),
  );
  assert.equal((await pull("pip-instructions.txt")).toString().trim(), prompt("draw"));
  await el("brief").locator("summary").click();
  assert.equal(await el("buildPrompt").innerText(), prompt("draw"));
  assert.equal(await el("portraitPrompt").innerText(), prompt("portrait"));
  await dimensions(320);
  await el("brief").locator("summary").click();
  for (const id of ["draw", "rig", "voice", "sync"]) {
    await el(id).click();
    if (id === "voice") {
      const audio = p.locator("#display audio");
      assert.equal(await audio.count(), 1);
      await pull("pip.wav", "pip.wav");
    } else {
      await p.locator("#display canvas").waitFor({ state: "visible" });
      const names = await p.locator("#display option").allTextContents();
      if (id === "draw") {
        assert.equal(names[0], "Idle");
        await pull("pip.glb", "pip.glb");
      }
      if (id === "rig") {
        await pull("pip-rig.glb", "pip-rig.glb");
        assert.ok(names.includes("• mbp"));
        await p.locator("#display select").selectOption("• wink");
      }
      if (id === "sync") {
        assert.equal(names[0], "Speech");
        const range = p.locator("#display input[type=range]");
        await p.locator("#display button").first().click();
        await p.waitForFunction(
          () =>
            Number(document.querySelector("#display input[type=range]").value) >
            0.02,
        );
        assert(
          Math.abs(Number(await range.getAttribute("max")) - 7.95) < 0.0001,
        );
      }
    }
    await dimensions(320);
    await dimensions(1340);
  }
  await el("game").click();
  await el("gameDetail").locator("summary").click();
  await dimensions(390);
  await dimensions(320);
  await p.screenshot({
    path: resolve(root, "six-steps-phone.png"),
    fullPage: true,
  });
  await dimensions(1440);
  await el("gameDetail").locator("summary").click();
  await p.screenshot({
    path: resolve(root, "six-steps-output.png"),
    fullPage: true,
  });
  if (process.argv.includes("--variants")) {
    for (const [mode, ref] of [
      ["auto", "pip-auto"],
      ["review", "pip-speech"],
    ]) {
      await complete(mode);
      await pull("pip-speech.glb", ref + ".glb");
      await pull("pip-speech.cues.json", ref + ".cues.json");
      // The six-step graph reads a fenced reply. The standalone example
      // reads raw HTML with a final newline. Compare the same graph for
      // all three modes. Only the animated mesh data may change.
      const expected = load("moon-scout-guided.html")
        .toString("utf8")
        .replace(
          load("pip-guided.glb").toString("base64"),
          load(ref + ".glb").toString("base64"),
        );
      const actual = await pull("moon-scout.html");
      assert.ok(
        actual.equals(Buffer.from(expected)),
        mode + " changed more than the model",
      );
      if (mode === "review")
        assert.ok(
          Buffer.concat([actual, Buffer.from("\n")]).equals(
            load("moon-scout.html"),
          ),
        );
    }
    await el("take").selectOption("3");
    await el("mood").selectOption("worried");
    await el("blink").uncheck();
    await el("strength").fill("0.75");
    await complete("guided");
    const changed = await pull("pip-speech.glb");
    const newGame = await pull("moon-scout.html");
    assert(!changed.equals(load("pip-guided.glb")));
    assert.ok(newGame.includes(changed.toString("base64")));
    await pull("pip.wav", "pip.wav");
    await el("rig").click();
    await pull("pip-rig.glb", "pip-rig.glb");
    console.log(
      "Three timing modes and a new performance on the same rig passed.",
    );
  }
  assert.deepEqual(network, []);
  assert.deepEqual(errors, []);
  console.log("All six steps ran entirely offline.");
} catch (e) {
  console.error(...(await status()), network, errors);
  throw e;
} finally {
  await browser.close();
}

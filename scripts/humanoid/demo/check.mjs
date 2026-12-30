#!/usr/bin/env node
// Play the standalone downloads over file://, with HTTP and HTTPS blocked.
// Use the same Playwright setup as scripts/smoke-game.mjs.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
const engine = process.env.NANOODLE_TEST_BROWSER || "chromium";
assert.ok(["chromium", "webkit", "firefox"].includes(engine));
const playwright = await import(
  process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)) : "playwright"
);
const dest = resolve(process.argv[2] || "humanoid-runs/demo");
const url = (name) => pathToFileURL(join(dest, name + ".html")).href;
const scratch = mkdtempSync(join(tmpdir(), "bracken-"));
const executablePath = process.env["NANOODLE_" + engine.toUpperCase()] || undefined;
const br = await playwright[engine].launch({ executablePath });
try {
  const issues = [];
  const ctx = await br.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  await ctx.route(/^https?:/, (r) => {
    issues.push(r.request().url().split("?")[0]);
    return r.abort();
  });
  await ctx.addInitScript(() => {
    // Step the game just like a player, leaving studio controls in real time.
    const raf = requestAnimationFrame;
    window.requestAnimationFrame = (f) => {
      if (!window.game || !document.getElementById("game")) return raf(f);
      window.advanceGame = f;
      return 1;
    };
  });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => issues.push(e.message));
  const selected = (i) =>
    p.waitForFunction((t) => document.querySelector("#take-buttons [aria-pressed=true]")?.textContent === String(t), i);
  const save = async (id, name) => {
    const [f] = await Promise.all([p.waitForEvent("download"), p.click("#" + id)]);
    const to = join(scratch, name);
    await f.saveAs(to);
    const bytes = readFileSync(to);
    if (name.endsWith(".html")) return pathToFileURL(to).href;
    assert.equal(bytes.readUInt32LE(8), bytes.length);
    return JSON.parse(bytes.toString("utf8", 20, 20 + bytes.readUInt32LE(12)));
  };
  await p.goto(url("Motion-Studio"));
  await selected(1);
  assert.equal(await p.locator("[data-move]").count(), 24);
  const actors = p.locator("#characters");
  if ((await actors.locator("option").count()) > 1) {
    const names = await actors.locator("option").allTextContents();
    for (let i = 1; i < names.length; i++) {
      await actors.selectOption(String(i));
      await p.waitForFunction((n) => document.getElementById("name").textContent === n, names[i]);
      await p.click("#exports summary");
      const other = await save("all", `other-${i}.glb`);
      assert.equal(other.animations.length, 24);
      assert.equal(other.animations.at(-1).name, "Bow");
      assert.ok(other.skins.some((s) => s.joints.length === 19));
    }
    await actors.selectOption("0");
    await p.waitForFunction(() => document.getElementById("name").textContent === "Bracken");
  }
  await p.click('[data-move="Kick"]');
  await p.locator("#take-buttons button").nth(2).click();
  await selected(3);
  await p.selectOption("#speed", { label: "1.5×" });
  await p.waitForFunction(() => document.getElementById("length").textContent === "0.63");
  await p.click("#joints");
  await p.locator("#scrub").evaluate((e) => {
    e.value = 500;
    e.dispatchEvent(new Event("input"));
  });
  const one = await save("saveclip", "one.glb");
  assert.deepEqual(
    one.animations.map((c) => c.name),
    ["Kick"],
  );
  assert.equal(one.animations[0].extras.take, 3);
  assert.ok(Math.abs(one.accessors[one.animations[0].samplers[0].input].max[0] - 0.94 / 1.5) < 1e-5);
  await p.click("#exports summary");
  assert.equal((await save("all", "all.glb")).animations.length, 24);
  await p.click("#exports summary");
  const catalog = await save("every", "catalog.glb");
  assert.equal(catalog.animations.length, 192);
  assert.equal(catalog.animations.at(-1).name, "Bow 8");
  const kick = catalog.animations.find(c => c.name === "Kick 3");
  assert.equal(kick.extras.take, 3);
  assert.ok(Math.abs(catalog.accessors[kick.samplers[0].input].max[0] - 0.94 / 1.5) < 1e-5);
  for (const [width, height] of [
    [360, 700],
    [390, 844],
    [414, 899],
    [850, 700],
    [900, 655],
    [1024, 768],
    [1350, 860],
  ]) {
    await p.setViewportSize({ width, height });
    const over = await p.evaluate(() =>
      [document.documentElement, document.querySelector("#settings")].map((e) => e.scrollWidth - e.clientWidth),
    );
    assert.ok(
      over.every((n) => n <= 1),
      "overflow at " + width,
    );
    if (width === 390) {
      await p.selectOption("#jump", "Backpedal");
      assert.equal(await p.locator('[data-move="Backpedal"]').getAttribute("aria-pressed"), "true");
    }
  }
  await p.setInputFiles("#pick", join(dest, "Bracken.glb"));
  await p.waitForSelector("#status:not([hidden])");
  await p.setInputFiles("#pick", join(dest, "Bracken-Moveset.glb"));
  await p.waitForFunction(() => document.getElementById("name").textContent === "Bracken-Moveset");
  assert.deepEqual(
    (await save("saveclip", "reimport.glb")).animations.map((c) => c.name),
    ["Backpedal"],
  );
  await p.click("#exports summary");
  await p.click("#restore");
  await selected(1);
  console.log("Studio • 7 viewports, clip selection, speed, take, rig import and GLB exports");
  const play = async (frame, trial) => {
    await frame.waitForFunction(() => !!window.advanceGame, null, { polling: 60, timeout: 30000 });
    const result = await frame.evaluate((full) => {
      const c = document.getElementById("game"),
        x = c.getContext("2d");
      const g = window.game;
      const press = (type, code) => dispatchEvent(new KeyboardEvent(type, { code }));
      const tap = (u, v) => {
        const b = c.getBoundingClientRect();
        for (const type of ["pointerdown", "pointerup"])
          c.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 2,
              pointerType: "touch",
              clientX: b.x + (u * b.width) / 960,
              clientY: b.y + (v * b.height) / 540,
            }),
          );
      };
      let time = 1000;
      const step = () => {
        time += 1000 / 30;
        advanceGame(time);
      };
      if (full) {
        // A multisampled canvas copied before the last draw has sometimes
        // omitted whole sections of the ground. A frozen frame must be stable.
        let still;
        for (let i = 0; i < 12; i++) {
          advanceGame(time);
          const rgba = x.getImageData(0, 0, c.width, c.height).data;
          if (still && rgba.some((v, j) => Math.abs(v - still[j]) > 3)) throw Error("flicker");
          still = rgba;
        }
        tap(190, 385);
        tap(917, 47);
        step();
        if (!g.state().paused) throw Error("pause button");
        tap(917, 47);
        step();
        tap(782, 470);
        step();
        if (g.state().player.move !== "Jump") throw Error("jump tap");
        press("keydown", "KeyR");
        press("keyup", "KeyR");
      }
      const win = g.plays.find((p) => p.name === "win");
      let held = new Set(),
        n = 0;
      // Move the clock all the way to victory. Like the Game tester,
      // skip painting intermediate frames during the control check.
      window.__nanoodleQuiet = () => n % 100 !== 0;
      while (n++ < 35 * 30) {
        const keys = win.steps(g.state());
        if (!keys) break;
        const next = new Set(keys);
        for (const k of held) if (!next.has(k)) press("keyup", k);
        for (const k of next) if (!held.has(k)) press("keydown", k);
        held = next;
        step();
      }
      window.__nanoodleQuiet = () => false;
      step();
      return g.state();
    }, trial);
    assert.equal(result.scene, "won");
    assert.equal(result.seeds, 3);
  };
  let downloaded;
  for (let i = 1; i <= 8; i++) {
    await p
      .locator("#take-buttons button")
      .nth(i - 1)
      .click();
    await selected(i);
    await p.click("#launch");
    await p.frameLocator("iframe").locator("#game").waitFor();
    await play(
      p.frames().find((f) => f !== p.mainFrame()),
      false,
    );
    if (i === 4) downloaded = await save("savegame", "take-4.html");
    await p.click("#return");
  }
  for (const path of [url("Bramble-Run"), downloaded]) {
    await p.goto(path);
    await play(p.mainFrame(), true);
  }
  assert.deepEqual(issues, []);
  console.log("Bramble Run • 8 embedded wins, 2 standalone wins, stable background and touch controls. No network requests.");
} finally {
  await br.close();
  rmSync(scratch, { recursive: true, force: true });
}

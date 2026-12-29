import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const dir = resolve(process.argv[2] || "face-runs");
const b = await chromium.launch({
  executablePath: process.env.NANOODLE_CHROME || undefined,
  args: ["--enable-unsafe-swiftshader", "--use-angle=swiftshader", "--disable-background-networking", "--mute-audio"],
});
const page = await b.newPage({ viewport: { width: 1024, height: 576 } });
const errors = [],
  url = pathToFileURL(resolve(dir, "moon-scout.html")).href;
page.on("pageerror", (e) => errors.push(e.message));
await page.route("**/*", (r) => {
  if (r.request().url() === url || /^(?:blob|data):/.test(r.request().url())) return r.continue();
  errors.push("external resource");
  return r.abort();
});
try {
  await page.goto(url);
  const snapshot = () =>
    page.evaluate(() => ({
      scene,
      cursor,
      target,
      elapsed,
      muted,
      failed,
      current: voice.currentTime,
      duration: voice.duration,
      playing: !voice.paused,
    }));
  await page.waitForFunction(() => voice.readyState > 1);
  // Observe the actual object handed to kit3d, with the real media clock.
  // This test uses regular browser playback, separate from the scripted playtests.
  await page.evaluate(() => {
    window.observations = [];
    const draw = camera.draw;
    const [id, keys] = pilot.json.asset.extras.nanoodleFace.bindings.find(([, k]) => k.includes("mouthPress"));
    camera.draw = (...args) => {
      const actor = args[0].things[0];
      if (Number.isFinite(actor.speech)) {
        const actual = voice.currentTime;
        const pose = kit3d.pose(pilot, actor);
        const weights = pose.morph.get(id);
        window.observations.push([
          actor.speech,
          actual,
          weights[keys.indexOf("jawOpen")],
          weights[keys.indexOf("mouthPress")],
        ]);
      }
      return draw(...args);
    };
  });
  console.log("start", await snapshot());
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => voice.currentTime > 0.32);
  const state = await snapshot();
  assert.equal(state.scene, "play");
  assert.equal(state.failed, false);
  assert.ok(state.playing);
  assert.equal(state.duration, 7.95);
  await page.waitForFunction(() => voice.ended);
  const rows = await page.evaluate(() => window.observations);
  const worst = Math.max(...rows.map(([t, actual]) => Math.abs(t - actual)));
  console.log("Draws with speech", rows.length, "maximum clock difference in seconds", worst);
  assert.ok(rows.length >= 4 && worst < 0.05);
  assert.ok(rows.at(-1)[0] > rows[0][0] + 3);
  const contacts = await page.evaluate(async () => {
    voice.pause();
    const keys = pilot.json.asset.extras.nanoodleFace.bindings.find(([, k]) => k.includes("mouthPress"));
    if (!keys[1].includes("jawOpen")) throw Error("Choose the mouth with both press and jaw");
    const samples = [];
    for (const t of [0.58, 0.69, 1.54, 2.71, 4.62]) {
      voice.currentTime = t;
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      samples.push(window.observations.at(-1));
    }
    return samples;
  });
  console.log("Paused samples", contacts);
  assert.deepEqual(contacts[0].slice(2), [0, 1]);
  assert.ok(contacts[1][2] > 0.6 && contacts[1][3] < 0.1);
  assert.deepEqual(contacts[2].slice(2), [0, 1]);
  await page.keyboard.press("KeyM");
  assert.equal((await snapshot()).muted, true);
  await page.keyboard.press("KeyR");
  await page.waitForFunction(() => voice.currentTime > 0.05 && !voice.paused);
  console.log("replay", await snapshot());
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Space");
  console.log("done", await snapshot());
  assert.equal((await snapshot()).scene, "won");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator("canvas").click();
  const current = await snapshot();
  assert.equal(current.scene, "play");
  const box = await page.locator("canvas").boundingBox();
  await page.mouse.click(box.x + box.width * 0.83, box.y + box.height * 0.295);
  assert.equal((await snapshot()).scene, "won");
  await page.screenshot({ path: resolve(dir, "moon-scout-phone.png") });
  assert.deepEqual(errors, []);
  console.log("OK");
} finally {
  await b.close();
}

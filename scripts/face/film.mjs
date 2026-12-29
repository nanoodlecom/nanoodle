// Record Moon Scout and a close-up of its real GLB at an exact audio clock.
// Only for the shipped example. Both movies use the same unmodified WAV.
import assert from "node:assert/strict";
import { movie } from "./movie.mjs";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const dir = resolve(process.argv[2] || "face-runs");
const file = (name) => resolve(dir, name);
const browser = await chromium.launch({
  executablePath: process.env.NANOODLE_CHROME || undefined,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio", "--disable-background-networking"],
});
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const game = pathToFileURL(file("moon-scout.html")).href;
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.route("**/*", (r) => (r.request().url() === game ? r.continue() : r.abort()));
// Use a frame clock when rendering, then mux the recording from the same start frame.
await page.addInitScript(() => {
  window.requestAnimationFrame = () => 1;
  window.Audio = class {
    currentTime = 0;
    play() {
      return Promise.resolve();
    }
    pause() {}
  };
});

async function closeUp(timing) {
  const result = await page.evaluate(async (timing) => {
    const data = Uint8Array.from(atob(art.audio.split(",")[1]), (ch) => ch.charCodeAt(0));
    const audio = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(data.buffer);
    const samples = audio.getChannelData(0);
    const bins = 119,
      wave = [];
    for (let i = 0; i < bins; i++) {
      const a = Math.floor((i * samples.length) / bins),
        b = Math.floor(((i + 1) * samples.length) / bins);
      wave.push(Math.max(...samples.subarray(a, b).map(Math.abs)));
    }
    const rig = pilot.json.asset.extras.nanoodleFace;
    const v = kit3d.view(864, 864);
    const lines = [
      [0, "Hey, pilot!"],
      [1.23, "I’m Pip."],
      [2.2, "My map blew away!"],
      [4.04, "Can you find", "the blue moon"],
      [5.77, "before we run", "out of fuel?"],
      [7.96, ""],
    ];
    const portrait = document.createElement("canvas");
    portrait.width = 1280;
    portrait.height = 720;
    const meter = [
      ["Jaw", "jawOpen"],
      ["Pucker", "mouthPucker"],
      ["Lip seal", "mouthPress"],
      ["Smile", "smile"],
      ["Brow", "browUp"],
      ["Blink", "blinkLeft"],
    ];
    const color = "#80f1db",
      dim = "#a7c1da";
    const duration = audio.duration;
    const ink = portrait.getContext("2d");
    window.direct = (t) => {
      const elapsed = Math.max(0, Math.min(duration, t)),
        over = t >= duration;
      const active = timing.mouthCues.find((row) => elapsed >= row.start && elapsed < row.end)?.value ?? "rest";
      const selected = lines.findLast((row) => row[0] <= elapsed);
      const e = t - duration,
        wink = Math.min(1, Math.max(0, 1.65 - 4.7 * Math.abs(e - 0.53)));
      const actor = {
        model: pilot,
        clip: idle.name,
        time: t + 0.4,
        speech: elapsed,
        turn: -0.5 + Math.sin(0.92 * t) * 5.2,
        face: over ? { happy: Math.min(1, e * 3), wink, blinkLeft: wink } : undefined,
      };
      const pose = kit3d.pose(pilot, actor),
        values = {};
      for (const [id, names] of rig.bindings)
        names.forEach((name, j) => {
          if (name) values[name] = pose.morph.get(id)[j];
        });
      const dist = pilot.size[1] * 2.8;
      const frame = v.draw({
        eye: [center[0], center[1], center[2] + dist],
        look: center,
        flat: pilot.size[1] * 1.04,
        near: 0.01,
        far: dist * 3,
        shadows: false,
        light: ["#d5e6ff", "#c2a4b0"],
        sun: { from: [-3, 5, 6], color: "#fff3da", power: 1.88 },
        things: [actor],
      });
      const screen = c;
      c = ink;
      c.save();
      c.scale(4 / 3, 4 / 3);
      sky(t + 0.4);
      c.restore();
      halo(342, 369, 369, "#5ea5c159");
      orbit(343, 365, 284, 284, 0, "#c5e8ff18", 2);
      orbit(343, 365, 308, 308, 0, "#c5e8ff22", 2);
      c.drawImage(frame, -11, 9, 705, 705);
      round(656, 49, 568, 622, 38, "#09192df2", "#88c9ff3a", 2);
      disk(711, 103, 8, over ? gold : color);
      words(over ? "PIP   /   END OF CALL" : "PIP   /   ON AIR", 733, 102, 20, over ? gold : color, 760, "left");
      words(elapsed.toFixed(2) + " s", 1174, 103, 21, dim, 620, "right");
      const linesShown = over ? ["Moon Scout"] : selected.slice(1);
      linesShown.forEach((s, i) =>
        words(s, 703, 216 + (i - (linesShown.length - 1) / 2) * 56, 46, white, 775, "left", 475),
      );
      round(703, 310, 474, 86, 15, "#051123");
      for (let i = 0; i < wave.length; i++) {
        const h = 2 + 62 * Math.pow(wave[i], 0.68);
        c.fillStyle = i / bins < elapsed / duration ? color : "#3e6988";
        c.fillRect(709 + i * (462 / bins), 353 - h / 2, 2.4, h);
      }
      const x = 709 + (462 * elapsed) / duration;
      round(x - 1, 318, 2, 70, 1, gold);
      disk(x, 320, 4, gold);
      words("Mouth shape", 705, 443, 22, dim, 620, "left");
      round(1068, 422, 109, 42, 13, "#392f26", "#86683f", 1.5);
      words(active.toUpperCase(), 1122, 443, 20, gold, 850);
      for (let i = 0; i < meter.length; i++) {
        const [label, k] = meter[i],
          x = 704 + (i % 2) * 252,
          y = 503 + 52 * Math.floor(i / 2);
        const gain = Math.min(1, Math.max(0, values[k] || 0));
        words(label, x, y, 18, white, 620, "left");
        round(x + 88, y - 4, 130, 8, 4, "#26445e");
        if (gain > 0.01) round(x + 88, y - 4, 130 * gain, 8, 4, i === 2 ? gold : color);
      }
      c = screen;
      return portrait.toDataURL("image/jpeg", 0.985);
    };
    return [duration, rig.clip];
  }, timing);
  assert.deepEqual(result, [7.95, "Speech"]);
}

async function record(kind) {
  await page.goto(game, { waitUntil: "load" });
  const portrait = kind === "pip",
    fps = 30,
    lead = portrait ? 0.4 : 1.4,
    frames = portrait ? 282 : 348;
  if (portrait) await closeUp(JSON.parse(readFileSync(file("pip-speech.cues.json"))));
  const frame = async (i) =>
    Buffer.from(
      (
        await page.evaluate(
          ({ i, fps, lead, portrait }) => {
            const t = i / fps - lead;
            if (portrait) return window.direct(t);
            if (t >= 0 && scene === "title") start();
            clock = i / fps;
            if (scene === "play") {
              elapsed = t;
              voice.currentTime = Math.min(length, t);
              if (t >= 2.55) key("ArrowDown");
              if (t >= 5.58) key("ArrowRight");
              if (t >= 8.25) scan();
            }
            if (scene === "won") since = t - 8.25;
            paint();
            return canvas.toDataURL("image/jpeg", 0.985);
          },
          { i, fps, lead, portrait },
        )
      ).split(",")[1],
      "base64",
    );
  if (process.argv.includes("--check")) {
    for (const j of [13, 93, 241, 263]) writeFileSync(file(kind + "-" + j + ".jpg"), await frame(j));
    return;
  }
  await movie({ frame, frames, lead, fps, wav: file("pip.wav"), video: file(kind + ".mp4") });
  if (!portrait) assert.equal(await page.evaluate(() => window.game.state().scene), "won");
}
try {
  for (const name of ["pip", "moon-scout"])
    if (!process.argv.includes("--only") || process.argv.includes(name)) await record(name);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

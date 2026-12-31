// Macro shot of the moving face, then pull back for the original Kickflip.
// The subtitle times are for the movie. All lip motion comes from the GLB.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { movie } from "./movie.mjs";
import assert from "node:assert/strict";
const here = dirname(fileURLToPath(import.meta.url));
const sdk = resolve(process.env.NANOODLE_JS || resolve(here, "../../../nanoodle-js"));
const { stageKitSource } = await import(pathToFileURL(resolve(sdk, "src/stage-kit.mjs")));
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const dir = resolve(process.argv[2] || "face-runs"),
  file = (name) => resolve(dir, name);
const font = (name) =>
  readFileSync(resolve(here, "../../brand/nanoodle-v1.0.0/fonts", name + ".woff2")).toString("base64");
const browser = await chromium.launch({
  executablePath: process.env.NANOODLE_CHROME || undefined,
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--mute-audio", "--disable-background-networking"],
});
const lead = 0.5,
  fps = 30,
  frames = 228;
const errors = [];
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (r) => r.abort());
  await page.addScriptTag({ content: stageKitSource() });
  await page.evaluate(
    async ({ art, retro, mono }) => {
      for (const [name, data] of [
        ["Retro", retro],
        ["Plex", mono],
      ]) {
        const font = new FontFace(name, "url(data:font/woff2;base64," + data + ")");
        document.fonts.add(await font.load());
      }
      const canvas = document.createElement("canvas");
      canvas.width = 1280;
      canvas.height = 720;
      const k = window.kit3d,
        m = k.model(art),
        v = k.view(1600, 900),
        c = canvas.getContext("2d");
      const cream = "#fff1d4",
        teal = "#10424a",
        yellow = "#ffe171";
      function smooth(t, a, b) {
        const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
        return u * u * (3 - 2 * u);
      }
      function star(x, y, r, color) {
        c.fillStyle = color;
        c.beginPath();
        c.moveTo(x, y - r);
        c.quadraticCurveTo(x + r * 0.08, y - r * 0.09, x + r * 0.76, y);
        c.quadraticCurveTo(x + r * 0.08, y + r * 0.09, x, y + r);
        c.quadraticCurveTo(x - r * 0.08, y + r * 0.09, x - r * 0.76, y);
        c.quadraticCurveTo(x - r * 0.08, y - r * 0.09, x, y - r);
        c.fill();
      }
      const subtitles = [
        [0, "Pop quiz!"],
        [1.32, "Can you spot"],
        [2.52, "the blue moon?"],
        [3.87, "I’ll make the toast!"],
        [5.91, ""],
      ];
      window.direct = (t) => {
        const time = Math.max(0, Math.min(2.4, t - 4.44)),
          sec = Math.max(0, Math.min(t, 6));
        const wide = smooth(t, 4.16, 5.22) - smooth(t, 6.28, 7.26) * 0.3;
        const angle = (0.042 + 0.016 * wide) * Math.sin(1.35 * t) - 0.025 * wide;
        const height = 1.26 + 0.067 * Math.cos(1.5 * t) + 5.81 * wide;
        const eyeY = 1.154 + wide * 0.96;
        const scale = 720 / height;
        const pivot = 0.1 * wide;
        const shot = v.draw({
          eye: [pivot + 13 * Math.sin(angle), eyeY + 0.25 + 0.72 * wide, 13 * Math.cos(angle)],
          look: [pivot, eyeY, 0],
          flat: height,
          near: 0.1,
          far: 38,
          shadows: false,
          light: ["#f0ebdf", "#d5a6a5"],
          sun: { from: [-3, 5, 6], color: "#fff1df", power: 1.64 },
          things: [{ model: m, clip: "Kickflip", time, loop: false, speech: sec }],
        });
        const light = c.createRadialGradient(580, 365, 40, 690, 384, 801);
        light.addColorStop(0, "#e1f4ce");
        light.addColorStop(1, "#60b6ad");
        c.fillStyle = light;
        c.fillRect(0, 0, 1280, 720);
        const ground = 360 + eyeY * scale;
        const horizon = ground - 42;
        c.fillStyle = "#fff0be";
        c.fillRect(0, horizon, 1280, 720 - horizon);
        c.fillStyle = "#eb7261";
        for (let y = 0; y < 8; y++)
          for (let x = -1; x < 22; x++) {
            if ((x + y) % 2) continue;
            const p = (x - 10) * 56;
            c.beginPath();
            for (const [a, b] of [
              [p, y],
              [p + 56, y],
              [p + 56, y + 1],
              [p, y + 1],
            ])
              c.lineTo(640 + a * (1 + 0.103 * b), horizon + 22 * b + 1.22 * b * b);
            c.fill();
          }
        c.fillStyle = "#206767";
        c.fillRect(0, horizon - 8, 1280, 8);
        c.fillStyle = cream;
        c.fillRect(0, horizon - 11, 1280, 3);
        c.save();
        c.translate(640 - scale * pivot, ground + 8);
        c.scale(scale * 2.12, scale * 0.255);
        const shade = c.createRadialGradient(0, 0, 0.12, 0, 0, 1);
        shade.addColorStop(0, "#531a34a6");
        shade.addColorStop(1, "#631f3100");
        c.fillStyle = shade;
        c.fillRect(-1, -1, 2, 2);
        c.restore();
        c.save();
        c.globalAlpha = smooth(wide, 0.15, 0.86);
        for (const [x, y, r] of [
          [237, 275, 40],
          [302, 223, 16],
          [1041, 314, 26],
          [982, 349, 13],
          [840, 123, 24],
          [424, 173, 24],
          [324, 440, 22],
          [1100, 187, 18],
        ]) {
          star(x, y, r * (0.87 + 0.16 * Math.sin(6 * t + x)), x % 2 ? cream : yellow);
        }
        c.restore();
        c.drawImage(shot, 0, 0, 1280, 720);
        const words = subtitles.findLast(([s]) => sec >= s)[1];
        c.textAlign = "center";
        if (words) {
          c.font = "48px Retro";
          const w = c.measureText(words).width + 84;
          c.beginPath();
          c.roundRect(640 - w / 2, 597, w, 84, 44);
          c.fillStyle = teal;
          c.fill();
          c.lineWidth = 4;
          c.strokeStyle = cream;
          c.stroke();
          c.fillStyle = cream;
          c.fillText(words, 640, 655);
        }
        if (t > 5.94) {
          c.save();
          c.globalAlpha = smooth(t, 5.94, 6.19);
          c.translate(640, 650);
          c.rotate(-0.025);
          c.beginPath();
          c.roundRect(-186, -30, 372, 60, 15);
          c.fillStyle = teal;
          c.fill();
          c.fillStyle = yellow;
          c.font = "24px Plex";
          c.fillText("SPEECH  +  KICKFLIP", 0, 8);
          c.restore();
        }
        return canvas.toDataURL("image/jpeg", 0.99);
      };
    },
    {
      art: "data:model/gltf-binary;base64," + readFileSync(file("toast-speech.glb")).toString("base64"),
      retro: font("righteous-latin"),
      mono: font("ibm-plex-mono-latin-400"),
    },
  );
  const frame = async (i) =>
    Buffer.from((await page.evaluate((t) => window.direct(t), i / fps - lead)).split(",")[1], "base64");
  if (process.argv.includes("--check")) {
    for (const j of [24, 26, 34, 113, 157, 181, 222]) writeFileSync(file("toast-" + j + ".jpg"), await frame(j));
  } else await movie({ frame, frames, lead, fps, wav: file("toast.wav"), video: file("toast.mp4") });
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

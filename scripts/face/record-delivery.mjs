// Film one line in the actual saved game. Run make-cast.mjs first.
// --test verifies every word and all three buffers, saving a few frames instead of a film.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { record } from "./capture-speech.mjs";
import { VOICE } from "../../vendor/face/voice.mjs";
import { PHONES } from "../../vendor/face/phones.mjs";
const dir = resolve(process.argv[2] || "face-runs");
const out = resolve(dir, "three-deliveries");
const sdk = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js/", import.meta.url));
const source = (name) => import(pathToFileURL(resolve(sdk, "src/voice/" + name + ".mjs")));
const { voicePlanner } = await source("plan");
const { voiceSettings } = await source("settings");
const { vocalFilter } = await source("wave");
const plan = voicePlanner(VOICE, PHONES),
  render = vocalFilter(VOICE);
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const browser = await chromium.launch({ executablePath: process.env.NANOODLE_CHROME, chromiumSandbox: true });
const rate = 16000,
  fps = 25,
  lead = 6400,
  step = rate / fps;
const hero = "We made it! I can see the lights of the station.";
const labels = ["natural", "upbeat", "gentle"];
const layout = `
header .tools,.strip,textarea,.console .row:first-child,#captions,footer,.keys{display:none}
html,body{height:768px;width:432px;overflow:hidden}
body{background:radial-gradient(ellipse at 50% 40%,#352640 0,#111728 54%,#0d1020 86%)}
body:before{opacity:.93}
main{display:block;width:384px;padding:0;margin:auto}
header{justify-content:center;align-items:center;gap:0;margin-bottom:17px}
.eyebrow{font-size:12px;letter-spacing:.13em}
.brand{gap:13px}
.logo{width:50px;height:50px}
h1{font-size:31px}
.stage{width:276px;height:338px;overflow:hidden;max-width:none;filter:drop-shadow(0 12px 16px #03030c40)}
.stage canvas{width:200%;max-width:none}
.console{margin-top:19px;background:none;border:none;padding:0;box-shadow:none}
.mode{background:#090c19;gap:6px;padding:5px;border:1px solid #455070;border-radius:19px}
.mode button{min-height:47px;font-size:18px;line-height:1;border-radius:14px;letter-spacing:-.02em}
.mode button[aria-pressed=true]{box-shadow:0 0 15px #ceff851c}
.overlay{text-align:center;color:#b2bedc;font-size:23px;line-height:1.37;font-weight:680;letter-spacing:-.025em}
.overlay span.said{color:#f8f6ec}
.overlay span.on{color:#dbff82}
.pane{width:100%;margin:24px auto 0}
.pane .small{text-align:center;color:#9dabc9;font:700 13px/1.2 monospace;letter-spacing:.1em;text-transform:uppercase;margin:0 0 12px}
.pane .small strong{color:#ffbc8c;font-weight:700}
.bars{height:4px;width:100%;margin:19px 0;display:flex;gap:6px}
.bars b{background:#3b4262;flex:1;border-radius:5px;overflow:hidden}
.bars i{display:block;height:100%;background:var(--lime);width:0}
.by{font-size:14px;color:#a2b3d2;font-weight:580;letter-spacing:.01em;text-align:center}
.by strong{font-weight:800;color:#e5e8fa}
`;
try {
  const page = await browser.newPage({
    viewport: { width: 432, height: 768 },
    deviceScaleFactor: 2,
    offline: true,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(record);
  await page.goto(pathToFileURL(resolve(dir, "starport-radio.html")).href);
  await page.addStyleTag({ content: layout });
  await page.evaluate((hero) => {
    const $ = (s) => document.querySelector(s);
    $(".eyebrow").textContent = "Nanoodle  /  Studio 5";
    $("#line").value = hero;
    $("#line").dispatchEvent(new Event("input"));
    $(".console").insertAdjacentHTML(
      "beforeend",
      '<div class="pane"><div class="small"><strong>Pip</strong> &nbsp;·&nbsp; Take 1 &nbsp;·&nbsp; Three deliveries</div><div class="overlay"></div>' +
        '<div class="bars"><b><i></i></b><b><i></i></b><b><i></i></b></div><div class="by">One <strong>Voice Network</strong> &nbsp;→&nbsp; Game</div></div>'
    );
    hero.split(" ").forEach((w, i) => {
      if (i) $(".overlay").append(i === 6 ? document.createElement("br") : document.createTextNode(" "));
      const s = document.createElement("span");
      s.textContent = w;
      $(".overlay").append(s);
    });
    window.advance(0);
    if (kitNetwork.voice.names[0] !== "pip" || $("#take").value !== "1") throw Error("Wrong cast or take");
  }, hero);
  const dims = await page.evaluate(() =>
    ["main", "h1", ".stage", ".mode", ".pane", ".by"].map((s) => {
      const { x, y, width, height } = document.querySelector(s).getBoundingClientRect();
      return { s, x, y, width, height };
    })
  );
  console.log(dims);
  assert(dims.every(({ x, y, width, height }) => x >= 0 && y >= 0 && x + width <= 432 && y + height <= 768));
  mkdirSync(out, { recursive: true });
  const compare = process.argv.includes("--test");
  const observed = new Set();
  let frame = 0;
  const tags = [];
  const show = async (until, mode, at, count) => {
    while (frame < until) {
      const stamp = frame * step,
        fraction = Math.max(0, Math.min(1, (stamp - at) / count));
      const word = await page.evaluate(
        ({ ms, fraction, mode }) => {
          window.advance(ms);
          const key = kitNetwork.voice("pip").word?.index;
          if (key != null) window.last = key;
          document.querySelectorAll(".overlay span").forEach((node, i) => {
            node.className = i === key ? "on" : i <= (window.last ?? -1) ? "said" : "";
          });
          document
            .querySelectorAll(".bars i")
            .forEach((node, i) => (node.style.width = (i < mode ? 100 : i === mode ? 100 * fraction : 0) + "%"));
          return key;
        },
        { ms: (stamp * 1000) / rate, fraction, mode }
      );
      if (word !== undefined) observed.add(mode + "-" + word);
      if (!compare || [0, 24, 74, 105, 145, 204, 256].includes(frame))
        await page.screenshot({ path: resolve(out, String(frame).padStart(4, "0") + ".png") });
      frame++;
    }
  };
  await show(lead / step, 0, lead, 0.1);
  let pieces = [Buffer.alloc(lead * 2)];
  for (const [i, label] of labels.entries()) {
    const at = frame * step;
    const raw = await page.evaluate(
      ({ label, ms }) => {
        window.advance(ms);
        window.take = null;
        window.last = -1;
        const button = document.querySelector('[data-style="' + label + '"]');
        button.click();
        if (!window.take || button.getAttribute("aria-pressed") !== "true") throw Error("No speech for " + label);
        return window.take;
      },
      { label, ms: (at * 1000) / rate }
    );
    const pcm = Buffer.from(raw, "base64");
    const n = pcm.length / 2;
    const expected = render(plan(hero, voiceSettings({ speaker: "bright", delivery: label }), 1, 1));
    const samples = Int16Array.from(expected, (x) => Math.round(x * 32767));
    assert(pcm.equals(Buffer.from(samples.buffer)), "The exported game must match the SDK exactly");
    const end = frame + Math.ceil(n / step) + (i === 2 ? 18 : 11);
    tags.push({ label, at, samples: n, speaker: "pip", take: 1, text: hero });
    pieces.push(pcm, Buffer.alloc(2 * (end * step - at - n)));
    await show(end, i, at, n);
    console.log(label, n, "samples", at / rate, "start", observed.size, "words");
  }
  const audio = Buffer.concat(pieces);
  assert.equal(audio.length, frame * step * 2);
  assert.deepEqual(errors, []);
  assert.equal(observed.size, hero.split(" ").length * 3);
  writeFileSync(resolve(out, "speech.raw"), audio);
  writeFileSync(resolve(out, "cuts.json"), JSON.stringify({ rate, fps, frame, tags }, null, 2));
  console.log(frame, "frames", frame / fps, "seconds. All readings from Studio 5 matched.");
} finally {
  await browser.close();
}
if (!process.argv.includes("--test")) {
  const ffmpeg = (args) => execFileSync("ffmpeg", ["-nostdin", "-y", "-loglevel", "error", ...args], { cwd: out });
  ffmpeg([
    "-framerate",
    String(fps),
    "-i",
    "%04d.png",
    "-f",
    "s16le",
    "-ar",
    String(rate),
    "-ac",
    "1",
    "-i",
    "speech.raw",
    "-map",
    "0:v",
    "-map",
    "1:a",
    "-metadata",
    "title=Starport Radio · Pip, take 1, three deliveries",
    "-c:v",
    "libx264",
    "-threads",
    "4",
    "-preset",
    "slow",
    "-crf",
    "17",
    "-pix_fmt",
    "yuv420p",
    "-vf",
    "scale=864:1536:out_color_matrix=bt709,setsar=1",
    "-colorspace",
    "bt709",
    "-color_primaries",
    "bt709",
    "-color_trc",
    "bt709",
    "-c:a",
    "aac",
    "-ar",
    "48000",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    "delivery.mp4",
  ]);
  ffmpeg(["-i", "delivery.mp4", "-ss", "1.12", "-frames:v", "1", "-quality", "93", "delivery.webp"]);
}

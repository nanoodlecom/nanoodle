// Render the update from the authored game and its real synthesized audio.
// First run make-cast.mjs into the same output directory.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const dir = resolve(process.argv[2] || "face-runs");
const name = process.argv[3] || "starport-radio";
assert(["starport-radio", "starport-takes"].includes(name));
const spec = JSON.parse(readFileSync(new URL(`../update-clips/${name}.json`, import.meta.url)));
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const browser = await chromium.launch({ executablePath: process.env.NANOODLE_CHROME, chromiumSandbox: true });
const shots = resolve(dir, "radio-frames");
const takes = resolve(dir, "radio-takes");
for (const d of [shots, takes]) mkdirSync(d, { recursive: true });

function record() {
  // Advance the game and sound clock together. A slow screenshot never
  // drops an animation frame. Inline inference uses the same learned model.
  let ms = 0, callbacks = [];
  Object.defineProperty(window, "Worker", { value: undefined });
  Object.defineProperty(performance, "now", { value: () => ms });
  window.requestAnimationFrame = fn => callbacks.push(fn);
  window.advance = now => {
    ms = now;
    const current = callbacks;
    callbacks = [];
    for (const fn of current) fn(now);
  };
  window.AudioContext = class Capture {
    state = "running";
    get currentTime() { return ms / 1000; }
    createBuffer(channels, length, rate) {
      if (channels !== 1 || rate !== 16000) throw Error("Expected mono 16 kHz speech");
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      return { connect() {}, stop() {}, start() {
        const data = this.buffer.getChannelData(0);
        const samples = new Int16Array(data.length);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.round(32767 * data[i]);
        let bytes = "";
        const src = new Uint8Array(samples.buffer);
        for (let i = 0; i < src.length; i += 8192) bytes += String.fromCharCode(...src.subarray(i, i + 8192));
        window.take = btoa(bytes);
      } };
    }
  };
}

try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 810 }, offline: true });
  await page.addInitScript(record);
  await page.goto(pathToFileURL(resolve(dir, "starport-radio.html")).href);
  // The renderer adds the subtitle track here, so reserve the lower band.
  await page.addStyleTag({ content: "#captions,footer{visibility:hidden} .stage{isolation:isolate}" });
  let frame = 0;
  async function show(until) {
    while (frame < until) {
      await page.evaluate(ms => window.advance(ms), frame * 1000 / spec.fps);
      await page.screenshot({ path: resolve(shots, String(frame++).padStart(4, "0") + ".png") });
    }
  }
  for (const [i, cue] of spec.cues.entries()) {
    await page.evaluate(({ text, take = 1 }) => {
      const reading = document.querySelector("#take");
      if (reading) {
        reading.value = String(take);
        if (!reading.value || reading.disabled) throw Error("Cannot select this take");
        reading.dispatchEvent(new Event("change"));
      } else if (take !== 1) throw Error("This game has no takes");
      const input = document.querySelector("#line");
      input.value = text;
      input.dispatchEvent(new Event("input"));
    }, cue);
    await show(frame + (i ? 8 : 14));
    cue.at = frame / spec.fps;
    const data = await page.evaluate(({ speaker, at }) => {
      window.advance(at * 1000);
      const id = kitNetwork.voice.names.indexOf(speaker);
      window.take = null;
      document.querySelectorAll(".keys button")[id].click();
      if (!window.take) throw Error("Missing character speech");
      return window.take;
    }, cue);
    const pcm = Buffer.from(data, "base64");
    assert(pcm.length > 4000 && pcm.some(sample => sample));
    const wav = resolve(takes, String(i + 1).padStart(2, "0") + ".wav");
    execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "s16le", "-ar", "16000", "-ac", "1", "-i", "-", wav], { input: pcm });
    console.log(cue.at, cue.speaker, pcm.length / 32000, cue.text);
    await show(frame + Math.ceil(spec.fps * pcm.length / 32000) + 4);
  }
  await show(frame + spec.fps);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-framerate", String(spec.fps), "-i", resolve(shots, "%04d.png"),
    "-frames:v", String(frame), "-c:v", "libx264", "-crf", "14", "-pix_fmt", "yuv420p", resolve(dir, spec.source)]);
  writeFileSync(resolve(dir, name + ".json"), JSON.stringify(spec, null, 2) + "\n");
  console.log("Copy the timed spec to scripts/update-clips and pass --voice-dir", takes);
} finally { await browser.close(); }

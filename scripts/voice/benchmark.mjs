// Measure an actual offline Game. Include planning, synthesis, transfer and
// Web Audio setup. The device's own output latency follows source.start().
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const { values: { browser, rounds, delivery } } = parseArgs({ options: {
  browser: { type: "string", default: "chromium" },
  rounds: { type: "string", default: "5" },
  delivery: { type: "string", default: "natural" },
} });
if (!["chromium", "firefox"].includes(browser) || !/^(?:[1-9]|[1-9]\d)$/.test(rounds))
  throw new Error("Use --browser chromium or firefox and --rounds 1 to 99.");
const sdk = process.env.NANOODLE_JS ? pathToFileURL(resolve(process.env.NANOODLE_JS, "src")).href
  : new URL("../../../nanoodle-js/src", import.meta.url).href;
const { gamePage } = await import(sdk + "/game-kit.mjs");
const { voiceSettings } = await import(sdk + "/voice/settings.mjs");
const pw = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const options = browser === "chromium"
  ? { executablePath: process.env.NANOODLE_CHROME, chromiumSandbox: true, args: ["--mute-audio"] }
  : { executablePath: process.env.NANOODLE_FIREFOX };
const bytes = readFileSync(new URL(sdk + "/page-assets/face/voice.mjs"));
const model = createHash("sha256").update(bytes).digest("hex");
const phones = createHash("sha256").update(readFileSync(new URL(sdk + "/page-assets/face/phones.mjs"))).digest("hex");
const voice = voiceSettings({ delivery, cast: "pip = bright\nsol = warm\nlux = clear\nmoss = deep" });

function probe() {
  const party = kitNetwork.voice.names.map(name => kitNetwork.voice(name));
  const heard = [], start = AudioBufferSourceNode.prototype.start;
  let zero, batch;
  AudioBufferSourceNode.prototype.start = function (...args) {
    const lag = performance.now() - zero;
    const result = start.apply(this, args);
    const samples = this.buffer.getChannelData(0);
    let hash = 2166136261;
    for (const n of new Uint32Array(samples.buffer, samples.byteOffset, samples.length))
      hash = Math.imul(hash ^ n, 16777619);
    heard.push({ lag, duration: 1000 * this.buffer.duration, hash: hash >>> 0, audible: samples.some(x => x > 0.02) });
    return result;
  };
  document.querySelector("button").onclick = () => {
    zero = performance.now();
    for (const [i, text] of batch) party[i].say(text);
  };
  window.stats = {
    party, heard,
    queue(items) { for (const p of party) p.stop(); heard.length = 0; batch = items; },
    prepare(items) { for (const [i, text] of items) party[i].prepare(text); },
  };
}

const source = `<!doctype html><html><body><button>Talk</button><script>(${probe})();</script></body></html>`;
const pageHTML = gamePage(source, { networks: { voice: JSON.stringify(voice) } });
const events = [], hashes = new Set();
async function measure(url, round) {
  const instance = await pw[browser].launch(options);
  try {
    const page = await instance.newPage({ offline: true });
    const errors = [];
    let workers = 0;
    page.on("worker", () => workers++);
    page.on("pageerror", error => errors.push(error.message));
    page.on("request", req => { if (/^https?:/.test(req.url())) errors.push(req.url()); });
    await page.goto(url);
    async function play(kind, items) {
      await page.evaluate(rows => stats.queue(rows), items);
      await page.click("button");
      await page.waitForFunction(n => stats.heard.length === n, items.length, { timeout: 15000 });
      const { heard, active } = await page.evaluate(() => ({
        heard: stats.heard, active: stats.party.map(p => p.active),
      }));
      assert(items.every(([i]) => active[i]) && heard.every(r => r.audible), kind + " must speak");
      events.push({ round, kind, items, heard, ms: Math.max(...heard.map(h => h.lag)) });
      if (kind === "cold" || kind === "reload") hashes.add(heard[0].hash);
    }
    const first = [[0, "The air lock is open."]];
    await play("cold", first);
    const hints = [[0, "The door is closing."], [1, "Stop the engine!"], [2, "Do we have a map?"], [3, "Come in."]];
    await page.evaluate(rows => stats.prepare(rows), hints);
    await page.waitForTimeout(900);
    for (const row of hints) await play("prepared", [row]);
    for (const sentence of ["Ready to go?", "We've got # minutes to get home.", "That was close!"])
      for (let i = 0; i < 4; i++) await play("new", [[i, sentence.replace("#", String(i + 7))]]);
    for (const group of [hints.slice(0, 2), hints]) {
      await page.evaluate(rows => stats.prepare(rows), group);
      await page.waitForTimeout(900);
      await play("prepared" + group.length, group);
    }
    await play("together2", [[2, "Which way?"], [0, "To your left!"]]);
    await play("together4", [[3, "Look out!"], [1, "Go now."], [0, "Hold on."], [2, "Take cover!"]]);
    await play("long", [[1, "Check the pressure in the air lock. I can see the landing pad just beyond the ridge. We should be there in about twenty seconds."]]);
    await page.reload();
    await play("reload", first);
    assert.equal(workers, 2, "one synthesis worker per page");
    assert.deepEqual(errors, []);
    return instance.version();
  } finally { await instance.close(); }
}

const dir = mkdtempSync(resolve(tmpdir(), "voice-latency-"));
try {
  const file = resolve(dir, "game.html");
  writeFileSync(file, pageHTML);
  let version;
  for (let i = 1; i <= Number(rounds); i++) version = await measure(pathToFileURL(file).href, i);
  assert.equal(hashes.size, 1, "same voice and line must survive reload");
  const latency = {};
  for (const kind of new Set(events.map(e => e.kind))) {
    const ms = events.filter(e => e.kind === kind).map(e => e.ms).sort((a, b) => a - b);
    const n = ms.length;
    const median = (ms[Math.floor((n - 1) / 2)] + ms[Math.floor(n / 2)]) / 2;
    latency[kind] = { n, medianMs: +median.toFixed(2), p95Ms: +ms[Math.ceil(n * 0.95) - 1].toFixed(2), maxMs: +ms.at(-1).toFixed(2) };
  }
  console.log(JSON.stringify({ model, phones, browser, version, delivery, latency, events }, null, 2));
} finally { rmSync(dir, { recursive: true, force: true }); }

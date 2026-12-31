// Time the same helpers as a downloaded game, without rendering or provider calls.
// Timings are observations, never pass/fail thresholds.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const src = resolve(process.env.NANOODLE_JS || resolve(import.meta.dirname, "../../../../nanoodle-js"), "src");
const { gameNetwork } = await import(pathToFileURL(resolve(src, "game-networks.mjs")));
const { gamePage } = await import(pathToFileURL(resolve(src, "game-kit.mjs")));
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const recipes = ["collision", "effects", "steering"].map(k => [k, gameNetwork(k + "net").network]);
const html = gamePage("<!doctype html><canvas></canvas>", { networks: Object.fromEntries(recipes) });
const browser = await chromium.launch({ executablePath: process.env.NANOODLE_CHROME || undefined });
try {
  const page = await browser.newPage();
  await page.context().setOffline(true);
  await page.setContent(html);
  const sizes = [1, 32, 128];
  const rows = [];
  for (const actors of sizes) {
    const sample = await page.evaluate(actors => {
      const kit = window.kitNetwork;
      const dt = 1 / 60;
      const movers = Array.from({ length: actors }, (_, i) => ({
        x: 145, y: i, vx: 0, vy: 0, r: 6,
        options: { event: i, radius: 70, speed: 92, style: "orbit", time: 0, dt },
      }));
      const target = { x: 0, y: 0 };
      const boxes = Array.from({ length: 4 }, (_, i) => ({ x: 400 + 40*i, y: 0, w: 36, h: 60, mass: 0 }));
      const shot = { x: 350, y: 0, vx: 3600, r: 5 };
      let hits = 0, particles = 0, misses = 0;
      const sweep = {dt};
      function tick(i) {
        for (const a of movers) {
          a.options.time = i * dt;
          const v = kit.steering(a, target, a.options);
          a.vx = v.vx; a.vy = v.vy;
          a.x += v.vx * dt; a.y += v.vy * dt;
          for (const b of boxes) if (!kit.collision(a, b, sweep)) misses++;
        }
        if (i % 6 === 0) {
          const hit = kit.collision(shot, boxes[0], { dt, event: i });
          if (hit?.impulse > 0) hits++;
          particles += kit.effects(hit, { event: i }).length;
        }
      }
      // Batches span multiple timer quanta. No frame callbacks, waits or drawing.
      const batch = 24, batches = 100, warmup = 240;
      for (let i = 0; i < warmup; i++) tick(i);
      hits = particles = misses = 0;
      const times = [];
      for (let n = 0; n < batches; n++) {
        const start = performance.now();
        for (let j = 0; j < batch; j++) tick(warmup + n * batch + j);
        times.push((performance.now() - start) / batch);
      }
      times.sort((a,b) => a-b);
      return {
        actors, ticks: batch * batches, misses, hits, particles,
        medianBatchMsPerTick: Number(((times[49] + times[50]) / 2).toFixed(4)),
        p95BatchMsPerTick: Number(times[94].toFixed(4)),
      };
    }, actors);
    assert.equal(sample.misses, sample.ticks * actors * 4);
    assert.equal(sample.hits, sample.ticks / 6);
    assert(sample.particles >= sample.hits);
    rows.push(sample);
  }
  console.log(JSON.stringify({ chromium: browser.version(), warmupTicks: 240, ticksPerBatch: 24, rows }, null, 2));
} finally {
  await browser.close();
}

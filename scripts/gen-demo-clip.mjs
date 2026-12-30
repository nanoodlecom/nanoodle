#!/usr/bin/env node
/**
 * gen-demo-clip.mjs — render the signed-out sample clip (demo-sample.mp4).
 *
 * The last crossing, 2026-12-30. Captured in one Nanoodle JS run of
 * noodle-graph.json. The video step received the full-resolution print.
 * demo-sample.jpg is a smaller copy of that print for web playback.
 *
 * PROVENANCE OF THE COMMITTED FILE
 *   model       bytedance-seedance-v1-pro-fast, 720p, 5s, 16:9
 *   cost        0.12 USD reported for this step
 *   encode      FFMPEG_ARGS below, H.264 High, faststart, silent
 *   result      960x528, 24 fps, 5.17 s, 317081 bytes
 *
 * For a separate take from the web JPEG, set NANOGPT_API_KEY and run
 *   node scripts/gen-demo-clip.mjs          # show settings and price
 *   node scripts/gen-demo-clip.mjs --yes    # spend credit and replace the clip
 *
 * MODEL, RESOLUTION and DURATION override the starter settings. KEEP_RAW=1
 * saves the original download too. Keep the web encode under 2 MB.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const SRC_IMAGE = path.join(ROOT, "demo-sample.jpg");
const OUT_CLIP = path.join(ROOT, "demo-sample.mp4");

const NANOGPT = "https://nano-gpt.com";
const graph = JSON.parse(fs.readFileSync(path.join(ROOT, "noodle-graph.json"), "utf8"));
const film = graph.nodes.find(n => n.type === "ivideo").fields;
const MODEL = process.env.MODEL || film.model;
const RESOLUTION = process.env.RESOLUTION || film.resolution;
const DURATION = process.env.DURATION || film.duration;
const ASPECT = film.aspect;
const PROMPT = film.prompt;
const SIZE_CAP = 2 * 1024 * 1024;          // 2 MB — the honest ceiling for an asset every visitor may fetch
const POLL_MS = 5000;
const POLL_LIMIT = 180;                    // 15 minutes, then give up rather than poll forever

const FFMPEG_ARGS = (input, output) => ([
  "-y", "-threads", "3", "-i", input, "-map_metadata", "-1",
  "-an",
  "-vf", "scale=960:-2:flags=lanczos",
  "-c:v", "libx264", "-profile:v", "high", "-threads", "3", "-preset", "slow", "-crf", "23",
  "-pix_fmt", "yuv420p", "-movflags", "+faststart",
  output,
]);

const die = (msg) => { console.error("✗ " + msg); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const KEY = process.env.NANOGPT_API_KEY;
if (!KEY) die("NANOGPT_API_KEY is not set");
if (!fs.existsSync(SRC_IMAGE)) die(`missing source still: ${SRC_IMAGE}`);

// Catalog price for the exact settings, so the operator sees the bill before agreeing to it.
async function quote() {
  const r = await fetch(`${NANOGPT}/api/v1/video-models`, { headers: { Authorization: "Bearer " + KEY } });
  if (!r.ok) return null;
  const m = ((await r.json()).data || []).find((x) => x.id === MODEL);
  const per = m?.pricing?.per_second_by_resolution?.[RESOLUTION];
  return (per == null) ? null : per * Number(DURATION);
}

const est = await quote();
console.log(`model       ${MODEL}`);
console.log(`source      ${path.relative(ROOT, SRC_IMAGE)}`);
console.log(`settings    ${RESOLUTION}, ${DURATION}s, ${ASPECT}`);
console.log(`estimate    ${est == null ? "unknown (model not in the catalog)" : "$" + est.toFixed(3)}`);
console.log(`output      ${path.relative(ROOT, OUT_CLIP)} (cap ${(SIZE_CAP / 1024 / 1024).toFixed(0)} MB)`);

if (!process.argv.includes("--yes")) {
  console.log("\ndry run — re-run with --yes to spend and write the file.");
  process.exit(0);
}

// ---- 1. submit ------------------------------------------------------------
const b64 = fs.readFileSync(SRC_IMAGE).toString("base64");
const body = {
  model: MODEL,
  prompt: PROMPT,
  imageDataUrl: `data:image/jpeg;base64,${b64}`,
  resolution: RESOLUTION,
  duration: DURATION,
  aspect_ratio: ASPECT,
};
console.log("\n→ submitting…");
const sub = await fetch(`${NANOGPT}/api/generate-video`, {
  method: "POST",
  headers: { Authorization: "Bearer " + KEY, "Content-Type": "application/json" },
  body: JSON.stringify(body),
});
const subText = await sub.text();
if (!sub.ok) die(`submit failed ${sub.status}: ${subText.slice(0, 500)}`);
const subJson = JSON.parse(subText);
const runId = subJson.runId || subJson.id;
if (!runId) die(`no runId in the reply: ${subText.slice(0, 500)}`);
console.log(`  runId ${runId}`);

// ---- 2. poll --------------------------------------------------------------
let out = null, cost = subJson.cost ?? null;
for (let i = 0; i < POLL_LIMIT; i++) {
  await sleep(POLL_MS);
  let s;
  try {
    s = await (await fetch(`${NANOGPT}/api/video/status?requestId=${encodeURIComponent(runId)}`,
      { headers: { Authorization: "Bearer " + KEY } })).json();
  } catch { continue; }
  const st = String(s.data?.status || s.status || "").toUpperCase();
  process.stdout.write(`\r  ${st} ${(i + 1) * POLL_MS / 1000}s   `);
  if (s.cost != null) cost = s.cost;
  if (s.data?.cost != null) cost = s.data.cost;
  if (st === "COMPLETED" || st === "SUCCEEDED") {
    const o = s.data?.output || s.output || {};
    out = o.video?.url || o.url || (Array.isArray(o.video) ? o.video[0]?.url : null);
    break;
  }
  if (st === "FAILED" || st === "ERROR" || st === "CANCELLED") die(`\njob ${st}: ${JSON.stringify(s).slice(0, 500)}`);
}
console.log("");
if (!out) die("no video URL — the job never completed. The charge (if any) already happened; do NOT re-run blindly.");
console.log(`  url ${out}`);
console.log(`  cost ${cost == null ? "not reported by the API — read it off the NanoGPT balance" : "$" + Number(cost).toFixed(4)}`);

// ---- 3. download ----------------------------------------------------------
const raw = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "demo-clip-")), "raw.mp4");
const dl = await fetch(out);
if (!dl.ok) die(`download failed ${dl.status}`);
fs.writeFileSync(raw, Buffer.from(await dl.arrayBuffer()));
console.log(`  raw ${(fs.statSync(raw).size / 1024).toFixed(0)} KB → ${raw}`);

// ---- 4. encode small ------------------------------------------------------
try { execFileSync("ffmpeg", FFMPEG_ARGS(raw, OUT_CLIP), { stdio: ["ignore", "ignore", "pipe"] }); }
catch (e) { die(`ffmpeg failed: ${String(e.stderr || e).slice(0, 500)}`); }

const size = fs.statSync(OUT_CLIP).size;
if (size > SIZE_CAP) {
  fs.unlinkSync(OUT_CLIP);
  die(`encoded file is ${(size / 1024 / 1024).toFixed(2)} MB, over the ${(SIZE_CAP / 1024 / 1024).toFixed(0)} MB cap — `
    + "lower the scale width or raise the CRF in FFMPEG_ARGS and re-encode the raw file. Do not raise the cap.");
}
if (process.env.KEEP_RAW === "1") {
  const keep = OUT_CLIP.replace(/\.mp4$/, ".raw.mp4");
  fs.copyFileSync(raw, keep);
  console.log(`  kept raw at ${path.relative(ROOT, keep)} (do NOT commit it)`);
}
console.log(`\n✓ wrote ${path.relative(ROOT, OUT_CLIP)} — ${(size / 1024).toFixed(0)} KB`);
console.log("  Update the PROVENANCE block at the top of this file with the model, settings and real cost.");

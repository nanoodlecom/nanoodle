#!/usr/bin/env node
/**
 * gen-demo-narration.mjs — render the signed-out sample narration (demo-narration.mp3).
 *
 * The last crossing, 2026-12-30. This is the original audio from the
 * same Nanoodle JS run as demo-sample.jpg and demo-sample.mp4. Sarah
 * reads DEMO_LLM_TEXT verbatim. The image step gets that exact text too.
 *
 * PROVENANCE OF THE COMMITTED FILE
 *   model       elevenlabs/eleven-v4-turbo, voice Sarah
 *   result      MP3, 128 kbps, 14.56 s, 234100 bytes
 *   estimate    198 characters at 0.068 USD per thousand, or 0.013464 USD.
 *               The provider returned no separate charge for this step.
 *
 * node scripts/gen-demo-narration.mjs shows the plan locally. Set
 * NANOGPT_API_KEY and add --yes to spend credit and replace the recording.
 * MODEL and VOICE override the starter settings.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const OUT = path.join(ROOT, "demo-narration.mp3");
const NANOGPT = "https://nano-gpt.com";
const graph = JSON.parse(fs.readFileSync(path.join(ROOT, "noodle-graph.json"), "utf8"));
const speech = graph.nodes.find(n => n.type === "tts").fields;
const MODEL = process.env.MODEL || speech.model;
const VOICE = process.env.VOICE || speech.voice;
const SIZE_CAP = 2 * 1024 * 1024;          // same discipline as gen-demo-clip: visitors fetch this

const die = (msg) => { console.error("✗ " + msg); process.exit(1); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const m = html.match(/const DEMO_LLM_TEXT = "((?:[^"\\]|\\.)*)";/);
if (!m) die("DEMO_LLM_TEXT not found in index.html");
const text = JSON.parse('"' + m[1] + '"');
console.log(`${text.length} chars with ${MODEL} / ${VOICE}`);
if (!process.argv.includes("--yes")) {
  console.log("Dry run. Pass --yes to spend credit and write the file.");
  process.exit(0);
}

const KEY = process.env.NANOGPT_API_KEY;
if (!KEY) die("NANOGPT_API_KEY is not set");
const headers = { Authorization: "Bearer " + KEY, "x-api-key": KEY, "Content-Type": "application/json" };
const resp = await fetch(`${NANOGPT}/api/v1/audio/speech`, {
  method: "POST", headers,
  body: JSON.stringify({ model: MODEL, input: text, voice: VOICE, response_format: "mp3" }),
});
if (!resp.ok) die(`speech request failed: ${resp.status} ${await resp.text()}`);

let bytes;
const ctype = (resp.headers.get("content-type") || "").toLowerCase();
if (ctype.includes("application/json")) {
  const j = await resp.json();
  const data = (j.data && typeof j.data === "object") ? j.data : {};
  let url = j.url || j.audioUrl || data.url || data.audioUrl;
  const runId = j.runId || j.id || data.runId || data.id;
  // Async providers answer with a run id — poll the status endpoint like the engines do.
  for (let i = 0; !url && runId && i < 60; i++) {
    await sleep(3000);
    const st = await (await fetch(`${NANOGPT}/api/tts/status?runId=${encodeURIComponent(runId)}`, { headers })).json().catch(() => ({}));
    const sd = (st.data && typeof st.data === "object") ? st.data : {};
    url = st.url || st.audioUrl || sd.url || sd.audioUrl;
    if (st.status && /fail|error/i.test(String(st.status))) die(`speech run failed: ${JSON.stringify(st).slice(0, 200)}`);
  }
  if (!url) die(`no audio url in response: ${JSON.stringify(j).slice(0, 200)}`);
  const dl = await fetch(url);
  if (!dl.ok) die(`audio download failed: ${dl.status}`);
  bytes = Buffer.from(await dl.arrayBuffer());
} else {
  bytes = Buffer.from(await resp.arrayBuffer());
}
if (!bytes.length) die("empty audio response");
if (bytes.length > SIZE_CAP) die(`narration is ${bytes.length} bytes — over the ${SIZE_CAP} cap; shorten DEMO_LLM_TEXT instead of raising it`);
fs.writeFileSync(OUT, bytes);
console.log(`✓ wrote ${OUT} (${bytes.length} bytes)`);

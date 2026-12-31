#!/usr/bin/env node
// Time a saved Skeleton → full Moveset in the browser, including GLB
// decoding and serialization, separate from drawing the preview.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const site = resolve(import.meta.dirname, "../../..");
const src = resolve(process.env.NANOODLE_JS || resolve(site, "../nanoodle-js"), "src");
const sample = process.argv[2] || resolve(site, "examples/humanoid/bracken-skeleton.glb");
const engine = process.env.NANOODLE_TEST_BROWSER || "chromium";
assert.ok(["chromium", "webkit", "firefox"].includes(engine));
const pw = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)) : "playwright");
const code = execFileSync(
  process.env.ESBUILD || "esbuild",
  ["--bundle", "--platform=browser", "--target=es2022", "--log-level=error"],
  {
    cwd: src,
    maxBuffer: 8 * 1024 * 1024,
    encoding: "utf8",
    input: `
import {modelFile} from './humanoid/file.mjs';
import {generate} from './humanoid/generate.mjs';
import {addMoves} from './humanoid/motions.mjs';
import {moveOptions, MOVE_LIST} from './humanoid/catalog.mjs';
import {base64ToBytes, bytesToBase64} from './data-url.mjs';
globalThis.exercise = function(encoded) {
  const bytes=base64ToBytes(encoded), results=[];
  for(let i=0;i<=16;i++){
    const take=1+i%8;
    const start=performance.now(),file=modelFile(bytes,true);
    if(file.g.animations?.length)throw Error("Supply a fresh Skeleton output without clips.");
    const out=addMoves(file,moveOptions({take}));
    const done=performance.now();
    // Also measure the already loaded generators separately. Consume
    // each prediction and check it before reporting the timings.
    let value=0;
    for(const name of MOVE_LIST)value+=generate(name,take)[20];
    const end=performance.now();
    if(!Number.isFinite(value))throw Error("Invalid motion.");
    results.push({all:done-start,infer:end-done});
    if(i===0)globalThis.first=bytesToBase64(out.bytes);
  }
  return results;
};`,
  },
);
const median = (rows, key) => {
  const ordered = rows.map((r) => r[key]).sort((a, b) => a - b);
  return +(0.5 * (ordered[7] + ordered[8])).toFixed(2);
};
const browser = await pw[engine].launch({ executablePath: process.env["NANOODLE_" + engine.toUpperCase()] || undefined });
try {
  const page = await browser.newPage(),
    requests = [];
  await page.route(/^https?:/, (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.addScriptTag({ content: code });
  const [cold, ...warm] = await page.evaluate((input) => window.exercise(input), readFileSync(sample).toString("base64"));
  const bytes = Buffer.from(await page.evaluate(() => window.first), "base64");
  const end = 20 + bytes.readUInt32LE(12),
    glb = JSON.parse(bytes.subarray(20, end));
  assert.equal(glb.animations.length, 24);
  assert.deepEqual(requests, []);
  console.log(
    JSON.stringify(
      {
        engine,
        version: browser.version(),
        coldMs: +cold.all.toFixed(2),
        warmRuns: warm.length,
        medianMs: median(warm, "all"),
        networkOnlyMedianMs: median(warm, "infer"),
        glbBytes: bytes.length,
        binaryChunkSha256: createHash("sha256")
          .update(bytes.subarray(end + 8))
          .digest("hex"),
      },
      null,
      2,
    ),
  );
} finally {
  await browser.close();
}

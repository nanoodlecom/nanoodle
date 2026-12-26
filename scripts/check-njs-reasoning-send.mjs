#!/usr/bin/env node
/**
 * Exercise the shipped LLM runner and client together, offline, in both SDK
 * copies. Check the effort selected by the runner and the intercepted POST
 * separately. The client drops thinking controls for Gemini 4 Carbon.
 */
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PLAY = readFileSync(join(ROOT, "play.html"), "utf8");
const VENDOR = readFileSync(join(ROOT, "vendor", "njs-engine.js"), "utf8");

let failed = 0;
const fail = (m) => {
  console.error("✗ " + m);
  failed++;
};
const ok = (m) => console.log("✓ " + m);

function njsSrc(label) {
  if (label === "vendor") return VENDOR;
  const block = /<script id="njs-engine"[^>]*>\n([\s\S]*?)\n<\/script>/.exec(PLAY);
  if (!block) throw new Error("play.html is missing the njs-engine script block");
  return block[1];
}

const CASES = [
  ["none", { reasoningEffort: "none" }, "none"],
  ["minimal", { reasoningEffort: "minimal" }, "minimal"],
  ["xhigh", { reasoningEffort: "xhigh" }, "xhigh"],
  ["max", { reasoningEffort: "max" }, "max"],
  ["low", { reasoningEffort: "low" }, "low"],
  ["medium", { reasoningEffort: "medium" }, "medium"],
  ["high", { reasoningEffort: "high" }, "high"],
  ["legacy default omitted", { reasoningEffort: "default" }, undefined],
  ["unset omitted", {}, undefined],
  ["empty omitted", { reasoningEffort: "" }, undefined],
];

for (const label of ["play.html #njs-engine", "vendor/njs-engine.js"]) {
  const src = njsSrc(label === "vendor/njs-engine.js" ? "vendor" : "play");
  const window = {};
  vm.runInNewContext(src, { window, TextEncoder, TextDecoder, AbortController, performance, setTimeout, clearTimeout });
  const { NanoClient, RUNNERS } = window.NanoodleEngine;

  async function checkRun(model, [name, fields, want], row) {
    const test = `${label}: ${model} ${name}`;
    let body, options;
    const client = new NanoClient({
      apiKey: "fixture",
      fetch: async (_url, init) => {
        body = JSON.parse(init.body);
        return Response.json({ choices: [{ message: { content: "fixture" } }] });
      },
    });
    const node = { id: "step", type: "llm", fields: { model, prompt: "Hello", ...fields } };
    await RUNNERS.llm(node, {}, {
      catalog: { chat: row ? [{ id: model, ...row }] : [] },
      chat(messages, id, opts) {
        options = opts;
        return client.chat(messages, id, opts);
      },
    });
    if (!options || options.reasoning_effort !== want)
      fail(`${test}: runner chose ${JSON.stringify(options?.reasoning_effort)} (expected ${JSON.stringify(want)})`);
    const expected = model === "google/gemini-4-carbon" ? undefined : want;
    if (!body || body.model !== model || body.reasoning_effort !== expected || "thinking" in body || "max_tokens" in body)
      fail(`${test}: unexpected request ${JSON.stringify(body)}`);
  }

  const before = failed;
  const supported = { capabilities: { reasoning: true }, reasoning_efforts: ["none", "minimal", "low", "medium", "high", "xhigh", "max"] };
  for (const test of CASES) {
    await checkRun("google/gemini-4-carbon", test);
    await checkRun("google/gemini-4-argon", test);
    await checkRun("fixture/other", test);
    await checkRun("fixture/listed", test, supported);
  }
  await checkRun("fixture/limited", ["fallback", { reasoningEffort: "max" }, "medium"],
    { ...supported, reasoning_efforts: ["none", "medium", "high"] });
  await checkRun("fixture/plain", ["unsupported", { reasoningEffort: "max" }, undefined],
    { capabilities: { reasoning: false } });
  if (failed === before) ok(`${label}: runner and request honor catalog efforts and Carbon restrictions`);
}

if (failed) {
  console.error(`\n${failed} njs-reasoning-send check(s) failed`);
  process.exit(1);
}
console.log("✓ njs reasoning send: none/minimal/xhigh/max forward, default/empty omit, both copies");

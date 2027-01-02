#!/usr/bin/env node
// Exercise text forecasts without an SDK checkout, browser, credentials or network.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chatPrices, decisionPrices } from "./executors/chat-prices.mjs";
import { checkPrices, pagePrices, verifyEstimates } from "./executors/estimates.mjs";
import { markdown } from "./executors/summary.mjs";

const read = name => JSON.parse(readFileSync(new URL("./executors/" + name + ".json", import.meta.url)));
const root = fileURLToPath(new URL("../", import.meta.url));
const reviewed = read("model-index"), { fixtures } = read("baseline");
const chat = chatPrices(), decision = decisionPrices(reviewed.decision);
const cases = chat.cases.concat(decision.cases);
const byId = new Map(cases.map(row => [row.id, row]));
assert.equal(byId.size, cases.length);
for (const [kind, group] of Object.entries({ chat, decision })) {
  assert.deepEqual(group.inventory, fixtures[kind]);
  const ids = new Set(group.cases.map(row => row.graph.nodes[0].fields.model));
  const expected = Object.keys(reviewed[kind]);
  if (kind === "chat") expected.push(...Object.keys(read("chat-legacy")));
  assert.deepEqual(ids, new Set(expected));
}

function check(id, usd, basis = "catalog") {
  const row = byId.get(id);
  assert(row, id);
  assert.equal(row.expected.basis, basis, id);
  if (usd === null) assert.equal(row.expected.usd, null, id);
  else assert(Math.abs(row.expected.usd - usd) < 1e-12, id);
  return row;
}
const seed = "chat/bytedance-seed/seed-2.0-lite#context-";
check(seed + "30000-at", 0.0085);
check(seed + "30000-above", 0.00952028);
check(seed + "127999-at", 0.03695972);
check(seed + "127999-above", 0.07392);
check("chat/universal-summarizer#billable-10000-below", 0.29997, "guess");
check("chat/universal-summarizer#billable-10000-at", 0.30, "guess");
check("chat/universal-summarizer#billable-10000-above", 0.30, "guess");
const capped = check("chat/universal-summarizer#over-cap", 0.30, "guess");
assert.equal(capped.chars, 79200);
check("chat/fastgpt#standard", 0.015);
check("chat/fastgpt#short", 0.015);
// A standard probe has 1,000 input and 500 output tokens. Keep the
// fractional input rate until the final amount, even for a short prompt.
check("chat/daily-co/phonellm-mini-alpha-2#standard", 0.000180005);
check("chat/daily-co/phonellm-mini-alpha-2#short", 0.000016141005);
check("chat/TEE/hy4.1-flash#standard", 0.0018);
check("chat/TEE/hy4.1-flash#short", 0.0001614);
check("chat/openuncensored/inkling-2-mini-uncensored#standard", 0.000675);
check("chat/openuncensored/inkling-2-small-uncensored#standard", 0.0027);
check("chat/openai/gpt-oss-safeguard-20b#standard", 0.00017);
check("chat/google/gemma-4-26b-a4b-it:thinking#standard", 0.000140625);
check("chat/google/gemma-4-26b-a4b-it:thinking#short", 0.000014175);
check("chat/qwen/qwen3.5-omni-plus#standard", null, null);
check("chat/nano-gpt-help#standard", 0);
check("chat/deepseek/deepseek-v4-flash-latest#standard", 0.000855);
check("chat/deepseek/deepseek-v4-flash-latest#discounted", 0.0004275);
const luna = "decision/openai/gpt-6-luna-decisions#";
check(luna + "pick", 0.00036);
check(luna + "context-272000", 0.0272);
check(luna + "context-272001", 0.0544002);

// A shared error still fails on every surface, even when both libraries
// agree on the basis. No fixture should be mutated by the first page.
for (const name of ["js", "py", "editor", "player"]) {
  const count = checkPrices(name, [capped], [{ usd: 0.6, basis: "guess" }], () => {});
  assert.deepEqual(count, { pass: 0, fail: 1 });
}
const before = structuredClone(cases);
for (const name of ["editor", "player"]) {
  const actual = await pagePrices(root, name, cases);
  const count = checkPrices(name, cases, actual, (id, want, got) => assert.deepEqual(got, want, id));
  assert.deepEqual(count, { pass: cases.length, fail: 0 });
  assert.deepEqual(cases, before);
  const broken = structuredClone(capped);
  broken.catalogs.chat[0].id = "different-model";
  const mixed = await pagePrices(root, name, [broken, capped]);
  assert.match(mixed[0].error, /Unexpected price catalog lookup/);
  assert.deepEqual(checkPrices(name, [broken, capped], mixed, () => {}), { pass: 1, fail: 1 });
}

const pricing = reviewed.chat["bytedance-seed/seed-2.0-lite"].pricing;
for (const patch of [
  { currency: "EUR" }, { unit: "per_1k_tokens" }, { prompt: null }, { request: false },
  { max_billable_prompt_tokens: -1 }, { highContextThresholdTokens: 30_000 },
  { outputPer1kTokensAbove200k: undefined }, { firstContextThresholdTokens: "30000" },
  { note: "varies_by_modality" }, { highContextThresholdTokens: Number.MAX_SAFE_INTEGER },
]) assert.throws(() => chatPrices({ sample: { pricing: { ...pricing, ...patch } } }), /chat|billable input cap/);
const capAndTier = chatPrices({ sample: { pricing: { ...pricing, max_billable_prompt_tokens: 100, request: 0.015 } } });
const above = capAndTier.cases.find(row => row.id.endsWith("127999-above"));
assert(Math.abs(above.expected.usd - (0.015 + 0.000056 + 0.00224)) < 1e-12);

// A timeout or a truncated reply in the middle must leave both neighbors
// intact. Catch offset errors with a different amount for every graph.
const temp = mkdtempSync(join(tmpdir(), "price-batches-"));
try {
  const size = 8192, seen = { js: [], py: [] }, problems = [];
  const fixtures = Array.from({ length: 2 * size + 1 }, (_, i) => ({
    id: "test/" + i, graph: { i }, catalogs: {}, expected: { usd: i, basis: "catalog" },
  }));
  const versions = { js: "1.0.0", py: "2.0.0" };
  const report = await verifyEstimates({ root, temp, dirs: { js: root, py: root }, versions,
    fixtures, video: [], chat: [], decision: [] }, (key, want, got) => {
    if (want !== got) problems.push([key, want, got]);
  }, async argv => {
    const name = argv[0] === process.execPath ? "js" : "py";
    const { graphs, catalogs } = JSON.parse(readFileSync(argv.at(-3), "utf8"));
    const start = graphs[0][0].i;
    seen[name].push([start, graphs.length]);
    assert.deepEqual(catalogs[graphs.at(-1)[1]], {});
    if (start === size && name === "py") throw new Error("timed out");
    const results = graphs.map(([{ i }]) => ({ usd: i, basis: "catalog" }));
    if (start === size) results.pop();
    const version = start === 2 * size && name === "js" ? "stale" : versions[name];
    if (start === 2 * size && name === "py") results[0].usd++;
    return { stdout: JSON.stringify({ version, results }) };
  });
  for (const name of ["js", "py"]) assert.deepEqual(seen[name], [[0, size], [size, size], [2 * size, 1]]);
  assert.deepEqual(report.surfaces.js, { pass: size + 1, fail: size });
  assert.deepEqual(report.surfaces.py, { pass: size, fail: size + 1 });
  assert.deepEqual(problems, [
    ["js.batch[8192].count", 8192, 8191],
    ["py.batch[8192].probe", "complete test/8192 through test/16383", "timed out"],
    ["js.batch[16384].version", "1.0.0", "stale"],
    ["py.test/16384", { usd: 16384, basis: "catalog" }, { usd: 16385, basis: "catalog" }],
  ]);
} finally {
  rmSync(temp, { recursive: true, force: true });
}

const rate = { path: "modelCatalogs.chat.test.pricing.prompt", change: "changed", before: 1, after: 0.5 };
const other = { path: "modelCatalogs.chat.test.context_length", change: "changed", before: 20, after: 21 };
const summary = markdown({ ok: true, counts: {}, revisions: {}, changes: [], failures: [],
  estimates: { chat: chat.cases.length, decision: decision.cases.length, shared: 1, sourceVideo: 1, surfaces: {} },
  modelCatalogs: { models: { chat: 1 }, changes: [rate, other], scheduled: [rate.path], duringRun: [rate] } });
assert(summary.includes(chat.cases.length + " chat and " + decision.cases.length + " decision"));
assert.match(summary, /reviewed UTC pricing windows/);
assert.match(summary, /context_length/);
assert.equal(summary.split(rate.path).length, 2); // During-run changes are never hidden.
console.log("Checked " + cases.length + " reviewed chat and decision forecasts on each page.");

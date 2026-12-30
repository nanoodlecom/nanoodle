import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { isDeepStrictEqual as equal } from "node:util";

const [sdk, modelPath, inputs, output, mode = "default"] = process.argv.slice(2);
const lib = async (name) => import(pathToFileURL(resolve(sdk, "src", name)));
const { patchMotionFile } = await lib("page-assets/motion/patch.mjs");
const patchling = await lib("patchling/index.js");
const { checkedFit } = await lib("humanoid/fit.mjs");
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const { createEditor } = await lib("humanoid/compact/engine.mjs");
const predict = createEditor(read(modelPath));
const cases = read(inputs);
const results = [];
const start = performance.now();
for (const [i, { name, notes, plan, expected, pins = {} }] of cases.entries()) {
  let answer, problem, reply;
  const t = performance.now();
  const overrides =
    mode === "pins" ? Object.fromEntries(Object.entries(expected).filter(([k, v]) => v !== plan[k])) : pins;
  try {
    const line = await patchMotionFile({
      step: "Skeleton",
      before: '{"fit":null}',
      prompt: "Measured candidate: " + JSON.stringify(plan) + "\nFitting notes: " + notes,
      instructions: "Fit the measured humanoid.",
      model: "Compact",
      patchling,
      signal: new AbortController().signal,
      images: [],
      chat: async (messages) => {
        const text = messages.at(-1).content;
        const candidate = JSON.parse(text.match(/^Measured candidate: (.+)\n/)[1]);
        reply = predict(candidate, mode === "pins" ? "" : notes, overrides);
        return reply.diff;
      },
    });
    answer = checkedFit(line);
  } catch (error) {
    problem = error.message;
  }
  const ms = performance.now() - t;
  const exact = equal(answer, expected);
  if (!exact && results.filter((r) => !r.exact).length < 12)
    console.log("Miss", name ?? i, notes, problem || JSON.stringify(answer), "expected", JSON.stringify(expected));
  if (!i) console.log("First", name, reply?.diff, reply?.margin, Math.round(ms), "ms");
  results.push({
    name: name ?? i,
    notes: mode === "pins" ? "" : notes,
    plan,
    pins: overrides,
    expected,
    answer,
    problem,
    margin: reply?.margin,
    exact,
    ms,
  });
}
const ms = results.map((row) => row.ms).sort((a, b) => a - b);
writeFileSync(output, JSON.stringify(results, null, 2) + "\n");
console.log(
  "Matched",
  results.filter((c) => c.exact).length,
  "of",
  cases.length,
  "min margin",
  Math.min(...results.map((c) => c.margin ?? 0)),
);
console.log(
  "Seconds",
  (performance.now() - start) / 1000,
  "median ms",
  ms[Math.floor(ms.length / 2)],
  "p95",
  ms[Math.floor(ms.length * 0.95)],
);
if (results.some((row) => !row.exact)) process.exitCode = 1;

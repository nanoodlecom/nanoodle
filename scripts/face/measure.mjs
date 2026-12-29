// Compare the acoustic decoder with and without dialogue guidance using the
// same scores, splits and frame labels. The recordings never go into this file.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const src = pathToFileURL(resolve(process.env.NANOODLE_JS || "../nanoodle-js", "src")).href;
const { ACOUSTIC } = await import(src + "/page-assets/face/acoustic.mjs");
const { acousticPath } = await import(src + "/face/acoustic.mjs");
const { pronounce, alignPath } = await import(src + "/face/align.mjs");
const dir = resolve(process.argv[2] || "face-runs"),
  split = process.argv[3] || "dev";
const n = ACOUSTIC.names.length,
  cache = new Map();
function load(speaker) {
  const path = resolve(dir, split + "-" + speaker);
  const raw = readFileSync(path + ".f32");
  const data = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  let pos = 0;
  return JSON.parse(readFileSync(path + ".json")).map(([, text, count]) => {
    const levels = new Float32Array(count),
      truth = new Uint8Array(count),
      scores = new Float32Array(count * n);
    for (let t = 0; t < count; t++) {
      truth[t] = data[pos++];
      levels[t] = data[pos++];
      scores.set(data.subarray(pos, pos + n), n * t);
      pos += n;
    }
    if (!cache.has(text)) cache.set(text, pronounce(text));
    return { truth, levels, scores, shapes: cache.get(text) };
  });
}
// One event for the start of each contiguous m/b/p run. Match at most
// one onset on each side within six frames of the reference. The sorted
// two-pointer scan gives the maximum number of ordered matches.
function contacts(reference, actual, counts) {
  const starts = (path) => {
    const onset = [];
    for (let i = 0; i < path.length; i++) if (path[i] === 1 && path[i - 1] !== 1) onset.push(i);
    return onset;
  };
  const real = starts(reference),
    predicted = starts(actual);
  counts.real += real.length;
  counts.predicted += predicted.length;
  let i = 0,
    j = 0;
  while (i < real.length && j < predicted.length) {
    const gap = predicted[j] - real[i];
    if (gap < -6) j++;
    else if (gap > 6) i++;
    else {
      counts.matches++;
      i++;
      j++;
    }
  }
}
function measure(rows, predict) {
  const events = { real: 0, predicted: 0, matches: 0 };
  const counts = Array.from({ length: n }, () => new Uint32Array(n));
  let frames = 0,
    speech = 0,
    hits = 0,
    exact = 0,
    compared = 0;
  for (const row of rows) {
    const path = predict(row);
    if (path.length !== row.truth.length) throw new Error("Misaligned evaluation frames");
    contacts(row.truth, path, events);
    for (let j = 0; j < path.length; j++) {
      const y = row.truth[j],
        p = path[j];
      counts[y][p]++;
      frames++;
      speech += Number(y !== 0);
      hits += Number(y === p);
      exact += Number(y === p && y !== 0);
      if (y === 1) compared++;
    }
  }
  const f1 = ACOUSTIC.names.map(
    (_, i) =>
      (2 * counts[i][i]) / Math.max(1, counts.reduce((s, r) => s + r[i], 0) + counts[i].reduce((s, v) => s + v, 0)),
  );
  const score = (val) => +val.toFixed(5);
  return {
    utterances: rows.length,
    frames,
    accuracy: score(hits / frames),
    speechAccuracy: score(exact / speech),
    macroF1: score(f1.reduce((a, b) => a + b) / f1.length),
    mbpF1: score(f1[1]),
    mbpRecall: score(counts[1][1] / compared),
    mbpOnsetF1at60ms: score((2 * events.matches) / Math.max(1, events.real + events.predicted)),
    mbpOnsets: events,
  };
}

const libri = split.endsWith("-clean");
const result = {
  split,
  unit: "10 ms frames before final curve blending",
  reference: libri
    ? "MFA phone intervals on LibriSpeech, mapped to visual categories"
    : "CMU ARCTIC phonetic labels mapped to visual categories",
};
const groups = libri
  ? [["libri"]]
  : [["slt", "bdl", "clb", "rms", "awb"], ...(split === "test" ? [["jmk"]] : []), ["ksp"]];
for (const names of groups) {
  const rows = names.flatMap(load);
  const acoustic = measure(rows, ({ scores, levels }) => acousticPath(scores, levels));
  const entry = (result[names.join("+")] = { acoustic });
  const configs = process.env.VARIANTS ? JSON.parse(process.env.VARIANTS) : [{}];
  console.log(names.join("+"), "audio", JSON.stringify(acoustic));
  for (const p of configs) {
    const dialogue = measure(rows, ({ scores, levels, shapes }) => alignPath(scores, levels, shapes, null, p));
    console.log("guided", JSON.stringify(p), JSON.stringify(dialogue));
    if (configs.length === 1) entry.dialogue = dialogue;
  }
}
if (!process.env.VARIANTS)
  writeFileSync(resolve(dir, "timing-" + split + ".json"), JSON.stringify(result, null, 2) + "\n");

#!/usr/bin/env node
// Prove that the generated menu checks reach the wire on all three paths.
// All expectations and catalog data stay local.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkAudioTerms } from "./executors/audio-prices.mjs";
import { differences } from "./executors/contract.mjs";
import { caseDigest } from "./executors/inventory.mjs";
import { speechRequests, verifySpeechMenus } from "./executors/speech-requests.mjs";

const { audio } = JSON.parse(readFileSync(new URL("./executors/model-index.json", import.meta.url)));
const { cases, inventory, menus, requests } = speechRequests();
const modes = ["saved", "wired", "override"];
const qwen = "qwen-audio-4-tts", flash = "qwen-audio-3.1-tts-flash";
assert.equal(menus.length, 49);
assert.equal(cases.length, 300);
assert.equal(requests, 5544);
assert.equal(Object.keys(inventory).length, cases.length);
const observed = new Map();
function seen(id, mode, port) {
  const key = [id, mode, port].join("#");
  if (!observed.has(key)) observed.set(key, new Set());
  return observed.get(key);
}
for (const c of cases) {
  assert.equal(caseDigest(c), inventory[c.name]);
  const [row] = c.catalog.audio, sp = row.supported_parameters;
  const mode = c.settings ? "override" : c.graph.links.length ? "wired" : "saved";
  const steps = c.graph.nodes.filter(n => n.type === "tts");
  assert.ok(steps.length > 0 && steps.length <= 24);
  assert.equal(steps.length, c.expect.requests.length);
  assert.equal(steps.length, Object.keys(c.expect.outputs).length);
  assert.equal(c.expect.costUsd, steps.length / 100);
  assert.equal(c.expect.costExact, true);
  for (const [i, step] of steps.entries()) {
    const fields = { ...step.fields };
    for (const link of c.graph.links.filter(link => link.to.node === step.id)) {
      const source = c.graph.nodes.find(n => n.id === link.from.node);
      fields[link.to.port] = source.fields.text;
      if (source.fields.text === "") assert.equal(source.fields.optional, true);
    }
    for (const [key, value] of Object.entries(c.settings ?? {})) {
      const [id, port] = key.split(".");
      if (id === step.id) fields[port] = value;
    }
    const body = { model: row.id, input: step.fields.prompt };
    for (const port of ["voice", "response_format", "language", "speed"]) {
      if (!(port in fields)) continue;
      const value = port === "speed" ? Number(fields[port]) : fields[port];
      seen(row.id, mode, port).add(value);
      if (port === "voice" || value !== sp[port].default) body[port] = value;
    }
    assert.deepEqual(c.expect.requests[i], { method: "POST", path: "/api/v1/audio/speech", auth: true, bodyExact: body });
    assert.equal(c.expect.outputs[step.id].same, "{{data:sample}}");
  }
}
let voices = 0, languages = 0, formats = 0;
for (const [id, row] of Object.entries(audio)) {
  if (!row.capabilities?.text_to_speech) continue;
  const sp = row.supported_parameters || {};
  voices += sp.voices?.length ?? 0;
  languages += sp.language?.values?.length ?? 0;
  formats += sp.response_format?.values?.length ?? 0;
  for (const mode of modes) {
    assert.deepEqual(seen(id, mode, "voice"), new Set(sp.voices));
    assert.deepEqual(seen(id, mode, "language"), new Set(sp.language?.values));
    assert.deepEqual(seen(id, mode, "response_format"), new Set(sp.response_format?.values));
    if (sp.speed) assert.deepEqual(seen(id, mode, "speed"), new Set([sp.speed.min, sp.speed.default, sp.speed.max]));
  }
}
assert.deepEqual([voices, languages, formats], [1788, 298, 10]);
const first = id => cases.find(c => c.catalog.audio[0].id === id);
assert.equal(first(qwen).expect.requests[1].bodyExact.response_format, "mp3");
assert.equal(first(flash).expect.requests[0].bodyExact.response_format, undefined);
const changed = structuredClone(first(qwen));
delete changed.expect.requests[1].bodyExact.response_format;
assert.notEqual(caseDigest(changed), inventory[changed.name]);

const failures = [];
const check = (key, a, b) => differences(key, a, b, failures);
const broken = () => ({ settings: () => [{ port: "voice", options: [["missing", "Missing"]] }] });
verifySpeechMenus(menus.filter(m => m.row.id === flash), broken, check);
for (const port of ["voice", "speed", "response_format", "language"]) {
  assert.ok(failures.some(f => f.path.startsWith("speech." + flash + "." + port)), port);
}
const original = audio[flash];
for (const bad of [
  { voices: [] }, { voices: ["duplicate", "duplicate"] }, { voices: ["{{file:bad}}"] },
  { default_voice: "missing" }, { language: { values: [true] } },
  { response_format: { values: ["wav"], default: "mp3" } }, { speed: { min: 2, default: 1, max: 0.5 } },
]) {
  const row = { ...original, supported_parameters: { ...original.supported_parameters, ...bad } };
  assert.throws(() => speechRequests({ [flash]: row }), /Review the supported speech options/);
}
assert.throws(() => speechRequests({}), /Missing reviewed/);
assert.throws(() => speechRequests({ "bad id": original }), /Review the supported/);
assert.throws(() => speechRequests({ "a/b": original, "a-b": original }), /Duplicate speech case/);
for (const [field, change] of [["speed", { min: 0.1 }], ["language", { values: ["new"] }],
  ["response_format", { default: "wav" }], ["voices", ["new"]]]) {
  const altered = structuredClone(original);
  const sp = altered.supported_parameters;
  sp[field] = Array.isArray(change) ? change : { ...sp[field], ...change };
  failures.length = 0;
  checkAudioTerms({ ...audio, [flash]: altered }, check, audio);
  assert.ok(failures.length > 0);
  assert.ok(failures.every(f => f.path.startsWith("audio." + flash + ".supported_parameters." + field)));
}
console.log("Verified " + requests + " local speech requests across all listed voices, languages, formats and speed ranges.");

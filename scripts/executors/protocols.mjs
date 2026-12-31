import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { caseDigest } from "./inventory.mjs";
import { checkUploads } from "./probes.mjs";

// Each filter must match at least one case. The kit uses substring filters.
// These are canned HTTP replies and local media, including negative and polling paths.
export const samples = [
  "smoke/branch", "smoke/gate-closed", "smoke/failure", "smoke/no-key", "smoke/llm-call",
  "smoke/text-only", "smoke/video-job", "smoke/inspect", "interface/inspect-damaged-wires", "interface/choice-wires",
  "interface/api-key#file-missing", "interface/api-key#file-is-a-folder",
  "interface/override-options", "media/framing", "media/composite-positions", "media/overlayvideo#half-pixel-offset",
  "interface/composite-controls#inherited", "interface/composite-controls#one-left", "interface/composite-controls#empty-shared",
  "provider/image-request#model-options", "provider/picture-limits#no-catalog", "provider/picture-shape#inpaint",
  "provider/vision#default-question", "provider/transition-director#particlemorph",
  "interface/atelier", "provider/atelier",
  "jobs/image-to-video#start-image", "jobs/video-edit#hosted-source", "jobs/lipsync#hosted-audio",
  "jobs/model3d#default-model", "provider/cleanvoice#pasted-link", "provider/audio-request#music-all-settings",
  "provider/audio-request#cover-hosted", "provider/audio-request#speech-settings",
  "provider/transcribe-link#public-link", "jobs/transcribe#answers-later", "provider/split-song#six-sounds",
  "provider/video-sound#wired-words", "endpoint/requests#chat-with-system", "endpoint/requests#image",
  "endpoint/requests#video", "endpoint/requests#audio", "endpoint/requests#json",
  "media/game#blind-model", "media/craft#draw2d-effort", "media/animated#build-and-bow", "media/face#fit-only",
  "provider/audio-catalog#format-key", "provider/audio-catalog#remix-format", "jobs/video-edit#listed-dimensions",
  "run/setting-wires#speech", "run/setting-wires#shape-under-another-name", "run/setting-wires#quiet-text",
];

// Filters match substrings. A new case in one of these files could run a
// new embedded model. Require review before executing a new type in basic
// mode, even if it has not yet appeared in the published node table.
const basicTypes = new Set([
  "animated", "artdirector", "aupload", "build3d", "choice", "cleanvoice", "composite", "decide", "draw2d",
  "edit", "endpoint", "facerig", "game", "image", "inpaint", "ivideo", "join", "lipsync", "llm", "model3d",
  "motiondirector", "mupload", "music", "overlayvideo", "remix", "resize", "splitsong", "text", "transcribe",
  "tts", "tvideo", "upload", "vedit", "videosound", "vision", "vupload",
]);

// Keep these two launcher checks in basic mode. Neither path can point
// at a real environment file. Do not allow other command-line overrides.
const fileErrors = new Map([
  ["interface/api-key#file-missing", "{{files}}/gone.env"],
  ["interface/api-key#file-is-a-folder", "{{files}}"],
]);

export function basicCases(entries) {
  const selected = entries.filter(c => samples.some(s => c.id.includes(s)));
  const seen = new Set();
  for (const { id, case: fixture, problems } of selected) {
    if (seen.has(id)) throw new Error("Duplicate basic case ID " + id);
    seen.add(id);
    if (problems?.length) throw new Error("Invalid basic case " + id + "\n" + problems.join("\n"));
    // The kit can replace the inline graph or even the inspect command.
    // Only run the graph whose node types we can see here.
    const path = fileErrors.get(id);
    if (!Array.isArray(fixture?.graph?.nodes) ||
        ["argv", "graphArg", "graphFile", "graphText"].some(key => key in fixture) ||
        (path ? JSON.stringify(fixture.args) !== JSON.stringify(["--env-file", path]) : "args" in fixture)) {
      throw new Error("Review the graph and arguments for " + id + " before running it in basic mode.");
    }
    // The kit merges fixture variables after installing its proxy. Keep only
    // the two known values and forbid executables that shadow the normal PATH.
    if ("programs" in fixture || Object.entries(fixture.env ?? {}).some(([key, value]) =>
        !(key === "NANOODLE_CHROME_NO_SANDBOX" && value === "1" || path && key === "NANOGPT_API_KEY" && value === "env-key"))) {
      throw new Error("Review the mock environment for " + id + " before running it in basic mode.");
    }
    // Loopback bypasses the kit's trap proxy. An endpoint with no URL
    // uses port 8787, and a route can also come from mode, a wire or --set.
    if ("baseUrl" in fixture) throw new Error("Review " + id + " before changing the mock provider address.");
    if (fixture.command === "inspect") continue;
    for (const node of fixture.graph.nodes) {
      if (node.type !== "endpoint") continue;
      if (node.fields?.url !== "{{other}}/x" || !["chat", "image", "video", "audio", "json"].includes(node.fields.mode ?? "chat") ||
          fixture.inputs || fixture.settings || fixture.graph.links?.some(l => ["url", "mode"].includes(l.to?.port))) {
        throw new Error("Review " + id + " before changing the mock endpoint address.");
      }
    }
    checkUploads(fixture.graph.nodes, id);
    const step = fixture.graph.nodes.find(n => !basicTypes.has(n.type));
    if (step) throw new Error("Review " + id + " before running " + step.type + " in basic mode. Keep embedded model runs in the full suite.");
  }
  return selected;
}

// Use the reviewed in-memory JSON and the same private file copies for both
// passes. Never reload case files from a checkout while the check is running.
export function stageCases(entries, kit, temp, reviewed) {
  const root = realpathSync(dirname(kit)) + sep;
  const selected = structuredClone(entries), files = Object.create(null), copies = new Map(), pending = [];
  for (const { id, path, case: fixture } of selected) {
    let changed = reviewed?.cases?.[id] !== caseDigest(fixture);
    fixture.name = id;
    for (const asset of Object.values(fixture.assets || {})) {
      if (!asset.fixture) continue;
      const file = realpathSync(resolve(dirname(path), asset.fixture));
      if (isAbsolute(asset.fixture) || !file.startsWith(root)) throw new Error("Fixture outside conformance in " + id);
      const key = file.slice(root.length).split(sep).join("/");
      if (!copies.has(key)) {
        const bytes = readFileSync(file);
        files[key] = digest(bytes);
        copies.set(key, join(temp, "asset-" + copies.size + "-" + basename(file)));
        writeFileSync(copies.get(key), bytes, { flag: "wx" });
      }
      if (files[key] !== reviewed?.files?.[key]) changed = true;
      asset.fixture = copies.get(key);
    }
    if (changed) pending.push(id);
  }
  return { selected, files, pending };
}

// runAll prefixes every item in a temporary cases.json with the file name.
export const caseId = id => id.replace(/^cases#/, "");
export function restoreCaseIds(result) {
  for (const c of result.cases) c.id = caseId(c.id);
  for (const table of Object.values(result.coverage || {})) {
    for (const [type, id] of Object.entries(table)) if (id) table[type] = caseId(id);
  }
}

const independent = new Set(["media/craft#draw2d-effort", "run/setting-wires#speech", "run/setting-wires#shape-under-another-name"]);
const refusedOutputs = new Map([
  ["smoke/no-key", { LLM: null }],
  ["interface/choice-wires#selection-cli", { Pick: null }],
  ["interface/override-options#locked", { Image: null }],
]);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

// Keep the raw JPEG digest in the cross-CLI and flag-replay comparisons.
// Only the persisted fit-only trace must also work on a different computer.
// Verify every label locally before excluding its JPEG blocks from the hash.
export function surveySignature({ width, height, data }, labels, check) {
  const size = { width: 720, height: 784 };
  check("dimensions", size, { width, height });
  if (width !== size.width || height !== size.height) return { width, height };
  const pixels = Buffer.from(data);
  for (const [i, axis] of ["+Z", "+X", "-Z", "-X"].entries()) {
    const left = i % 2 * 360, top = Math.floor(i / 2) * 392;
    let ink = 0, error = 0;
    for (let y = top; y < top + 28; y++) {
      for (let x = left; x < left + 56; x++) {
        const p = 4 * (y * width + x);
        if (labels[p] > 160) ink++;
        for (let c = p; c < p + 3; c++) error = Math.max(error, Math.abs(pixels[c] - labels[c]));
      }
    }
    // Adjacent image data affects the final JPEG blocks around the type.
    check("label." + axis, true, ink > 0 && error <= 24);
    for (let y = Math.max(0, top - 1); y < top + 33; y++) {
      pixels.fill(0, 4 * (y * width + Math.max(0, left - 1)), 4 * (y * width + left + 57));
    }
  }
  return { mime: "image/jpeg", width, height, rgba: digest(pixels) };
}

export async function verifySurvey(result, traces, labels, decode, check) {
  const id = "media/face#fit-only";
  if (!traces[id]) return;
  const { results } = result.cases.find(c => c.id === id);
  const first = result.commands.find(c => results[c.name]?.status === "pass");
  const image = obj => obj.requests[0]?.body?.messages?.[1]?.content?.[1]?.image_url;
  const raw = image(results[first.name].detail)?.url;
  const jpeg = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(raw || "");
  if (!jpeg?.[1].startsWith("/9j/")) return check("jpeg", "image/jpeg", "missing or invalid JPEG");
  let sheet;
  try {
    sheet = await decode(Buffer.from(jpeg[1], "base64"));
  } catch (error) {
    return check("jpeg", "decodable", error.message);
  }
  const expected = await decode(Buffer.from(labels.split(",")[1], "base64"));
  image(traces[id]).url = surveySignature(sheet, expected.data, check);
}

// PNG encoders produce different bytes for the same pixels. Preserve dimensions,
// MIME type and every decoded channel. Keep short, ordinary text legible in diffs.
export async function payload(value, decodePng) {
  if (Array.isArray(value)) return Promise.all(value.map(v => payload(v, decodePng)));
  if (value && typeof value === "object") {
    return Object.fromEntries(await Promise.all(Object.keys(value).sort().map(async key => [key, await payload(value[key], decodePng)])));
  }
  if (typeof value !== "string") return value;
  const data = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (data) {
    const [, mime, encoded] = data;
    const bytes = Buffer.from(encoded, "base64");
    if (mime === "image/png") {
      const { w, h, rgba } = await decodePng(bytes);
      return { mime, w, h, rgba: digest(rgba) };
    }
    return { mime, sha256: digest(bytes) };
  }
  return value.length > 2048 ? { length: value.length, sha256: digest(value) } : value;
}

// SPEC-report permits Python to return a saved file record, a second spelling
// of nodeId, and nulls for known outputs on a refused run. Verify before folding.
export function resultShape({ report, exit }, command, id, check) {
  report = structuredClone(report);
  if (command === "py") {
    for (const name of ["errors", "gated", "promptTrims", "payments"]) {
      for (const entry of report[name] || []) if ("node_id" in entry) {
        check(name + ".node_id", entry.nodeId, entry.node_id);
        delete entry.node_id;
      }
    }
    if (refusedOutputs.has(id)) {
      check("refused.outputs", refusedOutputs.get(id), report.outputs);
      report.outputs = {};
    } else if (!Array.isArray(report.outputs)) {
      for (const outputs of [report.outputs, ...Object.values(report.extraOutputs || {})]) {
        for (const [key, entry] of Object.entries(outputs)) {
          if (!entry || typeof entry !== "object") continue;
          const where = "outputs." + key;
          check(where + ".keys", ["file", "mime", "url"], Object.keys(entry).sort());
          check(where + ".mime", true, typeof entry.mime === "string" && entry.mime.includes("/"));
          check(where + ".file", "string", typeof entry.file);
          outputs[key] = entry.file;
        }
      }
    }
  }
  // Keep codes, identities, ports, statuses, costs, run IDs and exit codes.
  // Human explanations and elapsed milliseconds can vary.
  if (!Array.isArray(report.nodes)) {
    for (const n of Object.values(report.nodes)) delete n.ms;
    for (const entry of [...report.errors, ...report.warnings, ...report.gated, report.runError]) {
      if (entry) delete entry.message;
    }
  } else for (const warning of report.warnings) delete warning.message;
  return { exit, report };
}

export function checkRuns(result, full, check) {
  check("commands", ["js", "py", "rs"], result.commands.map(c => c.name));
  for (const { id, results } of result.cases) {
    for (const { name } of result.commands) {
      const r = results[name];
      if (r?.status === "pass") continue;
      if (full && r?.status === "skip") {
        if (name === "rs" && /^this command lacks (x402|estimate)$/.test(r.reason)) continue;
        if (id === "media/encoder#another-encoder" && r.reason === "no working H.264 encoder besides libx264") continue;
      }
      check(name + "." + id, "pass", r?.reason || r?.failures || "missing result");
    }
  }
  if (full) for (const [name, covered] of Object.entries(result.coverage || {})) {
    check(name + ".untested", [], Object.keys(covered).filter(type => !covered[type]));
  }
  check("cases.present", true, result.cases.length > 0);
}

// Keep removals of actual scenarios. If a selected scenario could not run,
// checkRuns reports the failures and there is no current trace to compare.
export function comparableTraces(previous, selected, traces) {
  if (!previous) return previous;
  const comparable = { ...previous };
  for (const { id } of selected) if (!Object.hasOwn(traces, id)) delete comparable[id];
  return comparable;
}

// Compare what each real CLI actually sent, in addition to the kit's field assertions.
export async function protocols(result, spec, decodePng, check, selected = samples) {
  for (const sample of selected) check("cases." + sample, true, result.cases.some(c => c.id === sample || c.id.startsWith(sample + "#")));
  const required = Object.keys(spec.nodes).filter(t => ["network", "endpoint"].includes(spec.nodes[t].runs));
  for (const { name } of result.commands) {
    check(name + ".missingMock", [], required.filter(t => !result.coverage[name][t]));
  }
  const traces = {}, missingHeaders = new Set();
  for (const { id, results } of result.cases) {
    for (const { name } of result.commands) {
      if (results[name]?.status !== "pass") continue;
      const detail = results[name].detail;
      const where = name + "." + id;
      const requests = await payload(detail.requests, decodePng);
      if (!requests.every(r => r.headers && typeof r.headers === "object")) missingHeaders.add(name);
      // These cases make independent calls. Preserve duplicate requests and
      // retain exact order for all other traces, including submit and poll.
      if (independent.has(id)) requests.sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : JSON.stringify(a) > JSON.stringify(b) ? 1 : 0);
      const shape = resultShape(detail, name, id, (key, a, b) => check(where + "." + key, a, b));
      const trace = { requests, ...await payload(shape, decodePng) };
      // JS is first. If it failed, still compare Python and Rust.
      if (!Object.hasOwn(traces, id)) traces[id] = trace;
      else check(where, traces[id], trace);
    }
  }
  check("missingHeaderCapture", [], [...missingHeaders]);
  return traces;
}

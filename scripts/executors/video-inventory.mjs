// A catalog can add features outside the models for which we have a price
// oracle. Surface those changes for review separately from verified failures.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { catalogDifferences } from "./contract.mjs";

const ordered = value => value && typeof value === "object" && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(k => [k, value[k]])) : value;
const canonical = value => JSON.stringify(value, (key, item) => ordered(item));
const digest = json => "sha256-" + createHash("sha256").update(json).digest("base64url");
export const catalogDigest = value => digest(canonical(value));

// Preserve short declarations and rates. Fingerprint long values (including
// tables and selectors) by field. A server reordering object keys is harmless,
// but option order, types, aliases, defaults and conditional rules matter.
function compact(value) {
  const json = canonical(value);
  return json.length < 65 ? JSON.parse(json) : digest(json);
}
function fields(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(ordered(value)).map(([name, item]) => [name, compact(item)]));
}

export function videoInventory(models, text) {
  const entries = [];
  // The text record already tracks tags and categories for every model.
  // Some reviewed rows also need those fields to choose an Avatar job.
  for (const { id, architecture, capabilities, pricing, supported_tasks, supported_parameters, tags, category, description, ...other } of models) {
    const { parameters, defaults, ...limits } = supported_parameters || {};
    entries.push([id, {
      architecture, capabilities: fields(capabilities), tasks: supported_tasks,
      parameters: fields(parameters), defaults: fields(defaults), limits: fields(limits), pricing: fields(pricing),
      ...(Object.keys(other).length ? { other: fields(other) } : {}),
      ...(text?.has(id) ? { text: text.get(id) } : {}),
    }]);
  }
  // Absent properties must round-trip the same way as a saved report.
  return JSON.parse(JSON.stringify(ordered(Object.fromEntries(entries))));
}

export function reviewInventory(snapshot, previous, reviewed = JSON.parse(
  readFileSync(new URL("./video-index.json", import.meta.url)))) {
  const changes = catalogDifferences("videoCatalog", reviewed, snapshot);
  const duringRun = previous ? catalogDifferences("videoCatalog", previous.snapshot, snapshot) : [];
  return { models: Object.keys(snapshot).length, changes, duringRun, snapshot,
    ...(previous && { initialSnapshot: previous.snapshot }) };
}

// Keep one model per line to make independent updates easy to review.
export function formatIndex(snapshot) {
  return "{\n" + Object.entries(snapshot).map(([id, record]) =>
    "  " + JSON.stringify(id) + ": " + JSON.stringify(record)).join(",\n") + "\n}\n";
}

if (import.meta.main) {
  const report = JSON.parse(readFileSync(process.argv[2], "utf8"));
  if (!report.ok || !report.checkedAtEnd?.provider || report.videoCatalog?.duringRun.length !== 0) {
    throw new Error("Expected a successful --check-provider report from a stable catalog");
  }
  process.stdout.write(formatIndex(report.videoCatalog.snapshot));
}

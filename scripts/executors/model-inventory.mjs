// Additional public lists are observations, not local pricing formulas.
// A new option is worth reporting even if no example workflow uses it.
import { readFileSync } from "node:fs";
import { ENDPOINTS } from "../lib/model-endpoints.mjs";
import { catalogDifferences, differences } from "./contract.mjs";
import { readModels } from "./provider.mjs";
import { scheduledTransition, staleSchedule } from "./scheduled-prices.mjs";
import { formatIndex } from "./video-inventory.mjs";

export const catalogKinds = Object.keys(ENDPOINTS).filter(kind => kind !== "video");
const reviewed = () => JSON.parse(readFileSync(new URL("./model-index.json", import.meta.url)));

// Keep testing saved workflows when a model disappears. Only the active
// index belongs in checkCatalogs so a returning model appears as an addition.
export function reviewedChat(active = reviewed().chat, legacy = JSON.parse(
  readFileSync(new URL("./chat-legacy.json", import.meta.url)))) {
  for (const group of [active, legacy]) {
    if (!group || typeof group !== "object" || Array.isArray(group)) throw new Error("Invalid chat model index");
  }
  for (const id of Object.keys(legacy)) {
    if (Object.hasOwn(active, id)) throw new Error("Chat model in both active and legacy lists: " + id);
  }
  // Preserve price case order and mock batch boundaries across moves.
  const all = { ...active, ...legacy };
  return Object.fromEntries(Object.keys(all).sort().map(id => [id, all[id]]));
}

// Preserve parameter and option names, defaults, constraints, rates and
// modalities. Only object keys are sorted. Arrays can specify precedence.
function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.keys(value).sort().map(key => [key, ordered(value[key])]));
}

async function inventory(kind, request) {
  const rows = await readModels(kind, request);
  const observedAt = Date.now();
  const entries = [];
  for (const [id, model] of rows) {
    const { id: _, ...entry } = model;
    // Adding one route can shift dozens of detailed parameter records.
    // Keep the provider order on the model and compare declarations by name.
    const routes = entry.sampling_parameters?.providers;
    if (routes != null && !Array.isArray(routes)) {
      throw new Error("Expected a sampling provider list for " + id);
    }
    if (Array.isArray(routes) && routes.length && routes.every(r => typeof r?.provider === "string" && r.provider) &&
        new Set(routes.map(r => r.provider)).size === routes.length) {
      entry.sampling_parameters.providers = Object.fromEntries(routes.map(({ provider, ...fields }) => [provider, fields]));
    }
    entries.push([id, entry]);
  }
  return { catalog: ordered(Object.fromEntries(entries)), observedAt };
}

// Annotate only exact price changes. A model ID or field can contain dots,
// so leave ambiguous paths and all changes during verification for review.
export function scheduledPaths(baseline, current, observedAt, changes) {
  const scheduled = [], paths = Map.groupBy(changes, change => change.path);
  for (const [id, row] of Object.entries(baseline ?? {})) {
    const transition = scheduledTransition(row, current[id], observedAt);
    if (!transition) continue;
    for (const { path } of differences("modelCatalogs.chat." + id, transition.before, transition.after)) {
      const matches = paths.get(path);
      if (matches?.length === 1 && matches[0].model === id) scheduled.push(path);
    }
  }
  return scheduled;
}

// Read each fixed endpoint once. An outage in one family must not turn all
// its rows into removals or prevent us from checking the other families.
export async function checkCatalogs(check, previous, request, baseline = reviewed()) {
  const results = await Promise.allSettled(catalogKinds.map(kind => inventory(kind, request)));
  const models = {}, snapshot = {}, changes = [], duringRun = [], staleSchedules = [];
  let scheduled = [], chatObservedAt;
  for (const [index, kind] of catalogKinds.entries()) {
    const result = results[index];
    if (result.status === "rejected") {
      check("catalogs." + kind, "complete model list", result.reason?.message ?? String(result.reason));
      continue;
    }
    const { catalog: current, observedAt } = result.value;
    snapshot[kind] = current;
    models[kind] = Object.keys(current).length;
    const path = "modelCatalogs." + kind;
    catalogDifferences(path, baseline[kind], current, changes);
    if (previous?.[kind]) catalogDifferences(path, previous[kind], current, duringRun);
    if (kind === "chat") {
      chatObservedAt = observedAt;
      scheduled = scheduledPaths(baseline.chat, current, observedAt, changes);
      for (const [id, row] of Object.entries(current)) if (staleSchedule(row, observedAt)) staleSchedules.push(id);
    }
  }
  return { models, changes, duringRun, scheduled, staleSchedules, chatObservedAt, snapshot };
}

export function formatCatalogs(snapshot) {
  return "{\n" + catalogKinds.map(kind => {
    const rows = formatIndex(snapshot[kind]).trimEnd().replaceAll("\n", "\n  ");
    return "  " + JSON.stringify(kind) + ": " + rows;
  }).join(",\n") + "\n}\n";
}

export function reviewedIndex({ ok, checkedAtEnd, modelCatalogs: result }) {
  if (!ok || !result || result.duringRun.length || !Array.isArray(result.staleSchedules) ||
      result.staleSchedules.length || !catalogKinds.every(kind =>
    result.models[kind] > 0 && result.models[kind] === result.initial?.[kind] &&
    result.models[kind] === checkedAtEnd?.modelCatalogs?.[kind] &&
    result.models[kind] === Object.keys(result.snapshot[kind]).length)) {
    throw new Error("Expected a successful --check-provider report from stable model lists");
  }
  return formatCatalogs(result.snapshot);
}

if (import.meta.main) {
  process.stdout.write(reviewedIndex(JSON.parse(readFileSync(process.argv[2], "utf8"))));
}

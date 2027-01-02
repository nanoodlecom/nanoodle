// Exercise the reviewed chat list with local replies. Only the ID and
// sampling declaration enter a fixture. No provider URLs or live rows.
import { reviewedChat } from "./model-inventory.mjs";

const modes = ["saved", "override", "temperature-wire", "model-wire", "default",
  "tokens-saved", "tokens-override", "tokens-wire", "tokens-zero"];
const batchSize = 16;

// From SPEC-engine.md, "Settings that only some models take" and "Text".
// Fixed models ignore a temperature wire. Switching to one by wire drops
// the saved setting. Otherwise the CLI passes through an explicit value
// even if the model ignores it. Carbon alone omits the field entirely.
const fixed = /(^|\/)(azure-)?o[134](-|$)|(^|\/)gpt-5(?![.\d-]*chat)|(^|\/)gpt-latest$|-search-preview$/;

function temperature(model, sampling, mode) {
  if (model === "google/gemini-4-carbon") return undefined;
  const chosen = mode !== "default";
  if (fixed.test(model)) return chosen && !mode.endsWith("-wire") ? 2 : 0.8;
  const value = chosen ? 2 : 0.8;
  const range = sampling?.constraints?.temperature;
  if (sampling?.scope !== "automatic_routes" || sampling.status !== "declared" || range === undefined) return value;
  const names = sampling.supported_parameters;
  if (!Array.isArray(names) || names.some(name => typeof name !== "string")) {
    throw new Error("Invalid chat parameter list for " + model);
  }
  if (!names.includes("temperature")) return value;
  const { minimum = 0, maximum = 2 } = range ?? {};
  if (!range || typeof range !== "object" || !("minimum" in range || "maximum" in range) || !Number.isFinite(minimum) ||
      !Number.isFinite(maximum) || minimum < 0 || maximum > 2 || minimum > maximum) {
    throw new Error("Invalid reviewed temperature range for " + model);
  }
  return Math.min(maximum, Math.max(minimum, value));
}

function catalogRow([id, row]) {
  if (!id || id !== id.trim() || /[\x00-\x1f{}]/.test(id) || !row || typeof row !== "object" || Array.isArray(row)) {
    throw new Error("Invalid reviewed chat model " + JSON.stringify(id));
  }
  const sampling = structuredClone(row.sampling_parameters);
  if (sampling != null && (typeof sampling !== "object" || Array.isArray(sampling))) {
    throw new Error("Invalid sampling declaration for " + id);
  }
  // model-inventory.mjs indexes named providers to make route changes easy
  // to compare. Restore the API list when handing the catalog to the CLI.
  if (sampling?.providers != null && !Array.isArray(sampling.providers)) {
    if (typeof sampling.providers !== "object") throw new Error("Invalid sampling providers for " + id);
    sampling.providers = Object.entries(sampling.providers).map(([provider, fields]) => ({ provider, ...fields }));
  }
  return { id, sampling_parameters: sampling };
}

function batch(chat, mode, offset) {
  const graph = { v: 1, nodes: [], links: [] }, settings = {}, outputs = {}, requests = [], warnings = [];
  for (const [i, { id: model, sampling_parameters }] of chat.entries()) {
    const id = "ask" + i, prompt = mode + " " + (offset + i), fields = { model, prompt, system: " " };
    if (mode === "saved" || mode === "model-wire") fields.temperature = "2";
    if (mode === "override") settings[id + ".temperature"] = "2";
    // The chat endpoint uses max_tokens even for models that also list
    // max_completion_tokens or max_output_tokens. A zero cap means omission.
    const budget = mode.startsWith("tokens-");
    if (budget) fields.maxTokens = mode === "tokens-zero" ? "0" : "33.75";
    if (mode === "tokens-override") settings[id + ".maxTokens"] = "41";
    if (mode.endsWith("-wire")) {
      const [port, text] = {
        "model-wire": ["model", model],
        "temperature-wire": ["temperature", "2"],
        "tokens-wire": ["maxTokens", "47"],
      }[mode];
      if (port === "model") fields.model = model === "wide" ? "other" : "wide";
      const source = port + i;
      graph.nodes.push({ id: source, type: "text", fields: { text } });
      graph.links.push({ id: "l" + source, from: { node: source, port: "text" }, to: { node: id, port } });
    }
    graph.nodes.push({ id, type: "llm", name: id, fields });
    outputs[id] = "ok";
    const bodyExact = { model, messages: [{ role: "user", content: prompt }] };
    const value = temperature(model, sampling_parameters, budget ? "default" : mode);
    if (value !== undefined) bodyExact.temperature = value;
    if (mode === "tokens-saved") bodyExact.max_tokens = 33;
    if (mode === "tokens-override") bodyExact.max_tokens = 41;
    if (mode === "tokens-wire") bodyExact.max_tokens = 47;
    if (value !== undefined && value < 2 && !fixed.test(model) && (fields.temperature || mode === "override")) {
      warnings.push({ nodeId: id, code: "setting-dropped" });
    }
    requests.push({ method: "POST", path: "/api/v1/chat/completions", auth: true, bodyExact });
  }
  return {
    name: mode + "-" + offset, graph, catalog: { chat }, ...(Object.keys(settings).length && { settings }),
    routes: [{ method: "POST", path: "^/api/v1/chat/completions$", json: { choices: [{ message: { content: "ok" } }], cost: 0.01 } }],
    expect: { outputs, requests, warnings, costUsd: chat.length / 100, costExact: true },
  };
}

export function chatRequests(chat = reviewedChat()) {
  if (!chat || typeof chat !== "object" || Array.isArray(chat)) throw new Error("Expected a reviewed chat model index");
  const rows = Object.entries(chat).map(catalogRow), cases = [];
  if (!rows.length) throw new Error("No reviewed chat models");
  for (const mode of modes) for (let i = 0; i < rows.length; i += batchSize) {
    cases.push(batch(rows.slice(i, i + batchSize), mode, i));
  }
  return { cases, models: rows.length, requests: rows.length * modes.length };
}

// The kit reports the expected request slot even for unordered arrivals.
// Slot N belongs to output askN. A model wire can replace the saved ID.
export function labelChatFailures(fixture, failures) {
  if (!Array.isArray(failures)) return failures;
  return failures.map(failure => {
    if (typeof failure?.at !== "string") return failure;
    const slot = /^(?:requests\[(\d+)\]|outputs\.ask(\d+))(?:\.|$)/.exec(failure.at);
    if (!slot) return failure;
    const model = fixture?.expect?.requests?.[slot[1] ?? slot[2]]?.bodyExact?.model;
    return model ? { ...failure, model } : failure;
  });
}

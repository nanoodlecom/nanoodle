// Ordinary text forecasts, without attachments, caches or calls to a model.
// Use reviewed terms only. A live catalog never supplies code, prompts, URLs,
// or model IDs to the executors. Keep prompts compact until a probe needs one.
import { readFileSync } from "node:fs";
import { caseDigest } from "./inventory.mjs";
import { reviewedChat } from "./model-inventory.mjs";
import { scheduledRates } from "./scheduled-prices.mjs";

const reviewed = () => JSON.parse(readFileSync(new URL("./model-index.json", import.meta.url)));
const tiers = [
  ["firstContextThresholdTokens", "inputPer1kTokensAboveFirstThreshold", "outputPer1kTokensAboveFirstThreshold"],
  ["highContextThresholdTokens", "inputPer1kTokensAbove200k", "outputPer1kTokensAbove200k"],
];

function terms(id, pricing) {
  function rate(value) {
    if (!Number.isFinite(value) || value < 0) throw new Error("Invalid chat rate for " + id);
    return value;
  }
  if (pricing?.currency !== "USD" || pricing.unit !== "per_million_tokens") {
    throw new Error("Unreviewed chat units for " + id);
  }
  const variable = pricing.note === "varies_by_modality";
  const requestOnly = pricing.note === "per_request";
  if ((variable || requestOnly) && ("prompt" in pricing || "completion" in pricing) ||
      variable && "request" in pricing) throw new Error("Conflicting chat terms for " + id);
  const request = requestOnly || "request" in pricing ? rate(pricing.request) : 0;
  const bands = [{ after: 0, input: variable || requestOnly ? 0 : rate(pricing.prompt) / 1e6,
    output: variable || requestOnly ? 0 : rate(pricing.completion) / 1e6 }];
  for (const [threshold, input, output] of tiers) {
    if (![threshold, input, output].some(k => k in pricing)) continue;
    const after = pricing[threshold];
    if (!Number.isSafeInteger(after) || after <= bands.at(-1).after || requestOnly || variable) {
      throw new Error("Invalid chat tier for " + id);
    }
    bands.push({ after, input: rate(pricing[input]) / 1e3, output: rate(pricing[output]) / 1e3 });
  }
  const limit = pricing.max_billable_prompt_tokens;
  if ("max_billable_prompt_tokens" in pricing && (!Number.isSafeInteger(limit) || limit < 0)) {
    throw new Error("Invalid billable input cap for " + id);
  }
  const partial = ["muriel_request", "heabsyFallback", "image_output"].some(k => k in pricing);
  function quote(input, output) {
    if (variable) return { usd: null, basis: null };
    // Context pricing depends on the full input. Only billed input is capped.
    const band = bands.findLast(row => input > row.after);
    const billed = Math.min(input, limit ?? input);
    return { usd: request + billed * band.input + output * band.output, basis: partial ? "guess" : "catalog" };
  }
  return { bands, limit, quote };
}

export function chatPrices(chat = reviewedChat()) {
  const cases = [], ids = new Set();
  let thresholds = 0, capped = 0, scheduled = 0;
  for (const [model, row] of Object.entries(chat)) {
    const rates = scheduledRates(row);
    if (row.pricing_adjustments?.some(a => a.kind === "recurring_utc_window") && !rates) {
      throw new Error("Unreviewed recurring rates for " + model);
    }
    const pricing = rates?.standard ?? row.pricing;
    const { bands, limit, quote } = terms(model, pricing);
    function example(name, input, chars, maxTokens, price = pricing, amount = quote) {
      const id = "chat/" + model + "#" + name;
      if (ids.has(id) || !model || !Number.isSafeInteger(chars) || chars < 0 || chars > 4_000_000) {
        throw new Error("Duplicate or invalid chat probe " + id);
      }
      ids.add(id);
      const fields = { model };
      if (maxTokens !== undefined) fields.maxTokens = maxTokens;
      const graph = { nodes: [{ id: "v", type: "llm", fields }], links: [] };
      const catalogs = { chat: [{ id: model, pricing: price }] };
      cases.push({ id, graph, catalogs, chars, expected: amount(input, maxTokens ?? 500) });
    }
    example("standard", 1000, 3200);
    example("short", 201, 2, 17);
    // Four ASCII characters per token plus 200 framing tokens. Test both
    // sides of the half-token rounding boundary with adjacent prompt lengths.
    function boundary(name, tokens) {
      const chars = (tokens - 200) * 4;
      example(name + "-below", tokens - 1, chars - 4, 500);
      example(name + "-at", tokens, chars + 1, 500);
      example(name + "-above", tokens + 1, chars + 2, 500);
    }
    for (const { after } of bands.slice(1)) {
      thresholds++;
      boundary("context-" + after, after);
    }
    if (limit != null) {
      capped++;
      if (limit > 200) boundary("billable-" + limit, limit);
      example("over-cap", 20000, 79200, 500);
    }
    if (rates) {
      scheduled++;
      example("discounted", 1000, 3200, 500, rates.discounted, terms(model, rates.discounted).quote);
    }
  }
  if (!cases.length) throw new Error("No reviewed chat models");
  const inventory = { models: Object.keys(chat).length, thresholds, capped, scheduled,
    cases: cases.length, digest: caseDigest({ cases }) };
  return { cases, inventory };
}

// Decide uses the same price terms with a different input allowance. Pick
// estimates two calls with the images in opposite order to reduce position bias.
export function decisionPrices(decision = reviewed().decision) {
  const cases = [];
  let thresholds = 0, vision = 0;
  for (const [model, row] of Object.entries(decision)) {
    const { pricing, architecture, decision_input } = row;
    if (!model || !architecture?.output_modalities?.includes("decisions") || !decision_input?.available) {
      throw new Error("Unreviewed decision model " + model);
    }
    const { bands, quote } = terms(model, pricing);
    const catalogs = { decision: [{ id: model, pricing, architecture, decision_input }] };
    function example(mode, input, name = mode) {
      const fields = { model, mode }, nodes = [{ id: "v", type: "decide", fields }], links = [];
      if (mode === "choose") fields.options = "red\nblue";
      if (mode === "score") fields.levels = "low\nhigh";
      if (mode === "pick") {
        for (const id of ["img1", "img2"]) {
          nodes.push({ id, type: "upload", fields: { optional: true } });
          links.push({ id, from: { node: id, port: "image" }, to: { node: "v", port: id } });
        }
      }
      const chars = (input - 370 - 400 * links.length) * 4 - (fields.options || fields.levels || "").length;
      if (!Number.isSafeInteger(chars) || chars < 0 || chars > 4_000_000) {
        throw new Error("Invalid decision probe " + model);
      }
      const expected = quote(input, 0);
      if (mode === "pick" && expected.usd != null) expected.usd *= 2;
      cases.push({ id: "decision/" + model + "#" + name, graph: { nodes, links }, catalogs, chars, expected });
    }
    for (const mode of ["yesno", "choose", "score"]) example(mode, 1000);
    if (decision_input.image_input === true) {
      vision++;
      example("pick", 1800);
    }
    for (const { after } of bands.slice(1)) {
      thresholds++;
      for (const delta of [-1, 0, 1]) example("yesno", after + delta, "context-" + (after + delta));
    }
  }
  if (!cases.length) throw new Error("No reviewed decision models");
  const inventory = { models: Object.keys(decision).length, thresholds, vision,
    cases: cases.length, digest: caseDigest({ cases }) };
  return { cases, inventory };
}

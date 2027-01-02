// These are public list terms, not receipts. Offline runs use the reviewed
// 2027-01-01 subset. Network data never goes to the SDKs or the pages.
import { readFileSync } from "node:fs";
import { ENDPOINTS } from "../lib/model-endpoints.mjs";
import { catalogDigest, videoInventory } from "./video-inventory.mjs";
import { readMetadataResponse } from "./releases.mjs";

const endpoint = kind => "https://api.nano-gpt.com" + ENDPOINTS[kind];
export const catalogUrl = endpoint("video");
export const reviewedVideo = () => JSON.parse(readFileSync(new URL("./video-models.json", import.meta.url)));

// Include new siblings of the reviewed models and other models adopting
// these billing rules, even if the SDKs don't know their names yet.
function sourcePricing({ id, pricing: p }) {
  return id.startsWith("bytedance/seedance-2.6") || p?.type === "seedance25-flash" ||
    p?.with_video_reference?.per_second_by_resolution != null ||
    ["video_edit", "video_extend", "motion_control"].some(job =>
      String(p?.[job]?.billing).replace(/\s/g, "").includes("ceil(source)")) ||
    (p?.video_edit_billing === "input plus output seconds" && p.video_edit_per_second_by_resolution) ||
    (p?.source_video_per_second != null && p.minimum_per_second_by_resolution != null) ||
    (p?.turbo_per_second_by_resolution && p.standard_per_second_by_resolution && /source-video/i.test(p.billing)) ||
    (p?.unit === "USD/input_video_second" && p.per_second_by_resolution) ||
    p?.unit === "USD/driving_video_second" || p?.modes?.["video-edit"]?.unit === "USD/rounded_source_second";
}

// Some input constraints are top-level fields (reference_images and
// supported_qualities). Keep new fields by default. Exclude account policies
// and handle the text the executors use separately below.
const metadata = new Set(["object", "created", "owned_by", "name", "description", "label", "tags", "category",
  "icon_url", "icon_url_dark", "icon_invert_dark", "subscription", "zero_data_retention"]);

// The pages and CLIs parse some free text as part of the contract. A
// description can determine the maximum length of an upload or even which
// picture goes to which port. Compare it without copying public prose.
function textFields(row, keys) {
  const values = {};
  for (const key of keys) {
    if (Object.hasOwn(row, key)) values[key] = key === "description" ? catalogDigest(row[key]) : row[key];
  }
  return values;
}

// Keep notices about text separate from the exact reviewed video prices.
// A label alone can change how the model interprets a text wire.
function videoText(row) {
  const text = textFields(row, ["tags", "category", "description"]);
  const params = row.supported_parameters?.parameters ?? {};
  const definitions = [];
  for (const key of Object.keys(params).sort()) {
    const field = params[key];
    if (!field || typeof field !== "object") continue;
    const notes = textFields(field, ["label", "description"]);
    // Keep each label attached to its position even if some are missing.
    if (Array.isArray(field.options)) {
      field.options.forEach((option, i) => {
        if (option && Object.hasOwn(option, "label")) (notes.optionLabels ??= {})[i] = option.label;
      });
    }
    if (Object.keys(notes).length) definitions.push([key, notes]);
  }
  if (definitions.length) text.parameters = Object.fromEntries(definitions);
  return text;
}

function terms(row, kind) {
  const model = Object.fromEntries(Object.entries(row).filter(([key]) => !metadata.has(key)));
  if (kind === "image") Object.assign(model, textFields(row, ["tags", "description"]));
  if (kind === "audio") Object.assign(model, textFields(row, ["name", "category", "description"]));
  if (kind === "model3d") Object.assign(model, textFields(row, ["description"]));
  if (kind !== "video") {
    delete model.privacy;
    delete model.audio_privacy;
    delete model.example;
    if (!Object.hasOwn(row, "supported_parameters")) return model;
  }
  // Inspect definitions and option records only. A real parameter, default
  // or condition named "label" or "description" must survive unchanged.
  const params = structuredClone(row.supported_parameters ?? null);
  model.supported_parameters = params;
  const direct = kind === "image" || kind === "audio";
  for (const [key, field] of Object.entries((direct ? params : params?.parameters) ?? {})) {
    if (!field || typeof field !== "object") continue;
    if (direct && (key === "defaults" || (typeof field.type !== "string" && !Array.isArray(field.options)))) continue;
    if (kind === "model3d") {
      if (Object.hasOwn(field, "description")) field.description = catalogDigest(field.description);
    } else {
      delete field.label;
      delete field.description;
    }
    if (!Array.isArray(field.options)) continue;
    for (const option of field.options) {
      if (!option || typeof option !== "object") continue;
      delete option.label;
      delete option.description;
    }
  }
  return model;
}

// A final page can have no next link and a count that matches its own rows.
// Check both directions, only in the list envelope, never in a model's options.
function partialPage(part, length) {
  if (!part || typeof part !== "object") return false;
  if (part.links?.next || part.links?.prev || part.links?.previous) return true;
  for (const [field, value] of Object.entries(part)) {
    if (value == null) continue;
    const key = field.replaceAll("_", "").toLowerCase();
    if (["count", "total", "totalcount"].includes(key) && value !== length) return true;
    if (["page", "currentpage", "lastpage", "totalpages", "pagecount"].includes(key) && value > 1) return true;
    if (key === "offset" && value > 0) return true;
    if (value && (key === "hasmore" || /^has(next|prev|previous)(page)?$/.test(key) ||
        /^(next|prev|previous)(cursor|page|pagetoken|pageurl)?$/.test(key))) return true;
  }
  return false;
}

// Accept a complete, zero-based range. Row counts and byte counts use
// different units. An unknown total cannot establish completeness.
function partialRange(range, length) {
  if (range == null) return false;
  const match = /^(?:(items|bytes)\s+)?0-(\d+)\/(\d+)$/i.exec(range);
  if (!match) return true;
  const total = Number(match[3]);
  return !Number.isSafeInteger(total) || Number(match[2]) + 1 !== total ||
    (match[1]?.toLowerCase() !== "bytes" && total !== length);
}

function incomplete(page, headers, length) {
  const links = headers.get("link") ?? "";
  for (const [, quoted, token] of links.matchAll(/;\s*rel\s*=\s*(?:"([^"]*)"|([^,;\s]+))/gi)) {
    if (/(^|\s)(next|prev|previous)(\s|$)/i.test(quoted ?? token)) return true;
  }
  const count = headers.get("x-total-count");
  if (headers.get("x-next-page") || headers.get("x-prev-page") || headers.get("x-previous-page") ||
      ["x-page", "x-current-page", "x-total-pages"].some(key => Number(headers.get(key)) > 1) ||
      Number(headers.get("x-offset")) > 0 || (count != null && Number(count) !== length) ||
      partialRange(headers.get("content-range"), length)) return true;

  return [page, page.meta].some(part => part &&
    [part, part.pagination, part.pageInfo, part.page_info].some(info => partialPage(info, length)));
}

// Never evaluate a formula or pass remote text into the page or a command.
export async function readModels(kind, request, onVideo) {
  if (!Object.hasOwn(ENDPOINTS, kind)) throw new Error("Unknown model list");
  // Detailed chat rows include parameter constraints for individual routes.
  const limit = kind === "chat" ? 8 * 1024 * 1024 : undefined;
  const { json: page, headers } = await readMetadataResponse(endpoint(kind), request, limit);
  const { data, meta } = page ?? {};
  // Chat and decision lists identify themselves as lists but omit meta.count.
  const counted = kind !== "chat" && kind !== "decision";
  if (!Array.isArray(data) || !data.length || (counted ? meta?.count !== data.length : page.object !== "list") ||
      incomplete(page, headers, data.length)) {
    throw new Error("Missing or incomplete public " + kind + " model list.");
  }
  const rows = new Map();
  for (const row of data) {
    const { id } = row ?? {};
    if (typeof id !== "string" || !id || id.trim() !== id || /[\p{C}]/u.test(id)) throw new Error("Invalid " + kind + " model ID");
    if (rows.has(id)) throw new Error("Duplicate " + kind + " model " + id);
    rows.set(id, terms(row, kind));
    if (kind === "video" && onVideo) onVideo(id, videoText(row));
  }
  return rows;
}

export async function readVideoTerms(expected, request, observe) {
  const text = new Map();
  const rows = await readModels("video", request, (id, notes) => {
    if (Object.keys(notes).length) text.set(id, notes);
  });
  const selected = new Map();
  for (const [id, model] of rows) {
    if (Object.hasOwn(expected, id) || sourcePricing(model)) selected.set(id, model);
  }
  if (observe) observe(videoInventory(rows.values(), text));
  return Object.fromEntries(selected);
}

// An unavailable catalog fails the check. Still run the local estimates
// and CLI comparisons so an outage can't hide a separate regression.
export async function checkProvider(expected, check, request, observe) {
  let current;
  try {
    current = await readVideoTerms(expected, request, observe);
  } catch (error) {
    check("catalog", "public video model list", error.message);
    return null;
  }
  check("video", expected, current);
  return current;
}

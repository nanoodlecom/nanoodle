// These are public list terms, not receipts. Offline runs use the reviewed
// 2026-12-31 subset. Network data never goes to the SDKs or the pages.
import { readFileSync } from "node:fs";
import { ENDPOINTS } from "../lib/model-endpoints.mjs";
import { videoInventory } from "./video-inventory.mjs";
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
// supported_qualities). Keep new fields by default. Exclude display metadata
// and account policies, which are independent of the execution contract.
const metadata = new Set(["object", "created", "owned_by", "name", "description", "label", "tags", "category",
  "icon_url", "icon_url_dark", "icon_invert_dark", "subscription", "zero_data_retention"]);

function terms(row, kind) {
  const model = Object.fromEntries(Object.entries(row).filter(([key]) => !metadata.has(key)));
  if (kind !== "video") {
    delete model.privacy;
    delete model.audio_privacy;
    delete model.example;
    if (!Object.hasOwn(row, "supported_parameters")) return model;
  }
  // Remove display text only from definitions and option records. A real
  // parameter, default or condition named "label" or "description" matters.
  const params = structuredClone(row.supported_parameters ?? null);
  model.supported_parameters = params;
  const direct = kind === "image" || kind === "audio";
  for (const [key, field] of Object.entries((direct ? params : params?.parameters) ?? {})) {
    if (!field || typeof field !== "object") continue;
    if (direct && (key === "defaults" || (typeof field.type !== "string" && !Array.isArray(field.options)))) continue;
    delete field.label;
    delete field.description;
    if (!Array.isArray(field.options)) continue;
    for (const option of field.options) {
      if (!option || typeof option !== "object") continue;
      delete option.label;
      delete option.description;
    }
  }
  return model;
}

// A response may include every model we already know and still omit new
// rows. Check the envelope and headers without following pagination links.
function incomplete(page, headers, length) {
  const links = headers.get("link") ?? "";
  for (const [, quoted, token] of links.matchAll(/;\s*rel\s*=\s*(?:"([^"]*)"|([^,;\s]+))/gi)) {
    if (/(^|\s)(next|prev|previous)(\s|$)/i.test(quoted ?? token)) return true;
  }
  const count = headers.get("x-total-count");
  if (headers.get("x-next-page") || headers.get("x-prev-page") || Number(headers.get("x-total-pages")) > 1 ||
      (count != null && Number(count) !== length)) return true;

  const more = ["has_more", "hasMore", "has_next", "hasNext", "hasNextPage", "has_next_page",
    "next", "next_cursor", "nextCursor", "next_page_token", "nextPageToken", "next_page", "nextPage"];
  const totals = ["total", "count", "totalCount", "total_count"];
  return [page, page.meta, page.pagination, page.meta?.pagination, page.pageInfo, page.meta?.pageInfo].some(part =>
    part && (more.some(key => part[key]) || part.links?.next || part.links?.prev ||
      part.total_pages > 1 || part.totalPages > 1 || part.offset > 0 ||
      totals.some(key => part[key] != null && part[key] !== length)));
}

// Never evaluate a formula or pass remote text into the page or a command.
export async function readModels(kind, request) {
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
  }
  return rows;
}

export async function readVideoTerms(expected, request, observe) {
  const rows = await readModels("video", request), selected = new Map();
  for (const [id, model] of rows) {
    if (Object.hasOwn(expected, id) || sourcePricing(model)) selected.set(id, model);
  }
  if (observe) observe(videoInventory(rows.values()));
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

// These are public list terms, not receipts. Offline runs use the reviewed
// 2026-12-31 subset. Network data never goes to the SDKs or the pages.
import { readFileSync } from "node:fs";
import { ENDPOINTS } from "../lib/model-endpoints.mjs";
import { videoInventory } from "./video-inventory.mjs";
import { readChatMetadata, readMetadata } from "./releases.mjs";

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

// Never evaluate a formula or pass remote text into the page or a command.
export async function readModels(kind, request) {
  if (!Object.hasOwn(ENDPOINTS, kind)) throw new Error("Unknown model list");
  const read = kind === "chat" ? readChatMetadata : readMetadata;
  const page = await read(endpoint(kind), request);
  const { data, meta } = page ?? {};
  // The endpoint promises a complete list. A page can contain every
  // reviewed model and still omit new options or models. Never follow a
  // continuation link supplied in the response.
  const partial = part => part && (part.has_more || part.hasMore || part.next || part.next_cursor || part.nextCursor ||
    part.next_page_token || part.nextPageToken || part.next_page || part.links?.next || part.links?.prev ||
    part.total_pages > 1 || part.totalPages > 1 || part.offset > 0 ||
    [part.total, part.count].some(n => n != null && n !== data.length));
  // Chat and decision lists identify themselves as lists but omit meta.count.
  const counted = kind !== "chat" && kind !== "decision";
  if (!Array.isArray(data) || !data.length || (counted ? meta?.count !== data.length : page.object !== "list") ||
      partial(page) || partial(meta) || partial(page.pagination) || partial(meta?.pagination)) {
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

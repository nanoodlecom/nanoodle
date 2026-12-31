// These are public list terms, not receipts. Offline runs use the reviewed
// 2026-12-31 subset. Network data never goes to the SDKs or the pages.
import { readFileSync } from "node:fs";
import { videoInventory } from "./video-inventory.mjs";
import { readMetadata } from "./releases.mjs";

export const catalogUrl = "https://api.nano-gpt.com/api/v1/video-models";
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

function terms(row) {
  const model = Object.fromEntries(Object.entries(row).filter(([key]) => !metadata.has(key)));
  // Remove display text only from definitions and option records. A real
  // parameter, default or condition named "label" or "description" matters.
  const params = structuredClone(row.supported_parameters ?? null);
  model.supported_parameters = params;
  for (const field of Object.values(params?.parameters ?? {})) {
    if (!field || typeof field !== "object") continue;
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
export async function readVideoTerms(expected, request, observe) {
  const page = await readMetadata(catalogUrl, request);
  const { data, meta } = page;
  // The endpoint promises a complete list. A page can contain every
  // reviewed model and still omit new options or models. Never follow a
  // continuation link supplied in the response.
  const partial = part => part && (part.has_more || part.next || part.next_cursor || part.links?.next ||
    (part.total != null && part.total !== data.length));
  if (!Array.isArray(data) || !data.length || meta?.count !== data.length ||
      partial(page) || partial(meta) || partial(page.pagination) || partial(meta.pagination)) {
    throw new Error("Missing or incomplete public video model list.");
  }
  const selected = new Map(), rows = new Map();
  for (const row of data) {
    const { id } = row ?? {};
    if (typeof id !== "string" || !id.trim() || /[\p{C}]/u.test(id)) throw new Error("Invalid video model ID");
    if (rows.has(id)) throw new Error("Duplicate video model " + id);
    const model = terms(row);
    rows.set(id, model);
    if (Object.hasOwn(expected, id) || sourcePricing(row)) selected.set(id, model);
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

// These are public list terms, not receipts. Offline runs use the reviewed
// 2026-12-31 subset. Network data never goes to the SDKs or the pages.
import { readFileSync } from "node:fs";
import { readMetadata } from "./releases.mjs";

export const catalogUrl = "https://api.nano-gpt.com/api/v1/video-models";
export const reviewedVideo = () => JSON.parse(readFileSync(new URL("./video-models.json", import.meta.url)));

// Include new siblings of the reviewed models and other models adopting
// these billing rules, even if the SDKs don't know their names yet.
function sourcePricing({ id, pricing: p }) {
  return id.startsWith("bytedance/seedance-2.6") || p?.type === "seedance25-flash" ||
    ["video_edit", "video_extend", "motion_control"].some(job =>
      String(p?.[job]?.billing).replace(/\s/g, "").includes("ceil(source)")) ||
    (p?.source_video_per_second != null && p.minimum_per_second_by_resolution != null) ||
    (p?.turbo_per_second_by_resolution && p.standard_per_second_by_resolution && /source-video/i.test(p.billing)) ||
    (p?.unit === "USD/input_video_second" && p.per_second_by_resolution) ||
    p?.unit === "USD/driving_video_second" || p?.modes?.["video-edit"]?.unit === "USD/rounded_source_second";
}

// Ignore announcements, translated labels, icons and timestamps. Preserve
// machine-readable options, rates, conditional parameters and modalities.
// Never evaluate a formula or pass remote text into the page or a command.
export async function readVideoTerms(expected, request) {
  const { data, meta } = await readMetadata(catalogUrl, request);
  if (!Array.isArray(data) || !data.length || (meta?.count != null && meta.count !== data.length)) {
    throw new Error("Missing or incomplete public video model list.");
  }
  const selected = new Map();
  for (const row of data) {
    const { id, pricing, supported_parameters, supported_tasks, architecture, capabilities } = row ?? {};
    if (typeof id !== "string" || !id.trim() || /[\p{C}]/u.test(id)) throw new Error("Invalid video model ID");
    if (!Object.hasOwn(expected, id) && !sourcePricing(row)) continue;
    if (selected.has(id)) throw new Error("Duplicate source-priced video model " + id);
    const parameters = JSON.parse(JSON.stringify(supported_parameters ?? null,
      (key, value) => key === "label" || key === "description" ? undefined : value));
    selected.set(id, { id, pricing, supported_parameters: parameters, supported_tasks, architecture, capabilities });
  }
  return Object.fromEntries(selected);
}

// An unavailable catalog fails the check. Still run the local estimates
// and CLI comparisons so an outage can't hide a separate regression.
export async function checkProvider(expected, check, request) {
  let current;
  try {
    current = await readVideoTerms(expected, request);
  } catch (error) {
    check("catalog", "public video model list", error.message);
    return null;
  }
  check("video", expected, current);
  return current;
}

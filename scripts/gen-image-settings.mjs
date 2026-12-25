#!/usr/bin/env node
/**
 * Settings of picture models that NanoGPT's model list for the API leaves out, but its public list names.
 *
 *   curl -o public.json https://nano-gpt.com/api/models
 *   curl -o catalog.json 'https://nano-gpt.com/api/v1/image-models?detailed=true'
 *   node scripts/gen-image-settings.mjs public.json catalog.json 2026-12-25
 *   node scripts/sync-video-reference.mjs
 *
 * writes the table in scripts/lib/image-settings.js, where its short form is described. The pages never read the public list
 * themselves: it is large, and its address is not part of the documented API. A model that both lists describe has the same
 * names, choices and defaults in both, so the names are the ones the API takes. Only settings named in KEEP are taken over.
 * What the API's own list declares for a model is left out of the table.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Taken over as they are. "+" = only where a picture goes in (Edit, Inpaint).
const KEEP = {
  // the file
  output_format: "", background: "", transparency: "", preserve_alpha: "", watermark: "",
  // the shape
  crop_aspect_ratio_mode: "", output_aspect_ratio: "", output_aspect_ratio_custom: "", crop_anchor: "",
  // bigger
  upscale_mode: "", upscale_factor: "", upscaling_resize: "", max_long_side: "", target_megapixels: "", creativity: "",
  // cutouts, masks, depth, layers, materials
  apply_mask: "", mask_only: "", refine_foreground: "", dilate_pixels: "", colormap: "", max_images: "", enable_seamless_tiling: "",
  // the job
  vector_operation: "+", mode: "+", fibo_operation: "+", fibo2_mode: "+", version: "", edit_precision: "+",
  // the look
  quality: "", style: "", style_type: "", style_id: "", style_match: "", raw: "", hd: "", stylize: "", chaos: "", weird: "", use_demottle: "",
  // how the model works
  negative_prompt: "", enable_prompt_expansion: "", expansion_model: "", prompt_extend: "", promptExtend: "", prompt_optimizer: "", magic_prompt_option: "",
  num_inference_steps: "", steps: "", guidance_scale: "", CFGScale: "", cfg_scale: "", strength: "+", image_guidance_scale: "+", reference_strength: "+",
  reasoning_level: "", reasoning: "", thinking: "", use_thinking: "", use_thought: "", kontext_max_mode: "", enable_web_search: "",
};
// Left out on purpose, and why. The script names a setting that is in neither list, so that someone looks at it. "x_" = every name that starts so.
const LEFT_OUT = {
  "The card has it already": "seed aspect_ratio image_size grok_resolution target_resolution lora_ frame_count frame_duration_ms",
  "Width and height typed in, which the size control offers on no model": "customResolution custom_size",
  "It would turn a safety filter off": "enable_safety_checker",
  "A shared workflow would carry the secret": "hf_api_token",
  "The address of a picture, which needs a port": "mask_url style_reference_url style_reference_strength sref reference_image_urls",
  "A block of JSON": "bounding_boxes structured_prompt vgl context_window_box",
  "It needs a drawn mask, which these models can't get here": "context_window fibo2_masked_edit",
  "The page can't show what comes back": "metric_depth return_multiple_masks max_masks include_scores include_boxes iris_mode depth_ ensemble_size",
  "For experts only": "timestep_shift promptExtendMode sampler_name scheduler detailer_ denoising_strength target_image_description",
};

const list = (values, def, more) => ({ options: values.map((value) => ({ value })), default: def, ...more });
// Changes for one model. null = leave it out. cost: what it does to the listed price, in the words of the public list. "" = more than
// the default costs more, and no list says how much.
const CHANGES = {
  // "GPT Image output controls" in NanoGPT's docs
  "gpt-image-1": { background: list(["auto", "opaque", "transparent"], "auto") },
  // Expand and its public twin, FIBO Generate 1.5, take the new shape under this name. Without it the model decides, as before.
  "bria/fibo-edit-1.5/expand": { aspect_ratio: list(["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9"]) },
  "bria/fibo-generate-1.5/text-to-image": { fibo_operation: list(["auto", "expand"], "auto"), style_id: list(["", "photoreal"]) },   // erasing needs a mask
  "bria/fibo-2": { fibo2_mode: list(["auto", "inspire"], "auto"), style: { scope: "-" } },   // the inputs tell the other two apart
  "krea/v3/lora": { reasoning_level: list(["medium", "high"], "medium", { cost: "high+0.04" }) },   // ultra needs a picture
  // Very low is "limited to 2K area", and the background is for "generation and regular edits only".
  "ideogram/v4.6": { quality: list(["low", "medium", "high"], "medium", { cost: "" }), background: { showWhen: { edit_precision: "regular" } }, edit_precision: { cost: "", showWhen: { size: "auto" } } },
  "ideogram/v4.5": { quality: { cost: "" } },
  "ideogram/v4.5/edit": { quality: { cost: "" }, edit_precision: { showWhen: { size: "auto" } } },
  "ideogram/vector": { vector_operation: { cost: "convert*0.625" }, quality: { cost: "low*0.8125,high*1.25~" } },   // $0.17; $0.221, $0.34, and $0.544 with pictures
  "midjourney/text-to-image": { quality: { cost: "" }, hd: { cost: "true*1.5" } },
  "clarity-ai-crystal-upscaler": { target_megapixels: { cost: "" } },
  "clarity-ai-pro-upscaler": { target_megapixels: { cost: "" } },
  "clarity-ai-flux-upscaler": { target_megapixels: { cost: "" } },
  "clarity-ai-creative-upscaler": { target_megapixels: { cost: "" } },
  "bytedance/seedream-v5.5/layer-decomposition": { max_images: { cost: "" } },
  "riverflow-2.0-pro": { version: { cost: "" } },   // the API's list has its prices; what a run costs still varies
  "luma/agent/uni-1/v1": { enable_web_search: { cost: "", scope: "-" } },   // "for text-to-image requests"
  "luma/agent/uni-1/v1/max": { enable_web_search: { cost: "", scope: "-" } },
  "flux-kontext": { kontext_max_mode: { cost: "true*2" } },
  "bagel": { use_thought: { cost: "true*1.2" } },
  "sensenova-u1-infographic": { use_thinking: { cost: "true*1.2" } },
  "qwen-image-2.1-pro": { thinking: { showWhen: { promptExtend: "true" } } },
  "Upscaler": { upscaling_resize: list([2, 4], 2) },   // a slider with two stops
  "custom-civitai": { strength: null },   // the card picks the model, and few of them read it
};
// The API's list drops the name of the host, and has its own names for a few.
const RENAMED = { "wavespeed-ai/p-h3-image/text-to-image": "p-h3-image" };
const apiId = (id, has) => [RENAMED[id], id, id.replace(/^(wavespeed-ai|fal-ai)\//, ""), id.replace(/^google\/gemini-/, "")].find((x) => x && has(x));

function short(key, d, scope) {
  const values = (d.options || []).map((o) => String(o.value ?? o)), def = d.default;
  let says;
  if (d.type === "boolean" || d.type === "switch" || values.length === 2 && values.every((v) => /^(true|false)$/.test(v))) says = String(def) === "true" ? "on" : "off";
  else if (values.length) {
    const kept = values.filter(Boolean);
    if (kept.length < 2 && def != null && def !== "") return "";
    says = def == null || def === "" ? ["", ...kept].join("|") : (typeof def === "number" ? "#" : "") + kept.map((v) => (v === String(def) ? "*" : "") + v).join("|").replace(/^\*/, "");
  } else if (d.min != null && d.max != null) says = `${d.min}..${d.max}` + (d.step != null && d.step !== 1 ? "/" + d.step : "") + (def != null ? "@" + def : "");
  else if (!d.type || /^text|^string$/.test(d.type)) says = "text";   // some texts state no type
  const when = Object.entries(d.showWhen || {}).map(([on, is]) => `?${on}=${[].concat(is).join("|")}`).join("");
  const text = `${scope}${key}=${says}${when}${d.cost != null ? "$" + d.cost : ""}`;
  if (/[";`\\]|\$\{/.test(text) || values.some((v) => /[?*$|]/.test(v)) || !says) throw new Error("can't write " + text);
  return text;
}

const left = Object.values(LEFT_OUT).join(" ").split(" "), leftOut = (key) => left.some((x) => (x.endsWith("_") ? key.startsWith(x) : key === x));

export function buildTable(publicList, catalog, unknown = new Set()) {
  const api = new Map(catalog.data.map((m) => [m.id, m])), rows = new Map();
  const add = (id, params) => {
    const m = api.get(id), sp = m.supported_parameters || {}, change = CHANGES[id] || {}, out = [], pictures = m.capabilities?.image_to_image || sp.max_input_images >= 1;
    params = { ...params }; for (const [k, d] of Object.entries(change)) if (!params[k]) params[k] = d;
    for (const key of Object.keys(params)) {
      if (change[key] === null || sp[key] && typeof sp[key] === "object") continue;   // declared: a list, a range or a switch
      if (!(key in KEEP) && !change[key]) { if (!leftOut(key)) unknown.add(key); continue; }
      const d = { ...params[key], ...change[key] }, scope = d.scope ?? KEEP[key] ?? "";
      if (scope.includes("+") && !pictures) continue;
      if (key === "background" && params.output_format && !d.showWhen) d.showWhen = { output_format: params.output_format.options.map((o) => o.value ?? o).filter((v) => v !== "jpeg") };   // a JPEG has no see-through parts
      const text = short(key, d, scope); if (text) out.push(text);
    }
    if (out.length) { const spec = out.join(";"); rows.set(spec, [...(rows.get(spec) || []), id]); }
  };
  const seen = new Set();
  for (const p of Object.values(publicList.models.image)) {
    const id = apiId(p.model, (x) => api.has(x));
    if (!id || seen.has(id)) continue;
    seen.add(id); add(id, p.additionalParams || {});
  }
  for (const id of Object.keys(CHANGES)) if (!seen.has(id) && api.has(id)) add(id, {});
  return [...rows].map(([spec, ids]) => [spec, ids.sort().join(" ")]).sort((a, b) => (a[1] < b[1] ? -1 : 1));
}

const file = new URL("./lib/image-settings.js", import.meta.url), BLOCK = /(\/\/ as of )[\d-]+(\nconst MORE_IMAGE_SETTINGS = \{\n)[\s\S]*?(^\};)/m;
if (resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  const [lists, catalog, day] = process.argv.slice(2), read = (path) => JSON.parse(readFileSync(path, "utf8"));
  if (!/^\d{4}-\d\d-\d\d$/.test(day || "")) throw new Error("use: gen-image-settings.mjs PUBLIC.json CATALOG.json YYYY-MM-DD");
  const unknown = new Set(), rows = buildTable(read(lists), read(catalog), unknown), was = readFileSync(file, "utf8");
  if (!BLOCK.test(was)) throw new Error("no table in " + file.pathname);
  writeFileSync(file, was.replace(BLOCK, (_, a, b, c) => a + day + b + rows.map(([spec, ids]) => `  ${JSON.stringify(spec)}:\n    ${JSON.stringify(ids)},\n`).join("") + c));
  console.log("not looked at yet: " + ([...unknown].join(" ") || "nothing"));
  console.log(`${rows.length} rows for ${rows.reduce((n, r) => n + r[1].split(" ").length, 0)} models, ${rows.reduce((n, r) => n + r.join("").length + 10, 0)} bytes`);
}

#!/usr/bin/env node
// Offline public video catalog excerpts. Exercise both pages with measured
// media metadata, missing metadata and stale duration settings.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { videoBlock } from "./sync-video-reference.mjs";
import { videoRuleConstants } from "./lib/editor-vm.mjs";

const select = (value, ...options) => ({ default: value, options: options.map(value => ({ value })) });
for (const file of ["index.html", "play.html"]) {
  const src = readFileSync(new URL("../" + file, import.meta.url), "utf8");
  assert.ok(src.includes(videoBlock(file)), "Run node scripts/sync-video-reference.mjs");
  const app = file === "play.html", start = src.indexOf("const EST = {");
  const block = src.slice(start, src.indexOf(app ? "let _runCostToken =" : "const fmtUsd =", start));
  const card = app ? "" : src.slice(src.indexOf("function livePrice("), src.indexOf("function costsMore("));
  const graph = { nodes: [], links: [], byId: id => graph.nodes.find(n => n.id === id) };
  let row;
  const ctx = {
    graph, STATE: { graph }, byId: graph.byId, t: s => s, esc: s => s,
    catItem: () => row, rawCatItem: () => row, videoEntry: () => row,
    NODE_TYPES: { vedit: { modelKind: "video", modelFilter: "v2v" } },
    SETTING_MODEL_KIND: { vedit: "video" }, DIM_NODES: {},
  };
  const api = runInNewContext(videoRuleConstants + block + card
    + (app ? "\n;({INPUT_VIDEO_SECS, usd:nodeUnitUsdPlay, videoPriceNotice, videoNoticeJob, videoSourceJob, videoSourceFloor})"
      : "\n;({INPUT_VIDEO_SECS, usd:nodeUnitUsd, videoPriceNotice, videoNoticeJob, videoSourceJob, videoSourceFloor, livePrice, workflowCost})"), ctx);
  function use(id, pricing, params = {}) {
    const defaults = Object.fromEntries(Object.entries(params).map(([k, d]) => [k, d.default]));
    row = { id, pricing, params, defaults, supported_parameters: { parameters: params, defaults } };
  }
  async function check(seconds, expected, saved = {}, floor) {
    const fields = { model: row.id, duration: 3, ...saved };
    const edit = { id: "v", type: "vedit", fields }, url = "https://example.invalid/clip.mp4";
    const source = { id: "s", type: "vupload", fields: { video: url, duration: seconds == null ? null : 1 } };
    graph.nodes = [source, edit];
    graph.links = [{ from: { node: "s", port: "video" }, to: { node: "v", port: "video" } }];
    api.INPUT_VIDEO_SECS.set(url, seconds);
    const note = [file, row.id, seconds, JSON.stringify(saved)].join(" ");
    const near = (usd, want) => assert.ok(want === null ? usd === null : usd != null && Math.abs(usd - want) < 1e-9,
      note + " quoted " + usd + ", expected " + want);
    near(await api.usd(edit), expected);
    const job = api.videoSourceJob(row.pricing, fields);
    if (floor != null) near(api.videoSourceFloor(row.pricing, fields, job, row), floor);
    const notice = expected == null ? seconds == null ? "Video duration needed" : "Video price unavailable" : "";
    if (notice) assert.equal(api.videoPriceNotice(row, fields, job, edit, graph), notice, note);
    if (!app) {
      const total = api.workflowCost();
      near(total.priced ? total.usd : null, expected);
      assert.equal(total.videoNotice, notice, note);
      const text = api.livePrice("video", fields, "v2v", edit);
      if (notice) assert.ok(text.includes(notice), note + " " + text);
      else assert.ok(Math.abs(Number(/\$([.0-9]+)/.exec(text)?.[1]) - expected) <= 0.000050001, note + " " + text);
    }
  }
  // A fresh example can paint before the catalog. LTX identifies a job by
  // model ID alone, even on this first pass without a row or any rates.
  for (const model of ["lightricks/ltx-2.5/shot-edit", "lightricks/ltx-2.5/upscale"]) {
    const fields = { model }, edit = { id: "v", type: "vedit", fields };
    graph.nodes = [edit];
    const job = api.videoNoticeJob(undefined, fields, edit, graph);
    assert.equal(job, model);
    for (const missing of [undefined, null]) {
      row = missing;
      assert.equal(await api.usd(edit), null);
      assert.equal(api.videoPriceNotice(row, fields, job, edit, graph), "");
      if (!app) {
        const total = api.workflowCost();
        assert.equal(total.unpriced, 1);
        assert.equal(total.videoNotice, "");
      }
    }
    use(model, { unit: "input_video_second" });
    assert.equal(api.videoPriceNotice(row, fields, job, edit, graph), "Video duration needed");
  }
  use("pixverse/swap", { unit: "USD/video_clip", maximum_duration_seconds: 10, minimum: 0.15,
    up_to_5s_by_resolution: { "360p": 0.15, "540p": 0.15, "720p": 0.20 },
    over_5s_up_to_10s_by_resolution: { "360p": 0.30, "540p": 0.30, "720p": 0.40 } },
  { resolution: select("720p", "360p", "540p", "720p") });
  await check(5, 0.20);
  await check(5.01, 0.40);
  await check(10, 0.30, { resolution: "540p" });
  await check(10.01, null);
  await check(null, null, {}, 0.20);
  delete row.pricing.over_5s_up_to_10s_by_resolution["720p"];
  await check(8.1, null);

  use("pruna-ai/p-video/upscale", { per_second_by_resolution: { "1080p": 0.02, "4k": 0.08 }, default_resolution: "1080p",
    frame_limits_by_resolution: { "1080p": 1200, "4k": 300 }, default_fps: 24, supported_fps: [24, 30, 60],
    high_fps_multiplier: 2, billing: "rate × ceil(min(measured source seconds, (frame limit − 2) / fps)); 60 FPS doubles the rate; Turbo has no surcharge" },
  { resolution: select("1080p", "1080p", "4k"), fps: select(24, "24", "30", "60") });
  await check(8.1, 0.18);
  await check(8.1, 0.36, { fps: 60 });
  await check(8.1, 0.72, { modelOpts: { resolution: "4k" } });
  await check(8.1, 0.18, { resolution: "1080p", modelOpts: { resolution: "4k" } });
  await check(8.1, 0.18, { fps: 30, modelOpts: { fps: 60 } });
  await check(8.1, 0.18, { fps: 50 });
  await check(8.1, 0.80, { modelOpts: { target_resolution: "4k", fps: 60, turbo: true } });
  await check(null, null, { resolution: "4k", fps: 60 }, 0.16);
  delete row.pricing.frame_limits_by_resolution["4k"];
  await check(8.1, null, { resolution: "4k" });

  use("recast-pro", { unit: "video_second", duration_basis: "max_source_output", rounding: "ceil_whole_seconds",
    price_per_second: { "720p": 0.24 }, minimum_seconds: 5, maximum_seconds: 45, reservation_seconds: 45,
    reference_photos_free: true }, { resolution: select("720p", "720p") });
  await check(8.1, 2.16, { modelOpts: { reference_image_urls: ["https://example.invalid/photo.jpg"] } });
  await check(5, 1.20);
  await check(45, 10.80);
  await check(4.99, null);
  await check(45.01, null);
  await check(null, null, {}, 1.20);

  use("mirelo-ai/sfx1.6/video-to-video", { per_second: 0.01, num_samples: { min: 1, max: 4, default: 1 },
    supported_durations: Array.from({ length: 60 }, (_, i) => i + 1),
    billing: "per generated second (source length rounded up to whole seconds), multiplied by num_samples" });
  await check(8.1, 0.09, { duration: 3.5, num_samples: 3 });
  await check(8.1, 0.27, { modelOpts: { num_samples: 3 } });
  await check(8.1, 0.36, { modelOpts: { num_samples: 9 } });
  await check(60, 0.60);
  await check(60.01, null);
  await check(null, null, { modelOpts: { num_samples: 3 } }, 0.03);

  use("mirelo-ai/sfx2.0", { per_second: 0.0165, min_duration: 1, max_duration: 600, default_duration: 10, duration_step: 0.1,
    multiplier_parameter: "num_samples", multiplier_min: 1, multiplier_max: 4, multiplier_default: 2,
    billing: "Output sound seconds per sample. Video sound duration clamps to source length verified from media bytes. Fractional seconds are preserved." },
  { duration: { type: "number", min: 1, max: 600, default: 10, step: 0.1 } });
  await check(3.2, 0.1056, { duration: 10 });
  await check(8.1, 0.099);
  await check(3.25, 0.2145, { duration: undefined, num_samples: 4, modelOpts: { num_samples: 2 } });
  await check(9, 0.11385, { duration: 2.26, modelOpts: { num_samples: 3 } });
  await check(9, 0.198, { modelOpts: { num_samples: 2.5 } });
  await check(9, 0.1485, { num_samples: 2.5 });
  await check(0.99, null);
  await check(null, null, {}, 0.033);
}
console.log("✓ Source clip prices, limits and card minimums in both pages.");

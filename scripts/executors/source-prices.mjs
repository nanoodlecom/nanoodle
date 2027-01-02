// Expected charges for reviewed jobs that work on an existing clip. Never
// call the production fitting, port or estimate helpers to derive an answer.
import { clips, example, options, range, rate } from "./video-case.mjs";

// Include a saved output duration on jobs whose request omits it. For the
// browser supply the measurement via the media cache over a stale 5s hint.
function sample(model, seconds, amount, fields, config) {
  return example(model, { duration: "3", ...fields }, seconds, amount, { measure: true, ...config });
}
const inputs = [...clips, 0.25, 1.01, 2.5, 6.25, 8.1, 14.9, 15.01, 20.01, 300, 599.25, 600, 600.1];
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

// The provider rounds up one clip, independent of any saved output length.
// Only jobs with published caps can still have a price above the upper bound.
function* tiered(model) {
  const p = model.pricing;
  const grok = model.id === "grok-imagine-video-edit", animate = model.id === "pruna-ai/p-video/animate";
  const mimic = model.id === "pixverse/motion-control/mimic";
  for (const resolution of options(model, "resolution")) {
    const cost = grok ? rate(p.base_price_per_second * p.resolution_multipliers[resolution])
      : rate(p.per_second_by_resolution[resolution]);
    for (const source of inputs) {
      const valid = source && (!mimic || (source >= 1 && source <= 30));
      const units = clamp(Math.ceil(source), p.minimum_billable_duration, p.maximum_billable_duration);
      yield sample(model, source, valid ? cost * units : null, { resolution }, { image: animate || mimic });
    }
    const seconds = 6.25;
    yield sample(model, seconds, 7 * cost, { modelOpts: { resolution } }, { image: animate || mimic, tag: "saved-" + resolution });
  }
}

function* flat(model) {
  const p = model.pricing;
  for (const source of inputs) {
    const n = clamp(Math.ceil(source), p.minimum_billable_duration, p.maximum_billable_duration);
    if (model.id === "video-music-remover") {
      yield sample(model, source, source ? n * rate(p.per_second) : null);
    } else {
      for (const draft of [false, true]) {
        const cost = rate(draft ? p.draft_per_second : p.full_per_second);
        yield sample(model, source, source && source <= 15 ? n * cost : null, { modelOpts: { draft } },
          { tag: draft ? "draft" : "full" });
      }
    }
  }
}

function* openJutsu(model) {
  const p = model.pricing;
  for (const resolution of options(model, "resolution")) {
    const cost = rate(p.per_second_by_resolution[resolution]);
    for (const source of inputs) {
      const length = clamp(Math.ceil(source), 3, 15);
      for (const n of range(0, 4)) {
        const images = range(1, n).map(i => "https://example.invalid/image-" + i + ".png");
        const modelOpts = n ? { images } : { swap_type: "object", target: "hat", change_to: "hood" };
        yield sample(model, source, source ? cost * length + n * rate(p.per_image) : null, { resolution, modelOpts },
          { tag: "saved-" + n });
      }
      yield sample(model, source, source ? cost * length + rate(p.per_image) : null, { resolution }, { image: true });
    }
  }
}

// A stale resolution is not a measurement of the upscaled output. Test
// the conservative estimate for both modes on every possible stale tier.
function* flux(model) {
  const p = model.pricing;
  for (const [creativity, mode] of [["0", "precise"], ["1", "creative"]]) {
    const prices = p.per_second_by_mode_and_resolution[mode];
    const cost = Math.max(...Object.values(prices).map(rate));
    for (const resolution of Object.keys(prices)) for (const source of inputs) {
      const amount = source && source <= 20 ? cost * Math.ceil(source) : null;
      yield sample(model, source, amount, { resolution, modelOpts: { creativity } }, { guess: true, tag: mode });
    }
  }
}

function* topaz(model) {
  const color = model.id === "topaz/video/colorize";
  if (!color && model.id !== "topaz/video/bit-depth") {
    // The remaining jobs depend on a live quote or an unlisted processing
    // speed. Neither a quote token nor a charge can be derived offline.
    for (const source of [null, 1, 8.1, 15, 300]) yield sample(model, source, null);
    return;
  }
  for (const resolution of options(model, "resolution")) {
    const high = ["2k", "4k"].includes(resolution);
    // Scale the divisors to integers to avoid an extra credit at an exact boundary.
    const divisor = color ? (high ? 129 : 518) * 10000 : high ? 59589 : 130208;
    const limit = color ? 15 : 300;
    for (const source of [...new Set([...range(1, limit), null, 0, 0.01, 1.25, 8.1, limit - 0.5, limit + 0.1])]) {
      const credits = Math.ceil(Math.ceil(source) * 30 * 10000 / divisor);
      yield sample(model, source, source && source <= limit ? Math.max(color ? 1 : 3, credits) * 1000 : null, { resolution });
    }
  }
}

function* minutes(model) {
  const p = model.pricing;
  const dub = p.pricePerSecond != null, reframe = model.id === "veed/reframe";
  const cap = model.id === "ai-video-editor/video-captioner";
  const limit = p.maxSeconds ?? p.maxMinutes * 60;
  const cost = rate(dub ? p.pricePerSecond : p.pricePerMinute);
  for (const source of [null, 0, 0.1, 1, 1.1, 8.1, 59.1, 60, 60.1, 60.49, 60.5, 61, 120, 123, 599.9, 600,
    600.1, 7199, 7200, 7200.1, 7210]) {
    const seconds = Math.min(limit, reframe ? Math.round(source) : Math.ceil(source));
    const units = Math.max(1, dub ? seconds : Math.ceil(seconds / 60));
    yield sample(model, source, source && (cap || source <= limit) ? cost * units : null);
  }
}

function* subtitles(model) {
  const p = model.pricing;
  // The price table does not identify the animated presets. The reviewed
  // labels do. A renamed option must be reviewed before it can change a fee.
  const dynamic = ["glass", "whisper", "glide2", "fusion", "glide", "terminal", "handwritten", "backdrop", "backdrop2"];
  const presets = model.supported_parameters.parameters.preset.options;
  for (const { value: preset, label } of presets) {
    const animated = dynamic.includes(preset);
    if (!label || animated !== label.includes("(dynamic, 2x)")) throw new Error("Review subtitle preset " + preset);
    for (const [size, dimensions] of [["HD", { width: 1920, height: 1080 }], ["4k", { width: 2160, height: 3840 }], ["unknown"]]) {
      for (const translated of [false, true]) {
        const base = rate(p.base_price_per_minute) * (size === "HD" ? 1 : p.above_1080p_multiplier);
        const minute = base * (animated ? p.dynamic_preset_multiplier : 1) + (translated ? rate(p.translation_surcharge_per_minute) : 0);
        const modelOpts = { preset, ...(translated ? { translation_language: "es" } : {}) };
        const tag = [preset, size, translated ? "translated" : "plain"].join("-");
        for (const source of [null, 1, 59.1, 60, 60.01, 123, 599.9, 600, 600.1]) {
          const bill = source && source <= 600 ? minute * Math.max(60, Math.ceil(source)) : null;
          yield sample(model, source, bill, { modelOpts }, { dimensions, tag, divisor: 60, guess: !dimensions });
        }
      }
    }
  }
}

function* swap(model) {
  const p = model.pricing;
  for (const resolution of options(model, "resolution")) {
    const short = rate(p.up_to_5s_by_resolution[resolution]), long = rate(p.over_5s_up_to_10s_by_resolution[resolution]);
    for (const source of [...clips, 4.99, 5.01, 9.99, 10.01]) {
      const amount = !source || source > 10 ? null : source <= 5 ? short : long;
      yield sample(model, source, amount, { resolution }, { image: true });
    }
  }
}

function* frames(model) {
  const p = model.pricing;
  for (const resolution of options(model, "resolution")) for (const fps of p.supported_fps) {
    // The last partial second uses a credit even when the frame limit cuts
    // the input short. Two frames belong to the provider, not the clip.
    const limit = p.frame_limits_by_resolution[resolution] - 2;
    const ratePerSecond = rate(p.per_second_by_resolution[resolution]) * (fps === 60 ? 2 : 1);
    for (const source of [null, 0, 1, 1.01, 8.1, (limit - 1) / fps, limit / fps, (limit + 1) / fps, 150]) {
      const length = Math.min(Math.ceil(source), Math.ceil(limit / fps));
      yield sample(model, source, source ? length * ratePerSecond : null,
        { resolution, fps: String(fps) }, { tag: fps + "fps" });
    }
  }
}

function* longer(model) {
  const p = model.pricing;
  for (const resolution of options(model, "resolution")) {
    const cost = rate(p.price_per_second[resolution]);
    for (const source of [...clips, 8.1, 44, 44.1, 45, 45.01]) {
      // This is the minimum final charge, not the 45-second reservation.
      // The eventual output can cost more until the input reaches that cap.
      const bill = Math.ceil(source);
      yield sample(model, source, source >= 5 && source <= 45 ? bill * cost : null,
        { resolution }, { image: true, guess: bill < 45 });
    }
  }
}

function* soundtrack(model) {
  const p = model.pricing;
  for (const n of range(1, 4)) {
    const cost = rate(p.per_second) * n;
    if (model.id === "mirelo-ai/sfx1.6/video-to-video") {
      for (const source of [...clips, 8.1, 59.5, 60, 60.1]) {
        yield sample(model, source, source && source <= 60 ? Math.ceil(source) * cost : null,
          { modelOpts: { num_samples: n } }, { tag: "samples-" + n });
      }
      continue;
    }
    // The 2.0 tariff keeps fractional seconds. Compute in tenths and
    // divide only after applying the sample multiplier.
    for (const requested of [1, 2.3, 3, 10, 59.5, 600]) for (const source of [null, 0, 0.9, 1, 2.3, 3.2, 8.1, 599.9, 600, 601]) {
      const units = Math.round(10 * Math.min(requested, source));
      yield sample(model, source, source >= 1 ? units * cost : null,
        { duration: String(requested), num_samples: String(n) }, { tag: "samples-" + n, divisor: 10 });
    }
  }
}

function* happyWan(model) {
  const p = model.pricing;
  for (const resolution of options(model, "resolution")) {
    const output = rate(p.per_second_by_resolution[resolution]);
    const input = rate(p.input_video_per_second_by_resolution[resolution]);
    const motion = rate(p.motion_control_per_second_by_resolution[resolution]);
    for (const source of [null, 0, 1, 2, 3, 5, 6.25, 12, 44.5, 45, 46]) {
      for (const mode of ["edit", "extend", "motion-control"]) for (const n of [2, 5, 12, 45]) {
        const matching = mode === "edit", drive = mode === "motion-control";
        const units = Math.round(100 * source);
        const bill = drive ? motion * units : output * (matching ? units : 100 * n) + input * units;
        // The description of the duration option says an edit follows
        // the source. No rounding convention is specified for fractions.
        const row = sample(model, source, source >= 2 && source <= 45 ? bill : null,
          { resolution, duration: String(n), modelOpts: { mode } }, { divisor: 100, guess: !Number.isInteger(source), image: drive });
        if (drive) row.graph.links.at(-1).to.port = "ref1";
        yield row;
      }
    }
  }
}

function* kling(model) {
  const p = model.pricing;
  for (const resolution of options(model, "resolution")) {
    const rateIn = rate(p.video_input_per_counted_second_by_resolution[resolution]);
    const rateOut = rate(p.per_second_by_resolution[resolution]);
    for (const duration of options(model, "duration")) for (const source of [null, 1, 3, 5.1, 12, 29.5, 30, 45]) {
      for (const mode of ["video-edit", "video-extend"]) {
        const n = duration === "auto" ? Math.ceil(source) : Number(duration);
        const edit = mode === "video-edit";
        const valid = n >= 3 && n <= 30 && (edit ? source : duration !== "auto");
        const units = n + Math.max(n, Math.ceil(Math.min(30, source)));
        // Even a measured input is only a forecast of the automatic output length.
        yield sample(model, source, valid ? (edit ? rateIn * units : rateOut * n) : null,
          { resolution, duration, modelOpts: { mode } }, { guess: duration === "auto" });
      }
    }
  }
}

function* klingO(model) {
  const p = model.pricing, o3 = model.id === "kling-o3-4k";
  const cost = rate(o3 ? p.source_video_per_second : p.per_second_by_mode.video_edit);
  const requests = o3 ? p.supported_durations : [5, 10];
  for (const n of requests) for (const source of [null, 1, 3, 7.25, 10, 11.1, 16, 17]) {
    const seconds = clamp(Math.ceil(source), 3, o3 ? 16 : 10);
    for (const edit of [true, false]) {
      const modelOpts = o3 ? { source_video_mode: edit ? "video-edit" : "video-reference" }
        : { mode: edit ? "video-edit" : "reference-to-video" };
      const units = !edit ? n : o3 ? seconds : Math.max(n, seconds);
      const amount = edit && !source ? null : cost * units;
      yield sample(model, source, amount, { duration: String(n), modelOpts }, { tag: modelOpts.source_video_mode });
    }
  }
}

function* pixverse(model) {
  const p = model.pricing;
  for (const resolution of options(model, "resolution")) {
    const cost = rate(p.per_second[resolution]);
    const mode = "reference-to-video";
    // A direct generation can cost a fraction of $0.0001. Compute in
    // hundred-thousandths and preserve the selected provider on the step.
    for (const provider of ["auto", "fal"]) {
      const perSecond = p.providers[provider].per_second[resolution];
      const units = Math.round(perSecond * 100000);
      if (!Number.isSafeInteger(units) || units <= 0 || units / 100000 !== perSecond ||
          (provider === "auto" && units !== 10 * cost)) throw new Error("Invalid PixVerse rate at " + resolution);
      if (provider === "fal") {
        const limit = "é".repeat(1024);
        // UTF-8 bytes, including a known prompt delivered by Text in place
        // of the saved value. A whole options wire replaces stale settings.
        const fields = { resolution, duration: "5", modelOpts: { provider } };
        for (const [tag, saved, port, text, amount] of [
          ["2048-bytes", { prompt: limit }, null, null, units * 5],
          ["2049-bytes", { prompt: limit + "x" }, null, null, null],
          ["wired-2048", { prompt: limit + "x" }, "prompt", limit, units * 5],
          ["wired-2049", {}, "prompt", limit + "x", null],
          ["wired-fal", { modelOpts: { provider: "auto", images: ["https://example.invalid/old.png"] } },
            "modelOpts", '{"provider":"fal"}', units * 5],
          ["wired-auto", {}, "modelOpts", "{}", cost * 50],
        ]) {
          const row = example(model, { ...fields, ...saved }, null, amount,
            { type: "tvideo", tag: "fal/" + tag, divisor: 10, guess: port === "modelOpts" });
          if (port) {
            row.graph.nodes.unshift({ id: "value", type: "text", fields: { text } });
            row.graph.links.push({ id: "wire", from: { node: "value", port: "text" }, to: { node: "v", port } });
          }
          yield row;
        }
      }
      // An Avatar has no video source. A longer submitted duration is
      // a conservative comparison against the voice, never an extra clip.
      for (const duration of ["5", 10]) for (const seconds of [3, 5, 6, 12]) {
        const amount = provider === "fal" ? null : Math.max(seconds, Number(duration)) * cost;
        const row = example(model, { resolution, duration, modelOpts: { provider } }, null, amount,
          { type: "lipsync", image: true, tag: provider + "/voice-" + seconds, guess: seconds < Number(duration) });
        const audio = "https://example.invalid/voice.wav";
        row.graph.nodes.unshift({ id: "voice", type: "aupload", fields: { audio, duration: seconds } });
        row.graph.links.push({ id: "sound", from: { node: "voice", port: "audio" }, to: { node: "v", port: "audio" } });
        yield { ...row, audioSeconds: seconds };
      }
      for (const type of ["tvideo", "ivideo"]) for (const n of range(3, 60)) {
        const mode = type === "ivideo" ? "image-to-video" : "text-to-video";
        yield example(model, { resolution, duration: String(n), modelOpts: { provider, mode } }, null, n * units,
          { type, tag: provider, divisor: 10 });
      }
    }
    for (const [tag, opts] of [
      ["reference-mode", { mode }], ["saved-image", { referenceImages: ["https://example.invalid/pic.png"] }],
      ["saved-audio", { reference_audios: ["https://example.invalid/song.wav"] }], ["edit", { task: "edit" }],
    ]) {
      yield example(model, { resolution, duration: "5", modelOpts: { provider: "fal", ...opts } }, null, null,
        { type: "tvideo", tag: "fal/" + tag });
    }
    for (const n of range(3, 60)) {
      const fields = { resolution, duration: String(n), modelOpts: { mode } };
      for (const source of [null, 0, 1, 2.1, 10.5, 29.5, 30, 30.01]) {
        const amount = source && source <= 30 ? (n + Math.ceil(source)) * cost : null;
        yield sample(model, source, amount, fields);
      }
    }
    // Only automatic routing accepts references. Round once after adding the clips.
    for (const provider of ["auto", "fal"]) for (const lengths of [[2.1, 3.1], [10.2, 19.8], [10.2, 19.9], [4, null], [1, 2, 3, 4, 5]]) {
      const total = lengths.reduce((a, b) => a + b);
      const amount = provider === "auto" && lengths.every(Boolean) && total <= 30 ? cost * (5 + Math.ceil(total)) : null;
      const row = example(model, { resolution, duration: "5", modelOpts: { mode, provider } }, null, amount,
        { type: "tvideo", tag: provider + "/clips-" + lengths.join("-") });
      lengths.forEach((duration, i) => {
        const id = "refvideo" + (i + 1);
        row.graph.nodes.push({ id, type: "vupload", fields: { video: "https://example.invalid/" + id + ".mp4", duration } });
        row.graph.links.push({ id: "wire-" + id, from: { node: id, port: "video" }, to: { node: "v", port: id } });
      });
      yield row;
    }
  }
}

function* wanReference(model) {
  const p = model.pricing;
  for (const resolution of options(model, "resolution")) {
    const cost = rate(p.per_second_by_mode_and_resolution["reference-to-video"][resolution]);
    for (const n of [2, 5, 15, 16, 28, 30]) for (const source of [null, 2, 5.01, 10, 14.9, 15, 15.01]) {
      const units = n + Math.ceil(source);
      const amount = source && source <= 15 && units <= 30 ? units * cost : null;
      yield sample(model, source, amount, { resolution, duration: String(n), modelOpts: { mode: "reference-to-video" } });
    }
  }
}

// These two entries publish only a minimum. The checked extension quotes
// are estimates, not catalog rates. Verify both the value and the SDK flag.
function* h3Extension(model) {
  const turbo = model.id.includes("-turbo/");
  const amounts = { "480p": 500, "768p": 800, "1080p": 1600, "2k": 3200 };
  for (const resolution of options(model, "resolution")) for (const duration of options(model, "duration")) {
    const bill = Number(duration) * amounts[resolution] / (turbo ? 2 : 1);
    yield sample(model, 8.1, bill, { resolution, duration }, { guess: true });
  }
}

// LTX bills exact source time for four modes. Compositing, layout and
// shot edit start a new whole second even when only a fraction is used.
function* ltx(model) {
  const shot = model.id.endsWith("/shot-edit");
  const cover = "https://example.invalid/look.png";
  const sources = [null, 0, 0.25, 1, 1.01, 3.1, 5, 19.99, 20, 20.01, 60, 60.01];
  for (const mode of shot ? ["shot-edit"] : options(model, "mode")) {
    const p = shot ? model.pricing : model.pricing.modes[mode];
    const opts = shot ? { keyframes: [{ time: 0, image_url: cover }] } :
      mode === "layout-to-render" ? { mode, reference_image_url: cover } : { mode };
    const whole = ["shot-edit", "compositing", "layout-to-render"].includes(mode);
    if (whole !== (p.minimum_billable_seconds === 1)) throw new Error("Review LTX rounding for " + mode);
    function* tier(cost, { resolution, dimensions, guess = false, tag } = {}) {
      for (const source of sources) {
        const valid = source && cost && (!p.maximum_seconds || source <= p.maximum_seconds);
        const units = whole ? Math.ceil(source) : Math.round(source * 100);
        yield sample(model, source, valid ? rate(cost) * units : null, { modelOpts: opts, resolution },
          { dimensions, guess, tag, divisor: whole ? 1 : 100 });
      }
    }
    if (mode === "upscale" || mode === "reframe") {
      // The menu combines two lists. Only some items belong to each mode.
      for (const resolution of options(model, "resolution")) yield* tier(p.per_second_by_output_resolution[resolution], { resolution });
      continue;
    }
    const layout = mode === "layout-to-render", area = mode === "hdr";
    const table = layout ? p.per_second_by_output_short_side : area ? p.per_second_by_input_pixel_count : p.per_second_by_input_short_side;
    const tiers = Object.entries(table).map(([key, cost]) => [Number(key.slice("up_to_".length)), cost]).sort(([a], [b]) => a - b);
    const maximum = Math.max(...Object.values(table));
    // Layout prices the rendered size, which an input measurement cannot supply.
    yield* tier(maximum, { guess: true, tag: "unknown" });
    const sizes = area ? [[1920, 1080], [1921, 1080], [2560, 1440], [2561, 1440], [3840, 2160], [3841, 2160]]
      : shot ? [[1280, 720], [1280, 721], [1920, 1080], [1920, 1081], [1921, 720]]
      : [[1280, 720], [3840, 720], [1280, 721], [1920, 1080], [1920, 1081], [2560, 1440], [2560, 1441],
         [3840, 2160], [3840, 2161], [4096, 2176], [4096, 2177]];
    for (const [long, short] of sizes) {
      const size = area ? long * short : short;
      const cost = layout ? maximum : shot && long > 1920 ? null : tiers.find(([limit]) => size <= limit)?.[1];
      for (const [width, height] of [[long, short], [short, long]]) {
        yield* tier(cost, { dimensions: { width, height }, guess: layout, tag: width + "x" + height });
      }
    }
  }
}

export const sourceJobs = new Map([
  ["lightricks/ltx-2.5/shot-edit", ltx],
  ["lightricks/ltx-2.5/upscale", ltx],
  ["grok-imagine-video-edit", tiered],
  ["pruna-ai/p-video/edit", flat],
  ["video-music-remover", flat],
  ["seedvr2-video-upscaler", tiered],
  ["pruna-ai/p-video/animate", tiered],
  ["pixverse/motion-control/mimic", tiered],
  ["openjutsu", openJutsu],
  ["black-forest-labs/flux-3/video-upscale", flux],
  ["veed/dubbing", minutes],
  ["veed/dubbing/pro", minutes],
  ["veed/reframe", minutes],
  ["veed/subtitles", subtitles],
  ["ai-video-editor/video-translator", minutes],
  ["ai-video-editor/video-captioner", minutes],
  ["topaz/video/upscale", topaz],
  ["topaz/video/upscale-creative", topaz],
  ["topaz/video/upscale-generative", topaz],
  ["topaz/video/denoise", topaz],
  ["topaz/video/deblur", topaz],
  ["topaz/video/hdr", topaz],
  ["topaz/video/frame-interpolation", topaz],
  ["topaz/video/colorize", topaz],
  ["topaz/video/bit-depth", topaz],
  ["pixverse/swap", swap],
  ["pruna-ai/p-video/upscale", frames],
  ["recast-pro", longer],
  ["mirelo-ai/sfx1.6/video-to-video", soundtrack],
  ["mirelo-ai/sfx2.0", soundtrack],
  ["alibaba/happy-wan", happyWan],
  ["alibaba/happy-wan/prime", happyWan],
  ["kling-4.0", kling],
  ["kling-o3-4k", klingO],
  ["minimax/h3-max/extend-video", h3Extension],
  ["minimax/h3-max-turbo/extend-video", h3Extension],
  ["kling-video-o1", klingO],
  ["kling-video-o1-standard", klingO],
  ["alibaba/wan-3.0-prime", wanReference],
  ["pixverse-v7", pixverse],
]);

// Translate the reviewed public terms independently of the production
// selectors and duration helpers. Rates use integer ten-thousandths of a
// dollar with explicit divisors for finer rates, minutes and fractional time.
import { createHash } from "node:crypto";

import { clips, example, options, range, rate } from "./video-case.mjs";
import { sourceJobs } from "./source-prices.mjs";
import { avatarJobs, sharedAvatar, voiceWires } from "./avatar-prices.mjs";

// Test every offered output duration independently of the input. Every
// third new second reduces the minimum source charge by one. Only 2.6
// extensions cap the source charge. 2.5 Flash refuses fractional clips.
function* seedance(model) {
  const p = model.pricing, whole = model.id === "bytedance/seedance-2.5-flash";
  const modes = { video_extend: "video-extend", video_edit: "video-edit", motion_control: "motion-control" };
  for (const [job, mode] of Object.entries(modes)) {
    const table = whole && job === "video_edit" ? p.video_edit_per_second_by_resolution : p[job].per_second_by_resolution;
    for (const resolution of options(model, "resolution")) {
      const unavailable = resolution === "4k" && job === "motion_control";
      const price = unavailable ? null : rate(table[resolution]);
      if (unavailable && table[resolution] != null) throw new Error("Review the new 4k motion control tier.");
      for (const duration of options(model, "duration")) for (const source of clips) {
        const extend = job === "video_extend", n = Number(duration);
        const unsupported = whole && (!Number.isInteger(source) || source > 30 || source < (extend ? 1 : 4));
        const units = extend ? n + Math.max(n - Math.floor(n / 3), Math.min(30, Math.ceil(source)))
          : Math.max(4, Math.ceil(source));
        const amount = unavailable || unsupported || !source ? null : price * units;
        yield example(model, { resolution, duration, modelOpts: { mode } }, source, amount);
      }
    }
  }
}

// These two entries expose a reference mode with a single primary video
// wire. They have no list control for extra video clips. A saved unlisted
// video array makes the total input length unknown. The 30 s maximum is
// a limit on reference inputs, unlike the explicit charge cap on extensions.
function* reference(model) {
  const rule = model.pricing.with_video_reference;
  if (rule.max_reference_seconds !== 30 ||
      !options(model, "mode").includes("reference-to-video")) throw new Error("Review reference rules for " + model.id);
  const mode = "reference-to-video";
  for (const resolution of options(model, "resolution")) {
    const price = rate(rule.per_second_by_resolution[resolution]);
    for (const duration of options(model, "duration")) {
      const output = Number(duration);
      const minimum = output - Math.floor(output / 3);
      for (const source of [...clips, 9.1]) {
        const input = Math.max(minimum, 2, Math.ceil(source));
        const amount = source && source <= 30 ? price * (output + input) : null;
        yield example(model, { resolution, duration, modelOpts: { mode } }, source, amount);
      }
    }
    const modelOpts = { mode, reference_videos: ["https://example.invalid/second.mp4"] };
    yield example(model, { resolution, duration: "5", modelOpts }, 9.1, null);
  }
}

// Silent 8-bit mono PCM. The SDKs must measure the upload without fetching
// anything. The browser gets the same measurement as a loaded media element.
export function silence(seconds, rate = 8000) {
  const samples = Math.round(seconds * rate);
  if (samples % 2 || samples / rate !== seconds) throw new Error("Expected an even sample count");
  const wav = Buffer.alloc(44 + samples, 128);
  wav.write("RIFF", 0);
  wav.writeUInt32LE(36 + samples, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate, 28);
  wav.writeUInt16LE(1, 32);
  wav.writeUInt16LE(8, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(samples, 40);
  return "data:audio/wav;base64," + wav.toString("base64");
}

// The voice determines the charge, even with an old clip length or an
// unsupported resolution saved on the node. An unopened URL is only a guess.
function* talkingAvatar(model) {
  const terms = model.pricing.talking_avatar;
  if (terms?.billing !== "max(4, ceil(audio))" || terms.max_duration !== 120 ||
      Object.keys(terms.per_second_by_resolution).join() !== "720p") {
    throw new Error("Review talking avatar rates and duration rules for " + model.id);
  }
  const price = rate(terms.per_second_by_resolution["720p"]);
  for (const seconds of [0.25, 3.999, 4, 4.00025, 5.25, 8, 8.15, 13.1, 119.99, 120.125, null]) {
    const upload = seconds == null ? { url: "https://example.invalid/voice.wav" } : { audio: silence(seconds) };
    const billed = seconds == null ? 5 : Math.min(120, Math.max(4, Math.ceil(seconds)));
    for (const resolution of ["720p", "1080p"]) {
      const fields = { ...upload };
      if (resolution === "1080p" && seconds != null) fields.duration = "7";
      const graph = {
        nodes: [
          { id: "voice", type: "aupload", fields },
          { id: "pic", type: "upload", fields: { image: "https://example.invalid/pic.png" } },
          { id: "v", type: "lipsync", fields: { model: model.id, resolution, duration: "8" } },
        ],
        links: [
          { id: "sound", from: { node: "voice", port: "audio" }, to: { node: "v", port: "audio" } },
          { id: "picture", from: { node: "pic", port: "image" }, to: { node: "v", port: "image" } },
        ],
      };
      const id = model.id + "/talking-avatar/" + resolution + "/audio-" + seconds;
      const expected = { usd: price * billed / 10000, basis: seconds == null ? "guess" : "catalog" };
      yield { id, graph, model, audioSeconds: seconds, expected };
    }
  }
}


function* seedance26(model) {
  yield* seedance(model);
  yield* reference(model);
  yield* talkingAvatar(model);
}

// Standard and Turbo 2.5 edit rates apply to both lengths. Their terms
// don't say how the provider rounds fractions. Preserve those measurements
// and require the SDKs to mark the forecast as uncertain.
function* combined(model) {
  const mode = model.supported_parameters.parameters.mode;
  for (const resolution of options(model, "resolution")) {
    const price = rate(model.pricing.video_edit_per_second_by_resolution[resolution]);
    for (const duration of options(model, "duration")) for (const source of clips) {
      const fields = { resolution, duration };
      const selected = mode ? { mode: "video-edit" } : { task: "edit" };
      // All source samples have at most two decimals.
      const seconds = Math.round(source * 100) + Number(duration) * 100;
      const amount = source ? seconds * price / 100 : null;
      yield example(model, { ...fields, modelOpts: selected }, source, amount, { guess: !Number.isInteger(source) });
      // Standard also offers extension but publishes no extension tariff.
      if (mode && source === 10) {
        yield example(model, { ...fields, modelOpts: { mode: "video-extend" } }, source, null);
      }
      if (duration === "5" && source === 10) {
        yield example(model, fields, source, amount);
        if (mode) yield example(model, { ...fields, modelOpts: { task: "edit" } }, source, amount);
      }
    }
  }
}

// The Turbo floor is on the sum of input and output lengths, not on the
// requested output alone. Mini Turbo has no two-second source minimum.
function* seedance20(model) {
  const p = model.pricing, mini = model.id === "bytedance-seedance-2-0-mini-video-edit";
  const variants = mini ? options(model, "variant") : [null];
  for (const variant of variants) for (const resolution of options(model, "resolution")) {
    for (const duration of options(model, "duration")) for (const source of clips) {
      const fields = { resolution, duration };
      const seconds = Math.max(variant === "turbo" ? 1 : 2, Math.ceil(source));
      const output = Number(duration);
      let amount;
      if (mini) {
        fields.modelOpts = { variant };
        amount = rate(p[variant + "_per_second_by_resolution"][resolution]) * (seconds + output);
      } else {
        const inputCost = rate(p.source_video_per_second) * seconds;
        const outputCost = rate(p.output_per_second_by_resolution[resolution]) * output;
        const minimum = rate(p.minimum_per_second_by_resolution[resolution]) * (seconds + output);
        amount = Math.max(inputCost + outputCost, minimum);
      }
      yield example(model, fields, source, source ? amount : null);
    }
  }
}

function* measured(model) {
  const capped = model.id !== "kandinsky/video-sr-2.0";
  const resolutions = model.id === "depth-pro-2/video" ? ["source"] : options(model, "resolution");
  for (const resolution of resolutions) {
    const price = rate(model.pricing.per_second_by_resolution[resolution]);
    for (const source of [...range(1, 121), 0.9, 2.1, 3.1, 9.1, 119.2, 120.01, 0, null]) {
      const units = Math.min(120, Math.max(3, Math.ceil(source)));
      const amount = source && (capped || source <= 120) ? units * price : null;
      yield example(model, resolution === "source" ? {} : { resolution }, source, amount, { image: model.id === "3d-to-video" });
    }
  }
}

function* driving(model) {
  for (const source of clips) {
    const amount = source && source <= 30 ? Math.ceil(source) * rate(model.pricing.price_per_second) : null;
    yield example(model, {}, source, amount, { image: true });
  }
}

function* magi(model) {
  const modes = model.pricing.modes;
  for (const source of clips) {
    const units = Math.max(2, Math.min(30, Math.ceil(source)));
    const amount = source ? units * rate(modes["video-edit"].per_second) : null;
    yield example(model, { modelOpts: { mode: "video-edit" } }, source, amount);
    if (!(source >= 2)) continue;
    for (const n of range(4, 30)) {
      const fields = { modelOpts: { mode: "video-extend" }, duration: String(n) };
      yield example(model, fields, source, n * rate(modes["video-extend"].per_second));
    }
  }
}

// Aleph prorates a measured source, including fractional seconds. Use
// hundredths for these samples so that no fractional cent is rounded away.
function* prorated(model) {
  const p = model.pricing;
  for (const source of [...clips, 2.01, 6.25, 8.15, 12.75]) {
    const within = source >= p.minimum_billable_duration && source <= p.maximum_billable_duration;
    yield example(model, {}, source, within ? Math.round(source * 100) * rate(p.price_per_second) / 100 : null);
  }
}

// MAGIXX has three distinct uses of video. An edit bills the source, an
// extension reads a fixed number of seconds, and references bill a sum.
// Neither the CLI helpers nor the pages supply the expected number of units.
function* magixx(model) {
  const p = model.pricing, params = model.supported_parameters.parameters;
  const read = p.video_extend_read_surcharge_seconds, image = rate(p.reference_image_usd);
  if (read !== 3 || p.reference_audio_usd !== 0 || p.minimum_duration !== 4 || p.maximum_duration !== 30 ||
      params.reference_images.max_items !== 10 || params.reference_videos.max_items !== 3 ||
      params.reference_audios.max_items !== 3 || p.default_resolution !== "720p" || p.default_duration !== 5) {
    throw new Error("Review the MAGIXX input and billing rules.");
  }
  const images = n => Array.from(range(1, n), i => "https://example.invalid/ref" + i + ".png");
  const audio = ["https://example.invalid/voice.wav"];
  for (const resolution of options(model, "resolution")) {
    const base = rate(p.per_second_by_resolution[resolution]), edit = rate(p.video_edit_per_second_by_resolution[resolution]);
    for (const source of [...clips, 6.25, 8.15, 120, 121]) {
      const cost = source ? edit * Math.min(30, Math.max(4, Math.ceil(source))) : null;
      yield example(model, { resolution, modelOpts: { mode: "video-edit" } }, source, cost);
      // Even an old saved output duration must not become a source length.
      yield example(model, { resolution, duration: "14", modelOpts: { task: "edit", reference_images: images(1) } },
        source, cost === null ? null : cost + image);
      for (const n of range(4, 30)) {
        const fields = { resolution, duration: String(n), modelOpts: { mode: "video-extend" } };
        yield example(model, fields, source, base * (n + read));
      }
    }
    for (const n of range(0, 10)) {
      const modelOpts = { task: "extend", reference_images: images(n), reference_audios: audio };
      const row = example(model, { resolution, modelOpts }, 8.15, base * (5 + read) + n * image);
      row.id += "/images-" + n;
      yield row;
    }
    // Exercise the real Text to Video and Image to Video quote paths.
    function generated(type, label, opts, units, pictures = 0, sources = [], end = false, duration = 5) {
      const fields = { model: model.id, prompt: "A ferry", resolution, duration: String(duration), modelOpts: opts };
      const nodes = [{ id: "v", type, fields }], links = [];
      function wire(port, output, type, fields) {
        nodes.push({ id: port, type, fields });
        links.push({ id: "wire-" + port, from: { node: port, port: output }, to: { node: "v", port } });
      }
      if (type === "ivideo") wire("image", "image", "upload", { image: "https://example.invalid/first.png" });
      if (end) wire("endframe", "image", "upload", { image: "https://example.invalid/last.png" });
      sources.forEach((seconds, i) => wire("refvideo" + (i + 1), "video", "vupload",
        { video: "https://example.invalid/reference" + i + ".mp4", duration: seconds }));
      const amount = units === null ? null : base * units + pictures * image;
      const expected = amount === null ? { usd: null, basis: null } : { usd: amount / 10000, basis: "catalog" };
      return { id: [model.id, type, resolution, label].join("/"), graph: { nodes, links }, model, expected };
    }
    for (const n of range(4, 30)) {
      yield generated("tvideo", "text-" + n, { mode: "text-to-video" }, n, 0, [], false, n);
      yield generated("ivideo", "frames-" + n, { mode: "image-to-video", generate_audio: false }, n, 0, [], true, n);
    }
    for (const n of range(1, 10)) {
      yield generated("tvideo", "images-" + n, { reference_images: images(n) }, 5, n);
      // In reference mode the first frame is charged as the first reference.
      yield generated("ivideo", "images-" + n, { mode: "reference-to-video", reference_images: images(n - 1) }, 5, n);
    }
    // Each clip contributes at least two seconds. Round the sum only once.
    // An unmeasured clip leaves the amount unknown unless the cap is certain.
    for (const [sources, added] of [
      [[0.1], 2], [[1, 0.5, 1], 6], [[2.1, 3.1], 6], [[2.1, 3.9], 6], [[1, 3.1, 2.2], 8],
      [[29.1], 30], [[15, 15, 1], 30], [[30, null], 30], [[null], null], [[4, null], null],
    ]) {
      const opts = { mode: "reference-to-video", reference_images: images(2), reference_audios: audio };
      yield generated("tvideo", "clips-" + sources.map(v => v ?? "unknown").join("-"),
        opts, added == null ? null : 5 + added, 2, sources);
    }
  }
  // Detect a wrong fallback tier or an auto mode that priced an edit as generation.
  const edit = rate(p.video_edit_per_second_by_resolution[p.default_resolution]);
  yield example(model, {}, 8.15, 9 * edit);
  yield example(model, { modelOpts: { mode: "auto", task: "extend" } }, null,
    (p.default_duration + read) * rate(p.per_second_by_resolution[p.default_resolution]));
}

const generators = new Map([
  ...avatarJobs,
  ...sourceJobs,
  ["bytedance/seedance-2.6", seedance26],
  ["bytedance/seedance-2.6-flash", seedance26],
  ["bytedance/seedance-2.5-flash", seedance],
  ["bytedance/seedance-2.5", combined],
  ["bytedance/seedance-2.5-turbo", combined],
  ["bytedance-seedance-2-0-video-edit-turbo", seedance20],
  ["bytedance-seedance-2-0-fast-video-edit-turbo", seedance20],
  ["bytedance-seedance-2-0-mini-video-edit", seedance20],
  ["3d-to-video", measured],
  ["depth-pro-2/video", measured],
  ["kandinsky/video-sr-2.0", measured],
  ["video-background-remover-pro", measured],
  ["bytedance/dreamactor-v2", driving],
  ["sand-ai/magi-2.5", magi],
  ["runwayml/aleph-2", prorated],
  ["wavespeed-ai/magixx", magixx],
]);

export function* videoPrices(models) {
  for (const [id, model] of Object.entries(models)) {
    const generate = generators.get(id);
    if (!generate || model.id !== id || model.pricing.currency !== "USD") throw new Error("Unreviewed price table for " + id);
    for (const row of generate(model)) {
      yield row;
      if (avatarJobs.has(id)) yield* voiceWires(row, silence);
    }
    if (model.pricing.talking_avatar || model.pricing.talking_avatar_per_second_by_resolution) yield* sharedAvatar(model);
  }
  for (const id of generators.keys()) if (!Object.hasOwn(models, id)) throw new Error("Missing price table for " + id);
}

// Make lost or changed test coverage visible even if all remaining prices
// still pass. The live and retired models have separate reviewed tables.
export function priceInventory(cases) {
  const seen = new Set(), groups = new Map();
  for (const { id, model, graph, expected, measured, audioSeconds, audio2Seconds } of cases) {
    if (seen.has(id)) throw new Error("Duplicate price test " + id);
    seen.add(id);
    if (!groups.has(model.id)) groups.set(model.id, { count: 0, hash: createHash("sha256").update(JSON.stringify(model)) });
    const group = groups.get(model.id);
    group.count++;
    group.hash.update(JSON.stringify([id, graph, expected]));
    if (measured) group.hash.update(JSON.stringify(measured));
    if (audioSeconds !== undefined) group.hash.update(JSON.stringify({ audioSeconds, audio2Seconds }));
  }
  return Object.fromEntries([...groups].map(([id, row]) => [id, { cases: row.count, digest: row.hash.digest("base64url") }]));
}

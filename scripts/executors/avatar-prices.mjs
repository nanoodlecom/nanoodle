// Independent forecasts for every model offered on Avatar. Source data
// comes from the reviewed provider response. Never read an SDK price here.
import { example, options, rate } from "./video-case.mjs";

function voice(model, seconds, amount, fields = {}, { guess, right, tag } = {}) {
  const image = model.id !== "heygen/avatar-v";
  const label = ["voice-" + seconds, right && "right-" + right, tag].filter(Boolean).join("/");
  const row = example(model, fields, null, amount, { type: "lipsync", image, guess, tag: label });
  function sound(id, port, duration) {
    const audio = "https://example.invalid/" + id + ".wav";
    row.graph.nodes.unshift({ id, type: "aupload", fields: { audio, duration } });
    row.graph.links.push({ id: "link-" + id, from: { node: id, port: "audio" }, to: { node: "v", port } });
  }
  if (seconds != null) sound("voice", "audio", seconds);
  if (right != null) sound("other", "audio2", right);
  return { ...row, audioSeconds: seconds, audio2Seconds: right };
}

// A portrait with two speakers needs two recordings. Compare the same
// inputs with the mode saved, wired as JSON, and overridden on its own port.
function* speakers(model, resolution, amount, key, pair) {
  const settings = value => ({ resolution, modelOpts: key ? { [key]: value } : {} });
  for (const left of [null, 6]) for (const right of [null, 8]) {
    yield voice(model, left, left && right ? amount(8) : null, settings(pair),
      { right, guess: true, tag: "two-speakers" });
  }
  if (!key) return;
  // A writer may still select a different number of speakers. Do not
  // charge the duration of one voice while that choice is unresolved.
  for (const port of ["modelOpts", "modelOpts." + key]) for (const right of [null, 8]) {
    const row = voice(model, 6, null, settings("single"), { right, tag: "pending-" + port });
    row.graph.nodes.unshift({ id: "writer", type: "llm", fields: { model: "chat", prompt: "Choose the speakers" } });
    row.graph.links.push({ id: "writer-mode", from: { node: "writer", port: "text" }, to: { node: "v", port } });
    yield row;
  }
  for (const mode of ["single", pair]) {
    if (!options(model, key).includes(mode)) throw new Error("Missing speaker mode " + model.id + "/" + mode);
    const opposite = mode === "single" ? pair : "single";
    for (const right of [null, 8]) for (const individual of [false, true]) {
      const matches = mode === "single" ? !right : !!right;
      const tag = (individual ? "port-" : "json-") + mode;
      const row = voice(model, 6, matches ? amount(right ?? 6) : null, settings(opposite), { right, guess: true, tag });
      wire(row.graph, "opts", "modelOpts", JSON.stringify({ [key]: individual ? opposite : mode }));
      if (individual) wire(row.graph, "mode", "modelOpts." + key, mode);
      yield row;
    }
  }
}

function wire(graph, id, port, text) {
  graph.nodes.unshift({ id, type: "text", fields: { text } });
  graph.links.push({ id: "wire-" + id, from: { node: id, port: "text" }, to: { node: "v", port } });
}

// A public minimum alone is a lower bound. No duration can make it exact.
function* minimum(model) {
  const lower = rate(model.pricing.minimum);
  const tiers = model.supported_parameters?.parameters?.resolution?.options?.map(o => o.value);
  for (const resolution of tiers ?? [undefined]) for (const seconds of [5, 7.25, 10]) {
    yield voice(model, seconds, lower, { resolution }, { guess: true });
  }
  if (model.id === "infinitetalk") {
    for (const resolution of tiers) yield* speakers(model, resolution, () => lower, "people", "two");
  }
}

function* perSecond(model) {
  for (const seconds of [3, 5, 5.1, 9.99, 10, ...model.pricing.supported_durations.filter(n => n > 10)]) {
    yield voice(model, seconds, Math.ceil(seconds) * rate(model.pricing.per_second));
  }
}

function* clamped(model) {
  const p = model.pricing, lo = p.minimum_billable_duration, hi = p.maximum_billable_duration;
  const both = model.id === "longcat-avatar-1.5/multi", choice = model.id === "longcat-avatar-1.6";
  const bill = n => Math.min(hi, Math.max(lo, n));
  for (const [resolution, price] of Object.entries(p.per_second_by_resolution)) {
    const cost = rate(price);
    if (!both) {
      for (const seconds of [0.5, lo - 0.01, lo, lo + 0.01, hi - 0.01, hi, hi + 0.01]) {
        yield voice(model, seconds, bill(Math.ceil(seconds)) * cost, { resolution }, { guess: p.unit === "USD/input_audio_second" });
      }
    }
    if (both || choice) {
      yield* speakers(model, resolution, n => n * cost, choice ? "generation_mode" : null, "multi");
      for (const order of options(model, "order")) for (const [left, right] of [[0.5, 0.5], [3.1, 5.2], [10.8, 4], [32.5, 32.5], [65, 4]]) {
        const a = Math.ceil(left), b = Math.ceil(right);
        const seconds = order === "meanwhile" ? Math.max(a, b) : a + b;
        const modelOpts = choice ? { generation_mode: "multi", order } : { order };
        yield voice(model, left, bill(seconds) * cost, { resolution, modelOpts }, { right, guess: true, tag: order });
      }
    }
  }
}

function* selected(model) {
  const fixed = model.id === "davinci-magihuman";
  for (const resolution of options(model, "resolution")) for (const duration of options(model, "duration")) {
    const cost = rate(model.pricing.per_second_by_resolution[resolution]);
    for (const seconds of [3, 5, 5.1, 8, 10, 11]) {
      // MagiHuman specifies the output duration. Wan can follow the clip
      // setting or the voice, so keep the higher comparison as a forecast.
      const n = fixed ? Number(duration) : Math.max(Number(duration), Math.ceil(seconds));
      yield voice(model, seconds, n * cost, { resolution, duration }, { guess: !fixed && n > Math.ceil(seconds) });
    }
  }
}

function* drivingAudio(model) {
  const cost = rate(model.pricing.per_second_by_resolution["1080p"]);
  for (const resolution of options(model, "resolution")) for (const duration of options(model, "duration")) {
    for (const seconds of [null, 3, 5.1, 6, 11, 12.25]) {
      yield voice(model, seconds, seconds ? cost * Math.ceil(seconds) : null, { resolution, duration },
        { guess: !Number.isInteger(seconds) });
    }
  }
}

function* vibe(model) {
  for (const { value: resolution, label } of model.supported_parameters.parameters.resolution.options) {
    const cost = rate(Number(label?.match(/\(\$([\d.]+)\/second\)$/)?.[1]));
    // Reject a short track before rounding. Use the track even when an
    // imported graph has a stale duration from another model.
    for (const seconds of [null, 5, 9.99, 10, 10.01, 123.45, 359.9, 360, 360.01]) {
      const valid = seconds >= 10 && seconds <= 360;
      yield voice(model, seconds, valid ? cost * Math.ceil(seconds) : null, { resolution, duration: "5" });
    }
  }
}

function* fabric(model) {
  const p = model.pricing;
  for (const version of [undefined, ...options(model, "version"), "3.0"]) {
    const table = p.versions[version ?? p.default_version];
    for (const resolution of [undefined, ...options(model, "resolution")]) {
      const selected = resolution ?? table?.default_resolution;
      const price = table?.per_second_by_resolution[selected];
      for (const seconds of [0.5, 3, 3.1, 8.5, 120, 120.01, 300, 300.01]) {
        const valid = price && seconds <= table.maximum_duration;
        const amount = valid ? Math.max(table.minimum_billable_duration, Math.ceil(seconds)) * rate(price) : null;
        const fields = { resolution, modelOpts: version ? { version } : {} };
        yield voice(model, seconds, amount, fields, { tag: version ?? "default" });
      }
    }
  }
}

function* heygen(model) {
  const p = model.pricing;
  for (const [resolution, price] of Object.entries(p.per_second_by_resolution)) {
    for (const seconds of [0.1, 1, 5, 6.1, 8, 8.01, 9]) {
      const units = Math.max(Math.ceil(seconds), p.minimum_billable_duration);
      // The invoice follows the generated video. Here the voice is a proxy.
      yield voice(model, seconds, seconds <= p.maximum_input_audio_seconds ? units * rate(price) : null, { resolution }, { guess: true });
    }
  }
}

// A talking portrait can share a model with clip-only jobs. Check the
// saved selection and both directions of a whole JSON settings override.
function* modeChoice(model, key, clip, resolution, cost) {
  if (!options(model, key).includes(clip)) throw new Error("Missing mode " + model.id + "/" + clip);
  const fields = value => ({ resolution, modelOpts: { [key]: value } });
  yield voice(model, 5, null, fields(clip), { tag: "needs-clip" });
  for (const [saved, wired] of [[clip, "talking-avatar"], ["talking-avatar", clip]]) {
    const row = voice(model, 5, wired === clip ? null : 5 * cost, fields(saved), { guess: true, tag: "wired-" + wired });
    wire(row.graph, "opts", "modelOpts", JSON.stringify({ [key]: wired }));
    yield row;
  }
}

function* pruna(model) {
  for (const resolution of options(model, "resolution")) {
    const cost = rate(model.pricing.speed_per_second_by_resolution[resolution]);
    for (const seconds of [0.9, 1, 2.1, 5, 12, 15.1, 120, 180, 180.01, 181]) {
      const amount = seconds >= 1 && seconds <= 180 ? Math.ceil(seconds) * cost : null;
      yield voice(model, seconds, amount, { resolution, modelOpts: { generation_mode: "talking-avatar" } },
        { guess: !Number.isInteger(seconds) });
    }
    yield* modeChoice(model, "generation_mode", "lipsync", resolution, cost);
  }
}

// These four models already have separate source-clip and reference tests.
export function* sharedAvatar(model) {
  const p = model.pricing;
  if (p.talking_avatar_per_second_by_resolution) {
    for (const [resolution, price] of Object.entries(p.talking_avatar_per_second_by_resolution)) {
      for (const seconds of [1, 2, 3.1, 10, 44.1, 45, 46]) {
        const units = Math.max(p.minimum_billable_duration, Math.min(Math.ceil(seconds), p.maximum_billable_duration));
        yield voice(model, seconds, units * rate(price), { resolution, modelOpts: { mode: "talking-avatar" } });
      }
    }
  }
  const modes = p.talking_avatar ? ["video-edit", "video-extend"] : ["edit", "extend"];
  const cost = rate((p.talking_avatar?.per_second_by_resolution ?? p.talking_avatar_per_second_by_resolution)["720p"]);
  for (const mode of [...modes, "motion-control"]) {
    yield* modeChoice(model, "mode", mode, "720p", cost);
  }
}

// Static Text and Choice can supply WAV bytes directly. Reuse the
// independently calculated price but force the SDKs to measure the media.
// The selected Choice differs from its first item.
const staticVoices = new Map([
  ["pixverse/music-video/vibemv", [9.99, 10.01]],
  ["lightricks/ltx-2.5/fast", [3, 5.1]],
  ["lightricks/ltx-2.5/pro", [3, 5.1]],
  ["davinci-magihuman", [3, 8]],
  ["heygen/avatar-6", [8, 8.01]],
  ["heygen/avatar-6/turbo", [8, 8.01]],
  ["veed-fabric-1.0", [3.1, 120.01]],
  ["pruna-ai/p-video-2-pro/text-to-video", [0.9, 2.1]],
]);
export function* voiceWires(row, silence) {
  const { model, audioSeconds: seconds, graph } = row;
  if (!staticVoices.get(model.id)?.includes(seconds)) return;
  const f = graph.nodes.find(n => n.id === "v").fields;
  if (model.id.startsWith("lightricks/") && Number(f.duration) !== 6) return;
  if (model.id === "davinci-magihuman" && Number(f.duration) !== 5) return;
  if (model.id === "veed-fabric-1.0" && (f.resolution !== "720p" || !["1.0", "2.0"].includes(f.modelOpts.version))) return;
  const text = silence(seconds, 1000);
  for (const type of ["text", "choice"]) {
    const next = structuredClone(graph);
    const voice = next.nodes.find(n => n.id === "voice");
    voice.type = type;
    voice.fields = type === "text" ? { text } : { options: silence(1, 1000) + "\n" + text, selected: text };
    next.links.find(l => l.from.node === voice.id).from.port = "text";
    yield { ...row, id: row.id + "/via-" + type, graph: next };
  }
}

export const avatarJobs = new Map([
  ["bytedance-avatar-omni-human-1.5", perSecond],
  ["bytedance/omnihuman/v2", minimum],
  ["bytedance/seedance-2.5/talking-avatar", minimum],
  ["davinci-magihuman", selected],
  ["heygen/avatar-6", heygen],
  ["heygen/avatar-6/turbo", heygen],
  ["heygen/avatar-iv", minimum],
  ["heygen/avatar-v", minimum],
  ["infinitetalk", minimum],
  ["kling-v2-avatar-pro", perSecond],
  ["kling-v2-avatar-standard", perSecond],
  ["lightricks/ltx-2.5/fast", drivingAudio],
  ["lightricks/ltx-2.5/pro", drivingAudio],
  ["longcat-avatar", clamped],
  ["longcat-avatar-1.5", clamped],
  ["longcat-avatar-1.5/multi", clamped],
  ["longcat-avatar-1.6", clamped],
  ["minimax/h3-max/lip-sync/image-to-video", minimum],
  ["music-video-generator", clamped],
  ["pixverse/music-video/vibemv", vibe],
  ["pruna-ai/p-video-2-pro/text-to-video", pruna],
  ["pruna-ai/p-video/avatar", clamped],
  ["veed-fabric-1.0", fabric],
  ["wan-25", selected],
  ["wan-s2v", clamped],
]);

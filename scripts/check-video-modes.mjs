#!/usr/bin/env node
// Video models that do several jobs. A step offers the job it has inputs for, sends its files under the names the entry
// gives, shows the price of that job, and stops before anything is paid when an input is missing.
//   Avatar: the talking-avatar mode of models that also make plain clips.
//   Video edit: new lips for a clip, from a sound (P-Video 2 Pro).
//   Video edit: the video of a 3D layout rendered in the look of a picture (LTX-2.5 Upscale).
//   Text to Video and Video edit: background music (Copycat).
//   Text to Video and Image to Video: a list of shots in place of the prompt (Kling 3.0 Turbo).
//   Video edit: several keyframes, each with a time (LTX-2.5 Shot Edit). Image to Video: pictures between the first and the last (Kling 4.0).
// Offline: the editor's functions in node:vm, and play.html with its own senders and with the library, and a recording fetch.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { editorForSite } from "./lib/editor-runtime.mjs";
import { probeSite } from "./lib/probe-site.mjs";
import { loadEngine, calls, catalog, terminalNodeCheck } from "./play-engine.mjs";

const site = probeSite();
const { editorSource, editorVM, videoRules } = editorForSite(site);
const plain = (v) => JSON.parse(JSON.stringify(v ?? null));
const same = (got, want, msg) => assert.deepEqual(plain(got), want, msg);
const near = (got, want, msg) => assert.ok(Math.abs(got - want) < 1e-9, msg + ": " + got + ", not " + want);
const pick = (values, more = {}) => ({ type: "select", default: values[0], options: values.map((value) => ({ value, label: value })), ...more });
const job = (...values) => ({ showWhen: { generation_mode: values } });

// NanoGPT's entries of 2026-12-25, cut down to what decides a request.
const EVERY = ["text+image+video+audio", { audio_input: true, audio_generation: true }];
const LISTED = {
  "seedance-2.6": [...EVERY, { mode: pick(["auto", "text-to-video", "image-to-video", "reference-to-video", "video-edit", "video-extend", "motion-control", "talking-avatar"]), resolution: pick(["720p", "1080p", "4k"]),
    duration: pick(["4", "5", "6"], { default: "5" }), aspect_ratio: pick(["16:9", "9:16"]), generate_audio: { type: "switch", default: true }, output_format: pick(["mp4", "mov"]) },
  { per_second_by_resolution: { "720p": 0.38, "1080p": 0.95 }, talking_avatar: { per_second_by_resolution: { "720p": 0.46 }, billing: "max(4, ceil(audio))", max_duration: 120 } },
  "Generate 4 to 30 seconds of video with optional sound. Edit or animate clips up to 30 seconds, or animate a portrait with up to 120 seconds of audio."],
  "happy-wan": [...EVERY, { mode: { ...pick(["auto", "text-to-video", "image-to-video", "reference-to-video", "edit", "extend", "motion-control", "talking-avatar"]), type: "string" }, resolution: { ...pick(["480p", "720p", "1080p"], { default: "720p" }), type: "string" },
    duration: { type: "integer", min: 2, max: 45, default: 5 }, direction: { ...pick(["forward", "backward"]), type: "string", showWhen: { mode: ["extend"] } }, generate_audio: { type: "boolean", default: true, showWhen: { mode: ["auto", "extend"] } },
    imageUrl: { type: "string", aliases: ["image", "imageDataUrl"] }, videoUrl: { type: "string", aliases: ["video"] }, audioUrl: { type: "string", aliases: ["audio", "audioDataUrl"], description: "Required driving speech audio in talking-avatar (2–45s; longer audio trimmed to 45s)." }, reference_audios: { type: "array", max_items: 10 } },
  { per_second_by_resolution: { "480p": 0.05, "720p": 0.1 }, talking_avatar_per_second_by_resolution: { "480p": 0.05, "720p": 0.1 }, minimum_billable_duration: 2, maximum_billable_duration: 45, default_resolution: "720p" }],
  "p-video-2-pro": [...EVERY, { generation_mode: pick(["auto", "text-to-video", "image-to-video", "reference-to-video", "talking-avatar", "lipsync"]), mode: pick(["speed", "quality", "cost"], job("auto", "text-to-video", "image-to-video")),
    duration: pick(["5", "10", "15"], job("auto", "text-to-video", "image-to-video")), resolution: pick(["480p", "768p"], { default: "768p", ...job("auto", "text-to-video", "image-to-video", "talking-avatar") }),
    start_image: { type: "string", aliases: ["imageUrl", "imageDataUrl"], ...job("auto", "image-to-video") }, video: { type: "text", ...job("lipsync") }, audio: { type: "text", description: "Talking Avatar follows the supplied audio for 1–180 seconds; Lipsync dubs up to 60 seconds using the shorter video or audio input. Upload audio or provide a URL.", ...job("talking-avatar", "lipsync") },
    reference_audios: { type: "text", ...job("auto", "text-to-video", "image-to-video", "reference-to-video") },
    videos: { type: "array", max_items: 3, aliases: ["reference_videos", "videoUrl"] }, audios: { type: "array", max_items: 3, aliases: ["reference_audios", "audioUrl"] } },
  { speed_per_second_by_resolution: { "480p": 0.02, "768p": 0.035 }, quality_per_second_by_resolution: { "768p": 0.075 }, minimum_billable_duration: 5, maximum_billable_duration: 15, default_mode: "speed", default_resolution: "768p",
    lipsync: { unit: "USD/shorter_input_second", per_second: 0.025, minimum_billable_duration: 1, maximum_billable_duration: 60 } }],
  "kling-turbo": ["text+image", {}, { duration: pick(["3", "5", "7", "10"], { default: "5" }),
    multi_prompt: { type: "text", description: "Optional JSON array for multi-shot storyboards. Use either prompt or multi_prompt.", placeholder: '[{"prompt":"Shot 1","duration":"5"},{"prompt":"Shot 2","duration":"5"}]', default: "" } }, { per_second: 0.112 }],
  "kling-v30": ["text+image", {}, { duration: pick(["3", "5", "7", "10"], { default: "5" }), multi_prompt: { type: "text", description: "Optional JSON array for the multi_prompt field, useful for multi-shot or complex compositions.", default: "" } }, { per_second: 0.112 }],
  "shot-edit": ["video", { text_to_video: false }, { keyframes: { type: "array", required: true, max_items: 3, description: "Provide 1–3 objects with time in seconds and an image_url. Each time must map to a distinct source frame." } }, { unit: "input_video_second", per_second_by_input_short_side: { up_to_720: 0.12, up_to_1080: 0.17 }, minimum_billable_seconds: 1 }],
  "upscale": ["video", { text_to_video: false }, { mode: pick(["upscale", "reframe", "layout-to-render"]), resolution: pick(["720p", "1080p", "4k"], { default: "1080p", showWhen: { mode: ["upscale", "reframe"] } }),
    aspect_ratio: pick(["16:9", "9:16"], { showWhen: { mode: ["reframe"] } }), reference_image_url: { type: "string", required_when: { mode: "layout-to-render" }, description: "Layout to Render look reference. Use an HTTPS URL or a PNG, JPEG or WebP data URL." }, keyframes: { type: "array", max_items: 3, description: "Optional Layout to Render stills with image_url, time in seconds and optional strength from 0 to 1." } }, { unit: "input_video_second", per_second_by_output_resolution: { "1080p": 0.08, "4k": 0.3 },
    modes: { upscale: { unit: "input_video_second", per_second_by_output_resolution: { "1080p": 0.08, "4k": 0.3 } }, reframe: { unit: "input_video_second", per_second_by_output_resolution: { "720p": 0.1, "1080p": 0.2 }, maximum_seconds: 60 }, "layout-to-render": { unit: "output_video_second", per_second_by_output_short_side: { up_to_720: 0.15, up_to_1080: 0.2, up_to_1920: 0.3 }, minimum_billable_seconds: 1 } } }],
  "kling-4": [...EVERY, { mode: pick(["text-to-video", "image-to-video", "reference-to-video", "video-edit"], { default: "image-to-video" }), keyframes: { type: "array", max_items: 9, description: "Ordered middle JPEG/PNG frame URLs in image mode; start, end and middle frames share a 10-image limit." },
    reference_images: { type: "text", max_items: 10, description: "Reference/edit mode. Up to 10 images including the optional start frame." }, imageUrl: { type: "string", aliases: ["imageDataUrl"], description: "Required starting JPEG/PNG for image-to-video; optional first numbered image in reference mode." },
    lastImageUrl: { type: "string", description: "Optional ending JPEG/PNG in image or extend mode." } }, { per_second: 0.1727 }],
  "podcast": ["text", { image_to_video: false }, { background_music: { type: "string", label: "Background music URL (optional)", description: "Optional HTTPS URL linking directly to an audio file.", default: "" } }, { per_second: 0.1 }],
  "clone": ["text+video", { text_to_video: false }, { background_music: { type: "string", description: "Optional HTTPS URL linking directly to an audio file.", default: "" }, videoUrl: { type: "string", required: true } }, { per_second: 0.1 }],
  "longcat": ["image+audio", { audio_input: true, text_to_video: false }, { generation_mode: pick(["single", "multi"]), resolution: pick(["480p", "720p"]) }, { per_second_by_resolution: { "480p": 0.04, "720p": 0.08 } }],
};
catalog.video = Object.entries(LISTED).map(([id, [reads, can, parameters, pricing, description = ""]]) => ({ id, name: id, description, pricing, supported_parameters: { parameters },
  architecture: { modality: reads + "->video" }, capabilities: { text_to_video: true, image_to_video: reads.includes("image"), video_to_video: reads.includes("video"), ...can } }));

const SITE = "https://media.example.test/", PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", PNG2 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", WAV = "data:audio/wav;base64,UklGRg==";
const FILES = { pic: ["upload", "image", { image: PNG2 }], face: ["upload", "image", { image: PNG }], clip: ["vupload", "video", { video: SITE + "a.mp4", url: SITE + "a.mp4" }], mine: ["vupload", "video", { video: "data:video/mp4;base64,AAAA" }],
  song: ["aupload", "audio", { audio: SITE + "a.mp3", url: SITE + "a.mp3" }], voice: ["aupload", "audio", { audio: WAV }], long: ["music", "audio", { duration: "300" }], short: ["music", "audio", { duration: "3" }], made: ["tvideo", "video", { duration: "6.5" }],
  long20: ["text", "text", { text: '[{"prompt":"a cat","duration":"10"},{"prompt":"a dog","duration":"10"}]' }], shots: ["text", "text", { text: '```json\n[{"prompt":"a cat","duration":"3"},{"prompt":"a dog","duration":"4"}]\n```' }], untimed: ["text", "text", { text: '[{"prompt":"a cat"},{"prompt":"a dog","duration":"4"}]' }], words: ["text", "text", { text: "a cat, then a dog" }] };
const SHOTS = '[{"prompt":"a cat","duration":"3"},{"prompt":"a dog","duration":"4"}]';
// wires: "file > port"
const graphOf = (type, model, wires, fields = {}) => ({
  nodes: [{ id: "v", type, x: 0, y: 0, fields: { model, prompt: "walk", ...fields } }, ...wires.map((w, i) => { const [kind, , file] = FILES[w.split(" > ")[0]]; return { id: "s" + i, type: kind, x: 0, y: 0, fields: { ...file } }; })],
  links: wires.map((w, i) => { const [file, port] = w.split(" > "); return { id: "l" + i, from: { node: "s" + i, port: FILES[file][1] }, to: { node: "v", port } }; }) });

/* ---- the editor's card ---- */
const line = (name) => { const m = editorSource.match(new RegExp("^const " + name + "\\s*= [\\s\\S]*?;[ \\t]*(?://[^\\n]*)?$", "m")); if (!m) throw new Error("Missing editor constant " + name); return m[0]; };
const graph = { nodes: [], links: [] }, catalogs = {};
const NODE_TYPES = { tvideo: { modelKind: "video", modelFilter: "t2v" }, ivideo: { modelKind: "video", modelFilter: "i2v" }, vedit: { modelKind: "video", modelFilter: "v2v", keyframeInput: true }, lipsync: { modelKind: "video", modelFilter: "avatar" }, upload: {}, aupload: {}, vupload: {}, music: {}, text: {} };
const prices = editorSource.slice(editorSource.indexOf("function inputVideoSecondRate("), editorSource.indexOf("// chat: $ per 1M tokens"));
const globals = {
  graph, catalogs, NODE_TYPES, catItem: (kind, id) => catalogs[kind]?.find((m) => m.id === id) || null, byId: (id) => graph.nodes.find((n) => n.id === id), applyVideoQuotePricing: (id, p) => p, effectiveModelFields: (n) => E.withVideoJob(n, n.fields),
  withEffectiveModel: (n) => n, optNode: (n) => n.fields.optional === true, save() {}, plannedModel: (n) => n, wiresSetting: () => false, countsPictures: () => false, catalogFetchedAt: {}, inputVideoMeasuredSecs: () => null, openedLink: () => "", t: (s) => s, EST: { videoFps: 24, ttsChars: 400 },
};
const E = editorVM(["writtenText", "sureText", "normVideo", "avatarAudioMax", "passesFilter", "videoOptDefs", "videoFreetextSkip", "pruneModelOpts", "selOpts", "paramDef", "rangeDurOpts", "numRangeDim", "videoMultiplierDim", "videoLoraOn", "dimShape", "dimDefs", "sizeInShape",
  "videoSettingDefault", "videoDefaultFields", "videoAudioOn", "pickDur", "pickByRes", "pickObjByRes", "videoPriceFields", "pricingMultiplier", "avatarMeasuredSecs", "avatarAudioEstSeconds", "avatarClampSecs", "withVideoJob", "inputVideoFieldsForNode", "nodeUnitUsd", "livePrice", "missingRequiredPrompt", "recompactRefLinks", "compactInputSlots",
  "saveTalkMode", "asksListedJob", "unlistedKinds", "videoExtraPorts", "refreshKeyframeInput"], globals, ["esc", "VIDEO_OPT_NODES", "PRICE_OR_DIM_PARAM", "ASPECT_FALLBACK", "DURATION_FALLBACK", "dimNum", "_num", "portIdx", "REF_PORT_RE", "wiredStep", "shotsReplacePrompt"].map(line).join("\n") + "\n" + prices + "\n" + videoRules + "\nvar R = { videoPorts, videoPortCap, videoInputError, videoJsonList, shotsLength, plannedVideoInputs, AVATAR_AUDIO_SECS };");
catalogs.video = catalog.video.map(E.normVideo);
const on = (type, model, wires = [], fields) => { Object.assign(graph, graphOf(type, model, wires, fields)); return graph.nodes[0]; };
const shown = (type, model, opts) => Object.fromEntries([...E.dimDefs(type, model, { modelOpts: opts }).filter((d) => !d.hidden).map((d) => [d.f, d.options.map((o) => o[0]).join(" ")]), ...E.videoOptDefs(model, type, opts).map((d) => [d.key, d.type === "select" ? d.options.map((o) => o.value).join(" ") : d.type])]);
const ports = (type, model, opts) => Object.entries(globals.R.videoPorts(type, globals.catItem("video", model), opts)).map(([k, p]) => k + (p.cap ? " " + p.cap : "") + (p.required ? " !" : ""));

const listed = (filter) => catalogs.video.filter((m) => E.passesFilter(m, filter)).map((m) => m.id);
same(listed("avatar"), ["seedance-2.6", "happy-wan", "p-video-2-pro", "longcat"], "Avatar offers the models that can make a portrait talk");
assert.ok(!catalogs.video.some((m) => m.avatar && m.id !== "longcat"), "they are never its default");
same(shown("lipsync", "seedance-2.6"), { resolution: "720p", output_format: "mp4 mov" }, "no length, shape or sound to choose, and only the size that has a price");
same(shown("lipsync", "happy-wan").resolution, "480p 720p");
same(shown("tvideo", "seedance-2.6").resolution, "720p 1080p 4k", "the other steps keep every size");
same(catalogs.video.map((m) => m.audioMax), [120, 45, 180, ...Array(8).fill(null)], "the longest sound");
near(E.nodeUnitUsd(on("lipsync", "seedance-2.6", ["face > image", "long > audio"])), 120 * 0.46, "no more than the longest sound");
near(E.nodeUnitUsd(on("lipsync", "seedance-2.6", ["face > image", "short > audio"], { duration: "6", resolution: "1080p" })), 4 * 0.46, "four seconds at least, not the length left from another step");
near(E.nodeUnitUsd(on("lipsync", "happy-wan", ["face > image", "short > audio"], { resolution: "480p" })), 3 * 0.05, "the price of the mode");
near(E.nodeUnitUsd(on("lipsync", "p-video-2-pro", ["face > image", "short > audio"])), 3 * 0.035, "no price of its own: the rate of a clip");
near(E.nodeUnitUsd(on("tvideo", "seedance-2.6", [], { duration: "5" })), 5 * 0.38, "a plain clip costs what it did");
const staleAvatar = { duration: "8", resolution: "1080p", aspect: "9:16" };
{
  const reads = [], updates = [];
  const avatar = on("lipsync", "seedance-2.6", ["face > image", "voice > audio"], staleAvatar);
  const source = graph.nodes[2];
  source.fields.duration = "2";
  globals.cleanVoiceMediaSeconds = async (url, video) => { reads.push([url, video]); return url === WAV ? 8.15 : 3.5; };
  globals.refreshRunEstimate = () => updates.push(E.nodeUnitUsd(avatar));
  E.nodeUnitUsd(avatar);
  await Promise.resolve();
  near(updates[0], 9 * 0.46, "the uploaded voice overrides the saved duration before its first run");
  assert.equal(E.livePrice("video", avatar.fields, "avatar", avatar), "~$4.14/clip");
  source.out = { audio: WAV };
  source.fields = { audio: "blob:replacement" };
  E.nodeUnitUsd(avatar);
  await Promise.resolve();
  near(updates[1], 4 * 0.46, "the new recording has its own length and the four second minimum");
  source.fields = { url: SITE + "private.wav" };
  E.nodeUnitUsd(avatar);
  same(reads, [[WAV, false], ["blob:replacement", false]], "one metadata read per file, none for an unopened link");
}
// Measure what each estimate retains across replacements and late metadata.
{
  const pending = [], g = { nodes: [], links: [] };
  let repaints = 0;
  const env = {
    graph: g, $: () => null, refreshDemoGhosts: () => repaints++,
    cleanVoiceMediaSeconds: () => new Promise(resolve => pending.push(resolve)),
  };
  const quote = editorVM(["refreshRunEstimate", "avatarMeasuredSecs"], env,
    videoRules + "\nvar lengths = AVATAR_AUDIO_SECS, reads = AVATAR_AUDIO_READS;");
  const sample = "examples/voice.wav";
  env.lengths.set(sample, 6.5);
  function wire(urls) {
    g.nodes = urls.map((audio, id) => ({ id, type: "aupload", fields: { audio } }));
    g.links = g.nodes.map(({ id }) => ({ from: { node: id, port: "audio" }, to: { node: "v" + Math.floor(id / 2), port: id % 2 ? "audio2" : "audio" } }));
    for (let i = 0; i < urls.length / 2; i++) g.nodes.push({ id: "v" + i, type: "lipsync", fields: {} });
    quote.refreshRunEstimate();
    return urls.map(url => quote.avatarMeasuredSecs(url));
  }
  wire([WAV, WAV]);
  wire(["blob:replacement"]);
  wire([WAV]);
  assert.equal(pending.length, 3, "shared recordings need one read, reconnecting starts a fresh read");
  const before = repaints;
  pending.shift()(42);
  pending.shift()(3);
  await Promise.resolve();
  assert.equal(repaints, before, "neither old read can repaint or repopulate the cache");
  assert.equal(env.lengths.size, 1);
  pending.shift()(8.15);
  await Promise.resolve();
  same(wire([WAV]), [8.15], "only the fresh result is used");

  const voices = Array.from({ length: 128 }, (_, i) => "blob:voice-" + i);
  wire(voices);
  wire(voices);
  assert.equal(pending.length, voices.length);
  pending.splice(0).forEach((resolve, i) => resolve(i || null));
  await Promise.resolve();
  same(wire(voices), voices.map((_, i) => i || null), "keep both voices of every active step");
  assert.equal(pending.length, 0, "a repaint never starts another read, even on failure");
  wire([]);
  assert.equal(env.reads.size, 0, "removing the wires releases failed reads too");
  same([...env.lengths], [[sample, 6.5]], "only the bundled sample survives a graph change");
}
// Older downloads pin generateAudio. Show the switch the catalog lists and leave the saved fields alone.
for (const flag of [true, false]) {
  const modelOpts = { generateAudio: flag, obsolete: 1 }, clip = on("tvideo", "seedance-2.6", [], { modelOpts });
  E.pruneModelOpts(modelOpts, clip.type, clip.fields.model);
  same(E.withVideoJob(clip, clip.fields, {}).modelOpts, { generate_audio: flag }, "the listed sound switch reflects a saved value");
  same(modelOpts, { generateAudio: flag }, "opening the graph keeps the saved spelling while pruning unknown settings");
}
const bothAudio = { generateAudio: true, generate_audio: false };
E.pruneModelOpts(bothAudio, "tvideo", "seedance-2.6");
same(bothAudio, { generate_audio: false }, "the declared switch wins when both spellings are present");
// The mode is saved with the model. A run without the list of models waits for it, and stops when it doesn't come.
const saved = (model, modelOpts) => { const f = { model, modelOpts }; if (modelOpts) E.pruneModelOpts(modelOpts, "lipsync", model); E.saveTalkMode(f); return f.modelOpts ?? null; };
same(["seedance-2.6", "happy-wan", "p-video-2-pro", "longcat"].map((model) => saved(model)), [{ mode: "talking-avatar" }, { mode: "talking-avatar" }, { generation_mode: "talking-avatar" }, null], "the card saves the mode of the model that is picked");
same([saved("p-video-2-pro", { mode: "talking-avatar", seed: 1 }), saved("longcat", { mode: "talking-avatar" }), saved("happy-wan", { mode: "auto" }), saved("seedance-2.6", { mode: "video-edit" })],
  [{ generation_mode: "talking-avatar" }, {}, { mode: "talking-avatar" }, { mode: "video-edit" }], "it goes with the model, and never hides a job that stops the run");
{
  const list = catalogs.video, asks = (type, model, modelOpts) => E.unlistedKinds([on(type, model, [], { modelOpts }).id]);
  catalogs.video = null;
  same([asks("lipsync", "new-model", { mode: "talking-avatar" }), asks("lipsync", "alibaba/happy-wan"), asks("lipsync", "bytedance/seedance-2.6-flash"), asks("lipsync", "pruna-ai/p-video-2-pro/text-to-video"),
    asks("vedit", "p-video-2-pro", { generation_mode: "lipsync" }), asks("vedit", "upscale", { mode: "layout-to-render" })], Array(6).fill(["video"]), "such a run waits for the list of models");
  same([asks("lipsync", "longcat", { generation_mode: "single" }), asks("vedit", "upscale"), asks("tvideo", "alibaba/happy-wan")], [[], [], []], "and no other one does");
  const known = globals.plannedModel;
  globals.plannedModel = ()=> null; // a writer will choose the model after preflight
  for(const type of ["tvideo","ivideo","vedit","lipsync"]){
    same(asks(type, "other"), ["video"], type+" waits for the list before paying a model writer");
    same(E.unlistedKinds(["v"], E.asksListedJob), [], type+" a failed list alone cannot rule out a dynamic model");
  }
  catalogs.video = list;
  same(asks("tvideo", "other"), [], "an existing list needs no preflight fetch for a model writer");
  globals.plannedModel = known;
  same(asks("lipsync", "happy-wan", { mode: "talking-avatar" }), [], "not once the model is listed");
  assert.match(editorSource, /unlistedKinds\(ids, asksListedJob\)\.length \? \{ text:t\(NO_VIDEO_LIST\) \}/, "without the list, Run says so and sends nothing");
}
// New lips for a clip: a sound is needed, and there is nothing else to choose.
const DUB = { modelOpts: { generation_mode: "lipsync" } };
same(shown("vedit", "p-video-2-pro", DUB.modelOpts), { generation_mode: "auto reference-to-video lipsync", mode: "speed quality cost" }, "Video edit offers the mode");
same(E.dimDefs("vedit", "p-video-2-pro", DUB), [], "it has no length or size");
same(E.dimDefs("vedit", "p-video-2-pro", {}).map((d) => d.f), ["resolution", "duration"], "the other modes keep theirs");
near(E.nodeUnitUsd(on("vedit", "p-video-2-pro", ["clip > video", "short > audio"], DUB)), 3 * 0.025, "the sound's length");
near(E.nodeUnitUsd(on("vedit", "p-video-2-pro", ["clip > video", "long > audio"], DUB)), 60 * 0.025, "no more than a minute");
near(E.nodeUnitUsd(on("vedit", "p-video-2-pro", ["made > video", "long > audio"], DUB)), 7 * 0.025, "the shorter of the two, in whole seconds");
// A list of shots takes the place of the prompt, and is as long as its shots.
for (const step of ["tvideo", "ivideo"]) same(ports(step, "kling-turbo"), ["multi_prompt"], "both steps take the list");
near(E.nodeUnitUsd(on("tvideo", "kling-turbo", ["shots > multi_prompt"], { duration: "5" })), 7 * 0.112, "the price of all the shots");
same(["kling-turbo", "kling-v30"].map((model) => E.missingRequiredPrompt(on("tvideo", model, ["shots > multi_prompt"], { prompt: "" }))), ["", "prompt"], "Run asks for no prompt that isn't sent");
near(E.nodeUnitUsd(on("tvideo", "kling-turbo", ["untimed > multi_prompt"], { duration: "5" })), 5 * 0.112, "a shot without a length: the step's own length");
near(E.nodeUnitUsd(on("tvideo", "kling-v30", ["shots > multi_prompt"], { duration: "5" })), 5 * 0.112, "a list beside the prompt changes nothing");
const beside = (model, src) => globals.R.shotsLength("tvideo", globals.catItem("video", model), {}, src), typed = (text) => ({ type: "text", fields: { text } });
same(beside("kling-turbo", typed(SHOTS)), { secs: "7", bad: false, text: "The shots set the length: 7 s." }, "the card says who sets the length");
same(beside("kling-turbo", typed(SHOTS.replace('"4"', '"3"'))), { secs: "6", bad: true, text: "The shots add up to 6 s. This model makes clips of 3, 5, 7, 10 s. Change their durations." }, "and when there is no clip of that length");
same(beside("kling-turbo", { type: "llm", fields: {} }), { text: "If the shots have durations of their own, those set the length." }, "a list that still has to be written");
same([beside("kling-turbo", typed(FILES.untimed[2].text)), beside("kling-v30", typed(SHOTS)), beside("kling-turbo", undefined)], [null, null, null], "otherwise the length on the card counts");
// Pictures at moments of the clip.
for (const first of ["ref", "ref1"]) {
  const refs = on("tvideo", "kling-4", ["face > " + first, "pic > ref3"]);
  E.recompactRefLinks(refs);
  same(graph.links.map((l) => l.to.port), [first, "ref2"], "close gaps without changing the saved first reference port");
}
same(ports("vedit", "shot-edit"), ["keyframe 3 !"], "as many keyframes as the entry allows, and one at least");
same([ports("vedit", "upscale"), ports("vedit", "upscale", { mode: "layout-to-render" })], [["keyframe 1"], ["keyframe 3", "look !"]], "more than one only in the mode that uses them");
same([ports("vedit", "kling-4").includes("keyframe 9"), ports("ivideo", "kling-4").filter((p) => /middle|end/.test(p)), ports("ivideo", "kling-4", { mode: "reference-to-video" }).filter((p) => /middle/.test(p)), ports("tvideo", "kling-4").filter((p) => /middle/.test(p))],
  [false, ["endframe", "middle 8"], [], []], "ordered pictures have no time: they go between a first and a last one, which take two of the ten places");
near(E.nodeUnitUsd(on("vedit", "shot-edit", ["made > video", "pic > keyframe"])), 7 * 0.17, "a price by the size of the clip counts on 1080p, for every started second");
const moved = on("vedit", "shot-edit", ["clip > video", "pic > keyframe2", "face > keyframe3"], { keyframeTime: 1, keyframeTime2: 2, keyframeTime3: 3 });
E.recompactRefLinks(moved);
same([graph.links.map((l) => l.to.port), Object.entries(moved.fields).filter(([k]) => /^key/.test(k))], [["video", "keyframe", "keyframe2"], [["keyframeTime", 2], ["keyframeTime2", 3]]], "a keyframe that moves up takes its time along");
const times = { innerHTML: "", querySelectorAll: () => [] };
moved.el = { querySelector: () => times };
E.refreshKeyframeInput(moved);
same([...times.innerHTML.matchAll(/<input [^>]*aria-label="([^"]*)"[^>]* value="([^"]*)"/g)].map((m) => m.slice(1)), [["keyframe at (seconds)", "2"], ["keyframe 2 at (seconds)", "3"]], "a time box for each, with a name that a screen reader can say");
same([ports("tvideo", "podcast"), ports("vedit", "clone"), ports("tvideo", "kling-turbo").includes("background_music")], [["background_music"], ["background_music"], false], "music for the models that list it, and never a must");
// A 3D layout in the look of a picture.
const LAYOUT = { modelOpts: { mode: "layout-to-render" } };
same(shown("vedit", "upscale", LAYOUT.modelOpts), { mode: "upscale reframe layout-to-render" }, "Video edit offers the mode, which has no size to choose");
near(E.nodeUnitUsd(on("vedit", "upscale", ["made > video", "pic > look"], { ...LAYOUT, resolution: "4k" })), 7 * 0.2, "its own rate, for every started second");
near(E.nodeUnitUsd(on("vedit", "upscale", ["made > video"], { resolution: "4k" })), 6.5 * 0.3, "the first mode costs what it did");
near(E.nodeUnitUsd(on("vedit", "upscale", ["made > video"], { resolution: "1080p", modelOpts: { mode: "reframe" } })), 6.5 * 0.2, "every other mode has its own price too");
// Some Avatar models also generate ordinary clips. Their audio job can bill
// the selected clip, a different size, or a bounded, rounded-up track.
const ltxFast = "lightricks/ltx-2.5/fast", ltxPro = "lightricks/ltx-2.5/pro", vibe = "pixverse/music-video/vibemv";
const avatarRow = (id, parameters, pricing) => {
  const m = { id, name: id, architecture: { modality: "image+audio->video" }, capabilities: { audio_input: true, image_to_video: true },
    supported_parameters: { parameters }, pricing };
  catalog.video.push(m);
  catalogs.video.push(E.normVideo(m));
};
const addAvatar = (id, duration, rates) => avatarRow(id, { resolution: pick(["720p", "1080p"]), duration },
  { currency: "USD", per_second_by_resolution: { "720p": rates[0], "1080p": rates[1] } });
addAvatar("pixverse-v7", { type: "number", min: 3, max: 60, step: 1, default: 5 }, [0.08, 0.16]);
addAvatar("wan-25", pick(["5", "10"]), [0.12, 0.18]);
addAvatar("davinci-magihuman", pick(["5", "6", "7", "8", "9", "10"]), [0.04, 0.06]);
addAvatar(ltxFast, pick(["6", "8", "10"]), [0.10, 0.14]);
addAvatar(ltxPro, pick(["6", "8", "10"]), [0.12, 0.17]);
avatarRow(vibe, { resolution: { default: "720p", options: [{ value: "720p" }, { value: "1080p", label: "1080p ($0.09/second)" }] }, audio_url: { required: true } },
  { currency: "USD", minimum: .6, per_second_by_resolution: { "720p": .06, "1080p": .09 } });
const fabric = "veed-fabric-1.0", heygen = "heygen/avatar-6", pruna = "pruna-ai/p-video-2-pro/text-to-video";
const version = pick(["1.0", "2.0"]), resolution = pick(["480p", "720p", "1080p", "2k"]);
const versions = {
  "1.0": { default_resolution: "480p", minimum_billable_duration: 3, maximum_duration: 120, per_second_by_resolution: { "480p": .10, "720p": .20 } },
  "2.0": { default_resolution: "720p", minimum_billable_duration: 3, maximum_duration: 300, per_second_by_resolution: { "720p": .12, "1080p": .18, "2k": .30 } },
};
avatarRow(fabric, { version, resolution }, { ...versions["1.0"], unit: "USD/input_audio_second", versions, default_version: "1.0" });
for (const [id, rate] of [[heygen, .1], [heygen + "/turbo", .05]])
  avatarRow(id, { resolution: pick(["1080p", "2k"]) }, { unit: "generated_video_second", maximum_input_audio_seconds: 8, per_second_by_resolution: { "1080p": rate, "2k": .2 } });
avatarRow(pruna, LISTED["p-video-2-pro"][2], LISTED["p-video-2-pro"][3]);
const v2 = { version: "2.0" }, v1 = { version: "1.0" };
const trackCases = [
  ["pixverse-v7", 3, "5", 0.40], ["pixverse-v7", 5.15, "5", 0.48], ["pixverse-v7", 3, "6.5", 0.40],
  ["wan-25", 3, "10", 1.20], ["wan-25", 8.15, "5", 1.08], ["wan-25", 3, "9", 0.60],
  ["davinci-magihuman", 3, undefined, 0.20], ["davinci-magihuman", 18.02, "9", 0.36],
  [ltxFast, 3, "10", 0.42], [ltxPro, 3.1, "6", 0.68], [ltxFast, undefined, "6", null],
  [vibe, 9.99, undefined, null], [vibe, 10, undefined, 0.60], [vibe, 10.01, undefined, 0.99, "1080p"],
  [vibe, 360, undefined, 21.60], [vibe, 360.01, undefined, null], [vibe, undefined, undefined, null],
  [fabric, .2, null, .30, ""], [fabric, 120, null, 24], [fabric, 120.01, null, null],
  [fabric, 3.1, null, .48, "", v2], [fabric, 3.1, null, .48, "8k", v2], [fabric, 300, null, 90, "2k", v2],
  [fabric, 300.01, null, null, "2k", v2], [fabric, 4, null, .72, "", { ...v2, resolution: "1080p" }],
  [fabric, 4, null, .48, "720p", { ...v2, resolution: "480p" }], [fabric, undefined, null, null, "", v2],
  [fabric, 4, null, null, "1080p", v1], [fabric, 4, null, null, "480p", v2], [fabric, 4, null, null, "", { version: "3.0" }],
  [heygen, 8, null, .8, "1080p"], [heygen, 8.01, null, null, "1080p"], [heygen + "/turbo", 8.01, null, null, "1080p"],
  [pruna, .99, null, null, "768p"], [pruna, 180.01, null, null, "768p"],
  ["seedance-2.6", 6, null, null, "720p", { mode: "video-edit" }], [pruna, 4, null, null, "768p", { generation_mode: "lipsync" }],
].map(([model, seconds, duration, want, resolution = "720p", modelOpts], i) => {
  const file = "track" + i;
  FILES[file] = ["aupload", "audio", { ...FILES.song[2], duration: seconds }];
  const args = ["lipsync", model, ["face > image", file + " > audio"], { duration, resolution, modelOpts }];
  const check = (got) => {
    const label = model + " with " + seconds + "s track and " + duration + "s selected";
    if (want === null) assert.equal(got, null, label);
    else near(got, want, label);
  };
  const n = on(...args);
  check(E.nodeUnitUsd(n));
  assert.equal(E.livePrice("video", n.fields, "avatar", n), want == null ? "Video price unavailable" : "~$" + want.toFixed(2) + "/clip");
  return { args, check };
});
// A missing recording differs from one connected before its length is known.
// These are the three Avatar jobs that accept two separate voices.
const speakers = [
  ["longcat-avatar-1.5/multi"], ["longcat-avatar-1.6", "generation_mode", "multi"], ["infinitetalk", "people", "two"],
];
const left = SITE + "left.wav", right = SITE + "right.wav", savedPair = { left_audio: left, right_audio: right };
FILES.left = ["aupload", "audio", { audio: left, url: left, duration: 6 }];
FILES.right = ["aupload", "audio", { audio: right, url: right, duration: 8 }];
FILES.blankVoice = ["aupload", "audio", { optional: true }];
FILES.blankWords = ["text", "text", { text: " " }];
FILES.blankChoice = ["choice", "text", { options: "" }];
const first = "left > audio", second = "right > audio2";
const speakerJob = (id, modelOpts, ...wires) => ["lipsync", id, ["face > image", ...wires], { resolution: "720p", modelOpts }];
const voiceCases = [];
for (const [id, key, multi] of speakers) {
  const voice = { type: "string", ...(key === "generation_mode" && { showWhen: { [key]: multi } }) };
  avatarRow(id, { left_audio: voice, right_audio: voice, resolution: pick(["480p", "720p"]),
    ...(key && { [key]: pick(["single", multi]) }) }, id === "infinitetalk" ? { minimum: .09 } : { per_second_by_resolution: { "480p": .04, "720p": .08 } });
  const pair = key ? { [key]: multi } : {}, price = seconds => id === "infinitetalk" ? .09 : seconds * .08;
  const imported = { ...pair, ...savedPair };
  E.pruneModelOpts(imported, "lipsync", id);
  same(imported, { ...pair, ...savedPair }, "import keeps a saved voice pair");
  const check = (opts, ...wires) => {
    const n = on(...speakerJob(id, opts, ...wires)), it = globals.catItem("video", id);
    const inp = globals.R.plannedVideoInputs(n, it, graph.links.map(l => l.to.port), graph.links, globals.byId);
    return globals.R.videoInputError(n.type, it, opts, inp, "", id, n.fields);
  };
  assert.match(check(pair, second), /needs “audio”/);
  assert.match(check(pair, first, "blankVoice > audio2"), /right voice/);
  assert.match(check({ ...pair, right_audio: right }, first), /right voice/);
  assert.equal(check(imported, first), "");
  assert.equal(check(pair, first, second), "");
  const quote = (want, opts, ...wires) => {
    const args = speakerJob(id, opts, ...wires);
    const check = got => want == null ? assert.equal(got, null, JSON.stringify(args)) : near(got, price(want), JSON.stringify(args));
    voiceCases.push({ args, check });
    const n = on(...args);
    check(E.nodeUnitUsd(n));
    if (!want) assert.equal(E.livePrice("video", n.fields, "avatar", n), "Video price unavailable");
  };
  quote(8, pair, first, second);
  quote(14, { ...pair, order: "left_right" }, first, second);
  quote(6, { ...pair, ...savedPair }, first);
  quote(6, pair, first, "song > audio2");
  quote(null, pair, first);
  quote(null, pair, second);
  quote(null, pair);
  quote(null, { ...pair, ...savedPair });
  quote(null, { ...pair, right_audio: right }, first);
  quote(null, pair, first, "blankVoice > audio2");
  quote(null, pair, "blankWords > audio", second);
  quote(null, pair, first, "blankChoice > audio2");
  if (key) {
    quote(6, { [key]: "single" }, first);
    quote(null, { [key]: "single" }, first, second);
    quote(null, { [key]: "single" });
  }
}
// A maximum on the generated clip does not disallow a longer recording.
// A separate limit on the input itself must still be respected.
function checkClipLimit(maximum) {
  const pricing = { maximum_billable_duration: 64 };
  const clip = { id: "longcat-avatar-1.6", pricing, description: "Clips are limited to 64 seconds; longer audio is trimmed." };
  assert.equal(maximum(clip), null, "the provider trims the output");
  assert.equal(maximum({ ...clip, pricing: { ...pricing, maximum_input_audio_seconds: 64 } }), 64);
  assert.equal(maximum({ ...clip, pricing: { maximum_billable_duration: 120 } }), 64);
  assert.equal(maximum({ ...clip, description: "Audio is limited to 64 seconds." }), 64);
  assert.equal(maximum({ ...clip, description: "Audio is limited to 64 seconds.", pricing: { ...pricing, billing: "Longer audio is trimmed." } }), null);
  assert.equal(maximum({ ...clip, supported_parameters: { parameters: { audio: { description: "Audio up to 72 seconds." } } } }), 72);
  assert.equal(maximum({ ...clip, description: clip.description + " Input audio can last up to 80 seconds." }), 80);
  assert.equal(maximum({ ...clip, description: "Clips are limited to 64 seconds; longer audio is trimmed, input up to 80 seconds." }), 80);
}
checkClipLimit(E.avatarAudioMax);
// A measured inline recording is available on a Text or Choice wire before the run.
const held = "data:audio/wav;base64,UklGRgAA";
FILES.inline = ["text", "text", { text: held }];
FILES.choice = ["choice", "text", { options: "https://media.example.test/unopened.wav\n" + held, selected: held }];
FILES.firstVersion = ["text", "text", { text: "1.0" }];
FILES.secondVersion = ["text", "text", { text: "2.0" }];
FILES.talk = ["text", "text", { text: '{"mode":"talking-avatar"}' }];
FILES.edit = ["text", "text", { text: '{"mode":"video-edit"}' }];
const inline = (file, modelOpts) => ["lipsync", fabric, ["face > image", file + " > audio"], { modelOpts }];
globals.R.AVATAR_AUDIO_SECS.set(held, 121);
const clipped = "longcat-avatar-1.6", bothPeople = { generation_mode: "multi" };
const heldVoices = [speakerJob(clipped, bothPeople, "inline > audio", second), speakerJob(clipped, bothPeople, first, "choice > audio2")];
for (const args of heldVoices) {
  const n = on(...args), it = { ...globals.catItem("video", clipped), audioMax: 64 };
  const inputs = globals.R.plannedVideoInputs(n, it, ["image", "audio", "audio2"], graph.links, globals.byId);
  assert.match(globals.R.videoInputError(n.type, it, bothPeople, inputs, "", "", n.fields), /takes up to 64 s/);
}
for (const file of ["inline", "choice"]) {
  near(E.nodeUnitUsd(on(...inline(file, v2))), 14.52, "the selected inline track can run on Fabric v2");
  const n = on(...inline(file, v1)), entry = globals.catItem("video", fabric);
  const inputs = globals.R.plannedVideoInputs(n, entry, ["image", "audio"], graph.links, globals.byId);
  assert.match(globals.R.videoInputError(n.type, entry, v1, inputs, "", "", n.fields), /takes up to 120 s/);
}
// A pending writer can pick a longer version, but cannot fit a track
// beyond the largest declared limit. An incomplete table proves no cap.
FILES.writer = ["llm", "text", { model: "writer", prompt: "Choose a version." }];
for (const port of ["modelOpts.version", "modelOpts"]) {
  const pending = on("lipsync", fabric, ["face > image", "inline > audio", "writer > " + port], { modelOpts: {} });
  const entry = globals.catItem("video", fabric);
  const problem = (terms) => {
    const it = { ...entry, pricing: { ...entry.pricing, versions: terms } };
    const inputs = globals.R.plannedVideoInputs(pending, it, ["image", "audio", port], graph.links, globals.byId);
    return globals.R.videoInputError(pending.type, it, {}, inputs, "", "", pending.fields);
  };
  assert.equal(problem(versions), "", port + " may choose a longer version");
  globals.R.AVATAR_AUDIO_SECS.set(held, 301);
  assert.match(problem(versions), /takes up to 300 s/);
  for (const max of [undefined, 0, "300", Infinity])
    assert.equal(problem({ ...versions, "2.0": { ...versions["2.0"], maximum_duration: max } }), "", port + " incomplete limit");
  globals.R.AVATAR_AUDIO_SECS.set(held, 121);
}
// A changed or contradictory declaration cannot justify the familiar price.
const terms = globals.catItem("video", fabric).pricing, original = terms.per_second_by_resolution;
terms.per_second_by_resolution = { ...original, "720p": .15 };
assert.equal(E.nodeUnitUsd(on(...inline("choice", v2))), null, "conflicting Fabric rates");
terms.per_second_by_resolution = original;
const tier = globals.catItem("video", vibe).params.resolution.options[1], label = tier.label;
tier.label = "1080p ($0.12/second)";
assert.equal(E.nodeUnitUsd(on("lipsync", vibe, ["inline > audio"], { resolution: "1080p" })), null, "a changed track rate");
tier.label = label;
console.log("ok the editor offers the job, its settings and its price");

/* ---- an app, with its own senders and with the library ---- */
const player = readFileSync(join(site, "play.html"), "utf8");
const bundle = /<script id="njs-engine"[^>]*>\n([\s\S]*?)\n<\/script>/.exec(player), win = {};
new Function("window", bundle[1])(win);

// The CLI understands talking portraits and shots. Its catalog decides
// whether a list of shots replaces the prompt or accompanies it.
const hidden = terminalNodeCheck(player);
const named = (model, options) => {
  const g = graphOf("lipsync", model, ["words > model", "face > image", "song > audio"]);
  if (options.includes("\n")) {
    g.nodes[1].type = "choice";
    g.nodes[1].fields = { options };
  } else g.nodes[1].fields.text = options;
  return g;
};
for (const g of [
  graphOf("lipsync", "happy-wan", ["face > image", "song > audio"]),
  graphOf("lipsync", "longcat", ["face > image", "song > audio"]),
  named("longcat", "longcat\nhappy-wan"), named("longcat", "longcat"),
  graphOf("tvideo", "kling-turbo", ["shots > multi_prompt"], { prompt: "" }),
  graphOf("tvideo", "kling-v30", ["shots > multi_prompt"]),
]) {
  const { type, fields: { model } } = g.nodes[0], cli = win.NanoodleEngine.materialize(g);
  assert.equal(hidden(...g.nodes), false, "the CLI offers " + model);
  same(cli.issues, [], "the CLI recognizes the inputs of " + model);
  same(cli.links, g.links, "the CLI keeps the wires of " + model);
  if (type === "tvideo") {
    const prompt = win.NanoodleEngine.deriveInputs(cli, catalog).find(i => i.nodeId === "v" && i.field === "prompt");
    assert.equal(prompt.optional, model === "kling-turbo", "the CLI knows when shots replace the prompt");
  }
}
assert.ok(hidden({ type: "future-video-job" }), "an unknown video job has no terminal command");

for (const library of [false, true]) {
  const by = library ? "library" : "built-in";
  let speakerReply;
  const start = () => loadEngine((ctx) => {
    const record = ctx.fetch;
    ctx.fetch = async (url, options) => {
      const response = await record(url, options);
      if (speakerReply && /chat\/completions/.test(url)) {
        const answer = { choices: [{ message: { content: JSON.stringify(speakerReply) } }] };
        response.json = async () => answer;
        response.text = async () => JSON.stringify(answer);
      }
      return response;
    };
    ctx.localStorage = ctx.sessionStorage = { getItem: (k) => k === "ngpt_key" ? "test-api-key" : k === "njs_engine" ? (library ? "1" : "0") : null, setItem() {}, removeItem() {} };
    if (library) ctx.NanoodleEngine = win.NanoodleEngine;
  }, { site, prepareRuntime: (code) => code.replace("return { mount, runGraph,", `return {
    async usd(data, repaint){
      const was = STATE; STATE = { graph:data };
      try { return await (repaint ? refreshRunCost() : nodeUnitUsdPlay(data.nodes[0])); }
      finally { STATE = was; }
    }, avatarAudioMax, AVATAR_AUDIO_SECS, AVATAR_AUDIO_READS, OPENED_LINKS, modelSuits, mount, runGraph,`) });
  let app = start();
  checkClipLimit(app.avatarAudioMax);
  for (const model of ["kling-turbo", "kling-v30"]) {
    const g = graphOf("tvideo", model, ["shots > multi_prompt"], { prompt: "" });
    const command = await app.terminalMedia(g, true);
    assert.equal(command.shots.has("v"), model === "kling-turbo", by + " omits the CLI prompt only for replacement shots");
  }
  const run = async (...a) => {
    const said = []; calls.length = 0;
    await app.runGraph(app.materialize(graphOf(...a)), { onStatus: (id, status, message) => { if (status === "error") said.push(message); } }).catch((e) => said.push(e.message));
    return { said: said.join(" | "), body: calls.find((c) => /generate-video/.test(c.url))?.body };
  };
  const sends = async (what, args, want) => { const r = await run(...args); same(r.body && Object.fromEntries(Object.entries(r.body).sort()), Object.fromEntries(Object.entries(want).sort()), by + " " + what + ": " + r.said); };
  const stops = async (what, args, words) => { const r = await run(...args); assert.ok(!r.body && r.said.includes(words), by + " " + what + ": " + JSON.stringify(r)); };
  const usd = (...a) => app.usd(app.materialize(graphOf(...a)));
  for (const { args, check } of [...trackCases, ...voiceCases]) check(await usd(...args));
  for (const [id, key, multi] of speakers.slice(1)) {
    for (const port of ["modelOpts", "modelOpts." + key]) {
      const job = speakerJob(id, { [key]: "single" }, first, "writer > " + port);
      assert.equal(await usd(...job), null, by + " waits for an unknown speaker count");
    }
    for (const value of ["single", multi]) {
      const opposite = value === "single" ? multi : "single";
      const price = id === "infinitetalk" ? .09 : value === "single" ? .48 : .64;
      for (const subwire of [false, true]) {
        FILES.whole = ["text", "text", { text: JSON.stringify({ [key]: subwire ? opposite : value }) }];
        FILES.selector = ["text", "text", { text: value }];
        const args = speakerJob(id, { [key]: opposite }, first, "whole > modelOpts", ...(subwire ? ["selector > modelOpts." + key] : []));
        const two = args.slice();
        two[2] = [...args[2], second];
        near(await usd(...(value === "single" ? args : two)), price, by + " uses the wired speaker count");
        assert.equal(await usd(...(value === "single" ? two : args)), null, by + " withholds a mismatched speaker quote");
      }
    }
  }
  const beforeWriter = async (args, reason = /right voice|needs “audio”/) => {
    const graph = graphOf(...args), errors = [];
    graph.nodes.unshift({ id: "writer", type: "llm", fields: { model: "writer", prompt: "Write about a street." } });
    calls.length = 0;
    await app.runGraph(app.materialize(graph), { onStatus: (_id, state, note) => { if (state === "error") errors.push(note); } }).catch(e => errors.push(e.message));
    assert.match(errors.join(" "), reason, by + " checks both voices " + JSON.stringify(args));
    assert.equal(calls.some(c => c.body), false, by + " no paid step before checking both voices");
  };
  for (const [model, key, two] of speakers) {
    const pair = key ? { [key]: two } : {}, job = (opts, ...wires) => speakerJob(model, opts, ...wires);
    const body = { model, prompt: "walk", resolution: "720p", imageDataUrl: PNG, ...pair, ...savedPair };
    await sends("both voices", job(pair, first, second), body);
    await sends("a saved pair and primary", job({ ...pair, ...savedPair }, "song > audio"), { ...body, audioUrl: SITE + "a.mp3" });
    await beforeWriter(job(pair, second));
    await beforeWriter(job(pair, first, "blankVoice > audio2"));
    await beforeWriter(job(pair, "blankWords > audio", second));
    await beforeWriter(job({ ...pair, right_audio: right }, first));
    if (!key) continue;
    const single = { [key]: "single" }, selector = "selector > modelOpts." + key;
    FILES.selector = ["text", "text", { text: "single" }];
    await beforeWriter(job(pair, first, second, "writer > modelOpts", selector));
    FILES.selector[2].text = two;
    FILES.whole = ["text", "text", { text: JSON.stringify(single) }];
    await beforeWriter(job(single, first, "whole > modelOpts", selector));
    await sends("individual selection overrides JSON", job(single, first, second, "whole > modelOpts", selector), body);
    speakerReply = pair;
    await sends("the writer chooses both voices", job(single, first, second, "writer > modelOpts"), body);
    await stops("a required second voice after the writer", job(single, first, "writer > modelOpts"), "right voice");
    speakerReply = savedPair;
    await sends("the writer supplies a saved pair", job(single, "song > audio", "writer > modelOpts", selector),
      { ...body, audioUrl: SITE + "a.mp3" });
    speakerReply = null;
  }
  const modePrice = (saved, wire) => usd("lipsync", "seedance-2.6", ["face > image", "short > audio", wire + " > modelOpts"], { modelOpts: { mode: saved } });
  near(await modePrice("video-edit", "talk"), 4 * .46, by + " a known whole wire can fix an incompatible job");
  assert.equal(await modePrice("talking-avatar", "edit"), null, by + " a known whole wire can select an incompatible job");
  const fabricJob = (modelOpts, resolution) => ["lipsync", fabric, ["face > image", "song > audio"], { modelOpts, resolution }];
  app.AVATAR_AUDIO_SECS.set(held, 121);
  const clipRates = catalog.video.find(m => m.id === clipped).pricing;
  clipRates.maximum_input_audio_seconds = 64;
  for (const args of heldVoices) await beforeWriter(args, /takes up to 64 s/);
  delete clipRates.maximum_input_audio_seconds;
  for (const file of ["inline", "choice"]) {
    const args = inline(file, v2);
    near(await usd(...args), 14.52, by + " uses the known track before a run");
    args[2].push("firstVersion > modelOpts.version");
    const graph = graphOf(...args), notes = [];
    graph.nodes.unshift({ id: "writer", type: "llm", fields: { model: "writer", prompt: "Write about a street." } });
    calls.length = 0;
    await app.runGraph(app.materialize(graph), { onStatus: (_id, state, note) => { if (state === "error") notes.push(note); } }).catch(e => notes.push(e.message));
    assert.match(notes.join(" "), /takes up to 120 s/, by + " checks a version wire before an unrelated writer");
    assert.equal(calls.some(c => c.body), false, by + " no paid step before the track limit");
  }
  const fabricBody = (version, resolution) => ({ model: fabric, prompt: "walk", imageDataUrl: PNG, audioUrl: SITE + "a.mp3", version, resolution });
  await sends("Fabric v2 default", fabricJob(v2), fabricBody("2.0", "720p"));
  const fitted = fabricJob(v1, "8k");
  fitted[2].push("secondVersion > modelOpts.version");
  await sends("Fabric v2 default after a wire", fitted, fabricBody("2.0", "720p"));
  await sends("Fabric v2 stale resolution", fabricJob(v2, "8k"), fabricBody("2.0", "720p"));
  await sends("Fabric advanced resolution", fabricJob({ ...v2, resolution: "1080p" }), fabricBody("2.0", "1080p"));
  await sends("Fabric dimension overrides a copied option", fabricJob({ ...v2, resolution: "480p" }, "2k"), fabricBody("2.0", "2k"));
  await stops("a Fabric version that isn't listed", fabricJob({ version: "3.0" }), "Choose a listed Fabric version.");
  for (const [opts, res] of [[v1, "1080p"], [v2, "480p"]])
    await stops("an incompatible Fabric setting", fabricJob(opts, res), "Choose a resolution supported by this Fabric version.");


  // The player can run an imported dual-only job but never picks one for a single recording.
  same(catalog.video.filter((m) => app.modelSuits("lipsync", m)).map((m) => m.id),
    listed("avatar").filter(id => id !== "longcat-avatar-1.5/multi"), "an app offers the same single-voice models");
  await sends("sound switched off in an older download", ["tvideo", "seedance-2.6", [], { duration: "5", resolution: "720p", modelOpts: { generateAudio: false } }],
    { model: "seedance-2.6", prompt: "walk", resolution: "720p", aspect_ratio: "16:9", duration: "5", generate_audio: false });
  await sends("a portrait that talks", ["lipsync", "seedance-2.6", ["face > image", "song > audio"], { duration: "6", aspect: "9:16", resolution: "1080p" }],
    { model: "seedance-2.6", prompt: "walk", resolution: "720p", imageDataUrl: PNG, audioUrl: SITE + "a.mp3", mode: "talking-avatar" });
  await sends("with a file", ["lipsync", "happy-wan", ["face > image", "voice > audio"], { resolution: "480p", modelOpts: { mode: "auto" } }],
    { model: "happy-wan", prompt: "walk", resolution: "480p", imageDataUrl: PNG, audioDataUrl: WAV, mode: "talking-avatar" });
  await sends("under the entry's own name", ["lipsync", "p-video-2-pro", ["face > image", "voice > audio"], { resolution: "768p" }],
    { model: "p-video-2-pro", prompt: "walk", resolution: "768p", imageDataUrl: PNG, generation_mode: "talking-avatar", audio: WAV });
  await sends("an avatar model as before", ["lipsync", "longcat", ["face > image", "song > audio"], { resolution: "480p", modelOpts: { generation_mode: "single" } }],
    { model: "longcat", prompt: "walk", resolution: "480p", imageDataUrl: PNG, audioUrl: SITE + "a.mp3", generation_mode: "single" });
  await sends("the mode saved for another model", ["lipsync", "longcat", ["face > image", "song > audio"], { resolution: "480p", modelOpts: { mode: "talking-avatar" } }], { model: "longcat", prompt: "walk", resolution: "480p", imageDataUrl: PNG, audioUrl: SITE + "a.mp3" });
  await stops("a portrait without a sound", ["lipsync", "seedance-2.6", ["face > image"]], "Connect at least one sound.");
  await stops("the mode on another step", ["tvideo", "seedance-2.6", [], { modelOpts: { mode: "talking-avatar" } }], "This step can’t do “talking-avatar”. Use the Avatar / lipsync step, or pick another mode or model.");
  await stops("another job on Avatar", ["lipsync", "seedance-2.6", ["face > image", "song > audio"], { modelOpts: { mode: "video-edit" } }], "This step can’t do “video-edit”. Use the Video edit step, or pick another mode or model.");
  await sends("new lips for a clip", ["vedit", "p-video-2-pro", ["clip > video", "voice > audio"], { duration: "10", resolution: "480p", ...DUB }],
    { model: "p-video-2-pro", prompt: "walk", generation_mode: "lipsync", video: SITE + "a.mp4", audio: WAV });
  await sends("with a clip from this computer", ["vedit", "p-video-2-pro", ["mine > video", "song > audio"], DUB],
    { model: "p-video-2-pro", prompt: "walk", generation_mode: "lipsync", video: "data:video/mp4;base64,AAAA", audio: SITE + "a.mp3" });
  await stops("new lips without a sound", ["vedit", "p-video-2-pro", ["clip > video"], DUB], "p-video-2-pro needs “audio”. Connect it or pick another model.");
  await stops("new lips on another step", ["tvideo", "p-video-2-pro", [], DUB], "This step can’t do “lipsync”. Use the Video edit step, or pick another mode or model.");
  await sends("the clip of another mode", ["vedit", "p-video-2-pro", ["clip > video"], { duration: "5", resolution: "768p" }],
    { model: "p-video-2-pro", prompt: "walk", resolution: "768p", duration: "5", videoUrl: SITE + "a.mp4" });
  for (const step of ["tvideo", "ivideo"]) await sends("shots in place of the prompt", [step, "kling-turbo", [...(step === "ivideo" ? ["face > image"] : []), "shots > multi_prompt"], { duration: "5" }],
    { model: "kling-turbo", ...(step === "ivideo" ? { imageDataUrl: PNG } : {}), duration: "7", multi_prompt: SHOTS });
  await sends("shots without a prompt on the card", ["tvideo", "kling-turbo", ["untimed > multi_prompt"], { duration: "5", prompt: "" }], { model: "kling-turbo", duration: "5", multi_prompt: '[{"prompt":"a cat"},{"prompt":"a dog","duration":"4"}]' });
  await sends("shots beside the prompt", ["tvideo", "kling-v30", ["shots > multi_prompt"], { duration: "5" }], { model: "kling-v30", prompt: "walk", duration: "5", multi_prompt: SHOTS });
  for (const step of ["tvideo", "ivideo"]) await stops("shots the model has no length for", [step, "kling-turbo", [...(step === "ivideo" ? ["face > image"] : []), "long20 > multi_prompt"], { duration: "5" }], "The shots add up to 20 s. This model makes clips of 3, 5, 7, 10 s. Change their durations.");
  await stops("words where a list belongs", ["tvideo", "kling-turbo", ["words > multi_prompt"]], "needs a JSON list");
  await stops("no prompt and no shots", ["tvideo", "kling-turbo", [], { prompt: "" }], "no prompt");
  near(await usd("tvideo", "kling-turbo", ["shots > multi_prompt"], { duration: "5" }), 7 * 0.112, "an app shows the price of all the shots");
  await sends("one keyframe, as before", ["vedit", "shot-edit", ["clip > video", "face > keyframe"], { keyframeTime: 3 }], { model: "shot-edit", prompt: "walk", videoUrl: SITE + "a.mp4", keyframes: [{ time: 3, image_url: PNG }] });
  await sends("a keyframe that starts the clip", ["vedit", "upscale", ["clip > video", "face > keyframe"], {}], { model: "upscale", prompt: "walk", aspect_ratio: "16:9", videoUrl: SITE + "a.mp4", keyframes: [{ time: 0, image_url: PNG }] });
  await sends("three keyframes, in time order", ["vedit", "shot-edit", ["clip > video", "face > keyframe", "pic > keyframe2", "face > keyframe3"], { keyframeTime: 4, keyframeTime2: 0, keyframeTime3: "1.5" }],
    { model: "shot-edit", prompt: "walk", videoUrl: SITE + "a.mp4", keyframes: [{ time: 0, image_url: PNG2 }, { time: 1.5, image_url: PNG }, { time: 4, image_url: PNG }] });
  await stops("a keyframe without a time", ["vedit", "shot-edit", ["clip > video", "face > keyframe", "pic > keyframe2"]], "“keyframe 2” has no time. Type the second of the clip it belongs to.");
  await stops("two at one time", ["vedit", "shot-edit", ["clip > video", "face > keyframe", "pic > keyframe2"], { keyframeTime2: 0 }], "“keyframe 2” and “keyframe” have the same time. Give each its own.");
  await stops("no keyframe", ["vedit", "shot-edit", ["clip > video"]], "shot-edit needs “keyframe”.");
  await sends("a gap between them", ["vedit", "shot-edit", ["clip > video", "face > keyframe", "pic > keyframe4"], { keyframeTime4: 1 }], { model: "shot-edit", prompt: "walk", videoUrl: SITE + "a.mp4", keyframes: [{ time: 0, image_url: PNG }, { time: 1, image_url: PNG2 }] });
  await stops("a keyframe too many", ["vedit", "shot-edit", ["clip > video", "face > keyframe", "pic > keyframe2", "face > keyframe3", "pic > keyframe4"], { keyframeTime2: 1, keyframeTime3: 2, keyframeTime4: 3 }], "picture limit for shot-edit is 3. Remove the wire to “keyframe 4”");
  await stops("a keyframe where pictures have no time", ["vedit", "kling-4", ["clip > video", "face > keyframe"]], "can’t send “keyframe” to kling-4.");
  await sends("pictures on the way", ["ivideo", "kling-4", ["face > image", "pic > middle1", "face > middle2", "pic > endframe"]], { model: "kling-4", prompt: "walk", imageDataUrl: PNG, keyframes: [PNG2, PNG], lastImageUrl: PNG2 });
  await stops("pictures on the way and references", ["ivideo", "kling-4", ["face > image", "pic > middle1", "face > ref1"]], "This model doesn’t take “middle picture 1” and “ref 1” together. Remove one of them.");
  await sends("a look for a 3D layout", ["vedit", "upscale", ["clip > video", "pic > look", "face > keyframe", "pic > keyframe2"], { ...LAYOUT, resolution: "4k", aspect: "9:16", keyframeTime2: 2 }],
    { model: "upscale", prompt: "walk", videoUrl: SITE + "a.mp4", mode: "layout-to-render", reference_image_url: PNG2, keyframes: [{ time: 0, image_url: PNG }, { time: 2, image_url: PNG2 }] });
  await stops("a layout without a look", ["vedit", "upscale", ["clip > video"], LAYOUT], "upscale needs “look picture”.");
  await stops("a layout without a prompt", ["vedit", "upscale", ["clip > video", "pic > look"], { ...LAYOUT, prompt: "" }], "This mode needs a prompt. Describe the result you want.");
  await stops("a look in another mode", ["vedit", "upscale", ["clip > video", "pic > look"]], "can’t send “look picture” to upscale.");
  near(await usd("vedit", "upscale", ["made > video", "pic > look"], { ...LAYOUT, resolution: "4k" }), 7 * 0.2, "an app shows the price of the mode");
  await sends("music behind the voices", ["tvideo", "podcast", ["song > background_music"]], { model: "podcast", prompt: "walk", background_music: SITE + "a.mp3" });
  await sends("music for a clip", ["vedit", "clone", ["clip > video", "song > background_music"]], { model: "clone", prompt: "walk", videoUrl: SITE + "a.mp4", background_music: SITE + "a.mp3" });
  await stops("music without a public link", ["tvideo", "podcast", ["voice > background_music"]], "“background music” only takes a file with a public web link.");
  near(await usd("vedit", "p-video-2-pro", ["made > video", "long > audio"], DUB), 7 * 0.025, "an app shows the price of new lips");
  near(await usd("lipsync", "seedance-2.6", ["face > image", "long > audio"], { resolution: "720p" }), 120 * 0.46, "an app shows the same price");
  const uploaded = ["lipsync", "seedance-2.6", ["face > image", "voice > audio"], staleAvatar];
  const pending = app.materialize(graphOf(...uploaded));
  await app.usd(pending, true);
  assert.ok(app.AVATAR_AUDIO_READS.has(WAV), "the form tried reading an unmeasured upload");
  pending.byId("s1").fields.audio = "";
  await app.usd(pending, true);
  assert.equal(app.AVATAR_AUDIO_READS.size, 0, "clearing the input releases the old recording");
  app.AVATAR_AUDIO_SECS.set(WAV, 8.15);
  near(await usd(...uploaded), 9 * 0.46, "an app uses the measured recording and the price of the submitted size");
  await sends("avatar with a local recording", uploaded,
    { model: "seedance-2.6", prompt: "walk", resolution: "720p", imageDataUrl: PNG, audioDataUrl: WAV, mode: "talking-avatar" });
  const linked = ["lipsync", "seedance-2.6", ["face > image", "song > audio"], staleAvatar];
  await usd(...linked);
  assert.ok(!app.AVATAR_AUDIO_SECS.has(SITE + "a.mp3") && !app.AVATAR_AUDIO_READS.has(SITE + "a.mp3"), "an unopened link is never inspected");
  app.OPENED_LINKS.add(SITE + "a.mp3");
  app.AVATAR_AUDIO_SECS.set(SITE + "a.mp3", 7.5);
  near(await usd(...linked), 8 * 0.46, "an opened link can now supply its duration");
  near(await usd("lipsync", "happy-wan", ["face > image", "short > audio"], { resolution: "480p", duration: "20" }), 3 * 0.05, "an app shows the price of the mode");
  // Without the list of models these jobs would go out as another one.
  const list = catalog.video, away = "The video model list is unavailable. Check your connection and try again once it loads.";
  catalog.video = []; app = start();
  await stops("the saved mode, without the list", ["lipsync", "happy-wan", ["face > image", "song > audio"], { modelOpts: { mode: "talking-avatar" } }], away);
  await stops("a graph without the mode", ["lipsync", "pruna-ai/p-video-2-pro/text-to-video", ["face > image", "song > audio"]], away);
  await stops("new lips, without the list", ["vedit", "p-video-2-pro", ["clip > video", "voice > audio"], DUB], away);
  await stops("a layout, without the list", ["vedit", "upscale", ["clip > video", "pic > look"], LAYOUT], away);
  await sends("an avatar model, without the list", ["lipsync", "longcat", ["face > image", "song > audio"]], { model: "longcat", prompt: "walk", imageDataUrl: PNG, audioUrl: SITE + "a.mp3" });
  catalog.video = list;
  console.log("ok an app (" + by + ") sends the job as the entry asks, or stops first");
}

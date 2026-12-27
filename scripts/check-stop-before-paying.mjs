#!/usr/bin/env node
// When a card already knows that its run can't work, nothing of that run may be paid for, the steps before it included.
// The editor and an app stop with the same sentence, whichever engine sends the requests.
// Offline: the editor's functions and play.html's runtime in node:vm, with cut-down catalog rows and a recording fetch.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { editorSource, editorVM, videoRules } from "./lib/editor-vm.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import { loadEngine, calls, catalog } from "./play-engine.mjs";

const options = (...values) => ({ type: "select", default: values[0], options: values.map((value) => ({ value })) });
const list = (maxItems, description = "") => ({ type: "array", maxItems, description });
const PUBLIC = "Public HTTPS audio links.";
// [what it reads, settings, more]. The words decide too, so they are the catalog's own.
const VIDEO = {
  "t/plain": ["text", {}], "t/start": ["text+image", {}], "t/clip": ["text+video", { look: options("plain", "film") }],
  "t/refs": ["text+image", { reference_images: list(2) }],
  "t/avatar": ["image+audio", {}, { capabilities: { audio_input: true }, tags: ["avatar"] }],
  "t/face": ["audio", {}, { capabilities: { audio_input: true }, tags: ["avatar"] }],
  "t/animate": ["image", {}],
  "t/extend": ["text+video", { task: options("extend") }, { capabilities: { text_to_video: true } }],
  "t/edit": ["text+image+video", { reference_images: list(4), videoUrl: { type: "text", required: true } }],
  "t/move": ["image+video", {}],
  "t/swap": ["image+video", { swap_type: options("character", "object"), look: options("plain", "film") }],
  "t/takes-more": ["text+image+video", { task: options("generate", "edit", "extend") }],
  "t/modes": ["text+image+video+audio", { mode: options("auto", "text-to-video", "talking-avatar", "lipsync") }],
  "minimax/h3-max/recast": ["text+video", {}, { description: "Replace the main people in a video using 1–4 reference photos while preserving motion, camera, cuts, and soundtrack." }],
  "t/behind": ["video", { output_format: options("mp4", "webm"), background_image: { type: "text", label: "Background image URL (optional)" } }],
  "t/far": ["text+audio", { reference_audios: list(3, PUBLIC) }],
  "t/two": ["image+audio", { left_audio: { type: "text", description: PUBLIC }, right_audio: { type: "text", description: PUBLIC } }, { capabilities: { audio_input: true }, tags: ["avatar"] }],
};
const video = Object.entries(VIDEO).map(([id, [reads, parameters, more = {}]]) => ({ id, name: id, description: more.description || "", tags: more.tags || [], pricing: {}, supported_parameters: { parameters },
  architecture: { modality: reads + "->video" }, capabilities: { text_to_video: /^text(?!\+video$)/.test(reads), image_to_video: reads.includes("image"), video_to_video: reads.includes("video"), ...more.capabilities } }));
const UPSCALER = "recraft-ai/recraft-crisp-upscale";   // answers with a link, also when asked for the picture itself
const image = [["t/draw", "text", ["text-to-image"]], ["t/change", "text+image", ["image-edit"]], ["t/upscale", "text+image", ["image-edit"]], ["t/cut-out", "image", ["image-edit"], { prompt_length: { status: "not_applicable" } }], ["sam3-image", "text+image", ["segmentation", "mask", "image-to-image"]], ["flux-pro/v1/vto", "text+image", ["image-edit", "virtual-try-on"]], ["flux-pro/v1/erase", "image", ["image-edit", "inpainting"]], [UPSCALER, "image", ["image-to-image", "upscale"]]]
  .map(([id, reads, tags, more]) => ({ id, name: id, tags, pricing: { per_image: 0.01 }, supported_parameters: { max_input_images: 2, ...more }, architecture: { modality: reads + "->image" }, capabilities: { image_generation: true, image_to_image: reads.includes("image") } }));
const TURBO = "ACE-Step-v1.5-Turbo";
const STYLE_LENGTH = "Use 2–3,000 characters for the musical style.";
const LYRICS_LENGTH = "Use 10–3,000 characters for Lyrics, or leave it blank for an instrumental.";
const audio = [[TURBO, { min_duration: 30, max_duration: 300 }, { text_to_music: true }], ["minimax/music-cover", {}], ["t/link-cover", { audio_url: { type: "string" } }], ["t/file-cover", {}], ["mureka-ai/mureka-v7.6/extend-song", {}], ["mureka-ai/mureka-v9/generate-song", {}, { text_to_music: true }], ["t/speak", {}, { text_to_speech: true }], ["elevenlabs/audio-isolation", {}, { noise_reduction: true }]]
  .map(([id, supported_parameters, capabilities = { music_cover: true }]) => ({ id, name: id, pricing: { per_generation: 0.01 }, supported_parameters, architecture: { modality: id === TURBO ? "text->music" : "text+audio->audio" }, capabilities }));

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", SITE = "https://media.example.test/";
const SOURCES = { file: ["upload", "image", { image: PNG }], page: ["upload", "image", { image: SITE + "a.png", url: SITE + "a.png" }], blank: ["upload", "image", { optional: true }],
  drawn: ["image", "image", { model: "t/pictures", prompt: "a beach" }], edited: ["edit", "image", { model: "t/pictures", prompt: "a beach" }, "page"], sized: ["resize", "image", { width: 9 }, "drawn"],
  upscaled: ["edit", "image", { model: UPSCALER }, "file"], renamed: ["edit", "image", { model: "t/draw" }, "file", UPSCALER], swapped: ["edit", "image", { model: UPSCALER, prompt: "a beach" }, "file", "t/pictures"],   // the last two: with the model on a wire
  own: ["endpoint", "image", { url: SITE + "make", mode: "image", prompt: "a beach" }],
  clip: ["vupload", "video", { video: SITE + "a.mp4", url: SITE + "a.mp4" }], memo: ["aupload", "audio", { audio: "data:audio/wav;base64,UklGRg==" }], song: ["aupload", "audio", { audio: SITE + "a.mp3", url: SITE + "a.mp3" }],
  cut: ["trim", "audio", { start: 0, length: 2 }, "song"], mine: ["vupload", "video", { video: "data:video/mp4;base64,AAAA" }],
  whole: ["trimvideo", "video", {}, "clip"], later: ["trimvideo", "video", { start: 2 }, "clip"], small: ["trimvideo", "video", {}, "mine"],
  line: ["text", "text", { text: "Golden sun" }],
  spaces: ["text", "text", { text: " " }], none: ["text", "text", { text: " ", optional: true }], words: ["text", "text", { text: "t/upscale" }], song9: ["text", "text", { text: "mureka-ai/mureka-v9/generate-song" }],
  ...Object.fromEntries(["character", "object", "mp4", "webm"].map((word) => [word, ["choice", "text", { options: word, selected: word }]])) };
const HOSTED = "This model needs a hosted track. Wire one from a Music step, or pick another model.";
const NO_LINK = "Clean voice needs a hosted file — NanoGPT downloads it from a public link, and a clip uploaded or made in your browser has none. Wire a generated video or track, or paste a public https link to the recording.";
const SONG_WORDS = "mureka-ai/mureka-v9/generate-song needs Lyrics — fill the Lyrics field. Use Generate BGM for instrumental, or Prompt-to-Song to write lyrics from a prompt.";
const CASES = [   // [step, model, wires, settings, what the run stops with, or "" when it goes on]
  ["tvideo", "t/plain", ["file > ref1"], {}, "{step}: nanoodle can’t send “ref 1” to t/plain. Remove that wire or pick another model."],
  ["ivideo", "t/start", ["file > image", "file > endframe"], {}, "{step}: nanoodle can’t send “end frame” to t/start. Remove that wire or pick another model."],
  ["ivideo", "t/start", ["file > image", "blank > endframe"], {}, ""],
  ["tvideo", "t/refs", ["file > ref1", "file > ref2", "file > ref3"], {}, "{step}: nanoodle’s picture limit for t/refs is 2. Remove the wire to “ref 3” or pick another model."],
  ["vedit", "t/clip", ["clip > video", "file > image"], {}, "{step}: nanoodle can’t send “character” to t/clip. Remove that wire or pick another model."],
  ["vedit", "t/clip", ["clip > video", "file > keyframe"], {}, "{step}: nanoodle can’t send “keyframe” to t/clip. Remove that wire or pick another model."],
  ["ivideo", "t/avatar", ["file > image"], {}, "{step}: This model needs a sound. Use it on the Avatar / lipsync step."],
  ["tvideo", "t/avatar", [], {}, "{step}: This model needs a sound. Use it on the Avatar / lipsync step."],
  ["tvideo", "t/animate", [], {}, "{step}: This model needs a picture. Use it on the Image→Video step."],
  ["tvideo", "t/extend", [], {}, "{step}: This model needs a video. Use it on the Video edit step."],
  ["ivideo", "t/edit", ["file > image"], {}, "{step}: This model needs a video. Use it on the Video edit step."],
  ["vedit", "t/edit", ["clip > video"], {}, ""],
  ["image", "sam3-image", [], {}, "{step}: This model needs a picture. Use it on the Edit step."],
  ["image", "flux-pro/v1/vto", [], {}, "{step}: This model needs a picture. Use it on the Edit step."],
  ["edit", "flux-pro/v1/erase", ["file > image"], {}, "{step}: This model needs a brushed area. Use it on the Inpaint step."],
  ["edit", "flux-pro/v1/vto", ["file > image"], {}, "{step}: needs 2 images (person, garment)"],
  ["edit", "flux-pro/v1/vto", ["file > image", "blank > image2"], {}, "{step}: needs 2 images (person, garment)"],
  ["vedit", "t/move", ["clip > video"], {}, "{step}: t/move needs “character”. Connect it or pick another model."],
  ["vedit", "t/move", ["clip > video", "blank > image"], {}, "{step}: t/move needs “character”. Connect it or pick another model."],
  ["vedit", "t/move", ["clip > video", "file > image"], {}, ""],
  ["vedit", "t/move", ["clip > video"], { imageUrl: SITE + "saved.png" }, ""],
  ["vedit", "t/swap", ["clip > video"], { swap_type: "object" }, ""],
  // A wire that fills a setting counts, not the value saved on the card. "paid" is the step that writes: only what stops whatever it writes is sure.
  ["vedit", "t/swap", ["clip > video", "object > modelOpts.swap_type"], { swap_type: "character" }, ""],
  ["vedit", "t/swap", ["clip > video", "character > modelOpts.swap_type"], { swap_type: "object" }, "{step}: t/swap needs “character”. Connect it or pick another model."],
  ["vedit", "t/swap", ["clip > video", "paid > modelOpts.swap_type"], {}, ""],
  ["vedit", "t/swap", ["clip > video", "paid > modelOpts.look"], {}, "{step}: t/swap needs “character”. Connect it or pick another model."],
  ["vedit", "t/clip", ["clip > video", "file > ref1", "paid > modelOpts.look"], {}, "{step}: nanoodle can’t send “ref 1” to t/clip. Remove that wire or pick another model."],
  ["vedit", "t/behind", ["clip > video", "page > background", "mp4 > modelOpts.output_format"], { output_format: "webm" }, ""],
  ["vedit", "t/behind", ["clip > video", "page > background", "webm > modelOpts.output_format"], {}, "{step}: Choose MP4 to use a background image."],
  ["vedit", "t/behind", ["clip > video", "page > background", "paid > modelOpts.output_format"], { output_format: "webm" }, ""],
  ["vedit", "t/behind", ["clip > video", "file > background", "paid > modelOpts.output_format"], {}, "{step}: Use the sample background or connect an image with a public HTTPS URL."],
  ["vedit", "minimax/h3-max/recast", ["clip > video"], {}, "{step}: This model needs a reference picture, which nanoodle can’t send yet. Pick another model."],
  ["vedit", "t/modes", ["clip > video"], { mode: "lipsync" }, "{step}: This step can’t do “lipsync”. Pick another mode or model."],
  ["tvideo", "t/modes", [], { mode: "talking-avatar" }, "{step}: This step can’t do “talking-avatar”. Use the Avatar / lipsync step, or pick another mode or model."],
  ["ivideo", "t/modes", ["file > image"], { mode: "text-to-video" }, ""],   // a mode that this step replaces with its own
  ["vedit", "t/behind", ["clip > video", "file > background"], {}, "{step}: Use the sample background or connect an image with a public HTTPS URL."],
  // An Image or Edit step gets its picture inside the reply, so it has no link. A server of your own may give one, and one upscaler always does.
  ...["drawn", "edited", "sized", "swapped"].map((from) => ["vedit", "t/behind", ["clip > video", from + " > background"], {}, "{step}: Use the sample background or connect an image with a public HTTPS URL."]),
  ...["own", "upscaled", "renamed"].map((from) => ["vedit", "t/behind", ["clip > video", from + " > background"], {}, ""]),
  ["vedit", "t/behind", ["clip > video", "page > background"], { output_format: "webm" }, "{step}: Choose MP4 to use a background image."],
  ["vedit", "t/behind", ["clip > video", "page > background"], {}, ""],
  ["tvideo", "t/far", ["memo > refaudio1"], {}, "{step}: “ref audio 1” only takes a file with a public web link. Connect one made by another step, or pick another model."],
  ["tvideo", "t/far", ["song > refaudio1"], {}, ""],
  ["lipsync", "t/two", ["file > image", "cut > audio", "song > audio2"], {}, "{step}: “left voice” only takes a file with a public web link. Connect one made by another step, or pick another model."],
  ["remix", "mureka-ai/mureka-v7.6/extend-song", ["memo > audio"], {}, "{step}: This model needs lyrics. Type them in the Lyrics box or connect a text."],
  ["remix", "mureka-ai/mureka-v7.6/extend-song", ["memo > audio"], { lyrics: "la la la" }, ""],
  ["remix", "mureka-ai/mureka-v7.6/extend-song", ["memo > audio", "object > lyrics"], {}, ""],
  ["tts", "mureka-ai/mureka-v9/generate-song", [], {}, "{step}: " + SONG_WORDS],
  ["tts", "t/speak", ["song9 > model"], {}, "{step}: " + SONG_WORDS],
  ["tts", "mureka-ai/mureka-v9/generate-song", [], { extraJson: '{"lyrics":"la"}' }, ""],
  ["tts", "t/speak", [], {}, ""],
  // Turbo answers 502 invalidLyrics/invalidPrompt outside these bounds. The check must use the text that will be sent.
  ["music", TURBO, [], { lyrics: "no vocals", instrumental: true }, "{step}: " + LYRICS_LENGTH],
  ["music", TURBO, [], { lyrics: "a".repeat(3001) }, "{step}: " + LYRICS_LENGTH],
  ["music", TURBO, ["line > lyrics"], { lyrics: "la" }, ""],
  ["music", TURBO, ["object > lyrics"], { lyrics: "Golden sun" }, "{step}: " + LYRICS_LENGTH],
  ["music", TURBO, ["none > lyrics"], { lyrics: "la" }, "{step}: " + LYRICS_LENGTH],
  ["music", TURBO, [], { lyrics: "la", extraJson: '{"lyrics":"Golden sun"}' }, ""],
  ["music", TURBO, [], { extraJson: '{"lyrics":"la"}' }, "{step}: " + LYRICS_LENGTH],
  ["music", TURBO, [], { prompt: "x", extraJson: '{"input":"pop"}' }, ""],
  ["music", TURBO, [], { extraJson: '{"input":"x"}' }, "{step}: " + STYLE_LENGTH],
  ["music", TURBO, [], { prompt: "  " }, "{step}: " + STYLE_LENGTH],
  ["music", TURBO, [], { prompt: " x " }, "{step}: " + STYLE_LENGTH],
  ["music", TURBO, [], { prompt: "a".repeat(3001) }, "{step}: " + STYLE_LENGTH],
  ["music", TURBO, [], { lyrics: "  Golden su  " }, "{step}: " + LYRICS_LENGTH],
  ["music", TURBO, [], { prompt: "OK", lyrics: "Golden sun" }, ""],
  ["music", TURBO, [], { prompt: "a".repeat(3000), lyrics: "b".repeat(3000) }, ""],
  ["music", TURBO, [], { instrumental: true, lyrics: " " }, ""],
  ["music", "mureka-ai/mureka-v9/generate-song", [], { prompt: "x", lyrics: "la" }, ""],
  ["edit", "t/change", ["file > image"], { prompt: " " }, "{step}: no edit instruction"],
  ["edit", "t/change", ["file > image", "none > prompt"], { prompt: "" }, "{step}: no edit instruction"],
  ["edit", "t/change", ["file > image", "spaces > prompt"], { prompt: "brighter" }, "{step}: no edit instruction"],
  ["edit", "t/change", ["file > image", "none > prompt"], { prompt: "brighter" }, ""],
  ["edit", "t/change", ["file > image", "paid > prompt"], { prompt: "" }, ""],
  ["edit", "t/upscale", ["file > image"], { prompt: "" }, ""],
  ["edit", "t/change", ["file > image", "words > model"], { prompt: "" }, ""],
  ["edit", "t/cut-out", ["file > image"], { prompt: "" }, ""],
  ["remix", "minimax/music-cover", ["memo > audio"], {}, "{step}: " + HOSTED],
  ["remix", "t/link-cover", ["cut > audio"], {}, "{step}: " + HOSTED],
  ["remix", "minimax/music-cover", ["song > audio"], {}, ""],
  ["remix", "t/file-cover", ["memo > audio"], {}, ""],
  ["cleanvoice", "elevenlabs/audio-isolation", ["cut > audio"], {}, NO_LINK],
  ["cleanvoice", "elevenlabs/audio-isolation", ["whole > video"], {}, ""],   // Trim video hands a small video that needs no cut on with its link
  ["cleanvoice", "elevenlabs/audio-isolation", ["later > video"], {}, NO_LINK],
  ["cleanvoice", "elevenlabs/audio-isolation", ["small > video"], {}, NO_LINK],
];
// A paid step writes the prompt, so a stop that comes too late shows as a request.
const graphOf = ([type, model, wires, modelOpts], named) => {
  const typed = "prompt" in modelOpts, nodes = [{ id: "v", type, fields: { model, prompt: "walk", ...(typed || /^(music|remix|tts)$/.test(type) ? modelOpts : { modelOpts }) } }], links = [], wire = (from, port, to) => links.push({ id: "l" + links.length, from: { node: from, port }, to: { node: "v", port: to } });
  wires.forEach((w, i) => {
    const [source, to] = w.split(" > "); if (source === "paid") return wire("paid", "text", to);
    const [kind, port, fields, fed, picks] = SOURCES[source]; nodes.push({ id: "s" + i, type: kind, fields: { ...fields } }); wire("s" + i, port, to);
    if (fed) { const [type, port, fields] = SOURCES[fed]; nodes.push({ id: "in" + i, type, fields: { ...fields } }); links.push({ id: "c" + i, from: { node: "in" + i, port }, to: { node: "s" + i, port } }); }
    if (picks) { nodes.push({ id: "model" + i, type: "text", fields: { text: picks } }); links.push({ id: "m" + i, from: { node: "model" + i, port: "text" }, to: { node: "s" + i, port: "model" } }); }
  });
  nodes.push({ id: "paid", type: "llm", fields: { model: "t/chat", prompt: "write" } });
  if (named) wire("paid", "text", "model"); else if (type !== "cleanvoice" && !typed) wire("paid", "text", "prompt");
  return { nodes, links };
};

/* ---- the editor ---- */
const NODE_TYPES = {};
for (const [type, modelKind, modelFilter, more] of [["tvideo", "video", "t2v"], ["ivideo", "video", "i2v"], ["vedit", "video", "v2v", { charInput: true, backgroundInput: true, keyframeInput: true }], ["lipsync", "video", "avatar"],
  ["image", "image", "gen"], ["edit", "image", "edit", { imageInputs: true }], ["inpaint", "image", "inpaint"], ["remix", "audio", "remix"], ["music", "audio", "music"], ["tts", "audio", "tts"], ["text"], ["cleanvoice", "audio", "denoise"], ["llm", "chat", ""], ["upload"], ["aupload"], ["vupload"], ["trim"], ["trimvideo"], ["choice"]])
  NODE_TYPES[type] = { modelKind, modelFilter, ...more, title: new RegExp("^  " + type + ": \\{\\s*em:\"[^\"]*\", title:\"([^\"]*)\"", "m").exec(editorSource)[1] };
const constants = ["REF_PORT_RE", "IMG_PORT_RE", "EDIT_IMG_RE", "portIdx", "IMG_INPUT_ROLES", "NEEDS_SRC_IDS", "inputLink", "isLocalMedia", "optNode", "CLEANVOICE_FILE", "musicFileKey", "wiresSetting"].map((name) => {
  const m = editorSource.match(new RegExp("^(?:const|var) " + name + "\\s*= [\\s\\S]*?;[ \\t]*(?://[^\\n]*)?$", "m"));
  if (!m) throw new Error("Missing editor constant " + name);
  return m[0];
}).join("\n");
const graph = { nodes: [], links: [] }, rows = {};
const E = editorVM(["assertGenerateSongLyrics", "musicFileProblem", "imageNeeds", "takesNoPrompt", "normVideo", "passesFilter", "misplacedModel", "cardProblem", "modelVideoPort", "videoExtraPorts", "refusedWire", "missingVideoInput", "voiceSampleProblem", "stepProblem", "imgSpec", "stillRenderMessage", "updateModelWarn", "refreshModelWarns", "plannedModel", "wiredSettings", "wiredFieldValue", "selOpts"], {
  graph, NODE_TYPES, t: (s) => s, byId: (id) => graph.nodes.find((n) => n.id === id), effectiveModelFields: (n) => n.fields, catItem: (kind, id) => rows[kind]?.find((m) => m.id === id),
  modelLabel: (n) => n.fields.model, liveNodeLabel: (n) => ({ name: NODE_TYPES[n.type].title }), videoRefSpec: () => null, applyVideoQuotePricing: (id, p) => p, videoUnitUsd: () => null, avatarAudioMax: () => null, modelDrifted: () => false,
  withEffectiveModel: (n) => { const from = graph.links.find((l) => l.to.node === n.id && l.to.port === "model")?.from.node; return from ? { ...n, fields: { ...n.fields, model: graph.nodes.find((x) => x.id === from).fields.text } } : n; },
  voiceSampleSpec: () => null, voiceSampleSources: () => [], settingKit: (type, model) => { const it = rows[NODE_TYPES[type].modelKind]?.find((m) => m.id === model); return { base: () => [], known: !!it, it, elsewhere: () => false }; }, quietWire: () => false, meshSource: () => false, redraw() {},
}, constants + "\n" + videoRules + readFileSync(new URL("./lib/wired-settings.js", import.meta.url), "utf8"));
rows.video = video.map(E.normVideo);
rows.image = image.map((m) => ({ id: m.id, needs: E.imageNeeds(m), edit: m.capabilities.image_to_image && !E.imageNeeds(m).includes("mask"), inpaint: E.imageNeeds(m).includes("mask"), maxIn: 2, promptNA: !!m.supported_parameters.prompt_length, roles: m.id === "flux-pro/v1/vto" ? ["person", "garment"] : null }));
rows.audio = audio.map((m) => ({ id: m.id, params: m.supported_parameters }));
const wants = ([type, , , , says]) => says.replace("{step}", NODE_TYPES[type].title);
const label = ([type, model, wires, settings]) => [type, model, ...wires, JSON.stringify(settings)].join(" ");
for (const c of CASES) {
  Object.assign(graph, graphOf(c));
  const n = E.plannedModel(graph.nodes[0]), said = graph.links.filter((l) => l.to.node === n.id).map((l) => E.refusedWire(n, l.to.port)).find(Boolean) || E.stepProblem(graph.nodes[0], n);
  if (c[4] || !c[2].includes("blank > endframe")) assert.equal(said, wants(c), "editor: " + label(c));   // the editor also asks to remove a wire from an empty input
}
for (const type of ["tvideo", "vedit", "remix"]) {
  Object.assign(graph, graphOf([type, "not-listed", ["file > ref1"], {}]));
  assert.equal(E.stepProblem(graph.nodes[0], graph.nodes[0]), "", "a model that is not in the catalog is not judged");
}
// A step that made a picture has no video. The one that asked for it says so, not that a clip is missing.
const wiresOf = (...ports) => ports.map((port) => ({ from: { node: "stack", port }, to: { node: "join", port: "vid1" } }));
const stillText = (made, type = "sprite-stack-render", ...ports) => E.stillRenderMessage(wiresOf("video", ...ports), "join", () => ({ type }), () => made);
assert.match(stillText({ image: PNG }), /^Sprite stack render made a still picture\. Turn on “Record turntable”/);
assert.match(stillText({ image: PNG }, "render3d"), /^Render 3D is set to Still image/);
assert.equal(stillText({ video: "blob:a" }) + stillText({ image: PNG }, "sprite-stack-render", "image"), "");
// An avatar with a face of its own runs without the picture that is wired in, and its card says so.
for (const [model, wire, says] of [["t/face", "image", "⚠ This model takes no portrait, so the picture is left out."], ["t/face", "audio", ""], ["t/avatar", "image", ""], ["not-listed", "image", ""]]) {
  const note = {}, n = { id: "v", type: "lipsync", fields: { model }, el: { querySelector: () => note } };
  Object.assign(graph, { nodes: [n, { id: "s", type: "upload", fields: { image: PNG } }], links: [{ from: { node: "s", port: "image" }, to: { node: "v", port: wire } }] });
  E.updateModelWarn(n);
  assert.deepEqual([note.textContent, note.hidden], [says, !says], "the note on an Avatar card: " + model + " " + wire);
}
// The warning goes when the step before this one gets what was missing.
{
  const note = {}, box = { querySelector: () => note }, memo = { id: "s", type: "aupload", fields: { ...SOURCES.memo[2] } };
  Object.assign(graph, { nodes: [{ id: "v", type: "cleanvoice", fields: {}, el: box }, memo], links: [{ from: { node: "s", port: "audio" }, to: { node: "v", port: "audio" } }] });
  E.refreshModelWarns(); assert.equal(note.textContent, "⚠ " + NO_LINK);
  memo.fields = { ...SOURCES.song[2] }; E.refreshModelWarns(); assert.deepEqual([note.textContent, note.hidden], ["", true], "a link on the Audio input clears the warning of Clean voice");
  assert.match(editorSource, /function refreshRunEstimate\(\)\{[^}]*refreshModelWarns\(\)/, "every edit looks at the warnings again");
}
// No picker offers a model to a step that has no input for what it needs.
for (const [filter, ids] of Object.entries({ t2v: "t/plain t/start t/refs t/takes-more t/modes t/far", i2v: "t/start t/refs t/animate t/takes-more t/modes", v2v: "t/clip t/extend t/edit t/move t/swap t/takes-more t/modes t/behind" }))
  assert.equal(rows.video.filter((m) => E.passesFilter(m, filter)).map((m) => m.id).join(" "), ids, "the " + filter + " picker");
for (const text of [STYLE_LENGTH, LYRICS_LENGTH, "This model needs a reference picture, which nanoodle can’t send yet. Pick another model.", "This step can’t do “{mode}”. Pick another mode or model.", "This step can’t do “{mode}”. Use the {step} step, or pick another mode or model.", "Sprite stack render made a still picture. Turn on “Record turntable” to use its video.", "This model takes no portrait, so the picture is left out."])
  assert.ok(inAllLanguages(text), "not in all five languages: " + text);
console.log("ok the editor names what is in the way of " + CASES.filter((c) => c[4]).length + " runs");

/* ---- an app, with the built-in senders and with the library ---- */
Object.assign(catalog, { video, image, audio, chat: [{ id: "t/chat", name: "t/chat", capabilities: {}, architecture: { modality: "text->text" }, supported_parameters: {} }] });
let reply = "object";   // what the paid step writes
const bundle = /<script id="njs-engine"[^>]*>\n([\s\S]*?)\n<\/script>/.exec(readFileSync(new URL("../play.html", import.meta.url), "utf8")), win = {};
new Function("window", bundle[1])(win);
for (const library of [false, true]) {
  const by = library ? "library" : "built-in", app = loadEngine((ctx) => {
    ctx.localStorage = ctx.sessionStorage = { getItem: (k) => k === "ngpt_key" ? "test-api-key" : k === "njs_engine" ? (library ? "1" : "0") : null, setItem() {}, removeItem() {} };
    if (library) ctx.NanoodleEngine = win.NanoodleEngine;
    const send = ctx.fetch;
    ctx.fetch = async (url, opts) => {
      const r = await send(url, opts), own = /chat\/completions/.test(url) ? { choices: [{ message: { content: reply } }] } : opts?.body?.includes?.(UPSCALER) ? { data: [{ url: SITE + "large.png" }] } : null;
      return own ? { ...r, json: async () => own, text: async () => JSON.stringify(own) } : r;
    };
  });
  const run = async (data) => {
    const said = []; calls.length = 0;
    await app.runGraph(app.materialize(data), { onStatus: (id, status, message) => { if (status === "error") said.push(message); } }).catch((e) => said.push(e.message));
    return { said: said.join(" | "), sent: calls.filter((c) => c.body).map((c) => c.body.model) };
  };
  for (const c of CASES.filter((c) => c[4])) {
    const r = await run(graphOf(c));
    assert.deepEqual([r.said, r.sent], [wants(c), []], by + ": " + label(c));
  }
  for (const c of CASES.filter((c) => !c[4])) {
    const r = await run(graphOf(c));
    if (/(upscaled|renamed) > background/.test(c[2])) assert.equal(calls.find((x) => x.body?.model === c[1])?.body.background_image, SITE + "large.png", by + " sends the link of " + label(c) + ": " + JSON.stringify(r));
    else if (/(page|own) > background/.test(c[2])) assert.ok(r.sent.includes("t/chat"), by + " starts " + label(c) + ": " + JSON.stringify(r));   // the picture is opened next, which needs a network
    else if (c[2].includes("whole > video")) assert.ok(!r.said.includes(NO_LINK), by + " starts " + label(c));   // and this needs a browser
    else assert.ok(r.sent.includes(c[2].includes("words > model") ? "t/upscale" : c[1]), by + " still sends " + label(c) + ": " + JSON.stringify(r));
  }
  // What the paid step wrote decides when the turn of the video step comes.
  const written = graphOf(["vedit", "t/swap", ["clip > video", "paid > modelOpts.swap_type"], { swap_type: "character" }]);
  let r = await run(written); assert.deepEqual([r.sent, calls.find((c) => c.body?.model === "t/swap")?.body.swap_type], [["t/chat", "t/swap"], "object"], by + ": " + r.said);
  reply = "character"; r = await run(written); reply = "object";
  assert.deepEqual([r.said, r.sent], [NODE_TYPES.vedit.title + ": t/swap needs “character”. Connect it or pick another model.", ["t/chat"]], by);
  // A generated value is only known after the chat request. Neither engine may then buy a song with invalid words.
  for (const [port, bad, message] of [["lyrics", "la", LYRICS_LENGTH], ["prompt", "x", STYLE_LENGTH]]) {
    reply = bad;
    const result = await run(graphOf(["music", TURBO, ["paid > " + port], { prompt: "pop" }]));
    assert.deepEqual(result.sent, ["t/chat"], by + " checks the generated " + port);
    assert.ok(result.said.includes(message), by + " says which text to fix: " + result.said);
  }
  // Until the advanced parameters arrive they might still replace the typed words.
  reply = '{"lyrics":"Golden sun"}';
  r = await run(graphOf(["music", TURBO, ["paid > extraJson"], { prompt: "pop", lyrics: "la" }]));
  assert.deepEqual(r.sent, ["t/chat", TURBO], by + " waits for advanced parameters: " + r.said);
  reply = "object";
  // A card that is wired to nothing stops at its own turn, so an app that has one left over still works.
  const loose = await run({ nodes: [{ id: "a", type: "llm", fields: { model: "t/chat", prompt: "write" } }, { id: "b", type: "resize", fields: { width: 9 } }, { id: "c", type: "image", fields: { model: "t/gone", prompt: "a beach" } }], links: [] });
  assert.ok(loose.sent.includes("t/chat"), by + " runs beside a card without wires: " + JSON.stringify(loose));
  console.log("ok an app (" + by + ") stops before the first request, with the same words");
}

#!/usr/bin/env node
// The inputs a video model lists besides the usual picture or clip: an end frame, reference pictures, clips and
// sounds, a sound for the lips, a second voice, named people, a shot list. A step shows a port for exactly those, a run sends each
// wire under the name the entry gives, and nothing is paid when one the model can't do without is missing.
// (An end frame on Image → Video and the ports of a wired model are in check-wired-ports.mjs.)
// Offline: the shared rules in node:vm, the editor's own run guard, and play.html's two engines with a recording fetch.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { editorVM, videoRules } from "./lib/editor-vm.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";
import { loadEngine, calls, catalog } from "./play-engine.mjs";

const plainCopy = (v) => JSON.parse(JSON.stringify(v ?? null));
const same = (got, want, msg) => assert.deepEqual(plainCopy(got), want, msg);
const text = (description = "", more = {}) => ({ type: "text", description, ...more });
const mode = (first, ...rest) => ({ type: "select", default: first, options: [first, ...rest].map((value) => ({ value })) });
const list = (max, aliases = []) => ({ type: "array", maxItems: max, aliases });

// Entries as NanoGPT lists them, cut down to what decides an input. [what it reads, parameters, more]
const LISTED = {
  "kling-4.0": ["text+image+video+audio", { mode: mode("image-to-video", "text-to-video", "reference-to-video", "video-edit", "video-extend"),
    lastImageUrl: text("End frame in image or extend mode."), reference_images: list(10), reference_videos: list(3), reference_audios: list(5) }],
  "seedance/extend": ["text+video", { last_image: text("Optional last frame.") }],
  "latentsync": ["video+audio", {}, { pricing: { unit: "USD/input_audio_second", price_per_second: 0.01 } }],
  "speaks": ["text+video+audio", { audio: { type: "text", aliases: ["audioUrl"], description: "Optional sound." } }],
  "pixverse-v7": ["text+image+video+audio", { reference_images: text("Up to 30 reference images.") }],
  "vidu-q4": ["image+audio", { reference_images: text("Up to 12 images. The start image counts as one of them.") }, { t2v: false }],
  "happy-wan": ["text+image+video+audio", { reference_audios: { ...list(5), description: "Public HTTPS audio links." } }],
  "couple": ["image+audio", { people: mode("single", "two"), left_audio: text("Left voice.", { showWhen: { people: "two" } }), right_audio: text("Right voice.", { showWhen: { people: "two" } }) }, { avatar: true }],
  "interview": ["text+image+audio", { guest_image: text("Guest portrait."), guest_audio: text("Guest voice.") }],
  "kling-v3": ["text+image", { multi_prompt: text("Optional JSON array for multi-shot storyboards.", { placeholder: '[{"prompt":"Shot 1"}]' }), element_list: text("Optional JSON array.") }],
  "plain": ["text+image+video", { duration: { type: "number" } }],
};
const entry = (id) => ({ id, params: LISTED[id][1], defaults: {}, pricing: LISTED[id][2]?.pricing || {}, mods: LISTED[id][0].split("+"), description: "", t2v: LISTED[id][2]?.t2v !== false });

/* ---- the shared rules ---- */
const R = new Function("t", "esc", "_num", videoRules + `
const portIdx = (k)=> +(/\\d+$/.exec(k) || [1])[0];
return { videoPorts, videoMode, videoModeOK, videoJobOpts, videoWireProblem, withVideoWires };`)((s) => s, String, Number);
const names = (type, id, opts) => Object.fromEntries(Object.entries(R.videoPorts(type, entry(id), opts)).map(([k, p]) => [k, (p.key || "sound") + (p.cap ? " " + p.cap : "") + (p.required ? " !" : "")]));

same(names("tvideo", "kling-4.0"), { ref: "reference_images 10", refvideo: "reference_videos 3", refaudio: "reference_audios 5" }, "references of all three kinds");
same(names("ivideo", "kling-4.0"), { endframe: "lastImageUrl" }, "the end frame has the name the entry gives it");
same(names("vedit", "kling-4.0", { mode: "video-edit" }).endframe, null, "an edit has no end frame here");
same(names("vedit", "kling-4.0", { mode: "video-extend" }).endframe, "lastImageUrl", "a longer clip can end on a picture");
same(names("vedit", "seedance/extend"), { endframe: "last_image" });
same(names("vedit", "latentsync"), { audio: "sound !" }, "a lip-sync model needs its sound");
same(names("vedit", "speaks"), { audio: "sound" }, "an optional sound is not demanded");
same(names("tvideo", "pixverse-v7"), { ref: "reference_images 30" }, "a limit given in words counts");
same(names("ivideo", "vidu-q4"), { ref: "reference_images 11" }, "the start picture takes one of the places");
same(names("lipsync", "couple"), {}, "one person needs one voice");
same(names("lipsync", "couple", { people: "two" }), { audio2: "right_audio !" });
same(names("tvideo", "interview"), { guest_image: "guest_image", guest_audio: "guest_audio" });
same(names("tvideo", "kling-v3"), { multi_prompt: "multi_prompt" }, "a shot list; saved elements need a start picture");
same(Object.keys(names("ivideo", "kling-v3")), ["multi_prompt", "element_list"]);
same(names("ivideo", "kling-4.0").keyframes, null, "a list of pictures is not a text");
for (const type of ["tvideo", "ivideo", "vedit", "lipsync"]) same(names(type, "plain"), {}, "nothing listed, no port: " + type);

const kling = entry("kling-4.0"), kept = (type) => kling.params.mode.options.map((o) => o.value).filter((v) => R.videoModeOK(type, kling, "mode", v));
same(kept("tvideo"), ["text-to-video", "reference-to-video"], "a step offers only the jobs it can feed");
same(["tvideo", "ivideo", "vedit"].filter((type) => R.videoModeOK(type, kling, "mode", "hdr")), ["vedit"], "a job that starts from a clip needs one");
assert.ok(kept("ivideo").includes("image-to-video") && !kept("ivideo").includes("text-to-video"));
same(R.videoJobOpts("tvideo", kling, undefined, {}), { mode: "text-to-video" }, "the entry's default job starts from a picture this step doesn't have");
same(R.videoJobOpts("tvideo", kling, { mode: "text-to-video", seed: 1 }, { ref1: "x" }), { mode: "reference-to-video", seed: 1 }, "references choose the job that uses them");
same(R.videoJobOpts("ivideo", kling, undefined, {}), null, "a default the step can feed is left alone");
assert.equal(R.videoModeOK("lipsync", entry("couple"), "people", "two"), true);
assert.equal(R.videoModeOK("tvideo", entry("couple"), "people", "two"), false, "no second voice port, no choice for two people");
same((await R.withVideoWires("tvideo", { id: "not-loaded" }, {}, { refaudio1: "https://a/b.mp3" }, async (u) => u)).extra, { reference_audios: ["https://a/b.mp3"] }, "without a catalog a saved app's wires still go");
console.log("ok ports, names, limits and jobs come from the model's entry");

/* ---- the editor stops a run before anything is paid ---- */
{
  const graph = { nodes: [], links: [] };
  const E = editorVM(["missingVideoInput", "refusedWire", "modelVideoPort", "videoExtraPorts", "withVideoJob"], {
    graph, t: (s) => s, NODE_TYPES: { vedit: { modelKind: "video" }, lipsync: { modelKind: "video" }, tvideo: { modelKind: "video" }, ivideo: { modelKind: "video" } },
    catalogs: { video: Object.keys(LISTED).map(entry) }, catItem: (kind, id) => LISTED[id] ? entry(id) : null, byId: (id) => graph.nodes.find((n) => n.id === id),
    modelLabel: (n) => n.fields.model, liveNodeLabel: () => ({ name: "Step" }), videoRefSpec: () => null, imgSpec: () => null, plannedModel: (n) => n, effectiveModelFields: (n) => n.fields,
  }, "const portIdx = (k)=> +(/\\d+$/.exec(k) || [1])[0];\nconst REF_PORT_RE = /^ref\\d*$/, IMG_PORT_RE = /^img\\d*$/, EDIT_IMG_RE = /^image\\d*$/;\n" + videoRules);
  const step = (type, model, wired, modelOpts) => { const n = { id: "v", type, fields: { model, modelOpts } }; graph.nodes = [n];
    graph.links = wired.map((port, i) => ({ id: "l" + i, from: { node: "s" + i, port: "x" }, to: { node: "v", port } })); return n; };
  assert.equal(E.missingVideoInput(step("vedit", "latentsync", ["video"])), "Step: latentsync needs “audio”. Connect it or pick another model.");
  assert.equal(E.missingVideoInput(step("vedit", "latentsync", ["video", "audio"])), "");
  assert.equal(E.missingVideoInput(step("lipsync", "couple", ["image", "audio"], { people: "two" })), "Step: couple needs “right voice”. Connect it or pick another model.");
  assert.match(E.missingVideoInput(step("ivideo", "not-listed", ["endframe", "ref1"])), /^$/, "a model that is not in the catalog is reported elsewhere");
  assert.match(E.refusedWire(step("vedit", "plain", ["audio"]), "audio"), /can’t send “audio” to plain/);
  assert.match(E.refusedWire(step("tvideo", "plain", ["refaudio1"]), "refaudio1"), /can’t send “ref audio 1” to plain/);
  assert.equal(E.refusedWire(step("tvideo", "kling-4.0", ["refvideo3"]), "refvideo3"), "");
  assert.match(E.refusedWire(step("tvideo", "kling-4.0", ["refvideo4"]), "refvideo4"), /takes up to 3 of these\. Remove the wire to “ref video 4”/);
  const shots = (words) => { const n = step("tvideo", "kling-v3", ["multi_prompt"]); graph.nodes.push({ id: "s0", type: "text", fields: { text: words } }); return E.missingVideoInput(n); };
  assert.equal(shots('[{"prompt":"a cat"}]'), "");
  assert.equal(shots("a cat, then a dog"), 'Step: “shots (JSON)” needs a JSON list, such as [{"prompt":"Shot 1"}]. Fix the text and run again.');
  for (const s of ["“{port}” needs a JSON list, such as {example}. Fix the text and run again.", "{node}: {model} needs “{port}”. Connect it or pick another model.", "{node}: {model} takes up to {max} of these. Remove the wire to “{port}” or pick another model.",
    "{node}: {model} takes an end frame or references, not both. Remove one of them.", "This model needs “{port}”. Connect it or pick another model.",
    "“{port}” only takes a file with a public web link. Connect one made by another step, or pick another model."]) assert.ok(inAllLanguages(s), "not in all five languages: " + s);
  console.log("ok the editor names a missing sound or voice and a wire too many before the run");
}

/* ---- the app player: both engines send the same request ---- */
const html = readFileSync(new URL("../play.html", import.meta.url), "utf8");
const bundle = /<script id="njs-engine"[^>]*>\n([\s\S]*?)\n<\/script>/.exec(html), win = {};
if (bundle) new Function("window", bundle[1])(win);
catalog.video = Object.entries(LISTED).map(([id, [reads, parameters, more = {}]]) => ({ id, name: id, supported_parameters: { parameters }, pricing: more.pricing || {},
  architecture: { modality: reads + "->video" }, capabilities: { text_to_video: more.t2v !== false && !more.avatar, image_to_video: reads.includes("image"), video_to_video: reads.includes("video"), audio_input: reads.includes("audio") }, ...(more.avatar ? { tags: ["avatar"] } : {}) }));

const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const CLIP = "https://media.example.test/a.mp4", SONG = "https://media.example.test/a.mp3", WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
const FILES = { shots: ["text", '\x60\x60\x60json\n[{"prompt":"a cat"}, {"prompt":"a dog"}]\n\x60\x60\x60'], words: ["text", "a cat, then a dog"], image: ["upload", PNG], video: ["vupload", CLIP], audio: ["aupload", SONG], wav: ["aupload", WAV] };
for (const library of bundle ? [false, true] : [false]) {
  const used = new Set(), by = library ? "library" : "built-in";
  const app = loadEngine((ctx) => {
    ctx.URLSearchParams = URLSearchParams;
    ctx.localStorage = ctx.sessionStorage = { getItem: (k) => k === "ngpt_key" ? "test-api-key" : k === "njs_engine" ? (library ? "1" : "0") : null, setItem() {}, removeItem() {} };
    if (library) ctx.NanoodleEngine = { ...win.NanoodleEngine, RUNNERS: Object.fromEntries(Object.entries(win.NanoodleEngine.RUNNERS).map(([k, fn]) => [k, (...a) => { used.add(k); return fn(...a); }])) };
  });
  // wires: "file > port". Returns what was sent, and why nothing was.
  const send = async (type, model, wires, modelOpts) => {
    const nodes = [{ id: "v", type, fields: { model, prompt: "walk", ...(modelOpts ? { modelOpts } : {}) } }], links = [], notes = [];
    wires.forEach((w, i) => { const [file, port] = w.split(" > "), [kind, value] = FILES[file], out = kind === "text" ? kind : file === "wav" ? "audio" : file;
      nodes.push({ id: "s" + i, type: kind, fields: { [out]: value } }); links.push({ id: "l" + i, from: { node: "s" + i, port: out }, to: { node: "v", port } }); });
    calls.length = 0;
    await app.runGraph(app.materialize({ nodes, links }), { onStatus: (id, status, message) => { if (message) notes.push(message); } }).catch((e) => notes.push(e.message));
    const body = calls.find((c) => c.body && /generate-video/.test(c.url))?.body;
    return { body, said: notes.join(" | "), has: (...keys) => plainCopy(Object.fromEntries(keys.map((k) => [k, body?.[k] ?? null]))) };
  };
  let r = await send("tvideo", "kling-4.0", ["image > ref1", "image > ref2", "video > refvideo1", "audio > refaudio1"]);
  same(r.has("mode", "reference_images", "reference_videos", "reference_audios"), { mode: "reference-to-video", reference_images: [PNG, PNG], reference_videos: [CLIP], reference_audios: [SONG] }, by + " references: " + r.said);
  r = await send("tvideo", "kling-4.0", []);
  same(r.has("mode"), { mode: "text-to-video" }, by + " sends the job the menu shows");
  r = await send("vedit", "kling-4.0", ["video > video", "image > endframe"], { mode: "video-extend" });
  same(r.has("lastImageUrl", "last_image"), { lastImageUrl: PNG, last_image: null }, by + " end frame of a longer clip");
  r = await send("vedit", "seedance/extend", ["video > video", "image > endframe"]);
  same(r.has("last_image"), { last_image: PNG }, by + " end frame: " + r.said);
  r = await send("vedit", "latentsync", ["video > video", "audio > audio"]);
  same(r.has("audioUrl", "audioDataUrl"), { audioUrl: SONG, audioDataUrl: null }, by + " a linked sound: " + r.said);
  r = await send("vedit", "latentsync", ["video > video", "wav > audio"]);
  same(r.has("audioUrl", "audioDataUrl"), { audioUrl: null, audioDataUrl: WAV }, by + " a sound file: " + r.said);
  r = await send("vedit", "latentsync", ["video > video"]);
  assert.ok(!r.body && /needs “audio”/.test(r.said), by + " pays nothing without the sound: " + r.said);
  r = await send("ivideo", "vidu-q4", ["image > image", "image > ref1"]);
  same(r.has("reference_images"), { reference_images: [PNG] }, by + " references beside a start picture: " + r.said);
  r = await send("tvideo", "happy-wan", ["wav > refaudio1"]);
  assert.ok(!r.body && /public web link/.test(r.said), by + " pays nothing for a sound the model can't fetch: " + r.said);
  r = await send("tvideo", "interview", ["image > guest_image", "audio > guest_audio"]);
  same(r.has("guest_image", "guest_audio"), { guest_image: PNG, guest_audio: SONG }, by + " named people: " + r.said);
  r = await send("tvideo", "kling-v3", ["shots > multi_prompt"]);
  same(r.has("multi_prompt"), { multi_prompt: '[{"prompt":"a cat"},{"prompt":"a dog"}]' }, by + " a shot list, also when an LLM fenced it: " + r.said);
  r = await send("tvideo", "kling-v3", ["words > multi_prompt"]);
  assert.ok(!r.body && /needs a JSON list/.test(r.said), by + " pays nothing for a list it can't read: " + r.said);
  r = await send("lipsync", "couple", ["image > image", "audio > audio", "wav > audio2"], { people: "two" });
  same(r.has("left_audio", "right_audio", "audioUrl"), { left_audio: SONG, right_audio: WAV, audioUrl: null }, by + " two voices: " + r.said);
  r = await send("lipsync", "couple", ["image > image", "audio > audio"], { people: "two" });
  assert.ok(!r.body && /needs “right voice”/.test(r.said), by + " pays nothing without the second voice: " + r.said);
  r = await send("tvideo", "plain", ["audio > refaudio1", "image > ref1"]);
  assert.ok(r.body && !Object.keys(r.body).some((k) => /^reference|audio/i.test(k)) && /ignored/.test(r.said), by + " leaves out what the model doesn't list: " + JSON.stringify(r.body));
  if (library) assert.ok(used.has("tvideo") && used.has("ivideo") && used.has("vedit"), "the library engine ran these steps");
  console.log("ok app player (" + by + ") sends every wired input under the listed name");
}
console.log("check-video-ports: OK");

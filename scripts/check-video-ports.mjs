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
const magixx = "magixx", legacy = "wavespeed-ai/magixx";
const videos = JSON.parse(readFileSync(new URL("./executors/video-models.json",import.meta.url)));
const row = { ...(videos[magixx] ?? videos[legacy]), id:magixx };
// Descriptions aren't copied to the pricing fixture. This wording used to
// trip the link-only check even when an uploaded video was accepted.
row.supported_parameters.parameters.reference_videos.description = "Up to 3 HTTPS video URLs or uploaded videos";
row.supported_parameters.parameters.reference_audios.description = "Up to 3 HTTPS audio URLs";
const LISTED = {
  [magixx]: ["text+image+video+audio", row.supported_parameters.parameters, row],
  "kling-4.0": ["text+image+video+audio", { mode: mode("image-to-video", "text-to-video", "reference-to-video", "video-edit", "video-extend"),
    task: { type: "string", options: ["generate", "edit", "extend"].map((value) => ({ value })) },
    videoUrl: text("Source video for editing or extending."), lastImageUrl: text("End frame in image or extend mode."), reference_images: { ...list(10), description: "Reference/edit mode. Up to 10 images including the optional start frame." }, reference_videos: list(3), reference_audios: list(5) }],
  "seedance/extend": ["text+video", { last_image: text("Optional last frame.") }],
  "latentsync": ["video+audio", {}, { pricing: { unit: "USD/input_audio_second", price_per_second: 0.01 } }],
  "speaks": ["text+video+audio", { audio: { type: "text", aliases: ["audioUrl"], description: "Optional sound." } }],
  "pixverse-v7": ["text+image+video+audio", {
    provider:{ type:"string", enum:["auto","fal"] }, mode:mode("auto","text-to-video","image-to-video","reference-to-video"),
    task:{ type:"string", options:[{value:"generate"}] }, reference_images:text("Up to 30 reference images."),
  }],
  "vidu-q4": ["image+audio", { reference_images: text("Up to 12 images. The start image counts as one of them.") }, { t2v: false }],
  "one image": ["text+image", { reference_images: { ...list(1), description: "The start image counts as one of them." } }],
  "voiced": ["image+audio", { reference_audios: text("Reference mode only. Enable generate_audio."), generate_audio: { type: "switch", default: false } }, { t2v: false }],
  "happy-wan": ["text+image+video+audio", { reference_audios: { ...list(5), description: "Public HTTPS audio links." } }],
  "couple": ["image+audio", { people: mode("single", "two"), left_audio: text("Left voice.", { showWhen: { people: "two" } }), right_audio: text("Right voice.", { showWhen: { people: "two" } }) }, { avatar: true }],
  "public couple": ["image+audio", { left_audio: text("Public HTTPS link."), right_audio: text("Public HTTPS link.") }, { avatar: true }],
  "interview": ["text+image+audio", { guest_image: text("Guest portrait."), guest_audio: text("Guest voice.") }],
  "kling-v3": ["text+image", { multi_prompt: text("Optional JSON array for multi-shot storyboards.", { placeholder: '[{"prompt":"Shot 1"}]' }), element_list: text("Optional JSON array.") }],
  "seedance-2.5-flash": ["text+image+video", { mode: mode("auto", "text-to-video", "video-edit", "video-extend", "motion-control") }],
  "p-video-2-pro": ["text+image+video+audio", { reference_images: text("URLs."), images: { ...list(9, ["reference_images"]), description: "Reference images. Images and start/end keyframes share a 9-image maximum." },
    start_image: text("Optional opening keyframe. Can be combined with reference media."), end_image: text("Optional ending keyframe. Can be combined with reference media.") }],
  "kling-v3-turbo": ["text+image", { multi_prompt: text("Optional JSON array for multi-shot storyboards. Use either prompt or multi_prompt.") }],
  "plain": ["text+image+video", { duration: { type: "number" } }],
  "priced": ["video", { quote_token: { type: "string", required: true } }],
};
LISTED[legacy] = LISTED[magixx];
const entry = (id) => ({ id, params: LISTED[id][1], defaults: {}, pricing: LISTED[id][2]?.pricing || {}, mods: LISTED[id][0].split("+"), description: "", t2v: LISTED[id][2]?.t2v !== false });

/* ---- the shared rules ---- */
const R = new Function("t", "esc", "_num", videoRules + `
const portIdx = (k)=> +(/\\d+$/.exec(k) || [1])[0];
return { videoPorts, videoPortCap, videoMode, videoModeOK, videoJobOpts, withVideoWires };`)((s) => s, String, Number);
const names = (type, id, opts) => Object.fromEntries(Object.entries(R.videoPorts(type, entry(id), opts)).map(([k, p]) => [k, (p.key || "sound") + (p.cap ? " " + p.cap : "") + (p.required ? " !" : "")]));

for(const type of ["tvideo","ivideo","vedit"]) same(names(type, legacy), names(type, magixx), type+" keeps MAGIXX ports after the rename");
same(names("tvideo", magixx), { ref:"reference_images 10", refvideo:"reference_videos 3", refaudio:"reference_audios 3" });
same(names("ivideo", magixx), { endframe:"last_image", ref:"reference_images 9", refvideo:"reference_videos 3", refaudio:"reference_audios 3" });
same(names("vedit", magixx), { ref:"reference_images 10" });
same(names("vedit", magixx, { task:"extend" }), { ref:"reference_images 10", refaudio:"reference_audios 3" });
same(names("tvideo", "kling-4.0"), { ref: "reference_images 10", refvideo: "reference_videos 3", refaudio: "reference_audios 5" }, "references of all three kinds");
same(names("ivideo", "kling-4.0"), { endframe: "lastImageUrl", ref: "reference_images 9", refvideo: "reference_videos 3", refaudio: "reference_audios 5" }, "the end frame has the name the entry gives it");
same(names("vedit", "kling-4.0", { mode: "video-edit" }).endframe, null, "an edit has no end frame here");
same(names("vedit", "kling-4.0", { mode: "video-extend" }).endframe, "lastImageUrl", "a longer clip can end on a picture");
same(names("vedit", "seedance/extend"), { endframe: "last_image" });
same(names("vedit", "latentsync"), { audio: "sound !" }, "a lip-sync model needs its sound");
same(names("vedit", "speaks"), { audio: "sound" }, "an optional sound is not demanded");
same(names("tvideo", "pixverse-v7"), { ref: "reference_images 30" }, "a limit given in words counts");
same(names("ivideo", "vidu-q4"), { ref: "reference_images 11" }, "the start picture takes one of the places");
same([names("ivideo", "one image"), R.videoPortCap("ivideo", entry("one image"), {}, "ref1"), names("tvideo", "one image")], [{}, 0, { ref: "reference_images 1" }], "or the only one, which leaves no port, not one without a limit");
same(names("lipsync", "couple"), {}, "one person needs one voice");
same(names("lipsync", "couple", { people: "two" }), { audio2: "right_audio !" });
same(names("tvideo", "interview"), { guest_image: "guest_image", guest_audio: "guest_audio" });
same(names("tvideo", "kling-v3"), { multi_prompt: "multi_prompt" }, "a shot list; saved elements need a start picture");
same(Object.keys(names("ivideo", "kling-v3")), ["multi_prompt", "element_list"]);
same(names("tvideo", "kling-v3-turbo"), { multi_prompt: "multi_prompt" }, "a list that goes out in place of the prompt (check-video-modes)");
same(names("ivideo", "p-video-2-pro"), { endframe: "end_image", ref: "reference_images 7" }, "the start picture and the end frame take two of the nine places");
same(names("tvideo", "p-video-2-pro"), { ref: "reference_images 9" });
same(names("ivideo", "kling-4.0").keyframes, null, "a list of pictures is not a text");
for (const type of ["tvideo", "ivideo", "vedit", "lipsync"]) same(names(type, "plain"), {}, "nothing listed, no port: " + type);

const kling = entry("kling-4.0"), kept = (type) => kling.params.mode.options.map((o) => o.value).filter((v) => R.videoModeOK(type, kling, "mode", v));
same(kept("tvideo"), ["text-to-video", "reference-to-video"], "a step offers only the jobs it can feed");
same(["tvideo", "ivideo", "vedit"].filter((type) => R.videoModeOK(type, kling, "mode", "hdr")), ["vedit"], "a job that starts from a clip needs one");
assert.ok(kept("ivideo").includes("image-to-video") && !kept("ivideo").includes("text-to-video"));
same(R.videoJobOpts("tvideo", kling, undefined, {}), { mode: "text-to-video" }, "the entry's default job starts from a picture this step doesn't have");
same(R.videoJobOpts("tvideo", kling, { mode: "text-to-video", seed: 1 }, { ref1: "x" }), { mode: "reference-to-video", seed: 1 }, "references choose the job that uses them");
same(R.videoJobOpts("ivideo", kling, undefined, {}), null, "a default the step can feed is left alone");
same(R.videoJobOpts("tvideo", kling, { mode: "text-to-video" }, { ref1: "", refvideo1: null }), { mode: "text-to-video" }, "a reference left empty changes nothing");
same(R.videoJobOpts("vedit", kling, { task: "extend" }, {}), { task: "extend", mode: "video-extend" }, "mode and a saved task name the same job");
same(R.videoJobOpts("vedit", kling, { task: "edit" }, {}), { task: "edit", mode: "video-edit" });
same(R.videoJobOpts("vedit", kling, { task: "generate" }, {}), { task: "generate" }, "no mode is added that contradicts the task");
same(names("vedit", "kling-4.0", { task: "extend" }).endframe, "lastImageUrl", "a saved task decides the ports too");
same(R.videoJobOpts("vedit", entry("seedance-2.5-flash"), { mode: "motion-control" }, {}), { mode: "motion-control" }, "a clip is enough for motion control");
same(R.videoJobOpts("vedit", entry("seedance-2.5-flash"), { task: "extend" }, {}), { task: "extend" }, "a default the step can feed needs no second name");
same(["tvideo", "ivideo", "vedit"].filter((type) => R.videoModeOK(type, entry("seedance-2.5-flash"), "mode", "motion-control")), ["vedit"]);
assert.equal(R.videoModeOK("lipsync", entry("couple"), "people", "two"), true);
assert.equal(R.videoModeOK("tvideo", entry("couple"), "people", "two"), false, "no second voice port, no choice for two people");
same((await R.withVideoWires("tvideo", { id: "not-loaded" }, {}, { refaudio1: "https://a/b.mp3" }, async (u) => u)).extra, { reference_audios: ["https://a/b.mp3"] }, "without a catalog a saved app's wires still go");
same((await R.withVideoWires("tvideo", { id: "not-loaded" }, {}, { presenter_image: "p", presenter_audio: "https://a/p.mp3", guest_image: "g", guest_audio: "https://a/g.mp3" }, async (u) => u)).extra,
  { presenter_image: "p", presenter_audio: "https://a/p.mp3", guest_image: "g", guest_audio: "https://a/g.mp3" }, "nor are the presenter and the guest dropped");
console.log("ok ports, names, limits and jobs come from the model's entry");

/* ---- the editor stops a run before anything is paid ---- */
{
  const graph = { nodes: [], links: [] };
  const E = editorVM(["writtenText", "sureText", "missingVideoInput", "refusedWire", "modelVideoPort", "videoExtraPorts", "withVideoJob"], {
    graph, TextEncoder, t: (s) => s, NODE_TYPES: { vedit: { modelKind: "video" }, lipsync: { modelKind: "video" }, tvideo: { modelKind: "video" }, ivideo: { modelKind: "video" } },
    catalogs: { video: Object.keys(LISTED).map(entry) }, catItem: (kind, id) => LISTED[id] ? entry(id) : null, byId: (id) => graph.nodes.find((n) => n.id === id),
    optNode: (n) => n.fields.optional === true,
    modelLabel: (n) => n.fields.model, liveNodeLabel: () => ({ name: "Step" }), videoRefSpec: () => null, imgSpec: () => null, plannedModel: (n) => n, effectiveModelFields: (n) => n.fields,
  }, "const portIdx = (k)=> +(/\\d+$/.exec(k) || [1])[0];\nconst REF_PORT_RE = /^ref\\d*$/, IMG_PORT_RE = /^img\\d*$/, EDIT_IMG_RE = /^image\\d*$/;\n" + videoRules);
  const step = (type, model, wired, modelOpts) => { const n = { id: "v", type, fields: { model, modelOpts } }; graph.nodes = [n];
    graph.links = wired.map((port, i) => ({ id: "l" + i, from: { node: "s" + i, port: "x" }, to: { node: "v", port } })); return n; };
  const fal = {provider:" FAL "}, pix = "pixverse-v7";
  for (const [type, ports, opts] of [
    ["vedit",["video"],{}], ["lipsync",["image","audio"],{}], ["ivideo",["image","endframe"],{}],
    ["tvideo",["ref1"],{}], ["tvideo",["refaudio1"],{}], ["tvideo",["refvideo1"],{}],
    ["tvideo",[],{mode:"reference-to-video"}], ["tvideo",[],{mode:"image-to-video"}],
    ["tvideo",[],{videoUrl:"https://example.test/file"}], ["ivideo",["image"],{task:"edit"}],
  ]) assert.match(E.missingVideoInput(step(type, pix, ports, {...opts,...fal})), /PixVerse V7 on fal takes text/);
  const movie = step("ivideo", pix, ["image","prompt"], fal);
  movie.fields.prompt = "short";
  graph.nodes.push({ id:"s1", type:"text", fields:{ text:"🦊".repeat(512)+"!" } });
  assert.match(E.missingVideoInput(movie), /2048 UTF-8 bytes/);
  graph.nodes[1].fields.text = "   "+"🦊".repeat(512)+"   ";
  assert.equal(E.missingVideoInput(movie), "");
  assert.match(E.missingVideoInput(step("vedit", magixx, ["video"])), /needs a prompt/);
  assert.match(E.missingVideoInput(step("vedit", magixx, ["video","prompt"], {mode:"video-edit",task:"extend"})), /mode and task/);
  assert.equal(E.missingVideoInput(step("ivideo", magixx, ["prompt","image","ref1","refvideo1"])), "");
  for (const [type, source] of [["ivideo", "image"], ["vedit", "video"]]) {
    const n = step(type, magixx, [source, "prompt", "modelOpts"]);
    n.fields.prompt = "saved";
    const prompt = { id:"s1", type:"text", fields:{ text:"   " } };
    graph.nodes.push(prompt, { id:"s2", type:"llm", fields:{} });
    assert.match(E.missingVideoInput(n), /needs a prompt/, "a blank Text replaces the saved prompt");
    prompt.fields.optional = true;
    assert.equal(E.missingVideoInput(n), "", "an empty optional Text keeps the saved prompt");
    prompt.type = "llm";
    n.fields.prompt = "";
    assert.equal(E.missingVideoInput(n), "", "a generated prompt is checked when it arrives");
  }
  assert.equal(E.missingVideoInput(step("vedit", "latentsync", ["video"])), "Step: latentsync needs “audio”. Connect it or pick another model.");
  assert.equal(E.missingVideoInput(step("vedit", "latentsync", ["video", "audio"])), "");
  assert.equal(E.missingVideoInput(step("lipsync", "couple", ["image", "audio"], { people: "two" })), "Step: couple needs “right voice”. Connect it or pick another model.");
  assert.match(E.missingVideoInput(step("ivideo", "not-listed", ["endframe", "ref1"])), /^$/, "a model that is not in the catalog is reported elsewhere");
  assert.match(E.refusedWire(step("vedit", "plain", ["audio"]), "audio"), /can’t send “audio” to plain/);
  assert.match(E.refusedWire(step("tvideo", "plain", ["refaudio1"]), "refaudio1"), /can’t send “ref audio 1” to plain/);
  assert.equal(E.refusedWire(step("tvideo", "kling-4.0", ["refvideo3"]), "refvideo3"), "");
  const four = step("tvideo", "kling-4.0", ["refvideo1", "refvideo2", "refvideo3", "refvideo4"]);
  assert.equal(E.refusedWire(four, "refvideo3"), "");
  assert.match(E.refusedWire(four, "refvideo4"), /takes up to 3 of these\. Remove the wire to “ref video 4”/);
  graph.nodes.push({ id: "s1", type: "vupload", fields: { optional: true } });
  assert.equal(E.refusedWire(four, "refvideo4"), "", "an empty optional input takes no place");
  assert.equal(E.refusedWire(step("tvideo", "kling-4.0", ["refvideo1", "refvideo4"]), "refvideo4"), "", "and neither does a gap");
  assert.equal(E.missingVideoInput(step("vedit", "priced", ["video"])), "Step: This model needs a price quote, which nanoodle can’t ask for yet. Pick another model.");
  assert.equal(E.missingVideoInput(step("vedit", "priced", ["video"], { quote_token: "saved" })), "", "a saved step that has its quote still runs");
  const shots = (words) => { const n = step("tvideo", "kling-v3", ["multi_prompt"]); graph.nodes.push({ id: "s0", type: "text", fields: { text: words } }); return E.missingVideoInput(n); };
  assert.equal(shots('[{"prompt":"a cat"}]'), "");
  assert.equal(shots("a cat, then a dog"), 'Step: “shots (JSON)” needs a JSON list, such as [{"prompt":"Shot 1"}]. Fix the text and run again.');
  // An optional input that was left empty brings nothing: it is no second voice, no reference and no list.
  const left = (type, model, port, source, fields, wired, modelOpts) => { const n = step(type, model, wired, modelOpts), i = wired.indexOf(port); graph.nodes.push({ id: "s" + i, type: source, fields: { optional: true, ...fields } }); graph.links[i].from.port = { upload: "image", aupload: "audio", text: "text" }[source]; return E.missingVideoInput(n); };
  assert.match(left("ivideo", "kling-4.0", "ref1", "upload", { image: "a.png" }, ["image", "endframe", "ref1"]), /takes an end frame or references, not both/);
  assert.equal(left("ivideo", "kling-4.0", "ref1", "upload", {}, ["image", "endframe", "ref1"]), "");
  assert.match(left("vedit", "latentsync", "audio", "aupload", {}, ["video", "audio"]), /needs “audio”/);
  // One that holds only a link is not empty.
  assert.equal(left("vedit", "latentsync", "audio", "aupload", { url: "https://a.test/voice.mp3" }, ["video", "audio"]), "");
  assert.match(left("ivideo", "kling-4.0", "ref1", "upload", { url: "https://a.test/a.png" }, ["image", "endframe", "ref1"]), /takes an end frame or references, not both/);
  assert.equal(left("tvideo", "kling-v3", "multi_prompt", "text", { text: "" }, ["multi_prompt"]), "");
  for (const s of ["This step can’t do “{mode}”. Use the {step} step, or pick another mode or model.", "The shots set the length: {n} s.", "If the shots have durations of their own, those set the length.",
    "The shots add up to {n} s. This model makes clips of {lengths} s. Change their durations.", "The video model list is unavailable. Check your connection and try again once it loads.", "instruction",
    "This model takes an end frame or references, not both. Remove one of them.", "“{port}” needs a JSON list, such as {example}. Fix the text and run again.", "{node}: {model} needs “{port}”. Connect it or pick another model.", "{node}: {model} takes up to {max} of these. Remove the wire to “{port}” or pick another model.",
    "{node}: {model} takes an end frame or references, not both. Remove one of them.", "This model needs “{port}”. Connect it or pick another model.",
    "This model needs a price quote, which nanoodle can’t ask for yet. Pick another model.",
    "“{port}” only takes a file with a public web link. Connect one made by another step, or pick another model."]) assert.ok(inAllLanguages(s), "not in all five languages: " + s);
  console.log("ok the editor names a missing sound or voice and a wire too many before the run");
}

/* ---- the app player: both engines send the same request ---- */
const html = readFileSync(new URL("../play.html", import.meta.url), "utf8");
const bundle = /<script id="njs-engine"[^>]*>\n([\s\S]*?)\n<\/script>/.exec(html), win = {};
if (bundle) new Function("window", bundle[1])(win);
catalog.video = Object.entries(LISTED).map(([id, [reads, parameters, more = {}]]) => ({ id, name: id, supported_parameters: { parameters }, pricing: more.pricing || {},
  architecture: { modality: reads + "->video" }, capabilities: { text_to_video: more.t2v !== false && !more.avatar, image_to_video: reads.includes("image"), video_to_video: reads.includes("video"), audio_input: reads.includes("audio") }, ...(more.avatar ? { tags: ["avatar"] } : {}) }));

catalog.video = catalog.video.filter(m=> m.id!==legacy);
catalog.video[catalog.video.findIndex(m=> m.id===magixx)] = row;
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const CLIP = "https://media.example.test/a.mp4", SONG = "https://media.example.test/a.mp3", WAV = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
const FILES = { shots: ["text", '\x60\x60\x60json\n[{"prompt":"a cat"}, {"prompt":"a dog"}]\n\x60\x60\x60'], words: ["text", "a cat, then a dog"], image: ["upload", PNG], video: ["vupload", CLIP], audio: ["aupload", SONG], wav: ["aupload", WAV], blank: ["upload", ""] };
for (const library of bundle ? [false, true] : [false]) {
  const used = new Set(), by = library ? "library" : "built-in";
  const player = (prepare) => loadEngine((ctx) => {
    prepare?.(ctx);
    ctx.URLSearchParams = URLSearchParams;
    ctx.localStorage = ctx.sessionStorage = { getItem: (k) => k === "ngpt_key" ? "test-api-key" : k === "njs_engine" ? (library ? "1" : "0") : null, setItem() {}, removeItem() {} };
    if (library) ctx.NanoodleEngine = { ...win.NanoodleEngine, RUNNERS: Object.fromEntries(Object.entries(win.NanoodleEngine.RUNNERS).map(([k, fn]) => [k, (...a) => { used.add(k); return fn(...a); }])) };
  }, { prepareRuntime: code => code.replace("return { mount, runGraph,",
    "return { mount, runGraph, quote(graph){STATE={graph};return nodeUnitUsdPlay(graph.byId('v'));},") });
  const app = player();
  const voice = { id:"voice", type:"aupload", fields:{ audio:SONG, duration:4 } };
  const wire = (node, port, out) => ({ id:port, from:{ node, port:out }, to:{ node:"v", port } });
  const avatar = { id:"v", type:"lipsync", fields:{ model:magixx, prompt:"Rain" } };
  assert.equal(await app.quote(app.materialize({ nodes:[avatar,voice], links:[wire("voice","audio","audio")] })), null, by+" no Avatar mode on MAGIXX");
  for (const [type, source] of [["ivideo","image"], ["vedit","video"]]) {
    const [kind, value] = FILES[source];
    const model = { id:"v", type, fields:{ model:magixx, prompt:"saved" } };
    const file = { id:"file", type:kind, fields:{ [source]:value } };
    const words = { id:"words", type:"text", fields:{ text:"   " } };
    const writer = { id:"writer", type:"llm", fields:{ model:"writer", prompt:"options" } };
    const links = [wire("file",source,source), wire("words","prompt","text"), wire("writer","modelOpts","text")];
    const notes = [];
    calls.length = 0;
    await app.runGraph(app.materialize({ nodes:[writer,words,model,file], links }), { onStatus: (_id, _status, msg) => { if (msg) notes.push(msg); } }).catch(e => notes.push(e.message));
    assert.match(notes.join(" | "), /needs a prompt/, by+" no prompt on "+type);
    assert.equal(calls.some(c => c.body), false, by+" no paid writer before rejecting "+type);
  }
  // wires: "file > port". Returns what was sent, and why nothing was.
  const send = async (type, model, wires, modelOpts, fields = {}) => {
    const nodes = [{ id: "v", type, fields: { model, prompt: "walk", ...fields, ...(modelOpts ? { modelOpts } : {}) } }], links = [], notes = [];
    wires.forEach((w, i) => { const [file, port] = w.split(" > "), [kind, value] = FILES[file], out = kind === "text" ? kind : file === "wav" ? "audio" : file === "blank" ? "image" : file;
      nodes.push({ id: "s" + i, type: kind, fields: { [out]: value, ...(value ? {} : { optional: true }) } }); links.push({ id: "l" + i, from: { node: "s" + i, port: out }, to: { node: "v", port } }); });
    calls.length = 0;
    await app.runGraph(app.materialize({ nodes, links }), { onStatus: (id, status, message) => { if (message) notes.push(message); } }).catch((e) => notes.push(e.message));
    const body = calls.find((c) => c.body && /generate-video/.test(c.url))?.body;
    if(body && model===magixx) assert.equal(body.model, magixx, by+" "+type+" sends today's MAGIXX id");
    return { body, said: notes.join(" | "), has: (...keys) => plainCopy(Object.fromEntries(keys.map((k) => [k, body?.[k] ?? null]))) };
  };
  let r = await send("tvideo", "kling-4.0", ["image > ref1", "image > ref2", "video > refvideo1", "audio > refaudio1"]);
  same(r.has("mode", "reference_images", "reference_videos", "reference_audios"), { mode: "reference-to-video", reference_images: [PNG, PNG], reference_videos: [CLIP], reference_audios: [SONG] }, by + " references: " + r.said);
  r = await send("tvideo", "kling-4.0", []);
  same(r.has("mode"), { mode: "text-to-video" }, by + " sends the job the menu shows");
  r = await send("tvideo", "kling-4.0", ["blank > ref1"], { mode: "text-to-video" });
  same(r.has("mode", "reference_images"), { mode: "text-to-video", reference_images: null }, by + " a reference left empty changes nothing: " + r.said);
  r = await send("ivideo", "kling-4.0", ["image > image", "image > endframe", "blank > ref1"]);
  same(r.has("mode", "lastImageUrl"), { mode: null, lastImageUrl: PNG }, by + " an empty reference does not cost the end frame: " + r.said);
  r = await send("ivideo", "kling-4.0", ["image > image", "image > endframe", "image > ref1"]);
  assert.ok(!r.body && /an end frame or references, not both/.test(r.said), by + " pays nothing for two inputs that rule each other out: " + r.said);
  r = await send("vedit", "kling-4.0", ["video > video"], { task: "extend" });
  same(r.has("mode", "task"), { mode: "video-extend", task: "extend" }, by + " mode and task agree");
  r = await send("vedit", "seedance-2.5-flash", ["video > video"], { mode: "motion-control" });
  same(r.has("mode"), { mode: "motion-control" }, by + " keeps a saved motion-control job");
  r = await send("vedit", "kling-4.0", ["video > video", "image > endframe"], { mode: "video-extend" });
  same(r.has("lastImageUrl", "last_image"), { lastImageUrl: PNG, last_image: null }, by + " end frame of a longer clip");
  r = await send("vedit", "seedance/extend", ["video > video", "image > endframe"]);
  same(r.has("last_image"), { last_image: PNG }, by + " end frame: " + r.said);
  const SAVED = "https://media.example.test/saved";   // copies in the saved settings, which no card shows
  r = await send("vedit", "seedance/extend", ["video > video", "image > endframe"], { last_image: SAVED });
  same(r.has("last_image", "videoUrl"), { last_image: PNG, videoUrl: CLIP }, by + " what is wired goes out, not a saved copy: " + r.said);
  r = await send("vedit", "latentsync", ["video > video", "wav > audio"], { audioUrl: SAVED });
  same(r.has("audioUrl", "audioDataUrl"), { audioUrl: null, audioDataUrl: WAV }, by + " a wired sound goes out alone, not beside a saved link: " + r.said);
  r = await send("vedit", "plain", ["video > video"], { videoUrl: SAVED, videoDataUrl: SAVED });
  same(r.has("videoUrl", "videoDataUrl"), { videoUrl: CLIP, videoDataUrl: null }, by + " and so does the clip: " + r.said);
  used.delete("vedit");
  r = await send("vedit", "latentsync", ["video > video", "audio > audio"]);
  same(r.has("audioUrl", "audioDataUrl"), { audioUrl: SONG, audioDataUrl: null }, by + " a linked sound: " + r.said);
  if (library) assert.ok(used.has("vedit"), "the library ran the edit with its required sound");
  r = await send("vedit", "latentsync", ["video > video", "audio > audio"], { audioDataUrl: SAVED });
  same(r.has("audioUrl", "audioDataUrl"), { audioUrl: SONG, audioDataUrl: null }, by + " a wired link replaces a saved sound file: " + r.said);
  r = await send("vedit", "latentsync", ["video > video", "wav > audio"]);
  same(r.has("audioUrl", "audioDataUrl"), { audioUrl: null, audioDataUrl: WAV }, by + " a sound file: " + r.said);
  r = await send("vedit", "latentsync", ["video > video"]);
  assert.ok(!r.body && /needs “audio”/.test(r.said), by + " pays nothing without the sound: " + r.said);
  r = await send("vedit", "priced", ["video > video"]);
  assert.ok(!r.body && /needs a price quote/.test(r.said), by + " sends nothing without the price quote this model asks for: " + r.said);
  r = await send("vedit", "priced", ["video > video"], { quote_token: "saved" });
  same(r.has("quote_token"), { quote_token: "saved" }, by + " a saved quote goes out: " + r.said);
  r = await send("ivideo", "vidu-q4", ["image > image", "image > ref1"]);
  same(r.has("reference_images"), { reference_images: [PNG] }, by + " references beside a start picture: " + r.said);
  r = await send("ivideo", "voiced", ["image > image", "audio > refaudio1"]);
  same(r.has("reference_audios", "generate_audio"), { reference_audios: [SONG], generate_audio: true }, by + " a voice turns on the switch that it needs: " + r.said);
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
  r = await send("lipsync", "public couple", ["image > image", "wav > audio", "audio > audio2"]);
  assert.ok(!r.body && /“left voice” only takes a file with a public web link/.test(r.said), by + " names the voice as the card does: " + r.said);
  r = await send("lipsync", "couple", ["image > image", "audio > audio"], { people: "two" });
  assert.ok(!r.body && /needs “right voice”/.test(r.said), by + " pays nothing without the second voice: " + r.said);
  r = await send("tvideo", "plain", ["audio > refaudio1", "image > ref1"]);
  assert.ok(!r.body && /can’t send “ref audio 1” to plain\. Remove that wire or pick another model\./.test(r.said), by + " pays nothing for what the model doesn't list: " + r.said);
  const pix = "pixverse-v7", big = "🦊".repeat(512), fal = { provider:" FAL " };
  FILES.route = ["text","fal"]; FILES.auto = ["text","auto"];
  r = await send("tvideo",pix,["route > modelOpts.provider","image > ref1"],{provider:"auto"});
  assert.ok(!r.body && /PixVerse V7 on fal/.test(r.said),by+" reject a fal wire with references: "+r.said);
  r = await send("tvideo",pix,["auto > modelOpts.provider","image > ref1"],fal);
  same(r.has("provider","reference_images"),{provider:"auto",reference_images:[PNG]},by+" restore auto with a wire: "+r.said);
  r = await send("ivideo",pix,["image > image"],{...fal,model:"stale",prompt:"stale",imageUrl:"stale",mode:" IMAGE-TO-VIDEO "},{prompt:" "+big+" "});
  same(r.has("model","prompt","provider","mode","imageDataUrl","imageUrl"),{model:pix,prompt:big,provider:"fal",mode:"image-to-video",imageDataUrl:PNG,imageUrl:null},by+" wired image and exact byte limit: "+r.said);
  r = await send("tvideo",pix,[],{...fal,image_url:PNG,mode:"image-to-video"});
  same(r.has("provider","image_url","mode"),{provider:"fal",image_url:PNG,mode:"image-to-video"},by+" one saved start: "+r.said);
  const writer = { id:"llm", type:"llm", fields:{model:"writer",prompt:"independent"} };
  const clip = { id:"v", type:"tvideo", fields:{model:pix,modelOpts:fal,prompt:"short"} };
  const words = { id:"prompt", type:"text", fields:{ text:big+"x" } }, notes = [];
  calls.length = 0;
  await app.runGraph(app.materialize({ nodes:[writer,clip,words], links:[wire("prompt","prompt","text")] }), {onStatus:(_id,_status,msg)=>{ if(msg) notes.push(msg); }}).catch(e => notes.push(e.message));
  assert.match(notes.join(" | "), /2048 UTF-8 bytes/);
  assert.equal(calls.some(c=>c.body),false,by+" overlong wired prompt stops before the writer");
  // The selected model owns the job. A saved or wired options object
  // from a MAGIXX graph cannot replace a different model at submission.
  for(const model of [legacy," magixx "]){
    r = await send("tvideo", pix, [], {model,provider:"auto"});
    same(r.has("model","provider"), {model:pix,provider:"auto"}, by+" stale MAGIXX option: "+r.said);
    FILES.settings = ["text",JSON.stringify({model,provider:"auto"})];
    r = await send("tvideo", pix, ["settings > modelOpts"]);
    same(r.has("model","provider"), {model:pix,provider:"auto"}, by+" wired MAGIXX option: "+r.said);
  }
  const uploaded = "data:video/mp4;base64,QUJD";
  FILES.video[1] = uploaded;
  try {
    r = await send("tvideo", magixx, ["video > refvideo1"], {seed:"2147483647",generateAudio:"OFF"});
    same(r.has("mode","reference_videos","seed","generate_audio","generateAudio"),{
      mode:"reference-to-video",reference_videos:[uploaded],seed:2147483647,generate_audio:false,generateAudio:null
    },by+" MAGIXX takes uploaded clips: "+r.said);
  } finally { FILES.video[1] = CLIP; }
  r = await send("tvideo", magixx, [], {images:JSON.stringify([PNG]),audios:[SONG]});
  same(r.has("mode","reference_images","reference_audios","images","audios"),{
    mode:"reference-to-video",reference_images:[PNG],reference_audios:[SONG],images:null,audios:null
  },by+" MAGIXX sends saved references exactly once: "+r.said);
  r = await send("tvideo", magixx, [], {}, {prompt:"x".repeat(14999)+"🦊"});
  assert.equal(r.body?.prompt?.length,14999,by+" MAGIXX fits UTF-16 prompt before sending: "+r.said);
  for(const [task,duration] of [["edit",null],["extend","5"]]){
    r = await send("vedit", legacy, ["video > video"], {task});
    same(r.has("model","mode","resolution","duration","aspect_ratio"),
      {model:magixx,mode:"video-"+task,resolution:"720p",duration,aspect_ratio:null},
      by+" MAGIXX "+task+" defaults only the dimensions it accepts: "+r.said);
  }
  const dims = { duration:"8", aspect:"9:16", resolution:"1080p" };
  r = await send("vedit", magixx, ["video > video","image > ref1"], {mode:"auto",generate_audio:false}, dims);
  same(r.has("mode","videoUrl","duration","aspect_ratio","resolution","reference_images","generate_audio"),
    {mode:"video-edit",videoUrl:CLIP,duration:null,aspect_ratio:null,resolution:"1080p",reference_images:[PNG],generate_audio:false},
    by+" MAGIXX edit uses only source length: "+r.said);
  r = await send("vedit", magixx, ["video > video","audio > refaudio1"], {task:"extend"}, dims);
  same(r.has("mode","task","aspect_ratio","reference_audios"),{mode:"video-extend",task:"extend",aspect_ratio:null,reference_audios:[SONG]},by+" MAGIXX extend: "+r.said);
  assert.equal(Number(r.body.duration),8);
  r = await send("ivideo", magixx, ["image > image","image > ref1","video > refvideo1"], {mode:"auto"});
  same(r.has("mode","imageDataUrl","reference_images","reference_videos"),
    {mode:"reference-to-video",imageDataUrl:PNG,reference_images:[PNG],reference_videos:[CLIP]},by+" MAGIXX first frame plus references: "+r.said);
  r = await send("ivideo", magixx, ["image > image","image > endframe"]);
  same(r.has("imageDataUrl","last_image","reference_images"),{imageDataUrl:PNG,last_image:PNG,reference_images:null},by+" MAGIXX frames: "+r.said);
  for(const [type,wires,opts] of [
    ["vedit", ["video > video","audio > refaudio1"], {mode:"video-edit"}],
    ["vedit", ["video > video","video > refvideo1"], {mode:"video-extend"}],
    ["vedit", ["video > video"], {mode:"video-edit",task:"extend"}],
    ["ivideo", ["image > image","image > endframe","image > ref1"]],
    ["ivideo", ["image > image",...Array.from({length:10},(_,i)=>"image > ref"+(i+1))]],
    ["tvideo", ["wav > refaudio1"]],
    ["tvideo", [], {mode:"reference-to-video"}],
    ["tvideo", [], {reference_images:["http://media.example.test/ref.png"]}],
    ["tvideo", [], {audios:[WAV]}],
    ["tvideo", [], {reference_videos:[1]}],
    ["tvideo", [], {generate_audio:"sometimes"}],
    ["tvideo", [], {seed:2147483648}],
    ["tvideo", [], {seed:1.5}],
  ]){
    r = await send(type,magixx,wires,opts);
    assert.ok(!r.body && /references?|prompt|mode|task|takes|seed|sound|public|limit|can’t send/i.test(r.said),by+" MAGIXX prevents incompatible inputs before payment: "+wires+" "+JSON.stringify(opts)+" "+r.said);
  }
  // A new graph can meet an old list, and a saved graph can outlive the old id.
  // The GET is the only source of facts. Start a fresh player for each list.
  const previous = { ...row, id:legacy }, stale = structuredClone(previous);
  stale.supported_parameters.max_prompt_characters = 40;
  const full = catalog.video;
  for(const [model, rows] of [[legacy,[row]], [magixx,[previous]], [legacy,[stale,row]], [magixx,[row,stale]],
    [legacy,[]], [magixx,[{ id:"other" }]]]){
    catalog.video = rows;
    const clip = { id:"v", type:"tvideo", fields:{ model, prompt:"x".repeat(15001), resolution:"720p", duration:"5" } };
    const source = rows.length && rows[0].id!=="other"
      ? { id:"opt", type:"text", fields:{ text:JSON.stringify({ model:legacy, prompt:"stale", images:[PNG] }) } }
      : { id:"opt", type:"llm", fields:{ model:"writer", prompt:"choose options" } };
    const runner = player(), graph = runner.materialize({ nodes:[source,clip], links:[wire("opt","modelOpts","text")] });
    const notes = [];
    calls.length = 0;
    await runner.runGraph(graph, { onStatus:(_,s,msg)=>{ if(s==="error") notes.push(msg); } }).catch(e=>notes.push(e.message));
    assert.ok(calls.some(c=> c.url.includes("/video-models")), by+" consults the video list for "+model);
    assert.equal(graph.byId("v").fields.model, model, by+" preserves the saved graph");
    const sent = calls.filter(c=> c.body);
    if(source.type==="llm"){
      assert.equal(sent.length, 0, by+" a missing model stops the options writer too");
      assert.match(notes.join(" | "), /no longer available|model list is unavailable/);
    }else{
      assert.equal(sent.length, 1, by+" one MAGIXX request: "+notes);
      assert.equal(sent[0].body.model, magixx);
      assert.equal(sent[0].body.prompt, "x".repeat(15000));
      same(sent[0].body.reference_images, [PNG]);
      assert.ok(Math.abs((await runner.quote(graph)) - 0.365)<1e-9, by+" prices the resolved MAGIXX model");
    }
  }
  // A writer can choose MAGIXX even though the saved model needs no list.
  // Hold the lookup open: starting it concurrently with a paid writer is too late.
  for(const [selected, available] of [[legacy,true],[magixx,false],["other/magixx",false]]){
    const gate = Promise.withResolvers();
    catalog.video = available ? [{ id:magixx, supported_parameters:{ parameters:{
      duration:{type:"integer",min:4,max:30,default:5},
      resolution:{type:"string",default:"720p",options:[{value:"720p"}]},
    } } }] : [];
    const runner = player(ctx=>{
      const read = ctx.fetch;
      ctx.fetch = async (url, init)=>{
        const reply = await read(url, init);
        if(url.includes("/video-models")) await gate.promise;
        if(url.includes("/chat/completions")) return Response.json({ choices:[{message:{content:selected}}] });
        return reply;
      };
    });
    const writer = { id:"choose", type:"llm", fields:{ model:"chat", prompt:"Choose a video model" } };
    const graph = runner.materialize({ nodes:[writer,{id:"v",type:"tvideo",fields:{model:"other",prompt:"Snow"}}],
      links:[wire("choose","model","text")] });
    calls.length = 0;
    const running = runner.runGraph(graph, {}).catch(e=>e.message);
    await new Promise(setImmediate);
    assert.ok(calls.some(c=> c.url.includes("/video-models")), by+" starts the video lookup");
    assert.equal(calls.some(c=> c.body), false, by+" waits for the list before submitting chat");
    gate.resolve();
    await running;
    const sends = calls.filter(c=> c.body).map(c=> c.body);
    assert.equal(sends[0]?.model, "chat", by+" a missing list alone cannot block a writer that may choose an ordinary model");
    if(available){
      assert.equal(calls.filter(c=> c.url.includes("/video-models")).length, 1);
      same(sends.slice(1), [{model:magixx,prompt:"Snow",duration:"5",resolution:"720p"}], by+" honors the catalog defaults");
    }else if(selected===magixx) assert.equal(sends.length,1,by+" cannot send MAGIXX without its row");
    else assert.equal(sends[1]?.model, selected, by+" an ordinary choice still works offline");
  }
  catalog.video = full;
  if (library) assert.ok(used.has("tvideo") && used.has("ivideo") && used.has("vedit"), "the library engine ran these steps");
  console.log("ok app player (" + by + ") sends every wired input under the listed name");
}
console.log("check-video-ports: OK");

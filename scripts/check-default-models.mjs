// What a fresh node starts on: the pinned model, and when that leaves the catalog the cheapest one that runs on an
// untouched card. Rows are cut-down NanoGPT catalog entries (December 2026), read by the editor's own normAudio and normVideo.
import assert from "node:assert/strict";
import { editorForSite } from "./lib/editor-runtime.mjs";
import { probeSite } from "./lib/probe-site.mjs";

const { editorSource, editorVM, videoRules } = editorForSite(probeSite());

const pin = { llm:"tencent/hy4.1-flash", vision:"tencent/hy4.1-flash", image:"meta/muse-image/text-to-image", edit:"meta/muse-image-2", inpaint:"pruna-ai/p-image/edit", tvideo:"ltx-2-19b", ivideo:"kandinsky6-lite",
  vedit:"blackforestlabs/flux-3/edit-video", lipsync:"longcat-avatar-1.5", tts:"gpt-4o-mini-tts-2025-12-15", music:"ACE-Step-v1.5-Turbo",
  remix:"mureka-ai/mureka-v7.6/extend-song", transcribe:"Whisper-Large-V3" };
const wantsLink = editorSource.match(/^const remixWantsLink = .*$/m)[0];
const audio = editorVM(["normAudio", "voiceSampleSpec"], { VOICE_SAMPLES:{}, SONG_SPLITTER:"demucs", VIDEO_SOUND_MODEL:"mmaudio-v2", audioPriceLabel:()=>"", EST:{ ttsChars:400 },
  audioUnitUsd:(p)=> p.per_generation ?? p.per_thousand_chars ?? p.per_minute ?? p.per_second*30 }, wantsLink).normAudio;
const row = (id, modality, input, capabilities, pricing, supported_parameters={}, description="")=>
  audio({ id, architecture:{ modality, input_modalities:input }, capabilities, pricing, supported_parameters, description });
const video = editorVM(["normVideo","avatarAudioMax"], { applyVideoQuotePricing:(id, p)=>p, videoUnitUsd:p=>p.usd }, videoRules).normVideo;
const clip = (id, modality, usd, capabilities, more)=> video({ id, architecture:{ modality }, pricing:{ usd }, capabilities, ...more });
const t2v = { text_to_video:true, image_to_video:true }, i2v = { image_to_video:true };
const speak = { text_to_speech:true }, sing = { text_to_music:true }, hear = { speech_to_text:true }, voices = { voices:["alloy"] };
const catalogs = {
  // The newest rows come first and are the dear ones: a new card must not start on them.
  chat:[{ id:"maker/new-and-dear", vision:true, sortUsd:9 }, { id:"google/gemini-3.8-flash", vision:true, sortUsd:.2 }, { id:pin.llm, vision:true, sortUsd:.05 }],
  image:[{ id:"new-super-resolution", gen:true, inpaint:true, sortUsd:.025 }, { id:"maker/dear-edit", edit:true, sortUsd:.4 }, { id:"meta/muse-image/edit", edit:true, sortUsd:.011 }, { id:pin.edit, edit:true, sortUsd:.01 }, { id:pin.image, gen:true, sortUsd:.011 }, { id:pin.inpaint, inpaint:true, sortUsd:.01 }],
  video:[
    // Cheaper or with a longer audio limit than the plain models below, but dear, or in need of a wire these cards have no port for.
    clip("bytedance/seedance-2.6-flash", "text+image+video+audio->video", .8, { ...t2v, video_to_video:true, audio_input:true }, { description:"Animate a portrait with up to 120 seconds of audio." }),
    clip("longcat-avatar-1.6", "image+audio->video", .02, { ...i2v, audio_input:true }, { description:"Animate one person from an image and speech audio. Clips are limited to 64 seconds of audio.",
      supported_parameters:{ parameters:{ left_audio:{}, right_audio:{} } } }),
    clip("kling-v2-avatar-standard", "image->video", .02, i2v, { tags:["avatar"] }),
    clip("kling-v30-std-motion-control", "image+video->video", .02, i2v),
    { id:"new-avatar", t2v:true, i2v:true, avatar:true, audioMax:8, sortUsd:.05 }, { id:"new-t2v", t2v:true, sortUsd:1.9 }, { id:"new-i2v", i2v:true, sortUsd:15 },
    clip("cheap-t2v", "text->video", .1, { text_to_video:true }), clip("cheap-i2v", "image->video", .1, i2v), { id:"long-avatar", i2v:true, avatar:true, audioMax:120, sortUsd:.2 }, { id:"cheap-song-video", musicVideo:true, sortUsd:.01 },
    { id:"cheap-upscaler", v2v:true, sortUsd:.01 }, { id:"maker/video-edit", v2v:true, sortUsd:.3 }, { id:"maker/video-edit-pro", v2v:true, sortUsd:2 },
    ...[["tvideo","t2v"],["ivideo","i2v"],["vedit","v2v"],["lipsync","avatar"]].map(([type, flag])=>({ id:pin[type], [flag]:true, i2v:type!=="tvideo", sortUsd:.2 }))],
  audio:[
    row("zonos2", "text+audio->audio", ["text","audio"], speak, { per_generation:.0001 }),
    row("chatterbox/text-to-speech", "text+audio->audio", ["text","audio"], speak, { per_thousand_chars:.0001 }, voices),
    row("maker/voice-design", "text->audio", ["text"], speak, { per_thousand_chars:.0001 }),
    row("maker/flash-tts-preview", "text->audio", ["text"], speak, { per_thousand_chars:.0001 }, voices),
    row("maker/old-tts", "text->audio", ["text"], speak, { per_thousand_chars:.0001 }, voices, "Good voices. Will be retired when the maker shuts it down on Dec 18, 2026."),
    row("maker/dear-tts", "text->audio", ["text"], speak, { per_thousand_chars:.1 }, voices),
    row("maker/fair-tts", "text->audio", ["text"], speak, { per_thousand_chars:.01 }, voices),
    row("mmaudio-v2", "text+video->audio", ["text","video"], {}, { per_second:.00001 }),
    row("ACE-Step-1.5", "text->music", ["text"], sing, { per_second:.00001 }, {}, "Guide genre with style tags and required custom lyrics."),
    row("yue2-3b/text-to-music", "text->music", ["text"], sing, { per_generation:.0001 }, { lyrics:{ required:true } }),
    row("maker/v9/generate-song", "text->music", ["text"], sing, { per_generation:.0001 }),
    row("maker/sound-effects/v3", "text->audio", ["text"], {}, { per_second:.00001 }),
    row("maker/fair-music", "text->music", ["text"], sing, { per_generation:.02 }),
    row("kotoba-stt", "audio->text", ["audio"], hear, { per_minute:.00001 }, { language_required:true }),
    row("Elevenlabs-STT", "audio->text", ["audio"], hear, { per_minute:.00001 }),
    row("maker/fair-stt", "audio->text", ["audio"], hear, { per_minute:.001 }),
    row("yue2-3b/music-to-music", "text+audio->music", ["text","audio"], { audio_to_music:true }, { per_generation:.0001 }, { lyrics:{ required:true } }),
    row("maker/extend-audio", "text+audio->audio", ["text","audio"], { audio_extension:true }, { per_second:.00001 }),
    row("minimax/music-cover", "text+audio->music", ["text","audio"], { music_cover:true }, { per_generation:.0001 }),   // these two only open a public link
    row("maker/link-cover", "text+audio->music", ["text","audio"], { music_cover:true }, { per_generation:.0001 }, { audio_url:{ type:"string" } }),
    row("maker/fair-cover", "text+audio->music", ["text","audio"], { music_cover:true }, { per_generation:.2 }),
    row(pin.tts, "text->audio", ["text"], speak, { per_thousand_chars:.001 }, voices), row(pin.music, "text->music", ["text"], sing, { per_second:.0001 }),
    row(pin.transcribe, "audio->text", ["audio"], hear, { per_minute:.0005 }), row(pin.remix, "text+audio->audio", ["text","audio"], { music_extension:true }, { per_generation:.055 }) ],
};
const NODE_TYPES = Object.fromEntries([["image","image","gen"],["inpaint","image","inpaint"],["tvideo","video","t2v"],["ivideo","video","i2v"],["vedit","video","v2v"],
  ["lipsync","video","avatar"],["tts","audio","tts"],["music","audio","music"],["remix","audio","remix"],["transcribe","audio","stt"],["llm","chat",""],["vision","chat","vision"],["edit","image","edit"]]
  .map(([type, modelKind, modelFilter])=>[type, { modelKind, modelFilter }]));
const declaration = editorSource.match(/const RECOMMENDED_DEFAULTS = \{[\s\S]*?\n\};/)[0];
const stubs = Object.fromEntries(["syncModelPickUI","updateNodePrice","refreshImageInputs","refreshAudioInputs","refreshAudioParams","refreshVideoInput","save"].map(name=>[name, ()=>{}]));
const { defModelFor, ensureModelForInput } = editorVM(["defModelFor","imageDefaultOk","passesFilter","lackedInput","ensureModelForInput"], { catalogs, NODE_TYPES, ...stubs }, declaration);
const fallback = { llm:"google/gemini-3.8-flash", vision:"google/gemini-3.8-flash", edit:"meta/muse-image/edit", image:"new-super-resolution", inpaint:"new-super-resolution", tvideo:"cheap-t2v", ivideo:"cheap-i2v", vedit:"maker/video-edit", lipsync:"long-avatar",
  tts:"maker/fair-tts", music:"maker/fair-music", remix:"maker/fair-cover", transcribe:"maker/fair-stt" };
for (const expected of [pin, fallback]) {
  for (const [type, id] of Object.entries(expected)) { assert.equal(defModelFor(type), id, type); console.log(type, id); }
  for (const kind of Object.keys(catalogs)) catalogs[kind] = catalogs[kind].filter(m=>!Object.values(pin).includes(m.id));
}
// Nothing fits: no model is better than one that cannot run. A short avatar still beats none.
catalogs.audio = catalogs.audio.filter(m=>!m.id.includes("fair") && !m.id.includes("dear"));
for (const type of ["tts","music","remix","transcribe"]) assert.equal(defModelFor(type), "", type+" must not start on a model that cannot run");
catalogs.video = catalogs.video.filter(m=>m.id!=="long-avatar");
assert.equal(defModelFor("lipsync"), "kling-v2-avatar-standard");   // takes a portrait and a voice, though its row lists no audio input
catalogs.video = catalogs.video.filter(m=>m.id!=="kling-v2-avatar-standard");
assert.equal(defModelFor("lipsync"), "new-avatar");

// A wire that the new card's model cannot take: its default when that fits, else the cheapest that does, never simply the newest.
Object.assign(NODE_TYPES.llm, { imageInputs:"vision", audioInput:"audio_input", videoInput:"video_input" });
catalogs.chat = [{ id:"default", vision:true, sortUsd:.1 }, { id:"dear", vision:true, audio_input:true, video_input:true, sortUsd:9 }, { id:"cheap", vision:true, audio_input:true, sortUsd:.05 }];
for (const [input, id] of Object.entries({ image:"default", audio:"cheap", video:"dear" })) {
  const n = { type:"llm", fields:{ model:"default" } };
  ensureModelForInput(n, input);
  assert.equal(n.fields.model, id, input+" into an LLM card");
}

// A changed publication date or a missing preferred model can change what
// a new card sends, even when the set of model IDs has stayed the same.
// Run the editor's own ordering, with a local response and no account.
const constants = ["VER_RE", "famSig", "verParts", "MODEL3D_IMAGE_DEFAULT", "DECIDE_DEFAULT_MODEL",
  "CLEANVOICE_DEFAULT_MODEL", "SONG_SPLITTER", "VIDEO_SOUND_MODEL"].map(name => {
  const line = editorSource.match(new RegExp("^(?:var|const) " + name + " = .*", "m"));
  assert(line, name);
  return line[0];
}).join("\n");
const extra = {
  model3d: { modelKind: "model3d" }, decide: { modelKind: "decision" },
  cleanvoice: { modelKind: "audio", modelFilter: "denoise" }, videosound: { modelKind: "audio", modelFilter: "videoSound" },
  splitsong: { modelKind: "audio", modelFilter: "stems" },
};
const lists = {}, rows = {};
const { defModelFor: choose, fetchCatalog } = editorVM(["defModelFor", "verDesc", "catalogEntry", "fetchCatalog"], {
  NODE_TYPES: extra, catalogs: lists, NANOGPT: "https://catalog.invalid", getKey: () => "",
  CATALOG: Object.fromEntries(["model3d", "decision", "audio"].map(kind => [kind, { url: "/" + kind, norm: r => ({ ...r }) }])),
  fetch: async url => Response.json({ data: rows[new URL(url).pathname.slice(1)] }),
}, constants);
async function load(kind, values) {
  rows[kind] = values;
  lists[kind] = await fetchCatalog(kind);
  assert(lists[kind]?.length, kind);
}
assert.equal(choose("model3d"), "tripo3d/v2.5");
const preferred = { id: "tripo3d/v2.5", created: 10 };
const firstMesh = { id: "mesh-a", created: 50 }, secondMesh = { id: "mesh-b", created: 100 };
await load("model3d", [firstMesh, secondMesh, preferred]);
assert.equal(choose("model3d"), preferred.id);
await load("model3d", [firstMesh, secondMesh, { ...preferred, nsfw: true, created: 150 }]);
assert.equal(choose("model3d"), secondMesh.id);
await load("model3d", [{ ...firstMesh, created: 200 }, secondMesh]);
assert.equal(choose("model3d"), firstMesh.id);
await load("model3d", [{ id: "mesh-v2.5" }, { id: "mesh-v2.10" }]);
assert.equal(choose("model3d"), "mesh-v2.10");
const judge = "perplexity/pplx-decider-v1.2";
assert.equal(choose("decide"), judge);
await load("decision", [{ id: "images", vision: true, created: 20 }, { id: judge, vision: true }]);
assert.equal(choose("decide"), judge);
await load("decision", [{ id: judge, vision: false }, { id: "images", vision: true }]);
assert.equal(choose("decide"), "images");
await load("decision", [{ id: "text-only", vision: false }]);
assert.equal(choose("decide"), "");
await load("audio", [{ id: "other", denoise: true }, { id: "elevenlabs/audio-isolation", denoise: true }]);
assert.equal(choose("cleanvoice"), "elevenlabs/audio-isolation");
await load("audio", [{ id: "first", denoise: true }, { id: "second", denoise: true }, { id: "song" }]);
assert.equal(choose("cleanvoice"), "second");
assert.equal(choose("videosound"), "mmaudio-v2");
assert.equal(choose("splitsong"), "demucs");
console.log("ok");

#!/usr/bin/env node
// Avatar / lipsync classification. Live catalog 2026-09-21 (GET /api/v1/video-models, no spend):
// image_to_video && audio_input was enough to land a model on the Avatar node, and the newest
// such row — minimax-h3/reference-to-video — became the node's default (same created stamp as
// MiniMax H3 Max Lip Sync, and it sorts first). That model wants reference_audios[], but the
// lipsync run posts audioUrl / audioDataUrl. The speech track is dropped and the call still bills.
// Wan 3.0 Prime, Wan 3.0 reference-to-video, and Seedance 2.5 (the omni id, not the talking-avatar
// id) have the same leak: their modality includes a source video this node cannot supply.
// 2026-10-16: HeyGen Avatar V is audio→video (no image_to_video). It must still land on Avatar
// when tagged avatar/lip-sync; Mureka Lyrics Video (audio→video, music tags) must stay off.
// 2026-12-10: PixVerse VibeMV is audio→video with music tags, but its track rides the standard
// audio_url param — the one key this node's submit sends — so it IS offered on the node, under
// a separate musicVideo flag: never an "avatar", never the node's default (defModelFor prefers
// a true avatar however new the music model is). Mureka still stays off: it addresses platform
// songs by song_id / upload_audio_id and declares no audio_url, so the node cannot feed it.
//
// Offline. Extracts normVideo (editor) and modelSuits (play / exported apps) and runs both against
// fixture rows copied from that catalog response. No browser, no API spend.

import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IDX = readFileSync(join(ROOT, "index.html"), "utf8");
const PLAY = readFileSync(join(ROOT, "play.html"), "utf8");

let fail = 0;
const ok = (c, m) => {
  if (!c) { fail++; console.log("  ✗ " + m); }
  else console.log("  ✓ " + m);
};

function extractFn(src, name) {
  const start = src.indexOf("function " + name + "(");
  if (start === -1) throw new Error(name + "() not found");
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error("could not brace-match " + name + "()");
}

const idxCtx = {};
vm.createContext(idxCtx);
// normVideo prices the picker chip before classifying. videoUnitUsd is stubbed (sortUsd stays 0).
// applyVideoQuotePricing lives in the pricing block, outside this extract, so stub it as identity —
// this file asserts avatar flags, not the H3 duration quote.
vm.runInContext(
  "function videoUnitUsd(){ return 0; }\n" +
  "function applyVideoQuotePricing(_id, pricing){ return pricing || {}; }\n" +
  extractFn(IDX, "avatarAudioMax") + "\n" + extractFn(IDX, "videoNeeds") + "\n" +
  extractFn(IDX, "normVideo") + "\nthis.normVideo = normVideo;",
  idxCtx,
);

const playCtx = { INPAINT_OK: {}, NEEDS_SRC_IDS: {} };
vm.createContext(playCtx);
vm.runInContext(extractFn(PLAY, "videoNeeds") + "\n" + extractFn(PLAY, "lackedInput") + "\n" + extractFn(PLAY, "modelSuits") + "\nthis.modelSuits = modelSuits;", playCtx);

// Shapes copied from the public video catalog (capabilities, modality, param keys, created).
// created stamps are what made reference-to-video the default: it ties H3 Max Lip Sync and
// the catalog's native order puts it first.
const PEOPLE_SINGLE = { type: "select", options: [{ value: "single" }, { value: "two" }], default: "single" };
const FIXTURES = [
  { id: "minimax-h3/reference-to-video", created: 1789689600,
    architecture: { modality: "text+image+audio->video" },
    capabilities: { image_to_video: true, audio_input: true, text_to_video: true },
    supported_parameters: { parameters: { reference_images: { type: "text" }, reference_audios: { type: "text" }, reference_videos: { type: "text" } } } },
  { id: "minimax/h3-max/lip-sync/image-to-video", created: 1789689600,
    architecture: { modality: "image+audio->video" },
    capabilities: { image_to_video: true, audio_input: true },
    supported_parameters: { parameters: { resolution: { type: "select" }, enable_transcription: { type: "switch" } } } },
  { id: "bytedance/seedance-2.5/talking-avatar", created: 1789603200,
    architecture: { modality: "image+audio->video" },
    capabilities: { image_to_video: true, audio_input: true },
    supported_parameters: { parameters: { resolution: { type: "select" }, audio: { type: "string" } } } },
  { id: "infinitetalk", created: 1788825600,
    architecture: { modality: "image+audio->video" },
    capabilities: { image_to_video: true, audio_input: true },
    supported_parameters: { parameters: { people: PEOPLE_SINGLE, audio: { type: "text" }, left_audio: { type: "text" }, right_audio: { type: "text" } } } },
  { id: "longcat-avatar-1.5", created: 1779494400,
    architecture: { modality: "image+audio->video" },
    capabilities: { image_to_video: true, audio_input: true },
    supported_parameters: { parameters: { resolution: { type: "select" } } } },
  { id: "longcat-avatar-1.5/multi", created: 1779494400,
    architecture: { modality: "image+audio->video" },
    capabilities: { image_to_video: true, audio_input: true },
    supported_parameters: { parameters: { left_audio: { type: "string" }, right_audio: { type: "string" } } } },
  { id: "bytedance/seedance-2.5", created: 1786060800,
    architecture: { modality: "text+image+video+audio->video" },
    capabilities: { text_to_video: true, image_to_video: true, video_to_video: true, audio_input: true },
    supported_parameters: { parameters: { mode: { type: "select" }, generate_audio: { type: "switch" } } } },
  { id: "bytedance/seedance-2.5-turbo", created: 1786060800,
    architecture: { modality: "text+image+video+audio->video" },
    capabilities: { text_to_video: true, image_to_video: true, video_to_video: true, audio_input: true },
    supported_parameters: { parameters: { generate_audio: { type: "switch" } } } },
  { id: "alibaba/wan-3.0-prime", created: 1787529600,
    architecture: { modality: "text+image+video+audio->video" },
    capabilities: { text_to_video: true, image_to_video: true, video_to_video: true, audio_input: true, audio_generation: true },
    supported_parameters: { parameters: { mode: { type: "select" }, enable_audio: { type: "switch" } } } },
  { id: "alibaba/wan-3.0/reference-to-video", created: 1786320000,
    architecture: { modality: "image+video+audio->video" },
    capabilities: { image_to_video: true, video_to_video: true, audio_input: true, audio_generation: true },
    supported_parameters: { parameters: { enable_audio: { type: "switch" } } } },
  { id: "minimax/h3-max", created: 1787702400,
    architecture: { modality: "text+image+video+audio->video" },
    capabilities: { text_to_video: true, image_to_video: true, video_to_video: true, audio_input: true },
    supported_parameters: { parameters: { reference_audios: { type: "text" }, mode: { type: "select" } } } },
  { id: "minimax-h3", created: 1785456000,
    architecture: { modality: "text+image+video+audio->video" },
    capabilities: { text_to_video: true, image_to_video: true, video_to_video: true, audio_input: true },
    supported_parameters: { parameters: { reference_audios: { type: "text" } } } },
  // These accept one driving audio track and do NOT take a source video. They stay on the node.
  { id: "music-video-generator", created: 1776124800,
    architecture: { modality: "text+image+audio->video" },
    capabilities: { text_to_video: true, image_to_video: true, audio_input: true },
    supported_parameters: { parameters: { prompt: { type: "string" } } } },
  { id: "lightricks/ltx-2.5/fast", created: 1786406400,
    architecture: { modality: "text+image+audio->video" },
    capabilities: { text_to_video: true, image_to_video: true, audio_input: true, audio_generation: true },
    supported_parameters: { parameters: { generateAudio: { type: "switch" } } } },
  { id: "wan-s2v", created: 1756857600,
    architecture: { modality: "image+audio->video" },
    capabilities: { image_to_video: true, audio_input: true },
    supported_parameters: { parameters: { resolution: { type: "select" } } } },
  // Preset-only talking avatar (live 2026-10-16). created kept below H3 lip-sync so the
  // default-avatar assertion in this file stays on the pre-HeyGen fixture set.
  { id: "heygen/avatar-v", created: 1780000000, name: "HeyGen Avatar V", category: "Avatars",
    tags: ["avatar", "lip-sync", "audio-driven"],
    architecture: { modality: "audio->video" },
    capabilities: { image_to_video: false, audio_input: true, text_to_video: false },
    supported_parameters: { parameters: { mode: { type: "select" }, avatar: { type: "select" }, resolution: { type: "select" } } } },
  { id: "heygen/avatar-iv", created: 1780000001, name: "HeyGen Avatar IV", category: "Avatars",
    tags: ["avatar", "lip-sync", "audio-driven"],
    architecture: { modality: "image+audio->video" },
    capabilities: { image_to_video: true, audio_input: true },
    supported_parameters: { parameters: { mode: { type: "select" }, avatar: { type: "select" }, resolution: { type: "select" } } } },
  // audio→video but lyrics/music — must NOT become an avatar via the preset-only path
  { id: "mureka/api/generate/lyrics-video", created: 1780000002, name: "Mureka 9.5 Lyrics Video", category: "video",
    tags: ["audio-to-video", "lyrics", "music"],
    architecture: { modality: "audio->video" },
    capabilities: { image_to_video: false, audio_input: true },
    supported_parameters: { parameters: { song_id: { type: "string" }, aspect_ratio: { type: "select" } } } },
  // Song→video generator (live catalog 2026-12-10): audio→video, music tags, but the track is a
  // required audio_url param — the node can feed it. Newest row in the set on purpose: offered
  // via musicVideo, and it must NOT capture the default from H3 Max Lip Sync.
  { id: "pixverse/music-video/vibemv", created: 1796860800, name: "PixVerse VibeMV", category: "video",
    tags: ["audio-to-video", "music-video"],
    architecture: { modality: "audio->video" },
    capabilities: { image_to_video: false, audio_input: true, video_generation: true },
    supported_parameters: { parameters: { audio_url: { type: "string" }, style: { type: "select" }, music_style: { type: "select" }, lyrics: { type: "text" }, lip_sync_switch: { type: "switch" }, resolution: { type: "select" }, aspect_ratio: { type: "select" } } } },
];

const NOT_AVATAR = [
  "minimax-h3/reference-to-video",
  "bytedance/seedance-2.5",
  "bytedance/seedance-2.5-turbo",
  "alibaba/wan-3.0-prime",
  "alibaba/wan-3.0/reference-to-video",
  "minimax/h3-max",
  "minimax-h3",
  "longcat-avatar-1.5/multi",
  "mureka/api/generate/lyrics-video",
];
const IS_AVATAR = [
  "minimax/h3-max/lip-sync/image-to-video",
  "bytedance/seedance-2.5/talking-avatar",
  "infinitetalk",
  "longcat-avatar-1.5",
  "music-video-generator",
  "lightricks/ltx-2.5/fast",
  "wan-s2v",
  "heygen/avatar-v",
  "heygen/avatar-iv",
];

const editor = new Map(FIXTURES.map((m) => [m.id, idxCtx.normVideo(m)]));
const play = new Map(FIXTURES.map((m) => [m.id, playCtx.modelSuits("lipsync", m)]));

for (const id of NOT_AVATAR) {
  ok(editor.get(id) && editor.get(id).avatar === false, "editor: " + id + " is not an avatar");
  ok(play.get(id) === false, "play: " + id + " is not offered on lipsync");
}
for (const id of IS_AVATAR) {
  ok(editor.get(id) && editor.get(id).avatar === true, "editor: " + id + " stays an avatar");
  ok(play.get(id) === true, "play: " + id + " stays offered on lipsync");
}

// The musicVideo class (2026-12-10): offered on the node, but not avatars — and disjoint from
// the avatar class, so nothing changes for the models that were already classified.
{
  const v = editor.get("pixverse/music-video/vibemv");
  ok(v && v.avatar === false, "editor: VibeMV is not labelled an avatar");
  ok(v && v.musicVideo === true, "editor: VibeMV is classified musicVideo (audio→video, track on audio_url)");
  ok(play.get("pixverse/music-video/vibemv") === true, "play: VibeMV is offered on lipsync");
  const mk = editor.get("mureka/api/generate/lyrics-video");
  ok(mk && mk.musicVideo === false, "editor: Mureka lyrics-video is not musicVideo either (song_id, no audio_url — the node cannot feed it)");
  for (const id of IS_AVATAR)
    ok(editor.get(id) && editor.get(id).musicVideo === false, "editor: " + id + " is not musicVideo (classes stay disjoint)");
  for (const id of NOT_AVATAR)
    ok(editor.get(id) && editor.get(id).musicVideo === false, "editor: " + id + " is not musicVideo");
}

// The lipsync submit path (both engines) names the speech track audioUrl / audioDataUrl.
// It never writes reference_audios. A reference model classified as an avatar therefore
// drops the track the user wired.
const genStart = IDX.indexOf("async genVideo(");
const genEnd = IDX.indexOf("async genChat(", genStart);
const gen = IDX.slice(genStart, genEnd > genStart ? genEnd : genStart + 4000);
ok(/audioUrl/.test(gen) && /audioDataUrl/.test(gen), "editor genVideo sends the lipsync track as audioUrl/audioDataUrl");
ok(!/reference_audios/.test(gen), "editor genVideo does not map that track onto reference_audios");

// Default Avatar model = newest non-nsfw avatar. With the reference row excluded, that is
// H3 Max Lip Sync (created 1789689600), not minimax-h3/reference-to-video.
const avatars = [...editor.values()].filter((m) => m.avatar && !m.nsfw);
const newest = Math.max(...avatars.map((m) => m.created || 0));
const newestIds = avatars.filter((m) => m.created === newest).map((m) => m.id);
ok(newestIds.length === 1 && newestIds[0] === "minimax/h3-max/lip-sync/image-to-video",
  "editor default avatar is H3 Max Lip Sync, got " + JSON.stringify(newestIds));
ok(!avatars.some((m) => m.id === "minimax-h3/reference-to-video"),
  "editor default set no longer includes H3 reference-to-video");

// The default itself, through the real defModelFor: the picker-inclusive list (avatar ||
// musicVideo, newest first — VibeMV's created stamp beats every avatar's) must still resolve
// to a true avatar. Song→video models are offered, never defaulted.
{
  const defCtx = {
    NODE_TYPES: { lipsync: { modelKind: "video", modelFilter: "avatar" } },
    RECOMMENDED_DEFAULTS: {},
    MODEL3D_IMAGE_DEFAULT: "", DECIDE_DEFAULT_MODEL: "", CLEANVOICE_DEFAULT_MODEL: "",
    catalogs: { video: [...editor.values()].sort((a, b) => (b.created || 0) - (a.created || 0)) },
  };
  vm.createContext(defCtx);
  vm.runInContext(
    extractFn(IDX, "lackedInput") + "\n" + extractFn(IDX, "passesFilter") + "\n" +
    extractFn(IDX, "imageDefaultOk") + "\n" +
    extractFn(IDX, "defModelFor") + "\nthis.defModelFor = defModelFor;",
    defCtx,
  );
  const first = defCtx.catalogs.video[0];
  ok(first && first.id === "pixverse/music-video/vibemv",
    "fixture sanity: VibeMV sorts first in the picker-inclusive list (newest), got " + (first && first.id));
  ok(defCtx.defModelFor("lipsync") === "minimax/h3-max/lip-sync/image-to-video",
    "defModelFor(lipsync) still defaults to H3 Max Lip Sync, got " + defCtx.defModelFor("lipsync"));
}

// Topaz Video Upscale is refused without the token of a price quote, which no step can ask for: neither page offers it.
{
  const topaz = (parameters) => ({ id: "topaz/video/upscale", capabilities: { video_generation: true, video_to_video: true, nsfw: true }, architecture: { modality: "video->video" }, supported_parameters: { parameters } });
  const offered = (m) => {
    const ctx = { m: idxCtx.normVideo(m) };
    vm.runInNewContext(extractFn(IDX, "lackedInput") + "\n" + extractFn(IDX, "passesFilter") + "\nthis.fits = passesFilter(m, 'v2v');", ctx);
    return ctx.fits + " " + playCtx.modelSuits("vedit", m);
  };
  ok(offered(topaz({ algorithm: { type: "select" }, quote_token: { type: "string", required: true } })) === "false false", "a model that needs a price quote is not offered on Video edit");
  ok(offered(topaz({ algorithm: { type: "select" }, quote_token: { type: "string" } })) === "true true", "one that can do without is");
}

if (fail) {
  console.error("\n✗ " + fail + " avatar-classify checks failed");
  process.exit(1);
}
console.log("\n✓ avatar classify: omni/reference models stay off the Avatar node; real talking avatars (incl. preset-only HeyGen Avatar V) stay on; song_id lyrics video stays off; audio_url song→video (VibeMV) is offered as musicVideo — never an avatar, never the default. Both engines agree.");

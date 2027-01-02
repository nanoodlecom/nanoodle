import { createHash } from "node:crypto";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { caseDigest } from "./inventory.mjs";
import { badNetwork, checkUploads, motionEdits, noExamples, trainedGame } from "./probes.mjs";
import { faceRequest } from "./surveys.mjs";

// These workflows only serialize settings. Never let the basic run turn a
// Network recipe into a Game, even if a fixture gains a new node or wire.
const localRecipeSamples = new Set([
  "run/game-networks#three-local-recipes", "run/game-networks#override-with-text",
  "run/voice-network#local", "run/voice-network#wired-pronunciations", "run/voice-network#named-cast",
  "run/voice-network#text-settings", "run/voice-network#voice-overrides", "run/voice-network#delivery-array",
]);
const localRecipeTypes = new Set(["text", "collisionnet", "effectsnet", "steeringnet", "voicenet"]);
const castRefusals = new Set([
  "duplicate-person", "bad-id", "unknown-profile", "bad-label", "too-many-people", "array-cast",
].map(name => "run/voice-network#" + name));
// These wires would discard part of the user's input. The kit's refused
// assertion requires zero requests, zero cost and no started steps, even
// when a paid step comes before the bad wire. Keep the Python output names.
const mediaRefusals = new Map([
  ["provider/llm-media#catalog-no-vision", "Out"],
  ["provider/llm-media#catalog-no-audio", "Out"],
  ["provider/llm-video#catalog-no-video", "Out"],
  ["provider/vision#catalog-no-vision", "Out"],
  ["provider/edit#catalog-max-input", "Out"],
  ["provider/edit#catalog-silent-on-input", "Out"],
  ["run/preflight-inputs#wires-in-another-order", "Edit"],
  ["run/preflight-machine#blind-model-with-a-wired-picture", "Broken"],
  ["run/preflight-model#wired-model-that-cannot-see", "Broken"],
]);
// A failed preflight must still name every terminal step in Python, even
// one it prevented from running. Keep the error code independent of the kit.
const audioRefusals = new Map([
  ["provider/speech-limits#numeric-instructions", ["invalid-setting", "Title", "Voice"]],
  ["provider/speech-limits#numeric-bytes", ["unsupported-model-input", "Title", "Voice"]],
  ["provider/qwen-speech#too-wide", ["unsupported-model-input", "Voice"]],
  ["provider/qwen-speech#missing-prompt", ["missing-input", "Voice"]],
  ...["blank-override", "non-text-override"].map(name => ["provider/qwen-speech#" + name, ["invalid-setting", "Voice"]]),
  ["provider/qwen-transcribe#too-short", ["unsupported-model-input", "Words"]],
  ...["language", "language-override", "no-times"].map(name => ["provider/qwen-transcribe#" + name, ["invalid-setting", "Words"]]),
  ...["wired-times", "wired-speakers"].map(name => ["provider/qwen-preflight#" + name, ["invalid-setting", "Title", "Words"]]),
  ...["unlisted-format", "long-instructions", "long-override", "long-alias"]
    .map(name => ["provider/speech-options#" + name, ["invalid-setting", "Title", "Speech"]]),
  ...["too-wide", "too-many"].map(name => ["provider/speech-bytes#" + name, ["unsupported-model-input", "Title", "Voice"]]),
]);
const magixx = "jobs/video-magixx#";
const discoverVideo = magixx + "discover-canonical";
const writerVideo = magixx + "writer-selects-model";
const overrideVideo = magixx + "model-override-precedence";
const missingVideos = new Map([
  [magixx + "missing-listing", "magixx"],
  [magixx + "missing-before-options", "wavespeed-ai/magixx"],
]);
const similarVideo = magixx + "similar-id";
const compatibility = "jobs/video-compatibility#";
const pixverse = "jobs/pixverse-provider#";
const fabric = "jobs/video-fabric#";
const fabricDefaults = fabric + "version-defaults";
const speakers = "jobs/video-speakers#";
const trainedPorts = ["trained", "trained2", "trained3", "trained4"];
const savedOverflow = "media/game-trained#saved-plus-one";
const networkRefusals = new Map([
  [savedOverflow, ["g", ["trained5"], "{{text:gale}}"]],
  [badNetwork, ["t", ["network"], "hello"]],
  ["media/game-trained#source-needed-for-edit", ["t", ["network"], "{{text:gale}}"]],
  ["media/game-trained#invalid-text", ["g", ["trained2"], "hello"]],
  ["media/game-trained#too-many", ["g", [...trainedPorts, "trained5"], "{{text:tide}}"]],
]);
const videoCase = id => [magixx, compatibility, pixverse, fabric, speakers].some(prefix => id.startsWith(prefix));
const videoRefusals = new Map([
  ...["pair-needs-right", "pair-needs-primary", "pair-needs-both-settings", "mode-needs-right", "people-needs-right"]
    .map(name => [speakers + name, ["missing-input", "LLM", "Avatar / lipsync"]]),
  ...["mode-single", "people-single"].map(name => [speakers + name, ["unsupported-model-input", "LLM", "Avatar / lipsync"]]),
  [fabric + "version-audio-ceiling", ["unsupported-model-input", "LLM", "Avatar / lipsync"]],
  // The writer feeds the version port here. Only the avatar is a graph output.
  [fabric + "beyond-every-version", ["unsupported-model-input", "Avatar / lipsync"]],
  ...["resolution-not-in-v1", "resolution-not-in-v2", "unknown-version"]
    .map(name => [fabric + name, ["invalid-setting", "LLM", "Avatar / lipsync"]]),
  ...["conflicting-task-and-mode", "generate-with-source"].map(name => [magixx + name, ["invalid-setting", "Video edit"]]),
  [magixx + "edit-needs-prompt", ["missing-input", "LLM", "Video edit"]],
  [magixx + "empty-reference-job", ["missing-input", "Text→Video"]],
  ...["explicit-text-with-reference", "four-video-references", "four-audio-references"]
    .map(name => [magixx + name, ["unsupported-model-input", "Text→Video"]]),
  ...["frame-and-reference", "first-frame-plus-ten-references"]
    .map(name => [magixx + name, ["unsupported-model-input", "Image→Video"]]),
  ...["edit-cannot-use-audio", "extension-cannot-use-video-reference"]
    .map(name => [magixx + name, ["unsupported-model-input", "Video edit"]]),
  ...["audio-upload", "image-alias-needs-https", "clip-needs-https"].map(name => [magixx + name, ["invalid-input", "Text→Video"]]),
  [magixx + "audio-needs-https", ["invalid-input", "Video edit"]],
  ...["seed-out-of-range", "fractional-seed", "invalid-sound-switch"]
    .map(name => [magixx + name, ["invalid-setting", "Text→Video"]]),
  [compatibility + "avatar-cannot-send-a-clip", ["unsupported-model-input", "LLM", "Avatar / lipsync"]],
  ...["wire-selects-clip-and-sound", "required-clip-before-options", "text-only-cannot-take-a-voice"]
    .map(name => [compatibility + name, ["unsupported-model-input", "Avatar / lipsync"]]),
  [compatibility + "text-only-cannot-take-a-first-frame", ["unsupported-model-input", "LLM", "Image→Video"]],
  [compatibility + "wire-selects-text-only", ["unsupported-model-input", "Image→Video"]],
  [compatibility + "text-only-cannot-take-a-clip", ["unsupported-model-input", "Video edit"]],
  [compatibility + "portrait-options-cannot-enable-a-new-job", ["invalid-setting", "Avatar / lipsync"]],
  [compatibility + "motion-instructions-before-option-writer", ["missing-input", "Image→Video"]],
  [compatibility + "source-instructions-before-option-writer", ["missing-input", "Video edit"]],
  ...["empty-reference-mode", "wire-overrides-saved-route", "cannot-read-reference-clip", "cannot-read-reference-sound",
    "saved-clip-alias", "generation-only", "frame-mode-without-frame", "wired-prompt-one-byte-over"]
    .map(name => [pixverse + "fal-" + name, ["unsupported-model-input", "LLM", "Text→Video"]]),
  [pixverse + "fal-source-is-not-a-start-frame", ["unsupported-model-input", "LLM", "Video edit"]],
  [pixverse + "fal-choice-before-json-writer", ["unsupported-model-input", "Text→Video"]],
  [pixverse + "fal-image-job-needs-words", ["missing-input", "LLM", "Image→Video"]],
]);
const videoSubmissions = new Map([
  [fabricDefaults, 5],
  [discoverVideo, 2], [similarVideo, 1], [writerVideo, 1], [overrideVideo, 3],
  [speakers + "speaker-inputs", 6], [speakers + "speaker-overrides", 4],
  [compatibility + "compatible-jobs-and-wired-replacements", 4],
  [magixx + "text-and-frame-requests", 3], [magixx + "mixed-reference-request", 2],
  [magixx + "first-frame-plus-nine-references", 1], [magixx + "source-edit-and-extension", 3],
  [magixx + "typed-options-and-wires", 2], [magixx + "prompt-limit-in-utf16", 2],
  [pixverse + "fal-at-byte-boundary", 1], [pixverse + "fal-single-wired-start", 1],
  [pixverse + "automatic-route-keeps-references", 1],
]);
const preflightRefusals = new Map([...audioRefusals, ...videoRefusals]);
// Parallel, disconnected nodes can reach the mock in any order. Keep
// split utterances, catalog lookups and every dependent request ordered.
const parallelSpeech = new Set([
  "provider/speech-limits#numeric-speed",
  ...["format-defaults", "wav-only", "saved-speed", "effective-instructions", "prompt-key"]
    .map(name => "provider/speech-options#" + name),
]);
const speechRefusals = new Set([
  "speech-source-game", "speech-source-recording", "mode-array", "take-array", "strength-array",
  "expression-array", "blink-array", "cues-array", "dialogue-array",
].map(name => "media/face#" + name));

// Each filter must match at least one case. The kit uses substring filters.
// These are canned HTTP replies and local media, including negative and polling paths.
export const samples = [
  "smoke/branch", "smoke/gate-closed", "smoke/failure", "smoke/no-key", "smoke/llm-call",
  "smoke/text-only", "smoke/video-job", "smoke/inspect", "interface/inspect-damaged-wires", "interface/choice-wires",
  ...["inputs", "outputs", "settings-local", "settings-paid"].map(name => "interface/node-table#" + name),
  "interface/api-key#file-missing", "interface/api-key#file-is-a-folder",
  "interface/override-options", "media/framing", "media/composite-positions", "media/overlayvideo#half-pixel-offset",
  "interface/composite-controls#inherited", "interface/composite-controls#one-left", "interface/composite-controls#empty-shared",
  "provider/image-request#model-options", "provider/picture-limits#no-catalog", "provider/picture-shape#inpaint",
  ...mediaRefusals.keys(), "provider/edit#three-images", "provider/llm-media#catalog-row-without-capabilities",
  "provider/llm-temperature", "provider/llm-video#catalog-video-input", "provider/llm-video#behind-an-open-gate-fails-then",
  "provider/vision#default-question", "provider/transition-director#particlemorph",
  "provider/motion-request#request", motionEdits,
  "interface/setting-repair", "interface/setting-values#select-saved-value",
  "interface/atelier", "provider/atelier",
  "interface/game-networks", ...localRecipeSamples, ...castRefusals,
  "jobs/image-to-video#start-image", "jobs/video-edit#hosted-source", "jobs/lipsync#hosted-audio",
  ...videoSubmissions.keys(), ...videoRefusals.keys(), ...missingVideos.keys(),
  "jobs/model3d#default-model", "provider/cleanvoice#pasted-link", "provider/audio-request#music-all-settings",
  "provider/audio-request#cover-hosted", "provider/audio-request#speech-settings",
  "provider/qwen-speech", "provider/speech-options", "provider/speech-bytes", "provider/speech-limits", "provider/qwen-preflight",
  // The HTTPS download refusal runs in full mode. In basic mode all
  // the Qwen inputs are generated text, silence or a settings override.
  ...["pcm", "wired-auto", "too-short", "language", "language-override", "no-times"]
    .map(name => "provider/qwen-transcribe#" + name),
  "provider/transcribe-link#public-link", "jobs/transcribe#answers-later", "provider/split-song#six-sounds",
  "provider/video-sound#wired-words", "endpoint/requests#chat-with-system", "endpoint/requests#image",
  "endpoint/requests#video", "endpoint/requests#audio", "endpoint/requests#json",
  "media/game#ambiguous-part", "media/game#repeated-part", "media/game#repeated-file-section",
  "media/game#blind-model", "media/game#parts", "media/craft#draw2d-effort",
  "media/animated#build-and-bow", "media/humanoid#fit-below-the-collar",
  faceRequest, noExamples, trainedGame, ...networkRefusals.keys(), ...speechRefusals,
  "media/hardware#circuit-repair", "media/hardware#case", "media/hardware#program-repair",
  "provider/audio-catalog#format-key", "provider/audio-catalog#remix-format", "jobs/video-edit#listed-dimensions",
  "run/voice-network#cannot-grant-speech-with-text", "run/voice-network#voice-object", "run/voice-network#voice-array",
  "run/setting-wires#speech", "run/setting-wires#shape-under-another-name", "run/setting-wires#quiet-text",
];

// Filters match substrings. A new case in one of these files could run a
// new embedded model. Require review before executing a new type in basic
// mode, even if it has not yet appeared in the published node table.
const basicTypes = new Set([
  "animated", "artdirector", "aupload", "build3d", "case", "choice", "circuit", "cleanvoice", "composite", "decide", "draw2d",
  "edit", "endpoint", "game", "image", "inpaint", "ivideo", "join", "lipsync", "llm", "model3d",
  "motiondirector", "mupload", "music", "overlayvideo", "program", "remix", "resize", "skeleton", "splitsong", "text", "transcribe",
  "tts", "tvideo", "upload", "vedit", "videosound", "vision", "vupload",
]);

// Keep these two launcher checks in basic mode. Neither path can point
// at a real environment file. Do not allow other command-line overrides.
const fileErrors = new Map([
  ["interface/api-key#file-missing", "{{files}}/gone.env"],
  ["interface/api-key#file-is-a-folder", "{{files}}"],
]);

// Circuit and Case start the program that NANOODLE_CIRCUIT_KIT names. In basic
// mode that is only the stand-in of the conformance kit, which runs no code of a model.
const kitCases = new Set(["media/hardware#circuit-repair", "media/hardware#case", "media/hardware#case-wrong-file"]);
function standInKit(id, fixture) {
  const asset = fixture.assets?.kit;
  return kitCases.has(id) && fixture.env?.NANOODLE_CIRCUIT_KIT === "{{file:kit}}" &&
    asset?.fixture === "fixtures/circuit-kit.mjs" && asset.ext === "mjs" && Object.keys(asset).length === 2;
}

// A mock reply or redirect can trigger a second download. Literal links in
// basic fixtures serve as example inputs. Use kit tokens for real transfers.
// These literal inputs must be overwritten by wires or refused before use.
// Exempt only their reviewed graph slots. Routes, settings and replies still
// get the full destination check, even if they contain the same text.
const invalidVideoInputs = new Map([
  [magixx + "mixed-reference-request", [
    ["mix", "tvideo", "referenceImages", "stale.png"], ["mix", "tvideo", "audios", "stale.wav"],
  ]],
  [magixx + "audio-needs-https", [["s3", "text", null, "traffic.wav"]]],
  [magixx + "image-alias-needs-https", [["movie", "tvideo", "images", "scene.png"]]],
  [magixx + "clip-needs-https", [["s1", "text", null, "ref.mp4"]]],
]);
function checkedExecution(execution, id) {
  const inputs = invalidVideoInputs.get(id);
  if (!inputs) return execution;
  // The CLI receives JSON. Expand repeated references to the same object
  // so excluding one field cannot exempt another field that shares it.
  const copy = JSON.parse(JSON.stringify(execution));
  for (const [node, type, key, file] of inputs) {
    const fields = copy.graph.nodes.find(n => n.id === node && n.type === type)?.fields;
    const list = key && fields?.modelOpts?.[key];
    const value = key ? Array.isArray(list) && list[0] : fields?.text;
    if (value !== "http://cdn.example/" + file) throw new Error("Review the invalid video input in " + id + ".");
    if (key) list[0] = null;
    else fields.text = null;
  }
  return copy;
}
function checkDestinations(value, id) {
  if (value && typeof value === "object") {
    for (const part of Object.values(value)) checkDestinations(part, id);
  } else if (typeof value === "string") {
    const text = value.trim();
    if (/^(?:https?:|[/\\]{2})/i.test(text)) {
      const url = URL.parse(text);
      if (!url || !["https://cdn.example", "https://files.example"].includes(url.origin)) {
        throw new Error("Review the mock URL in " + id + " before running it in basic mode.");
      }
    }
  }
}

// Each speaker job identifies its exact request by the prompt. The fixed
// pair can also carry the primary recording alongside two saved URLs.
function speakerRequests(jobs, requests) {
  const sound = value => typeof value === "string" && /^https:\/\/(?:files|cdn)\.example\/[^/]+\.wav$/.test(value);
  return jobs.every(({ id, type, fields }) => {
    const body = requests.find(r => r?.bodyExact?.prompt === id)?.bodyExact;
    if (type !== "lipsync" || !body || body.model !== fields?.model) return false;
    const pair = sound(body.left_audio) && sound(body.right_audio) && body.left_audio !== body.right_audio;
    if (body.model === "longcat-avatar-1.5/multi") {
      const saved = fields.modelOpts;
      return pair && (saved?.left_audio ? sound(body.audioUrl) && body.left_audio === saved.left_audio &&
        body.right_audio === saved.right_audio : !("audioUrl" in body));
    }
    const longcat = body.model === "longcat-avatar-1.6";
    if (!longcat && body.model !== "infinitetalk") return false;
    const mode = longcat ? body.generation_mode : body.people;
    if (mode === "single") return sound(body.audioUrl) && !("left_audio" in body || "right_audio" in body);
    return mode === (longcat ? "multi" : "two") && pair && !("audioUrl" in body);
  });
}

// Only the metadata of an exported Game. Unpacking it leaves an empty
// page. There is no game or network runtime, even if preflight regresses.
export const networkMetadata = '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' +
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:" +
  '"><script id="nanoodle-files">window.art={};</script><script id="nanoodle-files-networks">' +
  'window.kitNetwork=(()=>{const settings={};const trained={' +
  trainedPorts.map(port => '"' + port + '":{{text:stored}}').join(",") + '};})();</script>';

function onlyNetworkMetadata({ page, stored, gale, ...tables } = {}) {
  const { nanoodle, version, ...record } = gale?.json ?? {};
  // The stored records and the incoming one use the same numbers. Only
  // substitutions of zero bytes are allowed inside the serialized JSON.
  return nanoodle === "trained-network" && version === 1 && isDeepStrictEqual(page, { text: networkMetadata }) &&
    isDeepStrictEqual(stored, { json: record }) && !/[<>;]|\{\{(?!b64:z\d+\}\})/.test(JSON.stringify(record)) &&
    Object.entries(tables).every(([key, part]) => /^z(4|8|16|32|36|144|256)$/.test(key) &&
      isDeepStrictEqual(part, { text: "\0", repeat: Number(key.slice(1)) }));
}

// Train Network must stop before it gets code to make examples. Game
// can consume saved weights without source, but must stop before playback.
const chatPath = "/api/v1/chat/completions";
function safeNetworkCase(id, { command = "run", graph: { nodes, links }, assets, inputs, settings, then, routes, expect }) {
  if (command !== "run" || inputs || settings || then || expect?.exit !== 1) return false;
  // An existing game can be played before its first edit request.
  if (id === savedOverflow) {
    if (nodes[2]?.fields?.game !== "{{text:page}}" || !onlyNetworkMetadata(assets)) return false;
  } else if (nodes.some(n => n.type === "game" && n.fields?.game != null)) return false;
  const gale = assets?.gale;
  const sourceFree = gale?.json?.nanoodle === "trained-network" && Object.keys(gale).length === 1 && !("source" in gale.json);
  const oneError = (nodeId, code) => isDeepStrictEqual(expect.errors, [{ nodeId, code }]);
  const wire = (i, source, node, port) => links[i]?.from?.node === source && links[i].from.port === "text" &&
    links[i].to?.node === node && links[i].to.port === port;
  if (networkRefusals.has(id)) {
    const [target, ports, text] = networkRefusals.get(id), [writer, source, step] = nodes;
    // A malformed saved network and a fifth valid one have the same error
    // code. Require each fixture to prove the intended reason for refusal.
    const reason = ports.includes("trained5") ? "A game takes at most 4 trained networks." : "not a network from Train Network";
    return nodes.length === 3 && writer.type === "llm" && writer.id === "writer" && !!writer.fields?.prompt &&
      source.type === "text" && source.fields?.text === text && step.id === target && step.type === (target === "t" ? "trainnet" : "game") &&
      links?.length === ports.length && ports.every((port, i) => wire(i, source.id, target, port)) &&
      (text !== "{{text:gale}}" || sourceFree) && isDeepStrictEqual(expect.runError?.message, { $contains: reason }) &&
      !routes?.length && expect.refused === target && expect.runError?.code === "invalid-input" && expect.requestCount === 0;
  }
  if (id === trainedGame) {
    const game = nodes.at(-1), request = expect.requests?.[0];
    return nodes.length === 5 && game.type === "game" && game.id === "g" && sourceFree && nodes[3].fields?.text === "{{text:gale}}" &&
      links?.length === 4 && trainedPorts.every((port, i) => nodes[i].type === "text" && wire(i, nodes[i].id, "g", port)) &&
      isDeepStrictEqual(routes, [{ method: "POST", path: "^/api/v1/chat/completions$", times: 1, status: 400,
        json: { error: { message: "Stop before playing the game." } } }]) &&
      oneError("g", "http") && expect.requestCount === 1 && expect.requests?.length === 1 &&
      request.method === "POST" && request.path === chatPath && request.auth === true &&
      request.bodyExact?.model === "m" && request.bodyExact.messages?.length === 2 && !!request.bodyText?.$not?.$re;
  }
  const t = nodes[0];
  return nodes.length === 1 && !links?.length && t.id === "t" && t.type === "trainnet" && t.name === "Floor" &&
    t.fields?.model === "m" && t.fields.prompt === "stone floors" &&
    isDeepStrictEqual(routes, [{ method: "POST", path: "/chat/completions$",
      json: { choices: [{ message: { content: "I would rather not." } }], cost: 0.01 } }]) &&
    oneError("t", "empty-result") && expect.requestCount === 1 && expect.costUsd === 0.01 && expect.costExact === true;
}

function videoLookup(request) {
  return request?.method === "GET" && request.path === "/api/v1/video-models" && request.auth === false &&
    !request.origin && (request.times ?? 1) === 1;
}

// This job has a dependency. Keep the catalog read, writer, video, poll
// and download in order, even when all three executors agree on a trace.
function writerSelectsVideo({ graph: { nodes, links }, routes, expect }) {
  const wire = links?.[0];
  const requests = expect.requests;
  return nodes.length === 2 && nodes.some(n => n.id === "movie" && n.type === "tvideo" && n.fields?.model === "other") &&
    nodes.some(n => n.id === "writer" && n.type === "llm") && links?.length === 1 &&
    wire.from?.node === "writer" && wire.from.port === "text" && wire.to?.node === "movie" && wire.to.port === "model" &&
    routes?.some(r => r.method === "POST" && r.path === "^/api/v1/chat/completions$" &&
      r.json?.choices?.[0]?.message?.content === "wavespeed-ai/magixx") &&
    (expect.exit ?? 0) === 0 && expect.ordered === true && expect.requestCount === 5 && requests.length === 5 &&
    expect.statuses?.movie === "done" && expect.statuses?.writer === "done" && expect.costExact === true && expect.costUsd === 0.51 &&
    requests.every(r => (r.times ?? 1) === 1) &&
    videoSequence(writerVideo, requests.map(r => ({ ...r, body: r.bodyExact }))) === "complete";
}

// A missing model needs one public read and no generation. This is a
// separate guard from the refusals which must use zero HTTP requests.
function missingVideoRefusal(id, fixture) {
  const { expect, graph: { nodes, links = [] } } = fixture;
  const wired = id === magixx + "missing-before-options";
  return expect.exit === 1 && expect.requests.length === 1 &&
    expect.runError?.code === "unsupported-model-input" && expect.nodes?.$len === 0 &&
    isDeepStrictEqual(expect.errors, [{ nodeId: "movie", code: "unsupported-model-input" }]) &&
    expect.costUsd === 0 && expect.costExact === true && nodes.length === 2 &&
    nodes.some(n => n.id === "movie" && n.type === "tvideo" && n.fields?.model === missingVideos.get(id)) &&
    nodes.some(n => n.id === "writer" && n.type === "llm") &&
    (wired ? links.length === 1 && links[0].from?.node === "writer" && links[0].from.port === "text" && links[0].to?.node === "movie" &&
      links[0].to.port === "modelOpts" : links.length === 0);
}

// Check the ID independently of both the fixture and the three executors.
// Parallel jobs can arrive in any order. Match each override to its prompt
// so a missing job cannot be replaced by a second copy of a different one.
function videoModelsMatch(id, bodies) {
  if (id === overrideVideo) {
    const expected = [
      { prompt: "Dusk", model: "pixverse-v7" },
      { prompt: "Tide", model: "v/steady", seed: 17 },
      { prompt: "Clouds", model: "other/magixx" },
    ];
    return expected.every(e => bodies.some(b => isDeepStrictEqual(b, e)));
  }
  if (id === similarVideo) return bodies.every(b => b?.model === "other/magixx");
  if (id.startsWith(magixx)) return bodies.every(b => b?.model === "magixx");
  return id !== fabricDefaults || bodies.every(b => b?.model === "veed-fabric-1.0");
}

export function basicCases(entries) {
  const selected = entries.filter(c => videoCase(c.id) || samples.some(s => c.id.includes(s)));
  const seen = new Set();
  for (const { id, case: fixture, problems } of selected) {
    if (seen.has(id)) throw new Error("Duplicate basic case ID " + id);
    seen.add(id);
    if (problems?.length) throw new Error("Invalid basic case " + id + "\n" + problems.join("\n"));
    // The kit can replace the inline graph or even the inspect command.
    // Only run the graph whose node types we can see here.
    const path = fileErrors.get(id);
    if (!Array.isArray(fixture?.graph?.nodes) ||
        ["argv", "graphArg", "graphFile", "graphText"].some(key => key in fixture) ||
        (path ? JSON.stringify(fixture.args) !== JSON.stringify(["--env-file", path]) : "args" in fixture)) {
      throw new Error("Review the graph and arguments for " + id + " before running it in basic mode.");
    }
    // The kit merges fixture variables after installing its proxy. Keep only
    // the known values and forbid executables that shadow the normal PATH.
    const usesKit = fixture.command !== "inspect" && fixture.graph.nodes.some(n => n.type === "circuit" || n.type === "case");
    // The wrong-wire case must stop at graph validation, before a kit or model can run.
    const badWire = id === "media/hardware#case-wrong-wire" && fixture.expect?.exit === 1 &&
      fixture.expect.runError === "invalid-target-port" && fixture.expect.requests?.length === 0 &&
      !fixture.graph.nodes.some(n => n.type === "circuit");
    if ("programs" in fixture || (usesKit && !badWire && !standInKit(id, fixture)) ||
        Object.entries(fixture.env ?? {}).some(([key, value]) =>
          !(key === "NANOODLE_CHROME_NO_SANDBOX" && value === "1" ||
            key === "NANOODLE_CIRCUIT_KIT" && usesKit && standInKit(id, fixture) ||
            path && key === "NANOGPT_API_KEY" && value === "env-key"))) {
      throw new Error("Review the mock environment for " + id + " before running it in basic mode.");
    }
    // Loopback bypasses the kit's trap proxy. An endpoint with no URL
    // uses port 8787, and a route can also come from mode, a wire or --set.
    if ("baseUrl" in fixture) throw new Error("Review " + id + " before changing the mock provider address.");
    if (videoCase(id) && !videoRefusals.has(id) && !videoSubmissions.has(id) && !missingVideos.has(id)) {
      throw new Error("Review the new video job " + id + " before running it in basic mode.");
    }
    if (missingVideos.has(id) || id === discoverVideo || id === writerVideo) {
      const { expect } = fixture;
      if ((fixture.command ?? "run") !== "run" || fixture.catalog || !Array.isArray(expect?.requests) || !videoLookup(expect.requests[0]) ||
          (id !== writerVideo && expect.requestCount !== 1 + (videoSubmissions.get(id) ?? 0))) {
        throw new Error("Keep the public video catalog lookup in " + id + ".");
      }
      if (id === writerVideo && !writerSelectsVideo(fixture)) {
        throw new Error("Keep the writer selecting the video model after the public lookup in " + id + ".");
      }
      if (missingVideos.has(id) && !missingVideoRefusal(id, fixture)) {
        throw new Error("Keep the missing video listing refusal before both paid requests in " + id + ".");
      }
    }
    if (mediaRefusals.has(id) || preflightRefusals.has(id)) {
      const code = preflightRefusals.get(id)?.[0] ?? "unsupported-model-input";
      const { exit, refused, runError } = fixture.expect ?? {};
      if ((fixture.command ?? "run") !== "run" || exit !== 1 || typeof refused !== "string" ||
          (videoRefusals.has(id) && (refused !== "movie" || fixture.expect.requestCount || fixture.expect.requests?.length)) ||
          (id.startsWith(speakers) && (!fixture.graph.nodes.some(n => n.id === "writer" && n.type === "llm") ||
            fixture.graph.links?.some(l => l.from.node === "writer" || l.to.node === "writer"))) ||
          !fixture.graph.nodes.some(n => n.id === refused) || (runError?.code ?? runError) !== code) {
        throw new Error("Keep the refusal before any provider request for " + id + ".");
      }
    }
    if (videoSubmissions.has(id) && id !== writerVideo) {
      const { exit = 0, requests, requestCount } = fixture.expect ?? {};
      const jobs = fixture.graph.nodes.filter(n => ["ivideo", "tvideo", "lipsync", "vedit"].includes(n.type));
      const count = videoSubmissions.get(id), poll = id === fabricDefaults || id.startsWith(speakers);
      const lookup = Number(id === discoverVideo);
      const last = Array.isArray(requests) && requests.at(-1);
      const posts = Array.isArray(requests) ? requests.slice(lookup, lookup + count) : [];
      if ((fixture.command ?? "run") !== "run" || exit !== 0 || !Array.isArray(requests) ||
          fixture.expect.ordered || jobs.length !== count ||
          fixture.graph.links?.some(l => jobs.some(n => n.id === l.from.node)) ||
          requests.length !== lookup + count + Number(poll) ||
          (requestCount !== undefined && requestCount !== lookup + count * (poll ? 2 : 1)) ||
          (poll && (last?.method !== "GET" || last.path !== "/api/video/status?requestId=run-1" || last.auth !== true || last.times !== count)) ||
          (id.startsWith(speakers) && !speakerRequests(jobs, requests.slice(0, count))) ||
          posts.some(r => r?.method !== "POST" || r.path !== "/api/generate-video" ||
            (r.times ?? 1) !== 1 || !r.bodyExact?.model || ((poll || id.startsWith(magixx)) && r.auth !== true)) ||
          !videoModelsMatch(id, posts.map(r => r.bodyExact))) {
        throw new Error("Keep every exact video request in " + id + ".");
      }
    }
    if (id.includes("interface/node-table#")) {
      const field = id.split("#").at(-1).split("-")[0];
      const rows = fixture.expect?.report?.[field];
      if (fixture.command !== "inspect" || !Array.isArray(rows) || !rows.length) {
        throw new Error("Keep the node table in inspect mode with expected " + field + " in " + id + ".");
      }
    }
    if (parallelSpeech.has(id)) {
      const { graph, expect } = fixture;
      const requests = expect?.requests;
      const models = graph.nodes.map(n => n.fields?.model).sort();
      if ((fixture.command ?? "run") !== "run" || graph.nodes.length < 2 || graph.links?.length ||
          graph.nodes.some(n => n.type !== "tts") || expect?.ordered || !Array.isArray(requests) ||
          requests.length !== graph.nodes.length || requests.some(r => r.method !== "POST" || !r.auth ||
            r.path !== "/api/v1/audio/speech" || !r.bodyExact?.model) ||
          requests.map(r => r.bodyExact.model).sort().some((model, i) => model !== models[i])) {
        throw new Error("Keep one exact request per independent Speech step in " + id + ".");
      }
    }
    // Only independent edits can arrive in any order. Every node sends one
    // request, including those whose reply cannot be applied to the plan.
    if (id === motionEdits) {
      const { graph, expect } = fixture;
      if ((fixture.command ?? "run") !== "run" || fixture.inputs || fixture.settings || graph.links?.length ||
          graph.nodes.some(n => n.type !== "motiondirector") || expect?.requestCount !== graph.nodes.length ||
          expect.exit !== 1 || expect.runError !== "empty-result" || !Array.isArray(expect.errors) || !expect.errors.length ||
          expect.errors.some(e => e?.code !== "empty-result" || expect.statuses?.[e.nodeId] !== "error") ||
          !Object.values(expect.statuses || {}).includes("done")) {
        throw new Error("Keep independent Motion director edits with both accepted and rejected replies.");
      }
    }
    const networkCase = id === noExamples || id === trainedGame || networkRefusals.has(id);
    if (fixture.command === "inspect" && !networkCase) continue;
    const { note, expect, ...execution } = fixture;
    checkDestinations(checkedExecution(execution, id), id);
    if (networkCase) {
      if (!safeNetworkCase(id, fixture)) throw new Error("Keep " + id + " free of local training and playback.");
      continue;
    }
    if (fixture.graph.links?.some(l => /^trained\d*$/.test(l.to?.port))) {
      throw new Error("Keep trained network playback out of basic mode in " + id + ".");
    }
    for (const node of fixture.graph.nodes) {
      if (node.type !== "endpoint") continue;
      if (node.fields?.url !== "{{other}}/x" || !["chat", "image", "video", "audio", "json"].includes(node.fields.mode ?? "chat") ||
          fixture.inputs || fixture.settings || fixture.graph.links?.some(l => ["url", "mode"].includes(l.to?.port))) {
        throw new Error("Review " + id + " before changing the mock endpoint address.");
      }
    }
    checkUploads(fixture.graph.nodes, id);
    // A successful fit always runs a local gesture model. Keep the real
    // request, with exactly one failing reply, even during a baseline refresh.
    if (id === faceRequest) {
      const { graph, routes } = fixture;
      const route = routes?.[0];
      // A turn can override the status of its parent route.
      if (graph.nodes.length !== 2 || graph.nodes[0].type !== "mupload" || graph.nodes[1].type !== "facerig" ||
          !Array.isArray(routes) || routes.length !== 1 || route?.status !== 400 || fixture.expect?.exit !== 1 ||
          Object.keys(route).some(k => !["method", "path", "times", "status", "json"].includes(k))) {
        throw new Error("Keep the Face Rig request refusal in basic mode and successful fits in the full suite.");
      }
      continue;
    }
    // These refusals exercise both speech modes with no face to animate,
    // even if a CLI stops validating the setting or ignores an override.
    if (speechRefusals.has(id)) {
      const { graph, settings } = fixture;
      if (fixture.inputs || fixture.expect?.exit !== 1 || Object.keys(settings || {}).some(k => k !== "lip.mode") ||
          graph.nodes.some(n => !["text", "lipsync3d"].includes(n.type) || n.fields?.mesh != null) ||
          graph.links?.some(l => l.to?.port !== "dialogue")) {
        throw new Error("Keep speech refusals free of meshes and embedded model runs in basic mode.");
      }
      continue;
    }
    // A malformed cast must stop the whole graph before the unrelated chat
    // request. No Game node can speak even if preflight stops rejecting it.
    if (castRefusals.has(id)) {
      const [chat, voice] = fixture.graph.nodes;
      if (fixture.graph.nodes.length !== 2 || chat.type !== "llm" || voice.type !== "voicenet" ||
          fixture.graph.links?.length || fixture.routes?.length || fixture.expect?.exit !== 1 ||
          fixture.expect?.refused !== voice.id || fixture.expect?.runError?.code !== "invalid-setting" ||
          !Array.isArray(fixture.expect.requests) || fixture.expect.requests.length) {
        throw new Error("Keep cast refusals free of Game nodes and provider requests in basic mode.");
      }
      continue;
    }
    const allowed = localRecipeSamples.has(id) ? localRecipeTypes : basicTypes;
    const step = fixture.graph.nodes.find(n => !allowed.has(n.type));
    if (step) throw new Error("Review " + id + " before running " + step.type + " in basic mode. Keep embedded model runs in the full suite.");
  }
  return selected;
}

// Use the reviewed in-memory JSON and the same private file copies for both
// passes. Never reload case files from a checkout while the check is running.
export function stageCases(entries, kit, temp, reviewed) {
  const root = realpathSync(dirname(kit)) + sep;
  const selected = structuredClone(entries), files = Object.create(null), copies = new Map(), pending = [];
  for (const { id, path, case: fixture } of selected) {
    let changed = reviewed?.cases?.[id] !== caseDigest(fixture);
    fixture.name = id;
    for (const asset of Object.values(fixture.assets || {})) {
      if (!asset.fixture) continue;
      const file = realpathSync(resolve(dirname(path), asset.fixture));
      if (isAbsolute(asset.fixture) || !file.startsWith(root)) throw new Error("Fixture outside conformance in " + id);
      const key = file.slice(root.length).split(sep).join("/");
      if (asset === fixture.assets.kit && fixture.env?.NANOODLE_CIRCUIT_KIT === "{{file:kit}}" &&
          key !== "cases/media/fixtures/circuit-kit.mjs") {
        throw new Error("Unexpected circuit kit path in " + id);
      }
      if (!copies.has(key)) {
        const bytes = readFileSync(file);
        files[key] = digest(bytes);
        copies.set(key, join(temp, "asset-" + copies.size + "-" + basename(file)));
        writeFileSync(copies.get(key), bytes, { flag: "wx" });
      }
      if (files[key] !== reviewed?.files?.[key]) changed = true;
      asset.fixture = copies.get(key);
    }
    if (changed) pending.push(id);
  }
  return { selected, files, pending };
}

// runAll prefixes every item in a temporary cases.json with the file name.
export const caseId = id => id.replace(/^cases#/, "");
export function restoreCaseIds(result) {
  for (const c of result.cases) c.id = caseId(c.id);
  for (const table of Object.values(result.coverage || {})) {
    for (const [type, id] of Object.entries(table)) if (id) table[type] = caseId(id);
  }
}

const independent = new Set([
  ...[...videoSubmissions.keys()].filter(id => id !== writerVideo),
  ...parallelSpeech, motionEdits, "media/craft#draw2d-effort", "run/setting-wires#speech", "run/setting-wires#shape-under-another-name",
  "provider/llm-temperature#defaults", "provider/llm-temperature#incomplete", "provider/llm-temperature#locked",
]);
const refusedOutputs = new Map([
  ["smoke/no-key", { LLM: null }],
  [magixx + "missing-listing", { LLM: null, "Text→Video": null }],
  [magixx + "missing-before-options", { "Text→Video": null }],
  ...["cannot-grant-speech-with-text", "voice-object", "voice-array"].map(name => ["run/voice-network#" + name, { Game: null }]),
  ["run/voice-network#delivery-array", { "Voice Network": null }],
  ...Array.from(castRefusals, id => [id, { LLM: null, Pilot: null }]),
  ...Array.from(mediaRefusals, ([id, output]) => [id, { [output]: null }]),
  ...Array.from(speechRefusals, id => [id, { "Lip Sync 3D": null }]),
  ...Array.from(networkRefusals, ([id, [target]]) => [id, { LLM: null, [target === "t" ? "Floor" : "Game"]: null }]),
  ...Array.from(preflightRefusals, ([id, [, ...outputs]]) => [id, Object.fromEntries(outputs.map(key => [key, null]))]),
  ["interface/choice-wires#selection-cli", { Pick: null }],
  ["interface/override-options#locked", { Image: null }],
  ...["bad-replacement", "list-as-text", "list-as-json", "object-as-text", "object-as-json",
    "switch-as-text", "switch-as-json"].map(name => ["interface/setting-repair#" + name, { LLM: null }]),
]);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");

// The kit serializes multipart file bytes as a Node Buffer. Hash just this
// array so a single changed sample is visible without committing a line per
// byte. Preserve repeated fields, filenames, types and ordinary JSON.
function multipartTrace(request) {
  if (!request.form || typeof request.form !== "object" || Array.isArray(request.form)) return request;
  function part(value) {
    if (Array.isArray(value)) return value.map(part);
    if (value?.formFile !== true) return value;
    const bytes = value.bytes;
    if (bytes?.type !== "Buffer" || Object.keys(bytes).length !== 2 || !Array.isArray(bytes.data) ||
        bytes.data.some(n => !Number.isInteger(n) || n < 0 || n > 255)) {
      throw new Error("Invalid multipart file bytes in the conformance trace.");
    }
    return { ...value, bytes: { type: bytes.type, length: bytes.data.length, sha256: digest(Buffer.from(bytes.data)) } };
  }
  const form = Object.fromEntries(Object.entries(request.form).map(([key, value]) => [key, part(value)]));
  return { ...request, form };
}

// PNG encoders produce different bytes for the same pixels. Preserve dimensions,
// MIME type and every decoded channel. Keep short, ordinary text legible in diffs.
export async function payload(value, decodePng) {
  if (Array.isArray(value)) return Promise.all(value.map(v => payload(v, decodePng)));
  if (value && typeof value === "object") {
    return Object.fromEntries(await Promise.all(Object.keys(value).sort().map(async key => [key, await payload(value[key], decodePng)])));
  }
  if (typeof value !== "string") return value;
  const data = /^data:([^;,]+);base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (data) {
    const [, mime, encoded] = data;
    const bytes = Buffer.from(encoded, "base64");
    if (mime === "image/png") {
      const { w, h, rgba } = await decodePng(bytes);
      return { mime, w, h, rgba: digest(rgba) };
    }
    return { mime, sha256: digest(bytes) };
  }
  return value.length > 2048 ? { length: value.length, sha256: digest(value) } : value;
}

// SPEC-report permits Python to return a saved file record, a second spelling
// of nodeId, and nulls for known outputs on a refused run. Verify before folding.
export function resultShape({ report, exit }, command, id, check) {
  report = structuredClone(report);
  // The kit asserts the successful plans. A failed edit must not expose the
  // old plan as a successful output or omit its key.
  if (id === motionEdits) for (const error of report.errors) {
    check("outputs." + error.name, null, report.outputs[error.name]);
  }
  if (command === "py") {
    for (const name of ["errors", "gated", "promptTrims", "payments"]) {
      for (const entry of report[name] || []) if ("node_id" in entry) {
        check(name + ".node_id", entry.nodeId, entry.node_id);
        delete entry.node_id;
      }
    }
    if (refusedOutputs.has(id)) {
      check("refused.outputs", refusedOutputs.get(id), report.outputs);
      report.outputs = {};
    } else if (!Array.isArray(report.outputs)) {
      for (const outputs of [report.outputs, ...Object.values(report.extraOutputs || {})]) {
        for (const [key, entry] of Object.entries(outputs)) {
          if (!entry || typeof entry !== "object") continue;
          const where = "outputs." + key;
          check(where + ".keys", ["file", "mime", "url"], Object.keys(entry).sort());
          check(where + ".mime", true, typeof entry.mime === "string" && entry.mime.includes("/"));
          check(where + ".file", "string", typeof entry.file);
          outputs[key] = entry.file;
        }
      }
    }
  }
  // Keep codes, identities, ports, statuses, costs, run IDs and exit codes.
  // Human explanations and elapsed milliseconds can vary.
  if (!Array.isArray(report.nodes)) {
    for (const n of Object.values(report.nodes)) delete n.ms;
    for (const entry of [...report.errors, ...report.warnings, ...report.gated, report.runError]) {
      if (entry) delete entry.message;
    }
  } else for (const warning of report.warnings) delete warning.message;
  return { exit, report };
}

// label and names come from merge() in gaps.mjs. known says which skips and blanks are on the list there.
export function checkRuns(result, full, check, known) {
  const commands = result.commands.map(c => c.name);
  check("commands", ["js", "py", "rs"], commands);
  const totals = Object.fromEntries(commands.map(name => [name, { pass: 0, fail: 0, skip: 0 }]));
  for (const { id, label = id, results, names = commands } of result.cases) {
    // Only the basic rounds have a subset of commands. Full results must account for every CLI.
    for (const name of full ? commands : names) {
      const r = results[name];
      if (r && Object.hasOwn(totals[name], r.status)) totals[name][r.status]++;
      const blocked = full && known?.blocked(id, name);
      if (!blocked && r?.status === "pass") continue;
      if (full && r?.status === "skip" && known?.skips(id, name, r.reason)) continue;
      const actual = r?.failures?.length ? r.failures : r ? { status: r.status, reason: r.reason } : "missing result";
      check(name + "." + label, blocked ? "skip for the missing step" : "pass", actual);
    }
  }
  if (result.summary) check("summary", totals, result.summary);
  if (full) {
    const byId = new Map(result.cases.map(c => [c.id, c.results]));
    for (const [name, covered] of Object.entries(result.coverage || {})) {
      const missing = known?.types(name) ?? [];
      check(name + ".untested", [], Object.keys(covered).filter(type => !covered[type] && !missing.includes(type)));
      // A coverage entry must identify a passing case in which this CLI finished that step.
      check(name + ".unexpectedCoverage", [], Object.entries(covered).filter(([type, id]) => {
        if (!id) return false;
        const r = byId.get(id)?.[name];
        return missing.includes(type) || r?.status !== "pass" || (known && !known.covered(id, type, r.observed));
      }).map(([type]) => type));
    }
  }
  check("cases.present", true, result.cases.length > 0);
}

const passed = ({ results }) => Object.values(results).some(run => run?.status === "pass");

// Expect one shared trace whenever at least one CLI passed, including
// refusals that sent zero requests. Check each round before publishing it.
export function checkTraceIds(cases, traces, check) {
  check("traceIds", cases.filter(passed).map(c => c.id).sort(), Object.keys(traces).sort());
}

// checkRuns already explains a total failure. Only suppress the old trace
// in that case. Losing a trace after a successful run is still a change.
export function comparableTraces(previous, cases) {
  if (!previous) return previous;
  const comparable = { ...previous };
  for (const row of cases) if (!passed(row)) delete comparable[row.id];
  return comparable;
}

// Commit to each complete normalized request and result without including
// their contents in the report. Object member order can vary across CLIs.
export function traceEvidence(traces) {
  const ordered = (_, value) => value && typeof value === "object" && !Array.isArray(value)
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value;
  return Object.fromEntries(Object.entries(traces).map(([id, trace]) => {
    if (!Array.isArray(trace?.requests)) throw new Error("Missing request list for " + id);
    return [id, { requests: trace.requests.length, sha256: digest(JSON.stringify(trace, ordered)) }];
  }));
}

// Validate every mock and replay claim before merging the rounds. Otherwise
// an earlier claim can hide a bad one, or a CLI can get credit for a step
// in another executor's round. A passing refusal is not a completed step.
export function checkBasicCoverage({ cases, cmds, suffix }, result, check) {
  const fixtures = new Map(cases.map(c => [c.name, c]));
  const runs = new Map(result.cases.map(c => [c.id, c.results]));
  check("coverage.commands" + suffix, cmds.map(c => c.name).sort(), Object.keys(result.coverage ?? {}).sort());
  for (const { name } of cmds) {
    for (const [type, id] of Object.entries(result.coverage?.[name] ?? {})) {
      if (id === null) continue;
      const fixture = fixtures.get(id), run = runs.get(id)?.[name];
      const done = (fixture?.command ?? "run") === "run" && run?.status === "pass" && run.detail?.exit === 0 &&
        fixture?.graph?.nodes?.some(n => n.type === type && run.detail.report?.nodes?.[n.id]?.status === "done");
      check(name + "." + id + suffix + ".coverage." + type, true, !!done);
    }
  }
}

// The kit credits successful steps. For the basic request check only, count
// Face Rig's deliberate HTTP failure after verifying that it reached the mock.
// The full kit still requires a successful fit in each executor.
export function mockCoverage(result) {
  const fit = result.cases.find(c => c.id === faceRequest);
  return Object.fromEntries(result.commands.map(({ name }) => {
    const table = Object.fromEntries(Object.entries(result.coverage[name]).filter(([, id]) => id));
    const run = fit?.results[name], { requests, report } = run?.detail ?? {};
    if (run?.status === "pass" && requests?.length === 1 && requests[0].method === "POST" &&
        requests[0].path === "/api/v1/chat/completions" && report?.nodes?.r?.status === "error" &&
        report.runError?.code === "http") table.facerig = faceRequest;
    return [name, table];
  }));
}

// All video jobs in a fixture receive the same mock ID and download URL.
// Jobs may overlap. Every poll still needs a prior submission and every
// download a completed poll. Check before sorting parallel requests.
function videoSequence(id, requests) {
  const expected = videoSubmissions.get(id) ?? 0;
  if (id === discoverVideo || id === writerVideo || missingVideos.has(id)) {
    if (!videoLookup(requests[0])) return "expected an unauthenticated catalog lookup first";
    requests = requests.slice(1);
  }
  if (id === writerVideo) {
    const writer = requests[0];
    if (writer?.method !== "POST" || writer.path !== chatPath || writer.auth !== true || writer.origin ||
        writer.body?.model !== "chat") return "expected the writer after the catalog lookup";
    requests = requests.slice(1);
  }
  const bodies = [];
  let polled = 0, downloaded = 0;
  for (const [i, r] of requests.entries()) {
    if (r.method === "POST" && r.path === "/api/generate-video" && r.auth === true && !r.origin) bodies.push(r.body);
    else if (r.method === "GET" && r.path === "/api/video/status?requestId=run-1" && r.auth === true && !r.origin) polled++;
    else if (r.method === "GET" && r.path === "/v.mp4" && r.auth === false && r.origin === "other") downloaded++;
    else return "unexpected request " + (i + 1);
    if (bodies.length > expected || polled > bodies.length || downloaded > polled) return "out of order at request " + (i + 1);
  }
  if (!videoModelsMatch(id, bodies)) return "unexpected video model";
  return downloaded === expected ? "complete" : "completed " + downloaded + " of " + expected;
}

// The only basic Train Network request has a paid mock reply without
// examples. Verify the request separately. Never credit an executed network
// for it. The full suite still requires a successful training run.
function trainingRequest(run) {
  const { exit, requests, report } = run?.detail ?? {};
  const request = requests?.[0], system = request?.body?.messages?.[0]?.content;
  return run?.status === "pass" && exit === 1 && report?.runError?.code === "empty-result" &&
    report.nodes?.t?.status === "error" && report.outputs?.Floor === null && report.costUsd === 0.01 && report.costExact === true &&
    requests?.length === 1 && request.method === "POST" && request.path === chatPath && !request.origin && request.auth === true &&
    typeof system === "string" && system.includes("small neural network") &&
    isDeepStrictEqual(request.body, { model: "m", temperature: 0.8, stream: true, stream_options: { include_usage: true },
      reasoning_effort: "low", messages: [{ role: "system", content: system }, { role: "user", content: "BRIEF\nstone floors" }] });
}

// Compare what each real CLI actually sent, in addition to the kit's field assertions.
export async function protocols(result, spec, decodePng, check, selected = samples, missing = () => []) {
  for (const sample of selected) check("cases." + sample, true, result.cases.some(c => c.id === sample || c.id.startsWith(sample + "#")));
  const required = Object.keys(spec.nodes).filter(t => ["network", "endpoint"].includes(spec.nodes[t].runs));
  const coverage = mockCoverage(result);
  const request = result.cases.find(c => c.id === noExamples);
  for (const { name } of result.commands) {
    if (required.includes("trainnet")) check(name + ".trainnetRequest", true, trainingRequest(request?.results[name]));
    check(name + ".missingMock", [], required.filter(t => t !== "trainnet" && !coverage[name][t] && !missing(name).includes(t)));
  }
  const traces = {}, missingHeaders = new Set();
  for (const { id, results } of result.cases) {
    for (const { name } of result.commands) {
      if (results[name]?.status !== "pass") continue;
      const detail = results[name].detail;
      const where = name + "." + id;
      const requests = await payload(detail.requests.map(multipartTrace), decodePng);
      if (videoRefusals.has(id) || networkRefusals.has(id)) check(where + ".requests", [], requests);
      if (id === trainedGame) {
        const text = JSON.stringify(detail.requests);
        // Even the shortest all-zero table starts with six base64 A's.
        check(where + ".networkData", false, /A{6}|private-[a-z]+-recipe|trained-network|nanoodle-files-networks/.test(text));
        const notes = detail.requests[0]?.body?.messages?.[1]?.content;
        const headers = typeof notes === "string" ? Array.from(notes.matchAll(/kitNetwork\.(trained\d*): "([^"]+)"/g),
          ([, port, title]) => [port, title]) : [];
        check(where + ".trainedPorts", [["trained", "Tide"], ["trained2", "Dune"], ["trained3", "Reef"], ["trained4", "Gale"]], headers);
      }
      if (videoSubmissions.has(id) || missingVideos.has(id)) check(where + ".sequence", "complete", videoSequence(id, requests));
      if (!requests.every(r => r.headers && typeof r.headers === "object")) missingHeaders.add(name);
      // These cases make independent calls. Preserve duplicate requests and
      // retain exact order for all other traces, including submit and poll.
      if (independent.has(id)) requests.sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : JSON.stringify(a) > JSON.stringify(b) ? 1 : 0);
      const shape = resultShape(detail, name, id, (key, a, b) => check(where + "." + key, a, b));
      const trace = { requests, ...await payload(shape, decodePng) };
      // JS is first. If it failed, still compare Python and Rust.
      if (!Object.hasOwn(traces, id)) traces[id] = trace;
      else check(where, traces[id], trace);
    }
  }
  check("missingHeaderCapture", [], [...missingHeaders]);
  return traces;
}

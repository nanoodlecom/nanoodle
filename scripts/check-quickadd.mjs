#!/usr/bin/env node
// Behavioural test for the editor's "drop a wire into empty space → quick-add a node" path.
// The menu must only offer nodes that actually fit the dragged port:
//   - dragging FROM an output  → nodes that CONSUME that type (nodeAcceptsType)
//   - dragging FROM an input   → nodes that PRODUCE that type (nodeProducesType)
// We run the REAL filtering functions + the REAL NODE_TYPES registry (extracted from
// index.html) against a tiny set of stubbed body helpers, and assert the candidate sets.
//
// Why it matters: text wires can target any wirable text field (every textarea grows an
// inline text port), image wires can target the LLM's dynamic image ports, etc. Getting
// this wrong shows irrelevant nodes (or hides relevant ones) in the quick-add menu.

import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { runRules } from "./lib/editor-vm.mjs";
import { langMaps } from "./lib/editor-i18n.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = readFileSync(join(ROOT, "index.html"), "utf8");

function extractFn(src, name) {
  const start = src.indexOf("function " + name + "(");
  if (start === -1) throw new Error(`function ${name}() not found in index.html`);
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error(`could not brace-match ${name}()`);
}
// Extract a top-level `const NAME = {  …  };` object literal by brace-matching.
function extractObj(src, decl) {
  const start = src.indexOf(decl);
  if (start === -1) throw new Error(`${decl} not found in index.html`);
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1) + ";";
  }
  throw new Error(`could not brace-match ${decl}`);
}

// ---- a sandbox with just enough stubs for the NODE_TYPES literal to evaluate -------------
// Only body() is ever called (for text-field detection); run()/mount() are referenced but
// never invoked, so they can be inert. esc/optsHTML/SIZES/modelFieldHTML/audioBody must
// produce strings because body() runs. audioBody keeps its real text-field textarea so
// music/tts correctly count as text-accepting.
const ctx = {
  esc: (s) => String(s ?? ""),
  optsHTML: () => "",
  SIZES: [["1024x1024", "square"]],
  modelFieldHTML: () => `<div><label>model</label><button class="modelpick"></button></div>`,
  audioBody: (n, label, ph) =>
    `<div><label>${label}</label><textarea data-f="prompt" placeholder="${ph}"></textarea></div>`,
  audioRun: () => {},
  remixRun: () => {},
  mountUpload: () => {}, pictureSizeLine: () => "",
  mountMupload: () => {},
  mountDocument: () => {}, documentPreview: () => "", documentAccept: () => "",
  seedOptionsHtml: () => "",
  optFlagHtml: () => "",
  mountInpaint: () => {},
  mountFileUpload: () => {},
  mountComment: () => {},
  mountEndpoint: () => {},
  endpointOutPort: () => ({ name: "text", type: "text" }),
  model3dOutputPorts: () => [{ name: "model", type: "model3d" }],
  endpointRouted: (n) => n,
  runEndpoint: () => {},
  runSpriteNode: () => {},
  runGameNode: () => {},
  commentBody: () => `<textarea data-f="text"></textarea>`,   // note textarea; nodeAcceptsType short-circuits on t.note so it's never a text sink
  collectImageInputs: () => [],
  setNodeProgress: () => {},
  t: (s) => s,
};
vm.createContext(ctx);
vm.runInContext(runRules, ctx);

const bundle =
  extractFn(SRC, "slicePresetValues") + "\n" +
  extractFn(SRC, "particleOptions") + "\n" +
  SRC.match(/^const IMAGE_TRANSITIONS = \[.*\];$/m)[0] + "\n" +
  SRC.match(/^const VIDEO_TRANSITIONS = \[.*\];$/m)[0] + "\n" +
  extractFn(SRC, "transitionSearch") + "\n" +
  extractFn(SRC, "transitionFields") + "\n" +
  extractFn(SRC, "particleFields") + "\n" +
  extractFn(SRC, "spriteNumber") + "\n" +
  SRC.match(/^const QR_TEXTURES = [\s\S]*?(?=^function mountQr\()/m)[0] + "\n" +   // what the QR code card's body draws its two sides with
  SRC.match(/^const SONG_PARTS = [^\n]*\n/m)[0] +
  SRC.match(/^const SPLIT_MAX = [^\n]*\n[^\n]*\n(const splitNames = [^\n]*\n)/m)[0] + "\n" +
  extractObj(SRC, "const NODE_TYPES = {") + "\n" +
  SRC.match(/^const ADD_GROUPS = \[.*?\];/m)[0] + "\n" +
  SRC.match(/^const MAX_FRAMES = \d+;$/m)[0] + "\n" +
  extractFn(SRC, "framePorts") + "\n" +              // dynamic image ports (vframes)
  extractFn(SRC, "nodeOutputs") + "\n" +             // resolves static-array OR function-valued outputs
  extractFn(SRC, "nodeAcceptsType") + "\n" +
  extractFn(SRC, "bodyHasTextField") + "\n" +
  "const _qaTextField = {};\n" +
  "const nodeProducesType = (k, type) => nodeOutputs(k).some(o => o.type===type && !o.save);\n" +
  extractFn(SRC, "quickAddCandidates") + "\n" +
  ";globalThis.__qa = { NODE_TYPES, quickAddCandidates, nodeAcceptsType, nodeProducesType };";
new vm.Script(bundle, { filename: "index.html#quickadd" }).runInContext(ctx);

const { quickAddCandidates } = ctx.__qa;
const keys = (dir, type) => quickAddCandidates(dir, type).map(([k]) => k).sort();

// ---- assertions -----------------------------------------------------------
const failures = [];
const eq = (got, want, label) => {
  const a = JSON.stringify(got), b = JSON.stringify([...want].sort());
  if (a !== b) failures.push(`${label}\n      got:  ${a}\n      want: ${b}`);
};
const ok = (c, m) => { if (!c) failures.push(m); };


// dragging FROM an output → consumers of that type
ok(keys("out", "model3d").includes("slice-3d"), "3D output offers Slice 3D");
ok(keys("out", "model3d").includes("localskeleton") && keys("in", "model3d").includes("localskeleton"), "Local Skeleton takes and gives a 3D model");
ok(keys("out", "model3d").includes("skeleton"), "3D output offers Skeleton");
ok(keys("out", "model3d").includes("moveset"), "3D output offers Moveset");
ok(keys("in", "model3d").includes("skeleton") && keys("in", "model3d").includes("moveset"), "Both give 3D models");
ok(keys("out", "model3d").includes("render3d"), "3D output offers Render 3D");
ok(keys("out", "model3d").includes("animated"), "3D output offers Animated");
for(const type of ["build3d", "livingworlds"]) ok(keys("in", "model3d").includes(type),type+" provides a 3D model");
ok(keys("in", "model3d").includes("animated"), "Animated provides a 3D model");
ok(keys("out", "model3d").includes("case"), "3D output offers Case, which takes the 3D board");
for(const type of ["circuit", "case"]) ok(keys("in", "model3d").includes(type), type+" provides a 3D model");
for (const key of ["facerig", "lipsync3d"]) {
  ok(keys("out", "model3d").includes(key), "3D output offers " + key);
  ok(keys("in", "model3d").includes(key), key + " provides a 3D model");
}
eq(keys("out", "image"), ["animate2d", "animated", "build3d", "case", "circuit", "composite", "decide", "draw2d", "edit", "endpoint", "game", "inpaint", "ivideo", "lettering", "lipsync", "livingworlds", "llm", "mask", "model3d", "particles", "program", "qr", "resize", "slice-3d", "spellforge", "sprite-stack-render", "trainnet", "transitionimage", "vision", "vlettering"],
  "image output → nodes that take an image (incl. LLM's and Decide's dynamic image ports + Inpaint's image/mask + Custom endpoint)");
eq(keys("out", "audio"), ["cleanvoice", "endpoint", "game", "lipsync", "lipsync3d", "llm", "mixaudio", "remix", "soundtrack", "splitsong", "transcribe", "trim", "tts", "vlettering"],
  "audio output → nodes that take audio (incl. the LLM's audio-input port + Speech's voice sample + Soundtrack's audio port + Remix's source track + Clean voice + Custom endpoint)");
eq(keys("out", "video"), ["cleanvoice", "combine", "endpoint", "extractaudio", "game", "llm", "overlayvideo", "soundtrack", "transitionvideo", "trimvideo", "vedit", "vframes", "videosound", "vlettering"],
  "video output → nodes that take video (combine joins clips; soundtrack adds audio; vframes extracts stills; extractaudio peels the soundtrack; Clean voice pulls the voice out + Custom endpoint; a game shows it; LLM watches it on video_input models)");
// transcribe is excluded: its only text field is a plain <input> (language), not a wirable textarea
eq(keys("out", "text"), ["animate2d", "animated", "artdirector", "build3d", "case", "circuit", "cleanvoice", "collisionnet", "compare", "decide", "draw2d", "edit", "effectsnet", "endpoint", "facerig", "game", "image", "inpaint", "ivideo", "join", "lettering", "lipsync", "lipsync3d", "livingworlds", "llm", "localskeleton", "model3d", "motiondirector", "music", "particles", "program", "qr", "remix", "skeleton", "slice-3d", "spellforge", "split", "steeringnet", "trainnet", "transitionimage", "transitionvideo", "tts", "tvideo", "vedit", "videosound", "vision", "vlettering", "voicenet"],
  "text output → nodes with a text input OR a wirable text field");

// dragging FROM an input → producers of that type
eq(keys("in", "image"), ["animated", "build3d", "case", "circuit", "composite", "decide", "draw2d", "edit", "facerig", "game", "image", "inpaint", "lettering", "lipsync3d", "livingworlds", "localskeleton", "mask", "moveset", "qr", "render3d", "resize", "skeleton", "slice-3d", "spellforge", "sprite-stack-render", "trainnet", "upload", "vframes"],
  "image input → nodes that produce an image (inpaint repaints; vframes emits frame stills; Decide passes the winner / input through)");
eq(keys("in", "audio"), ["aupload", "cleanvoice", "extractaudio", "lipsync3d", "mixaudio", "music", "remix", "splitsong", "trim", "tts", "videosound"],
  "audio input → nodes that produce audio (extractaudio emits a WAV from a video; remix transforms one; cleanvoice denoises one)");
eq(keys("in", "video"), ["animate2d", "combine", "ivideo", "lipsync", "overlayvideo", "particles", "render3d", "soundtrack", "sprite-stack-render", "transitionimage", "transitionvideo", "trimvideo", "tvideo", "vedit", "videosound", "vlettering", "vupload"],
  "video input → nodes that produce video (combine joins clips into one; soundtrack outputs the scored video)");
eq(keys("in", "text"), ["animated", "artdirector", "build3d", "case", "choice", "circuit", "collisionnet", "compare", "decide", "draw2d", "dupload", "effectsnet", "endpoint", "facerig", "game", "join", "lipsync3d", "livingworlds", "llm", "localskeleton", "motiondirector", "moveset", "program", "skeleton", "slice-3d", "spellforge", "split", "steeringnet", "text", "trainnet", "transcribe", "vision", "voicenet"],
  "text input → nodes that produce text (Choice is a pure text source; Custom endpoint defaults to chat → text; Decide answers in text)");

// a game goes from one Game step to the next, which changes it
eq(keys("out", "game"), ["game"], "game output → a Game step that changes it");
eq(keys("in", "game"), ["game"], "game input → the Game step that built it");

eq(keys("out", "document"), ["llm"], "document output → the LLM, which gets a model that reads PDFs");
eq(keys("in", "document"), ["dupload"], "document input → Document input");
eq(keys("in", "network"), ["collisionnet","effectsnet","steeringnet","trainnet","voicenet"], "Game Network input → all network producers");
eq(keys("out", "network"), keys("out", "text"), "Network output → Game and ordinary JSON text consumers");

// never offer the dragged node's own kind blindly — uploads/text are pure sources, not consumers
const imgConsumers = keys("out", "image");
["upload", "text"].forEach((k) =>
  failures.push(...(imgConsumers.includes(k) ? [`pure source ${k} must not be an image consumer`] : [])));

// ---- 2nd test: quickSpawn() wires the new node with the correct orientation ----------
// Dragging FROM an output → the origin port is the SOURCE; the new node receives.
// Dragging FROM an input  → the origin port is the SINK;  the new node feeds it.
// Run the REAL quickSpawn() against tiny stubs and assert the connect() argument order.
// quickSpawn(typeKey, wx, wy, dir, type, originPort) — drive it with the REAL signature.
// getPorts() is called on every querySelectorAll, so a stubbed ensureModelForInput can mutate
// the returned set (mirroring how upgrading the model enables a previously-disabled socket).
function spawnReal(typeKey, wx, wy, dir, type, originDataset, getPorts, onEnsure) {
  const calls = { added: null, connected: null, wires: [], ensured: 0, snapshots: 0 };
  const fakeNew = { id: "new1", el: { querySelectorAll: () => getPorts() } };
  const sctx = {
    revealAddedNode() {}, undoMuted: false,
    pushUndo: () => { if (!sctx.undoMuted) calls.snapshots++; },
    addNode: (tk, x, y, fields) => { sctx.pushUndo(); calls.added = { tk, x, y, fields }; return fakeNew; },
    select: () => {}, redraw: () => {},
    byId: id => id === originDataset.node && { type: originDataset.sourceType, fields: originDataset.fields },
    wiredFieldValue: (_, key) => originDataset.wired?.[key],
    connect: (fn, fp, tn, tp) => {
      sctx.pushUndo(); calls.connected = { fn, fp, tn, tp }; calls.wires.push(calls.connected); return true;
    },
    ensureModelForInput: () => { calls.ensured++; if (onEnsure) onEnsure(); },
    rememberAdd: () => {},   // wire-drop adds also feed the Add-menu "Recent" tier (localStorage, on-device)
    dismissConnectHint: () => {},   // wire-drop is a manual connect → retires the connect coach line
    separateOnAdd: () => {},   // overlap slide is its own check; this sandbox only asserts the wire
  };
  vm.createContext(sctx);
  new vm.Script(extractFn(SRC, "particleOptions") + "\n" + extractFn(SRC, "quickSpawn") + ";globalThis.__qs = quickSpawn;", { filename: "index.html#quickspawn" }).runInContext(sctx);
  sctx.__qs(typeKey, wx, wy, dir, type, { dataset: originDataset });
  return { ...calls, ctx: sctx };
}
const freePort = (node, port) => ({ dataset: { node, port }, classList: { contains: () => false } });
const fixed = (arr) => () => arr;

for (const [type, port, from, want] of [
  ["animated", "mesh", { sourceType:"build3d" }],
  ["facerig", "mesh", { sourceType:"build3d" }],
  ["lipsync3d", "mesh", { sourceType:"facerig" }],
  ["render3d", "model", { sourceType:"animated", fields:{ duration:"1.5" } }, "1.5"],
  ["render3d", "model", { sourceType:"animated", fields:{ duration:"4" }, wired:{ duration:"2.7" } }, "2.7"],
  ["render3d", "model", { sourceType:"animated", fields:{ duration:"15" } }, "10"],
  ["slice-3d", "model", { sourceType:"animated", fields:{} }]
]) {
  const next = spawnReal(type, 500, 300, "out", "model3d", { node:"src", port:"model", dir:"out", ptype:"model3d", ...from }, fixed([freePort("new1", port)]));
  ok(next.connected?.tp===port, from.sourceType + " model wires to " + type + "." + port);
  if (want) {
    const f = next.added.fields;
    ok(f.mode==="video" && f.duration===want && f.animClip==="0" && f.turntable==="0", "Film the new clip from a fixed camera for " + want + " s");
  }
  if (type==="slice-3d") ok(next.added.fields.frames==="12", "Slice the motion into frames");
}

for (const kind of ["collision","effects","steering","voice"]) {
  const from = { node:"net", port:"network", dir:"out", ptype:"network", sourceType:kind+"net" };
  const into = { node:"game", port:"network", dir:"in", ptype:"network", sourceType:"game" };
  const game = spawnReal("game", 400, 250, "out", "network", from, fixed([freePort("new1","network")]));
  ok(game.connected?.tp==="network", kind+" network goes to the open Game socket");
  const net = spawnReal(kind+"net", 500, 500, "in", "network", into, fixed([freePort("new1","network")]));
  ok(net.connected?.fp==="network" && net.connected?.tp==="network", "Fill Game’s open socket with "+kind);
}

for (const [port, type] of [["model","model3d"], ["audio","audio"]]) {
  const spoken = spawnReal("game", 500, 300, "out", type,
    { node:"line", port, dir:"out", ptype:type, sourceType:"lipsync3d" },
    fixed([freePort("new1", type === "audio" ? "audio" : "mesh")]));
  ok(spoken.snapshots === 1 && spoken.wires.every(w => w.fn === "line" && w.tn === "new1"), "Undo the game and its wires together");
  const expected = port === "audio" ? "audio>audio,model>mesh" : "model>mesh";
  ok(spoken.wires.map(w => w.fp + ">" + w.tp).join(",") === expected, "Lip Sync 3D " + port + " should connect " + expected);
}

for (const port of ["sheet", "layout", "image"]) {
  const type = port === "layout" ? "text" : "image";
  const sprite = spawnReal("animate2d", 500, 300, "out", type,
    { node: "art", port, dir: "out", ptype: type, sourceType: "draw2d" },
    fixed((type === "text" ? ["plan", "layout"] : ["image", "background"]).map(p => freePort("new1", p))));
  ok(sprite.snapshots === 1 && sprite.wires.every(w => w.fn === "art" && w.tn === "new1"), "Add animation as one undoable action");
  ok(sprite.wires.map(w => w.fp + ">" + w.tp).join(",") === (port === "image" ? "image>image" : "sheet>image,layout>layout"),
    "Drag Draw 2D's " + port + " into Animate 2D");
}

for (const [sourceType,fields,want] of [
  ["choice",{options:"Fireflies\nSilk current\nStar trails"},"effect"],
  ["choice",{options:"Aurora lake\nCherry blossoms\nSpiral galaxy\nNeon rain"},"effect"],
  ["choice",{options:"aurora\npetals\ngalaxy\nrain\nnone"},"effect"],
  ["text",{text:"stars"},"effect"],
  ["text",{text:"Neon rain"},"effect"],
  ["choice",{options:"orbit\ndrift"},"plan"],
  ["motiondirector",{prompt:"Use stars"},"plan"]
]) {
  const clip = spawnReal("animate2d",500,300,"out","text",{node:"src",port:"text",dir:"out",ptype:"text",sourceType,fields},
    fixed(["plan","layout","clip","effect"].map(p=>freePort("new1",p))));
  ok(clip.connected.tp===want,"Quick Add " + sourceType + " to Animate 2D’s " + want + " port");
}

for (const type of ["particlemorph", "inktransition"]) {
  const director = spawnReal("motiondirector",500,300,"in","text",
    {node:"film",port:"plan",dir:"in",ptype:"text",sourceType:"transitionimage",fields:{effect:type}}, fixed([freePort("new1","text")]));
  ok(director.added.fields?.target===type && director.connected.tp==="plan","Director created from "+type+" knows what to edit");
  const selected = spawnReal("transitionimage",500,300,"out","text",
    {node:"dir",port:"text",dir:"out",ptype:"text",sourceType:"motiondirector",fields:{target:type}},fixed(["word","plan"].map(p=>freePort("new1",p))));
  ok(selected.added.fields?.effect===type && selected.connected.tp==="plan","Transition image follows a "+type+" director");
  const edit = spawnReal("motiondirector",500,300,"out","text",
    {node:"dir",port:"text",dir:"out",ptype:"text",sourceType:"motiondirector",fields:{target:type}},fixed(["prompt","plan"].map(p=>freePort("new1",p))));
  ok(edit.added.fields?.target===type && edit.connected.tp==="plan","A second director edits the same "+type+" plan");
}
for (const [sourceType,fields,want] of [
  ["choice",{options:"particlemorph\ninktransition"},"effect"], ["choice",{options:"Spring\nSummer"},"word"], ["text",{text:'{"scatter":50}'},"plan"],
  ["motiondirector",{},"plan"], ["llm",{},"plan"]
]) {
  const add = spawnReal("transitionimage",500,300,"out","text",{node:"src",port:"text",dir:"out",ptype:"text",sourceType,fields},
    fixed(["effect","word","plan"].map(p=>freePort("new1",p))));
  ok(add.connected.tp===want,"Transition image routes " + sourceType + " to " + want);
}

// out-drag: text from node "src" → new LLM; should prefer the "prompt" socket and wire src→new
const outCase = spawnReal("llm", 500, 300, "out", "text",
  { node: "src", port: "text", dir: "out", ptype: "text" },
  fixed([freePort("new1", "system"), freePort("new1", "prompt")]));
ok(outCase.added && outCase.added.tk === "llm", "spawn(out): should addNode('llm')");
ok(outCase.snapshots === 1 && outCase.ctx.undoMuted === false, "spawn(out): creation and wire are one undoable choice");
ok(outCase.added && outCase.added.x === 508, "spawn(out): downstream node placed to the right of the drop (wx+8)");
ok(outCase.connected && outCase.connected.fn === "src" && outCase.connected.fp === "text",
  "spawn(out): origin output must be the link SOURCE");
ok(outCase.connected && outCase.connected.tn === "new1" && outCase.connected.tp === "prompt",
  "spawn(out): should wire into the new node's 'prompt' socket, got " + JSON.stringify(outCase.connected));

// in-drag: image into node "dst" ← new upload; new node is the SOURCE, origin is the SINK
const inCase = spawnReal("upload", 500, 300, "in", "image",
  { node: "dst", port: "image", dir: "in", ptype: "image" },
  fixed([freePort("new1", "image")]));
ok(inCase.added && inCase.added.x === 268, "spawn(in): source node placed to the left of the drop (wx-232)");
ok(inCase.connected && inCase.connected.fn === "new1" && inCase.connected.fp === "image",
  "spawn(in): new node must be the link SOURCE");
ok(inCase.connected && inCase.connected.tn === "dst" && inCase.connected.tp === "image",
  "spawn(in): origin input must be the link SINK, got " + JSON.stringify(inCase.connected));

const renderVideo = spawnReal("render3d", 500, 300, "in", "video",
  { node: "dst", port: "video", dir: "in", ptype: "video" }, fixed([freePort("new1", "video")]));
ok(renderVideo.added?.fields?.mode === "video" && renderVideo.connected?.fp === "video",
  "spawn(in,video): Render 3D starts in video mode when wired as a video source");

// out-drag image → an LLM whose default model can't see images: the image socket starts disabled,
// so quickSpawn must upgrade the model (ensureModelForInput) and then wire the now-enabled socket —
// never leave the promised auto-wire dangling. (Regression: Codex P2 review on PR #17.)
let imgDisabled = true;
const imgPort = { dataset: { node: "new1", port: "img1" }, classList: { contains: (c) => (c === "disabled" ? imgDisabled : false) } };
const upgradeCase = spawnReal("llm", 700, 400, "out", "image",
  { node: "src2", port: "image", dir: "out", ptype: "image" },
  () => [imgPort], () => { imgDisabled = false; });   // ensure-stub enables the socket
ok(upgradeCase.ensured === 1, "spawn(out,image): must call ensureModelForInput when the only socket is disabled");
ok(upgradeCase.connected && upgradeCase.connected.fn === "src2" && upgradeCase.connected.tn === "new1" && upgradeCase.connected.tp === "img1",
  "spawn(out,image): after the model upgrade the image must wire into the now-enabled socket, got " + JSON.stringify(upgradeCase.connected));

// sanity: when the socket is already enabled, no needless model upgrade happens
ok(outCase.ensured === 0, "spawn(out,text): an already-enabled socket must NOT trigger a model upgrade");

// The full picker and wire search share the registry. Every name shown
// on a card should take priority over partial matches and suggestions.
vm.runInContext(extractFn(SRC,"addMatchRank"),ctx);
const find = q => Object.entries(ctx.__qa.NODE_TYPES)
  .map(([id,type])=>[id,ctx.addMatchRank(type,q.toLowerCase())])
  .filter(([,rank])=>rank>=0).sort((a,b)=>a[1]-b[1]).map(([id])=>id);
for (const [lang,labels] of Object.entries({en:new Map(),...langMaps})){
  ctx.LANG=lang;
  ctx.i18nLookup=s=>labels.get(s);
  for (const [id,{title}] of Object.entries(ctx.__qa.NODE_TYPES)){
    const label=labels.get(title)||title;
    ok(find(label)[0]===id,`${lang}: ${label} should select ${id}`);
  }
}
ctx.LANG="en";
for (const [query,id] of Object.entries({
  "image to video":"ivideo", "text -> video":"tvideo", "video trim":"trimvideo",
  "video to image":"vframes", "video to audio":"extractaudio", "image to 3d":"model3d",
  "mix audio":"mixaudio", "upload image":"upload", "text to audio":"tts", "remove noise":"cleanvoice"
})) ok(find(query)[0]===id,`${query} should select ${id}`);
eq(find("text to speech"),["tts"],"Text to speech makes audio");
for (const query of ["game voice", "game speech", "narrator", "pronounce"])
  ok(find(query)[0]==="voicenet",query+" should offer the live Game voice first");
eq(find("speech-to-text"),["transcribe"],"Speech to text transcribes audio");

if (failures.length) {
  process.stderr.write("✗ quick-add candidate filtering is wrong:\n\n- " + failures.join("\n- ") + "\n");
  process.exit(1);
}
process.stdout.write("✓ quick-add offers exactly the type-compatible nodes, and wires new nodes with the right orientation.\n");
process.stdout.write("✓ Search resolves localized names, reordered terms and conversions in both directions.\n");
// Exercise the port menu and its visible wire using the actual editor handlers.
{
  const classes=new Set();
  const rows=[], headers=[];
  let focus=null;
  const filter={value:"",focus(){focus=this;}};
  const svg={innerHTML:"",querySelectorAll:()=>[]};
  const owner={left:950,top:120,right:1190,bottom:370};
  const pop={
    style:{}, classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)},
    set innerHTML(html){
      rows.length=0;
      for(const m of html.matchAll(/data-type="([^"]+)"/g)) rows.push({
        dataset:{type:m[1]}, hidden:false, desc:{}, querySelector(s){return s===".d"?this.desc:null;}, click(){this.onclick();}
      });
    },
    querySelector:s=>s==="input"?filter:rows.find(r=>!r.hidden),
    querySelectorAll:s=>s===".grp"?headers:s==="button.branch"?[]:rows,
    getBoundingClientRect(){const left=parseFloat(this.style.left)||0, top=parseFloat(this.style.top)||0;
      const width=parseFloat(this.style.width)||260, height=parseFloat(this.style.maxHeight)||400;
      return {left,top,width,height,right:left+width,bottom:top+height};},
  };
  Object.assign(ctx,{editor:{getBoundingClientRect:()=>({left:0,top:80,bottom:820})},svg,
    $:id=>id==="quickadd"?pop:null,wireDropHintMap:()=>null,addHintMap:()=>null,
    wireBranchQuery:()=>null,branchRows:()=>[],branchGroup:()=>"",switchSocket:()=>false,
    nodeRow:(k)=>'<button data-type="'+k+'"></button>',translateTree(){},LANG:"en",
    panX:0,panY:0,scale:1,innerWidth:1280,window:{},tempWire:null,draggingLinkId:null,buildingPorts:false,graph:{links:[]},
    portCenter:()=>({x:1180,y:120}),document:{addEventListener(){},removeEventListener(){},getElementById:()=>null,querySelector:()=>null},
    getComputedStyle:()=>({getPropertyValue:()=>""}),
    _dualBridgeGhost:null,dropAutoWirePreview:null,matchMedia:()=>({matches:false}),syncFitBtn(){},syncEmptyCanvas(){},
  });
  const funcs=["gameNetworkSlots","gameNetworkChoices","openQuickAdd","closeQuickAdd","quickAddOutside","positionQuickAdd","redraw","wirePath","wireCurve","suggestedRows"];
  vm.runInContext(SRC.match(/^const TRAINED_PORT_RE = .*$/m)[0]+"\n"+SRC.match(/^const networkMaker = .*$/m)[0]+"\n"+funcs.map(f=>extractFn(SRC,f)).join("\n"),ctx);
  ctx.byId=()=>null;
  const origin={dataset:{dir:"out",ptype:"text"},closest:()=>({getBoundingClientRect:()=>owner})};
  ctx.openQuickAdd(1198,230,origin);
  function passed(condition,name){ if(!condition) throw new Error(name); console.log("✓",name); }
  passed(focus===filter,"filter has focus on open");
  filter.value="image";filter.oninput();
  passed(["image","edit"].every(id=>rows.some(row=>row.dataset.type===id && !row.hidden)),
    "A group search on a text wire keeps compatible image tools");
  filter.value="vid";filter.oninput();
  const hits=rows.filter(r=>!r.hidden);
  passed(hits.length>0 && hits.every(r=>/video/i.test(ctx.__qa.NODE_TYPES[r.dataset.type].title+" "+ctx.__qa.NODE_TYPES[r.dataset.type].group)),"vid filters to video matches");
  for(const [query, kind, effect, title] of [
    ["Ink transition","transitionimage","inktransition","Ink transition"],
    ["particlemorph","transitionimage","particlemorph","Particle morph"],
    ["wipe right","transitionvideo","wiperight","Wipe right"],
    ["wipe","transitionvideo",undefined,ctx.__qa.NODE_TYPES.transitionvideo.desc],
    ["transition image","transitionimage",undefined,ctx.__qa.NODE_TYPES.transitionimage.desc]
  ]){
    filter.value=query; filter.oninput();
    const row=rows.find(r=>r.dataset.type===kind);
    passed(!row.hidden && row.dataset.effect===effect && row.desc.textContent===title,"quick-add shows the matching choice for "+query);
  }
  passed(svg.innerHTML.includes('class="temp"'),"ghost wire exists while open");
  const r=pop.getBoundingClientRect();
  passed(r.right<=owner.left || r.left>=owner.right || r.top>=owner.bottom || r.bottom<=owner.top,"menu clears origin node");
  pop.onkeydown({key:"Escape",preventDefault(){},stopPropagation(){}});
  passed(!classes.has("open") && !svg.innerHTML.includes('class="temp"'),"Escape removes ghost wire");
  ctx.openQuickAdd(1198,230,origin);
  filter.value="vid";filter.oninput();
  const first=rows.find(r=>!r.hidden).dataset.type;
  let picked;
  ctx.quickSpawn=k=>{picked=k;};
  pop.onkeydown({key:"Enter",target:filter,preventDefault(){}});
  passed(picked===first && !classes.has("open"),"Enter picks the first match");

  const kinds = ["steering","collision","voice","effects"];
  for(const [i,kind] of kinds.entries()){
    ctx.byId=id=>({type:id==="g" ? "game" : kind+"net"});
    ctx.openQuickAdd(1198,230,{...origin,dataset:{node:"n",port:"network",dir:"out",ptype:"network"}});
    passed(rows[0].dataset.type==="game" && rows.some(r=>r.dataset.type==="join"),kind+" can send to Game first, then other text inputs");
    ctx.graph.links=kinds.slice(0,i).map(port=>({from:{node:port,port:"network"},to:{node:"g",port}}));
    ctx.openQuickAdd(1198,230,{...origin,dataset:{node:"g",port:"network",dir:"in",ptype:"network"}});
    passed(rows.map(r=>r.dataset.type).sort().join()===[...kinds.slice(i).map(k=>k+"net"),"trainnet"].sort().join(),"Game offers the remaining networks before "+kind);
    ctx.graph.links=[];
    ctx.closeQuickAdd();
  }
  // Four networks of Train Network fit into a Game. Another Train Network step takes one of them to change it.
  const trained=["trained","trained2","trained3","trained4"];
  ctx.byId=id=>({type:id==="g" ? "game" : "trainnet"});
  for(const used of [3,4]){
    ctx.graph.links=trained.slice(0,used).map(port=>({from:{node:port,port:"network"},to:{node:"g",port}}));
    ctx.openQuickAdd(1198,230,{...origin,dataset:{node:"g",port:"network",dir:"in",ptype:"network"}});
    passed(rows.some(r=>r.dataset.type==="trainnet")===used<4,"Game offers Train Network after "+used+" trained networks: "+(used<4));
  }
  ctx.graph.links=[];
  ctx.openQuickAdd(1198,230,{...origin,dataset:{node:"n",port:"network",dir:"in",ptype:"network"}});
  passed(rows.map(r=>r.dataset.type).join()==="trainnet","Train Network changes only its own networks");
  ctx.closeQuickAdd();
  ctx.byId=()=>null;

  const listeners={};
  const listen=(name,cb)=>{listeners[name]=cb;};
  ctx.editor.addEventListener=listen;
  ctx.editor.getBoundingClientRect=()=>({left:0,top:80,bottom:820,width:1280,height:740});
  ctx.window.addEventListener=listen;
  ctx.document.activeElement={tagName:"BODY"};
  ctx.document.elementFromPoint=()=>null;
  ctx.onBg=target=>target===ctx.editor;
  let fits=0; ctx.fitView=()=>fits++;
  const get=ctx.$; ctx.$=id=>id==="appmodal"?{contains:()=>false}:get(id);
  const handlers=[
    SRC.slice(SRC.indexOf('editor.addEventListener("dblclick"'),SRC.indexOf('// Real pointer input on a node')),
    SRC.slice(SRC.indexOf('window.addEventListener("keydown"',SRC.indexOf('// delete selected node with keyboard')),SRC.indexOf('window.addEventListener("resize"',SRC.indexOf('// delete selected node with keyboard'))),
  ];
  vm.runInContext(handlers.join("\n"),ctx);
  // Bare canvas opens the shared catalog. Keep the requested graph
  // position distinct from the screen position of the clamped menu.
  const catalog={classList:{contains:k=>k==="open",toggle(){}},offsetWidth:656,offsetHeight:600,
    style:{setProperty(k,v){this[k]=v;}}};
  const previous=ctx.$;
  ctx.$=id=>id==="addpop"?catalog:id==="addbtn"?{getBoundingClientRect:()=>({left:200})}:previous(id);
  ctx.innerHeight=900;
  vm.runInContext(extractFn(SRC,"positionAddMenu"),ctx);
  ctx.openAddMenu=(_,point)=>{ ctx.addPoint=point; ctx.positionAddMenu(); };
  ctx.panX=32; ctx.panY=12; ctx.scale=2;
  for(const [event,x,y] of [["dblclick",150,185],["keydown",640,450]]){
    listeners[event]({target:ctx.editor,key:"/",clientX:x,clientY:y,preventDefault(){}});
    const { wx, wy }=ctx.addPoint;
    passed(parseFloat(catalog.style["--add-left"])===x && parseFloat(catalog.style["--add-top"])===Math.min(y,212) &&
      wx===(x-32)/2 && wy===(y-80-12)/2 && !classes.has("open") && !fits,
      event==="dblclick"?"Double-click opens at the pointer":"Slash opens at canvas centre");
  }
}


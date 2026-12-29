// Bundle this entry with make-studio.mjs. The studio shares the actual rig,
// inference code, GLB writer, Patchling and Game renderer with the runners.
import { placementEditor } from "./placement.mjs";
import { editTrack } from "./track-edit.mjs";
import { stageKit } from "@sdk/stage-kit.mjs";
import { base64ToBytes, bytesToBase64 } from "@sdk/data-url.mjs";
import * as patchling from "@sdk/patchling/index.js";
import { proposal, checkedPlan, fitFace, MOUTHS, MOODS } from "@sdk/face/fit.mjs";
import { faceFile, MAX_MODEL } from "@sdk/face/file.mjs";
import { readRig, rigFace } from "@sdk/face/rig.mjs";
import { decodeVoice } from "@sdk/face/audio.mjs";
import { lipSettings } from "@sdk/face/settings.mjs";
import { bakeSpeech, faceInterface } from "@sdk/face/sync.mjs";
import { performanceOf } from "@sdk/face/timing.mjs";

const el = (id) => document.getElementById(id);
const bundled = JSON.parse(el("inputs").textContent);
el("inputs").remove();
el("credits").textContent = bundled.credits;
const say = (s, error = false) => {
  el("status").textContent = s;
  el("status").classList.toggle("error", error);
};
const guard =
  (fn) =>
  async (...args) => {
    try {
      return await fn(...args);
    } catch (error) {
      say(error.message || String(error), true);
    }
  };
const limit = (v, low, high) => Math.max(low, Math.min(high, v));
const pipText = "Hey, pilot! I'm Pip. My map blew away! Can you find the blue moon before we run out of fuel?";
const toastText = "Pop quiz! Can you spot the blue moon? I'll make the toast!";
const toastCaptions = [
  [0.2, "Pop quiz!"],
  [1.38, "Can you spot the blue moon?"],
  [3.97, "I’ll make the toast!"],
  [5.8, ""],
];
const words = ["father", "bed", "see", "boat", "moon", "map", "fuel", "sun", "ship", "light", "day", "red"];
const label = (k) => k[0].toUpperCase() + k.slice(1);
const captions = [
  [0.22, "Hey, pilot!"],
  [1.22, "I’m Pip."],
  [2.18, "My map blew away!"],
  [4.02, "Can you find the blue moon"],
  [5.77, "before we run out of fuel?"],
  [7.88, ""],
];
const voice = new Audio();
voice.preload = "auto";
let view,
  face,
  audio,
  baked,
  pending,
  manual,
  gestures = {},
  action = 0;
let yaw = 0,
  pitch = 0,
  zoom = 1,
  pan = 0,
  previous = -1;
let autoText = "",
  guidedText = "",
  guideCues = "",
  edited = "",
  dirty = false;
const meters = [],
  pads = new Map(),
  sliders = new Map();
const duration = () => baked?.line.performance.duration ?? 1;
const textCues = (p) =>
  JSON.stringify(p, null, 2).replace(
    /\{\n\s+"start": ([\d.]+),\n\s+"end": ([\d.]+),\n\s+"value": ("[a-z]+")\n\s+\}/g,
    '{"start": $1, "end": $2, "value": $3}',
  );

function controls() {
  for (let i = 1; i <= 8; i++) el("take").add(new Option(i === 1 ? "1 · Voice" : String(i), String(i)));
  const add = (k, zone, word) => {
    const b = document.createElement("button");
    b.textContent = word ? k.toUpperCase() : label(k);
    b.setAttribute("aria-pressed", "false");
    if (word) {
      const small = document.createElement("small");
      small.textContent = word;
      b.append(small);
    }
    el(zone).append(b);
    pads.set(k, b);
    b.onclick = () => {
      voice.pause();
      if (manual) release();
      const pressed = gestures[k];
      for (const orig of word ? MOUTHS : MOODS) delete gestures[orig];
      if (!pressed) gestures[k] = 1;
      paint();
    };
  };
  MOUTHS.forEach((k, i) => add(k, "mouths", words[i]));
  MOODS.forEach((k) => add(k, "emotions"));
  for (const [name, k] of [
    ["Jaw", "jawOpen"],
    ["Pucker", "mouthPucker"],
    ["Smile", "smile"],
    ["Lid", "blinkLeft"],
  ]) {
    const root = document.createElement("div"),
      bar = document.createElement("div"),
      fill = document.createElement("span");
    root.className = "meter";
    root.textContent = name;
    bar.append(fill);
    root.append(bar);
    el("meters").append(root);
    meters.push([k, fill]);
  }
}
function updateControls() {
  el("sliders").replaceChildren();
  sliders.clear();
  const api = baked.api;
  for (const k of api.controls) {
    const label = document.createElement("label"),
      range = document.createElement("input"),
      out = document.createElement("output");
    range.type = "range";
    range.min = "0";
    range.max = "1";
    range.step = ".01";
    range.value = "0";
    range.setAttribute("aria-label", k);
    label.textContent = k;
    label.append(out, range);
    el("sliders").append(label);
    sliders.set(k, [range, out]);
    range.oninput = () => {
      voice.pause();
      manual ??= Object.fromEntries([...sliders].map(([key, [r]]) => [key, +r.value]));
      gestures = {};
      manual[k] = +range.value;
      paint();
    };
  }
  el("blink").disabled = !api.gestures.includes("blink");
  for (const option of el("mood").options)
    option.disabled = option.value !== "neutral" && !api.gestures.includes(option.value);
  if (el("mood").selectedOptions[0].disabled) el("mood").value = "neutral";
  for (const [k, b] of pads) b.disabled = !api.gestures.includes(k);
  for (const [k, fill] of meters) fill.parentNode.parentNode.hidden = !api.controls.includes(k);
  el("count").textContent = api.gestures.length + " gestures";
}

function stars() {
  const c = el("stars").getContext("2d");
  let seed = 123;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  c.strokeStyle = "#b9d4ff22";
  c.lineWidth = 1.5;
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.ellipse(321, 322, 277 + 28 * i, 270 + 29 * i, -0.4, 0, Math.PI * 2);
    c.stroke();
  }
  for (let i = 0; i < 107; i++) {
    const x = random() * 640,
      y = random() * 640,
      r = 0.4 + random() * 1.35;
    c.fillStyle = "rgba(221,237,255," + (0.19 + 0.65 * random()) + ")";
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
    if (i % 11 === 0) {
      c.fillRect(x - 0.6, y - 5, 1.2, 10);
      c.fillRect(x - 4, y - 0.6, 8, 1.2);
    }
  }
}

function waveform() {
  if (!baked) return;
  const canvas = el("wave"),
    scale = Math.min(2, window.devicePixelRatio || 1);
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    c = canvas.getContext("2d");
  canvas.width = Math.floor(w * scale);
  canvas.height = Math.floor(h * scale);
  c.scale(scale, scale);
  const { mouthCues, duration: d } = baked.line.performance,
    base = h - 23,
    mid = base / 2;
  c.font = "600 10px ui-monospace,monospace";
  c.textAlign = "center";
  for (const { start, end, value } of mouthCues) {
    const x = (w * start) / d,
      dx = (w * (end - start)) / d;
    if (value === "rest") continue;
    const bright = ["mbp", "fv"].includes(value),
      vowel = MOUTHS.indexOf(value) < 5;
    c.fillStyle = bright ? "#634a23" : vowel ? "#1c4755" : "#253c5e";
    c.fillRect(x, base, Math.max(0.5, dx - 1), h - base - 1);
    c.fillStyle = bright ? "#ffd16a" : vowel ? "#88f4df" : "#c3ddff";
    if (dx >= value.length * 6 + 4) c.fillText(value.toUpperCase(), x + dx / 2, h - 8);
  }
  const y = audio.samples;
  for (let x = 0; x < w; x += 3) {
    const a = Math.floor((x / w) * y.length),
      end = Math.min(y.length, Math.max(a + 1, Math.floor(((x + 3) / w) * y.length)));
    let peak = 0;
    for (let i = a; i < end; i++) peak = Math.max(peak, Math.abs(y[i]));
    const height = Math.max(0.8, Math.pow(peak, 0.66) * (mid - 1));
    c.fillStyle = peak > 0.015 ? "#5ce6cd" : "#40627a";
    c.fillRect(x, mid - height, 2, height * 2);
  }
}

function release() {
  manual = undefined;
  gestures = {};
}
function paint() {
  if (!baked) return;
  const t = voice.ended ? duration() : Math.min(voice.currentTime, duration());
  const { model: m, line, api } = baked;
  const testing = !!manual || Object.keys(gestures).length > 0;
  const cue = line.performance.mouthCues.find((c) => c.start <= t && t < c.end)?.value || "rest";
  const active = testing ? (manual ? "Mix" : Object.keys(gestures).join(" + ")) : cue;
  const play = testing ? { face: manual || gestures } : { speech: t };
  const body = m.clips[Number(el("motion").value || -1)];
  if (body) Object.assign(play, { clip: body.name, time: t });
  const turn = { "+Z": 0, "+X": Math.PI / 2, "-X": -Math.PI / 2, "-Z": Math.PI }[api.front] + yaw;
  const d = 2.8 * Math.max(...m.size),
    center = m.min.map((x, i) => x + m.size[i] * 0.5);
  // Leave headroom for the airborne slice in Nanoodle's Toast Flip.
  const jumping = face.toaster && body?.name === "Kickflip";
  center[1] += pan * m.size[1] + (jumping ? 0.93 : 0);
  const axis = [Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch)];
  view.draw({
    eye: center.map((v, i) => v + d * axis[i]),
    look: center,
    flat: (Math.max(jumping ? 5.42 : m.size[1], m.size[Math.abs(Math.cos(turn)) > 0.5 ? 0 : 2]) * 1.09) / zoom,
    near: d / 2000,
    far: 3 * d,
    shadows: false,
    light: ["#d5e6ff", "#c2a4b0"],
    sun: { from: [Math.sin(turn - 0.48) * 6, 4.5, Math.cos(turn - 0.48) * 6], color: "#fff3da", power: 1.88 },
    things: [{ model: m, ...play }],
  });
  const actual = window.kit3d.pose(m, play),
    values = {};
  for (const [id, keys] of baked.rig.bindings)
    keys.forEach((k, j) => {
      if (k) values[k] = actual.morph.get(id)[j];
    });
  for (const [k, fill] of meters) fill.style.transform = "scaleX(" + limit(values[k] || 0, 0, 1) + ")";
  for (const [k, [r, o]] of sliders) {
    const value = limit(values[k] || 0, 0, 1).toFixed(2);
    if (!manual) r.value = value;
    o.textContent = value;
  }
  for (const [k, b] of pads) {
    b.classList.toggle(
      "current",
      !testing && (k === cue || line.performance.expressions.some((c) => c.start < t && c.end > t && c.value === k)),
    );
    b.setAttribute("aria-pressed", String(Boolean(gestures[k])));
  }
  el("release").disabled = !testing;
  el("meterMode").textContent = testing ? "Test pose" : "Voice";
  el("indicator").textContent = active.toUpperCase();
  el("time").textContent = t.toFixed(2) + " / " + duration().toFixed(2) + " s";
  el("scrub").value = String(t);
  el("needle").style.left = "min(calc(100% - 2px)," + (100 * t) / duration() + "%)";
  el("play").textContent = voice.paused ? (voice.ended ? "▶ Replay" : "▶ Play") : "Ⅱ Pause";
  const titles = audio.isPip ? captions : audio.toast ? toastCaptions : [];
  el("caption").textContent = !testing ? titles.findLast(([start]) => start <= t)?.[1] || "" : "";
}
function tick(now) {
  if (voice.currentTime >= listenUntil) {
    voice.pause();
    listenUntil = Infinity;
  }
  if (!voice.paused && now - previous >= 1000 / 30 - 1) {
    paint();
    previous = now;
  }
  if (!voice.paused) action = requestAnimationFrame(tick);
}
function front() {
  yaw = 0;
  pitch = 0;
  zoom = 1;
  pan = 0;
  paint();
}

function compute(f, a, mode, custom, words = guidedText) {
  const source =
    mode === "review"
      ? bundled.cues
      : mode === "edit"
        ? custom
        : mode === "guided"
          ? a === audio && words === guidedText
            ? guideCues
            : ""
          : a === audio
            ? autoText
            : "";
  const dialogue = mode === "guided" ? words : "";
  const onboard = faceFile(f.bytes),
    rig = readRig(onboard);
  const options = lipSettings({
    cues: source,
    dialogue,
    blink: el("blink").checked,
    take: el("take").value,
    strength: el("strength").value,
    expression: el("mood").value,
  });
  const line = performanceOf(rig, a.samples, options);
  const { bytes } = bakeSpeech(onboard, rig, line);
  const model = kit3d.model(bytes),
    api = faceInterface(rig);
  return { bytes, model, line, api, rig, mode, options };
}
function show(next, resetText = true) {
  baked = next;
  selectCue();
  if (next.mode === "auto") autoText = JSON.stringify(next.line.performance);
  if (next.mode === "guided") {
    guideCues = JSON.stringify(next.line.performance);
    // A cached run reuses the already aligned cues, so its settings have no transcript.
    if (next.options.dialogue) guidedText = next.options.dialogue;
  }
  el("guideMessage").textContent = "";
  const { mouthCues } = next.line.performance;
  el("gain").textContent = next.options.strength.toFixed(2) + "×";
  el("timing").value = next.mode;
  el("interface").textContent = JSON.stringify(next.api, null, 2);
  el("cueCount").textContent = mouthCues.filter((c) => c.value !== "rest").length + " mouth cues";
  if (resetText) {
    el("cues").value = textCues(next.line.performance);
    dirty = false;
  }
  el("scrub").max = String(duration());
  el("status").classList.remove("error");
  say("Press Play, pick a pose, or drag to turn the face.");
  waveform();
  paint();
  const current = next.model;
  for (const p of current.parts) {
    const picture = p.look.picture;
    if (picture && !picture.complete)
      picture.addEventListener(
        "load",
        () => {
          if (baked.model === current) paint();
        },
        { once: true },
      );
  }
}
function revise() {
  const next = compute(face, audio, el("timing").value, edited);
  show(next, !dirty);
}
async function decode(encoded, url, name, isPip = false) {
  const result = await decodeVoice(encoded);
  if (!result.pcm)
    throw new Error(result.length ? "Use 0.05 to 60 seconds of audio." : "This voice could not be read. Try WAV or MP3.");
  const data = base64ToBytes(result.pcm);
  return { url, samples: new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4), name, isPip };
}
function useVoice(next) {
  history.length = 0;
  cuePanel(false);
  audio = next;
  autoText = guidedText = guideCues = edited = "";
  el("dialogue").value = next.isPip ? pipText : next.toast ? toastText : "";
  el("guide").open = false;
  voice.src = next.url;
  el("filename").textContent = next.name;
  el("timing").options[0].disabled = !next.isPip;
  el("timing").options[2].disabled = true;
}
const anchorEditor = placementEditor(el);
function describe(p) {
  const input = el("placement");
  input.value = JSON.stringify(p.plan ? { fit: p.plan } : null, null, 2);
  input.disabled = el("refit").disabled = !p.plan;
  if (!p.plan) input.value = "This model has a Face Rig. Use the neutral source to edit placement.";
  el("parts").textContent = p.parts;
  anchorEditor(p);
  el("fitInfo").textContent = p.plan
    ? "For a solid head, place the mouth on the model or edit anchor [x, y, width] in percent from the bottom left. For separate parts, set anchor to null. Use eyes for one eye pair. Keep the three numbers of a detected smile to isolate that part of the mesh."
    : "This GLB already contains control bindings.";
}
function inspect(file, original, name, plan) {
  const parts = [...file.world]
    .map(([id]) => id + "  " + (file.nodes.has(id) ? "mesh   " : "group  ") + (file.g.nodes[id].name || "—"))
    .join("\n");
  return { original, name, parts, plan };
}
function useFace(next, clip) {
  pending = undefined;
  face = next;
  release();
  describe(next);
  el("name").textContent = next.name;
  el("rigOrigin").textContent = next.origin;
  el("rigOrigin").title = next.origin;
  const motion = el("motion");
  motion.replaceChildren(new Option("Still body", "-1"));
  for (const [i, entry] of clip.model.clips.entries()) {
    if (entry.name === clip.api.clip) continue;
    const use = entry.name.toLowerCase() === "idle" || (next.toaster && entry.name === "Kickflip");
    motion.add(new Option(entry.name || "Clip " + (i + 1), String(i), false, use));
  }
  motion.hidden = motion.length === 1;
  show(clip, !dirty);
  updateControls();
  front();
}
function assemble(next, plan, origin) {
  const file = faceFile(next.original);
  const fit = checkedPlan(JSON.stringify({ fit: plan }), file);
  return { ...next, plan, origin, ...rigFace(file, fit) };
}
async function reset(toaster = false) {
  voice.pause();
  el("take").value = "1";
  el("blink").checked = true;
  el("strength").value = "1";
  el("mood").value = "neutral";
  const data = toaster ? bundled.toast : bundled,
    name = toaster ? "Toast Flip" : "Pip";
  const original = base64ToBytes(data.glb);
  const file = faceFile(original);
  const plan = await fitFace(
    file,
    { model: "saved-placement", prompt: "Fit " + name + "." },
    { patchling: async () => patchling, chat: async () => data.diff },
    null,
  );
  const next = {
    ...inspect(file, original, name, plan),
    toaster,
    origin: "Build 3D · Patchling fit",
    ...rigFace(file, plan),
  };
  const line = await decode(
    data.wav,
    "data:audio/wav;base64," + data.wav,
    toaster ? "Toast · Pop quiz.wav" : "Pip · Radio call.wav",
    !toaster,
  );
  line.toast = toaster;
  const clip = compute(next, line, toaster ? "guided" : "review", "", toaster ? toastText : pipText);
  useVoice(line);
  dirty = false;
  useFace(next, clip);
  el("desk").hidden = false;
  waveform();
  paint();
}

function save(name, contents, type) {
  const url = URL.createObjectURL(new Blob([contents], { type })),
    link = document.createElement("a");
  link.download = name;
  link.href = url;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
// The waveform and numeric fields operate on the same timed tracks as the CLI.
const history = [];
let listenUntil = Infinity;
function rangeTip(message, error = false) {
  el("cueTip").textContent = message;
  el("cueTip").classList.toggle("error", error);
}
function cueSpan() {
  const a = el("startCue").valueAsNumber,
    b = el("stopCue").valueAsNumber;
  return a >= 0 && b <= duration() && b - a >= 0.00001 ? [a, b] : null;
}
function highlight() {
  const zone = el("range"),
    span = cueSpan();
  zone.hidden = !span || el("cueBox").hidden;
  if (!zone.hidden) {
    zone.style.left = (100 * span[0]) / duration() + "%";
    zone.style.width = (100 * (span[1] - span[0])) / duration() + "%";
  }
}
function selectCue(at = voice.currentTime) {
  if (el("cueBox").hidden || !baked) return;
  const mouth = el("track").value === "mouthCues",
    { mouthCues, expressions } = baked.line.performance;
  const i = mouthCues.findIndex((c) => c.end > at);
  const idx = i < 0 ? mouthCues.length - 1 : i;
  const cue = mouth ? mouthCues[idx] : expressions.find((c) => c.start <= at && c.end > at);
  el("prevCue").disabled = idx <= 0;
  el("nextCue").disabled = idx >= mouthCues.length - 1;
  el("undoCue").disabled = !history.length;
  el("cueIndex").textContent = idx + 1 + " / " + mouthCues.length;
  const pick = el("cueShape");
  pick.replaceChildren();
  const labels = mouth ? ["rest", ...MOUTHS] : ["", ...MOODS];
  for (const name of labels) {
    const word = words[MOUTHS.indexOf(name)];
    const title = name === "" ? "Clear" : word ? name.toUpperCase() + " · " + word : label(name);
    const option = new Option(title, name);
    option.disabled = !!name && name !== "rest" && !baked.api.gestures.includes(name);
    pick.add(option);
  }
  pick.value = cue?.value ?? "";
  for (const id of ["startCue", "stopCue"]) el(id).max = String(duration());
  el("startCue").value = String(cue?.start ?? Math.min(at, Math.max(0, duration() - 0.25)));
  el("stopCue").value = String(cue?.end ?? Math.min(duration(), +(at + 0.5).toFixed(4)));
  rangeTip("Only the highlighted part of this track changes.");
  highlight();
}
function cuePanel(open) {
  listenUntil = Infinity;
  el("cueBox").hidden = !open;
  el("editCue").setAttribute("aria-pressed", String(open));
  if (open) {
    voice.pause();
    release();
    paint();
    selectCue();
  } else highlight();
}
function editPanel() {
  el("editCue").onclick = () => cuePanel(el("cueBox").hidden);
  el("endCue").onclick = () => cuePanel(false);
  for (const [id, step] of [
    ["prevCue", -1],
    ["nextCue", 1],
  ]) {
    el(id).onclick = () => {
      voice.pause();
      release();
      const list = baked.line.performance.mouthCues;
      const index = list.findIndex((c) => c.end > voice.currentTime);
      const cue = list[(index < 0 ? list.length - 1 : index) + step];
      if (!cue) return;
      voice.currentTime = (cue.start + cue.end) / 2;
      selectCue();
      paint();
    };
  }
  el("track").onchange = () => selectCue();
  el("startCue").oninput = el("stopCue").oninput = highlight;
  el("hearCue").onclick = async () => {
    const span = cueSpan();
    if (!span) return rangeTip("Check the start and end times.", true);
    release();
    voice.currentTime = Math.max(0, span[0] - 0.24);
    listenUntil = Math.min(duration(), span[1] + 0.29);
    try {
      await voice.play();
    } catch (e) {
      listenUntil = Infinity;
      rangeTip(e.message, true);
    }
  };
  el("setCue").onclick = () => {
    const span = cueSpan();
    if (!span) return rangeTip("Enter a start before the end, within this recording.", true);
    if (dirty) return rangeTip("Apply or restore your JSON edits first.", true);
    const key = el("track").value,
      source = baked.line.performance;
    const change = { ...source, [key]: editTrack(source[key], ...span, el("cueShape").value) };
    const text = JSON.stringify(change);
    try {
      const next = compute(face, audio, "edit", text);
      history.push({ mode: baked.mode, edited, at: voice.currentTime });
      if (history.length > 20) history.shift();
      voice.pause();
      release();
      el("timing").options[2].disabled = false;
      edited = text;
      voice.currentTime = (span[0] + span[1]) / 2;
      show(next);
      rangeTip("Range saved to Edited cues.");
    } catch (e) {
      rangeTip(e.message, true);
    }
  };
  el("undoCue").onclick = () => {
    if (dirty) return rangeTip("Apply or restore your JSON edits first.", true);
    if (!history.length) return;
    const undo = history.at(-1);
    try {
      const next = compute(face, audio, undo.mode, undo.edited);
      history.pop();
      voice.pause();
      release();
      edited = undo.edited;
      el("timing").options[2].disabled = !edited;
      voice.currentTime = undo.at;
      show(next);
      rangeTip("Undid the last range change.");
    } catch (e) {
      rangeTip(e.message, true);
    }
  };
}

function gamePreview() {
  let href;
  const preview = el("preview"),
    screen = el("screen");
  el("game").onclick = guard(() => {
    if (dirty) throw new Error("Apply or restore your timing edits before playing the game.");
    voice.pause();
    // Insert only data URLs from the validated recording and our GLB writer.
    // No filenames, notes, transcript, cue JSON or networks enter the script.
    let base = audio.isPip
      ? bundled.game
      : bundled.game
          .replace(/const captions=.*?;\n/, 'const captions=[[0,"Find the blue moon!"]];\n')
          .replace(/\bPip\b/g, "Scout")
          .replace(/\bPIP\b/g, "SCOUT");
    if (audio.toast)
      base = base.replace(
        /const captions=.*?;\n/,
        () =>
          "const captions=" +
          JSON.stringify([[0, "Pop quiz!"], ...toastCaptions.slice(1, -1), [5.8, "Find the blue moon!"]]) +
          ";\n",
      );
    // Only an ordinal crosses this boundary. Never interpolate names from
    // a GLB into executable code. Keep the default example byte-identical.
    const index = Number(el("motion").value);
    if (index !== baked.model.clips.findIndex((c) => c.name.toLowerCase() === "idle")) {
      base = base.replace(/const idle = pilot.clips.find.*?;\n/, "const idle = pilot.clips[" + index + "];\n");
      if (face.toaster && index >= 0)
        base = base
          .replace("look:center,flat:portraitSize*1.055", "look:[center[0],center[1]+.93,center[2]],flat:5.9")
          .replace("center[1]+.01*portraitSize", "center[1]+.93+.01*portraitSize");
    }
    const model = "data:model/gltf-binary;base64," + bytesToBase64(baked.bytes);
    const page = base.replace("[MoonScoutVoice]", () => audio.url).replace("[MoonScoutModel]", () => model);
    href = URL.createObjectURL(new Blob([page], { type: "text/html" }));
    const frame = document.createElement("iframe");
    frame.title = "Moon Scout game";
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("allow", "autoplay");
    frame.onload = () => frame.focus();
    frame.srcdoc = page;
    screen.replaceChildren(frame);
    preview.showModal();
  });
  el("saveGame").onclick = () => {
    if (!href) return;
    const link = document.createElement("a");
    link.href = href;
    link.download = "moon-scout.html";
    document.body.append(link);
    link.click();
    link.remove();
  };
  el("closeGame").onclick = () => preview.close();
  preview.onclose = () => {
    screen.replaceChildren();
    URL.revokeObjectURL(href);
    href = undefined;
    el("game").focus();
  };
}

function listen() {
  gamePreview();
  editPanel();
  const releasePose = () => {
    release();
    paint();
  };
  el("release").onclick = el("clear").onclick = releasePose;
  el("play").onclick = guard(async () => {
    if (!voice.paused) {
      voice.pause();
      paint();
      return;
    }
    release();
    listenUntil = Infinity;
    if (voice.ended || voice.currentTime >= duration() - 0.005) voice.currentTime = 0;
    await voice.play();
  });
  voice.onplaying = () => {
    cancelAnimationFrame(action);
    paint();
    action = requestAnimationFrame(tick);
  };
  voice.onseeked = () => paint();
  voice.onpause = voice.onended = () => {
    listenUntil = Infinity;
    paint();
  };
  el("rewind").onclick = () => {
    voice.pause();
    voice.currentTime = 0;
    selectCue();
    releasePose();
  };
  el("scrub").oninput = (e) => {
    release();
    voice.currentTime = +e.target.value;
    selectCue();
    paint();
  };
  el("reset").onclick = guard(() => reset());
  el("toast").onclick = guard(() => reset(true));
  el("motion").onchange = paint;
  el("take").onchange = el("blink").onchange = el("mood").onchange = guard(revise);
  el("strength").oninput = (e) => {
    el("gain").textContent = Number(e.target.value).toFixed(2) + "×";
  };
  el("strength").onchange = guard(revise);
  const choose = guard((mode) => {
    if (dirty && !confirm("Replace the unapplied timing edits?")) {
      el("timing").value = baked.mode;
      return;
    }
    const words = el("dialogue").value.trim();
    try {
      if (mode === "guided" && !words) throw new Error("Enter the spoken English words first.");
      const next = compute(face, audio, mode, edited, words);
      history.length = 0;
      release();
      show(next);
      if (mode === "guided") el("guideMessage").textContent = "Aligned. Press Play to check the timing.";
    } catch (error) {
      el("timing").value = baked.mode;
      if (mode === "guided") {
        el("guide").open = true;
        el("dialogue").focus();
        el("guideMessage").textContent = error.message;
      }
      throw error;
    }
  });
  el("timing").onchange = () => choose(el("timing").value);
  el("align").onclick = () => choose("guided");
  el("dialogue").oninput = () => {
    el("guideMessage").textContent = "Press Align words to apply changes.";
  };
  el("cues").oninput = () => {
    dirty = true;
  };
  el("restore").onclick = () => {
    el("cues").value = textCues(baked.line.performance);
    dirty = false;
  };
  el("apply").onclick = guard(() => {
    const text = el("cues").value.trim();
    if (!text) throw new Error("Enter cue JSON, or choose Automatic English in the timeline.");
    const next = compute(face, audio, "edit", text);
    history.length = 0;
    el("timing").options[2].disabled = false;
    edited = text;
    release();
    show(next);
    say("Updated the speech clip. Play to check your changes.");
  });
  el("voice").onchange = guard(async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 12 * 1024 * 1024) throw new Error("Choose a voice file up to 12 MiB.");
    if (dirty && !confirm("Replace the unapplied timing edits with the new recording?")) return;
    voice.pause();
    say("Listening for speech…");
    const encoded = bytesToBase64(new Uint8Array(await file.arrayBuffer()));
    const mime = /^audio\/[\w+.-]+$/.test(file.type) ? file.type : "audio/wav";
    const next = await decode(encoded, "data:" + mime + ";base64," + encoded, file.name);
    const clip = compute(face, next, "auto", "");
    useVoice(next);
    release();
    show(clip);
    say("Using your recording. Check automatic timing on closed lips and pauses.");
  });
  el("mesh").onchange = guard(async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_MODEL) throw new Error("Use a self-contained GLB up to 30 MiB.");
    voice.pause();
    const bytes = new Uint8Array(await file.arrayBuffer()),
      data = faceFile(bytes),
      name = file.name.replace(/\.glb$/i, "");
    let next;
    if (data.g.asset.extras?.nanoodleFace) {
      next = { ...inspect(data, bytes, name, null), bytes, rig: readRig(data), origin: "Imported Face Rig" };
    } else {
      const plan = proposal(data);
      pending = inspect(data, bytes, name, plan);
      describe(pending);
      try {
        next = assemble(pending, plan, plan.anchor ? "Projected mouth" : "Local fit");
      } catch (error) {
        el("placement").closest("details").open = true;
        (el("anchorEditor").hidden ? el("placement") : el("onHead")).focus();
        throw new Error("Adjust the placement for " + name + ". " + error.message);
      }
    }
    useFace(next, compute(next, audio, baked.mode, edited));
    say(next.origin + ". Check the rest pose, mouth closure and eyelids.");
  });
  el("refit").onclick = guard(() => {
    const target = pending ?? face,
      file = faceFile(target.original);
    const plan = checkedPlan(el("placement").value, file);
    const next = assemble(target, plan, "Edited fit");
    useFace(next, compute(next, audio, baked.mode, edited));
    say("Updated the fit. Use the gesture pads to check individual movements.");
    if (!el("anchorEditor").hidden) el("viewer").scrollIntoView({ block: "center" });
  });
  const stem = () => face.name.replace(/[^a-z0-9._-]/gi, "_").slice(0, 52) || "character";
  el("saveClip").onclick = () => save(stem() + "-speech.glb", baked.bytes, "model/gltf-binary");
  el("saveRig").onclick = () => save(stem() + "-rig.glb", face.bytes, "model/gltf-binary");
  el("saveSound").onclick = () => {
    const a = document.createElement("a");
    a.href = audio.url;
    a.download = audio.isPip ? "pip.wav" : audio.toast ? "toast.wav" : audio.name;
    document.body.append(a);
    a.click();
    a.remove();
  };
  el("saveCues").onclick = () => save(stem() + "-cues.json", textCues(baked.line.performance) + "\n", "application/json");
  el("saveAPI").onclick = () => save(stem() + "-controls.json", JSON.stringify(baked.api) + "\n", "application/json");
  const stage = el("stage");
  let drag;
  stage.onpointerdown = (e) => {
    stage.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, yaw, pitch, pan };
  };
  stage.onpointermove = (e) => {
    if (!drag || !stage.hasPointerCapture(e.pointerId)) return;
    yaw = drag.yaw - (e.clientX - drag.x) * 0.008;
    if (e.shiftKey || zoom > 1.6) pan = limit(drag.pan + (e.clientY - drag.y) / stage.clientHeight / zoom, -0.6, 0.6);
    else pitch = limit(drag.pitch + (e.clientY - drag.y) * 0.005, -1.1, 1.1);
    paint();
  };
  stage.onpointercancel =
    stage.onlostpointercapture =
    stage.onpointerup =
      () => {
        drag = undefined;
      };
  const scrubZoom = (step) => {
    zoom = limit(zoom * step, 0.65, 7);
    if (zoom <= 1) pan = 0;
    paint();
  };
  el("in").onclick = () => scrubZoom(1.25);
  el("out").onclick = () => scrubZoom(0.8);
  el("center").onclick = front;
  stage.ondblclick = front;
  stage.onkeydown = (e) => {
    if (e.key === "ArrowLeft") yaw += 0.12;
    else if (e.key === "ArrowRight") yaw -= 0.12;
    else if (e.key === "ArrowUp") pitch = limit(pitch + 0.08, -1.1, 1.1);
    else if (e.key === "ArrowDown") pitch = limit(pitch - 0.08, -1.1, 1.1);
    else if (["+", "="].includes(e.key)) scrubZoom(1.25);
    else if (e.key === "-") scrubZoom(0.8);
    else if (e.key === "Home") front();
    else return;
    e.preventDefault();
    paint();
  };
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && !e.repeat && !e.target.closest("input,button,summary,select,textarea")) {
      e.preventDefault();
      el("play").click();
    }
  });
  new ResizeObserver(waveform).observe(el("timeline"));
}

guard(async () => {
  stageKit();
  controls();
  stars();
  view = kit3d.view(704, 704);
  el("stage").append(view.canvas);
  await reset();
  listen();
  document.body.dataset.ready = "true";
})();

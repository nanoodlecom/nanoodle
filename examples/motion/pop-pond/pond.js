import { facts, spriteKit } from "./facts.js";
import { pond } from "./scene.js";

const byId = id => document.getElementById(id);
const buttons = [...document.querySelectorAll("[data-take]")];
const status = byId("status");
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const kb = bytes => Math.round(bytes / 1000) + " KB";
const pop = audio => audio.cues.find(c => c.label === "pop").time;
const sounds = {};
const links = {};
const scene = byId("catch");

// Use the same names and sprite player as a saved Game page.
window.art = { image: "frog.png" };
window.artInfo = { image: facts.image };
spriteKit({ image: artInfo.image.sprite });
const frog = kitSprite(art.image);
const jump = frog.clips.find(c => c.name === "jump");
const paint = pond(scene.querySelector("canvas"), frog);
let take = "early", run;

function select(name) {
  take = name;
  const { audio, note, wavBytes } = facts.takes[name];
  art.audio = name + ".wav";
  artInfo.audio = audio;
  for (const b of buttons) b.setAttribute("aria-pressed", b.dataset.take === name);
  byId("cue").textContent = pop(audio).toFixed(2) + " s";
  byId("originals").textContent = kb(facts.pngBytes) + " PNG + " + kb(wavBytes) + " WAV";
  byId("notes").textContent = facts.imageNote + "\n\n" + note;
  byId("sound").href = art.audio;
  byId("sound").textContent = (name === "early" ? "Early" : "Late") + " Pop WAV";
  const track = byId("marker").parentElement;
  track.style.setProperty("--cue", pop(audio) / audio.seconds * 100 + "%");
  track.style.setProperty("--jump", jump.seconds / audio.seconds * 100 + "%");
  if (links[name]) {
    byId("open").hidden = false;
    byId("open").href = links[name].editor;
    byId("graph").href = links[name].file;
    byId("graph").download = "pop-pond-" + name + ".noodle-graph.json";
  }
}

function say(text) {
  if (status.textContent !== text) status.textContent = text;
}
function seconds() {
  if (!run) return 0;
  return run.silentStart === undefined ? run.sound.currentTime : (performance.now() - run.silentStart) / 1000;
}
function catchable(p) {
  return reduced.matches ? p >= 0 && p <= 1 : p >= .24 && p <= .64;
}
function frame() {
  const duration = artInfo.audio.seconds;
  const time = run?.sound.ended && run.silentStart === undefined ? duration : Math.min(seconds(), duration);
  const progress = (time - pop(artInfo.audio)) / jump.seconds;
  paint(time, progress, run?.caught, reduced.matches);
  byId("playhead").style.left = time / duration * 100 + "%";
  byId("time").textContent = time.toFixed(2) + " s";
  if (!run) return;
  run.canCatch = catchable(progress);
  if (run.caught) say("You caught the firefly!");
  else if (run.canCatch) say("Catch it now!");
  else if (progress < 0) say(run.silentStart === undefined ? "Wait for the pop…" : "Sound off. Watch the marker…");
  else if (progress < .24) say("Pop!");
  else say("Just missed! Try either sound again.");
  if (time < duration) run.frame = requestAnimationFrame(frame);
  else scene.disabled = true;
}
function start(name) {
  if (run) {
    cancelAnimationFrame(run.frame);
    run.sound.pause();
  }
  select(name);
  scene.disabled = false;
  const sound = sounds[name];
  const player = run = { sound, caught: false };
  sound.currentTime = 0;
  sound.play().catch(() => {
    if (player === run) player.silentStart = performance.now();
  });
  frame();
}
function catchFirefly() {
  if (!run) return;
  // Honor the visible prompt even if the audio advanced before the next paint.
  const progress = (seconds() - pop(artInfo.audio)) / jump.seconds;
  if (run.canCatch || catchable(progress)) run.caught = true;
}
scene.addEventListener("click", catchFirefly);
document.addEventListener("keydown", event => {
  if (event.code !== "Space" || scene.disabled || event.altKey || event.metaKey || event.ctrlKey) return;
  if (![document.body, scene, ...buttons].includes(event.target)) return;
  event.preventDefault();
  if (!event.repeat) catchFirefly();
});

// Keep the selected WAV in both the editable link and the downloaded workflow.
// Only public file URLs go in the graph.
async function workflows() {
  const response = await fetch("pop-pond.noodle-graph.json");
  if (!response.ok) throw Error("Missing example workflow");
  const graph = await response.json();
  const sound = graph.nodes.find(node => node.id === "sound");
  const image = graph.nodes.find(node => node.id === "frog");
  // The editor can open files from this deployment, even before a release.
  // Local HTTP previews must still export public HTTPS links.
  const base = location.protocol === "https:" ? import.meta.url : image.fields.url;
  image.fields.url = new URL("frog.png", base).href;
  for (const name of Object.keys(facts.takes)) {
    sound.fields.url = new URL(name + ".wav", base).href;
    sound.name = name === "early" ? "Early Pop" : "Late Pop";
    const text = JSON.stringify(graph, null, 2);
    const bytes = new TextEncoder().encode(JSON.stringify(graph));
    const id = btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    links[name] = { editor: "/#j=" + id, file: URL.createObjectURL(new Blob([text], { type: "application/json" })) };
  }
  select(take);
}

try {
  await frog.ready;
  byId("preview").textContent = kb(facts.previewBytes) + " JPEG + timing notes";
  byId("duration").textContent = jump.seconds + " seconds";
  for (const button of buttons) {
    const name = button.dataset.take;
    sounds[name] = new Audio(name + ".wav");
    button.querySelector("span").textContent = pop(facts.takes[name].audio).toFixed(2) + " s";
    button.addEventListener("click", () => start(name));
    button.disabled = false;
  }
  select(take);
  frame();
  say("Free to play. Sound on for the pop.");
  workflows().catch(() => { byId("graph").textContent = "Download Early Pop workflow"; });
} catch {
  say("Couldn’t load the frog. Reload to try again.");
}

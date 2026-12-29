// Resolve the drawing and the spoken line together. A live run sends one text
// value to both Speech and Lip Sync 3D. The local replay draws the selected
// sculpture with Build 3D and fits it with the same saved Patchling edit.
import { readFileSync } from "node:fs";
import { captain, costumes, costumeSource, designs } from "./costumes.mjs";
import { replies } from "./recording.mjs";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const example = (name) => JSON.parse(source("../../examples/face/" + name + ".json"));
const code = source("./pip.js").trim();
const card = JSON.parse(source("../../examples/cards.json"))["moon-scout"];
const caption = [
  [0, "Arrr!"],
  [1.4, "I’m Captain Pip!"],
  [3.28, "Can you find the blue moon"],
  [5.7, "before we run out of fuel?"],
  [8.08, "Find the blue moon!"],
];
export const captainSeconds = 8.3;
export function characterGame(style) {
  let game = source("./moon-scout.html");
  if (style === "pirate") {
    game = game.replace(/const captions=.*?;\n/, "const captions=" + JSON.stringify(caption) + ";\n");
  }
  return game;
}
const row = (graph, id) => graph.nodes.find((n) => n.id === id);
export function crewGraph(style = "pirate") {
  const graph = { v: 1, ...example("pip-complete") };
  const wire = (id, a, b, port) => graph.links.push({ id, from: { node: a, port: "text" }, to: { node: b, port } });
  const draw = row(graph, "draw"),
    rig = row(graph, "rig"),
    voice = row(graph, "voice"),
    sync = row(graph, "sync"),
    game = row(graph, "game");
  draw.fields.prompt =
    "Build Pip, a little teal alien space pilot. " +
    designs[style] +
    " Face +Z, chest up. Make separate named parts Head, Mouth (dark and narrow with several rows of vertices), UpperLip, LowerLip, Teeth, Tongue, LeftEye, RightEye, LeftBrow and RightBrow. Start with the eyes open and lips closed. Add Idle with a gentle nod. Keep the lips still.";
  draw.name = "Build 3D · " + costumes[style];
  draw.x = 480;
  draw.y = 30;
  draw.w = 420;
  rig.x = 955;
  rig.y = 30;
  rig.w = 385;
  rig.name = "Fit Pip’s face";
  const words = style === "pirate" ? captain : voice.fields.prompt;
  voice.x = 480;
  voice.y = 840;
  voice.w = 420;
  sync.x = 1400;
  sync.y = 30;
  sync.w = 420;
  sync.name = "Lip Sync 3D";
  game.x = 1880;
  game.y = 30;
  game.w = 405;
  game.fields.prompt =
    "Make Moon Scout, a colorful 3D radio game. Show the supplied character large. After a tap or Enter, play the voice and follow the audio clock for speech. Give the player two guesses to find the blue moon among four colorful planets. Tap a planet or aim with arrows and Space. Look worried on a miss and wink on a win. A win unlocks Star Dash, a bonus round to catch eight golden stars. Include a replay button.";
  const mood = {
    id: "mood",
    type: "choice",
    name: "Mood",
    x: 955,
    y: 860,
    w: 385,
    fields: { options: "neutral\nworried\nhappy\nsurprised\nfocused", selected: "neutral" },
  };
  const radio = { id: "line", type: "text", name: "Radio line", x: 36, y: 845, w: 390, fields: { text: words } };
  delete voice.fields.prompt;
  delete sync.fields.dialogue;
  delete sync.fields.expression;
  const intro =
    style === "pirate"
      ? [card.title, card.task, card.edit]
      : [
          "Give a " + costumes[style].toLowerCase() + " a voice",
          card.task.replace("Captain Pip", "Pip"),
          "Change the outfit in Build 3D, choose a Mood and write one Radio line for Speech and Lip Sync 3D.",
        ];
  const start = {
    id: "start",
    type: "comment",
    name: "Start here",
    x: 36,
    y: 30,
    w: 390,
    fields: {
      color: "yellow",
      text: [
        ...intro,
        "Run makes paid model calls. Try all five steps free with saved replies at nanoodle.com/examples/motion/moon-scout/workflow/",
        card.check,
      ].join("\n\n"),
    },
  };
  graph.nodes = [start, draw, rig, radio, voice, mood, sync, game];
  wire("line-voice", "line", "voice", "prompt");
  wire("line-lips", "line", "sync", "dialogue");
  wire("mood-lips", "mood", "sync", "expression");
  return graph;
}
// The replay supplies the two input card values directly to the five actors.
export function rehearsal(style) {
  const graph = crewGraph(style);
  const line = row(graph, "line").fields.text;
  graph.nodes = graph.nodes.filter((n) => !["comment", "choice", "text"].includes(n.type));
  graph.links = graph.links.filter((l) => !["line", "mood"].includes(l.from.node));
  row(graph, "voice").fields.prompt = line;
  Object.assign(row(graph, "sync").fields, { dialogue: line, expression: "neutral" });
  const contract = example("pip-speech.controls");
  if (style === "pirate") contract.seconds = captainSeconds;
  const fence = (lang, content) => "```" + lang + "\n" + content.trim() + "\n```";
  return {
    graph,
    contract: JSON.stringify(contract),
    drawing: fence("js", costumeSource(code, style)),
    game: fence("html", characterGame(style)),
    sound: style === "pirate" ? "captain" : "pip",
    title: costumes[style],
  };
}
export function cast() {
  const profiles = Object.fromEntries(Object.keys(costumes).map((style) => [style, rehearsal(style)]));
  // Store the common game, placement edit and source of each drawing once.
  const { game } = profiles.scout;
  return {
    profiles: Object.fromEntries(
      Object.entries(profiles).map(([style, { game: page, ...profile }]) => [
        style,
        { ...profile, live: crewGraph(style) },
      ]),
    ),
    game,
    caption,
    fit: replies[2],
    cues: source("../../examples/face/pip-cues.json"),
  };
}

// In the editor, Image and Build instructions both feed Build 3D. One radio
// line drives Speech and Lip Sync 3D. The free replay uses a matching portrait,
// sculpture, recorded Patchling fit and voice for the chosen outfit.
import { readFileSync } from "node:fs";
import { captain, costumes, costumeSource, portraitPrompt } from "./costumes.mjs";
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
  const portrait = row(graph, "portrait"),
    draw = row(graph, "draw"),
    rig = row(graph, "rig"),
    voice = row(graph, "voice"),
    sync = row(graph, "sync"),
    game = row(graph, "game");
  portrait.name = "Portrait · " + costumes[style];
  portrait.fields.prompt = portraitPrompt(style);
  Object.assign(portrait, { x: 465, y: 30, w: 395, sizes: { prompt: 210 } });
  const instructions = {
    id: "instructions",
    type: "text",
    name: "Build instructions",
    x: 932,
    y: 385,
    w: 395,
    sizes: { text: 235 },
    fields: { text: draw.fields.prompt },
  };
  delete draw.fields.prompt;
  Object.assign(draw, { name: "Build 3D · Pip", x: 1398, y: 190, w: 405 });
  Object.assign(rig, { name: "Fit Pip’s face", x: 1854, y: 190, w: 385, sizes: { prompt: 90 } });
  const words = style === "pirate" ? captain : voice.fields.prompt;
  Object.assign(voice, { x: 1854, y: 1530, w: 405 });
  Object.assign(sync, { name: "Lip Sync 3D", x: 2304, y: 985, w: 420 });
  Object.assign(game, { x: 2775, y: 985, w: 405, sizes: { prompt: 184 } });
  game.fields.prompt =
    "Make Moon Scout, a colorful 3D radio game. Show the supplied character large. After a tap or Enter, play the voice and follow the audio clock for speech. Give the player two guesses to find the blue moon among four colorful planets. Tap a planet or aim with arrows and Space. Look worried on a miss and wink on a win. A win unlocks Star Dash, a bonus round to catch eight golden stars. Include a replay button.";
  const mood = {
    id: "mood",
    type: "choice",
    name: "Mood",
    x: 1398,
    y: 950,
    w: 405,
    sizes: { options: 122 },
    fields: { options: "neutral\nworried\nhappy\nsurprised\nfocused", selected: "neutral" },
  };
  const radio = { id: "line", type: "text", name: "Radio line", x: 1398, y: 1388, w: 405, fields: { text: words } };
  delete voice.fields.prompt;
  delete sync.fields.dialogue;
  delete sync.fields.expression;
  const intro =
    style === "pirate"
      ? [card.title, card.task, card.edit]
      : [
          "Give a " + costumes[style].toLowerCase() + " a voice",
          card.task.replace("Captain Pip", "Pip"),
          card.edit.replace("the hat", "the outfit"),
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
        "Run uses paid models. Try the free replay at nanoodle.com/examples/motion/moon-scout/workflow/",
        card.check,
      ].join("\n\n"),
    },
  };
  graph.nodes = [start, portrait, instructions, draw, rig, radio, voice, mood, sync, game];
  wire("instructions-draw", "instructions", "draw", "prompt");
  wire("line-voice", "line", "voice", "prompt");
  wire("line-lips", "line", "sync", "dialogue");
  wire("mood-lips", "mood", "sync", "expression");
  return graph;
}
// Resolve the editable input cards for the six-step offline replay.
export function rehearsal(style) {
  const graph = crewGraph(style);
  const line = row(graph, "line").fields.text;
  row(graph, "draw").fields.prompt = row(graph, "instructions").fields.text;
  graph.nodes = graph.nodes.filter((n) => !["comment", "choice", "text"].includes(n.type));
  graph.links = graph.links.filter((l) => !["instructions", "line", "mood"].includes(l.from.node));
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

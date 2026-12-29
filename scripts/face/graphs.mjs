// Ordinary Nanoodle graphs. They reference no files, keys or private model paths.
import { writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { portraitPrompt } from "./costumes.mjs";

const out = resolve(process.argv[2] || "examples/face");
mkdirSync(out, { recursive: true });
const line = "Hey, pilot! I'm Pip. My map blew away! Can you find the blue moon before we run out of fuel?";
const quiz = "Pop quiz! Can you spot the blue moon? I'll make the toast!";
function graph(name, source, game, dialogue = "", speech = false) {
  const nodes = [],
    links = [];
  const add = (id, type, name, x, y, fields = {}) => nodes.push({ id, type, name, x, y, fields });
  const wire = (a, output, b, port) =>
    links.push({ id: "w" + (links.length + 1), from: { node: a, port: output }, to: { node: b, port } });
  const model = "google/gemini-4-helium";
  const shift = source === "draw" ? 450 : 0;
  if (source !== "fitted") {
    if (source === "draw") {
      add("portrait", "image", "Pip’s portrait", 36, 60, {
        model: "meta/muse-image-2",
        size: "1:1",
        prompt: portraitPrompt("scout"),
      });
      add("draw", "build3d", "Build Pip", 40 + shift, 60, {
        model,
        rounds: 1,
        prompt:
          "Sculpt the pilot in the reference portrait as a real 3D bust facing +Z. Match the silhouette, colors and outfit. Leave out the background. Keep the face clear. Make a rounded Head and separate named parts Mouth, UpperLip, LowerLip, Teeth, Tongue, LeftEye, RightEye, LeftBrow and RightBrow. Use the pilot’s left and right. Give the dark, narrow Mouth several rows of vertices so it can open. Eyes open, lips closed. Add an Idle clip that gently nods the head. Leave the lips still for Face Rig.",
      });
      wire("portrait", "image", "draw", "image");
    } else add("draw", "mupload", "Neutral face", 40, 60);
    add("rig", "facerig", "Fit face", 520 + shift, 60, {
      model,
      prompt: source === "draw" ? "Fit the separate lips, mouth, eyes and brows. Check the resting smile and a full lip closure. Keep the Idle clip and the headset." : "",
    });
    wire("draw", "model", "rig", "mesh");
  } else add("rig", "mupload", "Fitted face", 520 + shift, 60);
  if (speech)
    add("voice", "tts", "Radio call", 520 + shift, 780, {
      model: "gemini-3.1-flash-tts-preview",
      voice: "Algenib",
      prompt: dialogue,
      response_format: "wav",
    });
  else add("voice", "aupload", "Voice", 520 + shift, 780);
  add("sync", "lipsync3d", "Speak", 1000 + shift, 60, { take: 1, blink: true, strength: 1, expression: "neutral" });
  if (dialogue) nodes.at(-1).fields.dialogue = dialogue;
  wire("rig", "model", "sync", "mesh");
  wire("voice", "audio", "sync", "audio");
  if (game) {
    add("game", "game", "Moon finder", 1480 + shift, 60, {
      model,
      rounds: 2,
      prompt:
        "Pip needs help finding a blue moon. Play the wired voice once on Enter and draw Pip large with facial speech driven by the audio clock. Let the player steer a reticle to the blue moon among three distinct planets and select it. Show a happy wink for a correct pick and worry on a miss. Add replay, touch controls and keyboard play.",
    });
    wire("sync", "model", "game", "mesh");
    wire("sync", "audio", "game", "audio");
  }
  writeFileSync(resolve(out, name + ".json"), JSON.stringify({ nodes, links }, null, 2) + "\n");
}
graph("pip-local", "fitted", false);
graph("pip-guided", "fitted", false, line);
graph("toast-guided", "fitted", false, quiz);
graph("pip-complete", "draw", true, line, true);
graph("pip-game", "fitted", true);
graph("pip-upload", "upload", true);
graph("pip-workflow", "draw", true);

// Local adapter for the same Face Rig and Lip Sync 3D makers as the editor.
// Network access for fitting is opt-in and fixed to an on-machine vision server.
// All motion inference is local. An accepted fit can serve any number of lines.
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, extname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const usage = `node scripts/face/local.mjs MODEL.glb NEW_DIRECTORY [placement] [speech]

Choose one placement
  --local                     Ask a local vision model for one Patchling edit
  --patch FILE.diff           Replay an earlier fit of this exact GLB
  --propose                   Apply the SDK's automatic proposal without a model
  --fitted                    Use a previous rig.glb directly

Optional settings
  --model NAME                Local vision model name (default qwen-local)
  --port N                    Local chat port (default 18221 on 127.0.0.1)
  --prompt "Fit notes"        Placement notes for the local model
  --voice FILE.wav            Also animate a voice (WAV, MP3, M4A, FLAC, OGG or WebM)
  --dialogue "Spoken words"   Add English dialogue guidance
  --cues FILE.json            Use edited mouth cues instead
  --take N                    1 for adaptive motion, 2–8 for other takes
  --strength N                Motion scale from 0.25 to 1.5
  --expression NAME           neutral, happy, worried, surprised or focused`;

const here = dirname(fileURLToPath(import.meta.url));
const sdk = resolve(process.env.NANOODLE_JS || resolve(here, "../../../nanoodle-js"));
const src = pathToFileURL(resolve(sdk, "src")).href;

async function run() {
  const flag = { type: "boolean" },
    text = { type: "string" };
  const { values: arg, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      help: { ...flag, short: "h" },
      local: flag,
      patch: text,
      propose: flag,
      fitted: flag,
      port: text,
      model: text,
      prompt: text,
      voice: text,
      dialogue: text,
      cues: text,
      take: text,
      strength: text,
      expression: text,
    },
  });
  if (arg.help || process.argv.length === 2) return console.log(usage);
  const [input, output] = positionals;
  if (
    positionals.length !== 2 ||
    !input ||
    !output ||
    [arg.local, arg.patch, arg.propose, arg.fitted].filter(Boolean).length !== 1
  )
    throw Error("Provide the GLB, a new output directory and one placement option. See --help.");
  if (!arg.local && ["model", "prompt", "port"].some((k) => k in arg))
    throw Error("Only --local takes --model, --port or --prompt.");
  if (!arg.voice && ["dialogue", "cues", "take", "strength", "expression", "fitted"].some((k) => k in arg))
    throw Error("Supply --voice for a speech run.");
  if (arg.cues != null && arg.dialogue != null) throw Error("Choose either --dialogue or --cues.");
  const port = Number(arg.port ?? 18221);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Use a valid local port.");
  const model = (arg.model ?? "qwen-local").trim();
  if (!model || model.length > 200 || arg.prompt?.length > 4000) throw Error("Check the local model name and fit notes.");

  const { make } = await import(src + "/makers.mjs");
  const { openGameHost } = await import(src + "/game-host.mjs");
  const { faceFile, MAX_MODEL } = await import(src + "/face/file.mjs");
  const { proposal } = await import(src + "/face/fit.mjs");
  const { lipSettings } = await import(src + "/face/settings.mjs");
  const patchling = await import(src + "/patchling/index.js");
  const read = (file, max) => {
    const stat = statSync(file);
    if (!stat.isFile() || !stat.size || stat.size > max) throw Error("Check the file and size of " + file);
    return readFileSync(file);
  };
  const base64 = (mime, bytes) => "data:" + mime + ";base64," + bytes.toString("base64");
  const bytes = read(input, MAX_MODEL);
  const file = faceFile(bytes);
  if (!!file.g.asset.extras?.nanoodleFace !== !!arg.fitted)
    throw Error("Use --fitted for a rig.glb, or start with a neutral model to place the face.");
  const voiceExt = arg.voice && extname(arg.voice).toLowerCase();
  const mime = { ".wav": "wav", ".mp3": "mpeg", ".m4a": "mp4", ".flac": "flac", ".ogg": "ogg", ".webm": "webm" }[
    voiceExt
  ];
  if (arg.voice && !mime) throw Error("Choose a supported voice file. Try WAV.");
  const sound = arg.voice && read(arg.voice, 12 * 1024 * 1024);
  const speech = {
    type: "lipsync3d",
    ports: ["mesh", "audio"],
    dialogue: arg.dialogue,
    cues: arg.cues != null ? read(arg.cues, 1000000).toString("utf8") : undefined,
    take: arg.take,
    strength: arg.strength,
    expression: arg.expression,
  };
  lipSettings(speech);
  let diff = arg.patch ? read(arg.patch, 16384).toString("utf8") : undefined;
  if (arg.propose) {
    // This is deliberately visible as a mechanical proposal in the UI and on disk.
    diff =
      '--- a/motion.json\n+++ b/motion.json\n@@ -1 +1 @@\n-{"fit":null}\n+' +
      JSON.stringify({ fit: proposal(file) }) +
      "\n";
  }
  const dir = resolve(output);
  mkdirSync(dirname(dir), { recursive: true });
  try {
    mkdirSync(dir, { mode: 0o700 });
  } catch (error) {
    if (error.code === "EEXIST") throw Error("Choose a new output directory to keep previous files intact.");
    throw error;
  }
  const save = (name, value) => writeFileSync(resolve(dir, name), value, { flag: "wx", mode: 0o600 });
  const inputs = { mesh: base64("model/gltf-binary", bytes) };
  const result = (prefix, out) => {
    for (const [name, ext] of Object.entries({
      model: ".glb",
      sheet: ".jpg",
      image: ".png",
      controls: ".controls.json",
      cues: ".cues.json",
      report: ".txt",
    })) {
      const value = out[name];
      if (value)
        save(prefix + ext, value.startsWith("data:") ? Buffer.from(value.split(",")[1], "base64") : value + "\n");
    }
    console.log(out.report);
  };
  const host = {
    file: async (key) => inputs[key],
    open: (three, size) => openGameHost({ three, size, step: "Local character" }),
    progress: console.log,
    live: () => {},
    patchling: async () => patchling,
    chat: async (messages) => {
      if (arg.fitted || inputs.audio) throw Error("Speech does not need chat.");
      if (!arg.local) return diff;
      const url = "http://127.0.0.1:" + port + "/v1/chat/completions";
      console.log("Sending the fit proposal, part list, notes and four views to " + url);
      const res = await fetch(url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(180000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model, messages, temperature: 0, max_tokens: 900 }),
      }).catch((error) => {
        throw Error("Check the local vision server at " + url + ". " + error.message);
      });
      if (!res.ok) throw Error("The local vision server returned HTTP " + res.status + ".");
      diff = (await res.json()).choices?.[0]?.message?.content;
      if (!diff || typeof diff !== "string") throw Error("The local vision model did not return a placement edit.");
      return diff;
    },
  };

  if (!arg.fitted) {
    if (arg.propose) console.log("Using the automatic proposal. No vision model will be called.");
    const out = await make(
      {
        type: "facerig",
        ports: ["mesh"],
        model,
        sees: !!arg.local,
        prompt:
          arg.prompt || "Fit the visible face. Keep the existing animation and use the measured parts when possible.",
      },
      host,
    );
    result("rig", out);
    save("fit.diff", diff);
    inputs.mesh = out.model;
    console.log("Check rig.jpg before reusing rig.glb.");
  }
  if (sound) {
    inputs.audio = base64("audio/" + mime, sound);
    const out = await make(speech, host);
    if (out.audio !== inputs.audio) throw Error("The voice changed during baking.");
    result("speech", out);
    save("voice" + voiceExt, sound);
    console.log("Use speech.controls.json for Game chat. Give speech.glb and voice" + voiceExt + " to the runtime.");
  }
}

run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

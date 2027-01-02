# Give a 3D character a voice

[Play Moon Scout](https://nanoodle.com/examples/motion/moon-scout/) · [Run all six steps](https://nanoodle.com/examples/motion/moon-scout/workflow/) · [Edit the workflow · paid runs](https://nanoodle.com/#example=moon-scout) · [Try your own GLB and voice](https://nanoodle.com/examples/motion/moon-scout/studio/)

In the free replay, pick a space pirate, moon bunny or star scout. Inspect the saved portrait and build instructions. Build 3D runs the matching sculpture code, then Face Rig fits the new mesh. Find the blue moon to unlock Star Dash. Tap the gold stars or use the arrow keys and Space. You can save the result as a playable HTML file.

In the [editable version](../teaching/moon-scout.json), change the **Portrait** prompt to give Pip a new look. Muse Image 2 paints it. **Build 3D** sends that image and the separate **Build instructions** text to Gemini 4 Helium. Face Rig and Game also use Helium. One **Radio line** feeds Speech and Lip Sync 3D. Running the graph uses paid models. For a local voice change, use [the studio](https://nanoodle.com/examples/motion/moon-scout/studio/) or the [voice-only shortcut](pip-radio.json) with the original scout.

Two examples exercise the same face controls. **Pip** is a small space pilot built with Build 3D. **Toast Flip** uses the [original animated toaster](../motion/toast-flip/kickflip.glb) with a very different face. The original body animations stay in the models.

For [new lines during play](#speak-during-play), connect **Voice Network** to **Game**. Add **Lip Sync 3D** in **Game dialogue** mode for a face. For a spoken recording, keep **Recording**.

```text
Live speech
Voice Network ───────────────────network──▶ Game.Network
Fitted GLB ──model──▶ Lip Sync 3D ──model──▶ Game.mesh   (optional)

Recording
Build 3D or uploaded GLB ──model──▶ Face Rig ──model──▶ Lip Sync 3D ──model──▶ Game.mesh
                                                      ▲            └─audio──▶ Game.audio
Speech or uploaded recording ──────────────────audio───┘
```

**Face Rig** asks Patchling to edit a placement plan. Inspect the pose sheet for a wide mouth, a small round mouth, a closed M/B/P and each blink. **Lip Sync 3D** works locally. Game dialogue prepares the poses for words chosen during play. Recording uses the clip for timing and ParticleGAN for gestures. It returns a GLB with a one-shot morph animation plus the original audio file.

## Pip in Orbit

[Watch the 29-second film](https://nanoodle.com/examples/face/pip-in-orbit/) · [Play the 15-second cut in Updates](https://nanoodle.com/#updates=pip-in-orbit)

Connect the rig’s **model** output to **Face rig** and the recording’s **audio** output to **Voice** on **Lip Sync 3D**. Play **Speech** and watch Pip close both lips on the P in “peanut butter.” The film uses that same GLB animation in Blender with the recording aligned to the first frame. The rocket, planets and music are part of the film.

**Try Lip Sync 3D** opens the [radio example](pip-radio.json) with Pip’s rig and a different recording. Change **Mood** and press **Run**. The animation runs locally.

## Try the examples

**Run the complete example on one device.** From a matching website checkout, use `node scripts/face/make-steps.mjs face-runs` with Node 24.24. This command only reads local files. Open `face-runs/six-steps.html` in a recent WebGL 2 browser and choose **Run all six steps**. It uses the production browser engine with the supplied portrait, sculpture, voice, face placement and game code. No network model runs. The browser builds new GLBs, applies the saved Patchling edit, animates speech, builds a game and runs its play tests.

Pick **Face Rig** to inspect a gesture and save the reusable rig, **Lip Sync 3D** to play or scrub the line, or **Game** to play and save the result. Change the timing, expression, blink, take or strength and run again. Expand **Inspect the complete Game chat request** for the exact request body used in that run. Selecting **Original graph** saves the online workflow. Running it in a matching hosted editor can send inputs to models and incur fees.

For a local recording test, save [Pip’s fitted GLB](pip-rig.glb) and [voice](pip.wav), open [the three-step graph](pip-local.json) in the matching editor or player and give it both files. Compare the result with [the pose sheet](pip-rig.jpg). This path needs no account.

Use a checkout of the website and the matching JavaScript SDK next to one another. Run the following in the website checkout with Node 24.22.3 or newer on the supported release lines, and sandboxed Chrome or Chromium. Set `NANOODLE_JS` or `NANOODLE_CHROME` if installed elsewhere. Choose an empty working folder. The examples use the supplied code, recorded placement diffs and original voice lines. The initial dependency install uses the npm registry. The replay needs no API key or network model.

```sh
export NANOODLE_JS="$(cd ../nanoodle-js && pwd)"
(cd "$NANOODLE_JS" && npm ci)
mkdir -p face-runs
cp examples/face/pip.wav examples/face/toast.wav face-runs/
node scripts/face/example.mjs face-runs
node scripts/face/toaster.mjs face-runs
node scripts/face/replay.mjs face-runs
node scripts/face/change.mjs face-runs
node scripts/face/make-dialogue.mjs face-runs
```

Open `face-runs/moon-scout.html` in a browser. Press Enter or tap to start. Steer with the arrow keys and press Space to scan, or tap the blue moon. A wrong scan shows worry. Try `moon-scout-surprise.html` to see how one Game code change swaps that reaction. The model and recording remain byte-identical. The guided version from the six-step workflow is `moon-scout-guided.html`.

For the offline studio, install esbuild as a development tool or point `ESBUILD` at its executable. Run `node scripts/face/make-studio.mjs face-runs` and open `face-runs/voice-studio.html`. Everything needed for playback and inference is in that file.

- Choose **Load Pip** to start with a reviewed performance. Switch **Reviewed timing** to **Automatic English** or **With dialogue** to compare against the unedited versions.
- Choose **Load Toast Flip** for an unedited, dialogue-guided line. Use **Kickflip** to combine the body and speech animations, or **Still body** to check just the face.
- Choose **Open GLB** and **Open voice** to use your own assets. For a recording with background noise, enter the exact spoken words and check the closures in the waveform. See the [recording comparison](../../scripts/face/README.md#how-should-the-voice-be-recorded). For a solid head, open **Inspect or adjust the face rig**. Pick the head mesh and the direction it faces. Tap to place a mouth, adjust its width and choose **Apply placement**. Check both the front and side of the result.
- Pose a gesture, mix individual controls, or seek in the waveform and choose **Edit at playhead** to change the actual speech or expression track. Temporary poses affect the preview. Timing edits go into the animated GLB and exported game.
- **Play Moon Scout** uses the current performance. **Game HTML** saves a standalone game. This embeds the voice and character, so share that file only with people allowed to have both.

## Fit another face locally

Use [local.mjs](../../scripts/face/local.mjs) with the matching JavaScript checkout and a sandboxed Chrome. These commands use a **new output directory** for every step. They leave the originals alone.

```sh
# One vision call for the face. Inspect first/rig.jpg before using the rig.
node scripts/face/local.mjs character.glb first --local \
  --prompt "Fit the pilot in the front. Keep the existing blink shapes."

# Any number of lines with no further chat requests.
node scripts/face/local.mjs first/rig.glb greeting --fitted \
  --voice greeting.wav --dialogue "Good morning, pilot."
node scripts/face/local.mjs first/rig.glb question --fitted --voice question.wav

# Apply the same Patchling edit again to the original GLB.
node scripts/face/local.mjs character.glb copy --patch first/fit.diff
```

`--local` requires a vision model with an OpenAI-compatible chat endpoint on `127.0.0.1`. The default name is `qwen-local` and port is `18221`. Change them with `--model` and `--port`. The caller sends a proposal, part list, notes and four views to that server. Use a server you trust. It receives no GLB, voice or dialogue. The example used Qwen3-VL 8B Instruct. You can combine fitting and speech by adding `--voice` to the first command.

**Without a vision server**, use `--propose` in place of `--local` and omit the prompt. This applies the SDK's suggested placement through Patchling without a model call. It works best for clearly named parts or existing shapes. Check the pose sheet. For a plain head or a misplaced mouth, adjust the neutral GLB in Voice Studio and save the corrected rig for `--fitted`.

Use `--cues edits.json` for reviewed timing or `--take 2` for a different performance. See `--help` for all options. The speech output includes `speech.glb`, the original recording, front and pose previews, `speech.cues.json`, `speech.controls.json` and a text summary. Only `speech.controls.json` describes the face to Game's code model. The local runtime uses the GLB and audio.

## Choose a workflow

Open a JSON file in an editor with Face Rig and Lip Sync 3D support. The graphs contain only settings and wires. Recorded assets are supplied as separate files.

| Workflow | Supply | Runs |
| --- | --- | --- |
| [pip-local.json](pip-local.json) | `pip-rig.glb`, `pip.wav` | Local audio-only timing. Optionally supply [reviewed cues](pip-cues.json). |
| [pip-guided.json](pip-guided.json) | `pip-rig.glb`, `pip.wav` | Local timing with Pip’s English line. |
| [toast-guided.json](toast-guided.json) | `toast-rig.glb`, `toast.wav` | Local timing with the toaster’s line. |
| [pip-dialogue-local.json](pip-dialogue-local.json) | [Fitted GLB](pip-rig.glb) | Local speaking preview. Try a line under the face. |
| [pip-dialogue.json](pip-dialogue.json) | [Fitted GLB](pip-rig.glb) | Prepare a speaking character locally, then ask Game to write an interactive game. |
| [pip-game.json](pip-game.json) | Fitted GLB, voice | Local speech, then a Game model call. |
| [pip-upload.json](pip-upload.json) | Neutral GLB, voice | Face Rig, Lip Sync 3D and Game. |
| [pip-workflow.json](pip-workflow.json) | Voice | Image, Build 3D, Face Rig, Lip Sync 3D and Game. |
| [pip-complete.json](pip-complete.json) | No files | Generate a portrait, sculpt and rig a character, synthesize speech, sync and make a game. |

Graphs with a Game node can make billable provider requests when run normally. The local replay of `pip-complete.json` uses the SDK’s loopback test server and never calls a hosted model. A fresh generation can differ from the included example.

For a hosted estimate, ask `price_noodle` to check the downloaded graph with
your inputs. The paid graphs use Gemini 4 Helium for chat. Image uses Muse Image 2. Speech
generation in the complete graph uses Gemini TTS. A quote can include
room for corrections. Review it before running. The free lesson and
the browser replay make no provider calls.

## Use it from the command line

The matching JavaScript, Python and Rust runners accept the same graph and flags. Use the local executable for the checkout. A local speech run uses Chrome to decode and preview the files.

```sh
node "$NANOODLE_JS/bin/nanoodle.mjs" run examples/face/pip-guided.json \
  --input rig.model=@face-runs/pip-rig.glb \
  --input voice.audio=@examples/face/pip.wav --out face-runs/guided

node "$NANOODLE_JS/bin/nanoodle.mjs" run examples/face/pip-local.json \
  --input rig.model=@face-runs/pip-rig.glb \
  --input voice.audio=@examples/face/pip.wav \
  --set sync.cues=@examples/face/pip-cues.json --out face-runs/reviewed
```

Use `python -m nanoodle` or `nanoodle-rs` in place of `node "$NANOODLE_JS/bin/nanoodle.mjs"` for the other runners. Install the Python package with its browser extra, for example `python -m pip install '../nanoodle-py[render3d]'` from this website checkout, or `python -m pip install "nanoodle[render3d]==0.28.1"` for the released package. Use the matching versions of the SDKs with these new node types.

## Animate it in a game

### Speak during play

**Studio 5.** [Compare all three deliveries](https://nanoodle.com/examples/face/starport-radio/compare/) or [watch Pip](https://nanoodle.com/examples/face/starport-radio/compare/delivery.mp4). In Starport Radio, choose a speaker, text and take. Tap **Natural**, **Upbeat** and **Gentle** to hear the line change. Each tap sends the new label into the [delivery ParticleGAN](../../scripts/voice/DELIVERY.md). Set a delivery for a line with `pip.say("I can see you!", { delivery: "upbeat", take: 2 })`. Use JavaScript 0.41.0+, Python 0.28.0+ or Rust 0.23.0+. A saved HTML game keeps its own voices. A graph opened in another version of the editor uses that editor’s voice.

**Studio 4.** The game runs [eleven conditional ParticleGANs](../../scripts/voice/README.md#what-is-generated) locally. The previous weights shipped in JavaScript 0.40.0, Python 0.27.0 and Rust 0.22.0. You can [compare its speech measurements with Studio 3](../../scripts/voice/METRICS.md#studio-4).

**Four characters on one Network.** Cast works in JavaScript 0.38.0+, Python 0.25.0+ and Rust 0.20.0+. [Play Starport Radio](https://nanoodle.com/examples/face/starport-radio/) to give a character a line, swap two voices or guess who spoke. Save the game to play it offline. The [editable graph](starport-radio.json) connects Voice Network to Game. Open **Cast** to see Pip, Sol, Lux and Moss. Choose a member next to **Try voice** to audition a line without saving it. Each name keeps its assigned voice even when you change the order of the dialogue.

**Mouth shapes.** In [Starport Radio](starport-radio/game.txt), Game reads `pip.viseme` while the line plays. This is the current mouth shape, such as closed lips for “P”. The 2D portraits draw it directly. The [comparison](../../scripts/face/make-comparison.mjs) uses the same voice code from both SDK releases and draws the timed shapes itself. For [a 3D face](pip-dialogue.json), connect Lip Sync 3D and Voice Network separately to Game as shown under **Talking character** below.

**Four takes of a line.** In Starport Radio, tap Pip, choose **Take 2** and tap Pip again. The timing and pitch can change while the voice stays the same. The number keys 1–4 select characters. The Take menu selects a reading for your own line, including **Hear all four**. The scene and quiz always use Take 1.

In JavaScript 0.39.0+, Python 0.26.0+ and Rust 0.21.0+, choose a take when speaking. It defaults to 1. Prepare a line ahead of a likely event with the same options.

```js
const pip = kitNetwork.voice("Pip")
const line = "Can you hear me up here?"
pip.prepare(line, { take: 2 })
// After the player taps the radio
pip.say(line, { take: 2 })
```

Run `node scripts/face/make-cast.mjs face-runs` from the website root with a matching JavaScript SDK and Chromium. Open `face-runs/starport-radio.html`. This replays the [authored game](starport-radio/game.txt) locally and runs its playtests. It needs no provider key. **Play scene** gives Pip three turns. Type a line and press 1 to 4 for individual speakers, or choose **Hear all four**. In **Voice quiz**, identify six of eight voices to win. Running the graph through a live Game builder can produce a different game and incur a model charge.

[Play Echo Steps](https://nanoodle.com/examples/face/echo-steps/) to try a narrator with two nodes. Switch between Warm and Bright or disconnect Voice Network to keep just the captions. **Save game** downloads a playable HTML file. **Save workflow** keeps the nodes, settings and wires. Both downloads are free.

[Play Glimmer Reef](https://nanoodle.com/examples/game-networks/) to hear the guide count down the pearls while the other three Networks handle collisions, bursts and steering.

**Narrator.** Connect **Voice Network** to a violet **Network** input on Game or open the [Echo Steps graph](voice-game.json). The new wire goes from `voicenet.network` to `game.voice`. Choose a voice, delivery and pace. Type a line and choose **Try voice**. This local audition never changes the graph. You can also run the [voice alone](voice-local.json). A game with this wire can call `kitNetwork.voice().say("Your turn!")` after a tap or key press. Reuse a speaker to keep captions and handle interruptions.

**Talking character.** Open the [Star Catcher graph](pip-dialogue.json) with [Pip’s rig](pip-rig.glb). Select **Game dialogue** on **Lip Sync 3D** and connect its model to **Game → mesh**. Wire **Voice Network** to **Game → Network**. Run the face step, type under the face and press **Speak**. Disconnect Voice Network to preview just the lips. The audio input stays free for other sounds.

**Describe a trigger.** Try “After each catch, say how many stars are left. On a miss, tell me which way to move. Caption every line.” Generating a game can cost money. For a free replay with authored code, open `face-runs/star-catcher.html` from the command above. Type a line, press **Say it**, then tap to play.

```js
const pilot = kit3d.model(art.model);
const actor = kitNetwork.voice(pilot);

// Call on an event, starting with a tap or key press.
function caught(remaining) {
  actor.say(remaining === 1 ? "One star left!" : remaining + " stars left!");
}
// Pass this actor in view.draw's things array every frame.
const thing = { model: pilot, speech: actor };
```

The face interface has `dialogue: true`. Use `actor.text` for captions, `actor.active` for activity and `actor.stop()` for an interruption. A new line replaces the current one. `actor.say(text, { muted: true })` animates silently. Use short English lines of at most 320 characters. The English voice runs on the device in Web Audio with embedded ParticleGAN weights. Caption and mouth timing still work when audio is blocked.

Try “Press A to jump”, “Use WASD to move” or “You have 20 XP”. Pip spells out the controls and reads the number aloud. Use the original text for captions so players see the key labels. For unusual names, open **Pronunciations** in Voice Network. Enter `Nyx = nicks` or `XP = experience points`, one per line, and try a line with that name. The game keeps the original spelling in captions. There is room for eight readings. Each can use one to four words with English letters.

### Play a recording

Leave **Speech source** at **Recording** for an exact performance. Drag the **audio** output of Lip Sync 3D onto empty space and select Game to connect both files. Dragging **model** connects the character alone. Existing workflows keep their recording wires. Connect directly to an existing Game to replace a single input.

Use `model.face` to discover what this character can do. Pass only the control interface to Game’s code model. The [example contract for Pip](pip-speech.controls.json) conforms to the [version 1 schema](game-interface.schema.json). The fitted rig advertises its controls and gestures. Recording mode adds `clip` and `seconds`. Read values by name, since their order can differ across characters. Nanoodle attaches the GLB and audio to the game locally.

```js
const pilot = kit3d.model(art.model);
const voice = new Audio(art.audio);
const idle = pilot.clips.find(c => c.name === "Idle");

// Call from a button or key handler. Use the game's normal error UI on failure.
async function replayLine() {
  voice.currentTime = 0;
  await voice.play();
}

// Supply this actor in the view's things array on each frame.
function actor(bodySeconds, rescued) {
  return {
    model: pilot,
    clip: idle?.name,
    time: bodySeconds,
    speech: voice.currentTime,
    face: rescued && pilot.face.gestures.includes("happy") ? { happy: 0.8 } : undefined
  };
}
```

The body can continue independently while the voice is paused or scrubbed. Omit a manual value to release that control. Use the two actors’ own audio clocks if they share a GLB. For other engines, play the GLB’s weight animation once at the recording’s position and load the audio separately.

## Edit the example performances in Blender

Use [the optional Blender builder](../../scripts/face/README.md#optional-checks-in-threejs-and-blender) or the two prepared scenes if you have the sample kit. Press Space in the 3D view. The audio travels with the file.

- Choose **01  Gesture mixer** in the Outliner. Open **Object Properties → Custom Properties**. Set `voice` to 0 to inspect a pose by itself. Set `aa` to 1 for a wide vowel, then `mbp` to 1 to see the seal take priority. Return both to 0 and `voice` to 1 for the original performance.
- Choose **02  Voice curves** and open the Graph Editor to adjust one facial control across time. Individual meshes use the same named curve. The body animation has its own NLA strip.
- Timeline markers show closed-lip sounds and expression changes. Open the Text Editor for all mouth cues in seconds. Frame 1 starts at 0 seconds and the scene runs at 60 fps.

The Blender copies are for animation and rendering. Changes in Blender stay in that scene. For a game performance, make the edits in Voice Studio or change the timing on Lip Sync 3D.

## Prepare a face

Start with a neutral mouth and open eyes. Use a self-contained triangle GLB up to 30 MiB with embedded textures. Disable Draco and meshopt compression. The recording must be browser-decodable, 0.05 to 60 seconds long and at most 12 MiB.

- Prefer existing named `jawOpen` or complete vowel shape keys on a skinned character. Keep unrelated shape keys and animation clips.
- For original Build 3D art, use separate parts named `Head`, `Mouth`, `UpperLip`, `LowerLip`, `Teeth`, `Tongue`, `LeftEye`, `RightEye`, `LeftBrow` and `RightBrow` where present. A single `Eyes` mesh can blink on each side. Left and right refer to the character.
- A projected graphic mouth works on a blank solid head. It can follow a skinned head if all triangles under the mouth move rigidly with one Head joint. It cannot erase painted lips, reconstruct an oral cavity or independently rig a bending face.
- Use clear English. If the transcript is available, type the words as spoken and spell out numbers. Correct unfamiliar names, noisy sections or other languages with explicit mouth cues. Reviewed cues take priority over dialogue. Rhubarb `mouthCues` are accepted.

The two WAVs are original AI-generated speech prepared for these examples. Pip’s line is 7.95 seconds. The toaster’s line is 6 seconds. [Training, research, measurements and limitations](../../scripts/face/README.md) explain how the controls were made and how to reproduce the checks.

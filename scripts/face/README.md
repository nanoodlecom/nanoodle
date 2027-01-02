# From a 3D face to voice controls in Game

[Run the two examples](../../examples/face/README.md) · [Model credits](../../vendor/face/NOTICE.md) · [Build 3D source](pip.js) · [Game source](moon-scout.html)

**Fit the face once.** For a recording, reuse the fitted GLB, run Lip Sync 3D in **Recording** mode, then connect its model and audio outputs to Game. Supply the spoken English words when available. Correct names, closures and acting choices in the editable cues. Take 1 uses the voice and neighboring sounds. Takes 2–8 give repeatable alternatives.

## Game dialogue

A game needs one **Voice Network → Game.voice** wire for live speech. This works in a 2D game or a 3D scene. For a talking face, add a second wire from the **model** output of Lip Sync 3D in **Game dialogue** mode to **Game.mesh**. Without the voice wire you can still preview the mouth movement. See the [actor and narrator examples](../../examples/face/README.md#speak-during-play).

In **Examples**, search for **Voice Network** and open **Give a game a narrator**. Change the speaker on the Narrator card, type your own line and press **Try voice**. Trying the voice is free. Building a game can use credits.

[Star Catcher](star-catcher.html) uses the [four-node graph](../../examples/face/pip-dialogue.json). [Echo Steps](https://nanoodle.com/examples/face/echo-steps/) uses the [two-node narrator graph](../../examples/face/voice-game.json). With the matching JavaScript SDK and sandboxed Chrome, run the following commands in order.

```sh
node scripts/face/make-dialogue.mjs face-runs
node scripts/face/make-narrator.mjs face-runs
node scripts/smoke-echo-steps.mjs
node scripts/face/make-preview.mjs face-runs
```

The builders supply authored game code in place of paid generation. The games speak on player input, with live captions, and need no connection after export. Use the preview to change one graph setting at a time or disconnect the voice wire.

The [spelling ParticleGAN](../voice/DELIVERY.md#pronunciation) keeps consonants such as M, B and P distinct for sound. It trains with the same CMUdict splits as the recorded-line speller. The quantized model alone matched the complete reference phone sequence for 7,689 of 12,633 [held-out words](../../vendor/face/phones.json). This measures exact dictionary matches. The player also looks up common words and uses nearby words to distinguish phrases such as “two lives left” and “Pip lives here”. Uncommon names can sound wrong. See the [voice training and evaluation notes](../voice/README.md) for the separate ParticleGAN generators and speech filter.

### Share a Starport Radio comparison

[Open the comparison](https://nanoodle.com/examples/face/starport-radio/compare/) and choose **Play all three**. **Copy link** always shares the clean page. **Save offline** downloads a single HTML file containing Studio 4 and Studio 5. The link and file omit the text you type. The optional [short film](https://nanoodle.com/examples/face/starport-radio/compare/delivery.mp4) needs a connection. Use **Save WAV** to send a specific reading.

Starport Radio draws 2D mouths with the speaker’s `viseme`. The [Star Catcher graph](../../examples/face/pip-dialogue.json) adds **Lip Sync 3D** in **Game dialogue** mode. Its model enters Game through the mesh input. **Voice Network** enters through the Network input. The game calls `kitNetwork.voice(hero)` once and draws the hero with that speaker as `speech`. Both paths use the live timing of each line. Neither needs a recording.

To reproduce the comparison, use Node 24 with the Studio 5 SDK (JavaScript 0.41.0) in `../nanoodle-js` and the earlier release in a second checkout. The builder pins both sets of weights and shares identical parameters. Run these from the website root. The card, recording and browser checks also require Playwright and Chromium. The recording needs FFmpeg with x264 and AAC.

```sh
git -C ../nanoodle-js fetch origin tag v0.40.0
git -C ../nanoodle-js worktree add --detach ../nanoodle-studio4 v0.40.0
export NANOODLE_STUDIO4_JS="$PWD/../nanoodle-studio4"
node scripts/face/make-comparison.mjs --check
node scripts/face/compare-card.mjs
node scripts/face/make-cast.mjs face-runs
node scripts/face/record-delivery.mjs face-runs
node scripts/face/browser.mjs face-runs --starport --compare
```

Omit `--check` to regenerate `examples/face/starport-radio/compare/index.html`. The recorder captures the saved game at 25 fps and verifies all three readings against the SDK. It writes the video, poster and timing data into `face-runs/three-deliveries`. Check the six subtitle tracks against `cuts.json` before replacing the film.

## What the experiment demonstrates

Pip is an original Build 3D character. The example uses authored sculpture and game code, two original synthesized voices and saved Patchling edits. A local Qwen3-VL 8B Instruct model produced the placements and a Game revision. Each replay applies the saved edits with Patchling. The five-node replay also exercises the real graph runner with loopback chat and speech responses. A new live model request may give a different result.

| Stage | Observed result | What stays local to the runtime |
| --- | --- | --- |
| Build 3D | Pip has 56,060 triangles, separate mouth parts and an Idle clip. | Sculpture source and GLB |
| Face Rig | One Patchling edit binds 13 controls and 18 gestures. The pose sheet checks opening, rounding, closure, tongue and eyes. | Vertex data, morph targets and trained parameters |
| Lip Sync 3D | The 7.95 s line produced 55 speech cues from sound alone, 54 with dialogue and 56 in the reviewed edit. | Recording, cues, model weights and baked animation |
| Game | Moon Scout plays speech against the audio clock and responds to wrong and right scans. The revision swaps worry for surprise on a miss. | The same GLB and voice, byte for byte before and after the edit |

**Second character.** The [original Toast Flip character](../../examples/motion/toast-flip/kickflip.glb) has a curved smile on a shared mesh. The placement isolates just that connected component and the eyes. In the supplied asset, 204 of 10,476 inspected vertices move and the 23 channels of Kickflip survive. Toast has 10 controls and 16 gestures. Its six-second line uses dialogue guidance and 35 speech cues with no manual retiming. This tests transfer to a character with different geometry and body motion.

**What the Game model sees.** Along with the game instructions and any code under revision, the model gets a small, allowlisted face description. The original pilot uses 348 bytes of compact UTF-8 JSON. The captain uses 347 because the duration is 8.3 instead of 7.95. The separate text file adds a newline. The description contains no mesh, latent particles, learned parameters, recording, transcript, motion curves, source sculpture, preview or user-supplied mesh names.

```json
{"version":1,"front":"+Z","controls":["jawOpen","mouthStretch","mouthPucker","mouthPress","lipBite","tongueUp","upperLipRaise","smile","frown","blinkLeft","blinkRight","browUp","browDown"],"gestures":["aa","ee","ih","oh","ou","mbp","fv","ss","sh","l","dd","rr","happy","worried","surprised","focused","blink","wink"],"clip":"Speech","seconds":7.95}
```

The [version 1 schema](../../examples/face/game-interface.schema.json) excludes unknown fields. [Pip’s example](../../examples/face/pip-speech.controls.json) can be used as a standalone test. Omit both `clip` and `seconds` on a fitted face without speech.

Face Rig itself needs a different input. Its chat model sees a bounded part inventory, the proposed fit, the user's request and, for vision models, a contact sheet with four views. A hosted fit can therefore reveal the face's appearance and part names. Game's repair loop uses named check results, with screenshots and arbitrary runtime output suppressed for face models. The **finished playable HTML** embeds assets locally and can be opened offline. Treat the HTML as a copy of the original art and audio when sharing it. These byte counts refer only to the face description in Game chat.

## Why this rig works

1. **Make pose names portable.** The [glTF 2.0 specification](https://github.com/KhronosGroup/glTF/blob/main/specification/2.0/Specification.adoc#_morph_targets) and [Khronos morph target tutorial](https://github.com/KhronosGroup/glTF-Tutorials/blob/main/gltfTutorial/gltfTutorial_018_MorphTargets.md) describe weighted displacements. Apply them before skinning. Store speech as a standard one-shot glTF animation with scalar weight outputs, in frame order. The small `asset.extras.nanoodleFace` extension records control bindings and pose values for interactive use. A viewer that ignores it can still play the baked clip.
2. **Prefer the artist's existing shapes.** Bind recognized names in `mesh.extras.targetNames`. Use a complete set of five vowel targets where available. The [VRM 1.0 expression design](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/expressions.md) motivates the vowels and explicit handling of mouth and blink conflicts. A shape that already opens the mouth should not get a second full jaw opening. Support here is for named morphs, without a full VRM expression or material interpreter.
3. **Keep opening, rounding, contact and expression separate.** [JALI, Edwards et al., SIGGRAPH 2016](https://dgp.toronto.edu/~elf/JALISIG16.pdf) describes independent jaw and lip control and the influence of neighboring sounds. [Apple's mouthClose](https://developer.apple.com/documentation/arkit/arfaceanchor/blendshapelocation/mouthclose) illustrates why closing the lips can be different from moving the jaw. The example separates jaw, spread, rounding, seal, bite, tongue, upper lip, expressions and eyelids. M/B/P reaches a firm seal at onset. Complete eyelid contact also wins over small generator variations.
4. **Use a small visible alphabet.** [Microsoft's viseme guide](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/how-to-speech-synthesis-viseme) illustrates many-to-one sound groupings and language differences. Our English mapping is in [corpus.py](corpus.py). It has rest plus AA, EE, IH, OH, OU, MBP, FV, SS, SH, L, DD and RR. Each label describes a visual gesture shared by one or more speech sounds. [Rhubarb's mouth shapes](https://github.com/DanielSWolf/rhubarb-lip-sync#mouth-shapes) can also enter as `mouthCues`. A–H map to MBP, SS, EE, AA, OH, OU, FV and L. X is rest.
5. **Let the voice own time.** Voice playback starts from a user action. Use `speech: voice.currentTime` on each actor. Its idle clip can use another clock. Pausing, seeking, replaying and sharing one GLB between actors then work without integrating frame time. Sample the speech animation at 50 Hz, add cue centers and M/B/P onsets, and fade to rest at both ends. Manual control values override only their channels.

### Fitting a supplied model

Use an uncompressed, self-contained triangle GLB up to 30 MiB. For a clean neutral rig, name the head, eyes, lids, lips, teeth and tongue consistently, and keep detached parts separate. Left and right are the character's own sides. An existing skinned face can use its named morphs. A solid head can use a projected graphic mouth. The projection can follow a rigidly weighted Head joint. A painted mouth, a continuously bending face and missing inner anatomy require artist input. A fit cannot infer hidden teeth or turn painted lips into separate geometry.

[John Hable's CC0 static blendshape example](https://filmicworlds.com/blog/solving-face-scans-for-arkit/) provides an independent numeric check. The fixture has 6,191 vertices and 52 targets. The mapper bound 20 targets to 12 controls and preserved the mesh definitions. Across eight takes, the signed gap between the two selected lip landmarks was 1.947–2.424 for AA, 0.766–0.799 for IH and 0.0226–0.0256 for MBP, compared with 0.0833 at rest, all in fixture units. The check also tests rounding, spreading and a unilateral wink. This is one static interoperability fixture. It supplies no training targets and is excluded from the demo.

## What was trained

**18 separate [ParticleGAN](https://github.com/HyperGAN/ParticleGAN) generators.** One network and one learned prior for each of five vowels, seven consonant groups and six expressions. The expressions are happy, worried, surprised, focused, blink and wink. Training reads Pip's fitted control contract and checks all 13 controls. The networks learn normalized pose coordinates plus attack and release. They can then serve other rigs with corresponding bindings. A new character needs a fit and a visual check. It does not require retraining the networks.

[gestures.py](gestures.py) defines the artistic targets. The gesture distributions use designed pose ranges, with segment duration, relative energy and neighboring speech sounds from CMU ARCTIC. Expression examples are authored procedurally. The ParticleGAN targets contain no face identity, voice synthesis, mesh data or emotion labels inferred from audio. Measured movement enters through a separate jaw timing model described below.

Each network uses the `unified_v22` recipe, 20,000 learned particles, 12 latent coordinates, two hidden layers of width 48, batch 256 and 3,000 training steps. Per-axis normalization keeps small movements from disappearing. [export.py](export.py) folds the inverse normalization into the last layer, quantizes per output channel and selects eight takes from training data. For speech, [prosody.py](prosody.py) also selects a 3 × 3 × 3 grid of particles by duration, relative loudness and the next sound's lip shape. The first take interpolates their generated control values. Timing corrections and rig constraints follow generation.

| Gesture family | Training examples | Held-out examples | Mean absolute quantile error, constant training mean | Individual generators |
| --- | ---: | ---: | ---: | ---: |
| Vowels | 54,958 | 7,589 | .03830 | .00760 |
| Consonants | 84,490 | 11,570 | .03569 | .00801 |
| Expressions | 49,152 | 6,144 | .03877 | .00716 |

Each error averages 20 evenly spaced marginal quantile comparisons per coordinate, on a 0–1 scale. All 144 selected takes were nearest to the matching training center within their family. On just the pose coordinates, conditioning take 1 reduced held-out mean absolute error from .02265 to .01622 for vowels and from .02404 to .01597 for consonants. This measures reproduction of the authored distributions. It cannot establish visual realism. See the [full gesture statistics](../../vendor/face/gestures.json).

**Voice timing.** The selected 152,173-parameter temporal classifier uses 24 log-mel bands from 25 ms windows of 16 kHz mono speech, every 10 ms. It learns 13 classes. Training includes 26,624 utterances from 251 readers in [LibriSpeech train-clean-100](https://www.openslr.org/12/) and 4,498 from five [CMU ARCTIC](https://www.isca-archive.org/ssw_2004/kominek04b_ssw.html) speakers, totaling 35,175,102 frames. We sample 30% of each batch from ARCTIC to retain the second source of labels. The model reached its best development score at epoch 34 of 36. An ensemble raised development speech agreement by under 0.1 percentage point at materially higher cost. The shipped model uses one network.

**Optional dialogue.** A local spelling model trained with connectionist temporal classification on 99,778 [CMUdict](https://github.com/cmusphinx/cmudict) words predicts ordered visual categories. Its quantized network reproduced the full reference category sequence for 69.23% of 12,633 held-out words. A 782-entry lookup selected from frequent training-prompt words supplements it at inference. Dynamic programming aligns that sequence to the audio scores with duration priors and optional word pauses. User cues take precedence over dialogue. See [spelling metrics](../../vendor/face/words.json).

**Timing of the jaw.** A separate 6,409-parameter temporal network learns relative 3D distance between upper and lower lip sensors from synchronized [USC-TIMIT EMA](https://sail.usc.edu/span/usc-timit/) data. Its inputs are the resolved mouth categories, including user changes, and relative RMS level. Training used 600 sentences, prompts 1–300 from M1 and F5. Development used 159 usable sentences from prompts 301–380. Sensor distances were scaled by each sentence's 5th and 95th percentiles, with missing samples masked. Take 1 blends 65% of the continuous jaw target with the generated pose, reduced to 15% for F/V. The jaw stays shut for M/B/P. Silent clips, fixed takes, native full-vowel shapes, eyelids and direct user controls remain independent. See [motion model details](../../vendor/face/opening.json).

## How accurate is the timing?

### Predicted sound categories

We first used only ARCTIC. On 2,545 eligible LibriSpeech development recordings from 40 new readers, agreement on speech frames was 65.9% from the recording alone and 79.3% with dialogue. Using data from both sources raised those scores to 80.3% and 85.2%. We chose the smaller single model over a two-model average that scored 80.4% and 85.3%. See the [selected model's development results](../../vendor/face/timing-dev-clean.json).

The held-out [LibriSpeech test-clean results](../../vendor/face/timing-test-clean.json) cover 2,434 recordings from 40 readers and 1,765,300 frames. The labels come from [Loren Lugosch's automatic word and phone alignments](https://doi.org/10.5281/zenodo.2619474) made with the [Montreal Forced Aligner](https://www.isca-archive.org/interspeech_2017/mcauliffe17_interspeech.html). We use the official speaker splits. We dropped utterances with missing or unusable alignments, unknown phone labels, absent text or incompatible audio. There were 1,915 exclusions in train-clean-100, 158 in dev-clean and 186 in test-clean.

| Held-out measure | Audio alone | Audio with the spoken words |
| --- | ---: | ---: |
| Agreement on speech frames | 80.77% | 85.55% |
| Agreement including silence | 83.25% | 87.31% |
| Mean F1 across 13 classes | .816 | .865 |
| M/B/P frame F1 | .814 | .886 |
| M/B/P onset F1, ±60 ms | .871 | .986 |
| Matched onsets out of 10,920 references | 9,650 | 10,767 |
| Total predicted onsets | 11,244 | 10,916 |

Speech frames exclude reference silence. Each onset starts a contiguous M/B/P interval. A reference and prediction can each match once. The 60 ms window is an evaluation choice. These are automatic phone labels mapped to visual categories, measured before final pose blending. The onset numbers describe cue timing. They do not establish physical lip contact or human judgments of synchrony.

The [ARCTIC test](../../vendor/face/timing-test.json) also shows speaker dependence. On new prompts from five training speakers, speech agreement reached 84.3% from audio and 84.7% guided. For JMK, a speaker absent from training and development, those scores were 75.5% and 79.2%. For KSP they were 66.2% and 77.5%. KSP development prompts contributed to model selection. We split normalized prompts consistently across speakers and kept test prompts out of fitting.

### How should the voice be recorded?

Use one clear speaker, retain the original recording and type the exact English words, including names and repetitions. Spell out numbers. If there is background noise, check M/B/P closures and the start and end of each phrase before exporting. Raising playback volume only changes what the listener hears. It cannot restore information lost to clipping or noise.

For a recording-quality check, we chose a fixed six utterances per reader from LibriSpeech **dev-clean** before scoring them. The same 240 recordings from 40 readers appear in every condition. We ran the shipped JavaScript classifier on 173,179 frames, of which 144,683 carried speech labels. The 1,083 M/B/P onsets use the same ±60 ms match as above. [Aggregate counts and intervals](../../vendor/face/recording-dev-clean.json) contain no speech or transcripts.

| Condition | Speech agreement, audio | Speech agreement, with words | M/B/P onset F1, audio | M/B/P onset F1, with words |
| --- | ---: | ---: | ---: | ---: |
| Original | 80.56% | 85.21% | .868 | .986 |
| 24 dB quieter, floating point | 79.09% | 84.02% | .842 | .977 |
| 24 dB quieter, rounded to 16-bit PCM | 79.05% | 84.02% | .840 | .976 |
| Same 16-bit copy, known gain restored | 80.48% | 85.15% | .864 | .984 |
| Original plus steady noise at 20 dB SNR | 65.77% | 79.60% | .666 | .971 |

For the last row, we added seeded, independent, uniform noise at one tenth of each clip’s RMS amplitude. Words improved agreement by **13.83 percentage points** in that condition. A paired bootstrap resampling readers 10,000 times gave a 95% percentile interval of 12.33 to 15.41 points. For clean audio the difference was 4.65 points, with an interval of 3.93 to 5.41. This is a sensitivity check on development data with artificial noise. It does not predict performance with overlapping speakers, music, reverberation or inaccurate dialogue.

In a separate browser check, Chrome opened the same Pip line as stereo 48 kHz WAV, MP3, M4A/AAC, Ogg/Opus and FLAC. The audio-only mouth category at 10 ms sample centers matched the original decoder run on 98.7% to 100% of the line across these five conversions. Each game contained the exact compressed or PCM input bytes. This measures consistency across encodings. Browser codec support varies. A mono PCM WAV is a useful fallback.

### Lip motion read back from the actual game rig

In a second test we used 32 **uncut** USC-TIMIT recordings from M3 and F1, both absent from training and development. Each speaker read prompts 381–460 in 16 blocks of five. The test uses the synchronized recording in the EMA data. It does not rely on estimated sentence cuts or phone labels. We fed each recording through speech timing, gesture generation and GLB export, then sampled Game's baked weights at 100 Hz. These weights deform the center vertices of Pip's two lip strips.

The table gives the mean across recordings of the zero-offset Pearson correlation between Pip's vertical lip separation and the 3D upper-to-lower lip sensor distance. No timing adjustment was fitted to the test recordings. A loudness baseline uses a centered seven-frame mean of 25 ms RMS. The two ablations use identical mouth cues and all the same ParticleGAN poses, with the learned jaw adjustment disabled.

| Driver | Speech-active frames | All valid frames |
| --- | ---: | ---: |
| Smoothed voice level | .340 | .499 |
| Audio, unadjusted gestures | .470 | .609 |
| Audio, with measured jaw timing | **.628** | **.707** |
| Dialogue, unadjusted gestures | .471 | .606 |
| Dialogue, with measured jaw timing | **.658** | **.720** |

Active frames include 80 ms on either side of levels at least 10% of that recording's 95th percentile RMS. There were 44,155 active frames and 74,444 valid frames overall. We dropped 473 samples with missing sensor values. The [development](../../vendor/face/opening-dev.json) and [test](../../vendor/face/opening-test.json) files include individual speaker results.

This check measures variation in opening, with just **two held-out speakers and one character**. Sensors are offset from actual lip surfaces. Correlation is insensitive to scale and cannot evaluate protrusion, emotion, tongue placement, visual appeal or whether contact looks natural. Use the pose sheet, inspect a front and side view and listen to the line at normal speed. For a production character, check new speakers, accents, hardware and the hardest close-ups with human reviewers.

## Can other players read the animation?

Check the animation with an independent player even when a GLB validator accepts it. In the original Toast hierarchy the mouth belonged to the toaster and the eyes belonged to its child. [Three.js r180's glTF loader](https://github.com/mrdoob/three.js/blob/r180/examples/jsm/loaders/GLTFLoader.js#L4555-L4579) traverses a node's descendants when creating its weight tracks. That assigned eight mouth weights to the two eyelids as well as their own two weights. It could turn a full blink into nearly open eyes.

Lip Sync 3D now gives a controlled surface with morphing descendants a separate child of its own. A moved surface keeps its mesh, skin and rest weights. Its weight tracks move with it, while body motion stays on the original transform. All 23 Kickflip channels were unchanged. All seven demonstration GLBs passed the Khronos validator with zero errors and zero warnings.

[The interchange check](check-three.mjs) loads the three Pip performances and the guided Toast line using `GLTFLoader`. It compares an `AnimationMixer` playing the standard Speech clip against Nanoodle Game at 60 Hz, at the end, and at four out-of-order seeks. Across 136,442 weight comparisons the maximum difference was below 10⁻¹⁵. This tests weights and timing. Materials and lighting can still look different.

The [Blender test](blender_scene.py) used version 4.5.3 to independently import 57 shape channels for Pip and 10 for Toast. We compared those channels with the scalar weight samples in the GLBs. We then put one editable curve per control on a central object and added gesture sliders. The original speech action stays in each scene for reference. The two files use ordinary Blender keyframes, shape keys, simple driver expressions, NLA body strips and a packed WAV. Neither needs a Python add-on to play.

| Reopened scene | Frames at 60 fps | Max absolute weight difference from GLB | Gesture checks | Original and mixed voice correlation at zero offset |
| --- | ---: | ---: | ---: | ---: |
| Pip, reviewed | 477 | 0.00000411 | 18 of 18 | .999995 |
| Toast Flip, guided | 360 | 0.00000283 | 16 of 16 | .999531 |

The test reopens the file with scripts disabled and compares every channel on every frame. It holds each gesture alone and verifies that M/B/P wins over a competing open vowel. It mixes down the embedded audio, compares it on the original 16 kHz sample grid and checks the duration within one frame. Toast's body holds still for the first part of the line and does one kickflip near the end. These results apply to these two specific assets and software versions.

## The live example

[Play Moon Scout](https://nanoodle.com/examples/motion/moon-scout/), [run the replay](https://nanoodle.com/examples/motion/moon-scout/workflow/) or [edit the line](https://nanoodle.com/examples/motion/moon-scout/studio/).
The [editor example](../../examples/teaching/moon-scout.json) connects a Muse Image 2 portrait and a separate Build instructions text node to Build 3D. Build 3D, Face Rig and Game use Gemini 4 Helium. The Radio line feeds both Speech and Lip Sync 3D. Running it uses paid models. The [voice-only shortcut](../../examples/face/pip-radio.json) still uses the original scout rig and recording for free.
The free replay runs the editor engine with a saved reference portrait and authored drawing code for a space pirate, moon bunny or star scout. The three illustrative portraits were generated from the example characters using OpenAI image generation. They are independent of the paid model selections. Patchling fits the newly built GLB. The game page uses the matching dialogue-guided Captain Pip performance for instant play. The studio starts with the original scout’s reviewed cues.

Run `node scripts/face/check-crew.mjs face-runs` to verify all three editable graphs against local model responses. Each run checks the Game chat request, packaged audio and model, performs the in-game play tests and writes its results into a separate outfit folder. `pirate/speech.glb` and `pirate/speech.controls.json` supply the instant-play assets in `examples/face/`. The supplied pirate line is an original synthetic performance. The free replay uses that same WAV.

Use `node scripts/face/browser.mjs face-runs --narrator --voice-network --dialogue --star-catcher --dialogue-player` to try the actor and narrator wiring, play the game in its sandbox, and test speech in both the signed-out player and its offline export.

After updating the studio or replay, run `node scripts/face/sync-site.mjs` with the matching SDK and esbuild. This rebuilds the hosted HTML, controls, game template and replay files. Use `--check` to verify the sources and checked-in files without esbuild. If you change the sculpture or speech inputs, rerun the example and replay commands below before replacing the matching GLBs in `examples/face`. Keep the original WAV when comparing the results.

## Reproduce the results

Use the website and matching JavaScript SDK side by side. Install SDK dependencies once with `npm ci` in the JavaScript checkout. The [example guide](../../examples/face/README.md) covers the two demo voices and local replay. To fit a different neutral GLB and reuse it for new recordings, follow [Fit another face locally](../../examples/face/README.md#fit-another-face-locally). Run the commands below from the website repository. They write to `face-runs/`. The source archives, generated speech features, per-recording predictions and training checkpoints are local research files. Keep them out of site assets and games.

### Environment and CPU playback

We used Node 24.24, Google Chrome 151, esbuild 0.28.2, Playwright 1.62.1 for the browser checks and FFmpeg 7.0.2 for the films. Use a sandboxed browser. Python training used 3.12.16, NumPy 2.6.0, SciPy 1.18.1, SoundFile 0.14.0, Torch 2.13.0 with CUDA 13.0 and ParticleGAN 0.20.1. Install a Torch build appropriate to the machine. The runtime needs no Python training packages. The optional static shape check uses ufbx 0.0.13.

For the optional browser and film checks, install Playwright and esbuild in the website checkout or point `NANOODLE_PLAYWRIGHT` at Playwright’s `index.mjs` and `ESBUILD` at the executable. Set `NANOODLE_CHROME` to a working Chrome or Chromium executable and put FFmpeg on `PATH`. `browser.mjs` needs a complete checkout of the website. The film scripts also use the website’s bundled fonts. The optional interchange checks below have their own development dependencies.

```sh
export NANOODLE_JS="$(cd ../nanoodle-js && pwd)"
mkdir -p face-runs
cp examples/face/*.wav face-runs/
node scripts/face/example.mjs face-runs
node scripts/face/toaster.mjs face-runs
node scripts/face/replay.mjs face-runs
node scripts/face/change.mjs face-runs
node scripts/face/check-game.mjs face-runs
node scripts/face/make-dialogue.mjs face-runs
node scripts/face/make-steps.mjs face-runs
node scripts/face/check-steps.mjs face-runs --variants
node scripts/face/make-studio.mjs face-runs
node scripts/face/check-studio.mjs face-runs
node scripts/face/browser.mjs face-runs
node scripts/face/film.mjs face-runs
node scripts/face/film-toast.mjs face-runs
```

`example.mjs` makes three versions of the same performance. `pip-auto.glb` uses audio. `pip-guided.glb` uses audio and words. `pip-speech.glb` uses [reviewed cues and expressions](../../examples/face/pip-cues.json). The playable game and close-up use the reviewed one. `replay.mjs` asserts equality with the raw, fitted and guided GLBs and verifies that the Game request contains only the contract for the face. `change.mjs` checks the saved revision. `browser.mjs` repeats the six-step replay in the real editor, compares the GLBs and game to the SDK outputs, then plays the game with audio. It also checks a face uploaded to the editor, the signed-out player and an exported offline app. For a fresh local edit, use `node scripts/face/toaster.mjs face-runs --local` or `node scripts/face/change.mjs face-runs --local` with an OpenAI-compatible chat server at `127.0.0.1:18221`. The placement requires a vision model. No key is stored.

**Offline browser replay.** `make-steps.mjs` builds `six-steps.html` from the same browser engine as the editor. The file includes the saved replies and reference portrait. It rebuilds the GLBs and playable game each time. The runner exposes the actual Game request body and compares its sole face description with the reference. `check-steps.mjs` blocks HTTP requests, exercises cancellation and compares the downloaded files with command-line outputs. `--variants` additionally compares all three timing modes and a performance with another expression, take and strength. These tests cover the recorded example. Live generation can give different results.

### Optional checks in Three.js and Blender

Run from the website checkout after making the examples. The first command installs Three.js only for the interchange check. The Blender builder uses a separate Python 3.11 environment and the standalone `bpy` module. Give it an empty output folder. It builds these two characters only.

```sh
npm install --ignore-scripts --no-save --package-lock=false --prefix scripts/face three@0.180.0
node scripts/face/check-three.mjs face-runs
python3.11 -m venv face-runs/artist-env
face-runs/artist-env/bin/python -m pip install "bpy==4.5.3" "numpy==1.26.4"
face-runs/artist-env/bin/python -I scripts/face/blender_scene.py face-runs face-runs/artist
```

Use `--check-only` to verify existing unedited scenes and `--render` for a still of each. The artist files are independent editing copies. Save GLBs from Voice Studio or the Lip Sync 3D node for Nanoodle's interactive control metadata.

### Fit the models

The download commands use curl, require several GB of disk and verify versions with checksums. [SHA256SUMS](SHA256SUMS) lists the ARCTIC and LibriSpeech files. [motion_data.py](motion_data.py) downloads only the EMA part and directory of the USC-TIMIT ZIP, verifying both byte ranges. A temporary sparse file preserves the original archive offsets. [words.py](words.py) pins CMUdict and verifies its digest. See the [data notices](../../vendor/face/NOTICE.md).

```sh
python -m venv face-runs/venv
. face-runs/venv/bin/activate
python -m pip install -r scripts/face/requirements.txt
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=2
p=scripts/face
r=face-runs
python "$p/corpus.py" --fetch
python "$p/librispeech.py" --fetch
python "$p/motion_data.py" --fetch
python "$p/words.py" --test
python "$p/phones.py" --test
python "$p/train_timing.py" --width 96 --epochs 36 --seed 61 --cmu .3
python "$p/speech.py" --export --device cpu --test
python "$p/opening.py"
for family in vowel consonant expression
do
  python "$p/train.py" "$family" --rig "$r/pip-rig.glb" --individual \
    --steps 3000 --width 48 --latent 12 --resume
done
python "$p/export.py" --individual --split test
python "$p/weights.py" pack --out "$r/face-models.npz"
```

The default directories above are shared across scripts. Use a fresh folder for a new experiment. For one generator, use `--only mbp` on the consonant command. A resumed run verifies the data, configuration and rig control list. The gesture trainer and generator start at seed 0, the discriminator at 1 and the data sampler at 1024. The speech network uses 61, spelling uses 121 and jaw timing uses 101. Fresh GPU training can differ slightly by hardware and library build. To use the portable inference archive, inspect an individual full-precision generator or restore inference files in an empty directory.

```sh
python scripts/face/weights.py pose face-runs/face-models.npz mbp --take 1
python scripts/face/weights.py pose face-runs/face-models.npz happy --particle 30
python scripts/face/weights.py unpack face-runs/face-models.npz --out restored
```

The NumPy archive uses `allow_pickle=False`. It carries 20,000 particles per gesture, each generator's matrices, normalization and selected indices, plus the three temporal networks. The raw pose output precedes retargeting and contact constraints. Restoring this archive supports inference and re-export with the same feature cache. Resuming optimization requires the original local training checkpoints.

### Verify exports and held-out tests

Run `node scripts/check-face.mjs` from the website checkout to check the hashes, sizes and examples after synchronizing the SDK. The four recording and fitting modules have a combined 512 KiB budget. They stay in the editor and studio. The pronunciation and voice modules have a separate 128 KiB budget and ship in games with dynamic speech. The code prompt receives neither set of modules. To evaluate a new export, use a clean **experimental checkout** and copy its inference files into that checkout before running parity checks. Copying them changes the models it will distribute.

```sh
p=scripts/face
r=face-runs
for name in acoustic gestures words opening phones
do
  cp "$r/$name.mjs" "vendor/face/$name.mjs"
  cp "$r/$name.json" "vendor/face/$name.json"
done

(cd vendor/face && sha256sum acoustic.mjs gestures.mjs opening.mjs phones.mjs voice.mjs words.mjs > SHA256SUMS)
(
  cd "$NANOODLE_JS"
  node scripts/page-assets.mjs ../nanoodle
  node scripts/makers-page.mjs
)
node "$p/parity.mjs" "$r"
for split in dev-clean dev test-clean test
do
  python "$p/score_timing.py" --split "$split"
  node "$p/measure.mjs" "$r" "$split"
done
python "$p/recording_quality.py" --root "$r"
node "$p/measure-opening.mjs" "$r" dev
node "$p/measure-opening.mjs" "$r" test
python -m pip install ufbx==0.0.13
python "$p/capture.py" --fetch
node "$p/check-capture.mjs" "$r/native.glb"
```

Run `node conformance/gen-nodes.mjs` and `node conformance/sync.mjs --to ../nanoodle-py --to ../nanoodle-rs` from the JavaScript SDK after changing packaged files. Refresh the website with `node scripts/gen-js-engine.mjs` from its root. Verify the matching CLI packages with the example workflows. In the reference run, maximum absolute differences between Python export and JavaScript inference were below 0.000001 on gestures and jaw motion and 0.000003 on speech logits. Restoring the supplied tensor archive and re-exporting all four browser modules reproduced them byte for byte.

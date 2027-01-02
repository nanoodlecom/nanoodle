# Comparing the four voices

[Play the game](https://nanoodle.com/examples/face/starport-radio/) · [Voice interface](README.md) · [Training notes](TRAINING.md) · [Studio 4 measurements](studio4.json) · [Earlier measurements](measurements.json)

## Studio 5

[Inspect the HNDL architecture, search and held-out results](DELIVERY.md) · [Measurements](studio5.json)

The delivery label changes the input to the phrase ParticleGAN. In 384 styled speech samples, every character matched its reference voice. Whisper counted 11 edits, down from 12. Wav2Vec2 counted 74, up from 66. Mean predicted quality fell by 0.021 points. The new pronunciation network got 175 more held-out words exactly right. In the game test it produced the same readings as the previous spelling network, so the changes in these clips come from the new delivery path.

## Studio 4

Studio 4 keeps all four characters and uses [conditional ParticleGAN for all eleven generators](SEQUENCES.md). The spelling generator got 344 more held-out words exactly right. On complete lines, the outcome depended on the material. The automatic quality estimates were close. These tests cannot tell us which voice people prefer.

| Measure | Studio 3 | Studio 4 |
| --- | ---: | ---: |
| Exact pronunciations / 12,633 words | 7,170 | 7,514 |
| Game dialogue, Wav2Vec2 word edits / 1,332 | 37 | 35 |
| Game dialogue, Whisper word edits / 1,332 | 7 | 7 |
| Game dialogue, predicted quality (UTMOS) | 4.049 | 4.052 |
| ARCTIC, Wav2Vec2 word edits / 3,840 | 202 | 216 |
| ARCTIC, Wav2Vec2 letter edits / 16,576 | 309 | 306 |
| ARCTIC, predicted quality (UTMOS) | 4.047 | 4.046 |
| ARCTIC, average acoustic distance | 0.295 | 0.288 |
| ARCTIC, correct character / 428 | 428 | 428 |
| Two weight modules, bytes | 1,269,681 | 1,262,905 |

[The spelling check](sequence-report.json) uses the JavaScript player with both dictionary shortcuts disabled. We selected step 27,500 on 12,489 development spellings. The [game lines](watch.json) and 107 ARCTIC test sentences were each read once per character, using natural delivery and take 1. Whisper base.en and Wav2Vec2 evaluated each clip independently. These are transcription edits, which can include errors made by the recognizer. For ARCTIC the distances to recorded intonation, rhythm and pulse regularity decreased. The distances for resonance and articulation increased. The largest change in word errors was for Lux, from 55 to 63. Names and short commands still deserve a listening check.

We screened eight combinations on 144 development readings each. We took four forward, replaced their shared spelling generator with the development winner, and applied the [same ranking and eligibility rules](#choosing-the-checkpoint) on 308 other development readings per candidate. The best all-ParticleGAN version scored 50.601, compared with 51.383 for Studio 3. It used calibration for all five temporal speech stages and retained the existing performance controls. The requirement for eleven conditional ParticleGANs determined which versions were eligible. We froze the choice before evaluating test lines. The [paired results](studio4.json) include the component metrics, hashes, speaker order (bright, warm, clear, deep) and browser timings.

On a Ryzen AI Max+ PRO 495, the offline Game benchmark measured the time until Web Audio started a source, before device latency. Each version ran seven rounds per browser. For new lines after warm-up, the median across 84 calls went from 46.2 ms to 46.9 ms in Chromium 160 and from 68.5 ms to 83 ms in Firefox 162. A line prepared in advance took less than 1 ms to start in both browsers. These timings describe this machine under its test load. Use `prepare` for a likely response.

## Earlier results for Studio 3

We selected **Studio 3** for short English dialogue. Compared with the previously published cast, the new version made fewer transcription errors in every voice and came closer to recordings in all five measured groups of sound features. The largest change was in resonance. There are costs in first-line latency and sentence duration accuracy. For a likely response, call `prepare` with the same text and options during setup.

## What changed on separate test material

After selecting the model, we checked 107 shared CMU ARCTIC test prompts in each of the four voices. The recordings give a useful reference for how often even real speech is misread by the same tools. Each synthetic model used its corresponding player, a natural delivery and Take 1.

| Measure | Previous release | Studio 2 experiment | Studio 3 | Recorded speech |
| --- | ---: | ---: | ---: | ---: |
| Word edits / 3,840 | 272 | 258 | **202** | 109 |
| Letter edits / 16,576 | 429 | 370 | **309** | 170 |
| Predicted quality, UTMOS | 3.44 | 3.76 | **4.05** | 4.38 |
| Acoustic distance, lower is closer | 0.683 | 0.578 | **0.295** | 0 |
| Character matches / 428 | 428 | 428 | 428 | — |
| Mean absolute sentence duration error | **205 ms** | 225 ms | 258 ms | 0 |

Word error fell from 7.08% to 5.26%. A paired 95% interval for the change was −3.04 to −0.60 percentage points. Of the 107 prompts, 42 had fewer errors, 14 had more and 51 tied, pooling the four readings. [Paired analysis](evidence.py) leaves out one prompt at a time across all four speakers and both models. This interval describes variation across prompts for this cast. It cannot tell us how people will rate the result.

| Voice | Previous word edits | Studio 3 word edits | Previous UTMOS | Studio 3 UTMOS |
| --- | ---: | ---: | ---: | ---: |
| Pip · Bright | 58 | 44 | 3.64 | 4.14 |
| Sol · Warm | 69 | 48 | 3.43 | 3.99 |
| Lux · Clear | 71 | 55 | 3.36 | 4.14 |
| Moss · Deep | 74 | 55 | 3.32 | 3.92 |

A second check used [48 game lines](watch.json) per speaker with 1,332 words in all. Wav2Vec2 counted 65, 53 and 37 edits respectively. Whisper base.en counted 18, 17 and 7. Both saw each clip separately, without its transcript. The paired 95% interval for the Whisper change (−2.08 to +0.43 percentage points) includes no change. Their different error counts show how much the recognizer matters. Whisper used CUDA float16, temperature zero and beam size four. The [32 short commands](game-lines.json) are separate from those totals.

An additional quality model, [UTMOSv2](https://huggingface.co/OpenVoiceOS-Model-Exports/utmos-onnx), stayed out of the search. The five-fold means on identical game audio were 2.21, 2.41 and 2.58. We used fixed windows at 20%, 50% and 80% without mixing examples. These scores have their own scale. Studio 3 beat the original on all 48 prompts averaged over the cast. Sol's mean was slightly below Studio 2's on this check. [Validation](check_opinions.py) requires the same prompts, signals, weights and windows in every fold.

### What still sounds mechanical

The voice can lose consonants in clipped commands and proper names. For example, a recognizer heard “hip” for “Pip” in a line from Moss. Listen before choosing a critical cue. A visible caption and a custom pronunciation help. Leave room for pauses when pacing a scene.

- [Timing and pitch](beats.py) on 4,888 neighboring vowel pairs showed better pitch changes within a vowel, with average error down from 1.78 to 1.49 semitones. The time between vowels was slightly worse, from 33.3 to 34.1 ms error.
- [Aligned sentences](match_speech.py) showed lower spectral shape error, from 5.07 to 4.07 dB. Sentence lengths were further from the particular recording even though the overall rhythm distribution was closer.
- [Sound features](naturalness.py) cover intonation, rhythm, pulse regularity, resonance and articulation. We compare distributions for 21 properties and pair duration by sentence. Scales come from development speech. The five groups count equally. The summary gap stayed smaller in all 107 leave-one-prompt-out checks.
- WeSpeaker compares a line with profiles made from other lines. It tests separation within this cast. In a second test with the original synthetic voices as references, all 192 game readings matched the intended character for each of Natural, Upbeat and Gentle. This does not establish identity with any particular person.

These scores are automatic. They cannot rule out audible artifacts, a wrong emphasis or a listener preferring another take.

## Choosing the checkpoint

We compared five checkpoints from one 144-channel acoustic training run. Each received the same 1,200 final adaptation steps. All spoke the same 36 development lines in four voices. The five ParticleGANs stayed fixed.

| Steps before adaptation | Predicted quality | Word edits / 1,076 |
| ---: | ---: | ---: |
| 16,000 | 3.898 | 68 |
| 28,000 | 3.920 | 71 |
| 36,000 | **3.963** | 71 |
| 40,000 | 3.943 | **66** |
| 52,000 | 3.954 | 67 |

Longer training did not reliably improve either score. We moved on to teacher-guided refinement, better control of vocal cycles and joint scoring of the exported speech. These figures describe that intermediate experiment. The final model includes several further changes.

Each [search](hillclimb.py) uses a second set of prompts to decide whether to accept a change. Both sets influence selection. We kept the final weights and the rule below fixed before comparing nine finalists on 59 development prompts and 18 game lines per speaker. The two controls were ineligible.

The constraints were at least 99% character matches, a fifth-percentile similarity margin above 0.04 and synthesis time below 0.23 times audio duration. Among passing models we used this engineering score. Error rates are fractions. The coefficients reflect our choices for this game.

```text
  20 × UTMOS
− 14 × acoustic distance − 45 × letter error rate − 13 × word error rate
− 80 × missed character fraction − 3.8 × expression gap
− 45 × transcript loss per letter − 4.5 × modulation gap in dB
− 10 × cycle gap − 12 × word emphasis gap − 9 × vowel dynamics gap
− 26 × pulse energy gap
```

The top scores were 51.383, 51.309 and 51.283. The third model made two fewer word errors than the winner on this set. We kept the first because it won on the full rule. The difference is too small to infer a listening preference. See [the release measurements](measurements.json) for all nine candidates. A fresh export of the winning settings preserved every model field. The separate test prompts above were reserved for the final comparison.

For [alternate takes](retakes.py), we evaluated 16 ways to balance variation, pace and ending shape on two development models. [Selection](pick_takes.py) rejected policies that lost character matches in aggregate for the extra readings or changed pace too much. The selected policy uses variety 0.65, pace 1 and ending 1. A different take can change pitch, stress and rhythm. Replaying a specific take stays deterministic.

## How quickly a game can answer

On a Framework running Linux (AMD Ryzen AI Max+ PRO 495), the [browser benchmark](benchmark.mjs) timed a click through to the first Web Audio scheduling call. This includes synthesis for an unfamiliar line. Loading the page and the audio device's own delay are outside that interval. Each row has five first lines on fresh pages, 60 new short lines after warm-up and 20 prepared lines. Times are medians in milliseconds except for the 95th percentile column. Firefox's timer rounds some short intervals to zero.

| Browser | Voice | First | New | New p95 | Prepared |
| --- | --- | ---: | ---: | ---: | ---: |
| Chromium 160 | Previous | 75.8 | 18.1 | 34.7 | 0.2 |
| Chromium 160 | Studio 3 | 132.1 | 44.2 | 98.5 | 0.2 |
| Chromium 160 | Studio 3 under load | 216.8 | 94.9 | 209.6 | 0.25 |
| Firefox 162 | Previous | 79 | 19 | 38 | <1 |
| Firefox 162 | Studio 3 | 165 | 66.5 | 146 | <1 |
| Firefox 162 | Studio 3 under load | 288 | 144.5 | 319 | <1 |

The busy runs shared the CPU with other experiments. The remaining runs used the same machine after those jobs finished. This illustrates how much the machine matters. It is not a mobile latency estimate. See [measurements.json](measurements.json) for longer lines, simultaneous characters and reloads. Precompute predictable responses and split a long speech at sentence breaks.

We also played the scene, quiz and four readings offline in WebKit 27.2 on Linux. With the worker available, four speakers triggered on the first tap all played. In a stress test with workers disabled on a busy computer, starting four long lines in a single handler delayed the audio start event beyond the 2.5-second limit for the first two lines. The player drops late audio to keep a later gesture from replaying it. A short opening exchange with one speaker avoids that burst of work. After starting audio with one character, all four could play together in the same test.

## Score and tune a voice

Use Python 3.12 and Node 24. The website and the matching JavaScript SDK should be sibling directories. Alternatively point `NANOODLE_JS` at the SDK checkout. From the website root, create a virtual environment and run the following. Only the explicit download step fetches the [pinned evaluator models](meters.py). Keep them out of games. A fresh installation with `pip` also needs package access.

```sh
python -m venv face-runs/metrics
. face-runs/metrics/bin/activate
p=scripts/voice
r=face-runs/check
mkdir -p "$r"
python -m pip install -r "$p/requirements-metrics.txt"
python "$p/voice_lab.py" meters --download
python "$p/voice_lab.py" controls > "$r/controls.json"
python "$p/voice_lab.py" climb --axes accentGain --rounds 1 --jobs 1 --out "$r/search"
python "$p/voice_lab.py" score --also "$r/search" --fold fold0 --jobs 1 --out "$r/smoke"
python "$p/voice_lab.py" score --also "$r/search" --fold qualification --out "$r/qualification"
python "$p/voice_lab.py" audition "Look out behind you!" --model "$r/search" --out "$r/listen"
```

This short example checks the pipeline. `fold0` overlaps the first search set. Only use it as a smoke test. The qualification set is separate from those two development sets. Each command needs an unused output path. The search may keep the input settings. It re-renders both sets and checks the samples against the exported module before reporting success. Read `summary.md` and `inputs.json` in the output directory. Compare files in one player only when its runtime is compatible with both models.

For a wider search, use `--scope cast` for per-speaker controls, or select more shared axes from `controls.json`. Supply your own [dialogue](example-dialogue.json) with `--dialogue`. `--resume-from` reuses matching measurements from an interrupted search in a fresh directory. The default [development reference](calibration-dev.json) contains derived measurements and prompts from CMU ARCTIC. Its [notices](../../vendor/face/NOTICE.md#cmu-arctic) apply.

### Rebuild the reference and check one frozen model

After [preparing the data](TRAINING.md), set `r=face-runs/voice` and use the same Python environment with the metric requirements installed. Retain the development scale on the test split. Avoid tuning on the test scores.

```sh
p=scripts/voice
r=face-runs/voice
export PYTHONPATH="$PWD/scripts/face"
python "$p/calibration.py" --recordings "$r/arctic" --beats "$r/cmudict.dict" \
  --cycles --modulation --out "$r/development.json"
python "$p/calibration.py" --recordings "$r/arctic" --beats "$r/cmudict.dict" \
  --cycles --modulation --split test --calibration "$r/development.json" --out "$r/test.json"
python "$p/voice_lab.py" score --reference "$r/test.json" --fold audit --out "$r/audit"
```

Run the offline tests with `PYTHONPATH="$PWD/scripts/face:$PWD/scripts/voice" python -m unittest discover -s scripts/voice -p test_measurements.py`. The additional training tests in `test_voice_training.py` need the training requirements. The game uses neither environment.

# Delivery as a ParticleGAN input

**Studio 5** · [Compare the voices](https://nanoodle.com/examples/face/starport-radio/compare/) · [Measurements](studio5.json) · [Game API](README.md#direct-a-line) · [Full HNDL network](delivery.hndl)

Natural, Upbeat and Gentle are three labels for one phrase generator. A line, its speaker and its take choose the same learned particle for all three readings. Only the delivery generator sees the label. The phone model, articulation, waveform generator and playback clock follow the same code for every label. The user’s explicit pace setting still works.

## Architecture review

Studio 4 chose among different particles and used style-specific settings for projection and emphasis. Those shortcuts made it hard to tell what the network had learned. The new player removes those branches. Swapping two learned input columns swaps the two performances, including word and mouth timing. Removing the conditioning weights makes all three readings identical.

The simplest useful change was to condition the phrase generator. This keeps eleven conditional ParticleGANs, one Voice Network wire, one speaker identity per character and the four existing takes. A second experiment also conditioned the syllable generator. It added another set of weights without a consistent gain in recognition accuracy.

- The trained input combines a 16-dimensional particle, one of four speakers and one of three delivery labels. It projects to 16 features, applies RMS normalization, then uses a 24-unit SwiGLU block and a learned projection into the first 80-unit hidden layer.
- Natural is the reference class. Its added features are zero, preserving the original generator. The projection for other readings depends on the particle as well as the class. The player folds the output projection into that first layer at load time.
- The shared generator has three 80-unit hidden layers and predicts 20 values per phrase. Nine describe the pitch contour, five describe timing, five describe energy and one describes pitch register. No style selects a pitch shift, duration multiplier or waveform effect.
- The extra input costs 2,800 weights and 3,965 bytes. The game carries signed bytes with a scale per matrix. Training uses HNDL 0.19.2 and ParticleGAN 0.20.1. Playback uses ordinary JavaScript.

A larger model would have to fit alongside all ten other generators and the pronunciation dictionary. A small gated model fits the existing 1,240 KiB ceiling, allows the original reading to be checked exactly and does not require another stage of audio generation.

## What the labels mean

The four CMU ARCTIC readers recorded sentences without emotion annotations. We estimate livelier and calmer groups independently within each reader. These names describe performance tendencies. They carry no information about how a reader actually felt.

For each training recording, rank its register, speed, pitch variation and energy against that speaker’s other training recordings. Average the four percentiles. For the selected fit, use the top and bottom 5.5% of each reader’s distribution, 401 performances from 3,589 training phrases. The training split sets all thresholds. The critic sees eight equally represented groups, two delivery labels for each of the four speakers. For distribution evaluation use the same 10% tails for every trial, with thresholds from training.

The fit starts from the int8 Studio 4 delivery model and its original 20,000-row learned ParticleGAN prior. Freeze the original generator and retain the 798 distinct rows underlying the 816 speaker-specific entries. The remaining prior rows, the new input and the conditional critic learn with `bispf_optimized`, DualNorm and the library update policy. The additional losses compare marginal quantiles, means and standard deviations and discourage large or inconsistent deviations from each reading. The game keeps only the original served rows.

## How we chose the fit

The [development prompts](delivery-dev.json) are separate from both the [speaker references](development.json) and the [game test](watch.json). Twelve full HNDL candidates were compared on 608 development readings each, with the Studio 4 spelling model fixed. After exploring architectures and settings, we screened for all 608 speaker matches, both recognizers at least as accurate as Studio 4, predicted quality within 0.02 points or better, quicker Upbeat readings and a wider contrast in pitch movement. Four candidates qualified. We kept the lowest sum of recognition errors and froze the choice before scoring the game test.

| Development readings | Whisper edits | Wav2Vec2 edits | UTMOS |
| --- | ---: | ---: | ---: |
| Studio 4 | 12 | 97 | 4.010 |
| Selected, 8,400 steps | 10 | 76 | 3.994 |
| Same settings, 35,000 steps | 13 | 87 | 4.006 |

The 35,000-step fit scored slightly better on predicted quality and made more transcription errors. A smaller learning rate improved the distribution fit slightly in a different run. Extra steps alone did not improve all three objectives.

## Held-out measurements

We first isolated delivery with the Studio 4 spelling network and repeated the renders with the final spelling network. Each row covers 48 unseen game lines in all four voices, 192 readings and 1,332 reference words. Each speaker is compared to its own Natural rendition of the same line. Durations are measured from PCM. Pitch movement is the within-line standard deviation of semitone pitch on voiced frames, measured with WORLD. Speaker matches compare WeSpeaker embeddings with the four reference voices. UTMOS predicts perceived quality. We have no human panel ratings.

| Reading | Time vs Natural | Pitch movement | Whisper edits | Wav2Vec2 edits | UTMOS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Natural, both | 0 | 0 | 7 | 35 | 4.052 |
| Studio 4 Upbeat | −4.9% | +10.3% | 7 | 27 | 4.057 |
| Studio 5 Upbeat | −8.0% | +12.4% | 5 | 39 | 4.043 |
| Studio 4 Gentle | +7.5% | −5.2% | 5 | 39 | 4.042 |
| Studio 5 Gentle | +6.8% | −4.6% | 6 | 35 | 4.014 |

All 192 Natural waveforms matched byte for byte. Both sets of styled readings retained the expected character in all 384 cases. The two recognizers disagree on the small change in clarity, and the new readings lose 0.021 points on mean predicted quality. This is evidence of greater control, with a tradeoff in quality. Listen to the same line and take to decide which you prefer.

On 101 held-out recorded performances, the mean absolute normalized quantile discrepancy fell from 0.14805 using the unconditioned Natural output to 0.08365 with the label. The average gives each of the eight groups equal weight. The groups contain 7–17 examples, so small differences between fits are uncertain. This test is separate from listening quality or transcription.

Upbeat and Gentle differed in average register by 1.42 semitones, up from 0.55. That difference came from playing back the two learned labels. The measured range varies by sentence and speaker.

The [player check](direction_check.py) compares all 1,632 served speaker, row and label combinations for Upbeat and Gentle with the quantized HNDL output. The largest difference was below 0.000004. The [four-take check](direction_probe.mjs) verifies that the word sequence, speaker, take key and particle rows stay fixed while timing and mouth cues follow each performance. All 768 combinations of line, speaker and take produced three distinct durations. Upbeat was shorter than Gentle in 763 of those combinations.

## Reproduce the delivery

Start from [training setup](TRAINING.md) and [the temporal fits](SEQUENCES.md). Keep the speaker order, data splits and CPU thread count. Get the original Studio 4 modules from [the published tree](https://github.com/nanoodlecom/nanoodle/tree/41f51f08c68849f2e0b567d5e2edcf8477767005/vendor/face). The initial delivery checkpoint and `register` directory come from the delivery fit in [training](TRAINING.md). The serving code comes from the matching `nanoodle-js` checkout.

```sh
p=scripts/voice
r=face-runs/voice
ref="$r/studio4"
export PYTHONPATH="$PWD/scripts/face" OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
export NANOODLE_JS="$PWD/../nanoodle-js"
mkdir -p "$ref"
for f in voice.mjs voice.json phones.mjs phones.json
do
  git show "41f51f08c68849f2e0b567d5e2edcf8477767005:vendor/face/$f" > "$ref/$f"
done
python "$p/direction.py" --base "$ref" --checkpoint "$r/pg/delivery-10000.pt" \
  --data "$r/register" --out "$r/delivery-input" --steps 14000 --every 700 \
  --physical --tail .055 --ranking rank --stats 25 --anchor 12 --seed 17
python "$p/direction_export.py" --base "$ref" --checkpoint "$r/delivery-input/8400.pt" \
  --out "$r/style-only"
python "$p/direction_check.py" --base "$ref" --model "$r/style-only" --data "$r/register" \
  --split test --out "$r/delivery-test.json"
node "$p/direction_probe.mjs" "$r/style-only" "$p/watch.json" "$r/four-takes.json"
```

A second training run reproduced all 20 saved projection checkpoints and the 8,400-step export byte for byte on the training host. The [model record](../../vendor/face/voice.json) includes the spec, thresholds and model settings.

## Pronunciation

We trained three longer spelling ParticleGANs, calibrated their exported int8 layers on training inputs and also tried lower-rate continuations. Of 35 calibrated exports, we first chose the one with the most exact development pronunciations, breaking the tie on phone edits. The model with seed 29 at 90,000 of 105,000 scheduled steps tied seed 19 at 7,539 correct and needed 26 fewer edits. Running seed 29 to the end gave 7,537 correct and eight more edits. Longer runs of the other five temporal models did not establish a better replacement.

| Dictionary split | Studio 4 correct | Studio 5 correct | Studio 4 phone edits | Studio 5 phone edits |
| --- | ---: | ---: | ---: | ---: |
| Development, 12,489 words | 7,421 | 7,539 | 7,449 | 7,209 |
| Test, 12,633 words | 7,514 | 7,689 | 7,562 | 7,244 |

The [paired test](compare_words.py) disables both dictionaries and compares the same spellings. Studio 5 corrected 561 pronunciations and lost 386. Exact test accuracy rose from 59.48% to 60.86%. Edits fell by 318 across 80,260 target phones. The spelling network's continuous development loss rose from 0.28434 to 0.28918. We favored exact decoded words. The 576 game WAVs and their timing and row lists stayed identical when we switched only the spelling network. Those game lines do not measure the gains on unfamiliar words.

For the full preview, follow [the temporal fits](SEQUENCES.md#rebuild-the-temporal-generators) through calibration of the other five generators. Use `$base` for the original Studio 3 modules and `$ref` for the Studio 4 modules. The training job starts from the same Studio 3 initialization as the earlier fit. Use fresh output paths.

```sh
base="$r/studio3"
python "$p/sequence_train.py" phones --data "$r/cmudict.dict" --batch 128 --steps 105000 \
  --every 5000 --lr .00064 --seed 29 --paired 75 --anchor 5 --amount .02 \
  --prior-lr .14 --critic-lr .004 --base "$base" --out "$r/spelling"
python "$p/sequence_calibrate.py" --base "$base" --data "$r/cmudict.dict" --limit 127 \
  --samples 1024 --checkpoint "$r/spelling/90000.pt" --out "$r/phones-calibrated.pt"
python "$p/sequence_export.py" --base "$base" --out "$r/temporal" \
  --phones "$r/phones-calibrated.pt" --filter "$r/filter-calibrated.pt" \
  --affinity "$r/affinity-calibrated.pt" --render "$r/render-calibrated.pt" \
  --stability "$r/stability-calibrated.pt" --subband "$r/subband-calibrated.pt"
python "$p/direction_export.py" --base "$r/temporal" --checkpoint "$r/delivery-input/8400.pt" \
  --out "$r/studio5"
python "$p/compare_words.py" --previous "$ref" --current "$r/studio5" \
  --dictionary "$r/cmudict.dict" --test --out "$r/word-comparison.json"
node "$p/direction_probe.mjs" "$r/studio5" "$p/watch.json" "$r/four-takes-final.json"
```

For [the component report](sequence-report.json), use the [export checks](SEQUENCES.md#check-the-exported-player) with `out="$r/studio5"` and `--phones "$r/phones-calibrated.pt"`. Keep all other checkpoints unchanged.

## Reproduce the game measurements

Use `audition.mjs` with `--model` and `--phones` pointing to the modules under test. Render `watch.json` with `--take 1 --pace 100` in English for the four speakers `bright`, `warm`, `clear` and `deep`. Use one folder per delivery and name its speaker subfolders `watch-bright` through `watch-deep`. Run the Studio 4 player for the old recordings and the new player for the new recordings. Use `development.json` for enrollment, Natural for the enrollment voice and the original Studio 4 weights. Score with the models listed in [the measurement guide](METRICS.md), passing `--group 1` to `score.py`. The Natural comparison can reuse the reference scores after confirming identical samples. Use the current `audition.mjs` for the new renders so that the report records the spelling digest.

```sh
python "$p/direction_audio.py" --lines "$p/watch.json" --speaker-model "$r/meters/wespeaker.onnx" \
  --enroll "$r/enroll" --natural "$r/old/natural" --current "$r/new/natural" \
  --previous-upbeat "$r/old/upbeat" --previous-gentle "$r/old/gentle" \
  --upbeat "$r/new/upbeat" --gentle "$r/new/gentle" --out "$r/audio-comparison.json"
```

## Offline speed

We timed two passes of five fresh browser launches per delivery, reversing the order of the two versions for the second pass. Each cell gives the median delay in milliseconds from asking for a new line to starting a Web Audio buffer. Each contains 120 short lines from four speakers. Timing excludes the audio device. These are desktop tests on Linux with an AMD Ryzen AI Max+ PRO 495.

| Delivery | Chromium 160, Studio 4 | Chromium 160, Studio 5 | Firefox, Studio 4 | Firefox, Studio 5 |
| --- | ---: | ---: | ---: | ---: |
| Natural | 46.15 | 46.40 | 84 | 81 |
| Upbeat | 45.70 | 43.80 | 79 | 79.5 |
| Gentle | 46.85 | 55.80 | 85 | 85 |

The largest difference was Gentle in Chromium. Its two Studio 5 medians were 66.3 and 48.15 ms, indicating variation across runs. Across all 720 Studio 5 requests for new short lines, even the slowest relative start took less than 10% of the generated line’s duration. The median first line after loading took 138–195 ms. For lines passed to `prepare` ahead of time, median delay was below 1 ms on both browsers. A device with less compute or a busy browser may take longer.

See [the per-browser results](studio5.json) for the 95th percentiles, cold starts, simultaneous speakers and longer phrases. Run [the offline game benchmark](benchmark.mjs) twice per delivery per SDK, with `NANOODLE_JS` pointing to the matching player. Use `--browser chromium` or `--browser firefox`, `--delivery natural`, `--delivery upbeat` or `--delivery gentle` and `--rounds 5`.

# Voice Network

[Try the graphs](../../examples/face/README.md#speak-during-play) · [Model record](../../vendor/face/voice.json) · [Sources and licenses](../../vendor/face/NOTICE.md)

**Voice Network → Game’s Network input** (`voicenet.network` → `game.voice` in JSON) gives Game a local English speaker. The wire carries a default speaker, delivery, pace and optional cast and pronunciation settings. The HTML export for a connected game embeds the model. Its JavaScript turns new lines into speech on the player’s device, even offline. A narrator needs just these two nodes.

```js
const announcer = kitNetwork.voice()
function onCatch(points) {
  const line = "You have " + points + " points."
  caption.textContent = line
  announcer.say(line)
}
```

Call `say` after player input. Play a new line to replace the previous one. To animate a face, also connect a fitted model through **Lip Sync 3D** in **Game dialogue** mode to **Game.mesh**. Pass the model to `kitNetwork.voice(hero)` and the returned speaker as `speech` when drawing that model. The same clock drives the mouth and the audio. Use **Recording** for existing performances.

For a faster response to a predictable event, call `announcer.prepare("You win!")` while the level is loading. When the player wins, call `announcer.say("You win!")`. The first call quietly prepares the line in a worker when available. It leaves the current dialogue alone. The second call still works if the event happens early or the line changes. [Star Catcher](../face/star-catcher.html) prepares the next score as you play.

A 2D game can read `announcer.word` and `announcer.viseme` each frame, even with `say(line, { muted: true })`. Each word carries `text`, a zero-based `index` in the spoken line and `start` and `end` in seconds. For “You won 3 stars!” the third word is “three”. `word` is `null` between words. `viseme` names the mouth shape for a sprite, such as `mbp` for closed lips, `aa` for an open mouth or `rest` in a pause. [Echo Steps](https://nanoodle.com/examples/face/echo-steps/) highlights each number as the narrator reads it.

## Four characters on one wire

[Play Starport Radio](https://nanoodle.com/examples/face/starport-radio/) to hear the cast and try the voice quiz. To reuse the [graph](../../examples/face/starport-radio.json), open **Cast** in Voice Network and enter the four assignments below. Use **Try voice** to hear the same line from different cast members.

```text
Pip = bright
Sol = warm
Lux = clear
Moss = deep
```

```js
const pip = kitNetwork.voice("Pip")
const sol = kitNetwork.voice("Sol")
pip.say("Come in, Starport. Do you read me?")
sol.prepare("Loud and clear, Pip.")

// On a later event
sol.say("Loud and clear, Pip.")
pip.say("Look up!", { delivery: "upbeat" })
pip.stop() // Stops Pip, leaves Sol alone.
```

Each name returns the same speaker for the life of the game. Its `text`, `word`, `viseme`, `active` and `stop()` belong to that character. To bind a fitted model, pass it on the first call, as in `kitNetwork.voice("Pip", hero)`. Play short lines on events and draw captions during playback. Use `kitNetwork.voice.names` to list the IDs. An unknown name raises an error. The default `kitNetwork.voice()` is still available for narration.

The graph saves the mapping, so reloading or changing the speaking order preserves the voices. This is a fixed cast of synthetic speakers. It does not enroll players or remember conversations. Give each character a distinct preset for the clearest contrast. Up to four names are allowed. Start each name with a letter, then use English letters, digits, underscores or hyphens, up to 24 characters in total. Case is ignored.

Run `node scripts/face/make-cast.mjs face-runs` from the website root to replay the [authored game](../../examples/face/starport-radio/game.txt) and its playtests with the matching JavaScript SDK and Chromium installed. Open `face-runs/starport-radio.html` to play offline.

## Names in a game

In Voice Network, open **Pronunciations**. Write up to eight readings, one per line.

```text
Nyx = nicks
XP = experience points
```

Calling `announcer.say("Nyx earned 5 XP!")` now reads “nicks earned five experience points!” with the original caption. The spelling list travels with that voice, so any game that uses the wire gets the same pronunciations. A name is one word, its reading one to four words, each up to 24 English letters. Matching ignores case. Substitutions apply once before built-in abbreviations. Unfamiliar spellings may still need a little experimentation.

## What went into the voice

For this English voice we used recorded speech, its transcript, and the start and end of each speech sound. CMUdict supplied pronunciations and vowel stress. During preparation, we measured the pitch, volume and frequency content of the recording every 5 milliseconds.

| Training speech | Readers | Clips | Approximate duration |
| --- | ---: | ---: | ---: |
| CMU ARCTIC (SLT, BDL, CLB and RMS) | 4 | 3,589 | 3.1 hours |
| LibriSpeech train-clean-100 | 251 | 21,043 | 74.0 hours |

These are the acoustic filter’s training clips after alignment checks and splitting by prompt. Durations sum the final alignment time of each accepted clip, including pauses. We split the longer audiobook clips into 63,746 phrases for training. The conditional ParticleGANs used the same four ARCTIC speakers, with a speaker label on every measurement. The pulse and air generators learned short pieces of sound, while the delivery generator learned how the pitch, timing and emphasis change across a phrase.

One training example is the word “three” in CMU ARCTIC `arctic_a0031`. The dictionary gives `TH R IY1`. The 1 marks stress on the vowel “ee”. The recordings tell us how long each person spent on each sound.

| Reader | “th” | “r” | “ee” |
| --- | ---: | ---: | ---: |
| SLT | 125 ms | 81.25 ms | 81.25 ms |
| BDL | 140 ms | 70 ms | 70 ms |

For example, when the score changes, a game can say “Only two left!” and then “Only one left!” without a recording of either line. The game carries the trained weights, selected particle rows and pronunciations. The original recordings stay out of the export.

## What is generated

Three networks learned with ParticleGAN supply all the distributions used by this voice. Each has a learned prior of 20,000 particles shared among all four speakers. At training time, a one-hot label identifies the speaker to both the generator and the critic. At playback, the game reuses that label throughout each utterance. A speaker changes the output even if the input particle stays fixed. The browser evaluates each exported generator on actual trained rows. The table below describes one game export.

| Generator | Training examples | Output of one call on a row | Rows in the game |
| --- | ---: | --- | ---: |
| Vocal pulses | 273,401 | 48 samples of a pitch-aligned residual | 128 |
| Fricatives | 54,925 | 64 samples of unvoiced air | 512 |
| Delivery | 3,589 | 9 pitch, 5 duration and 5 energy values | 36 per speaker |

Counting weights and biases in the exported layers, the pulse generator has 22,224 parameters, the fricative generator 47,104 and the delivery generator 6,739. That’s 76,067 across all three. The acoustic filter adds 549,255. These counts exclude particle tables, the small pulse readout, normalization, pronunciation data and training-only critics.

All voices use the same 128 pulse and 512 fricative rows. The delivery rows cover three styles, four punctuation patterns and three phrase lengths. The exporter selects faster takes for Upbeat and slower ones for Gentle. For a question, the planner brings the particle’s final pitch target forward to the last vowel. An unvoiced consonant at the end of a word cannot carry a pitch rise. The source cycles through short generated pulses and grains in a fixed order. The pulse shape varies slightly between periods. This limits rough buzzing. The same words and settings produce a repeatable performance. There is no host noise generator, system voice, cloud call or recording lookup.

Each pulse bank does two jobs. It supplies the voiced waveform and determines which acoustic filter channels and pitch to use. [The readout](profiles.py) learns a continuous mapping from a mean of 128 normalized, pitch-aligned pulses to four filter coefficients and a base pitch. It uses a radial basis function centred on each training reader’s average pulse. The width is the lower quartile of within-reader squared distances in the training groups. Least squares fits the final coefficients to the chosen stage voices. At runtime this mapping sees only ParticleGAN’s generated pulses. It receives no speaker ID. The planner and audio renderer share the bank across lines.

Other operations are deterministic. Common words use stress-marked dictionary entries. A separately trained spelling network predicts the phones of unfamiliar words. A supervised convolutional filter uses the phones, stress, speaker channels, context and delivery to predict durations and nine acoustic states per phone. The synthesizer applies a time-varying filter to the two ParticleGAN sources at 5 ms intervals. A worker renders mono PCM at 16 kHz. The inline path runs the same inference if a worker is unavailable.

## How closely the generators match the data

The [test report](particles-test.json) compares the exported generators with sounds and phrases set aside before training. The baseline predicts each speaker’s training mean. The table averages the errors for the four speakers equally. For each output coordinate, we compared 40 quantiles with the measured quantiles. The values below are mean absolute errors in normalized units. Lower is closer.

| Source | Held-out examples | Constant baseline | All 20,000 particles | Game export |
| --- | ---: | ---: | ---: | ---: |
| Vocal pulses | 37,832 | 0.298 | 0.047 | 0.062 |
| Fricatives | 7,227 | 0.301 | 0.033 | 0.039 |
| Delivery | 472 | 0.257 | 0.063 | 0.149 |

The strongest predicted filter channel matched the source reader for all 293 non-overlapping groups of 128 held-out real pulses, and for all four generated pulse banks. The full pulse and delivery outputs for each label match that speaker’s reference quantiles most closely. The whitened air residuals look similar across speakers. They carry little identity on their own. Choosing 36 performances per speaker narrows the delivery range. These measurements describe the generators before filtering and mixing.

### How readily the four voices can be told apart

For each speaker we averaged normalized [WeSpeaker embeddings](https://huggingface.co/Alkd/speaker-embedding-onnx/tree/edf8e8c67f02ad879326f49af2bd17d56612e88c) from 18 synthetic Natural lines, then normalized the average. We rendered 32 different game lines for each speaker in Natural, Upbeat and Gentle. The nearest reference by cosine similarity was correct for all 384 clips. This is a closed set test of four synthetic voices. It cannot establish human recognition, naturalness or resemblance to a particular reader. To check where identity comes from, we repeated the Natural test with the same “Bright” delivery and air for every speaker. Changing only the pulse generator’s speaker label on the same 128 particles identified 128 of 128 lines. With the pulses fixed at Bright, the verifier matched 31 of 128 when only the air varied, 52 of 128 when only the delivery varied, and 52 of 128 when both varied. Uniform guessing among the four speakers would average 32 of 128. Holding all inputs at Bright produced identical audio for matching text. This is a diagnostic of the complete speech system, including the supervised acoustic filter. It does not demonstrate that a GAN outperforms another architecture.

We also tested short cues using the same reference voices. Each style has 16 prompts spoken by all four characters. Very short sounds are harder to identify, even when the saved character is unchanged.

| Cue length | Natural | Upbeat | Gentle | All |
| --- | ---: | ---: | ---: | ---: |
| [One word](single-words.json) | 59/64 | 57/64 | 60/64 | 176/192 |
| [Two or three words](short-lines.json) | 64/64 | 62/64 | 64/64 | 190/192 |

For a game where it matters who called out, give the player a short phrase or show the speaker's name. Keep the same Cast assignment for each character.

The [game lines](game-lines.json) have 202 words. With Natural delivery, the recognizers made the following numbers of word edits. Lower is better. UTMOS is a separate model’s estimate of listening quality. Higher is better.

| Voice | Whisper base.en | Wav2Vec2 | UTMOS |
| --- | ---: | ---: | ---: |
| Bright | 1 | 8 | 3.72 |
| Warm | 5 | 11 | 3.50 |
| Clear | 0 | 9 | 3.38 |
| Deep | 1 | 10 | 3.44 |

The four profiles share one 1,142,552-byte model file and an 85,154-byte pronunciation model. Each game uses one synthesis worker when available, one audio context and separate playback for each character. The worker renders a whole line before it starts. Keep real-time dialogue short.

## How quickly a game can answer

[The benchmark](benchmark.mjs) builds a local Game with one Voice Network and plays it offline. The clock starts in a click handler and stops when the last requested Web Audio source starts. It includes planning, synthesis and copying the waveform to the browser. Add the device's own output delay to estimate time to the listener.

These medians in milliseconds come from five fresh browser launches per browser on a Framework running Linux with an AMD Ryzen AI Max+ PRO 495. The short lines range from “Ready to go?” to “We've got ten minutes to get home.”

| Event | Trials per browser | Chromium 160 | Firefox 162 |
| --- | ---: | ---: | ---: |
| First line on a new page | 5 | 81 | 82 |
| New short line after warm-up | 60 | 18.05 | 20 |
| One line after `prepare()` | 20 | 0.2 | <1 |
| Four new short lines together | 5 | 49.4 | 45 |
| One 7-second line | 5 | 109.3 | 116 |

The 95th percentile for a new short line was 34.9 ms in Chromium and 38 ms in Firefox. These figures depend on the device and workload. The benchmark also checks the audio after reload, concurrent playback, one worker per page and the absence of network requests.

To repeat it, use the matching `nanoodle-js` checkout and Playwright with its browsers installed. Set `NANOODLE_PLAYWRIGHT` to the Playwright module path if needed. Optionally set `NANOODLE_CHROME` or `NANOODLE_FIREFOX` to the browser executable.

```sh
node scripts/voice/benchmark.mjs --browser chromium --rounds 5 > chromium.json
node scripts/voice/benchmark.mjs --browser firefox --rounds 5 > firefox.json
```

## Listen and measure

With the matching `nanoodle-js` checkout beside this repository, run from the website root. Set `NANOODLE_JS` to its path if it lives elsewhere. Playback and these renders require no Python or paid service.

```sh
p=scripts/voice
r=face-runs/voice
for speaker in bright warm clear deep
do
  node "$p/audition.mjs" --speaker "$speaker" --out "$r/dev-$speaker"
  node "$p/audition.mjs" --speaker "$speaker" --lines "$p/clarity.json" --out "$r/clarity-$speaker"
  node "$p/audition.mjs" --speaker "$speaker" --lines "$p/game-lines.json" --out "$r/test-$speaker"
done
```

To reproduce the controls, rerun both the development and test renders in fresh directories with `--vary pulses` (only pulses vary), `--vary other` (hold pulses at Bright) or `--vary none` (hold all inputs at Bright). Use `--vary fricatives` for air alone or `--vary delivery` for just the delivery label and its particle selection. Pass the corresponding development and test prefixes to `identity.py`. All controls use trained ParticleGAN rows. These switches are for measurement only.

Each folder has one WAV per line and a manifest with the weight hash, settings, captions, expanded text and delivery row indices. Use `--lines` with your own JSON list of strings, `--delivery upbeat` or `--pace 90`. Use `--model` to compare another export. The 18 [development lines](development.json) and 28 [clarity probes](clarity.json) were used to choose settings. The 32 [test lines](game-lines.json) are separate.

For optional scoring, supply a local [faster-whisper base.en](https://huggingface.co/Systran/faster-whisper-base.en) directory and a local [UTMOS22](https://github.com/sarulab-speech/UTMOS22) [ONNX export](https://huggingface.co/OpenVoiceOS-Model-Exports/utmos-onnx). For an extra check, put `onnx/model.onnx` and `vocab.json` from the [Wav2Vec2 base 960h export](https://huggingface.co/Xenova/wav2vec2-base-960h/tree/a19f851b3d42865797e410752b4c570c871e4825) together in `$CTC_DIR`. Choose any subset of the three measurements. Use a separate evaluation environment with `faster-whisper==1.2.1`, `ctranslate2==4.9.5` and `onnxruntime==1.32.0`. The script never downloads models.

```sh
python "$p/score.py" --asr "$ASR_DIR" --device cuda --utmos "$UTMOS_FILE" --ctc "$CTC_DIR" \
  "$r"/test-*

# For the identification check, add kaldi-native-fbank==1.24.0 and supply the pinned WeSpeaker ONNX file.
python "$p/identity.py" --onnx "$SPEAKER_ONNX" --enroll "$r/dev" --test "$r/test" --out "$r/identity.json"
```

To repeat the short-cue tests, keep the same Natural references and change the test prompts and delivery.

```sh
for set in single-words short-lines
do
  for style in natural upbeat gentle
  do
    dest="$r/$set-$style"
    for speaker in bright warm clear deep
    do
      node "$p/audition.mjs" --speaker "$speaker" --lines "$p/$set.json" --delivery "$style" --out "$dest-$speaker"
    done
    python "$p/identity.py" --onnx "$SPEAKER_ONNX" --enroll "$r/dev" --test "$dest" --out "$dest.json"
  done
done
```

Whisper transcribes groups of four clips with no reference prompt, beam size four and temperature zero. The edit count includes insertions, deletions and substitutions after case, punctuation and number normalization. Use `--group 1` for isolated utterances. CPU mode uses int8 and can give different transcripts from CUDA float16. The optional Wav2Vec2 check decodes each line separately on CPU. It reads the most likely letter at each frame and collapses repeated labels and blanks, without a language model. This catches some short consonants that a recognizer with more context can infer. Spelling differences and homophones count too. Its character score ignores spaces. The quality estimator scores individual clips on CPU. It cannot establish what a person will hear or prefer. Inspect the individual transcripts and listen, especially to names and short commands.

## Rebuild the models

Only training needs the corpora, PyWORLD, Torch and ParticleGAN. Use Python 3.12, Node 24, curl and a separate working directory with tens of GB free. The reference run used an RTX A6000. Use the Torch wheel appropriate to the hardware. Data hashes, training settings, selected iterations and prior rows are in the [model record](../../vendor/face/voice.json). GPU arithmetic can vary between runs.

```sh
python -m venv face-runs/venv
. face-runs/venv/bin/activate
p=scripts/voice
r=face-runs/voice
mkdir -p "$r/arctic" "$r/libri"
python -m pip install -r "$p/requirements.txt"
export PYTHONPATH="$PWD/scripts/face" OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=3
python - "$r" <<'PY'
from pathlib import Path
import sys
from corpus import fetch
from librispeech import archive, LABELS
from words import words

root = Path(sys.argv[1])
for speaker in ("slt", "bdl", "clb", "rms"):
    fetch(root / "arctic", speaker)
for name in (LABELS, "train-clean-100.tar.gz"):
    archive(root / "libri", name, True)
words(root / "cmudict.dict")
PY
python "$p/extract.py" slt bdl clb rms --data "$r/arctic" --out "$r/data"
python "$p/phrases.py" slt bdl clb rms --data "$r/data" --dictionary "$r/cmudict.dict"
python "$p/dictionary.py" --alignments "$r/libri" --dictionary "$r/cmudict.dict" --out "$r/data"
python "$p/readers.py" --select "$p/readers.txt" --data "$r/libri" --out "$r/measured"
python "$p/pack_readers.py" --select "$p/readers.txt" --data "$r/libri" --src "$r/measured" --out "$r/readers"
```

The [download digests](../face/SHA256SUMS) and the pinned [CMUdict revision](../face/words.py) are checked before use. [The split](../face/corpus.py) hashes the normalized prompt across readers. It reserves a tenth each for validation and testing. The extra readers contribute only training examples. Keep extraction caches separate if changing the feature definitions.

```sh
python "$p/conditional.py" pulses fricatives delivery --measure "$r/data" --data "$r/labels"
python "$p/conditional.py" pulses fricatives delivery --data "$r/labels" --out "$r/pg" --steps 5000
python "$p/train.py" --select "$p/readers.txt" --data "$r/data" --readers "$r/readers" --out "$r/filter" \
  --width 176 --kernels 3 3 3 5 3 1 --batch 48 --primary 13 --steps 30000 --tune 1500 \
  --lr .0022 --lr-tune .00054 --skip .65 --stop 30000
filter="$r/filter/voice.pt"
python "$p/tune.py" --data "$r/data" --source "$r/filter/snapshot-30000.pt" --out "$filter" \
  --weight .08 --steps 1200 --listener 1800
python "$p/export_voice.py" --data "$r/data" --labels "$r/labels" --particles "$r/pg" --steps 5000 5000 5000 \
  --filter "$filter" --out "$r/export"
python "$p/verify.py" --data "$r/data" --particles "$r/pg" --filter "$filter" \
  --labels "$r/labels" --voice "$r/export" --split dev --out "$r/export/verified.json"
```

The filter mixes the four ARCTIC voices with 21,043 utterances from [251 other readers](readers.txt). Each training reader has its own 12-value embedding. During training, residual connections carry some of the input into each same-width layer. At export the first convolution absorbs the embeddings of the four source voices. The centre taps of the later convolutions absorb the residuals, so playback uses the same number of operations. The readout targets blend filter channels for the four stage voices. Bright uses 82% SLT and 18% CLB, Clear the reverse. Warm uses 78.5% BDL and 21.5% RMS. Deep uses 84% RMS and 16% BDL. Their target pitches are 185, 109, 201 and 119 Hz for Bright, Warm, Clear and Deep respectively. The actual values depend on the generated pulse banks. Each generator receives a single speaker label. Extra speaker weights stay out of the game. The initial run stops at step 30,000, before its optional extra phase.

[tune.py](tune.py) first trains a classifier to identify a single speech sound from its acoustics. It then freezes this classifier and uses its errors as an additional training signal for 1,200 steps. To preserve short consonants, it aligns the release of each stop using the change in high-frequency energy in the training example. The classifier and this alignment are only used in training. The browser still runs the same small filter.

[conditional.py](conditional.py) uses ParticleGAN 0.20.1’s `bispf_optimized` conditional recipe, learned prior and `UpdatePolicy`. Each of the 5,000 steps uses a batch of 256 with equal counts from each reader. The critic and gradient penalty see the same labels as the generator. The export uses the served generator and actual rows of its learned table. The game includes only quantized weights and selected latent rows. The tests in `nanoodle-js/tests/voice-network.test.mjs` disable each prior separately to verify its influence on speech.

[verify.py](verify.py) compares the actual JavaScript results to the served Python generators and filter. The report separates raw full-prior, shipped-subset and constant-predictor results. The distribution metrics use the training mean and 2.5 training standard deviations per coordinate. `spread` is the mean absolute standard-deviation error. `jsMAE` measures export drift in each network’s own normalized units. The `training` section reconstructs each original table using ParticleGAN’s initializer and checks the measured movement against the checkpoint. With the trained generator fixed, `initialOutputMAE` measures how much its outputs change when given the original particles. `changedRows` counts exported rows with mean absolute change above 0.00001 in model units. The selected delivery rows intentionally favor usable game intonation. Use `--split test` for a final evaluation and save the result as `particles-test.json` alongside this guide when releasing new weights.

To install a verified export, replace `voice.mjs` and `voice.json` in `vendor/face` together, refresh its `SHA256SUMS` and sync the SDK page assets and the bundled engine. Run `node scripts/check-face.mjs` and the [browser exercises](../face/README.md) before using the result.

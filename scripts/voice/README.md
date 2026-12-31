# Voice Network

[Try the graphs](../../examples/face/README.md#speak-during-play) · [Model record](../../vendor/face/voice.json) · [Sources and licenses](../../vendor/face/NOTICE.md)

**Voice Network → Game’s Network input** (`voicenet.network` → `game.voice` in JSON) gives Game a local English speaker. The wire carries the voice preset, delivery and pace. The HTML export for a connected game embeds the model. Its JavaScript turns new lines into speech on the player’s device, even offline. A narrator needs just these two nodes.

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

These are the acoustic filter’s training clips after alignment checks and splitting by prompt. Durations sum the final alignment time of each accepted clip, including pauses. We split the longer audiobook clips into 63,746 phrases for training. The ParticleGANs used just SLT and BDL from ARCTIC. The pulse and air generators learned short pieces of sound, while the delivery generator learned how the pitch, timing and emphasis change across a phrase.

One training example is the word “three” in CMU ARCTIC `arctic_a0031`. The dictionary gives `TH R IY1`. The 1 marks stress on the vowel “ee”. The recordings tell us how long each person spent on each sound.

| Reader | “th” | “r” | “ee” |
| --- | ---: | ---: | ---: |
| SLT | 125 ms | 81.25 ms | 81.25 ms |
| BDL | 140 ms | 70 ms | 70 ms |

For example, when the score changes, a game can say “Only two left!” and then “Only one left!” without a recording of either line. The game carries the trained weights, selected particle rows and pronunciations. The original recordings stay out of the export.

## What is generated

Three networks learned with ParticleGAN supply all the distributions used by this voice. Each has a learned prior of 20,000 particles. The browser evaluates each exported generator on actual trained rows. The table below describes one game export.

| Generator | Training examples | Output of one call on a row | Rows in the game |
| --- | ---: | --- | ---: |
| Vocal pulses | 124,304 | 48 samples of a pitch-aligned residual | 128 |
| Fricatives | 24,982 | 64 samples of unvoiced air | 512 |
| Delivery | 1,793 | 9 pitch, 5 duration and 5 energy values | 36 |

The delivery rows cover three styles, four punctuation patterns and three phrase lengths. The exporter selects faster takes for Upbeat and slower ones for Gentle. For a question, the planner brings the particle’s final pitch target forward to the last vowel. An unvoiced consonant at the end of a word cannot carry a pitch rise. The source cycles through short generated pulses and grains in a fixed order. The pulse shape varies slightly between periods. This limits rough buzzing. The same words and settings produce a repeatable performance. There is no host noise generator, system voice, cloud call or recording lookup.

Other operations are deterministic. Common words use stress-marked dictionary entries. A separately trained spelling network predicts the phones of unfamiliar words. A supervised convolutional filter uses the phones, stress, speaker channels, context and delivery to predict durations and nine acoustic states per phone. The synthesizer applies a time-varying filter to the two ParticleGAN sources at 5 ms intervals. A worker renders mono PCM at 16 kHz. The inline path runs the same inference if a worker is unavailable.

## How closely the generators match the data

The [test report](particles-test.json) compares the exported generators with sounds and phrases set aside before training. The baseline always predicts the training mean. For each output coordinate, we compared 40 quantiles with the measured quantiles. The values below are mean absolute errors in normalized units. Lower is closer.

| Source | Held-out examples | Constant baseline | All 20,000 particles | Game export |
| --- | ---: | ---: | ---: | ---: |
| Vocal pulses | 17,077 | 0.305 | 0.026 | 0.047 |
| Fricatives | 3,308 | 0.300 | 0.032 | 0.038 |
| Delivery | 236 | 0.284 | 0.043 | 0.139 |

Choosing just 36 performances for the game narrows the range of delivery the most. These measurements describe the generators before filtering and mixing. To check intelligibility, listen to complete lines.

## Listen and measure

With the matching `nanoodle-js` checkout beside this repository, run from the website root. Set `NANOODLE_JS` to its path if it lives elsewhere. Playback and these renders require no Python or paid service.

```sh
p=scripts/voice
r=face-runs/voice
for speaker in bright warm
do
  node "$p/audition.mjs" --speaker "$speaker" --out "$r/dev-$speaker"
  node "$p/audition.mjs" --speaker "$speaker" --lines "$p/clarity.json" --out "$r/clarity-$speaker"
  node "$p/audition.mjs" --speaker "$speaker" --lines "$p/game-lines.json" --out "$r/test-$speaker"
done
```

Each folder has one WAV per line and a manifest with the weight hash, settings, captions, expanded text and delivery row indices. Use `--lines` with your own JSON list of strings, `--delivery upbeat` or `--pace 90`. Use `--model` to compare another export. The 18 [development lines](development.json) and 28 [clarity probes](clarity.json) were used to choose settings. The 32 [test lines](game-lines.json) are separate.

For optional scoring, supply a local [faster-whisper base.en](https://huggingface.co/Systran/faster-whisper-base.en) directory and a local [UTMOS22](https://github.com/sarulab-speech/UTMOS22) [ONNX export](https://huggingface.co/OpenVoiceOS-Model-Exports/utmos-onnx). For an extra check, put `onnx/model.onnx` and `vocab.json` from the [Wav2Vec2 base 960h export](https://huggingface.co/Xenova/wav2vec2-base-960h/tree/a19f851b3d42865797e410752b4c570c871e4825) together in `$CTC_DIR`. Choose any subset of the three measurements. Use a separate evaluation environment with `faster-whisper==1.2.1`, `ctranslate2==4.9.5` and `onnxruntime==1.32.0`. The script never downloads models.

```sh
python "$p/score.py" --asr "$ASR_DIR" --device cuda --utmos "$UTMOS_FILE" --ctc "$CTC_DIR" \
  "$r/dev-bright" "$r/dev-warm" "$r/clarity-bright" "$r/clarity-warm" "$r/test-bright" "$r/test-warm"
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
python "$p/particles.py" pulses fricatives delivery --data "$r/data" --measure slt bdl
python "$p/particles.py" pulses fricatives delivery --data "$r/data" --out "$r/pg" --rescale --steps 4000
python "$p/train.py" --select "$p/readers.txt" --data "$r/data" --readers "$r/readers" --out "$r/filter" \
  --width 176 --kernels 3 3 3 5 3 1 --batch 48 --primary 13 --steps 30000 --tune 1500 \
  --lr .0022 --lr-tune .00054 --skip .65 --stop 30000
filter="$r/filter/voice.pt"
python "$p/tune.py" --data "$r/data" --source "$r/filter/snapshot-30000.pt" --out "$filter" \
  --weight .08 --steps 1200 --listener 1800
python "$p/export_voice.py" --data "$r/data" --particles "$r/pg" --steps 4000 4000 4000 \
  --filter "$filter" --out "$r/export"
python "$p/verify.py" --data "$r/data" --particles "$r/pg" --filter "$filter" \
  --voice "$r/export" --split dev --out "$r/export/verified.json"
```

The filter mixes the four ARCTIC voices with 21,043 utterances from [251 other readers](readers.txt). Each training reader has its own 12-value embedding. During training, residual connections carry some of the input into each same-width layer. At export the first convolution absorbs the embeddings of the four source voices. The centre taps of the later convolutions absorb the residuals, so playback uses the same number of operations. Bright blends SLT with 18% CLB. Warm blends BDL with 26% RMS. Extra speaker weights stay out of the game. The initial run stops at step 30,000, before its optional extra phase.

[tune.py](tune.py) first trains a classifier to identify a single speech sound from its acoustics. It then freezes this classifier and uses its errors as an additional training signal for 1,200 steps. To preserve short consonants, it aligns the release of each stop using the change in high-frequency energy in the training example. The classifier and this alignment are only used in training. The browser still runs the same small filter.

[particles.py](particles.py) uses `particlegan.GANTrainer` with the `bispf_optimized` recipe and an explicit learned particle prior. Every source trains for 4,000 steps. Each saved sample bank is checked against `sample(fixed_first_n=True)` before export. The browser keeps quantized network parameters and latent rows. The test suite in `nanoodle-js/tests/voice-network.test.mjs` also disables each learned prior separately and checks its influence on synthesized speech.

[verify.py](verify.py) compares the actual JavaScript results to the served Python generators and filter. The report separates raw full-prior, shipped-subset and constant-predictor results. The distribution metrics use the training mean and 2.5 training standard deviations per coordinate. `spread` is the mean absolute standard-deviation error. `jsMAE` measures export drift in each network’s own normalized units. The `training` section reconstructs each original table using ParticleGAN’s initializer and checks the measured movement against the checkpoint. With the trained generator fixed, `initialOutputMAE` measures how much its outputs change when given the original particles. `changedRows` counts exported rows with mean absolute change above 0.00001 in model units. The selected delivery rows intentionally favor usable game intonation. Use `--split test` for a final evaluation and save the result as `particles-test.json` alongside this guide when releasing new weights.

To install a verified export, replace `voice.mjs` and `voice.json` in `vendor/face` together, refresh its `SHA256SUMS` and sync the SDK page assets and the bundled engine. Run `node scripts/check-face.mjs` and the [browser exercises](../face/README.md) before using the result.

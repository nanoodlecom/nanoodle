# Training the four-speaker Voice Network

**Studio 5.** Use [the new HNDL input and pronunciation recipe](DELIVERY.md#reproduce-the-delivery) after preparing the base models. The game still runs eleven conditional ParticleGANs.

**Studio 4 uses eleven conditional ParticleGANs.** [Train and verify the six temporal generators](SEQUENCES.md) to reproduce the final stage from the published Studio 3 starting point. The steps below cover data preparation, the five original generators and the Studio 3 initialization. To repeat those older experiments, use the [Studio 3 checkout](https://github.com/nanoodlecom/nanoodle/tree/ef6995d60ff77e33a317599b144f0840ab25d7af) including its weight files.

Training uses the corpora, PyWORLD, Torch and ParticleGAN. Playback runs in plain JavaScript. Use Python 3.12, Node 24, curl and a separate working directory with tens of GB free. The reference run used an RTX A6000. Use the Torch wheel appropriate to the hardware. Data hashes, training settings, selected iterations and prior rows are in the [model record](../../vendor/face/voice.json). GPU arithmetic can vary between runs.

```sh
python -m venv face-runs/venv
. face-runs/venv/bin/activate
p=scripts/voice
r=face-runs/voice
mkdir -p "$r/arctic" "$r/libri"
python -m pip install -r "$p/requirements.txt"
export PYTHONPATH="$PWD/scripts/face" OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=2 MKL_NUM_THREADS=1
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

## Train the sources and acoustic model

All playable distribution draws use ParticleGAN 0.20.1. Each source has a learned 20,000-row particle prior shared by the cast, class-conditioned generator and critic, and a `bispf_optimized` recipe. The generator and prior use seed 0 and the critic seed 1. In the commands below `--steps` sets the length of the learning-rate schedule and `--stop` preserves an earlier snapshot on that schedule. Changing the former to match the latter changes the training run. See [conditional.py](conditional.py) and the [selection results](METRICS.md#choosing-the-checkpoint).

```sh
python "$p/conditional.py" pulses fricatives delivery --measure "$r/data" --data "$r/labels"
python "$p/conditional.py" delivery --measure "$r/data" --data "$r/register" --register
python "$p/conditional.py" pulses --data "$r/labels" --out "$r/pg" --device cuda --steps 5000
python "$p/conditional.py" fricatives --data "$r/labels" --out "$r/pg" --device cuda --steps 20000
python "$p/conditional.py" delivery --data "$r/register" --out "$r/pg" --device cpu \
  --steps 18000 --stop 10000 --strength 1.05 --cast-critic --crps 2.35 --moments .035 --whiten .41 --focus 1.35
python "$p/periods.py" --data "$r/data" --recordings "$r/arctic" --out "$r/periods"
python "$p/conditional.py" phonation --data "$r/periods" --out "$r/pg" --device cpu \
  --steps 22500 --every 2500 --stop 7500 --strength 1.5 --cast-critic --whiten .54 --focus 2.5
```

The router scores 19 delivery features. The delivery generator adds line-level pitch as a twentieth feature, so keep its separate measurements in `register`.

The fifth source learns deviations from a fitted acoustic model. Train that teacher, a second teacher with dilated convolutions and the smaller student first. All three use the same 251 auxiliary readers and adapt to the four character voices. The supervised predictors are deterministic at playback.

```sh
train_filter() {
  python "$p/train.py" --data "$r/data" --readers "$r/readers" --select "$p/readers.txt" \
    --batch 48 --tune 1500 "$@"
}
train_filter --out "$r/wide" --width 160 --kernels 3 3 5 3 9 3 1 --skip .65 --primary 13 \
  --refine 64 --steps 60000 --stop 60000 --lr .002 --lr-tune .00054 --every 2500
train_filter --out "$r/dilated" --width 160 --kernels 3 3 5 3 7 3 1 --skip .62 --primary 8 \
  --refine 72 --shortcut 88 --anchor-dilations 1 2 1 1 --fine-dilations 1 2 3 1 \
  --steps 60000 --stop 32000 --lr .00215 --lr-tune .0005 --every 4000 --beat .128 --motion .072 --ema .997
train_filter --out "$r/student" --width 144 --kernels 3 3 5 3 7 3 1 --skip .62 --primary 8 \
  --refine 72 --shortcut 72 --steps 52000 --stop 28000 --lr .0021 --lr-tune .0005 --every 4000 --motion .04
python "$p/tune.py" --data "$r/data" --source "$r/wide/snapshot-60000.pt" --out "$r/wide.pt"
python "$p/tune.py" --data "$r/data" --source "$r/dilated/snapshot-32000.pt" --out "$r/dilated.pt" --channels .15
python "$p/tune.py" --data "$r/data" --source "$r/student/snapshot-28000.pt" --out "$r/adapted.pt"
python "$p/accents.py" --data "$r/data" --source "$r/wide.pt" --out "$r/gestures"
python "$p/conditional.py" accents --data "$r/gestures" --out "$r/pg" --device cpu \
  --steps 18000 --stop 4000 --strength 1.15 --cast-critic --crps 2.2 --whiten .31 --focus 1.3
```

## Refine the student

Use a sibling `nanoodle-js` checkout or set `NANOODLE_JS` to its path. [Distillation](distill.py) uses whole delivery particles and the corresponding speaker features. The [control table](served.mjs) from the released module has the same SHA-256 as the controls from the two intermediate player builds used in training, `90dd804aae12f2d405c22b3819c7427dc254dfc35921e68d29bf6e05e1331997`. The module hashes recorded by a replay will differ.

```sh
v=vendor/face/voice.mjs
node "$p/served.mjs" "$v" | sha256sum
train_student() {
  python "$p/distill.py" --data "$r/data" --readers "$r/readers" --select "$p/readers.txt" --voice "$v" "$@"
}
train_student --source "$r/adapted.pt" --primary "$r/adapted.pt" --secondary "$r/wide.pt" \
  --quantiles .34 --out "$r/first"
first="$r/first/snapshot-03000.pt"
train_student --source "$first" --primary "$first" --secondary "$r/dilated.pt" \
  --quantiles .28 --beat .052 --transfer 1.23 --recorded 28 --channels .158 --clarity .035 \
  --window .082 --weights .22 .39 .52 .16 --steps 8600 --every 1075 --lr .000081 --out "$r/second"
python "$p/calibrated.py" --source "$r/second/snapshot-04300.pt" --data "$r/data" \
  --batch 144 --limit 94 --out "$r/wt4.pt"
```

The student used to initialize Studio 4 has 144 channels and seven temporal convolutions in its main path. Its cumulative step count is 36,500, from 28,000 base steps, 1,200 adaptation steps and 3,000 then 4,300 steps of distillation. The second pass kept an exponential moving average of 0.993. [Calibration](calibrated.py) compensates for rounding in the int8 layers. The extra teachers, differentiable losses, critics and evaluators are training tools. Only the student is needed to predict the acoustic features for a line.

## Timing, rendering and alternate takes

The following fits are independent of the waveform renderer.

```sh
python "$p/boundaries.py" --data "$r/measured" --alignments "$r/libri/librispeech_alignments.zip" \
  --select "$p/readers.txt" --out "$r/boundary.json"
python "$p/pauses.py" --data "$r/data" --recordings "$r/arctic" --lexicon "$r/cmudict.dict" --out "$r/quiet.json"
python "$p/routing.py" --data "$r/data" --labels "$r/labels" --ridge .004 --out "$r/route0.004.json"
```

During development we also rendered aligned speech with intermediate voices. The following table records the stages for those experiments. The names of the inputs and their hashes are in the model record. The large waveform caches and experimental snapshots are outside this repository. Rebuilding them with a different voice or hardware can change the learned corrections. Reuse the fitted inputs if you need the identical export.

| Stage | Procedure and selection |
| --- | --- |
| Waveform detail | [Align](render_data.py) the wide model to the training recordings. Construct [targets](focus_data.py) from the alignment, phonetic scores and lexicon. Train [focus.py](focus.py) at width 64, 32 phase channels, 36,000 steps, batch 16, window 80. Keep the best development checkpoint. |
| Detail refinement | Run [render_tune.py](render_tune.py) with `--length 80 --steps 16000 --periods 3 7 --feature .14 --score .085`. Compare overlapping spectra and periodic waveform slices with training-only discriminators. Keep step 2,000, calibrate with 256 samples and mix at 0.78. |
| Pulse regularity | Use an alignment with `--profiles`. Run [pulse_control.py](pulse_control.py) with `--contours --detail --deeper --channels 32 --steps 17500`. Step 16,000 predicts how to apply the phonation particles. |
| Vowel choices | Measure [inflection](inflection.py) on the calibrated student. Fit [affinity.py](affinity.py) at width 44 with dilations 1, 1, 2, 4, 2, batch 32 and rate 0.00185. Keep step 2,400 of 2,800. This ranks the generated accent options. |
| Frequency bands | [Pair](revoice.py) a profiled alignment with the player output. Train [band_tune.py](band_tune.py) with `--fine --rotation 1.5 --width 36 --batch 16 --steps 15000 --every 1500 --dilations 1 2 3 6 3 1 --texture .57 --tone .22 --penalty .26 --judge .067 --features .115 --lr .0012`. Keep step 7,500 for the seven-band correction. |
| Readings | [Render](retakes.py) 16 policies on two development models. [Choose](pick_takes.py) using separation, pace and variation across 24 prompts, four voices and four takes. Policy 1 uses variety 0.65, pace 1 and ending 1. A repeatability check used another 12 prompts. |

## Export and verify Studio 3

This command assumes the selected fitted inputs have the names below. Recover the shared settings, including the three network strengths, and the per-voice tuning from the released model record. Those values came from the [development search](METRICS.md). All five generators keep actual prior rows. The acoustic weights and selected inputs are packed for the player.

```sh
python - "$r" <<'PY'
import json, sys
from pathlib import Path
record = json.loads(Path("vendor/face/voice.json").read_bytes())
controls = dict(record["performance"], mix=record["filter"]["render"]["mix"],
                movement=record["particlegan"]["accents"]["movement"],
                ripple=record["particlegan"]["phonation"]["strength"])
for name, values in [("settings", controls), ("tuning", record["tuning"])]:
    (Path(sys.argv[1]) / (name + ".json")).write_text(json.dumps(values) + "\n")
PY
out="$r/export"
python "$p/export_voice.py" --data "$r/data" --labels "$r/labels" \
  --particles "$r/pg" --steps 5000 20000 10000 \
  --filter "$r/wt4.pt" --renderer "$r/focusCal.pt" --strength .78 \
  --selector "$r/route0.004.json" --accents "$r/pg/accents-4000.pt" \
  --phonation "$r/pg/phonation-7500.pt" --fluctuation 1 \
  --connected --reductions of was can the your --pack --pack-sources --compact-words \
  --blend .29 --pitch-range 1.35 --breaks "$r/boundary.json" --pauses "$r/quiet.json" \
  --stability "$r/full32.json" --alternates "$r/takePolicy.json" \
  --subband "$r/subband.json" --affinity "$r/affinity.json" \
  --performance "$r/settings.json" --tuning "$r/tuning.json" --out "$out"
python "$p/verify.py" --data "$r/data" --filter "$r/wt4.pt" --labels "$r/labels" \
  --particles "$r/pg" --delivery-data "$r/register" --accents "$r/pg/accents-4000.pt" \
  --gestures "$r/gestures" --phonation "$r/pg/phonation-7500.pt" --voicing "$r/periods" \
  --voice "$out" --split test --out "$r/particles-test.json"
python "$p/render_check.py" --renderer "$r/focusCal.pt" --voice "$out"
sha256sum "$out/voice.mjs"
```

To re-export without the corpus, point `--data` at a directory containing `words-12000.txt` and replace `--labels` in the export command with `--pulse-profile profile.json`. Use the training fit with the matching `blend`, `pitch_range` and `readout`. Verification against held-out recordings still needs the measurements. The Studio 3 module is 1,184,527 bytes with SHA-256 `14ccdbdf883f98e9be7ceec84d9035a203aff1d680d96d2fcf707f3389a9a87e`. See [particle checks](particles-test.json) and [speech and game checks](METRICS.md).

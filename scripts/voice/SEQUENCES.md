# Eleven ParticleGANs for game speech

A game receives a single [Voice Network](README.md). Its English voice includes five generators for the sound source and performance, five temporal generators for acoustics and rendering, and one spelling generator. Each of the eleven has its own critic and 20,000-row trainable prior during training. A game runs the generators with selected learned rows. It has no critic, optimizer or recordings.

For Studio 5, keep the five temporal acoustic and rendering fits here. Use [the longer spelling fit](DELIVERY.md#pronunciation) and the [learned delivery input](DELIVERY.md#reproduce-the-delivery) for the final export.

## What changed in Studio 4

The five source generators retain their Studio 3 weights. [Sequence](sequence.py) loads the previous convolutions for the remaining six tasks. An eight-dimensional particle is projected into the first layer before the nonlinearity. We share this contribution across frames so that successive frames of one word or line agree. The player caches the resulting bias for each row. It never edits the shared weights.

| Generator | Input to the generator | Observation shown to its critic |
| --- | --- | --- |
| `phones` | English spelling | Counts of each phoneme, using expected starts of runs for unaligned predictions |
| `filter` | Phones, speaker and delivery | Duration and acoustic features of a phone |
| `affinity` | Phone sequence with emphasis and speaker information | Expected gesture embedding at a syllable |
| `render` | Acoustic frames and voice information | Levels and motion across bands of rendered audio |
| `stability` | Pitch and spectral contours | Local controls for vocal regularity |
| `subband` | Spectral bands, motion and voice information | Levels and motion across bands after gain and phase correction |

The critic sees matching context for the real and generated examples. [Training](sequence_train.py) uses ParticleGAN 0.20.1 with `bispf_optimized`, conditional GAN loss, a learned prior, full DualNorm and the library’s update policy. The warm start uses `constraint_geometry_mode="none"` to allow separate rates for the prior and the convolution weights. Along with the adversarial objective and prior regularizer, the generator minimizes a paired task loss and a penalty for drifting from the previous model. All convolutions, their biases, the projection and the prior participate in training. The reference model stays fixed. The [data](sequence_data.py) and [waveform](sequence_audio.py) code define the observations, objectives and deterministic order of the training windows.

The first five generators keep their existing row counts. For each new generator the exporter selects 64 rows from the trained table, quantizes them and their projection to signed bytes and checks for duplicates. It packs the convolutions with the existing weight codec. Some stages use [activation calibration](sequence_calibrate.py), matching layer outputs on training conditions with the selected particles in place. This matters especially for the small waveform corrections.

At playback a stable hash of the spelling picks the spelling row. The spoken line and take pick the other temporal rows. A different take can change phrasing while keeping the character and spelling. Common words and user overrides may bypass spelling. Preference among accents is a discrete decision, so changing a row can leave a line unchanged. Word lists, pause and boundary coefficients, the pulse-to-voice calibration, scheduling and signal processing remain deterministic.

## Rebuild the temporal generators

Start in the website checkout. Follow [training setup](TRAINING.md) for the Python environment, ARCTIC data, CMUdict, training speech measurements and the Studio 3 source models. The six new runs used one CPU thread each and PyTorch 2.13.0. Obtain the exact previous initialization from [the Studio 3 release](https://github.com/nanoodlecom/nanoodle/tree/ef6995d60ff77e33a317599b144f0840ab25d7af/vendor/face). The exporter checks both module digests. A shallow checkout needs that revision in its history.

```sh
p=scripts/voice
r=face-runs/voice
base="$r/studio3"
out="$r/studio4"
mkdir -p "$base"
export PYTHONPATH="$PWD/scripts/face" OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
for f in voice.mjs voice.json phones.mjs phones.json
do
  git show "ef6995d60ff77e33a317599b144f0840ab25d7af:vendor/face/$f" > "$base/$f"
done
```

The commands below assume the following intermediate directories from [the preceding fits](TRAINING.md#timing-rendering-and-alternate-takes). Rebuilding these from other teachers or alignments changes the data. Check `config.data` in the [model record](../../vendor/face/voice.json) before comparing a retrained result. The record also gives the exact recipe, seed, training horizon, checkpoint, row indices and calibration for each stage.

| Directory under `$r` | Contents |
| --- | --- |
| `data` | The four speakers’ aligned phrase arrays |
| `motion-wt` | Syllable and gesture targets for the 144-channel student |
| `render-wide` | Waveform alignment prepared with the wide teacher |
| `ctrlDetail` | Detailed pulse controls measured on a profiled alignment |
| `aligned-q` and `paired-q` | Profiled alignment and corresponding waveforms for band correction |

Use the full scheduled steps even when selecting an earlier checkpoint. Use fresh output directories. The following commands assume `cmudict.dict` is in `$r`.

```sh
python "$p/sequence_train.py" phones --data "$r/cmudict.dict" --batch 128 --steps 27500 --every 2500 --lr .00064 --seed 29 --paired 75 --anchor 5 --amount .02 --prior-lr .14 --critic-lr .004 \
  --base "$base" --out "$r/pg-phones"
python "$p/sequence_train.py" filter --data "$r/data" --batch 24 --steps 3200 --every 400 --paired 12 --anchor 75 \
  --lr .000023 --amount .005 --prior-lr .078 --seed 9 --critic-lr .0025 \
  --base "$base" --out "$r/pg-filter"
python "$p/sequence_train.py" affinity --data "$r/data" --extra "$r/motion-wt" --batch 56 --steps 3000 --every 500 --paired 2 --anchor 65 \
  --lr .000089 --amount .05 --prior-lr .09 --seed 7 --critic-lr .003 \
  --base "$base" --out "$r/pg-affinity"
python "$p/sequence_train.py" render --data "$r/render-wide" --amount .033 --lr .000065 --paired 28 --anchor 35 --prior-lr .095 --seed 2 --critic-lr .0025 \
  --steps 2400 \
  --batch 16 --every 400 \
  --base "$base" --out "$r/pg-render"
python "$p/sequence_train.py" stability --data "$r/ctrlDetail" --batch 80 --steps 4000 --every 500 --paired 22 --anchor 26 \
  --lr .00004 --amount .032 --seed 6 --prior-lr .095 --critic-lr .003 \
  --base "$base" --out "$r/pg-stability"
python "$p/sequence_train.py" subband --data "$r/paired-q" --extra "$r/aligned-q" --amount .11 --lr .000065 --paired 15 --anchor 8 --prior-lr .12 --seed 7 --critic-lr .0035 \
  --steps 2400 \
  --batch 16 --every 400 \
  --base "$base" --out "$r/pg-subband"

python "$p/sequence_calibrate.py" --base "$base" --data "$r/data" --limit 91 \
  --checkpoint "$r/pg-filter/400.pt" --out "$r/filter-calibrated.pt"
python "$p/sequence_calibrate.py" --base "$base" --data "$r/data" --extra "$r/motion-wt" \
  --checkpoint "$r/pg-affinity/1000.pt" --out "$r/affinity-calibrated.pt"
python "$p/sequence_calibrate.py" --base "$base" --data "$r/render-wide" \
  --checkpoint "$r/pg-render/400.pt" --out "$r/render-calibrated.pt"
python "$p/sequence_calibrate.py" --base "$base" --data "$r/ctrlDetail" \
  --checkpoint "$r/pg-stability/2000.pt" --out "$r/stability-calibrated.pt"
python "$p/sequence_calibrate.py" --base "$base" --data "$r/paired-q" --extra "$r/aligned-q" \
  --checkpoint "$r/pg-subband/400.pt" --out "$r/subband-calibrated.pt"
python "$p/sequence_export.py" --base "$base" --out "$out" \
  --phones "$r/pg-phones/27500.pt" \
  --filter "$r/filter-calibrated.pt" \
  --affinity "$r/affinity-calibrated.pt" \
  --render "$r/render-calibrated.pt" \
  --stability "$r/stability-calibrated.pt" \
  --subband "$r/subband-calibrated.pt"
```

## Check the exported player

Use a sibling `nanoodle-js` checkout containing the particle-aware player or set `NANOODLE_JS`. Keep test words for the final evaluation. Omit `--test` in development. Run the source-generator check in [Training](TRAINING.md) with the new filter checkpoint and the new output directory.

```sh
python "$p/sequence_check.py" --base "$base" --model "$out" --data "$r/data" \
  --dictionary "$r/cmudict.dict" --gestures "$r/motion-wt" --controls "$r/ctrlDetail" \
  --renderer "$r/render-wide" --paired "$r/paired-q" --aligned "$r/aligned-q" \
  --batches 64 --test --out "$r/sequence-report.json" \
  --phones "$r/pg-phones/27500.pt" \
  --filter "$r/filter-calibrated.pt" \
  --affinity "$r/affinity-calibrated.pt" \
  --render "$r/render-calibrated.pt" \
  --stability "$r/stability-calibrated.pt" \
  --subband "$r/subband-calibrated.pt"
python "$p/render_check.py" --voice "$out" --renderer "$r/render-calibrated.pt"
```

[Sequence checks](sequence-report.json) re-export each checkpoint, compare PyTorch with the actual JavaScript player, switch rows with the conditioning held fixed, and compare task losses against the original model on development examples. The word test disables dictionary shortcuts. [Source checks](particles-test.json) measure the five source distributions independently. See [speech measurements](METRICS.md) for evaluation of complete lines.

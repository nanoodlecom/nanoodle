# Game networks

[Play Glimmer Reef](../../../examples/game-networks/README.md) to compare Collision, Effects and Steering. A fourth model, [Voice Network](../../voice/README.md), reads the score as you collect pearls. The editor, app player, Game playtests and exported games share the same JavaScript implementation. Each of the three behavior models has a short versioned recipe with the kind, style, strength and seed. A saved game embeds only the requested models.

## What the network controls

Each model samples one 36-number profile with three related styles. Switching styles on a particular seed and event reuses the same sampled profile.

| Node | Styles in order | The 12 numbers per style, in order |
| --- | --- | --- |
| Collision | rubber, stone, gel | Four restitution samples, two friction samples, four squash samples and two recovery times in seconds. The first sample represents zero closing speed and the last represents 320 game units per second or more. |
| Effects | sparks, dust, bloom | Count, cone half-angle, speed, relative speed spread, gravity, horizontal drift, lifetime, relative lifetime spread, size, delay window, tilt and fraction emitted late. |
| Steering | seek, orbit, evade | Gait cycles per second, cruise fraction, look-ahead seconds, turn rate and eight equally spaced heading offsets in radians. |

Geometry, time of impact, separation and impulses come from the contact solver. The game chooses which pairs to test, updates positions and owns the score, damage and win conditions. The steering controller follows one target without pathfinding. These are stylized 2D motion profiles. They have no measured real-world material properties or player histories.

For Effects, the event profile sets the count, launch cone, forces, spread and timing. Each visible spark, dust mote or bloom particle then uses the next learned row of the same ParticleGAN generator, wrapping at the end of the bank. The rank of each control within the burst determines the tilt within a sector, speed, lifetime, size, color and timing. The relative ranges follow the event profile. A particle keeps its controls together, so a row with high speed and short life produces a faster, shorter-lived particle. The player decodes rows lazily and reuses them across styles and events.

## Extending Game

Start with one visible response that several games can reuse. Keep rules such as when to score a point in the game. Use a learned profile where controls vary together, for example the speed, duration and spread of a burst. Compare the distribution and byte cost with a small table before committing to another model.

1. Define the new kind, node, styles and supported control ranges in nanoodle-js. `src/io-specs.mjs` maps Game input names to node types. `src/game-network-settings.mjs` validates the recipe, including values recovered from saved HTML. Keep prompt text, model URLs and executable code out of recipes.
2. Supply a model and a bounded method in `src/game-networks.mjs` and `src/game-behaviors.mjs`. Choose stable event IDs for actor motion and per-impact IDs for bursts. Update the browser declarations and the model's usage example in `src/game-references.mjs`. The playtest tracks method use, so exercise the new behavior in a play.
3. Register the graph inputs, allowed wires, local runner, early validation and JSON output in all three packages. The Python and Rust executors pass recipes to the shared makers page. The trained generator and gameplay method live in JavaScript.
4. Add a preview and settings to the editor and player, a quick-add path to the matching Game input, translated labels, a guide entry and an example. Extend the byte checks and the cross-executor tests to cover invalid inputs, round trips, rewiring a saved game and preserving other connected kinds.

## Training and packing

[examples.py](examples.py) creates original synthetic examples under the repository's [MIT license](../../../LICENSE). For each kind it maps eight independent uniform inputs to a complete profile. NumPy seeds 0 and 1 generate 16,384 training and 4,096 held-out examples respectively. Only the training data sets the means, scales and final calibration.

The CPU runs used Python 3.14.9, ParticleGAN 0.20.1 with `unified_v22`, PyTorch 2.16.0+cpu and NumPy 2.6.0. Each run used seed 0, batch size 256, 6,000 updates and a learned prior of 20,000 particles. The minibatch stream starts at 1000. The generator is an 8 → 48 → 48 → 36 MLP with LeakyReLU (0.2) after each hidden layer. The discriminator takes 36 inputs and returns one score.

[export.py](export.py) selects 512 evenly spaced particles. It folds a mean and covariance adjustment with a 0.01 ridge into the last layer. This recovers variation lost during training. The exporter then quantizes each particle and each weight row to signed 8-bit values with a float32 scale. Biases, training means and training scales stay float32. Each payload takes 11,904 bytes. Each generated JS module, including base64, must fit in 16 KiB. The three modules together take 48,147 bytes. File and payload hashes are recorded in the results below.

Seeds 0–511 use the 512 packed particles directly. Subsequent seeds use a second particle at a bank-specific offset, with weights `sqrt(0.96)` and `0.2`. The two squared weights sum to one. The browser shares up to 64 profiles per connected kind. A WeakMap also keeps the last profile for each live steering actor. Reuse an actor object across ticks to avoid repeated inference in large flocks. Use a stable event number for one moving actor and a new event number for each impact or burst.

## Held-out results

The metric is the median distance from a held-out profile to its nearest available profile, measured as RMS across the 36 standardized controls. Lower is better. The fixed table stores 322 training profiles in the same 11,904 bytes, with one signed byte per control plus means and scales. For context, 512 unquantized training profiles alone would take 73,728 bytes.

| Model and receipt | Mean only | Equal-size table | 512 float profiles | Packed ParticleGAN | Mean ratio of standard deviations to held-out values |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Collision](results/collision.json) | 0.937427 | 0.338558 | 0.309812 | 0.310245 | 0.9928 |
| [Effects](results/effects.json) | 0.966935 | 0.485776 | 0.450457 | 0.455271 | 0.9962 |
| [Steering](results/steering.json) | 0.947639 | 0.402222 | 0.371807 | 0.383528 | 1.0060 |

Across the three runs, median error falls by 8.4%, 6.3% and 4.6% respectively relative to the equal-size table. The larger float table has a small advantage on this metric. Calibrating for spread also gives up some nearest-neighbor accuracy. For example, uncalibrated Effects scored 0.436290 with 86.8% of the held-out spread. The packed model recovers 99.6% of that spread and cuts mean absolute correlation error from 0.0740 to 0.0135. These scores describe coverage on synthetic data. The site and gameplay checks separately test behavior.

## Reproduce

From this directory, choose a clean output folder outside all checkouts. The CPU wheel index below is for Linux. Only load checkpoints from your own runs.

```sh
RUNS="$(mktemp -d)"
python3.14 -m venv "$RUNS/venv"
. "$RUNS/venv/bin/activate"
python -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.16.0
python -m pip install -r requirements.txt
export OMP_NUM_THREADS=1 MKL_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
for kind in collision effects steering; do
  python train.py "$kind" --out "$RUNS"
  python export.py "$kind" --out "$RUNS"
done
```

Use `--resume` with the same run settings to continue from a saved checkpoint. The trainer overwrites its own checkpoint atomically. CPU libraries and versions can change the last bits of a retrained model. Keep the checkpoints, logs and float references outside Git.

Each successful export produces `$RUNS/<kind>/net.mjs`, `results.json` and `reference.f32`. To test a candidate, copy the module to the sibling nanoodle-js checkout at `src/atelier/networks/<kind>.mjs` and the receipt to this directory at `results/<kind>.json`. Follow [the asset update process](../README.md#update-the-models-or-runtime) to regenerate the makers page, synchronize the ports and rebuild the site engine. From the site root run the following checks.

```sh
node scripts/atelier/networks/audit.mjs "$RUNS"
node scripts/atelier/networks/profile.mjs
node scripts/check-game.mjs
node scripts/check-atelier.mjs
node scripts/smoke-atelier-editor.mjs networks
node scripts/smoke-atelier-player.mjs networks networkCards
node scripts/smoke-game.mjs networks
```

Without a path the audit uses the checked-in modules and skips the comparison to Python float references. With a path it checks all 512 × 36 outputs per network against the dequantized Python implementation. It also tests all 10,000 seeds across the nine styles, verifies hashes and enforces the size limits. Steering runs for eight simulated seconds per style and seed, cycling through 30, 60 and 120 frames per second. For 50,000 randomized body pairs, the audit independently minimizes signed distance along each trajectory and bisects to the first contact. It checks separation, the normal, energy, momentum of free pairs and agreement when body order is reversed. [profile.mjs](profile.mjs) measures the exported methods in offline Chromium. It reports time per simulation tick in batches of 24 after a 240-tick warmup. Each actor steers and checks four boxes. A projectile strikes a box and launches a burst every sixth tick. The measurement excludes drawing and frame scheduling.

The browser checks use scripted replies. For the offline player export, set `NANOODLE_SMOKE_ARTIFACTS` to a folder outside the checkout and look under `atelier-player/`.

Treat changes to published weights as a new release. Preserve existing recipes and obtain explicit owner approval before publishing weights, as described in [CONTRIBUTING](../../../CONTRIBUTING.md#client-helper-networks).

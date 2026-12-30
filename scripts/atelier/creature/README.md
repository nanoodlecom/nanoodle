# Creature Breeder

Pick a family and a seed, then run the card. **Model** gives Game an animated GLB. **Image** is a portrait and **Sheet** shows the front, both sides and the back. **DNA** saves the exact traits needed for breeding. **Plan** saves the settings that Art Director can edit with Patchling.

| Family | What to look for |
| --- | --- |
| Grove | A moss fawn with branching antlers, a berry and leaf-shaped ears |
| Reef | A gilled dragon with a glowing lure and a forked fin |
| Ember | A fire drake with horns, wings and a flame tail |
| Frost | A snow hare with long ears and a puffball tail |
| Dusk | A bat-cat with a crescent, a star and folding wings |
| Storm | A thunder fox with a lightning mark and a brush tail |

## Make a hybrid

Connect a Frost hare’s DNA to **Parent A DNA** and a Storm fox’s DNA to **Parent B DNA** on a third card. Try this plan on the child.

```json
{
  "family": "storm",
  "seed": 23,
  "blend": 50,
  "mutation": 0,
  "ears": 50
}
```

The **Parent B (%)** field sets the blend. At 50%, seed 23 takes the fox’s body and tail and the hare’s ears and crown. Try seed 24 to change which parent supplies each feature. The coat follows the shorter path around the hue wheel. **Accent color** sets the coat directly, and a connected **Palette image** takes priority over that color.

**Mutation** introduces another creature from the selected family. At 100% it becomes the entire child. **Ear length** starts at 50% to keep the inherited size. To replay a parent unchanged, connect only its DNA, set mutation to 0%, leave ear length at 50% and clear both color inputs. Breeding stays local. A plan sent to Art Director excludes the parents and the palette image.

The GLB faces +Z with Y up. **Idle** and **Run** loop. Move the actor forward at the speed given in **Report** during Run. **Jump** includes its own vertical displacement. Start a Spell Forge effect at the Cast release time in the report. The head, eyes, brows and smile are separate parts for Face Rig.

## What is learned

[The training script](train.py) defines a distribution of original, synthetic creature designs. Shared influences such as build, age and energy correlate limb length, cheek width, coloration and motion. Each batch draws 384 fresh examples. No pictures, audio, third-party assets or captured movements enter this data. The rules, data and weights use the [project’s MIT license](../../../LICENSE).

[ParticleGAN](https://github.com/HyperGAN/ParticleGAN) 0.20.1 trained a 20,000-particle prior and a generator together using the published `unified_v22` recipe for 8,000 steps at seed 0. A 24-dimensional latent passes through two 96-unit LeakyReLU layers. The 32 outputs are two hue coordinates, 24 additional traits and six family scores. The renderer sculpts the meshes and calculates the clips procedurally from those traits. The network does not emit vertices or frames.

[Export](export.py) quantizes each row of the weight matrices and the learned prior to signed bytes, with separate float32 scales and float32 biases. The exporter keeps 256 distinct rows per family. First it checks the family scores, hue and range. Then it matches one central design and 255 additional design draws, considering both trait distance and distance from the family center. The second term avoids over-selecting near-average forms. Each row remains an actual learned particle.

With mutation at zero, seeds 1–256 use those rows directly. Other seeds mix in a second generated form from the same family. Parents pass down a fixed-length record of expressed traits. The same record appears in `asset.extras.nanoodleCreature` in the GLB. It contains no prompt, picture, code or ancestry tree.

## Measurements

[Results](results.json) records file sizes, SHA-256 checksums and the synthetic evaluation. For each of 8,192 fresh designs, the exporter measures root mean square distance over the 26 continuous outputs to the nearest of 256 quantized generator outputs in that family. The two comparison sets use the mean of a separate batch of family designs and 256 direct draws from the same rules. Smaller medians indicate closer coverage in this feature space. These scores cover the selected rows before color conversion, user edits or breeding. They do not measure artistic quality.

| Family | Trained rows | Family mean | 256 direct draws | Relative spread |
| --- | ---: | ---: | ---: | ---: |
| Grove | 0.435 | 0.655 | 0.492 | 80.3% |
| Reef | 0.418 | 0.632 | 0.474 | 77.7% |
| Ember | 0.440 | 0.655 | 0.496 | 78.1% |
| Frost | 0.407 | 0.624 | 0.465 | 81.2% |
| Dusk | 0.429 | 0.657 | 0.491 | 80.5% |
| Storm | 0.421 | 0.632 | 0.475 | 81.0% |

Relative spread compares the root mean square of the 26 per-trait standard deviations to that of the evaluation set. The selected rows cover less variation than fresh draws. Quantization changed the 32 outputs by 0.00759 RMS compared with the full-precision checkpoint. Across the selected rows, the largest absolute difference between JavaScript inference and the quantized PyTorch reference was 9.54 × 10⁻⁷.

The generator and selected rows occupy 59,392 bytes. The generated JavaScript module is 79,505 bytes. [The audit](audit.mjs) enforces an 81,000-byte ceiling, verifies the file and payload hashes and checks all 1,536 retained rows. It tests every pair of families, ancestry over 300 generations, 10,000 distinct DNA records with default settings, and exact byte replay of the first model.

For all six families and six hybrids, the audit loads the GLBs with the Game reader and fits their faces using the measured Face Rig proposal locally. The 12 files contained 18,164 to 24,390 triangles each and passed Khronos glTF Validator without errors or warnings. Sampling every animation key and midpoint gave 3,560 poses, exactly matching endpoints on both loops and at most 1.41 mm of planted paw drift at the reported Run speeds. The check also exercises two extreme short-legged hybrids to catch tails dipping through the floor during Cast. These samples do not exhaust every possible combination.

## Reproduce the run

Start in the website checkout with `nanoodle-js` beside it. Set `NANOODLE_JS` to that checkout’s full path if needed. The reference run used Python 3.12.16, PyTorch 2.13.0 with CUDA 13.0 and an RTX A6000. A new run can differ with hardware and software versions.

```sh
python3.12 -m venv .venv-creature
. .venv-creature/bin/activate
python -m pip install -r scripts/atelier/creature/requirements.txt
export OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=2
python -u scripts/atelier/creature/train.py --out ../creature-runs
python scripts/atelier/creature/export.py --out ../creature-runs
```

The trainer writes a checkpoint every 2,000 steps. To stop after a shorter interval, add `--stop 10` to a fresh run and replace it with `--resume` to continue. Load only your own checkpoints. Keep raw checkpoints, reference arrays, GLBs and logs outside the repository.

On a working branch, test a new export by copying `net.mjs` to `nanoodle-js/src/atelier/creature/` and its `results.json` to this directory. Run the following check to compare every JavaScript output to the exported PyTorch reference and write sample GLBs for inspection. Omit the path to test the installed generator without a reference file.

```sh
node scripts/atelier/creature/audit.mjs ../creature-runs
```

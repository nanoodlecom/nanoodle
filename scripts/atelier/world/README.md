# Living Worlds

Choose a biome and a seed, then run the card. **Model** gives Game a self-contained animated GLB. **Image** is an island portrait. **Sheet** shows the front, right, back and overhead views. **Map** is a JSON grid for movement. **Plan** saves the exact settings, including any accent sampled locally from a palette image. **Report** counts the buildings and vegetation.

Try this plan for a hillside shrine.

```json
{
  "biome": "sakura",
  "seed": 31,
  "relief": 55,
  "forest": 80,
  "village": 30,
  "river": 80,
  "color": "#c85a32"
}
```

Keep the seed and change the biome to explore related islands. A meadow has a working windmill, alpine has a clock tower, sakura has a pagoda with swinging lanterns, ember has a sun forge, lagoon has a lighthouse and frost has an aurora beacon. The seed runs from 0 to 9999. Relief, forest, village and river take whole numbers from 0 to 100. They start at 55. Turning forest to zero clears the trees or crystals. Turning village to zero removes the settlement. A bridge appears when both village and river are above zero. An optional hex color tints small features such as roofs and sails.

The local generator makes the GLB without a model request. To have Art Director edit the plan, choose Living Worlds as its target and connect its **Plan** output to the island's **Plan** input.

## Using the island in Game

Play the eight-second **Breeze** loop for the animated water, flock and moving landmark. Use the map wire or read `model.json.asset.extras.nanoodleWorld.map` on the loaded kit3d model. The same extras object records the plan, version and primary particle index.

The map uses metres with Y up. Column 0, row 0 starts at X = −6, Z = −4.25. Columns increase toward +X and rows toward +Z. The 35 rows each have 49 samples, 0.25 m apart. Heights are rounded to centimetres. For a character whose feet are at its origin, this gives the approximate standing position in island space.

```js
function floorPoint(map, column, row) {
  const tile = map.tiles[row]?.[column];
  if (tile !== "." && tile !== "=") return null;
  return [
    map.origin[0] + column * map.step,
    map.heights[row][column] / 100,
    map.origin[1] + row * map.step,
  ];
}
```

The key distinguishes ground (`.`), bridge centreline (`=`), sea (`~`), river (`r`), building (`H`), tree or crystal (`T`) and steep ground, rock or rails (`^`). Each walkable ground sample uses the same triangle and diagonal as the GLB. The bridge samples its arched deck. `bridge` is its centre or null, `buildings` gives names and base positions and `river` follows the channel downstream. These landmarks use [x, y, z] in metres.

The grid helps choose paths for small characters. Check neighbouring tiles and height differences when navigating. Separate clearings can be disconnected. The grid omits details such as overhanging branches, steps and gaps between planks.

## What is learned

[Training](train.py) samples 65,536 original island profiles from a distribution written for this card. Shared rainfall, altitude, wind and width affect four paths of seven samples each. These paths trace the west and east coasts, the stream and the skyline. The seven remaining outputs control upper and lower elevation, forest and village density, discharge, roughness and the offshore contour. The [MIT license](../../../LICENSE) covers the training profiles, scripts and model data. No external datasets, pictures, game assets, audio or generated artwork were used as training examples.

ParticleGAN 0.20.1 trained a generator and 20,000 learned particles together using the `unified_v22` recipe, seed 0, batch size 384 and 9,000 updates. A 16-dimensional latent passes through two 96-unit LeakyReLU layers with negative slope 0.2 to produce 35 numbers. Training samples come from the fixed profile set with replacement.

[Export](export.py) retains the first 2,048 particle rows and packs each matrix row as signed bytes with one float32 scale. Biases stay in float32. The raw generator tends to understate the range of the controls. To restore variation, the exporter fits one affine transform per output to match the training set's mean and standard deviation before clipping to [−1, 1]. The fit uses only the training set and the packed generator's 2,048 direct outputs.

Seeds 0–2047 visit the learned rows in a fixed permutation. Later seeds combine two latent rows before running the network. Their weights are √0.96 and 0.2. The index of the second row changes every 2,048 seeds. A deterministic renderer interpolates the paths, builds the cliffs and stream, finds sites for buildings, plants the forest and adds the animated details. The renderer supplies the architecture, palettes, geometry and movement.

## Rebuild

Start in the website checkout with a sibling `nanoodle-js` checkout. Set `NANOODLE_JS` to its absolute path if elsewhere. The reference environment used Python 3.12.16, PyTorch 2.13.0 with CUDA 13.0, an NVIDIA RTX A6000 and Node.js 24.24.0. Training results may vary by hardware or software version.

```sh
python3.12 -m venv .venv-world
. .venv-world/bin/activate
python -m pip install -r scripts/atelier/world/requirements.txt
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
export NANOODLE_JS="${NANOODLE_JS:-$PWD/../nanoodle-js}"
run=../world-runs
python -u scripts/atelier/world/train.py --out "$run"
cp "$NANOODLE_JS/src/atelier/world/profile.mjs" "$run/"
python scripts/atelier/world/export.py --out "$run" --destination "$run"
```

The trainer saves a checkpoint every 1,500 updates. To stop early, add `--stop 10` to a fresh run and replace it with `--resume` to continue. Keep checkpoints outside the repository and load only those you made. The exporter checks the actual JavaScript decoder against packed PyTorch outputs for all 10,000 seeds.

On a working branch, copy the generated `net.mjs` into `nanoodle-js/src/atelier/world/` and `results.json` into this directory when testing a new export. Run the following commands against the installed files.

```sh
node scripts/atelier/world/audit.mjs
node scripts/atelier/world/audit.mjs --wide
```

[The audit](audit.mjs) verifies the module and payload hashes and size ceilings, raw and calibrated profile hashes, distinctness across all 10,000 seeds, replay, movement and loop closure in kit3d. It independently rasterizes the GLB terrain to check the map. The wide check adds 300 combinations of biomes and controls to the 19 detailed scenes. For an optional external validation pass set `GLTF_VALIDATOR_MODULE` to the absolute path of a local gltf-validator installation's `module.mjs` before running either command.

The optional sealed-page check compares a GLB per biome against the offline page used by the Python and Rust executors. Rebuild that page after changing the generator. Use the project Playwright setup or set `PLAYWRIGHT_MODULE` to Playwright's entry module and `NANOODLE_CHROME` to your Chromium executable.

```sh
(cd "$NANOODLE_JS" && node scripts/makers-page.mjs)
node scripts/atelier/world/audit.mjs --sealed
```

## Reading the measurements

[Results](results.json) records sizes, SHA-256 hashes, quantization errors, decoder parity and distribution checks. Profile hashes use round-to-nearest at five decimal places, with ties toward positive infinity, stored as little-endian signed 32-bit integers.

Each comparison uses 2,048 synthetic profiles from seed 2 as the reference. Mean and standard deviation errors average the absolute differences over the 35 coordinates. Covariance error is the root mean square difference between covariance matrices. Sliced Wasserstein distance averages the one-dimensional Wasserstein-1 distance over 512 unit directions generated at seed 350. Smaller values mean closer agreement with the synthetic distribution. These are development checks of control values. They do not measure the quality of the artwork.

The independent sample comes from seed 1 of the same training law. The shuffled baseline permutes each calibrated coordinate independently at seed 1234, preserving its marginal distribution while breaking spatial relationships. The mixed-seed panel samples the full range using `(i * 4771) % 10000` for i from 0 to 2047.

| Source | Mean error | Standard deviation error | Covariance error | Sliced Wasserstein-1 |
| --- | ---: | ---: | ---: | ---: |
| Independent sample | 0.0160 | 0.0057 | 0.0100 | 0.0224 |
| All-zero profile | 0.0116 | 0.5892 | 0.1092 | 0.4733 |
| Shuffled attributes | 0.0119 | 0.0059 | 0.0925 | 0.0704 |
| Raw packed generator | 0.0168 | 0.1597 | 0.0347 | 0.1333 |
| Calibrated direct rows | 0.0119 | 0.0059 | 0.0693 | 0.0595 |
| Sample across all seed ranges | 0.0155 | 0.0079 | 0.0752 | 0.0633 |

The generated module is 81,159 bytes. Its decoded data take 57,168 bytes. The audit enforces limits of 82,000 and 58,000 bytes respectively. Across all 10,000 seeds the largest absolute difference between the JavaScript and packed PyTorch outputs was 9.1 × 10⁻⁷. The mean absolute error from int8 quantization on the direct rows was 0.0042. Range calibration clipped 2.7% of the direct outputs.

Module SHA-256 `8e33469608e03fef51753c4c9a22db03afd765eaa3659596a93865aea07dd644`

Calibration brought the spread of each channel closer to the reference and lowered sliced Wasserstein distance. Its covariance error increased relative to the raw network. Both the direct and mixed-seed panels preserved more of the cross-channel structure than independently shuffling the coordinates. Independent draws from the authored training law remained closer by both measures.

# Spell Forge

Choose a spell, pick a seed and run the card. The first picture is the middle of the loop at 768 × 768. For animation, connect **sheet** and **layout** together to Animate 2D. The PNG sheet is one row of 256 × 256 transparent frames. The layout carries the playback timing and also travels inside the PNG for use in Game. Aim for 16–24 frames over two seconds to keep small details moving.

A portal with 20% lightning has little forks racing around its rim. Raise the blend past 50% to let a bolt cross the center. Try a fireball with 48% void for a dark core in the flying projectile, or pair a portal with frost to put a snowflake inside the gate. The first spell shapes the effect. The second sits in it, taking over completely at 100%.

A picture on **Palette image** supplies a swatch that overrides the accent color. The renderer derives lighter edges and deep shadows from the swatch. The **plan** output includes the resulting color and can replay the same design without the picture.

## Where the motion comes from

The [training script](train.py) defines eight ways to move, independently of the eight spell shapes. Some favor thin rays and precise spacing. Others use broad sweeps, irregular edges or tightly grouped sparks. Each training example combines two of these styles with variation in 16 design controls. It also contains 12 time samples each of expansion, rotation, brightness and outward travel. The curves share a pulse around the middle of the loop, with the outgoing wave following the light.

Training used 16,384 original synthetic examples from this script. The generator, examples, renderer and model data are covered by the [project's MIT license](../../../LICENSE). No scraped images, audio, game assets or third-party art went into this set. [ParticleGAN](https://github.com/HyperGAN/ParticleGAN) 0.20.1 is a training dependency. The runtime uses the exported generator and a Canvas 2D renderer.

The generator maps 12 latent coordinates through two 80-unit LeakyReLU layers to 64 numbers. ParticleGAN's `unified_v22` recipe trained the generator and 20,000 particles together at seed 0 in batches of 256. [Export](export.py) takes 512 evenly spaced rows in table order. The three weight matrices and the rows use signed bytes with a separate float32 scale per row. Biases and output scales stay in float32. [Results](results.json) records the exact file and payload checksums, sizes and measurements.

At runtime, seeds 0–511 use those rows directly. The other seeds move a fifth of the way toward a second row before generation. The browser samples the network once per effect and interpolates the four curves as cyclic cubic splines. The renderer supplies the motifs and draws the actual pixels. The seed also positions small details such as stars and sparks. Art Director can edit the settings with Patchling. Ordinary rendering needs no model request.

## Rebuild

Start in the website checkout with a sibling `nanoodle-js` checkout. Set `NANOODLE_JS` to its full path if it is somewhere else. The reference run used Python 3.12 and an NVIDIA RTX A6000. The weights can vary across devices and software versions.

```sh
python3.12 -m venv .venv-spell
. .venv-spell/bin/activate
python -m pip install -r scripts/atelier/spell/requirements.txt
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python -u scripts/atelier/spell/train.py --out ../spell-runs
python scripts/atelier/spell/export.py --out ../spell-runs
```

For a short pause and resume check, train with `--device cpu --steps 21` and repeat in a separate directory with `--stop 10`, then replace `--stop 10` with `--resume`. Compare both exported `net.mjs` files. Intermediate checkpoints are saved every 1,500 updates. Only load the checkpoints you made. Keep checkpoints and `reference.f32` outside the repository.

To test a new generator on a working branch, copy the exported `net.mjs` into `nanoodle-js/src/atelier/spell/` and its `results.json` into this directory. Use the project's external Playwright installation and Chromium. `PLAYWRIGHT_MODULE` can point to Playwright's `index.mjs` and `NANOODLE_CHROME` to the browser executable.

```sh
node scripts/atelier/spell/audit.mjs ../spell-runs
```

Omit the last argument to check the installed model without the PyTorch reference. Set `SPELL_BROWSER=firefox` or `SPELL_BROWSER=webkit` for other Playwright engines. Use `SPELL_EXECUTABLE` to override the selected browser's path. The audit compares all 512 direct rows with the packed PyTorch outputs when a reference is supplied. It checks all 10,000 seeds for finite, distinct control vectors, then renders 25 plans. It tests the transparent perimeter, loop closure, activity, coverage and whether swapping only the learned motion score changes the pixels. It also compares all eight spells with the same spell reached by blending to 100%. The maker renders the 24-frame turquoise portal twice to check PNG dimensions and replay within the same browser. Antialiasing can differ across browsers.

## Reading the measurements

The 6,000-step checkpoint packs into 22,976 bytes. The generated JavaScript file takes 30,806 bytes of its 32 KiB budget. The table gives the results of this exact export.

| Comparison set | Median nearest RMS | Mean absolute correlation error | Mean absolute change between knots |
| --- | ---: | ---: | ---: |
| Training mean | 0.290903 | — | — |
| First 512 training examples | 0.165937 | 0.029755 | 0.222411 |
| 512 exported ParticleGAN samples | 0.145358 | 0.078274 | 0.214303 |

The generated set came closer to a typical held-out example. The training subset captured correlations more accurately. The generated designs also varied less across the 16 static controls, with a mean standard deviation of 0.4103 versus 0.4863 in training. All 512 exported samples placed the peak of the glow curve within one knot of the middle frame.

The exporter takes 2,048 further synthetic samples from the same distribution. For each it measures root mean square distance over 64 channels to the nearest member of each comparison set. The reported value is the median. The comparison sets are the training mean, the first 512 training samples and 512 packed generator outputs. Smaller distances mean closer coverage of those synthetic controls. They say little about how a player will judge the art.

To check relationships across the whole batch, the exporter also compares each 64 × 64 Pearson correlation matrix with the held-out matrix. It measures how much the four curves move between adjacent samples, including the seam, and counts how often the brightest knot falls within one sample of halfway. The packing errors compare model outputs before clamping. The JavaScript parity check compares them after clamping.

# Reproduce the motion catalog

These developer scripts train the [browser weights](../../vendor/humanoid/README.md) and generate the [example character and workflows](../../examples/humanoid/README.md). They are separate from the browser runtime. For a character you can use today, the supplied rig and the checked-in weights are sufficient.

For Local Skeleton’s small Patchling model, use the [fit training instructions](compact/README.md).
The fitter reads measured positions and text. The three motion networks below learn from motion capture.

## Train locally

Run from the root of the website checkout. For export install Node.js 24 and use the matching `nanoodle-js` checkout next to this one, or set `NANOODLE_JS` to its location. The last step plays candidate tracks on the saved rig without opening a browser. The reference run used Linux, Python 3.12, PyTorch 2.13.0+cu130 and one RTX A6000. Use a PyTorch wheel suited to the machine. The trainer accepts `--device cpu`. The three 7,000-step runs used about 62 minutes of combined training time on a shared GPU. Hardware, scheduling and linear algebra libraries can affect elapsed time and results.

```sh
python3.12 -m venv .venv-motion
. .venv-motion/bin/activate
python -m pip install -r scripts/humanoid/requirements.txt
export OPENBLAS_NUM_THREADS=2
export OMP_NUM_THREADS=2
python scripts/humanoid/windows.py --fetch
python scripts/humanoid/train.py travel
python scripts/humanoid/train.py action --pack --latent 48 --width 160 --batch 256
python scripts/humanoid/train.py gesture --pack --latent 32 --width 112 --batch 256
python scripts/humanoid/export.py
```

The export above uses the included Bracken rig. Repeat `--check-on path/to/rig.glb` to test picks on additional Skeleton outputs. For example, run `python scripts/humanoid/export.py --check-on sorrel-skeleton.glb --check-on scout-skeleton.glb` after fitting two other characters. Each motion has to pass on every rig, so start with neutral poses that allow arms and legs to move freely. The bundled export used eight extra rigs (a high-resolution Bracken, six single-view reconstructions and Sorrel). Rebuilding without those files can change the selected takes even when the weights match. The browser does not need these extra rigs.

Only the first command with `--fetch` in the data pipeline uses the network. It calls `curl` for the 201 pinned skeletons in [the manifest](../../vendor/humanoid/SOURCES.json), checking their SHA-256 hashes. The files stay in `humanoid-runs/data`. Omit `--fetch` on a machine that already has the files. To change the working directory for a run use `--out DIR` on the three stages and `--data DIR/data` on the window builder.

Each model saves the generator, learned particles, trainer and random streams at 2,000-step intervals and at the end. To test a short resume, add `--stop 50` to a training command, then repeat the same command with `--resume` in place of `--stop 50`. Keep the data, configuration, device and versions the same. Only load checkpoints you created. Keep checkpoints and raw motion files outside the shipped assets.

## How the experiment works

1. Read 60 Hz skeleton tracks and solve world transforms. Segment complete actions or cycles. Partition by source trial before fitting any statistics. Give each move equal weight in its group. A training cut gets four time-shifted copies. Mirroring keeps the support-foot labels consistent.
2. Rotate into the starting heading and sample 32 frames. Keep 16 direction vectors, root sway and lift, and three foot features. The latter distinguish left and right clearance and relative support. Remove linear travel. Wrap the cycle boundaries for loops.
3. Fit a weighted principal component basis on training windows only. It retained 95.4% of weighted variance for travel, 98.2% for action and 97.4% for gesture. Use ParticleGAN’s `unified_v22` recipe, a 20,000-particle prior, two LeakyReLU hidden layers and seed zero. Travel uses one distribution, with a 16-dimensional latent, width 96 and rank 48. Action and gesture use a joint real sample with one independently selected window per class. Their last layers have ten rank-64 outputs and six rank-48 outputs respectively. This keeps rare actions in every batch.
4. Quantize the generator and decoder, then screen about 20,000 candidate sequences per group. Require the nearest original training window to agree with the label and the requested head. Rank by motion strength, range, direction quality and label-specific checks. Keep the best playable first take. Add distinct takes that reduce the mean distance to the same-label training windows. Weight the reduction by 18 for travel and action and 3 for the smaller gesture set. The larger weight made many of the top gesture candidates turn too fast or cross their ankles. No held-out motion participates in ranking. The development comparison informed the choice of ranking method.
5. [Screen candidates](screen.mjs) in the actual Game player on Bracken and each additional rig. Require left and right ankles and toes to stay apart. Limit consecutive joint rotations to 36° and consecutive changes in joint displacement to 6% of body height per key squared. Require a stride of at least 9% in the intended direction for moving cycles. Require a jump to lift the hips by at least 10% of standing height, a kick to reach 30% with an ankle and a punch or jab to reach 24% forward with the right hand. Only after selection, measure held-out coverage. The exported arrays contain the selected latent rows, so each new rig uses the same repeatable performances.
6. The JavaScript runtime selects one output, expands its code, smooths the directions and solves the two legs against the fitted shoe geometry. It also measures the torso, head, ears, legs, forearms and hands. Small shoulder and elbow rotations help keep the arms clear as the body moves. The solver smooths these changes in time and allows more space between fast-moving surfaces. It writes translation and quaternion channels to the GLB. Root travel is stored separately for the game. The player can play one clip, switch clips or blend between them.

The first travel experiment without a support channel sometimes reversed Walk. Contact-aware retargeting corrected its travel direction. The original single-output action model left only two eligible Dodge candidates. Packing actions together during training filled all eight slots for every action. The six gesture classes are the smallest group and have much less independent test coverage.

## Verify or replace a build

With a matching `nanoodle-js` checkout next to this one, or `NANOODLE_JS` pointing to it, the following command verifies payload hashes and deforms every vertex at every key on the example rig.

```sh
node scripts/humanoid/audit.mjs
```

To evaluate your own export against the browser, use a working branch. Copy `humanoid-runs/net.mjs` and `humanoid-runs/results.json` into `vendor/humanoid/`. Run `node scripts/page-assets.mjs ../nanoodle` in nanoodle-js. Then, from this checkout, run the numerical and geometric audit.

```sh
node scripts/humanoid/audit.mjs humanoid-runs > humanoid-runs/audit.json
```

This also compares all JS-generated values with the Python `*-served.npy` arrays. A maximum absolute error above 0.00001 fails verification. Review the measurements and the motion previews before updating the reference audit. After adopting a build, regenerate the makers page, sync the conformance kit and regenerate the website engine as described in nanoodle-js.

## Rebuild the example and offline demo

The unlabelled, unrigged example uses a procedural surface, independent accessories and vertex colors. Recreate it with `python scripts/humanoid/goblin.py --compact bracken.glb`. Omit `--compact` for a denser mesh. Run the mesh through Skeleton to get a new fit. The saved example used one Patchling edit with a local Qwen3-VL-8B-Instruct vision model. The selected model can change the fit.

To make two self-contained HTML files and three GLBs, put `esbuild` on PATH or set `ESBUILD`. Supply Node.js 24, Playwright and a WebGL 2 browser to run the checks. The optional environment variables `NANOODLE_PLAYWRIGHT` and `NANOODLE_CHROMIUM` work as in `scripts/smoke-game.mjs`.

```sh
node scripts/humanoid/demo/build.mjs examples/humanoid/bracken-skeleton.glb humanoid-runs/demo
node scripts/humanoid/demo/check.mjs humanoid-runs/demo
node scripts/humanoid/demo/check-texture.mjs
node scripts/humanoid/demo/check-fit.mjs humanoid-runs/demo
node scripts/smoke-game.mjs goblin
node scripts/smoke-game.mjs humanoid
```

To bundle more characters, pass one or more additional unanimated Skeleton GLBs after the output folder. Studio takes their names from the filenames. For example, add `Sorrel-Skeleton.glb` to the build command. The character selector above the current move switches between saved fits. Anyone who receives the HTML file can extract all bundled rigs. A downloaded game includes only the character you played.

**Download → All 8 takes** saves 192 clips at the selected speed. The Moveset card uses the same exporter when you pick **All** and **All 8 takes**. In a workflow set `take` to `0` for all the variations of the selected moves. The default remains take 1. The game uses only the selected take at game speed.

Set `NANOODLE_TEST_BROWSER=firefox` or `NANOODLE_TEST_BROWSER=webkit` to repeat the demo and editor tests with those Playwright browsers. Their executable overrides are `NANOODLE_FIREFOX` and `NANOODLE_WEBKIT`.

The main demo test blocks the network. It checks touch and keyboard play, frozen-frame stability, all eight takes in the game, mobile sizes, clip and GLB downloads, and rig import. The fitter test runs a short-lived chat fixture on loopback. It covers file validation, cancellation, a rejected Patchling edit, notes, vision input, saving, animation and small screens. The editor smoke tests use scripted chat responses. Bramble Run is an original Game kit example, supplied as HTML. New Game runs generate their own games.

## Fit a standing character with a local model

**Load rig** accepts a saved Skeleton GLB. Loading the supplied rig, trying takes, playing and exporting all work without a server. **Fit GLB** is optional and needs a local chat model for each fit.

Start an OpenAI-compatible chat server listening on `127.0.0.1` on the same computer as the browser. It must accept browser requests from a downloaded file, support `POST /v1/chat/completions` and return a message with a unified diff. The studio sends no credentials. For example, with llama.cpp and a matching local vision checkpoint and projector, run

```sh
llama-server --host 127.0.0.1 --port 8080 --alias qwen-local \
  -m /path/to/vision-model.gguf --mmproj /path/to/matching-projector.gguf \
  --ctx-size 8192
```

Open **Fit GLB** in Motion Studio. Try the built-in Bracken mesh or choose a standing GLB. Match the model name and port to your server. The reference run used Qwen3-VL-8B-Instruct with a Q4_K_M model and F16 projector. For a text-only model, clear **Include four views**. Select **Fit skeleton**. If the browser asks to access the local network, allow it only for a server you trust.

Each fit sends the measurements, any notes and optionally one sheet of four views to that local endpoint. The GLB stays in the browser. Patchling applies the returned joint plan. There is no additional model call to fix a bad reply. Check the front and side views, then **Save rig** or **Animate**. To correct a joint, use **Edit notes** and run a new fit. A server running on another computer cannot be reached through this dialog.

## Export every performance for one character

Use a fresh Skeleton output without clips. The export runs on the CPU and needs no chat key, browser or training environment.

```sh
node scripts/humanoid/demo/all-takes.mjs examples/humanoid/bracken-skeleton.glb humanoid-runs/catalog
```

For a game that expects stable names, choose one of the eight `Take-*.glb` files. `All-Takes.glb` contains every performance on the same skin. It keeps names like `Walk` for the first take and adds a space and a number for the others, such as `Walk 2`. The script checks all 192 clips against the individual files in Game’s player.

`catalog.json` lists names, durations, loop flags, character height and movement vectors. Each stride is the displacement over one repetition in the character's local XYZ frame. Velocity is the same vector per second at 1×. The forward axis is +Z. Rotate to world space and scale by the actor's size and playback rate. The Game node can read this information from the GLB directly.

## Check the feet in Game

The six moving loops store an estimated displacement per cycle. When the network puts weight on one foot, the runtime gives that foot more influence over the estimate. It adds up to 4.5% of leg length under a swinging shoe for walking gaits. Running keeps its original flight and swing heights. This helps a short character clear big boots without pulling either leg longer.

Use the export above to measure shoe movement with the actor stationary and then with the player applying the saved stride. To compare two builds instead, give the command both GLBs in order. Use the same rig, geometry, clips and timings in both files.

```sh
node scripts/humanoid/contact.mjs humanoid-runs/catalog/All-Takes.glb
node scripts/humanoid/boots.mjs humanoid-runs/catalog/All-Takes.glb
```

The contact script skins both shoes in Game at the 32 stored keys and 31 halfway points. For every pair of successive samples it follows one shoe vertex through the interval. `near` counts each foot within 1% of standing height above or below the floor at both ends. `same` requires the same vertex on the same foot in both versions, at both ends, within 0.5%. `tight` repeats that comparison at 0.25%. Speeds measure horizontal drift in body heights per second. The averages weight each contact interval equally. A lower speed indicates less sliding. Check the counts too, as lifting a foot can remove contacts from the measurement. This measures proximity to the ground, without measuring load or checking body collisions.

The second command looks for triangles on opposite boots that pass through each other in Game. It uses the same 63 times per clip. Each retained triangle has at least half of the weight on that foot or toe at each vertex. A bounding box tree prunes disjoint pairs. The remaining test checks edge segments against the interior of the opposite triangle. It excludes coplanar contacts and boundary touches. Each reported row gives the clip, number of affected samples, largest count of intersecting triangle pairs and the first sample with that count. Divide the sample index by 62 to locate the pose in the clip. Check the result in the player.

## Check hand placement in Game

On a figure with very long fingers, check the wrist at the base of the palm. Skeleton looks for a widening and then a narrowing on both hands and offers that measurement to Patchling. The edit determines the fit. If a hand comes out too low, describe the cuff in the fitting notes. Wrist height is measured up from the soles. Reach is measured from the center of the body to one wrist. A new fit makes a new request.

For a hanging arm, the binder follows a connected glove below the usual wrist region when that part of the surface stays separate from the trunk and feet. Small gaps matter. A hand fused to a thigh can still deform badly. The hand moves as a unit, including the fingers. Moveset estimates clearance from the actual glove and retries an abrupt arm turn with more smoothing. The contact check below tests the resulting mesh.

```sh
node scripts/humanoid/arms.mjs humanoid-runs/catalog/All-Takes.glb
```

A big head, protruding ears or a belt can get in the way of a human arm swing. This offline test measures the actual posed triangles at the same 63 times as the boot test. It checks each lower arm, including the hand, against the other lower arm, head and neck, torso and legs. A triangle belongs to a group when all three vertices have at least half their skin weight on that group. The report lists the groups in order, then the pairs that were tested. Each row identifies a clip, a pair of group indices, the number of affected poses and the sample with the most crossing triangle pairs. Divide the sample number by 62 and multiply by clip duration to find that point in the viewer.

The diagnostic can be slow on a large mesh. Start with Take-1.glb. Coplanar contact, a limb entirely inside another surface and collisions between sampling times can escape detection. Visually inspect the shoulders and upper arms as well.

For a fast sweep, the arm and boot checks accept the number of subdivisions per key interval, then an optional exact clip name. Both default to two subdivisions across every clip. The following test samples 497 poses on one take. Divide a reported sample number by 496 to get the fraction of the clip. The maximum supported setting is 64.

```sh
node scripts/humanoid/arms.mjs humanoid-runs/catalog/All-Takes.glb 16 "Dodge 6"
```

A test at four subdivisions missed two short glove contacts with the head. One was on the sixth Dodge of a tall character, the other on the fifth Dodge of a single-view reconstruction. The solver now reserves a little more space where a fast sweep also pushes deep into the measured head shape. Raising clearance for all fast gestures made a few elbow turns too sharp. The extra correction tapers off on shallow contacts.

## Measure the browser cost

Use the same browser and build settings as the offline demo. To measure your own character, pass its saved Skeleton GLB as the first argument.

```sh
node scripts/humanoid/demo/measure.mjs
```

This reports a first generation and the median of 16 further runs through the eight takes. Each run reads the same input, decodes the weights if needed, generates 24 motions, fits them to the rig and writes the GLB. The separate network timing runs just the loaded generators. Browser startup, asset loading, the Skeleton edit, drawing the previews and downloading the result are outside the timed section. Compare the take-one binary chunk hash to check the geometry and keyframes across browsers. The JSON can vary slightly when runtimes round the stride estimate differently.

## Train the Game transition model

Game can blend two clips on a Skeleton rig. The original keys stay in the GLB. During the short fade, the player steers both arms and checks the fitted surface for close contacts. It also checks the weighted vertices of both boots against the floor. These corrections run in the exported HTML and the editor. A different GLB player will use its own interpolation.

The same three ParticleGAN generators produce the training pairs and the final animations. The transition model is a separate feed-forward network. It reads the midpoint and difference of two local shoulder and elbow rotations. A hidden layer of 16 tanh units predicts six components of a correction. The arms share all 368 parameters. The player mirrors one side and smoothly removes the correction as the fade reaches either endpoint.

Use three fresh Skeleton GLBs without clips. The first two supply training pairs. The third tests a different shape. The reference run used Sorrel, Mallow and the included Bracken, in that order. Supply your own first two rigs to try other proportions. Both the fit data and the output stay local.

```sh
node scripts/humanoid/transitions/sample.mjs transitions-data \
  sorrel-skeleton.glb mallow-skeleton.glb examples/humanoid/bracken-skeleton.glb
python scripts/humanoid/transitions/train.py transitions-data curve.mjs
```

The first command generates the poses with the sibling JS engine. The second requires NumPy and PyTorch. It uses CUDA if available and accepts `--device cpu`. Training uses takes 1 through 6 of the first two rigs. Each take provides 1,680 move changes. Loops can exit at six different phases. Recoil and Flinch can interrupt a one-shot. Another 40,320 random pairs vary the fade length and the timing of both clips across takes. Takes 7 and 8 and the entire third rig remain outside the optimizer.

The trainer prints the median, 95th percentile, 99th percentile and maximum across transitions. It measures the largest overlap of fitted spheres with a safety margin, the largest displacement of an elbow or outer forearm sample and the largest second difference over 12 intervals. All three are fractions of standing height. They evaluate the learned curve alone, before the final contact corrections. A sphere overlap is a reason to check the mesh. It does not establish that two triangles crossed.

The output can replace `src/humanoid/curve.mjs` in the JS engine. Run the humanoid unit tests, inspect transitions on other rigs and rebuild the makers page and the web engine before adopting new weights.

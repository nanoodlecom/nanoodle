# Game asset tools

[Foxglove Workshop](../../examples/atelier/README.md) uses an [authored Build 3D fox](../../examples/atelier/apricot.js) and the same two local generators as the editor, app player and command line. Read the recipes for [Spell Forge](spell/README.md) and [Living Worlds](world/README.md). Each has an independent data generator, trainer, packed export, audit and `results.json`. Each uses ParticleGAN 0.20.1, the `unified_v22` recipe and training seed 0. All training examples are generated locally from the included source under the [MIT license](../../LICENSE).

The [Game networks guide](networks/README.md) covers three local ParticleGAN models for contacts, particle bursts and actor movement. [Glimmer Reef](../../examples/game-networks/README.md) combines all three with a [Voice Network](../voice/README.md) that reads the score.

## Reproduce the example assets

Use a current Node.js 24 installation and a current Chrome or Chromium with WebGL 2. Set `NANOODLE_CHROME` to the browser executable if needed. Use the matching nanoodle-js checkout in a sibling folder or point `NANOODLE_JS` at it. Install its dependencies with `npm ci`. Run these commands from the site repository.

```sh
node scripts/check-atelier.mjs
node scripts/atelier/replay.mjs ../foxglove-assets
node scripts/atelier/pack.mjs ../foxglove-workshop.html
node examples/atelier/foxglove/pack.mjs ../foxglove-crossing.html
```

The check verifies the exact generator bytes in the browser bundle, file sizes, example wiring, design plans, saved request hashes and WebP preview inventory. Replay runs all three full workflows concurrently through the JS executor. The request handler serves the authored sculpture to Build 3D and the two recorded Helium edits to Art Director. It has no HTTP fallback. The result directory contains 15 outputs and `sha256.json`. PNG bytes may depend on the browser and graphics driver.

Open either HTML file in a browser. Neither needs an account, network, application server or external model. The workshop passes only the portal and island settings to the game. The editor links open nanoodle.com in a new tab and need a connection. Keep output files outside this checkout.

## Update the models or runtime

The JS source lives in `src/atelier` in nanoodle-js. Follow the relevant recipe above and keep checkpoints out of Git. Regenerate the makers page and use the JS repository's conformance sync for both executor ports. After generating the site engine, refresh its artwork.

```sh
node scripts/gen-js-engine.mjs
node scripts/atelier/samples.mjs
node scripts/check-atelier.mjs
node scripts/check-graph-reference.mjs
node scripts/sync-examples.mjs --check
```

To regenerate just one set of previews, pass `apricot`, `spellforge` or `livingworlds` to `samples.mjs`. The Apricot task also writes the GLB with the editable source. The previews need the JS checkout's `sharp` dependency. The exported generators together must fit within 192 KiB of JavaScript source. The size and SHA-256 checks supplement the individual audit bounds. Follow the [weight release instructions](../../CONTRIBUTING.md) before publishing a change to the trained parameters.

## Exercise the real browser

Install Playwright or set `NANOODLE_PLAYWRIGHT` to its entry point. Set `NANOODLE_CHROMIUM` for the editor test if the Playwright browser is unavailable. Set `SHOTS` to keep workshop screenshots outside the repository.

```sh
node scripts/smoke-atelier-editor.mjs
node scripts/smoke-atelier-player.mjs
SHOTS=../workshop-browser node scripts/atelier/browser.mjs
SHOTS=../workshop-offline node scripts/atelier/browser.mjs ../foxglove-workshop.html
```

These use local fixtures. The browser checks open the actual examples, edit inputs, inspect downloaded GLB and PNG metadata, check editor links before and after edits, and check that no request reaches a provider. The player's cases cover the portal reference lesson, signed-out runs and downloaded apps. The editor cases also cover keyboard navigation, phone layouts and wired overrides.

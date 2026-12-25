# Seamless materials from a 0.9 MB network

Bricks, stone, tiles, wood, cloth, leather, metal, grass, snow and more, drawn in the browser and tiling without a seam.
No key, no upload, no dependencies. The network is trained with
[ParticleGAN](https://github.com/HyperGAN/ParticleGAN)'s published recipe: its latent codes are **learned particles**.
It learned 20,000 of them, and 1,024 ship, one material and 32 numbers each.

| File | What it is |
| --- | --- |
| `texture.mjs` | The page module and its worker, in one file |
| `recipe.mjs` | Draws the picture of a recipe (`fields.texture` of an Image input) for the app player and its exports |
| `shelf.webp` | Ready-made pictures of the 24 named materials, so the shelf shows before the weights arrive |
| `texture-net.json` | The weights, as text: 898,579 bytes (the check allows 900,000) |
| `SOURCES.json` | Every material image used, with licence, hash, family and how it was made |
| [`scripts/texture/`](../../scripts/texture) | `build-data.py`, `train.py`, `choose-rows.py`, `export.py` and the networks (`nets.py`) |
| [`scripts/check-texture.mjs`](../../scripts/check-texture.mjs) | Checks the JavaScript path against PyTorch, and mixes, wear, relatives and dragging, offline |

## Use

```js
import * as texture from "./vendor/texture/texture.mjs";
await texture.load();                                        // starts the worker, fetches the weights once
const brick = texture.shelf[0];                              // { particle: 50, name: "Red brick", seed: 1 }
document.body.append(await texture.render({ ...brick, size: 512 }));                        // a <canvas>
const png = await texture.render({ blend: [50, 906, 0.4], seed: 1, size: 512, as: "blob" });
texture.dispose();                                           // ends the worker and frees its GPU memory
```

- `render({ particle, seed, size, as, signal, onProgress })`. `particle` is a row, 0 to 1023. Or give
  `blend: [a, b, t]`, with `t` from 0 (row `a`) to 1 (row `b`). `size` is 32 to 1024 in steps of 16, 512 by default.
  `seed` changes the details, not the material. `as: "blob"` gives a PNG.
- `shelf` holds 24 named rows, and `shelfPicture` is the address of one image with their ready-made pictures. A
  `render()` with `later: true` waits for the ones without it.
- `anotherParticle()` picks a random row.
- `load()` resolves to `{ path: "webgl" | "js", renderer }`. WebGL2 is used on a real GPU, plain JavaScript otherwise.
- `load()` fetches the weights on the page while the worker starts. A page can ask for `texture-net.json` before this
  module has arrived and pass the promise of its `ArrayBuffer` to `expect()`, as the editor does.

The same particle, seed and size give the same picture on the same path. The two paths may differ by one level of 255.

## Mixes, wear and relatives

```js
await texture.render({ mix: { a: 50, b: 906, pattern: 0.2, surface: 0.9 }, wear: 2, seed: 1, size: 256 });
const codes = await texture.relatives(50, { seed: 1 });      // eight codes; any of them is an end, and a parent
```

- An **end** is a row, 0 to 1023, or a **code**: its 32 numbers as signed bytes (each value / 4.5 x 127) in 43 base64url
  characters. `isEnd()` checks one. `relatives(end, { amount: 0, count: 1 })` gives the code of an end. A code of 86
  characters is two of them, for the pattern and for the surface.
- `fuse({ a, b, pattern, surface })`: a mix as one end, to mix or breed again. It draws as the mix did, to within the
  rounding of a code (wear and seed are not part of an end).
- `mix`: `pattern` is the amount of `b` in the input and blocks 0 to 3, `surface` in blocks 4 to 8 and the overall
  colour, both 0 to 1. Equal amounts are exactly `blend`. Without `b` (or `b: -1`) it is `a` alone.
- `wear`, 0 to 3, multiplies every block's noise amount. 1, the default, is the material as learned.
- `relatives(end, { seed, amount = 0.45, count = 8 })`: a random step of `amount` times the code's length, brought back
  to that length. The same input gives the same codes on every device. A new seed gives new ones; the same seed steps
  in the same directions from any parent, so pass a new one for each generation.
- `render({ ..., live: true })` is for dragging. One live picture is drawn at a time and only the newest waits; an older
  waiting one rejects with `AbortError`. It goes ahead of other pictures. One already started is finished, so abort it
  with `signal` if its picture must not arrive.

## Two materials in one picture

```js
await texture.render({ grow: { dark: 361, light: 273, squares, cell: 27 }, seed: 1, size: 1024 });
```

`squares` is a square list, row by row, of how much of `dark` each cell of `cell` pixels gets: 0 for all `light`, 1 for
all `dark`. It is centered, and `light` fills the rest. A little under 0 or over 1 asks harder. Every layer chooses its
gains and noise per pixel, so the network draws the join as well. [`vendor/qr`](../qr) makes QR codes with it. `dark` and
`light` are rows, or `{ a, b, pattern, surface, wear }` as in `mix`. Such a picture does not tile.

## Network

A particle and fresh noise go in, RGB comes out. The particle and 16 noise channels start on a grid 1/16 of the
picture's size, together with 16 wave channels with whole cycles across the canvas, which help straight tiles and brick
rows. Nine blocks follow (3x3 convolution, pixel norm, a gain and a noise amount chosen by the particle), with four
2x enlargements. Every convolution wraps around the edges, so pictures tile by construction. The generator has 843,590
parameters and the table 32,768.

Above 128 px, `texture.mjs` lets the two longest waves drift slowly over the picture, so patches do not repeat exactly
every 128 px. This is in the module only; training and `nets.py` do not have it. More drift hides repeats better but
bends brick rows, tiles and weaves.

## File format

`texture-net.json` is one JSON object:

| Key | Value |
| --- | --- |
| `format` | `nanoodle-texture-net-v1` |
| `model`, `licence`, `encoding` | What it is, in words |
| `layout` | `[[name, shape], ...]`, the 45 tensors (the generator's PyTorch names, then `table`) |
| `bytes`, `sha256` | Length and checksum of the unpacked payload. `texture.mjs` holds the same checksum |
| `data` | The payload, raw deflate, then base64 |

The payload is in two parts, both in `layout` order. First, little-endian float32: for each tensor with two or more
dimensions, one scale per row of its first axis; for each vector, its values. Then, int8: the values of the tensors
with two or more dimensions. A weight is `int8 * scale[row]`. The particle table uses 127 steps each way. The other
rows use the most steps up to 53 that keep the text within 900,000 bytes: 50 for these weights.

## How it was trained

- **Recipe:** ParticleGAN 0.19.1's `unified_v21`, run by its own `GANTrainer`. Three settings differ from the published
  ones: 32 numbers per particle (2), batches of 64 (2,048) and 200,000 steps (7,000). The losses, penalties, learning
  rates, the 20,000 particles and BF16 are ParticleGAN's. The live weights of the last step ship.
- **Data:** 3,804 materials, all [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/): 860 from
  [Poly Haven](https://polyhaven.com/license), 1,689 from [ambientCG](https://docs.ambientcg.com/license/), 475 from
  [TextureCan](https://www.texturecan.com/terms/), 247 from [cgbookcase](https://www.cgbookcase.com/) and 533 blends and
  colour variants from [MatSynth](https://huggingface.co/datasets/gvecchio/MatSynth), which is also where the pictures
  of the last three were read. **They are not all photos:** `SOURCES.json` says how each one was made. All of them
  were trained on. None were held out.
- **Crops:** random 128 px crops that wrap around the picture, half mirrored, from versions of 256, 384 and 512 px. A
  material family (20 of them) is drawn in proportion to the square root of its size, MatSynth's own at half weight.
- **Critic:** frozen ImageNet ResNet-18 features (torchvision, up to `layer3`) with small trainable heads. It is used
  in training only, and none of it is in the weights.
- **Run:** seed 0, 200,000 steps, 11.3 hours on one shared RTX A6000.
- **Choosing the rows:** the 20,000 particles were sorted into 1,200 groups that look alike. The most typical one of each
  went on a sheet, and 73 odd ones were removed by eye, then the plainest, down to 1,024.

**No score chose this network.** It was picked by looking at pictures, against an earlier network with a plain GAN loss,
fewer materials and a much shorter run. So it does not show which of those changes helped. A second full-recipe run with
a critic trained from scratch, without ImageNet, kept up until about step 92,500, then fell apart into a grid pattern.

We compared 24 pictures with their closest training crops, found with ResNet-18 features, and saw no copies. That is a
small check by eye, not proof.

## Known limits

- It learned from 128 px crops. A larger picture covers more area; it does not add detail.
- Large pictures repeat. In brick, tiles and weaves that is natural; in wood floor, dry stone and cobbles the same
  patches can be seen again every 128 px.
- Some blends and mixes pass through a dull or odd middle, and some pattern and surface pairs give a nearly plain one.
- Some of the 1,024 materials are nearly plain, and a few are stranger than real ones.
- Without a GPU, a desktop processor takes about 1 second for a 256 px picture and 2 to 5 for 512 px, depending on
  what else it is doing, so a drag there has to draw small. Phones are slower.
- Not tested: phones, integrated GPUs, Safari.

## Retrain it

Needs Python 3.11 or later and, for training in reasonable time, an NVIDIA GPU. Run from the repository root.

```sh
pip install particlegan==0.19.1 torch numpy pillow
python scripts/texture/train.py --smoke                    # does it all run? synthetic pictures, CPU
pip install pyarrow fsspec aiohttp                         # only build-data.py needs these
python scripts/texture/build-data.py                       # about 100 GB of downloads, each picture checked by hash
python scripts/texture/train.py                            # the shipped settings; --resume carries on
python scripts/texture/choose-rows.py texture-runs/tex.pt texture-runs/rows      # sheets to choose from, see below
python scripts/texture/export.py texture-runs/tex.pt       # writes texture-runs/export/
```

A new run gives different weights, even with the same seed: GPU arithmetic is not exact. `train.py` is a tidied copy of
the script that made these weights: after 3 steps the two differ by as much as two runs of the original. `export.py`
turns the original's checkpoint into `texture-net.json` byte for byte (with zlib 1.3).

To train on your own materials, give `train.py --data` an `.npz` with `x256`, `x384` and `x512` (the same N pictures at
three sizes, N x size x size x 3, uint8, already tiling) and `weight` (how often to draw each one).

## Release new weights and choose the shelf again

1. `python scripts/texture/choose-rows.py texture-runs/tex.pt texture-runs/rows` draws 1,200 candidates. Look at the
   sheets, then run it again with `--drop 15,16,17` and the numbers of the odd ones. That writes `rows.json`.
2. `python scripts/texture/export.py texture-runs/tex.pt --install --sheets texture-runs/sheets`. This writes the
   weights, their checksum in `texture.mjs` and PyTorch's reference pictures in `check-texture.mjs`, and draws every
   row with its number. Each checkpoint compresses differently, so it may use fewer steps to fit the size limit; it
   prints the number.
3. **Every row now holds another material.** From the sheets, choose and name 24 rows for `shelf` in `texture.mjs`, and
   redraw their pictures with `node scripts/draw-texture-shelf.mjs`. `scripts/texture-sheet.mjs` draws more sheets.
4. Look at bricks, tiles and weaves at 512 px. If their rows bend, lower `DRIFT` in `texture.mjs`. In
   `check-texture.mjs`, choose new rows for the wrap and repeat checks and redraw the `CROP` reference.
5. Run `node scripts/check-texture.mjs` and `node scripts/check-texture-card.mjs`, then look at the shelf and some blends
   at 512 px. Update this file, the comment at the top of `texture.mjs`, the `model` text in `export.py`, and
   `SOURCES.json` if the images changed.

Weights are a release: see "Client helper networks" in [CONTRIBUTING.md](../../CONTRIBUTING.md).

## Licences

- Images: CC0 1.0. `SOURCES.json` lists them, with authors where the source names them.
- ParticleGAN: MIT, used for training. None of its code is in this folder.
- ResNet-18: used as the critic only. It is not part of the weights.
- Code: the repository's [MIT licence](../../LICENSE).

# Seamless materials from a 0.9 MB network

Bricks, stone, tiles, wood, cloth, leather, metal, grass, snow and more, drawn in the browser and tiling without a seam.
No key, no upload, no dependencies. The network is trained with
[ParticleGAN](https://github.com/HyperGAN/ParticleGAN)'s published recipe: its latent codes are **learned particles**.
It learned 20,000 of them, and 1,024 ship, one material and 32 numbers each.

**There are two networks, and a page loads only the one it needs.** Network 2 draws every new texture. Network 1 draws
the textures that were saved before it came, exactly as they were, and the QR code looks. A saved texture is only a
recipe, so network 1 has to stay as it is.

| | Network 1 | Network 2 |
| --- | --- | --- |
| Recipes (`fields.texture`) | `v: 1` and `v: 2` | `v: 3` |
| Weights | `texture-net.json`, 898,579 bytes | `texture-net-2.json`, 884,018 bytes |
| Shelf pictures | `shelf.webp` | `shelf-2.webp` |
| Generator | 843,590 parameters | 897,734, with [finer waves](#network) |
| ParticleGAN | 0.19.1, `unified_v21`, batches of 64 | 0.20.0, `unified_v22`, batches of 256 |

A row or a code is another material in the other network, so a mix, a blend and relatives stay within one.

| File | What it is |
| --- | --- |
| `texture.mjs` | The page module and its worker, in one file |
| `recipe.mjs` | Draws the picture of a recipe (`fields.texture` of an Image input) for the app player and its exports |
| `shelf.webp`, `shelf-2.webp` | Ready-made pictures of each network's 24 named materials, so the shelf shows before the weights arrive |
| `texture-net.json`, `texture-net-2.json` | The weights, as text (the check allows 900,000 bytes each) |
| `SOURCES.json` | Every material image used, with licence, hash, family and how it was made |
| [`scripts/texture/`](../../scripts/texture) | `build-data.py`, `train.py`, `choose-rows.py`, `regular.py`, `export.py` and the networks (`nets.py`) |
| [`scripts/check-texture.mjs`](../../scripts/check-texture.mjs) | Checks the JavaScript path of both networks against PyTorch, and mixes, wear, relatives and dragging, offline |

## Use

```js
import * as texture from "./vendor/texture/texture.mjs";
await texture.load({ net: 2 });                              // starts the worker, fetches the weights once
const brick = texture.shelves[2].materials[0];               // { particle: 831, name: "Red brick", seed: 1 }
document.body.append(await texture.render({ net: 2, ...brick, size: 512 }));                // a <canvas>
const png = await texture.render({ net: 2, blend: [831, 129, 0.4], seed: 1, size: 512, as: "blob" });
texture.dispose();                                           // ends the worker and frees its GPU memory
```

- `net` is 1 or 2, for `load`, `render`, `relatives`, `fuse`, `expect` and `isReady`. **Without it, a call means 1**, as it did
  when there was one. A network is fetched when something first asks for it.
- `render({ net, particle, seed, size, as, signal, onProgress })`. `particle` is a row, 0 to 1023. Or give
  `blend: [a, b, t]`, with `t` from 0 (row `a`) to 1 (row `b`). `size` is 32 to 1024 in steps of 16, 512 by default.
  Network 2 draws its straight lines in steps of 128 px, so give it 128, 256, 512 or 1024 for a picture that tiles neatly.
  `seed` changes the details, not the material. `as: "blob"` gives a PNG.
- `shelves[net].materials` holds 24 named rows, and `shelves[net].picture` is the address of one image with their ready-made pictures. A
  `render()` with `later: true` waits for the ones without it.
- `anotherParticle()` picks a random row.
- `load()` resolves to `{ path: "webgl" | "js", renderer }`. WebGL2 is used on a real GPU, plain JavaScript otherwise.
- `load()` fetches the weights on the page while the worker starts. A page can ask for the weights before this
  module has arrived and pass the promise of their `ArrayBuffer` to `expect(bytes, stop, net)`, as the editor does.

The same particle, seed and size give the same picture on the same path. The two paths may differ by one level of 255.

## Mixes, wear and relatives

```js
await texture.render({ net: 2, mix: { a: 831, b: 129, pattern: 0.2, surface: 0.9 }, wear: 2, seed: 1, size: 256 });
const codes = await texture.relatives(831, { net: 2, seed: 1 });   // eight codes; any of them is an end, and a parent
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
2x enlargements. Every convolution wraps around the edges, so pictures tile by construction. The table has 32,768 numbers.

**Finer waves (network 2).** Blocks 2, 4 and 6 also get waves with 3 to 24 whole cycles per 128 px, so that a mortar
joint or a thread has a ruler of its own at each size. Tiles, bricks and weaves come out straighter and crisper. In
`texture.mjs` they cost next to no time: a wave runs along one side only, so after the 3x3 filter it is one strip across
and one down for each channel, added to the picture.

**Drift.** Above 128 px, `texture.mjs` lets the two longest waves drift slowly over the picture, so patches do not repeat
exactly every 128 px. This is in the module only; training and `nets.py` do not have it. More drift hides repeats better
but bends brick rows, tiles and weaves. Network 1 has one amount for all. Network 2 chooses per material: `regular.*`, a
helper of 545 numbers, says from the 32 numbers how regular a material is. Bricks and weaves hardly drift, and rust,
stone and concrete drift far. `regular.py` trains it on the network's own pictures.

## File format

Each network is one JSON object:

| Key | Value |
| --- | --- |
| `format` | `nanoodle-texture-net-v1` |
| `model`, `licence`, `encoding` | What it is, in words |
| `layout` | `[[name, shape], ...]`, the tensors (the generator's PyTorch names, `regular.*` in network 2, then `table`) |
| `bytes`, `sha256` | Length and checksum of the unpacked payload. `texture.mjs` holds the same checksum |
| `data` | The payload, raw deflate, then base64 |

The payload is in two parts, both in `layout` order. First, little-endian float32: for each tensor with two or more
dimensions, one scale per row of its first axis; for each vector, its values. Then, int8: the values of the tensors
with two or more dimensions. A weight is `int8 * scale[row]`. The particle table uses 127 steps each way. The other
rows use 50 steps in network 1. For network 2, `export.py` tries every number of steps whose text stays within 900,000
bytes and takes the one that changes the pictures least. That is 38, and not the most that fit: a few steps more or less
move every weight a little, by luck.

## How it was trained

- **Recipe:** ParticleGAN 0.20.0's `unified_v22`, run by its own `GANTrainer`. Three settings differ from the published
  ones: 32 numbers per particle (2), batches of 256 (2,048) and 200,000 steps (7,000). Network 1: 0.19.1's `unified_v21`,
  batches of 64. Side by side the two versions trained this network to the same bits (100 steps); the batches and the waves differ. The losses, penalties, learning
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
- **Run:** seed 0, 200,000 steps, 33 hours on one shared RTX A6000 (network 1: 11).
- **Choosing the rows:** the 20,000 particles were sorted into 1,200 groups that look alike. The most typical one of each
  went on a sheet, and 93 odd ones were removed by eye, then the plainest, down to 1,024 (network 1: 73).

**No score alone chose a network.** Network 1 was picked by looking at pictures, against an earlier one with a plain GAN
loss, fewer materials and a much shorter run. A run with a critic trained from scratch, without ImageNet, kept up until
about step 92,500, then fell apart into a grid pattern.

Network 2 came out of several more runs, for variety and straighter tiles. They were compared by eye, and by how many of the
3,804 photographs lie near a drawn picture, as three other networks see it (CLIP-H, CLIP-L, DINOv2). Real crops of the
same photographs set the ceiling:

| Photographs with a drawn picture near, % | CLIP-H | CLIP-L | DINOv2 |
| --- | --- | --- | --- |
| Network 1 | 20.0 | 27.7 | 20.4 |
| Network 2 | 23.1 | 30.6 | 25.3 |
| Network 1, tiles and bricks only | 12.8 | 19.2 | 11.6 |
| Network 2, tiles and bricks only | 18.9 | 26.2 | 24.7 |
| Other crops of the real photographs | 48.3 | 48.4 | 48.9 |

So it is better, and still far from the photographs. All of this is on pictures the network was trained on.

For network 1 we compared 24 pictures with their closest training crops, found with ResNet-18 features, and saw no copies. That is a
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
pip install particlegan==0.20.0 torch numpy pillow
python scripts/texture/train.py --smoke                    # does it all run? synthetic pictures, CPU
pip install pyarrow fsspec aiohttp                         # only build-data.py needs these
python scripts/texture/build-data.py                       # about 100 GB of downloads, each picture checked by hash
python scripts/texture/train.py                            # the shipped settings; --resume carries on
python scripts/texture/choose-rows.py texture-runs/tex.pt texture-runs/rows      # sheets to choose from, see below
python scripts/texture/regular.py texture-runs/tex.pt      # which materials are regular: how far each may drift
python scripts/texture/export.py texture-runs/tex.pt       # writes texture-runs/export/
```

A new run gives different weights, even with the same seed: GPU arithmetic is not exact. `train.py` is a tidied copy of
the script that made these weights. The scripts now make network 2; those that made network 1 are in the history of
this repository, before `texture-net-2.json`.

To train on your own materials, give `train.py --data` an `.npz` with `x256`, `x384` and `x512` (the same N pictures at
three sizes, N x size x size x 3, uint8, already tiling) and `weight` (how often to draw each one).

## Release new weights and choose the shelf again

**Never replace weights that have shipped.** Saved cards and share links hold recipes for them. New weights are a third
network: a new file, an entry in `NETS` and `shelves`, and a recipe version of its own in `textureRecipe` (in `recipe.mjs`,
`index.html`, and nanoodle-js, nanoodle-py and nanoodle-rs, which carry copies of this folder and must know the new
version before the site saves it). Set `NET` and `FILE` in `export.py` first.

1. `python scripts/texture/choose-rows.py texture-runs/tex.pt texture-runs/rows` draws 1,200 candidates. Look at the
   sheets, then run it again with `--drop 15,16,17` and the numbers of the odd ones. That writes `rows.json`.
2. `python scripts/texture/regular.py texture-runs/tex.pt`, then
   `python scripts/texture/export.py texture-runs/tex.pt --install --sheets texture-runs/sheets`. This writes the
   weights, their checksum in `texture.mjs` and PyTorch's reference pictures in `check-texture.mjs`, and draws every
   row with its number. It prints the number of steps it chose and how far the pictures moved.
3. From the sheets, choose and name 24 rows for `shelves` in `texture.mjs`, and draw their pictures with `node scripts/draw-texture-shelf.mjs`. `scripts/texture-sheet.mjs` draws more sheets.
4. Look at bricks, tiles and weaves at 512 px. If their rows bend, lower `drift` in `NETS`. In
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

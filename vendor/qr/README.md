# QR codes grown out of two materials

The drawing behind the QR code card. Plain JavaScript, no upload, no key. It uses the network in
[`vendor/texture`](../texture) for its looks; Black and white needs nothing.

```js
import { code } from "./vendor/qr/qr.mjs";
const url = await code({ text: "https://nanoodle.com", look: "snow" });               // a 1024 px JPEG data URL
const poster = await code({ text, look: "marble", picture, place: "bottom right" });  // the code set on a picture
```

- `text`: a bare domain such as `nanoodle.com` gets its `https://`. Anything else goes in as it is: a `nano:` address,
  Wi-Fi details, plain words. Up to 666 bytes.
- `look`: `snow` (the default), `lawn`, `marble`, `walnut`, `velvet`, `cotton` or `plain`.
- `codeTexture` and `backTexture` change a side of the look: a key of `MATERIALS`, `"plain"` for a color without a texture,
  or a Texture maker recipe, which reaches all 1,024 materials of its network and their mixes.
- `codeColor` and `backColor`: `#rrggbb`. A material keeps its pattern and takes the color.
- `material` and `background`: pictures the code is made of, and behind it. Each is cut to a square.
- `onNote` gets one of `NOTES` when the colors had to be moved apart, or when the code came out light on dark.
- `picture`: any picture. The code goes on it as a tile, 30% of its short side, at `place`. The picture keeps its size.
- `seed` changes the details. `texture` gives the texture module, for a page that already holds it.

## How a code is drawn

The Texture maker's network was trained with ParticleGAN on 3,804 materials, and each material is a row of its table.
Every layer picks its gains from that row. Here it picks them pixel by pixel, from one row on dark squares and another
on light ones (`grow` in `texture.mjs`). So one drawing holds both materials and the join between them is drawn too:
hedges round off and throw shadows on the snow. Nothing was trained again for this.

1. Draw. Measure every square.
2. If some squares are not clearly on their own side, ask harder for those and draw again. In snow with a short link,
   2 of 841 squares were wrong after both.
3. Tint what is still short.
4. Soften shadows and veins (`calm`). Without this, zxing-cpp missed about a third of the full-size pictures: it took a
   shadow on the snow for a dark square.
5. Read the picture back square by square, and refuse it if it would not scan.

With a texture, color or picture of someone's own, two steps are added after the drawing (`paint`). Each side takes its
color, and a square the network gave to the other material is brought back to its own. Then, if the two sides are closer
than .46 of full brightness, they are moved apart, hue kept. The result is also turned into black and white the way ZXing
does it (`sharp`). While too many squares come out wrong, it starts over from the same drawing with quieter detail.
A look without changes skips all of this and draws as it always has.

Codes use the smallest size that fits at repair level M, then as much repair as that size has room for. Large squares
matter more to these looks than repair: hedges need about 20 px to grow in.

### Two networks

The looks belong to the texture maker's first network, where they were chosen and measured. One network draws both sides
at once, so a texture from the second (`v: 3`) needs a partner there: `MATERIALS` names, for each material, the row of
the second network that looks most like it. When both sides are recipes, one from each network, the older one is drawn
first and used as a picture. A look without such a texture never loads the second network.

## How well they scan

Share read, over 18 codes (six looks, three links of 20 to 104 characters), each spoiled in ten ways: shrunk, blurred,
squeezed, turned, tilted, dimmed, under a lamp's glare, and all at once as in a hurried phone photo.

| | zxing-cpp | OpenCV | OpenCV, Aruco |
| --- | --- | --- | --- |
| The code alone, 1024 px | 100% | 83% | 81% |
| The code on a photo, 30% of its side (six ways) | 100% | 86% | 88% |
| Plain black and white, for comparison | 100% | 97% | 100% |

jsQR, an older reader, managed 27% to 53% of four of the looks and 90% of plain black and white. For a scanner you do
not know, use Black and white.

Codes with choices of their own, 164 drawn from random materials, colors and 23 photographs, spoiled in the same ten ways:

| | zxing-cpp | OpenCV | OpenCV, Aruco |
| --- | --- | --- | --- |
| Dark on light (110), alone | 100% | 81% | 89% |
| Dark on light, on a photo | 100% | 90% | 95% |
| Light on dark (54), alone | 99% | 0% | 0% |
| Light on dark, on a photo | 100% | 0% | 0% |

None was refused. OpenCV does not look for light codes on a dark ground at all, and neither do some phone apps, so the
card says so when it draws one.

These are simulated photos. **No phone was used.** `scripts/check-qr.mjs` covers the code writer, the tones and where the
card is registered; `scripts/smoke-qr.mjs` draws in a browser.

A picture model that redraws a code can break it, so put the code on after the model, not before.

## If a texture network is added

Its rows hold other materials. Give each of `MATERIALS` its row there. To move the looks to it, choose new pairs for `LOOKS`: a dark row (every patch of it under about .36 of
full brightness) with a light one (over .68). Then draw each pair, because not every pair joins well.

The QR code writer is derived from Project Nayuki's QR Code generator library, MIT License. The notice is in the source.

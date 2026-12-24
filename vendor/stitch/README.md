# Stitch: words, a link's QR code or a logo, sewn from two cloths

The drawing behind the Stitch card. Plain JavaScript in one file, with no network, model, key or dependency. The editor
loads it when a Stitch card first runs. The player packs it into the preview and the downloaded app (`packStitch` in
`play.html`), so an exported app works offline.

```js
import { sew } from "./vendor/stitch/stitch.mjs";
const picture = await sew({ text: "https://nanoodle.com", cloth, background, finish: "patch" }); // a 1024 px JPEG data URL
```

- `shape` is a picture's data URL: a logo or drawing on a plain or see-through background. It wins over `text`.
- `text` that is one web address, or plainly a bare domain, becomes a QR code. Anything else becomes lettering.
- `cloth` and `background` are pictures. One that wraps round, such as a Texture maker picture, repeats at its own size.
  Any other is cropped to fill. Without one, felt is drawn in `clothColor` or `backgroundColor`.
- `finish` is `patch` (cut from cloth, with running stitches), `thread` (embroidered) or `inlay` (hard materials, level).
- `toData(url)` turns an input into a data URL first, for pictures at an address. `signal` stops it. The drawing runs in a worker and takes about half a second on a laptop.

`engine()` returns the parts that need no page: `draw`, `maskFromPicture`, `maskFromWords`, `qr`, `qrLayout` and `qrCheck`.
The same options always give the same picture. Lettering uses the device's own rounded or system font, so its shape can
differ from one device to the next.

## QR codes

Every square stays a full square. The dark tone is set to 24 or less and the light one to 235 or more, out of 255, and
the cloth shows within that. If the cloth is lighter than the background, the two swap places, because scanners expect
dark squares on a light ground. The finished picture is then read back square by square, and a code with a doubtful
square is refused.

Share read by three decoders, over 150 pictures (5 links, 10 pairs of cloths, 3 finishes), each spoiled in 9 ways:

| | zxing-cpp | OpenCV | OpenCV, Aruco |
| --- | --- | --- | --- |
| All nine | 100% | 94.9% | 95.4% |
| Dim and noisy only | 100% | 70% | 67% |

These are simulated photos. No phone was used.

The QR code writer is derived from Project Nayuki's QR Code generator library, MIT License. The notice is in the source.

`scripts/check-stitch.mjs` covers the drawing and where the card is registered, `scripts/smoke-stitch.mjs` the browser.

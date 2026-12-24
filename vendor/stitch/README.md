# Stitch: words or a logo, sewn from two cloths

The drawing behind the Stitch card. Plain JavaScript in one file, with no network, model, key or dependency. The editor
loads it when a Stitch card first runs. The player packs it into the preview and the downloaded app (`packStitch` in
`play.html`), so an exported app works offline.

```js
import { sew } from "./vendor/stitch/stitch.mjs";
const picture = await sew({ text: "Maya", cloth, background, finish: "patch" }); // a 1024 px JPEG data URL
```

- `shape` is a picture's data URL: a logo or drawing on a plain or see-through background. It wins over `text`.
- `text` becomes lettering, split into the lines that fill the square best unless it has its own.
- `cloth` and `background` are pictures. One that wraps round, such as a Texture maker picture, repeats at its own size.
  Any other is cropped to fill. Without one, felt is drawn in `clothColor` or `backgroundColor`.
- `finish` is `patch` (cut from cloth, with running stitches), `thread` (embroidered) or `inlay` (hard materials, level).
- `toData(url)` turns an input into a data URL first, for pictures at an address. `signal` stops it. The drawing runs in a worker and takes about half a second on a laptop.

`engine()` returns the parts that need no page: `draw`, `maskFromPicture` and `maskFromWords`.
The same options always give the same picture. Lettering uses the device's own rounded or system font, so its shape can
differ from one device to the next.

`scripts/check-stitch.mjs` covers the drawing and where the card is registered, `scripts/smoke-stitch.mjs` the browser.

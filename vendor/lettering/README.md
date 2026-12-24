# Lettering: words cut from one material and sewn on another

The drawing behind the Lettering card. Plain JavaScript in one file, with no model, key or dependency. The editor loads
it, and the font in use, when a Lettering card first runs. The player packs it with all its fonts into the preview and
the downloaded app (`loadLetteringPack` in `play.html`), so an exported app works offline.

```js
import { letter } from "./vendor/lettering/lettering.mjs";
const picture = await letter({ text: "Maya", font: "script", finish: "patch", material, background }); // a 1024 px JPEG data URL
```

- `text` is split into the lines that fill the square best, unless it has its own.
- `font` is `rounded`, `varsity`, `slab`, `serif`, `script`, `western`, `blackletter` or `retro`. Each looks the same on
  every device. Letters that a font lacks, such as Greek or Japanese, come from the device. `varsity` has capitals only.
- `material` and `background` are pictures. One that wraps round, such as a Texture maker picture, repeats at its own
  size. Any other is cropped to fill. Without one, felt is drawn in `color` or `backgroundColor`.
- `finish` is `patch` (cut from cloth, with running stitches), `thread` (embroidered) or `inlay` (hard materials, level).
- `toData(url)` turns an input into a data URL first, for pictures at an address. `signal` stops it. The drawing runs in a worker and takes about a second on a laptop.

`engine()` returns the parts that need no page: `draw` and `maskFromWords`. The same options always give the same picture.

## Fonts

`fonts/` holds the Latin and Latin Extended files of Fredoka 700, Graduate, Alfa Slab One, Abril Fatface, Pacifico, Rye
and Pirata One, unchanged from the `@fontsource` packages 5.3.1. All are under the SIL Open Font License, in
`fonts/OFL.txt`. Retro is Righteous, from `vendor/righteous`. To add a font, add its files, a row in `FONTS`, and its name
in the editor's and the player's lists; `scripts/check-lettering.mjs` compares the three.

`scripts/check-lettering.mjs` covers the drawing and where the card is registered, `scripts/smoke-lettering.mjs` the browser.

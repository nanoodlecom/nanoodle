# Lettering: words cut from one material and sewn on another

The drawing behind the Lettering card uses plain JavaScript and requires no model, key or dependency. Running a card
loads the drawing code and the selected font. Opening the font picker loads `picker.mjs` and previews the words in
all eight fonts using the same drawing module’s `loadFont`. Comparing fonts never runs the card. The player packs the
picker, drawing code, fonts and cloth thumbnails into the preview and the downloaded app (`loadLetteringPack` in
`play.html`), so the controls and the drawing work offline.

```js
import { letter } from "./vendor/lettering/lettering.mjs";
const picture = await letter({ text: "Maya", font: "script", finish: "patch", material, background }); // a 1024 px JPEG data URL
```

- `text` is split into the lines that fill the square best, unless it has its own.
- `font` is `rounded`, `varsity`, `slab`, `serif`, `script`, `western`, `blackletter` or `retro`. Each looks the same on
  every device. Letters that a font lacks, such as Greek or Japanese, come from the device. `varsity` has capitals only.
- `x` and `y` say where the middle of the words goes, in percent of the picture: 0 is the left or top edge, 100 the right or
  bottom one. The words stay inside the margin, and beside an edge they get smaller or break into other lines. Without
  them the words stand in the middle, as large as fits. With `backing: "transparent"` they do nothing.
- `material` and `background` are pictures. One that wraps round, such as a Texture maker picture, repeats at its own
  size. Any other is cropped to fill. Without one, felt is drawn in `color` or `backgroundColor`.
- `shape: "background"` gives the picture the shape of a connected background, 1024 to 2048 px on its longer side and at most
  four times as long as it is high. Otherwise it is a square of 1024 px.
- `backing: "transparent"` leaves out the ground when no background is connected. The result is a PNG as large as the words with
  their shadow, ready to lay on another picture.
- `finish` is `patch` (cut from cloth, with running stitches), `thread` (embroidered) or `inlay` (hard materials, level).
- `toData(url)` turns an input into a data URL first, for pictures at an address. `signal` stops it. The drawing runs in a worker and takes about a second on a laptop.

`engine()` returns the parts that need no page: `draw` and `maskFromWords`. The same options always give the same picture.

## Fonts

`fonts/` holds the Latin and Latin Extended files of Fredoka 700, Graduate, Alfa Slab One, Abril Fatface, Pacifico, Rye
and Pirata One, unchanged from the `@fontsource` packages 5.3.1. All are under the SIL Open Font License, in
`fonts/OFL.txt`, which every download with a Lettering card carries. Retro is Righteous, from `vendor/righteous`; its
copyright line is in the same file. To add a font, add its files, a row in `FONTS`, and its name
in the editor's and the player's lists. Update the character maps in `picker.mjs` for fallback notices. They come from
`fc-query --format='%{charset}' FILE`, restricted to each file's `RANGES` in `lettering.mjs`. The shared characters
go in `common`, and characters specific to a face go in its `extra` entry. Run `node scripts/check-lettering.mjs`.

## Video lettering

`film.mjs` draws the words of the Video lettering card as a film, alone or over a clip or picture. It uses `letter()` for
Patch, Thread and Inlay and WebGL for the rest, and writes the video with the bundled engine or the browser's recorder.

It is built from `scripts/lettering-film/`. After a change there, run this, and commit both:

```sh
ESBUILD=/path/to/esbuild node scripts/gen-lettering-film.mjs   # esbuild 0.28.2; --check compares by hash and needs none
```

`film/` has one file per living finish: its shader, its cut-down font and 384 bytes of colours. The shaders and motion come
from 255labs' musical screensavers (commit `cff12bd37`). A ParticleGAN chose the colours there, and they are stored here as it
left them, so no network runs in the page. `film/shelf.webp` holds the picker's pictures, in the order of `VIDEO_FINISHES`.

**A page with neither Lettering card fetches nothing of this.** Both cards use `shelf.webp` for still previews.
Open **Finish** on a Video lettering card to see sample letters arrive, move and leave. As each finish comes
into view, its loop from `film/previews/` plays over the still. If a loop fails to load, the still stays selectable.
**Animate previews** starts on in the editor and in apps, even with reduced motion or data saving enabled.
Turn it off to compare stills. The editor remembers your choice until you reload the page. Comparing
finishes loads no shaders, needs no WebGL and leaves the workflow alone until you choose one. Apps that
let you change the video finish carry the Patch, Thread and Inlay loops for offline use.
[Watch a pass through the finish picker](../../docs/media/lettering-previews.gif).

To update a preview, use Chromium via Playwright and FFmpeg with `libwebp_anim`. Leave off the finish names
to draw the whole set. The script samples `picture()` from the real renderer and staggers the loops so the
letters stay readable across the grid.

```sh
NANOODLE_PLAYWRIGHT=/path/to/playwright/index.mjs node scripts/draw-lettering-previews.mjs neon fire
node scripts/check-lettering.mjs
```

For Video lettering, the font picker also loads `film.mjs` if the words contain timed captions. A run needs
`card.mjs`, `lettering.mjs`, `film.mjs`, the one finish in use and the fonts its words need. The app at `/play`
fetches all of that when it opens a workflow with the card, because a downloaded app has to carry it.
`scripts/smoke-video-lettering.mjs` counts the requests.

`card.mjs` is what the editor and an app share. `run()` brings the files a film needs to the page and gives them back, and
`finishKey()` reads a finish from a wire. `blocked()` is asked before a run, so that no paid step in front of the card is
sent for a film that can't be made: it looks at the words, their times and the finish, loads the finish and the fonts, draws a
letter, and asks whether this browser can save a video, with sound if a sound is connected. What another step will answer isn't
known then, and is checked at the card.

Clips are read directly from MP4 (also turned ones, as phones write them) and from WebM with VP8 or VP9. Any other clip the
browser can play, such as HEVC or AV1, is played through frame by frame, which is slower.

A clip's AAC or Opus sound is copied as it is. Any other sound, and a connected song, is written as Opus. In an app's preview a
clip from another address may be played and not read, so its sound is taken down while it plays, which takes as long as the clip.
Where a browser can't encode a video or a sound, the finished pictures are played into its recorder at normal speed.

An app carries the finishes it can use: the card's own, or all that a wired Choice lists (`finishFiles()`, and
`loadFilmPack` in `play.html`). It also carries the notices of those fonts and of the colours, from `film/notices.json`.
To add a finish, add its file, its notice, its name in `LIVING`, a row in `VIDEO_FINISHES` in the editor and its still picture.
Choose the starting, first and last frames in `cuts` in `scripts/draw-lettering-previews.mjs` and generate its loop.

`scripts/check-lettering.mjs` covers the drawing, the notices and where the cards are registered.
`scripts/smoke-lettering.mjs` and `scripts/smoke-video-lettering.mjs` cover the browser.

# What the Examples previews show

The editor loads a still as each project comes into view. Selecting
**Preview** loads the clip or comparison. **Open workflow** opens the
editable graph. Starting a model is a separate action.

For photo comparisons, choose any image to inspect the original file. The
restoration, clothing references, editable layers, storyboard correction
and holiday cards use the inputs and outputs of their own gallery runs.
On [the radio play](../gallery/#radio-play), **Play audio** opens the
recording. Choose a line of the English transcript to hear it from there.

The [interactive projects](https://nanoodle.com/#examples=interactive) also
include playable games and scenes with camera or design controls. The two
generated games open at the gallery’s sandboxed players.

## Library samples

The [library images](library/) come from the
[saved demonstrations in Awesome Noodles](https://github.com/nanoodlecom/awesome-noodles/tree/18b246e73258ede55484084e8a538853cc41198e/evidence).
The [manifest](../../scripts/fixtures/library-previews.json) pins the original
graph and each file. Both projects use the [same license](../../LICENSE).

In [Writing & data](https://nanoodle.com/#examples=writing), compare the
coffee chart with the order sheet or the soap labels with the stock list.
Both tables come straight from the text in the workflow. Choose **Open
workflow** and then **Use sample** to add the picture to an empty input.
This also works with the Ternhaven transit map and the Amber chord diagram.

For [the miniature post office](https://nanoodle.com/#library=scale-check),
open the [cutting guide](library/scale-check/post-office.svg) and print it at
100%. Check the 20 mm bar before cutting. The guide accompanies the sample.
The workflow makes a collage and a cut list.

## Other preview sources

| Project | Source and presentation |
| --- | --- |
| [Campaign](https://nanoodle.com/#example=one-photo-whole-campaign) | The wide and square thumbnails come from the [Yuzu Tea run](../gallery/one-photo-whole-campaign/2026-12-26/). Compare opens that run’s product photo, post, banner and poster at their original sizes. |
| [PDF title](https://nanoodle.com/#field=pdf-to-particle-title) | A smaller copy of [the published MOONBLOOM film](https://media.nanoodle.com/subnano/2026-12-29-pdf-to-particle-title/raw-transitionimage-particle-morph.mp4). The [sample brief](../field-notes/media/66-moonbloom.pdf) and [second brief and film](https://nanoodle.com/guide/field-notes/#pdf-to-particle-title) show how the design changes with the document. |
| [Lantern Night](https://nanoodle.com/#field=lantern-night) | The original [QR step poster](https://media.nanoodle.com/subnano/2026-12-27-lantern-night-qr-poster/raw-poster-qr-code.jpg) and [model-drawn version](https://media.nanoodle.com/subnano/2026-12-27-lantern-night-qr-poster/extra-ai-drawn-qr-muse-image-2.webp) are separate runs. ZXing read `https://nanoodle.com` from the first file and found no code in the second. Recheck both originals before changing the labels. |
| [Tidal Glow](https://nanoodle.com/#example=tidal-glow) | A screenshot of [the game](../tidal-glow/) from two runs on January 2, 2027. The first ran only Train Network, and cost $0.04. Its [trained network](../tidal-glow/jellyfish-network.json) then went as text into the same Game step, which wrote [the page](../tidal-glow/game.txt) for $0.31. The prompts and settings are those of [the graph](../tidal-glow/tidal-glow.json). Both reports say that every check holds. A new run trains another network and writes another game. |
| [Candle light](https://nanoodle.com/#example=candle-light) | The sketch that the example starts from, drawn for this example. No step made it, and the card shows no result yet. Add pictures here only from a run of the published graph, and keep their reports with them. |
| [Pip’s radio call](https://nanoodle.com/#example=pip-radio) | Two runs of [the same graph](../face/pip-radio.json) with **Mood** set to happy and worried. Both animated GLBs are rendered with the same camera, light and playback clock at 30 fps. The comparison adds labels, backgrounds, [the original recording](../face/pip.wav) and optional captions. A single run produces one take. |
| [Toast Flip](https://nanoodle.com/#example=film-the-flip) | Two runs of [Film the flip](../motion/toast-flip/film-the-flip.json) at 24° and −35°. Each 2.4-second take pairs the studio shot with the pixel animation. The camera control changes only the studio shot. |
| [Local motion examples](../motion/README.md) | The butterfly, ink, jellyfish, stage backdrop and title transition use the default settings in the matching `.noodle-graph.json` files. The previews use the video output rendered in the browser. |
| [Glimmer Reef](https://nanoodle.com/#example=glimmer-reef) | A frame of [the playable demo](https://nanoodle.com/examples/game-networks/) at its original styles. |
| Examples announced in Updates | [Starport Radio](https://nanoodle.com/#example=starport-radio), the goblin’s moves, the last train, The Night Ferry, the sewn name and both QR codes use the clip from their announcement. The card for the sewn name opens with Maya. The clip shows Rosie. |
| [Interactive samples](../library/play/) | The thumbnails are screenshots of the individual players at a 1024×768 viewport. Use the illustrated area of the page. Enable **Spot jumps** on the chessboard and seek to 0.7 seconds for the subtitle preview. |

Use the existing gallery recordings and Subnano update clips in place.
Label independently made design references in the picker and keep the
original run accessible. For a shorter download of a silent local output,
encode H.264 at 768 pixels wide with `-vf scale=768:-2:flags=lanczos -an
-c:v libx264 -crf 23 -preset slow -pix_fmt yuv420p -movflags +faststart`.
Check motion at the loop boundary. Choose a still that shows the subject
clearly at phone size.

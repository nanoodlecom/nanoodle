# What the Examples previews show

The editor loads a small still as each project comes into view. Selecting
**Preview** loads the clip or the full images. **Open workflow** opens the
editable graph. Starting a model is a separate action.

For photo comparisons, choose any image to inspect the original file. The
restoration, clothing references, editable layers, storyboard correction
and holiday cards use the inputs and outputs of their own gallery runs.
On [the radio play](../gallery/#radio-play), **Play audio** opens the
recording. Choose a line of the English transcript to hear it from there.

The [interactive projects](https://nanoodle.com/#examples=interactive) also
include playable games and scenes with camera or design controls. The two
generated games open at the gallery’s sandboxed players.

| Project | Source and presentation |
| --- | --- |
| [Campaign](https://nanoodle.com/#example=one-photo-whole-campaign) | The wide and square thumbnails come from the [Yuzu Tea run](../gallery/one-photo-whole-campaign/2026-12-26/). Compare opens that run’s product photo, post, banner and poster at their original sizes. |
| [PDF title](https://nanoodle.com/#field=pdf-to-particle-title) | A smaller copy of [the published MOONBLOOM film](https://media.nanoodle.com/subnano/2026-12-29-pdf-to-particle-title/raw-transitionimage-particle-morph.mp4). The [sample brief](../field-notes/media/66-moonbloom.pdf) and [second brief and film](https://nanoodle.com/guide/field-notes/#pdf-to-particle-title) show how the design changes with the document. |
| [Lantern Night](https://nanoodle.com/#field=lantern-night) | The original [QR step poster](https://media.nanoodle.com/subnano/2026-12-27-lantern-night-qr-poster/raw-poster-qr-code.jpg) and [model-drawn version](https://media.nanoodle.com/subnano/2026-12-27-lantern-night-qr-poster/extra-ai-drawn-qr-muse-image-2.webp) are separate runs. ZXing read `https://nanoodle.com` from the first file and found no code in the second. Recheck both originals before changing the labels. |
| [Pip’s radio call](https://nanoodle.com/#example=pip-radio) | Two runs of [the same graph](../face/pip-radio.json) with **Mood** set to happy and worried. Both animated GLBs are rendered with the same camera, light and playback clock at 30 fps. The comparison adds labels, backgrounds, [the original recording](../face/pip.wav) and optional captions. A single run produces one take. |
| [Toast Flip](https://nanoodle.com/#example=film-the-flip) | Two runs of [Film the flip](../motion/toast-flip/film-the-flip.json) at 24° and −35°. Each 2.4-second take pairs the studio shot with the pixel animation. The camera control changes only the studio shot. |
| [Local motion examples](../motion/README.md) | The butterfly, ink, jellyfish, stage backdrop and title transition use the default settings in the matching `.noodle-graph.json` files. The previews use the video output rendered in the browser. |
| [Interactive samples](../library/play/) | The thumbnails are screenshots of the individual players at a 1024×768 viewport. Use the illustrated area of the page. Enable **Spot jumps** on the chessboard and seek to 0.7 seconds for the subtitle preview. |

Use the existing gallery recordings and Subnano update clips in place.
Label independently made design references in the picker and keep the
original run accessible. For a shorter download of a silent local output,
encode H.264 at 768 pixels wide with `-vf scale=768:-2:flags=lanczos -an
-c:v libx264 -crf 23 -preset slow -pix_fmt yuv420p -movflags +faststart`.
Check motion at the loop boundary. Choose a still that shows the subject
clearly at phone size.

# One scene, three prints

[See the lighthouse](../../../../examples/gallery/same-shot-three-looks/2026-12-26/shore.webp) · [Compare the direct woodcut](direct.webp) · [See the cable car](mountain.webp)

Open the [lighthouse workflow](../../../../examples/gallery/same-shot-three-looks/2026-12-26/workflow.json) or the [cable car workflow](mountain.json) to see the exact scene and editing prompts.

On 26 December 2026, Muse Image 2 made a cut-paper scene, repainted it in watercolor and used that watercolor as the reference for a woodcut. Composite images put the three actual pictures in one row locally. Try a windmill in place of the lighthouse and follow its sails across the three panels.

## Why use the watercolor as the second reference?

I used the same first two panels and the same woodcut instruction for both tests. The alternative sent the cut-paper scene straight to the woodcut step. Both held the composition. The direct woodcut kept the dark sky and much of the paper version’s shading. The watercolor route left broad bands of paper across the sky and brought out the strokes in the waves.

| Saved result | Positions retained in the two restyles | Average grayscale difference of the two most similar panels |
| --- | ---: | ---: |
| Lighthouse, both edits from paper | 6/6 | 21.1 out of 255 |
| Lighthouse, paper to watercolor to woodcut | 6/6 | 41.8 out of 255 |
| New cable car scene, same sequence | 6/6 | 30.0 out of 255 |

I kept the watercolor route because the three treatments looked more distinct on the shore. The brightness comparison describes how far apart those samples look. A change in exposure alone can raise that number. The direct woodcut followed the tower’s edges more closely. Each version got one attempt.

The first scene asked for a single triangular sail. The model painted two, and the edits kept both. In the mountains, the chalet kept its position but acquired a red roof in the woodcut.

## What I measured

The lossless 4,064 × 1,792 prints matched all six individual 1,344 × 1,792 pictures pixel for pixel, with two 16-pixel gaps per print. The WebP previews are reduced to 1,778 × 784 for the web. The local assembly step made no model requests.

I initially followed the largest patch of each color. That check found 5/6 expected positions in the selected lighthouse print, 4/6 in the direct comparison and 3/6 in the mountains. It switched between two sails and mistook a snowbank for the chalet. I checked the objects by eye and added a second measurement that follows their outlines.

For each scene I marked three rectangles in the paper panel. I used the moon, lighthouse and boat on the shore and the sun, cable car and chalet in the mountains. I searched the entire watercolor and woodcut panels for the closest matching edges. A match needed a normalized correlation of at least 0.35 and a position within 5% of the first panel’s width and height. For both selected scenes the best matches landed within one pixel on each axis in the web previews. For a control I shifted both woodcut edge maps 32 pixels right and 33 pixels down. All six landmarks then failed the position check. This measures where an outline appears. It can miss changes to small details.

The [offline check](check-print.py) uses NumPy, Pillow and SciPy and reads the web previews in this repository. Run `python3 check-print.py`. It can also compare the alternative if `direct.webp` is present.

## Cost and scope

The two complete runs reported $0.03 each. The alternative woodcut reused the first two pictures and added $0.01. Seven model calls reported **$0.07 total**. The earlier $0.163 recording animated the glass view alone and used a different video model. The current workflow makes a still print.

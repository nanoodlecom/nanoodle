# Peekaboo in seven frames · 26 December 2026

Watch frame four. The Flare fox grips the rim and the Sunburst fox throws up its paws. We kept the [seven-pose prompt](../../../../examples/gallery/one-prompt-looping-gif/2026-12-26/workflow.json). It asks for an empty mug, ear tips, eyes and a happy face, then reverses the sequence. Both foxes now vanish before the loop restarts.

We ran GPT Image 2.6 Flare and Sunburst once per prompt at medium quality. All six GIFs are 960 × 960 pixels, with seven 150 ms frames each. They repeat indefinitely every 1.05 seconds.

## Five checks per GIF

1. Count seven frames.
2. Watch all seven and the return to the start. One animal should appear and fully hide once per cycle.
3. Require a positive peak orange area at least twice the minimum.
4. Limit the teal container’s drift from its starting center to 5% of frame width.
5. Keep the last-to-first change at or below 1.5 times the median of the six internal changes.

| Prompt | GIF | Checks | Orange pixels, first → peak → last | Drift | Seam ÷ step | Cost (USD) |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [Simple fox](trials/fox-start/workflow.json) | [Flare](trials/fox-start/flare.gif) | 4/5 | 35,107 → 71,506 → 38,071 | 0.38% | 0.452 | 0.114257 |
| Simple fox | [Sunburst](trials/fox-start/sunburst.gif) | 5/5 | 0 → 48,284 → 14,385 | 0.19% | 0.775 | 0.114257 |
| **Seven poses** | [Flare](../../../../examples/gallery/one-prompt-looping-gif/2026-12-26/flare.gif) | 5/5 | 0 → 62,610 → 0 | 0.14% | 0.424 | 0.114971 |
| **Seven poses** | [Sunburst](../../../../examples/gallery/one-prompt-looping-gif/2026-12-26/sunburst.gif) | 5/5 | 0 → 92,575 → 0 | 0.16% | 0.307 | 0.114971 |
| [New kitten and pot](trials/kitten-pot/workflow.json) | [Flare](trials/kitten-pot/flare.gif) | 5/5 | 0 → 69,674 → 0 | 0.23% | 0.342 | 0.115022 |
| New kitten and pot | [Sunburst](trials/kitten-pot/sunburst.gif) | 5/5 | 0 → 97,938 → 0 | 0.59% | 0.294 | 0.115022 |

The simple Flare fox more than doubled its visible orange area, yet its ears never disappeared. Sunburst left the ears up in frame seven and completed the hide on the return to frame one. That passes the cycle check. Requiring two empty endpoints would give it 4/5.

The chosen pair cost **$0.229942**. After selection we tried a striped kitten in a flowerpot. Both kittens hid fully. Flare kept the paws on the rim one frame longer than requested. Sunburst cropped the pot’s base throughout. Neither flaw affects these five checks. All six GIFs cost **$0.688500**.

## Recheck a loop

Download [motion.py](../second-pass/motion.py) and a GIF. With NumPy, Pillow and OpenCV installed, run `python motion.py peekaboo flare.gif`. The script counts orange pixels in the upper 60% and tracks teal pixels in the lower 45%. A zero minimum makes any positive peak pass the area check. Look at the frames to confirm the animal really hides. The seam ratio compares mean absolute RGB differences. The two empty mugs still differ slightly in each selected GIF.

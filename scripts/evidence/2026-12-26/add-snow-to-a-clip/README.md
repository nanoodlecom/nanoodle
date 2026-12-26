# Make it snow at the tram stop

Compare the [dry street](../../../../examples/gallery/add-snow-to-a-clip/2026-12-26/plain.mp4), [gentle edit](trials/first-flakes/snow.mp4) and [heavy edit](../../../../examples/gallery/add-snow-to-a-clip/2026-12-26/snow.mp4). Watch the dark wall beside the lit windows. Gentle snow barely registered. In the heavy edit, flakes fell past the wall and camera while the red shelter, bench and lamp stayed in place.

## What changed on 26 December 2026

Both FLUX.3 tram edits used **the same dry clip**. The [first workflow](trials/first-flakes/workflow.json) asked for gentle snow. The [second edit](trials/snow-strong/workflow.json) asked for heavy snowfall at two distances from the first frame onward. The [published workflow](../../../../examples/gallery/add-snow-to-a-clip/2026-12-26/workflow.json) combines the original [still](../../../../examples/gallery/add-snow-to-a-clip/2026-12-26/still.webp) and animation steps with that stronger prompt.

The heavy edit had a higher median spot count than the dry tram clip in each third, with clear downward movement. The gentle edit raised the median only in the final third.

| Clip | Median spots, first / middle / last third | Down / up matches | Downward share |
| --- | --- | --- | --- |
| Tram, dry | 0 / 1 / 2 | 1 / 1 | 50% |
| Tram, gentle | 0 / 1 / 3 | 1 / 1 | 50% |
| Tram, heavy | 78 / 74.5 / 53 | 1,689 / 160 | 91.3% |
| Harbor, dry | 0 / 0 / 0 | 0 / 0 | — |
| Harbor, heavy | 17 / 10 / 11 | 107 / 13 | 89.2% |

We tested the stronger prompt on a new [scene](trials/snow-harbor/still.webp) with a fluttering pennant. Compare the [dry harbor](trials/snow-harbor/plain.mp4) with the [snowy harbor](trials/snow-harbor/snow.mp4) and its [workflow](trials/snow-harbor/workflow.json). The green door and boat stayed recognizable. Large flakes briefly obscured the hut. Snow dusted the roof and shoreline despite the request to keep surfaces unchanged.

## How we counted

Brightness alone picked up window reflections. We refined the [counter](../second-pass/motion.py) on the tram footage before testing the harbor. We estimated each background pixel from the median of every fourth frame. On a 0–255 scale, we kept bright, near-neutral pixels with background below 95, brightness at least 128, a rise of at least 60 and a gap of at most 46 between the highest and lowest RGB channels. Connected spots covered 3–200 pixels and measured at most 22 pixels on either side.

Between consecutive frames we counted mutually nearest centers less than 25 pixels apart with at least one pixel of vertical movement. A flake can match repeatedly. The counter can pick up glints and miss large, blurry flakes. Two matches tell us little about direction.

Dry clips ran 3.06 seconds at 16 fps and edits 3.04 seconds at 24 fps. The different frame rates make raw totals hard to compare. We tried each edit once.

**Metered cost** was $0.229 per full run, including $0.010 for Muse Image 2, $0.015 for Mischief 1 and $0.204 for FLUX.3. Two full runs and one extra edit cost $0.662.

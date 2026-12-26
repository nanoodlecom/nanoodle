# Send a toy train across a bridge

**26 December 2026.** Muse Image 2 drew the first frame. TBC Mischief 1 animated it at 480p for three requested seconds. The selected winter clip is silent and shows a single red engine crossing a snowy viaduct. The center of its red paint moved **46.27% of the frame width** while the bridge held steady. The engine slows without quite stopping. Its apparent size decreases, and small details on the wheels change.

The graph kept both editable inputs. Try replacing the winter pines and frozen river with cacti and a turquoise creek at sunset. In Motion brief, keep the cacti and creek still. Check the entire length of the track in the first image before generating the clip.

## Measurements

Each complete trial cost $0.025, including $0.010 for the image and $0.015 for the animation. One motion comparison reused the winter image for $0.015. **Seven attempts cost $0.165** as reported by the runner. All seven outputs were silent, 832 × 480 and 49 frames at 16 fps. The earlier five-second tea example cost $0.261 when it ran in October. The new example costs about a tenth as much per saved clip. Lengths and models differ.

| Take | Checks | Rightward travel | Vertical range | What happened |
| --- | ---: | ---: | ---: | --- |
| Winter sketch, train-a | 5/5 | 43.87% | 0.83% | One engine crossed the blue lake. |
| Selected winter, train-b | 5/5 | 46.27% | 2.50% | Asking the engine to slow down kept it in frame, though it was still rolling at the end. |
| Same image, train-fixed | 3/5 | 20.91% | 5.83% | A steady-speed instruction let the camera follow the train. Few background features stayed aligned. |
| Passenger train, train-summer | 4/5 | 56.25% | 11.67% | A short wooden bridge ended halfway across the frame. The train rolled off it. |
| Explicit track, train-c | 3/5 | 6.25%* | 1.04% | The camera moved and a second, detached red carriage appeared. |
| Summer repair, train-summer-repair | 5/5 | 54.09% | 0.62% | Asking for one locomotive and level rails from edge to edge kept the engine on the bridge. |
| Fresh desert, train-desert | 4/5 | 2.88%* | 5.00% | The sunset confused the red detector. On visual inspection the front wheel moved from about x=247 to x=605 at nearly the same height, about 43% of frame width. |

*The automatic travel number includes everything that passed the red filter. A second carriage and a red sunset can both mislead it. Keep those misses in the automatic score. Sampled frames and a separate front wheel check give context. These single takes cannot establish reliability across new runs.

The checks look for red paint in ≥90% of frames, travel to the right ≥25% of frame width, vertical range ≤10% of frame height, a stable camera and no audio stream. A frame passes the visibility test when qualifying red pixels cover at least 0.1% of the frame and total at least one quarter of the initial red area. Travel uses the median position of those pixels at the first and last detected frames. Vertical range uses every detection. For the camera, we mask the strip around the train and track scenery from frame one with optical flow. We require at least half the features to survive each frame and a peak median shift no greater than 2.5%, using displacement in units of frame width and height. The winter winner kept at least 97.08% of its tracks with a peak shift of 0.03%. The same-image comparison kept only 10.42% at worst and reached 7.63% shift. These checks do not measure wheel rotation, exact stops or how the train looks.

## Files

- The selected [workflow](../../../../examples/gallery/photo-to-video/2026-12-26/workflow.json) matches the tested winter graph byte for byte. See [winter still](../../../../examples/gallery/photo-to-video/2026-12-26/start.webp), [winter clip](../../../../examples/gallery/photo-to-video/2026-12-26/train.mp4) and [same-image motion comparison](train-fixed/out/Animated_clip.mp4).
- The [winter sketch](train-a/out/Animated_clip.mp4) starts above a blue lake. The [extra carriage](train-c/out/Animated_clip.mp4) fooled the tracker. Use the [same-image test graph](train-fixed/graph.json) with the winter still to compare motion alone.
- Compare the [summer failure](train-summer/out/Animated_clip.mp4) with its [repair](train-summer-repair/out/Animated_clip.mp4). The [fresh desert clip](train-desert/out/Animated_clip.mp4) shows the limits of a simple color detector.
- [checks.json](checks.json) includes file digests, measurements and reported cost per take. [crossings.py](crossings.py) rechecks a saved clip with Python, NumPy, OpenCV and ffprobe. No provider key is required.

```sh
python crossings.py ../../../../examples/gallery/photo-to-video/2026-12-26/train.mp4 train-fixed/out/Animated_clip.mp4
```

The tested portable graph opened in Chromium at 320, 390 and 1,366 pixels with five cards, three wires, no overlaps and no changed settings. The three layouts reported no unsupported or unavailable models against the 26 December catalog.

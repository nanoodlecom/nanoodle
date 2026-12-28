# Make a wind-up robot jump

Pause before takeoff. Can you see the little robot’s boots on the mint roof? Find the same bent knees in the gray layout and the painted set. In the clip, the brass key clears the gap, the robot lands and the face turns toward you. Count its eyes. The paint prompt asked for one, and the turn reveals two.

The earlier rooftop shot opened in midair. In this version, **Gray layout** describes a pose with both feet on the ground. **Paint the set** adds the color and setting. **Motion brief** introduces the jump. Keep the starting pose intact when you change the world around it.

## Compare the takes

- In the chosen [workflow](../../../../examples/gallery/blockout-to-shot/2026-12-26/workflow.json), compare the [gray layout](../../../../examples/gallery/blockout-to-shot/2026-12-26/gray.webp), [painted set](../../../../examples/gallery/blockout-to-shot/2026-12-26/paint.webp) and [jump](../../../../examples/gallery/blockout-to-shot/2026-12-26/jump.mp4).
- The [longer instruction](trials/mint-hold/workflow.json) used that same painted still for a [second jump](trials/mint-hold/jump.mp4).
- In the [snowy test](trials/snow-square/workflow.json) compare the [gray layout](trials/snow-square/gray.webp), [new paint](trials/snow-square/paint.webp) and [landing](trials/snow-square/jump.mp4).

## The motion test

On 26 December 2026, Muse Image 2 made the gray layout and painted it. TBC Mischief 1 received that exact painted image twice. We tried a short jump instruction, then asked for a low arc, a strict side view and a crouch held through the final second. Both clips passed six checks. The short prompt won the tie because it showed both boots clearly once the robot settled. In the strict side view the legs overlapped at touchdown. We could only confirm contact for the visible boot.

| Clip | Checks | Red paint rose | Moved right | Lowest red pixel rose | First clear contact | Last 0.4 s horizontal range | Reported cost |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Mint roofs, short prompt | 6/6 | 22.50% | 40.02% | 36 px | 0.75 s | 0.12% | $0.035 |
| Same image, hold the crouch | 6/6 | 18.96% | 41.47% | 50 px | 0.81 s | 0.12% | $0.015 |
| Snowy roofs, fresh input | 6/6 | 21.88% | 41.83% | 41 px | 0.75 s | 0.00% | $0.035 |

After selection we changed the round helmet to a square one in **Gray layout** and replaced the city with snowy blue roofs and mountain peaks in **Paint the set**. The motion stayed the same. On snow the robot reached the far edge at about 0.75 seconds and stood upright at the end. Its helmet came within four pixels of the top, and a second eye appeared again. Leave room above the head if you change the framing.

In the longer prompt’s clip the robot tucked its feet higher. In the short prompt’s clip the body straightened, bringing the helmet higher. In the chosen shot the boots clear the roof before the highest point at about 0.56 seconds. One foot touches at frame 12, counting from zero. Both are down by frame 13. The robot bends its knees and stands up. The little turn toward the camera was unrequested. At the top of the arc, the helmet had only about eight pixels of headroom.

## Six checks

1. Bent knees and boots on the left ledge in the gray layout, painted still and first video frame. An empty platform waits on the other side of the gap.
2. One visible jump across the gap. The center of the red paint must rise at least 12% of the picture height.
3. Visible contact on the right platform and at least 25% of the frame width in rightward travel.
4. The robot stays landed in the last 0.4 seconds. Its horizontal range during that time stays within 5% of frame width.
5. One recognizable robot throughout, without a spin, cut or duplicate.
6. A fixed stage. Neither inner platform edge moves horizontally more than 5% of frame width. Check the whole clip for a pan or zoom.

## Check the measurements

The [scoreboard](scoreboard.json) gives the manual observations, frame numbers, prices and file hashes. Use [track.py](track.py) with Python, NumPy and OpenCV. Choose the two lower inside corners of the roofs on the first frame and enter their pixel coordinates. For either mint shot, run the command below with the downloaded clip.

```sh
python3 track.py jump.mp4 --edges 289 426 514 426
```

For the snow clip, use `--edges 294 447 529 447`. All three clips had 49 frames at 16 fps and no sound. Both mint corners held steady to the nearest pixel. The snow corner with the larger change moved two pixels over the whole shot.

The script tracks the median red pixel coordinates, using frame height for rise and width for travel. It checks the last seven frames for the hold and matches 48 × 48 pixel patches around the two roof corners throughout the clip. Tracking a featureless vertical wall initially picked up a distant tower, so we switched to the corners. The red center can move when the robot changes pose. The lowest row of red pixels gives a second estimate of how far its boots lifted above their starting position. Other red objects can fool the tracker. Check the boots by eye to tell a landing from a near miss.

Each full run reported $0.010 for the layout, $0.010 for the painted edit and $0.015 for three requested seconds of silent video at 480p. Reusing the still cost only the video call. The three trials cost **$0.085** together. We tried each condition once, without fixing a video seed. The two mint clips illustrate possible outcomes. They cannot establish that the wording alone caused the differences.

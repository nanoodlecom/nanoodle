# Which balloon gets away?

Pause the [selected HeyGen clip](../../../../examples/gallery/grok-heygen-minimax-video-arena/2026-12-26/heygen.mp4) at four seconds. The red balloon is still in view. By the last frame it has gone. A correct ending can hide a missed cue.

On 26 December 2026 each model received the same five-second, 480p request per round. In the [first round](trials/balloon-start/workflow.json), HeyGen started red too high to show a full quarter-frame rise.

The [selected brief](../../../../examples/gallery/grok-heygen-minimax-video-arena/2026-12-26/workflow.json) placed smaller balloons near mid-frame, left headroom and specified a one-second hold and a four-second exit. Full passes rose from **2/3 to 3/3** and the score from **14/15 to 15/15**. [Switching only the departing color to blue](trials/balloon-blue/workflow.json) also scored **15/15**.

## Watch the nine takes

Award one point each for a red balloon on the left and blue on the right at the start, a rise of at least 25%, only the requested balloon gone at the end, at most 8% drift for the balloon that stayed, and one steady shot without new balloons.

| Round | Clip | Start | Rise | End | Drift | Shot | Score | Track lost |
| --- | --- | :---: | ---: | :---: | ---: | :---: | ---: | ---: |
| First red | [Grok](trials/balloon-start/grok.mp4) | ✓ | 33.49% | ✓ | 3.40% | ✓ | 5/5 | 3.50 s |
| First red | [HeyGen](trials/balloon-start/heygen.mp4) | ✓ | **22.41%** | ✓ | 0.08% | ✓ | 4/5 | 3.71 s |
| First red | [MiniMax](trials/balloon-start/minimax.mp4) | ✓ | 25.68% | ✓ | 1.73% | ✓ | 5/5 | 3.42 s |
| Timed red | [Grok](../../../../examples/gallery/grok-heygen-minimax-video-arena/2026-12-26/grok.mp4) | ✓ | 56.99% | ✓ | 1.11% | ✓ | 5/5 | 3.58 s |
| Timed red | [HeyGen](../../../../examples/gallery/grok-heygen-minimax-video-arena/2026-12-26/heygen.mp4) | ✓ | 54.87% | ✓ | 1.09% | ✓ | 5/5 | **4.38 s** |
| Timed red | [MiniMax](../../../../examples/gallery/grok-heygen-minimax-video-arena/2026-12-26/minimax.mp4) | ✓ | 45.80% | ✓ | 0.54% | ✓ | 5/5 | 3.25 s |
| Timed blue | [Grok](trials/balloon-blue/grok.mp4) | ✓ | 61.57% | ✓ | 0.54% | ✓ | 5/5 | **4.21 s** |
| Timed blue | [HeyGen](trials/balloon-blue/heygen.mp4) | ✓ | 57.01% | ✓ | 1.00% | ✓ | 5/5 | **4.29 s** |
| Timed blue | [MiniMax](trials/balloon-blue/minimax.mp4) | ✓ | 49.06% | ✓ | 0.65% | ✓ | 5/5 | 3.13 s |

**Timing was separate.** Three of six timed clips still showed the balloon at four seconds, marked in bold. Grok and MiniMax also showed trailing strings at four seconds in the timed red round. The first round had no deadline.

## How we checked

The [tracker](../second-pass/motion.py) follows the largest red and blue regions. Rise is the greatest upward movement of the released balloon’s center. Drift is the other center’s maximum displacement from its start. Both use frame height. Small drift cannot prove a string stayed attached.

Track loss is the first frame when the released color fell below 0.1% of image area, timed from the first picture at 24 fps. A small tip or string may remain. With NumPy, OpenCV and Pillow, run `python motion.py balloons red heygen.mp4` or use `blue` for the last round.

We reviewed the shots by eye. Extra red patches in 64 frames of MiniMax’s timed red clip and four frames of HeyGen’s first clip matched bench slats. We corrected MiniMax’s opening count to one red and one blue balloon. We saw no extra balloons.

Grok Imagine 1.5 Lite and HeyGen Video 1 each cost $0.10 per clip. MiniMax H3 Max Turbo cost $0.125. That totals **$0.325 per round and $0.975 overall**. One take per model and several wording changes leave the effect of timing alone uncertain. The silent downloads preserve the H.264 picture streams and omit audio and embedded thumbnails.

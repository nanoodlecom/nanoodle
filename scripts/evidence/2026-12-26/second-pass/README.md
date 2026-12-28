# Five gallery examples to try again

The [original gallery review](../README.md) put these examples at positions five through nine. Each guide opens with the chosen result. Expand **Earlier run** for the original sample, or open a comparison below to inspect the other attempts. Watching the saved results is free.

| Try it | How we chose the example | What happened on a new input | Saved USD before → now |
| --- | --- | --- | ---: |
| [Make it snow](https://nanoodle.com/guide/examples/add-snow-to-a-clip) | [Two edits on one dry clip](../add-snow-to-a-clip/README.md). Typical bright spots in the three parts rose from 0, 1 and 3 to 78, 74.5 and 53. About 91% of matched vertical movements went down. | Snow fell throughout the harbor shot. It also coated the roof and jetty despite the request to keep surfaces unchanged. | 0.442 → 0.229 |
| [Jump a rooftop gap](https://nanoodle.com/guide/examples/blockout-to-shot) | [Both motions](../blockout-to-shot/README.md) passed 6/6 checks. The shorter prompt showed both feet on landing. The first boot touched down at 0.75 s. | 6/6 on a snowy roof. The robot turned toward us on both short-prompt runs. Leave more space above the helmet. | 0.150237 → 0.035 |
| [Make three ads](https://nanoodle.com/guide/examples/one-photo-whole-campaign) | [One product photo](../one-photo-whole-campaign/README.md) produced a post, banner and poster. Raising the tin above the fruit brought the score from 27 to 30 out of 30. | 30/30 for the soap. A fine carton seam disappeared. | 0.09052 → 0.030 |
| [Choose a balloon](https://nanoodle.com/guide/examples/grok-heygen-minimax-video-arena) | [Three video models](../grok-heygen-minimax-video-arena/README.md) got 14/15 then 15/15 for the requested setup and movement. | 15/15 after releasing blue instead of red. Timing was a separate question. In three of six timed clips the balloon body still showed at four seconds. | 0.563235 → 0.325 |
| [Play peekaboo](https://nanoodle.com/guide/examples/one-prompt-looping-gif) | [Two GIFs](../one-prompt-looping-gif/README.md). Listing all seven poses made the fox disappear fully at both ends of both loops. One first attempt left the ears visible. | Both kitten loops passed 5/5. Sunburst clipped the bottom of the pot. The higher-resolution pair cost more. | 0.190 → 0.229942 |

The five selected runs cost **$0.848942** together. The older examples cost **$1.435992**. Durations, resolutions, models and even tasks changed. These are reported charges for individual results. For the tram we counted the still, the dry clip and one edit. The second edit reused the same dry clip.

## Recheck the results

The [run record](runs.json) lists 16 trials, 41 model calls and **$2.5305** including all attempts. It contains graph and file hashes, selected settings, individual charges and measurements. Photos in the campaign comparison are also in the [Awesome Noodles experiments](https://github.com/nanoodlecom/awesome-noodles/blob/main/evidence/2026-12-26/second-pass/README.md). Across both collections there were **93 distinct trials costing $2.830680622** after counting those four campaigns once.

Use [motion.py](motion.py) for the snow, balloon and GIF measurements and [track.py](../blockout-to-shot/track.py) for the robot. The [offline checks](../../../check-gallery-trials.mjs) verify the files and cost arithmetic. Each trial is a single draw. Color filters confuse similar objects, and a frame count cannot say whether an expression or movement looks convincing. The comparison pages document the human checks and the misses.

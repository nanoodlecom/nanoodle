# Spot the odd duck

Which pictures follow all five rules? Count only the toys above the water. Reflections can trick you.

Give each picture one point for each check.

1. Five ducks float in a single row.
2. Four ducks are yellow and one is pink.
3. The only pink duck is second from the left.
4. The only pink duck faces left.
5. All the yellow ducks face right.

| A | B |
| --- | --- |
| [![Duck parade A](../../../../examples/gallery/image-model-arena/2026-12-26/pictures/pair-1.webp)](../../../../examples/gallery/image-model-arena/2026-12-26/pictures/pair-1.webp) | [![Duck parade B](../../../../examples/gallery/image-model-arena/2026-12-26/pictures/pair-2.webp)](../../../../examples/gallery/image-model-arena/2026-12-26/pictures/pair-2.webp) |
| C | D |
| [![Duck parade C](../../../../examples/gallery/image-model-arena/2026-12-26/pictures/pair-3.webp)](../../../../examples/gallery/image-model-arena/2026-12-26/pictures/pair-3.webp) | [![Duck parade D](../../../../examples/gallery/image-model-arena/2026-12-26/pictures/pair-4.webp)](../../../../examples/gallery/image-model-arena/2026-12-26/pictures/pair-4.webp) |

<details>
<summary>Reveal the models and scores</summary>

Muse Image 2, FLUX 3.1 Image and Kling Image O3 (A, B and C) each get 5/5. Recraft 4.1 Flash v2 (D) gets 2/5. Its pink duck is in the right place, looking left. Count again and there are just four ducks. The last two yellow ones also look left.

Try another round with the pink duck **fourth** from the left. Keep everything else the same.

[See A](pictures/fresh-1.webp) · [See B](pictures/fresh-2.webp) · [See C](pictures/fresh-3.webp) · [See D](pictures/fresh-4.webp)

</details>

## What helped

The short brief asked all four yellow ducks to face right. In one picture, every duck faced left. With numbered positions, Kling drew the right count and Recraft dropped a duck. We kept the prompt that describes the first two ducks facing each other, beaks almost touching. Three models got all five details right in that round.

Each score below opens the saved picture. The first three rounds ask for the same arrangement. The fourth moves the pink duck. We chose the prompt before running that last round.

| Round | Muse Image 2 | FLUX 3.1 Image | Kling Image O3 | Recraft 4.1 Flash v2 | All checks | Perfect pictures |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Short brief | [5](pictures/short-1.webp) | [5](pictures/short-2.webp) | [2](pictures/short-3.webp) | [4](pictures/short-4.webp) | 16/20 | 2/4 |
| Number each duck | [5](pictures/slots-1.webp) | [5](pictures/slots-2.webp) | [4](pictures/slots-3.webp) | [2](pictures/slots-4.webp) | 16/20 | 2/4 |
| **Face each other** | [5](../../../../examples/gallery/image-model-arena/2026-12-26/pictures/pair-1.webp) | [5](../../../../examples/gallery/image-model-arena/2026-12-26/pictures/pair-2.webp) | [5](../../../../examples/gallery/image-model-arena/2026-12-26/pictures/pair-3.webp) | [2](../../../../examples/gallery/image-model-arena/2026-12-26/pictures/pair-4.webp) | **17/20** | **3/4** |
| Move pink to fourth | [5](pictures/fresh-1.webp) | [5](pictures/fresh-2.webp) | [0](pictures/fresh-3.webp) | [1](pictures/fresh-4.webp) | 11/20 | 2/4 |
| Reported price per image | $0.010 | $0.030 | $0.028 | $0.007 |  |  |

When pink moved to fourth, Kling drew six ducks with two pink ones. Recraft drew four with pink in third place. Muse and FLUX got all four rounds right. These were single takes on a narrow task. Color and count are related, so a missing duck can cost two points.

On 26 December 2026, the four-image run cost **$0.075** and all 16 pictures cost **$0.30**. Muse returned a 1,552-pixel square using its 1:1 setting. The other three returned 1,024-pixel squares. These WebP copies show each full picture at 720 pixels.

[Open the winning workflow file](../../../../examples/gallery/image-model-arena/2026-12-26/workflow.json) · [Review the prompts, file hashes and scores](evidence.json) · [See the manual counts](observations.tsv)

To repeat the scoring, run `python3 score.py` beside the table of observations. Each duck has a letter for its color and an arrowhead for its beak. The scores come from reading the pictures by eye. A separate color check matched 14 of the 16 rows. It missed touching beaks and assumed a single pink duck. Inspect unusual rows yourself.

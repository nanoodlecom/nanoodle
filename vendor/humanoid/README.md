# Humanoid motion generators

Moveset generates 24 named moves for a character fitted by Skeleton. Choose one take or all 192 glTF animations. It uses three ParticleGAN generators. Each clip has eight repeatable takes. The input is a learned latent vector. The network emits a sequence code. The decoder expands it to 32 poses, and the browser solves for the joints on the supplied character. Change the take to get another performance. Changing speed only changes the key times.

## What ships

[net.mjs](net.mjs) is the output of the [training and export scripts](../../scripts/humanoid/README.md). Each network stores three dense layers, a mean, a principal component basis and eight learned particles per label. Row-scaled int8 matrices and particles use little-endian float32 scales. The mean and biases are float32. Together the three payloads take 518,144 bytes before base64. The module ships with the editor, downloaded apps and the command-line executors. Inference uses JavaScript numbers and typed arrays on the CPU. WebGL 2 draws the preview.

| Model | Moves | Training trials | Held-out trials | Training windows | With time shifts | Held-out windows | Payload |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Travel | 8 | 89 | 22 | 611 | 3,055 | 113 | 108,608 B |
| Action | 10 | 51 | 19 | 220 | 1,100 | 108 | 265,280 B |
| Gesture | 6 | 16 | 4 | 67 | 335 | 17 | 144,256 B |

## Source and credit

The data used in this project was obtained from [mocap.cs.cmu.edu](https://mocap.cs.cmu.edu/). The database was created with funding from NSF EIA-0196217.

We used [CodePawl’s GLB conversion](https://huggingface.co/datasets/codepawl/cmu-mocap-glb/tree/7d3be5e613fd032bd1b27ce0ecd94d495142b5cb) of the CMU motion capture database. [SOURCES.json](SOURCES.json) lists all 201 skeleton files with their trial identifiers and SHA-256 checksums. No captured GLB, training window or library of sampled poses is bundled. The [example goblin](../../examples/humanoid/README.md) is an original procedural model.

## What was measured

The split holds whole trials out of training, including mirrors and nearby cuts. A performer can appear on both sides. Multiple windows from one trial are correlated. Names are game-facing descriptions of the segments selected in `windows.py`. The evaluation is a small development benchmark. It informed the choice of ranking strategy. Only training windows and playback checks are used to choose individual particles.

For each held-out segment, measure the weighted root-mean-square distance across 32 frames and 18 vectors per frame. The features are bone directions, root displacement and foot contact. Smaller values mean the nearest sequence resembles the target more closely in these features. The group-level median compares the training mean, the nearest shipped take from the group, and the nearest original training window.

| Group | Mean | Catalog | Training windows |
| --- | ---: | ---: | ---: |
| Travel | 0.259 | 0.143 | 0.132 |
| Action | 0.449 | 0.166 | 0.153 |
| Gesture | 0.474 | 0.426 | 0.444 |

A second check restricts the comparison to the requested label. The eight takes improved over the average training motion for 15 of 20 labels with held-out examples. Look, Sneak, Backpedal, Punch and Taunt did worse on this measure. Dodge, Recoil, Stagger and Bow have no separate test trial. [results.json](results.json) gives every comparison, including the take-one baseline, selected particle rows, quantization errors and weight hashes. These distances do not establish action recognition accuracy, visual quality, or generalization to unseen performers.

We screened the export on nine rigs made from two characters. They included Bracken, a denser version, six single-view reconstructions and Sorrel, a textured goblin generated in a relaxed standing pose. The screening checks the joint motion and reach on each rig. On a short-armed reconstruction, Punch 8 now reaches 25.2% of standing height forward of the origin instead of 23.9%. The tradeoff is a slightly worse held-out score for Punch (0.270 for the eight takes versus 0.262 for the training average). These rigs were used to choose takes. Try new shapes in the player before building gameplay around them.

The current [standing example](../../examples/humanoid/bracken.glb) was refitted after screening. Local Skeleton now keeps an independent cuff off the trousers, anchors the shared fabric between the thighs to the pelvis and smooths over longer edges around the hips on coarse meshes. The stored [Bracken skeleton](../../examples/humanoid/bracken-skeleton.glb) uses the default local fit. These adjustments change the skin weights, so a fresh export may differ from the original screening files. The motion weights and selected takes are unchanged.

The [geometry audit](bracken-audit.json) loads each take in Game’s player and deforms every vertex of the compact goblin at every key. All 192 clips were distinct within their label. Loops have identical endpoints. Across 6,144 poses the deepest floor penetration was about 0.11% of height. The largest rotation change between adjacent keys was 31.5° in Duck. This measures one character at the stored keys. It cannot rule out collisions, sliding or intersections between samples. Check the shoulders, elbows, hips, shoes and props on each new character.

The [shoe contact check](../../scripts/humanoid/contact.mjs) follows a vertex on each boot across the keys and halfway points. On Bracken’s 48 moving cycles, applying the exported stride reduced mean horizontal drift from 0.349 to 0.026 body heights per second. This compares a stationary actor with a player moving at the estimated speed over 2,949 intervals within 0.5% of the ground. The estimates depend on the character. Check the [measurement method](../../scripts/humanoid/README.md#check-the-feet-in-game) before comparing builds.

A separate [boot intersection check](../../scripts/humanoid/boots.mjs) found crossing surfaces in three Sidestep takes and one Kick take on Bracken. Measuring heel and toe clearance on the rotated shoes, then easing the ankles apart before solving the knees, cleared all four. The revised set had zero detected crossings between the two boot surfaces at 12,096 sampled times on Bracken. This check covers triangles weighted to the feet. It does not test the whole body.

An [arm check](../../scripts/humanoid/arms.mjs) tests the posed forearm and hand triangles against the face, torso, legs and opposite forearm. A guard aimed for a human can pass through a goblin's ears or its cheeks. Moveset fits the arm swing to each body, then checks the space needed for fast crossings between frames. Check your own character in the preview. Clothing, props and unusual proportions can still produce overlap.

We then kept the same generators and takes and tried Mallow, a third character with broad shoulders, short legs and tall boots. The first fit placed the shoulders too low. Across the 192 clips, the arm check at quarter-key intervals found intersections at 234 of 24,000 poses. At the worst key the lowest vertex was 4.70% of standing height below the floor. We adjusted the shoulder and boot landmarks, clearance checks and floor correction using this example. On the revised fit the check found no arm or boot crossings at those samples. The deepest floor penetration was 0.062% of height at the keys and 0.146% including intermediate samples. This is a regression test for a known shape. A different character may need new adjustments.

A second 7,000-step training run for Travel from rebuilt windows, with the same seed, gave a median catalog distance of 0.14313 compared with 0.14291 in this export. Rebuilding the training pipeline can lead to different weights. Exporting the same three checkpoints again produced byte-identical weights and metrics.

For the bundled networks, the maximum absolute difference between the JavaScript decoder and the Python quantized export was below 0.0000015 over 331,776 values. The generated GLBs store the playable tracks. A game can play them without any inference code.

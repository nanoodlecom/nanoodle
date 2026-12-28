# Which gallery examples help someone finish a task?

**24 of 32 stayed in the gallery.** We asked what someone could bring, what they would change and what they could use at the end. A striking result still needs a practical way to repeat it with different material.

[Find a workflow](https://nanoodle.com/examples/gallery/#workflow-index) · [Sort by usefulness](https://nanoodle.com/examples/gallery/ranking/?sort=utility&order=desc) · [Download all 32 assessments](ranking.csv) · [Read the first review of 44 examples](../README.md)

If you have [a silent video](https://nanoodle.com/examples/gallery/?from=video#workflow-index), you can add effects to the footage or change the weather. If you have [a 3D model](https://nanoodle.com/examples/gallery/?from=model#workflow-index), you can reduce its triangle count or render a walk as pixel art. The [statue example](https://nanoodle.com/examples/gallery/#photo-to-editable-layers) offers a single SVG with four independently movable PNGs. The SVG wraps the original raster layers and applies the recorded positions. Its outlines are still pixels.

## How we judged the examples

Two independent model-assisted reviews per example covered the [32 previously listed runs](https://github.com/nanoodlecom/nanoodle/blob/55f8f66539c935cea82a7a81c70a38cd3d752171/examples/gallery/samples.json). We used the saved evidence, the editable workflow and the instructions, including what happens if you follow the suggested first edit. Each reviewer scored usefulness from 0 to 4 before the new starters were added.

| Score | What a visitor can accomplish |
| ---: | --- |
| 4 | Get a usable deliverable with clear inputs and an obvious way to check the result. |
| 3 | Start a concrete job with manageable edits. |
| 2 | Learn a technique, but a significant gap remains before the result is usable. |
| 1 | Watch a demonstration with little practical use. |
| 0 | The example fails its intended job. |

We kept only examples both reviewers scored at least 3. That left 26 candidates. We also retired the four-reference workflow because the portrait example accepts the actual reference photos, and the video race because its scoring rewarded a missed deadline. These two decisions were editorial judgments. Each archived link still leads to the saved evidence and the original workflow.

Average utility was **3.23/4 across all 32** and **3.50/4 for the 24 kept**. This difference comes from selection. We did not rescore the new shortcuts, run new paid generations or measure customer satisfaction. The [individual scores](reviews.json) and [CSV](ranking.csv) keep the two assessments separate. Fun, originality and results carry over from the first review. For the overall score, multiply the higher of fun and utility by four, add the lower value, then add twice the originality score and three times the results score.

## All 32, weakest utility first

Ties use the overall score out of 40 and the [standard ranking rules](../../../lib/ranking.mjs). The live page numbers the 24 active entries by overall score, so its rank numbers differ. Follow a task to see its saved output.

| Rank | Task | Use /4 | Overall /40 | Decision | Evidence and limits |
| ---: | --- | ---: | ---: | --- | --- |
| 1 | [Replace a dancer while preserving the movement](https://nanoodle.com/guide/examples/swap-the-character#result) | 2 | 33 | Archived | The swap gives a fox human fingers and loses most of its tail. The changed frame size and timing also make the clip hard to cut back into the original footage. |
| 2 | [Choose a model for precise object layouts](https://nanoodle.com/guide/examples/image-model-arena#result) | 2 | 33 | Archived | The test rewards a pink duck in second place even after the suggested edit moves it to fourth. The score cannot tell someone whether their revised layout passed. |
| 3 | [Animate a custom pumpkin stencil](https://nanoodle.com/guide/examples/carve-a-pumpkin#result) | 2 | 36.5 | Archived | The stencil and motion prompts can ask for a bat while the separate carving instruction still requires an owl. Changing the design can break the reveal. |
| 4 | [Move a product into a new setting](https://nanoodle.com/guide/examples/subject-anywhere#result) | 2.5 | 26 | Archived | The coffee bag’s lettering changes while the automated review reports it preserved. A product listing needs the label to match the item. |
| 5 | [Fit music to an existing scene](https://nanoodle.com/guide/examples/composer-watches-your-film#result) | 2.5 | 31.5 | Archived | The comparison generates a new scene. Using existing footage requires changing three connections, and the longer score cuts off mid-phrase. |
| 6 | [Make a portrait deliver a short message](https://nanoodle.com/guide/examples/talking-photo#result) | 2.5 | 33.5 | Archived | The five-second trim cuts through the presenter’s last word. A short spoken message needs its ending. |
| 7 | [Record a short product pitch](https://nanoodle.com/examples/gallery/#creator-ad) | 3 | 26.5 | Kept | A presenter holding the planter keeps it on screen for 13 seconds. The lunchbox take drops two selling points. Start with the exact wording when a price or claim matters. |
| 8 | [Join matching day and night shots](https://nanoodle.com/examples/gallery/#day-to-night) | 3 | 28 | Kept | The six houses, pier and lighthouse stay put through the transition. The paper waves turn glossy. Check the first and last frames against your stills. |
| 9 | [Assemble a scene from four designs](https://nanoodle.com/guide/examples/mix-the-references#result) | 3 | 28 | Archived | Changing one feature can mean editing it in two places. The portrait workflow accepts the actual photos, so you can bring the clothes, accessory and companion you need. |
| 10 | [Animate one part of a still photo](https://nanoodle.com/examples/gallery/#photo-to-video) | 3 | 29 | Kept | The train travels almost half a frame against fixed arches, but shrinks as it moves. Use one small motion and watch a fixed edge in the background. |
| 11 | [Reduce the triangle count of a GLB](https://nanoodle.com/examples/gallery/#mesh-diet) | 3 | 29 | Kept | The dragon lands at 3,929 triangles against a 4,000 target. The file grows from 10.0 to 11.8 MB. Inspect the actual geometry and textures before shipping. |
| 12 | [Prepare cutouts for a 2D puppet](https://nanoodle.com/examples/gallery/#character-sprites) | 3 | 29.5 | Kept | You get a reference and a sheet with a torso, an arm and two legs. The horizontal midpoint cuts through the glove. Use the empty space below it to separate the parts. |
| 13 | [Add sound effects to silent footage](https://nanoodle.com/examples/gallery/#tiny-world-film) | 3 | 30 | Kept | The waterwheel and brass moth show motion with and without sound. The effects end abruptly. Listen through the cut and leave room to fade the sound in your edit. |
| 14 | [Move objects in a photo independently](https://nanoodle.com/examples/gallery/#photo-to-editable-layers) | 3 | 30.5 | Kept | The separated subject, background and pedestal have placement data. The pedestal needs resizing to 568 × 130 pixels before it fits the saved scene. |
| 15 | [Make a Chinese and English event flyer](https://nanoodle.com/examples/gallery/#bilingual-tea-poster) | 3 | 30.5 | Kept | The date, opening hours and free tasting offer appear in both languages. Bring approved wording for the venue and check it line by line before printing. |
| 16 | [Voice a two-person script](https://nanoodle.com/examples/gallery/#radio-play) | 3 | 31 | Kept | The saved recording follows ten alternating lines over 69 seconds. The original writer fixes both character names. Bring your own script to control names and wording. |
| 17 | [Choose a video model for timed movement](https://nanoodle.com/guide/examples/grok-heygen-minimax-video-arena#result) | 3 | 33 | Archived | The score gives full credit to a balloon that missed the deadline. A single staged race offers weak guidance for choosing a model for another shot. |
| 18 | [Plan and animate a jump between platforms](https://nanoodle.com/examples/gallery/#blockout-to-shot) | 3 | 37 | Kept | The gray and painted poses line up. Both rooftop versions land at about three quarters of a second. Check the feet at takeoff and landing before refining the set. |
| 19 | [Try an outfit on a portrait](https://nanoodle.com/examples/gallery/#edit-with-references) | 3.5 | 29.5 | Kept | Four uploads control the portrait, clothes, accessory and companion. The edited jacket hangs open. Compare details with the references yourself before approving the image. |
| 20 | [Add falling snow to existing footage](https://nanoodle.com/examples/gallery/#add-snow-to-a-clip) | 3.5 | 32 | Kept | The tram shelter and lamp stay in place as snow falls. The harbor test also adds snow on the roof. Compare the same frame before and after the edit. |
| 21 | [Fix continuity between two storyboard frames](https://nanoodle.com/examples/gallery/#storyboard-relay) | 3.5 | 34 | Kept | The second pass removes a duplicate seedling. A closed hatch still contradicts the action. Check recurring objects in the draft and revision before drawing the next panel. |
| 22 | [Prototype a 3D game with animated props](https://nanoodle.com/examples/gallery/#build-a-3d-game) | 3.5 | 38 | Kept | The knight has four animation clips and the windmill has one. Download the two GLBs separately or play through the five-sack objective to test the level. |
| 23 | [Turn an object photo into a textured GLB](https://nanoodle.com/examples/gallery/#photo-to-game-ready-mesh) | 4 | 31 | Kept | The dragon download contains 29,992 triangles and three textures. Rotate it to inspect the inferred back and underside. The model still needs a separate check for printing. |
| 24 | [Vectorize a sticker for resizing](https://nanoodle.com/examples/gallery/#sketch-to-svg) | 4 | 33.5 | Kept | The dragon SVG has 122 editable paths. Remove its near-white background if you need transparency. Inspect small shapes before sending it to a cutter. |
| 25 | [Make three ad sizes from one product photo](https://nanoodle.com/examples/gallery/#one-photo-whole-campaign) | 4 | 34.5 | Kept | The square, wide and portrait files retain the tea label and the 20% offer. Check each export’s pixel dimensions against the ad slot before uploading. |
| 26 | [Repair a scratched portrait scan](https://nanoodle.com/examples/gallery/#restore-the-photo) | 4 | 34.5 | Kept | The 2,896-pixel repair clears a scratch across the face and rebuilds a corner. Compare the features and tint with your original before sharing the copy. |
| 27 | [Prototype a 3D prop from a description](https://nanoodle.com/examples/gallery/#idea-to-3d-model) | 4 | 35.5 | Kept | The concept image and downloadable GLB share three portholes. Compare the model with the drawing from several angles before using it in a scene. |
| 28 | [Playtest a platform game prototype](https://nanoodle.com/examples/gallery/#idea-to-playable-game) | 4 | 38 | Kept | The browser game spans 45 platforms. A recorded win replayed after one repair. Play from a fresh start and make sure both winning and losing are possible. |
| 29 | [Make a looping reaction GIF](https://nanoodle.com/examples/gallery/#one-prompt-looping-gif) | 4 | 38 | Kept | Both seven-frame GIFs begin and end with the empty mug. Compare the middle pose and the return to the first frame before choosing one for chat. |
| 30 | [Preview a 3D walk cycle as pixel art](https://nanoodle.com/examples/gallery/#slice-3d) | 4 | 38 | Kept | The included fox has three animation clips. Compare twelve poses and check the loop in the browser without a paid run. The slice sheet needs a compatible renderer. |
| 31 | [Design a pair of personalized holiday cards](https://nanoodle.com/examples/gallery/#stitched-holiday-cards) | 4 | 38.5 | Kept | The same light, hens and names carry over into the New Year card. The greeting adds a comma. Proofread both images before sending them. |
| 32 | [Compare three illustration styles side by side](https://nanoodle.com/examples/gallery/#same-shot-three-looks) | 4 | 38.5 | Kept | The lighthouse, moon and boat stay aligned across all three panels. Use the 1,778 × 784 download to choose a direction. Check resolution before ordering a large print. |

## Start with material you already have

These ten alternatives skip steps the visitor can supply. Nine have one model step each. The presenter uses two, one for speech and one for the video. Together the full workflows have **30 configured model steps** and the starters have **11**. That counts steps in the files. The time and cost of a live run depend on the inputs and provider. Each saved result came from the full workflow.

| Your starting material | Task and instructions | Steps | Check the result |
| --- | --- | ---: | --- |
| Approved script and a consenting adult’s product portrait | [Make a product video from one photo](https://nanoodle.com/guide/examples/creator-ad#starter) · [JSON](https://nanoodle.com/examples/gallery/creator-ad/starter.json) | 6 → 2 | Check every word, the product and the hand holding it. Label the clip as AI-generated when sharing. |
| Sticker or sketch | [Trace a drawing as an SVG](https://nanoodle.com/guide/examples/sketch-to-svg#starter) · [JSON](https://nanoodle.com/examples/gallery/sketch-to-svg/starter.json) | 2 → 1 | Open the SVG in a vector editor. Recolor one shape and zoom in to check small gaps and thin lines. |
| Approved Chinese and English event text | [Design a bilingual poster](https://nanoodle.com/guide/examples/bilingual-tea-poster#starter) · [JSON](https://nanoodle.com/examples/gallery/bilingual-tea-poster/starter.json) | 2 → 1 | Compare all six lines with your approved copy before printing. Check every character, number and punctuation mark. |
| Two views of the same scene | [Animate a change in light](https://nanoodle.com/guide/examples/day-to-night#starter) · [JSON](https://nanoodle.com/examples/gallery/day-to-night/starter.json) | 3 → 1 | Compare the first and last frames with your photos. Watch for objects shifting as the light changes. |
| Silent MP4 | [Add sound effects to a silent clip](https://nanoodle.com/guide/examples/tiny-world-film#starter) · [JSON](https://nanoodle.com/examples/gallery/tiny-world-film/starter.json) | 3 → 1 | Watch one movement and listen for its sound. Check for a delay, unwanted music or an abrupt ending. |
| Short outdoor MP4 | [Add falling snow to a clip](https://nanoodle.com/guide/examples/add-snow-to-a-clip#starter) · [JSON](https://nanoodle.com/examples/gallery/add-snow-to-a-clip/starter.json) | 3 → 1 | Follow the flakes against a dark area. Check for new snow on surfaces and changes to the original action. |
| Dialogue and cast notes | [Record a two-person scene](https://nanoodle.com/guide/examples/radio-play#starter) · [JSON](https://nanoodle.com/examples/gallery/radio-play/starter.json) | 2 → 1 | Listen for two distinct voices. Check each turn against the script and make sure the speaker labels stay silent. |
| Textured GLB | [Simplify an existing GLB](https://nanoodle.com/guide/examples/mesh-diet#starter) · [JSON](https://nanoodle.com/examples/gallery/mesh-diet/starter.json) | 4 → 1 | Compare the triangle counts in a 3D editor and the file sizes on disk. Fewer triangles can still mean a larger file. |
| Object photo | [Turn an object photo into a GLB](https://nanoodle.com/guide/examples/photo-to-game-ready-mesh#starter) · [JSON](https://nanoodle.com/examples/gallery/photo-to-game-ready-mesh/starter.json) | 3 → 1 | Rotate the prop and inspect the back, underside and thin edges. The model guesses details outside the photo. |
| Still image | [Animate one detail in a photo](https://nanoodle.com/guide/examples/photo-to-video#starter) · [JSON](https://nanoodle.com/examples/gallery/photo-to-video/starter.json) | 2 → 1 | Compare the edges with your photo for cropping. Check that only the chosen detail moves. |

All 11 model steps match the model and node type of a step in the corresponding full workflow. The ten starter downloads match their editor links. We checked the upload slots, text controls and the connections to the output steps, including the order of the start and end images. The live catalog audit checked 1,093 model selections across six catalogs with no reported issues. A catalog match cannot establish future availability or generated quality.

The [offline replay](../../../smoke-workflow-runs.mjs) now includes all ten starters. JavaScript ran 35 steps with 11 simulated model requests. Python and Rust selected the same models. This tests the wiring and request handling. It does not measure the quality of new generations.

## Can people find the right task?

Three reviewers independently drafted two searches per task, 48 per set, without seeing the search logic. We ran the same strings through both versions in Chromium. Each query had one intended destination among the 24 retained examples. The original directory searched 32 items. The revised one searches 24, with task wording, file types, aliases and ranked matches. The numbers include the change in inventory. They measure how easy it is to find the intended example, even when a second answer would also be reasonable.

| Query set | First before → after | Top three before → after | Anywhere before → after |
| --- | ---: | ---: | ---: |
| [First 48](search-holdout.json) | 3 → 45 | 3 → 48 | 3 → 48 |
| [Second 48](search-sentences.json) | 2 → 46 | 3 → 48 | 3 → 48 |
| [Unseen 48](search-independent.json) | 0 → 37 | 0 → 38 | 0 → 38 |

We used the first two sets for tuning. The first pass put 43 of the first 48 at the top. Adding input types helped requests such as “text to GIF”. On the second set, first place rose from 38 to 46 after adding edit instructions and giving more weight to the stated task. The third set was held back until those changes were complete. Ten queries there still missed, especially requests that only implied the tool or format, such as “animate rough geometry”. These are test queries, not visitor logs.

We also checked [12 requests for jobs outside this gallery](search-unsupported.json). The old search showed no results for all 12. The new search showed none for 11. A request to add a skeleton to a character mesh returned a related workflow that could not perform that job. Partial word matches are now marked in the finder. For a more precise search, choose a starting file and an output type.

## What changed in the editor?

We rebuilt the editor’s suggestions from the smaller gallery. The replay constructs the same 24 retained workflows before and after, with a fresh editor state for each order. It checks whether the Add menu suggests the actual next type of step. When hiding a workflow, the test omits all of its variations from the suggestion data as well. The menu can show no suggestion.

| Test | Additions | Suggestions shown | Right step first | Right step in top three |
| --- | ---: | ---: | ---: | ---: |
| 85 build orders | 618 | 431 → 433 | 174 → 216 | 205 → 246 |
| Same orders, workflow hidden | 618 | 380 → 389 | 103 → 143 | 139 → 177 |
| 134 build orders | 1,056 | 763 → 766 | 322 → 390 | 354 → 424 |
| Same orders, workflow hidden | 1,056 | 638 → 647 | 199 → 267 | 241 → 303 |
| One order per workflow, seed 99 | 145 | 101 → 101 | 37 → 46 | 47 → 54 |
| One order per workflow, seed 20261227 | 145 | 99 → 99 | 43 → 57 | 49 → 62 |

The sets use different seeds, but simple workflows can have only one order. Do not add the rows together. In the 134-order test, 49 of the 68 extra first-place matches came immediately after one text input. This improvement is concentrated in a common opening. The test exercises plausible construction orders, without observing real editing sessions.

## Reproduce the checks

Use Node 24 and a checkout of this change with [55f8f665](https://github.com/nanoodlecom/nanoodle/commit/55f8f66539c935cea82a7a81c70a38cd3d752171) in the Git history. The browser checks need Playwright and Chromium. They use local assets and do not send requests to any model. Add `--all` to a search command for individual ranks. Zero means the target was missing. For unsupported queries the number is the count of unwanted results.

```sh
node scripts/check-gallery-tasks.mjs
node scripts/check-gallery-ranking.mjs
node scripts/check-guide-examples.mjs
node scripts/smoke-workflow-pages.mjs
node scripts/evidence/2026-12-27/utility/search-replay.mjs
node scripts/evidence/2026-12-27/utility/search-replay.mjs --sentences
node scripts/evidence/2026-12-27/utility/search-replay.mjs --final
node scripts/evidence/2026-12-27/utility/editor-replay.mjs
node scripts/evidence/2026-12-27/utility/editor-replay.mjs --one-per-workflow
node scripts/evidence/2026-12-27/utility/editor-replay.mjs --after-text
```

For the cross-language replay, set `NANOODLE_JS` and `NANOODLE_PY` to the companion checkouts and `NANOODLE_RS` to the compiled Rust executable. Run `node scripts/smoke-workflow-cli.mjs` and `node scripts/smoke-workflow-runs.mjs --all-runners` as in the [example replay job](../../../../.github/workflows/checks.yml).

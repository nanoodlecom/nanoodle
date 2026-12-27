# Nanoodle gallery review · 26 December 2026

We reviewed the **45 saved examples and two editor lessons** available before this release. The order below reflects how urgently each needed attention. We favored examples with an obvious payoff, a useful first edit and a result the visitor could check. We moved false promises, repeated ideas and expensive ambiguous results up the list. The ordering is editorial. The measurements describe the saved attempts.

[Second round · five more comparisons](second-pass/README.md) includes the snowfall, jumping robot, three ads, video comparison and looping GIFs. Open any saved example to see both the new output and the earlier attempt.

## After the review

The [27 December gallery review](../2026-12-27/README.md) scored the remaining 44 saved examples and retired 12. It also corrects our earlier reading of the daylight transition. In the final second the lighthouse beam dips from the treetops toward the boats.

We retired [Film a short story](https://nanoodle.com/guide/examples/story-to-shot#result), priority 20 below. The writer returned all 322 characters unchanged. The five-second film opens with a folded boat and cuts from the windowsill to the curb. [Orbit a character](https://nanoodle.com/guide/examples/orbit-the-character) keeps the paper fox and boat. [The wind-up robot](https://nanoodle.com/guide/examples/blockout-to-shot) shows a complete jump and landing. The gallery now lists 44 saved examples alongside the two editor lessons.

## First round

| Try it | Small comparison | Fresh test | Saved cost before → now |
| --- | --- | --- | --- |
| [Make a three-panel print](https://nanoodle.com/guide/examples/same-shot-three-looks) | [Muse Image 2](same-shot-three-looks/README.md) kept 6/6 landmark positions with either reference. Using watercolor for the woodcut increased the closest pair’s mean grayscale difference from 21.1 to 41.8 out of 255. | A mountain scene retained 6/6 positions with 30.0 levels of separation. A roof changed color. | $0.163 → $0.030 |
| [Send a toy train across a bridge](https://nanoodle.com/guide/examples/photo-to-video) | [Muse Image 2 and Mischief 1](photo-to-video/README.md) scored 3/5 → 5/5 on two motions from the same still. The train crossed 20.91% → 46.27% of the frame width. | Summer repair scored 5/5. The desert test scored 4/5 because sunset colors fooled the tracker. | $0.261 → $0.025 |
| [Spot the odd duck](https://nanoodle.com/guide/examples/image-model-arena) | [Four image models](image-model-arena/README.md) went from 2/4 to 3/4 perfect pictures with a clearer pairing instruction. Five checks per image cover count, color, position and direction. | Moving the pink duck to fourth gave 2/4 perfect pictures. Muse Image 2 and FLUX 3.1 passed all four trials. | $0.118 → $0.075 |

The three selected runs totaled **$0.130**, down from **$0.542** for the previous examples. The tasks and durations changed. The print replaces a movie, and the train runs for three seconds. These prices describe the saved work. All comparison trials together cost **$0.535** across 16 duck images, seven print image calls and seven train trials.

We also fixed [the music video example](https://nanoodle.com/guide/examples/song-to-music-video). Before the repair **0/2** workflows fed the same trimmed excerpt to the animation and final soundtrack. Both do now. The [wiring test](../../check-example-alternates.mjs) checks both inputs independently. This was a graph repair. No new music was generated or scored.

## Review order before the changes

We revisited rows 1–4 in the first round and 5–9 in the second. The eight replaced examples link to their earlier results below. The full [gallery](https://nanoodle.com/examples/gallery/) opens the current versions. The separate [awesome-noodles review](https://github.com/nanoodlecom/awesome-noodles/blob/main/evidence/2026-12-26/README.md) covers the imported library.

| Rank | Original example | What the saved result showed and what to do with it |
| ---: | --- | --- |
| 1 | [Try three looks for one shot](https://nanoodle.com/examples/gallery/#same-shot-three-looks--previous) | The movie promised a transition across three treatments. Only the glass scene reached the animator. All 121 frames were closest to glass. The [new print](https://nanoodle.com/guide/examples/same-shot-three-looks) puts all three results side by side. |
| 2 | [Make a music video](https://nanoodle.com/examples/gallery/#song-to-music-video) | Moving the trim start changed the animated performance while the soundtrack still started at zero. Fixed both downloads, including the owl version. The saved clips still have long introductions. |
| 3 | [Animate a still from text](https://nanoodle.com/examples/gallery/#photo-to-video--previous) | The tea clip kept the desk steady. Steam was hard to see. Across 124 frames only 0.47% of pixel samples differed from frame one by more than 20 gray levels. The [new train](https://nanoodle.com/guide/examples/photo-to-video) has a measurable crossing. |
| 4 | [Compare four image models](https://nanoodle.com/examples/gallery/#image-model-arena--previous) | All four bicycle posters got both lines right. The ramen poster already tests lettering. The [duck game](https://nanoodle.com/guide/examples/image-model-arena) exposes count, position and direction mistakes immediately. |
| 5 | [Add snow to a clip](https://nanoodle.com/examples/gallery/#add-snow-to-a-clip--previous) | The dock starts snowy. Six frame checks showed no clear snowfall or accumulation. The edit also added a frame, 125 versus 124. Compare progressive coverage and object drift in the next trial. |
| 6 | [Plan a shot before animating it](https://nanoodle.com/examples/gallery/#blockout-to-shot--previous) | The still starts mid-jump while the motion brief asks for a crouch before takeoff. The robot goes back before it goes forward. Start with both feet on the roof. |
| 7 | [Make a sale poster](https://nanoodle.com/examples/gallery/#one-photo-whole-campaign--previous) | An extra quote slipped into “12.12 SALE” despite the automated all-clear. Check the exact headline, punctuation and product label separately. |
| 8 | [Compare three video models](https://nanoodle.com/examples/gallery/#grok-heygen-minimax-video-arena--previous) | Only MiniMax lifted one noodle as requested. It also used 1440p at $0.363, against two $0.10 clips at 480p. Judge the action first and compare resolution separately. |
| 9 | [Compare two looping GIFs](https://nanoodle.com/examples/gallery/#one-prompt-looping-gif--previous) | Both 12-frame loops have gentle seams yet the feet slip. The newer seven-frame setting needs a saved demonstration. Check foot contact across an entire cycle. |
| 10 | [Send a public test request](https://nanoodle.com/#example=custom-endpoint) | Useful for learning HTTP, with little payoff for a casual visitor. Keep as a developer lesson. The fictional receipt leaves the browser and appears in two request fields. |
| 11 | [View a photo as 3D points](https://nanoodle.com/examples/gallery/#photo-to-3d-splat) | A third dragon looks familiar as a thumbnail. This preview has 245,428 points and no faces. Put a rotating point view beside the textured mesh. |
| 12 | [Simplify a 3D mesh](https://nanoodle.com/examples/gallery/#mesh-diet) | The simplified dragon drops from 30,000 to 3,929 triangles, yet grows from 10.0 to 11.8 MB. Check file size and silhouette as well as the triangle target. |
| 13 | [Write and sing a trip-hop track](https://nanoodle.com/examples/gallery/#sing) | The saved review describes the 155-second result as closer to alternative pop than the genre in the title. The arrangements need a more specific listening test. |
| 14 | [Make a presenter ad](https://nanoodle.com/examples/gallery/#creator-ad) | The 13.1-second narration misses a 10–12 second target. Check its length before spending the $0.56 animation charge recorded in this run. |
| 15 | [Choose a 3D model for a teapot](https://nanoodle.com/#example=product-shot-to-3d) | The dropdown offers two models but only one result is included. The step name stays “Tripo 2.5” when the other option is selected. Show the actual choice beside the preview. |
| 16 | [Film three references together](https://nanoodle.com/examples/gallery/#three-references-one-clip) | The cast and lantern appear, but the hero drifts almost completely out of the last frame. Check visibility at the start, midpoint and finish. |
| 17 | [Make a product video ad](https://nanoodle.com/examples/gallery/#product-photo-to-hero-ad) | The extra saucer vanished here. The fixed mask covers just 4.38% of the frame, so another product could miss it. Show the mask on top of the input before editing. |
| 18 | [Give a presenter a script](https://nanoodle.com/examples/gallery/#talking-avatar) | The museum greeting demonstrates speech but offers little for the visitor to do. Give the presenter a single instruction the viewer can follow. |
| 19 | [Make a photo speak](https://nanoodle.com/examples/gallery/#talking-photo) | The talking statue is memorable but five seconds cost about $0.725. Let visitors judge the pause and mouth closure before paying to try another face. |
| 20 | [Film a short story](https://nanoodle.com/examples/gallery/#story-to-shot) | The leaf umbrella matches the brief. The stairs are missing and the writer copied the source story verbatim. Keep the boat launch and film the descent separately. |
| 21 | [Orbit a character](https://nanoodle.com/examples/gallery/#orbit-the-character) | The fox turns convincingly. The nearby boat also moves. Track the boat as a fixed landmark and score it separately from the character. |
| 22 | [Make a cutout of a logo pile](https://nanoodle.com/examples/gallery/#logo-pile) | The paper planes change shape. Changing the subject also requires editing two prompts. Use a shared object description and check the cutout edge. |
| 23 | [Turn color art into a manga panel](https://nanoodle.com/examples/gallery/#color-to-manga) | The coat and fur merge in grayscale, and output shrinks from 1,344 × 1,792 to 896 × 1,184. Compare tonal separation at the same display size. |
| 24 | [Animate a neon fantasy scene](https://nanoodle.com/examples/gallery/#neon-shrine-duel) | The bright impact lands around 1.8 seconds, but the full action order is hard to read. Stage one strike and a clearly timed response. |
| 25 | [Compare five poster designs](https://nanoodle.com/examples/gallery/#flux3-seedream-ideogram-arena) | Keep this lettering test. Recraft adds words, MOSS adds chopsticks and the Ideogram footer nearly disappears. Count additions and omissions separately. |
| 26 | [Write a two-voice radio play](https://nanoodle.com/examples/gallery/#radio-play) | Ten speaker turns are correct. The 69.53-second play contains about 18.7 seconds between detected speech segments. Listen for pauses that interrupt the exchange. |
| 27 | [Loop a still image](https://nanoodle.com/examples/gallery/#seamless-loop) | The cut is small in absolute terms, 0.887 gray levels out of 255. It is still 3.2 times the median frame step. Compare two repeats and reject frozen starts. |
| 28 | [Move from daylight to night](https://nanoodle.com/examples/gallery/#day-to-night) | The houses line up and dusk arrives. The requested light sweep is missing. A fixed beam target would make the change easier to judge. |
| 29 | [Change the performer](https://nanoodle.com/examples/gallery/#swap-the-character) | Five matched views preserve the spin and bow. The fox loses its tail and changes proportions. Check a distinctive feature through the turn. |
| 30 | [Combine four visual references](https://nanoodle.com/examples/gallery/#mix-the-references) | The knitted coat and lantern survive. Both distant boats disappear behind the fox. Check background objects as well as the subject. |
| 31 | [Turn an idea into a 3D model](https://nanoodle.com/examples/gallery/#idea-to-3d-model) | The submarine keeps the key, scope and three portholes. The propeller stripe moves to the tail. Inspect the rear before exporting. |
| 32 | [Make a textured 3D prop](https://nanoodle.com/examples/gallery/#photo-to-game-ready-mesh) | A useful textured control with 29,992 triangles. Inspect the inferred back and the thin whiskers before importing it into a game. |
| 33 | [Animate a miniature scene](https://nanoodle.com/examples/gallery/#tiny-world-film) | The miniature and water sounds make a good pair. Compare the silent and scored shots at the same moment and listen to the ending. |
| 34 | [Dress a portrait from references](https://nanoodle.com/examples/gallery/#edit-with-references) | The jacket, round glasses and puppy all appear. Compare the visible open jacket with the automatic description. |
| 35 | [Move a product to a new scene](https://nanoodle.com/examples/gallery/#subject-anywhere) | The coffee headline holds while fine print degrades. A zoomed comparison turns a plausible mockup into a practical packaging check. |
| 36 | [Make a bilingual event poster](https://nanoodle.com/examples/gallery/#bilingual-tea-poster) | The title, tasting lines, dates and hours match the saved brief. A venue in both scripts would be a useful next challenge. |
| 37 | [Make a Christmas card and its New Year sequel](https://nanoodle.com/examples/gallery/#stitched-holiday-cards) | Hats change and the snowman melts while names persist. The two cards make a good continuity test, down to the small punctuation errors. |
| 38 | [Score a scene two ways](https://nanoodle.com/examples/gallery/#composer-watches-your-film) | Two treatments for one scene make the effect of timing easy to hear. The final ten-second films crop the longer audio, so inspect the ending. |
| 39 | [Separate a photo into layers](https://nanoodle.com/examples/gallery/#photo-to-editable-layers) | Reusable cutouts give the viewer an immediate editing task. Move one layer and watch for the brighter pedestal in the recomposition. |
| 40 | [Animate a pumpkin carving](https://nanoodle.com/examples/gallery/#carve-a-pumpkin) | The trace, falling pieces and candle form a clear sequence. The owl and crescent make recognizable details to track across frames. |
| 41 | [Make a character parts sheet](https://nanoodle.com/examples/gallery/#character-sprites) | Four distinct parts match the knight. Count the separate shapes on magenta and check for space around the edges before animating. |
| 42 | [Continue a storyboard](https://nanoodle.com/examples/gallery/#storyboard-relay) | The repair gets back to one seedling while the hatch still looks shut. A useful demonstration of what a second pass can miss. |
| 43 | [Turn an idea into a game you can play](https://nanoodle.com/examples/gallery/#idea-to-playable-game) | Costly to rerun, but visitors can try three different landscapes immediately. The saved game has six play checks. |
| 44 | [Build a 3D game with its own models](https://nanoodle.com/examples/gallery/#build-a-3d-game) | The knight and windmill can be inspected independently of the playable game. The saved version also has five play checks. |
| 45 | [Restore a damaged photo](https://nanoodle.com/examples/gallery/#restore-the-photo) | A persuasive before and after with a useful warning about invented jewelry. Start with the supplied damaged portrait. |
| 46 | [Make an editable SVG sticker](https://nanoodle.com/examples/gallery/#sketch-to-svg) | The sticker has 122 editable paths and no embedded bitmap. It uses 27 solid colors and five gradients, so a four-color print would still need cleanup. |
| 47 | [Animate a pixel fox](https://nanoodle.com/examples/gallery/#slice-3d) | Twelve fox poses, immediate playback and a free local change from Walk to Run make this the strongest first try. |

## How to read these results

We checked the published downloads against the local workflow files, inspected the relevant saved pictures and sampled video frames, and read the recorded run notes. The first movie comparison used mean absolute grayscale differences at 256 × 144 and a check of which image actually reached the animation step. A distance score alone cannot identify artistic quality. The tea measurement compares each pixel in each frame with its position in frame one. For the loop, the reference is the median difference between adjacent frames.

The three trial reports link to the prompts, previews and offline scoring code. Each condition had a single attempt. A small improvement here is a reason to try that version first. More scenes and repeats would be needed to rank the models generally.

# Animate drawings, backdrops and transitions

Download a workflow below and choose **Load** in the Nanoodle editor. These steps also run in the app player and downloaded HTML. Use a browser with WebCodecs and H.264 encoding, such as recent Chrome or Edge.

The first six examples also run with Chromium and FFmpeg. Use Nanoodle for JavaScript 0.27.0+, Python 0.16.0+, Rust 0.10.0+ or the local MCP server 0.13.0+ over stdio.

| Workflow | First change | What to check |
| --- | --- | --- |
| [Moon jelly](moon-jelly.noodle-graph.json) runs on your device without a key | Choose `orbit` in the **Path** choice. Set **Size (%)** to 30 and **Travel (%)** to 12 in **Moon jelly**, then press **Run**. | A smaller jellyfish makes one tighter circuit in five seconds. The water and the bell return to their starting positions. |
| [Particle backdrop](particle-backdrop.noodle-graph.json) runs on your device without a key | Pick one of seven scenes and click its preview to watch one loop. Press **Run** for an MP4. | An empty picture input gives you a whole scene. With a picture, the particles move over your own scenery. |
| [Particle morph](particle-morph.noodle-graph.json) runs on your device without a key | Change “Luna” to your name in **Lettering**. Leave the background see-through. | A butterfly breaks into sparks, spells the name in gold thread and reforms. |
| [Ink transition](ink-transition.noodle-graph.json) runs on your device without a key | Try **From center** and **One way**. Leave both pictures empty on the first run. | The ink spreads over the cherry blossoms until the lake fills the frame. |
| [Transition video](transition-video.noodle-graph.json) runs on your device without a key | Two **Transition image** steps supply the clips. Try **Wipe left** on **Transition video**. | The first image changes into a word. Watch the edge move across the frame as the landscape appears. |
| [Direct a sprite](direct-a-sprite.noodle-graph.json) uses NanoGPT credit | In **Flight path**, change “figure eight” to “orbit”. | The wings keep their own rhythm as the subject changes direction. Check the loop where the last frame meets the first. |
| [Animate a knight](animate-a-knight.noodle-graph.json) uses NanoGPT credit | Change the bow to a salute or turn off **Loop** and ask the knight to hold the bow. | Watch the helmet and plume. Select **walk** in the preview to check that the original clip still plays. |
| [Pop Pond](pop-pond/pop-pond.noodle-graph.json) uses NanoGPT credit | In the [free demo](https://nanoodle.com/examples/motion/pop-pond/), try **Early Pop**, then **Late Pop**. | The same eight-frame jump starts a second later. Open the workflow to use the selected recording in Game. |
| [Toast Flip](../teaching/toast-flip.json) uses one paid chat request | Set **Seconds per flip** to 1.2. Choice sets the duration on Animated. | Render 3D films two flips in 2.4 seconds. Slice 3D samples 24 poses for one pixel loop. |
| [Film the toast flip](toast-flip/film-the-flip.json) runs on your device without a key | Choose −35° for **Camera angle**. | Studio cam sees the other side of the toaster. Arcade cam still faces forward. |

[Switch cameras mid-flip](https://nanoodle.com/examples/motion/toast-flip/) or [open the six steps](https://nanoodle.com/#example=toast-flip). The [studio toaster](toast-flip/studio.glb) has a fixed body, a lever, one slice and three groups of crumbs. A [scripted Patchling reply](../../scripts/fixtures/toast-flip.mjs) made the [saved loop](toast-flip/studio-flip.glb). The free workflow starts with that file.

The [sprite sheet](toast-flip/poses.png) contains 24 transparent 128 × 128 frames. Read six across and four down at 10 fps. To rebuild it, save the animated sheet output of Slice 3D as `poses.png`, then run `node scripts/render-toast-sheet.mjs poses.png` from the repository root with `NANOODLE_JS` set to the companion checkout.

The [original character](toast-flip/toaster.glb) and [Kickflip animation](toast-flip/kickflip.glb) remain available for earlier shares and the [face animation example](../face/).

**See the motion without using credit.** [Preview the bow in the editor](https://nanoodle.com/#g=H4sIAAAAAAACA2WSy47bMAxFf4XQ2o90JmgBb7scDNp90YUS0bYQShT0aMYI8u-l7GbGg270uLwgj0jd1B81fGmUZ4NJDb9uyho1qIu305xVo_ISUO6uBGJtRPDaVeHlYXhTw_HQqEUNX2W7quH5SfbRIhnJd1MlktjnnEMa-t5rz2wIuzO7Ht-0C4SpnzQRxqU_FUum1e2zaScp028U3UQndb83_9BOfP3g0t46nXEH9p1LzLTAZqt03z7hHQ-f8Jy8uwJOzBNhP6Gz3rbHdkayxUmGtDKK453Wcbbs-0fpdkfZqBDZhSz2V31B0HD-wOngJ2mf5ZhnWTinBmbrJ4Q8owhmgZHjVUfTgLFhVQXDYZY8ZHMmBJKKsQHtDZDo1RKoOISENd7Bj4B-ldOVowEdHXARI2-iNbIw2AxnQh3Tqo7EHDt4QdyKprm2B3gc1-vFI6ZO3nYmG_7rsClR135I4Kk7iiDJxJVjwUZFLr72WR1kgL8lZv1l98u25ss4pGl1GPUT7j9f4JjfbXcZOu9cW_mHBdNcS9z_AiMdADXQAgAA). Compare [a looping bow](animate-a-knight.mp4) with [a bow held at the end](hold-a-bow.mp4). Both use scripted Patchling replies. [Download the animated knight](animated-knight.glb) to try the new `Courtly bow` clip alongside `idle`, `walk`, `attack` and `cheer`.

Animate a knight takes one chat request and Chromium. It needs nanoodle-js 0.30.0+, nanoodle-py 0.17.0+ or nanoodle-rs 0.11.0+. Save the new GLB or drag its model output to a new **Render 3D** step for a video. To use your own GLB, replace the model in **Knight** and describe which parts should move.

Direct a sprite makes one chat request to draw the sprite with improvements set to zero, and one to edit the flight path. Either model can return an unusable result. Motion director never pays for a repair. To keep iterating locally, save the sprite sheet and layout, use an Image input for the sheet, paste the layout and motion plan into Animate 2D, and remove the model steps.

## Render on hosted MCP

With [hosted MCP](https://nanoodle.com/guide/run-headless#hosted-mcp) 0.15.0 or later, pass the downloaded JSON object as `graph` to `price_noodle` for a free check. Use the same arguments with `run_noodle` and save the MP4 from the temporary link.

- **Moon jelly**, **Particle morph** and **Transition video** need no model or deposit.
- **Direct a sprite** can keep Draw 2D, Motion director and Animate 2D in one graph. Check the quote for the model requests and fees. Rendering adds no charge.
- **Particle backdrop** and **Ink transition** include optional Image inputs. If your server runs nanoodle-mcp 0.16.0 or later, leave them empty for the built-in scenes or [supply your pictures](https://nanoodle.com/guide/run-headless#hosted-inputs). On 0.15.0, remove those steps and their wires to use the built-in scenes.

## Run a transition locally

Download [Particle morph](particle-morph.noodle-graph.json) and run one of these commands in the download folder. The eight-second MP4 in `morph` shows the butterfly turning into the word “Luna” and back. This needs no API key.

| Installed CLI | Command |
| --- | --- |
| JavaScript | `nanoodle run particle-morph.noodle-graph.json --out ./morph` |
| Python | `nanoodle-py run particle-morph.noodle-graph.json --out ./morph` |
| Rust | `nanoodle-rs run particle-morph.noodle-graph.json --out ./morph` |

To try [Ink transition](ink-transition.noodle-graph.json) or [Transition video](transition-video.noodle-graph.json), use the matching filename. With local MCP, pass the downloaded JSON object as `graph` to `run_noodle` and open the saved MP4 path it returns.

## Make a backdrop

For a title card, connect **Particle backdrop → video** to **Video lettering → video**. To put the same effects behind a character, use **Particles** inside **Animate 2D**. This draws the character and background together in one pass.

| Scene | What moves | Try it with |
| --- | --- | --- |
| Fireflies (`fireflies`) | Warm lights drift above layered hills and swaying grass. | A cutout flying just above the horizon |
| Silk current (`current`) | Blue and pink lights follow shifting ribbons. | A title near the top of the frame |
| Star trails (`stars`) | Short arcs turn around a star over a mountain ridge. | A night photograph |
| Aurora lake (`aurora`) | Green and violet curtains ripple over an alpine lake. | A landscape photo with open sky |
| Cherry blossoms (`petals`) | Pink petals tumble past flowering branches and a lakeside gate. | A portrait or a spring greeting |
| Spiral galaxy (`galaxy`) | Stars orbit a bright core along two sweeping arms. | A spacecraft cutout on an orbit |
| Neon rain (`rain`) | A train crosses the city as raindrops stir the reflections. | A street photo for just rain and splashes |

- **Play preview** on the Particle backdrop card shows one pass without running the workflow. Choose **Stop preview** to return to the first frame. Add a photo to **Image input** to preview the effect over it. A linked photo waits until you open it. Use **Run** for a background that another step generates.
- Change **Pattern seed** (0–9999) to rearrange the particles. Keep the seed while changing **Density**, **Length** or **Particle loops** (1–4). Two loops in six seconds run twice as fast as one.
- In **Animate 2D**, choose **Auto** for the whole scene. A background picture, **Sea** or **Solid** keeps its own scenery under the particles. Without a particle effect, Auto uses a solid color behind supplied art and a moving sea behind the built-in jellyfish.
- **From plan** follows the motion plan’s `effect` setting, which defaults to `none`. Ask Motion director to “orbit through fireflies” or paste `{"path":"orbit","effect":"fireflies"}` into Motion plan. Pick another effect or **None** to override the plan locally.
- A **Choice**, **Text** or **LLM** wire to **Particles** overrides the menu on either step. For an LLM, try “Pick a backdrop for a moonlit picnic. Return just one of fireflies, current, stars, aurora, petals, galaxy or rain.” The LLM uses credit. The rendering stays local.

## Move between two pictures

Add **Transition image** and choose the effect. Both choices use `image` for the start and `image2` for the end. Switch effects to compare them on the same pictures. Open **Timing and motion plan** for the hold time, pattern seed and plan. Older Particle morph and Ink transition steps open with their effect selected.

**Particle morph** starts with a butterfly. Replace it with a cutout on `image`. The particles follow the visible part of the picture, so a transparent background helps. With **Morph**, type an **End word** (one line, up to 64 characters, blank gives BLOOM) or wire text into `word`. A picture on `image2` takes priority. With two pictures, **Auto-fit both** centers each subject and **Original** keeps the transparent margins. The example connects **Lettering** here for exact control over the lettering. For just the first picture breaking apart or coming together, disconnect the second picture and choose **Scatter** or **Gather**.

With an end picture connected, try **Picture fit → Auto-fit both** to center each subject and ignore transparent margins. New cards use this setting. The Luna example omits `morphFit`, so it opens with **Original** and keeps the padding. Set `fields.morphFit` on **Transition image** to `auto` or `original`. Framing stays outside the motion plan.

**Ink transition** reveals the second picture through a moving ink edge. Replace either example scene with an **Image input**. **Fill frame** crops the edges. **Fit picture** shows the whole picture against your background color.

Both effects default to an eight-second **There and back** loop. Choose **One way** to end on the second picture. A 10% hold in an eight-second one-way shot keeps the first and last pictures still for 0.8 seconds each. Keep the seed to repeat the pattern.

To change just a few settings, paste JSON into **Motion plan** or connect a **Text** or **Choice** step. These edits run locally.

| Effect | Example plan | What changes |
| --- | --- | --- |
| Particle morph | `{"scatter":45,"hold":15}` | The sparks stay closer and the word holds longer. |
| Ink transition | `{"direction":"center","detail":100,"playback":"once"}` | A rough-edged bloom spreads from the middle and stays open. |

Both plans accept `duration` (1–30 seconds), `playback` (`loop` or `once`), `hold` (0–40 percent of each pass at each end) and `seed` (a whole number from 0 to 9999). **Particle morph** accepts `scatter` and **Ink transition** accepts `detail`, both 0–150 percent. Ink also takes `direction` (`right`, `left`, `up`, `down` or `center`).

To describe the change in words, [direct a motion plan](#direct-a-motion-plan).

## Join two clips

**Transition video** takes the first clip on `video` and the second on `video2`. Choose **Crossfade** or a wipe to the left, right, up or down. Sound fades over the same interval. Set **Overlap (s)** to 0.1–10 seconds. The overlap shortens for very short clips. The first clip sets the shape of the output.

With two local clips, drag the slider under **Preview on still frames**. It blends the last picture of the first clip with the first picture of the second clip. Check the total time below the slider. Press **Run** for the full motion and sound.

In the [sample](transition-video.noodle-graph.json), two three-second clips overlap for one second. Press **Run** to get a five-second MP4. Replace the two image steps with **Video inputs** to use your own clips. Use **Combine videos** for straight cuts.

## Direct a motion plan

Add **Motion director**, choose **Animation or effect** and connect its `text` output to the receiving step’s `plan` input. In saved graphs, set `fields.target` on `motiondirector` to match that step.

| Receiving step | `target` | Example direction |
| --- | --- | --- |
| Animate 2D | `animate2d` (default) | Fly in a figure eight through fireflies and leave two afterimages. |
| Transition image → Particle morph | `particlemorph` | Keep the sparks close and hold the word for longer. |
| Transition image → Ink transition | `inktransition` | Spread from the center, take six seconds and stay on the second picture. |

Supply settings you want to keep in **Starting plan**. Motion director sends the direction and starting plan in one paid chat request. Patchling applies the edit locally and the director checks the complete plan. The pictures and end word stay on their own wires. Copy the result into **Motion plan** and remove the director to reuse it without another request.

## Connect the steps

- **Animate 2D**, **Particle backdrop** and **Transition image** produce a silent MP4 at 24 frames per second, 1–30 seconds long. Use **Soundtrack** for audio or **Video lettering** to put a title on the result. Change the shape to landscape, portrait or square.
- **Draw 2D** supplies two wires. Connect `sheet → image` and `layout → layout`. Set **Clip name** to a name in the layout or leave it blank for the first clip. A clip marked `loop: false` holds its last frame. Match the movie length to a whole number of clip cycles for a seamless loop.
- For a **single cutout**, connect the picture to `image` and leave the layout and clip blank. Transparent PNGs work well. A picture on `background` fills the frame and is cropped at the edges.
- To edit a plan again, connect **Motion director** to a second director’s starting plan. Choose the same target on both. Each edit uses one chat request. The renderer accepts data only. It never executes model code.
- In **Animate 2D**, a **Choice**, **Text** or ordinary **LLM** step can feed `plan` directly.

## Write a motion plan

A path name like `orbit` overrides only **Path**. A JSON plan like `{"size":30}` overrides only **Size (%)**. Any missing `path`, `size` or `travel` comes from the step’s controls. Motion director supplies all three. If a control says **From plan**, edit that value in the plan.

To try a regular **LLM** step, wire its text output into **Motion plan** and give it this prompt.

> Make a small moth hover playfully. Return only a JSON object with path, size, travel, cycles and trail. Choose drift, orbit, figure8 or bounce for path. Use whole numbers for size (20–40), travel (10–25), cycles (1–3) and trail (0–4).

For example, send this to the **plan** input to move a subject between three positions, pause at the second one, and return home.

```json
{
  "path": "custom",
  "size": 28,
  "trail": 3,
  "points": [[0, 20, 60], [30, 50, 25], [45, 50, 25], [75, 80, 60]]
}
```

| Field | Default | Meaning |
| --- | --- | --- |
| `effect` | `none` | `none`, `fireflies`, `current`, `stars`, `aurora`, `petals`, `galaxy` or `rain`. Particle loops are independent of the subject’s `cycles`. |
| `path` | `drift` | `drift`, `orbit`, `figure8`, `bounce`, `still` or `custom`. Still leaves the subject in place while its clip plays. |
| `x`, `y` | 50, 50 | Center in percentages from the left and top edges, each 0–100. |
| `size` | 42 | Long side of the subject as a percentage of the shorter frame side, 1–100. |
| `travel` | 18 | Distance from the center as a percentage of each frame dimension, 0–45. The `still` and `custom` paths ignore this setting. |
| `tilt` | 0 | Clockwise degrees, −360 to 360. Drift and figure eight add a small bank. |
| `cycles` | 1 | Whole path repetitions per movie, 1–6. |
| `trail` | 0 | Number of fading copies behind the subject, 0–8. |
| `points` | `[]` | Custom only. Supply 2–16 `[time %, x %, y %]` triples instead of center and travel. Start at time 0 and increase time to below 100. At 100 the path returns to its first point. |

The path controls the center of the artwork. Leave room for its edges, especially when tilting. Points ease in and out. To pause, repeat a position at a later time.

# Animate drawings, backdrops and transitions

Download a workflow below and choose **Load** in the Nanoodle editor. These steps also run in the app player and downloaded HTML. Use a browser with WebCodecs and H.264 encoding, such as recent Chrome or Edge.

All five files also run locally with Chromium and FFmpeg. Use Nanoodle for JavaScript 0.26.0+, Python 0.15.0+, Rust 0.9.0+ or the local MCP server 0.12.0+ over stdio. With MCP 0.12.0 in hosted mode, use **Motion director** to edit the plan and render the video locally.

| Workflow | First change | What to check |
| --- | --- | --- |
| [Moon jelly](moon-jelly.noodle-graph.json) runs on your device without a key | Choose `orbit` in the **Path** choice. Set **Size (%)** to 30 and **Travel (%)** to 12 in **Moon jelly**, then press **Run**. | A smaller jellyfish makes one tighter circuit in five seconds. The water and the bell return to their starting positions. |
| [Particle backdrop](particle-backdrop.noodle-graph.json) runs on your device without a key | Pick one of seven scenes and click its preview to watch one loop. Press **Run** for an MP4. | An empty picture input gives you a whole scene. With a picture, the particles move over your own scenery. |
| [Particle morph](particle-morph.noodle-graph.json) runs on your device without a key | Change “Luna” to your name in **Lettering**. Leave the background see-through. | A butterfly breaks into sparks, spells the name in gold thread and reforms. |
| [Ink transition](ink-transition.noodle-graph.json) runs on your device without a key | Try **From center** and **One way**. Leave both pictures empty on the first run. | The ink spreads over the cherry blossoms until the lake fills the frame. |
| [Direct a sprite](direct-a-sprite.noodle-graph.json) uses NanoGPT credit | In **Flight path**, change “figure eight” to “orbit”. | The wings keep their own rhythm as the subject changes direction. Check the loop where the last frame meets the first. |

Direct a sprite makes one chat request to draw the sprite with improvements set to zero, and one to edit the flight path. Either model can return an unusable result. Motion director never pays for a repair. To keep iterating locally, save the sprite sheet and layout, use an Image input for the sheet, paste the layout and motion plan into Animate 2D, and remove the model steps.

## Run a transition locally

Download [Particle morph](particle-morph.noodle-graph.json) and run one of these commands in the download folder. The eight-second MP4 in `morph` shows the butterfly turning into the word “Luna” and back. This needs no API key.

| Installed CLI | Command |
| --- | --- |
| JavaScript | `nanoodle run particle-morph.noodle-graph.json --out ./morph` |
| Python | `nanoodle-py run particle-morph.noodle-graph.json --out ./morph` |
| Rust | `nanoodle-rs run particle-morph.noodle-graph.json --out ./morph` |

To try [Ink transition](ink-transition.noodle-graph.json), substitute `ink-transition.noodle-graph.json` for the filename. With local MCP, pass either downloaded JSON object as `graph` to `run_noodle` and open the saved MP4 path it returns.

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

**Particle morph** starts with a butterfly. Replace it with a cutout on `image`. The particles follow the visible part of the picture, so a transparent background helps. With **Morph**, type an **End word** (one line, up to 64 characters, blank gives BLOOM) or wire text into `word`. A picture on `image2` takes priority. The example connects **Lettering** here for exact control over the lettering. For just the first picture breaking apart or coming together, disconnect the second picture and choose **Scatter** or **Gather**.

With an end picture connected, try **Picture fit → Auto-fit both** to center each subject and ignore transparent margins. New cards use this setting. The Luna example omits `fit`, so it opens with **Original** and keeps the padding. Set `fields.fit` on the Particle morph step to `auto` or `original`. Framing stays outside the motion plan.

**Ink transition** reveals the second picture through a moving ink edge. Replace either example scene with an **Image input**. **Fill frame** crops the edges. **Fit picture** shows the whole picture against your background color.

Both steps default to eight seconds **There and back**. Choose **One way** to end on the second picture. A 10% hold in an eight-second one-way shot keeps the first and last pictures still for 0.8 seconds each. Keep the seed to repeat the pattern.

To change just a few settings, paste JSON into **Motion plan** or connect a **Text** or **Choice** step. These edits run locally.

| Step | Example plan | What changes |
| --- | --- | --- |
| Particle morph | `{"scatter":45,"hold":15}` | The sparks stay closer and the word holds longer. |
| Ink transition | `{"direction":"center","detail":100,"playback":"once"}` | A rough-edged bloom spreads from the middle and stays open. |

Both plans accept `duration` (1–30 seconds), `playback` (`loop` or `once`), `hold` (0–40 percent of each pass at each end) and `seed` (a whole number from 0 to 9999). **Particle morph** accepts `scatter` and **Ink transition** accepts `detail`, both 0–150 percent. Ink also takes `direction` (`right`, `left`, `up`, `down` or `center`).

## Direct a motion plan

Add **Motion director**, choose **Direct this step** and connect its `text` output to the receiving step’s `plan` input. In saved graphs, set `fields.target` on `motiondirector` to match that step.

| Receiving step | `target` | Example direction |
| --- | --- | --- |
| Animate 2D | `animate2d` (default) | Fly in a figure eight through fireflies and leave two afterimages. |
| Particle morph | `particlemorph` | Keep the sparks close and hold the word for longer. |
| Ink transition | `inktransition` | Spread from the center, take six seconds and stay on the second picture. |

Supply settings you want to keep in **Starting plan**. Motion director sends the direction and starting plan in one paid chat request. Patchling applies the edit locally and the director checks the complete plan. The pictures and end word stay on their own wires. Copy the result into **Motion plan** and remove the director to reuse it without another request.

## Connect the steps

- **Animate 2D**, **Particle backdrop**, **Particle morph** and **Ink transition** produce a silent MP4 at 24 frames per second, 1–30 seconds long. Use **Soundtrack** for audio or **Video lettering** to put a title on the result. Change the shape to landscape, portrait or square.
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

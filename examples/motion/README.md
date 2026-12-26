# Make a looping backdrop or animate a drawing

Download a workflow below and choose **Load** in the Nanoodle editor. These steps also run in the app player and downloaded HTML. Use a browser with WebCodecs and H.264 encoding, such as recent Chrome or Edge. They are browser steps and currently have no command-line runner.

| Workflow | First change | What to check |
| --- | --- | --- |
| [Moon jelly](moon-jelly.noodle-graph.json) runs on your device without a key | Choose **Orbit** in Path and press **Run**. Add an Image input to replace the jellyfish. | The subject makes one circuit in five seconds. The water and the bell return to their starting positions. |
| [Particle backdrop](particle-backdrop.noodle-graph.json) runs on your device without a key | Pick one of seven scenes and click its preview to watch one loop. Press **Run** for an MP4. | An empty picture input gives you a whole scene. With a picture, the particles move over your own scenery. |
| [Direct a sprite](direct-a-sprite.noodle-graph.json) uses NanoGPT credit | In **Flight path**, change “figure eight” to “orbit”. | The wings keep their own rhythm as the subject changes direction. Check the loop where the last frame meets the first. |

Direct a sprite makes one chat request to draw the sprite with improvements set to zero, and one to edit the flight path. Either model can return an unusable result. Motion director never pays for a repair. To keep iterating locally, save the sprite sheet and layout, use an Image input for the sheet, paste the layout and motion plan into Animate 2D, and remove the model steps.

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

## Connect the steps

- **Animate 2D** and **Particle backdrop** produce a silent MP4 at 24 frames per second, 1–30 seconds long. Use **Soundtrack** for audio or **Video lettering** to put a title on the result. Change the shape to landscape, portrait or square.
- **Draw 2D** supplies two wires. Connect `sheet → image` and `layout → layout`. Set **Clip name** to a name in the layout or leave it blank for the first clip. A clip marked `loop: false` holds its last frame. Match the movie length to a whole number of clip cycles for a seamless loop.
- For a **single cutout**, connect the picture to `image` and leave the layout and clip blank. Transparent PNGs work well. A picture on `background` fills the frame and is cropped at the edges.
- **Motion director** sends the written direction and the starting plan to your chosen chat model. Patchling applies its edit locally. Connect `text → plan` to move a subject, or connect to a second director's starting plan for another edit. The renderer accepts data only. It never executes model code.
- A **Choice**, **Text** or ordinary **LLM** step can feed `plan` directly. Use one preset name or a JSON object. A supplied plan replaces the Path menu. Unspecified properties use the defaults below.

## Write a motion plan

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
| `travel` | 18 | Distance from the center as a percentage of each frame dimension, 0–45. |
| `tilt` | 0 | Clockwise degrees, −360 to 360. Drift and figure eight add a small bank. |
| `cycles` | 1 | Whole path repetitions per movie, 1–6. |
| `trail` | 0 | Number of fading copies behind the subject, 0–8. |
| `points` | `[]` | Custom only. Supply 2–16 `[time %, x %, y %]` triples instead of center and travel. Start at time 0 and increase time to below 100. At 100 the path returns to its first point. |

The path controls the center of the artwork. Leave room for its edges, especially when tilting. Points ease in and out. To pause, repeat a position at a later time.

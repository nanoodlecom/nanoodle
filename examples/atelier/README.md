# Foxglove Workshop

[Open the workshop](https://nanoodle.com/examples/atelier/), edit any of the three designs, then select **Open Nanoodle workflow**. The editor opens the connected fox, spell and island with your edits from all three tabs. Opening it is free. Running the full workflow uses two paid steps.

For just one card, use the **Open only** link below its settings. Spell Forge and Living Worlds run locally for free. Build 3D uses Google Helium when you run it.

**Play Foxglove Crossing** takes your portal and island into the game with the sample fox. Tap a path or a gate to walk, then tap **Jump** when the gate lights up. With a keyboard, use WASD or the arrow keys and Space. The game needs WebGL 2.

Use **Export asset** for the finished artwork. Choose **Reset** after an edit to return to the original design.

## Build 3D

Apricot is a [hand-built fox](apricot.js) with a turquoise scarf and a flower clasp. Turn the preview and try the **Idle**, **Run** and **Jump** clips. The same sample opens on the Build 3D card and stays in view until you run it.

- For a new fox, change the prompt and open it in Nanoodle. Run **Build 3D** to send the brief to Google Helium. This uses paid chat calls and the result will vary.
- To use Apricot as drawn, connect a **3D input** with the [finished GLB](samples/apricot.glb) to **Game**. The GLB also stores the build script for further edits with Build 3D.

## One spell, three game assets

[Open the connected workflow](https://nanoodle.com/#example=foxglove). Pick a biome and ask for a golden portal. Art Director sends a text brief to Helium. Patchling applies its edit to a Spell Forge plan.

Spell Forge draws the portal locally. Two wires carry the same picture. **Build 3D** sends it to Helium as a reference for the fox’s scarf. **Living Worlds** samples the color locally for the rooftops. Pick a custom island accent in the workshop to use that color instead. **Auto** restores the palette wire.

If you edit Thunder Gate, Art Director starts from the recorded plan and asks Helium for those changes. The result can vary. Use **Open only Spell Forge** for the exact settings you previewed.

## Local designs

### Spell Forge

Choose Portal, mix in 20% Lightning and use seed 17. Try swapping Lightning for Frost. At 100% the second spell takes over. Set 24 frames over two seconds for a 12 fps loop.

The **image** is a still from the middle of the loop. The **sheet** is a transparent PNG with a single row of 256 × 256 cells. The **layout** describes the clip, its frame count and its length in seconds. It also travels in the sheet as `nanoodle.sheet`. Send the sheet to Animate 2D's image input and the layout to its layout input. For a shared palette, connect the still to the other two makers.

### Living Worlds

Set the biome to Sakura and seed to 31. Lower **Forest** to reveal the paths, or **River** to change the crossing. Adjust **Village** for the buildings and **Relief** for the hills. The GLB's eight-second **Breeze** clip animates the scene.

The **map** is also in `asset.extras.nanoodleWorld.map`. The 49 × 35 grid has one sample every 25 cm. Heights are in centimetres. Walk on `.` and cross the bridge on `=`. Check reachability before placing goals, since trees and water can divide the island. The [map guide](../../scripts/atelier/world/README.md#using-the-island-in-game) includes a coordinate conversion.

## What Google Helium changed

In the workshop, expand **How Helium and Patchling set up this design** on either local design. The [two recorded edits](helium.json) used `google/gemini-4-helium` with temperature 0 and low reasoning effort. On December 29, 2026, the service reported $0.006264 for Thunder Gate and $0.0062805 for Blossom Island. The workshop replays these edits for free. **Open the paid Art Director brief** lets you change the brief and request a new edit in the editor.

Spell Forge and Living Worlds use small ParticleGAN models trained on original synthetic examples. See the [training and reproduction notes](../../scripts/atelier/README.md).

## For command-line users

The [free trio](trio-local.json) uses a 3D input for the hosted fox and runs both local makers. The [free palette exercise](foxglove-local.json) colors the village from a spell. Neither calls a paid model. Opening the linked GLB requires a connection unless you supply your own file.

The [three briefs](trio.json) run three independent paid steps in parallel. One builds a new 3D fox. Two edit plans for the portal and island. The [animation example](thunder-loop-local.json) sends the sheet and layout to Animate 2D for a two-second video.

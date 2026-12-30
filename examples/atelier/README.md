# Foxglove Workshop

Breed a long-eared fox, mix a lightning portal and grow an island with a footbridge. Then guide the fox through three gates in [Foxglove Crossing](foxglove/).

**Start in [the workshop](./)**. Change a parent, drag a slider or pick another seed. Switch between the three tabs to keep editing the same set. Press **Play Foxglove Crossing** to use all three changes together. Tap a path or a gate to walk, then tap **Jump** when the gate lights up. With a keyboard, use WASD or the arrow keys and Space. The game needs WebGL 2.

**Save all three** downloads one JSON workflow with both parents, the child, the spell and the island. Open the file again with **Open remix** or load it in the Nanoodle editor. **Local workflow** saves only the current design and its dependencies. **Plan JSON** saves just the controls. A child also needs its parents to reproduce a cross.

## Choose a starting point

| Design | Local workflow | Original workflow with one paid edit |
| --- | --- | --- |
| Apricot | [Storm fox × snow hare](apricot-local.json) | [Give the fox long ears and an apricot coat](apricot.json) |
| Thunder Gate | [Portal with 20% lightning](thunder-gate-local.json) | [Weave electric arcs around the rim](thunder-gate.json) |
| Blossom Island | [Cherry trees, river and village](sakura-local.json) | [Make a lush island for the fox](sakura.json) |
| One spell, three game assets | [Share one picture between two palettes](foxglove-local.json) | [Edit the spell with Helium](../teaching/foxglove.json) |

[All three original designs in one local workflow](trio-local.json) keeps the apricot coat, turquoise lightning and red roofs. The palette lesson changes the coat and the buildings to match the portal. Select a different family in the lesson to see what follows the wire.

For a fresh take on the whole game, [direct all three designs](trio.json). **This workflow includes three paid chat steps.** The three briefs are independent. The child also waits for its two parents. Change just one brief and run its branch to try one idea.

[Animate the gate](thunder-loop-local.json) uses two local nodes. Follow the wires from **sheet** and **layout** to Animate 2D, then export a two-second square video. Try changing the background or the path.

## Try the nodes

In **Add node**, choose **Game assets**. All three makers run locally with a seed from 0 to 9999. A picture wired into **Palette image** supplies the accent color. The picture wins over the plan, which wins over individual settings. Save the output plan to keep that sampled color without keeping the picture.

### Creature Breeder

1. Set the first parent to Frost, seed 5. Set the second to Storm, seed 7.
2. Connect the first **dna** to **Parent A DNA** on a third Creature Breeder, and the second to **Parent B DNA**.
3. On the child, set the family to Storm, seed 23, Parent B to 50%, mutation to 20%, ears to 85% and color to `#f4a261`.
4. Run it. The child gets the hare's ears and crown with a fox's body and tail. Try seed 24 to change which features come from each parent.

Connect **model** to Game for an animated GLB. **Idle** and **Run** loop. **Jump** moves the root up and down. Time the spell to **Cast** using the release time in **report**. The GLB also stores the DNA in `asset.extras.nanoodleCreature`. To copy a parent exactly, wire only that parent, set mutation to zero and ears to 50%, and clear the color and palette.

### Spell Forge

Choose Portal, mix in 20% Lightning and use seed 17. Try swapping Lightning for Frost. At 100% the second spell takes over. Set 24 frames over two seconds for a 12 fps loop.

The **image** is a still from the middle of the loop. The **sheet** is a transparent PNG with a single row of 256 × 256 cells. The **layout** describes the clip, its frame count and its length in seconds. It also travels in the sheet as `nanoodle.sheet`. Send the sheet to Animate 2D's image input and the layout to its layout input. For a shared palette, connect the still to the other two makers.

### Living Worlds

Set the biome to Sakura and seed to 31. Lower **Forest** to reveal the paths, or **River** to change the crossing. Adjust **Village** for the buildings and **Relief** for the hills. The GLB's eight-second **Breeze** clip animates the scene.

The **map** is also in `asset.extras.nanoodleWorld.map`. The 49 × 35 grid has one sample every 25 cm. Heights are in centimetres. Walk on `.` and cross the bridge on `=`. Check reachability before placing goals, since trees and water can divide the island. The [map guide](../../scripts/atelier/world/README.md#using-the-island-in-game) includes a coordinate conversion.

## What Google Helium did

Art Director takes a brief and an optional starting plan. Choose a target before running. Wire its **plan** to the same kind of maker. Helium reads text and returns an edit to `design.json`. Patchling applies the edit, then Nanoodle checks the edited settings. Parent DNA and palette pictures stay on the makers. The step requests no automatic repair if an edit fails. A returned but unusable edit can still cost money.

**Replay edit** applies the saved reply locally, resetting that design. **Show diff** displays the edit. No key or credit is needed to replay the workshop. **Original workflow** includes the paid step. Running that file in the editor sends a fresh request, which may produce a different edit and price.

The [three recordings](helium.json) use `google/gemini-4-helium` with temperature 0 and low reasoning effort. On 29 December 2026 the service reported $0.0038925 for Apricot, $0.006264 for Thunder Gate and $0.0062805 for Blossom Island. All three edits applied on the first reply. The total was **$0.016437**. These are past charges.

## How the art is made

Three small ParticleGAN generators trained on original synthetic examples supply creature traits, spell motion and island profiles. Local code builds the meshes, clips, sprites and terrain from those values. See the [training notes and reproduction commands](../../scripts/atelier/README.md) for data, measurements and limits. The original examples, game and trained parameters use the [project's MIT license](../../LICENSE). The offline page includes its third-party notices under **About the files and credits**.

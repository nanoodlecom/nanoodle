# Bracken, from a standing GLB to a game

You can start with **Build 3D**. Ask for a single standing humanoid with its feet apart, hands clear of the waist, no ground and `clips: {}`. Connect **Build 3D → Local Skeleton → Moveset → Game**. Save the standing GLB if you want to refit without paying for another Build 3D run. A normal Game run also uses a chat model.

For an unrigged character, add **Local Skeleton**, click **Load a standing goblin** and connect its **model** output to **mesh** on **Moveset**. Run the graph. Both steps work in the browser without a key. Check the front and side joint views. Replace the 3D input to fit your own standing character.

A small model writes one Patchling edit from the measurements on each fit. Keep notes short and in English. Try `lower wrists 2 points` or `reverse facing`. For exact values, try `wrists=41, reach=21.5`. You can also set `hips`, `shoulders`, `neck` and `facing` (one of +Z, -Z, +X or -X). Leave at least one field for the model. Heights and reach are percentages of character height. Review the resulting numbers and joint sheet.

For a saved rig, start with a new **Moveset** card and click **Load a rigged goblin**. Run it. Pick a name in the preview, change **Take** and run again. All 24 clips travel together in the GLB. This costs no model calls.

To try **Skeleton**, add a fresh Skeleton card and click **Load a standing goblin**. You can also connect a 3D input or 3D model card. Each Skeleton run asks the selected chat model to direct a single Patchling edit. Check the front and side views, then save the fitted GLB. Fit again only when you want different joints. To reuse an existing fit, load it through 3D input and connect that straight to Moveset.

## Workflows

Open a JSON file with **Load**. The 3D input in a saved graph needs the matching file. Bracken is a generated, original character, standing in a relaxed pose with arms and legs separated.

| Graph | Input | Calls that can cost money |
| --- | --- | --- |
| [Moveset](moveset.noodle-graph.json) | [Saved Skeleton](bracken-skeleton.glb) | None |
| [Fit locally and move](fit-locally.noodle-graph.json) | [Standing mesh](bracken.glb) | None |
| [Orchard takes](orchard-takes.noodle-graph.json) | [Standing mesh](bracken.glb) | None |
| [Fit and move](fit-and-move.noodle-graph.json) | [Standing mesh](bracken.glb) | One fit |
| [Goblin game](goblin-game.noodle-graph.json) | [Standing mesh](bracken.glb) | One fit, then Game and its review |
| [Generate a goblin](generate-goblin.noodle-graph.json) | Edit the description | Image, 3D model, Skeleton and Game |

Both Game examples ask for **Moss Gate**. Their editable prompts include a small JavaScript scene, controller, clip clock and six tests. Generation can fail. Each graph permits one review round.

Start with Enter. Hold Right and Space to approach each pod, plant the feet, alternate Punch and Kick, then run on. Try Right alone to see Flinch. The controller sets speed from each cycle’s stride. It holds the outgoing pose for a 0.13-second blend into the new move. Tests check that Walk and Run advance while the player holds the keys. Inspect the camera and play the saved page before using it.

The generation graph is a template. Run each stage separately to check the pose and surface before paying for the next one. A graph with model calls needs an available model and a key. To try the local workflow from a checkout of the website, with the matching JS runner next to it, run the command below. Chromium with WebGL 2 is required to draw the preview.

```sh
node ../nanoodle-js/bin/nanoodle.mjs run examples/humanoid/moveset.noodle-graph.json \
  --input body.model=@examples/humanoid/bracken-skeleton.glb --out ./bracken-output
```

## What to connect

- Send the `model` output to the next card’s `mesh` input. All three cards also return a PNG, a JPEG sheet and a text report. Skeleton shows the joints. Moveset’s sheet shows up to eight new clips. The preview selector offers all the clips.
- Use an upright, uncompressed, self-contained Y-up triangle GLB with space between the legs and between the hands and torso. Leave off props, floors, weapons, existing skins, morph targets and animations. Keep the finished file under 30 MiB. The initial rig has 19 joints and no articulated fingers, ears or facial controls.
- Moveset accepts a GLB from either fitting card. Choose All, Starter, Travel, Combat, Reactions or Gestures. A comma-separated list such as `Idle, Walk, Run, Jump, Kick, Flinch` also works. Choose take 1–8 and speed 0.25–3. Choose **All 8 takes** (`take: 0`) for all variations in one GLB. With the All pack that gives 192 clips, including `Run` through `Run 8`. Changing the take regenerates the poses. Changing speed adjusts the duration.
- Add custom motion to this rig with **Animated** before or after Moveset. Wire `model` to `mesh` in either direction. Earlier animation clips survive. New names get a suffix when needed. Use the names in the output report. In Game, keep the actor facing +Z in model space and move it with the controls. The eight Travel clips loop. The others finish on their last pose. For a travelling clip, divide its `travel` vector by its duration, then multiply by the player’s scale and playback rate to estimate ground velocity. Blend into Idle after a one-shot.
- Watch for hands catching the waist, large boots touching, a head that pulls the shirt, or feet sliding. Use the fitting notes to point out a facing direction or joint height. If the silhouette is merged or asymmetric, separate the limbs in the source first.

## Choose a performance per clip

Open **Individual takes** on Moveset. Choose a clip and a take. Use **Card take**
to put that clip back on the default, or remove the choice with its × button.
**Orchard · 24** loads all 24 moves on take 1 with Idle 5, Walk 3, Jump 7, Punch 4
and Kick 7. Adjust the choices to suit your character. Keep the speed at 1 to
preview the original timings.

The choices travel with the regular Clips setting. For example,
`Starter, Walk@3, Kick@7` still gives ten clips. The names in Game are `Walk`
and `Kick`. A choice can also add a clip outside the pack. Clear the choices
before selecting **All 8 takes**. A different choice for the same clip or a take
on a whole pack is an error.

## Standalone examples

The [demo builder](../../scripts/humanoid/README.md) creates Motion Studio and Bramble Run. Studio loads saved rigs and exports one clip, a 24-clip take or all 192 clips. When several characters are loaded, click the name above the move to switch. It previews one-shots on repeat. The game uses the current take at game speed. Press Enter, move with the arrows, hold Shift to walk, use Space to strike, K to kick, up to jump and down to dodge. Press P to pause and R to restart. On a phone, tap to start and use the on-screen controls. Win by collecting three seeds and running through the gate.

To fit a new static GLB inside Studio, follow the [local model setup](../../scripts/humanoid/README.md#fit-a-standing-character-with-a-local-model). The optional **Fit GLB** button talks to a chat server on the same computer and always uses Patchling. Playing, exporting and loading a saved rig need no server.

See [the network measurements and motion data credit](../../vendor/humanoid/README.md).

## Transitions in Game

Keep the clip clock in seconds. When a move changes, save the outgoing `{clip, time}` for that actor. Start the next clip at zero. Draw it with `from: previous` and `blend: Math.min(1, elapsed / 0.13)`. Discard the saved pose once the blend reaches one so wrapping a loop cannot trigger it again.

When both clips come from Moveset, Game uses a small local model to guide the arms, checks the fitted surface and corrects for the floor. It takes the current pose, so you can use different frame rates or scrub the fraction. The corrections apply only during the blend. Other players can use the GLB’s standard joint tracks and their own blending.

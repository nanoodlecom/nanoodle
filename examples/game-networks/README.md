# Glimmer Reef

[Play Glimmer Reef](https://nanoodle.com/examples/game-networks/) · [Try the two-node narrator](https://nanoodle.com/examples/face/echo-steps/)

Guide the gold pufferfish through five pearls in 20 seconds. Anemones bounce you away. Each jellyfish sting costs three seconds. The guide counts down the remaining pearls.

Open [the page](index.html) with the matching Nanoodle site checkout or play the packed HTML file on its own. Both run locally without a key. The fish, coral, jellyfish and playfield are original Canvas drawings. The example is hand-authored using the same game kit available to the Game node.

- Tap or press Enter to start. Use the arrows, WASD, a tap or a drag to swim.
- Press Space or **Dash** to slip through the jellyfish safely. Wait for the gold dash meter to refill before dashing again.
- Press **P** or **Pause** to stop the clock while changing styles. Enter restarts a dive. The best time lasts until the page closes.

## Try the networks

Start with **Steering Network → Evade**. The jellyfish swims away from you. Switch to **Seek** while you play and watch it turn back.

| Node | Game input | What to look for |
| --- | --- | --- |
| Collision Network | `collision` | Hold Right from the starting point. Compare how far the first anemone sends you back with Rubber and Gel. |
| Effects Network | `effects` | Swim straight up to the first pearl. Compare the particles from Sparks and Bloom. |
| Steering Network | `steering` | Seek, Orbit and Evade change how the jellyfish moves relative to the fish. |
| Voice Network | `voice` | Tap the waveform to hear the current caption. **Mute** keeps captions on. |

Readouts show the last anemone’s rebound coefficient, the latest burst size and jellyfish speed in game pixels per second.

Each node sends its `network` output to one Game input. The game uses the resulting `window.kitNetwork` methods for contacts, particle launches, jellyfish velocity and spoken updates. Its own rules decide when a pearl counts, how much time a sting costs and who wins. Jellyfish can float over the fixed anemones. Only the bell stings.

**Adjust strength and seed** lets you tune each style. Strength runs from 0 to 100. A seed from 0 to 9999 changes the learned variation while keeping it repeatable. **Save workflow** downloads the [five connected nodes](noodle-graph.json) with your chosen styles, strengths and seeds. On the site, **Open in editor** carries those same settings into a new tab. From the offline copy, choose **Load** in a Nanoodle editor with the Network nodes and select `glimmer-reef.noodle`. The four Network nodes run locally. Running **Game** sends the brief to a paid model and builds a new game. Results will vary. The workflow contains the brief and settings. Keep the packed HTML to replay this exact game.

## Pack and check

Use a matching sibling `nanoodle-js` checkout or set `NANOODLE_JS` to that directory. Run the commands from the site root. Keep the output outside this checkout.

```sh
node examples/game-networks/pack.mjs ../glimmer-reef.html
SHOTS=../reef-shots node examples/game-networks/smoke.mjs ../glimmer-reef.html
node examples/game-networks/smoke.mjs
```

The packer checks the offline copy of the workflow in `index.html` against `noodle-graph.json`. Update both when changing the brief, wires or defaults. It replaces the site engine with Game’s self-contained page and verifies that the original source can be recovered for editing.

The browser check uses Playwright and defaults to Chromium. Set `NANOODLE_TEST_BROWSER` to `firefox` or `webkit` to test another engine. Set `NANOODLE_PLAYWRIGHT` to Playwright’s module entry point and `NANOODLE_CHROME` to a custom Chromium executable if needed. It checks keyboard and touch play, pause, restart, workflow export and an offline run of Game’s scripted plays, including replay of the winning keys. With no HTML argument it serves only local site fixtures and applies the examples policy in `_headers`. It blocks unexpected requests in both modes.

## Compare styles and save the game

Open the [Network lab](lab/) or choose **Compare styles side by side** in
Glimmer Reef. Pause and drag the timeline to inspect a contact, a burst or a
chase. Pick one style per group. The game and lab share just the style,
strength and seed in the URL fragment. Each card ignores invalid settings.

**Save playable game** downloads one self-contained HTML file. The lab uses
the same source assembler as `pack.mjs` and the same page builder as Game.
**Save workflow** keeps all five cards and their wires in `glimmer-reef.noodle`.
You can also open the three movement and effects cards or download them as `network-cards.noodle`.
A single network’s settings still download as JSON.

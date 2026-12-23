# vendor/next-action — schema · bake · frequency · ring · cold-start · branches

## Rebuild the branch data

After any change to a card's ports or node types in `index.html`, run this from the repo root and commit what it writes:

```sh
node scripts/bake-branch-data.mjs --rebuild
node scripts/check-branch-engine.mjs && node scripts/check-branch-model.mjs && node scripts/check-branch-menus.mjs
```

It needs Node 24 and a `python3` with numpy and torch (`PYTHON=...` picks another). The committed file was made with
Python 3.11, numpy 1.26 and torch 2.14.1, CPU only; the same machine and versions give the same bytes. It takes two to
five minutes and about 5 GB of memory, since six nets train side by side. `--work DIR` keeps what it makes.

It builds the training states, trains five nets that each miss a fifth of the example graphs and one on all of them,
scores the five (`scripts/eval-branch.mjs`, about 20 s), picks each mode's threshold, and writes `branch-data.mjs` and
`scripts/fixtures/branch-expect.json`, the answers the checks repeat. A mode that cannot reach 60% right cards is
switched off, and the printed table says so. No number is typed by hand. After a change to `branch.mjs` alone, rebuild too.

A removed or renamed node type or port does not stop the rebuild: an example card of a type that is gone, or fed through
a port that is gone, is left out along with everything downstream of it. A branch treats an input as required only if the
example graphs mostly wire it, so a newly added port starts optional. The rebuild prints how much it left out and which
inputs it made optional; read that line. `check-branch-engine.mjs` also has hand-written canvases that name a few cards
and inputs (Speech, Lipsync, Inpaint and others), so removing one of those means updating its case.

New example graphs enter through `node scripts/bake-branch-data.mjs --corpus GRAPHS.jsonl`, one graph per line as
`{family, split, nodes: [{id, type}], links: [{from: {node, port}, to: {node, port}}]}`. Only types and wires are kept.
The exporter that wrote the current file is not in this repo.

| Product | Paths |
| --- | --- |
| · 2 | `schema.json`, `encode.mjs` |
| · 4 | `scripts/bake-next-action.mjs`, `corpus/gallery-synth.json` |
| · 3 | `frequency.mjs`, `corpus/frequency-tables.json` |
| · 5 | `ring.mjs` — flagged local action ring (memory / localStorage; local `export()` only) |
| · 6 | `cold-start.mjs`, `firstNode` / `firstTrio` in `corpus/frequency-tables.json` (library + checks; no chips on the canvas) |
| · 1 | `hints.mjs`, `scripts/check-next-action.mjs` |
| branches | `branch.mjs`, `branch-data.mjs` — short wired chains to add, and votes for the next card. See below |
| port | `port-suggest.mjs`, `corpus/port-suggest.json` — wire-drop rank + drag ring only |
| · 21 | `port-highlight.mjs` — graduated likely/fit/dim rings on target ports while dragging |
| recipe | `recipe.mjs`, `corpus/recipes.json` — confident gallery completions re-rank Suggested rows, and pin that next type to the top of a typed add-search hit list when it is already a hit |
| slop | `anti-slop.mjs`, `corpus/anti-slop.json` — soft re-rank away from a shallow Text→LLM loop |
| layout | `deoverlap.mjs`, `auto-tidy.mjs`, `collision-nudge.mjs` — slide an overlapping add apart |
| bridge | `dual-select-bridge.mjs` — Product · 37 selectable wire preview; hover/focus reveals connect, click/Enter/Space accepts |
| · 39 | `drop-on-node-auto-wire.mjs` — Product · 39 drop-on-node auto-wire |
| memory | `suggestion-memory.mjs` — local accept/ignore reweight of suggested adds |
| · 36 | `move-align-snap.mjs` — single-node drag H/V align guides + soft snap |
| · 20 | `first-node.mjs` — empty-canvas firstNode rank + firstTrio follow-ups in add menus; stable first seat |
| · 48 | `quickadd-after-abort.mjs` — after abort opens `#quickadd`, origin-fit Suggested re-rank |
| · 40 | `dblclick-dangling-add-wire.mjs`, `scripts/check-next-action-dblclick-dangling-add-wire.mjs` — double-click dangling port → top gallery add+wire at free seat |
| · 49 | `run-fail-port.mjs` — after a missing-input run failure, briefly pulse that port then keep a static error ring until corrected or retried |
| · 22 | `dangling-nudge.mjs` — after idle, pulse one confident dangling output that still has a live partner |
| · 24 | `model-suggest.mjs`, `corpus/model-suggest.json` — gallery-common models first in the picker; a flat prior leaves today’s order unmarked |
| · 26 | `add-search-popular.mjs` — a confident add-search match lifts a gallery-popular type; an empty or ambiguous query does not |
| · 27 | `selected-output-consumer.mjs` — a selected free output ranks fitting consumer types first in Add; a flat prior leaves the list alone |
| · 33 | `continue-port.mjs` — right after a wire, pulse one leftover port on those two nodes when a live partner remains |
| · 34 | `multi-tidy-suggest.mjs` — pulse Tidy only when Arrange would move or unstick the selected cards |
| · 38 | `recent-type-recency.mjs` — when stronger Suggested sources are quiet, one clear recent add lifts with “you just used this” |

Product · 36 draws faint move-align guides via `move-align-snap.mjs` during single-node drag (no tip panel).
The editor reads scores from `editor-surface.mjs` and shows them inside existing
menus (add-node, wire-drop quick-add, model picker). Product · 48 re-ranks abort→`#quickadd` Suggested rows via `quickadd-after-abort.mjs`. There is no floating
next-action panel and no ghost node. `?product=` does not mount one.
`?na=0` or `?product=off` disables hints; a failed load does the same, and
menus stay unchanged.

## Branches

`branch.mjs` looks at cards and wires (types and ports only, no text) and answers four questions:

| Mode | Question | Answered by | Now |
| --- | --- | --- | --- |
| `next` | Which card comes next? | count table | off |
| `forward` | What could use this output? | small network | on |
| `backward` | What could fill this input? | small network | on |
| `between` | What could join these two cards? | count table | on |

**It reads the pipeline you are working on**: every card wired to the selected or dragged card, however indirectly, plus
cards with no wires. Other pipelines on the canvas reach neither the net nor the rows. A row wires from your own pipeline
whenever an output there fits, even one already in use, nearest first; failing that, from a loose card. So a row never
joins your pipeline to a separate one, such as a Soundtrack over your video and music made elsewhere on the canvas. Drag
that wire yourself. ("Connect through" joins the two cards you select, wherever they are.)

The network is one autoregressive net: 13,484 numbers, stored as text in the generated `branch-data.mjs`, trained on
`forward` and `backward` rows. It is **not** a GAN. ParticleGAN 0.19.1 was trained for the same job, on an earlier
encoder, and lost in `forward`, `backward` and `between`.

Figures on 2026-12-23, out of fold, one seed, with 0, 1 and 3 unrelated example graphs beside the canvas. The current
ones are in `meta.modes` of `branch-data.mjs`.

| Mode | Menus with rows | Right cards |
| --- | --- | --- |
| `forward` | 14% / 14% / 15% | 64% / 64% / 62% |
| `backward` | 14% / 14% / 14% | 63% / 63% / 63% |
| `between` | 68% / 67% / 67% | 61% / 61% / 61% |

- **Right cards** is the share of added cards that the author also added. It says how well rows match the example
  graphs, not how useful people find them. No real user history exists.
- **Menus** is what people see. `branchRows` in `index.html` hides one card on one wire (the ordinary rows cover it), a
  new LLM with nothing to do, a row that Run would stop on, a row that borrows an unfinished card, and more: "Client helper networks" in
  [CONTRIBUTING.md](../../CONTRIBUTING.md) has the list. The scores go through that same function. The example graphs
  hold no words, so the scores take every unwired text field as filled in, except the input a `backward` row fills. They
  have no model list, so they do not hide rows that no listed model fits. Real menus can therefore show fewer.
- **Thresholds are picked for 62% on four folds and scored on the fifth**, which has no say in either. The margin over
  the 60% floor is fixed, and one seed is noisy by a point or two, so read these as about 60%.
- **`next` is off.** At that margin its held-out menus miss 60% right cards: 46% for the count table (rows in 1% of
  menus), 57% for the net and table together (11%, from a net not trained on `next`), and 59.8% with a net that also
  learned `next` rows (9%, and fewer right cards in `forward`). It cleared 60% only once the margin was raised until it
  did. The menus keep the count-table rows of `frequency.mjs`.
- **Rows that add cards from nothing are rarer than rows that follow an output**: `backward` often has only the anchor to
  go on, because the rest of the canvas is another pipeline.
- **The test split was read once**, for an earlier three-network build. It has not checked this file.
- **Silly rows are dropped**, though the authors sometimes built them. A row goes when it adds a card that already sits
  unused and could be wired instead, or wires one output into the same new card twice. An unused Text does not block a new
  one for a prompt box, because authors wrote a new one there more than half the time.

### Use from the editor

```js
const { branches } = window.__nextAction;          // absent when hints are switched off
await branches.ready;                              // true, or false when it could not load
branches.prepare(graph, query);                    // compute when idle
branches.peek(graph, query);                       // a prepared answer or null, never computes
const { rows } = branches.compute(graph, query);   // now; null before it is ready
branches.validate(rows[0], graph, query).ok;       // check again right before inserting
// query: { mode:"forward", from:{node,port} } | { mode:"backward", to:{node,port} } | { mode:"between", a, b }
//      | { mode:"next", selectedId }              -> { votes:[{type,share}], shown }: use the first `shown`
// row:   { key, types, finalKind, confidence, nodes:[{type,fields?}], links:[{from:End,to:End}] }
// End:   { new:index, port } | { node:id, port }
```

- Give each card its enabled sockets as `inputs: [names]`. Without it, sockets that need a capable model count as closed.
- Give Video→frames, Custom endpoint and Render 3D their live `outputs: [[name, kind]]`.
- Set a new card's `fields` before wiring it. A new card may need a model that takes the input a row wires.
- When `next` is on, its votes lead the Suggested rows and today's rows follow, three in all. An empty canvas keeps its
  first-card rows. When it is off, `votes` is empty and the menus keep today's rows.
- The files load after mount in idle slices, and an open menu is not repainted when they arrive.

## Checks

```sh
node scripts/check-next-action-schema.mjs
node scripts/check-next-action-bake.mjs
node scripts/check-next-action-frequency.mjs
node scripts/check-next-action-ring.mjs
node scripts/check-next-action-cold-start.mjs
node scripts/check-next-action.mjs
node scripts/check-next-action-port-suggest.mjs
node scripts/check-next-action-port-highlight.mjs
node scripts/check-next-action-dual-select-bridge.mjs
node scripts/check-next-action-drop-on-node-auto-wire.mjs
node scripts/check-next-action-recipe.mjs
node scripts/check-next-action-anti-slop.mjs
node scripts/check-next-action-deoverlap.mjs
node scripts/check-next-action-move-align-snap.mjs
node scripts/check-next-action-suggestion-memory.mjs
node scripts/check-next-action-quickadd-after-abort.mjs
node scripts/check-next-action-votes.mjs
node scripts/check-branch-engine.mjs
node scripts/check-branch-model.mjs
node scripts/check-branch-menus.mjs
node scripts/check-next-action-first-node.mjs
node scripts/check-next-action-run-fail-port.mjs
node scripts/check-next-action-dangling-nudge.mjs
node scripts/check-next-action-model-suggest.mjs
node scripts/check-next-action-add-search-popular.mjs
node scripts/check-next-action-selected-output-consumer.mjs
node scripts/check-next-action-continue-port.mjs
node scripts/check-next-action-multi-tidy.mjs
node scripts/check-next-action-recent-type-recency.mjs
node scripts/check-smallnet.mjs   # catalog still empty
```

Product · N / Fun labels only. Never commit `.bin` under `vendor/next-action/`.

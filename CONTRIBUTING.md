# Contributing to nanoodle

## Share a workflow or a problem

If you use NanoGPT, your next useful app is a good contribution. Use the
[workflow form](https://github.com/nanoodlecom/nanoodle/issues/new?template=share-workflow.yml)
to share what it does and its full nanoodle share link. A short task
description is enough. Run cost and whether you have used it again are
optional. The maintainer can review submissions for the examples or app
showcase with credit to the author.

For a failed run or a confusing step, use the
[problem form](https://github.com/nanoodlecom/nanoodle/issues/new?template=workflow-problem.yml).
Describe what you tried, what you expected, and what happened. A share
link is optional. A small reproducible example helps if it is safe to share.

GitHub issues are public after you submit them. A full share link contains
the graph and may include prompts, inputs, or samples. Remove private
material, API keys, and OAuth tokens before posting. The editor does not
send your workflow or feedback to GitHub automatically.

In an app, **Share** can copy a link with a previous result, even if the
form still shows its original inputs. To leave that result out, clear
**Include sample results** and use the new link. Check the copy in a
private window. [Try this with the greeting app](https://nanoodle.com/guide/share-links#greeting).

## Update an example

Start with what someone can make. Say which input to change first and what to
look for in the result. Keep one specific limitation visible, even if a review
step gives the result a passing score.

| What you’re changing | Where to edit |
| --- | --- |
| Built-in example | `examples/cards.json` and the corresponding current workflow under `examples/gallery/` or `examples/teaching/` |
| Gallery evidence | `examples/gallery/samples.json` and `scripts/lib/gallery-editorial.mjs`. Keep captured graphs and outputs intact. A revised graph gets its own workflow file and SHA-256. |
| Community library | Edit the graph, catalog and worked check in [Awesome Noodles](https://github.com/nanoodlecom/awesome-noodles/blob/main/CONTRIBUTING.md), run its tests, then import the reviewed revision below. |
| Article | `examples/field-notes/catalog.json`, the current workflow JSON and any public sample files. Record the original URL, byte length and SHA-256 in `media/sources.json`. Explain model replacements or reconstructions in `change`. |
| Guided lesson | `guide/greeting.json`, `guide/fox-view.json` or `examples/conditional-execution/noodle-graph.json` and the step instructions in `scripts/lib/workflow-tutorial.mjs`. |
| Community share | `examples/community/`. Preserve attribution and check the editor or player link. |
| Hosted MCP download | Keep an exact copy of each public graph in `scripts/fixtures/mcp/`. Review its editor notes in `scripts/lib/mcp-workflows.mjs`. |

Keep input IDs stable. An older script may refer to an input by ID. When the
same workflow also has a saved guide, keep its instructions in sync with
the card. Avoid changing a captured run to match a newer provider catalog.

When a field note suggests running a workflow through hosted MCP, check
the exact share link and named inputs with the free `price_noodle` tool.
Include the intended payment method. Show the provider cost and the
expected charge with fees separately. Label any deposit and explain
what comes back. If the check fails, report the blocker to the maintainers
and give readers a working way to run the same graph.

From the site repository, use Node 24.22.3 or a newer supported release.
The first command imports the library from a sibling checkout. For a site-only
change, omit its `--graphs` option to use the committed snapshot.

```sh
node scripts/sync-examples.mjs --graphs ../awesome-noodles/graphs
node scripts/sync-workflow-pages.mjs
node scripts/sync-gallery-samples.mjs
node scripts/sync-guide-examples.mjs
node scripts/gen-changelog.mjs
node scripts/check-workflow-library.mjs
node scripts/check-i18n-coverage.mjs
node scripts/check-example-models-offline.mjs
```

For a model recipe, the import reads the short observation and exercise
from `recipe-checks.json` beside the catalog. Awesome Noodles verifies the
source line in the original run notes. Keep those notes intact. Compare the
worked example on the library page with **Details** in the editor. Check
**Recipe and run notes** as well.

Open **Outline** and find each additional input in `also` by name. Make
the suggested edit directly on the canvas. Try **Read text** and **Copy**
after changing a prompt. Follow the names under **Receives from** and
**Sends to** and compare them with the recipe’s connections table.

When a gallery example has a recipe, match its title, task, first edit,
related steps and result check in `examples/cards.json`. The editor takes
the earlier observation and exercise from the recipe. For a variation,
write an edit for that version in `alternateEdits` in
`scripts/lib/gallery-editorial.mjs`. Try both its original download and its
current link. The crab and kite should never get the robot’s instructions.

Translate new sample results and before-run warnings in the five language
maps in `index.html`. The warning can combine the cost of a second attempt
with a recipe note. Use the complete English sentence or paragraph that
`check-i18n-coverage.mjs` prints as the key.

The editor recognizes named links, exact portable copies and downloaded
examples. A named library or article link also verifies the public file’s
digest before opening it. Regenerate all outputs together after editing a file.

The [Nano](https://nano.nanoodle.com/) and [NEAR](https://near.nanoodle.com/)
pages publish independent versions of some recipes. Run
`node scripts/check-mcp-examples.mjs --live` to compare each editor link and
its JSON download with the reviewed copy. The check only reads public pages
and files. Running it without `--live` checks the local index.

The initial set was captured on 2026-12-13. Both networks use the same files
except for the 3D recipe, whose NEAR copy has a `near-` prefix. Character
Sprites already has a fixture in `scripts/fixtures/iron-verdict-open-url.txt`.
Keep earlier digests working when a hosted graph changes. Review new prompts,
models and input labels before reusing any notes. The editor uses the
library’s coordinates for a file with no placement data. It never copies the
current recipe’s instructions into the model inputs.

The daily **Example model audit** also checks the published recipe source.
To reproduce the comparison, add `--check` to the first command above. A new
recipe can have a working portable link while its short link still needs a
site update. Review the differences before importing the catalog and graphs.
The audit only checks the files. It never publishes them.

A rating can be a separate result. The `revision` field in the source
catalog records which extra request a full run makes. Test the notice on
the library card and in the editor before running. For a local edit, give
`practice.result` a concrete check based on the saved inputs. **Use sample**
fills empty slots. Replacing a clip or changing the settings should bring
back the general result check.

If an audio or video input changes, update its source entry in
`examples/practice/sources.json` or `examples/field-notes/media/sources.json`.
Then run `node scripts/sync-examples.mjs --previews` with FFmpeg and ffprobe
installed. It measures the durations for cost estimates and makes one small
still per video. Review and remove obsolete stills in `examples/input-previews`.
The filenames include part of the source checksum.

The five translated welcome pages use both train stills from **Join two shots**.
After changing the sample, the button names or the lesson, run
`node scripts/gen-lang-pages.mjs` and `node scripts/check-lang-pages.mjs`.
Keep the pictures in playback order. Check the cut time and the sound in
the saved preview. The browser tests follow each translated link and compare
its instructions with the editor controls.

Verify live model IDs and settings with `node scripts/check-example-models.mjs`.
After a reviewed provider change, refresh the small test catalog with
`node scripts/refresh-example-fixture.mjs`. Both commands read public catalogs.
Neither generates results. Inspect real outputs separately and report the run
date and cost when making quality claims.

Follow the Playwright setup in [.github/workflows/first-run.yml](.github/workflows/first-run.yml).
Run `node scripts/smoke-examples.mjs` for the editor and player,
`node scripts/smoke-workflow-pages.mjs` for the library and guides, and
`node scripts/smoke-first-run.mjs` for the signed-out experience. These tests
use fixtures and fail on unexpected requests. No account or paid run is needed.

Run `node scripts/smoke-offline.mjs` to check a first visit. The test opens
a hosted example, a field note and a library workflow in separate browser
profiles. It edits an input, stops its local server and reloads the editor.
The workspace should keep the edit. The original named download should
stay unchanged. Open **Updates** to see the field-note text. External
articles, media and remote model calls still need a connection. This test
also checks a stalled service worker installation. Set `NANOODLE_TEST_BROWSER`
to `firefox` or `webkit` to repeat the test in those engines.

To try a change to the noodles, export the CSS from the
[brand studio](https://branding.nanoodle.com/studio/) and add it after
the current styles on a local copy of the editor. Reload the copy or call
`redraw()` after changing a bend. Keep the versioned brand files intact.
The default wire is 2.5 px wide with a 14 px click target.

To add a step, give it a drawing in the
[icon library](https://branding.nanoodle.com/icons/). Use the current
kit’s `components/icons.json` as the source for the local copy under
`brand/`. Keep the step’s visible name alongside the symbol. Its color
follows the primary output, so changing a custom endpoint from text to
audio should also change its header. Run `node scripts/sync-brand-icons.mjs`
after updating the local copy. This embeds the same drawings in the editor,
the standalone player and shared previews. Run `node scripts/check-brand-icons.mjs`
to check their labels, shapes, install icons and preview descriptions.

Run `node scripts/check-share-card.mjs` to check the layout of the example
previews and `node scripts/smoke-brand.mjs` to try a draft at both screen
sizes. The browser test also compares the images sent to a local copy of
the short-link endpoint. Anyone who sees a preview can read custom step
names. Keep private information out of them. The picture omits prompts,
notes and media. The link itself can still include text and settings.

To check the outline, run `NANOODLE_TEST_GROUP=files node scripts/smoke-examples.mjs`.
It opens each workflow on the whole canvas, compares the names and directions
in **Outline** with the saved wires and checks that **Read text** preserves
long instructions. Opening rows or following a wire should leave the graph,
selection and camera alone. The magnifier should zoom to the requested box.

The `links` group covers renaming, disconnecting and undoing an edit and
opens the lessons in six languages. The phone tests rotate the screen
with multiple rows open and after an explicit zoom. They check the cost
note, keyboard scrolling and touch targets. Rotation should keep a framed
box visible and preserve a manual pan or zoom.

Some people will reopen a file or portable link from before the recipe
update. The file tests in CI also load 113 of those downloads. To run the
same check locally with the earlier revision available, use a clean temporary
folder for the JSON files.

```sh
old=$(mktemp -d)
git archive 3d85e98218b3e6ce8e9c5ac9e93e5c2330eafb7d examples/library 'examples/gallery/*workflow.json' | tar -x -C "$old"
NANOODLE_EARLIER_EXAMPLES="$old/examples" NANOODLE_TEST_GROUP=files node scripts/smoke-examples.mjs
```

The fingerprints in `scripts/fixtures/earlier-guides.json` identify the
exact published graphs. Keep the earlier prompts, report limits and cost
warnings intact. Check the steps and wires before reusing example notes.
An edited file should open without those notes. Named links always
require the current digest.

For the greeting, fox view and three writers, keep the links in the guides
and their JSON downloads together. Run `node scripts/check-workflow-docs.mjs`
to compare them. The three-writer download includes test cases and an old
gate for compatibility. The link includes only the current workflow.
Run `node scripts/smoke-decider-branches.mjs` to verify the expected calls
and skipped steps for each route with simulated replies. The same graph lives
in the JavaScript, Python, Rust and MCP test fixtures.
Keep the first edit and final check specific to the workflow. For a new
kind of step, add its tip and translations in `index.html`. Run
`node scripts/check-i18n-coverage.mjs` to catch missing translations or node names.

To check the input previews and app forms, run
`NANOODLE_TEST_GROUP=apps node scripts/smoke-examples.mjs`. It checks the
title, task, input labels and sign-in state on phone and desktop. It plays
each sample input, seeks within it and confirms that the workflow still
points at the same file. It runs the greeting and the five local edits,
uploads the practice files, plays both fox clips and checks the
copied commands with a private clipboard and a fake key. A workflow that
generates a 3D model should point to the editor instead of offering Run.

A video can also use an existing sound as a reference. For example,
[the six thumps](https://nanoodle.com/guide/field-notes/#clay-kitten)
have a local listening copy and a public MP3 URL for the video model.
Keep the two files identical. Running this workflow should request only
a video. The editor and the downloaded app use the same preview and
price calculation. Edit `scripts/lib/video-reference.js`, run
`node scripts/sync-video-reference.mjs` and check both copies with
`node scripts/check-sound-first-video.mjs`.

For each saved video or audio result, including alternative takes, record
its SHA-256 in `examples/gallery/samples.json`. Add a short description
to `examples/gallery/recordings.json`. Point out one change to watch or
listen for. Use `silent` only for a video without a sound track.

For `voice`, `song` or `scene`, add an English `.en.vtt` file beside the
recording. Listen to the actual take. Include speech, lyrics, speaker changes
and distinguishing sounds. Check the start and end of every cue against
playback, including any cut-off words. Two takes can share a caption file
only when the words, sounds and timing agree. The guide and gallery build
readable transcripts from those same cues. Run both sync commands above.

Run `node scripts/check-recording-notes.mjs` with `ffprobe` installed to
check file hashes, audio tracks, timing and coverage. Keep cues in order
without overlap. Use plain text, up to two lines of 42 characters each and
a reading speed of at most 20 characters per second.

Run `node scripts/smoke-recordings.mjs` to test playback. This serves
each file as a whole, like the public host. The controls should load only the
chosen recording, seek and replay without a second download. With scripting
off, the controls, transcript and original download must still be available.
With scripting on, check that the first and last cues activate when seeking.
The [local edits](https://nanoodle.com/guide/local-edits) use the same player for
the three video comparisons. Keep their posters, MP4s and English captions in
`examples/gallery/local-edits/`. Four short WAV files demonstrate the two
voice cuts and the ends of the rain tracks. Test these on the same page.

The guides pin the exact contents of `examples/gallery/recording.js` and
`examples/library/search.js`. After a player change, run the sync commands for
the gallery and guides above. For a search change, run
`node scripts/sync-workflow-pages.mjs` to update both directories. The editor
opens them with `#find=` and the encoded search terms. Test the links in
`smoke-examples.mjs` and both directory filters in `smoke-workflow-pages.mjs`.
Review the new hash in `_headers`. To accept the updated content policy,
run `GOLDEN_UPDATE=1 node scripts/check-deploy-config.mjs` and review the
diff for `scripts/fixtures/deploy-headers-csp.golden.json`.

Keep one free exercise on each comparison page. Link to the same example
tested in the editor and a worked result in the guide. After editing a
question or answer, run `node scripts/check-comparison-pages.mjs --write`
to refresh its structured data. The same command without `--write` checks
the links and questions. `smoke-workflow-pages.mjs` follows each result
link with and without JavaScript and checks the phone layout.

Install the browsers and media libraries listed in the first-visit workflow.
On a headless Linux machine, give the browser an audio device. The workflow
uses a silent PulseAudio output so playback time advances without speakers.
Use `firefox` or `webkit` to replay the local examples in another browser.

```sh
NANOODLE_TEST_BROWSER=firefox node scripts/smoke-recordings.mjs
NANOODLE_TEST_BROWSER=webkit NANOODLE_TEST_GROUP=media node scripts/smoke-examples.mjs
```

After publishing a field note, check what a signed-out reader sees on
[Subnano](https://subnano.ai/@nano_maxi). Set `articleTitle` to the published
headline and `title` to a short task name. Readers can search either title
and the models in the linked workflow. The live check compares the headline
to the article. Use the same Playwright setup.
For [the train](https://nanoodle.com/guide/field-notes/#gingerbread-train),
use `gingerbread-train`. Find other slugs in `examples/field-notes/catalog.json`.

```sh
node scripts/smoke-field-notes.mjs gingerbread-train
node scripts/smoke-field-notes.mjs --desktop three-new-inputs
NANOODLE_CHROMIUM=/path/to/chrome node scripts/smoke-field-notes.mjs --play domino-material-sounds
```

The default check uses a phone viewport. It checks the headline, canonical
URL, workflow and download links, gallery variants, image descriptions and
table width. `--play` also decodes the pictures and starts every embedded
video in a browser with H.264 support. Omit the slugs to check the whole
collection. This makes live requests for public content and can transfer
hundreds of megabytes. It needs no login and makes no generation calls.

Run `node scripts/check-workflow-docs.mjs` for the greeting and both loopback
servers printed in the guide. Use `node scripts/smoke-workflow-cli.mjs` with
sibling checkouts of `nanoodle-js` and `nanoodle-py` to compare workflow
interfaces and execute the free tutorial. With FFmpeg and ffprobe installed it
also replays all five local video edits and checks the resulting files. Keep
practice sources and checksums in `examples/practice/sources.json`, and update
the expected frames, sound or duration in `scripts/lib/practice.mjs` when the
example changes.

For **Video → frames**, check which pictures appear as well as how many.
The 60 fps test clip lasts one second. Reading backward with a 0.1 second
gap should give pictures 59, 53, 47, 41, 35, 29 and 23, counting from zero.
The first-visit test reads the clip through the browser’s native player.
It also uploads the clip to a shared app and runs its downloaded HTML
offline. The media test checks a link to the same file and counts downloads.

To recreate `scripts/fixtures/rotoscope/fast.mp4`, run this from the site
root. Each picture is a different shade from its neighbors. Keep the
formula in sync with `scripts/lib/frame-check.mjs`. This replaces the clip.

```sh
python3 - <<'PY'
import subprocess

pixels = bytearray()
for index in range(60):
    gray = 24 + 16 * ((index * 5) % 13)
    pixels.extend(bytes([gray]) * 3 * 32 * 32)

subprocess.run([
    "ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo",
    "-pix_fmt", "rgb24", "-s", "32x32", "-r", "60", "-i", "pipe:0",
    "-an", "-c:v", "libx264", "-threads", "1", "-qp", "1", "-g", "15",
    "-bf", "0", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
    "scripts/fixtures/rotoscope/fast.mp4",
], input=pixels, check=True)
PY
```

The free 3D tutorial in `guide/run-headless.html` uses `guide/fox-view.json`.
Render the gallery’s `Fox.glb` at 35° and 125° to reproduce the two PNGs.
The kettle comparison shows frames from the last step of
`examples/field-notes/seed3d-kettle.json`. Use the original GLB linked in
the article as the input to **Render 3D**. Arrange the eight frames in two
rows of four, in playback order. No generation call is needed.

Use `node scripts/smoke-workflow-runs.mjs` for an offline replay of the
catalog with the JavaScript runner. Install FFmpeg, ffprobe and
Chromium. Set `NANOODLE_CHROME` to the browser executable if it isn’t on
your path. This checks each step, Join text, model choices and final outputs.
Empty media inputs get local files. Simulated provider responses exercise
the wiring. Use a real saved output to judge the quality of a model’s work.

Run `python3 scripts/smoke-workflow-requests.py` with FFmpeg and ffprobe to
compare what the command-line runners send to a local test server. Set
`NANOODLE_JS` or `NANOODLE_PY` to use checkouts in other directories.

- In the three-writer lesson, the phone question, mitten story and picnic
  list must reach different writers. Only the selected writer gets the
  original request and the shared point. Check which steps were skipped.
- The five writers each get the same brief. The judge must see the right
  reply under each name.
- The cover version must use the original song. Two distinct audio samples
  make it possible to check which recording each transcription received.
- The dragon sticker must come back as an SVG. The boat must pass a hosted
  clip and then an inline clip to successive edits. The final movie must
  contain the last shot with the new score.

The server returns recordings and generated test tones for these checks.
It stops other video requests at submission. No model account is needed.

### Replay the catalog in all three languages

Build the current [Rust runner](https://github.com/nanoodlecom/nanoodle-rs)
with `cargo build --locked`. Activate a Python 3.11 or newer virtual environment
and install the [Python runner](https://github.com/nanoodlecom/nanoodle-py)
with its optional rendering tools. From this repository, with the other
checkouts next to it, run the following commands.

```sh
python3 -m pip install -e '../nanoodle-py[render3d]'
python3 -m playwright install chromium
export NANOODLE_CHROME="$(python3 -c 'from playwright.sync_api import sync_playwright; print(sync_playwright().start().chromium.executable_path)')"
export NANOODLE_RS=../nanoodle-rs/target/debug/nanoodle-rs
node scripts/smoke-workflow-cli.mjs
node scripts/smoke-workflow-runs.mjs --all-runners
python3 scripts/smoke-workflow-requests.py
```

1. The CLI check compares the exposed inputs and outputs, runs both greetings
   and replays five local edits with the samples, different inputs and one
   change to each edit. Compare the commands in the guide with
   `scripts/lib/practice.mjs` when updating a lesson. The test checks all
   four lighthouse stills, reverse selection, the words kept in each cut,
   the rain at the end and the individual poses of the animated fox. It
   compares each preview with a fresh run, frame by frame at reduced size,
   and compares the decoded audio in half-second windows.
   It also loads the original graphs from recorded runs and the branching
   example. Keep the recorded graphs intact when updating a current example.
2. The full replay checks every step and final result in JavaScript, Python
   and Rust. The same local provider supplies the responses. The test
   compares the models each workflow requests and checks which recording
   reaches each listening step.
3. The request check runs all three routes in the writer lesson. It also
   checks selected examples in more detail, including the saved files and
   the audio in the final movie.

CI runs all three. A failure names the workflow so you can open its saved
graph and follow the wires into the failed step.

### Check the commands in a recipe

Check out [Awesome Noodles](https://github.com/nanoodlecom/awesome-noodles),
`nanoodle-js` and `nanoodle-py` beside this repository. Use the two runner
revisions in the [terminal guide](https://github.com/nanoodlecom/awesome-noodles/blob/main/recipes/README.md).
Use Node.js 24, Python 3.11 or newer with Pillow, and FFmpeg with ffprobe.
From this directory, try one recipe first.

```sh
node scripts/smoke-workflow-runs.mjs --recipes rewrite-check
node scripts/smoke-workflow-runs.mjs --recipes
```

The second command checks the entire collection. For other checkout locations
set `NANOODLE_RECIPES`, `NANOODLE_JS` and `NANOODLE_PY`. You can set `PYTHON`
to the path of your Python executable.

The check reads the four terminal examples on each recipe page and passes
the documented arguments to the local runners. It uses a temporary folder,
a local server and sample media. You don’t need a model account. Check the
input names, requested models, printed results and files in `./out` if a
recipe fails. Where the page offers a text edit, the test also checks that
both runners send the new text and keep the first set of files. Use the
original recording or a new run to judge the quality of the result.

### Open companion examples

To include starter apps, skills, MCP examples and the GitHub
Action, run `NANOODLE_COMPANIONS=.. node scripts/smoke-examples.mjs` with
the companion checkouts listed in the first-run workflow. That check reads the
live model catalogs before opening the examples in the isolated browser.

## Architecture

This repo is the site: nanoodle.com serves exactly these files as static
assets. The constraints are deliberate, not accidental:

- **No runtime dependencies to install.** There is **no `package.json`** for
  the site. The `check-*.mjs` guards use Node built-ins; the separate browser
  journey uses Playwright as development tooling outside the deployed files.
- **Two single-file apps.** `index.html` (the editor) and `play.html` (the
  app builder / exported-app runtime) each carry their entire UI and run
  engine inline. No bundler, no build step — what's in git is what ships.
- **Shared browser code** comes from
  [nanoodle-js](https://github.com/nanoodlecom/nanoodle-js). The editor
  loads `vendor/njs-engine.js` and the player carries an inline copy.
  Regenerate both after changing the source. The player also bundles the
  local video reader and 3D scene so an exported app can run offline.


## Client helper nets (`vendor/smallnet`)

nanoodle can run **tiny** on-device helper networks (layout hints, next-action
scores, canvas toys) without a server. The pipe lives in `vendor/smallnet/`:

- Pure JS MLP forward — no ONNX/TF.js, no CDN, CSP-safe.
- Manifest + registry; **weight `.bin` files are not shipped** (and are gitignored).
- `scripts/check-smallnet.mjs` guards the runtime and asserts the catalog stays empty of models until we intentionally add one.

Do not commit model weights. When a helper is ready, add a manifest with a
same-origin `weightsUrl` and the matching `.bin` via a deliberate release path.

Product · 1 (`vendor/next-action/`) uses that pipe for the learned recommender.
Confident scores mark rows in the editor’s existing menus (add node, wire-drop,
model picker). There is no separate next-action panel and no ghost preview.
Checks load inline float fixtures — never commit `.bin` packs under
`vendor/next-action/`. Schema / bake / frequency baseline are Product · 2 / · 4 / · 3.

## Running the check suite

The test suite is `scripts/check-*.mjs` — no browser or API spend. Most
checks are offline; the model and LoRA audits read public NanoGPT catalogs.
CI (`.github/workflows/checks.yml`) runs exactly this loop from the repo
root; run the same thing locally:

```sh
fails=0
for f in scripts/check-*.mjs; do
  node "$f" || fails=$((fails+1))
done
echo "$fails failed"
```

Run a single check the same way:

```sh
node scripts/check-pricing.mjs
```

Each check prints a `✓` line on success and exits non-zero on failure.

Checks that need the sibling `nanoodle-js` checkout (`check-js-parity.mjs`,
`gen-js-engine.mjs --check`) skip cleanly when it's absent. They look for it
at `../nanoodle-js` by default, or wherever `NANOODLE_JS` points:

```sh
NANOODLE_JS=/path/to/nanoodle-js node scripts/check-js-parity.mjs
```

CI always has the sibling checked out, so the skip path never hides drift on
main (`.github/workflows/engine-parity.yml` asserts it never fires).

The separate `.github/workflows/first-run.yml` installs Playwright outside
the site and exercises a fresh desktop/mobile visit through sample results,
Create app, sharing, HTML export, and a recipient starting NanoGPT OAuth.
All provider requests are intercepted: it does not complete a real sign-in
or buy inference. Its mobile case also simulates a retired starter model.
To use an existing local Playwright installation:

```sh
NANOODLE_PLAYWRIGHT=/path/to/playwright/index.mjs node scripts/smoke-first-run.mjs
```

Set `NANOODLE_CHROMIUM` to a browser executable if needed, and
`NANOODLE_SMOKE_ARTIFACTS` to save screenshots when a journey fails.

## Regenerating the engine bundle

`play.html`'s `<script id="njs-engine">` block and `vendor/njs-engine.js`
are generated from the sibling nanoodle-js repo's `src/`. After nanoodle-js
changes land, regenerate:

```sh
node scripts/gen-js-engine.mjs          # rewrites play.html block + vendor file
node scripts/gen-js-engine.mjs --check  # verify only (what CI runs)
```

Both artifacts embed a `data-hash` of their own payload plus the sibling
commit stamp; `--check` regenerates in memory and fails on any drift. With
no sibling checkout, `--check` still verifies the shipped artifacts are
self-consistent (content matches `data-hash`, play block == vendor file).

If you change `vendor/rotoscope-local.mjs` or the local 3D renderer, rebuild
the player scripts with esbuild 0.28.2. Put it on `PATH` or point `ESBUILD`
at the executable. Verification uses Node alone.

```sh
node scripts/gen-rotoscope-player.mjs
node scripts/gen-rotoscope-player.mjs --check
```

## Pre-commit hook

Hooks live in `.githooks/` and are enabled per-clone with:

```sh
git config core.hooksPath .githooks
```

`.githooks/pre-commit` runs the subset of checks relevant to your staged
files (staging `index.html`/`play.html` triggers most of them). Don't bypass
it with `--no-verify` — CI runs the full suite unconditionally anyway.

## Changelog artifacts

`updates.json` is the source of truth for the in-app 📣 panel. `articles.json`
is generated from Nano Maxi’s field notes by `scripts/sync-workflow-pages.mjs`.
Keep its same-origin thumbnails in `articles-media/`.

For a new Nano Maxi announcement, end the English text with the exact
`https://subnano.ai/@nano_maxi/…` link from the field note. Keep the URL in
each translation. The panel shows the article, its guide, the clip and the
original announcement together. The two dates may differ. If the same
video appears twice, the panel combines the caption languages.

Older announcements use `subnano.me`. The renderer recognizes these links.
Changing the stored text would change the Atom ID, the changelog anchor and
the reader’s saved position. Run `node scripts/check-field-notes.mjs` and
`node scripts/check-updates-presentation.mjs` to verify the pairings.

Regenerate `changelog.html` and `feed.xml` after editing `updates.json`,
`articles.json` or the sitemap’s `/guide/examples/*` pages.

```sh
node scripts/gen-changelog.mjs
```

The pre-commit hook regenerates and stages those two files when `updates.json`,
`articles.json`, the guide pages, or the generator are in the commit, so a
forgotten regen cannot land locally. CI runs
`gen-changelog.mjs --check` unconditionally (a named step in
`.github/workflows/checks.yml`).

### Usage clips on Updates entries

Most Updates entries have no clip. An entry gets one only if **both** of
these are true:

1. **The change is substantial and visible to users**, such as a new node,
   panel or workflow. Leave the clip off for small changes: a price or
   estimate fix, a model-default swap, a label or copy tweak, or a bug fix
   that's hard to see.
2. **The clip clearly and accurately shows exactly that entry's change.**
   Leave it off if the clip shows a different change, only one part of a
   bundled entry, or something the entry text doesn't claim. Also leave it
   off if it shows the change only in passing, or if its frames no longer
   match the current UI.

Check the actual frames before you add a clip. If you're unsure, leave it
off; an entry without a clip is fine.

For an entry that qualifies, reuse the real-editor usage GIF from the PR
description (committed under `docs/media/`). `docs/` is not deployed, so
add a re-encoded copy under `updates-media/` and do not link to the GIF:

```sh
ffmpeg -i docs/media/my-feature.gif -an \
  -vf "fps=12,scale='min(720,iw)':-2:flags=lanczos,format=yuv420p" \
  -c:v libx264 -preset veryslow -crf 23 -tune animation -movflags +faststart \
  updates-media/my-feature.mp4
ffmpeg -i updates-media/my-feature.mp4 -frames:v 1 -c:v libwebp -quality 72 updates-media/my-feature.webp
```

Then add the clip to that entry in `updates.json`. Use the clip's pixel
size for `w` and `h`:

```json
"media": { "src": "updates-media/my-feature.mp4", "poster": "updates-media/my-feature.webp", "w": 720, "h": 450 }
```

- **Hide account details.** Blur the balance in the recording, and keep
  out browser chrome, the dock and `localhost`.
- **One clip per entry.** `media` has no language, so all six languages
  show the same clip.

The editor initially shows 12 recent changes and three newest field notes in
date order. Older entries remain in the expandable archive and full changelog;
do not delete them just to shorten the feed. Bare HTTPS links are parsed and
rendered as inert text or safe anchors.

The unseen badge deliberately counts only those 12 recent changes and three
newest field notes. Older archive entries do not inflate it. The latest seen
change is stored locally; field notes are marked seen only when rendered in an
open panel, including older notes when the archive is opened.

Load posters as they approach the viewport. **Play video** fetches only the
chosen clip and starts it muted. The browser can seek through the local copy
even when the host ignores byte ranges. Keep the native controls for sound,
captions, seeking and fullscreen. Closing Updates stops playback and cancels
pending downloads. Field notes use the same `media` shape under
`updates-media/`. The changelog shows a linked poster.

#### Narrated clips (voiceover, captions, logo)

**Every new release with a substantial, visible change gets a narrated clip.**
Render it in the same PR that adds the Updates entry, using
`scripts/make-update-clip.mjs` and a small spec in
`scripts/update-clips/<name>.json`. The clip has this shape:

- **First frame: the feature and what it is.** The clip opens on a still
  of the feature on canvas, usually the finished result (`titleFrameAt`,
  optionally pushed in with `titleZoom`). A title band above it names the
  feature (`title`, e.g. "⚖️ Decide node") and says what it does
  (`subtitle`, e.g. "Picks the best image, with a probability for each").
  It holds about 1.4s with nothing covering the feature. This frame is also
  the poster, so the panel communicates the feature before anyone presses
  play.
- **Middle: the take.** The recording plays with a short voiceover from
  NanoGPT TTS, timed to the on-screen actions. English captions are burned
  in at the bottom, and there is a WebVTT track for each language the spec
  translates.
- **Last frame: the nanoodle logo** (icon and wordmark). The clip
  crossfades into the logo and ends held on it at full opacity for about
  1s. There is no fade-out.
- **Loudness** is normalized to −16 LUFS.

```sh
NANOGPT_API_KEY=… NANOODLE_PLAYWRIGHT=/path/to/playwright/index.mjs \
  node scripts/make-update-clip.mjs scripts/update-clips/decide-node.json \
  --source /path/to/raw-recording.webm --qa --attach
node scripts/gen-changelog.mjs
```

`--attach` writes `media` with `audio: true`, `captions: {en, es, …}` and
`burned: "en"`. In the 📣 panel clips start paused and muted, with native controls and the
caption track for the UI language available unless it is already burned in.

How to write the voiceover:

- Use one or two short, warm lines that say what the viewer sees, as it
  happens. Start each cue as its action starts, and land the payoff line
  when the result appears on screen.
- Describe only what the clip shows. If the clip shows a sample result,
  don't say it was generated. Skip marketing words, prices and model
  names unless they are on screen.
- Use the UI's own words ("Run", "Decide node"). In each `i18n` line, use
  that language's UI label (es "Ejecutar", de "Ausführen", …).

The current voice is `elevenlabs/eleven-v4`, voice "Sarah". Keep that
voice so every clip sounds like the same narrator. To change it, render
one line with two or three voices, compare the takes, and keep the one
whose transcript matches exactly and whose pacing sounds natural.

`--qa` prints a checklist; go through all of it before you attach the
clip:

- [ ] Whisper's transcript matches the script (0% word error rate).
- [ ] Loudness is about −16 LUFS.
- [ ] The first frame (`/tmp/<name>-first.png`, which is also the poster)
      shows the feature itself plus its title, and the title band covers
      nothing important.
- [ ] The last frame (`/tmp/<name>-last.png`) is the logo at full opacity.
      `--qa` checks it against the logo card (SSIM ≥ 0.97).
- [ ] In the contact sheet, every line lines up with its action, and the
      captions (bottom) are readable and never cover the title or the
      thing being shown.
- [ ] The balance is blurred, and no browser chrome or `localhost`
      appears.
- [ ] The clip is ≤ 1.5 MB.

`scripts/check-updates-media.mjs` runs in CI and in the pre-commit hook.
It fails if a referenced file is missing, sits outside `updates-media/`,
or is excluded by `.assetsignore`. It also fails on any of these:

- a clip over 1 MB (1.5 MB if narrated) or a poster over 100 KB
- an mp4 without `+faststart`
- an audio track without `audio: true`, or audio that isn't AAC
- a narrated clip without English WebVTT captions
- a `w`/`h` that does not match the poster
- a file in `updates-media/` that no entry references

## Deploys

Pushing to `main` triggers Cloudflare Workers Builds, which deploys the repo
root as static assets per `wrangler.jsonc` (`assets.directory: "."`).
Two details worth knowing:

- `.assetsignore` keeps non-site files (docs/, growth/, proof/, scripts/,
  shareassets/, README.md, `NANOGPT-*.md`, …) out of the deployed asset set.
  Anything in the repo root not listed there **is served publicly** — put
  internal notes in `docs/`.
- `scripts/stamp-sw.mjs` runs as the wrangler `build.command` and stamps
  `sw.js`'s cache name with the deploy's commit SHA so each release purges
  stale offline caches. Locally it's a no-op (no CI SHA present); nothing is
  committed back.

There's no local deploy step to run — a merged PR is a deploy.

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

Choose a person and a deliverable before picking nodes. Follow the
[brand guide](https://branding.nanoodle.com/) and show the finished piece at
its intended size. In [Toast Flip](https://nanoodle.com/examples/motion/toast-flip/),
a designer can change the camera angle and keep the timing of the landing.
Say which input to change first and what to look for in the result. Keep one
specific limitation visible, even if a review step gives the result a passing score.

| What you’re changing | Where to edit |
| --- | --- |
| Built-in example | `examples/cards.json` and the corresponding current workflow under `examples/gallery/` or `examples/teaching/` |
| Gallery evidence | `examples/gallery/samples.json` and `scripts/lib/gallery-editorial.mjs`. Keep captured graphs and outputs intact. A revised graph gets its own workflow file and SHA-256. |
| New art direction for an existing recipe | Use `examples/gallery/briefs.json` for a new workflow and independently made design references. Save the earlier card in `recordedCard`. Link an asset to an upload in the shorter starter with `starterInput`. |
| Community library | Edit the graph, catalog and worked check in [Awesome Noodles](https://github.com/nanoodlecom/awesome-noodles/blob/main/CONTRIBUTING.md), run its tests, then import the reviewed revision below. |
| Article | `examples/field-notes/catalog.json`, the current workflow JSON and any public sample files. Record the original URL, byte length and SHA-256 in `media/sources.json`. Explain model replacements or reconstructions in `change`. |
| Guided lesson | `guide/greeting.json`, `guide/fox-view.json` or `examples/conditional-execution/noodle-graph.json` and the step instructions in `scripts/lib/workflow-tutorial.mjs`. |
| Motion, character or design demo | Register an existing downloadable graph in `examples/workshop.json`. Include the first control to change and a result the reader can check. |
| Examples in the editor | Edit the featured order, short descriptions, project filters and search terms in `scripts/lib/example-browser.mjs`. See [preview sources](examples/previews/README.md) for the media. |
| Community share | `examples/community/`. Preserve attribution and check the editor or player link. |
| Hosted MCP download | Keep an exact copy of each public graph in `scripts/fixtures/mcp/`. Review its editor notes in `scripts/lib/mcp-workflows.mjs`. |

Keep input IDs stable. An older script may refer to an input by ID. When the
same workflow also has a saved guide, keep its instructions in sync with
the card. Avoid changing a captured run to match a newer provider catalog.
Label references with how they were made. Keep the original prompts,
prices, ratings and downloads together at `#<slug>--recorded`. Check that
the editor recognizes both workflows when you import their JSON files.

The editor builds [Examples](https://nanoodle.com/#examples) from the current
catalogs. The first six picks are followed by the three most recent other
field workflows. A post about an existing example links from that card.
Archived downloads keep their guides but stay out of the list, except those
that Updates announced (`announced` in `scripts/lib/example-browser.mjs`). A gallery
starter has its own link, such as `#example=sketch-to-svg-starter`, because
its inputs differ from the full workflow. Run `node scripts/sync-examples.mjs`
after changing any of these sources, including an article video in
`updates.json`. Keep the original title and model names searchable.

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
node scripts/sync-gallery-ranking.mjs
node scripts/sync-guide-examples.mjs
node scripts/gen-changelog.mjs
node scripts/check-example-results.mjs
node scripts/check-guide-examples.mjs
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

Translate new sample results and before-run warnings in the five files in
`i18n/`, one per language. The warning can combine the cost of a second attempt
with a recipe note. Use the complete English sentence or paragraph that
`check-i18n-coverage.mjs` prints as the key.

The editor recognizes named links, exact portable copies and downloaded
examples. A named link to a downloadable workflow verifies the public file’s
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

For a quick check of Examples on phone and desktop, run
`NANOODLE_TEST_GROUP=picker node scripts/smoke-examples.mjs`. Check the
result previews, the first edit and the filter labels in the editor as well.
Translate the card title and the sentence about what you can do in each
`i18n/` file. Search matches the displayed wording as well as the English
original. `node scripts/check-workflow-library.mjs` checks both labels.

Run `node scripts/smoke-offline.mjs` to check a first visit. The test opens
a hosted example, a field note and a library workflow in separate browser
profiles. It edits an input, stops its local server and reloads the editor.
The workspace should keep the edit. The original named download should
stay unchanged. Open **Updates** to see the field-note text. External
articles, media and remote model calls still need a connection. This test
also checks a stalled service worker installation. Set `NANOODLE_TEST_BROWSER`
to `firefox` or `webkit` to repeat the test in those engines.

### Public page styles

Use [Nanoodle’s brand guide](https://branding.nanoodle.com/) and load
`/brand/pages.css` before the page’s own styles. Guides and welcome pages
already import it. The shared file supplies the dark canvas, local typefaces,
connector, wordmark, navigation, actions and keyboard focus. Copy the header
from [Toast Flip](examples/motion/toast-flip/index.html) and use
`#0b0d12` for the browser theme color. Keep the artwork’s colors inside the
preview. The editor and player keep their own styles.

See [Toast Flip on desktop](docs/media/toast-flip-brand.webp) and
[Toast Flip, Apps and the gallery on a phone](docs/media/nanoodle-pages-phone.webp).

For generated pages, edit the source template and run its sync script.
Standalone activities embed the brand without network requests. Run
`node scripts/sync-recipe-players.mjs` to rebuild those pages from the
reviewed copies. The sync checks the original bytes before adding the
navigation and styles.

Run `node scripts/check-public-brand.mjs` to check page coverage. Run
`NANOODLE_BRAND_PART=pages node scripts/smoke-brand.mjs` to check rendered
backgrounds, fonts, home links and controls at desktop and phone widths.
Set `NANOODLE_TEST_BROWSER` to `firefox` or `webkit` to repeat the checks.

### Editor and player styles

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

When a new brief replaces a built-in example, existing tabs can still
identify the first version by its slug alone. Keep the original workflow
and card available. The chooser uses the new file’s digest so a visitor can
open both versions side by side. Test an edited tab from the previous
release as well as a fresh import.

For the greeting, fox view and three writers, keep the links in the guides
and their JSON downloads together. Run `node scripts/check-workflow-docs.mjs`
to compare them. The three-writer download includes test cases and an old
gate for compatibility. The link includes only the current workflow.
Run `node scripts/smoke-decider-branches.mjs` to verify the expected calls
and skipped steps for each route with simulated replies. The same graph lives
in the JavaScript, Python, Rust and MCP test fixtures.
Keep the first edit and final check specific to the workflow. For a new
kind of step, add its tip in `index.html` and its translations in `i18n/`. Run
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

Some picture models have settings that NanoGPT's model list for the API
leaves out, such as an output format. The pages carry a small table of
them in `scripts/lib/image-settings.js`. To refresh it, save the two lists
named at the top of `scripts/gen-image-settings.mjs`, run that script and
then `node scripts/sync-video-reference.mjs`. The script also says which
settings are left out and why. New labels need translations in `i18n/`
and in the table of `play.html`; `node scripts/check-image-settings.mjs`
names the ones that are missing.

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

For a post with an inline `#g=` link and its own JSON download, preserve
the original bytes in `scripts/fixtures/subnano/<slug>.json`. Add the
download URL and SHA-256 under `published` in the field note. The live
check compares both copies with the fixture. The sync script checks that
the editable steps still match before sharing the guide and inputs.

Run `node scripts/check-workflow-docs.mjs` for the greeting and both loopback
servers printed in the guide. Use `node scripts/smoke-workflow-cli.mjs` with
sibling checkouts of `nanoodle-js` and `nanoodle-py` to compare workflow
interfaces and execute the free tutorial. Set `NANOODLE_RS` to the Rust CLI
to include its `inspect --json` results for every workflow. This checks settings,
defaults, conditions, locks and output ports even for code-writing examples.
Use `node scripts/smoke-workflow-cli.mjs --interfaces-only` to stop after
loading and comparing the interfaces. This runs no steps and needs no model,
browser or video encoder. The default command also replays all five local
video edits when FFmpeg and ffprobe are installed. Keep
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
Empty media inputs get local files unless the example needs a blank input
or uses a saved texture. Simulated provider responses exercise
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
   It also opens the original graphs from recorded runs and older downloads.
   Keep those files intact when updating a current example.
2. The full replay follows the picker, including workshops, announced
   examples, starters and tutorials. The same local provider supplies the
   responses for JavaScript, Python and Rust. The test compares model
   selection, wired audio, branch skips and final results. Workflows that
   write code run only in JavaScript with scripted replies. The candle
   workshop uses a reviewed stand-in for the circuit kit. Some media and
   game lessons use local renderers or train a small network on the CPU.
3. The request check runs all three routes in the writer lesson. It also
   checks selected examples in more detail, including the saved files and
   the audio in the final movie.

CI runs all three. A failure names the workflow so you can open its saved
graph and follow the wires into the failed step. When adding an example,
include any new local inputs or simulated responses it needs. Run
`node scripts/check-workflow-library.mjs` to check the picker and the
linked downloads against the runner list.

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


## Holiday scenes

`vendor/holidays/` draws the canvas scenes for Christmas, New Year and eight
other holidays. `holidayDay` in `index.html` decides the date, always in the
visitor's own time zone. Mother's Day, Father's Day, the Fourth of July and
Thanksgiving show only in US time zones. Preview a scene on any day with
`/?holiday=halloween`, or watch the new year arrive with `/?holiday=midnight`.

Each file holds one or two days, and `stage.mjs` holds the shared parts. A
scene sits behind the wires, ignores the pointer and never changes the
workflow. It must look complete when it holds still, because visitors who ask
for less motion or have no graphics card see it that way. After a change, run
`node scripts/check-holidays.mjs` and the `year` part of `smoke-brand.mjs`.

## Client helper networks

A few **tiny** networks run in the browser, without a server, a CDN or a paid
call. They read what is on the canvas and send nothing anywhere.

| Where | What it does | Network |
| --- | --- | --- |
| `vendor/next-action/` | Suggests the next node, and rows that add a few wired nodes | One small autoregressive network plus count tables, in `branch-data.mjs`. Not a GAN |
| `vendor/texture/` | Draws seamless materials | Two small GANs trained with ParticleGAN's published recipe: `texture-net-2.json` for new textures, `texture-net.json` for those saved before it |
| [`vendor/studio/`](vendor/studio/README.md) | Marks up images, relights surfaces, composes posters, animates strokes and times product shots | Twelve model readers and 18 measured Poly Haven environments loaded on demand. The studio uses standard Image input, Video input, Text and Edit cards |
| [`vendor/face/`](scripts/face/README.md) | Fits a performance to a recording, prepares a face for Game dialogue and supplies Voice Network | 18 ParticleGAN gesture generators, [eleven conditional ParticleGANs for game speech](scripts/voice/README.md#what-is-generated) and networks for audio timing and jaw motion. Run `node scripts/check-face.mjs` to check the model files and examples. |
| [Game networks](scripts/atelier/networks/README.md) | Controls contact response, particle bursts and actor movement in Game | Three ParticleGAN generators in nanoodle-js. Run `node scripts/atelier/networks/audit.mjs` and `node scripts/check-atelier.mjs` to verify their receipts. |
| `vendor/layout/` | Untangles wires after Describe changes | Geometry search with an optional second starting order from the previously shipped ParticleGAN ranker |
| `vendor/smallnet/` | A plain runtime for later helpers | None ships, and the editor does not call it. `check-smallnet.mjs` keeps its catalog empty |

The named materials are `shelves` in `vendor/texture/texture.mjs`, and `shelf-2.webp` holds their pictures. After
changing the shelf or the weights, run `node scripts/draw-texture-shelf.mjs`; `check-texture-card.mjs` fails until
you do. After a retrain, `scripts/texture-sheet.mjs` draws contact sheets for choosing the shelf.

**A saved texture is a recipe, and share links carry only that.** So never change or remove a texture network that has
shipped: new weights are a new file with a recipe version of their own, beside the ones there are.

**Suggestions stay inside existing menus.** There is no separate panel and no
ghost preview. The menus stay as they are when a network is unsure, missing or
switched off (`?na=0`, `?product=off`).

- **Suggested** marks single nodes in the add-node menu, the wire-drop menu and
  the model picker.
- **Continue with** adds a short wired chain. It appears when you drop a wire
  from an output or an empty input, and in the add-node menu when one node is
  selected.
- **Connect through** joins exactly two selected nodes. Right-click the
  selection, press Shift+F10, or on touch hold the second node.

A row is titled with what it makes and says which existing cards it uses.
Pointing at it, or reaching it with the keys, highlights those cards. One Undo
removes the whole chain and puts moved cards back, and a wire that fails does
the same.

Connect through puts the new cards between the two selected ones when the pair
runs left to right and there is room on the line between them. If the gap is too
small, the second card, what follows it, the notes beside them and anything of
its column in the way move right by the shortfall. Cards move only when the new
ones then sit on that line. A stacked pair, a line that is already taken and
Continue with from an output get a free spot instead, and nothing moves. A new
wire can then run backwards, and the wire that already joins a pair often passes
behind the new card.

Continue with from an empty input puts the new cards left of the card they feed.
When they read a card that is just left of it and there is no room between, the
fed card and what follows it move right. Cards it reads on its far side stay
where they are, so that wire runs backwards.

`scripts/check-branch-menus.mjs` covers this. Scores and limits are in
`vendor/next-action/README.md`. Rows
look only at the workflow you are working in and at loose cards, never at other
workflows on the same canvas.

The menus show fewer rows than the engine returns. `branchRows` in `index.html`
drops:

- a single node on a single wire, which the ordinary rows cover;
- a row that reads the same as an earlier one, or that adds the same nodes into
  the same input;
- a row whose sockets no listed model opens;
- a text wired into a new node's model socket, or anything into a negative
  prompt;
- a row with a new LLM that has no job: its text goes to a socket that is not in
  `BRANCH_TASKS`, or nowhere. A row's only LLM may end the row when its prompt is
  wired from words somebody typed, in a Text or Choice card, also through a Join.
  Model replies alone are no instruction;
- a row that Run would stop on: a new Decide with fewer than two pictures to pick
  between, or a new Edit, Image or other generator with no wired prompt;
- in Continue with, a Join that nothing reads, and a Join of other cards that
  would replace typed text;
- in Connect through, a painted mask;
- a row that borrows a card with nothing to send: a blank Text or Choice, an
  unwired Join, a generator with no prompt, or a card missing an input it needs
  (`BRANCH_NEEDS`). An empty upload counts, since the app asks for it;
- an edit instruction taken from the text that describes a picture or clip;
- a voice direction from an LLM that reads neither the script nor what the
  script was written from.

These rules decide what the scores are, since `scripts/eval-branch.mjs` runs the
rows through `branchRows`. After changing one, rebuild the branch data: the
confidence a row needs is picked there, and nowhere else.

A field you have typed in is left alone unless you drag from that very input,
and then the row says it replaces your text. A new LLM takes its name and its
instruction from `BRANCH_TASKS`, by the socket its text ends up in. Other new
cards, such as Decide, can still need their own question.

Cards that share a title are told apart by their words, by the words wired into
them, or else by where they sit. Card names in a row are cut only as far as
keeping the detail on one line needs.

Describe changes builds the edited cards and connects their wires before
measuring them. A new or rewritten prompt that overflows its visible field gets
more room once, before placement. The card widens only if that saves lines. The
field grows to fit the wrapped text, with scrolling beyond 4,096 pixels. Suggested
branches and the instructions that Mark up creates use the same rule. Typing,
pasting, reloading and changing other settings leave the field alone. A manual
resize during planning takes precedence.

Placement depends on the canvas and the size of the change.

- **Cards stay put** when no two overlap and the new cards, and the new wires
  between old cards, each number at most a third of the workflow (two in a small
  one), and a change that adds cards leaves at least two thirds of the old ones.
  A new card gets a clear spot beside what it connects to. A growing prompt
  pushes downstream cards right and clears space below it. **Tidy layout** on
  the Done line runs the full arrangement. A settings change alone stays put.
- **Otherwise the whole workflow is arranged.** Cards glide to their places. A
  workflow that was replaced outright is arranged where the old one was.

Either way notes follow their cards and one Undo restores the previous layout
and sizes. The camera keeps the user's place. If fitting the workflow would
make a growing prompt too small to read, it shows the beginning of the prompt
instead. `scripts/check-describe-layout.mjs` covers this in Chromium.

On workflows with 4–16 cards and 2–24 wires, the full arrangement can also try
the [original ParticleGAN ranker](https://github.com/nanoodlecom/nanoodle/blob/02542a016fd21a87974d57b74f200ee4a1fbf464/vendor/layout/particle-layout.mjs).
It proposes an order when wires cross. The geometry search measures the result
at the actual sockets and keeps the better layout only if it adds no crossings
or wires behind cards. The search works independently if the ranker fails to
load. `scripts/check-ux-layout.mjs` checks both outcomes and pins the original
80,556-byte file by SHA-256.

The model sees the workflow with one statement per line, and its diff is applied
by card and field name, never by position (`vendor/describe/graph-lines.mjs`,
`scripts/check-describe-lines.mjs`). `DESCRIBE_FORMAT` in `index.html` is
`"lines"`; `"json"` brings back the earlier format, applied by Patchling.

**Adding or changing weights is a release.** Never commit a `.bin`; they are
gitignored. Ship weights as text in a generated file, never edited by hand,
with a checksum and a check that enforces its size. In the pull request, give
the size, the training data and its licence, the recipe and seed, and the
scores against a simple baseline such as a count table. Name the method that
actually shipped. Ask the owner to approve the weights plainly.

The texture network is built, trained and exported by `scripts/texture/`;
`vendor/texture/README.md` has the commands and the recipe.

After changing a node's ports in `index.html`, rebuild the branch data.
`check-branch-engine.mjs` fails until you do, and `vendor/next-action/README.md`
has the commands.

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
NANOODLE_PLAYWRIGHT=/path/to/playwright/index.mjs node scripts/smoke-app-directory.mjs
```

Set `NANOODLE_CHROMIUM` to a browser executable if needed, and
`NANOODLE_SMOKE_ARTIFACTS` to save screenshots when a journey fails.

### App directory

The [editor](https://nanoodle.com/) opens at `/` for everyone. **Examples**
includes a link to the optional [app directory](https://nanoodle.com/apps/).
Link to `/apps/#browse` for the list or `/play#app=SLUG` for a specific app.
The directory also lists apps saved in this browser. Their `/play#mine=ID`
links reopen local copies. Use **Share** in the player for a link that
works in another browser.
Keep directory assets off the editor's initial download.

Select a reviewed gallery or local practice workflow in `apps/catalog.mjs`.
Point to its existing graph, sample inputs and results. Keys in `files` are
upload node IDs. Each preview pairs a result node ID with its saved file.
Use `details` only for supporting prompts that already have useful defaults.
Add translations in `apps/languages.mjs`. Run `node scripts/check-app-directory.mjs`
to check that all paths, required files, cost labels and runner support agree
with the source workflow. Try the result on a narrow phone and a wide screen.

### Reproduce a pull request or check current upstreams

Pull requests use the full commit IDs in `scripts/ci-companions.json` for
the engine, reference text, example replays and companion browser examples.
Every checkout prints the repository and tested commit. Missing revisions
fail the job. The public model catalog is still checked live.

To reproduce an ordinary PR, start in the site checkout with Node 24.22.3
and Git. The helper creates a new directory for the copies and leaves
existing sibling checkouts alone.

```sh
work=$(mktemp -d)
node scripts/ci-companions.mjs checkout all "$work/companions"
export NANOODLE_JS="$work/companions/nanoodle-js"
export NANOODLE_PY="$work/companions/nanoodle-py"
export NANOODLE_COMPANIONS="$work/companions"
node scripts/gen-js-engine.mjs --check
node scripts/check-js-parity.mjs
node scripts/gen-llms-full.mjs --check
```

Use `checkout suite` for just these commands, `checkout replays` to include
the Rust CLI source, or `checkout examples` for the seven browser companions.
Before replaying the examples, run
`npm ci --prefix "$NANOODLE_JS" --ignore-scripts --no-audit --no-fund` in a fresh
companion checkout. Slice 3D uses the SDK’s image decoders for JPEG textures
such as the bread in Toast Flip.
The Rust replay also needs `cargo +1.95.0 build --locked --bin nanoodle-rs`
in the Rust checkout and `NANOODLE_RS` set to its `target/debug/nanoodle-rs`.

**Before release**, run `node scripts/ci-companions.mjs status` on the
candidate. It compares the pins with each upstream default branch without
writing files. Exit 0 means the pins are still current. Exit 2 means the
comparison could not finish.

If it lists changes and exits 1, compare the same candidate with the new
revisions. Add `--latest` to the checkout command in a fresh directory, or
run **checks**, **engine parity** and **First visitor journey** manually in
Actions on the candidate branch. Manual runs and pushes to `main` test
the latest upstreams. The checks workflow also tests them on pushes to
`develop`. The browser workflow keeps its path filters on pushes.
If the latest run alone fails, investigate the shared change in one update.

To refresh the pins, run `node scripts/ci-companions.mjs update`. It
updates the JSON only after all eight upstreams respond. Review the diff,
reproduce the PR with the new pins, and regenerate the bundle and
`llms-full.txt` as needed. Include the revisions and corresponding site
changes together. Run `node scripts/check-ci-companions.mjs` for the
offline drift test.

### Check executor compatibility

Run `node scripts/executor-contracts.mjs` after changing a card, a saved
graph, the player, a request, or a CLI. It reads this checkout alongside
the JS, Python and Rust repositories. It uses a local browser and mock
servers. The basic check needs no provider key or inference. Pass `--latest`
to fetch the current executor upstreams or `--full` to include every
conformance case, including the embedded models. Both modes use recorded
provider replies.
Add `--site DIR` for a local worktree or `--site-ref BRANCH` to test a remote
site branch without switching your checkout. Use `--site-ref HEAD --latest`
to compare all four current upstreams. Use `--pinned --installed` to check
the CLI packages on PATH against the versions selected for review.
To compare the build currently served by nanoodle.com with the latest SDKs,
run `node scripts/executor-contracts.mjs --live --latest`. Add `--installed`
to exercise the releases on PATH and `--check-releases` to require the current
npm, PyPI and crates.io versions. The basic check also verifies the links
and commands offered by the editor, the player and the Apps directory.

The [executor check](scripts/executors/README.md) explains setup, reviewing
changed fields and updating the baseline. The **executor compatibility**
job runs it on pull requests, pushes to `main` and `develop`, and manual
checks. The site checks and example replays run independently.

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
Keep its same-origin thumbnails in `articles-media/`, at most 640 pixels wide:
the Updates panel and the changelog show them small.

Every article on https://subnano.ai/@nano_maxi belongs in
`examples/field-notes/catalog.json`, because the panel promises all of them.
A post about Nano or Subnano with no workflow to open takes `"postOnly": true`
with `title`, `task`, `date`, `articleTitle` and `url`. It appears in Updates and
on the changelog, but not in the workflow guide.

For a new Nano Maxi announcement, end the English text with the exact
`https://subnano.ai/@nano_maxi/…` link from the field note. Keep the URL in
each translation. The panel shows the article, its guide, the clip and the
announcement as one tile under **Subnano articles**. The two dates may differ; the later one is shown. If the same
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

### Writing an Updates entry

The 📣 panel opens with nanoodle's own news, which has no heading, then
**Subnano articles** as pictures, **Models** and **Examples to try**. Each is
newest first and shows only its first few; **Show all** lists every article. A line is a date and a headline; its text, links and clip
appear when someone opens it. So write the entry in this order:

1. **First sentence: the headline.** Say what the reader can now do or what
   changed, in up to 80 characters. The panel shows it on its own, so it must
   make sense alone. End it with a full stop or ` — `.
2. **Second sentence: how to use it.** Name the button or node and what to
   press. The panel shows the first line of this under a nanoodle change.
3. **Then stop,** at about 320 characters. Leave out how it was built, test
   results and model specifications. Link the guide instead. A link at the
   very end of the text becomes a labeled button.

> New in Image input: the Texture maker. Press **Texture** to choose one of
> 24 seamless materials, blend two, or make a variation.

Give it a picture when one exists: a clip's poster, or an `examples` link, whose
gallery picture the panel borrows.

Model news opens with its own label, which the panel shows dimmed before the
name: `New video model: Kling 4.5 Preview — …`, `Retired: …`, `Pricing: …`.

The panel works out the group from the English text. When that is wrong, set
`"kind"` on the entry: `feature` (nanoodle itself), `model`, `price`,
`retired` or `example`. One entry is one kind; write two entries for a new
node and the example that shows it off.

An entry that opens an example, through `workflow`, `examples` or a link in its
text, is also listed under **Examples to try**. Give that example a card in
[Examples](https://nanoodle.com/#examples) as well: add the workflow file to
`examples/workshop.json`, translate its four texts in `i18n/` and run
`node scripts/sync-examples.mjs`. `scripts/check-updates-example-links.mjs`
fails for an example that is announced but has no card.

```sh
node scripts/add-update.mjs --kind feature "2026-12-23" "New in Image input: the Texture maker. Press Texture to …"
```

The script says which group the entry landed in and warns about a long
headline or a missing "how". `scripts/check-updates.mjs` repeats the warnings
but never blocks a commit for them. Both use the panel's own rules, through
`scripts/lib/update-kind.mjs`.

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

Older entries stay behind **Show more** in each group and in the full
changelog; do not delete them just to shorten the list. A field note and the
entry that announces it are one line, dated by the later of the two. Bare
HTTPS links are parsed and rendered as inert text or safe anchors.

The unseen badge counts at most the 12 newest entries, plus any note on the
first screen that no entry announces. The latest seen change is stored
locally, and lines added since the last visit carry a dot. Field notes are
marked seen only when rendered in an open panel.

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

For a character demo with a recorded performance, set `voice.model` to
`recorded` and pass `--voice-dir /path/to/takes`. Supply one trimmed WAV
per cue in order, starting with `01.wav`. Include any sound effect cues.
The renderer uses these takes without calling TTS. The optional `--qa`
transcription still requires a key. Keep the input recordings outside the
site. See [Moon Scout](scripts/update-clips/moon-scout.json) for an example.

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

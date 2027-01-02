# Check the editor, player and executors together

Run this from the Nanoodle **site checkout you want to test**. For example,
switch to the development branch of the site, then run

```sh
node scripts/executor-contracts.mjs --basic --latest
```

This compares the current editor and exported player with the default branch
heads of [JavaScript](https://github.com/nanoodlecom/nanoodle-js),
[Python](https://github.com/nanoodlecom/nanoodle-py) and
[Rust](https://github.com/nanoodlecom/nanoodle-rs). It prints the four
revisions and exits nonzero on a mismatch. Uncommitted site edits are included.
Fetching sources and build dependencies needs a network connection. **The
basic check needs no API key, GPU or inference.** The provider replies are
fixtures served on loopback. The browser, image codecs and CLIs are real.
Only `--full` runs the embedded models and trains a network. Both modes
work without a provider account.

To compare the build **currently served by [nanoodle.com](https://nanoodle.com/)**
with the latest executor sources, run

```sh
node scripts/executor-contracts.mjs --live --latest --report live.json
```

The check reads the public editor and service worker build IDs. They must
agree. It finds that commit even if a more recent one is waiting to deploy,
then checks the bytes of the editor, service worker, exported player, browser
engine, page helpers, voice previews, model lists, CLI guide, starter workflow,
Apps directory, catalog and listed graph files. It also checks every deployed
JavaScript module, JSON file, WebAssembly module and WOFF2 font in the site's
`vendor` directory, including the edit library for downloaded apps. The file
list comes from the selected commit so a new module is covered automatically.
It accounts for the two build stamps. The JSON report records the build and public file hashes under
`deployment`. The browser tests run locally on the matching repository files.
No live workflow is submitted. If a rollout serves two builds, retry when
they agree and use a new report filename.

To compare **all four current upstreams**, use

```sh
node scripts/executor-contracts.mjs --site-ref HEAD --latest
```

To include all six public model lists and see what changed, run

```sh
node scripts/executor-contracts.mjs --basic --site-ref HEAD --latest --check-provider --report latest.json
node scripts/executors/summary.mjs latest.json > latest.md
```

Use a new report filename each time. Read the summary even on a failed run.
It groups changes to nodes, inputs, outputs, settings and requests.
The JSON keeps the exact paths and values. A request mismatch or a change
to a verified source-video or audio rate fails verification.
The summary also lists changes for review,
such as a newly listed model outside the tested pricing rules.

To check a particular development branch, replace `HEAD` with its name,
for example `--site-ref develop` if that branch exists. To replay a specific
site version, pass the full commit ID from the report. Use `--site DIR`
to test another local worktree without switching branches.

All three site selectors use the checks, baseline and companion pins from
the checkout running this command. The editor, exported player, browser
engine, shared helpers and app files come from the selected site. For
example, a previous release's own tests may have marked a dropped input
as a known difference. The current checks still reject that submission.
The target site can predate the checker. Only use trusted checkouts.

## Choose the revisions

| Command after `node scripts/executor-contracts.mjs` | What it compares with this site |
| --- | --- |
| `--basic` or no arguments | Sibling checkouts, including local changes. Works offline after setup. |
| `--companions DIR` | The three directories `nanoodle-js`, `nanoodle-py` and `nanoodle-rs` inside DIR. |
| `--pinned` | Fresh copies of the three commits in [ci-companions.json](../ci-companions.json). Reproduces PR inputs. |
| `--latest` | Fresh copies of the three upstream heads at fetch time. Leaves the sibling repositories alone. |
| `--check-heads` | Require the selected SDK checkouts to be clean and match upstream at the end. Included in `--latest`. |
| `--installed` | Run the three CLI packages found on PATH against the selected sources. Skips the Rust build. |
| `--check-releases` | Require the tested versions and the site's copyable commands to match the current published releases. Verifies public package downloads and digests online. |
| `--check-provider` | Check public NanoGPT listings for chat, images, video, audio, 3D and decisions before and after verification. Verify reviewed source-video and audio terms. No credentials. |
| `--full` | Adds requests for every reviewed chat model, runs the shared suite including slow cases and checks execution coverage by node type. Combine with any one source selection. |

For an offline checkout, set up Node.js 24.22.3 or later in the 24 series,
Python 3.11+, Pillow, Playwright, Chrome or Chromium, FFmpeg with libx264
and AAC, ffprobe, Rust 1.95+ and a C compiler. The framing fixtures use
libx264 to generate lossless source clips. Use a virtual environment for
Python. For example, with the repositories side by side, prepare once
while online, then run the check locally.

```sh
npm ci --prefix ../nanoodle-js --ignore-scripts --no-audit --no-fund
python3 -m pip install 'Pillow>=11.3.0' 'playwright>=1.56'
cargo fetch --locked --manifest-path ../nanoodle-rs/Cargo.toml
node scripts/executor-contracts.mjs
```

Set `NANOODLE_CHROME` if the browser is outside PATH. The local command
builds the Rust CLI offline with its lockfile. A full build uses release mode.
To reuse existing builds, set `NANOODLE_JS` and `NANOODLE_PY` to repository
roots and `NANOODLE_RS` to a freshly built CLI. Set `NANOODLE_RS_ROOT` if
the binary is outside the usual `target/debug` or `target/release` directory.
Explicit source selections override these variables. The two fetch modes do
the npm install and Rust build in temporary directories. They still use the
Python interpreter, codecs and browser on your machine.

The checker reads the selected fixtures and compares their output codecs
with `ffmpeg -encoders` before starting the CLI batches. The full suite also
uses libvpx, libvpx-vp9, libopus, libvorbis and libwebp. A missing encoder
stops the check with exit 2 and names a fixture that needs it. The JSON
lists the requested encoders and any missing ones under `media`. The
optional second H.264 encoder is checked separately during execution.

Before the price and CLI batches, the checker also decodes a small JPEG
using the selected `nanoodle-js` checkout. That checkout needs its npm
dependencies even with `--installed`. If decoding fails, the check exits
with status 2. Run the `npm ci` command above for that checkout.

### Check an installed release

Put `nanoodle`, `nanoodle-py` and `nanoodle-rs` on PATH. The Python command
needs the `render3d` extra (`nanoodle[render3d]`) for browser-based media
cases, even on the basic run. If testing a wheel, install Playwright in the
same virtual environment as the wheel. To test local packages against the
exact revisions selected for review, run

```sh
node scripts/executor-contracts.mjs --pinned --installed
```

For installed price checks, use the npm launcher provided by `npm install`
and the Python console script from the same virtual environment as the
installed wheel. The probes verify the npm package's bin entry and the
Python distribution's file list. An unrelated local SDK cannot supply prices.

The source selection supplies the spec, fixtures and browser engine checks.
Every CLI inspection and execution uses the installed commands. A missing
command is a setup error. A version that differs from its source fails the
check even if the behavioral tests pass. Each `revisions` entry in the JSON
includes the installed command and its reported version.

Node.js also handles `--env-file`. Without a separator it can exit 9 before
the CLI prints a JSON report. When the installed JavaScript CLI advertises
`nanoodle -- run` and `nanoodle -- inspect`, the checker verifies the separator
and records the invocation as `nanoodle --`. Older packages use `nanoodle`.
The basic check tests a missing file and a directory and requires the same
JSON error codes from all three CLIs.

To see what users of the installed packages encounter with the live site,
run the first command. The second uses the latest site source, including
changes that may still be deploying.

```sh
node scripts/executor-contracts.mjs --live --latest --installed --check-releases --report live-installed.json
node scripts/executor-contracts.mjs --site-ref HEAD --latest --installed --report installed.json
```

This leaves the installed packages untouched. The first command checks
the npm latest tag, PyPI release and latest stable crate at the beginning
and end of the run. The JSON contains `releases`, `checkedAtEnd.releases`
and the JavaScript versions offered in the site's `advertised` commands.
The three install commands in the headless guide must each name the
corresponding published version. The report records these pins in `guide`.
A release during the check, an old pin or a version mismatch fails the run.

At startup, the checker streams the npm tarball, Python wheel and source
distribution, and Rust crate directly from the official hosts. It checks npm
SHA-512 integrity and PyPI and crates.io SHA-256 checksums without extracting
or installing files. Each request has a 30-second limit. Metadata is capped
at 2 MiB per registry and archives at 32 MiB each. Missing files, redirects
and digest mismatches fail the check. If the registry metadata is valid,
a failed download appears under `releases.archives` and the other downloads
and CLI tests still run. The checker compares the initial file identities
in `releaseFiles` with fresh metadata in `checkedAtEnd.releaseFiles`.
The behavioral tests use the commands on PATH. To check an unpublished
candidate, omit `--check-releases`.

To distinguish an SDK fix awaiting release from a problem still present in
the source, rerun with `--live --latest` and a new report filename. Compare
the four commit IDs before attributing a difference to packaging.

If the latest upstream kit is missing a new test, use `--pinned --installed`
to run the reviewed tests against those same commands on PATH. For example,
to try a proposed test on the released packages against the live editor, run

```sh
node scripts/executor-contracts.mjs --live --pinned --installed --check-releases --report release-probe.json
```

When the pinned revisions are ahead of the published versions, expect
version failures. The report still lists the independent behavior checks.
Inspect the case names and the failure paths before drawing conclusions.

### Check pricing without submitting a job

Both modes test every step in the shared `conformance/estimates` tables
against the JavaScript and Python libraries. The report gives the number
of steps per library in `estimates.shared` for the selected kit.
Each check reads the target node's amount and its basis (catalog, guess or
unpriced). A cheap upstream node cannot mask an expensive edit. Rust has
no estimate API. All three CLIs still run the workflow and protocol tests.

The SDK checks run at most 8,192 graphs per process. If a process times out
or returns the wrong number of quotes, the entire batch fails. The checker
continues with the other batches and reports their totals and any mismatches.
The number in `estimates.py.batch[8192]` is the first graph's zero-based
position across the shared, video, chat, decision and audio cases.

The [text price checks](chat-prices.mjs) read the reviewed [model index](model-index.json)
and [unlisted chat models](chat-legacy.json) offline. They run
**1,406 chat and 91 decision cases** on each SDK and on the
editor and player quote functions. Each of the 611 chat models gets a short
prompt with an explicit output limit and a longer prompt with the default
output estimate. The 26 decision models cover labels, scores and yes/no
answers. The ten image-capable models also get two pictures in Pick mode,
which estimates two calls. These are synthetic forecasts. No media or
prompts go to a provider.

The reviewed HY4.1 Flash rates are $0.60 per million input tokens and
$2.40 per million output tokens. A 1,000-token input and a 500-token output
should cost **$0.0018** at these rates. The short case costs **$0.0001614**
for 201 input tokens and 17 output tokens.

The checker verifies both sides of 60 context thresholds, including the
half-token rounding boundary in chat. The full prompt selects the rate.
For Universal Summarizer, a 20,000-token input at $30 per million has only
10,000 billable tokens. The expected input amount is **$0.30**. The SDKs
still mark this as a guess because a separate request charge is unknown.
The checker also distinguishes a $0.015 FastGPT request, a zero rate and an
unknown rate. These checks exercise the calculators even at boundaries where
a provider might reject a real request.

The report lists `estimates.chat` and `estimates.decision`. An inventory
digest covers each case, its terms, inputs, expected amount and SDK basis.
Review changes to `fixtures.chat` and `fixtures.decision` alongside the
model index before refreshing the baseline.

The [audio price checks](audio-prices.mjs) run **219 cases** on each of the
same four surfaces. All 54 speech models get a saved prompt and shorter
and longer replacements from a wire. They cover per-generation, per-text,
byte and duration charges. If billing depends on tokens reported only at
completion, the estimate must stay unknown. SkyAudio uses the declared
five-second default when a settings wire replaces a saved duration. An
explicit eight-second override changes the price. The SDKs flag a wired
settings estimate as a guess.

For Kotoba the suite checks individual UTF-8 bytes around the 12,000-byte
limit, including split points where whitespace is removed. The local HTTP
cases shrink the limit to check the exact words, joined waveform, charges
and refusal when even one code point cannot fit.

For Qwen Audio 4 speech, a Han character counts twice,
including one outside the Basic Multilingual Plane. Every other Unicode
code point counts once. A wired prompt and an explicit `extraJson.input`
each get tested with shorter and longer replacements. The expected amount
uses only the text sent in each part. The offline CLI cases also verify
the actual request bodies, refusals and totals from mock cost headers.

For Qwen Audio 4 transcription, a 1.2-second silent WAV reserves two seconds
at $0.00003 per second. A 300.1-second upload splits into four parts.
The forecast reserves 76 seconds for each part and labels $0.00912 a
guess because a cut can move to a quiet spot. The SDKs read generated PCM
bytes. The browser checks supply the equivalent media measurements. The
report records `estimates.audio` and the baseline pins `fixtures.audio`.

The same tests exercise the declared one-second increments for Voxtral
Small and both Qwen3 ASR sizes. A recording of 60.25 seconds costs 61
seconds on those models. MAI Transcribe and Scribe v3 bill proportionally.
Scribe v3 bills at least ten seconds for each request.

A separate [calculator](video-prices.mjs) applies the reviewed
[public video terms](video-models.json) using integer rates and divisors.
It preserves rates as fine as $0.00001 and divides only at the end.
It checks **60,535 combinations per surface** on JavaScript, Python,
the editor and the player. Rust has no estimate API. Each price, including
an expected refusal to quote, must match independently. Both SDKs must
also distinguish a catalog calculation from a guess.

For example, a five-second input extended by ten seconds with Seedance 2.6
Flash at 720p is billed for ten new and seven source seconds. At $0.095 per
second the forecast is **$1.615**. Four matching quotes of $1.90 all fail.
The report lists totals under `estimates.surfaces` and each discrepancy by
surface, model, job and input in `failures`.

A five-second output can cost different amounts depending on the
input. Seedance 2.6 Flash at 720p in reference mode counts at least four
reference seconds. A one-second input gives a forecast of **$0.855**.
A 9.1-second input counts as ten seconds and gives **$1.425**. The checker
expects no quote for an unknown length, a reference over 30 seconds or
additional videos outside the model's declared inputs.

Seedance talking avatars use the uploaded audio length. The checks supply silent
WAVs to the SDKs and seed both pages with the corresponding media lengths.
An 8.15-second voice is billed as nine seconds, even if a saved field
says seven. The probes cover minimum charges, the upper billing limit,
stale resolutions and unopened URLs. An unmeasured URL gives a five-second
guess. The offline price tests also change both 720p avatar rates and
repeat the same graph to catch a cached price from an earlier catalog.

The table covers 79 current models. Two [retired entries](video-legacy.json),
Runway Aleph 2 and MAGI 2.5, still exercise saved graphs. A relisting shows
up as a new model even if the old price still matches. These forecasts use
public list prices. Discounts and the actual invoice can differ.

The [source clip cases](source-prices.mjs) vary resolution, orientation,
duration, frame rate, language, preset and reference count. They probe
both sides of each billing boundary with measured and missing inputs.

| Job | What to check |
| --- | --- |
| Seedance, Kling, Happy Wan, Wan Prime and MAGIXX | Which seconds count on edits, extensions, motion and references. Fractional Seedance 2.5 Standard and Turbo edits remain guesses where rounding is unspecified. |
| LTX 2.5 | A 3.1-second composite costs $0.80 at 1280×720 and $3.20 at 2560×1440. HDR uses pixel count. An unknown output size on Layout to Render uses the top rate as a guess. |
| Pruna, Topaz, VEED and audio editing | Source measurements, frame limits, caps, quality and preset surcharges, sample counts and minute rates. |
| PixVerse V7 | Five seconds at 720p cost $0.3552 on fal and $0.40 on auto. The fal prompt limit counts UTF-8 bytes. A Text wire can replace the prompt or the entire saved options object. |

The [Avatar cases](avatar-prices.mjs) and Seedance voice checks cover
all 29 models in the reviewed picker. They test single and paired voices,
the order of two speakers, version-specific defaults and unsupported modes.
For LongCat and InfiniteTalk, the tests check both missing voices and
conflicting speaker settings. The setting wired to an individual port
takes precedence over the full JSON options wire and the saved value.
An unresolved choice between one and two speakers has no quote.
At 720p, LongCat 1.6 bills six and eight seconds of simultaneous speech
as eight seconds ($0.64). Sequential speech costs fourteen seconds ($1.12).
Longer recordings are trimmed at the 64-second billing cap.

For eight models the SDKs also measure silent WAVs supplied by Text and
Choice. Both pages get the same duration in their local media cache.
A Choice selects the second recording to expose first-item fallbacks.
All 13 incompatible mode selections are tested in both directions. A wired
options object must replace a saved choice even when it changes the price
from unavailable to valid or back again.
For example, Fabric 2.0 defaults to 720p and a 3.1-second voice costs
$0.48. A 480p selection is incompatible. VibeMV requires 10 to 360 seconds
before rounding. A model that publishes only a minimum yields a lower
bound marked as a guess.

To detect changes before updating the local tables, run

```sh
node scripts/executor-contracts.mjs --basic --check-provider --report prices.json
```

This adds a public GET of the [NanoGPT video catalog](https://api.nano-gpt.com/api/v1/video-models)
at the start and end. It checks the selected models' rates, billing text,
input and output modalities, capabilities, tasks, required fields, aliases,
defaults and options. A missing entry, a new model adopting a recognized
source pricing rule, an incomplete list or an unavailable endpoint fails
the check. The comparison includes text that controls routing or charges,
such as avatar tags, reference limits, audio restrictions, the fal provider
description, VEED preset surcharges and VibeMV resolution labels. Other
display text stays visible in the inventory. The offline price and CLI
tests still run if the public catalog is unavailable.

The same two GETs also check the whole public video list against the
[reviewed inventory](video-index.json). See `videoCatalog.changes` for new
or retired models and changes to capabilities, inputs, outputs, tasks,
parameter definitions, defaults, limits and rates. Additional fields, including
reference image limits and quality settings, appear under `other`.
Look under `text` for tags and categories that change which node accepts
a model, descriptions that set limits on uploads, and parameter labels.
A text wire can select a video option by label. The index keeps each label
at its original position, even if other options have no label. Descriptions
have a SHA-256 digest so a change is visible without storing public prose.
`videoCatalog.duringRun` shows changes between the two
GETs. Differences beyond the independently checked source jobs are notices
in the terminal and CI summary. A new unrelated model alone cannot break
a release. The job fails on a mismatch in the covered terms or quotes.

After reviewing a stable, successful report, you can prepare a new catalog
index for code review. Inspect the diff before replacing the saved copy.

```sh
node scripts/executors/video-inventory.mjs prices.json > next-video-index.json
git diff --no-index scripts/executors/video-index.json next-video-index.json
```

Inspect `provider` and `checkedAtEnd.provider`. The checker never executes
a remote formula or imports a new rate automatically. Review changes in
`video-models.json`, update the independent expectations and shared fixtures
where needed and test the affected SDKs and pages. Use `--refresh` to record
reviewed coverage changes only after verification succeeds.

### Check the other model lists

`--check-provider` also reads the [five other public lists](../lib/model-endpoints.mjs)
at the start and end. Each request is a GET to a fixed address. The checker
never follows pagination or redirects and never passes catalog content to
an executor. A failed request, empty list, duplicate ID, inconsistent count
or indication of another page in headers or JSON fails the check. This
includes partial ranges and a final page that points to previous results.
The check leaves that list out of the diff so a partial response cannot
make models appear to have been removed.
Chat and decision lists have no published count. For these, the checker
can verify the list structure, IDs and changes against the previous inventory.

The [reviewed model index](model-index.json) keeps the declared inputs,
outputs, routes, parameter choices, defaults, limits, rates and retirement
information. The checks also track image tags, audio model names and
categories, 3D parameter labels, and description digests for these three
families. A 3D model can specify its picture order and output ports in
descriptions alone. Image descriptions can be the only published source
of billing rules. Display-only fields, timestamps, examples and account
policies are excluded.
Use `modelCatalogs.changes` for differences against the index and
`modelCatalogs.duringRun` for changes between requests. A route added to
a chat model appears by name. The checker reports these changes for review.
The terminal preview and job summary separate listings, rates, options,
features, inputs and outputs, and route availability. The JSON keeps the
exact `model` ID and relative `field` on each catalog change, including
video. An empty field means a change to the whole listing. Read these two
keys directly because model IDs and field names can both contain dots.
The final report retains each catalog's first and last read in
`initialSnapshot` and `snapshot`. The published release check recomputes
both sets of differences. It also checks the chat pricing windows at the
recorded observation times. Dropping a changed option or labeling a price
increase as scheduled fails verification even if the totals still match.

Keep unlisted chat models used by saved workflows in [chat-legacy.json](chat-legacy.json).
This keeps their pricing and request tests while allowing a relisting to
appear as an addition. Review any returning model and remove its legacy
entry when adding it back to the index. Duplicate membership fails the check.
For the 60 audio rows exercised above, `--check-provider` also fails if
a reviewed row changes or disappears. It flags any new declaration
of character weighting, transcription rounding, billing increments or
reservations for independent testing.
Both observations count, even if a change is temporary. Check
`provider.audio` and `freshness.provider.audio` in the failure list.
Review the [public audio list](https://api.nano-gpt.com/api/v1/audio-models)
and update the terms, examples, and expected amounts together.

The summary separates field changes that match a reviewed recurring UTC
discount. Both the time window and every rate must agree with the schedule.
Consecutive windows at the same rate form a single interval. For example,
a Friday discount that continues all weekend and ends at 01:00 UTC on
Monday has no intervening midnight price changes.
The report retains the original differences and lists matching paths in
`modelCatalogs.scheduled`. Changed schedules, stale quotes, promotional
offers and any changes during verification remain visible for review.
Even an unchanged row with an expired or invalid time window appears in
`modelCatalogs.staleSchedules` and blocks a refresh of the model index.
This includes an active `promotional_utc_window` in `pricing_adjustments`
from the instant `valid_until` is reached, even without `effective_pricing`.
Inactive promotions do not invalidate the current quote. Promotion changes
and restored rates still require review.
The offline tests exercise both full and discounted prices regardless of
the current time.
Only the independently tested price cases above verify the amount a runner
quotes. A listed rate alone does not establish what a provider would bill.

After a successful run with stable lists, review the candidate index with

```sh
node scripts/executors/model-inventory.mjs prices.json > next-model-index.json
git diff --no-index scripts/executors/model-index.json next-model-index.json
```

The offline basic check does not fetch any of these lists.

### Verify production after deployment

On a push to main, the [post-deploy workflow](../../.github/workflows/post-deploy-smoke.yml)
waits for the live build and tests the three published executors separately
from source compatibility. You can also run the workflow manually on main
with the production URL and an optional commit. Other target URLs skip the
production package job.

Registry listings and release files share a 32-minute wait budget of 64
intervals of 30 seconds. If npm takes 30 minutes to list a new version,
the job can wait two more minutes for the tarball.
If any registries are ahead, the job reports all outdated guide entries
immediately. Once all versions match, it checks each validated archive URL
and retries only HTTP 404. Redirects, changed digests and other errors
fail the job.

It installs npm, the Python wheel and the locked Rust crate in an empty
directory. It verifies package identities and calls the basic checker with
`--live --latest --installed`, `--check-releases` and `--check-provider`.
The job compares SHA-256 hashes
of runtime code, shipped assets, build inputs, node declarations and the
report schema with the fresh upstream clones. See `sourceFiles` and
`installedFiles` for the per-file hashes. Prose documentation and Python
bytecode caches are excluded. The **published-executors** artifact includes
`installation.json` with the last setup phase and `executors.json` once
checks start. A completed installation has phase `verified`. The package
versions, deployment and upstream commits must stay current through the last
check. The job compares the actual case names in `basicCases` with the
reviewed selection for all seven groups. Every CLI must pass that entire
selection, except for the steps on the list of [known gaps](#known-gaps).
A case name that ends in `@js` or `@py+rs` ran only there.

The job reconstructs the graph inspections from the reviewed nodes and
checks the reported input and output wires, rejected links, settings,
choices, numeric bounds and CLI overrides. An incomplete report fails
even if the CLI returned success. The job checks each claim in
`mockCoverage` against the node types in `fixtures.mockNodes` and the
recorded result for that case. A Train Network refusal cannot count as
completed training. Face Rig's specific HTTP error counts only as a
request check.

The job also checks individual price cases, including groups with
several prices. It rebuilds
the audio price and speech request inventories from the reviewed model
list, verifies their digests and requires every speech batch in the catalog
checks. The report must include all speech models and requests and the
correct number of audio quotes on each surface.

## What the check verifies

- Opens every editor card in a fresh local browser, reads its actual controls,
  options, defaults, sockets and types, then saves and inspects a wired graph.
  This includes custom controls for model dimensions, reasoning effort,
  placement, upload formats, texture selection and output names. New controls
  without an ordinary field binding appear under the card's `widgets`.
  Records the Run button and workflow settings in the control bar separately.
  For example, a new checkbox outside the cards appears under
  `contract.runControls`, with its initial value. Canvas navigation is excluded.
  Loads the exported player's embedded engine before its runtime, including
  the settings it imports for 3D and design tools. Reads dynamic outputs and
  the primary output.
  Checks each generated wire against the app form and each CLI. A lock must
  leave the output available without offering an editable input or setting.
  The player combines the inpaint picture and mask in one widget. Pasting
  a Game as HTML is a CLI input.
- Compares the editable controls in the editor, player and every CLI for
  each target in the Art Director menu, including Spell Forge and Living
  Worlds. Tests complete plans from Art Director and another maker,
  partial plans, and required and optional palette images. Only an
  optional upload can leave a palette blank.
  The basic check inspects the graphs and tests every exposed and hidden
  setting with `--set`. It stops before any asset generation. The Art Director
  runs use recorded replies. The full check also generates the assets locally.
- Loads the signed-out starter from `noodle-graph.json` and compares the
  player's actual inputs, settings and terminal outputs with each CLI.
  `contract.player.starter` tracks the workflow version, step names, wires,
  input and output ports and saved options such as the image size, video
  duration and voice. The same comparison covers public directory graphs.
  Replacing a sample picture, rewriting a prompt or moving a card leaves
  this record unchanged. The CLIs still have to read the current inputs.
  These inspections never run the starter or submit a directory workflow.
- If the site has an Apps directory, reads each listed workflow and compares
  its player form with all three CLI inspections. Checks named inputs,
  saved settings, editability, primary outputs, which samples are available,
  and whether the graph needs a model. A review may display an intermediate
  picture alongside a final answer. It must still have the same terminal
  outputs as the CLI. Directory additions and removals appear under
  `contract.player.apps`.
- Checks the directory's filters and links, the names of saved app fields
  and the URL format under `contract.player.directory`. Sends a local graph
  through the player's JSON link, makes a different app the last session
  and follows the first app's **My apps** link. The graph and form defaults
  must survive. The app must return the same text as all three CLIs, both
  with its defaults and after changing the input and separator. A missing
  ID must show an error with a link back to Apps. This uses a fresh profile
  with two test apps. No real browser history, library or account is used.
- Presses Run on a local Text → Split → Join workflow. The graph has two
  named outputs wired in reverse order. The test counts actual Split calls.
  A second **Run** must reuse the finished result. **Rerun all**, Ctrl+Enter
  and Cmd+Enter must each execute Split again. Editing the text must invalidate
  the result. Older editors with **Reuse inputs** are checked with the switch
  off and on. Cached results must stay out of saved and shared files.
  The comparison ignores viewport movement. The player and all three CLIs
  run the serialized and shared graphs.
- Captures the editor's **Save** download and checks its graph before any
  replay. The report records the filename extension, media type, file picker
  formats and top-level keys under `workflowFile`. The player runs the
  downloaded graph. Each CLI inspects the original UTF-8 bytes under a name
  with spaces, a non-ASCII letter and the editor's actual suffix (`.noodle`
  today). Each runs that file once with the saved values and again with a
  different input and separator. Results must match exactly with zero
  provider requests and zero cost.
- Builds actual compressed (`#g=`) and fallback JSON (`#j=`) editor links
  and reads the player's **Agent** command with compression (`#a=`) and
  without it (`#a=u`). The checker decodes each link locally and verifies its
  graph. Every CLI runs all four fragments and must refuse the internal
  `#ga=` handoff. The checker also compares the Apps
  directory's **Remix** link, JSON download and CLI command.
  All three CLIs inspect that link and must find the expected text
  input and image output. All offered npm versions must agree. These
  checks never execute shell text or download the suggested package.
  The first-run browser test also decodes the starter's workflow and app
  Share links and compares the graph version, nodes, fields and wires
  before opening the links in separate visitor profiles.
- Checks the generated node table, copied conformance files, report schema,
  browser assets, embedded engine, request parity, CLI versions, commands,
  flags and the arguments shown in the help for each executor.
  Loads the engine in the editor and checks its actual runner functions,
  public exports, client methods, model limits and image roles against the SDK.
  Regenerates the shared maker page in memory to catch stale copies even
  when all three SDKs still agree on the file. A separate check uses Node's
  module linker to read the source exports without evaluating the code.
  It compares each module with its export table in the maker page and
  browser bundle. This catches a dropped name even if regeneration would
  repeat the mistake. For example, dropping `TRAINED_MAX` disabled the
  four-network limit for Game. The report gives the module and export
  totals as `counts.makerModules`, `counts.makerExports`,
  `counts.browserModules` and `counts.browserExports`. The published
  release check requires all four totals to match the reviewed baseline.
  The editor and player must
  also match the shared source for wiring, images, audio and video. After
  editing the shared helpers in `scripts/lib`, run
  `node scripts/sync-video-reference.mjs` to update both pages.
  A change shared by **all** implementations still has to match the
  [reviewed baseline](baseline.json).
  For example, a new Voice implementation can keep the same ports and
  settings. `contract.sharedAssets` records SHA-256 digests for shared
  runtime files under `src/` in the conformance manifest. The report lists
  added, removed and changed paths, including models, fonts, renderers and
  generated pages. The normal sync check still verifies Markdown and license
  files across repositories, but edits to those files alone need no refresh.
- Compares all three CLIs with the kit’s published input, output, local
  setting and paid setting tables. These four graphs only run through
  `inspect`. A stale expected table fails even when the executors agree.
- Sends graph batches to all three `inspect --json` commands. These cover
  aliases, locked and optional fields, conditional settings, every declared
  finite choice, numeric boundaries, valid and invalid port names and warnings.
  Bounded frame and picture names are enumerated. Split text is checked up
  to and beyond its output limit. Unbounded names and free text use
  representative and boundary values.
  A separate inspection includes objects and lists where a saved field
  should be a number or a switch. Each CLI must expose the original value
  for validation without crashing or turning it into text. These malformed
  graphs never run.
- Checks that Game accepts the matching Collision, Effects, Steering and Voice
  recipes on their own ports and rejects plain text and swapped recipes.
  The basic run serializes local recipes without running a Game. For Voice
  Network it checks the exact recipe, including a four-character cast
  supplied as saved text and through `--set`. Six malformed casts must
  stop the graph before an unrelated chat step can send a request.
  It also switches Lip Sync 3D in both directions between Game dialogue
  and Recording. With a transcript wire and no face, the former must reject
  the wire and the latter must ask for the missing input. Neither can render.
- Exercises real `run --set` validation. Every valid batch ends with one
  deliberately invalid control. The CLI must reject that control before
  running anything. The checker counts finite choices and numeric bounds
  independently. A repeated saved value cannot earn coverage because the
  CLI may accept it without validating the change. Separate invalid
  values must fail at their own node. In these validation tests an empty
  optional input also closes each available `runIf` gate. This keeps model
  nodes from running if a validator accepts a bad value. Only the reviewed
  input cards and notes can enter these tests without a gate. Any other
  ungated type stops the check before the CLI runs that batch.
  Wired controls must report `wired`
  and controls hidden by a complete plan must report `unknown-setting`.
  This includes model-specific fields, mix volumes, offsets, layer controls
  and keyframe times that only appear when a matching input is present.
- Uses a mock chat endpoint to test overrides of malformed saved settings.
  A valid replacement for an object or list must reach the mock with the
  right type. An invalid replacement must fail before any request, even
  when it matches the text or JSON form of the saved value. Repeating a
  previously saved scalar choice must still work. On refusal, the
  [report specification](https://github.com/nanoodlecom/nanoodle-js/blob/main/docs/SPEC-report.md)
  requires Python to name each expected output with a null value. The
  checker verifies those exact keys and values before comparing the report
  with the empty output maps in JavaScript and Rust.
- Renders tiny composites with different sizes, positions and stack orders.
  Verifies the pixels of the finished images with saved settings and with
  flags. Tests cover empty uploads, nonconsecutive picture numbers, multiple
  images on one port, equal ranks, and deleting an overlay. A blank shared
  size falls back to 50%, while a position of zero stays at the edge.
- Compares video placement in the editor and JavaScript across frame sizes,
  all whole percentages, the nine presets, clipping and Fit inside. A separate
  MP4 test in each CLI reads pixels on both sides of the overlay at a half-pixel
  rounding boundary. The JSON records the number of placement comparisons
  in `counts.overlayPlans` and gives up to five examples on a mismatch.
- Passes every addressable field to `run --input`, including file arguments
  for media. Checks that all values reach a final locked control, then tests
  each field separately with a lock and a wire. Each refusal must identify
  the expected node and reason without sending a request.
- Opens fixed catalogs with the selected editor's model selection code.
  Checks the preferred models, replacements after removal, input filters,
  ties in creation dates and numeric version order. The basic run also
  checks the editor and player after a user replaces or clears a recording.
- Verifies the [temperature limits declared for automatic routing](https://docs.nano-gpt.com/api-reference/endpoint/models#discovering-sampling-parameter-support)
  with a fixed chat catalog. Checks the controls, saved values, defaults,
  overrides, model changes and actual outgoing temperatures. In a normal CLI
  run, pass the detailed model list as `{"chat":[...]}` with `--catalog FILE`.
  The CLIs never fetch a chat catalog on their own. A partial declaration or
  a limit on just one provider leaves the existing behavior in place.
- Checks saved, wired and `--set` video choices against a fixed model catalog.
  Verifies the editor and player menus, the names used on the wire and
  the exact outgoing bodies for all four video modes. Changes the menu to
  `orientation` and `seconds`, then tests a removed shape and duration,
  empty defaults and a text wire that supplies a ratio. Checks H3 LoRA prices
  across the editor, player and JavaScript estimator, and verifies that all
  three commands omit blank or unsupported LoRAs from their requests.
- Runs [5,544 local speech requests](speech-requests.mjs) per CLI in 300
  batches, using the 49 reviewed models with menus. Checks each of the
  1,788 voice entries, 298 language entries and ten response formats
  through saved fields, wires and `--set`. It also checks both ends and
  the default of each declared speed range. The suite rotates the menus
  independently. It checks every choice on each path without a Cartesian
  product of unrelated options. Each request must have the exact body,
  authorization and route, and each batch must return the expected audio
  and total cost. The CLI receives reviewed local models only. The baseline
  pins these scenarios in `fixtures.speech`. A change to a live speech row
  appears separately under `provider.audio`.
- Reads the whole conformance kit for malformed cases, request and response
  fields, methods, routes, headers, statuses and error codes. It records a
  checksum for each expanded case, excluding notes and test scheduling. This
  catches a changed value or dropped assertion even when the same field is
  still used elsewhere. A change under `contract.fixtures.cases.group/file#name`
  points to case `name` in `conformance/cases/group/file.json` in nanoodle-js.
  The basic run checks the JSON and the SHA-256 of referenced files under
  `conformance/` (`contract.fixtures.files`). It rejects duplicate case IDs.
  If a selected case or file is new or changed, independent checks still run.
  The checker lists the affected cases and exits before running them until
  you review the changes and use `--refresh`. Both the mock run and the
  replay use private copies of the checked JSON and fixture files.
  Even during a refresh, selected runs require known node types, inline graphs
  and the usual CLI arguments. They cannot replace the mock provider address,
  inject programs or override the proxy environment. Circuit and Case may start
  only the reviewed `cases/media/fixtures/circuit-kit.mjs` stand-in. The
  check verifies the case ID, environment entry, asset type and resolved
  path before the run. Custom endpoints use
  `{{other}}/x` on the second mock server with a plain mode and no route wires.
  The only literal web addresses allowed as inputs or mock responses are
  HTTPS examples on `cdn.example` and `files.example`. Use the kit's
  `{{base}}` or `{{other}}` token for transfers and redirects.
  The only extra arguments accepted are the two exact `--env-file` error
  fixtures. Both refer to the test's temporary files.
  An Image input can store a texture recipe beside a picture or in place of it.
  Basic mode allows inspection of those graphs and rejects them before any
  execution, including validation probes. Use `--full` to render a recipe.
  The test requires a request from **every** provider and endpoint node, validates raw
  reports against the schema and compares requests, outputs, failures and costs.
  Nine cases require an incompatible media wire to stop the whole graph
  before any request, even when an earlier step would incur a charge.
  They cover chat models that cannot take pictures, sound or video, Vision,
  Edit picture limits, wire order and a model selected by another step.
  A separate case opens a decision gate and checks that only the decision
  request went out. Three successful cases replay pictures, audio and
  video through CLI overrides, including a chat model whose catalog row
  omits the capabilities field.
  A successful Face Rig fit runs an embedded gesture model. In basic mode
  the mock returns HTTP 400 after receiving the four views. Each executor
  must report that one request, the error on Face Rig, no fitted output
  and zero charge. Only the full run checks a successful fit and its outputs.
  Train Network accepts an existing network or creates a new one from
  examples. The basic check rejects invalid saved data before a request.
  For the new network, the mock chat reply contains no example code. Each
  executor must send the expected request, report `empty-result` and stop
  before training. A separate Game request describes the supplied networks
  without sending their weights or source code. Its mock reply stops the
  game before playback. These refusals cannot count as completed training
  in `mockCoverage`. The full suite requires a successful local training run.
  The editor, player and CLIs also check the four-network limit across
  existing games and new inputs. Replacing a network keeps the slot.
  A fifth network, malformed data or an edit without source must stop
  the workflow before a writer receives a request. The imported port
  number may exceed four when the game still has at most four networks.
  Traces keep the request content type, authorization scheme and custom header
  names without recording credential values. For each multipart upload,
  the trace records the field name, filename, MIME type, byte length and
  SHA-256 digest. Repeated fields keep their order.
  If one command fails, the checker still compares the two successful runs.
  If all fail, the report lists the failures without marking the protocol
  as removed. Removing the scenario itself still shows up as a change.
  PNGs are compared by decoded pixels. The Animated, Face Rig and Skeleton previews must
  match byte for byte across all three commands and their replays. System
  fonts vary across machines, so the checker verifies captions and ruler numbers against
  an independent local rendering and saves a decoded pixel hash outside
  the labels’ JPEG blocks. The Skeleton comparison keeps the grid pixels
  between the number labels and the margin below the last mark.
  The Game repair check sends a five-part edit with a missing line number,
  repeated lines and a change the repair reply omits. It verifies the four
  mock requests in order, including which changes still need repair. It
  checks the finished play even when a command reports success. Both Game
  previews must match byte for byte across commands and flag replays.
  To allow different fonts on another machine, the checker verifies the
  scene colors, goal and player positions away from the text and records
  the dimensions and play results in the baseline.
  Three saved-game checks start with a tree and a flag at the same position.
  An edit without a line number needs one request for more context. A
  repeated numbered edit must move only the flag without another request.
  The third repeats the same numbered edit under a second file header
  and again in another code block. The tree must stay put.
  All three checks compare the entire saved HTML file with the expected page
  and require a winning play. They also replay the page and prompt through
  `--input` and the model and round count through `--set`.
- Checks the selected editor and exported app against the shared Motion
  Director answers. Each answer comes from a fixture. The CLI checks
  include a single complete request and a graph of 16 independent edits.
  Nine must produce the expected plans. Seven must report `empty-result`
  and leave a null output for that step. The requests in this graph can
  arrive in any order. Their bodies and counts still have to match.
  Submit and poll sequences keep their order. The comparison normalizes
  timings, human error text and documented report spelling differences.
- Checks video jobs against exact POST bodies, including MAGIXX media,
  PixVerse provider selection and Fabric version and resolution. Independent
  jobs may overlap. After each request the number of downloads must be at
  most the number of polls, and the number of polls at most the number of
  submissions. Every job in these fixtures must complete all three before
  traces can be compared without regard to parallel order. Invalid inputs
  known in advance must stop before any provider request, including a paid predecessor.
  A saved `wavespeed-ai/magixx` job and a current `magixx` job both submit
  `magixx`. The public inventory still checks exact IDs so another rename
  shows up as a removal and an addition. An unrelated ID with the same
  suffix keeps its own route. A stale MAGIXX name in `modelOpts.model`
  cannot undo an explicit model change. The check pairs each prompt with
  its selected model and verifies that unrelated overrides still work.
  The discovery cases check the unauthenticated
  catalog GET before any submissions. If a known MAGIXX model has no
  listing, that GET must be the only request, even when a writer supplies
  the video options. When the writer chooses the model itself, the trace
  must show the GET, writer, video submission, poll and download in that order.
  A coverage claim in the mock run or replay must identify a passing case
  in which that executor reports the named step as `done`.
- Repeats successful examples, the Face Rig, Train Network and Game
  refusals and the mixed Motion Director graph after removing saved inputs and settings and supplying
  the same values through `--input` and `--set`. This catches a
  flag that passes validation but changes a request or an output. File inputs
  use actual fixture files. The second pass has to cover every provider and
  endpoint again. Endpoint replays keep a different mock URL in the graph so
  a missed `--set` fails on the mock instead of reaching a local service.
  A case already using CLI overrides keeps its original test.
  The report lists each replay's input and setting addresses in
  `replayFields`. Removing an override fails the check even when the
  saved value would produce an identical request.
- Records one entry per scenario under `protocolEvidence.mock` and
  `protocolEvidence.replay`. Each entry gives the number of requests and
  a SHA-256 digest of the normalized requests, exit status and result.
  The CLIs are compared before recording the shared trace. A refusal
  with zero requests needs its own entry. The production job recomputes
  both sets from the reviewed traces and rejects an omitted case or a
  changed request or response.
- The full run sends nine [local chat requests](chat-requests.mjs) per CLI
  for all 609 [indexed](model-index.json) and two [unlisted](chat-legacy.json)
  chat models. It tries
  the default, a saved temperature, a `--set` override, a temperature wire
  and a model wire. Four more requests check the output token limit.
  A saved fraction is truncated, an override or wire replaces the saved
  limit, and zero leaves it out. Only `max_tokens` may carry the limit,
  even when a catalog row lists other names. The check compares the exact
  request body, authorization, replies and total cost against a loopback
  server. Batches hold up to 16 models.
  With 611 entries this gives 5,499 requests in 351 cases per CLI.
  If a request or output differs, the report identifies the model at the
  expected position even when responses arrived in another order.
  The public catalog check reports new and changed models separately.
  Review the index before using a newly listed model in this test.
- The full run tries a separate `--set` on every locked setting and every
  setting that can be wired. Each must be refused for the correct reason
  before execution. It runs every kit case, including browser and media work, and
  requires every runnable node to be covered by each executor. It compares
  recorded HTTP methods, routes, query names, headers, field names and data types
  across the three commands even when a fixture asserts only some of the fields.
  It compares errors and warnings by code and node. It also compares successful
  reports for node status, input and output names, settings, gates, prompt
  trims, which outputs are null, saved frames, extra ports and total cost.
  The comparison accounts for the optional report on a second interrupt
  and the two ways the test proxy can reject a local URL. For the JPEG sent
  beside a video, each executor's resize warning must match the dimensions
  of the image it actually sent. Game prepares a picture for upload before
  making a small preview. The check sends the same test picture to a local
  mock on its own, measures the resulting JPEG and verifies the warning for
  both a file and a linked picture. Each Game preview must be 640×492 pixels
  for this fixture. The JSON records each executor's upload size in `beforePreview`.
  Totals use the kit's $0.000000001
  tolerance for floating-point sums. The structural comparison treats independent
  calls and repeated polls as a set. The case assertions still check values,
  counts and ordering, and the basic traces keep their exact comparisons.
  The full check allows skips only for Rust's unsupported x402 and estimate
  capabilities and the alternate H.264 test if only libx264 works. Basic cases
  cannot skip. The kit runs timing tests, expensive QR renders and two long
  transcription cases one at a time, even with multiple jobs. They keep
  their original time limits.

The [site comparison](contract.mjs) lists specific
differences between surfaces. For example, Depth Shift has no editor card and
3D generation has no exported player runner. The check does not predict live
model quality, provider uptime, pricing outside the covered rules or all
possible combinations of arbitrary inputs.

## Review a change

```sh
node scripts/executor-contracts.mjs --pinned --json > pinned.json
node scripts/executor-contracts.mjs --latest --json > latest.json
node scripts/executor-contracts.mjs --full --jobs 3 --json > full.json
```

Progress goes to stderr. JSON includes `revisions`, `counts`, per-command
summaries, `mockCoverage`, `failures` and `changes`. A full run also lists `coverage`,
`observed`, `beforePreview`, `chatRequests` and `skips`. The `chatRequests`
summary counts batches. The `counts` object gives `chatModels`,
`chatRequestCases` and individual `chatRequests` per CLI. The catalog group
includes video and speech. Its speech counts are `speechModels`,
`speechRequestCases` and `speechRequests`. A field change includes a path,
the kind of change and
the available before and after values. When an existing named output moves,
the `.order` row shows the old and new sequences, even when the same edit
adds or removes a port. For long diffs the terminal shows
examples across the affected areas, up to 50 rows per list. Use JSON to see
all entries. Use `--report FILE` to also save the JSON while reading the text
summary. Choose a new filename for each run.

For long runs, `--report` also saves the last checkpoint. It records the
current `progress.phase`, completed stages and any differences found so far.
During a batch it includes the last completed case and counts at the first
failure, every 250 results, at the first result after a minute and at the end
of the batch. A checkpoint always has `ok: false` and an incomplete verdict,
even after the last test, until version and checkout checks finish. If the
run is interrupted, use the report to see where it stopped and rerun from
the beginning. A normal finish replaces the checkpoint with the same JSON
as `--json`.

The checks workflow puts the revisions, pass counts and a table of affected
areas in the **job summary**. It saves the complete JSON as the
**executor-contracts** artifact even on a mismatch. You can also turn any
existing report into Markdown without rerunning the tests.

```sh
node scripts/executors/summary.mjs live.json > live.md
```

The price table lists each surface separately. The CLI table includes
failures and skips. The change tables count individual fields. A single change can affect many
fields, such as all settings on a locked card. See the JSON for every path
and its values. The summary leaves out request bodies and command output.

Before accepting a result, the checker rereads each available Git commit
and the Git status of each checkout. The checker excludes the new file it
reserves for `--report`. On a modified checkout, `edits` also reflects file
sizes and change times of modified and untracked sources so that a second
edit to the same source can be detected. Keep local files still during a
run. Git ignores, generated binaries and files outside a Git checkout are
outside that check. With `--installed`, the versions on PATH are checked
again and recorded in `checkedAtEnd.installed`.

Runs with `--latest`, `--check-heads` or a named `--site-ref` read the
selected remote heads again at the end. With `--live`, the checker rereads
the deployment stamps and the hashes of the editor, player and engine.
If the build ID still matches, it rechecks the other public files too,
including the modules loaded on demand. See `checkedAtEnd`
for the last observations. A branch move, deleted branch, live rollout,
changed release or change to the verified provider terms during the run
fails under `freshness` and blocks a baseline refresh. Other catalog changes
remain visible under `videoCatalog.duringRun` and `modelCatalogs.duringRun`.
Rerun to verify the new revision. Plain local and pinned comparisons
have no end-of-run network check.

Exit 0 means verified, 1 means a failed check or unreviewed change,
and 2 means a usage, setup or execution error. Use `--jobs 1` to reproduce
a timing failure on a busy machine.

1. If the pinned run passes and latest fails, compare the reported revisions
   and the first differing field. If both fail, also check the site edits and
   the bundled engine. Fix the implementation or add a precise regression case.
2. For a new node, update the JS source and shared kit. Run
   `node scripts/makers-page.mjs` in nanoodle-js when the generated page
   changes. Sync the shared files to Python and Rust and implement the
   behavior in each runner. Add a loopback case and
   [select it for the basic check](protocols.mjs) for
   any provider or endpoint. Regenerate the site engine with
   `node scripts/gen-js-engine.mjs` against the matching JS checkout.
   If Python or Rust gets the step later, see [known gaps](#known-gaps).
3. Run the check with the intended sources **without** refreshing. Investigate
   every failure and review each change. A new option or protocol is visible
   even when all three executors already agree. Before refreshing, review
   changed fixtures, including response URLs and redirects. A loopback URL
   can reach a local service outside the kit.
4. For an intentional change, run `node scripts/executor-contracts.mjs --refresh`
   with the same source selection. This writes the baseline atomically only
   after all requested checks pass. Review the diff in Git, rerun without
   `--refresh` and commit the baseline with the tests and exact companion
   revisions. A refresh cannot hide a failed compatibility check.

The [checks workflow](../../.github/workflows/checks.yml) uses the pinned
executors on pull requests and current upstreams on pushes to `main` and
`develop` and on manual runs. Select **Run the complete executor suite**
when starting the workflow manually to include slow tests with a release
build of Rust. The **executor compatibility** job runs the basic check by
default. It runs independently of the site checks and example replays.

The **example replays** job runs `node scripts/smoke-workflow-cli.mjs` with
`NANOODLE_RS` set to the Rust CLI. It compares the JavaScript and Python
workflow interfaces with Rust's `inspect --json` for every example, including
original downloads and examples that write code. It compares every named
input, output port, setting, default, condition and lock. A difference names
the workflow and field. To stop after inspection, use the following command
with the same sibling checkouts and `NANOODLE_RS` set.

```sh
node scripts/smoke-workflow-cli.mjs --interfaces-only
```

This reads no model service and executes no workflow steps. The list comes
from the picker, including workshops, announced examples, starters and
tutorials. Direct downloads and recorded graphs remain in the interface
check after retirement. The library check verifies that every picker graph
and linked workflow download reaches the runner checks.

The same job also runs the free tutorial, local edits and
[offline example replays](../../CONTRIBUTING.md#replay-the-catalog-in-all-three-languages).
These use simulated model responses and may render media or train small
networks locally. Workflows with code-writing steps run only in JavaScript.
Those replays are separate from the inference-free `--basic` check.

### Known gaps

[gaps.mjs](gaps.mjs) is the only list of steps that Python or Rust does not
have yet. Each entry names the step, the executors that lack it and one line
why. At the moment that is `circuit`, `case` and `program` in both. The log,
the JSON report (`knownGaps`) and the job summary print the list on every run.
The summary identifies a pass with known gaps. The count is per node type.

An entry leaves out as little as it can:

- The two pages, the table and JavaScript are checked in full, with every step.
  Nobody can put JavaScript on the list.
- Python and Rust get the same generated graphs, overrides and inputs, made from
  the table without the entries. JavaScript runs them too, to compare with.
- A case of the shared kit or a directory app with such a step runs only in the
  executors that have it. In `--full`, a skip counts only if the case has such a
  step and the reason is the feature that the entry names under `needs`.
- **example replays** opens those examples in all three. Everything except the
  listed steps has to match.
- The manifests and the tables of the shared files must be equal as before. An
  executor without the step still needs a copy of the kit.

The checker asks each named executor to inspect and run every listed step.
Inspection must name exactly that step, warn with `unknown-node-type`
and expose no inputs, outputs or settings for it. Execution must fail with
that code, no requests, an exact zero cost, no payments and no results.
The comparison tolerates differences in message wording and Python’s
matching `node_id` alias. When a runner gains support, remove its entry,
sync the kit and review a new baseline. An unlisted omission always fails.

### Test the comparison itself

Run `node scripts/check-executor-contracts.mjs` with Node alone. The site
check suite also runs this on each pull request. It changes individual values
in memory, removes fields and list entries, adds new ones and swaps neighboring
entries in the reviewed contract. Every change must be reported, while an
unchanged copy must compare equal. The count covers synthetic edits, separate
from the real browser and CLI runs. Other tests check specific field paths,
missing coverage, conflicting deployment stamps and branches that move.

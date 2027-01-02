// Production CI only. Keep the published commands separate from the checkouts
// that supply the current engine, specs and fixtures.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { accessSync, constants, existsSync, globSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { catalogDifferences, differences } from "./executors/contract.mjs";
import { packageFiles } from "./executors/package-files.mjs";
import { deployment } from "./executors/deployment.mjs";
import { reviewedVideo } from "./executors/provider.mjs";
import { catalogKinds, scheduledPaths } from "./executors/model-inventory.mjs";
import { staleSchedule } from "./executors/scheduled-prices.mjs";
import { deal, gapRounds, gaps, lacks, ranOn, scenarioId, tables } from "./executors/gaps.mjs";
import { candidates, inputCases, overrideCoverage, overrides, probes } from "./executors/probes.mjs";
import { traceEvidence } from "./executors/protocols.mjs";
import { faceRequest, trainRequest } from "./executors/surveys.mjs";
import { basicGroups } from "./executors/report.mjs";
import { audioPrices } from "./executors/audio-prices.mjs";
import { speechRequests } from "./executors/speech-requests.mjs";
import { installPins, readPublication } from "./executors/releases.mjs";

const read = path => JSON.parse(readFileSync(path, "utf8"));
const registries = { js: "npm", py: "PyPI", rs: "crates.io" };

export function expectedCommit(input, build) {
  const sha = input?.trim().toLowerCase() || build;
  if (!/^[0-9a-f]{7,40}$/.test(sha) || !sha.startsWith(build)) {
    throw new Error("The live build " + build + " does not match the requested deployment.");
  }
  return sha;
}

function wait(ms, reason) {
  console.log("Waiting " + ms / 1000 + "s for publication. " + reason);
  return sleep(ms);
}

// Registry listings and their archives can become available at different
// times. Both share one wait budget before the first installation.
export async function publicationFor(guide, lookup = readPublication, pause = wait, request = fetch) {
  for (const name of Object.keys(registries)) {
    if (!guide[name]) throw new Error("Missing or ambiguous production install command for " + registries[name]);
  }
  // Cover the npm publisher's 30-minute window plus two minutes for
  // a distribution that still returns 404 after the listing catches up.
  const interval = 30_000, waits = 32 * 60_000 / interval;
  let files;
  for (let attempt = 1; ; attempt++) {
    const publication = await lookup();
    const pending = [], stale = [];
    for (const [name, registry] of Object.entries(registries)) {
      const actual = publication.releases[name], expected = guide[name];
      if (actual === expected) continue;
      const reason = registry + " lists " + actual + ", production specifies " + expected;
      if (actual.localeCompare(expected, "en", { numeric: true }) >= 0) stale.push(reason);
      else pending.push(reason);
    }
    if (stale.length) throw new Error("Stale install guide. " + stale.join(". "));
    if (!pending.length) {
      files ??= publication.releaseFiles;
      assert.deepEqual(publication.releaseFiles, files, "Published files changed while waiting for downloads");
      // Probe the validated URLs with ordinary GETs. Discard the bodies here.
      // Installation and --check-releases still verify the actual downloads.
      for (const { url } of Object.values(files)) {
        const response = await request(url, {
          redirect: "error", cache: "no-cache", signal: AbortSignal.timeout(30_000),
          headers: { "User-Agent": "nanoodle-executor-check (https://github.com/nanoodlecom/nanoodle)" },
        });
        await response.body?.cancel();
        if (response.status === 200) continue;
        const reason = url + " returned HTTP " + response.status;
        if (response.status !== 404) throw new Error(reason);
        pending.push(reason);
      }
    }
    if (!pending.length) return { ...publication, attempts: attempt };
    if (attempt > waits) throw new Error("Publication did not catch up. " + pending.join(". "));
    await pause(interval, pending.join(". "));
  }
}

export function installCommands({ releases, releaseFiles }) {
  const wheel = releaseFiles.wheel;
  return [
    ["npm", "install", "--prefix", "js", "--registry=https://registry.npmjs.org/", "--ignore-scripts",
      "--no-fund", "--no-audit", "--package-lock=true", "--save-exact", "nanoodle@" + releases.js],
    ["python3", "-m", "venv", "py"],
    ["py/bin/python3", "-I", "-m", "pip", "--isolated", "--disable-pip-version-check", "install",
      "--index-url", "https://pypi.org/simple", "--no-cache-dir", "--only-binary=:all:",
      "nanoodle[render3d] @ " + wheel.url + "#sha256=" + wheel.sha256],
    ["cargo", "+1.95.0", "install", "--locked", "--root", "rs", "--bin", "nanoodle-rs", "--version", "=" + releases.rs, "nanoodle"],
  ];
}

// pip checks the exact wheel hash above. Bind npm's resolution and Cargo's
// verified download to the same registry snapshot before running any CLI.
export function installedPath(root, { releases, releaseFiles }) {
  const pkg = read(join(root, "js/package-lock.json")).packages["node_modules/nanoodle"];
  assert.equal(pkg.version, releases.js);
  assert.equal(pkg.resolved, releaseFiles.npm.url);
  assert.equal(pkg.integrity, "sha512-" + releaseFiles.npm.sha512);
  const archives = globSync(".cargo/registry/cache/*/nanoodle-" + releases.rs + ".crate", { cwd: root });
  assert.equal(archives.length, 1, "Expected one newly downloaded nanoodle crate");
  const crate = readFileSync(join(root, archives[0]));
  assert.equal(crate.length, releaseFiles.crate.size);
  assert.equal(createHash("sha256").update(crate).digest("hex"), releaseFiles.crate.sha256);
  // Cargo can warn and continue if a published crate omitted its lockfile.
  assert.equal(globSync(".cargo/registry/src/*/nanoodle-" + releases.rs + "/Cargo.lock", { cwd: root }).length, 1,
    "Missing Cargo.lock in the published crate");

  const js = join(root, "js/node_modules/.bin"), py = join(root, "py/bin"), rs = join(root, "rs/bin");
  const cli = join(js, "nanoodle");
  assert(lstatSync(cli).isSymbolicLink() && realpathSync(cli) === join(root, "js/node_modules/nanoodle/bin/nanoodle.mjs"),
    "Expected npm's nanoodle launcher");
  const dirs = [py, rs, js];
  for (const [name, bin] of [["python3", py], ["nanoodle-py", py], ["nanoodle-rs", rs], ["nanoodle", js]]) {
    assert.equal(dirs.find(dir => existsSync(join(dir, name))), bin, "Missing or shadowed executable " + name);
    accessSync(join(bin, name), constants.X_OK);
  }
  return dirs.join(delimiter);
}

export function installedFiles(root, version) {
  const one = pattern => {
    const matches = globSync(pattern, { cwd: root });
    assert.equal(matches.length, 1, "Expected one installation matching " + pattern);
    return join(root, matches[0]);
  };
  return packageFiles({
    js: join(root, "js/node_modules/nanoodle"),
    py: one("py/lib/python*/site-packages/nanoodle"),
    rs: one(".cargo/registry/src/*/nanoodle-" + version),
  }, true);
}

// Rebuild the probe list from the reviewed declarations. The starter and
// each directory app are inspected as separate graphs by every CLI that has
// their steps. gaps.mjs names the few that one does not have.
export function inspectionBatches(baseline) {
  const names = Object.keys(registries), { apps, starter } = baseline.player;
  const saved = [...Object.entries(apps), ...(starter ? [["starter", starter]] : [])].map(([name, { steps }]) =>
    ({ name: "saved-" + name, graph: { nodes: Object.entries(steps).map(([id, type]) => ({ id, type })) } }));
  // The editor saves one of each card, so its file differs too where a step is left out.
  const graph = { nodes: Object.keys(baseline.editor).map(type => ({ id: type, type })), links: [] };
  const site = { editor: { registry: baseline.editor, graph } }, ports = candidates(baseline);
  const { cases, counts } = probes(baseline, site, ports);
  const asked = tables(names, baseline, site, { ports, cases, extra: saved });
  const rounds = deal(names.map(name => ({ name })), name => asked[name].cases);
  const inspections = rounds.reduce((n, r) => n + r.cases.length * r.cmds.length, 0);
  const { valid, invalid, values } = overrides(baseline, cases);
  const options = overrideCoverage(baseline, cases, valid,
    (key, expected, actual) => assert.deepEqual(actual, expected, "Missing reviewed option " + key));
  return { ...counts, ...options, overrideValues: values, invalidValues: invalid.length,
    inputFields: inputCases(baseline).count, batches: rounds.reduce((n, r) => n + r.cases.length, 0),
    inspections, inspectionRuns: inspections };
}

// Rebuild the valid examples from the reviewed graphs and their recorded
// responses. Several cases can cover the same type. Accept any valid one.
function mockExamples(baseline, name) {
  const examples = new Map(), missing = lacks(name);
  for (const label of baseline.basicCases.mock) {
    if (!ranOn(label, name)) continue;
    const id = scenarioId(label), { exit, report, requests } = baseline.protocols[id];
    for (const [node, type] of Object.entries(baseline.fixtures.mockNodes[id])) {
      // Face Rig deliberately stops at its mock before running the embedded fit.
      const fit = type === "facerig" && id === faceRequest && report.nodes[node]?.status === "error" &&
        report.runError?.code === "http" && requests.length === 1;
      if (!fit && (exit !== 0 || report.nodes?.[node]?.status !== "done")) continue;
      if (!examples.has(type)) examples.set(type, new Set());
      examples.get(type).add(id);
    }
  }
  assert(!examples.has("trainnet"), "Basic coverage cannot include completed training");
  for (const [type, step] of Object.entries(baseline.nodes)) {
    if (missing.includes(type)) assert(!examples.has(type), "Unexpected coverage of " + type + " in " + name);
    else if (["network", "endpoint"].includes(step.runs) && type !== "trainnet") {
      assert([...(examples.get(type) ?? [])].some(id => baseline.protocols[id].requests.length),
        "No reviewed request for " + name + "." + type);
    }
  }
  return examples;
}

function reviewedCoverage(baseline) {
  const { player, editor, fixtures, runControls } = baseline;
  const counts = { ...inspectionBatches(baseline), playerSettings: player.controls.defaults.length,
    editorControls: Object.values(editor).reduce((n, card) =>
      n + Object.values(card.controls).flat().length + Object.values(card.widgets || {}).flat().length, 0),
    runControls: Object.keys(runControls).length, kitCases: Object.keys(fixtures.cases).length,
    caseGroups: Object.keys(fixtures.groups).length, httpGroups: Object.keys(fixtures.http).length,
    apps: Object.keys(player.apps).length, localApps: Object.values(player.apps).filter(app => app.local).length };
  if (player.starter) counts.starterSteps = Object.keys(player.starter.steps).length;
  const mock = traceEvidence(baseline.protocols);
  const ids = group => baseline.basicCases[group].map(scenarioId);
  assert.deepEqual(ids("mock").sort(), Object.keys(mock).sort(), "Reviewed mock trace selection");
  assert.deepEqual(ids("replay").sort(), Object.keys(baseline.replayFields).sort(), "Reviewed replay fields");
  const fields = Object.values(baseline.replayFields);
  counts.replayInputs = fields.reduce((n, row) => n + row.inputs.length, 0);
  counts.replaySettings = fields.reduce((n, row) => n + row.settings.length, 0);
  const replay = Object.fromEntries(ids("replay").map(id => {
    assert(Object.hasOwn(mock, id), "Missing reviewed replay trace " + id);
    return [id, mock[id]];
  }));
  if (baseline.nodes.trainnet) {
    assert.equal(replay[trainRequest]?.requests, 1, "Missing Train Network request");
    assert.equal(baseline.protocols[trainRequest].report.runError?.code, "empty-result");
  }
  const examples = Object.fromEntries(Object.keys(registries).map(name => [name, mockExamples(baseline, name)]));
  return { counts, examples, mock, replay };
}

let reviewed;
function reviewedSnapshot() {
  const text = readFileSync(new URL("./executors/baseline.json", import.meta.url), "utf8");
  if (reviewed?.text !== text) {
    const baseline = JSON.parse(text);
    reviewed = { text, baseline, coverage: reviewedCoverage(baseline) };
  }
  return reviewed;
}

function checkCoverage(baseline, expected, report) {
  const verify = (field, before, after, description) => {
    const first = differences(field, before, after)[0];
    if (first) throw new Error("Missing or changed " + description + " at " + first.path);
  };
  verify("replayFields", baseline.replayFields, report.replayFields, "CLI replay fields");
  assert(Number.isSafeInteger(report.counts.sharedFiles) &&
    report.counts.sharedFiles >= Object.keys(baseline.sharedAssets).length, "Incomplete shared file checks");
  assert(Number.isSafeInteger(report.counts.overlayPlans) && report.counts.overlayPlans > 0, "Missing overlay plan checks");
  for (const [field, count] of Object.entries(expected.counts)) {
    assert.equal(report.counts[field], count, "Incomplete inspection or coverage of " + field);
  }
  for (const group of ["mock", "replay"]) {
    verify("protocolEvidence." + group, expected[group], report.protocolEvidence?.[group], group + " protocol evidence");
  }
  assert.deepEqual(Object.keys(report.mockCoverage ?? {}).sort(), Object.keys(expected.examples).sort(),
    "Missing mock coverage for an executor");
  for (const [name, examples] of Object.entries(expected.examples)) {
    const actual = report.mockCoverage?.[name];
    assert.deepEqual(Object.keys(actual ?? {}).sort(), [...examples.keys()].sort(), "Incomplete mock coverage for " + name);
    for (const [type, ids] of examples) {
      assert(ids.has(actual[type]), "Wrong mock coverage case for " + name + "." + type);
    }
  }
}

// Rebuild the reviewed inventories once from the local model index. Keep
// only the digests and totals, not the thousands of request bodies.
let reviewedAudio;
export function checkAudioCoverage({ fixtures, basicCases }, counts) {
  if (!reviewedAudio) {
    const { inventory, menus, requests, cases } = speechRequests();
    reviewedAudio = { audio: audioPrices().inventory, speech: inventory,
      counts: { speechModels: menus.length, speechRequests: requests, speechRequestCases: cases.length } };
  }
  assert.deepEqual(fixtures.audio, reviewedAudio.audio, "Missing or changed audio price inventory");
  assert.deepEqual(fixtures.speech, reviewedAudio.speech, "Missing or changed speech request inventory");
  const catalog = new Set(basicCases.catalog);
  assert(catalog.size === basicCases.catalog.length && Object.keys(reviewedAudio.speech).every(id => catalog.has(id)),
    "Missing or duplicate speech cases in the basic catalog");
  for (const [field, expected] of Object.entries(reviewedAudio.counts)) {
    assert.equal(counts?.[field], expected, "Incomplete " + field);
  }
}

// A dropped difference can leave every model count and test total intact.
// Rebuild the changes from the two public reads and the checked-in indexes.
// Missing values become absent keys when the command serializes the report.
export function checkCatalogEvidence(video, others) {
  const index = read(new URL("./executors/model-index.json", import.meta.url));
  const changes = [], during = [];
  const compare = (actual, expected, label) =>
    assert.deepEqual(actual, JSON.parse(JSON.stringify(expected)), "Incomplete " + label);
  assert(video.initialSnapshot && Object.keys(video.initialSnapshot).length, "Missing initial video catalog");
  const videoIndex = read(new URL("./executors/video-index.json", import.meta.url));
  compare(video.changes, catalogDifferences("videoCatalog", videoIndex, video.snapshot), "video catalog changes");
  compare(video.duringRun, catalogDifferences("videoCatalog", video.initialSnapshot, video.snapshot), "video catalog changes during verification");
  for (const kind of catalogKinds) {
    const first = others.initialSnapshot?.[kind], path = "modelCatalogs." + kind;
    assert(first && Object.keys(first).length === others.initial[kind], "Missing initial " + kind + " catalog");
    catalogDifferences(path, index[kind], others.snapshot[kind], changes);
    catalogDifferences(path, first, others.snapshot[kind], during);
  }
  compare(others.changes, changes, "model catalog changes");
  compare(others.duringRun, during, "model catalog changes during verification");
  const { initialChatObservedAt: start, chatObservedAt: end } = others;
  assert(Number.isSafeInteger(start) && Number.isSafeInteger(end) && start > 0 && start <= end, "Missing chat observation times");
  compare(others.scheduled, scheduledPaths(index.chat, others.snapshot.chat, end, changes), "scheduled price annotations");
  const stale = new Set();
  for (const [rows, at] of [[others.initialSnapshot.chat, start], [others.snapshot.chat, end]]) {
    for (const [id, row] of Object.entries(rows)) if (staleSchedule(row, at)) stale.add(id);
  }
  compare(others.staleSchedules, [...stale], "stale pricing window annotations");
}

export function checkSnapshot(setup, report) {
  assert(report.ok === true && !report.progress && !report.error && !report.refreshed, "Expected a complete compatibility report");
  assert.deepEqual(report.failures, [], "Unresolved compatibility failures");
  assert.deepEqual(report.changes, [], "Unreviewed compatibility changes");
  assert.deepEqual(report.media?.missing, [], "Missing required codecs");
  assert.deepEqual(report.knownGaps, Object.entries(gaps).map(([type, { missing, why }]) => ({ type, missing, why })),
    "Missing or changed executor gaps");
  assert.deepEqual(report.advertised, { player: setup.releases.js, directory: setup.releases.js }, "Wrong advertised JavaScript version");
  for (const repo of ["site", ...Object.keys(registries)]) {
    const revision = report.revisions[repo];
    assert(revision?.dirty === false && /^[a-f0-9]{40}$/.test(revision.commit), "Missing clean revision for " + repo);
  }
  assert.equal(report.deployment.build, setup.build, "The deployment changed during installation");
  assert(report.revisions.site.commit.startsWith(setup.expected), "The live commit differs from the requested deployment");
  assert.deepEqual(report.releases, setup.releases, "Registry versions changed during installation");
  assert.deepEqual(report.releaseFiles, setup.releaseFiles, "Published files changed during installation");
  // A green source-only run must never stand in for this job. Also verify
  // the evidence of the final live, upstream and registry checks.
  const end = report.checkedAtEnd;
  assert.equal(end.live, setup.build);
  assert.deepEqual(report.guide, setup.guide);
  assert.deepEqual(end.releases, setup.releases);
  assert.deepEqual(end.installed, setup.releases);
  assert.deepEqual(end.releaseFiles, setup.releaseFiles);
  const { baseline, coverage } = reviewedSnapshot();
  assert.deepEqual(report.basicCases, baseline.basicCases, "Missing or changed basic cases");
  checkAudioCoverage(baseline, report.counts);
  for (const field of ["makerModules", "makerExports", "browserModules", "browserExports"]) {
    const count = baseline.bundles?.[field];
    assert(Number.isSafeInteger(count) && count > 0, "Missing reviewed " + field);
    assert.equal(report.counts[field], count, "Incomplete check of " + field);
  }
  for (const name of Object.keys(registries)) {
    const { installed, commit, version } = report.revisions[name];
    assert.equal(version, setup.releases[name], "Source version differs for " + name);
    for (const [group, count] of Object.entries(basicGroups)) {
      // Without a known gap there is nothing to ask about. Then the group is absent in both.
      if (group === "gaps" && !gapRounds(Object.keys(registries).map(name => ({ name }))).length) continue;
      const result = report[group]?.[name], ids = baseline.basicCases[group], expected = ids?.filter(id => ranOn(id, name)).length;
      assert(ids?.length > 0 && report.counts?.[count] === ids.length && result?.pass === expected && result.fail === 0 && result.skip === 0,
        "Incomplete " + group + " checks for " + name);
      assert(expected > 0 || group === "gaps" && name === "js", "No " + group + " checks for " + name);
    }
    assert.equal(installed?.version, setup.releases[name], "Missing installed release for " + name);
    assert(commit && end[name] === commit, "Missing final upstream check for " + name);
  }
  checkCoverage(baseline, coverage, report);
  assert.deepEqual(report.workflowFile, baseline.workflowFile, "Missing or changed editor download");
  assert.deepEqual(report.provider, reviewedVideo(), "Missing or changed public terms");
  assert.deepEqual(end.provider, report.provider);
  const catalog = report.videoCatalog;
  assert(catalog?.models >= Object.keys(report.provider).length && catalog.models === Object.keys(catalog.snapshot).length &&
    Array.isArray(catalog.changes) && Array.isArray(catalog.duringRun), "Incomplete video catalog comparison");
  const others = report.modelCatalogs;
  assert(Array.isArray(others?.changes) && Array.isArray(others.duringRun), "Missing public model comparison");
  assert(Array.isArray(others.scheduled) && Array.isArray(others.staleSchedules),
    "Missing chat pricing window checks");
  const paths = Map.groupBy(others.changes, row => row.path);
  assert(new Set(others.scheduled).size === others.scheduled.length &&
    others.scheduled.every(path => path.startsWith("modelCatalogs.chat.") && paths.get(path)?.length === 1),
    "Invalid scheduled price annotations");
  for (const kind of catalogKinds) {
    const count = others.models?.[kind], initial = others.initial?.[kind];
    assert(Number.isSafeInteger(initial) && initial > 0 && count > 0 && count === end.modelCatalogs?.[kind] &&
      count === Object.keys(others.snapshot?.[kind] ?? {}).length, "Incomplete public " + kind + " model comparison");
  }
  // A provider response proves what the catalog said. Require evidence
  // that both installed libraries and both pages actually quoted the jobs.
  const { sourceVideo, chat, decision, audio, shared, surfaces } = report.estimates;
  assert.equal(sourceVideo, Object.values(baseline.provider).reduce((n, row) => n + row.cases, 0));
  for (const [kind, count] of Object.entries({ chat, decision, audio })) {
    const fixture = baseline.fixtures[kind];
    const expected = kind === "audio" ? Object.keys(fixture.probes).length : fixture.cases;
    const models = kind === "audio" ? fixture.models.length : fixture.models;
    assert.equal(count, expected, "Incomplete " + kind + " price checks");
    assert(Number.isSafeInteger(count) && count >= models);
  }
  assert.equal(shared, baseline.fixtures.estimateCases, "Incomplete shared price checks");
  assert(Number.isSafeInteger(shared) && shared >= Object.keys(baseline.fixtures.estimates).length);
  for (const name of ["js", "py", "editor", "player"]) {
    const pass = sourceVideo + chat + decision + audio + (name === "js" || name === "py" ? shared : 0);
    assert.deepEqual(surfaces[name], { pass, fail: 0 }, "Incomplete price checks for " + name);
  }
  const changes = differences("package", report.sourceFiles, setup.installedFiles);
  if (!report.sourceFiles || !setup.installedFiles || changes.length) {
    const sample = changes.slice(0, 10).map(d => d.change + " " + d.path);
    throw new Error("Release files differ from source. " + sample.join(", "));
  }
  checkCatalogEvidence(catalog, others);
}

async function verify(output) {
  mkdirSync(output);
  const report = join(output, "executors.json");
  const setup = {};
  const checkpoint = phase => writeFileSync(join(output, "installation.json"), JSON.stringify({ ...setup, phase }, null, 2) + "\n");
  checkpoint("deployment");
  setup.build = (await deployment()).build;
  setup.expected = expectedCommit(process.env.NANOODLE_EXPECT_SHA, setup.build);
  const response = await fetch("https://nanoodle.com/guide/run-headless", {
    redirect: "error", cache: "no-cache", signal: AbortSignal.timeout(30_000),
  });
  if (response.status !== 200) throw new Error("Production install guide returned HTTP " + response.status);
  setup.guide = installPins(await response.text());
  checkpoint("registries");
  Object.assign(setup, await publicationFor(setup.guide));
  const root = mkdtempSync(join(tmpdir(), "nanoodle-packages-"));
  try {
    runInstalled(root, setup, checkpoint, report);
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

function runInstalled(root, setup, checkpoint, report) {
  // Do not forward account credentials, GitHub command files, repository
  // configuration, PYTHONPATH or any source-tree overrides to package code.
  const env = {
    HOME: root, TMPDIR: root, LANG: "C.UTF-8", PATH: process.env.PATH,
    RUSTUP_HOME: process.env.RUSTUP_HOME || join(homedir(), ".rustup"),
    NANOODLE_CHROME: process.env.NANOODLE_CHROME, GIT_TERMINAL_PROMPT: "0",
  };
  for (const [command, ...args] of installCommands(setup)) {
    checkpoint("install " + command);
    console.log(command, ...args);
    execFileSync(command, args, { cwd: root, env, stdio: "inherit" });
  }
  checkpoint("installed files");
  env.PATH = installedPath(root, setup) + delimiter + env.PATH;
  setup.installedFiles = installedFiles(root, setup.releases.rs);
  checkpoint("contracts");
  execFileSync(process.execPath, ["scripts/executor-contracts.mjs", "--basic", "--live", "--latest",
    "--installed", "--check-releases", "--check-provider", "--report", report], { env, stdio: "inherit" });
  checkpoint("snapshot");
  checkSnapshot(setup, read(report));
  for (const [name, entries] of Object.entries(setup.installedFiles)) {
    console.log(registries[name], Object.keys(entries).length, "runtime files matched upstream");
  }
  checkpoint("verified");
}

if (import.meta.main) {
  try {
    await verify(resolve(process.argv[2]));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

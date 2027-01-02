// Exercise release selection, provenance and launch paths entirely offline.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { packageFiles } from "./executors/package-files.mjs";
import { reviewedVideo } from "./executors/provider.mjs";
import { catalogKinds } from "./executors/model-inventory.mjs";
import { catalogDifferences } from "./executors/contract.mjs";
import { staleSchedule } from "./executors/scheduled-prices.mjs";
import { gaps, lacks, ranOn, scenarioId } from "./executors/gaps.mjs";
import { traceEvidence } from "./executors/protocols.mjs";
import { faceRequest, trainRequest } from "./executors/surveys.mjs";
import { basicGroups } from "./executors/report.mjs";
import { audioPrices } from "./executors/audio-prices.mjs";
import { speechRequests } from "./executors/speech-requests.mjs";
import { checkAudioCoverage, checkCatalogEvidence, checkSnapshot, expectedCommit, inspectionBatches, installCommands, installedFiles, installedPath,
  publicationFor } from "./ci-published-executors.mjs";

const build = "0123456", commit = build + "7".repeat(33);
assert.equal(expectedCommit("", build), build);
assert.equal(expectedCommit(commit, build), commit);
for (const wrong of ["abcdef0", "main", build + "/elsewhere", build + "-invalid"]) {
  assert.throws(() => expectedCommit(wrong, build), /requested deployment/);
}

const releases = { js: "0.10.0", py: "0.2.0", rs: "1.0.3" };
const crate = Buffer.from("sample crate");
const releaseFiles = {
  npm: { url: "https://registry.npmjs.org/nanoodle/-/nanoodle-0.10.0.tgz", sha512: "npm-hash" },
  wheel: { url: "https://files.pythonhosted.org/packages/example/nanoodle-0.2.0-py3-none-any.whl", sha256: "wheel-hash" },
  sdist: { url: "https://files.pythonhosted.org/packages/example/nanoodle-0.2.0.tar.gz", sha256: "sdist-hash" },
  crate: { url: "https://static.crates.io/crates/nanoodle/nanoodle-1.0.3.crate",
    sha256: createHash("sha256").update(crate).digest("hex"), size: crate.length },
};
const current = { releases, releaseFiles };
const behind = { releases: { ...releases, js: "0.9.9" } };
const urls = Object.values(releaseFiles).map(file => file.url);
const probes = [];
let calls = 0, waits = 0;
const pause = ms => { assert.equal(ms, 30_000); waits++; };
const selected = await publicationFor(releases, () => calls++ ? current : behind, pause, (url, options) => {
  assert.equal(options.method ?? "GET", "GET");
  assert.equal(options.redirect, "error");
  assert.equal(options.cache, "no-cache");
  assert(options.signal instanceof AbortSignal);
  const status = url === releaseFiles.npm.url && calls === 2 ? 404 : 200;
  return { status, body: { cancel: () => probes.push(url) } };
});
assert.deepEqual(selected, { ...current, attempts: 3 });
assert.deepEqual(probes, [...urls, ...urls]);
assert.equal(waits, 2);
await assert.rejects(publicationFor(releases, () => ({ releases: { ...behind.releases, rs: "1.0.4" } }), pause), /Stale/);
const stale = { ...releases, js: "0.9.9", py: "0.1.9" };
await assert.rejects(publicationFor(stale, () => current, pause, () => assert.fail("Unexpected download")), {
  message: "Stale install guide. npm lists 0.10.0, production specifies 0.9.9. PyPI lists 0.2.0, production specifies 0.1.9",
});
await assert.rejects(publicationFor(releases, () => { throw new Error("Metadata HTTP 404"); }, pause), /Metadata HTTP 404/);
await assert.rejects(publicationFor({ ...releases, py: null }, () => current, pause), /Missing or ambiguous/);
// A missing npm tarball must not hide another archive's hard failure.
for (const status of [302, 403, 503]) {
  await assert.rejects(publicationFor(releases, () => current, pause, url =>
    new Response(null, { status: url === releaseFiles.npm.url ? 404 : status })), new RegExp("HTTP " + status));
}
await assert.rejects(publicationFor(releases, () => current, pause, () => { throw new Error("Network error"); }), /Network error/);
assert.equal(waits, 2);

// npm can still list the previous version after twelve minutes. Let it
// catch up at minute 30, then release the tarball on the last check.
const lateListing = () => ++calls <= 60 ? behind : current;
calls = waits = 0;
let tarballChecks = 0;
const delayed = await publicationFor(releases, lateListing, pause, url => {
  assert.ok(waits >= 60, "Only probe archives once all versions match");
  const missing = url === releaseFiles.npm.url && ++tarballChecks <= 4;
  return new Response(null, { status: missing ? 404 : 200 });
});
assert.deepEqual(delayed, { ...current, attempts: 65 });
assert.equal(waits, 64);
assert.equal(tarballChecks, 5);

calls = waits = 0;
await assert.rejects(publicationFor(releases, () => behind, pause), /did not catch up/);
assert.equal(waits, 64);
// A persistent archive 404 gets only the remaining two minutes. The
// listing and the download must not each get a fresh wait budget.
calls = waits = 0;
const missing = url => new Response(null, { status: url === releaseFiles.crate.url ? 404 : 200 });
await assert.rejects(publicationFor(releases, lateListing, pause, missing),
  /did not catch up.*nanoodle-1\.0\.3\.crate returned HTTP 404/);
assert.equal(calls, 65);
assert.equal(waits, 64);
const changed = structuredClone(current);
changed.releaseFiles.crate.sha256 = "1".repeat(64);
calls = waits = 0;
await assert.rejects(publicationFor(releases, () => calls++ ? changed : current, pause, missing), /Published files changed/);
assert.equal(waits, 1);

const [npm, venv, pip, cargo] = installCommands(current);
assert(npm.includes("--ignore-scripts") && npm.includes("nanoodle@" + releases.js));
assert.deepEqual(venv, ["python3", "-m", "venv", "py"]);
assert(pip.includes("--only-binary=:all:") && pip.includes("nanoodle[render3d] @ " + releaseFiles.wheel.url + "#sha256=wheel-hash"));
assert(cargo.includes("--locked") && cargo[cargo.indexOf("--version") + 1] === "=" + releases.rs);

const root = mkdtempSync(join(tmpdir(), "test-published-executors-"));
try {
  function fixture(name, data = "") {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, data, { mode: 0o700 });
  }
  const dep = { version: releases.js, resolved: releaseFiles.npm.url, integrity: "sha512-npm-hash" };
  fixture("js/package-lock.json", JSON.stringify({ packages: { "node_modules/nanoodle": dep } }));
  fixture("js/node_modules/nanoodle/bin/nanoodle.mjs");
  mkdirSync(join(root, "js/node_modules/.bin"));
  symlinkSync("../nanoodle/bin/nanoodle.mjs", join(root, "js/node_modules/.bin/nanoodle"));
  fixture("py/bin/python3");
  fixture("py/bin/nanoodle-py");
  fixture(".cargo/registry/cache/index/nanoodle-1.0.3.crate", crate);
  assert.throws(() => installedPath(root, current), /Missing Cargo.lock/);
  fixture(".cargo/registry/src/index/nanoodle-1.0.3/Cargo.lock");
  assert.throws(() => installedPath(root, current), /Missing or shadowed/);
  fixture("rs/bin/nanoodle-rs");
  const bins = installedPath(root, current).split(delimiter);
  assert.deepEqual(bins, ["py/bin", "rs/bin", "js/node_modules/.bin"].map(p => join(root, p)));
  fixture("py/bin/nanoodle");
  assert.throws(() => installedPath(root, current), /shadowed/);
  for (const [key, digest] of [["npm", "sha512"], ["crate", "sha256"]]) {
    const altered = structuredClone(current);
    altered.releaseFiles[key][digest] = "different";
    assert.throws(() => installedPath(root, altered), /different/);
  }
  // A correct version and launcher do not prove that the shipped library
  // has the same code and assets as the current sources.
  const source = { js: "upstream/js", py: "upstream/py", rs: "upstream/rs" };
  const dest = { js: "js/node_modules/nanoodle", py: "py/lib/python3.13/site-packages/nanoodle",
    rs: ".cargo/registry/src/index/nanoodle-1.0.3" };
  for (const name of Object.keys(source)) {
    for (const path of ["conformance/nodes.json", "docs/report.schema.json"]) {
      fixture(source[name] + "/" + path);
      fixture(dest[name] + "/" + path);
    }
  }
  for (const path of ["src/runtime.mjs", "bin/nanoodle.mjs", "templates/example.json", "package.json"]) {
    fixture(source.js + "/" + path);
    fixture(dest.js + "/" + path);
  }
  fixture(source.js + "/src/page-assets/makers/page.html");
  fixture(source.py + "/src/nanoodle/estimate.py");
  fixture(dest.py + "/estimate.py");
  fixture(dest.py + "/__pycache__/estimate.cpython-313.pyc");
  for (const path of ["src/main.rs", "vendor/decoder.c", "build.rs", "Cargo.lock", "Cargo.toml"]) {
    fixture(source.rs + "/" + path);
    fixture(dest.rs + "/" + (path === "Cargo.toml" ? "Cargo.toml.orig" : path));
  }
  fixture(dest.rs + "/docs/SPEC-engine.md", "Older prose");
  const expected = packageFiles(Object.fromEntries(Object.entries(source).map(([name, path]) => [name, join(root, path)])));
  assert.deepEqual(installedFiles(root, releases.rs), expected);
  fixture(dest.js + "/src/runtime.mjs", "different");
  fixture(dest.py + "/estimate.py", "different");
  fixture(dest.rs + "/vendor/decoder.c", "different");
  const modified = installedFiles(root, releases.rs);
  for (const name of Object.keys(expected)) assert.notDeepEqual(modified[name], expected[name]);
} finally {
  rmSync(root, { recursive: true, force: true });
}

const sourceFiles = { js: { "src/runtime.mjs": "digest" }, py: { "estimate.py": "digest" }, rs: { "src/main.rs": "digest" } };
const setup = { ...selected, expected: commit, build, guide: releases, installedFiles: sourceFiles };
const revisions = { site: { commit, dirty: false } }, provider = reviewedVideo();
const checkedAtEnd = { live: build, installed: releases, releases, releaseFiles, provider };
for (const [name, version] of Object.entries(releases)) {
  revisions[name] = { version, installed: { version }, commit, dirty: false };
  checkedAtEnd[name] = commit;
}
const report = { ok: true, ...current, revisions, checkedAtEnd, provider, sourceFiles, guide: releases, deployment: { build },
  failures: [], changes: [], media: { missing: [] }, advertised: { player: releases.js, directory: releases.js },
  knownGaps: Object.entries(gaps).map(([type, { missing, why }]) => ({ type, missing, why })) };
const baseline = JSON.parse(readFileSync(new URL("./executors/baseline.json", import.meta.url)));
const sourceVideo = Object.values(baseline.provider).reduce((n, row) => n + row.cases, 0);
const chat = baseline.fixtures.chat.cases, decision = baseline.fixtures.decision.cases;
const audio = audioPrices().cases.length;
const common = sourceVideo + chat + decision + audio;
const shared = baseline.fixtures.estimateCases;
const groups = Object.keys(baseline.fixtures.estimates).length;
assert(Number.isSafeInteger(shared) && shared >= groups && groups > 0);
const page = { pass: common, fail: 0 }, sdk = { pass: common + shared, fail: 0 };
const surfaces = { editor: page, player: page, js: sdk, py: sdk };
report.estimates = { shared, sourceVideo, chat, decision, audio, surfaces };
const video = JSON.parse(readFileSync(new URL("./executors/video-index.json", import.meta.url)));
report.videoCatalog = { models: Object.keys(video).length, initialSnapshot: video, snapshot: video, changes: [], duringRun: [] };
const snapshot = JSON.parse(readFileSync(new URL("./executors/model-index.json", import.meta.url)));
const models = Object.fromEntries(catalogKinds.map(kind => [kind, Object.keys(snapshot[kind]).length]));
const at = Date.UTC(2027, 0, 1, 2);
const staleSchedules = Object.keys(snapshot.chat).filter(id => staleSchedule(snapshot.chat[id], at));
report.modelCatalogs = { initial: models, models, initialSnapshot: snapshot, snapshot, changes: [], duringRun: [],
  initialChatObservedAt: at, chatObservedAt: at, scheduled: [], staleSchedules };
checkedAtEnd.modelCatalogs = models;
report.workflowFile = baseline.workflowFile;
const declarations = inspectionBatches(baseline);
const { batches, inspections } = declarations;
const onlyNodes = inspectionBatches({ ...baseline, player: { apps: {} } });
assert(onlyNodes.batches > 0);
const saved = [...Object.values(baseline.player.apps), ...(baseline.player.starter ? [baseline.player.starter] : [])];
assert.equal(batches - onlyNodes.batches, saved.length);
// Every CLI inspects everything, except that one without a step skips the graphs made for it.
const skipped = name => saved.filter(({ steps }) => Object.values(steps).some(type => lacks(name).includes(type))).length;
assert.equal(inspections - onlyNodes.inspections, 3 * saved.length - skipped("py") - skipped("rs"));
assert.equal(skipped("js"), 0);
if (!Object.keys(baseline.nodes).some(type => Object.hasOwn(gaps, type))) assert.equal(inspections, 3 * batches);
// Count actual Speech nodes independently of the generator's request total.
const speech = speechRequests().cases;
const speechCounts = {
  speechModels: new Set(speech.map(c => c.catalog.audio[0].id)).size,
  speechRequests: speech.reduce((n, c) => n + c.graph.nodes.filter(node => node.type === "tts").length, 0),
  speechRequestCases: speech.length,
};
const totals = {
  ...declarations, playerSettings: baseline.player.controls.defaults.length,
  editorControls: Object.values(baseline.editor).flatMap(c => [
    ...Object.values(c.controls), ...Object.values(c.widgets ?? {})]).flat().length,
  runControls: Object.keys(baseline.runControls).length,
  apps: saved.length - Number(!!baseline.player.starter),
  localApps: Object.values(baseline.player.apps).filter(app => app.local).length,
  starterSteps: Object.keys(baseline.player.starter.steps).length,
  replayInputs: Object.values(baseline.replayFields).flatMap(row => row.inputs).length,
  replaySettings: Object.values(baseline.replayFields).flatMap(row => row.settings).length,
  kitCases: Object.values(baseline.fixtures.groups).reduce((n, count) => n + count, 0),
  caseGroups: Object.keys(baseline.fixtures.groups).length, httpGroups: Object.keys(baseline.fixtures.http).length,
};
assert.equal(totals.types, Object.keys(baseline.nodes).length);
assert.equal(totals.settings, Object.values(baseline.nodes).flatMap(n => n.settings).length);
assert.equal(totals.inputFields, Object.values(baseline.nodes).flatMap(n => n.inputs).length);
report.counts = { ...totals, ...speechCounts, ...baseline.bundles,
  sharedFiles: Object.keys(baseline.sharedAssets).length, overlayPlans: 1 };
report.basicCases = structuredClone(baseline.basicCases);
assert.deepEqual(Object.keys(report.basicCases).sort(), ["catalog", ...(Object.keys(gaps).length ? ["gaps"] : []), "inputs", "mock", "overrides", "replay", "workflow"]);
for (const [group, field] of Object.entries(basicGroups)) {
  const ids = report.basicCases[group];
  if (!ids) continue;
  assert(ids.length && ids.every(id => typeof id === "string" && id.length));
  assert.equal(ids.length, new Set(ids).size);
  report.counts[field] = ids.length;
  report[group] = Object.fromEntries(["js", "py", "rs"].map(name => [name, { pass: ids.filter(id => ranOn(id, name)).length, fail: 0, skip: 0 }]));
  // Only the steps on the list may run in fewer than three CLIs, and JavaScript runs all there is.
  if (group === "gaps") assert.equal(report.gaps.js.pass, 0);
  else assert.equal(report[group].js.pass, ids.length);
}
// Use the last eligible case per type. CI must allow different choices
// while requiring an actual completed step in the named case.
report.mockCoverage = {};
for (const name of Object.keys(releases)) {
  const covered = report.mockCoverage[name] = { facerig: faceRequest };
  for (const [id, trace] of Object.entries(baseline.protocols)) {
    const label = report.basicCases.mock.find(label => scenarioId(label) === id);
    if (trace.exit || !ranOn(label, name)) continue;
    for (const [node, step] of Object.entries(trace.report.nodes)) {
      const type = baseline.fixtures.mockNodes[id][node];
      if (type && step.status === "done") covered[type] = id;
    }
  }
}
const traces = group => Object.fromEntries(baseline.basicCases[group].map(scenarioId).map(id => [id, baseline.protocols[id]]));
report.protocolEvidence = { mock: traceEvidence(traces("mock")), replay: traceEvidence(traces("replay")) };
report.replayFields = baseline.replayFields;
checkSnapshot(setup, report);

// The CLI verdict and passing totals alone cannot establish coverage.
for (const [field, count] of Object.entries(totals)) {
  for (const changed of [undefined, count + 1]) {
    const counts = { ...report.counts, [field]: changed };
    if (changed === undefined) delete counts[field];
    assert.throws(() => checkSnapshot(setup, { ...report, counts }), new RegExp(field));
  }
}
for (const changed of [{ failures: [{}] }, { changes: [{}] }, { failures: undefined }, { changes: undefined },
  { refreshed: true }, { media: { missing: ["libx264"] } }, { knownGaps: undefined }, { knownGaps: [{}] },
  { revisions: { ...revisions, py: { ...revisions.py, dirty: true } } },
  { counts: { ...report.counts, sharedFiles: 0 } }, { counts: { ...report.counts, overlayPlans: 0 } },
  { advertised: { player: releases.js } }, { advertised: { player: "0.0.1", directory: releases.js } }]) {
  assert.throws(() => checkSnapshot(setup, { ...report, ...changed }));
}
for (const field of ["inputs", "settings"]) {
  const replayFields = structuredClone(report.replayFields);
  Object.values(replayFields).find(row => row[field].length)[field][0] = "other.value";
  assert.throws(() => checkSnapshot(setup, { ...report, replayFields }), /replay fields/);
}
for (const group of ["mock", "replay"]) {
  const original = report.protocolEvidence[group];
  const empty = Object.keys(original).find(id => original[id].requests === 0);
  assert(empty);
  for (const edit of [data => delete data[empty], data => delete data[trainRequest],
    data => data[trainRequest].requests++, data => data[trainRequest].sha256 = data[empty].sha256]) {
    const changed = structuredClone(original);
    edit(changed);
    const protocolEvidence = { ...report.protocolEvidence, [group]: changed };
    assert.throws(() => checkSnapshot(setup, { ...report, protocolEvidence }), /protocol evidence/);
  }
}
for (const edit of [c => delete c.js.game, c => delete c.py, c => c.rs.trainnet = trainRequest,
  c => c.js.facerig = trainRequest, c => c.py.image = "missing", c => c.rs.llm = c.rs.music]) {
  const mockCoverage = structuredClone(report.mockCoverage);
  edit(mockCoverage);
  assert.throws(() => checkSnapshot(setup, { ...report, mockCoverage }), /mock coverage/);
}

// Numbers alone do not show a dropped field, a mid-run change or a wrong
// discount annotation. Simulate these without accessing a live catalog.
{
  const changed = structuredClone(snapshot);
  const id = "TEE/hy4.1-flash";
  changed.chat[id].pricing.prompt *= 2;
  const changes = catalogDifferences("modelCatalogs.chat", snapshot.chat, changed.chat);
  const updated = { ...report.modelCatalogs, snapshot: changed, changes, duringRun: changes };
  checkCatalogEvidence(report.videoCatalog, updated);
  for (const patch of [{ changes: [] }, { duringRun: [] }, { initialSnapshot: undefined },
    { changes: [{ ...changes[0], model: id + ".pricing" }] }, { chatObservedAt: at - 1 },
    { scheduled: [changes[0].path] }, { staleSchedules: [...staleSchedules, id] }]) {
    assert.throws(() => checkCatalogEvidence(report.videoCatalog, { ...updated, ...patch }),
      /catalog|chat observation|scheduled price|stale pricing window/);
  }
  const first = { ...video, "returning.model": { defaults: { height: 768 } } };
  const removed = JSON.parse(JSON.stringify(catalogDifferences("videoCatalog", first, video)));
  const earlier = { ...report.videoCatalog, initialSnapshot: first, duringRun: removed };
  checkCatalogEvidence(earlier, report.modelCatalogs);
  for (const patch of [{ changes: removed }, { duringRun: [] }, { initialSnapshot: undefined }]) {
    assert.throws(() => checkCatalogEvidence({ ...earlier, ...patch }, report.modelCatalogs), /video catalog/);
  }
}
// The report and baseline could agree even if a speech batch was dropped
// from both. Check the reviewed digests and catalog membership separately.
const [batch] = speech;
const { fixtures, basicCases } = baseline;
const without = { ...fixtures.speech };
delete without[batch.name];
for (const inventory of [undefined, without, { ...fixtures.speech, [batch.name]: "changed" }]) {
  assert.throws(() => checkAudioCoverage({ fixtures: { ...fixtures, speech: inventory }, basicCases }, report.counts),
    /speech request inventory/);
}
for (const inventory of [undefined, { ...fixtures.audio, probes: {} }, { ...fixtures.audio, models: fixtures.audio.models.length }]) {
  assert.throws(() => checkAudioCoverage({ fixtures: { ...fixtures, audio: inventory }, basicCases }, report.counts),
    /audio price inventory/);
}
const remaining = basicCases.catalog.filter(id => id !== batch.name);
for (const catalog of [remaining, [...basicCases.catalog, batch.name]]) {
  assert.throws(() => checkAudioCoverage({ fixtures, basicCases: { ...basicCases, catalog } }, report.counts), /basic catalog/);
}
const partialCatalog = { pass: remaining.length, fail: 0, skip: 0 };
const reduced = { ...report.counts, catalogCases: remaining.length,
  speechRequestCases: speechCounts.speechRequestCases - 1, speechRequests: speechCounts.speechRequests - batch.expect.requests.length };
assert.throws(() => checkSnapshot(setup, { ...report, counts: reduced, basicCases: { ...basicCases, catalog: remaining },
  catalog: { js: partialCatalog, py: partialCatalog, rs: partialCatalog } }), /basic cases/);
for (const patch of [{ scheduled: undefined }, { staleSchedules: undefined }, { scheduled: ["modelCatalogs.chat.unknown"] }]) {
  const modelCatalogs = { ...report.modelCatalogs, ...patch };
  assert.throws(() => checkSnapshot(setup, { ...report, modelCatalogs }), /pricing window|scheduled price/);
}
// A truncated run can have self-consistent pass totals. Require the whole
// reviewed set, including every step of multi-step price fixtures.
for (const count of [groups, shared - 1, shared + 1]) {
  if (count === shared) continue;
  const partial = { pass: common + count, fail: 0 };
  const estimates = { ...report.estimates, shared: count, surfaces: { ...surfaces, js: partial, py: partial } };
  assert.throws(() => checkSnapshot(setup, { ...report, estimates }), /shared price/);
}
for (const [kind, total] of Object.entries({ chat, decision, audio })) {
  for (const count of [undefined, null, 0, total - 1, total + 1, total - 0.5, String(total)]) {
    const page = { pass: common - total + Number(count ?? 0), fail: 0 }, sdk = { pass: page.pass + shared, fail: 0 };
    const estimates = { ...report.estimates, [kind]: count, surfaces: { editor: page, player: page, js: sdk, py: sdk } };
    if (count === undefined) delete estimates[kind];
    assert.throws(() => checkSnapshot(setup, { ...report, estimates }), new RegExp(kind + " price"));
  }
}
for (const [name, surface] of Object.entries(surfaces)) {
  for (const omitted of [1, audio]) {
    const partial = { pass: surface.pass - omitted, fail: 0 };
    const estimates = { ...report.estimates, surfaces: { ...surfaces, [name]: partial } };
    assert.throws(() => checkSnapshot(setup, { ...report, estimates }), new RegExp("price checks for " + name));
  }
}
for (const [field, total] of Object.entries({ ...speechCounts, ...baseline.bundles })) {
  for (const count of [undefined, null, 0, total - 1, total + 1, total - 0.5, String(total)]) {
    const counts = { ...report.counts, [field]: count };
    if (count === undefined) delete counts[field];
    assert.throws(() => checkSnapshot(setup, { ...report, counts }), new RegExp(field));
  }
}
for (const counts of [{ batches: undefined }, { inspections: undefined }, { inspections: 0 },
  { inspections: inspections - 1 }, { inspections: inspections + 1 },
  { batches: 0, inspections: 0 }, { batches: batches - 1, inspections: inspections - 3 }]) {
  assert.throws(() => checkSnapshot(setup, { ...report, counts: { ...report.counts, ...counts } }), /inspect/i);
}
for (const kind of catalogKinds) {
  const incomplete = { ...report.modelCatalogs, snapshot: { ...snapshot, [kind]: {} } };
  assert.throws(() => checkSnapshot(setup, { ...report, modelCatalogs: incomplete }), /model comparison/);
}
for (const [group, field] of Object.entries(basicGroups)) {
  if (!report[group]) continue;
  const partial = { pass: report.counts[field] - 1, fail: 0, skip: 0 };
  for (const name of ["js", "py", "rs"]) {
    const truncated = { ...report[group], [name]: { ...report[group][name], pass: report[group][name].pass - 1 } };
    assert.throws(() => checkSnapshot(setup, { ...report, [group]: truncated }), /Incomplete/);
  }
  // A shorter selection shared by all three executors can agree internally.
  const counts = { ...report.counts, [field]: partial.pass };
  const each = { js: partial, py: partial, rs: partial };
  assert.throws(() => checkSnapshot(setup, { ...report, counts, [group]: each }), /Incomplete/);
  const basicCases = structuredClone(report.basicCases);
  basicCases[group][0] = basicCases[group].at(-1);
  assert.throws(() => checkSnapshot(setup, { ...report, basicCases }), /basic cases/);
}
assert.throws(() => checkSnapshot(setup, { ...report, replay: { ...report.replay, rs: undefined } }), /replay checks for rs/);
assert.throws(() => checkSnapshot(setup, { ...report, estimates: { ...report.estimates, surfaces: { ...surfaces, py: page } } }),
  /price checks for py/);
assert.throws(() => checkSnapshot(setup, { ...report, sourceFiles: { ...sourceFiles, py: {} } }), /package.py.estimate.py/);
for (const changed of [{ ok: false }, { progress: {} }, { revisions: { site: { commit: build + "8".repeat(33) } } },
  { modelCatalogs: null }, { modelCatalogs: { ...report.modelCatalogs, initial: {} } },
  { checkedAtEnd: { ...checkedAtEnd, modelCatalogs: {} } }, { workflowFile: null }, { counts: {} },
  { deployment: { build: "abcdef0" } }, { videoCatalog: null }, { estimates: { ...report.estimates, sourceVideo: 0 } }, behind, { releaseFiles: {} }, { provider: null },
  { guide: behind.releases }, { sourceFiles: undefined }, { revisions: { ...revisions, py: { commit } } },
  ...[{ live: "abcdef0" }, { js: null }, { rs: "abcdef0" }, { installed: {} }, { releases: {} }, { releaseFiles: {} }, { provider: {} }]
    .map(change => ({ checkedAtEnd: { ...checkedAtEnd, ...change } }))]) {
  assert.throws(() => checkSnapshot(setup, { ...report, ...changed }));
}
console.log("Verified published executor installation, rollout waits, deployment, price checks and speech coverage.");

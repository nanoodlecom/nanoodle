#!/usr/bin/env node
// Exercise the guard itself without a browser, SDK checkout or provider.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, mkdtempSync, openSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { gzipSync } from "node:zlib";
import { graphSurface, inspectApp } from "./executors/apps.mjs";
import { differences, format, preview, verifySite } from "./executors/contract.mjs";
import { checkBundleExports, checkHeads, checkLocal, commands, fixtureMedia, manifestIndex, parseHelp, runtimeAssets } from "./executors/commands.mjs";
import { deployment, readDirectory, verifyDeployment } from "./executors/deployment.mjs";
import { checkGapAnswers, checkGapFixtures, checkGaps, deal, fullKit, gapRounds, gaps as knownGaps, inspectedWithout, lacks, merge, plain, ranOn, tables, uses } from "./executors/gaps.mjs";
import { editableControls, inspectContract, wireEffects } from "./executors/inspect.mjs";
import { inventory } from "./executors/inventory.mjs";
import { beforePreview, checkObserved, observed, pictureProbe } from "./executors/observed.mjs";
import { badNetwork, candidates, guardProbes, inputCases, noExamples, overrideCoverage, overrides, probes, replayCases, replayFields, settingRefusals, trainedGame } from "./executors/probes.mjs";
import { catalogCases, video } from "./executors/catalog.mjs";
import { chatRequests, labelChatFailures } from "./executors/chat-requests.mjs";
import { basicCases, caseId, checkBasicCoverage, checkRuns, checkTraceIds, comparableTraces, mockCoverage, networkMetadata, payload, protocols, restoreCaseIds, resultShape, stageCases, traceEvidence } from "./executors/protocols.mjs";
import { checkReleases, installPins, readPublication, readReleases } from "./executors/releases.mjs";
import { trackCases, writeReport } from "./executors/report.mjs";
import { checkEditorLinks, checkSharedApp, directoryLink, playerLink } from "./executors/shares.mjs";
import { browserContract, checkOverlayPlans, checkPlayerFields } from "./executors/site.mjs";
import { checkedJpegDecoder, faceRequest, surveys, surveySignature, verifyGameRepairs, verifySurveys } from "./executors/surveys.mjs";
import { markdown } from "./executors/summary.mjs";
import { checkLocalFiles, checkWorkflowDownload, localWorkflow, workflowCases } from "./executors/workflow.mjs";

const fromHere = file => fileURLToPath(new URL(file, import.meta.url));
const path = fromHere("./executors/baseline.json");
const bytes = readFileSync(path, "utf8");
const saved = JSON.parse(bytes);
assert.equal(format(saved) + "\n", bytes, "run the contract check to generate the baseline");
const { nodes, commonFields, maxFrames, editor, player, graphFormat } = saved;
const spec = { nodes, commonFields, maxFrames };
const checkouts = { js: "/example/js", py: "/example/py" };
const installed = commands(checkouts, "/example/rs", true);
assert.deepEqual(installed.map(c => c.argv), [["nanoodle"], ["nanoodle-py"], ["nanoodle-rs"]]);
assert.deepEqual(installed.map(c => c.env), [{}, {}, {}]);
const local = commands(checkouts, "/example/rs", false);
assert.deepEqual(installed.map(c => c.lacks), local.map(c => c.lacks));
assert.equal(local[1].env.PYTHONPATH, join(checkouts.py, "src"));
assert.deepEqual(local[2].argv, ["/example/rs"]);
const commits = { site: "a".repeat(40), js: "b".repeat(40), py: "c".repeat(40), rs: "d".repeat(40) };
const revisions = Object.fromEntries(Object.entries(commits).map(([name, commit]) => [name, { commit, dirty: false }]));
const remote = async (repository, ref) => {
  assert.equal(ref, repository === "nanoodle" ? "develop" : "HEAD");
  return commits[repository === "nanoodle" ? "site" : repository.slice(-2)];
};
const compareCommit = (key, before, after) => assert.deepEqual(after, before, key);
const moving = { latest: true, "site-ref": "develop" };
assert.deepEqual(await checkHeads(moving, revisions, compareCommit, remote), commits);
assert.deepEqual(await checkHeads({ "check-heads": true }, revisions, compareCommit, remote),
  { js: commits.js, py: commits.py, rs: commits.rs });
for (const fixed of [{}, { pinned: true }, { "site-ref": commits.site }]) {
  assert.deepEqual(await checkHeads(fixed, revisions, compareCommit, () => assert.fail("immutable selection")), {});
}
const stale = [];
await checkHeads(moving, { ...revisions, rs: { ...revisions.rs, dirty: true } },
  (k, a, b) => differences(k, a, b, stale), (repo, ref) =>
    repo === "nanoodle" ? null : repo === "nanoodle-py" ? "e".repeat(40) : remote(repo, ref));
assert.deepEqual(stale.map(d => d.path), ["site.commit", "py.commit", "rs.clean"]);
const graph = { v: graphFormat.v, links: graphFormat.links,
  nodes: Object.keys(editor).map(type => ({ id: type, type, fields: editor[type].saved })) };
const site = { editor: { registry: editor, graph, maxFrames, modelOutputs: saved.modelOutputs, engine: saved.engine,
  designControls: saved.designControls }, player, unavailable: [] };
const ports = candidates(spec);
const issues = run => {
  const found = [];
  run((path, before, after) => differences(path, before, after, found));
  return found;
};
const { overlayPlan } = await import("../vendor/media-tools/media-tools.mjs");
const badRounding = (below, top, fields) => {
  const plan = overlayPlan(below, top, fields);
  if (typeof fields.x === "number") plan.x = Math.round((below.width - plan.w) * (fields.x / 100));
  return plan;
};
const placement = issues(check => checkOverlayPlans(overlayPlan, badRounding, check));
assert.ok(placement.some(row => row.path.includes("64x64/64x64/30/fit/x70-y30.x") && row.before === 32 && row.after === 31));
assert.equal(placement.at(-1).path, "overlayvideo.mismatches");
assert.ok(placement.at(-1).after > 5 && placement.length === 6);
const published = { js: "1.2.3", py: "2.0.0", rs: "3.4.5" };
const advertised = { player: published.js, directory: published.js };
const registries = new Map([
  ["https://registry.npmjs.org/nanoodle/latest", { name: "nanoodle", version: published.js }],
  ["https://pypi.org/pypi/nanoodle/json", { info: { name: "nanoodle", version: published.py } }],
  ["https://crates.io/api/v1/crates/nanoodle", { crate: { name: "nanoodle", max_version: "4.0.0-beta", max_stable_version: published.rs } }],
]);
const registry = async (url, opts) => {
  assert.equal(opts.redirect, "error");
  assert.ok(opts.signal instanceof AbortSignal);
  return Response.json(registries.get(url));
};
assert.deepEqual(await readReleases(registry), published);
await assert.rejects(readReleases(async () => new Response(null, { status: 429 })), /HTTP 429/);
for (const bad of [{ name: "another", version: "1.2.3" }, { name: "nanoodle", version: "latest" }]) {
  await assert.rejects(readReleases(async () => Response.json(bad)), /stable nanoodle/);
}
// The latest tag can appear before the matching archive reaches the CDN.
const archiveBytes = "sample";
const archiveHash = createHash("sha256").update(archiveBytes).digest("hex");
function publication(edit, get = () => assert.fail("unexpected archive download")) {
  const data = structuredClone(registries);
  const [npm, py, rs] = data.values();
  npm.dist = { tarball: "https://registry.npmjs.org/nanoodle/-/nanoodle-1.2.3.tgz",
    integrity: "sha512-" + createHash("sha512").update(archiveBytes).digest("base64") };
  py.urls = ["nanoodle-2.0.0-py3-none-any.whl", "nanoodle-2.0.0.tar.gz"].map((filename, i) => ({
    filename, packagetype: i ? "sdist" : "bdist_wheel", yanked: false, size: archiveBytes.length,
    digests: { sha256: archiveHash, blake2b_256: "a".repeat(64) },
    url: "https://files.pythonhosted.org/packages/aa/aa/" + "a".repeat(60) + "/" + filename,
  }));
  rs.versions = [{ crate: "nanoodle", num: published.rs, dl_path: "/api/v1/crates/nanoodle/3.4.5/download",
    yanked: false, checksum: archiveHash, crate_size: archiveBytes.length }];
  edit?.(npm, py, rs);
  return async (url, opts) => {
    assert.equal(opts.redirect, "error");
    assert.equal(opts.cache, "no-cache");
    assert.ok(opts.signal instanceof AbortSignal);
    return data.has(url) ? Response.json(data.get(url)) : get(url);
  };
}
const downloads = [];
const start = await readPublication({ download: true }, publication(null, url => {
  downloads.push(url);
  return new Response(archiveBytes);
}));
assert.deepEqual(start.releases, published);
assert.deepEqual(downloads, Object.values(start.releaseFiles).map(file => file.url));
assert.equal(downloads.length, 4);
assert.equal(downloads[3], "https://static.crates.io/crates/nanoodle/nanoodle-3.4.5.crate");
assert.deepEqual(await readPublication({}, publication()), start);
const changedFiles = await readPublication({}, publication((_, py) => { py.urls[0].digests.sha256 = "0".repeat(64); }));
assert.deepEqual(differences("releaseFiles", start.releaseFiles, changedFiles.releaseFiles).map(d => d.path), ["releaseFiles.wheel.sha256"]);
const missingDownloads = [];
await assert.rejects(readPublication({ download: true }, publication(null, url => {
  missingDownloads.push(url);
  return new Response(null, { status: 404 });
})), /nanoodle-1\.2\.3\.tgz.*HTTP 404/);
assert.deepEqual(missingDownloads, [downloads[0]]);
await assert.rejects(readPublication({ download: true }, publication(null, () => {
  throw new TypeError("fetch failed", { cause: new Error("unexpected redirect") });
})), /nanoodle-1\.2\.3\.tgz.*unexpected redirect/);
// The report must name each broken archive and keep the published versions
// for the command and guide checks, even if npm has not served the file yet.
const archiveIssues = [], attempts = [];
const withErrors = await readPublication({
  download: true, check: (path, expected, actual) => differences(path, expected, actual, archiveIssues),
}, publication(null, url => {
  attempts.push(url);
  if (url === downloads[0]) return new Response(null, { status: 404 });
  if (url === downloads[1]) return new Response("short");
  if (url === downloads[2]) return new Response("broken");
  return new Response(archiveBytes);
}));
assert.deepEqual(attempts, downloads);
assert.deepEqual(withErrors, start);
assert.deepEqual(archiveIssues.map(i => i.path), ["archives.npm", "archives.wheel", "archives.sdist"]);
assert.match(archiveIssues[0].after, /HTTP 404/);
assert.match(archiveIssues[1].after, /received 5/);
assert.match(archiveIssues[2].after, /Digest mismatch/);
for (const [response, error] of [
  [new Response(null), /empty response/],
  [new Response(archiveBytes, { headers: { "Content-Length": 33 * 1024 * 1024 } }), /too large/],
  [new Response(null, { status: 302 }), /HTTP 302/],
]) await assert.rejects(readPublication({ download: true }, publication(null, () => response)), error);
for (const target of downloads) {
  const damaged = publication(null, url => new Response(url === target ? "broken" : archiveBytes));
  await assert.rejects(readPublication({ download: true }, damaged), /Digest mismatch/);
}
for (const [change, error] of [
  [npm => { npm.version = "1.2.4"; }, /nanoodle-1\.2\.4\.tgz/],
  [npm => { npm.dist.tarball = "https://example.invalid/nanoodle-1.2.3.tgz"; }, /registry.npmjs.org/],
  [npm => { delete npm.dist.integrity; }, /SHA-512/],
  [(_, py) => { py.urls[0].url += "?redirect"; }, /official URL/],
  [(_, py) => { py.urls[1].yanked = true; }, /PyPI/],
  [(_, py) => { py.urls[0].size = 33 * 1024 * 1024; }, /published size/],
  [(_, py, rs) => { rs.versions[0].num = "3.4.4"; }, /crate/],
  [(_, py, rs) => { delete rs.versions[0].checksum; }, /SHA-256/],
]) await assert.rejects(readPublication({}, publication(change)), error);
await assert.rejects(readReleases(async () => new Response(new Uint8Array(2 * 1024 * 1024 + 1))), /too large/);
const packages = Object.fromEntries(Object.entries(published).map(([key, version]) => [key, { version }]));
assert.deepEqual(issues(check => checkReleases(published, packages, advertised, check)), []);
const instructions = ['npm install --no-save nanoodle@1.2.3', 'python -m pip install "nanoodle[render3d]==2.0.0"',
  'cargo install nanoodle --locked --version 3.4.5'];
const setup = commands => '<h2 id="current-runner">Install</h2>' +
  commands.map(command => "<pre><code>" + command + "</code></pre>").join("") + "</section>";
const guide = setup(instructions) + '<pre><code>npm install --no-save nanoodle@0.0.1</code></pre>';
assert.deepEqual(installPins(guide), published);
assert.equal(installPins(setup([...instructions, instructions[0]])).js, null);
for (const [name, version] of Object.entries(published)) {
  for (const replacement of ["0.0.1", "latest"]) {
    const pins = installPins(guide.replace(version, replacement));
    const found = issues(check => checkReleases(published, packages, advertised, check, pins));
    assert.deepEqual(found.map(r => r.path), ["guide." + name]);
  }
}
for (const name of Object.keys(packages)) {
  for (const changed of [{ version: "0.0.1" }, { ...packages[name], installed: { version: "0.0.1" } }]) {
    const found = issues(check => checkReleases(published, { ...packages, [name]: changed }, advertised, check));
    assert.deepEqual(found.map(r => r.path), [name]);
  }
}
const stalePins = { player: "0.0.1", directory: "0.0.1" };
assert.deepEqual(issues(check => checkReleases(published, packages, stalePins, check)).map(r => r.path),
  ["advertised.player", "advertised.directory"]);
const validate = change => {
  const copy = structuredClone(site);
  change(copy.editor.registry, copy.player, copy.editor.graph);
  return issues(check => verifySite(spec, copy, ports, check));
};
const firstRun = "blue / amber", changedRun = "blue / gold";
const trip = {
  before: { saved: { view: { panX: 1 } }, shared: {} },
  after: { saved: { view: { panX: 2 } }, shared: {} }, edited: { v: 1 },
  player: [firstRun, changedRun],
  steps: [
    { calls: 1, result: firstRun, reuse: false }, { calls: 2, result: firstRun, reuse: false },
    { calls: 2, result: firstRun, reuse: true }, { calls: 3, result: changedRun, reuse: true },
  ],
};
const files = workflowCases(trip, { reuse: true }, (k, a, b) => assert.deepEqual(b, a, k));
const cached = { ...trip, steps: ["run", "run", "rerun", "ctrl", "cmd", "run"].map((action, i) =>
  ({ action, calls: Math.max(1, i), result: i === 5 ? changedRun : firstRun })) };
assert.deepEqual(issues(check => workflowCases(cached, { rerun: true }, check)), []);
for (let i = 0; i < cached.steps.length; i++) {
  const wrong = structuredClone(cached);
  wrong.steps[i].calls++;
  assert.equal(issues(check => workflowCases(wrong, { rerun: true }, check))[0].path, "runs[" + i + "].calls");
}
const staleResult = structuredClone(cached);
staleResult.steps.at(-1).result = firstRun;
assert.equal(issues(check => workflowCases(staleResult, { rerun: true }, check))[0].path, "runs[5].result");
assert.equal(files.length, 3);
assert.equal(files[0].graph, trip.before.saved);
assert.equal(files[1].graph, trip.edited);
assert.equal(files[2].settings["finish.sep"], " + ");
assert.ok(files.every(c => c.apiKey === null && c.expect.requests.length === 0 && c.expect.costUsd === 0));
const { view: ignoredView, ...localFile } = localWorkflow("gold");
const originalFiles = () => ({ saved: localWorkflow(), shared: localWorkflow() });
const recorded = { ...localWorkflow(), nid: 1, lid: 1 };
const savedCopy = { ...recorded, name: "Århus edit" };
const download = {
  name: "Århus edit.noodle", text: JSON.stringify(savedCopy, null, 2), type: "application/json",
  accept: ".noodle,.json,application/json,application/x-nanoodle",
};
assert.deepEqual(checkWorkflowDownload(download, recorded), saved.workflowFile);
const legacy = checkWorkflowDownload({ ...download, name: "edit.json", text: JSON.stringify(recorded),
  accept: "application/json,.json" }, recorded);
assert.equal(legacy.extension, ".json");
assert.ok(!legacy.keys.includes("name"));
for (const change of [
  { name: "../other.noodle" }, { name: "edit.zip" }, { type: "text/html" }, { accept: ".png" },
  { text: "{" }, { text: JSON.stringify({ graph: recorded }) }, { text: JSON.stringify({ ...recorded, name: {} }) },
  { text: JSON.stringify({ ...savedCopy, nid: 99 }) },
]) assert.throws(() => checkWorkflowDownload({ ...download, ...change }, recorded));
// Detect even a serializer and a download that changed together.
for (const mutate of [
  graph => { graph.nodes[0].type = "llm"; },
  graph => { graph.nodes[1].fields.names = "second\nfirst"; },
  graph => { graph.links[1].from.port = "first"; },
  graph => { graph.nodes[2].fields.sep = "-"; },
  graph => { graph.nodes[0].out = { text: "stale" }; },
  graph => { graph.bindings = []; },
]) {
  const copy = structuredClone(recorded);
  mutate(copy);
  assert.throws(() => checkWorkflowDownload({ ...download, text: JSON.stringify(copy) }, copy));
}
const restored = {
  ...trip, edited: localWorkflow("gold"), before: originalFiles(), after: originalFiles(),
  library: { values: [localFile.nodes[0].fields.text, " / "], results: [changedRun, "green + gold"] },
};
checkLocalFiles(restored);
assert.deepEqual(issues(check => workflowCases(restored, { reuse: true }, check)), []);
const downloadPath = "/temp/Århus edit.noodle";
const roundTrip = { ...restored, player: [firstRun, changedRun, firstRun] };
const fromFile = workflowCases(roundTrip, { reuse: true }, compareCommit, downloadPath).slice(files.length);
assert.ok(issues(check => workflowCases(restored, { reuse: true }, check, downloadPath)).some(i => i.path.startsWith("player")));
assert.deepEqual(fromFile.map(c => c.command ?? "run"), ["inspect", "run", "run"]);
assert.ok(fromFile.every(c => c.graphArg === downloadPath && !c.graph && c.apiKey === null && !c.expect.requests.length));
assert.equal(fromFile[0].expect.report.inputs[0].def, restored.before.saved.nodes[0].fields.text);
assert.equal(fromFile[0].expect.report.settings.find(s => s.field === "sep").def, " / ");
assert.deepEqual(fromFile[0].expect.report.outputs[0].ports, [{ name: "text", type: "text" }]);
assert.deepEqual(fromFile.slice(1).map(c => [c.expect.outputs.finish, c.expect.costUsd]),
  [[firstRun, 0], ["green + gold", 0]]);
assert.deepEqual(fromFile[2].inputs, files[2].inputs);
assert.deepEqual(fromFile[2].settings, files[2].settings);
for (const field of ["values", "results"]) for (const index of [0, 1]) {
  const changed = structuredClone(restored);
  changed.library[field][index] = "old session";
  const problems = issues(check => workflowCases(changed, { reuse: true }, check));
  assert.ok(problems.some(row => row.path.startsWith("library.")));
}
const unexpected = { ...localFile, nodes: [...localFile.nodes, { id: "maker", type: "spellforge" }] };
const link = (kind, file) => {
  const data = Buffer.from(JSON.stringify(file));
  return "#" + kind + "=" + (kind === "j" ? data : gzipSync(data)).toString("base64url");
};
const rawApp = graph => "#a=u" + Buffer.from(JSON.stringify({ v: 1, graph })).toString("base64url");
const links = { g: link("g", localFile), j: link("j", localFile), a: link("a", { v: 1, graph: localFile }),
  plainApp: rawApp(localFile) };
checkEditorLinks({ links, edited: localFile });
for (const kind of ["g", "j"]) {
  for (const bad of ["", links[kind] + "!", link(kind, unexpected)]) {
    assert.throws(() => checkEditorLinks({ links: { ...links, [kind]: bad }, edited: localFile }));
  }
}
const origin = "http://localhost:12345";
const command = url => 'npx nanoodle@' + published.js + ' run "' + url + '"';
const playerCommand = command(origin + "/play" + links.a);
assert.deepEqual(playerLink(playerCommand, origin, { ...localFile, view: {} }), { version: published.js, fragment: links.a });
const plainCommand = command(origin + "/play" + links.plainApp);
const fallback = { uncompressed: true };
assert.deepEqual(playerLink(plainCommand, origin, localFile, fallback), { version: published.js, fragment: links.plainApp });
assert.throws(() => playerLink(plainCommand, origin, localFile), /compression/);
assert.throws(() => playerLink(playerCommand, origin, localFile, fallback), /compression/);
assert.throws(() => playerLink(command(origin + "/play" + rawApp(unexpected)), origin, localFile, fallback), /graph changed/);
assert.throws(() => playerLink(command(origin + "/play" + links.plainApp + "!"), origin, localFile, fallback), /encoding/);
for (const bad of [playerCommand + " --pay", playerCommand.replace(origin, "https://example.org"),
  playerCommand.replace("1.2.3", "latest"), playerCommand.replace(links.a, links.g),
  playerCommand.replace(links.a, link("a", { v: 2, graph: localFile })),
  playerCommand.replace(links.a, link("a", { v: 1, graph: unexpected }))]) {
  assert.throws(() => playerLink(bad, origin, localFile));
}
const sharedFile = { ...localFile, v: 1, links: [{ from: { node: "source", port: "text" }, to: { node: "parts", port: "text" } }] };
for (const kind of ["g", "j"]) {
  const workflow = link(kind, sharedFile);
  for (const encode of [rawApp, graph => link("a", { v: 1, graph })]) {
    checkSharedApp(workflow, encode({ ...sharedFile, view: { panX: 4 } }));
    for (const mutate of [
      graph => { graph.v++; },
      graph => { graph.nodes[2].fields.sep = " | "; },
      graph => { graph.nodes.push({ id: "maker", type: "spellforge" }); },
      graph => { graph.links[0].to.port = "other"; },
      graph => { graph.extra = true; },
    ]) {
      const changed = structuredClone(sharedFile);
      mutate(changed);
      assert.throws(() => checkSharedApp(workflow, encode(changed)), /Shared app changed/);
    }
  }
  assert.throws(() => checkSharedApp(workflow, link("a", { v: 1 })), /Expected/);
}
const patch = { v: 1, nodes: [{ id: "patch", type: "lettering", fields: { text: "Noodle" } }], links: [] };
const designLinks = graph => {
  const remix = "/editor" + link("j", graph);
  return { remix, text: command("https://nanoodle.com" + remix),
    download: "data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(graph)) };
};
const example = designLinks(patch);
links.patch = directoryLink(example);
assert.equal(links.patch.words, "Noodle");
for (const key of ["text", "remix", "download"]) {
  assert.throws(() => directoryLink({ ...example, [key]: designLinks(unexpected)[key] }));
}
assert.throws(() => directoryLink(designLinks(unexpected)), /Lettering/);
const linked = { ...restored, links, advertised };
const sharedCases = workflowCases(linked, { reuse: true }, compareCommit).slice(3);
assert.deepEqual(sharedCases.map(c => c.graphArg), [
  links.g, links.j, links.a, links.plainApp, links.patch.fragment, links.g.replace("#g", "#ga"),
]);
assert.ok(sharedCases.every(c => c.apiKey === null && !c.expect.requests.length && !c.graph));
assert.equal(sharedCases.at(-2).command, "inspect");
assert.equal(sharedCases.at(-1).expect.refused, true);
const different = { ...linked, advertised: { ...advertised, player: "1.2.2" } };
assert.deepEqual(issues(check => workflowCases(different, { reuse: true }, check)).map(i => i.path), ["directory.version"]);
for (const target of ["saved", "shared", "edited"]) {
  const data = structuredClone(restored);
  if (target === "edited") data.edited = unexpected;
  else data.before[target] = unexpected;
  assert.throws(() => checkLocalFiles(data), /spellforge/);
}
for (const mutate of [
  x => { x.after.saved.reuseInputs = "always"; },
  x => { x.after.shared.reuseInputs = "retry"; },
  x => { x.steps[1].calls = 1; }, x => { x.steps[2].calls++; },
  x => { x.steps[3].result = firstRun; }, x => { x.player[1] = firstRun; },
]) {
  const changed = structuredClone(trip);
  mutate(changed);
  assert.ok(issues(check => workflowCases(changed, { reuse: true }, check)).length, "missed a workflow change");
}
assert.deepEqual(validate(() => {}), []);
const addedPort = validate(cards => {
  cards.join.accepts.push("suffix");
  cards.join.sockets.in.suffix = "text";
});
assert.equal(addedPort.filter(d => d.path === "editor.join.inputs.suffix").length, 1);
const active = structuredClone(site);
active.editor.engine.runners = active.editor.engine.runners.filter(t => t !== "resize");
assert.ok(issues(check => verifySite(spec, active, ports, check)).some(d => d.path === "engine.runners"));
const bundle = { version: "one", NODE_TYPES: { resize: {} }, RUNNERS: { resize() {}, text: null },
  NanoClient: class { _internal() {} image() {} }, editMedia: { save() {} }, replyEdits: { place() {} }, MAX_FRAMES: 48 };
const surface = browserContract(bundle);
assert.deepEqual(surface.runners, ["resize"]);
assert.deepEqual(surface.client, ["image"]);
assert.deepEqual(surface.editMedia, ["save"]);
assert.deepEqual(surface.replyEdits, ["place"]);
assert.deepEqual(browserContract({ ...bundle, version: "two" }), surface);
assert.deepEqual(differences("api", surface, browserContract({ ...bundle, MAX_FRAMES: 50, newFeature() {} }))
  .map(d => d.path), ["api.exports.newFeature", "api.settings.MAX_FRAMES"]);
for (const [mutate, expected] of [
  [cards => { cards.newFeature = cards.text; }, "editor.nodes"],
  [cards => { cards.resize.controls.dpi = [{ type: "number" }]; }, "editor.resize.controls.dpi"],
  [cards => { cards.resize.accepts.push("mask"); }, "editor.resize.inputs.mask"],
  [cards => { cards.resize.outputs[0].type = "video"; }, "editor.resize.default.outputs.image"],
  [cards => { cards.resize.controls.mode[0].options.push("stretch"); }, "editor.resize.mode.options"],
  [cards => { cards.resize.controls.mode[0].options.pop(); }, "editor.resize.mode.options"],
  [cards => { cards.resize.controls.focusX[0].value = "25"; }, "editor.resize.focusX.default"],
  [cards => { cards.resize.controls.focusY[0].max = "101"; }, "editor.resize.focusY.max"],
  [cards => { cards.split.widgets.names[0].value = "other"; }, "editor.split.names"],
  [cards => { cards.qr.widgets.qrTexture[0].options.splice(1, 1); }, "editor.qr.textures"],
  [cards => { cards.game.controls.reasoningEffort[0].options.pop(); }, "editor.game.reasoningEffort.choices"],
  [cards => { cards.game.sockets.in.network = "text"; }, "editor.game.socket.network"],
  [cards => { cards.game.accepts.push("network"); }, "editor.game.inputs.network"],
  [cards => { cards.game.inputs = cards.game.inputs.filter(p => p.name !== "effects"); }, "editor.game.inputs.effects.type"],
  [cards => { cards.game.inputs.find(p => p.name === "collision").type = "image"; }, "editor.game.inputs.collision.type"],
  [cards => { cards.effectsnet.sockets.out.network = "text"; }, "editor.effectsnet.socket.network"],
  [cards => { cards.steeringnet.outputs[0].type = "network"; }, "editor.steeringnet.socket.network"],
  [cards => { cards.spellforge.controls.intensity.find(c => c.type === "range").value = "51"; }, "editor.spellforge.intensity.default"],
  [cards => { cards.resize.accepts = []; }, "editor.resize.missingInputs"],
  [cards => { cards.resize.outputs = []; }, "editor.resize.outputs"],
  [(_, app) => { app.settings.resize.find(s => s.field === "focusX").max = 200; }, "player.resize.settings.focusX.max"],
  [(_, app) => { app.registry.splitsong.primary.default = []; }, "player.splitsong.primary"],
  [(_, app) => { delete app.registry.image; }, "player.nodes"],
  [(_, __, g) => { g.links[0].to.port = "other"; }, "editor.saved.links"],
]) {
  const found = validate(mutate);
  assert.ok(found.some(d => d.path.startsWith(expected)), expected + " should be rejected");
}

// A coordinated change can reach all three executors at once. Exercise the
// comparison itself, including nested records in named and ordered lists.
function* edits(value, at) {
  if (value === null || typeof value !== "object") {
    const next = typeof value === "string" ? value + "!" : typeof value === "number" ? (value === 0 ? 1 : 0) : !value;
    yield ["change " + at, next];
    return;
  }
  const list = Array.isArray(value);
  const copy = () => list ? value.slice() : { ...value };
  let field = "futureOption";
  while (Object.hasOwn(value, field)) field += "_";
  const extra = value[0]?.field ? { field } : value[0]?.name ? { name: field } : field;
  yield ["extend " + at, list ? [...value, extra] : { ...value, [field]: true }];
  for (const [key, item] of Object.entries(value)) {
    const path = at + "." + key, removed = copy();
    if (list) removed.splice(Number(key), 1);
    else delete removed[key];
    yield ["remove " + path, removed];
    if (list && Number(key) > 0 && !isDeepStrictEqual(item, value[key - 1])) {
      const swapped = copy();
      [swapped[key - 1], swapped[key]] = [item, value[key - 1]];
      yield ["move " + path, swapped];
    }
    for (const [label, changed] of edits(item, path)) {
      const next = copy();
      next[key] = changed;
      yield [label, next];
    }
  }
}

function sweep(value, at = "contract") {
  let count = 0;
  const detect = (label, before, after) => {
    const found = differences(at, before, after);
    assert.ok(found.length && found.every(d => d.path.startsWith(at)), "missed " + label + " in " + at);
    count++;
  };
  // Check large dictionaries one key at a time. Otherwise every edit to a
  // single case would compare thousands of unrelated cases. Keep lists whole.
  if (value && typeof value === "object" && !Array.isArray(value) && JSON.stringify(value).length > 4096) {
    for (const [key, item] of Object.entries(value)) {
      detect("add " + key, {}, { [key]: item });
      detect("remove " + key, { [key]: item }, {});
      count += sweep(item, at + "." + key);
    }
  } else {
    assert.deepEqual(differences(at, value, structuredClone(value)), [], at);
    for (const [label, next] of edits(value, at)) detect(label, value, next);
  }
  return count;
}
console.log("✓ detected " + sweep(saved) + " individual edits to the reviewed contract");

// Also assert the specific paths and kinds an author needs in a change report.
const revised = structuredClone(saved);
revised.nodes.resize.settings.find(s => s.field === "focusY").default = "0";
revised.nodes.split.outputNames.max++;
revised.nodes.render3d.outputs.reverse();
revised.nodes.resize.settings.find(s => s.field === "mode").options.push("stretch");
revised.nodes.newCard = { inputs: [], outputs: [] };
delete revised.nodes.join;
revised.runControls.tryAgain = [{ type: "checkbox", value: false }];
revised.report.$defs.run.properties.contract.const++;
revised.protocols["smoke/llm-call"].requests[0].path += "/v2";
const changes = differences("contract", saved, revised);
for (const [field, change] of [
  ["nodes.resize.settings.focusY.default", "changed"], ["nodes.split.outputNames.max", "changed"],
  ["nodes.render3d.outputs.order", "changed"], ["nodes.resize.settings.mode.options", "added"],
  ["nodes.newCard", "added"], ["nodes.join", "removed"], ["report.$defs.run.properties.contract.const", "changed"],
  ["runControls.tryAgain", "added"],
  ["protocols.smoke/llm-call.requests[0].path", "changed"],
]) assert.ok(changes.some(d => d.path === "contract." + field && d.change === change), field);
const checked = structuredClone(revised.runControls);
checked.tryAgain[0].value = true;
assert.deepEqual(differences("runControls", revised.runControls, checked),
  [{ path: "runControls.tryAgain[0].value", change: "changed", before: false, after: true }]);
assert.equal(differences("setting", false, 0).length, 1);
// A change can add or remove a port and move other ports at the same time.
// The first entry is the primary result, including a newly prepended entry.
const outputList = saved.nodes.render3d.outputs;
const extraPort = { name: "preview", type: "image" };
const appended = [...outputList, extraPort];
for (const [from, to] of [
  [outputList, [...outputList.toReversed(), extraPort]],
  [outputList, [extraPort, ...outputList]],
  [appended, outputList.toReversed()],
]) {
  const rows = differences("outputs", from, to);
  assert.deepEqual(rows.find(row => row.path === "outputs.order"),
    { path: "outputs.order", change: "changed", before: from.map(p => p.name), after: to.map(p => p.name) });
  assert.ok(rows.some(row => row.path === "outputs.preview"));
}
assert.deepEqual(differences("outputs", outputList, appended).map(row => row.path), ["outputs.preview"]);
const locks = Array.from({ length: 260 }, (_, i) => ({ path: "player.locked.settings." + i }));
const all = [...locks, ...changes];
const shown = preview(all);
assert.equal(shown.length, 50);
assert.equal(new Set(shown).size, shown.length);
assert.ok(changes.every(row => shown.includes(row)), "locked controls must not crowd out protocol or node changes");
assert.deepEqual(all, [...locks, ...changes]);
assert.deepEqual(preview(changes), changes);
assert.deepEqual(preview(locks), locks.slice(0, 50));

const reviewedRun = {
  ok: true, revisions, counts: {}, failures: [], changes: [],
  workflow: { js: { pass: 3, fail: 0, skip: 0 } },
  full: { js: { pass: 7, fail: 0, skip: 1 } },
};
const passed = markdown(reviewedRun);
const traceSummary = markdown({ ...reviewedRun, ok: false, counts: {
  incoming: 90, outgoing: 35, refused: 12, choices: 28, bounds: 9, inputFields: 7, replayInputs: 5, replaySettings: 3,
}, protocolEvidence: { mock: { a: {}, b: { sha256: "private" } }, replay: { a: {}, b: {} } }, changes: [
  { path: "contract.replayFields.movie.settings", change: "removed", before: "movie.quality" },
] });
assert.match(traceSummary, /90 input wires · 35 output wires · 12 rejected wires/);
assert.match(traceSummary, /28 choices · 9 numeric bounds · 7 CLI input fields/);
assert.match(traceSummary, /2 saved traces · 2 replays with 5 inputs and 3 settings/);
assert.match(traceSummary, /CLI replays/);
assert.doesNotMatch(traceSummary, /private/);
const chatSummary = markdown({ ...reviewedRun, ok: false,
  counts: { chatModels: 17, chatRequestCases: 10, chatRequests: 85 },
  chatRequests: { js: { pass: 9, fail: 1, skip: 0 } },
  failures: [{ path: "chatRequests.js.override-0", change: "changed", before: "pass",
    after: [{ at: "requests[2].body.temperature", model: "sample/model", actual: "private" }] }],
});
assert.match(chatSummary, /85 loopback requests per CLI for 17 reviewed chat models/);
assert.match(chatSummary, /JavaScript \| 19 \| 1 \| 1/);
assert.ok(chatSummary.includes("Chat model requests") && chatSummary.includes("sample/model"));
assert.doesNotMatch(chatSummary, /private/);
assert.doesNotMatch(passed, /loopback requests per CLI/);
const savedSummary = markdown({ ...reviewedRun, workflowFile: saved.workflowFile, changes: [
  { path: "contract.workflowFile.extension", change: "changed", before: ".json", after: ".noodle" },
], ok: false });
assert.match(savedSummary, /Editor download `\.noodle` · `application\/json`/);
assert.ok(savedSummary.includes("Saved workflows") && savedSummary.includes("workflowFile.extension"));
const installSummary = markdown({ ...reviewedRun, guide: published, counts: { ...reviewedRun.counts, overlayPlans: 100 } });
assert.ok(installSummary.includes("Install guide") && installSummary.includes("100 video placements"));
for (const version of Object.values(published)) assert.ok(installSummary.includes(version));
const releaseNotes = markdown({ ...reviewedRun, advertised, releases: published, ok: false,
  failures: [{ path: "releases.advertised.player", change: "changed" }] });
for (const label of ["Published versions", "Site commands", "npm", "PyPI", "crates.io", ...Object.values(published)]) {
  assert.ok(releaseNotes.includes(label));
}
assert.match(passed, /compatibility verified/);
assert.ok(passed.includes("nanoodlecom/nanoodle-js/commit/" + commits.js));
assert.ok(passed.includes("| JavaScript | 10 | 0 | 1 |"));
assert.match(markdown({ ...reviewedRun, ok: false, changes }), /compatibility needs review/);
const additions = differences("contract.player.directory", { filters: ["All apps"] },
  { filters: ["All apps", "My apps"], direct: "/play#mine={id}" });
const librarySummary = markdown({ ...reviewedRun, ok: false, changes: additions });
assert.match(librarySummary, /Directory apps \| 2 \| 0 \| 0/);
assert.ok(librarySummary.includes("My apps") && librarySummary.includes("/play#mine={id}"));
const starterSummary = markdown({ ...reviewedRun, ok: false,
  changes: [{ path: "contract.player.starter.defaults.n5.size", change: "changed", before: "3:2", after: "16:9" }] });
assert.match(starterSummary, /Starter workflow \| 0 \| 0 \| 1/);
const summary = markdown({ ...reviewedRun, ok: false, changes, failures: [
  { path: "inspect.js.example\n| <tag> ` @account", change: "changed", after: "private CLI output" },
  { path: "mock.py.example", change: "added", after: { body: "private body" } },
  ...["js", "rs", "py"].flatMap(c => ["vedit", "lipsync"].map(type =>
    ({ path: "catalog." + c + ".cases#" + type + "-override-0", change: "changed" }))),
] });
for (const expected of ["compatibility failed", "| Model catalog | 0 | 0 | 6 |", "vedit-override", "lipsync-override",
  "| Node types | 1 | 1 |", "nodes.newCard", "stretch", "Recorded requests", "Outputs", "Report schema"]) {
  assert.ok(summary.includes(expected), expected);
}
assert.doesNotMatch(summary, /private|<tag>|@account|\n\| <tag/);
assert.match(markdown({ ...reviewedRun, ok: false, error: "failure" }), /compatibility incomplete/);
const mediaCases = [
  { id: "local", case: { assets: { video: { mp4: { audio: true } },
    file: { ffmpeg: ["-c:v", "decoder", "-i", "file", "-c:a", "copy", "-c:v", "libx264"] } } } },
  { id: "webm", case: { assets: { file: { ffmpeg: ["-c:v:0", "libvpx-vp9", "-acodec", "libvorbis"] } } } },
];
const listMedia = async (argv, cwd) => {
  assert.equal(cwd, "/test");
  if (argv[0] === "ffprobe") {
    assert.deepEqual(argv, ["ffprobe", "-version"]);
    return { stdout: "" };
  }
  assert.deepEqual(argv, ["ffmpeg", "-hide_banner", "-encoders"]);
  return { stdout: " V....D libx264 H.264\n A..... aac AAC\n V....D libvpx VP8\n A..X.D vorbis Vorbis\n" };
};
assert.deepEqual(await fixtureMedia([], "/test", () => assert.fail()), { encoders: [], missing: [] });
assert.deepEqual(await fixtureMedia(mediaCases.slice(0, 1), "/test", listMedia),
  { encoders: ["aac", "libx264"], missing: [] });
const media = await fixtureMedia(mediaCases, "/test", listMedia);
assert.deepEqual(media.missing, [{ name: "libvorbis", case: "webm" }, { name: "libvpx-vp9", case: "webm" }]);
const missingCodec = markdown({ ...reviewedRun, ok: false, error: "setup", media });
assert.match(missingCodec, /compatibility incomplete/);
assert.match(missingCodec, /FFmpeg needs `libvorbis` for `webm`/);
{
  const source = decodeSpriteBytes => async path => {
    assert.equal(path, "src/sprite-image.mjs");
    return { decodeSpriteBytes };
  };
  const sample = { width: 2, height: 1, data: Uint8ClampedArray.of(128, 128, 128, 255, 128, 128, 128, 255) };
  const decode = async bytes => {
    assert.equal(bytes.readUInt16BE(0), 0xffd8);
    assert.equal(bytes.readUInt16BE(bytes.length - 2), 0xffd9);
    return sample;
  };
  assert.equal(await checkedJpegDecoder(source(decode)), decode);
  // The module can import successfully while the first JPEG fails.
  const missing = new Error("Cannot find package 'sharp'");
  await assert.rejects(checkedJpegDecoder(source(async () => { throw missing; })), {
    message: /Local JPEG decoder.*npm ci.*nanoodle-js.*--installed.*Cannot find package 'sharp'/, cause: missing,
  });
  for (const invalid of [null, { ...sample, width: 1 }, { ...sample, data: sample.data.slice(0, 4) },
    { ...sample, data: new Uint8Array(8) }]) {
    await assert.rejects(checkedJpegDecoder(source(async () => invalid)), /Local JPEG decoder.*opaque gray RGBA/);
  }
}
assert.throws(() => markdown({}), /JSON report/);
assert.deepEqual(differences("body", { a: 1, b: 2 }, { b: 2, a: 1 }), []);
const digest = "d".repeat(64), original = digest + "  cases/still.json\n";
const newer = original + digest + "  cases/added.json\n";
assert.equal(differences("py.manifest", manifestIndex(original), manifestIndex(newer))[0].path,
  "py.manifest.cases/added.json");
assert.throws(() => manifestIndex(original + original), /manifest/);
assert.throws(() => manifestIndex(""), /manifest/);
// All executors can ship the same new Voice runtime with unchanged node fields.
const voicePath = "src/page-assets/face/voice.mjs";
const priorAssets = runtimeAssets({
  [voicePath]: digest, "src/page-assets/makers/page.html": digest,
  "src/page-assets/README.md": digest, "src/page-assets/lettering/fonts/OFL.txt": digest
});
const nextAssets = runtimeAssets({
  [voicePath]: "a".repeat(64), "src/render3d-assets/new.wasm": digest,
  "src/render3d-assets/LICENSE.three": digest, "docs/SPEC-engine.md": digest
});
const assetChanges = differences("contract.sharedAssets", priorAssets, nextAssets);
assert.deepEqual(Object.fromEntries(assetChanges.map(({ path, change }) => [path, change])), {
  ["contract.sharedAssets." + voicePath]: "changed",
  "contract.sharedAssets.src/page-assets/makers/page.html": "removed",
  "contract.sharedAssets.src/render3d-assets/new.wasm": "added"
});
const assetSummary = markdown({ ...reviewedRun, ok: false, changes: assetChanges });
assert.match(assetSummary, /Shared runtime assets \| 1 \| 1 \| 1/);
assert.ok(assetSummary.includes(voicePath));
const help = "commands:\n  inspect   describe a graph\n  run       make things\n\nflags:\n  --save-step ID  keep a result\n  --json  JSON\n";
const cli = parseHelp(help);
assert.deepEqual(cli.commands, ["inspect", "run"]);
assert.equal(cli.launcherSeparator, undefined);
assert.equal(parseHelp(help + "Use nanoodle -- run or nanoodle -- inspect").launcherSeparator, "--");
assert.deepEqual(cli.parameters, { "--save-step": "ID", "--json": null });
assert.deepEqual(parseHelp("  {run,inspect}\n  --catalog FILE, --video-models FILE").commands, cli.commands);
assert.equal(parseHelp("  --catalog FILE, --video-models FILE").parameters["--video-models"], "FILE");
assert.deepEqual(parseHelp("  --catalog, --video-models FILE"), parseHelp("  --catalog FILE, --video-models FILE"));
assert.deepEqual(parseHelp("  --api-key, --key K"), parseHelp("  --api-key K, --key K"));
const newHelp = help.replace("  run ", "  list      list runners\n  run ").replace("--json  JSON", "--json MODE  JSON");
assert.deepEqual(differences("cli", cli, parseHelp(newHelp)).map(d => d.path), ["cli.commands", "cli.parameters.--json"]);

// Exercise Game's producer restrictions even against a pre-Network baseline.
const gameSpec = structuredClone(spec);
const networks = ["collision", "effects", "steering", "voice"];
gameSpec.nodes.game.inputPorts = networks;
for (const port of networks) gameSpec.nodes[port + "net"] ??= {
  ...nodes.text, wireableFields: ["seed", "strength", "style", "timeoutMs"], outputs: [{ name: "network", type: "text" }],
};
const gameWires = probes(gameSpec, site, candidates(gameSpec)).cases;
for (const port of networks) {
  const sources = group => gameWires.filter(c => c.name.startsWith(group + "-")).flatMap(({ graph }) =>
    graph.links.filter(l => l.to.port === port && graph.nodes.find(n => n.id === l.to.node).type === "game")
      .map(l => graph.nodes.find(n => n.id === l.from.node).type + "." + l.from.port));
  assert.deepEqual(sources("incoming"), [port + "net.network"]);
  assert.deepEqual(sources("refused").sort(), ["text.text", "aupload.audio", ...networks.filter(p => p !== port).map(p => p + "net.network")].sort());
  const type = port + "net";
  const pictures = gameWires.filter(c => c.name.startsWith("refused-")).flatMap(({ graph }) =>
    graph.links.filter(l => l.from.port === "image" && graph.nodes.find(n => n.id === l.to.node).type === type).map(l => l.to.port));
  assert.deepEqual(pictures.sort(), [...gameSpec.nodes[type].wireableFields].sort());
  const graph = { nodes: [{ id: "network", type }, { id: "game", type: "game" }] };
  assert.throws(() => basicCases([{ id: "media/game#blind-model", case: { graph } }]), /embedded model/);
}

const { cases } = probes(spec, site, ports);
const damaged = cases.find(c => c.name === "saved-setting-types");
const valuesReport = {
  contract: 1, warnings: [], outputs: [],
  nodes: damaged.graph.nodes.map(({ id, type }) => ({ id, type })),
  settings: damaged.graph.nodes.flatMap(({ id, fields }) =>
    Object.entries(fields).map(([field, def]) => ({ key: id + "." + field, def }))),
};
assert.deepEqual(issues(check => inspectContract(spec, site, damaged, valuesReport, check)), []);
valuesReport.settings.find(s => s.key === "avatar.duration").def = "3";
assert.deepEqual(issues(check => inspectContract(spec, site, damaged, valuesReport, check)).map(d => d.path),
  ["settings.avatar.duration"]);
const design = cases.find(c => c.name === "design-settings");
const targets = nodes.artdirector.settings.find(s => s.field === "target").options;
assert.equal(Object.keys(design.editable).length, targets.length * 6);
for (const type of targets) {
  const parents = nodes[type].settings.map(s => s.field).filter(f => f === "parentA" || f === "parentB");
  assert.deepEqual(design.editable[type + "-directed"], parents);
}
// A new target needs all six design contexts even when the test predates it.
const expanded = structuredClone(spec);
expanded.nodes.newmaker = structuredClone(nodes.spellforge);
expanded.nodes.artdirector.settings.find(s => s.field === "target").options.push("newmaker");
const expandedDesign = candidates(expanded).design.editable;
assert.equal(Object.keys(expandedDesign).length, (targets.length + 1) * 6);
assert.deepEqual(expandedDesign["newmaker-optional"], design.editable["spellforge-optional"]);
for (const [options, field] of [[[], "hasTargets"], [[...targets, "absent"], "unknownTargets"]]) {
  const broken = structuredClone(spec);
  broken.nodes.artdirector.settings.find(s => s.field === "target").options = options;
  const mismatches = issues(check => verifySite(broken, site, candidates(broken), check));
  assert.ok(mismatches.some(d => d.path === "artdirector." + field));
}
assert.deepEqual(design.editable["spellforge-derived"], []);
assert.ok(!design.editable["spellforge-partial"].includes("plan"));
assert.ok(design.editable["spellforge-partial"].includes("seed"));
assert.ok(design.editable["livingworlds-optional"].includes("color"));
assert.ok(!design.editable["livingworlds-palette"].includes("color"));
assert.ok(!design.editable["livingworlds-generated"].includes("color"));
assert.deepEqual(design.editable, player.controls["design-settings"]);
const rendered = Object.entries(design.editable).flatMap(([nodeId, row]) => row.map(field => ({ nodeId, field })));
assert.deepEqual(editableControls(design, rendered), design.editable);
rendered[0].locked = true;
assert.notDeepEqual(editableControls(design, rendered), design.editable);
const designInspection = { id: "interface/atelier#new", case: { command: "inspect", graph: design.graph } };
assert.deepEqual(basicCases([designInspection]), [designInspection]);
assert.throws(() => basicCases([{ ...designInspection, case: { graph: design.graph } }]), /embedded model/);
const newStep = { id: "smoke/branch#next", case: { graph: { nodes: [{ type: "new-maker" }] } } };
for (const [id, path] of [["file-missing", "{{files}}/gone.env"], ["file-is-a-folder", "{{files}}"]]) {
  const c = { id: "interface/api-key#" + id, case: { graph: { nodes: [] }, env: { NANOGPT_API_KEY: "env-key" }, args: ["--env-file", path] } };
  assert.deepEqual(basicCases([c]), [c]);
  for (const args of [[], ["--env-file", ".env"], [...c.case.args, "other.json"]]) {
    assert.throws(() => basicCases([{ ...c, case: { ...c.case, args } }]), /arguments/);
  }
}
// Exercise the CLI's saved-value exception in the basic suite. A stale
// scalar can be repeated, but a list or object cannot impersonate one.
const savedSettings = ["setting-repair#replace-object-and-list", "setting-repair#list-as-text",
  "setting-repair#object-as-json", "setting-values#select-saved-value"].map(suffix => ({
    id: "interface/" + suffix, case: { graph: { nodes: [{ type: "llm" }] } },
  }));
assert.deepEqual(basicCases(savedSettings), savedSettings);
assert.throws(() => basicCases([newStep]), /new-maker/);
// A local recipe is just text. A Game can run the embedded model. Do not
// allow that pairing under a recipe ID or a substring match in basic mode.
for (const [id, network] of [
  ["run/game-networks#three-local-recipes", "steeringnet"],
  ["run/game-networks#override-with-text", "steeringnet"],
  ["run/voice-network#local", "voicenet"],
  ["run/voice-network#named-cast", "voicenet"],
  ["run/voice-network#wired-pronunciations", "voicenet"],
  ["run/voice-network#text-settings", "voicenet"],
  ["run/voice-network#voice-overrides", "voicenet"],
  ["run/voice-network#delivery-array", "voicenet"],
]) {
  const graph = { nodes: [{ type: "text" }, { type: network }] };
  const c = { id, case: { graph } };
  assert.deepEqual(basicCases([c]), [c]);
  assert.throws(() => basicCases([{ ...c, id: id + "-new" }]), /embedded model/);
  for (const type of ["game", "llm", "localskeleton"]) {
    const expanded = { nodes: [...graph.nodes, { type }] };
    assert.throws(() => basicCases([{ id, case: { graph: expanded } }]), /embedded model/);
  }
}
const cast = "Pip = bright\nSol = deep";
const castEntry = { id: "run/voice-network#named-cast", case: { settings: { "n.pace": "86" },
  graph: { nodes: [{ id: "v", type: "voicenet", fields: { cast } },
    { id: "n", type: "voicenet", fields: { pace: 123 } }] } } };
const castSpec = { nodes: { voicenet: { inputs: [], settings: [{ field: "cast", kind: "textarea" }] } } };
const [castReplay] = replayCases(castSpec, [castEntry]).cases;
assert.deepEqual(castReplay.settings, { "v.cast": cast, "n.pace": "86" });
assert.equal(castReplay.graph.nodes[0].fields.cast, undefined);
assert.equal(castEntry.case.graph.nodes[0].fields.cast, cast);
const conflict = structuredClone(castEntry);
conflict.case.settings["v.cast"] = "old";
assert.deepEqual(replayCases(castSpec, [conflict]).cases, []);
// Check refusals with a pending chat step. Any change that could run a
// Game, accept a charge or skip the expected refusal needs review first.
for (const name of ["duplicate-person", "bad-id", "unknown-profile", "bad-label", "too-many-people", "array-cast"]) {
  const id = "run/voice-network#" + name;
  const graph = { nodes: [{ id: "a", type: "llm" }, { id: "v", type: "voicenet" }], links: [] };
  const expect = { exit: 1, refused: "v", runError: { code: "invalid-setting" }, requests: [] };
  const select = extra => basicCases([{ id, case: { graph, expect, ...extra } }]);
  assert.equal(select({}).length, 1);
  for (const change of [{ graph: { nodes: [...graph.nodes, { type: "game" }] } },
    { routes: [{ status: 200 }] }, { graph: { ...graph, links: [{}] } }, { expect: { ...expect, exit: 0 } },
    { expect: { ...expect, requests: ["chat"] } }, { expect: { ...expect, refused: "a" } }]) {
    assert.throws(() => select(change), /cast refusals/);
  }
}
// The hosted Skeleton fixture must never silently pick up either local model.
for (const type of ["localskeleton", "moveset"]) {
  const graph = { nodes: [{ id: "fit", type: "skeleton" }, { id: "local", type }] };
  assert.throws(() => basicCases([{ id: "media/humanoid#fit-below-the-collar", case: { graph } }]), /embedded model/);
}
// The network and a pasted record can feed either a change or a Game.
{
  const table = { ...spec, nodes: { ...nodes, trainnet: nodes.trainnet ?? { ...nodes.draw2d, inputPorts: ["network"] },
    game: { ...nodes.game, inputPortFamilies: [...nodes.game.inputPortFamilies, "^trained\\d*$"] } } };
  const { cases } = probes(table, site, candidates(table));
  const wires = group => cases.filter(c => c.name.startsWith(group + "-")).flatMap(({ graph }) => {
    const types = new Map(graph.nodes.map(n => [n.id, n.type]));
    return graph.links.map(({ from, to }) => [types.get(from.node), from.port, types.get(to.node), to.port].join("."));
  });
  const valid = wires("incoming"), invalid = wires("refused");
  for (const end of ["game.trained", "game.trained2", "game.trained123", "trainnet.network"]) {
    for (const src of ["trainnet.network", "text.text"]) assert.ok(valid.includes(src + "." + end));
    for (const src of ["llm.text", "trainnet.guide", "aupload.audio", "collisionnet.network"]) assert.ok(invalid.includes(src + "." + end));
  }
  assert.ok(invalid.includes("trainnet.preview.game.game") && invalid.includes("trainnet.network.game.audio"));

  const t = { id: "t", type: "trainnet", name: "Floor", fields: { model: "m", prompt: "stone floors" } };
  const empty = { id: noExamples, case: { graph: { nodes: [t], links: [] },
    routes: [{ method: "POST", path: "/chat/completions$", json: { choices: [{ message: { content: "I would rather not." } }], cost: 0.01 } }],
    expect: { exit: 1, errors: [{ nodeId: "t", code: "empty-result" }], costUsd: 0.01, costExact: true, requestCount: 1 } } };
  const writer = { id: "writer", type: "llm", fields: { model: "chat", prompt: "Write" } };
  const g = { id: "g", type: "game", fields: { model: "m" } };
  const reject = (id, text, step, ports) => ({ id, case: {
    graph: { nodes: [writer, { id: "w", type: "text", fields: { text } }, step],
      links: ports.map(port => ({ from: { node: "w", port: "text" }, to: { node: step.id, port } })) },
    expect: { exit: 1, refused: step.id, requestCount: 0, runError: { code: "invalid-input",
      message: { $contains: ports.includes("trained5") ? "A game takes at most 4 trained networks." : "not a network from Train Network" } } } } });
  const bad = reject(badNetwork, "hello", t, ["network"]);
  const badGame = reject("media/game-trained#invalid-text", "hello", g, ["trained2"]);
  const missing = reject("media/game-trained#source-needed-for-edit", "{{text:gale}}", t, ["network"]);
  missing.case.assets = { gale: { json: { nanoodle: "trained-network" } } };
  const five = reject("media/game-trained#too-many", "{{text:tide}}", g, ["trained", "trained2", "trained3", "trained4", "trained5"]);
  const overflow = reject("media/game-trained#saved-plus-one", "{{text:gale}}",
    { ...g, fields: { ...g.fields, game: "{{text:page}}" } }, ["trained5"]);
  const record = { title: "Gale", known: "{{b64:z8}}" };
  overflow.case.assets = { z8: { text: "\0", repeat: 8 }, stored: { json: record }, page: { text: networkMetadata },
    gale: { json: { nanoodle: "trained-network", version: 1, ...record } } };
  const inputs = ["a", "b", "c", "d"];
  const game = { id: trainedGame, case: { assets: missing.case.assets, graph: {
    nodes: [...inputs.map(id => ({ id, type: "text", fields: { text: id === "d" ? "{{text:gale}}" : id } })), g],
    links: inputs.map((node, i) => ({ from: { node, port: "text" }, to: { node: "g", port: i ? "trained" + (i + 1) : "trained" } })) },
    routes: [{ method: "POST", path: "^/api/v1/chat/completions$", times: 1, status: 400, json: { error: { message: "Stop before playing the game." } } }],
    expect: { exit: 1, errors: [{ nodeId: "g", code: "http" }], requestCount: 1, requests: [{ method: "POST", path: "/api/v1/chat/completions",
      auth: true, bodyExact: { model: "m", messages: [{}, {}] }, bodyText: { $not: { $re: "A{6}" } } }] } } };
  const selected = basicCases([empty, bad, game, badGame, missing, five, overflow, { ...empty, id: "media/craft#trainnet" }]);
  assert.deepEqual(selected, [empty, bad, game, badGame, missing, five, overflow]);
  const replay = replayCases(table, selected).cases;
  assert.deepEqual(replay.map(c => c.name), [noExamples, badNetwork, trainedGame]);
  assert.equal(replay[0].inputs["t.prompt"], "stone floors");
  assert.equal(replay[0].settings["t.model"], "m");
  for (const [entry, alter] of [
    [empty, f => { f.routes[0].json.choices[0].message.content = "example code"; }],
    [empty, f => { f.routes[0].turns = [{ status: 200 }]; }], [empty, f => { f.inputs = { "t.network": "other" }; }],
    [bad, f => { f.graph.nodes[1].fields.text = "other"; }], [bad, f => { f.routes = empty.case.routes; }],
    [badGame, f => { f.graph.nodes.shift(); }], [badGame, f => { f.expect.requestCount = 1; }],
    [five, f => { f.graph.links.pop(); }], [five, f => { f.graph.links[4].to.port = "trained"; }],
    [overflow, f => { f.graph.links[0].to.port = "trained2"; }],
    [overflow, f => { f.expect.runError.message = badGame.case.expect.runError.message; }],
    [overflow, f => { f.assets.page.text += "<p>game</p>"; }], [overflow, f => { f.assets.page.fixture = "other"; }],
    [overflow, f => { f.assets.stored.text = "override"; }], [overflow, f => { f.assets.z8.text = "other"; }],
    [overflow, f => { f.assets.stored.json.title = f.assets.gale.json.title = "{{text:page}}"; }],
    [overflow, f => { f.assets.stored.json.title = f.assets.gale.json.title = "</script>"; }],
    [missing, f => { f.assets.gale.json.source = "recipe"; }],
    [game, f => { f.routes[0].status = 200; }], [game, f => { delete f.expect.requests[0].bodyText; }],
    [game, f => { f.graph.links[1].to.port = "game"; }], [game, f => { f.graph.nodes.at(-1).fields.game = "saved page"; }],
    [game, f => { f.assets.gale.json.source = "recipe"; }],
  ]) {
    const changed = structuredClone(entry);
    alter(changed.case);
    assert.throws(() => basicCases([changed]), /training and playback/);
  }
  assert.throws(() => basicCases([{ ...game, id: "media/game#blind-model" }]), /network playback/);
  assert.throws(() => basicCases([{ ...empty, id: "media/game#blind-model" }]), /embedded model/);
}
// A successful Face Rig generates local gestures even without a speech clip.
// Keep the upload and the provider failure on both saved and flag passes.
const fit = { id: faceRequest, case: {
  graph: { nodes: [{ id: "b", type: "mupload" }, { id: "r", type: "facerig", fields: { model: "m" } }] },
  routes: [{ status: 400 }], expect: { exit: 1 },
} };
assert.deepEqual(basicCases([fit]), [fit]);
assert.deepEqual(basicCases([{ ...fit, id: "media/face#fit-only" }]), []);
assert.throws(() => basicCases([{ ...fit, id: "media/game#blind-model" }]), /embedded model/);
assert.throws(() => basicCases([{ ...fit, id: faceRequest + "-also" }]), /embedded model/);
for (const change of [{ routes: [] }, { routes: [{ status: 200 }] }, { routes: [{ status: 400 }, { status: 200 }] },
  { routes: [{ status: 400, turns: [{ status: 200 }] }] },
  { expect: { exit: 0 } }, { graph: { nodes: [...fit.case.graph.nodes, { type: "game" }] } }]) {
  assert.throws(() => basicCases([{ ...fit, case: { ...fit.case, ...change } }]), /Face Rig/);
}
const [fitReplay] = replayCases(spec, [fit]).cases;
assert.deepEqual(fitReplay.settings, { "r.model": "m" });
assert.deepEqual(fitReplay.routes, fit.case.routes);
assert.deepEqual(fitReplay.expect, fit.case.expect);
for (const id of ["media/face#mode-array", "media/face#speech-source-game", "media/face#speech-source-recording"]) {
  const graph = { nodes: [{ type: "text" }, { type: "lipsync3d" }] };
  const test = extra => basicCases([{ id, case: { graph, expect: { exit: 1 }, ...extra } }]);
  assert.equal(test({}).length, 1);
  for (const change of [{ graph: { nodes: [{ type: "lipsync3d", fields: { mesh: "file" } }] } },
    { graph: { ...graph, links: [{ to: { port: "mesh" } }] } }, { inputs: { "lip.mesh": "file" } },
    { settings: { "lip.mesh": "file" } }, { graph: { nodes: [...graph.nodes, { type: "localskeleton" }] } }]) {
    assert.throws(() => test(change), /free of meshes/);
  }
}
assert.throws(() => basicCases([{ ...newStep, case: {} }]), /review the graph/i);
// Both forms can make a nominally plain upload run the embedded texture
// network. A case can even save a picture and remove it later for a replay.
const texture = { v: 1, a: 50, b: -1, mix: 0, seed: 1, size: 256 };
for (const fields of [{ texture }, { image: texture }, { texture, image: "{{data:picture}}" }]) {
  const graph = { v: 1, nodes: [{ type: "upload", id: "sketch", fields }], links: [] };
  assert.throws(() => basicCases([{ ...newStep, case: { graph } }]), /texture recipes/);
  assert.throws(() => guardProbes(spec, [{ name: "sketch", graph }]), /texture recipes/);
  const safe = { ...newStep, case: { graph, command: "inspect" } };
  assert.deepEqual(basicCases([safe]), [safe]);
}
// An alternate command or graph file takes precedence over the inline
// graph in the kit. Reviewing only the inline types would miss the run.
for (const extra of [{ argv: ["run", "another.json"] }, { args: ["another.json"] },
  { graphArg: "another.json" }, { graphFile: "another.json" }, { graphText: "{}" }]) {
  const graph = { nodes: [{ id: "message", type: "text" }] };
  assert.throws(() => basicCases([{ ...newStep, case: { graph, ...extra } }]), /review/i);
  assert.throws(() => basicCases([{ ...designInspection, case: { ...designInspection.case, ...extra } }]), /review/i);
}
assert.deepEqual(basicCases([{ ...newStep, id: "full/manual" }]), []);
// Known HTTP literals exercise a refusal or a wired replacement. Neither
// their host nor their case ID is a general exception for other graph data.
{
  const id = "jobs/video-magixx#clip-needs-https";
  const url = "http://cdn.example/ref.mp4";
  const text = { id: "s1", type: "text", fields: { text: url } };
  const movie = { id: "movie", type: "tvideo", fields: {} };
  const graph = { nodes: [text, movie], links: [] };
  const expect = { exit: 1, refused: "movie", runError: "invalid-input" };
  const sample = { id, case: { graph, expect } };
  const check = change => basicCases([{ id, case: { graph, expect, ...change } }]);
  assert.deepEqual(basicCases([sample]), [sample]);
  assert.equal(text.fields.text, url);
  assert.throws(() => check({ graph: { nodes: [{ ...text, fields: { text: url + "?other" } }, movie] } }), /invalid video input/);
  assert.throws(() => check({ routes: [{ json: { url } }] }), /mock URL/);
  assert.throws(() => check({ settings: { "movie.provider": url } }), /mock URL/);
  assert.throws(() => check({ graph: { nodes: [movie, text, { ...text, id: "s2" }] } }), /mock URL/);
  for (const change of [{ refused: "s1" }, { runError: "http" }, { requestCount: 1 }, { requests: [{}] }]) {
    assert.throws(() => check({ expect: { ...expect, ...change } }), /before any provider request/);
  }
  assert.throws(() => basicCases([{ ...sample, id: "jobs/video-magixx#new-route" }]), /new video job/);
  const request = { path: "/api/generate-video", method: "POST", auth: true, bodyExact: { model: "magixx" } };
  const submit = requests => basicCases([{ id: "jobs/video-magixx#first-frame-plus-nine-references",
    case: { graph: { nodes: [movie], links: [] }, expect: { requests } } }]);
  assert.equal(submit([request]).length, 1);
  for (const changes of [[], [request, request], [{ ...request, bodyExact: null }], [{ ...request, path: "/other" }],
    [{ ...request, auth: false }], [{ ...request, bodyExact: { model: "wavespeed-ai/magixx" } }]]) {
    assert.throws(() => submit(changes), /exact video request/);
  }
  const lookup = { path: "/api/v1/video-models", method: "GET", auth: false };
  const discover = requests => basicCases([{ id: "jobs/video-magixx#discover-canonical", case: {
    graph: { nodes: [movie, { ...movie, id: "second" }] }, expect: { requests, requestCount: 3 },
  } }]);
  assert.equal(discover([lookup, request, request]).length, 1);
  for (const first of [request, { ...lookup, times: 2 }, { ...lookup, auth: true }, { ...lookup, path: "/api/v1/models" }]) {
    assert.throws(() => discover([first, request, request]), /video catalog lookup/);
  }
  const missing = { exit: 1, requests: [lookup], requestCount: 1, runError: { code: "unsupported-model-input" },
    errors: [{ nodeId: "movie", code: "unsupported-model-input" }],
    costUsd: 0, costExact: true, nodes: { $len: 0 } };
  const refuse = (change, wired = false, links = []) => basicCases([{
    id: "jobs/video-magixx#" + (wired ? "missing-before-options" : "missing-listing"),
    case: { graph: { nodes: [{ id: "writer", type: "llm" },
      { ...movie, fields: { model: wired ? "wavespeed-ai/magixx" : "magixx" } }], links },
    expect: { ...missing, ...change } },
  }]);
  const wire = { from: { node: "writer", port: "text" }, to: { node: "movie", port: "modelOpts" } };
  assert.equal(refuse({}).length, 1);
  assert.equal(refuse({}, true, [wire]).length, 1);
  for (const change of [{ costUsd: 1 }, { costExact: false }, { requests: [lookup, request] }, { exit: 0 }, { nodes: {} }, { errors: [] }]) {
    assert.throws(() => refuse(change), /missing video listing/);
  }
  assert.throws(() => refuse({}, true), /missing video listing/);
  assert.throws(() => refuse({}, false, [wire]), /missing video listing/);
  assert.throws(() => refuse({}, true, [{ ...wire, to: { node: "movie", port: "model" } }]), /missing video listing/);
  const modelWire = { ...wire, to: { node: "movie", port: "model" } };
  const writer = { method: "POST", path: "/api/v1/chat/completions", auth: true, bodyExact: { model: "chat" } };
  const poll = { method: "GET", path: "/api/video/status?requestId=run-1", auth: true };
  const download = { method: "GET", path: "/v.mp4", origin: "other", auth: false };
  const stages = [lookup, writer, request, poll, download];
  const select = (change = {}, links = [modelWire], reply = "wavespeed-ai/magixx") => basicCases([{
    id: "jobs/video-magixx#writer-selects-model", case: {
      graph: { nodes: [{ id: "writer", type: "llm" }, { ...movie, fields: { model: "other" } }], links },
      routes: [{ method: "POST", path: "^/api/v1/chat/completions$", json: { choices: [{ message: { content: reply } }] } }],
      expect: { requestCount: 5, ordered: true, requests: stages, statuses: { writer: "done", movie: "done" },
        costUsd: 0.51, costExact: true, ...change },
    },
  }]);
  assert.equal(select().length, 1);
  for (const change of [{ ordered: false }, { requestCount: 4 }, { statuses: {} }, { costExact: false },
    { requests: [lookup, request, writer, poll, download] }, { requests: [lookup, writer, request, download, poll] },
    { requests: [lookup, { ...writer, auth: false }, request, poll, download] }]) {
    assert.throws(() => select(change), /writer selecting/);
  }
  assert.throws(() => select({}, [wire]), /writer selecting/);
  assert.throws(() => select({}, [], "magixx"), /writer selecting/);
  assert.throws(() => select({}, [modelWire], "magixx"), /writer selecting/);
  const changed = { ...request, bodyExact: { model: "pixverse-v7", prompt: "Dusk" } };
  const wired = { ...request, bodyExact: { model: "v/steady", prompt: "Tide", seed: 17 } };
  const free = { ...request, bodyExact: { model: "other/magixx", prompt: "Clouds" } };
  const switchModel = requests => basicCases([{ id: "jobs/video-magixx#model-override-precedence",
    case: { graph: { nodes: [movie, { ...movie, id: "wired" }, { ...movie, id: "free" }] }, expect: { requests } } }]);
  assert.equal(switchModel([free, changed, wired]).length, 1);
  for (const bad of [[changed, changed, wired], [free, changed, request],
    [free, changed, { ...wired, bodyExact: { ...wired.bodyExact, seed: undefined } }],
    [free, wired, { ...changed, bodyExact: { ...changed.bodyExact, model: "wavespeed-ai/magixx" } }]]) {
    assert.throws(() => switchModel(bad), /exact video request/);
  }
  const polls = { path: "/api/video/status?requestId=run-1", method: "GET", times: 5, auth: true };
  const fabric = { ...request, auth: true, bodyExact: { model: "veed-fabric-1.0" } };
  const posts = Array(5).fill(fabric);
  const testVersions = requests => basicCases([{ id: "jobs/video-fabric#version-defaults",
    case: { graph: { nodes: posts.map((_, i) => ({ id: "av" + i, type: "lipsync" })), links: [] }, expect: { requests } } }]);
  assert.equal(testVersions([...posts, polls]).length, 1);
  for (const changes of [posts, [polls, ...posts], [...posts, { ...polls, times: 1 }], [...posts, { ...polls, auth: false }],
    [...posts, { ...polls, path: "/api/video/status" }], [{ ...fabric, times: 2 }, ...posts.slice(1), polls]]) {
    assert.throws(() => testVersions(changes), /exact video request/);
  }
}
{
  const speakers = "jobs/video-speakers#";
  const left = "https://files.example/left.wav", right = "https://files.example/right.wav";
  const both = { left_audio: left, right_audio: right };
  const mode = "longcat-avatar-1.6", people = "infinitetalk";
  const bodies = [
    { model: mode, generation_mode: "single", audioUrl: left }, { model: mode, generation_mode: "multi", ...both },
    { model: people, people: "single", audioUrl: left }, { model: people, people: "two", ...both },
  ];
  const nodes = bodies.map(({ model }, i) => ({ id: "av" + i, type: "lipsync", fields: { model } }));
  const requests = bodies.map((b, i) => ({ method: "POST", path: "/api/generate-video", auth: true, bodyExact: { prompt: nodes[i].id, ...b } }));
  requests.push({ method: "GET", path: "/api/video/status?requestId=run-1", auth: true, times: 4 });
  const submit = requests => basicCases([{ id: speakers + "speaker-overrides", case: { graph: { nodes, links: [] }, expect: { requests } } }]);
  assert.equal(submit(requests).length, 1);
  for (const alter of [
    r => { delete r[1].bodyExact.right_audio; }, r => { r[3].bodyExact.left_audio = right; },
    r => { r[0].bodyExact.left_audio = left; }, r => { r[2].bodyExact.people = "two"; },
    r => { r[0] = r[2]; }, r => { r[0].auth = false; }, r => { r.pop(); },
  ]) {
    const changed = structuredClone(requests);
    alter(changed);
    assert.throws(() => submit(changed), /exact video request/);
  }
  const writer = { id: "writer", type: "llm", fields: { model: "chat", prompt: "Write" } };
  const movie = { ...nodes[0], id: "movie" };
  const expect = { exit: 1, refused: "movie", runError: "missing-input", requestCount: 0 };
  const refuse = (name, nodes, change) => basicCases([{ id: speakers + name, case: { graph: { nodes, links: [] }, expect: { ...expect, ...change } } }]);
  assert.equal(refuse("mode-needs-right", [writer, movie]).length, 1);
  assert.throws(() => refuse("mode-needs-right", [movie]), /before any provider request/);
  assert.throws(() => refuse("mode-needs-right", [writer, movie], { requestCount: 1 }), /before any provider request/);
  assert.throws(() => refuse("mode-single", [writer, movie]), /before any provider request/);
  assert.throws(() => refuse("new-mode", [writer, movie]), /new video job/);
}
const destination = "http://127.0.0.1:8787/v1/chat/completions";
const endpoint = (fields, extra = {}, links = []) => ({ id: "endpoint/requests#chat-with-system-next",
  case: { graph: { nodes: [{ id: "e", type: "endpoint", fields }], links }, ...extra } });
const mockHost = { url: "{{other}}/x" };
for (const item of [endpoint({}), endpoint({ url: destination }), endpoint({ ...mockHost, mode: "chat | " + destination }),
  endpoint(mockHost, { baseUrl: destination }), endpoint(mockHost, { baseUrl: null }),
  endpoint(mockHost, { settings: { "e.url": destination } }), endpoint(mockHost, { inputs: { URL: destination } }),
  endpoint(mockHost, { env: { NANOGPT_BASE_URL: destination } }), endpoint(mockHost, { env: { NO_PROXY: "*" } }),
  endpoint(mockHost, { routes: [{ json: { data: [{ url: destination }] } }] }),
  endpoint(mockHost, { routes: [{ turns: [{ headers: { location: "//localhost:9000/hidden" } }] }] }),
  endpoint(mockHost, { routes: [{ json: { url: "https://cdn.example@localhost/file" } }] }),
  endpoint(mockHost, { programs: { python3: "replacement" } }),
  ...["url", "mode"].map(port => endpoint(mockHost, {}, [{ to: { node: "e", port } }]))]) {
  assert.throws(() => basicCases([item]), /mock/);
}
// The circuit kit is a program. Only the stand-in of the conformance kit may take its place.
const board = (env, assets) => ({ id: "media/hardware#circuit-repair", case: { env, assets, graph: { nodes: [{ id: "c", type: "circuit" }], links: [] } } });
const standIn = { kit: { fixture: "fixtures/circuit-kit.mjs", ext: "mjs" } };
const kitEnvironment = { NANOODLE_CIRCUIT_KIT: "{{file:kit}}" };
assert.equal(basicCases([board(kitEnvironment, standIn)]).length, 1);
assert.throws(() => basicCases([board({}, standIn)]), /mock environment/);
assert.throws(() => basicCases([{ ...board(kitEnvironment, standIn), id: "media/hardware#case-new" }]), /mock environment/);
for (const change of [{ ext: "js" }, { ext: undefined }, { text: "unreviewed" }, { swap: "other" }]) {
  assert.throws(() => basicCases([board(kitEnvironment, { kit: { ...standIn.kit, ...change } })]), /mock environment/);
}
for (const [env, assets] of [[{ NANOODLE_CIRCUIT_KIT: "/usr/bin/true" }, standIn], [{ NANOODLE_CIRCUIT_KIT: "{{file:kit}}" }, { kit: { fixture: "fixtures/other.mjs" } }],
  [{ NANOODLE_CIRCUIT_KIT: "{{file:kit}}" }, undefined], [{ NANOODLE_CIRCUIT_KIT: "{{file:kit}}", PATH: "/tmp" }, standIn]]) {
  assert.throws(() => basicCases([board(env, assets)]), /mock environment/);
}
assert.throws(() => basicCases([endpoint(mockHost), endpoint(mockHost)]), /Duplicate/);
assert.throws(() => basicCases([{ ...endpoint(mockHost), problems: ["bad name"] }]), /bad name/);
const safeEndpoint = replayCases(spec, basicCases([endpoint(mockHost)])).cases[0];
assert.equal(safeEndpoint.graph.nodes[0].fields.url, "{{base}}/unexpected");
assert.equal(safeEndpoint.settings["e.url"], mockHost.url);
const sample = { nodes: { choice: nodes.choice } };
const choice = [{ nodeId: "choice", field: "selected", kind: "choice", optional: false }];
const results = [{ nodeId: "choice" }];
assert.deepEqual(issues(check => checkPlayerFields(sample, "defaults", choice, results, check)), []);
assert.deepEqual(issues(check => checkPlayerFields(sample, "locked", [], results, check)), []);
assert.ok(issues(check => checkPlayerFields(sample, "locked", choice, results, check)).length);
assert.ok(issues(check => checkPlayerFields(sample, "optional", choice, results, check)).length);
assert.ok(issues(check => checkPlayerFields(sample, "defaults", choice, [], check)).length);

// Public samples may include a reviewed picture in addition to a terminal result.
// Only terminal ports belong in inspect. Compare settings and uploads by address.
const directory = {
  inputs: [{ nodeId: "source", type: "upload", key: "source.image", field: "image", kind: "image", optional: false }],
  settings: [{ nodeId: "paint", type: "composite", field: "z3", key: "paint.z3", value: 2, kind: "select", options: ["1", "2"] }],
  outputs: { review: { type: "vision", primary: { name: "text", type: "text" } } },
};
const inspected = {
  inputs: [{ nodeId: "source", field: "image", kind: "image" }],
  settings: [{ nodeId: "paint", field: "z3", kind: "number", def: 2 }],
  outputs: [{ nodeId: "review", type: "vision", ports: [{ name: "text", type: "text" }] }],
};
assert.deepEqual(issues(check => inspectApp(spec, directory, inspected, check)), []);
const program = {
  v: 1, nodes: [
    { id: "source", type: "upload", name: "Art", fields: { image: "data:image/jpeg;base64,AAAA" } },
    { id: "paint", type: "composite", name: "Layers", fields: { z3: 2, modelOpts: { quality: "high" } } },
    { id: "review", type: "vision", fields: { q: "Compare", model: "example", maxTokens: 77 } },
  ],
  links: [{ from: { node: "source", port: "image" }, to: { node: "paint", port: "image3" } }],
};
const controls = { ...directory, settings: [...directory.settings,
  { key: "review.q", kind: "textarea" }, { key: "review.model", kind: "model" }] };
const firstSurface = graphSurface(program, controls);
assert.equal(firstSurface.defaults["review.maxTokens"], 77);
assert.doesNotMatch(JSON.stringify(firstSurface), /base64|Compare/);
for (const [path, change] of [
  ["names.paint", p => { p.nodes[1].name = "Photo"; }],
  ["defaults.paint.z3", p => { p.nodes[1].fields.z3 = 1; }],
  ["defaults.paint.modelOpts.quality", p => { p.nodes[1].fields.modelOpts.quality = "low"; }],
  ["defaults.review.model", p => { p.nodes[2].fields.model = "different"; }],
  ["links", p => { p.links[0].to.port = "image2"; }],
]) {
  const draft = structuredClone(program);
  change(draft);
  const found = differences("example", firstSurface, graphSurface(draft, controls));
  assert.ok(found.some(r => r.path.startsWith("example." + path)), path);
}
const rearranged = structuredClone(program);
rearranged.nodes[0].fields.image = "data:image/jpeg;base64,BBBB";
rearranged.nodes[1].x = 200;
rearranged.nodes[2].fields.q = "Describe";
assert.deepEqual(graphSurface(rearranged, controls), firstSurface);
for (const mutate of [
  r => { r.inputs[0].optional = true; },
  r => { r.inputs[0].field = "file"; },
  r => { r.settings[0].def = 1; },
  r => { r.settings[0].locked = true; },
  r => { r.settings = []; },
  r => { r.outputs.push({ nodeId: "paint", type: "composite", ports: [{ name: "image", type: "image" }] }); },
  r => { r.outputs[0].ports[0].name = "review"; },
]) {
  const changed = structuredClone(inspected);
  mutate(changed);
  assert.ok(issues(check => inspectApp(spec, directory, changed, check)).length);
}
const { valid, invalid } = overrides(spec, cases);
assert.deepEqual(issues(check => overrideCoverage(spec, cases, valid, check)), []);
const reduced = structuredClone(valid);
for (const fixture of reduced) {
  for (const { id, type, fields } of fixture.graph.nodes) {
    if (type === "resize" && fixture.settings[id + ".mode"] === "fill") delete fixture.settings[id + ".mode"];
    if (type === "resize" && fixture.settings[id + ".focusX"] === "0") delete fixture.settings[id + ".focusX"];
    if (type === "voicenet" && fixture.settings[id + ".delivery"] === "gentle") fields.delivery = "gentle";
  }
}
const gaps = issues(check => overrideCoverage(spec, cases, reduced, check));
assert.ok(gaps.some(d => d.path === "resize.mode.fill"));
assert.ok(gaps.some(d => d.path === "resize.focusX.0"));
assert.ok(gaps.some(d => d.path === "voicenet.delivery.gentle"));
const untested = new Set(Object.entries(nodes).flatMap(([type, node]) => node.settings.map(s => type + "." + s.field)));
for (const fixture of valid) {
  assert.equal(fixture.apiKey, null);
  assert.equal(fixture.expect.refused, "zz-control");
  for (const { id, type, fields } of fixture.graph.nodes) for (const { field } of nodes[type].settings) {
    const key = id + "." + field;
    if (!Object.hasOwn(fixture.settings, key)) continue;
    assert.notEqual(String(fields[field] ?? "").trim(), fixture.settings[key].trim(), key);
    untested.delete(type + "." + field);
  }
}
assert.deepEqual([...untested], [], "every setting needs a --set check");
const offered = valid.find(c => c.name === "design-editable").settings;
for (const { id, type } of design.graph.nodes) if (design.editable[id]) {
  for (const { field } of nodes[type].settings) {
    const key = id + "." + field;
    const available = design.editable[id].includes(field);
    assert.equal(Object.hasOwn(offered, key), available, key);
    assert.equal(invalid.some(c => c.name === "hidden-" + key && Object.hasOwn(c.settings, key)), !available, key);
  }
}
for (const fixture of invalid) {
  assert.equal(fixture.apiKey, null);
  assert.deepEqual(fixture.expect.requests, []);
  assert.notEqual(fixture.expect.refused, "zz-control");
  if (fixture.expect.runError === "unknown-setting") assert.equal(fixture.expect.refused, true);
  else assert.ok(fixture.graph.nodes.some(n => n.id === fixture.expect.refused));
}
const dynamic = cases.find(c => c.name === "dynamic-settings");
const fixed = cases.find(c => c.name === "dynamic-locked");
assert.ok(fixed.graph.nodes.every(n => n.fields.locked === "true"));
const refusals = settingRefusals(valid, ports);
const addresses = Object.entries(nodes).flatMap(([type, node]) => node.settings.map(s => type + "." + s.field));
for (const key of [...addresses, ...dynamic.settings.map(s => s.key)]) {
  const [type, field] = key.split(".");
  const locked = refusals.find(c => c.name === "locked-" + key);
  assert.ok(locked?.graph.nodes.find(n => n.id === locked.expect.refused)?.fields.locked, key);
  assert.equal(locked.apiKey, null);
  assert.deepEqual(locked.expect.requests, []);
  if (ports.inputs[type].includes(field)) {
    const wired = refusals.find(c => c.name === "wired-" + key);
    assert.ok(wired?.graph.links.some(l => l.to.node === wired.expect.refused && l.to.port === field), key);
  }
}
assert.deepEqual(dynamic.settings.filter(s => s.key === "vedit.keyframeTime").map(s => s.def), ["0"]);
for (const slot of [2, 10, 123]) for (const axis of ["x", "y", "scale", "z"]) {
  const key = "composite." + axis + slot;
  const option = dynamic.settings.find(s => s.key === key);
  assert.deepEqual(option.when, ["layout", "layer"]);
  assert.equal(String(option.def), axis === "z" ? String(slot - 1) : "50", key);
  assert.ok(valid.some(c => Object.hasOwn(c.settings, key)), key);
  assert.ok(invalid.some(c => c.settings[key] === "not-a-number"), key);
}
for (const key of ["mixaudio.start0", "mixaudio.volume123", "image.customCivitaiAir", "vedit.keyframeTime2"]) {
  assert.ok(valid.some(c => c.settings[key]), key);
}
assert.ok(invalid.some(c => c.settings["vedit.keyframeTime2"] === "not-a-number"));
const inputs = inputCases(spec);
const keys = Object.entries(nodes).flatMap(([type, n]) => n.inputs.map(i => type + "." + i.field));
assert.equal(inputs.count, keys.length);
assert.equal(inputs.cases.length, 2 * keys.length + 1);
const batch = inputs.cases.at(-1);
assert.deepEqual(Object.keys(batch.inputs).sort(), [...keys, "zz-control.text"].sort());
assert.equal(batch.expect.refused, "zz-control");
for (const fixture of inputs.cases) {
  assert.equal(fixture.apiKey, null);
  assert.deepEqual(fixture.expect.requests, []);
  if (fixture === batch) continue;
  const [key] = Object.keys(fixture.inputs);
  assert.equal(fixture.name, fixture.expect.runError + "-" + key);
  assert.equal(fixture.expect.refused, key.split(".")[0]);
}
for (const key of keys) for (const reason of ["locked", "wired"]) {
  assert.ok(inputs.cases.some(c => c.name === reason + "-" + key), key);
}
for (const { graph } of guardProbes(spec, [...valid, ...invalid, ...inputs.cases])) {
  const gated = graph.nodes.filter(n => nodes[n.type].runIf).map(n => n.id);
  if (gated.length) assert.deepEqual(graph.nodes.find(n => n.id === "zz-empty")?.fields, { optional: true, text: "" });
  assert.deepEqual(graph.links.filter(l => l.from.node === "zz-empty" && l.to.port === "runIf").map(l => l.to.node), gated);
}
// A newly declared worker with no gate cannot safely reach run during a
// validation test, even if it is local and no credentials are available.
const guardGraph = type => [{ graph: { nodes: [{ id: "test", type }], links: [] } }];
assert.throws(() => guardProbes({ nodes: { maker: { runIf: false, runs: "local" } } }, guardGraph("maker")), /maker.*runIf/);
assert.throws(() => guardProbes({ nodes: { ...nodes, spellforge: { ...nodes.spellforge, runIf: false } } },
  guardGraph("spellforge")), /spellforge.*runIf/);
assert.deepEqual(guardProbes(spec, guardGraph("upload")), guardGraph("upload"));
const flagSource = { graph: { nodes: [
  { id: "p", type: "upload", fields: { image: "{{data:picture}}" } },
  { id: "t", type: "text", name: "Who", fields: { text: "@you" } },
  { id: "r", type: "resize", fields: { mode: "fill", focusX: 0, width: 20 } },
  { id: "u", type: "text", fields: { text: "locked", locked: true } },
], links: [{ from: { node: "t", port: "text" }, to: { node: "r", port: "width" } }] },
  assets: { picture: { fixture: "sample.png" } }, expect: { exit: 0 } };
const replay = replayCases(spec, [
  { id: "one", path, case: flagSource },
  { id: "by-name", path, case: { ...flagSource, inputs: { Who: "friend" } } },
  { id: "already-set", path, case: { ...flagSource, settings: { "r.mode": "fit" } } },
  { id: "negative", path, case: { ...flagSource, expect: { exit: 1 } } },
]);
assert.equal(replay.cases.length, 1);
assert.equal(replay.inputs, 2);
assert.equal(replay.settings, 2);
const transformed = replay.cases[0];
assert.equal(transformed.name, "one");
assert.deepEqual(transformed.inputs, { "p.image": "@{{file:picture}}", "t.text": "@@you" });
assert.deepEqual(transformed.settings, { "r.mode": "fill", "r.focusX": "0" });
assert.equal(transformed.assets.picture.fixture, fromHere("./executors/sample.png"));
assert.deepEqual(transformed.graph.nodes.map(n => n.fields), [{}, {}, { width: 20 }, { text: "locked", locked: true }]);
assert.equal(flagSource.graph.nodes[2].fields.focusX, 0);
assert.deepEqual(replayFields(replay.cases), { one: { inputs: ["p.image", "t.text"], settings: ["r.focusX", "r.mode"] } });
assert.throws(() => replayFields([{ ...transformed, graph: flagSource.graph }]), /saved value/);
assert.throws(() => replayFields([{ ...transformed, inputs: { "absent.text": "hello" } }]), /Unknown replay target/);
assert.throws(() => replayFields([{ ...safeEndpoint, settings: { "e.url": "{{base}}/unexpected" } }]), /saved value/);
const layers = { nodes: [{ id: "out", type: "composite", fields: { layout: "layer", scale2: 25, x2: 0, z7: "1" } }],
  links: ["image", "image2", "image7"].map(port => ({ to: { node: "out", port } })) };
const replayLayers = graph => replayCases(spec, [{ id: "layers", case: { graph } }]).cases[0];
assert.deepEqual(replayLayers(layers).settings, { "out.layout": "layer", "out.scale2": "25", "out.x2": "0", "out.z7": "1" });
layers.links.pop();
assert.deepEqual(replayLayers(layers).settings, { "out.layout": "layer" });
const catalog = catalogCases();
assert.deepEqual(catalog.filter(c => c.name.startsWith("dimensions-")).map(c => {
  const { orientation, seconds } = c.expect.requests[0].bodyExact;
  return [c.name, orientation, seconds];
}), [
  ["dimensions-listed", "portrait", "8"], ["dimensions-removed", "landscape", "8"],
  ["dimensions-override", "landscape", "8"], ["dimensions-wired", "portrait", "8"],
]);
assert.deepEqual(catalog.filter(c => c.name.startsWith("h3-"))
  .map(c => [c.name, c.expect.requests[0].bodyExact.lora_scale_1]),
  [["h3-saved", 0.8], ["h3-blank", undefined], ["h3-unsupported", undefined]]);
for (const type of video.types) for (const source of ["saved", "wired", "override"]) {
  assert.deepEqual(catalog.filter(c => c.name.startsWith(type + "-" + source))
    .map(c => c.expect.requests[0].bodyExact.seconds), ["2", "4", "6"]);
}

// Every reviewed model must reach the mock once per path, including the
// last batch when the catalog size is not a multiple of the batch size.
{
  const all = chatRequests();
  const ids = [
    ...Object.keys(JSON.parse(readFileSync(fromHere("./executors/model-index.json"))).chat),
    ...Object.keys(JSON.parse(readFileSync(fromHere("./executors/chat-legacy.json")))),
  ].sort();
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(all.models, ids.length);
  assert.equal(all.requests, ids.length * 9);
  for (const mode of ["saved", "override", "temperature-wire", "model-wire", "default",
    "tokens-saved", "tokens-override", "tokens-wire", "tokens-zero"]) {
    const batches = all.cases.filter(c => c.name.startsWith(mode + "-"));
    assert.equal(batches.length, Math.ceil(ids.length / 16));
    assert.deepEqual(batches.flatMap(c => c.expect.requests.map(r => r.bodyExact.model)), ids);
    for (const { expect, graph, settings } of batches) {
      assert.equal(expect.costUsd, expect.requests.length / 100);
      for (const [i, { bodyExact }] of expect.requests.entries()) {
        const id = "ask" + i, node = graph.nodes.find(n => n.id === id);
        const cap = { "tokens-saved": 33, "tokens-override": 41, "tokens-wire": 47 }[mode];
        assert.deepEqual(Object.keys(bodyExact).filter(k => /token/i.test(k)), cap ? ["max_tokens"] : []);
        assert.equal(bodyExact.max_tokens, cap);
        if (mode.startsWith("tokens-")) {
          assert.equal(node.fields.maxTokens, mode === "tokens-zero" ? "0" : "33.75");
          assert.equal(settings?.[id + ".maxTokens"], mode === "tokens-override" ? "41" : undefined);
          const edge = graph.links.find(l => l.to.node === id && l.to.port === "maxTokens");
          assert.equal(!!edge, mode === "tokens-wire");
          if (edge) assert.equal(graph.nodes.find(n => n.id === edge.from.node).fields.text, "47");
        }
      }
    }
  }
  const declared = temperature => ({ sampling_parameters: { status: "declared", scope: "automatic_routes",
    supported_parameters: ["temperature"], constraints: { temperature } } });
  const cap = declared({ maximum: 1 });
  const provider = { sampling_parameters: { status: "partial", providers: { blue: cap.sampling_parameters } } };
  const rows = { limited: cap, floor: declared({ minimum: 1.1 }), exact: declared({ minimum: 0, maximum: 0 }),
    provider, "openai/gpt-5-mini": cap, "openai/gpt-5.2-chat": cap, "google/gemini-4-carbon": cap };
  const { cases: [saved, override, wired, switched, defaults, ...budgets] } = chatRequests(rows);
  for (const c of budgets) {
    assert.deepEqual(c.expect.requests.map(r => r.bodyExact.temperature), defaults.expect.requests.map(r => r.bodyExact.temperature));
    assert.deepEqual(c.expect.warnings, []);
  }
  assert.equal(saved.graph.nodes[0].fields.temperature, "2");
  assert.equal(override.settings["ask0.temperature"], "2");
  assert.equal(wired.graph.links[0].to.port, "temperature");
  assert.equal(wired.graph.nodes[0].fields.text, "2");
  assert.equal(switched.graph.links[0].to.port, "model");
  assert.equal(switched.graph.nodes[0].fields.text, "limited");
  assert.notEqual(switched.graph.nodes[1].fields.model, "limited");
  const failures = Object.freeze([
    { at: "requests[0].body.temperature", expected: 1, actual: 2 }, { at: "outputs.ask1" },
    { at: "requests[6]" }, { at: "costUsd" }, { at: "outputs.ask2x" }, { at: "requests[7].body" },
  ].map(Object.freeze));
  assert.deepEqual(labelChatFailures(switched, failures), [
    { ...failures[0], model: "limited" }, { ...failures[1], model: "floor" },
    { ...failures[2], model: "google/gemini-4-carbon" }, ...failures.slice(3),
  ]);
  assert.ok(failures.every(failure => !Object.hasOwn(failure, "model")));
  assert.equal(labelChatFailures(switched, "timeout"), "timeout");
  assert.deepEqual(labelChatFailures(undefined, failures), failures);
  assert.equal(defaults.graph.nodes[0].fields.temperature, undefined);
  assert.deepEqual(saved.catalog.chat[3].sampling_parameters.providers, [{ provider: "blue", ...cap.sampling_parameters }]);
  assert.ok(provider.sampling_parameters.providers.blue);
  for (const c of [saved, override, wired, switched, defaults]) {
    const bodies = c.expect.requests.map(r => r.bodyExact);
    const expected = c === defaults ? [0.8, 1.1, 0, 0.8, 0.8, 0.8] :
      [1, 2, 0, 2, c === wired || c === switched ? 0.8 : 2, 1];
    assert.deepEqual(bodies.slice(0, -1).map(b => b.temperature), expected, c.name);
    assert.equal(Object.hasOwn(bodies.at(-1), "temperature"), false, c.name);
    assert.deepEqual(c.expect.warnings, c === wired || c === defaults ? [] :
      ["ask0", "ask2", "ask5"].map(nodeId => ({ nodeId, code: "setting-dropped" })));
  }
  assert.throws(() => chatRequests({}), /No reviewed chat models/);
  assert.throws(() => chatRequests({ "bad{model}": {} }), /bad\{model\}/);
  for (const row of [null, { sampling_parameters: [] }, { sampling_parameters: { providers: "bad" } },
    { sampling_parameters: { ...cap.sampling_parameters, supported_parameters: "temperature" } },
    declared("bad"), declared({ minimum: null }),
    declared({ maximum: 3 }), declared({ minimum: 1, maximum: 0.5 })]) {
    assert.throws(() => chatRequests({ wrong: row }), /wrong/);
  }
}
const entry = { id: "job", problems: [], case: {
  routes: [{ path: "^/api/job$", json: { state: { code: "done" } } }],
  expect: { requests: [{ path: "/api/job", method: "POST", bodyExact: { picture: { $media: "image/png", width: 20 } } }] },
} };
const track = rows => inventory(rows, () => assert.fail("malformed fixture"));
const scalar = structuredClone(entry);
scalar.case.expect.requests[0].bodyExact.picture.width = "20";
assert.deepEqual(track([entry]).http, track([scalar]).http);
assert.notEqual(track([entry]).cases.job, track([scalar]).cases.job);
scalar.case = { ...entry.case, note: "wording only", serial: true, killAfterMs: 10 };
assert.deepEqual(track([entry]), track([scalar]));
assert.ok(issues(check => inventory([entry, entry], check)).length);
assert.deepEqual(track([entry]).http["/api/job"], { method: ["POST"], request: ["picture"], reply: ["state", "state.code"] });
const changed = structuredClone(entry);
changed.case.routes[0].turns = [{ headers: { "retry-after": 3 }, events: [{ progress: 50 }], status: 202 }];
changed.case.expect.errors = { $unordered: [{ code: "http" }] };
changed.case.then = { warnings: [{ code: "download" }], forbidden: [{ path: "/api/job", auth: true }] };
const index = track([changed]);
assert.deepEqual(index.groups, { job: 1 });
assert.deepEqual(index.failures, ["http"]);
assert.deepEqual(index.warnings, ["download"]);
assert.deepEqual(index.http["/api/job"].replyHeaders, ["retry-after"]);
assert.ok(index.http["/api/job"].reply.includes("event[].progress"));
assert.deepEqual(index.http["/api/job"].forbidden, ["auth", "path"]);
assert.deepEqual(index.http["/api/job"].status, [202]);
assert.ok(issues(check => inventory([{ id: "bad", problems: ["bad case"] }], check)).length);
for (let i = 1; i <= maxFrames; i++) assert.ok(ports.outputs.vframes.includes("frame" + i));
for (let i = 1; i <= 99; i++) assert.ok(ports.outputs.image.includes("picture" + i));
assert.ok(cases.find(p => p.name === "options-wired").graph.links.some(l => l.to.port === "image2"));
assert.ok(cases.some(p => p.warnings.length && p.graph.links.some(l => l.from.port === "frame" + (maxFrames + 1))));
const wired = { name: "incoming-0", graph: { nodes: [{ id: "x", type: "text" }, { id: "y", type: "choice" }],
  links: [{ from: { node: "x", port: "text" }, to: { node: "y", port: "selected" } }] } };
const exposed = { inputs: [{ nodeId: "y", field: "selected" }], settings: [], outputs: [{ nodeId: "x" }] };
assert.deepEqual(issues(check => wireEffects(spec, wired, exposed, check)).map(d => d.path), ["output.x", "input.y.selected"]);
assert.deepEqual(issues(check => wireEffects(spec, wired, { inputs: [], settings: [], outputs: [] }, check)), []);
const probe = { name: "options-0", graph: { nodes: [{ id: "r", type: "resize", fields: { focusX: 0 } }] }, warnings: [] };
const report = { contract: 1, nodes: [{ id: "r", type: "resize" }], outputs: [], warnings: [], settings: [{ key: "r.focusX", def: 0 }] };
assert.deepEqual(issues(check => inspectContract(spec, site, probe, report, check)), []);
report.settings[0].def = 50;
assert.equal(issues(check => inspectContract(spec, site, probe, report, check))[0].path, "settings.r.focusX");

const mock = { exit: 0, report: { outputs: { pic: { file: "pic.png", url: null, mime: "image/png" } },
  errors: [], gated: [], warnings: [], nodes: { n: { ms: 123, status: "done" } } } };
const folded = resultShape(mock, "py", "image", (key, a, b) => assert.deepEqual(b, a, key));
assert.deepEqual(folded.report.outputs, { pic: "pic.png" });
assert.deepEqual(folded.report.nodes.n, { status: "done" });
delete mock.report.outputs.pic.mime;
assert.ok(issues(check => resultShape(mock, "py", "image", check)).length);
for (const name of ["inputs", "outputs", "settings-local", "settings-paid"]) {
  const field = name.split("-")[0];
  const entry = { id: "interface/node-table#" + name, case: {
    graph: { nodes: [{ id: "v", type: "game" }] }, command: "inspect", expect: { report: { [field]: [{ key: "v.name" }] } },
  } };
  assert.deepEqual(basicCases([entry]), [entry]);
  assert.deepEqual(replayCases(spec, [entry]).cases, []);
  entry.case.command = "run";
  assert.throws(() => basicCases([entry]), /node table in inspect mode/);
  entry.case.command = "inspect";
  entry.case.expect.report[field] = [];
  assert.throws(() => basicCases([entry]), /node table in inspect mode/);
}
// An unavailable browser in one CLI must not look like three deleted
// protocols. Keep comparing the requests that the other CLIs actually sent.
const sampleRun = path => ({ status: "pass", detail: {
  exit: 0, requests: [{ method: "POST", path, headers: {} }],
  report: { nodes: {}, outputs: {}, errors: [], warnings: [], gated: [] },
} });
const missingRun = { status: "fail", failures: [{ at: "startup" }] };
const exampleCase = results => ({
  commands: ["js", "py", "rs"].map(name => ({ name })), coverage: { js: {}, py: {}, rs: {} },
  cases: [{ id: "example", results }],
});
{
  const sent = { method: "POST", path: "/api/generate-video", auth: true, headers: {}, body: { model: "magixx" } };
  const poll = { method: "GET", path: "/api/video/status?requestId=run-1", auth: true, headers: {} };
  const download = { method: "GET", path: "/v.mp4", auth: false, origin: "other", headers: {} };
  const id = "jobs/video-magixx#mixed-reference-request";
  const job = requests => {
    const cli = sampleRun(sent.path);
    cli.detail.requests = requests;
    return cli;
  };
  const serial = [sent, poll, download, sent, poll, download];
  async function compare(requests, name = id, reference = serial) {
    const run = exampleCase({ js: job(reference), py: job(requests), rs: job(reference) }), changes = [];
    run.cases[0].id = name;
    await protocols(run, { nodes: {} }, undefined, (k, a, b) => differences(k, a, b, changes), [name]);
    return changes.map(c => c.path);
  }
  assert.deepEqual(await compare([sent, sent, poll, poll, download, download]), []);
  assert.deepEqual(await compare([sent, poll, sent, download, poll, download]), []);
  const lookup = { method: "GET", path: "/api/v1/video-models", auth: false, headers: {} };
  const discovery = "jobs/video-magixx#discover-canonical";
  const fetched = [lookup, ...serial];
  assert.deepEqual(await compare(fetched, discovery, fetched), []);
  // Compare three equally bad traces. Neither agreement nor sorting may hide a wrong ID or a late lookup.
  for (const requests of [serial, [sent, lookup, ...serial.slice(1)], [lookup, ...fetched],
    [{ ...lookup, auth: true }, ...serial], [lookup, { ...sent, body: { model: "wavespeed-ai/magixx" } }, ...serial.slice(1)]]) {
    const errors = await compare(requests, discovery, requests);
    for (const cmd of ["js", "py", "rs"]) assert(errors.includes(cmd + "." + discovery + ".sequence"));
  }
  const similar = "jobs/video-magixx#similar-id";
  const own = [{ ...sent, body: { model: "other/magixx" } }, poll, download];
  assert.deepEqual(await compare(own, similar, own), []);
  assert((await compare([sent, poll, download], similar, own)).includes("py." + similar + ".sequence"));
  const writerCase = "jobs/video-magixx#writer-selects-model";
  const switched = "jobs/video-magixx#model-override-precedence";
  const dusk = { ...sent, body: { model: "pixverse-v7", prompt: "Dusk" } };
  const tide = { ...sent, body: { model: "v/steady", prompt: "Tide", seed: 17 } };
  const clouds = { ...sent, body: { model: "other/magixx", prompt: "Clouds" } };
  const allJobs = (...submissions) => submissions.flatMap(post => [post, poll, download]);
  assert.deepEqual(await compare(allJobs(tide, clouds, dusk), switched, allJobs(dusk, tide, clouds)), []);
  for (const wrong of [clouds, { ...sent, body: { prompt: "Dusk", model: "magixx" } }]) {
    const duplicate = allJobs(tide, clouds, wrong);
    const errors = await compare(duplicate, switched, duplicate);
    for (const cmd of ["js", "py", "rs"]) assert(errors.includes(cmd + "." + switched + ".sequence"));
  }
  const writer = { ...sent, path: "/api/v1/chat/completions", body: { model: "chat" } };
  const ordered = [lookup, writer, sent, poll, download];
  assert.deepEqual(await compare(ordered, writerCase, ordered), []);
  for (const requests of [[writer, lookup, sent, poll, download], [lookup, sent, writer, poll, download],
    [lookup, writer, writer, sent, poll, download], [lookup, writer, sent, download, poll],
    [lookup, { ...writer, auth: false }, sent, poll, download], [lookup, writer, ...own]]) {
    const errors = await compare(requests, writerCase, requests);
    for (const cmd of ["js", "py", "rs"]) assert(errors.includes(cmd + "." + writerCase + ".sequence"));
  }
  for (const suffix of ["missing-listing", "missing-before-options"]) {
    const name = "jobs/video-magixx#" + suffix;
    for (const bad of [[], [lookup, lookup], [lookup, ...serial], [{ ...lookup, auth: true }]]) {
      assert((await compare(bad, name, bad)).includes("js." + name + ".sequence"));
    }
  }
  for (const invalid of [[poll, sent, download], [sent, download, poll], [sent, poll], [sent, poll, download, download],
    [sent, poll, { ...download, auth: true }], [sent, { ...poll, path: "/api/video/status?requestId=other" }, download]]) {
    assert((await compare([...invalid, sent, poll, download])).includes("py." + id + ".sequence"));
  }
}
{
  const sent = sampleRun("/api/v1/audio/transcriptions");
  const file = { formFile: true, filename: "clip.wav", mime: "audio/wav", bytes: Buffer.from([0, 128, 255]).toJSON() };
  sent.detail.requests[0].form = { file: [file, file], note: "text", model: "one" };
  sent.detail.requests.push({ method: "POST", path: "/echo", headers: {}, body: file });
  const py = structuredClone(sent), changed = py.detail.requests[0].form.file;
  changed[1] = structuredClone(file);
  changed[1].bytes.data[1]++;
  const run = exampleCase({ js: sent, py, rs: sent }), changes = [];
  const trace = await protocols(run, { nodes: {} }, undefined, (k, a, b) => differences(k, a, b, changes), ["example"]);
  const [upload, echo] = trace.example.requests;
  const bytes = { type: "Buffer", length: 3, sha256: createHash("sha256").update(Buffer.from([0, 128, 255])).digest("hex") };
  assert.deepEqual(upload.form, { model: "one", note: "text", file: [{ ...file, bytes }, { ...file, bytes }] });
  assert.deepEqual(echo.body, file);
  assert.deepEqual(file.bytes.data, [0, 128, 255]);
  assert.deepEqual(changes.map(c => c.path), ["py.example.requests[0].form.file[1].bytes.sha256"]);
  for (const bad of [-1, 256, 0.25, "1", null]) {
    changed[1].bytes.data[0] = bad;
    await assert.rejects(protocols(run, { nodes: {} }, undefined, () => {}, ["example"]), /Invalid multipart/);
  }
}
{
  const id = "provider/motion-answers#answers-with-small-mistakes";
  const graph = { nodes: ["a", "b"].map(id => ({ id, type: "motiondirector",
    fields: { prompt: "edit " + id, model: "m", plan: "{}" } })), links: [] };
  const errors = [{ nodeId: "b", name: "Bad", code: "empty-result" }];
  const expect = { exit: 1, runError: "empty-result", requestCount: 2, errors, statuses: { a: "done", b: "error" } };
  const entry = { id, case: { graph, expect } };
  const replay = replayCases(spec, basicCases([entry]));
  assert.equal(replay.inputs, 2);
  assert.equal(replay.settings, 4);
  assert.deepEqual(replay.cases[0].expect, expect);
  assert.deepEqual(replayCases(spec, [{ ...entry, id: id + "-other" }]).cases, []);
  for (const change of [{ graph: { ...graph, links: [{}] } }, { expect: { ...expect, requestCount: 1 } },
    { expect: { ...expect, statuses: { a: "done", b: "done" } } },
    { expect: { ...expect, errors: [] } }, { expect: { ...expect, statuses: { a: "error", b: "error" } } }]) {
    assert.throws(() => basicCases([{ id, case: { graph, expect, ...change } }]), /Motion director/);
  }

  const sent = sampleRun("/api/v1/chat/completions");
  sent.detail.exit = 1;
  Object.assign(sent.detail.report, { outputs: { Plan: "{}", Bad: null }, errors });
  sent.detail.requests = graph.nodes.map(({ fields }) => ({ ...sent.detail.requests[0],
    body: { temperature: 0, messages: [{ role: "user", content: fields.prompt }] } }));
  async function compare(edit, name = id) {
    const py = structuredClone(sent);
    edit(py.detail.requests);
    const run = exampleCase({ js: sent, py, rs: sent }), changes = [];
    run.cases[0].id = name;
    await protocols(run, { nodes: {} }, undefined, (k, a, b) => differences(k, a, b, changes), [name]);
    return changes.map(c => c.path);
  }
  const reverse = requests => requests.reverse();
  assert.deepEqual(await compare(reverse), []);
  assert.ok((await compare(reverse, "media/game#parts")).length);
  for (const name of ["provider/speech-bytes#saved", "provider/speech-options#fetch-format"]) {
    assert.ok((await compare(reverse, name)).length, name);
  }
  for (const name of ["provider/speech-limits#numeric-speed", "provider/speech-options#format-defaults",
    "provider/speech-options#wav-only", "provider/speech-options#saved-speed",
    "provider/speech-options#effective-instructions", "provider/speech-options#prompt-key"]) {
    const nodes = ["a", "b"].map(id => ({ id, type: "tts", fields: { model: id } }));
    const requests = nodes.map(({ id }) => ({ method: "POST", path: "/api/v1/audio/speech", auth: true, bodyExact: { model: id } }));
    const fixture = { graph: { nodes, links: [] }, expect: { requests } };
    const select = c => basicCases([{ id: name, case: c }]);
    assert.equal(select(fixture).length, 1);
    for (const change of [c => c.graph.links.push({}), c => c.expect.ordered = true, c => c.expect.requests.pop(),
      c => c.expect.requests[0].path = "/different", c => c.expect.requests[0].bodyExact.model = "b"]) {
      const changed = structuredClone(fixture);
      change(changed);
      assert.throws(() => select(changed), /independent Speech/);
    }
    assert.deepEqual(await compare(reverse, name), []);
    assert.ok((await compare(r => r.push(r[0]), name)).length);
    assert.ok((await compare(r => r[0].body.extra = true, name)).length);
  }
  for (const edit of [r => r.pop(), r => r.push(r[0]), r => { r[1] = r[0]; },
    r => { r[0].body.temperature = 1; }, r => { r[0].body.messages[0].content += "!"; }]) {
    assert.ok((await compare(edit)).some(path => path.startsWith("py." + id + ".requests[")));
  }
  for (const outputs of [{ Plan: "{}" }, { Plan: "{}", Bad: "old plan" }]) {
    const changed = structuredClone(sent.detail);
    changed.report.outputs = outputs;
    assert.equal(issues(check => resultShape(changed, "js", id, check))[0].path, "outputs.Bad");
  }
}
{
  const fixture = { name: "example", graph: { nodes: [{ id: "input", type: "text" }, { id: "movie", type: "tvideo" }] } };
  const cli = sampleRun("/api/generate-video");
  cli.detail.report.nodes = { input: { status: "done" }, movie: { status: "done" } };
  const run = exampleCase({ js: cli, py: structuredClone(cli), rs: structuredClone(cli) });
  for (const { name } of run.commands) run.coverage[name] = { text: "example", tvideo: "example", llm: null };
  const round = { cases: [fixture], cmds: run.commands, suffix: "" };
  const verify = (result, batch = round) => issues(check => checkBasicCoverage(batch, result, check)).map(d => d.path);
  assert.deepEqual(verify(run), []);
  for (const change of [
    r => { r.status = "fail"; }, r => { r.detail.exit = 1; }, r => { delete r.detail.report; },
    r => { r.detail.report.nodes.movie.status = "skipped"; }, r => { delete r.detail.report.nodes.movie; },
  ]) {
    const changed = structuredClone(run);
    change(changed.cases[0].results.py);
    assert.ok(verify(changed).includes("py.example.coverage.tvideo"));
  }
  const wrong = structuredClone(run);
  Object.assign(wrong.coverage.rs, { llm: "example", tvideo: "gone" });
  assert.deepEqual(verify(wrong).sort(), ["rs.example.coverage.llm", "rs.gone.coverage.tvideo"]);
  assert.ok(verify(run, { ...round, cases: [{ ...fixture, command: "inspect" }] }).includes("js.example.coverage.text"));
  const onlyJS = { ...round, suffix: "@js", cmds: [run.commands[0]] };
  assert.ok(verify(run, onlyJS).includes("coverage.commands@js"));
  assert.deepEqual(verify({ ...run, coverage: { js: run.coverage.js } }, onlyJS), []);
}
// A verified request can fail before training. It earns no execution credit.
{
  const chat = sampleRun("/api/v1/chat/completions");
  const { detail } = chat;
  detail.exit = 1;
  Object.assign(detail.report, { nodes: { t: { status: "error" } }, outputs: { Floor: null }, costUsd: 0.01,
    costExact: true, runError: { code: "empty-result" } });
  Object.assign(detail.requests[0], { auth: true, body: { model: "m", temperature: 0.8, stream: true,
    stream_options: { include_usage: true }, reasoning_effort: "low",
    messages: [{ role: "system", content: "a small neural network" }, { role: "user", content: "BRIEF\nstone floors" }] } });
  async function checkTrace(id, cli) {
    const run = exampleCase({ js: cli, py: cli, rs: cli }), changes = [];
    run.cases[0].id = id;
    const nodes = id === noExamples ? { trainnet: { runs: "network" } } : {};
    await protocols(run, { nodes }, undefined, (k, a, b) => differences(k, a, b, changes), [id]);
    assert.deepEqual(mockCoverage(run), { js: {}, py: {}, rs: {} });
    return changes.map(c => c.path);
  }
  assert.deepEqual(await checkTrace(noExamples, chat), []);
  for (const alter of [
    d => { d.requests.length = 0; }, d => { d.requests[0].auth = false; }, d => { d.requests[0].body.reasoning_effort = "high"; },
    d => { d.requests[0].body.messages[1].content = "other"; }, d => { d.report.nodes.t.status = "done"; },
    d => { d.report.runError.code = "http"; }, d => { d.report.outputs.Floor = "weights"; },
  ]) {
    const changed = structuredClone(chat);
    alter(changed.detail);
    assert.deepEqual(await checkTrace(noExamples, changed), ["js.trainnetRequest", "py.trainnetRequest", "rs.trainnetRequest"]);
  }
  assert.ok((await checkTrace(badNetwork, chat)).some(k => k.includes(".requests")));
  const game = structuredClone(chat);
  const messages = game.detail.requests[0].body.messages;
  messages[1].content = 'kitNetwork.trained: "Tide" kitNetwork.trained2: "Dune" kitNetwork.trained3: "Reef"';
  assert.ok((await checkTrace(trainedGame, game)).some(k => k.includes(".trainedPorts")));
  messages[1].content += ' kitNetwork.trained4: "Gale"';
  assert.deepEqual(await checkTrace(trainedGame, game), []);
  for (const content of ["AAAAAAAA", "private-slope-recipe"]) {
    messages[0].content = content;
    assert.ok((await checkTrace(trainedGame, game)).some(k => k.endsWith(".networkData")));
  }
}
{
  const failedFit = sampleRun("/api/v1/chat/completions");
  Object.assign(failedFit.detail.report, { nodes: { r: { status: "error" } }, runError: { code: "http" } });
  const run = exampleCase({ js: failedFit, py: structuredClone(failedFit), rs: missingRun });
  run.cases[0].id = faceRequest;
  run.cases[0].results.py.detail.requests = [];
  assert.deepEqual(mockCoverage(run), { js: { facerig: faceRequest }, py: {}, rs: {} });
  assert.deepEqual(run.coverage.js, {});
  failedFit.detail.report.runError.code = "other";
  assert.deepEqual(mockCoverage(run).js, {});
}
for (const failed of ["js", "py", "rs"]) {
  const group = { js: sampleRun("/chat"), py: sampleRun("/chat"), rs: sampleRun("/chat"), [failed]: missingRun };
  const changed = failed === "rs" ? "py" : "rs";
  group[changed] = sampleRun("/new");
  const run = exampleCase(group), differencesSeen = [];
  assert.ok(issues(check => checkRuns(run, false, check)).length);
  const traces = await protocols(run, { nodes: {} }, undefined,
    (k, a, b) => differences(k, a, b, differencesSeen), ["example"]);
  assert.equal(traces.example?.requests[0].path, "/chat");
  assert.deepEqual(differencesSeen.map(row => row.path), [changed + ".example.requests[0].path"]);
}
const failedCase = exampleCase({ js: missingRun, py: missingRun, rs: missingRun });
const absent = await protocols(failedCase, { nodes: {} }, undefined, () => {}, ["example"]);
const oldTraces = { example: "unobserved", removed: "no longer in selection" };
assert.equal(issues(check => checkRuns(failedCase, false, check)).length, 3);
assert.deepEqual(differences("traces", comparableTraces(oldTraces, failedCase.cases), absent)
  .map(({ path, change }) => [path, change]), [["traces.removed", "removed"]]);
assert.equal(oldTraces.example, "unobserved");
{
  // A total failure already has a diagnostic per CLI. A single passing
  // CLI, even in a restricted round, obliges us to keep the whole trace.
  const verify = (cases, traces) => issues(check => checkTraceIds(cases, traces, check));
  assert.deepEqual(verify(failedCase.cases, absent), []);
  assert.ok(verify(failedCase.cases, { example: { requests: [] } }).length);
  const observed = { [noExamples]: saved.protocols[noExamples], [badNetwork]: saved.protocols[badNetwork] };
  const cases = Object.keys(observed).map(id => ({ id, results: { js: missingRun, py: { status: "pass" }, rs: missingRun } }));
  assert.deepEqual(verify(cases, observed), []);
  assert.equal(traceEvidence(observed)[noExamples].requests, 1);
  assert.equal(traceEvidence(observed)[badNetwork].requests, 0);
  for (const id of Object.keys(observed)) {
    const dropped = { ...observed };
    delete dropped[id];
    assert.equal(Object.hasOwn(traceEvidence(dropped), id), false);
    assert.deepEqual(verify(cases, dropped), [{ path: "traceIds", change: "removed", before: id, after: undefined }]);
    assert.deepEqual(differences("traces", comparableTraces(observed, cases), dropped)
      .map(row => row.path), ["traces." + id]);
  }
}
{
  const trace = { requests: [{ body: { z: 1, a: "private" } }, { path: "/second" }], report: { outputs: { text: "ok" } }, exit: 0 };
  const reordered = { exit: 0, report: trace.report, requests: [{ body: { a: "private", z: 1 } }, { path: "/second" }] };
  const expected = { requests: 2, sha256: createHash("sha256").update(JSON.stringify(reordered)).digest("hex") };
  assert.deepEqual(traceEvidence({ example: trace }), { example: expected });
  assert.deepEqual(traceEvidence({ example: reordered }), { example: expected });
  assert.throws(() => traceEvidence({ example: { report: {} } }), /Missing request list/);
  for (const alter of [
    t => { t.report.outputs.text = "changed"; }, t => { t.exit = 1; },
    t => { t.requests[0].body.a = "changed"; }, t => { t.requests.reverse(); },
  ]) {
    const changed = structuredClone(trace);
    alter(changed);
    assert.notEqual(traceEvidence({ example: changed }).example.sha256, expected.sha256);
  }
}
const refusal = (outputs, id = "interface/choice-wires#selection-cli") => issues(check => resultShape({ exit: 1, report: {
  outputs, nodes: {}, errors: [], gated: [], warnings: [], runError: { code: "wired" },
} }, "py", id, check));
assert.deepEqual(refusal({ Pick: null }), []);
assert.ok(refusal({}).length && refusal({ Pick: "made" }).length && refusal({ Other: null }).length);
for (const [id, out, code = "unsupported-model-input", second] of [
  ["provider/qwen-speech#too-wide", "Voice"],
  ["provider/qwen-speech#missing-prompt", "Voice", "missing-input"],
  ["provider/qwen-transcribe#no-times", "Words", "invalid-setting"],
  ["provider/qwen-preflight#wired-times", "Words", "invalid-setting", "Title"],
  ["provider/speech-options#long-override", "Speech", "invalid-setting", "Title"],
  ["provider/speech-bytes#too-many", "Voice", "unsupported-model-input", "Title"],
  ["provider/speech-limits#numeric-instructions", "Voice", "invalid-setting", "Title"],
  ["provider/speech-limits#numeric-bytes", "Voice", "unsupported-model-input", "Title"],
  ["provider/llm-media#catalog-no-audio", "Out"],
  ["provider/llm-video#catalog-no-video", "Out"],
  ["provider/edit#catalog-max-input", "Out"],
  ["run/preflight-inputs#wires-in-another-order", "Edit"],
  ["run/preflight-model#wired-model-that-cannot-see", "Broken"],
]) {
  const graph = { nodes: [{ id: "n", type: "llm" }] };
  const expect = { exit: 1, refused: "n", runError: code };
  const test = (overrides, command) => basicCases([{ id, case: { graph, command, expect: { ...expect, ...overrides } } }]);
  assert.equal(test({}).length, 1);
  assert.equal(test({ runError: { code: expect.runError } }).length, 1);
  for (const change of [{ exit: 0 }, { refused: true }, { refused: undefined }, { refused: "other" }, { runError: "http" }]) {
    assert.throws(() => test(change), /before any provider request/);
  }
  assert.throws(() => test({}, "inspect"), /before any provider request/);
  const expected = { [out]: null, ...(second && { [second]: null }) };
  assert.deepEqual(refusal(expected, id), []);
  if (second) assert.ok(refusal({ [out]: null }, id).length);
  for (const outputs of [{}, { ...expected, [out]: "sent" }, { ...expected, other: null }]) assert.ok(refusal(outputs, id).length);
}
// SPEC-report requires the exact output keys, each null, on Python refusals.
// Do not hide a real output, a missing key or a new case in the same file.
const repairOutputs = (name, outputs, check) => resultShape({ exit: 1, report: {
  outputs, nodes: {}, errors: [], gated: [], warnings: [], runError: { code: "invalid-setting" },
} }, "py", "interface/setting-repair#" + name, check).report.outputs;
for (const name of ["bad-replacement", ...["list", "object", "switch"].flatMap(s => [s + "-as-text", s + "-as-json"])]) {
  assert.deepEqual(repairOutputs(name, { LLM: null }, (key, a, b) => assert.deepEqual(b, a, key)), {});
  for (const bad of [{}, { LLM: "made" }, { LLM: null, Other: null }]) {
    assert.ok(issues(check => repairOutputs(name, bad, check)).length);
  }
}
assert.deepEqual(repairOutputs("unreviewed", { LLM: null }, assert.fail), { LLM: null });
const decoder = async () => ({ w: 1, h: 1, rgba: Buffer.from([20, 40, 60, 255]) });
assert.deepEqual(await payload("data:image/png;base64,AQ==", decoder), await payload("data:image/png;base64,Ag==", decoder));
assert.notDeepEqual(await payload("data:image/png;base64,AQ==", decoder), await payload("data:audio/wav;base64,AQ==", decoder));

// Caption pixels must match the local browser. A one-channel edit to
// either rendered model must still change the persisted trace.
for (const [id, layout] of Object.entries(surveys)) {
  const { width, height, request, captions } = layout;
  const sheet = { width, height, data: Buffer.alloc(width * height * 4) };
  const exact = (k, a, b) => assert.deepEqual(b, a, k);
  const dot = (x, y) => 4 * (y * width + x);
  for (const [, x, y] of captions) sheet.data[dot(x + 10, y + 14)] = 255;
  const first = surveySignature(layout, sheet, sheet.data, exact);
  const other = structuredClone(sheet);
  other.data[dot(13, 14)] = 255;
  assert.deepEqual(first, surveySignature(layout, other, other.data, exact));
  assert.equal(issues(check => surveySignature(layout, other, sheet.data, check))[0].path, "label." + captions[0][0]);
  if (layout.ruler) {
    const changed = structuredClone(sheet);
    changed.data[dot(captions[1][1] + 12, Math.round(layout.ruler[3][1]))] = 255;
    assert.equal(issues(check => surveySignature(layout, changed, sheet.data, check))[0].path, "ruler.+X.30");
    assert.deepEqual(first, surveySignature(layout, changed, changed.data, exact));
    // A grid line past a two-digit mark, the start of the 0% line and the lower margin.
    for (const [x, y] of [[350, 190], [28, 328], [12, 344]]) {
      const grid = structuredClone(sheet);
      grid.data[dot(x, y)]++;
      assert.notDeepEqual(first, surveySignature(layout, grid, sheet.data, exact));
    }
  }
  assert.equal(issues(check => surveySignature(layout, { ...sheet, width: width - 1 }, sheet.data, check))[0].path, "dimensions.width");
  other.data[dot(365, 170)]++;
  assert.notDeepEqual(first, surveySignature(layout, other, other.data, exact));

  const url = "data:image/jpeg;base64,/9j/AQ==";
  const sent = value => {
    const r = sampleRun("/chat");
    if (request === 1) r.detail.requests.unshift({ method: "POST", path: "/build", headers: {} });
    r.detail.requests[request].body = { messages: [{}, { content: [{}, { image_url: { url: value } }] }] };
    return r;
  };
  const run = exampleCase({ js: sent(url), py: sent(url.replace("AQ", "Ag")), rs: sent(url) });
  run.cases[0].id = id;
  const mismatches = [];
  const traces = await protocols(run, { nodes: {} }, undefined, (k, a, b) => differences(k, a, b, mismatches), [id]);
  assert.deepEqual(mismatches.map(row => row.path), ["py." + id + ".requests[" + request + "].body.messages[1].content[1].image_url.url.sha256"]);
  await verifySurveys(run, traces, { [id]: url }, async () => sheet, exact);
  assert.deepEqual(traces[id].requests[request].body.messages[1].content[1].image_url.url, first);
  run.cases[0].results.js = sent("data:image/jpeg;base64,AAAA");
  const invalid = [];
  await verifySurveys(run, traces, { [id]: url }, async () => sheet, (k, a, b) => differences(k, a, b, invalid));
  assert.equal(invalid[0].path, id + ".jpeg");
}

// Game sends two contact sheets. The second must show the actual repair,
// including the moving hero and visible goal, regardless of caption font.
{
  const id = "media/game#parts", width = 1560, height = 951;
  const before = { width, height, data: Buffer.alloc(width * height * 4, 17) };
  const paint = (sheet, tile, x, y, rgb) =>
    sheet.data.set(rgb, 4 * ((Math.floor(tile / 3) * 317 + y) * width + tile % 3 * 520 + x));
  const colors = [[190, 50, 50], [190, 190, 50], [50, 190, 50], [50, 190, 190], [50, 50, 190], [190, 50, 190]];
  for (const [i, rgb] of colors.entries()) {
    for (let t = 0; t < 7; t++) for (let y = 70; y < 300; y++) paint(before, t, 13 + i * 86, y, rgb);
    paint(before, 7, 69 + i * 75, 108, rgb);
    paint(before, 7, 66 + i * 75, 182, [255, 170, 51]);
  }
  const after = structuredClone(before), hero = [255, 170, 51];
  paint(before, 2, 98, 158, hero);
  paint(after, 2, 152, 158, hero);
  paint(after, 5, 432, 158, hero);
  for (let t = 0; t < 7; t++) for (let y = 130; y < 200; y++) paint(after, t, 435, y, [255, 255, 255]);
  const sent = url => ({ body: { messages: [{}, { content: [{}, { image_url: { url } }] }] } });
  const response = sampleRun("/chat"), prefix = "data:image/jpeg;base64,/9j/";
  response.detail.requests = [{}, sent(prefix + "AQ=="), {}, sent(prefix + "Ag==")];
  const run = exampleCase({ js: response });
  run.cases[0].id = id;
  async function verify(second, request = sent(prefix + "Ag==")) {
    response.detail.requests[3] = request;
    const traces = { [id]: structuredClone(response.detail) }, faults = [];
    await verifyGameRepairs(run, traces, bytes => bytes.at(-1) === 1 ? before : second,
      (k, a, b) => differences(k, a, b, faults));
    return faults.map(f => f.path.replace(id + ".requests[3].", ""));
  }
  assert.deepEqual(await verify(after), []);
  assert.deepEqual(await verify(after, {}), ["jpeg"]);
  for (const value of ["data:image/jpeg;base64,AAAA", [prefix + "Ag=="], prefix + "Ag==="]) {
    assert.deepEqual(await verify(after, sent(value)), ["jpeg"]);
  }
  assert.deepEqual(await verify({ ...after, width: 1 }), ["dimensions"]);
  assert.ok((await verify(before)).includes("play.won"));
  paint(after, 5, 432, 158, [0, 0, 0]);
  assert.deepEqual(await verify(after), ["play.won"]);
  paint(after, 6, 13, 84, [0, 0, 0]);
  assert.deepEqual(await verify(after), ["colors.6", "play.won"]);
}

const partial = { commands: ["js", "py", "rs"].map(name => ({ name, lacks: new Set(name === "rs" ? ["x402", "estimate"] : []) })),
  cases: [{ id: "foo", results: { js: { status: "pass" }, py: { status: "pass" }, rs: { status: "skip", reason: "no browser" } } }] };
assert.ok(issues(check => checkRuns(partial, false, check)).length);
partial.cases[0].results.rs.reason = "this command lacks x402";
assert.ok(issues(check => checkRuns(partial, true, check)).length, "a skip reason alone is not evidence of a missing feature");
const payments = fullKit(partial.commands, [{ id: "foo", case: { requires: ["x402"], args: ["--pay"] } }]);
assert.deepEqual(issues(check => checkRuns(partial, true, check, payments.known)), []);
partial.coverage = { rs: { resize: null } };
assert.ok(issues(check => checkRuns(partial, true, check, payments.known)).length);

// A kit fixture may only assert part of a request. A field or type that only
// one of the three CLIs sends still has to be visible to the full check.
const trace = {
  exit: 0,
  requests: [
    { method: "POST", path: "/make", auth: true, headers: { authorization: "Bearer" },
      body: { reference: [{ url: "example media" }], count: 1 } },
    { method: "GET", path: "/poll?job=7" },
  ],
  report: { outputs: { Poster: "file.png" }, nodes: { n: { status: "done", ms: 3 } },
    extraOutputs: { n: { picture2: "next.png" } }, costUsd: 0.2, costExact: true },
};
const capture = detail => ({ status: "pass", observed: observed("job", detail) });
const pass = capture(trace);
assert.ok(!JSON.stringify(pass).includes("example media"));
{
  const fitted = structuredClone(trace);
  fitted.report.extraOutputs = { r: { controls: "{}", report: "fitted" } };
  const changed = issues(check => observed("media/face#fit-only", fitted, undefined, check));
  assert.deepEqual(changed.map(change => change.path), ["controls"]);
}
const repeated = structuredClone(trace);
repeated.requests.push({ method: "GET", path: "/poll?job=8" }, { method: "GET", path: "/download", record: false });
repeated.report.nodes.n.ms++;
assert.deepEqual(capture(repeated), pass);
const complete = [{ id: "job", results: { js: pass, py: pass, rs: pass } }];
assert.deepEqual(checkObserved(complete, (key, a, b) => assert.deepEqual(b, a, key)), { http: 1, reports: 1 });
const rounding = structuredClone(trace);
rounding.report.costUsd += Number.EPSILON;
assert.deepEqual(issues(check => checkObserved([{ id: "sum", results: { js: pass, rs: capture(rounding) } }], check)), []);
const inspection = { exit: 0, requests: [], report: { nodes: [{ id: "n", type: "resize" }],
  inputs: [], settings: [{ nodeId: "n", field: "width", kind: "number" }],
  outputs: [{ nodeId: "n", ports: [{ name: "image", type: "image" }] }] } };
const changedPort = structuredClone(inspection);
changedPort.report.outputs[0].ports[0].type = "video";
assert.notDeepEqual(capture(inspection), capture(changedPort));
const failureTrace = { exit: 1, requests: [], report: { runError: { code: "locked" }, errors: [{ code: "locked", nodeId: "v" }] } };
const otherError = structuredClone(failureTrace);
otherError.report.errors[0].code = "wired";
assert.notDeepEqual(capture(failureTrace), capture(otherError));
otherError.report.runError.code = "wired";
assert.notEqual(capture(failureTrace).observed.runError, capture(otherError).observed.runError);
const fileRecord = structuredClone(trace);
fileRecord.report.outputs.Poster = { file: "file.png", mime: "image/png", url: null };
assert.deepEqual(capture(fileRecord), pass);
const photo = (nodeId, resized) => ({
  exit: 0,
  report: { warnings: resized ? [{ code: "image-resized", nodeId }] : [] },
  requests: [{ path: "/chat", method: "POST", body: { messages: [{ content: [
    { type: "image_url", image_url: { url: "data:image/jpeg;base64,/9j/" } },
  ] }] } }],
});
const besideClip = (w, h, resized) => issues(check => observed("provider/size-limit#picture-beside-a-clip",
  photo("n", resized), () => ({ w, h }), check));
assert.deepEqual(besideClip(1500, 1000, false), []);
assert.deepEqual(besideClip(1448, 965, true), []);
assert.equal(besideClip(1500, 1000, true)[0].path, "resizeWarnings");
assert.equal(besideClip(1448, 965, false)[0].path, "resizeWarnings");
assert.equal(besideClip(1448, 500, true)[0].path, "shape");
assert.equal(besideClip(3, 2, true)[0].path, "shape");
const fakePhoto = photo("n", false);
fakePhoto.requests[0].body.messages[0].content[0].image_url.url = "data:image/jpeg;base64,eA==";
assert.equal(issues(check => beforePreview(fakePhoto, () => ({ w: 2600, h: 2000 }), check))[0].path, "sentJpeg");
fakePhoto.requests[0].body.messages = "changed";
assert.equal(issues(check => beforePreview(fakePhoto, () => null, check))[0].path, "imageCount");
const gamePhotos = ["media/game#large-picture", "media/makers-files#linked-picture"];
const photos = [...gamePhotos, "provider/size-limit#picture-beside-a-clip"].map((id, i) => ({
  id, case: { assets: { big: { png: [...(i < 2 ? [2600, 2000] : [1500, 1000]), "opaque-noise"] } } },
}));
assert.deepEqual(pictureProbe(photos, (k, a, b) => assert.deepEqual(b, a, k)).assets.big, photos[0].case.assets.big);
photos[0].case.assets.big.png[0] = 100;
assert.equal(issues(check => pictureProbe(photos, check))[0].path, gamePhotos[0] + ".source.png");
for (const id of gamePhotos) for (const shrunk of [true, false]) {
  const measured = shrunk ? { w: 2048, h: 1575 } : { w: 2600, h: 2000 };
  const seen = beforePreview(photo("n", shrunk), () => measured, (k, a, b) => assert.deepEqual(b, a, k));
  const outcome = (flag, size) => issues(check => observed(id, photo("g", flag), () => ({ w: 640, h: 492 }), check, size));
  assert.deepEqual(outcome(shrunk, seen), []);
  assert.equal(outcome(!shrunk, seen)[0].path, "resizeWarnings");
  assert.equal(outcome(shrunk, null)[0].path, "measured");
  const tiny = () => ({ w: 1, h: 1 });
  assert.equal(issues(check => observed(id, photo("g", shrunk), tiny, check, seen))[0].path, "preview.h");
  assert.equal(issues(check => beforePreview(photo("n", !shrunk), () => measured, check))[0].path, "resizeWarnings");
}
assert.ok(issues(check => checkObserved([{ id: "missing", results: { js: { status: "pass" } } }], check)).length);
for (const mutate of [
  d => { d.requests[0].method = "PUT"; },
  d => { d.requests[1].path = "/poll?task=7"; },
  d => { d.requests[0].headers.authorization = "present"; },
  d => { d.requests[0].body.reference[0].caption = "new"; },
  d => { d.requests[0].body.count = "1"; },
  d => { d.report.nodes.n.status = "skipped"; },
  d => { d.report.costExact = false; },
  d => { d.report.costUsd += 0.00000001; },
  d => { d.report.costUsd = "0.2"; },
  d => { d.report.outputs.Poster = null; },
  d => { d.report.extraOutputs.n.picture2 = null; },
  d => { d.report.gated = [{ nodeId: "n", yes: 0.2, skipped: ["m"] }]; },
  d => { d.report.warnings = [{ nodeId: "n", code: "image-resized" }]; },
  d => { delete d.report.extraOutputs.n.picture2; },
]) {
  const changed = structuredClone(trace);
  mutate(changed);
  const bad = { id: "job", results: { js: pass, py: capture(changed), rs: pass } };
  assert.ok(issues(check => checkObserved([bad], check)).some(d => d.path.startsWith("py.job.")));
}

for (const args of [["--jobs", "0"], ["--pinned", "--latest"], ["--basic", "--full"], ["--companions", path], ["--report", path],
  ["--site", path], ["--site", path, "--site-ref", "main"], ["--site-ref", "bad..ref"],
  ["--live", "--site", path], ["--live", "--site-ref", "HEAD"]]) {
  const run = spawnSync(process.execPath, [fromHere("./executor-contracts.mjs"), "--json", "--refresh", ...args], { encoding: "utf8" });
  assert.equal(run.status, 2);
  assert.equal(JSON.parse(run.stdout).ok, false);
  assert.equal(readFileSync(path, "utf8"), bytes, "a failed run cannot refresh the baseline");
}
// The list of known gaps must not become a hole. Two steps that every executor has stand in for the real entries, so that these
// tests hold for any list. "remix" is missing in both, "qr" in Python only.
{
  const list = { remix: { missing: ["py", "rs"], needs: "mixer", why: "Nobody wrote it yet." }, qr: { missing: ["py"], needs: "codes", why: "Nobody wrote it yet." } };
  const names = ["js", "py", "rs"], cmds = names.map(name => ({ name, lacks: new Set() }));
  const all = Object.keys(nodes), canonical = new Map(Object.entries(nodes).flatMap(([type, n]) => n.aliases.map(a => [a.type, type])));
  const steps = cases => new Set(cases.flatMap(c => c.graph.nodes.map(n => canonical.get(n.type) ?? n.type)).filter(type => type !== "unknown"));
  const asked = tables(names, spec, site, { ports }, list), rounds = deal(cmds, name => asked[name].cases);
  // The real entries have a reason and name other executors only. Nobody can excuse JavaScript, a step without a name or a step twice.
  const entries = (l, s = { nodes: { ...nodes, ...Object.fromEntries(Object.keys(l).filter(type => type !== "typo").map(type => [type, {}])) } }) => issues(check => checkGaps(s, check, l)).map(d => d.path);
  assert.deepEqual(entries(knownGaps), []); assert.deepEqual(entries(list), []);
  for (const wrong of [{ missing: ["js"] }, { missing: ["js", "py", "rs"] }, { missing: ["go"] }, { missing: ["py", "py"] }]) assert.ok(entries({ remix: { ...list.remix, ...wrong } }).some(p => p.startsWith("remix.missing")), JSON.stringify(wrong));
  for (const wrong of [{ missing: [] }, { why: "" }, { why: undefined }, { why: "two\nlines" }, { needs: undefined }, { needs: "" }, { needs: " bad " }]) assert.deepEqual(entries({ remix: { ...list.remix, ...wrong } }), ["remix.reason"]);
  assert.deepEqual(entries({ typo: list.remix }), ["typo.declared"]);
  assert.deepEqual([lacks("js", list), lacks("py", list), lacks("rs", list)], [[], ["remix", "qr"], ["remix"]]);

  // JavaScript answers every graph of the whole table. The two others answer graphs with every step except their own entries.
  assert.equal(asked.js.spec, spec);
  const whole = probes(spec, site, ports).cases, given = name => rounds.filter(r => r.cmds.some(c => c.name === name)).flatMap(r => r.cases);
  for (const c of whole) assert.ok(given("js").includes(c) || given("js").some(g => isDeepStrictEqual(g, c)), c.name);
  for (const name of names) {
    const missing = lacks(name, list), got = steps(given(name));
    assert.deepEqual([...got].sort(), name === "js" ? all.toSorted() : all.filter(type => !missing.includes(type)).sort(), name);
    assert.deepEqual(Object.keys(asked[name].spec.nodes), all.filter(type => !missing.includes(type)));
    // Every setting and every input of the steps that are left is still tried through --set and --input.
    const { spec: own, cases } = asked[name], { valid, invalid } = overrides(own, cases);
    assert.deepEqual(issues(check => overrideCoverage(own, cases, valid, check)), []);
    const refusedFor = steps([...valid, ...invalid, ...inputCases(own).cases]); for (const type of missing) assert.ok(!refusedFor.has(type));
    assert.equal(inputCases(own).count, all.filter(type => !missing.includes(type)).reduce((n, type) => n + nodes[type].inputs.length, 0));
  }
  // Nothing else gets lost: each card with its settings and each wire of the whole set, good or bad, is there unless one of its steps is on the list.
  const facts = (cases, missing) => [...new Set(cases.flatMap(({ name, graph, warnings }) => {
    const types = new Map(graph.nodes.map(n => [n.id, n.type])), group = name.replace(/-\d+$/, "") + (warnings?.length ? "!" : "");
    return [...graph.nodes.map(n => [[n.type], group, n.fields]), ...(graph.links ?? []).map(l => [[types.get(l.from.node), types.get(l.to.node)], group, l.from.port, l.to.port])];
  }).filter(([used]) => !used.some(type => missing.includes(type))).map(row => JSON.stringify(row)))].sort();
  for (const name of names) assert.deepEqual(facts(asked[name].cases, []), facts(whole, lacks(name, list)), name);
  assert.deepEqual(rounds.map(r => r.suffix), ["", "@js+py", "@js+rs", "@js"]);
  const whoRan = rounds.flatMap(r => r.cases.map(c => c.name + r.suffix)); assert.equal(new Set(whoRan).size, whoRan.length);
  for (const name of names) assert.equal(whoRan.filter(label => ranOn(label, name)).length, given(name).length);
  // Without a list everybody gets the same cases once, as before. Two equal cases stay two.
  assert.deepEqual(deal(cmds, name => tables(names, spec, site, { ports }, {})[name].cases).map(r => [r.suffix, r.cases.length]), [["", whole.length]]);
  assert.equal(deal(cmds, () => [{ name: "twice" }, { name: "twice" }])[0].cases.length, 2);

  // An executor without the step, and one that learned it. What the kit returns of a run is in detail.
  const warning = { code: "unknown-node-type", nodeId: "step", message: "Cannot open this step." };
  const unknownStep = (command, type = "remix") => command === "inspect"
    ? { exit: 0, requests: [], report: { contract: 1, nodes: [{ id: "step", type, name: null }], inputs: [], outputs: [], settings: [], warnings: [{ ...warning }] } }
    : { exit: 1, requests: [], report: { contract: 1, nodes: {}, outputs: {}, costUsd: 0, costExact: true, remainingBalance: null,
      gated: [], promptTrims: [], payments: [], warnings: [{ ...warning }], errors: [{ ...warning, name: type }], runError: { code: warning.code, message: "Unknown." } } };
  const gone = gapRounds(cmds, list), answered = (change = {}) => merge(cmds, gone, gone.map(r => ({ summary: {}, cases: r.cases.map(c => ({ id: c.name,
    results: Object.fromEntries(r.cmds.map(({ name }) => [name, { status: "pass", detail: change[name + "." + c.name] ?? unknownStep(c.command, c.graph.nodes[0].type) }])) })) })));
  const wrongAnswers = change => issues(check => checkGapAnswers(answered(change), check)).map(d => d.path);
  assert.deepEqual(gone.map(r => [r.suffix, r.cases.map(c => c.name)]), [["@py+rs", ["remix-inspect", "remix-run"]], ["@py", ["qr-inspect", "qr-run"]]]);
  assert.deepEqual(wrongAnswers(), []);
  const change = (kind, edit, type) => { const answer = unknownStep(kind, type); edit(answer, answer.report); return answer; };
  assert.deepEqual(wrongAnswers({ "py.remix-run": change("run", (_, r) => { r.errors[0].node_id = "step"; r.runError.message = "Another explanation."; }) }), []);
  // (a) An executor that starts to know the step fails while the step is on the list, also when only one of its commands knows it.
  const learned = change("inspect", (_, r) => { r.warnings = []; r.inputs = [{ nodeId: "step", field: "prompt" }]; });
  assert.ok(wrongAnswers({ "rs.remix-inspect": learned }).every(p => p.startsWith("rs.remix-inspect@py+rs")) && wrongAnswers({ "rs.remix-inspect": learned }).length);
  assert.ok(wrongAnswers({ "py.qr-inspect": change("inspect", (_, r) => { r.warnings = []; }, "qr") }).some(p => p.startsWith("py.qr-inspect@py.warnings")));
  for (const edit of [(_, r) => { r.nodes[0].type = "text"; }, (_, r) => { r.nodes[0].id = "elsewhere"; }, (_, r) => { r.warnings = r.warnings[0]; }])
    assert.ok(wrongAnswers({ "py.remix-inspect": change("inspect", edit) }).length, String(edit));
  // (b) Any other answer than unknown-node-type fails: a later error of the same step, a run that goes through, a request, a cost.
  for (const edit of [(a, r) => { r.runError = { code: "no-model", nodeId: "step" }; r.errors = [r.runError]; r.warnings = []; }, (a, r) => { r.runError = { code: "missing-tool", nodeId: "step" }; }, (a, r) => { r.runError = null; },
    a => { a.exit = 0; }, a => { a.exit = 2; }, a => { a.requests.push({ path: "/chat/completions" }); }, (a, r) => { r.costUsd = 0.1; }, (a, r) => { r.nodes.step = { status: "error" }; }, (a, r) => { r.errors = []; }, (a, r) => { r.warnings[0].nodeId = "other"; },
    (_, r) => { delete r.nodes; }, (_, r) => { r.outputs = { step: "unexpected" }; }, (_, r) => { r.errors[0].node_id = "other"; },
    (_, r) => { r.errors[0].name = "another"; }, (_, r) => { r.payments.push({}); }, (_, r) => { r.costExact = false; }, (_, r) => { r.contract = 2; }])
    assert.ok(wrongAnswers({ "py.remix-run": change("run", edit) }).length, String(edit));
  const silent = answered(); delete silent.cases[0].results.rs; assert.ok(issues(check => checkGapAnswers(silent, check)).length, "no answer is no unknown step");
  assert.ok(issues(check => checkRuns(silent, false, check)).some(d => d.path === "rs.remix-inspect@py+rs"));

  // (c) Every other step that is missing fails, in each executor: it is in a graph that the executor has to answer.
  const unknownIn = (name, type) => {
    for (const { cmds, cases } of rounds) if (cmds.some(c => c.name === name)) for (const { graph, warnings } of cases) {
      const own = n => canonical.get(n.type) ?? n.type, lost = graph.nodes.filter(n => own(n) === type);
      if (!lost.length) continue;
      const seen = { contract: 1, inputs: [], outputs: [], settings: [], nodes: graph.nodes.map(n => ({ id: n.id, type: own(n) })) };
      const look = more => issues(check => inspectContract(asked[cmds.at(-1).name].spec, site, { name: "sample", graph, warnings }, { ...seen, warnings: [...warnings.map(code => ({ code })), ...more] }, check));
      assert.deepEqual(look([]), []);
      return look(lost.map(n => ({ code: "unknown-node-type", nodeId: n.id }))).length;
    }
  };
  for (const name of names) for (const type of all) {
    if (lacks(name, list).includes(type)) assert.equal(unknownIn(name, type), undefined);
    else assert.ok(unknownIn(name, type), name + " without " + type + " went unnoticed");
  }
  // The shared kit: a case runs everywhere except where one of its steps is on the list.
  const kitCase = (id, ...types) => ({ id, case: { name: id, graph: { nodes: types.map((type, i) => ({ id: "n" + i, type })) } } });
  const kit = [kitCase("a", "text", "remix"), kitCase("b", "qr"), kitCase("c", "text", "resize")];
  kit[0].case.requires = ["mixer"];
  kit[1].case.requires = ["codes"];
  const checkKit = entries => issues(check => checkGapFixtures(entries, check, list));
  assert.deepEqual(checkKit(kit), []);
  for (const patch of [{ requires: [] }, { requires: ["codes"] }, { argv: ["--help"] }, { graphText: "{}" }, { graphFile: "other" }]) {
    const changed = structuredClone(kit); Object.assign(changed[0].case, patch);
    assert.ok(checkKit(changed).length, JSON.stringify(patch));
  }
  assert.ok(checkKit([{ id: "c", case: { ...kit[2].case, requires: ["mixer"] } }]).length, "no missing step, no skip");
  const shared = { ...list, qr: { ...list.qr, needs: "mixer" } };
  const mixed = [{ id: "b", case: { ...kit[1].case, requires: ["mixer"] } }];
  assert.deepEqual(issues(check => checkGapFixtures(mixed, check, shared)).map(d => d.path), ["b.rs.skip"],
    "Rust still supports QR even if it shares the marker of a missing step");
  assert.deepEqual(deal(cmds, name => kit.filter(c => !uses(c.case.graph, lacks(name, list)))).map(r => [r.suffix, r.cases.map(c => c.id)]), [["", ["c"]], ["@js+rs", ["b"]], ["@js", ["a"]]]);
  const { cmds: able, known } = fullKit(cmds, kit, list);
  assert.deepEqual(able.map(c => [...c.lacks]), [[], ["mixer", "codes"], ["mixer"]]);
  const ran = (id, name, reason) => {
    const results = { js: { status: "pass" }, py: { status: "pass" }, rs: { status: "pass" } };
    if (id === "a") results.rs = results.py = { status: "skip", reason: "this command lacks mixer" };
    if (id === "b") results.py = { status: "skip", reason: "this command lacks codes" };
    results[name] = reason ? { status: "skip", reason } : { status: "pass" };
    return issues(check => checkRuns({ commands: cmds, cases: [{ id, names: ["js"], results }] }, true, check, known)).length;
  };
  assert.equal(ran("a", "py", "this command lacks mixer"), 0); assert.equal(ran("a", "rs", "this command lacks mixer"), 0); assert.equal(ran("b", "py", "this command lacks codes"), 0);
  for (const [id, name, reason] of [["a", "js", "this command lacks mixer"], ["b", "rs", "this command lacks codes"], ["c", "py", "this command lacks mixer"], ["a", "py", "this command lacks codes"], ["a", "py", "ffmpeg is not here"],
    ["a", "rs"], ["c", "rs", "this command lacks x402"], ["c", "rs", "this command lacks estimate"]]) assert.equal(ran(id, name, reason), 1, [id, name, reason].join());
  const untagged = fullKit(cmds, [kitCase("a", "remix")], list);
  assert.ok(!untagged.known.skips("a", "py", "this command lacks mixer"));
  for (const tag of ["x402", "estimate"]) {
    const tagged = fullKit(partial.commands, [{ id: "c", case: { ...kit[2].case, requires: [tag] } }]);
    assert.ok(!tagged.known.skips("c", "rs", "this command lacks " + tag), "an unrelated fixture cannot opt out with " + tag);
  }
  const estimate = [{ id: "estimate", case: { command: "estimate", requires: ["estimate"] } }];
  assert.ok(fullKit(partial.commands, estimate).known.skips("estimate", "rs", "this command lacks estimate"));
  assert.ok(!fullKit(cmds, estimate).known.skips("estimate", "rs", "this command lacks estimate"));
  const encoder = "media/encoder#another-encoder", fallback = "no working H.264 encoder besides libx264";
  assert.ok(fullKit(cmds, [{ id: encoder, case: { requires: ["h264-fallback"] } }]).known.skips(encoder, "rs", fallback));
  assert.ok(!fullKit(cmds, [kitCase(encoder, "text")]).known.skips(encoder, "rs", fallback));
  const blank = (name, type, example = null) => issues(check => checkRuns({ commands: cmds, coverage: { [name]: { [type]: example } }, cases: [{ id: "c", results: Object.fromEntries(names.map(n => [n, { status: "pass" }])) }] }, true, check, known)).length;
  assert.deepEqual([blank("py", "remix"), blank("rs", "remix"), blank("js", "remix"), blank("rs", "qr"), blank("py", "resize")], [0, 0, 1, 1, 1]);
  assert.equal(blank("py", "remix", "a"), 1, "a listed gap cannot also claim execution coverage");
  const evidence = { commands: cmds, coverage: { rs: { resize: "c" } }, cases: [{ id: "c", results: {
    js: { status: "pass" }, py: { status: "pass" }, rs: { status: "pass", observed: { exit: 0, nodes: { n1: "done" } } },
  } }], summary: Object.fromEntries(names.map(name => [name, { pass: 1, skip: 0, fail: 0 }])) };
  const review = run => issues(check => checkRuns(run, true, check, known)).map(d => d.path);
  assert.deepEqual(review(evidence), []);
  for (const alter of [r => { r.coverage.rs.resize = "absent"; }, r => { r.cases[0].results.rs.observed.nodes.n1 = "gated"; },
    r => { r.coverage.rs = { text: "c" }; }, r => { r.cases[0].results.rs.observed.exit = 1; }]) {
    const changed = structuredClone(evidence);
    alter(changed);
    assert.deepEqual(review(changed), ["rs.unexpectedCoverage"]);
  }
  evidence.summary.py.skip++;
  assert.deepEqual(review(evidence), ["summary.py.skip"]);
  const mock = { commands: cmds, coverage: { js: {}, py: {}, rs: {} }, cases: [{ id: "a", results: {} }] }, network = { nodes: { remix: { runs: "network" } } }, lost = [];
  await protocols(mock, network, undefined, (k, a, b) => differences(k, a, b, lost), ["a"], name => lacks(name, list));
  assert.deepEqual(lost.map(d => d.path), ["js.missingMock"], "JavaScript still has to send its request");

  // A saved workflow with such a step: everything else of it still has to match.
  const saved = { nodes: [{ id: "t", type: "text" }, { id: "m", type: "remix" }] }, full = { inputs: [{ nodeId: "t" }], settings: [{ nodeId: "m" }, { nodeId: "t" }], outputs: [{ nodeId: "m" }], warnings: [] };
  assert.equal(inspectedWithout("js", saved, full, list), full); assert.equal(inspectedWithout("rs", { nodes: [{ id: "q", type: "qr" }] }, full, list), full);
  const expected = { inputs: [{ nodeId: "t" }], settings: [{ nodeId: "t" }], outputs: [], warnings: [{ code: "unknown-node-type", nodeId: "m" }] };
  assert.deepEqual(inspectedWithout("rs", saved, full, list), expected);
  assert.deepEqual(plain({ ...expected, warnings: [{ code: "unknown-node-type", nodeId: "m", message: "its own words" }] }), expected);

  // The log and the summary name every entry, and the summary never hides a failure of one.
  const listed = Object.entries(list).map(([type, { missing, why }]) => ({ type, missing, why }));
  const heading = knownGaps => markdown({ ...reviewedRun, knownGaps }).split("\n")[0];
  assert.equal(heading([]), "## Executor compatibility verified");
  assert.equal(heading(listed.slice(0, 1)), "## Executor compatibility verified with 1 known gap");
  assert.equal(heading(listed), "## Executor compatibility verified with 2 known gaps");
  const text = markdown({ ...reviewedRun, ok: false, knownGaps: listed, gaps: { js: { pass: 0, fail: 0, skip: 0 } }, failures: [{ path: "gaps.py.remix-run@py+rs.runError", change: "changed" }] });
  for (const word of ["Known gaps (2)", "| `remix` | Python, Rust | Nobody wrote it yet. |", "| `qr` | Python |", "| Known gaps | 0 | 0 | 1 |", "compatibility failed"]) assert.ok(text.includes(word), word);
}
async function testBundleExports(scratch) {
  // An ESM declaration can export multiple names. Rebuilding with the same
  // faulty translator would not catch the missing second binding.
  const modules = join(scratch, "src"), page = join(modules, "page-assets/makers/page.html");
  const browser = join(scratch, "vendor/njs-engine.js");
  mkdirSync(dirname(page), { recursive: true });
  mkdirSync(dirname(browser), { recursive: true });
  writeFileSync(join(modules, "makers-page.mjs"), 'export const key = "trained", max = 4;\nthrow Error("do not execute");');
  writeFileSync(join(modules, "browser.mjs"), 'export { max as cap } from "./makers-page.mjs";\nexport default 1;');
  const makerCode = ['modules["makers-page.mjs"] = (() => {', 'const other = { get max() { return 7; } };',
    'return { get key() { return key; }, get max() { return max; } };', '})();'].join("\n");
  const appCode = ['__def("browser.mjs", function (__x, __req) {',
    '__x.cap = __req("makers-page.mjs").max; __x.default = 1;', '});',
    '__def("makers-page.mjs", function (__x, __req) {', '__x.key = key; __x.max = max;', '});'].join("\n");
  const changed = [], audit = () => checkBundleExports(scratch, scratch, (...args) => changed.push(args));
  writeFileSync(page, makerCode);
  writeFileSync(browser, appCode);
  assert.deepEqual(await audit(), { makerModules: 1, makerExports: 2, browserModules: 2, browserExports: 4 });
  assert.deepEqual(changed, []);
  writeFileSync(page, makerCode.replace(", get max() { return max; }", ""));
  writeFileSync(browser, appCode.replace("__x.cap =", "__x.cap ==="));
  await audit();
  assert.deepEqual(changed, [["maker.makers-page.mjs", ["key", "max"], ["key"]],
    ["browser.browser.mjs", ["cap", "default"], ["default"]]]);
  writeFileSync(browser, appCode.split('__def("makers-page.mjs"')[0]);
  await audit();
  assert.deepEqual(changed.at(-1), ["browser.makers-page.mjs", ["key", "max"], null]);
  writeFileSync(page, "<script></script>");
  await assert.rejects(audit, /Missing bundled entry/);
}

const scratch = mkdtempSync(join(tmpdir(), "check-executors-"));
try {
  await testBundleExports(scratch);
  // Snapshot local assets for both runs without allowing out-of-tree reads.
  const kit = join(scratch, "conformance", "cases"), source = join(kit, "item.json");
  mkdirSync(kit, { recursive: true });
  const picture = join(kit, "..", "picture.png");
  writeFileSync(picture, "original");
  const row = { ...endpoint(mockHost, { assets: { pic: { fixture: "../picture.png" } } }), path: source };
  const review = track([{ ...row, problems: [] }]);
  const stage = (r, name, reviewed = review) => {
    const target = join(scratch, name);
    mkdirSync(target);
    return stageCases([r], kit, target, reviewed);
  };
  const first = stage(row, "first");
  for (const directory of ["media", "other"]) {
    const folder = join(kit, directory);
    mkdirSync(join(folder, "fixtures"), { recursive: true });
    writeFileSync(join(folder, "fixtures", "circuit-kit.mjs"), "stand-in");
    const item = { ...board(kitEnvironment, standIn), path: join(folder, "hardware.json") };
    if (directory === "media") assert.ok(stage(item, "board").files["cases/media/fixtures/circuit-kit.mjs"]);
    else assert.throws(() => stage(item, "other-board"), /Unexpected circuit kit path/);
  }
  assert.deepEqual(first.pending, [row.id]);
  assert.match(first.files["picture.png"], /^[0-9a-f]{64}$/);
  review.files = first.files;
  assert.deepEqual(stage(row, "approved").pending, []);
  assert.deepEqual(stage(row, "new", { files: first.files }).pending, [row.id]);
  const changed = structuredClone(row);
  changed.case.routes = [{ path: "/x", json: { data: [{ url: destination }] } }];
  assert.deepEqual(stage(changed, "updated").pending, [row.id]);
  const [staged] = first.selected;
  assert.equal(staged.case.name, row.id);
  assert.equal(row.case.assets.pic.fixture, "../picture.png");
  writeFileSync(picture, "changed");
  assert.deepEqual(stage(row, "modified").pending, [row.id]);
  assert.equal(readFileSync(staged.case.assets.pic.fixture, "utf8"), "original");
  assert.equal(replayCases(spec, [staged]).cases[0].assets.pic.fixture, staged.case.assets.pic.fixture);
  writeFileSync(join(scratch, "outside"), "");
  row.case.assets.pic.fixture = "../../outside";
  assert.throws(() => stageCases([row], kit, scratch), /outside conformance/);
  const prefixed = "cases#" + row.id;
  const result = { commands: [{ name: "js" }], cases: [{ id: prefixed, results: {} }],
    coverage: { js: { endpoint: prefixed, image: null } } };
  restoreCaseIds(result);
  assert.equal(caseId(prefixed), row.id);
  assert.deepEqual(result.coverage.js, { endpoint: row.id, image: null });
  assert.ok(issues(check => checkRuns(result, false, check)).some(d => d.path === "js." + row.id));

  // A progress file is useful after a long run is interrupted. It must
  // never look verified and must leave no stale bytes in the final report.
  const partial = join(scratch, "partial.json");
  const fd = openSync(partial, "wx", 0o600);
  try {
    let time = 0;
    const record = () => JSON.parse(readFileSync(partial, "utf8"));
    const save = stage => writeReport(fd, reviewedRun, stage);
    const update = trackCases("full", 251, save, () => {}, () => time);
    const emit = (status, name = "js") => update("media/π", { name }, { status, detail: "private request" });
    assert.equal(record().progress.completed, 0);
    emit("pass");
    assert.equal(record().progress.completed, 0);
    emit("fail", "py");
    assert.equal(record().progress.failed, 1);
    assert.equal(record().progress.last.command, "py");
    time += 60_000;
    emit("skip", "rs");
    const stopped = record();
    assert.equal(stopped.ok, false);
    assert.equal(stopped.progress.skipped, 1);
    assert.equal(stopped.progress.last.id, "media/π");
    assert.doesNotMatch(JSON.stringify(stopped), /private request/);
    assert.match(markdown(stopped), /compatibility incomplete/);
    assert.match(markdown(stopped), /3\/251 completed · 1 failed · 1 skipped/);
    for (let i = 4; i <= 250; i++) emit("pass");
    assert.equal(record().progress.completed, 250);
    emit("pass");
    assert.equal(record().progress.completed, 251);
    assert.equal(record().ok, false);
    writeReport(fd, reviewedRun);
    assert.deepEqual(record(), reviewedRun);
    assert.equal(markdown(record()), passed);
  } finally {
    closeSync(fd);
  }
  const drift = [];
  const installed = await checkLocal({ site: join(scratch, "missing-checkout") },
    { site: revisions.site, js: { installed: { version: "v0.0.0" } } },
    [{ name: "js", argv: [process.execPath] }], scratch, undefined,
    (path, before, after) => differences(path, before, after, drift));
  assert.equal(installed.js, process.version);
  assert.deepEqual(drift.map(d => d.path), ["installed.js", "site.checkout.commit", "site.checkout.dirty"]);
  const stable = await checkLocal({}, { js: { installed: { version: process.version } } },
    [{ name: "js", argv: [process.execPath] }], scratch, undefined, compareCommit);
  assert.deepEqual(stable, installed);
  const runtime = {
    "app-title.js": "title", "share-card.mjs": "link", "voice-previews.json": "[]",
    "lora-models.json": "{}", "runware-airs.json": "[]", "vendor/patchling-app.js": "saved app",
    "vendor/patchling/partial.js": "patch", "vendor/patchling/parity/prompts.js": "prompt",
    "vendor/motion/patch.mjs": "director", "vendor/future/model.json": "weights",
    "vendor/future/run.wasm": "runtime", "vendor/future/font #1.woff2": "font",
  };
  const files = {
    ...runtime,
    "index.html": '<meta name="nanoodle-build" content="dev" />', "sw.js": 'const CACHE = "nanoodle-dev";',
    "play.html": "player", "vendor/njs-engine.js": "engine", "noodle-graph.json": "{}",
    "apps/catalog.mjs": "directory", "examples/example/graph.json": "{}",
    "apps/index.html": "app list", "apps/apps.mjs": "library", "apps/languages.mjs": "labels",
    "guide/run-headless.html": guide, "vendor/media-tools/media-tools.mjs": "video placement",
    "vendor/rotoscope-local.mjs": "scene", "vendor/rotoscope-player.js": "scene bundle",
  };
  for (const directory of ["vendor/media-tools", "vendor/patchling/parity", "vendor/motion", "vendor/future", "guide", "apps", "examples/example"]) {
    mkdirSync(join(scratch, directory), { recursive: true });
  }
  for (const name of ["README.md", ".hidden.js", "preview.gif"]) writeFileSync(join(scratch, "vendor", name), "ignored");
  for (const [name, content] of Object.entries(files)) writeFileSync(join(scratch, name), content);
  const liveFiles = { ...files, "apps/": files["apps/index.html"], "/": files["index.html"].replace("dev", "123abcd"),
    "sw.js": files["sw.js"].replace("dev", "123abcd"), play: files["play.html"], "guide/run-headless": guide };
  const request = async (url, options) => {
    const u = new URL(url);
    assert.equal(u.origin, "https://nanoodle.com");
    assert.equal(options.redirect, "error");
    assert.equal(u.hash, "");
    const key = decodeURIComponent(u.pathname.slice(1)) || "/";
    return Object.hasOwn(liveFiles, key) ? new Response(liveFiles[key]) : new Response("", { status: 404 });
  };
  const programs = { app: { path: "/examples/example/graph.json" } };
  const compareLive = async () => {
    const changes = [], live = await deployment(request);
    await verifyDeployment(live, scratch, programs, (k, a, b) => differences(k, a, b, changes), request);
    return changes.map(d => d.path);
  };
  assert.deepEqual(await compareLive(), []);
  for (const name of [...Object.keys(runtime), "guide/run-headless.html", "vendor/media-tools/media-tools.mjs",
                      "vendor/rotoscope-local.mjs", "vendor/rotoscope-player.js"]) {
    const route = name.replace(/\.html$/, "");
    liveFiles[route] += " old";
    assert.deepEqual(await compareLive(), [name]);
    liveFiles[route] = files[name];
  }
  liveFiles["noodle-graph.json"] = '{"nodes":[]}';
  assert.deepEqual(await compareLive(), ["noodle-graph.json"]);
  liveFiles["noodle-graph.json"] = files["noodle-graph.json"];
  const seen = new Set();
  let active = 0, peak = 0;
  const recorded = async (url, options) => {
    const path = new URL(url).pathname;
    assert(!seen.has(path), path);
    seen.add(path);
    peak = Math.max(peak, ++active);
    try { return await request(url, options); }
    finally { active--; }
  };
  const start = await deployment(recorded);
  await readDirectory(start, scratch, programs, recorded);
  assert.deepEqual(Object.keys(start.sha256).sort(), Object.keys(files).sort());
  assert.equal(seen.size, Object.keys(files).length);
  assert(peak <= 4);
  liveFiles["apps/"] += " old";
  liveFiles["apps/apps.mjs"] += " old";
  liveFiles["vendor/patchling/partial.js"] += " old";
  const end = await deployment(request);
  await readDirectory(end, scratch, programs, request);
  assert.deepEqual(differences("live", start.sha256, end.sha256).map(row => row.path),
    ["live.apps/apps.mjs", "live.apps/index.html", "live.vendor/patchling/partial.js"]);
  assert.deepEqual(await compareLive(), ["vendor/patchling/partial.js", "apps/index.html", "apps/apps.mjs"]);
  liveFiles["vendor/patchling/partial.js"] = files["vendor/patchling/partial.js"];
  delete liveFiles["vendor/future/model.json"];
  await assert.rejects(compareLive, /vendor\/future\/model.json .*404/);
  // What .assetsignore keeps off the site is not asked for, and nothing else is left out.
  delete liveFiles["vendor/future/model.json"];
  writeFileSync(join(scratch, ".assetsignore"), "# notes\ndocs/**\nvendor/futur\nvendor/*.json\n");
  await assert.rejects(compareLive, /vendor\/future\/model.json .*404/);
  for (const line of ["vendor/future", "vendor/future/**", "vendor/future/model.json"]) {
    writeFileSync(join(scratch, ".assetsignore"), `# notes\n${line}\n`);
    assert.deepEqual(await compareLive(), ["apps/index.html", "apps/apps.mjs"], line);
  }
  rmSync(join(scratch, ".assetsignore"));
  liveFiles["vendor/future/model.json"] = files["vendor/future/model.json"];
  if (process.platform !== "win32") {
    const link = join(scratch, "vendor", "unexpected");
    symlinkSync(join(scratch, "apps"), link);
    await assert.rejects(compareLive, /Unexpected link in vendor\/unexpected/);
    rmSync(link);
  }
  liveFiles["apps/"] = files["apps/index.html"];
  liveFiles["apps/apps.mjs"] = files["apps/apps.mjs"];
  liveFiles["vendor/njs-engine.js"] += " old";
  liveFiles["examples/example/graph.json"] = '{"v":2}';
  assert.deepEqual(await compareLive(), ["vendor/njs-engine.js", "examples/example/graph.json"]);
  delete liveFiles["examples/example/graph.json"];
  await assert.rejects(compareLive, /HTTP 404/);
  liveFiles["sw.js"] = liveFiles["sw.js"].replace("123abcd", "123abce");
  await assert.rejects(compareLive, /must agree/);
  liveFiles["/"] = "Missing build stamp";
  await assert.rejects(compareLive, /missing/);

  const file = join(scratch, "report.json");
  const run = spawnSync(process.execPath, [fromHere("./executor-contracts.mjs"), "--json", "--site", path, "--report", file],
    { encoding: "utf8" });
  assert.equal(run.status, 2);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), JSON.parse(run.stdout));
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
console.log("✓ executor contracts catch missing nodes, settings, values, wires, protocol changes and incomplete runs");

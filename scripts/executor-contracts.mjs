#!/usr/bin/env node
// Compare the editing surface and exported player in this checkout to real CLI behavior.
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { ROOT } from "./play-engine.mjs";
import { catalogCases, verifyMenus } from "./executors/catalog.mjs";
import { chatPrices, decisionPrices } from "./executors/chat-prices.mjs";
import { chatRequests, labelChatFailures } from "./executors/chat-requests.mjs";
import { checkHeads, checkLocal, commandLine, fixtureMedia, invoke, json, prepare, revision, siteCheckout, synchronized } from "./executors/commands.mjs";
import { differences, format, preview, snapshot, verifySite } from "./executors/contract.mjs";
import { deployment, readDirectory, verifyDeployment } from "./executors/deployment.mjs";
import { audioPrices, checkAudioTerms } from "./executors/audio-prices.mjs";
import { speechRequests, verifySpeechMenus } from "./executors/speech-requests.mjs";
import { estimateCases, verifyEstimates } from "./executors/estimates.mjs";
import { checkGapAnswers, checkGapFixtures, checkGaps, deal, fullKit, gapRounds, gaps, lacks, merge, tables, uses } from "./executors/gaps.mjs";
import { comparable, inspectContract } from "./executors/inspect.mjs";
import { inventory } from "./executors/inventory.mjs";
import { beforePreview, checkObserved, observed, pictureProbe } from "./executors/observed.mjs";
import { packageFiles } from "./executors/package-files.mjs";
import { candidates, guardProbes, inputCases, overrideCoverage, overrides, probes, replayCases, replayFields, settingRefusals } from "./executors/probes.mjs";
import { basicCases, caseId, checkBasicCoverage, checkRuns, checkTraceIds, comparableTraces, mockCoverage, protocols, restoreCaseIds, stageCases, traceEvidence } from "./executors/protocols.mjs";
import { checkProvider, legacyVideo, reviewedVideo } from "./executors/provider.mjs";
import { checkReleases, installPins, readPublication } from "./executors/releases.mjs";
import { basicGroups, runGroups, trackCases, verified, writeReport } from "./executors/report.mjs";
import { browserContract, checkOverlayPlans, checkPlayer, readSite } from "./executors/site.mjs";
import { checkedJpegDecoder, verifyGameRepairs, verifySurveys } from "./executors/surveys.mjs";
import { reviewInventory } from "./executors/video-inventory.mjs";
import { checkCatalogs } from "./executors/model-inventory.mjs";
import { priceInventory, videoPrices } from "./executors/video-prices.mjs";
import { workflowCases } from "./executors/workflow.mjs";

const reference = join(ROOT, "scripts/executors/baseline.json");
const reviewed = () => existsSync(reference) ? readFileSync(reference, "utf8") : null;
const help = `Usage: node scripts/executor-contracts.mjs [options]

  --basic           use this site and sibling JS, Python and Rust checkouts, offline (default)
  --site DIR        read another local Nanoodle site, including uncommitted edits
  --site-ref NAME   fetch a Nanoodle site branch, full commit ID or HEAD in a temporary directory
  --live            check the build served by nanoodle.com and verify its public files
  --companions DIR  use nanoodle-{js,py,rs} in DIR instead of siblings or environment
  --latest          fetch the three upstream HEADs in temporary directories
  --check-heads     require selected SDK commits to match upstream at the end (included with --latest)
  --pinned          fetch scripts/ci-companions.json revisions in temporary directories
  --installed       test nanoodle, nanoodle-py and nanoodle-rs on PATH against the selected sources
  --check-releases  verify npm, PyPI and crates.io downloads, versions and site install commands
  --check-provider  compare six public model lists and verify source-video and audio terms
  --full            also run the entire kit, including slow cases and execution coverage
  --jobs N          concurrent kit cases, from 1 to 16 (default 3)
  --json            write one machine-readable result to stdout
  --report FILE     save progress and the final JSON report to a new file
  --refresh         update the reviewed baseline only after successful verification
  --help            show these options

No API key or external generation. Only --full runs embedded models.
See scripts/executors/README.md for dependencies and coverage.`;

const state = { ok: false, revisions: {}, counts: {}, failures: [], changes: [] };
const log = text => console.error(text);
const compare = prefix => (name, expected, actual) => differences(prefix + "." + name, expected, actual, state.failures);
const brief = value => {
  const text = JSON.stringify(value) ?? "(absent)";
  return text.length > 240 ? text.slice(0, 239) + "…" : text;
};
function describe(items, label) {
  if (!items.length) return;
  console.log(label + " (" + items.length + ")");
  const rows = preview(items);
  for (const { change, path, before, after } of rows) {
    console.log("  " + change + " " + path.replace(/[\p{C}]/gu, " ") + "   " + brief(before) + " → " + brief(after));
  }
  if (items.length > rows.length) console.log("  " + (items.length - rows.length) + " more. Use --json for every difference.");
}
const checkpoint = progress => writeReport(report, state, progress);
const progress = (phase, total) => trackCases(phase, total, checkpoint, log);
function print() {
  if (state.deployment) console.log("nanoodle.com  " + state.deployment.build + "  " +
    Object.keys(state.deployment.sha256).length + " public files read");
  for (const [name, r] of Object.entries(state.revisions)) {
    const installed = r.installed && "installed " + r.installed.command + " " + r.installed.version;
    console.log([name, r.version, r.commit?.slice(0, 12) || "local", r.dirty ? "(modified)" : "", installed].filter(Boolean).join("  "));
  }
  if (state.advertised) console.log("Site commands  player @" + state.advertised.player +
    "  directory @" + (state.advertised.directory || "(missing)"));
  if (state.releases) console.log("Published  npm " + state.releases.js + "  PyPI " + state.releases.py +
    "  crates.io " + state.releases.rs);
  if (state.guide) console.log("Install guide  JS " + (state.guide.js || "(missing)") +
    "  Python " + (state.guide.py || "(missing)") + "  Rust " + (state.guide.rs || "(missing)"));
  const c = state.counts;
  if (c.types) console.log(c.types + " node types, " + c.settings + " settings, " + c.dynamicSettings + " conditional examples, " + c.variants +
    " variants, " + c.incoming + " incoming and " + c.outgoing + " outgoing wires, " + c.refused + " invalid wires");
  if (c.overrideValues) console.log(c.overrideValues + " valid --set values including " + c.choices +
    " choices and " + c.bounds + " numeric bounds, " + c.invalidValues + " refusal cases");
  if (c.inputFields) console.log(c.inputFields + " fields checked through --input");
  if (state.estimates) {
    const { shared, sourceVideo, audio, chat, decision, surfaces } = state.estimates;
    console.log(shared + " shared price cases per SDK, " + sourceVideo + " source-video, " +
      audio + " audio, " + chat + " chat and " + decision + " decision cases per surface");
    for (const [name, result] of Object.entries(surfaces)) {
      console.log("estimates " + name + " " + result.pass + " passed, " + result.fail + " failed");
    }
  }
  if (state.provider) console.log("NanoGPT video catalog  " + Object.keys(state.provider).join(", "));
  if (c.overlayPlans) console.log(c.overlayPlans + " video placements compared between the editor and JavaScript");
  if (c.makerModules) console.log("Verified " + c.makerExports + " exports in " + c.makerModules +
    " maker modules and " + c.browserExports + " exports in " + c.browserModules + " browser modules");
  if (c.starterSteps) console.log("Starter workflow inspected with " + c.starterSteps + " steps");
  if (state.workflowFile) console.log("Editor download " + state.workflowFile.extension + " (" + state.workflowFile.type + ")");
  if (c.apps) console.log(c.apps + " directory apps inspected, " + c.localApps + " classified as local");
  if (c.replayCases) console.log(c.replayInputs + " inputs and " + c.replaySettings + " settings replayed through CLI flags");
  if (c.inspections) console.log(c.inspections + " CLI inspections, " + c.editorControls + " card controls, " + c.playerSettings + " player settings, " +
    c.runControls + " run controls, " + c.sharedFiles + " shared files, " + c.kitCases + " cases in the inventory");
  if (c.speechModels) console.log(c.speechRequests + " loopback requests per CLI for " + c.speechModels + " reviewed speech models");
  if (c.chatModels) console.log(c.chatRequests + " loopback requests per CLI for " + c.chatModels + " reviewed chat models");
  if (state.observed) console.log("Compared request structures in " + state.observed.http +
    " cases and successful report structures in " + state.observed.reports + " cases");
  for (const k of runGroups) if (state[k]) {
    for (const [name, { pass, skip, fail }] of Object.entries(state[k])) {
      console.log([k, name, pass + " passed,", fail + " failed,", skip + " skipped"].join(" "));
    }
  }
  for (const { type, missing, why } of state.knownGaps ?? []) {
    console.log("Known gap  " + type + "  " + missing.join(", ") + " must answer unknown-node-type. " + why);
  }
  if (state.videoCatalog) {
    console.log(state.videoCatalog.models + " public video models compared with the reviewed catalog index");
    describe(state.videoCatalog.changes, "Public video catalog changes for review");
    describe(state.videoCatalog.duringRun, "Video catalog changes during verification");
  }
  if (state.modelCatalogs) {
    const { models, changes, duringRun, scheduled = [], staleSchedules = [] } = state.modelCatalogs;
    console.log("Other public model lists  " + Object.entries(models).map(([name, n]) => name + " " + n).join(", "));
    if (scheduled.length) console.log(scheduled.length + " field changes match reviewed UTC pricing windows");
    if (staleSchedules.length) console.log("Stale or invalid chat pricing windows (" + staleSchedules.length + ") " +
      brief(staleSchedules).replace(/[\p{C}]/gu, " "));
    describe(changes.filter(row => !scheduled.includes(row.path)), "Model changes for review");
    describe(duringRun, "Model changes during verification");
  }
  if (state.error) console.error(state.error);
  describe(state.failures, "Compatibility failures");
  describe(state.changes, state.refreshed ? "Baseline updated" : "Changes since the reviewed baseline");
  if (state.failures.some(d => /^freshness\.(site|js|py|rs)\.(commit|clean|checkout)\b/.test(d.path))) {
    console.log("The selected revisions are no longer current or have local edits. Recheck the latest revisions.");
  }
  if (state.failures.some(d => /^gaps\.(py|rs)\./.test(d.path))) {
    console.log("An executor on the list of known gaps gave another answer than unknown-node-type. Once it has the step, take the entry out of scripts/executors/gaps.mjs.");
  }
  if (state.failures.length) console.log("Fix compatibility failures before refreshing the baseline.");
  else if (state.changes.length && !state.refreshed) console.log("Review each change before using --refresh.");
  console.log(state.ok ? "Executor contracts " + verified(state.knownGaps) + "." : "Executor contracts failed.");
}

async function inspectAll(temp, rounds, asked, site, reportViolations) {
  const tick = progress("inspect", state.counts.inspectionRuns);
  for (const { cmds, suffix, cases } of rounds) for (const probe of cases) {
    const label = probe.name + suffix, file = join(temp, label + ".json");
    writeFileSync(file, JSON.stringify(probe.graph));
    // JavaScript answers the graphs of the others too. The table of the last one is the one they were made from.
    const { spec } = asked[cmds.at(-1).name];
    let reference;
    for (const cmd of cmds) {
      const check = compare("inspect." + cmd.name + "." + label);
      const before = state.failures.length;
      try {
        const report = JSON.parse(await invoke(cmd, temp, "inspect", file, "--json"));
        if (reportViolations) check("schema", [], reportViolations(report, "inspect"));
        inspectContract(spec, site, probe, report, check);
        const shape = comparable(report);
        if (cmd.name === "js") reference = shape;
        else if (reference) check("vsJS", reference, shape);
        state.counts.inspections++;
      } catch (error) {
        check("result", "valid inspection", error.message);
      }
      tick(label, cmd, { status: state.failures.length === before ? "pass" : "fail" });
    }
  }
}

async function verify(options, temp) {
  const original = reviewed(), baseline = original === null ? null : JSON.parse(original);
  const provider = reviewedVideo(), legacy = legacyVideo();
  const observe = index => { state.videoCatalog = reviewInventory(index, state.videoCatalog); };
  let initialCatalogs;
  if (options["check-provider"]) {
    log("Comparing public NanoGPT catalogs and checking source-video and audio rules");
    state.provider = await checkProvider(provider, compare("provider"), undefined, observe);
    const { snapshot, ...summary } = await checkCatalogs(compare("provider"));
    checkAudioTerms(snapshot.audio, compare("provider"));
    initialCatalogs = snapshot;
    // Do not rewrite the whole inventory on every progress checkpoint.
    state.modelCatalogs = summary;
  }
  if (options["check-releases"]) {
    log("Verifying executor versions and archives from npm, PyPI and crates.io");
    Object.assign(state, await readPublication({ download: true, check: compare("releases") }));
  }
  if (options.live) {
    log("Reading the editor, service worker, player and engine served by nanoodle.com");
    state.deployment = await deployment();
  }
  const root = await siteCheckout(options, temp, log, state.deployment?.build);
  state.revisions.site = revision(root, options.report);
  checkpoint({ phase: "executors" });
  const { dirs, cmds, versions } = await prepare(options, temp, log);
  if (options.installed) log("Checking the three installed executors on PATH against the selected revisions");
  // The release job compares these files with the npm package, wheel and
  // exact crate it just installed. Limit hashing to fresh upstream clones.
  if (options.latest && options.installed && state.releases) state.sourceFiles = packageFiles(dirs);
  const cli = {};
  for (const cmd of cmds) {
    const version = versions[cmd.name];
    state.revisions[cmd.name] = { ...revision(dirs[cmd.name], options.report), version };
    const { surface, reported } = await commandLine(cmd, version, temp, compare(cmd.name));
    cli[cmd.name] = surface;
    if (options.installed) {
      // Like `node -- bin/nanoodle.mjs`, this stops Node from reading
      // --env-file itself. Test older packages with their original syntax.
      if (cmd.name === "js" && surface.launcherSeparator) {
        cmd.argv.push(surface.launcherSeparator);
        cmd.text = cmd.argv.join(" ");
      }
      state.revisions[cmd.name].installed = { command: cmd.text, version: reported };
    }
  }
  compare("cli")("py.flags", cli.js.flags, cli.py.flags);
  compare("cli")("rs.flags", cli.js.flags.filter(flag => !["--pay", "--timeout"].includes(flag)), cli.rs.flags);
  log("Checking the bundled engine, shared files and browser request parity");
  const { sharedFiles, sharedAssets, bundles } = await synchronized(dirs, compare("sync"), root);
  Object.assign(state.counts, { sharedFiles }, bundles);
  const spec = json(join(dirs.js, "conformance/nodes.json"));
  const schema = json(join(dirs.js, "docs/report.schema.json"));
  const { settings: imageOptions } = json(join(dirs.js, "src/page-assets/image-settings.json"));
  checkGaps(spec, compare("gaps"));
  state.knownGaps = Object.entries(gaps).map(([type, { missing, why }]) => ({ type, missing, why }));
  checkpoint({ phase: "browser" });
  const ports = candidates(spec);
  log("Loading every card, saving the graph and checking player declarations");
  const site = await readSite(ports, root, compare("apps"));
  state.advertised = site.workflow.advertised;
  state.workflowFile = site.editor.workflowFile;
  if (state.releases) {
    const guide = join(root, "guide/run-headless.html");
    state.guide = installPins(existsSync(guide) ? readFileSync(guide, "utf8") : "");
    checkReleases(state.releases, state.revisions, state.advertised, compare("releases"), state.guide);
  }
  if (state.deployment) {
    log("Comparing public files and directory workflows with the deployed commit");
    await verifyDeployment(state.deployment, root, site.player.apps, compare("deployment"));
  }
  state.counts.editorControls = Object.values(site.editor.registry).reduce((count, card) =>
    count + Object.values(card.controls).flat().length + Object.values(card.widgets || {}).flat().length, 0);
  state.counts.runControls = Object.keys(site.editor.runControls).length;
  const source = path => import(pathToFileURL(join(dirs.js, path)).href);
  const sdk = await source("src/browser.mjs");
  const engine = browserContract(sdk);
  if (site.editor.engine.editMedia) {
    const media = await source("src/edit-source.mjs");
    engine.editMedia = Object.keys(media).filter(k => typeof media[k] === "function").sort();
  }
  if (site.editor.engine.replyEdits) {
    const { placeEdits, inFence } = await source("src/game.mjs");
    engine.replyEdits = Object.entries({ inFence, placeEdits }).filter(([, edit]) => typeof edit === "function").map(([name]) => name);
  }
  compare("site")("engine", engine, site.editor.engine);
  const mediaTools = await import(pathToFileURL(join(root, "vendor/media-tools/media-tools.mjs")).href);
  const videoOverlay = await source("src/video-overlay.mjs");
  state.counts.overlayPlans = checkOverlayPlans(mediaTools.overlayPlan, videoOverlay.overlayPlan, compare("site"));
  verifySite(spec, site, ports, compare("site"));
  const { cases: generated, counts } = probes(spec, site, ports), saved = [...site.apps];
  if (site.starter) {
    saved.unshift(site.starter);
    state.counts.starterSteps = site.starter.graph.nodes.length;
  }
  const names = cmds.map(c => c.name), asked = tables(names, spec, site, { ports, cases: generated, extra: saved });
  const { cases } = asked[names[0]], inspections = deal(cmds, name => asked[name].cases);
  state.counts.apps = site.apps.length;
  state.counts.localApps = Object.values(site.player.apps).filter(a => a.local).length;
  Object.assign(state.counts, counts, { inspections: 0, batches: inspections.reduce((n, r) => n + r.cases.length, 0),
    inspectionRuns: inspections.reduce((n, r) => n + r.cases.length * r.cmds.length, 0) });
  site.player.controls = await checkPlayer(root, spec, cases, compare("player"));
  state.counts.playerSettings = site.player.controls.defaults.length;
  const { runAll, loadCases, reportViolations } = await source("conformance/run.mjs");
  const kit = join(dirs.js, "conformance/cases"), entries = loadCases(kit);
  const fixtures = inventory(entries, compare("fixtures"));
  checkGapFixtures(entries, compare("gaps.fixtures"));
  const estimates = estimateCases(dirs.js);
  fixtures.estimates = estimates.groups;
  fixtures.estimateCases = estimates.cases.length;
  const chat = chatPrices(), decision = decisionPrices(), audio = audioPrices();
  fixtures.audio = audio.inventory;
  const speech = speechRequests();
  fixtures.speech = speech.inventory;
  Object.assign(state.counts, { speechModels: speech.menus.length, speechRequests: speech.requests, speechRequestCases: speech.cases.length });
  fixtures.chat = chat.inventory;
  fixtures.decision = decision.inventory;
  const video = Array.from(videoPrices({ ...legacy, ...provider }));
  state.counts.kitCases = entries.length;
  state.counts.caseGroups = Object.keys(fixtures.groups).length;
  state.counts.httpGroups = Object.keys(fixtures.http).length;
  let batch;
  try {
    batch = stageCases(basicCases(entries), kit, temp, baseline?.fixtures);
    fixtures.files = batch.files;
    // The released packages don't include the kit. Keep just the node declarations
    // so CI can check which step actually finished in each recorded response.
    fixtures.mockNodes = Object.fromEntries(batch.selected.map(({ id, case: fixture }) =>
      [id, Object.fromEntries(fixture.graph.nodes.map(n => [n.id, n.type]))]));
  } catch (error) {
    // Still report independent browser, inspect and input compatibility.
    state.error = error.message;
  }
  // Surface changed declarations as soon as they are available. Retain them
  // in the report even if a later CLI or provider fixture fails to start.
  const current = { ...snapshot(spec, site, schema), cli, imageOptions, sharedAssets, bundles, fixtures, provider: priceInventory(video) };
  if (baseline) differences("contract", { ...baseline, protocols: undefined, basicCases: undefined, replayFields: undefined }, current, state.changes);
  else state.changes.push({ path: "contract", change: "added", after: "no reviewed baseline" });
  if (state.changes.length) log(state.changes.length + " changes before execution, including " +
    preview(state.changes, 6).map(c => c.path).join(", "));
  const { settingKit } = await source("src/setting-kit.mjs");
  verifyMenus(site, settingKit, compare("site"));
  verifySpeechMenus(speech.menus, settingKit, compare("site"));
  compare("sync")("report schema checker", "function", typeof reportViolations);
  if (batch) {
    state.media = await fixtureMedia(options.full ? entries : batch.selected, temp);
    if (state.media.missing.length) {
      const needs = state.media.missing.map(m => m.name + " for " + m.case);
      throw new Error("FFmpeg is missing the encoders needed to prepare these fixtures. Install a build with " + needs.join(", ") + ".");
    }
  }
  const decodeSpriteBytes = batch && await checkedJpegDecoder(source);
  log("Checking library forecasts and independent video, audio, chat and decision quotes in both pages and SDKs");
  checkpoint({ phase: "estimates" });
  state.estimates = await verifyEstimates({ root, dirs, temp, versions, installed: options.installed,
    fixtures: estimates.cases, video, audio: audio.cases, chat: chat.cases, decision: decision.cases }, compare("estimates"));

  log("Inspecting " + state.counts.batches + " graph batches in the CLIs");
  await inspectAll(temp, inspections, asked, site, reportViolations);

  current.basicCases = state.basicCases = {};
  // casesOf(name) gives the cases of one executor. Without a known gap they are the same for all three.
  async function checkCases(name, casesOf, { capture = false, coverage = false, rounds = deal(cmds, casesOf) } = {}) {
    const check = compare(name), results = [], listed = rounds.flatMap(r => r.cases.map(c => c.name + r.suffix));
    if (Object.hasOwn(basicGroups, name)) state.counts[basicGroups[name]] = listed.length;
    const tick = progress(name, rounds.reduce((n, r) => n + r.cases.length * r.cmds.length, 0));
    for (const [i, round] of rounds.entries()) {
      const directory = join(temp, name + (i || ""));
      mkdirSync(directory);
      writeFileSync(join(directory, "cases.json"), JSON.stringify(round.cases));
      const result = await runAll({ cmds: round.cmds, cases: directory, jobs: options.jobs, coverage,
        show: capture && "contract" }, (id, cmd, r) => tick(caseId(id) + round.suffix, cmd, r));
      restoreCaseIds(result);
      if (coverage) checkBasicCoverage(round, result, check);
      results.push(result);
    }
    const result = merge(cmds, rounds, results);
    state[name] = result.summary;
    const ids = result.cases.map(c => c.label);
    check("cases", listed, ids);
    if (Object.hasOwn(basicGroups, name)) {
      check("unique", ids.length, new Set(ids).size);
      state.basicCases[name] = ids;
    }
    if (name === "chatRequests") {
      const batches = new Map(rounds.flatMap(r => r.cases).map(f => [f.name, f]));
      for (const { id, results } of result.cases) for (const run of Object.values(results)) {
        if (run?.failures) run.failures = labelChatFailures(batches.get(id), run.failures);
      }
    }
    checkRuns(result, false, check);
    return result;
  }
  if (site.workflow.error) compare("workflow")("run", "completed", site.workflow.error);
  else {
    log("Checking the editor, player and directory links, saved files and overrides");
    // Preserve the exact UTF-8 file and suffix. Keep the browser's suggested
    // title out of paths and exercise spaces and non-ASCII names in every CLI.
    const { name, text } = site.workflow.download;
    const path = join(temp, "Århus edit" + extname(name));
    writeFileSync(path, text, { flag: "wx", mode: 0o600 });
    const files = workflowCases(site.workflow, site.editor.runControls, compare("workflow"), path);
    await checkCases("workflow", () => files);
  }
  const settings = Object.fromEntries(names.map(name => [name, overrides(asked[name].spec, asked[name].cases)]));
  const { valid, invalid, values } = settings[names[0]];
  Object.assign(state.counts, overrideCoverage(spec, cases, valid, compare("overrides.coverage")));
  for (const name of names) if (asked[name].spec !== spec) {
    overrideCoverage(asked[name].spec, asked[name].cases, settings[name].valid, compare("overrides.coverage." + name));
  }
  // Executors with a known gap have fewer inputs and settings to probe.
  // The counts at the top level still describe the complete JavaScript table.
  log("Checking setting overrides (" + names.map(name => name + " " + settings[name].values +
    " valid, " + settings[name].invalid.length + " refused").join(" · ") + ")");
  Object.assign(state.counts, { overrideValues: values, invalidValues: invalid.length });
  await checkCases("overrides", name => guardProbes(asked[name].spec, [...settings[name].valid, ...settings[name].invalid]));

  const inputs = Object.fromEntries(names.map(name => [name, inputCases(asked[name].spec)]));
  log("Checking --input access, locks and wires (" + names.map(name => name + " " +
    inputs[name].count + " fields").join(" · ") + ")");
  state.counts.inputFields = inputs.js.count;
  await checkCases("inputs", name => guardProbes(asked[name].spec, inputs[name].cases));

  const known = gapRounds(cmds);
  if (known.length) {
    log("Checking that the known gaps are still there: " + state.knownGaps.map(g => g.type + " in " + g.missing.join(" and ")).join(", "));
    checkGapAnswers(await checkCases("gaps", undefined, { rounds: known, capture: true }), compare("gaps"));
  }

  log("Checking saved, wired and overridden video and speech choices against fixed catalogs");
  const catalogs = catalogCases().concat(speech.cases);
  await checkCases("catalog", () => catalogs);

  if (!batch) return;
  const { selected, pending } = batch;
  if (pending.length && !options.refresh) {
    state.error = "Review these changed basic fixtures before using --refresh\n  " + pending.join("\n  ");
    return;
  }
  const { decodePng } = await source("src/local-media.mjs");
  log("Running local media and loopback provider fixtures in all three CLIs");
  const has = (name, { graph }) => !uses(graph, lacks(name));
  const result = await checkCases("mock", name => selected.map(c => c.case).filter(c => has(name, c)), { capture: true, coverage: true });
  state.mockCoverage = mockCoverage(result);
  const traces = await protocols(result, spec, decodePng, compare("mock"), undefined, name => lacks(name));
  const replay = replayCases(spec, selected);
  state.replayFields = current.replayFields = replayFields(replay.cases);
  if (baseline) differences("contract.replayFields", baseline.replayFields, current.replayFields, state.changes);
  Object.assign(state.counts, { replayInputs: replay.inputs, replaySettings: replay.settings });
  log("Replaying saved values through --input and --set and comparing requests and results");
  const runs = await checkCases("replay", name => replay.cases.filter(c => has(name, c)), { capture: true, coverage: true });
  if (baseline) differences("contract.basicCases", baseline.basicCases, current.basicCases, state.changes);
  const repeated = await protocols(runs, spec, decodePng, compare("replay"), replay.cases.map(c => c.name), name => lacks(name));
  // Compare the original JPEG hashes before normalizing the sheets. An
  // absent trace is only valid if every executor failed that case.
  for (const { name } of replay.cases) {
    if (Object.hasOwn(traces, name) && Object.hasOwn(repeated, name)) compare("replay")("saved." + name, traces[name], repeated[name]);
  }
  for (const [group, run, captured] of [["mock", result, traces], ["replay", runs, repeated]]) {
    const check = compare(group);
    await verifySurveys(run, captured, site.labels, decodeSpriteBytes, check);
    await verifyGameRepairs(run, captured, decodeSpriteBytes, check);
    checkTraceIds(run.cases, captured, check);
  }
  state.protocolEvidence = { mock: traceEvidence(traces), replay: traceEvidence(repeated) };
  current.protocols = traces;
  if (baseline) differences("contract.protocols", comparableTraces(baseline.protocols, result.cases), traces, state.changes);

  if (options.full) {
    const sampling = chatRequests();
    Object.assign(state.counts, { chatModels: sampling.models, chatRequests: sampling.requests, chatRequestCases: sampling.cases.length });
    log("Checking " + sampling.requests + " requests for " + sampling.models + " chat models per CLI on loopback");
    await checkCases("chatRequests", () => sampling.cases);
    const refusals = Object.fromEntries(names.map(name => [name, settingRefusals(settings[name].valid, asked[name].ports)]));
    state.counts.refusalCases = refusals[names[0]].length;
    log("Checking locked and wired setting refusals (" +
      names.map(name => name + " " + refusals[name].length).join(" · ") + ")");
    await checkCases("refusals", name => refusals[name]);
    log("Measuring each executor's JPEG dimensions before Game makes a preview");
    const { headerSize } = await source("src/picture-size.mjs");
    const photos = await checkCases("pictures", () => [pictureProbe(entries, compare("pictures"))], { capture: true });
    state.beforePreview = {};
    for (const [name, r] of Object.entries(photos.cases[0]?.results || {})) {
      if (r.status === "pass") state.beforePreview[name] = beforePreview(r.detail, headerSize, compare("pictures." + name));
      delete r.detail;
    }
    log("Running the full conformance kit including slow and serial tests");
    const tick = progress("full", entries.length * cmds.length);
    const { cmds: able, known: left } = fullKit(cmds, entries);
    const args = { cmds: able, cases: kit, jobs: options.jobs, coverage: true };
    const full = await runAll({ ...args, slow: true, show: "contract" }, (id, cmd, r) => {
      tick(id, cmd, r);
      // The callback receives the actual case result. Keep only the structure,
      // so the run never accumulates a whole suite of media and transcripts.
      if (r.status === "pass" && r.detail) {
        r.observed = observed(id, r.detail, headerSize, compare("full." + cmd.name + "." + id), state.beforePreview[cmd.name]);
      }
      delete r.detail;
    });
    state.full = full.summary;
    state.coverage = full.coverage;
    state.skips = full.cases.flatMap(c => Object.entries(c.results).filter(([, r]) => r.status === "skip")
      .map(([command, r]) => ({ id: c.id, command, reason: r.reason })));
    checkRuns(full, true, compare("full"), left);
    state.observed = checkObserved(full.cases, compare("full.observed"));
    compare("full")("cases", entries.map(c => c.id), full.cases.map(c => c.id));
    const runnable = Object.keys(spec.nodes).filter(type => spec.nodes[type].runs !== "never").sort();
    for (const { name } of cmds) compare("full")(name + ".types", runnable, Object.keys(full.coverage?.[name] || {}).sort());
    // The kit itself requires coverage of all runnable types, including the ones missing by design.
    compare("full")("complete", names.every(name => !left.types(name).some(type => runnable.includes(type))), full.ok);
  }
  checkpoint({ phase: "freshness" });
  const check = compare("freshness");
  if (options.latest || options["check-heads"] || options["site-ref"] || options.live || state.releases || options["check-provider"]) {
    log("Checking whether the selected versions changed during verification");
    state.checkedAtEnd = await checkHeads(options, state.revisions, check);
    if (state.deployment) {
      const end = await deployment();
      state.checkedAtEnd.live = end.build;
      check("live", state.deployment.build, end.build);
      if (end.build === state.deployment.build) await readDirectory(end, root, site.player.apps);
      for (const [file, digest] of Object.entries(end.sha256)) check("live." + file, state.deployment.sha256[file], digest);
    }
    if (options["check-provider"]) {
      state.checkedAtEnd.provider = await checkProvider(provider, compare("freshness.provider"), undefined, observe);
      const final = await checkCatalogs(compare("freshness.provider"), initialCatalogs);
      checkAudioTerms(final.snapshot.audio, compare("freshness.provider"));
      const staleSchedules = [...new Set([...state.modelCatalogs.staleSchedules, ...final.staleSchedules])];
      state.modelCatalogs = { ...final, staleSchedules, initial: state.modelCatalogs.models,
        initialSnapshot: initialCatalogs, initialChatObservedAt: state.modelCatalogs.chatObservedAt };
      state.checkedAtEnd.modelCatalogs = final.models;
    }
    if (state.releases) {
      Object.assign(state.checkedAtEnd, await readPublication());
      check("releases", state.releases, state.checkedAtEnd.releases);
      check("releaseFiles", state.releaseFiles, state.checkedAtEnd.releaseFiles);
    }
  }
  const installed = await checkLocal({ site: root, ...dirs }, state.revisions, cmds, temp, options.report, check);
  if (options.installed) (state.checkedAtEnd ??= {}).installed = installed;
  check("reviewedVideo", provider, reviewedVideo());
  check("legacyVideo", legacy, legacyVideo());
  check("baseline", "unchanged", original === reviewed() ? "unchanged" : "edited during verification");
  if (options.refresh && !state.failures.length) {
    const file = reference + "." + process.pid + ".tmp";
    try {
      writeFileSync(file, format(current) + "\n", { flag: "wx" });
      renameSync(file, reference);
    } finally {
      rmSync(file, { force: true });
    }
    state.refreshed = true;
  }
  state.ok = !state.failures.length && (!state.changes.length || !!state.refreshed);
}

const options = { jobs: { type: "string", default: "3" } };
for (const key of ["site", "site-ref", "companions", "report"]) options[key] = { type: "string" };
for (const key of ["live", "latest", "check-heads", "check-releases", "check-provider", "pinned", "installed", "basic", "full", "refresh", "help", "json"]) {
  options[key] = { type: "boolean" };
}
let args, temp, report;
try {
  args = parseArgs({ options }).values;
  if (args.help) {
    console.log(help);
  } else {
    if ([args.latest, args.pinned, args.companions !== undefined].filter(Boolean).length > 1 || args.companions === "") {
      throw new Error("Choose one of --latest, --pinned or --companions DIR.");
    }
    if (args.basic && args.full) throw new Error("Choose one of --basic or --full.");
    if (args.site === "" || args["site-ref"] === "" || [args.site, args["site-ref"], args.live].filter(Boolean).length > 1) {
      throw new Error("Choose one of --site DIR, --site-ref NAME or --live.");
    }
    args.jobs = Number(args.jobs);
    if (!Number.isInteger(args.jobs) || args.jobs < 1 || args.jobs > 16) throw new Error("--jobs must be an integer from 1 to 16.");
    if (args.report !== undefined) report = openSync(args.report, "wx", 0o600);
    checkpoint({ phase: "setup" });
    temp = mkdtempSync(join(tmpdir(), "noodle-contract-"));
    await verify(args, temp);
    process.exitCode = state.ok ? 0 : 1;
  }
} catch (error) {
  state.error = error.message;
  process.exitCode = 2;
} finally {
  if (temp) rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  if (report !== undefined) {
    try {
      writeReport(report, state);
    } catch (error) {
      state.ok = false;
      state.error = "Could not write the report. " + error.message;
      process.exitCode = 2;
    } finally {
      closeSync(report);
    }
  }
  if (!args?.help) {
    if (process.argv.includes("--json")) console.log(JSON.stringify(state));
    else print();
  }
}

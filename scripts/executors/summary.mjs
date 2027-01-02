#!/usr/bin/env node
// Render an existing JSON report for review. Never copy request bodies,
// credentials, local file paths or child process output into a job summary.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { catalogArea, runGroups, verified } from "./report.mjs";

const sources = { site: "Nanoodle", js: "JavaScript", py: "Python", rs: "Rust" };
const code = s => "`" + String(s).replace(/[^\p{L}\p{N} _+./$#:[\]{}!?=,-]/gu, " ").slice(0, 100) + "`";

function source(name, revision) {
  const { commit, dirty, version, installed } = revision;
  const repo = "nanoodle" + (name === "site" ? "" : "-" + name);
  const ref = /^[\da-f]{40}$/.test(commit) ?
    "[" + code(commit.slice(0, 10)) + "](https://github.com/nanoodlecom/" + repo + "/commit/" + commit + ")" : "local";
  const cli = installed ? installed.version === version ? " (installed)" : " · installed " + code(installed.version) : "";
  return sources[name] + " " + ref + (dirty ? " (modified)" : "") + (version ? " " + code(version) : "") + cli;
}

function area(path) {
  if (/^(?:freshness\.)?provider\.catalogs\./.test(path)) return "Model catalogs";
  if (path.startsWith("freshness.provider.")) return "Provider specifications";
  if (/^freshness\.(releases|releaseFiles|installed)\b/.test(path)) return "Published versions";
  if (/^freshness\.live\b/.test(path)) return "Deployed files";
  if (/^(contract\.player\.starter|apps\.starter|inspect\.\w+\.starter)\b/.test(path)) return "Starter workflow";
  if (/^contract\.player\.(apps|directory)\b/.test(path)) return "Directory apps";
  if (/^contract\.nodes\.[^.]+$/.test(path)) return "Node types";
  if (/^contract\.nodes\./.test(path)) {
    if (/^contract\.nodes\.[^.]+\.(output\w*|extraOutputPorts)\b/.test(path)) return "Outputs";
    if (/^contract\.nodes\.[^.]+\.(input\w*|wireable\w*|portAliases)\b/.test(path)) return "Inputs and wires";
    if (/\.(settings|conditionalSettings)\b/.test(path)) return "Settings and options";
    return "Node definitions";
  }
  if (/^contract\.fixtures\.(?:estimates|estimateCases|chat|decision)(?:\.|$)/.test(path)) return "Price fixtures";
  if (/^contract\.fixtures\.http\./.test(path)) return "HTTP fields and routes";
  if (/^contract\.fixtures\.mockNodes\b/.test(path)) return "Simulated requests";
  if (/^contract\.protocols\./.test(path)) {
    return /\.requests\b/.test(path) ? "Recorded requests" : "Recorded results and traces";
  }
  if (/^player\.(dynamic-)?locked\./.test(path)) return "Locked player controls";
  if (/^site\.player\./.test(path)) return "Player";
  const key = path.replace(/^contract\./, "").split(".")[0];
  const groups = {
    estimates: "Price forecasts", provider: "Provider specifications", videoCatalog: "Video catalog",
    modelCatalogs: "Model catalogs",
    editor: "Editor", runControls: "Run controls", designControls: "Design controls", player: "Player",
    engine: "Browser engine", graphFormat: "Saved workflows", workflowFile: "Saved workflows",
    report: "Report schema", cli: "CLI interface",
    imageOptions: "Image options", videoOptions: "Video options", fixtures: "Shared cases",
    sharedAssets: "Shared runtime assets", bundles: "Bundled modules and exports", basicCases: "Basic cases",
    replayFields: "CLI replays",
    sync: "Generated and shared files", freshness: "Revisions",
    deployment: "Deployed files", releases: "Published versions",
    site: "Editor and engine", apps: "Directory apps", inspect: "CLI inspections", workflow: "Workflow runs",
    overrides: "Setting overrides", inputs: "Input overrides", catalog: "Model catalog",
    gaps: "Known gaps", chatRequests: "Chat model requests", mock: "Simulated requests", replay: "CLI replays", full: "Full suite", refusals: "Refusals", pictures: "Pictures",
  };
  return Object.hasOwn(groups, key) ? groups[key] : "Other";
}

function table(rows, title) {
  if (!rows.length) return [];
  const lines = ["### " + title + " (" + rows.length + ")", "",
    "| Area | Added | Removed | Changed | Examples |", "| --- | ---: | ---: | ---: | --- |"];
  for (const [group, items] of Map.groupBy(rows, row => catalogArea(row) ?? area(row.path))) {
    const counts = ["added", "removed", "changed"].map(kind => items.filter(i => i.change === kind).length);
    const examples = new Set();
    // Show each kind of listing change even when the first page is all additions.
    const sample = group === "Model listings" ? [...Map.groupBy(items, row => row.change).values()]
      .map(list => list[0]).concat(items) : items;
    for (const { path, change, before, after } of sample) {
      // Show both kinds of catalog issue even when all three CLIs fail
      // each of several numbered variants. Keep exact paths in the JSON.
      let example = path.replace(/^contract\./, "")
        .replace(/^catalog\.(?:js|py|rs)\.cases#([\w-]+)-\d+$/, "$1");
      if (path.startsWith("chatRequests.") && Array.isArray(after)) {
        const model = after.find(item => item?.model)?.model;
        if (model) example += " " + model;
      }
      const entry = change === "added" ? after : before;
      if (change !== "changed" && typeof entry === "string" &&
          /^(basicCases\.\w+|nodes\..+\.(options|inputPorts|wireableFields|extraOutputPorts)|cli\.\w+\.(flags|commands)|player\.(dynamic-)?locked\.(settings|inputs)|player\.directory\.(direct|filters|links|slotFields))$/.test(example)) {
        example += " " + entry;
      }
      if (group === "Model listings") example = change + " " + example;
      const amounts = group === "Model rates" && Number.isFinite(before) && Number.isFinite(after)
        ? " " + code(before) + " → " + code(after) : "";
      examples.add(code(example) + amounts);
      if (examples.size === (group === "Node types" || group === "Model listings" ? 24 : 4)) break;
    }
    lines.push("| " + [group, ...counts, [...examples].join(", ")].join(" | ") + " |");
  }
  return [...lines, ""];
}

export function markdown(report) {
  const { ok, revisions, counts, failures, changes, deployment, refreshed, error } = report;
  if (typeof ok !== "boolean" || !revisions || !counts || !Array.isArray(failures) || !Array.isArray(changes)) {
    throw new Error("Expected a JSON report from scripts/executor-contracts.mjs");
  }
  const status = error || report.progress ? "incomplete" : ok ? verified(report.knownGaps) : failures.length ? "failed" : "needs review";
  const lines = ["## Executor compatibility " + status, "",
    Object.keys(sources).filter(k => revisions[k]).map(k => source(k, revisions[k])).join("  \n"), ""];
  if (deployment) lines.push("Live build " + code(deployment.build) + " · " +
    Object.keys(deployment.sha256).length + " public files read", "");
  if (report.workflowFile) lines.push("Editor download " + code(report.workflowFile.extension) +
    " · " + code(report.workflowFile.type), "");
  if (report.advertised) lines.push("Site commands · player " + code(report.advertised.player) +
    " · directory " + code(report.advertised.directory || "missing"), "");
  if (report.releases) lines.push("Published · npm " + code(report.releases.js) +
    " · PyPI " + code(report.releases.py) + " · crates.io " + code(report.releases.rs), "");
  if (report.guide) lines.push("Install guide · JavaScript " + code(report.guide.js || "missing") +
    " · Python " + code(report.guide.py || "missing") + " · Rust " + code(report.guide.rs || "missing"), "");
  if (counts.types && counts.kitCases) lines.push(counts.types + " node types · " + counts.settings + " settings · " +
    counts.inspections + " CLI inspections · " + counts.kitCases + " cases in the inventory", "");
  if (counts.incoming && counts.outgoing) lines.push(counts.incoming + " input wires · " + counts.outgoing +
    " output wires · " + counts.refused + " rejected wires", "");
  if (counts.choices && counts.bounds) lines.push(counts.choices + " choices · " + counts.bounds + " numeric bounds · " +
    counts.inputFields + " CLI input fields", "");
  if (report.protocolEvidence?.mock && report.protocolEvidence.replay) lines.push(Object.keys(report.protocolEvidence.mock).length +
    " saved traces · " + Object.keys(report.protocolEvidence.replay).length + " replays with " +
    counts.replayInputs + " inputs and " + counts.replaySettings + " settings supplied through CLI flags", "");
  if (report.estimates) {
    const { shared, sourceVideo, audio, chat, decision, surfaces } = report.estimates;
    lines.push(shared + " shared price cases per SDK and " + sourceVideo +
      " source-video" + (audio ? ", " + audio + " audio" : "") + (chat ? ", " + chat + " chat and " + decision + " decision" : "") +
      " cases per surface. Rust has no estimator.", "",
      "| Price checks | Passed | Failed |", "| --- | ---: | ---: |");
    for (const [name, row] of Object.entries(surfaces)) {
      lines.push("| " + (sources[name] || code(name)) + " | " + row.pass + " | " + row.fail + " |");
    }
    lines.push("");
  }
  if (report.provider) lines.push("Public NanoGPT video terms checked for " +
    Object.keys(report.provider).length + " models.", "");
  if (report.videoCatalog) {
    const { models, changes, duringRun } = report.videoCatalog;
    lines.push(models + " public video models compared with the catalog index.", "");
    if (changes.length || duringRun.length) {
      lines.push("Video catalog notices cover all video models. Independent price checks cover the reviewed source jobs.", "",
        ...table(changes, "Public catalog changes for review"), ...table(duringRun, "Catalog changes during verification"));
    }
  }
  if (report.modelCatalogs) {
    const { models, changes, duringRun, scheduled = [], staleSchedules = [] } = report.modelCatalogs;
    const review = changes.filter(row => !scheduled.includes(row.path));
    lines.push("Other public model lists · " + Object.entries(models).map(([kind, n]) => code(kind) + " " + code(n)).join(" · "), "",
      ...table(review, "Other model changes for review"), ...table(duringRun, "Other model changes during verification"));
    if (scheduled.length) lines.push(scheduled.length +
      " field changes match reviewed UTC pricing windows. The JSON report retains each change.", "");
    if (staleSchedules.length) lines.push("Stale or invalid chat pricing windows (" + staleSchedules.length +
      ") " + staleSchedules.slice(0, 10).map(code).join(", "), "");
  }
  if (counts.overlayPlans) lines.push(counts.overlayPlans + " video placements compared between the editor and JavaScript.", "");
  if (counts.speechModels) lines.push(counts.speechRequests + " loopback requests per CLI for " +
    counts.speechModels + " reviewed speech models.", "");
  if (counts.chatModels) lines.push(counts.chatRequests + " loopback requests per CLI for " +
    counts.chatModels + " reviewed chat models.", "");
  if (report.workflow || report.overrides) {
    lines.push("| CLI | Passed | Failed | Skipped |", "| --- | ---: | ---: | ---: |");
    for (const name of ["js", "py", "rs"]) {
      const runs = runGroups
        .map(key => report[key]?.[name]).filter(Boolean);
      const totals = ["pass", "fail", "skip"].map(key => runs.reduce((n, r) => n + r[key], 0));
      lines.push("| " + [sources[name], ...totals].join(" | ") + " |");
    }
    lines.push("");
  }
  if (report.knownGaps?.length) {
    lines.push("### Known gaps (" + report.knownGaps.length + ")", "",
      "These steps are left out for these executors only. Each of them has to answer `unknown-node-type` there. The list is `scripts/executors/gaps.mjs`.", "",
      "| Step | Missing in | Why |", "| --- | --- | --- |",
      ...report.knownGaps.map(({ type, missing, why }) => "| " + code(type) + " | " + missing.map(name => sources[name]).join(", ") + " | " + String(why).replace(/[|<>@`\p{C}]/gu, " ") + " |"), "");
  }
  if (report.media?.missing?.length) {
    lines.push("FFmpeg needs " + report.media.missing.map(m => code(m.name) + " for " + code(m.case)).join(", ") + ".", "");
  }
  if (report.progress) {
    const { phase, completed, total, failed, skipped } = report.progress;
    const counts = [completed, total, failed, skipped].every(Number.isSafeInteger) ?
      " · " + completed + "/" + total + " completed · " + failed + " failed · " + skipped + " skipped" : "";
    lines.push("Last checkpoint · " + code(phase) + counts, "",
      "There is no final verdict. The table only includes finished stages.", "");
  } else if (error) lines.push("Verification stopped early. Check the log for the setup or execution error.", "");
  if (failures.some(f => f.path.startsWith("freshness."))) lines.push("Recheck the selected revisions before accepting this result.", "");
  lines.push(...table(failures, "Compatibility differences"), ...table(changes, refreshed ? "Baseline updates" : "Changes since review"));
  if (failures.length || changes.length || report.skips?.length) {
    lines.push("One issue can affect many fields. The JSON report lists every difference and any skipped cases.", "");
  }
  return lines.join("\n");
}

if (resolve(process.argv[1] || "") === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) throw new Error("Usage: node scripts/executors/summary.mjs REPORT.json");
  process.stdout.write(markdown(JSON.parse(readFileSync(process.argv[2], "utf8"))));
}

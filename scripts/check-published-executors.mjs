// Exercise release selection, provenance and launch paths entirely offline.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { packageFiles } from "./executors/package-files.mjs";
import { reviewedVideo } from "./executors/provider.mjs";
import { checkSnapshot, expectedCommit, installCommands, installedFiles, installedPath, publicationFor } from "./ci-published-executors.mjs";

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
  crate: { sha256: createHash("sha256").update(crate).digest("hex"), size: crate.length },
};
const current = { releases, releaseFiles };
const behind = { releases: { ...releases, js: "0.9.9" } };
let calls = 0, waits = 0;
const pause = ms => { assert.equal(ms, 30_000); waits++; };
const selected = await publicationFor(releases, () => calls++ ? current : behind, pause);
assert.deepEqual(selected, { ...current, attempts: 2 });
assert.equal(waits, 1);
await assert.rejects(publicationFor(releases, () => ({ releases: { ...behind.releases, rs: "1.0.4" } }), pause), /Stale/);
await assert.rejects(publicationFor(releases, () => { throw new Error("Bad metadata"); }, pause), /Bad metadata/);
await assert.rejects(publicationFor({ ...releases, py: null }, () => current, pause), /Missing or ambiguous/);
assert.equal(waits, 1);
await assert.rejects(publicationFor(releases, () => behind, pause), /did not catch up/);
assert.equal(waits, 11);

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
const revisions = { site: { commit } }, provider = reviewedVideo();
const checkedAtEnd = { live: build, installed: releases, releases, releaseFiles, provider };
for (const [name, version] of Object.entries(releases)) {
  revisions[name] = { version, installed: { version }, commit };
  checkedAtEnd[name] = commit;
}
const report = { ok: true, ...current, revisions, checkedAtEnd, provider, sourceFiles, guide: releases, deployment: { build } };
const baseline = JSON.parse(readFileSync(new URL("./executors/baseline.json", import.meta.url)));
const sourceVideo = Object.values(baseline.provider).reduce((n, row) => n + row.cases, 0);
const shared = Object.keys(baseline.fixtures.estimates).length;
const page = { pass: sourceVideo, fail: 0 }, sdk = { pass: sourceVideo + shared, fail: 0 };
const surfaces = { editor: page, player: page, js: sdk, py: sdk };
report.estimates = { shared, sourceVideo, surfaces };
report.videoCatalog = { models: Object.keys(provider).length, snapshot: provider, changes: [], duringRun: [] };
const ok = { pass: 1, fail: 0, skip: 0 };
for (const group of ["workflow", "overrides", "inputs", "catalog", "mock", "replay"]) report[group] = { js: ok, py: ok, rs: ok };
checkSnapshot(setup, report);
assert.throws(() => checkSnapshot(setup, { ...report, replay: { js: ok, py: ok } }), /replay checks for rs/);
assert.throws(() => checkSnapshot(setup, { ...report, estimates: { ...report.estimates, surfaces: { ...surfaces, py: page } } }),
  /price checks for py/);
assert.throws(() => checkSnapshot(setup, { ...report, sourceFiles: { ...sourceFiles, py: {} } }), /package.py.estimate.py/);
for (const changed of [{ ok: false }, { progress: {} }, { revisions: { site: { commit: build + "8".repeat(33) } } },
  { deployment: { build: "abcdef0" } }, { videoCatalog: null }, { estimates: { ...report.estimates, sourceVideo: 0 } }, behind, { releaseFiles: {} }, { provider: null },
  { guide: behind.releases }, { sourceFiles: undefined }, { revisions: { ...revisions, py: { commit } } },
  ...[{ live: "abcdef0" }, { js: null }, { rs: "abcdef0" }, { installed: {} }, { releases: {} }, { releaseFiles: {} }, { provider: {} }]
    .map(change => ({ checkedAtEnd: { ...checkedAtEnd, ...change } }))]) {
  assert.throws(() => checkSnapshot(setup, { ...report, ...changed }));
}
console.log("Verified published executor install checks, bounded rollout waits and exact deployment matching.");

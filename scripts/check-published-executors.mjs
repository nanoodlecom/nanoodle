// Exercise release selection, provenance and launch paths entirely offline.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { checkSnapshot, expectedCommit, installCommands, installedPath, publicationFor } from "./ci-published-executors.mjs";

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
} finally {
  rmSync(root, { recursive: true, force: true });
}

const setup = { ...selected, expected: commit, build, guide: releases };
const revisions = { site: { commit } }, provider = { test: { id: "test" } };
const checkedAtEnd = { live: build, installed: releases, releaseFiles, provider };
for (const [name, version] of Object.entries(releases)) {
  revisions[name] = { installed: { version }, commit };
  checkedAtEnd[name] = commit;
}
const report = { ok: true, ...current, revisions, checkedAtEnd, provider, guide: releases, deployment: { build } };
checkSnapshot(setup, report);
for (const changed of [{ ok: false }, { progress: {} }, { revisions: { site: { commit: build + "8".repeat(33) } } },
  { deployment: { build: "abcdef0" } }, behind, { releaseFiles: {} }, { provider: null },
  { guide: behind.releases }, { revisions: { ...revisions, py: { commit } } },
  ...[{ live: "abcdef0" }, { js: null }, { rs: "abcdef0" }, { installed: {} }, { releaseFiles: {} }, { provider: {} }]
    .map(change => ({ checkedAtEnd: { ...checkedAtEnd, ...change } }))]) {
  assert.throws(() => checkSnapshot(setup, { ...report, ...changed }));
}
console.log("Verified published executor install checks, bounded rollout waits and exact deployment matching.");

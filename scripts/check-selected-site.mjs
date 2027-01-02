#!/usr/bin/env node
// Old sites can have permissive probes or no test suite at all. Run the
// current probes against just the runtime files, then break each page.
import assert from "node:assert/strict";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execute, siteChecks, siteCheckout } from "./executors/commands.mjs";
import { checkedSite, probeSite } from "./lib/probe-site.mjs";
import { ROOT } from "./play-engine.mjs";
import { sharedFiles } from "./sync-video-reference.mjs";

assert.equal(probeSite([]), ROOT);
assert.equal(checkedSite([]), ROOT);
for (const args of [["--site"], ["--site", "--check"], ["--site= "], ["--site", ".", "--site=."]]) {
  assert.throws(() => probeSite(args), /--site/);
}
const site = mkdtempSync(join(tmpdir(), "nanoodle runtime "));
try {
  assert.equal(checkedSite(["--check", "--site", site]), site);
  assert.equal(checkedSite(["--site=" + site, "--check"]), site);
  assert.throws(() => checkedSite(["--site", site]), /--check/);
  assert.throws(() => checkedSite(["--site=" + site]), /--check/);

  mkdirSync(join(site, "scripts/lib"), { recursive: true });
  for (const file of sharedFiles) copyFileSync(join(ROOT, "scripts", file), join(site, "scripts", file));
  for (const file of ["index.html", "play.html"]) copyFileSync(join(ROOT, file), join(site, file));
  cpSync(join(ROOT, "vendor"), join(site, "vendor"), { recursive: true });
  assert.equal(await siteCheckout({ site }), site);

  const probes = new Map();
  for (const [dir, script, ...args] of siteChecks(site)) {
    assert.equal(dir, ROOT, script);
    assert.deepEqual(args.slice(-2), ["--site", site], script);
    const run = () => execute([process.execPath, script, ...args], dir);
    const { stdout } = await run();
    // The full executor command always requires the sibling SDK. These
    // standalone site checks can also run without a source checkout.
    if (!/^⊘/m.test(stdout)) probes.set(script, run);
  }
  const editProbes = ["check-patchling-vendor", "check-motion-director"];
  for (const script of ["check-wired-ports", "check-njs-editor-delegation", "check-njs-delegation", "check-chat-temperature",
                        "check-default-models", "check-hardware-contract", "check-trained-inputs", "check-video-modes",
                        "check-video-modalities", ...editProbes]) {
    assert(probes.has("scripts/" + script + ".mjs"), script);
  }
  // The pack in a downloaded app can be stale even when both pages are current.
  // Exercise it separately from the modules loaded by the editor.
  for (const file of ["vendor/patchling-app.js", "vendor/patchling/index.js"]) {
    writeFileSync(join(site, file), 'throw new Error("Broken edit library in the selected site");');
    for (const script of editProbes) await assert.rejects(probes.get("scripts/" + script + ".mjs"), /failed/, script);
    copyFileSync(join(ROOT, file), join(site, file));
  }
  // An accidental fallback to the checker's own pages would still pass.
  writeFileSync(join(site, "index.html"), "<!doctype html><title>No editor</title>");
  writeFileSync(join(site, "play.html"), "<!doctype html><title>No player</title>");
  for (const [script, run] of probes) await assert.rejects(run, /failed/, script);
  console.log("Verified the selected editor and player independently of their test scripts.");
} finally {
  rmSync(site, { recursive: true, force: true });
}

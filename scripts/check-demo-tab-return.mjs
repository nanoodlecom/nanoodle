#!/usr/bin/env node
// Demo tab-return restoration (initial-moment Cycle 11, 2026-12-02).
//
// Running the starter sample, switching to another workspace tab, and
// switching back used to strip the demo treatment from the results:
// applyGraphData repaints carried-over results via showResult(), which
// rebuilds the result DOM — the honesty badge (DOM-only, inserted by
// markDemoResult) vanished and the sample film came back parked at 0:00,
// because markDemoResult also owns the film's only play() call and
// nothing on the repaint path called it. Measured live (Cycle 11):
// film paused at 0 for a full 60 s after a way-back return, 0 badges.
//
// Contract pinned here (source-level, offline — no browser, no spend):
//  1. applyGraphData, after its carried-over repaint loop, re-applies
//     markDemoResult to repainted nodes.
//  2. The restoration is gated on the starter (demoMode() non-null) AND
//     signed-out (no key) — a signed-in visitor's real results are never
//     badged or autoplayed by a tab switch.
//  3. The gate is typeof/try-guarded so harnesses that extract
//     applyGraphData alone (without the demo helpers) skip it silently.
//  4. markDemoResult itself is unchanged: badge early-return intact, so
//     restoration never double-badges a result that kept its badge.

import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const IDX = readFileSync(join(ROOT, "index.html"), "utf8");

let fail = 0;
const ok = (c, m) => { if (!c) { fail++; console.log("  ✗ " + m); } else console.log("  ✓ " + m); };

function extractFn(src, name) {
  const start = src.indexOf("function " + name + "(");
  if (start === -1) throw new Error(name + "() not found in index.html");
  let depth = 0;
  for (let j = src.indexOf("{", start); j < src.length; j++) {
    if (src[j] === "{") depth++;
    else if (src[j] === "}" && --depth === 0) return src.slice(start, j + 1);
  }
  throw new Error("could not brace-match " + name + "()");
}

const apply = (() => { try { return extractFn(IDX, "applyGraphData"); } catch (_) { return ""; } })();
ok(apply.length > 0, "applyGraphData exists");

// 1. Restoration call present, after the repaint loop.
const repaintAt = apply.indexOf("showResult(n); setStatus(n, \"done\")");
const restoreAt = apply.indexOf("markDemoResult(n)");
ok(restoreAt !== -1, "applyGraphData re-applies markDemoResult to repainted results");
ok(repaintAt !== -1 && restoreAt > repaintAt, "restoration runs after the carried-over repaint");

// 2. Gated on starter + signed-out.
ok(/demoMode\(\)/.test(apply.slice(Math.max(0, restoreAt - 400), restoreAt + 20)), "restoration is gated on demoMode() (the starter only)");
ok(/getKey\(\)/.test(apply.slice(Math.max(0, restoreAt - 400), restoreAt + 20)), "restoration is gated on getKey() (signed-out only)");

// 3. Guarded for extraction harnesses.
ok(/typeof markDemoResult/.test(apply) && /typeof demoMode/.test(apply), "restoration is typeof-guarded (extraction harnesses skip it)");

// 4. markDemoResult unchanged in the ways that matter here.
const mark = (() => { try { return extractFn(IDX, "markDemoResult"); } catch (_) { return ""; } })();
ok(/querySelector\("\.demobadge"\)\) return/.test(mark), "markDemoResult still returns early on an already-badged result (no double-badge)");
ok(/\.play\(\)/.test(mark), "markDemoResult still owns the film play() call the restoration relies on");

console.log(fail ? `check-demo-tab-return: ${fail} FAILED` : "check-demo-tab-return: all passed");
process.exit(fail ? 1 : 0);

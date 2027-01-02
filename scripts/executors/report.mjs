import { ftruncateSync, writeSync } from "node:fs";

// Each published CLI must run the entire reviewed selection. Preserve the
// individual names so replacing one case with a duplicate cannot pass.
// A name that ends in @js or @py+rs ran only there. See gaps.mjs.
export const basicGroups = {
  workflow: "workflowCases", overrides: "overrideCases", inputs: "inputCases",
  catalog: "catalogCases", mock: "mockCases", replay: "replayCases", gaps: "gapCases",
};

// Keep the CLI and Actions totals in step as full-only checks are added.
export const runGroups = [...Object.keys(basicGroups), "chatRequests", "refusals", "pictures", "full"];

// A passing check still leaves the listed steps unavailable in some executors.
export function verified(knownGaps) {
  const n = knownGaps?.length;
  return n ? "verified with " + n + " known gap" + (n === 1 ? "" : "s") : "verified";
}

// Always use the private file descriptor reserved at startup. A stopped
// run should leave its latest evidence, but never a successful verdict.
export function writeReport(fd, state, progress) {
  if (fd === undefined) return;
  const record = progress ? { ...state, ok: false, error: "Verification is incomplete.", progress } : state;
  const data = Buffer.from(JSON.stringify(record) + "\n");
  for (let offset = 0; offset < data.length;) {
    const n = writeSync(fd, data, offset, data.length - offset, offset);
    if (!n) throw new Error("Could not finish writing the executor report");
    offset += n;
  }
  ftruncateSync(fd, data.length);
}

// Keep the existing stderr log. Limit disk writes even when thousands of
// related cases fail together. Final phase totals come from the kit itself.
export function trackCases(phase, total, save, log, now = Date.now) {
  let last = now(), completed = 0, failed = 0, skipped = 0;
  save({ phase, completed, total, failed, skipped });
  return (id, cmd, result) => {
    completed++;
    if (result.status === "fail") failed++;
    if (result.status === "skip") skipped++;
    const time = now();
    const due = completed === total || completed % 250 === 0 || time - last >= 60_000 ||
      (failed === 1 && result.status === "fail");
    if (due) {
      save({ phase, completed, total, failed, skipped, last: { id, command: cmd.name, status: result.status } });
      last = time;
    }
    if (!due && result.status === "pass") return;
    const detail = result.reason || result.failures?.[0]?.at;
    log([phase, completed + "/" + total, cmd.name, id, result.status, detail].filter(Boolean).join(" "));
  };
}

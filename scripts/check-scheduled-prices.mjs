#!/usr/bin/env node
// Fixed UTC snapshots of the reviewed chat discount, with no provider calls.
import assert from "node:assert/strict";
import { mock } from "node:test";
import { ENDPOINTS } from "./lib/model-endpoints.mjs";
import { catalogKinds, checkCatalogs, reviewedIndex } from "./executors/model-inventory.mjs";
import { scheduledRates, scheduledTransition } from "./executors/scheduled-prices.mjs";
import { markdown } from "./executors/summary.mjs";

const standard = { prompt: 0.285, completion: 1.14, cacheReadInputPer1kTokens: 0.000006,
  currency: "USD", unit: "per_million_tokens" };
const discounted = { ...standard, prompt: 0.1425, completion: 0.57, cacheReadInputPer1kTokens: 0.000003 };
const list = { inputPer1kTokens: 0.000285, outputPer1kTokens: 0.00114, cacheReadInputPer1kTokens: 0.000006 };
const half = { inputPer1kTokens: 0.0001425, outputPer1kTokens: 0.00057, cacheReadInputPer1kTokens: 0.000003 };
const weekdays = ["mon", "tue", "wed", "thu", "fri"];
const utc = hour => new Date(Date.UTC(2027, 0, 1, hour)).toISOString(); // Friday
const time = hour => Date.parse(utc(hour));
function row(start, end, active) {
  return structuredClone({
    pricing: active ? discounted : standard,
    effective_pricing: {
      currency: "USD", unit: "per_1k_tokens", source: "schedule", pricing_type: "scheduled",
      list_price: list, effective_price: active ? half : { ...list }, discount_percentage: active ? 50 : 0,
      updated_at: "2026-12-20T01:44:39.000Z", valid_from: utc(start), valid_until: utc(end),
    },
    pricing_adjustments: [{
      active, kind: "recurring_utc_window", timezone: "UTC", label: "off_peak",
      applies_to: ["prompt", "completion", "cache_read"], discount_percentage: 50, multiplier: 0.5,
      effective_from: "2026-08-16T16:00:00.000Z",
      current_window_valid_from: utc(start), current_window_valid_until: utc(end),
      windows: [
        { days: weekdays, start_time: "00:00", end_time: "01:00" },
        { days: weekdays, start_time: "04:00", end_time: "06:00" },
        { days: weekdays, start_time: "10:00", end_time: "24:00" },
        { days: ["sat", "sun"], start_time: "00:00", end_time: "24:00" },
      ],
    }],
  });
}

const base = row(1, 4, false), sale = row(4, 6, true);
for (const [start, end, active] of [[0, 1, true], [1, 4, false], [4, 6, true], [6, 10, false],
  [10, 24, true], [24, 48, true], [48, 72, true], [72, 73, true]]) {
  const observed = row(start, end, active);
  assert.deepEqual(scheduledRates(observed), { standard, discounted });
  for (const reviewed of [base, sale]) {
    assert(scheduledTransition(reviewed, observed, time(start)));
    assert(scheduledTransition(reviewed, observed, time(end) - 1));
    assert.equal(scheduledTransition(reviewed, observed, time(start) - 1), null);
    assert.equal(scheduledTransition(reviewed, observed, time(end)), null);
  }
}

// Even a plausible new rule or price must be reviewed before it is trusted.
for (const edit of [
  r => { r.pricing.prompt += 1e-15; }, r => { r.pricing.completion = "0.57"; },
  r => { r.pricing.cacheReadInputPer1kTokens *= 1000; }, r => { r.pricing.cacheWrite = 0; },
  r => { r.pricing.unit = "per_1k_tokens"; }, r => { r.effective_pricing.currency = "EUR"; },
  r => { r.effective_pricing.effective_price.outputPer1kTokens = 0; },
  r => { r.effective_pricing.discount_percentage = 0; }, r => { r.effective_pricing.valid_from = utc(5); },
  r => { r.effective_pricing.updated_at = utc(2); }, r => { r.effective_pricing.valid_until = "bad"; },
  r => { r.pricing_adjustments[0].current_window_valid_until = utc(7); },
  r => { r.pricing_adjustments[0].active = false; }, r => { r.pricing_adjustments[0].timezone = "CET"; },
  r => { r.pricing_adjustments[0].applies_to.pop(); }, r => { r.pricing_adjustments[0].multiplier = 0.7; },
  r => { r.pricing_adjustments[0].effective_from = utc(7); }, r => { r.pricing_adjustments.push({}); },
  r => { r.pricing_adjustments[0].windows[0].end_time = "02:00"; },
  r => { r.pricing_adjustments[0].kind = "promotional_utc_window"; },
  r => { r.pricing.prompt *= 2; r.effective_pricing.list_price.inputPer1kTokens *= 2;
    r.effective_pricing.effective_price.inputPer1kTokens *= 2; },
]) {
  const altered = structuredClone(sale);
  edit(altered);
  assert.equal(scheduledTransition(base, altered, time(5)), null, String(edit));
}
for (const broken of [null, [], [{ days: ["sun"], start_time: "24:00", end_time: "00:00" }],
  [{ days: ["fri", "fri"], start_time: "04:00", end_time: "06:00" }],
  [{ days: ["fri"], start_time: "04:00", end_time: "06:60" }],
  [{ days: ["fri"], start_time: "04:00", end_time: "06:01" }],
  [{ days: ["fri"], start_time: "04:00", end_time: "06:00", extra: true }]]) {
  const altered = structuredClone(sale);
  altered.pricing_adjustments[0].windows = broken;
  assert.equal(scheduledRates(altered), null);
}

const ids = ["writer", "writer.v4.1", "writer.v4.1:thinking"];
const chat = row => Object.fromEntries(ids.map(id => [id, structuredClone(row)]));
const catalogs = rows => Object.fromEntries(catalogKinds.map(k => [k, k === "chat" ? rows : { other: {} }]));
const baseline = catalogs(chat(base));
async function compare(rows, previous = baseline, delayAudio) {
  const request = async url => {
    const kind = catalogKinds.find(k => url === "https://api.nano-gpt.com" + ENDPOINTS[k]);
    if (kind === "audio" && delayAudio) await delayAudio();
    const data = Object.entries(catalogs(rows)[kind]).map(([id, value]) => ({ id, ...value }));
    return Response.json({ object: "list", data, meta: { count: data.length } });
  };
  return checkCatalogs(key => assert.fail(key), previous, request, baseline);
}

const clock = mock.method(Date, "now", () => time(5));
try {
  const result = await compare(chat(sale));
  assert.deepEqual(result.staleSchedules, []);
  assert.equal(result.changes.length, 36);
  assert.deepEqual(result.scheduled, result.changes.map(c => c.path));
  assert.deepEqual(result.changes, result.duringRun);
  assert.throws(() => reviewedIndex({ ok: true, checkedAtEnd: { modelCatalogs: result.models },
    modelCatalogs: { ...result, initial: result.models } }), /stable/);
  const mixed = chat(sale);
  mixed.writer.route = "extra";
  mixed.writer["pricing.prompt"] = "ambiguous";
  mixed["writer.v4.1"].pricing.unreviewed = true;
  const reported = await compare(mixed, result.snapshot);
  assert.equal(reported.duringRun.length, 3);
  assert.equal(reported.scheduled.length, 23);
  assert(!reported.scheduled.includes("modelCatalogs.chat.writer.pricing.prompt"));
  assert(!reported.scheduled.some(path => path.includes("writer.v4.1.") || path.endsWith(".route")));
  // A slower family crossing the boundary cannot change when chat was read.
  const stable = await compare(chat(sale), result.snapshot, async () => {
    await new Promise(resolve => setImmediate(resolve));
    clock.mock.mockImplementation(() => time(6));
  });
  assert.deepEqual(stable.scheduled, result.scheduled);
  assert.deepEqual(stable.duringRun, []);
  assert.deepEqual(JSON.parse(reviewedIndex({ ok: true, checkedAtEnd: { modelCatalogs: stable.models },
    modelCatalogs: { ...stable, initial: result.models } })), result.snapshot);
  const stale = await compare(chat(sale));
  assert.equal(stale.changes.length, 36);
  assert.deepEqual(stale.scheduled, []);
  assert.deepEqual(stale.staleSchedules, ids);
  const expired = await compare(chat(base));
  assert.deepEqual(expired.changes, []);
  assert.deepEqual(expired.duringRun, []);
  assert.deepEqual(expired.staleSchedules, ids);
  const report = { ok: true, counts: {}, revisions: {}, changes: [], failures: [],
    checkedAtEnd: { modelCatalogs: expired.models }, modelCatalogs: { ...expired, initial: expired.models } };
  assert.match(markdown(report), /Stale or invalid chat pricing windows \(3\).*writer\.v4\.1/);
  assert.throws(() => reviewedIndex(report), /stable/);
  clock.mock.mockImplementation(() => time(1));
  assert.deepEqual((await compare(chat(base))).staleSchedules, []);
  assert.deepEqual((await compare(chat(sale))).staleSchedules, ids);
  const invalid = chat(base);
  invalid.writer.effective_pricing.valid_until = "bad";
  assert.deepEqual((await compare(invalid)).staleSchedules, ["writer"]);
} finally { clock.mock.restore(); }

console.log("Verified recurring UTC prices, stale and malformed offers, and complete catalog drift offline.");

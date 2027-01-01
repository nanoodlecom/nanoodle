// Recognize the reviewed recurring UTC discount only. The provider supplies
// observations, never the rule or the list prices used to predict them.
import { isDeepStrictEqual as same } from "node:util";

const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const dayMinutes = 24 * 60, weekMinutes = days.length * dayMinutes;
const rates = ["inputPer1kTokens", "outputPer1kTokens", "cacheReadInputPer1kTokens"];
const stamp = text => {
  const ms = typeof text === "string" && text.length === 24 ? Date.parse(text) : NaN;
  return Number.isFinite(ms) && new Date(ms).toISOString() === text ? ms : NaN;
};

function minute(text) {
  if (text === "24:00") return dayMinutes;
  if (typeof text !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(text)) return NaN;
  return Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
}

// Keep only the instants when the price changes. Adjacent daily discounts
// can form one continuous window, including across Saturday/Sunday.
function weeklyChanges(windows) {
  if (!Array.isArray(windows) || !windows.length) return null;
  const slots = [];
  for (const window of windows) {
    const { days: names, start_time, end_time } = window ?? {};
    const start = minute(start_time), end = minute(end_time);
    if (!same(window, { days: names, start_time, end_time }) || !(start < end) ||
        !Array.isArray(names) || !names.length || !names.every(name => days.includes(name))) return null;
    for (const name of names) {
      const offset = days.indexOf(name) * dayMinutes;
      slots.push({ start: offset + start, end: offset + end });
    }
  }
  slots.sort((a, b) => a.start - b.start);
  const changes = [];
  for (const { start, end } of slots) {
    const previousEnd = changes.at(-1)?.minute ?? -1;
    if (start < previousEnd) return null;
    if (start === previousEnd) changes.pop();
    else changes.push({ minute: start, active: true });
    changes.push({ minute: end, active: false });
  }
  if (changes[0].minute === 0 && changes.at(-1).minute === weekMinutes) {
    changes.shift();
    changes.pop();
  }
  // A permanent discount has no finite validity window to check.
  return changes.length ? changes : null;
}

// Only prompt and completion change units. The cache rate remains per 1k
// even in the public per_million_tokens object.
const million = price => ({
  prompt: price.inputPer1kTokens * 1000, completion: price.outputPer1kTokens * 1000,
  cacheReadInputPer1kTokens: price.cacheReadInputPer1kTokens, currency: "USD", unit: "per_million_tokens",
});
const prices = ({ pricing, effective_pricing, pricing_adjustments }) =>
  ({ pricing, effective_pricing, pricing_adjustments });

function schedule(row) {
  const rule = row?.pricing_adjustments?.[0], info = row?.effective_pricing;
  if (rule?.kind !== "recurring_utc_window" || !info?.list_price) return null;
  const changes = weeklyChanges(rule.windows), starts = stamp(rule.effective_from), updated = stamp(info.updated_at);
  const list = info.list_price;
  if (!changes || !rates.every(key => Number.isFinite(list[key]) && list[key] * 0.5 > 0) ||
      Object.keys(list).length !== rates.length || !Number.isFinite(starts) || !Number.isFinite(updated)) return null;
  const half = Object.fromEntries(rates.map(key => [key, list[key] * 0.5]));
  const standard = million(list), discounted = million(half);
  if (!Number.isFinite(standard.prompt) || !Number.isFinite(standard.completion)) return null;

  function quote(at) {
    if (!Number.isFinite(at) || at < starts || at < updated) return null;
    const day = new Date(at);
    if (!Number.isFinite(day.getTime())) return null;
    const sunday = day.setUTCHours(0, 0, 0, 0) - day.getUTCDay() * dayMinutes * 60_000;
    const elapsed = (at - sunday) / 60_000;
    const previous = changes.findLast(change => change.minute <= elapsed);
    const next = changes.find(change => change.minute > elapsed);
    const active = (previous ?? changes.at(-1)).active;
    const start = sunday + (previous?.minute ?? changes.at(-1).minute - weekMinutes) * 60_000;
    const end = sunday + (next?.minute ?? changes[0].minute + weekMinutes) * 60_000;
    if (start < starts || start < updated) return null;
    const valid_from = new Date(start).toISOString(), valid_until = new Date(end).toISOString();
    return {
      pricing: active ? discounted : standard,
      effective_pricing: {
        currency: "USD", unit: "per_1k_tokens", pricing_type: "scheduled", source: "schedule",
        list_price: list, effective_price: active ? half : list, discount_percentage: active ? 50 : 0,
        updated_at: info.updated_at, valid_from, valid_until,
      },
      pricing_adjustments: [{
        kind: "recurring_utc_window", label: "off_peak", timezone: "UTC", windows: rule.windows,
        applies_to: ["prompt", "completion", "cache_read"], discount_percentage: 50, multiplier: 0.5,
        effective_from: rule.effective_from, active, current_window_valid_from: valid_from,
        current_window_valid_until: valid_until,
      }],
    };
  }

  // The index may have been recorded at either price. Validate its own
  // interval before using it to recognize any later observation.
  const before = quote(stamp(info.valid_from));
  return before && same(before, prices(row)) ? { before, quote, standard, discounted } : null;
}

export function scheduledRates(row) {
  const plan = schedule(row);
  return plan ? { standard: plan.standard, discounted: plan.discounted } : null;
}

// A stale cached response can exactly match the reviewed snapshot. Check
// validity even if there are no changed fields to classify.
export function staleSchedule(row, at) {
  const info = row.effective_pricing;
  if (info?.pricing_type === "scheduled" &&
      !(stamp(info.valid_from) <= at && at < stamp(info.valid_until))) return true;

  // One-off discounts can have just an end time and no effective_pricing.
  // Inactive offers describe past or upcoming prices, not the current quote.
  const offers = row.pricing_adjustments;
  return Array.isArray(offers) && offers.some(offer => {
    if (offer?.kind !== "promotional_utc_window" || offer.active === false) return false;
    return offer.active !== true || !(at < stamp(offer.valid_until)) ||
      ["valid_from", "effective_from"].some(key => Object.hasOwn(offer, key) && !(stamp(offer[key]) <= at));
  });
}

export function scheduledTransition(reviewed, observed, now) {
  const plan = schedule(reviewed), after = plan?.quote(now);
  return after && observed && same(after, prices(observed)) ? { before: plan.before, after } : null;
}

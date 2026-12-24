#!/usr/bin/env node
// Holiday dates and files (offline). Runs the date functions from index.html for every day of many years in this
// machine's time zone and in others, and loads each file in vendor/holidays the way the editor asks for it.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { inAllLanguages } from "./lib/editor-i18n.mjs";

const root = new URL("../", import.meta.url), src = readFileSync(new URL("index.html", root), "utf8");
const from = src.indexOf("function holidaySeason(date){"), to = src.indexOf("let holidayScene = null;");
assert.ok(from > 0 && to > from, "the holiday calendar is in index.html");
const { holidaySeason, holidayDay, HOLIDAY_DAYS, inUnitedStates } = vm.runInNewContext(src.slice(from, to) + "\n;({ holidaySeason, holidayDay, HOLIDAY_DAYS, inUnitedStates })", { Date, Intl });

// Written down from almanacs, not worked out by the code under test. Month and day.
const easter = { 2026:"04-05", 2027:"03-28", 2028:"04-16", 2029:"04-01", 2030:"04-21", 2031:"04-13", 2032:"03-28", 2033:"04-17", 2034:"04-09", 2035:"03-25", 2036:"04-13", 2037:"04-05", 2038:"04-25", 2039:"04-10", 2040:"04-01" };
const mothers = { 2026:10, 2027:9, 2028:14, 2029:13, 2030:12, 2031:11, 2032:9, 2033:8, 2034:14, 2035:13, 2036:11, 2037:10, 2038:9, 2039:8, 2040:13 };
const fathers = { 2026:21, 2027:20, 2028:18, 2029:17, 2030:16, 2031:15, 2032:20, 2033:19, 2034:18, 2035:17, 2036:15, 2037:21, 2038:20, 2039:19, 2040:17 };
const thanks = { 2026:26, 2027:25, 2028:23, 2029:22, 2030:28, 2031:27, 2032:25, 2033:24, 2034:23, 2035:22, 2036:27, 2037:26, 2038:25, 2039:24, 2040:22 };
const pad = n => String(n).padStart(2, "0"), keyOf = d => pad(d.getMonth() + 1) + "-" + pad(d.getDate());
const fixed = { "12-24":"christmas-eve", "12-25":"christmas-day", "12-31":"new-years-eve", "01-01":"new-years-day", "02-14":"valentines-day", "03-17":"st-patricks-day", "07-04":"independence-day" };
for (let n = 25; n <= 31; n++) fixed["10-" + n] = "halloween";
const american = ["mothers-day", "fathers-day", "independence-day", "thanksgiving"];

// Every day of 2026 to 2040, at the first and last moment of the day, in the United States and elsewhere.
const seen = {};
for (let year = 2026; year <= 2040; year++) {
  const expected = { ...fixed, ["05-" + pad(mothers[year])]:"mothers-day", ["06-" + pad(fathers[year])]:"fathers-day" };
  const [m, d] = easter[year].split("-").map(Number);
  for (let n = 0; n < 3; n++) expected[keyOf(new Date(year, m - 1, d - n))] = "easter";
  for (let n = 0; n < 4 && thanks[year] + n <= 30; n++) expected[keyOf(new Date(year, 10, thanks[year] + n))] = "thanksgiving";   // December belongs to Christmas
  for (let at = new Date(year, 0, 1); at.getFullYear() === year; at = new Date(year, at.getMonth(), at.getDate() + 1)) {
    const key = keyOf(at), last = new Date(year, at.getMonth(), at.getDate(), 23, 59, 59, 999), want = expected[key] || "";
    for (const when of [at, last]) {
      assert.equal(holidayDay(when, true), want, when.toString());
      assert.equal(holidayDay(when, false), american.includes(want) ? "" : want, "outside the US, " + when);
      const season = holidaySeason(when);
      assert.equal(season, key >= "12-01" && key <= "12-25" ? "christmas" : key >= "12-26" || key <= "01-05" ? "new-year" : "", when.toString());
      if (want) assert.equal(HOLIDAY_DAYS[want].season || "", season, want + " belongs to its season");
    }
    if (want) seen[want] = (seen[want] || 0) + 1;
  }
}
assert.deepEqual(Object.keys(seen).sort(), Object.keys(HOLIDAY_DAYS).sort(), "every scene has a date");
for (const day of Object.keys(HOLIDAY_DAYS)) assert.equal(!!HOLIDAY_DAYS[day].us, american.includes(day), day);

if (!process.env.HOLIDAY_ZONE) {
  for (const TZ of ["Pacific/Kiritimati", "Asia/Kolkata", "America/St_Johns", "America/Sao_Paulo", "Pacific/Pago_Pago"])
    execFileSync(process.execPath, [fileURLToPath(import.meta.url)], { env:{ ...process.env, TZ, HOLIDAY_ZONE:"1" }, stdio:["ignore", "ignore", "inherit"] });

  const zone = { DateTimeFormat:() => ({ resolvedOptions:() => ({ timeZone:zone.name }) }) };
  const where = vm.runInNewContext(src.slice(from, to) + "\n;inUnitedStates", { Date, Intl:zone });
  for (const name of ["America/New_York", "America/Indiana/Knox", "America/Boise", "America/Phoenix", "America/Los_Angeles", "America/Nome", "Pacific/Honolulu", "America/Puerto_Rico", "Pacific/Guam", "US/Central"])
    { zone.name = name; assert.equal(where(), true, name); }
  for (const name of ["America/Toronto", "America/Mexico_City", "America/Sao_Paulo", "America/Argentina/Buenos_Aires", "Europe/London", "Asia/Tokyo", "Pacific/Auckland", "UTC", "", undefined])
    { zone.name = name; assert.equal(where(), false, String(name)); }

  // Each day has a file, and each file only defines things until it is called.
  for (const [day, { file }] of Object.entries(HOLIDAY_DAYS)) {
    const url = new URL("vendor/holidays/" + file + ".mjs", root);
    assert.ok(existsSync(url), day + " has a file");
    assert.equal(typeof (await import(url)).default, "function", file + ".mjs loads without a page");
  }
  // Words go through the editor's language maps. check-i18n-coverage.mjs keeps the maps equal to each other.
  for (const name of readdirSync(new URL("vendor/holidays/", root))) {
    const text = readFileSync(new URL("vendor/holidays/" + name, root), "utf8");
    assert.ok(text.length < 40000, name + " stays small");
    assert.doesNotMatch(text, /https?:\/\/(?!www\.w3\.org\/2000\/svg)/, name + " loads nothing from elsewhere");
    for (const [, words] of text.matchAll(/^const GREETING = "([^"]+)"/gm))
      assert.ok(inAllLanguages(words), words + " is translated into five languages");
  }
  console.log("✓ holiday dates to 2040 in six time zones, and their files");
}

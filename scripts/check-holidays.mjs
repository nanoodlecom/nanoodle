#!/usr/bin/env node
// Holiday dates and files (offline). Runs the date functions from index.html for every day of many years in this
// machine's time zone and in others, and loads each file in vendor/holidays the way the editor asks for it.
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = new URL("../", import.meta.url), src = readFileSync(new URL("index.html", root), "utf8");
const from = src.indexOf("function holidaySeason(date){"), to = src.indexOf("let holidayScene = null;");
assert.ok(from > 0 && to > from, "the holiday calendar is in index.html");
const { holidaySeason, holidayDay, HOLIDAY_DAYS } = vm.runInNewContext(src.slice(from, to) + "\n;({ holidaySeason, holidayDay, HOLIDAY_DAYS })", { Date });

// Every day of 2026 to 2040, at the first and last moment of the day.
const pad = n => String(n).padStart(2, "0");
const expected = { "12-24":"christmas-eve", "12-25":"christmas-day", "12-31":"new-years-eve", "01-01":"new-years-day" };
for (let d = new Date(2026, 0, 1); d.getFullYear() <= 2040; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
  const key = pad(d.getMonth() + 1) + "-" + pad(d.getDate()), last = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  for (const at of [d, last]) {
    const day = holidayDay(at), season = holidaySeason(at);
    assert.equal(day, expected[key] || "", at.toString());
    assert.equal(season, key >= "12-01" && key <= "12-25" ? "christmas" : key >= "12-26" || key <= "01-05" ? "new-year" : "", at.toString());
    if (day) assert.equal(HOLIDAY_DAYS[day].season, season, day + " belongs to its season");
  }
}

if (!process.env.HOLIDAY_ZONE) {
  for (const TZ of ["Pacific/Kiritimati", "Asia/Kolkata", "America/St_Johns", "America/Sao_Paulo", "Pacific/Pago_Pago"])
    execFileSync(process.execPath, [fileURLToPath(import.meta.url)], { env:{ ...process.env, TZ, HOLIDAY_ZONE:"1" }, stdio:["ignore", "ignore", "inherit"] });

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
      assert.equal(src.split(JSON.stringify(words) + ":").length, 6, words + " is translated into five languages");
  }
  console.log("✓ holiday dates to 2040 in six time zones, and their files");
}

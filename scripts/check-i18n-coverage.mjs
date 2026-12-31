#!/usr/bin/env node
// i18n coverage guard (offline, no network).
//
// Catches the class of regression where a user-facing chrome string exists in
// NO language file at all — invisible to any cross-language comparison, which
// only sees keys that exist somewhere. Two checks:
//
//  1. Parity: every language file (i18n/es.js, fr, de, pt, ja) has the exact same key set.
//  2. Chrome coverage: every static title= / placeholder= / aria-label=
//     attribute and every quick-add group header in index.html must be an
//     i18n key (or explicitly allowlisted below). Dynamic template-built
//     attributes (${...}) are exempt — they must translate at the call site.
//
// Plus mechanism pins for fixes that regressed once already (run button,
// run-cost chip, aria-label translation).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { LANGS, langMaps, langSource } from "./lib/editor-i18n.mjs";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = fs.readFileSync(path.join(root, "index.html"), "utf8");
let failed = 0;
const fail = (msg) => { console.error("✗ " + msg); failed++; };

// Intentionally untranslated chrome (brands, proper nouns). Keep this SHORT —
// every entry here is invisible to non-English users.
const ALLOW = new Set([
  // <link rel="alternate" type="application/atom+xml" title=…> in <head>: feed-reader
  // metadata, never rendered as page chrome; the feed itself is English-only.
  "nanoodle changelog",
]);

// ---- parse the maps -------------------------------------------------------
// Each file is a script the page runs, so it may hold nothing but its own table of texts.
const maps = langMaps;
for (const lang of LANGS) {
  const lines = langSource(lang).trimEnd().split("\n");
  if (!lines[0].startsWith("// ") || lines[1] !== `I18N.${lang} = {` || lines.at(-1) !== "};") fail(`i18n/${lang}.js must be one comment and I18N.${lang} = { … };`);
  lines.slice(2, -1).forEach((line, n) => { if (line.trim() && !/^  "(?:[^"\\]|\\.)*"\s*:\s*"(?:[^"\\]|\\.)*"(,?)$/.test(line)) fail(`i18n/${lang}.js line ${n + 3} is not "source":"translation",`); });
  const table = new Function("I18N", langSource(lang) + "\nreturn I18N." + lang)({});
  if (Object.keys(table).length !== maps[lang].size) fail(`i18n/${lang}.js: read ${maps[lang].size} texts of ${Object.keys(table).length}`);
}
// A visitor gets one of them, before the editor's own script runs, and English gets none.
if (src.includes('"Saved sound for the video · Audio {n}":"') || !src.includes('const I18N = {}, i18nFile = code=> "i18n/"+code+".js";')) fail("translations belong in i18n/, not in index.html");
const loader = '<script>if(LANG!=="en") document.write(\'<script src="\'+i18nFile(LANG)+\'"><\\/script>\');</script>\n<script>\nconst NANOGPT';
if (!src.includes(loader)) fail("the language file must load right before the editor's script");

// ---- 1. cross-language parity --------------------------------------------
const ref = maps.es;
for (const lang of LANGS.slice(1)) {
  for (const k of ref.keys()) if (!maps[lang].has(k)) fail(`key missing in ${lang}: "${k}"`);
  for (const k of maps[lang].keys()) if (!ref.has(k)) fail(`key missing in es (present in ${lang}): "${k}"`);
}

// These labels and tips are selected dynamically. Preserve the name of
// each upstream node in Join hints and the target of every zoom action.
const tips = JSON.parse(src.match(/const EXAMPLE_STEP_TIPS = (\{[\s\S]*?\n\});/)[1]);
const slots = value => (value.match(/\{\w+\}/g) || []).sort().join();
for (const s of [...Object.values(tips), 'Saved sound for the video · Audio {n}', 'Read text',
  'Outline', 'Processing', 'Inputs', 'Outputs', 'Zoom to {name}', 'Receives from', 'Sends to',
  'Details', 'Before you run', 'Sample ready', 'On device', 'Free preview', 'Uses credit', 'Custom URL',
  'Choose Run to see the result in “{name}”.',
  'Earlier version. The current recipe may use different prompts or settings.',
  'About this version', 'Read on Subnano', 'From an earlier run', 'Try this check', 'Try the diagram', 'Recipe and run notes', 'Copy', '✓ copied', 'copy failed']) {
  for (const lang of LANGS) {
    const value = maps[lang].get(s);
    if (!value?.trim() || slots(value) !== slots(s)) fail(`Invalid outline translation in ${lang}: "${s}"`);
  }
}

// Check the final guidance as it appears in the editor. A recipe can
// append its own warning to a standard sentence about an extra model call.
const links = src.match(/const EXAMPLE_LINKS = (\{[\s\S]*?\n\});/)[1];
const examples = JSON.parse(links.replace(/,\n\}$/, '\n}'));
const guidance = new Map();
for (const { slug, kind, caution, result, worked, edit, earlierFirst } of Object.values(examples)) {
  const lines = [caution, result];
  // Both archived diagrams still open by name from the drawing exercise.
  if ((['bst-check', 'dijkstra-check'].includes(slug) && kind === 'library') ||
      (!earlierFirst && ['rewrite-check', 'fold-check'].includes(slug))) {
    lines.push(edit, worked.observation, worked.try);
  }
  for (const text of lines) if (text && !guidance.has(text)) guidance.set(text, slug);
}
if (!guidance.size) fail("Missing example results and warnings");
for (const [text, slug] of guidance) {
  for (const lang of LANGS) {
    const value = maps[lang].get(text)?.trim();
    if (!value || value === text) fail(`Missing example guidance in ${lang} for ${slug}: "${text}"`);
  }
}

// A broken link can lead to the editor before the first example loads.
const issue = src.match(/<dialog id="linkproblem"[^>]*>([\s\S]*?)<\/dialog>/)[1];
const recovery = src.match(/function explainWorkflowLink\([\s\S]*?\n\}/)[0];
const messages = [
  ...Array.from(issue.matchAll(/>([^<]+)</g), m => m[1].trim()).filter(Boolean),
  ...Array.from(recovery.matchAll(/^\s+\w+:"([^"]+)"[, ]*$/gm), m => m[1]),
  ...Array.from(recovery.matchAll(/\.textContent=t\("([^"]+)"\)/g), m => m[1])
];
for (const key of new Set(messages)) {
  for (const lang of LANGS) {
    if (!maps[lang].get(key)?.trim()) fail(`Missing link help in ${lang}: "${key}"`);
  }
}

// ---- 2. static chrome coverage --------------------------------------------
const misses = new Set();
const covered = (s) => ref.has(s) || ALLOW.has(s);
for (const m of src.matchAll(/\s(title|placeholder|aria-label)="([^"]{2,140})"/g)) {
  const s = m[2].trim();
  if (!s || covered(s)) continue;
  if (!/[a-zA-Z]{3}/.test(s)) continue;      // symbols/ids, nothing to translate
  if (/[${]/.test(s)) continue;              // template-built: translated at the call site
  if (/^'\s*\+\s*\w+\s*\+\s*'$/.test(s)) continue; // variable in the exported app template
  if (/^https?:/.test(s)) continue;          // example URLs
  misses.add(`${m[1]}="${s}"`);
}
for (const m of src.matchAll(/class="grp">([^<${]{2,60})</g)) {
  const s = m[1].trim();
  if (s && !covered(s)) misses.add(`quick-add group header "${s}"`);
}
for (const s of misses) fail(`untranslatable chrome string (add an i18n key in ALL languages, or allowlist): ${s}`);

// ---- 3. mechanism pins -----------------------------------------------------
const pins = [
  ['run button translated', 'run.textContent = running ? t("■ Stop") : t("▶ Run")'],
  ['run-cost chip translated', 't("1 paid step") : t("{n} paid steps")'],
  ['run-cost chip escapes its label', 'el.innerHTML = amt + esc(label);'],
  ['aria-label handled by translateTree', '["placeholder","title","aria-label"].forEach'],
  ['t() $-safe replacement', 'String(s).replace(String(s).trim(),()=>hit)'],
];
for (const [name, needle] of pins) if (!src.includes(needle)) fail(`mechanism pin lost: ${name}`);

// ===========================================================================
//  play.html — the app PLAYER + exported-app chrome.
//  play.html carries TWO key-major dicts ({englishSource:{es,fr,de,pt,ja}}):
//    PLAY_I18N   — RUNTIME chrome, lives inside RUNTIME_JS, SHIPS in every export.
//    PLAY_I18N_B — BUILDER-page chrome (/play only), NEVER bundled into exports.
//  We guard: (1) 5-language parity in each dict, (2) static chrome attrs in
//  play.html are covered by a dict (or allowlisted), (3) the new mechanisms
//  (resolver priority, baked-lang injection, share-link carry, t()-wiring).
// ===========================================================================
const play = fs.readFileSync(path.join(root, "play.html"), "utf8");

// parse a key-major dict: line-based (one entry per line), tolerant of "{...}"
// and "{bal}"-style placeholders inside values — parity just needs each lang tag present.
function parsePlayDict(marker) {
  const at = play.indexOf(marker);
  if (at < 0) { fail(`play.html: dict marker not found: ${marker}`); return new Set(); }
  const lines = play.slice(at).split("\n");
  const keys = new Set();
  for (let i = 1; i < lines.length; i++) {
    const ln = lines[i];
    if (/^\s*\}\s*;?\s*$/.test(ln)) break;                       // closing brace → end of dict
    const m = ln.match(/^\s*"((?:[^"\\]|\\.)*)"\s*:\s*\{/);
    if (!m) continue;
    const key = JSON.parse('"' + m[1] + '"');
    for (const lang of LANGS) if (!ln.includes(`${lang}:"`)) fail(`play.html ${marker}: key missing ${lang}: "${key}"`);
    if (key === 'Saved sound for the video · Audio {n}') {
      for (const lang of LANGS) {
        const value = ln.match(new RegExp(lang + ':"((?:[^"\\\\]|\\\\.)*)"'))?.[1];
        if (!value || JSON.parse('"' + value + '"') !== maps[lang].get(key))
          fail('Saved sound label differs between player and editor in ' + lang);
      }
    }
    keys.add(key);
  }
  if (!keys.size) fail(`play.html: no keys parsed from ${marker}`);
  return keys;
}
const playRun = parsePlayDict("const PLAY_I18N = {");
const playBld = parsePlayDict("const PLAY_I18N_B = {");
for (const s of ['No separator', 'Separator between the two texts', 'Saved sound for the video · Audio {n}']) {
  if (!playRun.has(s)) fail('Missing player translation for ' + s);
}
// The idea shown in the builder and the draft it inserts should be in
// the same language as the rest of the controls.
const suggestions = JSON.parse(play.match(/const SUGGESTIONS = (\[[\s\S]*?\]);/)[1]);
if (suggestions.length < 2) fail('Shuffle needs at least two suggestions');
for (const s of [...suggestions.flat(), 'Try', 'Another idea', 'Apply or Enter sends your edit to a model and uses your NanoGPT balance.']) {
  if (!playBld.has(s)) fail('Missing customization translation for ' + s);
}
const playCovered = (s) => playRun.has(s) || playBld.has(s) || ALLOW.has(s);

// static chrome-attr coverage. Dynamic attrs are built with t()/tB() at the call
// site — after wiring, those read as `title="'+t("…")+'"`, i.e. they contain a
// quote/plus, so the same $-/{-/quote exemptions that skip template attrs skip them too.
const playMiss = new Set();
for (const m of play.matchAll(/\s(title|placeholder|aria-label)="([^"]{2,140})"/g)) {
  const s = m[2].trim();
  if (!s || playCovered(s)) continue;
  if (!/[a-zA-Z]{3}/.test(s)) continue;      // symbols/ids
  if (/[${}]/.test(s)) continue;             // template-built (${…}) — translated at the call site
  if (/['+]/.test(s)) continue;              // concatenated / t()-wrapped dynamic attr
  if (/^https?:/.test(s)) continue;          // example URLs
  playMiss.add(`${m[1]}="${s}"`);
}
for (const s of playMiss) fail(`play.html untranslatable chrome attr (add a PLAY_I18N/PLAY_I18N_B key in ALL languages, or allowlist): ${s}`);

// mechanism pins — the pieces a well-meaning refactor could silently drop.
const playPins = [
  ['resolver reads the viewer pick first', 'localStorage.getItem("noodle_lang"); if(s && PLAY_LANGS.indexOf(s)>=0) code=s;'],
  ['resolver falls back to the baked creator lang', 'window.NOODLE_APP_LANG && PLAY_LANGS.indexOf(window.NOODLE_APP_LANG)>=0'],
  ['export bakes the creator language', "html = injectInHead(html, '<script>window.NOODLE_APP_LANG=' + JSON.stringify(_appLang)"],
  ['share link carries the creator language', '...(_lang?{lang:_lang}:{})'],
  ['import reads the carried language', 'lang:spec.lang'],
  ['localeDirective reuses the shared resolver', 'function localeDirective(){ return (LANG && LANG!=="en") ? i18nDir(LANG) : ""; }'],
  ['runtime run button translated', 'stopping ? t("■ Stop") : RUN_LABEL'],
  ['runtime chrome localized on mount', 'translateTree(document.body)'],
  ['builder chrome localized on boot', 'translateTreeB(document.body)'],
  ['runtime t() is $-safe', 'String(s).replace(String(s).trim(),()=>hit)'],
  ['builder tB() is $-safe', 'function tB(s){ if(s==null) return s; const hit=i18nLookupB(s); return hit!=null ? String(s).replace(String(s).trim(),()=>hit) : s; }'],
  ['footer stays translatable', '"Made with nanoodle — build your own AI app":'],
  ['user title/tagline opt out of translation', '<h1 id="app-title" data-no-i18n>'],
];
for (const [name, needle] of playPins) if (!play.includes(needle)) fail(`play.html mechanism pin lost: ${name}`);

if (failed) { console.error(`\ncheck-i18n-coverage: ${failed} problem(s)`); process.exit(1); }
console.log(`check-i18n-coverage: OK (index.html ${ref.size} keys; play.html runtime ${playRun.size} + builder ${playBld.size} keys × ${LANGS.length} languages, chrome covered)`);

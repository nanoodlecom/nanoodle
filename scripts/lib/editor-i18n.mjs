import { readFileSync } from "node:fs";

// The editor's translations: i18n/<code>.js holds one language, English source -> translation.
export const LANGS = ["es", "fr", "de", "pt", "ja"];
export const langSource = (code) => readFileSync(new URL(`../../i18n/${code}.js`, import.meta.url), "utf8");
export function langMap(code) {
  const map = new Map();
  for (const line of langSource(code).split("\n")) {
    const m = line.match(/^  ("(?:[^"\\]|\\.)*")\s*:\s*("(?:[^"\\]|\\.)*"),?$/);
    if (m) map.set(JSON.parse(m[1]), JSON.parse(m[2]));
  }
  return map;
}
export const langMaps = Object.fromEntries(LANGS.map((code) => [code, langMap(code)]));
export const inAllLanguages = (key) => LANGS.every((code) => langMaps[code].get(key)?.trim());

// The Updates panel's own rules for grouping an entry and finding its headline,
// read from index.html so the scripts and the panel can never disagree.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const index = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const between = (from, to) => {
  const a = index.indexOf(from), b = index.indexOf(to, a);
  if (a < 0 || b < a) throw new Error("index.html: cannot find " + from);
  return index.slice(a, b);
};
const box = {};
vm.createContext(box);
vm.runInContext(
  between("function announcedPost(e){", "/* UPDATE-KIND-BEGIN") + between("/* UPDATE-KIND-BEGIN", "/* UPDATE-KIND-END */") +
  "\nglobalThis.api = { updKind, updParts, UPD_KINDS };", box);

export const KINDS = [...box.api.UPD_KINDS];
/** The entry's kind, and whether it was read from the text instead of set. */
export const kindOf = entry => box.api.updKind(entry);
/** { label, title, rest } as the panel shows them. */
export const partsOf = (text, kind) => ({ ...box.api.updParts(text, kind) });

export const HEADLINE_MAX = 80;   // two lines on a phone
export const TEXT_MAX = 320;
/** Advice for a new entry. Empty when it reads well in the panel. */
export function entryAdvice(entry) {
  const kind = kindOf(entry), { title, rest } = partsOf(entry.text, kind), advice = [];
  if (title.length > HEADLINE_MAX) advice.push(`the headline is ${title.length} characters (aim for ${HEADLINE_MAX}): "${title.slice(0, 60)}…"`);
  if (entry.text.replace(/https?:\/\/\S+/g, "").length > TEXT_MAX) advice.push(`the text is longer than ${TEXT_MAX} characters`);
  if (kind === "feature" && !rest) advice.push("nothing follows the headline: say where to find it and what to press");
  return advice;
}

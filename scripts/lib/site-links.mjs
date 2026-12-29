// Check the file behind an exact Cloudflare rewrite (e.g. /editor).
// Redirects and patterns are not files and need their own checks.
import { readFileSync } from "node:fs";

const rules = readFileSync(new URL("../../_redirects", import.meta.url), "utf8");
const rewrites = new Map(Array.from(
  rules.matchAll(/^(\/[\w-]+)[ \t]+(\/[\w.-]+)[ \t]+200[ \t]*$/gm),
  ([, from, to]) => [from, to]
));

export function sitePath(pathname) {
  return rewrites.get(pathname) || decodeURIComponent(pathname);
}

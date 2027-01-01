import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(fileURLToPath(new URL("../../", import.meta.url)));
const isSite = arg => arg === "--site" || arg.startsWith("--site=");

// Only the probe's entry point opts into --site. Importing a harness must
// never relocate the checker's own fixtures, baselines or companion pins.
export function probeSite(args = process.argv.slice(2)) {
  const flags = args.filter(isSite);
  if (!flags.length) return ROOT;
  if (flags.length > 1) throw new Error("Pass --site only once.");
  const [flag] = flags;
  const dir = flag === "--site" ? args[args.indexOf(flag) + 1] : flag.slice("--site=".length);
  if (!dir?.trim() || dir.startsWith("-")) throw new Error("--site requires a directory.");
  return resolve(dir);
}

// Generator commands may inspect another checkout but must only write their own.
export function checkedSite(args = process.argv.slice(2)) {
  if (args.some(isSite) && !args.includes("--check")) throw new Error("--site requires --check.");
  return probeSite(args);
}

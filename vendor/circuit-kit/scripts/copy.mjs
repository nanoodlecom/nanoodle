// node scripts/copy.mjs FOLDER            makes FOLDER a copy of this kit, as the website's repository has one in vendor/circuit-kit
// node scripts/copy.mjs FOLDER --check    writes nothing and says what differs
// What belongs to the kit is what git knows here. Run it with everything committed.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), check = process.argv.includes("--check"), to = process.argv.slice(2).find((a) => a !== "--check");
if (!to) { console.error("which folder? node scripts/copy.mjs FOLDER [--check]"); process.exit(1); }
const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
if (path.resolve(git("rev-parse", "--show-toplevel").trim()) !== root) { console.error("this is the copy. Run it from the repository of the kit"); process.exit(1); }
if (git("status", "--porcelain")) { console.error("something here is not committed yet"); process.exit(1); }
const folder = path.resolve(to), own = git("ls-files", "-z").split("\0").filter(Boolean), leave = new Set([".git", "node_modules"]), wrong = [];
if (fs.existsSync(folder) && !fs.existsSync(path.join(folder, "kit.mjs")) && fs.readdirSync(folder).length) { console.error(`${folder} is no copy of the kit`); process.exit(1); }
const there = fs.existsSync(folder) ? fs.readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => !f.isDirectory()).map((f) => path.relative(folder, path.join(f.parentPath, f.name)).split(path.sep).join("/")).filter((f) => !f.split("/").some((part) => leave.has(part))) : [];
for (const name of own) {
  const at = path.join(folder, name), body = fs.readFileSync(path.join(root, name));
  if (fs.existsSync(at) && fs.readFileSync(at).equals(body)) continue;
  wrong.push(name); if (!check) { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.writeFileSync(at, body); }
}
for (const name of there) if (!own.includes(name)) { wrong.push(name); if (!check) fs.rmSync(path.join(folder, name)); }
console.log(!wrong.length ? `the same ${own.length} files` : `${check ? "different" : "written"}: ${wrong.join(", ")}`);
process.exitCode = check && wrong.length ? 1 : 0;

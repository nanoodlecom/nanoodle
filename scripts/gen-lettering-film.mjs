#!/usr/bin/env node
// Bundles scripts/lettering-film into vendor/lettering/film.mjs, the drawing behind the Video lettering card.
// Run with esbuild 0.28.2 on PATH (or set ESBUILD to that executable). --check needs no esbuild: it says whether the
// bundle was made from the source as it is now, and that nobody edited it by hand.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url)), source = "scripts/lettering-film/", output = "vendor/lettering/film.mjs", version = "0.28.2";
const files = ["film.js", "cloth.js", "light.js", "listen.js", "media.js", "webm.js", "cast/archive.js", "cast/casts.js", "cast/colours.js", "cast/engine.js", "cast/glsl.js", "cast/letters.js"];
const hash = (...values) => values.reduce((h, v) => h.update(v), createHash("sha256")).digest("hex");
const inputs = hash(...[fileURLToPath(import.meta.url), ...files.map((f) => root + source + f)].map((f) => readFileSync(f)));
const head = (code) => `// Made by scripts/gen-lettering-film.mjs from ${source}. Edit those files, not this one.\n// source ${inputs}\n// bundle ${hash(code)}\n`;

if (process.argv.includes("--check")) {
  const text = readFileSync(root + output, "utf8"), code = text.split("\n").slice(3).join("\n");
  if (text !== head(code) + code) { console.error(`✗ ${output} is not what ${source} makes. Run: node scripts/gen-lettering-film.mjs`); process.exit(1); }
  console.log(`✓ ${output} matches its source`);
} else {
  const compiler = process.env.ESBUILD || "esbuild";
  if (execFileSync(compiler, ["--version"], { encoding: "utf8" }).trim() !== version) throw new Error("Expected esbuild " + version);
  const code = execFileSync(compiler, [source + "film.js", "--bundle", "--format=esm", "--charset=utf8", "--target=es2022"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 26 });
  // loadFilmPack in play.html puts the module inside a plain script, and relies on these two.
  if (code.split("import.meta.url").length !== 2) throw new Error("import.meta.url must appear once");
  if (!/^export \{[^}]*\};?\s*$/m.test(code)) throw new Error("there must be one export list");
  writeFileSync(root + output, head(code) + code);
  console.log(`✓ ${output}, ${Math.round(code.length / 1024)} KB`);
}

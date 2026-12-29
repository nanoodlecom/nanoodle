// Run the original sculpture with Build 3D's ordinary browser, checks and GLB writer.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const sdk = pathToFileURL(resolve(process.env.NANOODLE_JS || "../nanoodle-js", "src")).href;
const { inspectCraft, craftReport, craftFinished } = await import(sdk + "/craft.mjs");
const { openGameHost } = await import(sdk + "/game-host.mjs");
import { costumeSource } from "./costumes.mjs";
const code = costumeSource(readFileSync(new URL("./pip.js", import.meta.url), "utf8").trim(), process.argv[3] || "scout");
const out = resolve(process.argv[2] || "face-runs");
mkdirSync(out, { recursive: true });
const { play, close } = await openGameHost({ three: true, step: "Build 3D" });
try {
  const r = await inspectCraft(play, code, "build3d", { extras: { nanoodle: { code } } });
  console.log(craftReport(r, "build3d"));
  for (const [k, file] of Object.entries({ model: "pip.glb", image: "pip.png", sheet: "pip-sheet.jpg" }))
    if (r[k]) writeFileSync(resolve(out, file), Buffer.from(r[k].split(",").at(-1), "base64"));
  if (!craftFinished(r)) process.exitCode = 1;
} finally {
  await close();
}

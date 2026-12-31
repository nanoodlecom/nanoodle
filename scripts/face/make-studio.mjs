// Build a single offline HTML page. esbuild is a developer tool only.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const here = dirname(fileURLToPath(import.meta.url));
const sdk = resolve(process.env.NANOODLE_JS || resolve(here, "../../../nanoodle-js"));
const artifacts = resolve(process.argv[2] || "face-runs");
const read = (path) => readFileSync(path, "utf8"),
  asset = (file) => readFileSync(resolve(artifacts, file)).toString("base64");
// Build the same asset table and kit as a Game export. Its values are
// inserted locally after the user picks a recording and model in the studio.
const { gamePage } = await import(pathToFileURL(resolve(sdk, "src/game-kit.mjs")));
const game = gamePage(read(resolve(here, "moon-scout.html")), {
  art: { audio: "[MoonScoutVoice]", model: "[MoonScoutModel]" },
});
const data = {
  game,
  toast: {
    wav: asset("toast.wav"),
    glb: readFileSync(resolve(here, "../../examples/motion/toast-flip/kickflip.glb")).toString("base64"),
    diff: read(resolve(here, "toast-fit.diff")),
  },
  wav: asset("pip.wav"),
  glb: asset("pip.glb"),
  cues: read(resolve(here, "../../examples/face/pip-cues.json")),
  diff: read(resolve(here, "pip-fit.diff")),
  credits: [
    read(resolve(sdk, "LICENSE")),
    read(resolve(sdk, "src/patchling/LICENSE")),
    read(resolve(sdk, "src/page-assets/face/NOTICE.md")),
  ].join("\n\n"),
};
const js = execFileSync(
  process.env.ESBUILD || "esbuild",
  [
    resolve(here, "studio.mjs"),
    "--alias:@sdk=" + resolve(sdk, "src"),
    "--platform=browser",
    "--bundle",
    "--target=es2022",
    "--format=iife",
    "--minify",
  ],
  { maxBuffer: 4 * 1024 * 1024, encoding: "utf8" },
);
const html = read(resolve(here, "studio.html"))
  .replace("/*NANOODLE*/", () => read(resolve(here, "../../brand/nanoodle-v1.0.0/tokens/tokens.css")))
  .replace("/*STUDIO_DATA*/", () => JSON.stringify(data).replaceAll("<", "\\u003c"))
  .replace("/*STUDIO_SCRIPT*/", () => js.replace(/<\/script/gi, "<\\/script"));
writeFileSync(resolve(artifacts, "voice-studio.html"), html);
console.log("Voice studio", Buffer.byteLength(html), "bytes");

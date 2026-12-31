// Build one offline HTML replay of the actual six-step graph. No generated model or game goes in.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { replies } from "./recording.mjs";
const out = resolve(process.argv[2] || "face-runs");
const read = (path, encoding = "utf8") =>
  readFileSync(new URL(path, import.meta.url), encoding);
const source = (file) => read(file).replace(/<\/script/gi, "<\\/script");
const example = (file) => "../../examples/face/" + file;
const font = (file) =>
  read("../../brand/nanoodle-v1.0.0/fonts/" + file + ".woff2", "base64");
const data = {
  graph: { v: 1, ...JSON.parse(read(example("pip-complete.json"))) },
  voice: read(example("pip.wav"), "base64"),
  cues: read(example("pip-cues.json")),
  contract: read(example("pip-speech.controls.json")).trim(),
  replies,
};
const files = {
  "/*FACE_KIT*/": JSON.stringify(data).replaceAll("<", "\\u003c"),
  "/*BROWSER_ENGINE*/": source("../../vendor/njs-engine.js"),
  "/*PATCHLING*/": source("../../vendor/patchling-app.js"),
  "/*REPLAY*/": source("steps.mjs"),
  "/*PORTRAIT*/": read(example("scout-portrait.jpg"), "base64"),
  "/*NANOODLE*/": [
    read("../../brand/nanoodle-v1.0.0/tokens/tokens.css"),
    `@font-face{font-family:Manrope;font-weight:200 800;src:url(data:font/woff2;base64,${font("manrope-latin-variable")}) format("woff2")}`,
    `@font-face{font-family:"IBM Plex Mono";src:url(data:font/woff2;base64,${font("ibm-plex-mono-latin-400")}) format("woff2")}`,
    `@font-face{font-family:Righteous;src:url(data:font/woff2;base64,${font("righteous-latin")}) format("woff2")}`,
  ].join("\n"),
  "/*NOTICES*/": [
    "../../LICENSE",
    "../../vendor/face/NOTICE.md",
    ...["Manrope", "IBM-Plex-Mono", "Righteous"].map(
      (font) => "../../brand/nanoodle-v1.0.0/fonts/" + font + "-OFL.txt",
    ),
  ]
    .map((file) => read(file))
    .join("\n\n")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;"),
};
let page = read("steps.html");
for (const [marker, value] of Object.entries(files)) {
  if (page.split(marker).length !== 2) throw Error("Expected one " + marker);
  page = page.replace(marker, () => value);
}
mkdirSync(out, { recursive: true });
writeFileSync(resolve(out, "six-steps.html"), page);
console.log("Image to Game replay", Buffer.byteLength(page), "bytes");

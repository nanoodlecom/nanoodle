// node examples/atelier/foxglove/pack.mjs /path/to/foxglove.html [--compact]
// Bundle source and the local generator runtime, never a baked GLB or screenshot.
import { deepStrictEqual } from "node:assert";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

const args = process.argv.slice(2), compact = args.includes("--compact");
const target = args.filter(name => name !== "--compact");
if (target.length !== 1) throw Error("Supply the destination HTML path.");
const file = resolve(target[0]);
const read = (name, encoding = "utf8") => readFileSync(new URL(name, import.meta.url), encoding);
const json = name => JSON.parse(read(name));
let html = read("index.html");
const recipes = JSON.parse(html.split('id="recipes">')[1].split("</script>")[0]);
const helium = json("../helium.json");
deepStrictEqual(Object.keys(recipes).sort(), ["island", "portal"]);
for (const [example, asset] of [["thunder-gate", "portal"], ["sakura", "island"]]) {
  const graph = json("../" + example + "-local.json");
  for (const { id, fields } of graph.nodes) deepStrictEqual(recipes[id], fields);
  deepStrictEqual(recipes[asset], helium[example].plan);
}

const fonts = "../../../brand/nanoodle-v1.0.0/fonts/";
const css = read("crossing.css").replace(/url\("([^"]+\.woff2)"\)/g,
  (_, path) => 'url("data:font/woff2;base64,' + read(path, "base64") + '")');
const notices = ["../../../LICENSE", "../../../vendor/face/NOTICE.md", fonts + "Righteous-OFL.txt",
  fonts + "Manrope-OFL.txt"].map(path => read(path)).join("\n\n").replaceAll("&", "&amp;").replaceAll("<", "&lt;");
const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; base-uri 'none'; form-action 'none'";
html = html
  .replace(/\s*<a class="making"[^>]*>.*?<\/a>/g, "")
  .replace('<link rel="stylesheet" href="crossing.css">', () => "<style>\n" + css + "</style>")
  .replace('<meta charset="utf-8">', tag => tag + '\n<meta http-equiv="Content-Security-Policy" content="' + policy + '">')
  .replace("</body>", () => '<pre hidden id="licenses">' + notices + "</pre>\n</body>")
  .replace(/<script src="([^"]+)"><\/script>/g, (_, path) =>
    compact && path === "../../../vendor/njs-engine.js" ? "<!--NANOODLE_ENGINE-->" :
    "<script>\n" + read(path).replace(/<\/script/gi, "<\\/script") + "\n</script>");
if (compact) {
  if (html.split("<!--NANOODLE_ENGINE-->").length !== 2) throw Error("Expected one engine placeholder.");
} else {
  const runtime = read("../../../vendor/njs-engine.js");
  for (const name of ["designSettings", "drawSpell", "generateSpell", "generateWorld", "stageKit"]) {
    if (!runtime.includes(name)) throw Error("Rebuild vendor/njs-engine.js with " + name + " first.");
  }
}
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, html);
console.log("Foxglove Crossing", file, Buffer.byteLength(html), "bytes");

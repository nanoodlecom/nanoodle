// One private, offline workshop and playable game. All assets come from
// this checkout, including the exact engine embedded in exported apps.
import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../../examples/atelier/", import.meta.url));
const read = (path, encoding = "utf8") => readFileSync(join(root, path), encoding);
const json = path => JSON.parse(read(path + ".json"));
const out = resolve(process.argv[2] || "foxglove-workshop.html");
const scratch = mkdtempSync(join(tmpdir(),"foxglove-"));
const saved = json("helium");
const kit = { saved, lesson:json("../teaching/foxglove"), localLesson:json("foxglove-local"), trio:json("trio-local"), graphs:{} };
try {
  const name = join(scratch,"game.html");
  execFileSync(process.execPath,[join(root,"foxglove/pack.mjs"), name, "--compact"]);
  kit.game = readFileSync(name, "utf8");
  assert(kit.game.includes("<!--NANOODLE_ENGINE-->"));
} finally {
  rmSync(scratch, { recursive:true, force:true });
}
for (const id of Object.keys(saved)) {
  kit.graphs[id] = { original:json(id), local:json(id+"-local") };
  const node = kit.graphs[id].original.nodes.find(n => n.type === "artdirector");
  assert.deepEqual(node.fields, saved[id].fields);
}
const policy = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; font-src data:; img-src data:; frame-src 'self' about:; object-src 'none'; base-uri 'none'; form-action 'none'";
const fonts = "../../brand/nanoodle-v1.0.0/fonts/";
const credits = ["../../LICENSE", "../../vendor/face/NOTICE.md", "../../vendor/patchling/LICENSE",
  fonts+"Righteous-OFL.txt", fonts+"Manrope-OFL.txt"].map(file=>read(file)).join("\n\n")
  .replaceAll("&","&amp;").replaceAll("<","&lt;");
const css = read("workshop.css").replace(/url\("([^"]+\.woff2)"\)/g,
  (_,path) => 'url("data:font/woff2;base64,'+read(path,"base64")+'")');
const page = read("index.html")
  .replace('<meta charset="utf-8">', tag => tag+'\n<meta http-equiv="Content-Security-Policy" content="'+policy+'">')
  .replace('<link rel="stylesheet" href="workshop.css">', () => "<style>"+css+"</style>")
  .replace('href="foxglove/"', 'href="#game"')
  .replace(/<a [^>]*href="\/#example=foxglove"[^>]*>.*?<\/a>/g, tag => tag.includes('id="open"') ? '<span id="open" hidden></span>' : "")
  .replace(/<div id="credits">.*?<\/div>/,()=>'<pre id="credits">'+credits+'</pre>')
  .replace(/src="(samples\/[^"]+\.webp)"/g,(_,path) => 'src="data:image/webp;base64,'+read(path,"base64")+'"')
  .replace(/<script src="([^"]+)"><\/script>/g, (_,path) => {
    const runtime = path.endsWith("njs-engine.js");
    const prefix = path === "workshop.js" ? "window.FOXGLOVE="+JSON.stringify(kit).replaceAll("<","\\u003c")+";\n" : "";
    return '<script'+(runtime ? ' id="runtime"' : '')+'>\n'+prefix+read(path).replace(/<\/script/gi,"<\\/script")+"\n</script>";
  });
mkdirSync(dirname(out),{recursive:true});
writeFileSync(out, page);
console.log("Foxglove Workshop with playable game", out, Buffer.byteLength(page), "bytes");

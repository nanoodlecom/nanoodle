// Writes web/ and vendor/ again from engine/, web-src/ and the packages in scripts/package.json. Needed after every change to engine/ or web-src/.
//   npm install, then  cd scripts && npm install        (these packages take 900 MB)
//   node scripts/build.mjs                              or --from FOLDER to take them from FOLDER/node_modules
//   node scripts/build.mjs --check                      writes nothing and says whether web/ and vendor/ are up to date
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { makePack } from "./drawings.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), at = process.argv.indexOf("--from"), check = process.argv.includes("--check");
const modules = path.join(at > 0 ? path.resolve(process.argv[at + 1]) : path.join(root, "scripts"), "node_modules"), here = path.join(root, "node_modules");
const json = (file) => JSON.parse(fs.readFileSync(file, "utf8")), own = json(path.join(root, "package.json"));
for (const [folder, wanted] of [[modules, json(path.join(root, "scripts/package.json")).dependencies], [here, { ...own.dependencies, ...own.devDependencies }]]) for (const [name, want] of Object.entries(wanted)) {
  const { version } = json(path.join(folder, name, "package.json"));
  if (version !== want) { console.error(`${name} is ${version}, package.json pins ${want}`); process.exit(1); }
}

// Some libraries mention Node on a path that only runs there.
const noNode = { name: "no-node", setup(b) {
  b.onResolve({ filter: /^(node:.*|fs|os|path|module|url)$/ }, (a) => ({ path: a.path, namespace: "no-node" }));
  b.onLoad({ filter: /.*/, namespace: "no-node" }, () => ({ contents: "export const createRequire = () => { throw Error('not in a page') }; export default {}" }));
} };
// An old router in @tscircuit/core that comes without a licence, so it is left out. Nothing here uses it: the routers of engine/circuit-routing.mjs are others.
const NO_LICENCE = "@tscircuit/infgrid-ijump-astar";
const leaveOut = { name: "leave-out", setup(b) {
  b.onResolve({ filter: new RegExp(`^${NO_LICENCE}(/|$)`) }, (a) => ({ path: a.path, namespace: "leave-out" }));
  b.onLoad({ filter: /.*/, namespace: "leave-out" }, () => ({ contents: `const gone = () => { throw Error("the router that lays wire after wire is not part of this kit. Leave out the autorouter of the board") };
    export const autoroute = gone; export class MultilayerIjump { constructor() { gone(); } } export class MultilayerIjump2 { constructor() { gone(); } } export class IJumpAutorouter { constructor() { gone(); } }` }));
} };
const onePainter = { name: "one-painter", setup(b) { // engine/paint.mjs says why
  b.onLoad({ filter: /circuit-json-to-gltf[\\/]dist[\\/]svg-to-png-.*\.js$/ }, () => ({ contents: `export { svgToPng, svgToPngDataUrl } from ${JSON.stringify(path.join(root, "engine/paint.mjs"))}`, resolveDir: root }));
} };
const alphabet = ["circuit-json-to-gerber/node_modules/@tscircuit/alphabet", "@tscircuit/alphabet"].map((name) => path.join(modules, name, "dist/index.js")).find((file) => fs.existsSync(file));
const shared = { bundle: true, write: false, minify: true, legalComments: "none", logLevel: "error", metafile: true, nodePaths: [modules], absWorkingDir: root, platform: "browser", target: "es2022",
  define: { "process.env.NODE_ENV": '"production"' }, alias: { "gerber-letters": alphabet }, external: ["occt-import-js"], plugins: [noNode, leaveOut, onePainter] };
const files = new Map(), metas = []; // what gets written: name → bytes
const bundle = async (from, to, more = {}) => { const r = await esbuild.build({ ...shared, entryPoints: [from], outfile: path.join(root, to), ...more }); files.set(to, Buffer.from(r.outputFiles[0].contents)); metas.push(r.metafile); };
const NO_BUILD = "@the build@"; // until all files are there
const copy = (from, to) => files.set(to, fs.readFileSync(from));

await bundle("engine/libs.entry.mjs", "vendor/libs.mjs", { format: "esm" });
if (!check) { fs.mkdirSync(path.join(root, "vendor"), { recursive: true }); fs.writeFileSync(path.join(root, "vendor/libs.mjs"), files.get("vendor/libs.mjs")); } // the engine of the web edition takes it from there
await Promise.all([
  ...["circuit", "case", "draw", "views"].map((kind) => bundle(`engine/page/${kind}.entry.mjs`, `web/${kind}-page.js`, { format: "iife" })),
  bundle("web-src/engine.mjs", "web/engine.js", { format: "iife", define: { ...shared.define, VERSION: JSON.stringify(own.version), BUILD: JSON.stringify(NO_BUILD) } }),
]);
copy(path.join(here, "manifold-3d/manifold.wasm"), "web/manifold.wasm");
copy(path.join(here, "@resvg/resvg-wasm/index_bg.wasm"), "web/resvg.wasm");
files.set("web/drawings.json", Buffer.from((await makePack(modules)).text)); // from drawings/parts.mjs
for (const name of ["CONTRACT-circuit.md", "CONTRACT-case.md"]) copy(path.join(root, name), `web/${name}`);

// The locked frame. Its policy names the one script that may stand in it, and no address at all.
const script = (await esbuild.transform(fs.readFileSync(path.join(root, "engine/page/frame.js"), "utf8"), { minify: true })).code.trim(), sha = (body, how = "base64") => crypto.createHash("sha256").update(body).digest(how);
const POLICY = `default-src 'none'; script-src 'sha256-${sha(script)}' blob: 'unsafe-eval' 'wasm-unsafe-eval'; worker-src blob:; img-src data: blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`;
files.set("web/frame.html", Buffer.from(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${POLICY}"><title>A locked frame for code that a model wrote</title></head><body style="margin:0"><script>${script}</script></body></html>\n`));

// The packages that went in, with their licences.
const SEEN = { // the package itself says nothing or names no text. Looked up in its repository
  "@tscircuit/copper-pour-solver": ["copper-pour-solver.txt", "MIT", "https://github.com/tscircuit/copper-pour-solver/blob/main/LICENSE"],
  "@tscircuit/mm": ["mm.txt", "MIT", "https://github.com/tscircuit/mm/blob/main/LICENSE"],
  "graphics-debug": ["graphics-debug.txt", "MIT", "https://github.com/tscircuit/graphics-debug/blob/main/LICENSE"],
  "@resvg/resvg-wasm": ["mpl-2.0.txt", "MPL-2.0", "its source is at https://github.com/thx/resvg-js, unchanged here, and the text is from https://www.mozilla.org/media/MPL/2.0/index.txt"],
};
/**
 * Packages that others carry inside their own files. esbuild left their names there, as "node_modules/NAME/file" or in a comment. Each needs a text in
 * scripts/licences/inside. One that came already packed leaves no name, so a person has to add it here: rbush and quickselect are in the router, easyeda (a converter of
 * tscircuit, program code and no drawings) in the evaluator.
 */
const inside = new Map([["rbush", "@tscircuit/capacity-autorouter"], ["quickselect", "@tscircuit/capacity-autorouter"], ["easyeda", "@tscircuit/eval"]]);
const found = new Map(), bare = [];
for (const meta of metas) for (const file of Object.keys(meta.inputs)) {
  if (file.startsWith("(disabled)")) continue; // left out of the bundle
  const m = /^(.*\/node_modules\/((?:@[^/]+\/)?[^/]+))\//.exec(path.resolve(root, file));
  if (m && /\.[cm]?js$/.test(file)) for (const [, a, b] of fs.readFileSync(path.resolve(root, file), "utf8").matchAll(/"[^"\s]*node_modules\/((?:@[^"/]+\/)?[^"/.][^"/]*)\/[^"\s]+"\(|^[ \t]*\/\/ \S*node_modules\/((?:@[^/\s]+\/)?[^/\s.][^/\s]*)\/\S+$/gm)) if (!inside.has(a || b)) inside.set(a || b, m[2]);
  if (!m || found.has(m[1])) continue;
  const pkg = json(path.join(m[1], "package.json")), text = fs.readdirSync(m[1]).find((f) => /^(licen[cs]e|copying)/i.test(f)), seen = SEEN[pkg.name];
  if (!text && !seen) bare.push(`${pkg.name} ${pkg.version} (${pkg.license || "no licence named"})`);
  found.set(m[1], `${pkg.name} ${pkg.version} (${pkg.license || seen?.[1] || "see below"})\n${text ? fs.readFileSync(path.join(m[1], text), "utf8").trim() : seen ? `From its repository: ${seen[2]}\n\n${fs.readFileSync(path.join(root, "scripts/licences", seen[0]), "utf8").trim()}` : "The package has no licence file."}`);
}
const known = new Set([...found.values()].map((text) => /^(\S+) /.exec(text)[1])), carried = [], unlisted = [];
for (const [name, by] of [...inside].sort(([a], [b]) => (a < b ? -1 : 1))) {
  if (known.has(name)) continue;
  const file = path.join(root, "scripts/licences/inside", `${name.replace("/", "__")}.txt`);
  if (fs.existsSync(file)) carried.push(`${name} ${fs.readFileSync(file, "utf8").trim().replace(/\n/, `\nInside ${by}\n`)}`); else unlisted.push(`${name}, inside ${by}`);
}
if (unlisted.length) { console.error(`No licence in scripts/licences/inside for: ${unlisted.join("; ")}`); process.exit(1); }
// Its name stands in lists of packages that others bring along. This is text of its own code.
const gone = [...files].filter(([, body]) => /GeneralizedAstarAutorouter|next obstacle on path is bigger/.test(body.toString("latin1"))).map(([name]) => name);
if (gone.length || metas.some((m) => Object.keys(m.inputs).some((f) => f.includes(`node_modules/${NO_LICENCE}`)))) { console.error(`${NO_LICENCE} is still in ${gone.join(", ") || "a bundle"}`); process.exit(1); }
const three = "three r170 (MIT), in engine/page/three.mjs\nCopyright 2010-2024 Three.js Authors";
const licences = Buffer.from([`Work of other people in vendor/, web/ and engine/. Written by scripts/build.mjs.`, ...[...new Set(found.values())].sort(), ...carried, three].join("\n\n" + "-".repeat(80) + "\n\n").replaceAll("\r\n", "\n") + "\n");
files.set("vendor/LICENSES.txt", licences); files.set("web/LICENSES.txt", licences);

// kit.js knows every other file by its size and its hash, so a page never mixes two versions. The engine, which a browser opens by its address, knows all of them by one.
const build = crypto.createHash("sha256"); for (const [name, body] of files) build.update(name).update("\0").update(body).update("\0");
const BUILD = build.digest("hex").slice(0, 16), engine = files.get("web/engine.js").toString("utf8"); if (engine.split(NO_BUILD).length !== 2) { console.error("web/engine.js does not know its build"); process.exit(1); }
files.set("web/engine.js", Buffer.from(engine.replace(NO_BUILD, BUILD)));
const sizes = {}; for (const [name, body] of files) if (name.startsWith("web/") && name !== "web/LICENSES.txt") sizes[name.slice(4)] = [zlib.gzipSync(body, { level: 6 }).length, sha(body)];
await bundle("web-src/kit.mjs", "web/kit.js", { format: "esm", define: { VERSION: JSON.stringify(own.version), BUILD: JSON.stringify(BUILD), FILES: JSON.stringify(sizes) } });

let old = 0;
for (const [name, body] of files) {
  const file = path.join(root, name), same = fs.existsSync(file) && fs.readFileSync(file).equals(body);
  if (check) { if (!same) { old++; console.log(`${name} is not up to date`); } continue; }
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body);
  console.log(`${name.padEnd(28)} ${String(body.length).padStart(9)} bytes, ${String(zlib.gzipSync(body, { level: 6 }).length).padStart(8)} gzipped`);
}
if (!check) for (const folder of ["web", "vendor"]) for (const f of fs.readdirSync(path.join(root, folder))) if (!files.has(`${folder}/${f}`)) fs.rmSync(path.join(root, folder, f), { recursive: true });
console.log(check ? (old ? `${old} files have to be built again: node scripts/build.mjs` : "up to date") : `${found.size} packages and ${carried.length} inside them. Without a text of their licence: ${bare.join(", ") || "none"}`);
process.exitCode = old ? 1 : 0;

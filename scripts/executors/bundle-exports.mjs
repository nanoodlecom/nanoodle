// Run in a child with --experimental-vm-modules. Let Node parse and link
// the actual source. Never evaluate a module or execute the page to check
// its exports. Each generator can reproduce its own mistake byte for byte.
import { readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { SourceTextModule } from "node:vm";

const [, , js, site] = process.argv;
const root = resolve(js, "src");
const read = file => readFileSync(file, "utf8");
const vendor = new Set(["browser-assets/media-tools.mjs", "browser-assets/rotoscope-local.mjs"]);

async function audit(file, entry, header, bindings) {
  const source = new Map(), actual = new Map();
  function load(path) {
    if (!path.startsWith(root + sep)) throw new Error("Source outside SDK " + path);
    if (!source.has(path)) source.set(path, new SourceTextModule(read(path), { identifier: path }));
    return source.get(path);
  }
  const bundle = read(file);
  const modules = Array.from(bundle.matchAll(header));
  for (const [i, match] of modules.entries()) {
    const name = JSON.parse(match[1]);
    const path = resolve(root, name);
    if (actual.has(path)) throw new Error("Duplicate module " + name);
    const body = bundle.slice(match.index, modules[i + 1]?.index);
    actual.set(path, new Set(Array.from(bindings(body), hit => hit[1])));
    const mod = load(path);
    if (mod.status === "unlinked") {
      await mod.link((specifier, parent) => {
        if (!specifier.startsWith(".")) throw new Error("Unexpected static dependency " + specifier);
        return load(resolve(dirname(parent.identifier), specifier));
      });
    }
  }
  if (!actual.has(join(root, entry))) throw new Error("Missing bundled entry " + entry);
  let exports = 0;
  const differences = [];
  for (const [path, mod] of source) {
    const name = relative(root, path).split(sep).join("/");
    const shipped = actual.get(path);
    // The browser generator replaces these two renderers with vendor imports.
    if (!shipped && entry === "browser.mjs" && vendor.has(name)) continue;
    const expected = Object.getOwnPropertyNames(mod.namespace).sort();
    const found = shipped ? [...shipped].sort() : null;
    exports += expected.length;
    if (!found || expected.length !== found.length || expected.some((key, i) => key !== found[i])) {
      differences.push({ name, expected, found });
    }
  }
  return { modules: actual.size, exports, differences };
}

// Inspect the generated export tables, including re-exports and defaults.
const maker = await audit(join(root, "page-assets/makers/page.html"), "makers-page.mjs",
  /^modules\[(".+?")\] = \(\(\) => \{/gm, body => {
    // Other objects in the module can have their own getters.
    const table = /^return \{ (.*) \};\r?\n\}\)\(\);$/m.exec(body);
    if (!table) throw new Error("Missing maker export table in " + body.split("\n", 1)[0]);
    return table[1].matchAll(/\bget ([\w$]+)\(\) \{ return /g);
  });
const browser = await audit(join(site, "vendor/njs-engine.js"), "browser.mjs",
  /^__def\((".+?"), function \(__x, __req\) \{/gm, body => body.matchAll(/\b__x\.([\w$]+)\s*=(?!=)/g));
process.stdout.write(JSON.stringify({ maker, browser }));

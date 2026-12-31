// Compare what the executors load with what is on the reviewed checkout.
// Include sources, shipped assets, build inputs, node declarations and report
// schema. A documentation-only edit does not require publishing a new binary.
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

export function packageFiles({ js, py, rs }, installed = false) {
  const files = { js: {}, py: {}, rs: {} };
  function record(name, root, path, key = path) {
    const file = join(root, path);
    if (!lstatSync(file).isFile()) throw new Error("Expected a regular file for " + name + "." + key);
    files[name][key] = createHash("sha256").update(readFileSync(file)).digest("hex");
  }
  function walk(name, root, dir = "") {
    for (const item of readdirSync(join(root, dir), { withFileTypes: true })) {
      const path = dir ? dir + "/" + item.name : item.name;
      if (path.endsWith(".md") || item.name === "__pycache__" || path.endsWith(".pyc")) continue;
      // The JS runtime uses the individual modules. The other ports need the
      // bundled page. npm explicitly excludes it from the package.
      if (!installed && name === "js" && path === "src/page-assets/makers/page.html") continue;
      if (item.isDirectory()) walk(name, root, path);
      else record(name, root, path);
    }
  }
  for (const path of ["bin", "src", "templates"]) walk("js", js, path);
  record("js", js, "package.json");
  walk("py", installed ? py : join(py, "src/nanoodle"));
  for (const path of ["src", "vendor"]) walk("rs", rs, path);
  for (const path of ["build.rs", "Cargo.lock"]) record("rs", rs, path);
  // Cargo normalizes its manifest. Retain the exact manifest submitted
  // by the publisher for comparison with the checkout.
  record("rs", rs, installed ? "Cargo.toml.orig" : "Cargo.toml", "Cargo.toml");
  for (const [name, root] of Object.entries({ js, py, rs })) {
    for (const path of ["conformance/nodes.json", "docs/report.schema.json"]) record(name, root, path);
  }
  return files;
}

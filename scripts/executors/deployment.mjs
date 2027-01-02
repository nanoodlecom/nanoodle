import { createHash } from "node:crypto";
import { existsSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const hash = data => createHash("sha256").update(data).digest("hex");

// Read public static files only. Never run a downloaded script or use a browser
// profile, provider, model catalog or account to identify the live version.
async function asset(path, request) {
  const response = await request("https://nanoodle.com" + path,
    { signal: AbortSignal.timeout(30_000), redirect: "error" });
  if (!response.ok) throw new Error("Could not read nanoodle.com" + path + " (HTTP " + response.status + ")");
  return Buffer.from(await response.arrayBuffer());
}

export async function deployment(request = fetch) {
  const query = "?smoke=" + Date.now();
  const [editor, worker, player, engine] = await Promise.all(["/" + query, "/sw.js" + query, "/play", "/vendor/njs-engine.js"]
    .map(route => asset(route, request)));
  const build = /<meta name="nanoodle-build" content="([0-9a-f]{7})"/.exec(editor.toString())?.[1];
  const cache = /const CACHE = "nanoodle-([0-9a-f]{7})";/.exec(worker.toString())?.[1];
  if (!build || build !== cache) {
    throw new Error("Live editor build " + (build || "(missing)") + " and service worker build " +
      (cache || "(missing)") + " must agree. Check again after the deployment settles.");
  }
  return { build, sha256: {
    "index.html": hash(editor), "sw.js": hash(worker), "play.html": hash(player), "vendor/njs-engine.js": hash(engine),
  } };
}

// The engine also loads code and model data on demand. A separately cached
// module can change the result of a node even when both HTML files match.
// Folders and files that .assetsignore keeps off the site are left out: the
// circuit kit serves web/ alone.
function keptOffSite(root) {
  const file = join(root, ".assetsignore");
  if (!existsSync(file)) return new Set();
  return new Set(readFileSync(file, "utf8").split("\n").map(line => line.trim().replace(/\/(?:\*\*)?$/, "")).filter(line => /^vendor\/[\w./-]+$/.test(line)));
}
function vendorFiles(root, dir = "vendor", kept = keptOffSite(root)) {
  const folder = join(root, dir);
  if (!existsSync(folder)) return [];
  if (lstatSync(folder).isSymbolicLink()) throw new Error("Unexpected link in " + dir);
  const files = [];
  for (const entry of readdirSync(folder, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
    const path = dir + "/" + entry.name;
    if (kept.has(path)) continue;
    if (entry.isSymbolicLink()) throw new Error("Unexpected link in " + path);
    if (entry.isDirectory()) files.push(...vendorFiles(root, path, kept));
    else if (entry.isFile() && /\.(?:m?js|json|wasm|woff2)$/i.test(path) && path !== "vendor/njs-engine.js") files.push(path);
  }
  return files;
}

// Include the directory that generates the public and saved-library links.
export async function readDirectory(live, root, apps, request = fetch) {
  const extra = new Set();
  for (const file of ["noodle-graph.json", "guide/run-headless.html", "app-title.js", "share-card.mjs",
    "voice-previews.json", "lora-models.json", "runware-airs.json"]) {
    if (existsSync(join(root, file))) extra.add("/" + file);
  }
  for (const file of vendorFiles(root).sort()) extra.add("/" + file);
  for (const name of ["index.html", "apps.mjs", "languages.mjs", "catalog.mjs"]) {
    if (existsSync(join(root, "apps", name))) extra.add("/apps/" + name);
  }
  for (const { path } of Object.values(apps)) {
    if (!/^\/examples\/(?:[\w-]+\/)+[\w.-]+\.json$/.test(path)) throw new Error("Unexpected app graph path");
    extra.add(path);
  }
  // Bound concurrent downloads and keep the report in stable path order.
  const paths = [...extra];
  for (let i = 0; i < paths.length; i += 4) {
    const batch = paths.slice(i, i + 4);
    const hashes = await Promise.all(batch.map(async path => {
      const route = path.replace(/\/index\.html$/, "/").replace(/\.html$/, "");
      return hash(await asset(route.split("/").map(encodeURIComponent).join("/"), request));
    }));
    batch.forEach((path, j) => { live.sha256[path.slice(1)] = hashes[j]; });
  }
}

// Reproduce only the two substitutions in scripts/stamp-sw.mjs, in memory.
// Every other byte must match, even if a stale asset carries the right build.
export async function verifyDeployment(live, root, apps, check, request = fetch) {
  await readDirectory(live, root, apps, request);
  const { build, sha256 } = live;
  for (const [file, observed] of Object.entries(sha256)) {
    let data = readFileSync(join(root, file));
    if (file === "index.html") data = data.toString().replace(/<meta name="nanoodle-build" content="[^"]*" \/>/,
      '<meta name="nanoodle-build" content="' + build + '" />');
    if (file === "sw.js") data = data.toString().replace(/const CACHE = "[^"]*";/, 'const CACHE = "nanoodle-' + build + '";');
    check(file, hash(data), observed);
  }
}

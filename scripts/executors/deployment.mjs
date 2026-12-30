import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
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

// Reproduce only the two substitutions in scripts/stamp-sw.mjs, in memory.
// Every other byte must match, even if a stale asset carries the right build.
export async function verifyDeployment(live, root, apps, check, request = fetch) {
  const { build, sha256 } = live;
  const extra = new Set();
  if (existsSync(join(root, "apps/catalog.mjs"))) extra.add("/apps/catalog.mjs");
  for (const { path } of Object.values(apps)) {
    if (!/^\/examples\/(?:[\w-]+\/)+[\w.-]+\.json$/.test(path)) throw new Error("Unexpected app graph path");
    extra.add(path);
  }
  for (const path of extra) sha256[path.slice(1)] = hash(await asset(path, request));
  for (const [file, observed] of Object.entries(sha256)) {
    let data = readFileSync(join(root, file));
    if (file === "index.html") data = data.toString().replace(/<meta name="nanoodle-build" content="[^"]*" \/>/,
      '<meta name="nanoodle-build" content="' + build + '" />');
    if (file === "sw.js") data = data.toString().replace(/const CACHE = "[^"]*";/, 'const CACHE = "nanoodle-' + build + '";');
    check(file, hash(data), observed);
  }
}

#!/usr/bin/env node
// Verifies the service worker serves the RIGHT shell per route, especially when
// the network misses (offline / a blip on the OAuth return navigation).
//
// The bug this guards: the fetch handler used to fall back to caches.match("/")
// — the editor — for anything it couldn't fetch. So a /play navigation that
// missed the network silently rendered the node-graph editor at a /play URL
// (e.g. signing in on the app runner and landing in the editor).
//
// Cheap: runs sw.js's real fetch handler in a node:vm with mocked caches/fetch.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "https://nanoodle.com";

// A tagged stand-in for a cached Response, so we can tell which shell was served.
const tag = (name) => ({ tag: name, clone() { return this; } });

function loadSw() {
  const code = readFileSync(join(ROOT, "sw.js"), "utf8");
  const listeners = {};
  const ctx = {
    self: {
      addEventListener: (type, fn) => { listeners[type] = fn; },
      skipWaiting() {}, clients: { claim() {} },
    },
    caches: {
      open: async () => ({ put: async () => {}, addAll: async () => {} }),
      match: async (k) => {
        const key = typeof k === "string" ? k : k.url;
        if (key === "/") return tag("EDITOR");        // index.html shell
        if (key === "/apps/") return tag("APPS");
        if (key === "/play") return tag("RUNNER");    // play.html shell
        return null;                                  // exact-request cache miss
      },
      keys: async () => [], delete: async () => true,
    },
    location: { origin: ORIGIN },
    URL, console,
    Response: { error: () => ({ tag: "NETERR" }) },
    fetch: () => Promise.reject(new Error("default: offline")),
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  new vm.Script(code, { filename: "sw.js" }).runInContext(ctx);
  if (typeof listeners.fetch !== "function") throw new Error("sw.js registered no fetch handler");
  return { ctx, listeners, fetchHandler: listeners.fetch };
}

// Drive the fetch handler for one request; returns the served Response's tag.
async function serve({ url, mode = "navigate", offline = true }) {
  const { ctx, fetchHandler } = loadSw();
  ctx.fetch = offline
    ? () => Promise.reject(new Error("offline"))
    : async (req) => tag("NET:" + (typeof req === "string" ? req : req.url));
  let captured;
  const event = { request: { url, method: "GET", mode }, respondWith: (p) => { captured = p; } };
  fetchHandler(event);
  if (captured === undefined) return "PASSTHROUGH"; // handler declined (e.g. cross-origin)
  const res = await captured;
  return res ? res.tag : "NULL";
}

// A first visit can end while the field notes are being saved. Keep the
// worker alive for that write without holding the response up for storage.
for (const path of ["/articles.json", "/updates.json", "/?code=fixture", "/video.mp4"]) {
  const { ctx, fetchHandler } = loadSw();
  const request = { url: ORIGIN + path, method: "GET" };
  const copy = {};
  const response = { status:path.endsWith(".mp4") ? 206 : 200, type:"basic", clone:()=>copy };
  const write = Promise.withResolvers();
  const pending = [], saved = [];
  ctx.fetch = async () => response;
  ctx.caches.open = async () => ({
    put(key, value) { saved.push([key, value]); return write.promise; },
  });
  let answer;
  fetchHandler({request, respondWith(p) { answer = p; }, waitUntil(p) { pending.push(p); }});
  assert.equal(await answer, response);
  if (!path.endsWith(".json")) {
    assert.deepEqual(saved, []);
    continue;
  }
  assert.deepEqual(saved, [[request, copy]]);
  assert.equal(pending.length, 1);
  let done = false;
  const finished = pending[0].then(() => { done = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(done, false);
  if (path === "/updates.json") write.reject(new Error("storage full"));
  else write.resolve();
  await finished;
}

const checks = [
  { name: "offline /apps -> apps shell", url: `${ORIGIN}/apps`, expect: "APPS" },
  { name: "offline /apps/ with a language -> apps shell", url: `${ORIGIN}/apps/?lang=de`, expect: "APPS" },
  // The actual bug: offline /play navigation must NOT serve the editor.
  { name: "offline /play?code= navigation -> runner shell (not editor)", url: `${ORIGIN}/play?code=x&state=y`, expect: "RUNNER" },
  { name: "offline /play navigation -> runner shell", url: `${ORIGIN}/play`, expect: "RUNNER" },
  { name: "offline / navigation -> editor shell", url: `${ORIGIN}/`, expect: "EDITOR" },
  { name: "offline /app navigation -> editor shell", url: `${ORIGIN}/app`, expect: "EDITOR" },
  { name: "offline /editor navigation -> editor shell", url: `${ORIGIN}/editor`, expect: "EDITOR" },
  // A failed sub-resource (not a navigation) must error, not get handed index.html.
  { name: "offline non-navigation GET miss -> error (not a shell)", url: `${ORIGIN}/some.json`, mode: "cors", expect: "NETERR" },
  // Online: network-first wins.
  { name: "online /play navigation -> network response", url: `${ORIGIN}/play`, offline: false, expect: "NET:" + `${ORIGIN}/play` },
];

// A reload during an upgrade may still populate the old cache. The new
// worker needs fresh copies of the scripts the visitor has already used.
for (const mode of ["first", "upgrade", "offline", "many"]) {
  const { ctx, listeners } = loadSw();
  ctx.self.registration = { active: mode === "first" ? null : {} };
  const scripts = ["/articles.json", "/updates.json", "/vendor/next-action/schema.json",
    "/vendor/next-action/new-tool2.mjs", "/vendor/next-action/corpus/recipes.json", "/vendor/next-action/corpus/port-suggest.json",
    "/i18n/es.js", "/i18n/ja.js", "/vendor/njs-engine.js", "/vendor/patchling-app.js", "/vendor/trainnet-worker.js",
    "/vendor/patchling/index.js", "/vendor/patchling/parity/prompts.js", "/vendor/motion/plan.mjs",
    "/vendor/holidays/new-year.mjs", "/vendor/holidays/stage.mjs",
    "/vendor/next-action/deoverlap.mjs", "/vendor/media-tools/media-tools.mjs", "/vendor/describe/graph-lines.mjs"];
  const rejected = ["/i18n/es.js.map", "/vendor/x.mjs", "/api/payment", "/vendor/njs-engine.js?code=private",
    "/vendor/patchling/private/file.js", "/vendor/motion/preview.mp4", "/vendor/next-action/corpus/gallery-synth.json",
    "/vendor/holidays/nested/day.mjs", "/vendor/holidays/new-year.mjs?preview=1",
    "/vendor/next-action/nested/unknown.mjs", "/updates.json?api_key=fake", "/articles.json#token"];
  const failed = ["/vendor/motion/ink.mjs", "/vendor/motion/morph.mjs", "/vendor/patchling/text.js"];
  const old = [...scripts, ...rejected, ...failed].map(path => ({method: "GET", url: ORIGIN+path}));
  old.push({method: "GET", url: "https://other.example/vendor/njs-engine.js"}, {method: "POST", url: ORIGIN+"/i18n/fr.js"});
  const extra = mode === "many" ? Array.from({ length: 110 }, (_, i) => "/vendor/motion/scene" + i + ".mjs") : [];
  for (const path of extra) old.push({ method: "GET", url: ORIGIN + path });
  const shell = [], reads = [], writes = [];
  ctx.caches.keys = async () => ["nanoodle-dev", "nanoodle-123abcd", "nanoodle-1234567", "another-app"];
  ctx.caches.open = async key => key === "nanoodle-dev" ? {
    addAll: async list => { shell.push(...list); if (mode === "offline") throw new Error("offline"); },
    put: async (path, res) => writes.push([path, res.fresh]),
  } : { keys: async () => key === "another-app" ? [{method: "GET",url: ORIGIN+"/i18n/pt.js"}] : old };
  ctx.fetch = async (path, options) => {
    reads.push([path, {...options}]);
    if (mode === "offline" || path === failed[0]) throw new Error("offline");
    return { fresh:"new", status:path === failed[1] ? 404 : 200, type:"basic",
      headers:{get:() => path === failed[2] ? "text/html" : path.endsWith(".json") ? "application/json" : "text/javascript; charset=utf-8"} };
  };
  let done;
  listeners.install({ waitUntil(p) { done = p; } });
  await done;
  assert.ok(shell.includes("/") && !shell.some(path => scripts.includes(path)));
  const expected = mode === "first" ? [] : [...scripts, ...failed, ...extra].slice(0, 96);
  assert.deepEqual(reads.map(([path]) => path).sort(), [...expected].sort());
  for (const [, options] of reads)
    assert.deepEqual(options, {cache: "no-cache", mode: "same-origin", redirect: "error", credentials: "omit"});
  const stored = mode === "offline" ? [] : expected.filter(path => !failed.includes(path));
  assert.deepEqual(writes.sort(), stored.map(path => [path, "new"]).sort());
}

const failures = [];
for (const c of checks) {
  const got = await serve(c);
  if (got !== c.expect) failures.push(`${c.name}\n      expected ${c.expect}, got ${got}`);
}

console.log("\nService-worker route correctness:\n");
for (const c of checks) console.log(`  - ${c.name}`);
console.log("");
if (failures.length) {
  console.error("✗ service worker serves the wrong shell:\n\n  - " + failures.join("\n  - ") + "\n");
  process.exit(1);
}
console.log("✓ service worker serves the route-correct shell, even offline.\n");

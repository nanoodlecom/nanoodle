// nanoodle service worker — makes the app installable + offline-capable.
// Network-first for same-origin GETs (so new deploys always show when online),
// cache fallback when offline. Cross-origin requests (the NanoGPT API) are never touched.
const CACHE = "nanoodle-dev"; // stamp-sw.mjs gives this and the editor the same deploy ID
// The editor previews the print immediately. Cache demo-sample.mp4 and demo-narration.mp3
// on first use when a visitor plays the recording.
const SHELL = [
  "/brand/nanoodle-v1.0.0/app-shell.css",
  "/brand/nanoodle-v1.2.0/identity.css",
  "/brand/nanoodle-v1.0.0/fonts/app-fonts.js",
  "/brand/nanoodle-v1.0.0/tokens/tokens.css",
  "/brand/nanoodle-v1.0.0/fonts/fonts.css",
  "/brand/nanoodle-v1.0.0/fonts/righteous-latin.woff2",
  "/brand/nanoodle-v1.0.0/fonts/righteous-latin-ext.woff2",
  "/brand/nanoodle-v1.0.0/fonts/manrope-latin-variable.woff2",
  "/brand/nanoodle-v1.0.0/fonts/ibm-plex-mono-latin-400.woff2",
  "/", "/index.html", "/play", "/app-title.js", "/legal", "/site.webmanifest", "/noodle-graph.json", "/demo-sample.jpg",
  "/favicon.ico", "/favicon-16.png", "/favicon-32.png", "/apple-touch-icon.png", "/icon-192.png", "/icon-512.png", "/icon-maskable.png",
];

// /legal uses the guide styles, and /apps/ shares the page styles and logo.
// Cache these separately so a missing stylesheet cannot discard the editor's
// entire first-install cache (addAll is atomic).
const PAGE_STYLES = ["/brand/pages.css", "/brand/nanoodle-v1.2.0/connector.svg", "/guide/guide.css"];

// The editor never needs the directory, patch, or lettering fonts. Save
// these only after a visit to Apps, including when it was the very first
// page and its requests ran before the worker took control.
const APP_SHELL = [
  "/apps/", "/apps/apps.css", "/apps/apps.mjs", "/apps/catalog.mjs", "/apps/languages.mjs",
  "/apps/patch.jpg", "/vendor/lettering/lettering.mjs",
  "/vendor/lettering/fonts/pacifico-latin.woff2", "/vendor/lettering/fonts/pacifico-latin-ext.woff2",
  "/vendor/lettering/fonts/alfa-slab-one-latin.woff2", "/vendor/lettering/fonts/alfa-slab-one-latin-ext.woff2",
  "/vendor/righteous/righteous-latin.woff2", "/vendor/righteous/righteous-latin-ext.woff2",
];
async function cacheApps(cache) {
  await Promise.allSettled(APP_SHELL.map(async path => {
    if (!await cache.match(path)) await cache.add(path);
  }));
}

self.addEventListener("message", e => {
  if (e.data === "cache-apps" && e.source?.url && new URL(e.source.url).pathname === "/apps/") {
    e.waitUntil(caches.open(CACHE).then(cacheApps).catch(() => {}));
  }
});

// Which cached shell answers a navigation we couldn't fetch. /play is the app
// runner and /apps/ is the app directory. NEVER fall back to
// the editor for /play — that silently shows the wrong app (e.g. on the OAuth
// return navigation if the network blips).
function shellFor(url) {
  const path = new URL(url).pathname;
  if (path === "/apps/" || path === "/apps") return "/apps/";
  return path.startsWith("/play") ? "/play" : "/";
}

// During an upgrade the old worker can save this release's scripts in the
// cache about to be deleted. Refresh only editor files the visitor has used.
function isEditorFile(path) {
  return path === "/articles.json" || path === "/updates.json" ||
    /^\/vendor\/next-action\/(?:schema|corpus\/(?:anti-slop|frequency-tables|model-suggest|port-suggest|recipes))\.json$/.test(path) ||
    /^\/i18n\/[a-z]+\.js$/.test(path) ||
    path === "/vendor/njs-engine.js" || path === "/vendor/patchling-app.js" || path === "/vendor/trainnet-worker.js" ||
    /^\/vendor\/patchling\/(?:[a-z][a-z0-9-]*|parity\/prompts)\.js$/.test(path) ||
    /^\/vendor\/(?:motion|next-action|media-tools|describe|holidays)\/[a-z][a-z0-9-]*\.mjs$/.test(path);
}

// The shipped modules, public indexes and languages currently total 95.
// Bound upgrade requests even when previous releases cached different names.
const MAX_EDITOR_FILES = 96;
async function refreshEditor(cache) {
  if (!self.registration.active) return;
  const paths = new Set();
  let usedApps = false;
  for (const key of await caches.keys()) {
    if (key === CACHE || !/^nanoodle-(?:[a-f0-9]{7}|dev)$/.test(key)) continue;
    for (const req of await (await caches.open(key)).keys()) {
      const path = new URL(req.url).pathname;
      if (req.method !== "GET" || req.url !== location.origin + path) continue;
      if (path === "/apps/") usedApps = true;
      if (paths.size < MAX_EDITOR_FILES && isEditorFile(path)) paths.add(path);
    }
  }
  if (usedApps) await cacheApps(cache);
  // A removed module or failed write must not lose the rest of the update.
  await Promise.allSettled([...paths].map(async path => {
    const res = await fetch(path, { cache: "no-cache", mode: "same-origin", redirect: "error", credentials: "omit" });
    const type = path.endsWith(".json") ? /^application\/json(?:;|$)/i : /^(?:text|application)\/javascript(?:;|$)/i;
    if (res.status === 200 && res.type === "basic" && type.test(res.headers.get("Content-Type"))) await cache.put(path, res);
  }));
}

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all([
    c.addAll(SHELL).catch(() => {}),
    c.addAll(PAGE_STYLES).catch(() => {}),
    refreshEditor(c).catch(() => {}),
  ])));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return; // never the API
  e.respondWith(
    fetch(req)
      .then((res) => {
        // Only cache full (200, not a 206 video Range slice — cache.put rejects those),
        // same-origin ("basic"), query-less responses.
        // Skips error pages served mid-deploy (no stale-error pinning) and any
        // query-string navigation — notably the OAuth return (/?code=…&state=…),
        // which would otherwise leave one unbounded cache entry per login.
        if (res.status === 200 && res.type === "basic" && !new URL(req.url).search) {
          const copy = res.clone();
          // Finish the write even if the tab closes. A full disk must not
          // turn a usable network response into a failed download.
          e.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {}));
        }
        return res;
      })
      .catch(() => caches.match(req).then((m) => {
        if (m) return m;
        if (req.mode === "navigate") return caches.match(shellFor(req.url)); // route-correct shell, never the editor for /play
        return Response.error();
      }))
  );
});

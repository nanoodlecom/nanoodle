// nanoodle service worker — makes the app installable + offline-capable.
// Network-first for same-origin GETs (so new deploys always show when online),
// cache fallback when offline. Cross-origin requests (the NanoGPT API) are never touched.
const CACHE = "nanoodle-dev"; // stamp-sw.mjs gives this and the editor the same deploy ID
// demo-sample.mp4 is deliberately NOT here. It is the signed-out sample clip, ~220 KB, and only
// one path needs it (the starter plus an Image→Video node). Precaching it would cost every install
// 4x the whole rest of this list for a screen most visitors never open. The fetch handler below
// caches it on first use instead, and index.html degrades to the sign-in wall when it is missing.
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

// Which cached shell answers a navigation we couldn't fetch. /play is the app
// runner; everything else (/, /app, /editor) is the editor. NEVER fall back to
// the editor for /play — that silently shows the wrong app (e.g. on the OAuth
// return navigation if the network blips).
function shellFor(url) {
  return new URL(url).pathname.startsWith("/play") ? "/play" : "/";
}

// The editor's texts are one file per language, and only the page knows the visitor's. Take along
// whichever file the release before this one had stored, so the editor stays in that language offline.
async function languageFiles() {
  const urls = new Set();
  for (const key of await caches.keys())
    for (const req of await (await caches.open(key)).keys())
      if (/^\/i18n\/[a-z]+\.js$/.test(new URL(req.url).pathname)) urls.add(req.url);
  return [...urls];
}

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all([
    c.addAll(SHELL).catch(() => {}),
    languageFiles().then((urls) => c.addAll(urls)).catch(() => {}),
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

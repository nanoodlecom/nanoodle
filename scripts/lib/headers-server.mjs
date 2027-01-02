// The site as Cloudflare serves it: the headers of _headers for every path that matches, joined, and addresses without .html.
import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const MIME = { html:"text/html; charset=utf-8", js:"text/javascript; charset=utf-8", mjs:"text/javascript; charset=utf-8", css:"text/css", json:"application/json", wasm:"application/wasm", md:"text/markdown; charset=utf-8", txt:"text/plain; charset=utf-8", svg:"image/svg+xml", png:"image/png", jpg:"image/jpeg", webp:"image/webp", woff2:"font/woff2", webmanifest:"application/manifest+json", glb:"model/gltf-binary" };
function rules() {
  const out = []; let at;
  for (const line of readFileSync(join(ROOT, "_headers"), "utf8").split("\n")) {
    if (/^\//.test(line)) out.push(at = { path:line.trim(), headers:[] });
    else if (/^\s+[\w-]+:/.test(line) && at) { const [, name, value] = /^\s+([\w-]+):\s*(.*)$/.exec(line); at.headers.push([name, value]); }
  }
  return out;
}
/** → { origin, asked, close }. asked: the addresses that were asked for, in order. */
export async function serveSite() {
  const all = rules(), asked = [];
  const server = createServer((req, res) => {
    const url = new URL(req.url, "http://x"), path = decodeURIComponent(url.pathname), headers = {};
    asked.push(path + url.search);
    for (const rule of all) if (rule.path === path || rule.path.endsWith("*") && path.startsWith(rule.path.slice(0, -1)))
      for (const [name, value] of rule.headers) if (name !== "Strict-Transport-Security") headers[name] = headers[name] ? headers[name] + ", " + value : value.replace(/; upgrade-insecure-requests/, "");
    if (/\.html$/.test(path) && path !== "/index.html") { res.writeHead(308, { ...headers, location:path.slice(0, -5) + url.search }); return res.end(); }
    const file = [path, path + ".html", path + "/index.html"].map((p) => resolve(ROOT, "." + p)).find((f) => f.startsWith(ROOT + sep) && existsSync(f) && statSync(f).isFile()) ?? (path === "/" ? join(ROOT, "index.html") : null);
    if (!file) { res.writeHead(404, headers); return res.end(); }
    res.writeHead(200, { ...headers, "Content-Type":MIME[extname(file).slice(1)] || "application/octet-stream" });
    res.end(readFileSync(file));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  return { origin:`http://localhost:${server.address().port}`, asked, close:() => { server.closeAllConnections(); server.close(); } };
}

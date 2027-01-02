/**
 * A little web server for tests and for trying the browser edition: a page that stands for the editor, with the policy that the website gives to its editor,
 * and web/ under /kit/ with the headers that README.md asks for.   node test/serve.mjs [port]
 */
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MIME = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", wasm: "application/wasm", json: "application/json", md: "text/markdown; charset=utf-8", txt: "text/plain; charset=utf-8" };
/** The policy of the website's editor. */
export const EDITOR = "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' data: blob: https:; connect-src 'self' blob: https://nano-gpt.com https: http:; frame-src 'self' blob:; child-src blob:; worker-src 'self' blob:; font-src 'self' data:; base-uri 'none'; form-action 'none'; object-src 'none'; frame-ancestors 'self'";
/** What README.md asks for, path → headers. */
export function kitHeaders() {
  const text = fs.readFileSync(path.join(root, "README.md"), "utf8"), block = /```_headers\n([\s\S]*?)```/.exec(text)[1], out = new Map(); let at;
  for (const line of block.split("\n")) { if (/^\//.test(line)) out.set((at = line.trim()), {}); else if (line.trim()) { const [, k, v] = /^\s+([^:]+): (.*)$/.exec(line); out.get(at)[k] = v; } }
  return out;
}
/** bare: a website that forgot the headers of README.md. */
export function serve(port = 0, { bare = false } = {}) {
  const own = bare ? new Map() : kitHeaders(), asked = [];
  const server = http.createServer((q, r) => {
    const { pathname } = new URL(q.url, "http://x"); asked.push(pathname);
    const all = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "strict-origin-when-cross-origin", "Cross-Origin-Opener-Policy": "same-origin-allow-popups", "Cross-Origin-Resource-Policy": "same-origin" };
    if (pathname === "/") { r.writeHead(200, { ...all, "content-type": MIME.html, "Content-Security-Policy": EDITOR }); return r.end("<!doctype html><title>editor</title><body><h1>The editor</h1></body>"); }
    if (pathname === "/kit/frame.html") { r.writeHead(308, { ...all, location: `/kit/frame${new URL(q.url, "http://x").search}` }); return r.end(); } // the website's server takes .html off every address
    const name = pathname === "/kit/frame" ? "frame.html" : /^\/kit\/([\w.-]+)$/.exec(pathname)?.[1], file = name && path.join(root, "web", name);
    if (!file || !fs.existsSync(file)) { r.writeHead(404, all); return r.end(); }
    for (const [at, h] of own) if (at === pathname || (at.endsWith("*") && pathname.startsWith(at.slice(0, -1)))) for (const [k, v] of Object.entries(h)) all[k] = all[k] ? `${all[k]}, ${v}` : v; // as Cloudflare joins them
    r.writeHead(200, { ...all, "content-type": MIME[name.split(".").pop()] }); fs.createReadStream(file).pipe(r);
  });
  return new Promise((ok) => server.listen(port, "127.0.0.1", () => ok({ url: `http://localhost:${server.address().port}/`, asked, close: () => { server.closeAllConnections(); server.close(); } })));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const { url } = await serve(Number(process.argv[2]) || 8124); console.log(url); }

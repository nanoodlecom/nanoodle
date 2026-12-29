// One headless Chrome page on this copy of the site, for checks that have to run the real editor and player.
// Nothing leaves the machine: every host but localhost fails to resolve, and the check's own stub answers for NanoGPT.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4", ".mp3": "audio/mpeg" };
export const chrome = process.env.NANOODLE_CHROMIUM || process.env.NANOODLE_CHROME ||
  ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find((p) => existsSync(p));

/** Calls work({ run, until, open, origin, send, web, framed }) and cleans up. framed holds run and until for the newest frame in the page. `stub`, a function or a script, runs in every page before its own scripts. `files` maps extra paths
 *  to bodies. A full https address in it is answered as if it were online, a promise once it is there, and `web` lists every outside address the page asked for. */
export async function withPage(stub, work, files = {}) {
  const server = createServer((req, res) => {
    const path = new URL(req.url, "http://x").pathname, file = resolve(ROOT, "." + (path === "/" ? "/index.html" : path));
    if (files[path]) return res.writeHead(200, { "Content-Type": TYPES[extname(path)] || "application/octet-stream", ...files[path].headers }).end(files[path].body);
    if (!file.startsWith(ROOT + sep) || path === "/sw.js") return res.writeHead(404).end();
    try { const body = readFileSync(file); res.writeHead(200, { "Content-Type": TYPES[extname(file)] || "application/octet-stream" }).end(body); } catch { res.writeHead(404).end(); }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const origin = "http://localhost:" + server.address().port, profile = mkdtempSync(join(tmpdir(), "nanoodle-check-"));
  const proc = spawn(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", "--no-default-browser-check", "--password-store=basic", "--use-mock-keychain", "--window-size=1366,900", "--autoplay-policy=no-user-gesture-required", "--disable-features=IsolateSandboxedIframes",
    "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
  let socket;
  try {
    const port = await new Promise((yes, no) => {
      let log = ""; const timer = setTimeout(() => no(new Error("Chrome did not start")), 60000);
      proc.once("error", no); proc.once("exit", () => no(new Error("Chrome exited: " + log.slice(-500))));
      proc.stderr.on("data", (d) => { log += d; const m = log.match(/DevTools listening on ws:\/\/[^:]+:(\d+)/); if (m) { clearTimeout(timer); yes(m[1]); } });
    });
    socket = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page").webSocketDebuggerUrl);
    await new Promise((yes, no) => { socket.addEventListener("open", yes); socket.addEventListener("error", no); });
    let seq = 0, frames = []; const waiting = new Map(), web = [];
    const send = (method, params = {}) => new Promise((r) => { waiting.set(++seq, r); socket.send(JSON.stringify({ id: seq, method, params })); });
    socket.addEventListener("message", async (e) => {
      const m = JSON.parse(e.data);
      if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
      if (m.method === "Fetch.requestPaused") {
        const { requestId, request } = m.params; web.push(request.url); const file = await files[request.url];
        if (!file) return send("Fetch.failRequest", { requestId, errorReason: "NameNotResolved" });
        const headers = { "Content-Type": TYPES[extname(new URL(request.url).pathname)] || "application/octet-stream", ...file.headers };
        send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })), body: Buffer.from(file.body).toString("base64") });
      }
      if (m.method === "Runtime.executionContextCreated") frames.push(m.params.context.id);
      if (m.method === "Runtime.executionContextDestroyed") frames = frames.filter((id) => id !== m.params.executionContextId);
      if (m.method === "Runtime.executionContextsCleared") frames = [];
      if (m.method === "Page.javascriptDialogOpening") send("Page.handleJavaScriptDialog", { accept: true });   // the editor asks before it is left
    });
    const runIn = (frame) => async (expression) => {
      const { result: r, error } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true, ...(frame ? { contextId: frames.at(-1) } : {}) });
      if (error || r.exceptionDetails) throw new Error((error?.message || r.exceptionDetails.exception?.description || r.exceptionDetails.text) + "\n" + expression.slice(0, 400));
      return r.result.value;
    };
    const untilIn = (run) => async (expression, ms = 90000) => { for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 60))) if (await run(expression).catch(() => false)) return; throw new Error("Timed out: " + expression); };
    const run = runIn(false), until = untilIn(run), framed = { run: runIn(true), until: untilIn(runIn(true)) };
    await send("Runtime.enable"); await send("Page.enable"); await send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }] });
    await send("Emulation.setFocusEmulationEnabled", { enabled: true });   // full Chrome gives a page in the background no focus events
    await send("Page.addScriptToEvaluateOnNewDocument", { source: typeof stub === "function" ? `(${stub})();` : stub });
    // The editor fetches its first workflow. A check that puts its own on the canvas before that one arrives would lose it.
    // In editor checks "/" has always meant the canvas. The public root
    // now opens Apps on a fresh visit (covered by smoke-app-directory).
    const open = async (path, ready, ms) => { await send("Page.navigate", { url: origin + (path === "/" ? "/index.html" : path) }); await until(`(${ready}) && (typeof appWorkspaceReady === "undefined" || appWorkspaceReady)`, ms); };
    return await work({ run, until, open, origin, send, web, framed });
  } finally {
    socket?.close(); proc.kill("SIGKILL"); server.close();
    await new Promise((r) => proc.exitCode != null || proc.signalCode ? r() : proc.once("exit", r));
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

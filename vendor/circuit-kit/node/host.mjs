// The Node edition: files on disk, and a Chromium for what runs in a locked frame.
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connect, readAnswer } from "../engine/page/wire.mjs";
import * as supplier from "../engine/circuit-supplier.mjs";
import { withEngine } from "../engine/host.mjs";
import { launchBrowser, missingTool } from "./browser.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), ORIGIN = "https://kit.invalid", START_MS = 60000;
const MIME = { html: "text/html", js: "text/javascript", mjs: "text/javascript", wasm: "application/wasm" };
/** What the page around the frame may load. It holds no code of a model. */
const SERVED = { "/": Buffer.from("<!doctype html><title>kit</title>"), "/open.mjs": path.join(root, "engine/page/open.mjs"), ...Object.fromEntries(["frame.html", "manifold.wasm", ...["circuit", "case", "draw", "views"].map((kind) => `${kind}-page.js`)].map((name) => [`/${name}`, path.join(root, "web", name)])) };
export const NEEDS = { case: ["manifold.wasm"] }; // the files of a bundle, besides itself

/** Parts that were looked up before. Stock and prices are asked for again after a while (engine/circuit-parts.mjs). */
export const usualCache = () => process.env.NANOODLE_CIRCUIT_CACHE || path.join(process.env.XDG_CACHE_HOME || path.join(os.homedir(), ".cache"), "nanoodle-circuit-kit");

function folderStore(folder) {
  const fileOf = (kind, id) => path.join(folder, kind === "models" ? `model-${id}.obj` : `${createHash("sha256").update(id).digest("hex").slice(0, 24)}.json`);
  return {
    async get(kind, id) { try { return fs.readFileSync(fileOf(kind, id), "utf8"); } catch { return null; } },
    async set(kind, id, text) { const file = fileOf(kind, id), part = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}`; fs.mkdirSync(folder, { recursive: true }); fs.writeFileSync(part, text); fs.renameSync(part, file); },
  };
}

export function nodeHost({ cacheDir = usualCache() } = {}) {
  const browsers = {}; // code of a model never runs in the one that may draw in 3D
  const browserFor = (kind) => { const how = kind === "views" ? "draw3d" : "plain"; return (browsers[how] ||= launchBrowser({ draw3d: how === "draw3d" })); };
  const host = withEngine({
    version: JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).version,
    supplier,
    store: folderStore(cacheDir),
    text: async (name) => fs.readFileSync(path.join(root, "web", name), "utf8"),
    bytes: async (name) => new Uint8Array(fs.readFileSync(path.join(root, "web", name))),

    async ready(step) {
      for (const name of fs.existsSync(path.join(root, "web/engine.js")) ? [] : ["web/"]) throw Error(`${name} is missing. Run node scripts/build.mjs`);
      const browser = await browserFor(step === "case" ? "views" : "draw");
      if (step === "case" && !(await (await browser.newPage()).evaluate(() => !!document.createElement("canvas").getContext("webgl2")))) throw missingTool("this Chromium cannot draw in 3D (no WebGL), and a case is drawn in 3D. Set NANOODLE_CHROME to another one");
      return { download: 0 };
    },

    async page(kind, { answer = async () => { throw Error("nobody answers here"); } } = {}) {
      const context = await (await browserFor(kind)).newContext({ serviceWorkers: "block", acceptDownloads: false });
      const end = () => context.close().catch(() => {}); let lose; const lost = new Promise((ok) => { lose = ok; });
      try {
        await context.route("**/*", async (route) => {
          const { origin, pathname } = new URL(route.request().url()), f = origin === ORIGIN && Object.hasOwn(SERVED, pathname) ? SERVED[pathname] : null;
          try { await (f ? route.fulfill({ contentType: MIME[pathname.split(".")[1]] || "text/html", ...(typeof f === "string" ? { path: f } : { body: f }) }) : route.abort()); } catch { /* the page was closed meanwhile */ }
        });
        const page = await context.newPage(), port = { onmessage: null, postMessage: (data) => page.evaluate((d) => globalThis.toFrame(d), data).catch(() => {}) };
        page.on("crash", () => lose("the browser ran out of memory"));
        await page.exposeBinding("fromFrame", ({ frame }, data) => { if (frame === page.mainFrame()) port.onmessage?.({ data }); });
        const wire = connect(port, answer);
        await page.goto(ORIGIN + "/");
        await page.evaluate(async ({ kind, needs }) => {
          const { openFrame } = await import("/open.mjs"), load = async (name) => (await fetch(`/${name}`)).blob();
          const names = [`${kind}-page.js`, ...needs], [bundle, ...files] = await Promise.all(names.map(load));
          const open = await openFrame({ url: "/frame.html", bundle, files: Object.fromEntries(needs.map((name, i) => [name, files[i]])), inPage: kind === "draw" });
          globalThis.toFrame = (d) => open.port.postMessage(d); globalThis.saidInFrame = open.said;
          open.port.onmessage = ({ data }) => globalThis.fromFrame(data);
        }, { kind, needs: NEEDS[kind] || [] });
        let said = [], timer;
        await Promise.race([wire.ready, lost.then((why) => { throw Error(why); }), new Promise((_, no) => { timer = setTimeout(() => no(Error("the locked frame for the code did not start")), START_MS); })]).finally(() => clearTimeout(timer));
        return {
          lost,
          async call(name, ...args) { const text = await wire.call(name, args); said = await page.evaluate(() => globalThis.saidInFrame).catch(() => []); return readAnswer(text); },
          said: () => said, close: end,
        };
      } catch (e) { await end(); throw e; }
    },

    async close() { await Promise.all(Object.values(browsers).map((b) => b.then((v) => v.close()).catch(() => {}))); },
  });
  return host;
}

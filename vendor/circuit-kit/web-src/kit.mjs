/**
 * The circuit kit for a page:  import { ask } from "./kit.js";  const answer = await ask({ do: "circuit", code }, { signal });
 *
 * The same jobs and the same answers as the program kit.mjs. README.md describes them. This file is small, and the others stay where they are
 * until a job needs them. A contract needs all that the work after it needs: in between, somebody pays for a design.
 * They are an engine in a worker, and locked frames in which the code of a model runs. Nothing here runs such code.
 */
import { openFrame } from "../engine/page/open.mjs";

const LIMIT_MS = 300000; // for one job, when everything is loaded
const ALWAYS = ["engine.js", "frame.html"]; // opened by their address, not from here: only so do they get a policy of their own. Loading them first checks their version
const NEEDS = { circuit: ["circuit-page.js", "draw-page.js", "resvg.wasm", "manifold.wasm", "drawings.json", "CONTRACT-circuit.md"], case: ["case-page.js", "views-page.js", "manifold.wasm", "CONTRACT-case.md"] };
const OF_BUNDLE = { case: ["manifold.wasm"] }; // the files of a bundle, besides itself
const urlOf = (name) => new URL(`./${name}?v=${encodeURIComponent(FILES[name][1].slice(0, 12))}`, import.meta.url).href;

const loaded = new Map(); // name → Blob, for as long as the page is open
/** A file of this kit. Its hash has to be the one that this file was built with, so that no page mixes two versions. */
function load(name) {
  if (!loaded.has(name)) {
    const mine = (async () => {
      const gone = (why) => Error(`${name} of the circuit kit could not be loaded. Check the connection, or load the page again if it has been open for long${why}`), { subtle } = globalThis.crypto || {};
      // With integrity, a browser works out the hash on the thread of the page, and the editor stands still for a third of a second or more. This does not.
      let r, body; try { r = await fetch(urlOf(name), { credentials: "omit", ...(subtle ? {} : { integrity: `sha256-${FILES[name][1]}` }) }); body = r.ok && await r.blob(); } catch { throw gone(""); }
      if (!body) throw gone(` (${r.status})`);
      if (subtle && btoa(String.fromCharCode(...new Uint8Array(await subtle.digest("SHA-256", await body.arrayBuffer())))) !== FILES[name][1]) throw gone(" (it is another version)");
      return body;
    })();
    loaded.set(name, mine); mine.catch(() => loaded.delete(name));
  }
  return loaded.get(name);
}

/** Can this browser do it, and how many bytes come over the line before the first run? Nothing is loaded for this answer. */
function hello({ step }) {
  const no = (what) => { throw Object.assign(Error(what), { code: "missing-tool" }); };
  if (typeof Worker === "undefined" || typeof WebAssembly === "undefined" || typeof document === "undefined") no("this browser cannot run the circuit kit: it has no workers or no WebAssembly");
  if (step === "case") {
    const gl = document.createElement("canvas").getContext("webgl2"); gl?.getExtension("WEBGL_lose_context")?.loseContext();
    if (!gl) no("this browser cannot draw in 3D (no WebGL), and a case is drawn in 3D");
  }
  const names = [...new Set([...ALWAYS, ...(step === "case" ? NEEDS.case : step === "circuit" ? NEEDS.circuit : [...NEEDS.circuit, ...NEEDS.case])])];
  return { download: names.filter((name) => !loaded.has(name)).reduce((sum, name) => sum + FILES[name][0], 0) };
}
/** Some browsers have an OffscreenCanvas that draws no 3D, and older ones have none. Then the views are drawn in the document of the frame. */
function drawsInWorker() {
  const gl = typeof OffscreenCanvas === "undefined" ? null : new OffscreenCanvas(1, 1).getContext("webgl2"); gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return !!gl;
}
const errorOf = (e) => ({ code: e?.code || "failed", message: String(e?.message || e).slice(0, 2000) });

/**
 * job: as in README.md. signal: ends the job at once, wherever it is, and ask() then throws signal.reason.
 * → the answer. A job that goes wrong is an answer too: { api, version, error: { code, message } }
 */
export async function ask(job, { signal } = {}) {
  signal?.throwIfAborted();
  const first = { api: 1, version: VERSION }, frames = new Map(), end = new AbortController(); let engine, timer, stop, over = false, n = 0;
  if (job?.do === "hello") try { return { ...first, ...hello(job) }; } catch (e) { return { ...first, error: errorOf(e) }; }
  const stopped = new Promise((_, no) => { stop = () => no(signal.reason); signal?.addEventListener("abort", stop, { once: true }); }); stopped.catch(() => {});
  /** What the engine asks for, because it has no document: a file, a locked frame, what went wrong in that frame. */
  const serve = {
    file: async ({ file }) => ({ ok: await load(file) }),
    async open({ open: kind }) {
      const names = [`${kind}-page.js`, ...(OF_BUNDLE[kind] || [])], [bundle, ...rest] = await Promise.all(names.map(load));
      const inPage = kind === "draw" || (kind === "views" && !drawsInWorker());
      const frame = await openFrame({ url: urlOf("frame.html"), bundle, files: Object.fromEntries(names.slice(1).map((name, i) => [name, rest[i]])), inPage, signal: end.signal });
      if (over) { frame.close(); return {}; }
      frames.set(++n, frame); return { ok: { frame: n, port: frame.port }, along: [frame.port] };
    },
    said: async ({ said }) => ({ ok: frames.get(said)?.said || [] }),
  };
  try {
    const work = (async () => {
      const step = job?.do === "contract" ? (job.step === "case" ? "case" : "circuit") : job?.do;
      await Promise.all([...ALWAYS, ...(Object.hasOwn(NEEDS, step) ? NEEDS[step] : [])].map(load)); if (over) return null; // the time of the job starts when everything is here
      return new Promise((ok) => {
        timer = setTimeout(() => ok({ ...first, error: { code: "failed", message: `stopped: it took longer than ${LIMIT_MS / 1000} s` } }), LIMIT_MS);
        engine = new Worker(urlOf("engine.js"), { name: "circuit-kit" });
        engine.onerror = (e) => { e.preventDefault?.(); ok({ ...first, error: { code: "failed", message: `the engine of the circuit kit ${e.message ? `stopped: ${e.message}` : "could not be loaded"}`.slice(0, 2000) } }); };
        engine.onmessage = async ({ data }) => {
          if (data.done) return ok(data.done);
          if (data.close) { frames.get(data.close)?.close(); frames.delete(data.close); return; }
          const what = Object.keys(serve).find((k) => data[k] !== undefined); let said;
          try { said = await serve[what](data); } catch (e) { said = { error: String(e?.message || e) }; }
          if (!over) engine.postMessage({ id: data.id, ok: said.ok, error: said.error }, said.along || []);
        };
        engine.postMessage({ job, build: BUILD });
      });
    })();
    return await Promise.race([work, stopped]);
  } catch (e) {
    if (signal?.aborted) throw signal.reason;
    return { ...first, error: errorOf(e) };
  } finally {
    over = true; end.abort(); clearTimeout(timer); signal?.removeEventListener("abort", stop);
    engine?.terminate(); for (const frame of frames.values()) frame.close();
  }
}

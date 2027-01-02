// Runs the jobs of the circuit kit (../circuit-kit/web) for the editor and for the page around an app. Code that a model wrote
// runs in the kit's locked frame alone, and only data comes back. See "Where the code of the model runs" in the kit's README.
const KIT = new URL("../circuit-kit/web/kit.js", import.meta.url).href;
const MB = 1024 * 1024, text = (most) => (value) => typeof value === "string" && value.length <= most;
// The jobs a page may send and what each may hold. The request can come from an app that a stranger wrote.
const JOBS = {
  hello: { step: (value) => value === "circuit" || value === "case" },
  contract: { step: (value) => value === "circuit" || value === "case", circuit: text(4 * MB) },
  parts: { queries: (value) => Array.isArray(value) && value.length <= 8 && value.every(text(60)) },
  circuit: { code: text(MB) },
  case: { code: text(MB), circuit: text(4 * MB), mesh: (value) => text(80 * MB)(value) && value.startsWith("data:model/gltf-binary;base64,") },
};
export function cleanJob(job) {
  const name = job?.do, fields = typeof name === "string" && Object.hasOwn(JOBS, name) ? JOBS[name] : null;
  if (!fields) throw new Error("the circuit kit has no such job");
  const clean = { do: name };
  for (const [key, holds] of Object.entries(fields)) {
    if (job[key] === undefined) continue;
    if (!holds(job[key])) throw new Error(`the circuit kit takes no such ${key}`);
    clean[key] = job[key];
  }
  return clean;
}

let kit, tries = 0;
/** kit.js alone: 5 KB. What it loads later, it asks for by itself. */
function load() {
  // Some browsers remember a failed download, so another try needs another address.
  kit ??= import(KIT + (tries++ ? "?retry=" + Date.now() : "")).catch((error) => { kit = null; throw new Error("The circuit tools could not be loaded. Check the connection and run again.", { cause: error }); });
  return kit;
}

let last = Promise.resolve(); // one job takes over a GB of memory, so the next one waits
/**
 * @param {object} job see "The jobs" in the kit's README
 * @param {{ signal?: AbortSignal, onLoad?: (bytes: number) => void, pause?: () => () => void }} [how] onLoad: how many bytes the browser still has to load, then 0.
 *   pause: stops the clock of this job while it waits for another one, and returns what lets it go on
 */
export async function circuitKit(job, { signal, onLoad, pause } = {}) {
  const clean = cleanJob(job);
  signal?.throwIfAborted();
  const { ask } = await load();
  signal?.throwIfAborted();
  if (clean.do === "hello") return ask(clean, { signal });
  if (clean.do === "contract") {
    const { download = 0 } = await ask({ do: "hello", step: clean.step });
    if (download) onLoad?.(download);
  }
  const before = last;
  let done;
  last = new Promise((resolve) => { done = resolve; });
  const go = pause?.();
  try {
    await new Promise((resolve, reject) => {
      const stop = () => reject(signal.reason);
      if (signal?.aborted) return stop();
      signal?.addEventListener("abort", stop, { once: true });
      before.then(() => { signal?.removeEventListener("abort", stop); resolve(); });
    }).finally(() => go?.());
    const answer = await ask(clean, { signal });
    if (clean.do !== "parts" && !answer.error) onLoad?.(0); // a contract loads everything before it answers
    return answer;
  } finally { before.then(done); }
}

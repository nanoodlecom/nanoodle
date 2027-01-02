// The engine of the web edition. It runs in a worker of its own, one for each job, so the editor never waits for it and a stop ends it at once.
// kit.mjs is its other side: it loads the files and opens the locked frames, because a worker has no document.
import { answer, API } from "../engine/jobs.mjs";
import { connect, readAnswer } from "../engine/page/wire.mjs";
import { withEngine } from "../engine/host.mjs";
import { browserStore } from "./store.mjs";

const START_MS = 60000, waiting = new Map(); let n = 0;
const ask = (what) => new Promise((ok, no) => { const id = ++n; waiting.set(id, { ok, no }); postMessage({ id, ...what }); });
const file = (name) => ask({ file: name });

const host = withEngine({
  version: VERSION,
  store: browserStore(),
  text: async (name) => (await file(name)).text(),
  bytes: async (name) => new Uint8Array(await (await file(name)).arrayBuffer()),

  async page(kind, { answer: reply = async () => { throw Error("nobody answers here"); } } = {}) {
    const { frame, port } = await ask({ open: kind }), wire = connect(port, reply), close = async () => { port.close(); postMessage({ close: frame }); };
    let timer, said = [];
    try { await Promise.race([wire.ready, new Promise((_, no) => { timer = setTimeout(() => no(Error("the locked frame for the code did not start")), START_MS); })]); } catch (e) { close(); throw e; } finally { clearTimeout(timer); }
    return {
      lost: new Promise(() => {}), // a browser does not tell. The time for the code ends it
      async call(name, ...args) { const text = await wire.call(name, args); said = await ask({ said: frame }); return readAnswer(text); },
      said: () => said, close,
    };
  },
});

addEventListener("message", async ({ data }) => {
  if (data.job) {
    // The worker is opened by its address. After an update of the site, another engine answers there than the one that the page has checked.
    if (data.build !== BUILD) return postMessage({ done: { api: API, version: VERSION, error: { code: "failed", message: "the site has another version of the circuit kit than this page. Load the page again" } } });
    return postMessage({ done: await answer(data.job, host) });
  }
  const { ok, no } = waiting.get(data.id) || {}; waiting.delete(data.id);
  if (data.error) no?.(Error(data.error)); else ok?.(data.ok);
});

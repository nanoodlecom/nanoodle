// The inner side of the wire: a bundle in a locked frame, or in a worker of that frame, answers calls that come through a port.
// What comes back goes as JSON text, so that it is data and nothing else, whatever the code of a model left in this place.
const J = JSON.stringify.bind(JSON);
const refused = new Set();
export const refusedSoFar = () => [...refused].slice(0, 20);
addEventListener("securitypolicyviolation", (e) => { if (refused.size < 100) refused.add(String(e.blockedURI).slice(0, 200)); }); // an address that the code asked for

let post = null, files = {};
const questions = new Map(); let n = 0;
/** Ask whoever opened the frame, such as for an answer of the parts search. → its answer, null for a refusal, undefined for nothing there. Throws when it could not be asked. */
export const askOutside = (what) => new Promise((ok, no) => { const id = ++n; questions.set(id, { ok, no }); post({ ask: id, what }); });
/** A file that came along with the bundle, such as a .wasm. */
export const fileBytes = async (name) => new Uint8Array(await files[name].arrayBuffer());

export function serve(jobs) {
  const start = (port, along) => {
    post = port.postMessage.bind(port); files = along || {};
    port.onmessage = async ({ data }) => {
      if (data.answer !== undefined) { const q = questions.get(data.answer); questions.delete(data.answer); if (data.failed) q?.no(Error("not reached")); else q?.ok(data.body); return; }
      let out; try { out = { id: data.id, text: J({ ok: await jobs[data.name](...data.args) }) }; } catch (e) { out = { id: data.id, text: J({ error: String((e && e.message) || e).slice(0, 2000) }) }; }
      post(out);
    };
    post({ ready: true });
  };
  if (typeof document === "undefined") addEventListener("message", (e) => start(e.ports[0], e.data.files), { once: true });
  else globalThis.startBundle = start;
}

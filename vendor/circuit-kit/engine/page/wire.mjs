// The outer side of the wire between the engine and a bundle that runs in a locked frame. engine/page/serve.mjs is the inner side.

/**
 * answer(what): for the questions of the bundle. undefined: there is nothing. It throws when it does not know.
 * → { ready, call(name, args) → the answer as JSON text }
 */
export function connect(port, answer) {
  const waiting = new Map(); let n = 0, started; const ready = new Promise((ok) => { started = ok; });
  port.onmessage = async ({ data }) => {
    if (data.ready) return started();
    if (data.ask !== undefined) {
      let said; try { const body = await answer(data.what); said = body === undefined ? { nothing: true } : { body }; } catch { said = { failed: true }; }
      port.postMessage({ answer: data.ask, ...said }); return;
    }
    const done = waiting.get(data.id); waiting.delete(data.id); done?.(data.text);
  };
  return { ready, call: (name, args) => new Promise((ok) => { const id = ++n; waiting.set(id, ok); port.postMessage({ id, name, args }); }) };
}
/** What a bundle answered is data, or the words of an error. */
export function readAnswer(text) {
  const { ok, error } = JSON.parse(text);
  if (error !== undefined) throw Error(String(error));
  return ok;
}

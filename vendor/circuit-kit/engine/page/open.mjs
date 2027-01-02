// Opens a locked frame in a page and gives a bundle to it. Both editions do this: in the editor, and in the Chromium of the Node edition.
//
// The frame has sandbox="allow-scripts" and nothing more, so its origin is its own: no storage, no cookies, no page around it to touch.
// frame.html brings its own policy: no network at all. What it runs, it gets from here as a Blob, and it runs that in a worker of its own.
const START_MS = 60000;

/**
 * url: of frame.html. bundle: a Blob of JavaScript. files: name → Blob, what the bundle needs. inPage: for a bundle that needs a document. It never runs code of a model. signal: takes a frame away that is still opening.
 * → { port, said, close }. said: errors that nobody caught, in the words of the browser.
 */
export async function openFrame({ url, bundle, files = {}, inPage = false, signal }) {
  signal?.throwIfAborted();
  const frame = document.createElement("iframe"), said = [], { port1, port2 } = new MessageChannel(); let started, timer, give;
  frame.setAttribute("sandbox", "allow-scripts"); frame.setAttribute("aria-hidden", "true"); frame.tabIndex = -1; frame.referrerPolicy = "no-referrer";
  frame.style.cssText = "position:fixed;left:-20000px;top:0;width:1600px;height:1000px;border:0;pointer-events:none"; // off the screen and not hidden: words are measured in it
  const hear = (e) => { if (e.source !== frame.contentWindow) return; if (e.data?.frame === "started") started(); else if (e.data?.said && said.length < 20) said.push(String(e.data.said).slice(0, 500)); };
  const close = () => { clearTimeout(timer); removeEventListener("message", hear); port1.close(); frame.remove(); }; // the worker of the frame ends with it
  addEventListener("message", hear);
  try {
    await new Promise((ok, no) => {
      started = ok; give = () => no(signal.reason); signal?.addEventListener("abort", give, { once: true }); timer = setTimeout(() => no(Error("the locked frame for the code did not start")), START_MS);
      frame.onload = () => frame.contentWindow.postMessage({ bundle, files, inPage }, "*", [port2]); // "*": its origin has no name. Nothing in this is a secret
      frame.src = url; document.body.append(frame);
    });
  } catch (e) { close(); throw e; } finally { signal?.removeEventListener("abort", give); }
  clearTimeout(timer);
  return { port: port1, said, close };
}

// The script of web/frame.html. scripts/build.mjs puts it in there and writes its hash into the policy.
// It runs what it is given, so it has to be nobody: in a frame without the sandbox it would be the site itself, for whoever puts it into a page.
if (origin === "null") addEventListener("message", (e) => {
  if (e.source !== parent || !e.ports[0]) return;
  const { bundle, files, inPage } = e.data, tell = (m) => parent.postMessage(m, "*"), url = URL.createObjectURL(bundle);
  const words = (x) => tell({ said: String(x.message || "the code could not be loaded") });
  if (inPage) {
    addEventListener("error", words);
    const script = document.createElement("script"); script.src = url;
    script.onload = () => { globalThis.startBundle(e.ports[0], files); tell({ frame: "started" }); };
    document.head.append(script); return;
  }
  const worker = new Worker(url);
  worker.onerror = words;
  worker.postMessage({ files }, [e.ports[0]]);
  tell({ frame: "started" });
}, { once: true });

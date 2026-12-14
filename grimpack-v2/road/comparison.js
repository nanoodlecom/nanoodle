/* Share one cancellable comparison between the spectator and the
   post-run fork table. Do not let a late worker result enter a new day. */
window.RoadComparison = function (job, receive, fail) {
  "use strict";
  const pending = new Set(job.indices);
  const pool = [];
  let disposed = false,
    local = false,
    frame;
  function terminate() {
    for (const worker of pool) {
      worker.onerror = (e) => e.preventDefault();
      worker.onmessage = null;
      worker.terminate();
    }
    pool.length = 0;
  }
  function cancel() {
    disposed = true;
    if (frame != null) cancelAnimationFrame(frame);
    terminate();
  }
  function accept(update) {
    if (disposed || !pending.has(update.index)) return;
    if (update.result) pending.delete(update.index);
    receive(update);
    if (!pending.size) cancel();
  }
  // Files and pages with disabled workers still work in short slices.
  // Restart only unfinished branches if importScripts was blocked.
  function fallback() {
    if (disposed || local) return;
    local = true;
    terminate();
    const steps = RoadWitness.batch({ ...job, indices: [...pending] });
    function slice() {
      if (disposed) return;
      if (!document.hidden) {
        try {
          const t = performance.now();
          do {
            const next = RoadNets.withObserver(null, () => steps.next());
            if (next.done) return;
            accept(next.value);
            if (disposed) return;
          } while (performance.now() - t < 12);
        } catch (e) {
          cancel();
          fail(e);
          return;
        }
      }
      frame = requestAnimationFrame(slice);
    }
    frame = requestAnimationFrame(slice);
  }
  if (pending.size) {
    if (location.protocol === "file:" || !window.Worker) fallback();
    else
      try {
        const count = Math.min(pending.size, navigator.hardwareConcurrency >= 6 ? 2 : 1);
        for (let i = 0; i < count; i++) {
          const worker = new Worker(new URL("road/run-trials.js?v=25.1.1", document.baseURI));
          pool.push(worker);
          worker.onerror = (e) => {
            e.preventDefault();
            if (!disposed && !local && pool.includes(worker)) fallback();
          };
          worker.onmessage = (e) => {
            if (!local) accept(e.data);
          };
          worker.postMessage({ ...job, indices: job.indices.filter((_, j) => j % count === i) });
        }
      } catch {
        fallback();
      }
  }
  return cancel;
};

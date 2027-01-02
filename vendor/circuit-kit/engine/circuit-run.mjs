// Runs circuit code in a locked place that can reach nothing but the parts search, and that only through the engine.

/**
 * wires: false leaves the routing out. router: another one than the usual. signal: ends the run at once, for a router that nobody waits for any more.
 * timeoutMs: for the code. The time in which it waits for an answer of the parts search does not count: patienceMs is for that,
 * and when it is over this throws, because the code is not at fault. → what the code made: { stage, error?, circuitJson?, plugIn?, logs, times, refused }
 */
export async function runCircuit(host, code, { parts, router = null, wires = true, timeoutMs = 60000, patienceMs = 120000, signal }) {
  let timer, ended = null, asking = 0, waited = 0; // asking: questions without an answer
  const none = { logs: [], times: {}, refused: [] };
  const page = await host.page("circuit", { answer: async (url) => {
    asking++;
    try { return await parts.answerPage(String(url)); } finally { asking--; }
  } });
  try {
    const out = await Promise.race([
      page.call("runCircuit", code, { router, wires }),
      page.lost.then((why) => ({ ...none, stage: "crash", error: why })),
      new Promise((ok) => { if (signal) { ended = () => ok({ ...none, stage: "stopped", error: "stopped" }); signal.addEventListener("abort", ended, { once: true }); if (signal.aborted) ended(); } }),
      new Promise((ok, no) => {
        let used = 0, last = performance.now();
        timer = setInterval(() => {
          const now = performance.now(), by = now - last; last = now;
          if (asking) waited += by; else used += by;
          if (waited > patienceMs) no(Error("the parts search was too slow. What it answered is kept, so the next try takes less time"));
          if (used > timeoutMs) ok({ ...none, stage: "timeout", error: `not finished after ${Math.round(timeoutMs / 1000)} s` });
        }, 100);
      }),
    ]);
    return { ...out, logs: [...(out.logs || []), ...page.said().map((c) => "page: " + c)] };
  } finally {
    clearInterval(timer);
    if (ended) signal.removeEventListener("abort", ended);
    await page.close();
  }
}

// Runs case code in a locked place that has the kit and nothing else. Only numbers and names come back, and they are checked again here.

/** → { stage: "done"|"run"|"shape"|"timeout"|"crash", error?, parts?, boardAt?, onPurpose?, logs, refused } */
export async function runCase(host, code, board, { timeoutMs = 30000 } = {}) {
  const page = await host.page("case"), none = { logs: [], refused: [] }; let timer;
  try {
    return await Promise.race([
      page.call("runCase", code, board).catch((e) => ({ ...none, stage: "crash", error: String(e.message || e).slice(0, 200) })),
      page.lost.then((why) => ({ ...none, stage: "crash", error: why })),
      new Promise((ok) => { timer = setTimeout(() => ok({ ...none, stage: "timeout", error: `the code was still running after ${Math.round(timeoutMs / 1000)} s. Look for an endless loop, or build with fewer pieces` }), timeoutMs); }),
    ]);
  } finally { clearTimeout(timer); await page.close(); }
}

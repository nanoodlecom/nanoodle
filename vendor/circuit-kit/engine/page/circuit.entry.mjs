// Runs in a worker inside a locked frame. Bundled by scripts/build.mjs into web/circuit-page.js.
// It only turns circuit code into Circuit JSON. Everything that judges the result runs outside, on that JSON,
// so circuit code cannot change the verdict.
import { CircuitRunner, getPlatformConfig } from "@tscircuit/eval";
import { askOutside, refusedSoFar, serve } from "./serve.mjs";

const SEARCH = "https://jlcsearch.tscircuit.com";
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

// The frame has no network. It asks outside, where questions to the parts search are answered and nothing else.
// Footprints come under the same address as /footprint/C123: one of our own, ready to use, or the record of the supplier, which the library reads.
const footprintAnswer = async (c) => (await askOutside(`${SEARCH}/footprint/${c}`)) ?? null;
const lastPart = new Map(); // component uuid → C number
async function partsFetch(input, init) {
  const url = typeof input === "string" ? input : input.url || String(input);
  if (url.startsWith(SEARCH + "/")) { const body = await askOutside(url); return body == null ? json({}, 404) : json(body); }
  if (url === "https://easyeda.com/api/components/search") {
    const c = /[?&]wd=(C\d+)/i.exec("?" + (init?.body || ""))?.[1]?.toUpperCase();
    const result = c && (await footprintAnswer(c));
    if (!result) return json({ success: true, result: { lists: { lcsc: [] } } });
    lastPart.set(result.uuid, c);
    return json({ success: true, result: { lists: { lcsc: [{ uuid: result.uuid, lcsc: { number: c } }] } } });
  }
  const uuid = /^https:\/\/easyeda\.com\/api\/components\/([0-9a-f]+)/.exec(url)?.[1];
  if (uuid && lastPart.has(uuid)) return json({ success: true, result: await footprintAnswer(lastPart.get(uuid)) });
  return json({}, 404);
}

const searchParts = async (q) => {
  return (await askOutside(`${SEARCH}/api/search?${new URLSearchParams({ q, limit: "10", full: "true" })}`))?.components || [];
};

function platform(wires) {
  const usual = getPlatformConfig({ platformFetch: partsFetch }, { partsEngineOptions: {} }), stock = usual.partsEngine;
  const partsEngine = {
    async findPart(q) {
      const s = q.sourceComponent;
      // Value and package say everything about a resistor or a small capacitor. For any other kind of part
      // the library would take the first thing in that package, so there a number or an exact name is required.
      const mpn = s.manufacturer_part_number?.trim();
      if (mpn) {
        const hits = (await searchParts(mpn)).filter((p) => String(p.mfr).toLowerCase() === mpn.toLowerCase() && p.stock > 0);
        hits.sort((a, b) => Number(b.is_basic) - Number(a.is_basic) || b.stock - a.stock);
        return hits.length ? { jlcpcb: hits.slice(0, 3).map((p) => `C${p.lcsc}`) } : {};
      }
      if (s.ftype === "simple_resistor" || s.ftype === "simple_capacitor") return stock.findPart(q);
      return {};
    },
  };
  return {
    partsEngine,
    footprintLibraryMap: { jlcpcb: async (name) => { // footprint="jlcpcb:C123"
      const { own } = (await footprintAnswer(`C${String(name).trim().replace(/^C/i, "")}`)) || {};
      return own ? { footprintCircuitJson: own } : usual.footprintLibraryMap.jlcpcb(name);
    } },
    drcChecksDisabled: true, // the rules are checked outside, on the finished JSON
    routingDisabled: !wires, // everything but the copper, in a few seconds
  };
}

/** wires: false leaves the copper out. router: another one than the usual, unless the code chose one. */
async function runCircuit(code, { router = null, wires = true } = {}) {
  const logs = [];
  for (const k of ["log", "warn", "error"]) console[k] = (...a) => { if (logs.length < 200) logs.push(`${k}: ${a.map((x) => (x instanceof Error ? x.message : typeof x === "string" ? x : JSON.stringify(x) ?? String(x))).join(" ").slice(0, 400)}`); };
  const times = {};
  const mark = (k, t) => (times[k] = Math.round(performance.now() - t));
  const runner = new CircuitRunner({ disableCdnLoading: true, platform: platform(wires) });
  let t = performance.now();
  try {
    await runner.executeWithFsMap({
      entrypoint: "entry.tsx",
      fsMap: {
        "entry.tsx": `import { cloneElement } from "react"; import * as M from "./design"; const get = (k) => (Object.keys(M).includes(k) ? M[k] : undefined); globalThis.__plugIn = get("plugIn"); globalThis.__ratings = get("ratings"); const X = get("default"); if (!X) throw new Error("The code must have a default export: export default () => (<board ...>...</board>)"); 
          let board = typeof X === "function" ? X({}) : X;
          const router = ${JSON.stringify(router)};
          for (let i = 0; router && i < 5 && typeof board?.type === "function"; i++) { try { board = board.type(board.props); } catch { break; } } // a board inside a component of its own
          circuit.add(router && board?.type === "board" && !board.props.autorouterVersion && !board.props.autorouter ? cloneElement(board, { autorouterVersion: router }) : board)`,
        "design.tsx": code,
      },
    });
  } catch (e) {
    return { stage: "compile", error: String(e?.message || e), logs, times, refused: refusedSoFar() };
  }
  mark("compile", t);
  t = performance.now();
  try {
    await runner.renderUntilSettled();
  } catch (e) {
    return { stage: "render", error: String(e?.message || e), logs, times, refused: refusedSoFar() };
  }
  mark("render", t);
  const plugIn = globalThis.__plugIn === undefined ? null : JSON.parse(JSON.stringify(globalThis.__plugIn));
  const ratings = globalThis.__ratings === undefined ? null : JSON.parse(JSON.stringify(globalThis.__ratings));
  return { stage: "done", circuitJson: JSON.parse(JSON.stringify(await runner.getCircuitJson())), plugIn, ratings, logs, times, refused: refusedSoFar() };
}
serve({ runCircuit });

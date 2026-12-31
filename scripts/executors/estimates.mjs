// Price forecasts are library APIs. Rust has no estimator. Never synthesize
// a Rust price or compare an estimate to a receipt from a paid request.
import { accessSync, constants, existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";
import { execute, json } from "./commands.mjs";
import { caseDigest } from "./inventory.mjs";

const outputs = { upload: "image", vupload: "video", aupload: "audio", mupload: "model", text: "text", choice: "text" };

// See conformance/README.md, Prices. Model the intermediate nodes too.
// The target v can be downstream of a costed step, so don't use the total.
function fixture({ type, fields, wires, usd, basis }, kind, model, id) {
  const nodes = [], links = [], catalogs = { image: [] };
  function inputs(wires, to) {
    for (const [port, value] of Object.entries(wires ?? {})) {
      const wire = typeof value === "string" ? { type: value, fields: { optional: true } } : value;
      const id = to + "-" + port;
      nodes.push({ id, type: wire.type, fields: wire.fields });
      links.push({ id: "l-" + id, from: { node: id, port: wire.output ?? outputs[wire.type] }, to: { node: to, port } });
      if (wire.row) catalogs.image.push(wire.row);
      inputs(wire.wires, id);
    }
  }
  inputs(wires, "v");
  nodes.push({ id: "v", type, fields });
  (catalogs[kind] ??= []).unshift(model);
  if (!(usd === null && basis === null) &&
      !(Number.isFinite(usd) && usd >= 0 && ["guess", "catalog"].includes(basis))) {
    throw new Error("Malformed expected price for " + id);
  }
  return { id, graph: { nodes, links }, catalogs, expected: { usd, basis } };
}

export function estimateCases(js) {
  const dir = join(js, "conformance/estimates"), groups = new Map(), cases = [];
  for (const file of readdirSync(dir).filter(f => f.endsWith(".json")).sort()) {
    const kind = file.slice(0, -5);
    const entries = json(join(dir, file));
    if (!Array.isArray(entries) || !entries.length) throw new Error("Empty estimate table " + file);
    for (const entry of entries) {
      const id = kind + "/" + entry.name;
      if (!entry.name || groups.has(id) || !Array.isArray(entry.steps) || !entry.steps.length) {
        throw new Error("Empty or duplicate price case " + id);
      }
      const steps = entry.steps.map(({ note, ...step }) => step);
      groups.set(id, caseDigest({ model: entry.model, steps }));
      steps.forEach((step, i) => cases.push(fixture(step, kind, entry.model, id + "#" + (i + 1))));
    }
  }
  if (!cases.length) throw new Error("No conformance estimates found");
  return { cases, groups: Object.fromEntries(groups) };
}

function installed(name) {
  for (const directory of process.env.PATH.split(delimiter)) {
    const path = resolve(directory, name);
    try {
      accessSync(path, constants.X_OK);
      if (statSync(path).isFile()) return realpathSync(path);
    } catch { /* keep looking on PATH */ }
  }
  throw new Error("No executable on PATH for " + name);
}

function command(name, dirs, jobs, packages) {
  const script = extension => fileURLToPath(new URL("./estimate." + extension, import.meta.url));
  if (name === "js") {
    const exe = packages ? installed("nanoodle") : "";
    const root = exe ? dirname(dirname(exe)) : dirs.js;
    return [process.execPath, script("mjs"), jobs, root, exe];
  }
  const exe = packages ? installed("nanoodle-py") : "";
  const python = exe && join(dirname(exe), "python3");
  return [python && existsSync(python) ? python : "python3", "-I", "-B", script("py"), jobs,
    exe ? "" : join(dirs.py, "src"), exe];
}

// One invocation per SDK. Deduplicate the provider catalog across the matrix.
// Neither the expected results nor the caller's credentials go to the probes.
function writeJobs(temp, cases) {
  const catalogs = [], models = new Map();
  const graphs = cases.map(({ graph, model, catalogs: rows }) => {
    if (!model) return [graph, catalogs.push(rows) - 1];
    if (!models.has(model)) models.set(model, catalogs.push({ video: [model] }) - 1);
    return [graph, models.get(model)];
  });
  const file = join(temp, "price-graphs.json");
  writeFileSync(file, JSON.stringify({ graphs, catalogs }), { flag: "wx", mode: 0o600 });
  return file;
}

// Run the actual node quote functions, including source lookup and choice of
// job, in the selected editor and player. Only stub catalog access and the DOM.
export async function pagePrices(root, page, cases) {
  const app = page === "player";
  const text = readFileSync(join(root, app ? "play.html" : "index.html"), "utf8");
  const start = text.indexOf("const EST = {");
  const end = text.indexOf(app ? "let _runCostToken =" : "const fmtUsd =", start);
  if (start < 0 || end < 0) throw new Error("Missing price functions in " + page);
  const { videoRuleConstants } = await import(pathToFileURL(join(root, "scripts/lib/editor-vm.mjs")));
  let entry;
  const graph = { byId: id => graph.nodes.find(n => n.id === id) };
  const context = {
    graph, STATE: { graph }, byId: graph.byId, t: s => s,
    NODE_TYPES: { vedit: { modelKind: "video", modelFilter: "v2v" } },
    SETTING_MODEL_KIND: { vedit: "video" }, selOpts: () => [],
    catItem: kind => kind === "video" ? entry : null, videoEntry: () => entry, rawCatItem: () => entry,
  };
  const name = app ? "nodeUnitUsdPlay" : "nodeUnitUsd";
  const { price, lengths } = runInNewContext(videoRuleConstants + text.slice(start, end) +
    "\n;({ price: " + name + ", lengths: INPUT_VIDEO_SECS })", context, { timeout: 5000 });
  const results = [];
  for (const row of cases) {
    const { model } = row;
    if (entry?.id !== model.id) {
      entry = { ...model, params: model.supported_parameters.parameters, defaults: model.supported_parameters.defaults || {} };
    }
    Object.assign(graph, row.graph);
    // The URL is a label. Mark it as already inspected so the pages never
    // try loading media to discover a duration on their own.
    lengths.set(graph.byId("clip").fields.video, null);
    try {
      results.push({ usd: await price(graph.byId("v")) });
    } catch (error) {
      throw new Error(row.id + " " + error.message);
    }
  }
  return results;
}

// Never coerce null, false or a numeric string to zero. Check each surface
// against the independent expectation even when every result is identical.
export function checkPrices(name, cases, results, check) {
  const library = name === "js" || name === "py";
  const counts = { pass: 0, fail: 0 };
  check(name + ".count", cases.length, results.length);
  cases.forEach(({ id, expected }, index) => {
    const actual = results[index];
    const amount = expected.usd === null ? actual?.usd === null :
      Number.isFinite(actual?.usd) && Math.abs(actual.usd - expected.usd) < 1e-9;
    if (!amount || (library && expected.basis !== actual?.basis) || actual?.error) {
      counts.fail++;
      // In particular JSON.stringify(NaN) is null, which could make a
      // rejected amount look like an expected unpriced result in the report.
      const found = typeof actual?.usd === "number" && !Number.isFinite(actual.usd)
        ? { ...actual, usd: String(actual.usd) } : actual;
      check(name + "." + id, library ? expected : { usd: expected.usd }, found);
    } else counts.pass++;
  });
  return counts;
}

export async function verifyEstimates({ root, dirs, temp, versions, installed, fixtures, video }, check) {
  const all = fixtures.concat(video);
  const jobs = writeJobs(temp, all);
  const env = { PATH: process.env.PATH, HOME: temp, TMPDIR: temp, LANG: "C.UTF-8", NO_COLOR: "1" };
  const result = { shared: fixtures.length, sourceVideo: video.length, surfaces: {} };
  for (const name of ["js", "py", "editor", "player"]) {
    const library = name === "js" || name === "py", cases = library ? all : video;
    try {
      let prices;
      if (library) {
        const { stdout } = await execute(command(name, dirs, jobs, installed), temp, env);
        const response = JSON.parse(stdout);
        check(name + ".version", versions[name], response.version);
        prices = response.results;
      } else prices = await pagePrices(root, name, video);
      result.surfaces[name] = checkPrices(name, cases, prices, check);
    } catch (error) {
      check(name + ".probe", "all price cases completed", error.message);
      result.surfaces[name] = { pass: 0, fail: cases.length };
    }
  }
  return result;
}

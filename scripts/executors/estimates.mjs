// Price forecasts are library APIs. Rust has no estimator. Never synthesize
// a Rust price or compare an estimate to a receipt from a paid request.
import { accessSync, constants, existsSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { editorForSite } from "../lib/editor-runtime.mjs";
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

// Deduplicate the provider catalog within each batch.
// Neither the expected results nor the caller's credentials go to the probes.
function writeJobs(temp, cases, start) {
  const catalogs = [], models = new Map();
  const graphs = cases.map(({ graph, model, catalogs: rows, chars }) => {
    if (!model) return [graph, catalogs.push(rows) - 1, chars];
    if (!models.has(model)) models.set(model, catalogs.push({ video: [model] }) - 1);
    return [graph, models.get(model), null];
  });
  const file = join(temp, "price-graphs-" + start + ".json");
  writeFileSync(file, JSON.stringify({ graphs, catalogs }), { flag: "wx", mode: 0o600 });
  return file;
}

// Use the handwritten functions from each page, outside its main pricing
// block. Include the actual normalizer and splitter rather than replacing
// them with test doubles. The player also embeds a separate SDK earlier.
function audioHelpers(rules, player) {
  const functions = ["musicSeconds", "transcriptParts", "transcriptForecast", "soundFacts", "transcriptUsd", "transcriptAcceptsLink", "qwenAsrLimits"];
  const values = ["speaksInParts", "inputLink", "UPLOAD_SOUND_MAX", "HEARS_OGG", "ONLY_LISTED", "SOUND_FACTS", "QWEN_ASR"];
  if (!player) {
    functions.push("normAudio", "audioPriceLabel", "voiceSampleSpec", "speechCap");
    values.push("SONG_SPLITTER", "VIDEO_SOUND_MODEL", "VOICE_SAMPLES");
  }
  return [
    ...functions.map(name => rules.match(new RegExp("^( *)function " + name + "\\([^\\n]*\\{[\\s\\S]*?^\\1\\}", "m"))?.[0]),
    ...values.map(name => rules.match(new RegExp("^ *const " + name + " = .+$", "m"))?.[0]),
  ];
}

// Run the actual node quote functions, including source lookup and choice of
// job, in the selected editor and player. Only stub catalog access and the DOM.
export async function pagePrices(root, page, cases) {
  const app = page === "player";
  const text = readFileSync(join(root, app ? "play.html" : "index.html"), "utf8");
  const start = text.indexOf("const EST = {");
  const end = text.indexOf(app ? "let _runCostToken =" : "const fmtUsd =", start);
  if (start < 0 || end < 0) throw new Error("Missing price functions in " + page);
  const { videoRuleConstants } = editorForSite(root);
  let entry, kind, requested, videoRow;
  function lookup(family, id) {
    if (family !== kind || !entry?.id || id !== entry.id) throw new Error("Unexpected price catalog lookup");
    requested = true;
    return entry;
  }
  const graph = { byId: id => graph.nodes.find(n => n.id === id) };
  const context = {
    graph, STATE: { graph }, byId: graph.byId, t: s => s, TextEncoder, URL,
    OPUS_WORKS: false, learnedCaps: {}, refreshRunEstimate() {}, refreshRunCost() {},
    NODE_TYPES: { vedit: { modelKind: "video", modelFilter: "v2v" },
      tvideo: { modelKind: "video", modelFilter: "t2v" }, ivideo: { modelKind: "video", modelFilter: "i2v" },
      lipsync: { modelKind: "video", modelFilter: "avatar" },
      tts: { modelKind: "audio", modelFilter: "tts" }, transcribe: { modelKind: "audio", modelFilter: "stt" },
      llm: { modelKind: "chat" }, decide: { modelKind: "decision" } },
    SETTING_MODEL_KIND: { tts: "audio", transcribe: "audio", vedit: "video", tvideo: "video", ivideo: "video",
      lipsync: "video", llm: "chat", decide: "decision" },
    catalogs: { get video() { return [lookup("video", entry?.id)]; } },
    loadCatalogRaw: family => [lookup(family, entry?.id)],
    catItem: lookup, rawCatItem: lookup, openedLink: () => "",
  };
  const name = app ? "nodeUnitUsdPlay" : "nodeUnitUsd";
  // The editor normalizes the raw entry first. Missing tier fields in the
  // normalizer must be observable even when the quote function is correct.
  const rules = app ? text.slice(end) : text;
  const withAudio = cases.some(row => row.catalogs?.audio);
  const helpers = [
    // A wire on modelOpts.<name> takes precedence over a whole JSON
    // settings wire. Use the real controls to resolve the active value.
    ...(app ? [
      rules.match(/^  var DIM_TIER_PX = [\s\S]*?^  function sizeInShape\([^\n]*\{[\s\S]*?^  \}/m)?.[0],
      rules.match(/^  function rangeDurOpts\([\s\S]*?^  function shapeChoices\([^\n]*\{[\s\S]*?^  \}/m)?.[0],
      rules.match(/^  function dimOptionsFromItem\([\s\S]*?^  \}/m)?.[0],
      rules.match(/^  async function settingKitPlay\([\s\S]*?^  \}/m)?.[0],
    ] : [
      rules.match(/^const SIZES = .+$/m)?.[0],
      rules.match(/^const SIZE_FALLBACK += [\s\S]*?^function dimDefs\([^\n]*\{[\s\S]*?^\}/m)?.[0],
    ]),
    // The actual URL check is part of the charge calculation for saved
    // reference images and clips. No fetch or media element is available here.
    rules.match(/^( *)function publicLink\(value\)\{[\s\S]*?^\1\}/m)?.[0],
    rules.match(/^ *const portIdx = .+$/m)?.[0],
    app ? rules.match(/^  function optNode\(n\).+$/m)?.[0] : rules.match(/^const optNode = .+$/m)?.[0],
    app ? rules.match(/^  function videoEntry\(m\)\{[\s\S]*?^  \}/m)?.[0]
      : rules.match(/^function normVideo\(m\)\{[\s\S]*?^\}/m)?.[0],
    rules.match(/^( *)function avatarAudioMax\(m\)\{[\s\S]*?^\1\}/m)?.[0],
    rules.match(/^( *)function avatarAudioEstSeconds\(src, srcText, measuredSecs\)\{[\s\S]*?^\1\}/m)?.[0],
    rules.match(/^( *)function avatarClampSecs\(model, secs, pricing\)\{[\s\S]*?^\1\}/m)?.[0],
    rules.match(/^( *)function llmOpts\(n\)\{[\s\S]*?^\1\}/m)?.[0],
    rules.match(/^ *const IMG_PORT_RE = .+$/m)?.[0],
    rules.match(/^ *var DECIDE_DEFAULT_MODEL = .+$/m)?.[0],
    rules.match(/^ *function decideModelId\(id\).+$/m)?.[0],
    rules.match(/^ *function decideMode\(f\).+$/m)?.[0],
  ];
  if (!app) helpers.push(rules.match(/^function normDecision\(m\)\{[\s\S]*?^\}/m)?.[0],
    rules.match(/^function normChat\(m\)\{[\s\S]*?^\}/m)?.[0]);
  if (withAudio) helpers.push(...audioHelpers(rules, app));
  if (helpers.some(fn => !fn)) throw new Error("Missing pricing dependency in " + page);
  const normalizers = app ? "null" : "{ video: normVideo, chat: normChat, decision: normDecision" + (withAudio ? ", audio: normAudio" : "") + " }";
  const code = [videoRuleConstants, ...helpers, text.slice(start, end)].join("\n");
  const { price, lengths, audio, facts, normalize } = runInNewContext(code +
    "\n;({ price: " + name + ", lengths: INPUT_VIDEO_SECS, normalize: " + normalizers +
    ", facts: typeof SOUND_FACTS === 'undefined' ? null : SOUND_FACTS" +
    ", audio: typeof AVATAR_AUDIO_SECS === 'undefined' ? null : AVATAR_AUDIO_SECS })", context, { timeout: 5000 });
  const results = [];
  for (const row of cases) {
    const { model } = row;
    Object.assign(graph, row.graph);
    requested = false;
    kind = model ? "video" : row.catalogs.audio ? "audio" : row.catalogs.chat ? "chat" : "decision";
    try {
      if (model) {
        if (videoRow !== model) {
          entry = app ? model : normalize.video(model);
          videoRow = model;
        }
        // Mark the label as inspected so the pages never load media.
        if (Object.hasOwn(row, "audioSeconds")) {
          for (const [id, seconds] of [["voice", row.audioSeconds], ["other", row.audio2Seconds]]) {
            const fields = graph.byId(id)?.fields;
            const url = fields?.audio ?? fields?.text ?? fields?.selected;
            if (!url) continue;
            if (seconds == null) audio?.delete(url);
            else audio?.set(url, seconds);
          }
        } else {
          if (row.measured) graph.nodes = graph.nodes.map(node => Object.hasOwn(row.measured, node.id)
            ? { ...node, fields: { ...node.fields, duration: 5 } } : node);
          for (const node of graph.nodes) if (node.type === "vupload") {
            lengths.set(node.fields.video, row.measured?.[node.id] ?? null);
          }
        }
      } else {
        videoRow = null;
        const node = graph.byId("v");
        const raw = row.catalogs[kind][0];
        entry = app ? raw : normalize[kind](raw);
        if (kind === "audio") {
          // Inject only the browser's measurement. Both pages still look up
          // the wire, choose a transport, plan parts and compute the price.
          if (row.recording) facts.set(graph.byId("source").fields.audio, row.recording);
        } else {
          const field = node.type === "decide" ? "question" : "prompt";
          const fields = { ...node.fields, [field]: "x".repeat(row.chars) };
          graph.nodes = graph.nodes.map(n => n === node ? { ...node, fields } : n);
        }
      }
      const usd = await price(graph.byId("v"));
      if (!requested) throw new Error("Missing price catalog lookup");
      results.push({ usd });
    } catch (error) {
      // A bad model must not erase the evidence for the rest of a batch.
      // checkPrices records the surface and exact case ID for this error.
      results.push({ error: error?.message || "quote failed" });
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

export async function verifyEstimates({ root, dirs, temp, versions, installed, fixtures, video, chat, decision, audio = [] }, check, run = execute) {
  const pages = video.concat(chat, decision, audio), all = fixtures.concat(pages);
  const env = { PATH: process.env.PATH, HOME: temp, TMPDIR: temp, LANG: "C.UTF-8", NO_COLOR: "1" };
  const result = { shared: fixtures.length, sourceVideo: video.length, chat: chat.length, decision: decision.length, audio: audio.length, surfaces: {} };
  // A single process can time out on a busy machine with 40,000+ graphs.
  // Keep the command deadline and check later batches even after a failure.
  const size = 8192;
  result.surfaces.js = { pass: 0, fail: 0 };
  result.surfaces.py = { pass: 0, fail: 0 };
  for (let start = 0; start < all.length; start += size) {
    const cases = all.slice(start, start + size), jobs = writeJobs(temp, cases, start);
    for (const name of ["js", "py"]) {
      const total = result.surfaces[name], batch = name + ".batch[" + start + "]";
      let response;
      try {
        const { stdout } = await run(command(name, dirs, jobs, installed), temp, env);
        response = JSON.parse(stdout);
      } catch (error) {
        check(batch + ".probe", "complete " + cases[0].id + " through " + cases.at(-1).id, error.message);
        total.fail += cases.length;
        continue;
      }
      check(batch + ".version", versions[name], response?.version);
      const count = Array.isArray(response?.results) ? response.results.length : null;
      if (count !== cases.length) {
        check(batch + ".count", cases.length, count);
        total.fail += cases.length;
        continue;
      }
      const { pass, fail } = checkPrices(name, cases, response.results, check);
      total.pass += pass;
      total.fail += fail;
    }
  }
  for (const name of ["editor", "player"]) {
    try {
      result.surfaces[name] = checkPrices(name, pages, await pagePrices(root, name, pages), check);
    } catch (error) {
      check(name + ".probe", "all price cases completed", error.message);
      result.surfaces[name] = { pass: 0, fail: pages.length };
    }
  }
  return result;
}

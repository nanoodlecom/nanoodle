// Inspect the real cards in a fresh profile. Only run the local Text → Split → Join example.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "../play-engine.mjs";
import { directoryProbes, starterProbe } from "./apps.mjs";
import { video } from "./catalog.mjs";
import { editableControls, wireEffects } from "./inspect.mjs";
import { inspectLibrary, libraryPages } from "./library.mjs";
import { checkEditorLinks } from "./shares.mjs";
import { renderLabels, surveys } from "./surveys.mjs";
import { playWorkflow, readWorkflow } from "./workflow.mjs";

// The runtime reads several setting tables from the preceding script. Load
// that exact bundle first in the same offline VM, as a saved player does.
function exportedPlayer(root, loadEngine, prepare = code => code) {
  const source = readFileSync(join(root, "play.html"), "utf8");
  const engine = /<script id="njs-engine"[^>]*>([\s\S]*?)<\/script>/.exec(source);
  if (!engine) throw new Error("Cannot check the player without its embedded engine.");
  return loadEngine(undefined, { prepareRuntime: code => engine[1] + "\n;" + prepare(code) });
}

export async function checkPlayer(root, spec, cases, check) {
  const { loadEngine } = await import(pathToFileURL(join(root, "scripts/play-engine.mjs")).href);
  const app = exportedPlayer(root, loadEngine);
  const controls = {};
  for (const probe of cases) {
    const { name } = probe;
    const wires = /^(incoming|outgoing|refused)-/.test(name);
    if (!wires && !probe.editable && !["defaults", "optional", "locked", "aliases", "dynamic-settings", "dynamic-locked"].includes(name)) continue;
    const graph = app.materialize(structuredClone(probe.graph));
    // Convert the arrays from the player's VM before strict comparisons.
    const inputs = Array.from(app.deriveInputs(graph)), settings = Array.from(app.deriveSettings(graph));
    const outputs = Array.from(app.deriveOutputs(graph), node => ({ nodeId: node.id }));
    if (probe.editable) {
      controls[name] = editableControls(probe, settings);
      check(name + ".editable", probe.editable, controls[name]);
      continue;
    }
    if (wires) {
      wireEffects(spec, probe, { inputs, settings, outputs }, (path, before, after) => check(name + "." + path, before, after));
      continue;
    }
    const address = item => item.nodeId + "." + item.field;
    const keys = settings.map(address);
    check(name + ".uniqueSettings", [...new Set(keys)], keys);
    if (name === "dynamic-locked") {
      check(name + ".inputs", [], inputs.map(address));
      check(name + ".settings", [], keys);
      continue;
    }
    if (name === "aliases" || name === "dynamic-settings") {
      controls[name] = keys;
      continue;
    }
    if (name === "defaults") controls[name] = keys;
    check(name + ".settings", name === "locked" ? [] : controls.defaults, keys);
    checkPlayerFields(spec, name, inputs, outputs, check);
  }
  return controls;
}

// The app paints the inpaint mask in its image widget. Supplying a Game as
// HTML is CLI-only. A locked step is still an output, with no editable fields.
export function checkPlayerFields(spec, name, inputs, outputs, check) {
  const fields = [], results = [];
  for (const [type, node] of Object.entries(spec.nodes)) {
    if (type === "model3d" || type === "depthshift") continue;
    if (node.runs !== "never") results.push(type);
    if (name === "locked") continue;
    for (const { field, kind, optional, listed } of node.inputs) {
      if (listed || (type === "game" && field === "game") || (type === "inpaint" && field === "mask")) continue;
      fields.push({ nodeId: type, field, optional: name === "optional" || !!optional,
        kind: type === "inpaint" && field === "image" ? "inpaint" : kind });
    }
  }
  check(name + ".inputs", fields, inputs.map(({ nodeId, field, optional, kind }) => ({ nodeId, field, optional: !!optional, kind })));
  check(name + ".outputs", results, outputs.map(o => o.nodeId));
}

function offline() {
  const local = window.fetch;
  window.fetch = async (url, options) => {
    const request = new Request(url, options);
    if (request.method !== "GET") throw new Error("Unexpected " + request.method + " during inspection");
    if (new URL(request.url).origin !== location.origin) return Response.json({ data: [] });
    return local(request);
  };
}

// Compare the actual placement functions before encoding video. Even a one-pixel
// discrepancy can hide in an otherwise matching MP4. The shared media fixtures
// also check decoded pixels from all three CLIs, including the 45 × 70% tie.
export function checkOverlayPlans(editor, sdk, check) {
  const frames = [[64, 64], [1920, 1080], [1080, 1920], [100, 55], [61, 95], [27, 44], [1300, 539], [1, 1], [3840, 2160]]
    .map(([width, height]) => ({ width, height }));
  const places = ["top left", "top", "top right", "left", "middle", "right", "bottom left", "bottom", "bottom right", undefined];
  let count = 0, mismatches = 0;
  function compare(below, top, fields) {
    const expected = editor(below, top, fields), actual = sdk(below, top, fields);
    count++;
    if (expected.x === actual.x && expected.y === actual.y && expected.w === actual.w && expected.h === actual.h) return;
    // A change to the default placement can affect thousands of combinations.
    // Retain enough inputs to reproduce the first few and report the full count.
    if (++mismatches <= 5) {
      const size = frame => frame.width + "x" + frame.height;
      const at = fields.place ?? (fields.x == null ? "default" : "x" + fields.x + "-y" + fields.y);
      const label = [size(below), size(top), fields.scale, fields.fitInside ? "fit" : "clip", at].join("/");
      check("overlayvideo." + label, expected, actual);
    }
  }
  for (const below of frames) for (const top of frames) {
    for (const scale of [1, 7, 25, 30, 33.3, 50, 99, 100, 150, 200, 400]) for (const fitInside of [true, false]) {
      for (let x = 0; x <= 100; x++) compare(below, top, { x, y: 100 - x, scale, fitInside });
      for (const place of places) compare(below, top, { place, scale, fitInside });
    }
  }
  for (const x of ["0x20", "0b101", "25px", " ", "1e1", false, [10]]) {
    compare(frames[0], frames[0], { x, y: x, scale: 50, fitInside: true });
  }
  check("overlayvideo.mismatches", 0, mismatches);
  return count;
}

// Compare the engine the editor actually loaded with the SDK entry point.
// Keep exported names, client methods and model policies. Never hash function
// source or include a package version in the compatibility baseline.
export function browserContract(engine) {
  if (!engine) throw new Error("The editor could not load the bundled JavaScript engine");
  const keys = obj => Object.keys(obj).sort();
  const methods = obj => keys(obj).filter(k => typeof obj[k] === "function");
  const api = keys(engine).filter(k => !["version", "editMedia", "replyEdits"].includes(k));
  const client = engine.NanoClient?.prototype || {};
  const settings = ["MAX_FRAMES", "MEDIA_INLINE_MAX", "CRAFT_EFFORT", "CRAFT_ROUNDS", "GAME_ROUNDS", "GAME_BUILDERS", "IMG_INPUT_ROLES"];
  return {
    exports: Object.fromEntries(api.map(k => [k, typeof engine[k]])),
    client: Object.getOwnPropertyNames(client).filter(k => k !== "constructor" && !k.startsWith("_")).sort(),
    types: keys(engine.NODE_TYPES || {}),
    runners: methods(engine.RUNNERS || {}),
    settings: Object.fromEntries(settings.filter(k => k in engine).map(k => [k, engine[k]])),
    mp4: methods(engine.MP4CAT || {}),
    ...(engine.editMedia && { editMedia: methods(engine.editMedia) }),
    ...(engine.replyEdits && { replyEdits: methods(engine.replyEdits) }),
  };
}

// Used verbatim for both actual registries, including the runtime inside exported HTML.
// A function-valued output is not an empty list. Exercise it with saved options too.
function declarations(api, candidates) {
  const { NODE_TYPES, WIRE_INPUT_FIELDS, SETTING_WIRES, AUDIO_PARAMS, declaresWireInput, declaresWireOutput } = api;
  const result = {};
  for (const [type, spec] of Object.entries(NODE_TYPES)) {
    const n = { id: type, type, fields: {} };
    const ports = list => list.map(p => ({ name: p.name, type: p.type }));
    const outputs = fields => ports(typeof spec.outputs === "function" ? spec.outputs({ ...n, fields }) : spec.outputs);
    const variants = {};
    for (const [label, fields] of Object.entries(candidates.variants[type] || {})) variants[label] = outputs(fields);
    const flags = Object.fromEntries(Object.entries(spec).filter(([k]) =>
      /Input(s)?$|^model(Kind|Filter)$|^textPorts$|^fresh$|^endFrame$|^note$/.test(k)));
    const audio = (AUDIO_PARAMS[type] || []).map(({ id, type, appliesTo, options, min, max, default: def }) =>
      ({ id, type, appliesTo, options, min, max, default: def }));
    const names = [...new Set([...(candidates.inputs[type] || []), ...spec.inputs.map(p => p.name),
      ...audio.map(a => a.id), ...[WIRE_INPUT_FIELDS[type], SETTING_WIRES[type]].filter(Boolean).flatMap(s => s.split(" "))])];
    result[type] = {
      title: spec.title, ...flags, inputs: ports(spec.inputs), outputs: outputs({}), variants,
      accepts: names.filter(port => declaresWireInput(n, port)).sort(),
      produces: (candidates.outputs[type] || []).filter(port => declaresWireOutput(n, port, false)).sort(),
      ...(audio.length && { audio }),
      ...(SETTING_WIRES[type] && { settingWires: SETTING_WIRES[type].split(" ").sort() }),
      runnable: typeof spec.run === "function",
    };
  }
  return result;
}

function inspectEditor(declarations, candidates, video) {
  claimInitialCanvas();
  // Load every card into the real editor, including annotation-only and provider-specific ones.
  const nodes = Object.keys(NODE_TYPES).map((type, i) =>
    ({ id: type, type, x: i % 8 * 500, y: Math.floor(i / 8) * 900, fields: {} }));
  const links = [{ id: "saved", from: { node: "text", port: "text" }, to: { node: "join", port: "a" } }];
  applyGraphData({ v: 1, nodes, links });
  const registry = declarations({ NODE_TYPES, WIRE_INPUT_FIELDS, SETTING_WIRES, AUDIO_PARAMS,
    declaresWireInput, declaresWireOutput }, candidates);
  const control = c => {
    const option = { type: c.type, value: c.type === "checkbox" ? c.checked : c.value };
    for (const attr of ["min", "max", "step"]) if (c.hasAttribute(attr)) option[attr] = c[attr];
    if (c.options) option.options = Array.from(c.options, o => o.value);
    return option;
  };
  // Whole-workflow options can change a run without belonging to any card.
  // Keep the run buttons and settings, ignoring canvas navigation and copy.
  const runControls = Object.create(null);
  for (const c of document.querySelectorAll("#run, #controlbar :is(button,input,select,textarea,[role=switch],[role=checkbox])")) {
    if (["undo", "redo", "fit"].includes(c.id)) continue;
    const name = c.id || c.name || "unnamed";
    const item = c.matches("button") ? { type: "button" } :
      ["file", "hidden", "password"].includes(c.type) ? { type: c.type } : control(c);
    if (c.type === "radio") item.checked = c.checked;
    if (c.hasAttribute("role")) item.role = c.getAttribute("role");
    for (const attr of ["aria-pressed", "aria-checked", "aria-keyshortcuts"]) if (c.hasAttribute(attr)) item[attr] = c.getAttribute(attr);
    (runControls[name] ??= []).push(item);
  }
  for (const type of Object.keys(registry)) {
    const el = byId(type).el;
    const controls = Object.create(null), widgets = Object.create(null);
    // Some controls are bound by a card's own event handlers. Include model
    // dimensions, placement, upload types, output names and new custom widgets.
    // Generated DOM ids and the editable card title are not part of a run.
    for (const c of el.querySelectorAll("[data-f],[data-pf],input,select,textarea,[role=switch],[role=checkbox]")) {
      if (c.matches(".node-name")) continue;
      const { f, pf, lf, df, axis, designScale } = c.dataset;
      const field = f || pf || lf || df || axis || designScale || (c.closest("[data-gameeffort]") && "reasoningEffort");
      const item = c.type === "file" || (c.type === "hidden" && !field) ? { type: c.type } : control(c);
      if (c.type === "password") item.value = c.value ? "(set)" : "";
      if (c.type === "file") Object.assign(item, { accept: c.accept, multiple: c.multiple });
      if (axis) item.axis = true;
      if (c.type === "radio") item.checked = c.checked;
      if (c.hasAttribute("role")) item.role = c.getAttribute("role");
      if (c.hasAttribute("aria-checked")) item.checked = c.getAttribute("aria-checked");
      if (field) (controls[field] ??= []).push(item);
      else {
        const binding = Object.keys(c.dataset).filter(k => !["options", "noI18n"].includes(k)).sort().join("+");
        (widgets[binding || c.name || c.type || "unnamed"] ??= []).push(item);
      }
    }
    const sockets = { in: {}, out: {} };
    for (const { dataset: p } of el.querySelectorAll(".port[data-port]")) sockets[p.dir][p.port] = p.ptype;
    Object.assign(registry[type], { controls, sockets });
    if (Object.keys(widgets).length) registry[type].widgets = widgets;
  }
  const saved = serializeGraph(), videoOptions = {};
  catalogs.video = [{ id: video.row.id, params: video.row.supported_parameters.parameters }];
  for (const type of video.types) {
    videoOptions[type] = Object.fromEntries(dimDefs(type, video.row.id, video.fields).map(d =>
      [d.f, { wire: d.wire, choices: d.options.map(o => o[0]), start: d.def }]));
  }
  const design = candidates.design;
  let designControls;
  if (design && design.graph.nodes.every(n => NODE_TYPES[n.type])) {
    applyGraphData(design.graph);
    designControls = {};
    for (const id of Object.keys(design.editable)) {
      // A wired row may stay visible to keep its socket accessible.
      const rows = byId(id).el.querySelectorAll("[data-design-field]:not([hidden])");
      const wired = new Set(design.graph.links.filter(l => l.to.node === id).map(l => l.to.port));
      designControls[id] = Array.from(rows, r => r.dataset.designField).filter(f => !wired.has(f)).sort();
    }
  }
  return { registry, graph: saved, runControls, videoOptions, designControls, maxFrames: MAX_FRAMES, modelOutputs: MODEL3D_OUTS,
    videoInputs: Object.fromEntries(Object.entries(VIDEO_EXTRA_PORTS).map(([k, v]) => [k, v.source])) };
}

function settings(table) {
  return Object.fromEntries(Object.entries(table).map(([type, specs]) => [type, specs.map(s => {
    const { f, label, example, options, custom, ...rest } = s;
    return { field: f, ...rest, options: options?.map(o => Array.isArray(o) ? o[0] : o), ...(custom && { custom: true }) };
  })]));
}

// Run the real preflight in each page without rendering a face, starting
// a Game or invoking a voice model. Include stale fields replaced by wires.
export function voiceProblems(missingInput) {
  const issues = [];
  const probe = (name, type, fields, refused, sources = {}) => {
    const step = { id: "step", type, fields };
    const links = Object.keys(sources).map(key => ({
      from: { node: key, port: key === "mesh" ? "model" : "text" }, to: { node: "step", port: key },
    }));
    try {
      if (Boolean(missingInput(step, links, key => sources[key])) !== refused) issues.push(name);
    } catch (error) {
      issues.push(name + " threw " + error.message);
    }
  };
  for (const voice of [null, "", "  "]) probe("game.blank", "game", { prompt: "Read this.", model: "m", voice }, false);
  for (const voice of [false, 0, "voice", [], [null], {}, { toString: "text" }]) {
    probe("game.voice." + JSON.stringify(voice), "game", { prompt: "Read this.", model: "m", voice }, true);
  }
  probe("voicenet.valid", "voicenet", { delivery: "gentle" }, false);
  probe("voicenet.delivery", "voicenet", { delivery: ["gentle"] }, true);
  probe("voicenet.cast", "voicenet", { speaker: "clear", cast: "Pip = Bright\nSol = deep\r\nC = clear\nD = warm" }, false);
  for (const cast of ["Pip = warm\npip = deep", "X# = warm", "Kit = fake", "Pip = deep=warm",
    "A = clear\nB = clear\nC = clear\nD = clear\nE = clear", ["Pip = warm"]]) {
    probe("voicenet.cast." + JSON.stringify(cast), "voicenet", { cast }, true);
  }
  const mesh = { id: "mesh", type: "facerig", fields: {} };
  const lip = (name, fields, refused, extra = {}) =>
    probe("lipsync3d." + name, "lipsync3d", { mode: "game", ...fields }, refused, { mesh, ...extra });
  lip("valid", { expression: "happy", blink: false, take: 2, strength: 1 }, false);
  const audio = { audio: { id: "audio", type: "aupload", fields: {} } };
  lip("recording", { mode: "recording", dialogue: "Hello" }, false, audio);
  lip("dialogue", { mode: "recording", dialogue: ["Hello"] }, true, audio);
  lip("cues", { mode: "recording", cues: [] }, true, audio);
  for (const [key, value] of Object.entries({ mode: "game", take: 2, strength: 1, expression: "happy", blink: true })) {
    lip(key, { [key]: [value] }, true);
  }
  const stale = { mode: { toString: "game" } };
  lip("object", stale, true);
  lip("text", stale, false, { mode: { id: "mode", type: "text", fields: { text: "game" } } });
  lip("pending", stale, false, { mode: { id: "mode", type: "llm", fields: {} } });
  lip("optional", stale, true, { mode: { id: "mode", type: "text", fields: { text: "", optional: true } } });
  return issues;
}

export async function readSite(candidates, root = ROOT, checkApps = () => {}) {
  const load = file => import(pathToFileURL(join(root, "scripts", file)).href);
  const { chrome, withPage } = await load("lib/chrome-page.mjs");
  const { loadEngine, terminalNodeCheck } = await load("play-engine.mjs");
  if (!chrome) throw new Error("Set NANOODLE_CHROME to Chrome or Chromium to inspect the real editor.");
  const pages = libraryPages(root);
  const { editor, workflow, directory, labels } = await withPage(offline, async page => {
    const { open, run } = page;
    const labels = await run("(" + renderLabels + ")(" + JSON.stringify(surveys) + ")");
    await open("/", 'typeof NODE_TYPES === "object" && typeof graph === "object" && !wsRestorePending');
    const engine = await run("loadNjsEngine().then(" + browserContract + ")");
    checkApps("editor.voice", [], await run("(" + voiceProblems + ")(missingInput)"));
    const cards = await run("(" + inspectEditor + ")(" + declarations + "," + JSON.stringify(candidates) + "," + JSON.stringify(video) + ")");
    const editor = { ...cards, engine };
    let workflow, directory;
    try {
      const observed = await readWorkflow(run);
      workflow = observed.workflow;
      editor.workflowFile = observed.workflowFile;
      checkEditorLinks(workflow);
    } catch (error) {
      return { editor, labels, workflow: { error: "editor: " + error.message } };
    }
    if (pages["/apps/"]) {
      try {
        directory = await inspectLibrary(page, workflow, checkApps);
      } catch (error) {
        checkApps("saved.open", "completed", error.message);
      }
    }
    return { editor, workflow, directory, labels };
  }, pages);
  const app = exportedPlayer(root, loadEngine, code => code.replace("return { mount, runGraph,",
    "return { missingInput, reviewedMedia: typeof reviewedMedia === 'function' && reviewedMedia, WIRE_INPUT_FIELDS, SETTING_WIRES, AUDIO_PARAMS, INPUT_SPECS, SETTING_SPECS, dimOptionsFromItem, declaresWireInput, declaresWireOutput, mount, runGraph,"));
  if (!app.SETTING_SPECS) throw new Error("Could not read play.html settings. Check the runtime hook.");
  checkApps("player.voice", [], voiceProblems(app.missingInput));
  const player = { registry: declarations(app, candidates), settings: settings(app.SETTING_SPECS), inputs: settings(app.INPUT_SPECS) };
  player.videoOptions = Object.fromEntries(video.types.map(type => [type, app.dimOptionsFromItem(type, video.row, video.fields)]));
  for (const [type, card] of Object.entries(player.registry)) {
    // The order of the visible sockets need not be the order in a run report.
    card.primary = {};
    for (const [key, fields] of Object.entries({ default: {}, ...candidates.variants[type] })) {
      const graph = app.materialize({ v: 1, nodes: [{ id: type, type, fields }], links: [] });
      card.primary[key] = app.deriveOutputs(graph).map(n => app.primaryOutputPort(n).name);
    }
  }
  const hidden = terminalNodeCheck(readFileSync(join(root, "play.html"), "utf8"));
  const unavailable = Object.keys(candidates.inputs).filter(type => hidden({ type }));
  if (!workflow.error) {
    try {
      workflow.player = await playWorkflow(app, workflow);
    } catch (error) {
      workflow.error = "player: " + error.message;
    }
  }
  const { programs, cases: apps } = await directoryProbes(root, app, checkApps);
  const starter = starterProbe(root, app, checkApps);
  if (starter) player.starter = starter.surface;
  player.apps = programs;
  if (directory) {
    checkApps("links", Object.keys(programs).map(slug => "/play#app=" + slug), directory.links);
    player.directory = directory;
  }
  // Bring VM objects into this realm and drop undefined properties as the wire format does.
  return JSON.parse(JSON.stringify({ editor, player, unavailable, workflow, apps, starter: starter?.probe, labels }));
}

import { isDeepStrictEqual } from "node:util";
import { gameNetworks, trainedNetworks } from "./probes.mjs";
import { catalogArea } from "./report.mjs";

const plain = v => v !== null && typeof v === "object" && !Array.isArray(v);
const sequence = xs => xs.every(plain) && xs.length > 0;
const named = x => [x.nodeId ?? x.id, x.field ?? x.name].filter(Boolean).join(".");

// Keep field paths useful when one insertion shifts an entire table. Output order
// still matters (the first port is primary), as do value types and false/zero.
export function differences(path, before, after, out = []) {
  if (isDeepStrictEqual(before, after)) return out;
  if (plain(before) && plain(after)) {
    for (const key of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
      differences(path + "." + key, Object.hasOwn(before, key) ? before[key] : undefined,
        Object.hasOwn(after, key) ? after[key] : undefined, out);
    }
  } else if (Array.isArray(before) && Array.isArray(after) && sequence([...before, ...after]) &&
      [...before, ...after].every(named) && [before, after].every(a => new Set(a.map(named)).size === a.length)) {
    const index = a => Object.fromEntries(a.map(x => [named(x), x]));
    differences(path, index(before), index(after), out);
    // Adding a new first port can change the primary output. Keep the full
    // order whenever an existing entry moves, even if membership also changed.
    const previous = before.map(named), next = after.map(named), names = new Set(next);
    if (previous.some((name, i) => names.has(name) && next[i] !== name)) {
      out.push({ path: path + ".order", change: "changed", before: previous, after: next });
    }
  } else if (Array.isArray(before) && Array.isArray(after) && [...before, ...after].every(plain)) {
    // Requests, controls and schema branches have no stable key.
    for (let i = 0; i < Math.max(before.length, after.length); i++) {
      differences(path + "[" + i + "]", before[i], after[i], out);
    }
  } else if (Array.isArray(before) && Array.isArray(after) &&
      [...before, ...after].every(x => typeof x === "string") &&
      [before, after].every(a => new Set(a).size === a.length) &&
      (before.some(x => !after.includes(x)) || after.some(x => !before.includes(x)))) {
    // A human must see *which* node or choice changed, even in a long list.
    for (const x of before) if (!after.includes(x)) differences(path, x, undefined, out);
    for (const x of after) if (!before.includes(x)) differences(path, undefined, x, out);
    differences(path + ".order", before.filter(x => after.includes(x)), after.filter(x => before.includes(x)), out);
  } else {
    out.push({ path, change: before === undefined ? "added" : after === undefined ? "removed" : "changed", before, after });
  }
  return out;
}

// A model ID can include dots, digits and words like "pricing". Keep the
// exact ID while we have it. An empty field means the whole model changed.
export function catalogDifferences(path, before, after, out = []) {
  if (!plain(before) || !plain(after)) return differences(path, before, after, out);
  for (const model of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const prefix = path + "." + model;
    const start = out.length;
    let left = Object.hasOwn(before, model) ? before[model] : undefined;
    let right = Object.hasOwn(after, model) ? after[model] : undefined;
    // The video index only stores "other" when there are extra top-level
    // declarations. Name the first addition and last removal individually,
    // just as we do when both snapshots already have this section.
    if (path === "videoCatalog" && plain(left) && plain(right)) {
      if (!Object.hasOwn(left, "other") && plain(right.other) && Object.keys(right.other).length) left = { ...left, other: {} };
      if (!Object.hasOwn(right, "other") && plain(left.other) && Object.keys(left.other).length) right = { ...right, other: {} };
    }
    differences(prefix, left, right, out);
    for (let i = start; i < out.length; i++) {
      out[i].model = model;
      out[i].field = out[i].path.slice(prefix.length + 1);
    }
  }
  return out;
}

// A single player lock or shared-file change can produce hundreds of rows.
// Show a sample of each area before filling the terminal with more of one kind.
// Keep every entry in its original order in the machine-readable report.
export function preview(rows, limit = 50) {
  if (rows.length <= limit) return rows;
  const groups = Map.groupBy(rows, row => {
    const { path, change } = row, category = catalogArea(row);
    if (category) return category + "." + change;
    const depth = /^(contract\.fixtures|player\.(dynamic-)?locked)\./.test(path) ? 3 : 2;
    return path.split(".", depth).join(".");
  });
  const result = [];
  for (let i = 0; result.length < limit; i++) {
    for (const group of groups.values()) {
      if (group[i]) result.push(group[i]);
      if (result.length === limit) break;
    }
  }
  return result;
}

const sorted = xs => [...xs].sort();
const keys = value => sorted(Object.keys(value));

// These differences are intentional and specific. Anything else requires review.
// The editor has no Depth Shift card. 3D generation has no exported player runner.
// Fields used to draw the brush and a note never change a run.
const editorOnly = new Set(["inpaint.brush", "comment.text"]);
// Older files can name these. The avatar runner does not send LoRAs. Audio
// maps samples to num_samples, and the run always asks for a single song.
const legacy = new Set(["lipsync.loras", "lipsync.loraUrl", "lipsync.loraStrength", "music.samples", "music.number_of_songs"]);
// Video companions are available in a CLI result. The editor only draws the main
// video socket. 3D companions are declared separately from the model socket.
const videoExtras = { matte: "video", cutout: "video", assets: "text" };
const automatic = new Set(["endpoint.model", "lettering.x", "lettering.y", "vlettering.x"]);

export function verifySite(spec, site, ports, check) {
  const { editor, player } = site;
  // The empty Network socket represents named text inputs in saved graphs.
  // Older deployments expose those inputs individually.
  const game = editor.registry.game;
  const grouped = Object.hasOwn(game?.sockets.in ?? {}, "network");
  if (grouped) {
    check("editor.game.socket.network", "network", game.sockets.in.network);
    for (const role of gameNetworks) {
      check("editor.game.inputs." + role + ".type", "text", game.inputs.find(p => p.name === role)?.type);
      check("editor." + role + "net.socket.network", "network", editor.registry[role + "net"]?.sockets.out.network);
    }
    if (editor.registry.trainnet) for (const port of trainedNetworks) {
      check("editor.game.inputs." + port + ".type", "text", game.inputs.find(p => p.name === port)?.type);
    }
  }
  const types = keys(spec.nodes);
  check("engine.types", types, editor.engine.types);
  check("engine.runners", types.filter(t => spec.nodes[t].runs !== "never"), editor.engine.runners);
  check("editor.nodes", types.filter(t => t !== "depthshift"), keys(editor.registry));
  check("player.nodes", types.filter(t => !["depthshift", "model3d"].includes(t)), keys(player.registry));
  check("player.hiddenCLI", [], site.unavailable);
  if (ports.design) {
    const targets = spec.nodes.artdirector.settings.find(s => s.field === "target")?.options || [];
    check("artdirector.hasTargets", true, targets.length > 0);
    check("artdirector.unknownTargets", [], targets.filter(type => !Object.hasOwn(spec.nodes, type)));
    check("editor.designControls", ports.design.editable, editor.designControls);
  }
  check("editor.maxFrames", spec.maxFrames, editor.maxFrames);
  check("editor.saved.nodes", keys(editor.registry), sorted(editor.graph.nodes.map(n => n.type)));
  check("editor.saved.links", [{ id: "saved", from: { node: "text", port: "text" }, to: { node: "join", port: "a" } }], editor.graph.links);
  for (const [type, n] of Object.entries(spec.nodes)) {
    const card = editor.registry[type], app = player.registry[type];
    if (!card) continue;
    const path = "editor." + type;
    const valid = new Set([...ports.inputs[type], ...type === "game" && n.inputPortFamilies.includes("^trained\\d*$") ? trainedNetworks : []]);
    const settings = new Map(n.settings.map(s => [s.field, s]));
    const fields = new Set([...valid, ...settings.keys(), ...spec.commonFields, ...n.inputs.map(i => i.field)]);
    const known = field => fields.has(field) || n.conditionalSettings?.some(s =>
      s.field === field || s.field.endsWith("*") && field.replace(/\d+$/, "") === s.field.slice(0, -1));
    const options = (where, field, values) => {
      const setting = settings.get(field);
      if (!values || !setting?.options || setting.open) return;
      // Empty means automatic. QR's Custom selects the separate material/color controls.
      const choices = values.filter(v => v !== "" && !(type === "qr" && field === "look" && v === "custom"));
      check(where + "." + field + ".options", setting.options, choices);
    };
    check(path + ".title", n.title, card.title);
    check(path + ".runs", n.runs, card.note ? "never" : card.modelKind ? "network" : type === "endpoint" ? "endpoint" : "local");
    check(path + ".runnable", n.runs !== "never", card.runnable);
    check(path + ".missingInputs", [], n.inputPorts.filter(p => !card.accepts.includes(p)));
    const outputs = n.outputNames ? n.outputNames.default.split("\n").map(name => ({ name, type: "text" })) : n.outputs;
    const extras = type === "model3d" ? editor.modelOutputs : ["tvideo", "ivideo", "vedit"].includes(type) ? videoExtras : null;
    if (extras) check(path + ".companionOutputs", extras, Object.fromEntries(outputs.slice(1).map(p => [p.name, p.type])));
    check(path + ".outputs", extras ? outputs.slice(0, 1) : outputs, card.outputs);
    for (const socket of card.inputs) {
      const input = n.inputs.find(i => i.field === socket.name);
      // A Game file is provided as an HTML string to the command line.
      if (input) check(path + ".inputs." + socket.name + ".kind", input.kind, socket.type === "game" ? "textarea" : socket.type);
    }
    const inputs = Object.keys(card.sockets.in).flatMap(name =>
      type === "game" && name === "network" ? [...gameNetworks, ...card.accepts.filter(port => trainedNetworks.includes(port))] : name);
    for (const port of new Set([...card.accepts, ...inputs])) {
      if (!legacy.has(type + "." + port)) check(path + ".inputs." + port, true, valid.has(port));
    }
    if (card.widgets?.names) check(path + ".names", n.outputNames?.default, card.widgets.names[0].value);
    if (type === "qr" && card.widgets?.qrTexture) {
      // The last item opens the texture picker, without storing the word "more".
      check(path + ".textures", ["codeTexture", "backTexture"].map(f => settings.get(f)?.options),
        card.widgets.qrTexture.map(c => c.options.filter(o => o !== "more")));
    }
    for (const [field, controls] of Object.entries(card.controls)) {
      if (!editorOnly.has(type + "." + field)) check(path + ".controls." + field, true, !!known(field));
      const setting = settings.get(field);
      for (const control of controls) {
        if (control.axis) check(path + "." + field + ".layers", true, !!n.conditionalSettings?.some(s => s.field === field + "*"));
        options(path, field, control.options);
        if (!setting) continue;
        if (field === "reasoningEffort" && control.options) check(path + "." + field + ".choices", setting.options, control.options);
        for (const bound of ["min", "max"]) if (control[bound] != null && setting[bound] != null) {
          check(path + "." + field + "." + bound, setting[bound], Number(control[bound]));
        }
        if (setting.default != null && control.value != null && !(control.value === "" && (control.axis || automatic.has(type + "." + field)))) {
          check(path + "." + field + ".default", String(setting.default), String(control.value));
        }
      }
    }
    for (const [name, choices] of Object.entries({ default: card.outputs, ...card.variants })) {
      for (const output of choices) {
        const base = n.outputs.find(o => o.name === output.name);
        const where = path + "." + name + ".outputs." + output.name;
        if (base) check(where, base.type, output.type);
        else if (n.outputNames) check(where, "text", output.type);
        else check(where, true, ports.outputs[type].includes(output.name));
      }
    }
    for (const [name, kind] of Object.entries(card.sockets.out)) {
      const recipe = grouped && name === "network" && (type === "trainnet" || gameNetworks.some(role => type === role + "net"));
      check(path + ".socket." + name, recipe ? "text" : kind, card.outputs.find(o => o.name === name)?.type);
    }
    for (const port of card.inputs) if (Object.hasOwn(card.sockets.in, port.name)) {
      // Train Network also takes a saved network from Text. Its socket accepts only that and networks.
      check(path + ".inputs." + port.name + ".type", type === "trainnet" && port.name === "network" ? "network" : port.type, card.sockets.in[port.name]);
    }
    if (!app) continue;
    check("player." + type + ".primary", card.outputs.slice(0, 1).map(o => o.name), app.primary.default);
    // The player renders all frames in one result and keeps yes/no routing internal.
    for (const [label, value] of Object.entries(card.variants)) {
      const expected = type === "vframes" || type === "decide" ? card.outputs : value;
      check("player." + type + ".variants." + label, expected, app.variants[label]);
    }
    for (const key of ["runnable", "inputs", "outputs", "accepts", "produces", "settingWires"]) {
      check("player." + type + "." + key, card[key], app[key]);
    }
    for (const item of player.inputs[type] || []) {
      const expected = n.inputs.find(i => i.field === item.field);
      const shape = v => v && [v.kind, !!v.optional, v.def ?? v.default];
      check("player." + type + ".inputs." + item.field, shape(expected), shape(item));
    }
    for (const item of player.settings[type] || []) {
      const where = "player." + type + ".settings";
      check(where + "." + item.field, true, !!known(item.field));
      const setting = settings.get(item.field);
      if (setting) {
        check(where + "." + item.field + ".kind", setting.kind, item.kind);
        for (const key of ["min", "max", "default"]) {
          const actual = item[key === "default" ? "def" : key];
          if (actual != null && setting[key] != null) check(where + "." + item.field + "." + key, setting[key], actual);
        }
      }
      options(where, item.field, item.options);
    }
  }
}

// A capture is reviewable even when all executors changed together. Do not pin
// theme text, locations, run IDs, clocks, versions or unrelated page contents.
export function snapshot(spec, site, schema, protocols) {
  const { about, nodes, ...common } = spec;
  const { registry, graph, ...rest } = site.editor;
  const editor = Object.fromEntries(Object.entries(registry).map(([type, card]) =>
    [type, { ...card, saved: graph.nodes.find(n => n.id === type)?.fields }]));
  const graphFormat = { v: graph.v, keys: keys(graph), nodeKeys: sorted(new Set(graph.nodes.flatMap(Object.keys))), links: graph.links };
  const report = JSON.parse(JSON.stringify(schema, (k, v) => k === "description" ? undefined : v));
  return { graphFormat, report, ...common, ...rest, nodes, editor, player: site.player, protocols };
}

// One row per field or small record. Larger records fold one level at a time.
export function format(data, indent = "") {
  const line = JSON.stringify(data);
  if (line.length < 160 || !data || typeof data !== "object") return line;
  const next = indent + "  ", array = Array.isArray(data);
  const rows = Object.entries(data).map(([k, v]) =>
    next + (array ? "" : JSON.stringify(k) + ": ") + format(v, next));
  return (array ? "[" : "{") + "\n" + rows.join(",\n") + "\n" + indent + (array ? "]" : "}");
}

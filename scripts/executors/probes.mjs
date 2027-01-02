import { dirname, resolve } from "node:path";
import { faceRequest, trainRequest } from "./surveys.mjs";

// All finite choices and bounded output families, plus boundary samples for unbounded names.
const sorted = values => [...new Set(values)].sort();

function family(pattern, frames) {
  const prefix = pattern.match(/^\^([a-zA-Z_]+)/)?.[1];
  if (!prefix) throw new Error("Add port samples for " + pattern);
  const limit = prefix === "frame" ? frames : prefix === "picture" ? 99 : 0;
  const names = prefix === "modelOpts" ? ["modelOpts.quality", "modelOpts.2x-fast", "modelOpts._a"]
    : ["", "0", "1", "2", "3", "9", "10", "48", "99", "123", ...Array.from({ length: limit }, (_, i) => i + 1)]
      .filter(n => !limit || Number(n) <= limit).map(n => prefix + n);
  const accepted = names.filter(port => new RegExp(pattern).test(port));
  if (!accepted.length) throw new Error("No port samples for " + pattern);
  return accepted;
}

export function candidates({ nodes, maxFrames }) {
  const inputs = {}, outputs = {}, variants = {};
  for (const [type, n] of Object.entries(nodes)) {
    inputs[type] = sorted([...n.inputPorts, ...n.wireableFields, ...(n.runIf ? ["runIf"] : []),
      ...[...n.inputPortFamilies, ...n.wireableFieldFamilies || []].flatMap(p => family(p, maxFrames))]);
    outputs[type] = sorted([...n.outputs.map(o => o.name), ...n.extraOutputPorts,
      ...n.outputPortFamilies.flatMap(p => family(p, maxFrames)), ...n.outputNames?.default.split("\n") || []]);
    const shapes = variants[type] = {};
    if (n.outputNames) {
      const { field, max } = n.outputNames;
      shapes.named = { [field]: "alpha\nbeta\ngamma" };
      for (const count of [max, max + 1]) {
        shapes["named" + count] = { [field]: Array.from({ length: count }, (_, i) => "part" + (i + 1)).join("\n") };
      }
    }
    if (type === "vframes") shapes.maximum = { frames: maxFrames };
    for (const alias of n.aliases) if (alias.sets) shapes[alias.type] = alias.sets;
    for (const s of n.settings) if (s.field === "mode") {
      for (const mode of s.options || []) shapes[mode] = { mode };
    }
  }
  return { inputs, outputs, variants, design: designSettings(nodes) };
}

const graph = (nodes, links = []) => ({ v: 1, nodes, links });
const node = (id, type, fields = {}) => ({ id, type, fields });
const link = (source, output, target, input) => ({
  id: "wire-" + source + "-" + target, from: { node: source, port: output }, to: { node: target, port: input },
});

// A complete plan owns most controls. A partial plan leaves the others
// editable. A missing optional palette still needs a fallback color.
function designSettings(nodes) {
  if (!nodes.artdirector) return;
  const steps = [], links = [], editable = {};
  const targets = nodes.artdirector.settings.find(s => s.field === "target")?.options || [];
  for (const type of targets) {
    if (!Object.hasOwn(nodes, type)) continue;
    const fields = nodes[type].settings.map(s => s.field);
    for (const [mode, from, output, input, saved] of [
      ["directed", "artdirector", "plan", "plan", { target: type }],
      ["derived", type, "plan", "plan"],
      ["partial", "text", "text", "plan", { text: '{"seed":2}' }],
      ["palette", "upload", "image", "image"],
      ["optional", "upload", "image", "image", { optional: true }],
      ["generated", type, "image", "image", { optional: "true" }],
    ]) {
      const id = type + "-" + mode, source = id + "-source";
      steps.push(node(source, from, saved), node(id, type));
      links.push(link(source, output, id, input));
      editable[id] = fields.filter(field => {
        if (output === "plan") return field === "parentA" || field === "parentB";
        if (input === "image" && mode !== "optional" && field === "color") return false;
        return field !== input;
      }).sort();
    }
  }
  return { name: "design-settings", graph: graph(steps, links), warnings: [], editable };
}

export const gameNetworks = ["collision", "effects", "steering", "voice"];
// The editor lists four of the engine's trained, trained2, … inputs.
export const trainedNetworks = ["trained", "trained2", "trained3", "trained4"];
const source = {
  text: ["text", "text"], image: ["upload", "image"], video: ["vupload", "video"],
  audio: ["aupload", "audio"], model3d: ["mupload", "model"], document: ["dupload", "document"], game: ["game", "game"],
};

// These controls only exist for a selected model or a specific incoming wire.
// Several wires can name one setting. In particular keyframe0 and keyframe1
// both address keyframeTime, while audio0 and audio1 have distinct volumes.
function dynamicSettings(spec, ports) {
  const steps = [], links = [], expected = new Map();
  for (const [type, n] of Object.entries(spec.nodes)) {
    if (!n.conditionalSettings?.length) continue;
    const fields = type === "image" ? { model: "custom-civitai" } : {};
    steps.push(node(type, type, fields));
    const add = (field, s, def, when) => {
      const key = type + "." + field;
      expected.set(key, { key, nodeId: type, field, kind: s.kind, def, when });
    };
    const incoming = new Set();
    for (const s of n.conditionalSettings) {
      if (type === "image" && s.field === "customCivitaiAir") {
        add(s.field, s, s.default);
        continue;
      }
      if (type === "composite" && ["scale*", "x*", "y*", "z*"].includes(s.field)) {
        incoming.add("image");
        for (const port of ports.inputs[type]) {
          const slot = Number(/^image([0-9]+)$/.exec(port)?.[1]);
          if (!(slot > 1)) continue;
          incoming.add(port);
          add(s.field.replace("*", slot), s, s.field === "z*" ? String(slot - 1) : s.default, ["layout", "layer"]);
        }
        continue;
      }
      const prefix = type === "mixaudio" && ["volume*", "start*"].includes(s.field) ? "audio" :
        type === "vedit" && s.field === "keyframeTime*" ? "keyframe" : null;
      if (!prefix) throw new Error("Add a conditional setting check for " + type + "." + s.field);
      for (const port of ports.inputs[type].filter(p => p.startsWith(prefix) && /^\d*$/.test(p.slice(prefix.length)))) {
        incoming.add(port);
        const suffix = port.slice(prefix.length), first = prefix === "keyframe" && Number(suffix) <= 1;
        add(s.field.replace("*", first ? "" : suffix), s, prefix === "keyframe" && !first ? undefined : s.default,
          s.field === "start*" ? ["mode", "together"] : undefined);
      }
    }
    for (const port of incoming) {
      const [from, output] = source[type === "mixaudio" ? "audio" : "image"];
      const id = type + "-" + port;
      steps.push(node(id, from));
      links.push(link(id, output, type, port));
    }
  }
  return { name: "dynamic-settings", graph: graph(steps, links), warnings: [], settings: [...expected.values()] };
}

function inputKind(type, port, site) {
  const card = site.editor.registry[type];
  const shown = card?.sockets.in[port] ?? card?.inputs.find(p => p.name === port)?.type;
  if (shown) return shown;
  if (/^(img|image|ref|keyframe|middle)\d*$/.test(port) || /^(depth|endframe|reference|look|guest_image|presenter_image)$/.test(port)) return "image";
  if (/^(vid|clip|refvideo)\d*$/.test(port)) return "video";
  if (/^(audio|refaudio)\d*$/.test(port) || /^(background_music|guest_audio|presenter_audio)$/.test(port)) return "audio";
  if (/^mesh\d*$/.test(port) || type === "model3d" && port === "model") return "model3d";
  return port === "document" ? "document" : "text";
}

// Batching disjoint graphs avoids one CLI startup for each possible value or wire.
// Unique IDs preserve the failing node/field in a report even for repeated node types.
export function probes(spec, site, ports) {
  const { nodes } = spec;
  const types = Object.keys(nodes);
  const cases = [];
  const add = (name, data, warnings = []) => cases.push({ name, graph: data, warnings });
  add("defaults", graph(types.map(type => node(type, type))));
  add("editor-save", site.editor.graph);
  if (ports.design) cases.push(ports.design);
  add("locked", graph(types.map(type => node(type, type, { locked: true }))));
  add("optional", graph(types.map(type => node(type, type, { optional: true }))));
  add("aliases", graph(Object.values(nodes).flatMap(t => t.aliases.map(a => node(a.type, a.type)))));
  // Inspect only. A damaged JSON setting can contain a key named toString.
  // Preserve the value for the caller's validator without coercing it to text.
  add("saved-setting-types", graph([
    node("avatar", "lipsync", { model: "avatar", duration: { toString: "3" } }),
    node("edit", "vedit", { duration: [{ toString: "3" }] }),
    node("crop", "resize", { mode: "fill", focusX: { toString: 10 } }),
    node("overlay", "overlayvideo", { fitInside: { toString: "false" } }),
  ]));
  const dynamic = dynamicSettings(spec, ports);
  cases.push(dynamic);
  const locked = structuredClone(dynamic);
  locked.name = "dynamic-locked";
  for (const step of locked.graph.nodes) step.fields.locked = "true";
  cases.push(locked);
  const variants = [], incoming = [], outgoing = [], refused = [], conditional = [], wiring = [];
  for (const [type, t] of Object.entries(nodes)) {
    for (const [label, fields] of Object.entries(ports.variants[type])) variants.push(node(type + "-" + label, type, fields));
    for (const s of t.settings) {
      const values = s.options?.length ? s.options : s.kind === "boolean" ? [true, false] :
        s.kind === "number" ? [s.min ?? 0, s.max ?? 1] :
        type === "voicenet" && s.field === "cast" ? ["Pip = bright"] :
        type === "voicenet" && s.field === "pronunciations" ? ["Nyx = nicks"] : [s.default || "example"];
      for (const [i, v] of [...new Set(values)].entries()) {
        const fields = { ...(s.when && { [s.when[0]]: s.when[1] }), [s.field]: v };
        const id = type + "-" + s.field + "-" + i;
        if (s.needs) {
          const [from, port] = source[inputKind(type, s.needs, site)];
          conditional.push(node(id + "-source", from), node(id, type, fields));
          wiring.push(link(id + "-source", port, id, s.needs));
        } else variants.push(node(id, type, fields));
      }
    }
    for (const p of [...ports.inputs[type], ...Object.keys(t.portAliases)]) {
      // A trained network can also be pasted into a Text step. Other
      // outputs, even another text output of Train Network, cannot supply it.
      if (nodes.trainnet && ((type === "game" && /^trained\d*$/.test(p)) || (type === "trainnet" && p === "network"))) {
        incoming.push(["text", "text", type, p], ["trainnet", "network", type, p]);
        refused.push(["llm", "text", type, p, "invalid-target-port"], ["trainnet", "guide", type, p, "invalid-target-port"]);
        refused.push(["aupload", "audio", type, p, "invalid-target-port"],
          [gameNetworks[0] + "net", "network", type, p, "invalid-target-port"]);
        continue;
      }
      // Network recipes serialize as text, but Game requires the matching producer.
      if (type === "game" && gameNetworks.includes(p)) {
        incoming.push([p + "net", "network", type, p]);
        refused.push(["text", "text", type, p, "invalid-target-port"]);
        refused.push(["aupload", "audio", type, p, "invalid-target-port"]);
        refused.push([p + "net", "network", type, "audio", "invalid-target-port"]);
        for (const other of gameNetworks) if (other !== p && nodes[other + "net"]) {
          refused.push([other + "net", "network", type, p, "invalid-target-port"]);
        }
        continue;
      }
      const [from, port] = source[inputKind(type, p, site)];
      incoming.push([from, port, type, p]);
    }
    if (gameNetworks.some(port => type === port + "net")) {
      for (const field of t.wireableFields) refused.push(["upload", "image", type, field, "invalid-target-port"]);
    }
    for (const p of ports.outputs[type]) {
      // The ZIP of a Circuit or a Case is for the visitor to save. No step takes it.
      if (p === "files" && ["circuit", "case"].includes(type)) {
        refused.push([type, p, "join", "a", "invalid-target-port"], [type, p, "llm", "document", "invalid-target-port"]);
        continue;
      }
      const target = p === "document" ? ["llm", "document"] : ["join", "a"];
      outgoing.push([type, p, ...target]);
    }
    if (type === "game" && nodes.trainnet) {
      refused.push(["trainnet", "preview", type, "game", "invalid-target-port"],
        ["trainnet", "network", type, "audio", "invalid-target-port"]);
    }
    // A board comes from the circuit output of a Circuit, or from a text where somebody pasted one.
    if (["circuit", "case", "program"].includes(type)) refused.push(["circuit", "report", type, "circuit", "invalid-target-port"], ["llm", "text", type, "circuit", "invalid-target-port"]);
    refused.push(["text", "text", type, "unknownPort", "invalid-target-port"],
      [type, "unknownPort", "join", "a", "invalid-source-port"]);
    if (t.wireableFieldFamilies) for (const p of ["modelOpts.", "modelOpts.-bad", "modelOpts.a.b"]) {
      refused.push(["text", "text", type, p, "invalid-target-port"]);
    }
  }
  for (const [type, p] of [["vframes", "frame0"], ["vframes", "frame" + (spec.maxFrames + 1)],
    ["model3d", "model1"], ["image", "picture0"], ["image", "picture100"]]) {
    refused.push([type, p, "join", "a", "invalid-source-port"]);
  }
  for (const [type, port] of [["decide", "branch"], ["motiondirector", "target"], ["text", "onError"]]) {
    refused.push(["text", "text", type, port, "unsupported-target-port"]);
  }
  variants.push(node("civitai", "image", { model: "custom-civitai" }),
    node("dropdown", "choice", { options: "first\nsecond", selected: "second" }),
    node("photo", "model3d", { image: "https://example.invalid/test.png" }));
  add("options-wired", graph(conditional, wiring));
  const batch = 120;
  for (let i = 0; i < variants.length; i += batch) add("options-" + i, graph(variants.slice(i, i + batch)));
  for (const [name, rows] of Object.entries({ incoming, outgoing, refused })) {
    for (let i = 0; i < rows.length; i += batch) {
      const steps = [], wires = [], warnings = [];
      for (const [offset, [from, out, to, input, warning]] of rows.slice(i, i + batch).entries()) {
        const suffix = "-" + (i + offset);
        const a = from + "-out-" + out + suffix, b = to + "-in-" + input + suffix;
        steps.push(node(a, from), node(b, to));
        wires.push(link(a, out, b, input));
        if (warning) warnings.push(warning);
      }
      add(name + "-" + i, graph(steps, wires), warnings);
    }
  }
  return { cases, counts: { types: types.length, settings: Object.values(nodes).reduce((n, t) => n + t.settings.length, 0),
    dynamicSettings: dynamic.settings.length, variants: variants.length + wiring.length,
    incoming: incoming.length, outgoing: outgoing.length, refused: refused.length } };
}

// "inspect" alone cannot show whether run --set accepts the values it offers.
// One deliberately bad final value prevents execution. The whole batch fails if
// a different field is rejected, if a node runs, or if a request leaves the CLI.
export function overrides(spec, cases) {
  const refused = id => ({ exit: 1, runError: "invalid-setting", refused: id, requests: [] });
  const valid = [], invalid = [];
  let values = 0;
  for (const probe of cases.filter(c => c.name.startsWith("options-") || c.name === "dynamic-settings")) {
    const graph = structuredClone(probe.graph);
    const settings = {};
    for (const { key, nodeId, kind } of probe.settings || []) {
      settings[key] = kind === "number" ? "1.5" : "example";
      if (kind === "number") invalid.push({ name: "dynamic-" + key, graph: probe.graph,
        apiKey: null, settings: { [key]: "not-a-number" }, expect: refused(nodeId) });
    }
    // A CLI can accept a repeated saved value without validating it. Keep
    // prerequisites in the graph and pass the actual choices via --set.
    if (probe.name.startsWith("options-")) for (const step of graph.nodes) {
      const all = spec.nodes[step.type].settings;
      const required = all.filter(s => s.when && Object.hasOwn(step.fields, s.field)).map(s => s.when[0]);
      for (const [field, value] of Object.entries(step.fields)) {
        const setting = all.find(s => s.field === field);
        if (!setting || required.includes(field)) continue;
        // The overlay coordinates must exist for the CLI to offer them.
        if (setting.onlySet) step.fields[field] = "50";
        else delete step.fields[field];
        settings[step.id + "." + field] = setting.kind === "color" ? "#336699" : String(value).trim() || "example";
      }
    }
    values += Object.keys(settings).length;
    graph.nodes.push(node("zz-control", "animate2d"));
    settings["zz-control.size"] = "not-a-number";
    valid.push({ name: probe.name, graph, apiKey: null, settings, expect: refused("zz-control") });
  }
  for (const [type, n] of Object.entries(spec.nodes)) for (const s of n.settings) {
    const bad = [];
    if (s.kind === "number") {
      bad.push("not-a-number");
      if (s.min != null) bad.push(s.min - 1);
      if (s.max != null) bad.push(s.max + 1);
    } else if (s.kind === "color" || s.kind === "boolean" || (s.options && !s.open)) bad.push("not-an-option");
    for (const value of bad) {
      const fields = { ...(s.when && { [s.when[0]]: s.when[1] }), ...(s.onlySet && { [s.field]: "50" }) };
      const steps = [node("test", type, fields)], links = [];
      if (s.needs) {
        steps.push(node("source", "upload"));
        links.push(link("source", "image", "test", s.needs));
      }
      invalid.push({ name: [type, s.field, value].join("-"), graph: graph(steps, links), apiKey: null,
        settings: { ["test." + s.field]: String(value) }, expect: refused("test") });
    }
  }
  // Exercise all settings in each design context. Leave the bad final
  // setting in every graph so a newly accepted key cannot start a maker.
  const design = cases.find(c => c.name === "design-settings");
  if (design) {
    const graph = structuredClone(design.graph);
    graph.nodes.push(node("zz-control", "animate2d"));
    const settings = {}, stop = { "zz-control.size": "not-a-number" };
    for (const { id, type } of graph.nodes) {
      const editable = design.editable[id];
      if (!editable) continue;
      for (const s of spec.nodes[type].settings) {
        const key = id + "." + s.field;
        const value = s.field === "color" ? "#336699" : s.field === "plan" ? "{}" : String(s.default ?? "");
        if (editable.includes(s.field)) {
          settings[key] = value;
          continue;
        }
        const wired = graph.links.some(l => l.to.node === id && l.to.port === s.field);
        invalid.push({ name: "hidden-" + key, graph, apiKey: null, settings: { [key]: value, ...stop },
          expect: { exit: 1, runError: wired ? "wired" : "unknown-setting", refused: wired ? id : true, requests: [] } });
      }
    }
    values += Object.keys(settings).length;
    valid.push({ name: "design-editable", graph, apiKey: null, settings: { ...settings, ...stop }, expect: refused("zz-control") });
  }
  return { valid, invalid, values };
}

// Only source cards and notes may reach these probes without a gate.
const ungated = new Set(["text", "choice", "upload", "aupload", "dupload", "mupload", "vupload", "comment"]);

// A plain Image input can run the texture network. The saved graph keeps
// the recipe beside the image, while a materialized graph can put it in image.
export function checkUploads(nodes, where) {
  for (const { id, type, fields } of nodes) {
    if (type !== "upload") continue;
    if (fields?.texture != null || (fields?.image != null && typeof fields.image !== "string")) {
      throw new Error("Review " + where + " (" + id + "). Keep texture recipes in the full suite.");
    }
  }
}

// These fixtures must be rejected before execution. If validation regresses,
// an empty optional input still closes each worker's runIf gate. A second
// invalid setting would erase the node ID from a multiple-error report.
export function guardProbes(spec, cases) {
  return cases.map(c => {
    const { nodes, links } = c.graph;
    checkUploads(nodes, c.name);
    const gates = [];
    for (const { id, type } of nodes) {
      if (spec.nodes[type]?.runIf === true) gates.push(link("zz-empty", "text", id, "runIf"));
      else if (!ungated.has(type)) throw new Error("Review " + type + " before testing overrides without a runIf gate.");
    }
    if (!gates.length) return c;
    const empty = node("zz-empty", "text", { optional: true, text: "" });
    return { ...c, graph: { ...c.graph, nodes: [...nodes, empty], links: [...links, ...gates] } };
  });
}

// Check what actually reached the test cases independently of the variant
// generator. A passing subset must not silently drop an option or a bound.
export function overrideCoverage(spec, cases, valid, check) {
  const seen = new Map();
  for (const { graph, settings } of valid) {
    const steps = new Map(graph.nodes.map(n => [n.id, n]));
    for (const [key, value] of Object.entries(settings)) {
      const dot = key.indexOf("."), id = key.slice(0, dot);
      if (id === "zz-control") continue;
      const step = steps.get(id), stored = step.fields[key.slice(dot + 1)];
      if (String(stored ?? "").trim() === value.trim()) continue;
      const address = step.type + key.slice(dot);
      if (!seen.has(address)) seen.set(address, new Set());
      seen.get(address).add(value);
    }
  }
  const required = new Set();
  let choices = 0, bounds = 0;
  for (const [type, node] of Object.entries(spec.nodes)) for (const s of node.settings) {
    const key = type + "." + s.field;
    required.add(key);
    const options = s.options?.length ? s.options : s.kind === "boolean" ? [false, true] : [];
    const ends = s.kind === "number" ? [...new Set([s.min, s.max].filter(n => n != null))] : [];
    choices += options.length;
    bounds += ends.length;
    for (const value of [...options, ...ends]) check(key + "." + value, true, seen.get(key)?.has(String(value)) ?? false);
  }
  for (const setting of cases.find(c => c.name === "dynamic-settings").settings) required.add(setting.key);
  check("addresses", [...required].sort(), [...seen.keys()].sort());
  return { choices, bounds };
}

// The full run tries each address separately, so an early refusal cannot hide
// a later setting that wrongly accepts overrides. Keep any prerequisite wires.
export function settingRefusals(valid, ports) {
  const fixtures = [], seen = new Set();
  for (const { graph: batch, settings } of valid) {
    const steps = new Map(batch.nodes.map(s => [s.id, s]));
    for (const [key, value] of Object.entries(settings)) {
      const dot = key.indexOf("."), id = key.slice(0, dot), field = key.slice(dot + 1);
      if (id === "zz-control") continue;
      const step = steps.get(id), address = step.type + "." + field;
      if (seen.has(address)) continue;
      seen.add(address);
      const add = (reason, locked) => {
        const links = batch.links.filter(l => l.to.node === id);
        const nodes = [node(id, step.type, { ...step.fields, locked })];
        for (const source of new Set(links.map(l => l.from.node))) nodes.push(steps.get(source));
        if (!locked) {
          nodes.push(node("wire", "text", { text: value }));
          links.push(link("wire", "text", id, field));
        }
        fixtures.push({ name: reason + "-" + address, graph: graph(nodes, links), apiKey: null,
          settings: { [key]: value }, expect: { exit: 1, runError: reason, refused: id, requests: [] } });
      };
      add("locked", true);
      if (ports.inputs[step.type].includes(field)) add("wired", false);
    }
  }
  return fixtures;
}

// Address each public input through the CLI. The final locked field stops the
// positive batch before a worker can run. A wired or locked input must be
// refused at its own node, even when it is conditional or normally optional.
export function inputCases(spec) {
  const assets = {
    image: { png: [2, 2, "#123456"] }, audio: { wav: { seconds: 0.1, rate: 8000 } },
    document: { text: "%PDF-1.4\n%%EOF", ext: "pdf" },
    model3d: { text: '{"asset":{"version":"2.0"},"scenes":[{}],"scene":0}', ext: "gltf" },
    video: { base64: "AAAAGGZ0eXBpc29tAAAAAGlzb21tcDQyAAAACG1kYXQ=", ext: "mp4" },
  };
  const refused = (code, id) => ({ exit: 1, runError: code, refused: id, requests: [] });
  const steps = [], inputs = {}, cases = [];
  for (const [type, n] of Object.entries(spec.nodes)) {
    if (!n.inputs.length) continue;
    const fields = type === "choice" ? { options: "one\ntwo" } :
      type === "model3d" ? { image: "https://example.invalid/still.png" } : {};
    steps.push(node(type, type, fields));
    for (const { field, kind } of n.inputs) {
      const key = type + "." + field;
      if (!["text", "textarea", "choice"].includes(kind) && !Object.hasOwn(assets, kind)) {
        throw new Error("Add an input example for " + key + " (" + kind + ")");
      }
      const value = Object.hasOwn(assets, kind) ? "@{{file:" + kind + "}}" : "two";
      inputs[key] = value;
      const args = { apiKey: null, inputs: { [key]: value }, assets: assets[kind] ? { [kind]: assets[kind] } : {} };
      cases.push({ ...args, name: "locked-" + key, graph: graph([node(type, type, { ...fields, locked: true })]),
        expect: refused("locked", type) });
      const [from, port] = source[kind] || source.text;
      cases.push({ ...args, name: "wired-" + key, graph: graph([node("src", from), node(type, type, fields)],
        [link("src", port, type, field)]), expect: refused("wired", type) });
    }
  }
  const count = Object.keys(inputs).length;
  steps.push(node("zz-control", "text", { locked: true }));
  inputs["zz-control.text"] = "stop";
  cases.push({ name: "every-input", graph: graph(steps), assets, apiKey: null, inputs, expect: refused("locked", "zz-control") });
  return { count, cases };
}

export const motionEdits = "provider/motion-answers#answers-with-small-mistakes";
export const noExamples = trainRequest;
export const badNetwork = "media/craft#trainnet-not-a-network";
export const trainedGame = "media/game-trained#request-only";
const replayFailures = new Set([faceRequest, motionEdits, noExamples, badNetwork, trainedGame]);

// Remove saved values and give them back through the command line. The original
// expectations and exact traces must still hold. A case with existing overrides
// can already address the same field by a display name, so leave it alone
// except for the reviewed pace override on a separate narrator.
export function replayCases(spec, entries) {
  const cases = [];
  let inputs = 0, settings = 0;
  for (const { id, path, case: c } of entries) {
    const namedCast = id === "run/voice-network#named-cast" && c?.settings &&
      Object.keys(c.settings).length === 1 && Object.hasOwn(c.settings, "n.pace");
    // Face Rig still needs its real upload and settings replay. Both requests
    // stop at the same mock HTTP error, before the local gesture model.
    // The Motion director batch mixes valid edits with deliberately bad diffs.
    // Train Network stops at an invalid input or a reply without examples.
    // The Game request stops before it can run either saved network.
    if (!c?.graph?.nodes || c.command && c.command !== "run" || (c.expect?.exit && !replayFailures.has(id)) ||
        c.inputs || (c.settings && !namedCast) || c.args || c.argv) continue;
    const test = structuredClone(c);
    for (const { id, type, fields } of test.graph.nodes) {
      const row = spec.nodes[type];
      if (!row || !fields || fields.locked || (namedCast && id === "n")) continue;
      const wired = new Set((test.graph.links || []).filter(l => l.to.node === id).map(l => l.to.port));
      const saved = { ...fields };
      // Keep the setting that enables a lone overlay's controls. With multiple
      // overlays the original port numbers alone make these addresses available.
      if (type === "composite" && saved.layout === "layer") {
        const slots = new Set([...wired].filter(p => /^image\d*$/.test(p)).map(p => Number(p.slice(5)) || 1));
        if (slots.size > 2) for (const slot of [...slots].sort((a, b) => a - b).slice(1)) {
          for (const axis of ["scale", "x", "y", "z"]) {
            const key = axis + slot;
            if (saved[key] == null || saved[key] === "" || wired.has(axis)) continue;
            (test.settings ??= {})[id + "." + key] = String(saved[key]);
            delete fields[key];
          }
        }
      }
      for (const group of ["inputs", "settings"]) for (const { field, kind, onlySet, when } of row[group]) {
        const value = saved[field];
        if (value == null || value === "" || typeof value === "object" || wired.has(field) ||
            onlySet || when && saved[when[0]] !== when[1]) continue;
        // @@ escapes a literal @. Supply inline pictures and audio as real files.
        let arg = String(value).replace(/^@/, "@@");
        if (group === "inputs" && !["choice", "text", "textarea"].includes(kind)) {
          arg = arg.replace(/^\{\{data:([^}]+)\}\}$/, "@{{file:$1}}");
        }
        (test[group] ??= {})[id + "." + field] = arg;
        // A broken --set must fail against a mock, never reach the local default on port 8787.
        if (type === "endpoint" && field === "url") fields.url = "{{base}}/unexpected";
        else delete fields[field];
      }
    }
    if (namedCast && !test.settings["v.cast"]) throw new Error("Missing named cast replay through --set");
    if (!test.inputs && !test.settings) continue;
    inputs += Object.keys(test.inputs || {}).length;
    settings += Object.keys(test.settings || {}).length;
    // The new case file lives in a temporary directory, away from the shared kit.
    for (const asset of Object.values(test.assets || {})) {
      if (asset.fixture) asset.fixture = resolve(dirname(path), asset.fixture);
    }
    cases.push({ ...test, name: id });
  }
  return { cases, inputs, settings };
}

// Removing a flag but leaving the value in the file can reproduce the exact
// same request. Record which addresses are actually supplied as arguments.
export function replayFields(cases) {
  return Object.fromEntries(cases.map(({ name, graph, inputs, settings }) => {
    const nodes = new Map(graph.nodes.map(n => [n.id, n]));
    const keys = { inputs: Object.keys(inputs ?? {}).sort(), settings: Object.keys(settings ?? {}).sort() };
    for (const key of [...keys.inputs, ...keys.settings]) {
      const dot = key.indexOf("."), node = nodes.get(key.slice(0, dot)), field = key.slice(dot + 1);
      if (dot < 1 || !node) throw new Error("Unknown replay target " + name + " " + key);
      if (!Object.hasOwn(node.fields ?? {}, field)) continue;
      if (node.type === "endpoint" && field === "url" && node.fields.url === "{{base}}/unexpected" &&
          settings?.[key] !== node.fields.url) continue;
      throw new Error("Replay would reuse the saved value in " + name + " " + key);
    }
    return [name, keys];
  }));
}

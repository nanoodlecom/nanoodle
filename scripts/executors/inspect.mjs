import { inspectApp } from "./apps.mjs";

// A matching mistake in three executors must still fail against the public table.
const wire = v => JSON.parse(JSON.stringify(v));

// A wire that passes validation must also change the public interface. A normal
// value feeding runIf remains an output. The generated gates do not use yes/no.
export function wireEffects(spec, probe, report, check) {
  if (!/^(incoming|outgoing|refused)-/.test(probe.name)) return;
  const nodes = new Map(probe.graph.nodes.map(n => [n.id, n.type]));
  const outputs = new Set(report.outputs.map(o => o.nodeId));
  const field = (id, name) => id + "." + name;
  const inputs = new Set(report.inputs.map(i => field(i.nodeId, i.field)));
  const settings = new Map(report.settings.map(s => [field(s.nodeId, s.field), s]));
  for (const { from, to } of probe.graph.links) {
    const target = spec.nodes[nodes.get(to.node)];
    const name = field(to.node, target.portAliases[to.port] || to.port);
    check("output." + from.node, to.port === "runIf", outputs.has(from.node));
    check("input." + name, false, inputs.has(name));
    check("setting." + name, false, settings.has(name));
    if (nodes.get(from.node) === "vframes") {
      const index = Number(/^frame([1-9]\d*)$/.exec(from.port)?.[1]);
      check("frameFloor." + from.node, index <= spec.maxFrames ? index : 1, settings.get(field(from.node, "frames"))?.min);
    }
  }
}

function defaults(nodes, name) {
  const inputs = [], outputs = [], settings = [];
  for (const [nodeId, n] of Object.entries(nodes)) {
    for (const s of n.inputs) {
      if (s.listed || name === "locked") continue;
      // Without a catalog or a supplied image, a 3D step needs a prompt.
      const prompt = nodeId === "model3d" && s.field === "prompt";
      const choice = s.kind === "choice";
      inputs.push({ nodeId, field: s.field, kind: s.kind, label: prompt ? "Prompt" : s.label,
        optional: name === "optional" || (!prompt && !!s.optional), ...(choice ? { options: [] } : { def: s.default }) });
    }
    if (n.runs !== "never") {
      const ports = n.outputNames ? n.outputNames.default.split("\n").map(name => ({ name, type: "text" })) : n.outputs;
      outputs.push({ nodeId, type: nodeId, ports });
    }
    for (const s of n.settings) {
      const { default: def, needs, onlySet, always, unlessSet, ...rest } = s;
      if (!onlySet && !needs) settings.push({ key: nodeId + "." + s.field, nodeId, ...rest, def,
        ...(name === "locked" && { locked: true }) });
    }
  }
  return wire({ inputs, outputs, settings });
}

// Only inspect the target nodes here. The sources have their own controls.
export function editableControls(probe, settings) {
  return Object.fromEntries(Object.keys(probe.editable).map(id => [id,
    settings.filter(s => s.nodeId === id && !s.locked).map(s => s.field).sort()]));
}

export function inspectContract(spec, site, probe, report, check) {
  const { name, graph } = probe;
  const alias = new Map(Object.entries(spec.nodes).flatMap(([type, n]) => n.aliases.map(a => [a.type, type])));
  check("contract", 1, report.contract);
  check("nodes", graph.nodes.map(n => ({ id: n.id, type: alias.get(n.type) || n.type })),
    report.nodes.map(({ id, type }) => ({ id, type })));
  check("warnings", probe.warnings, report.warnings.map(w => w.code));
  wireEffects(spec, probe, report, check);
  const keys = report.settings.map(s => s.key);
  check("uniqueSettings", [...new Set(keys)], keys);
  if (probe.app) inspectApp(spec, probe.app, report, check);
  if (probe.editable) check("editable", probe.editable, editableControls(probe, report.settings));
  if (probe.settings) {
    if (name === "dynamic-locked") {
      check("locked.inputs", [], report.inputs);
      check("locked.settings", [], report.settings.filter(s => !s.locked).map(s => s.key));
    }
    const byKey = new Map(report.settings.map(s => [s.key, s]));
    for (const wanted of probe.settings) {
      const actual = byKey.get(wanted.key);
      check("dynamic." + wanted.key, wire(wanted), actual && wire({ key: actual.key, nodeId: actual.nodeId,
        field: actual.field, kind: actual.kind, def: actual.def, when: actual.when }));
    }
  }
  if (["defaults", "optional", "locked"].includes(name)) {
    const actual = { inputs: report.inputs.map(({ key, title, ...rest }) => rest),
      outputs: report.outputs.map(({ key, ...rest }) => rest), settings: report.settings.map(({ title, ...rest }) => rest) };
    check("table", defaults(spec.nodes, name), actual);
  }
  if (name === "editor-save") {
    check("wired", false, report.inputs.some(i => i.nodeId === "join" && i.field === "a"));
    check("consumed", false, report.outputs.some(o => o.nodeId === "text"));
  }
  if (name.startsWith("options-") || name === "aliases" || name === "saved-setting-types") {
    const settings = new Map(report.settings.map(s => [s.key, s]));
    const outputs = new Map(report.outputs.map(o => [o.nodeId, o.ports]));
    for (const { id, type, fields } of graph.nodes) {
      const canonical = alias.get(type) || type;
      const n = spec.nodes[canonical];
      const controls = n.settings.map(s => s.field);
      const initial = alias.has(type) ? n.aliases.find(a => a.type === type).sets : fields;
      for (const [field, value] of Object.entries(initial || {})) {
        if (!controls.includes(field)) continue;
        const key = id + "." + field;
        check("settings." + key, value, settings.get(key)?.def);
      }
      const card = site.editor.registry[canonical];
      const label = alias.has(type) ? type : id.slice(type.length + 1);
      const variant = card?.variants[label];
      if (n.outputNames && fields[n.outputNames.field]) {
        const names = fields[n.outputNames.field].split("\n").slice(0, n.outputNames.max);
        check("named." + id, names, outputs.get(id)?.map(p => p.name));
      }
      // Decide's two route wires are internal. They are not terminal values.
      if (variant) {
        const primary = site.player.registry[canonical]?.primary[label]?.[0] || variant[0]?.name;
        const ports = canonical === "decide" ? card.outputs : variant;
        check("outputs." + id, ports.toSorted((a, b) => Number(b.name === primary) - Number(a.name === primary)), outputs.get(id));
      }
      if (id === "dropdown") {
        const select = report.inputs.find(i => i.nodeId === id && i.field === "selected");
        check("dropdown.options", fields.options.split("\n"), select?.options);
        check("dropdown.selected", fields.selected, select?.def);
      }
      if (id === "photo") check("photo.inputs", ["image", "prompt"], report.inputs.filter(i => i.nodeId === id).map(i => i.field));
    }
  }
}

// Wording can vary across SDKs (SPEC-report). Other fields, including order, cannot.
export function comparable(report) {
  return { ...report, warnings: report.warnings.map(({ message, ...rest }) => rest) };
}

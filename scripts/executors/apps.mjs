import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Keep the names used to address the graph, the exact wiring and the saved
// options. Moving cards, changing the sample picture or editing prose should
// leave this record alone. The complete files still go through inspect.
export function graphSurface(graph, { inputs, settings, outputs }) {
  const steps = Object.fromEntries(graph.nodes.map(n => [n.id, n.type]));
  const names = Object.fromEntries(graph.nodes.filter(n => n.name && n.type !== "comment").map(n => [n.id, n.name]));
  const choices = new Set(settings.filter(s => ["number", "boolean", "select", "model", "color"].includes(s.kind) ||
    ["voice", "language", "clip"].includes(s.field)).map(s => s.key));
  // The form hides some saved settings, including options sent straight to a model.
  const hidden = new Set(["modelOpts", "maxTokens", "response_format", "gap", "loras"]);
  const defaults = Object.fromEntries(graph.nodes.flatMap(({ id, fields }) =>
    Object.entries(fields || {}).filter(([key]) => choices.has(id + "." + key) || hidden.has(key))
      .map(([key, value]) => [id + "." + key, value])));
  const port = ({ node, port }) => node + "." + port;
  return { v: graph.v, steps, names, links: graph.links.map(({ from, to }) => [port(from), port(to)]), defaults,
    inputs: inputs.map(i => i.key), settings: settings.map(s => s.key), outputs };
}

function playerForm(graph, app, local, name, check) {
  const g = app.materialize(structuredClone(graph));
  check(name + ".requirements", { models: !local, endpoint: false, blocked: false, local }, { ...app.runRequirements(g) });
  const ends = app.deriveOutputs(g);
  const outputs = Object.fromEntries(ends.map(node => {
    const { name, type } = app.primaryOutputPort(node);
    return [node.id, { type: node.type, primary: { name, type } }];
  }));
  const saved = Object.fromEntries(graph.nodes.map(n => [n.id, n.fields || {}]));
  const control = ({ node, nodeId, field, kind, optional, options }) => ({
    key: nodeId + "." + field, nodeId, type: node.type, field, kind, optional: !!optional,
    value: saved[nodeId]?.[field], options: options?.map(o => Array.isArray(o) ? o[0] : o),
  });
  const inputs = Array.from(app.deriveInputs(g), control);
  const settings = Array.from(app.deriveSettings(g), control);
  return { form: { inputs, settings, outputs }, g, ends };
}

export function starterProbe(root, app, check) {
  const path = join(root, "noodle-graph.json");
  if (!existsSync(path)) return;
  try {
    const graph = JSON.parse(readFileSync(path, "utf8"));
    const { form } = playerForm(graph, app, false, "starter", check);
    return { surface: graphSurface(graph, form), probe: { name: "starter", graph, warnings: [], app: form } };
  } catch (error) {
    check("starter.graph", "readable starter workflow", error.message);
  }
}

// Directory programs are real, mixed graphs. Read only their JSON, never a
// sample upload or the result of a paid step. A review can show media that is
// not itself a terminal port. The exported CLI interface must stay unambiguous.
export async function directoryProbes(root, app, check) {
  const catalog = join(root, "apps/catalog.mjs");
  const programs = {}, cases = [];
  if (!existsSync(catalog)) return { programs, cases };
  const { apps } = await import(pathToFileURL(catalog).href);
  check("present", true, apps.length > 0);
  for (const entry of apps) {
    const { slug, graph: path, local, files, previews, details } = entry;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || Object.hasOwn(programs, slug) ||
        !/^\/examples\/(?:[\w-]+\/)+[\w.-]+\.json$/.test(path)) {
      check(String(slug), "unique app with an example graph", path);
      continue;
    }
    try {
      const graph = JSON.parse(readFileSync(join(root, path), "utf8"));
      const { form, g, ends } = playerForm(graph, app, local, slug, check);
      const reviewed = Array.from(app.reviewedMedia(g, ends), n => n.id);
      const visible = new Set([...Object.keys(form.outputs), ...reviewed]);
      const shown = previews.map(p => p.id);
      check(slug + ".previews", [], shown.filter(id => !visible.has(id)));
      const samples = Object.keys(files);
      check(slug + ".samples", [], samples.filter(id => !form.inputs.some(i => i.nodeId === id)));
      programs[slug] = { path, local, samples, details: details || [], previews: shown, reviewed, ...graphSurface(graph, form) };
      cases.push({ name: "app-" + slug, graph, warnings: [], app: form });
    } catch (error) {
      check(slug + ".graph", "readable app", error.message);
    }
  }
  return { programs, cases };
}

export function inspectApp(spec, app, report, check) {
  // The player lists results in file order, the CLI in execution order.
  // Match by step. Order within the ports of a step still determines primary.
  const outputs = Object.fromEntries(report.outputs.map(o => [o.nodeId, { type: o.type, primary: o.ports[0] }]));
  check("results", app.outputs, outputs);
  check("resultCount", Object.keys(app.outputs).length, report.outputs.length);
  const address = s => s.nodeId + "." + s.field;
  check("inputs", app.inputs.map(i => i.key), report.inputs.map(address));
  for (const group of ["inputs", "settings"]) {
    const rows = new Map(report[group].map(s => [address(s), s]));
    for (const { key, type, field, kind, optional, value, options } of app[group]) {
      const actual = rows.get(key);
      const where = group + "." + key;
      // The player presents a dropdown of ranks. The executors also accept
      // numeric ranks from saved workflows with gaps between picture ports.
      const order = type === "composite" && kind === "select" && /^z[0-9]+$/.test(field);
      check(where + ".kind", order ? "number" : kind, actual?.kind);
      if (!actual) continue;
      if (group === "inputs") check(where + ".optional", optional, !!actual.optional);
      else check(where + ".editable", true, !actual.locked);
      // A select without a fixed list gets suggestions from the active model.
      const declared = spec.nodes[type]?.[group].find(s => s.field === field);
      if (kind === "choice" || (declared?.options && !declared.open)) {
        check(where + ".options", Array.from(options || []).filter(Boolean), actual.options);
      }
      if (value != null && value !== "") {
        const url = kind === "model3d" && String(value).startsWith("examples/") ? "https://nanoodle.com/" : "";
        check(where + ".saved", url + value, String(actual.def));
      }
    }
  }
}

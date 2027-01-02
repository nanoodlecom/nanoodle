// Steps that an executor does not have yet. This is the only list.
//
// An entry leaves one step out for the executors it names, and for nobody else. Each of them has to answer
// unknown-node-type for that step. Any other answer fails the check, so an entry cannot outlive its gap. JavaScript
// has the original table and is never on the list. A step that is missing without an entry fails as it always did.
import { candidates, probes } from "./probes.mjs";

const why = "So far only JavaScript and the website can start the circuit kit that checks it.";
// needs: what the cases of the shared kit name under "requires". An executor that lacks it skips them in --full.
export const gaps = {
  circuit: { missing: ["py", "rs"], needs: "circuit-kit", why },
  case: { missing: ["py", "rs"], needs: "circuit-kit", why },
  program: { missing: ["py", "rs"], needs: "circuit-kit", why: "It is written for the board of a Circuit, which only JavaScript and the website can make so far." },
};

/** The steps that the list leaves out for this executor. */
export const lacks = (name, list = gaps) => Object.keys(list).filter(type => list[type].missing.includes(name));
export const uses = (graph, types) => Array.isArray(graph?.nodes) && graph.nodes.some(n => types.includes(n?.type));

/** An entry names a step of the JavaScript table, one of the two other executors and a reason in one line. */
export function checkGaps(spec, check, list = gaps) {
  for (const [type, { missing, needs, why }] of Object.entries(list)) {
    check(type + ".declared", true, Object.hasOwn(spec.nodes, type));
    check(type + ".missing", [], missing.filter((name, i) => !["py", "rs"].includes(name) || missing.indexOf(name) !== i));
    check(type + ".reason", true, missing.length > 0 && typeof needs === "string" && /^\S.*\S$/.test(why));
  }
}

/** What each executor is asked about: the table and the graphs made from it, without the steps that it lacks. extra are saved workflows. */
export function tables(names, spec, site, { ports = candidates(spec), cases = probes(spec, site, ports).cases, extra = [] } = {}, list = gaps) {
  return Object.fromEntries(names.map(name => {
    const types = lacks(name, list).filter(type => Object.hasOwn(spec.nodes, type));
    if (!types.length) return [name, { spec, ports, cases: [...cases, ...extra] }];
    const own = { ...spec, nodes: Object.fromEntries(Object.entries(spec.nodes).filter(([type]) => !types.includes(type))) };
    // The editor saves one of each card. Take the unknown cards and their wires out of that file too.
    const { graph } = site.editor, nodes = graph?.nodes.filter(n => !types.includes(n.type)), ids = new Set(nodes?.map(n => n.id));
    const saved = graph && { ...graph, nodes, links: graph.links.filter(l => ids.has(l.from.node) && ids.has(l.to.node)) };
    const ownPorts = candidates(own), ownCases = probes(own, { ...site, editor: { ...site.editor, graph: saved } }, ownPorts).cases;
    if (ownCases.some(c => uses(c.graph, types))) throw new Error("A graph in probes.mjs always has one of " + types.join(", ") + ". Leave it out when the table lacks the step.");
    return [name, { spec: own, ports: ownPorts, cases: [...ownCases, ...extra.filter(c => !uses(c.graph, types))] }];
  }));
}

/**
 * Who runs what. Every executor gets its own cases, and the first one gets all of them, to compare with. Equal cases run
 * once. suffix names the executors of a round when it is not all of them. It sets cases of one name apart in the report.
 */
export function deal(cmds, casesOf) {
  const rows = new Map(), texts = new Map(), rounds = new Map();
  for (const { name } of cmds) {
    const seen = new Map();
    for (const item of casesOf(name)) {
      if (!texts.has(item)) texts.set(item, JSON.stringify(item));
      const text = texts.get(item), nth = (seen.get(text) || 0) + 1, key = nth + text;
      seen.set(text, nth);
      if (!rows.has(key)) rows.set(key, { item, names: new Set([cmds[0].name]) });
      rows.get(key).names.add(name);
    }
  }
  for (const { item, names } of rows.values()) {
    const key = cmds.map(c => c.name).filter(name => names.has(name)).join("+");
    if (!rounds.has(key)) rounds.set(key, { suffix: names.size === cmds.length ? "" : "@" + key, cmds: cmds.filter(c => names.has(c.name)), cases: [] });
    rounds.get(key).cases.push(item);
  }
  return [...rounds.values()].sort((a, b) => b.cmds.length - a.cmds.length || (a.suffix < b.suffix ? -1 : 1));
}
/** Whether an executor ran the case with this name in the report. */
export function ranOn(label, name) {
  const only = /@((?:js|py|rs)(?:\+(?:js|py|rs))*)$/.exec(label)?.[1];
  return !only || only.split("+").includes(name);
}

/** The results of these rounds as one. A case names the executors that got it, and has no result of any other. */
export function merge(cmds, rounds, results) {
  const merged = { commands: cmds.map(({ name }) => ({ name })), summary: {}, coverage: {},
    cases: results.flatMap(({ cases }, i) => cases.map(c => ({ ...c, label: c.id + rounds[i].suffix, names: rounds[i].cmds.map(c => c.name) }))) };
  for (const { name } of cmds) {
    const sum = merged.summary[name] = { pass: 0, fail: 0, skip: 0 }, covered = merged.coverage[name] = {};
    for (const { summary, coverage } of results) {
      for (const key of Object.keys(sum)) sum[key] += summary[name]?.[key] ?? 0;
      for (const [type, id] of Object.entries(coverage?.[name] ?? {})) covered[type] ??= id;
    }
  }
  return merged;
}

/** One step of a listed type, to open and to run. checkGapAnswers says what has to come back. */
const gapCases = types => types.flatMap(type => {
  const graph = { v: 1, nodes: [{ id: "step", type, fields: {} }], links: [] };
  return [{ name: type + "-inspect", command: "inspect", graph, apiKey: null, expect: { exit: 0 } }, { name: type + "-run", graph, apiKey: null, expect: { exit: 1 } }];
});
/** The entries as rounds: those who lack the same steps answer together. */
export function gapRounds(cmds, list = gaps) {
  const groups = Map.groupBy(Object.keys(list), type => cmds.filter(c => list[type].missing.includes(c.name)).map(c => c.name).join("+"));
  return [...groups].filter(([key]) => key).map(([key, types]) => ({ suffix: "@" + key, cmds: cmds.filter(c => key.split("+").includes(c.name)), cases: gapCases(types) }));
}

/**
 * An executor that lacks a step opens the graph with a warning, offers nothing of the step, and refuses to run it before
 * any request. Anything else fails: it learned the step, or it fails in another way than an unknown step should.
 */
export function checkGapAnswers({ cases }, check) {
  const codes = list => (Array.isArray(list) ? list : [list]).map(e => [e?.code, e?.nodeId]), unknown = [["unknown-node-type", "step"]];
  for (const { id, label, names, results } of cases) for (const name of names) {
    const { exit, report, requests } = results[name]?.detail ?? {};
    const said = { exit, requests: requests?.length, warnings: codes(report?.warnings) };
    if (id.endsWith("-inspect")) check(name + "." + label, { exit: 0, requests: 0, warnings: unknown, inputs: [], outputs: [], settings: [] },
      { ...said, inputs: report?.inputs, outputs: report?.outputs, settings: report?.settings });
    else check(name + "." + label, { exit: 1, requests: 0, warnings: unknown, errors: unknown, runError: "unknown-node-type", costUsd: 0, started: [] },
      { ...said, errors: codes(report?.errors), runError: report?.runError?.code, costUsd: report?.costUsd, started: Object.keys(report?.nodes ?? {}) });
  }
}

/**
 * What inspect has to say of a saved workflow in an executor that lacks some of its steps: the same as JavaScript, without
 * the inputs, outputs and settings of these steps, and one unknown-node-type for each of them. Other graphs stay as they are.
 * plain() takes the wording out of the warnings, which each executor writes itself.
 */
export function inspectedWithout(name, graph, report, list = gaps) {
  const types = lacks(name, list);
  if (!uses(graph, types)) return report;
  const gone = graph.nodes.filter(n => types.includes(n.type)).map(n => n.id), rest = Object.fromEntries(["inputs", "outputs", "settings"].map(key => [key, report[key].filter(e => !gone.includes(e.nodeId))]));
  return { ...report, ...rest, warnings: [...report.warnings, ...gone.map(nodeId => ({ code: "unknown-node-type", nodeId }))] };
}
export const plain = report => ({ ...report, warnings: report.warnings.map(({ message, ...rest }) => rest) });

/** The whole shared kit: an executor skips the cases of the steps it lacks. known tells checkRuns which skips and blanks are on the list. */
export function fullKit(cmds, entries, list = gaps) {
  const graphs = new Map(entries.map(c => [c.id, c.case?.graph]));
  return {
    cmds: cmds.map(c => lacks(c.name, list).length ? { ...c, lacks: new Set([...c.lacks ?? [], ...lacks(c.name, list).map(type => list[type].needs)]) } : c),
    known: {
      types: name => lacks(name, list),
      skips: (id, name, reason) => lacks(name, list).some(type => uses(graphs.get(id), [type]) && reason === "this command lacks " + list[type].needs),
    },
  };
}

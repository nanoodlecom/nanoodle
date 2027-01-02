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
    check(type + ".reason", true, missing.length > 0 && typeof needs === "string" && /^\S+$/.test(needs) &&
      typeof why === "string" && /^\S(?:.*\S)?$/.test(why));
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
const roundSuffix = /@((?:js|py|rs)(?:\+(?:js|py|rs))*)$/;
export const scenarioId = label => label.replace(roundSuffix, "");

/** Whether an executor ran the case with this name in the report. */
export function ranOn(label, name) {
  const only = roundSuffix.exec(label)?.[1];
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
  const code = "unknown-node-type", warnings = [{ code, nodeId: "step" }];
  // As in ordinary protocol traces, only wording and Python's matching node_id alias may vary.
  const withoutMessage = value => {
    const entry = { ...value };
    delete entry.message;
    return entry;
  };
  for (const { id, label, names, results } of cases) for (const name of names) {
    const { exit, report, requests } = results[name]?.detail ?? {};
    if (!report || typeof report !== "object" || Array.isArray(report)) {
      check(name + "." + label, "JSON report", "missing or malformed");
      continue;
    }
    const type = id.replace(/-(inspect|run)$/, ""), said = { ...report, exit, requests: Array.isArray(requests) ? requests.length : undefined };
    if (Array.isArray(said.warnings)) said.warnings = said.warnings.map(withoutMessage);
    if (Array.isArray(said.errors)) said.errors = said.errors.map(error => {
      const entry = withoutMessage(error);
      if (name === "py" && entry.node_id === entry.nodeId) delete entry.node_id;
      return entry;
    });
    if (said.runError) said.runError = withoutMessage(said.runError);
    const expected = id.endsWith("-inspect")
      ? { exit: 0, nodes: [{ id: "step", type, name: null }], inputs: [], outputs: [], settings: [] }
      : { exit: 1, nodes: {}, outputs: {}, costUsd: 0, costExact: true, remainingBalance: null, gated: [], payments: [], promptTrims: [],
        errors: [{ code, nodeId: "step", name: type }], runError: { code } };
    check(name + "." + label, { contract: 1, requests: 0, warnings, ...expected }, said);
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

// The kit skips by feature, whereas the basic protocol check selects by graph. Keep the two in
// sync, including cases outside the basic selection. A replacement graph can hide the actual step.
export function checkGapFixtures(entries, check, list = gaps) {
  const tags = new Set(Object.values(list).map(g => g.needs));
  for (const { id, case: fixture } of entries) {
    const required = Array.isArray(fixture?.requires) ? fixture.requires.filter(tag => tags.has(tag)) : [];
    const types = Object.keys(list).filter(type => uses(fixture?.graph, [type]));
    if (!types.length && !required.length) continue;
    check(id + ".requires", [...new Set(types.map(type => list[type].needs))].sort(), required.sort());
    check(id + ".graph", [], ["argv", "graphArg", "graphText", "graphFile"].filter(k => k in fixture));
    // Several types can share a tag until one CLI learns just one of them. Then the tag
    // would also suppress a case that CLI can run, even though its graph has no missing type.
    for (const name of ["py", "rs"]) {
      const missing = lacks(name, list);
      check(id + "." + name + ".skip", missing.some(type => types.includes(type)), missing.some(type => required.includes(list[type].needs)));
    }
  }
}

/** The whole shared kit: an executor skips the cases of the steps it lacks. known tells checkRuns which skips and blanks are on the list. */
export function fullKit(cmds, entries, list = gaps) {
  const fixtures = new Map(entries.map(c => [c.id, c.case]));
  const missing = (id, name) => lacks(name, list).filter(type => uses(fixtures.get(id)?.graph, [type]));
  const rust = cmds.find(c => c.name === "rs")?.lacks;
  return {
    cmds: cmds.map(c => lacks(c.name, list).length ? { ...c, lacks: new Set([...c.lacks ?? [], ...lacks(c.name, list).map(type => list[type].needs)]) } : c),
    known: {
      types: name => lacks(name, list),
      blocked: (id, name) => missing(id, name).length > 0,
      covered(id, type, observed) {
        const nodes = fixtures.get(id)?.graph?.nodes;
        return observed?.exit === 0 && Array.isArray(nodes) && nodes.some(n => n?.type === type && observed.nodes?.[n.id] === "done");
      },
      skips(id, name, reason) {
        const fixture = fixtures.get(id), needs = fixture?.requires;
        if (!Array.isArray(needs)) return false;
        const matches = tag => needs.includes(tag) && reason === "this command lacks " + tag;
        const types = missing(id, name);
        if (types.length) return types.some(type => matches(list[type].needs));
        if (name === "rs") {
          const command = fixture.argv?.[0] ?? fixture.command ?? "run", args = fixture.argv ?? fixture.args;
          if (matches("x402") && rust?.has("x402") && command === "run" && Array.isArray(args) && args.includes("--pay")) return true;
          if (matches("estimate") && rust?.has("estimate") && command === "estimate") return true;
        }
        return id === "media/encoder#another-encoder" && needs.includes("h264-fallback") && reason === "no working H.264 encoder besides libx264";
      },
    },
  };
}

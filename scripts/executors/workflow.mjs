export const replacement = { text: '{"first":"gold","second":"green"}', sep: " + " };

// Do not replay an unexpected step in the browser, player or CLI, even if
// the editor silently added it to a saved file.
export function checkLocalFiles({ before, edited }) {
  for (const file of [before.saved, before.shared, edited]) {
    const steps = file.nodes.map(n => n.id + "." + n.type).sort().join(" ");
    if (steps !== "finish.join parts.split source.text") throw new Error("Review local workflow steps before replay: " + steps);
  }
}

// Run in the actual editor. The split outputs have names chosen by the user,
// and are deliberately connected in reverse order. All three steps are local.
export async function editorWorkflow({ applyGraphData, byId, runningNodes, NODE_TYPES, serializeGraph, shareableGraph, buildShareUrl }) {
  const node = (id, type, x, fields) => ({ id, type, name: id, x, y: 50, fields });
  const wire = (id, from, port, to, input) => ({ id, from: { node: from, port }, to: { node: to, port: input } });
  applyGraphData({
    v: 1, view: { panX: 0, panY: 0, scale: 1 },
    nodes: [
      node("source", "text", 0, { text: '{"first":"amber","second":"blue"}' }),
      node("parts", "split", 420, { names: "first\nsecond" }),
      node("finish", "join", 840, { sep: " / " }),
    ],
    links: [wire("1", "source", "text", "parts", "text"),
      wire("2", "parts", "second", "finish", "a"), wire("3", "parts", "first", "finish", "b")],
  });

  const reuse = document.getElementById("reuse");
  const steps = [];
  let calls = 0;
  const run = async () => {
    const started = Date.now();
    document.getElementById("run").click();
    do {
      await new Promise(resolve => setTimeout(resolve, 20));
      if (Date.now() - started > 30_000) throw new Error("Local Text → Split → Join did not finish");
    } while (runningNodes.size);
    steps.push({ result: byId("finish").out?.text, calls, ...(reuse && { reuse: reuse.checked }) });
  };
  // Count actual executions, not changes in the result or a copy of its object.
  const split = NODE_TYPES.split.run;
  NODE_TYPES.split.run = function (...args) {
    calls++;
    return split.apply(this, args);
  };
  try {
    await run();
    const files = () => structuredClone({ saved: serializeGraph(), shared: shareableGraph() });
    const before = files();
    if (reuse) {
      await run();
      if (!reuse.closest("[hidden]")) reuse.click();
      await run();
    }
    const after = files();
    const text = byId("source").el.querySelector('[data-f="text"]');
    text.value = '{"first":"gold","second":"blue"}';
    text.dispatchEvent(new Event("input", { bubbles: true }));
    text.dispatchEvent(new Event("change", { bubbles: true }));
    await run();
    const edited = shareableGraph();
    const share = async () => new URL(await buildShareUrl("workflow")).hash;
    const g = await share(), compression = window.CompressionStream;
    try {
      // Exercise the browser fallback using the same editor and graph.
      window.CompressionStream = undefined;
      return { before, after, edited, steps, links: { g, j: await share() } };
    } finally {
      window.CompressionStream = compression;
    }
  } finally {
    NODE_TYPES.split.run = split;
  }
}

// The player gets the real files from the editor, with no results or reuse
// state carried over. Give these same files to each command-line executor.
export async function playWorkflow(app, { before, edited }) {
  const values = [];
  for (const file of [before.saved, edited]) {
    const live = app.materialize(structuredClone(file));
    await app.runGraph(live, {});
    values.push(live.nodes.find(n => n.id === "finish")?.out?.text);
  }
  return values;
}

export function workflowCases({ before, after, steps, edited: shared, player, library, links, advertised }, hasReuse, check) {
  const first = "blue / amber", edited = "blue / gold", overridden = "green + gold";
  // Earlier versions have no switch. On newer editors the default is fresh,
  // reuse is explicit and a real edit must invalidate the kept intermediate.
  check("runs", hasReuse ? [
    { result: first, calls: 1, reuse: false }, { result: first, calls: 2, reuse: false },
    { result: first, calls: 2, reuse: true }, { result: edited, calls: 3, reuse: true },
  ] : [{ result: first, calls: 1 }, { result: edited, calls: 2 }], steps);
  // The canvas can pan to the result. Compare every field of both files
  // except the viewport, and still give the original files to the CLIs.
  const contents = ({ view, ...file }) => file;
  for (const key of ["saved", "shared"]) check("reuse." + key, contents(before[key]), contents(after[key]));
  check("player", [first, edited], player);
  if (library) {
    const fields = id => shared.nodes.find(n => n.id === id).fields;
    check("library.defaults", [fields("source").text, fields("finish").sep], library.values);
    check("library.runs", [edited, overridden], library.results);
  }
  const test = (name, graph, finish) => ({
    name, ...(typeof graph === "string" ? { graphArg: graph } : { graph }), apiKey: null,
    expect: { statuses: { source: "done", parts: "done", finish: "done" }, outputs: { finish }, costUsd: 0,
      requests: [], warnings: [] },
  });
  const cases = [
    test("saved", before.saved, first), test("shared", shared, edited),
    { ...test("overridden", shared, overridden),
      inputs: { "source.text": replacement.text }, settings: { "finish.sep": replacement.sep } },
  ];
  if (links) {
    for (const kind of ["g", "j"]) cases.push(test("editor-" + kind, links[kind], edited));
    if (links.a) cases.push(test("player-a", links.a, edited));
    if (links.plainApp) cases.push(test("player-a-uncompressed", links.plainApp, edited));
    if (links.patch) {
      check("directory.version", advertised.player, advertised.directory);
      cases.push({ name: "directory-j", command: "inspect", graphArg: links.patch.fragment, apiKey: null,
        expect: { warnings: 0, requests: [], report: {
          inputs: [{ nodeId: "patch", field: "text", def: links.patch.words }],
          outputs: [{ nodeId: "patch", ports: [{ name: "image", type: "image" }] }],
        } } });
    }
    // The editor-to-player handoff is private to the browser.
    cases.push({ name: "internal-link", graphArg: links.g.replace("#g=", "#ga="), apiKey: null,
      expect: { exit: 1, runError: "invalid-graph", refused: true, requests: [] } });
  }
  return cases;
}

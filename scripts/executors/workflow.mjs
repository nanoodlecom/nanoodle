import { isDeepStrictEqual } from "node:util";

export const replacement = { text: '{"first":"gold","second":"green"}', sep: " + " };

// The split outputs have names chosen by the user and are deliberately
// connected in reverse order. All three steps are local.
export function localWorkflow(first = "amber") {
  const node = (id, type, x, fields) => ({ id, type, name: id, x, y: 50, fields });
  const wire = (id, from, port, to, input) => ({ id, from: { node: from, port }, to: { node: to, port: input } });
  return {
    v: 1, view: { panX: 0, panY: 0, scale: 1 },
    nodes: [
      node("source", "text", 0, { text: JSON.stringify({ first, second: "blue" }) }),
      node("parts", "split", 420, { names: "first\nsecond" }),
      node("finish", "join", 840, { sep: " / " }),
    ],
    links: [wire("1", "source", "text", "parts", "text"),
      wire("2", "parts", "second", "finish", "a"), wire("3", "parts", "first", "finish", "b")],
  };
}

// Before replay, compare the whole graph with the fixture, even if the
// serializer and the download changed together. Reopening advances the ID
// counter and the canvas may have panned to the result.
function checkLocalGraph(file, first) {
  const expected = localWorkflow(first);
  const steps = nodes => nodes.map(n => n?.id + "." + n?.type).sort().join(" ");
  if (!Array.isArray(file?.nodes)) throw new Error("Expected a local workflow with nodes");
  if (steps(file.nodes) !== steps(expected.nodes)) throw new Error("Review local workflow steps before replay: " + steps(file.nodes));
  for (const counter of ["nid", "lid"]) if (Number.isSafeInteger(file[counter])) expected[counter] = file[counter];
  const { panX, panY, scale } = file.view || {};
  if ([panX, panY, scale].every(Number.isFinite)) expected.view = { panX, panY, scale };
  if (!isDeepStrictEqual(file, expected)) throw new Error("Review local workflow fields, links or metadata before replay");
}

export function checkLocalFiles({ before, edited }) {
  checkLocalGraph(before.saved);
  checkLocalGraph(before.shared);
  checkLocalGraph(edited, "gold");
}

export function checkWorkflowDownload({ name, text, type, accept }, saved) {
  const extension = typeof name === "string" && /^[^/\\:\x00-\x1f]+(\.(?:noodle|json))$/.exec(name)?.[1];
  if (!extension) throw new Error("Expected a local .noodle or .json workflow filename");
  if (type !== "application/json") throw new Error("Expected an application/json workflow Blob");
  const tokens = (accept || "").split(",").map(s => s.trim()).filter(Boolean).sort();
  if (!tokens.includes(extension) && !tokens.includes(type)) throw new Error("Open does not accept the saved workflow format");
  let file;
  try { file = JSON.parse(text); } catch { throw new Error("Save produced invalid workflow JSON"); }
  if (!file || typeof file !== "object" || Array.isArray(file)) throw new Error("Expected a workflow object from Save");
  const { name: title, ...graph } = file;
  if (title !== undefined && (typeof title !== "string" || !title.trim() || /[:/\\\x00-\x1f]/.test(title))) {
    throw new Error("Expected a plain workflow title");
  }
  if (!isDeepStrictEqual(graph, saved)) throw new Error("Save changed the serialized workflow");
  checkLocalGraph(graph);
  return { extension, type, accept: tokens, keys: Object.keys(file).sort() };
}

// Save clicks a detached anchor. Match its exact object URL to the real
// Blob without fetching a URL or letting Chrome write a file.
async function captureWorkflow() {
  const save = document.querySelector("#save:enabled"), input = document.querySelector("#loadfile[type=file]");
  if (!save || save.hidden || !input) throw new Error("Missing workflow Save or Open control");
  const anchors = HTMLAnchorElement.prototype, click = Object.getOwnPropertyDescriptor(anchors, "click");
  const create = URL.createObjectURL, blobs = new Map();
  let timer;
  try {
    URL.createObjectURL = function (blob) {
      const href = create.call(this, blob);
      blobs.set(href, blob);
      return href;
    };
    const capture = new Promise(resolve => {
      anchors.click = function () { resolve({ name: this.download, blob: blobs.get(this.href) }); };
    }).then(async ({ name, blob }) => {
      if (!(blob instanceof Blob) || !blob.size || blob.size > 1_000_000) throw new Error("Expected a small local workflow Blob from Save");
      const bytes = await blob.arrayBuffer();
      let text;
      try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
      catch { throw new Error("Save produced invalid UTF-8"); }
      return { name, text, type: blob.type, accept: input.accept };
    });
    save.click();
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error("Save did not produce a workflow download")), 5000);
    });
    return await Promise.race([capture, timeout]);
  } finally {
    clearTimeout(timer);
    URL.createObjectURL = create;
    if (click) Object.defineProperty(anchors, "click", click);
    else delete anchors.click;
  }
}

async function runEditor(action = "run") {
  const started = Date.now();
  if (action === "ctrl" || action === "cmd") {
    document.activeElement?.blur();
    const key = new KeyboardEvent("keydown", { bubbles: true, cancelable: true,
      key: "Enter", ctrlKey: action === "ctrl", metaKey: action === "cmd" });
    document.body.dispatchEvent(key);
    if (!key.defaultPrevented) throw new Error("The editor did not handle " + action + "+Enter.");
  } else {
    const button = document.getElementById(action);
    if (button.hidden || button.disabled) throw new Error("The editor did not enable " + action + ".");
    button.click();
  }
  do {
    await new Promise(resolve => setTimeout(resolve, 20));
    if (Date.now() - started > 30_000) throw new Error("Local Text → Split → Join did not finish");
  } while (runningNodes.size);
  return byId("finish").out?.text;
}

export async function editorWorkflow(initial, capture, runEditor) {
  applyGraphData(initial);
  const reuse = document.getElementById("reuse"), rerun = document.getElementById("rerun");
  const steps = [];
  let calls = 0;
  const run = async (action = "run") => {
    const result = await runEditor(action);
    steps.push({ result, calls, ...(reuse && { reuse: reuse.checked }), ...(rerun && { action }) });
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
    const before = files(), download = await capture();
    if (rerun) {
      await run();
      await run("rerun");
      await run("ctrl");
      await run("cmd");
    } else if (reuse) {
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
      return { before, after, edited, steps, download, links: { g, j: await share() } };
    } finally {
      window.CompressionStream = compression;
    }
  } finally {
    NODE_TYPES.split.run = split;
  }
}

// Wait for Open to replace the edited canvas, not merely finish reading the
// file. This also exercises the legacy .json path on earlier editors.
async function reopenWorkflow({ name, text, type }) {
  const input = document.getElementById("loadfile"), previous = byId("source");
  const transfer = new DataTransfer();
  transfer.items.add(new File([text], name, { type }));
  input.files = transfer.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
  const started = Date.now();
  while (byId("source") === previous) {
    if (Date.now() - started > 5000) throw new Error("Open did not restore the saved workflow");
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  return serializeGraph();
}

export async function readWorkflow(run) {
  const workflow = await run(`(${editorWorkflow})(${JSON.stringify(localWorkflow())}, ${captureWorkflow}, ${runEditor})`);
  const { download, before } = workflow;
  checkLocalFiles(workflow);
  const workflowFile = checkWorkflowDownload(download, before.saved);
  const restored = await run(`(${reopenWorkflow})(${JSON.stringify(download)})`);
  checkLocalGraph(restored);
  if (await run(`(${runEditor})()`) !== "blue / amber") throw new Error("Reopened workflow did not produce blue / amber");
  workflow.download = { name: download.name, text: download.text };
  return { workflow, workflowFile };
}

// Run the serializer's output, the edited share and the actual download
// separately. Save can include metadata outside the serialized graph.
export async function playWorkflow(app, { before, edited, download }) {
  const values = [];
  for (const file of [before.saved, edited, JSON.parse(download.text)]) {
    const live = app.materialize(structuredClone(file));
    await app.runGraph(live, {});
    values.push(live.nodes.find(n => n.id === "finish")?.out?.text);
  }
  return values;
}

export function workflowCases({ before, after, steps, edited: shared, player, library, links, advertised }, controls, check, downloadPath) {
  const first = "blue / amber", edited = "blue / gold", overridden = "green + gold";
  // Check which steps were executed, even when fresh and cached outputs are
  // identical. Older editors offered a reuse checkbox or only a Run button.
  check("runs", controls.rerun ? [
    { action: "run", result: first, calls: 1 }, { action: "run", result: first, calls: 1 },
    { action: "rerun", result: first, calls: 2 }, { action: "ctrl", result: first, calls: 3 },
    { action: "cmd", result: first, calls: 4 }, { action: "run", result: edited, calls: 5 },
  ] : controls.reuse ? [
    { result: first, calls: 1, reuse: false }, { result: first, calls: 2, reuse: false },
    { result: first, calls: 2, reuse: true }, { result: edited, calls: 3, reuse: true },
  ] : [{ result: first, calls: 1 }, { result: edited, calls: 2 }], steps);
  // The canvas can pan to the result. Compare every field of both files
  // except the viewport, and still give the original files to the CLIs.
  const contents = ({ view, ...file }) => file;
  for (const key of ["saved", "shared"]) check("reuse." + key, contents(before[key]), contents(after[key]));
  check("player", downloadPath ? [first, edited, first] : [first, edited], player);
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
  const override = (name, graph) => ({
    ...test(name, graph, overridden),
    inputs: { "source.text": replacement.text }, settings: { "finish.sep": replacement.sep },
  });
  const cases = [test("saved", before.saved, first), test("shared", shared, edited), override("overridden", shared)];
  if (downloadPath) {
    // graphArg hands the original file to the CLI. Passing a graph object
    // would make the conformance kit serialize it again as graph.json.
    cases.push({ name: "download-inspect", command: "inspect", graphArg: downloadPath, apiKey: null,
      expect: { warnings: 0, requests: [], report: {
        inputs: [{ nodeId: "source", field: "text", def: '{"first":"amber","second":"blue"}' }],
        settings: [
          { nodeId: "parts", field: "missing", def: "stop", options: ["stop", "empty"] },
          { nodeId: "finish", field: "sep", def: " / " },
        ],
        outputs: [{ nodeId: "finish", ports: [{ name: "text", type: "text" }] }],
      } } },
      test("download", downloadPath, first), override("download-overridden", downloadPath));
  }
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

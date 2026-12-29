#!/usr/bin/env node
/**
 * Rows that add several wired nodes ("Continue with", "Connect through"), run from the real editor code with the
 * shipped engine and a small stand-in for the page. No browser, no network.
 */
import { menuFilter } from "./eval-branch.mjs";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";
import { editorSource as SRC, editorVM, videoRules } from "./lib/editor-vm.mjs";
import { buildBranch, createBranchEngine, readState, validateBranch } from "../vendor/next-action/branch.mjs";
import data from "../vendor/next-action/branch-data.mjs";
import { template } from "./bake-branch-data.mjs";
import { inAllLanguages } from "./lib/editor-i18n.mjs";

let failed = 0, passed = 0;
const ok = (c, m) => { if (c) passed++; else { failed++; console.error("✗ branch-menus: " + m); } };
const line = (name) => { const m = SRC.match(new RegExp("^(?:const|let) " + name + "\\b.*$", "m")); if (!m) throw new Error("Missing editor constant " + name); return m[0]; };

// ---- a page with just enough in it ------------------------------------------------
const TITLES = { ivideo: "Image→Video", upload: "Image input" }, KINDS = { llm: "chat", vision: "chat", image: "image", edit: "image", ivideo: "video", tvideo: "video", vedit: "video", tts: "audio", music: "audio", model3d: "model3d" };
const NODE_TYPES = Object.fromEntries(data.spec.types.map((k) => [k, { title: TITLES[k] || k[0].toUpperCase() + k.slice(1), desc: "", group: "Nodes", icon: "*", modelKind: KINDS[k], imageInputs: k === "llm" ? "vision" : k === "edit" ? { multi: true } : undefined,
  outputs: data.spec.outs[k].map(([name, type]) => ({ name, type })) }]));
NODE_TYPES.comment = { title: "Note", desc: "", group: "Notes", note: true, outputs: [] };
const el = (props) => ({ hidden: false, style: {}, classes: new Set(), get classList() { const s = this.classes; return { add: (c) => s.add(c), remove: (c) => s.delete(c), contains: (c) => s.has(c), toggle: (c, on) => (on ? s.add(c) : s.delete(c)) }; }, focus() {}, scrollIntoView() {}, ...props });
/** The rows and headings of a menu, in order, for the handful of selectors the editor uses. */
function menu() {
  let items = [];
  const input = el({ value: "" }), test = (i, sel) => sel.split(",").some((s) => {
    s = s.trim();
    if (s === ".grp") return i.grp;
    if (i.grp || !s.startsWith("button")) return false;
    if (s === "button.branch") return i.branchOnly;
    return (!s.includes("[data-type]") || i.dataset.type !== undefined) && (!s.includes("[data-branch]") || i.dataset.branch !== undefined) && (!s.includes(":not([hidden])") || !i.hidden) && (!/button\[hidden\]/.test(s) || i.hidden) && (!s.includes(".sel") || i.classes.has("sel"));
  });
  const m = el({
    querySelector: (sel) => (sel === "input" ? input : items.find((i) => test(i, sel)) || null), querySelectorAll: (sel) => items.filter((i) => test(i, sel)), contains: () => false,
    input, items: () => items,
  });
  return Object.defineProperty(m, "innerHTML", {
    set(html) {
      items = [...html.matchAll(/<button([^>]*)>([\s\S]*?)<\/button>|<div class="grp"[^>]*>([^<]*)/g)].map(([, attrs, body, grp]) => {
        const read = (n) => (attrs?.match(new RegExp(n + '="([^"]*)"')) || [])[1];
        return el(grp !== undefined && !attrs ? { grp: true, text: grp } : { dataset: { type: read("data-type"), branch: read("data-branch"), uses: read("data-uses")?.replace(/&quot;/g, '"') }, branchOnly: /class="branch"/.test(attrs), aria: read("aria-label"), text: body.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|"), click() { this.onclick(); } });
      });
      for (const i of items) i.matches = (sel) => test(i, sel);
      items.forEach((i, k) => { i.nextElementSibling = items[k + 1]; });
    },
  });
}

/** The editor's side is under test, so the rows are written here and run through the real decoder: a retrain cannot move them. */
function written(rows) {
  const kept = new Map(), compute = (graph, query) => {
    const c = readState(graph, query, data.spec), found = (rows[query.mode] || []).map((t) => buildBranch(template(data.spec, ...t), c)).filter((b) => b && validateBranch(b, c).ok);
    return { rows: found.map((b) => ({ ...b, confidence: 1 })) };
  };
  return { compute, prepare: (g, q) => kept.set(JSON.stringify(q), compute(g, q)), peek: (g, q) => kept.get(JSON.stringify(q)) || null, validate: (b, g, q) => validateBranch(b, g, q, data.spec) };
}
/** Without `rows` the shipped engine answers. */
function editor({ nodes, links, na = true, vision = true, selected = null, rows = null }) {
  const pages = { quickadd: menu(), addlist: menu(), addpop: el({ querySelector: () => el({}) }) }, notices = [];
  const socket = (n, dir, port, type) => ({ dataset: { node: n.id, port, dir, ptype: type }, classList: { contains: (c) => c === "filled" && env.graph.links.some((l) => l.to.node === n.id && l.to.port === port) }, closest: () => env.folds?.[n.id + "." + port] || null });
  const sockets = (n, dir) => {
    if (dir === "out") return data.spec.outs[n.type].map(([p, t]) => socket(n, dir, p, t));
    return data.spec.ins[n.type].flatMap(([name, type, flags]) => {
      if (/[#*]$/.test(name)) {
        const stem = name.slice(0, -1), used = env.graph.links.filter((l) => l.to.node === n.id && l.to.port.startsWith(stem)).length;
        if (flags.includes("g") && n.type === "llm" && n.fields.model !== "sees") return [];
        return Array.from({ length: used + 1 }, (_, i) => socket(n, dir, name.endsWith("*") && !i ? stem : stem + (i + 1), type));
      }
      return flags.includes("g") && type !== "model3d" ? [] : [socket(n, dir, name, type)];
    });
  };
  const card = (n) => { n.el = el({ dataset: { status: "idle" }, offsetWidth: 200, offsetHeight: 180, querySelectorAll: (sel) => sockets(n, sel.includes('"out"') ? "out" : "in") }); return n; };
  const engine = rows ? written(rows) : createBranchEngine(data, { idle: (f) => f() });
  let next = 100;
  const env = {
    NODE_TYPES, console: { warn() {} }, LANG: "en", t: (s) => s, esc: (s) => String(s).replace(/"/g, "&quot;"), geoOn: () => na, window: { __nextAction: na ? { branches: engine } : undefined },
    graph: { nodes: nodes.map(([id, type, x, y = 0, fields = {}]) => ({ id, type, x, y, fields, el: null })), links: links.map(([a, b], i) => ({ id: "l" + i, from: { node: a.split(".")[0], port: a.split(".")[1] }, to: { node: b.split(".")[0], port: b.split(".")[1] } })) },
    selected: null, multiSel: new Set(), undoMuted: false, undoStack: [], redoStack: [{ s: "a redo step" }], nid: 1, lid: 1,
    byId: (id) => env.graph.nodes.find((n) => n.id === id), outputsOf: (n) => NODE_TYPES[n.type].outputs, world: { querySelectorAll: () => env.graph.nodes.filter((n) => n.type !== "comment").flatMap((n) => sockets(n, "in")) },
    catalogs: { chat: [{ id: "blind" }, ...(vision ? [{ id: "sees", vision: true }] : [])] }, defModelFor: (type) => (type === "llm" ? "blind" : "default"), passesFilter: () => true, imageDefaultOk: () => true, MODEL3D_TEXT_DEFAULT: "text-3d",
    model3dInputMods: () => ({ image: true, text: false }), modelHasImageRole: () => false, videoExtraPorts: () => ({ ref: { cap: 9 } }), videoTakesBackground: () => false, modelTakesCharacter: () => false, mediaToggle: () => false, IMG_INPUT_ROLES: {}, decideModelId: (m) => m, decideImageLimits: () => null,
    snap: () => JSON.stringify([env.graph.nodes.map(({ id, type, x, y, fields, name }) => ({ id, type, x, y, fields, name })), env.graph.links]),
    _snap: () => env.snap(), pushUndo() { if (env.undoMuted) return; env.undoStack.push({ s: env.snap() }); env.redoStack.length = 0; },
    addNode(type, x, y, fields) { env.pushUndo(); const n = card({ id: "n" + next++, type, x, y, fields: { ...fields } }); env.graph.nodes.push(n); return n; },
    removeNode(id) { env.graph.nodes = env.graph.nodes.filter((n) => n.id !== id); env.graph.links = env.graph.links.filter((l) => l.from.node !== id && l.to.node !== id); for (const l of env.graph.links) l.to.port = "renumbered"; },   // the real one closes gaps in place
    workflowCost: () => ({ usd: env.price * env.graph.nodes.length }), price: 0, breakAt: 0, tries: 0, touch: null,
    connect(a, p, b, q) { env.tries++; if (env.touch) env.touch(env.byId(b)); if (env.tries === env.breakAt) return false; env.pushUndo(); env.graph.links.push({ id: "w" + next++, from: { node: a, port: p }, to: { node: b, port: q } }); return true; },
    rerenderNode: card, select: (n) => { env.selected = n; }, toast: (m) => notices.push(m), $: (id) => pages[id], notices, pages,
    quickAddCandidates: () => ["llm", "render3d", "trim"].map((k) => [k, NODE_TYPES[k]]), wireDropHintMap: () => null, addHintMap: () => ({ order: ["llm"], byType: { llm: {} } }), ADD_GROUPS: ["Nodes", "Notes"], ADD_STARTERS: ["text"], addRecent: [],
    editor: { getBoundingClientRect: () => ({ left: 0, top: 0 }) }, panX: 0, panY: 0, scale: 1, portCenter: () => ({ x: 0, y: 0 }), document: { addEventListener() {}, removeEventListener() {} }, picked: [], quickSpawn: (k) => env.picked.push(k), shownAdds: () => [],
  };
  for (const f of ["claimInitialCanvas", "dismissConnectHint", "redraw", "save", "revealAddedNode", "refreshPortFills", "refreshImageInputs", "refreshVideoInputs", "refreshRefInputs", "refreshModel3dPorts", "refreshEndpointUI", "updateNodePrice", "showResult", "setStatus", "translateTree", "positionQuickAdd"]) env[f] = () => {};
  for (const f of ["consumerTypeMap", "recentTypeMap", "nextActionHints", "selectedConsumerConfident"]) env[f] = () => null;
  env.costChipReduceMotion = () => true;
  env.graph.nodes.forEach(card); env.selected = selected && env.byId(selected);
  const api = editorVM(["promptField", "fitGeneratedPrompts", "wireBranchQuery", "selectedBranchQuery", "branchOutputs", "branchGraph", "prepareBranches", "modelOpensSocket", "branchModels", "branchRows", "branchText", "branchNodeName", "branchSnippet", "branchReady", "branchShape", "branchTextTarget", "branchReadsScript", "branchJob", "branchTaskFields", "glowBranch", "branchShift", "geoGlide", "branchGroup", "suggestedRows", "branchRow", "placeBranch", "insertBranch", "imgSpec", "modelSupportsImages", "geoMeasure", "geoOverlap", "geoRanks", "geoTidyPositions", "openQuickAdd", "closeQuickAdd", "quickAddOutside", "nodeRow", "renderAddList", "moveAddSel", "addMatchRank", "add3dTie"], env,
    ["catItem", "IMG_PORT_RE", "EDIT_IMG_RE", "REF_PORT_RE", "portIdx", "BRANCH_SETTING_PORTS", "branchTyped", "BRANCH_NEEDS", "branchCardName", "branchSteps", "copyFields"].map(line).join("\n") + "\n" + SRC.slice(SRC.indexOf("const BRANCH_LYRICS"), SRC.indexOf("// Where a new LLM's text goes")) + "\n" + SRC.slice(SRC.indexOf("const BRANCH_FILLS"), SRC.indexOf("function branchText(")) + "\nvar addBranches = [], branchGlowing = false;" + videoRules);
  const port = (id, name, dir) => ({ ...sockets(env.byId(id), dir).find((p) => p.dataset.port === name), closest: () => ({ getBoundingClientRect: () => ({}) }) });
  return { env, api, port, pages };
}
const PHOTO = { nodes: [["i", "image", 0]], links: [] }, FILL = { nodes: [["t", "text", 0, 0, { text: "a cup" }], ["v", "vision", 700]], links: [] }, PAIR = { nodes: [["u", "upload", 0], ["e", "edit", 700]], links: [["u.image", "e.image"]] };
const SPIN = { forward: [[["model3d", "render3d"], { from: [0], chain: [[0, 1]] }]] };
const PICTURE = { backward: [[["image"], { uses: [[0, "text"]], into: [0] }]] };
const DESCRIBE = { between: [[["vision"], { from: [0], into: [0] }]] };

// ---- rows ------------------------------------------------------------------------------
{
  const { env, api, port, pages } = editor({ ...PHOTO, rows: SPIN }), query = api.wireBranchQuery(port("i", "image", "out")), pop = pages.quickadd, open = (now) => api.openQuickAdd(500, 50, port("i", "image", "out"), now);
  ok(!api.branchRows(query).length, "a menu never waits: nothing prepared, no rows");
  open(); ok(!pop.querySelector("button[data-branch]") && pop.items()[0].text === "Suggested", "nor does the wire-drop menu"); api.closeQuickAdd();
  api.prepareBranches(query); open();
  const rows = pop.querySelectorAll("button[data-branch]"), order = pop.items().map((i) => (i.grp ? i.text : i.dataset.type || "branch"));
  ok(rows.length === 1 && order.slice(0, 4).join() === "Suggested,llm,Continue with,branch", "rows follow Suggested, got " + order);
  ok(rows[0].text === "|*|Model3d + Render3d|from Image|" && rows[0].aria === "Continue with: Model3d + Render3d. from Image", "a row names every new node and what it starts from, got " + rows[0].text + " / " + rows[0].aria);
  const type = (q) => { pop.input.value = q; pop.input.oninput(); return !rows[0].hidden; };
  ok(type("render") && !type("trim") && pop.items().find((i) => i.text === "Continue with").hidden && type(""), "the filter matches any step and hides an empty heading");
  type(""); pop.onkeydown({ key: "Enter", target: pop.input, preventDefault() {} });
  ok(env.picked.join() === "llm" && env.graph.nodes.length === 1, "Enter with nothing typed still adds the first single node");
  open(); pop.querySelector("button[data-branch]").click();
  ok(env.graph.nodes.map((n) => n.type).join() === "image,model3d,render3d" && env.undoStack.length === 1, "a click adds the branch as one undo step");
}
{
  const { env, api, pages } = editor({ ...PHOTO, selected: "i", rows: SPIN }), list = pages.addlist, sel = () => list.querySelector("button.sel");
  const rows = api.branchRows(api.selectedBranchQuery(), true);
  ok(api.selectedBranchQuery().from.port === "image", "the Add list continues from the selected node's output");
  env.multiSel = new Set(["i", "x"]); ok(api.selectedBranchQuery() === null, "not with two nodes selected"); env.multiSel = new Set();
  env.addBranches = rows; api.renderAddList("");
  const order = list.items().slice(0, 4).map((i) => (i.grp ? i.text : i.dataset.type || "branch"));
  ok(order.join() === "Suggested,llm,Continue with,branch" && sel().dataset.type === "llm", "Add list: rows under Suggested, the first single node stays picked, got " + order);
  api.moveAddSel(1); ok(sel().dataset.branch === "0", "the arrow keys reach a branch row"); api.moveAddSel(-1); ok(sel().dataset.type === "llm", "and leave it");
  api.renderAddList("render"); ok(!list.querySelector("button[data-branch]"), "a typed search lists single nodes only");
}
{
  const { env, api, port } = editor({ ...FILL, rows: PICTURE }), rows = api.branchRows(api.wireBranchQuery(port("v", "image", "in")), true);
  ok(rows.length === 1 && api.branchText(rows[0]).join(" / ") === "Image / uses Text as prompt", "a row says what it makes and which existing cards it uses, got " + rows.map((r) => api.branchText(r)));
  env.byId("t").name = "My <idea>"; ok(api.branchText(rows[0])[1].includes("My <idea>"), "by the name the user gave it");
  ok(api.wireBranchQuery(port("v", "model", "in")) === null, "a setting socket such as the model name gets no rows");
}
{
  const look = { nodes: [["u", "upload", 0], ["v", "vision", 300], ["i", "image", 600, 0, { prompt: "a cup" }]], links: [["u.image", "v.image"]], rows: { forward: [[["llm"], { from: [0], uses: [[0, "image"]] }]] } };
  const { api } = editor(look), q = { mode: "forward", from: { node: "v", port: "text" } }, one = api.branchRows(q, true);
  ok(one.length === 1 && api.branchModels(one[0].branch).join() === "sees", "a wire into an image socket picks a model that can see, got " + one.map((r) => api.branchModels(r.branch)));
  ok(!editor({ ...look, vision: false }).api.branchRows(q, true).length, "and the row stays away when no model can");
  ok(!editor({ nodes: [["m", "mupload", 0]], links: [], rows: { forward: [[["render3d"], { from: [0] }]] } }).api.branchRows({ mode: "forward", from: { node: "m", port: "model" } }, true).length, "one node on one wire is left to the ordinary rows");
  let most = { forward: 0, backward: 0, between: 0 };
  for (const make of [PHOTO, FILL, PAIR, { nodes: [["p", "text", 0, 0, { text: "a harbour" }], ["m", "music", 400]], links: [["p.text", "m.prompt"]] }]) {
    const { env, api: a, port } = editor(make), [first, last] = [env.graph.nodes[0], env.graph.nodes.at(-1)];
    const all = [{ mode: "forward", from: { node: first.id, port: NODE_TYPES[first.type].outputs[0].name } }, { mode: "between", a: first.id, b: last.id }, ...data.spec.ins[last.type].filter(([n]) => !/[#*]$/.test(n)).map(([n, kind]) => ({ mode: "backward", to: { node: last.id, port: n, kind } }))];
    for (const query of all) { const found = a.branchRows(query, true); most[query.mode] = Math.max(most[query.mode], found.length); ok(new Set(found.map((r) => a.branchText(r).join())).size === found.length, "no two rows read the same"); }
  }
  ok(most.forward <= 2 && most.backward <= 2 && most.between >= 1 && most.between <= 3, "at most two rows, or three between two nodes: " + JSON.stringify(most));
}

// ---- typed text ------------------------------------------------------------------------
const end = (node, port) => ({ node, port }), to = (i, port) => ({ new: i, port });
/** A branch from short wires: "u.image>0.img1" is a wire from card u into new card 0. */
const wires = (types, list) => ({ confidence: 1, nodes: types.split(" ").map((type) => ({ type })), links: list.split(" ").map((w) => {
  const [a, b] = w.split(">").map((e) => { const [id, port] = e.split("."); return /^\d$/.test(id) ? to(+id, port) : end(id, port); });
  return { from: a, to: b };
}) });
/** The editor with an engine that answers with the given branches. */
const offers = (make, ...branches) => { const e = editor(make); e.env.window.__nextAction.branches = { compute: () => ({ rows: branches }), validate: () => ({ ok: true }) }; return e; };
const POET = { nodes: [["u", "upload", 0], ["v", "vision", 300], ["l", "llm", 700, 0, { model: "sees", system: "You are a poet." }]], links: [["u.image", "v.image"], ["v.text", "l.prompt"]] };
{
  const { api } = editor(POET), rows = api.branchRows({ mode: "between", a: "u", b: "l" }, true);
  ok(!rows.some((r) => r.branch.links.some((w) => w.to.node === "l" && w.to.port === "system")), "Connect through never offers to replace a typed system prompt");
  const open = (query) => api.branchGraph(query).nodes.find((n) => n.id === "l").inputs;
  ok(!open({ mode: "between", a: "u", b: "l" }).includes("system") && open({ mode: "backward", to: { node: "l", port: "system" } }).includes("system"), "but a drag from that input may");
  const cup = editor({ nodes: [["m", "mupload", 0], ["d", "model3d", 400, 0, { model: "text-3d", prompt: "a cup" }]], links: [] }).api.branchGraph({ mode: "between", a: "m", b: "d" }).nodes[1].inputs;
  ok(cup.includes("model") && !cup.includes("prompt"), "a mesh socket is not typed text, though it shares its name with the model choice, got " + cup);
  const back = (fields) => { const e = offers({ nodes: [["p", "text", 0, 0, { text: "a sonnet" }], ["l", "llm", 700, 0, fields]], links: [] }, wires("llm", "p.text>0.prompt 0.text>l.system")); const query = { mode: "backward", to: { node: "l", port: "system", kind: "text" } }; return e.api.branchText(e.api.branchRows(query, true)[0])[1]; };
  ok(!back({}).includes("fills"), "a drag from an input does not name the card it was dragged from, got " + back({}));
  ok(back({ system: "Be brief." }).startsWith("replaces your text") && !back({}).includes("replaces"), "a drag from a typed input says it replaces the text, got " + back({ system: "Be brief." }));
}

// ---- the scores go through the same rules ------------------------------------------------
{
  const menu = menuFilter(), graph = { nodes: [{ id: "p", type: "text", x: 0 }, { id: "m", type: "music", x: 600 }], links: [] }, q = { mode: "forward", from: { node: "p", port: "text" } };
  const good = wires("llm", "p.text>0.prompt 0.text>m.lyrics"), bad = wires("llm", "p.text>0.prompt 0.text>m.negative_prompt");
  ok(menu([bad, good, wires("music", "p.text>0.prompt")], graph, q).map((b) => b === good).join() === "true", "eval-branch.mjs runs the editor's own rules, so a changed rule or helper cannot leave the scores behind");
}

// ---- a job for every new LLM ------------------------------------------------------------
const SONG = { nodes: [["p", "text", 0, 0, { text: "a harbour" }], ["u", "upload", 0, 400], ["m", "music", 900], ["j", "join", 900, 400], ["s", "tts", 1300, 400], ["v", "vision", 900, 800]], links: [["j.text", "s.prompt"]] };
{
  const forward = { mode: "forward", from: end("p", "text") };
  const shown = (b) => offers(SONG, b).api.branchRows(forward, true).map((r) => r.branch);
  ok(!shown(wires("llm", "p.text>0.prompt 0.text>m.negative_prompt")).length && !shown(wires("text llm", "0.text>1.prompt 1.text>m.lyrics 0.text>m.negative_prompt")).length, "nothing is ever wired into a negative prompt");
  ok(!shown(wires("llm", "p.text>0.prompt 0.text>v.q")).length, "an LLM with no job for its socket is not offered");
  ok(shown(wires("join llm", "p.text>0.a j.text>0.b 0.text>1.prompt")).length === 0 && shown(wires("join llm", "p.text>0.a p.text>0.b 0.text>1.prompt")).length === 1, "a last LLM answers the text wired into it, but not an empty Join");
  ok(!shown(wires("llm llm", "p.text>0.prompt 0.text>1.prompt")).length, "two new LLMs in a row are not offered when the last has nothing to do");
  ok(!shown(wires("join llm", "p.text>0.a p.text>0.b 0.text>1.system")).length, "nor is one that only gets a system prompt");
  ok(!shown(wires("llm", "p.text>0.prompt p.text>0.system 0.text>m.lyrics")).length, "nor one with no field left for the job");
  const { api } = editor(SONG), job = (b, i = 0) => api.branchTaskFields(b, i);
  ok(/music/.test(job(wires("llm", "u.image>0.img1 0.text>m.prompt")).prompt), "with no text wired in, the task is the prompt, so the chain can run");
  ok(!Object.keys(job(wires("join llm", "p.text>0.a p.text>0.b 0.text>1.prompt"), 1)).length, "and nothing is typed for it");
  const lyrics = wires("llm", "p.text>0.prompt 0.text>m.lyrics");
  ok(/lyrics/.test(job(lyrics).system) && !job(lyrics).prompt, "with a text wired in, the task is the system prompt");
  ok(/read aloud|narrator/.test(job(wires("llm", "p.text>0.prompt 0.text>j.a")).system), "a task looks through a Join");
  ok(/picture/.test(job(wires("llm", "u.image>0.img1")).prompt), "a last LLM says what a picture holds");
  const chain = wires("llm llm", "p.text>0.prompt 0.text>1.prompt 1.text>m.lyrics");
  const e = offers(SONG, chain), row = e.api.branchRows(forward, true)[0], before = e.env.snap();
  ok(row && e.api.branchText(row)[0] === "Brief + Lyrics", "each new LLM is called by its job, got " + (row && e.api.branchText(row)));
  ok(e.api.insertBranch(row) && e.env.graph.nodes.slice(-2).map((n) => n.name).join() === "Brief,Lyrics" && /lyrics/.test(e.env.graph.nodes.at(-1).fields.system), "and its card takes the name and the task");
  ok(e.env.undoStack.length === 1 && e.env.undoStack[0].s === before && e.env.notices.at(-1).includes("Brief + Lyrics"), "with one Undo");
  const jobs = SRC.slice(SRC.indexOf("const BRANCH_LYRICS"), SRC.indexOf("// Where a new LLM's text goes"));
  const strings = [...jobs.matchAll(/(?:name|task):("[^"]+")/g)].map((m) => m[1]);
  ok(strings.length > 30 && strings.every((s) => inAllLanguages(JSON.parse(s))), "every job and task is in five languages: " + strings.filter((s) => !inAllLanguages(JSON.parse(s))));
}

// ---- rows that read apart ----------------------------------------------------------------
{
  const two = [wires("llm", "p.text>0.prompt 0.text>m.lyrics"), wires("llm", "p.text>0.prompt u.image>0.img1 0.text>m.lyrics")];
  const query = { mode: "forward", from: end("p", "text") };
  ok(offers(SONG, ...two).api.branchRows(query, true).length === 1, "one row for each set of new cards and socket they fill");
  // Two sockets can read alike: a picture and a mask both go "into" their card. One of the two rows is enough.
  const PAINT = { nodes: [["p", "text", 0, 0, { text: "a harbour" }], ["e", "inpaint", 900]], links: [] };
  const alike = ["image", "mask"].map((port) => wires("image", "p.text>0.prompt 0.image>e." + port));
  const reads = alike.map((b) => { const one = offers(PAINT, b).api; return one.branchRows(query, true).map((r) => one.branchText(r).join(" / ")).join(); });
  ok(reads[0] && reads[0] === reads[1] && offers(PAINT, ...alike).api.branchRows(query, true).length === 1, "no two rows read the same, whatever they are wired to, got " + reads);
  const apart = offers(SONG, two[0], wires("llm", "p.text>0.prompt 0.text>m.prompt")), rows = apart.api.branchRows(query, true).map((r) => apart.api.branchText(r).join(" / "));
  ok(rows.join("; ") === "Lyrics / for Music; Music prompt / for Music", "two sockets, two rows, got " + rows.join("; "));
  const { api } = editor({ nodes: [["a", "image", 0, 0, { prompt: "a red apple" }], ["b", "image", 0, 300, { prompt: "a green pear" }], ["c", "image", 0, 600], ["d", "image", 0, 900], ["v", "vedit", 500]], links: [] });
  ok(api.branchNodeName("a") === "Image “a red apple”" && api.branchNodeName("b") === "Image “a green pear”" && api.branchNodeName("c") === "Image (no. 3 from the top)", "cards with the same title are told apart, got " + ["a", "b", "c"].map(api.branchNodeName));
  const text = api.branchText({ query: { mode: "forward", from: end("v", "video") }, branch: wires("vedit", "v.video>0.video a.image>0.ref1") })[1];
  ok(text === "uses Image “a red apple” as reference", "a row says which socket an existing card feeds, got " + text);
  const loop = api.branchText({ query: { mode: "forward", from: end("a", "image") }, branch: wires("ivideo", "a.image>0.image a.image>0.endframe") })[1];
  ok(loop === "uses Image “a red apple” as end frame", "the card the menu is on is named when it feeds a second socket, got " + loop);
}

// ---- rows that could not work -----------------------------------------------------------
{
  const make = { nodes: [["u", "upload", 0], ["n", "inpaint", 400], ["r", "render3d", 800], ["v", "vedit", 1200], ["m", "mupload", 1600]], links: [] };
  const shown = (query, b) => offers(make, b).api.branchRows(query, true).length;
  ok(!shown({ mode: "between", a: "u", b: "n" }, wires("resize", "u.image>0.image 0.image>n.mask")), "a mask is painted, so Connect through never wires a picture into one");
  ok(shown({ mode: "backward", to: { node: "n", port: "mask", kind: "image" } }, { ...wires("resize", "u.image>0.image 0.image>n.mask"), confidence: 1 }) === 1, "but a drag from the mask asks for one");
  const tail = wires("vedit", "u.image>0.ref1 r.image>0.ref2");
  ok(!shown({ mode: "forward", from: end("u", "image") }, tail), "no row takes from a card that cannot run yet");
  ok(shown({ mode: "forward", from: end("r", "image") }, wires("vedit", "r.image>0.ref1 u.image>0.ref2")) === 1, "except the card the menu was opened on");
  const two = (prompt) => offers({ nodes: [["u", "upload", 0], ["e", "edit", 400, 0, { prompt }]], links: [["u.image", "e.image"]] }, wires("vedit", "u.image>0.ref1 e.image>0.ref2")).api.branchRows({ mode: "forward", from: end("u", "image") }, true).length;
  ok(two("") === 0 && two("warmer") === 1, "nor from a generator that has nothing to run on");
  const needed = Object.entries(data.spec.ins).flatMap(([type, ins]) => ins.filter((q) => q[2].includes("r") && type !== "join").map(([name]) => type + "." + name.replace("#", "1").replace("*", "")));
  ok(line("BRANCH_NEEDS").match(/"([^"]+)"/)[1].split(" ").sort().join() === needed.sort().join(), "and the list of what a card needs matches the engine's ports");
}

// ---- a row has to run as it lands, and leave a use behind ----------------------------------
{
  const make = { nodes: [["u", "upload", 0], ["w", "upload", 0, 400], ["p", "text", 0, 800, { text: "warmer" }], ["a", "llm", 400, 0, { prompt: "judge it" }], ["b", "llm", 400, 400, { prompt: "judge it too" }], ["j", "join", 800], ["l", "llm", 1200, 0, { system: "You are a surveyor." }], ["free", "llm", 1200, 400]], links: [["p.text", "j.a"]] };
  const shown = (query, b) => offers(make, b).api.branchRows(query, true).length;
  const picture = { mode: "forward", from: end("u", "image") }, text = { mode: "forward", from: end("p", "text") }, verdict = { mode: "forward", from: end("a", "text") };
  ok(!shown(picture, wires("decide", "u.image>0.img1 p.text>0.text")) && shown(picture, wires("decide", "u.image>0.img1 w.image>0.img2")) === 1, "a new Decide has two pictures to pick between");
  ok(!shown(picture, wires("edit", "u.image>0.image w.image>0.image2")) && shown(picture, wires("edit", "u.image>0.image p.text>0.prompt")) === 1, "a new Edit has its instruction");
  ok(!shown(verdict, wires("join llm", "a.text>0.a b.text>0.b 0.text>1.prompt")), "model replies alone are no instruction for a new LLM");
  ok(shown(verdict, wires("join llm", "a.text>0.a p.text>0.b 0.text>1.prompt")) === 1 && shown(verdict, wires("join llm", "a.text>0.a j.text>0.b 0.text>1.prompt")) === 1, "typed words among them may be one, also through a Join");
  const joined = wires("join", "a.text>0.a b.text>0.b");
  ok(!shown(verdict, joined), "Continue with offers no Join that nothing reads");
  const into = (node, port) => shown({ mode: "backward", to: { node, port, kind: "text" } }, wires("join", "a.text>0.a b.text>0.b 0.text>" + node + "." + port));
  ok(!into("l", "system") && into("free", "system") === 1, "a Join of other cards never replaces typed text");
  const graph = { nodes: make.nodes.map(([id, type, x]) => ({ id, type, x })), links: [] };
  ok(menuFilter()([wires("join", "a.text>0.a b.text>0.b 0.text>l.system")], graph, { mode: "backward", to: { node: "l", port: "system", kind: "text" } }).length === 1, "and the scores take the input that is being filled as empty");
}
{
  // Filling an input: the new cards go between what they read and the card they feed.
  const make = { nodes: [["s", "upload", 0, 600], ["v", "vision", 260], ["after", "llm", 520], ["far", "text", -900]], links: [["v.text", "after.prompt"]] };
  const e = offers(make, wires("resize", "s.image>0.image 0.image>v.image")), query = { mode: "backward", to: { node: "v", port: "image", kind: "image" } }, before = e.env.snap();
  ok(e.api.insertBranch(e.api.branchRows(query, true)[0], { x: 40, y: 40 }), "a row for an empty input goes in");
  const at = Object.fromEntries(e.env.graph.nodes.map((n) => [n.id, n.x])), added = e.env.graph.nodes.at(-1);
  ok(added.x >= 200 && added.x + 200 <= at.v, "its wires run forward, got " + JSON.stringify([added.x, at]));
  ok(at.s === 0 && at.far === -900 && at.v === 484 && at.after === 744, "the card it feeds and what follows make room, and nothing else, got " + JSON.stringify(at));
  ok(e.env.undoStack.length === 1 && e.env.undoStack[0].s === before, "with one Undo");
  const right = offers({ nodes: [["s", "upload", 900], ["v", "vision", 260]], links: [] }, wires("resize", "s.image>0.image 0.image>v.image"));
  ok(right.api.insertBranch(right.api.branchRows(query, true)[0]) && right.env.graph.nodes.slice(0, 2).map((n) => n.x).join() === "900,260" && right.env.graph.nodes.at(-1).x + 200 <= 260, "a source on the far side moves nothing");
}

// ---- suggested rows stay plain ------------------------------------------------------------
{
  const { env, api, pages } = editor({ ...SONG, selected: "u" });
  env.addBranches = [{ query: { mode: "forward", from: end("u", "image") }, branch: wires("llm", "u.image>0.img1 p.text>0.prompt") }];
  api.renderAddList("");
  const items = pages.addlist.items(), order = items.slice(0, 4).map((i) => (i.grp ? i.text : i.dataset.branch ? "branch" : i.dataset.type));
  ok(order.join() === "Suggested,llm,Continue with,branch" && items[1].dataset.branch === undefined, "Suggested is the plain node, the wired one is under Continue with, got " + order);
  ok(items[3].text.includes("uses Text"), "which says what else it connects, got " + items[3].text);
  api.moveAddSel(1); const lit = () => env.graph.nodes.filter((n) => n.el.classList.contains("branch-uses")).map((n) => n.id).join();
  ok(lit() === "p,u", "the cards a picked row would wire are marked, got " + lit());
  api.moveAddSel(-1); ok(lit() === "", "and not once another row is picked");
  api.glowBranch(items[3]); api.glowBranch(); ok(lit() === "", "or the pointer leaves");
}

// ---- where the cards go --------------------------------------------------------------------
{
  const make = { nodes: [["u", "upload", 0], ["e", "edit", 260], ["r", "resize", 520], ["s", "resize", 500, 600], ["far", "text", -900], ["n1", "comment", 260, 220], ["n2", "comment", -900, 220]], links: [["u.image", "e.image"], ["e.image", "r.image"]] };
  const e = offers(make, wires("resize", "u.image>0.image 0.image>e.image2")), at = () => Object.fromEntries(e.env.graph.nodes.map((n) => [n.id, n.x + "," + n.y]));
  const row = e.api.branchRows({ mode: "between", a: "u", b: "e" }, true)[0], before = e.env.snap(), glide = e.api.geoGlide;
  Object.assign(e.env, { breakAt: 0 });
  const real = e.env.revealAddedNode;
  ok(e.api.insertBranch(row), "a row between two close cards goes in");
  const now = at(), added = e.env.graph.nodes.at(-1);
  ok(now.e === "472,0" && now.r === "732,0", "the second card and what follows it move right by the shortfall, got " + now.e + " " + now.r);
  ok(now.n1 === "472,220" && now.u === "0,0" && now.far === "-900,0" && now.n2 === "-900,220" && now.s === "500,600", "with the note beside them, and nothing else, got " + JSON.stringify(now));
  ok(added.x === 236 && (added.y + 180 < 90 || added.y > 90) && Math.abs(added.y) <= 200, "and the new card sits in the gap, just off the wire that runs between them, got " + [added.x, added.y]);
  ok(e.env.undoStack.length === 1 && e.env.undoStack[0].s === before, "one Undo puts everything back where it was");
  const open = offers({ ...make, links: [] }, wires("resize", "u.image>0.image 0.image>e.image"));
  ok(open.api.insertBranch(open.api.branchRows({ mode: "between", a: "u", b: "e" }, true)[0]) && open.env.graph.nodes.at(-1).x === 236 && open.env.graph.nodes.at(-1).y === 0, "with no wire in the way it sits on the line between them");
  const f = offers(make, wires("resize", "u.image>0.image 0.image>e.image2")), was = f.env.snap();
  f.env.redraw = () => { if (f.env.graph.nodes.find((n) => n.id === "e").x !== 260) { f.env.redraw = () => {}; throw new Error("after the move"); } };
  ok(f.api.insertBranch(f.api.branchRows({ mode: "between", a: "u", b: "e" }, true)[0]) === false && f.env.snap() === was, "a failure after the move puts the cards back");
}
{
  // e would land on the card the new one takes from, so nothing moves and the new card finds a free spot.
  const make = { nodes: [["u", "upload", 0], ["e", "edit", 260], ["t", "text", 600, 0, { text: "warmer" }]], links: [] };
  const e = offers(make, wires("edit", "u.image>0.image t.text>0.prompt 0.image>e.image"));
  ok(e.api.insertBranch(e.api.branchRows({ mode: "between", a: "u", b: "e" }, true)[0]) && e.env.graph.nodes.slice(0, 3).map((n) => n.x).join() === "0,260,600", "no card is pushed onto one that has to stay");
}
{
  const make = { nodes: [["i", "image", 0], ["t", "text", 400, 900, { text: "what is this?" }]], links: [] };
  const put = (branch, drop) => { const e = offers(make, branch); ok(e.api.insertBranch(e.api.branchRows({ mode: "forward", from: end("i", "image") }, true)[0], drop), "it goes in"); return e.env.graph.nodes.at(-1); };
  const near = put(wires("llm", "i.image>0.img1 i.image>0.img2"), { x: -500, y: 40 });
  ok(near.x === 248 && near.y === 16, "Continue with takes the next column even for a drop behind the card, got " + [near.x, near.y]);
  const past = put(wires("vision", "i.image>0.image t.text>0.q"));
  ok(past.x === 648, "and lands right of every card it takes from, got " + past.x);
  ok(put(wires("llm", "i.image>0.img1 i.image>0.img2"), { x: 900, y: 40 }).x === 908, "a drop further right is kept");
}
{
  // A phone has no room beside a card.
  const place = (x, y) => {
    const pop = { style: {}, getBoundingClientRect() { return { width: parseFloat(this.style.width) || 260, height: 300 }; } };
    const { positionQuickAdd } = editorVM(["positionQuickAdd"], { innerWidth: 390, editor: { getBoundingClientRect: () => ({ left: 0, top: 80, bottom: 780 }) } });
    positionQuickAdd(pop, x, y, { left: 40, right: 260, top: 200, bottom: 380 }); return pop.style;
  };
  const under = place(200, 300), over = place(200, 700);
  ok(under.width === "374px" && under.left === "8px" && under.top === "308px", "on a phone the menu takes the width, under the drop, got " + JSON.stringify(under));
  ok(over.top === "392px", "or over it near the bottom, got " + JSON.stringify(over));
}

{
  const { env, api } = editor({ nodes: [["p", "text", 0], ["m", "music", 0, 640, { prompt: "a waltz" }], ["x", "text", 0, 1200]], links: [], rows: { between: [[["llm"], { from: [0], into: [0] }]] } }), seen = [];
  Object.assign(env, { price: 0.5, revealAddedNode: (...n) => seen.push(...n.map((k) => k.id)) });
  const row = api.branchRows({ mode: "between", a: "p", b: "m" }, true).find((k) => k.branch.nodes.length === 1);
  ok(row && api.insertBranch(row), "a row for two stacked cards");
  const n = env.graph.nodes.at(-1);
  ok(n.y > 0 && n.y < 820, "the new node lands beside the pair, not below everything, got " + [n.x, n.y]);
  ok(seen.includes("p") && seen.includes("m") && seen.includes(n.id), "and the view keeps both cards and the new node");
  ok(env.notices.at(-1) === `Added: ${n.name || NODE_TYPES[n.type].title}. About $0.50 more per run.`, "the message says what it adds to the cost, got " + env.notices.at(-1));
}

{
  const { env, api } = editor(PHOTO), end = (node, port) => ({ node, port }), row = (port) => ({ nodes: [{ type: "model3d" }], confidence: 1, links: [{ from: end("i", "image"), to: { new: 0, port: "image" } }, { from: end("i", port), to: { new: 0, port: "model" } }] });
  env.window.__nextAction.branches = { compute: () => ({ rows: env.found }) };
  env.found = [row("text")]; ok(!api.branchRows({ mode: "forward", from: end("i", "image") }, true).length, "a text is never offered as a new node's model");
}

// ---- insert and roll back ------------------------------------------------------------
const mine = (g) => ({ ...g, nodes: [...g.nodes.map(([id, type, x, y, fields]) => [id, type, x, 0, { ...fields, model: "mine" }]), ["note", "comment", 230, 0, {}]] });   // a note in the way
for (const [name, plain, query] of [["forward", { ...PHOTO, rows: SPIN }, { mode: "forward", from: { node: "i", port: "image" } }], ["backward", { ...FILL, rows: PICTURE }, { mode: "backward", to: { node: "v", port: "image", kind: "image" } }], ["between", { ...PAIR, rows: DESCRIBE }, { mode: "between", a: "e", b: "u" }]]) {
  const make = mine(plain), { env, api } = editor(make), row = api.branchRows(query, true)[0], before = env.snap(), old = env.graph.nodes.slice();
  ok(row, name + " has a row to insert"); if (!row) continue;
  const wires = row.branch.links.length;
  for (let k = 1; k <= wires; k++) {
    Object.assign(env, { breakAt: k, tries: 0, touch: (n) => { if (old.includes(n)) { n.fields.model = "swapped"; n.fields.extra = 1; } } });
    ok(api.insertBranch(row) === false && env.snap() === before, `${name}: wire ${k} fails, and nodes, wires and fields are as they were`);
    ok(!env.undoStack.length && env.redoStack.length === 1 && !env.undoMuted && env.notices.at(-1).includes("unchanged"), `${name}: wire ${k} fails, and undo and redo are as they were`);
  }
  Object.assign(env, { breakAt: 0, touch: null });
  ok(api.insertBranch(row) === true && env.graph.links.length === make.links.length + wires, name + ": every wire lands");
  ok(env.undoStack.length === 1 && env.undoStack[0].s === before && !env.redoStack.length, name + ": one undo step, back to the graph before it");
  const box = (n) => ({ x: n.x, y: n.y, w: 200, h: 180 }), added = env.graph.nodes.slice(old.length);
  ok(old.every((n, i) => n.x === make.nodes[i][2] && n.y === 0) && added.every((n) => env.graph.nodes.every((m) => m === n || !api.geoOverlap(box(n), box(m), 0))), name + ": nothing moved and nothing covered");
  if (name === "between") ok(added[0].x > 200 && added[0].x + 200 < 700, "between: the new node sits in the gap");
  if (name !== "backward") ok(added[0].y >= 180 + 36 || added[0].y <= -180 - 36, name + ": it steps clear of the note");
  ok(env.selected === added[0], name + ": the first new node is selected");
  const after = env.snap(); ok(name === "forward" || (api.insertBranch(row) === false && env.snap() === after), name + ": a row for a canvas that has changed adds nothing");
}

// ---- what a row borrows has to send something ----------------------------------------------
{
  const borrow = (nodes, links, wire) => offers({ nodes: [["u", "upload", 0], ...nodes], links }, wires("llm", "u.image>0.img1 " + wire)).api.branchRows({ mode: "forward", from: end("u", "image") }, true).length;
  const text = (fields) => ["z", "text", 0, 400, fields];
  ok(!borrow([text({})], [], "z.text>0.prompt") && !borrow([text({ text: "  " })], [], "z.text>0.prompt") && borrow([text({ text: "a boat" })], [], "z.text>0.prompt") === 1, "no row takes from a blank Text card");
  ok(!borrow([["z", "choice", 0, 400, {}]], [], "z.text>0.prompt") && borrow([["z", "choice", 0, 400, { options: "oil\nink" }]], [], "z.text>0.prompt") === 1, "nor from a Choice with no options");
  ok(!borrow([["z", "join", 0, 400]], [], "z.text>0.prompt"), "nor from an unwired Join");
  const joined = (fields) => offers({ nodes: [["u", "upload", 0], ["j", "join", 400], text(fields)], links: [["z.text", "j.a"]] }, wires("llm", "u.image>0.img1 j.text>0.prompt")).api.branchRows({ mode: "forward", from: end("u", "image") }, true).length;
  ok(joined({}) === 0 && joined({ text: "a boat" }) === 1, "a Join is ready when a wired text has something in it");
  const behind = (fields) => offers({ nodes: [["u", "upload", 0], ["l", "llm", 400], text(fields)], links: [["z.text", "l.prompt"]] }, wires("llm", "u.image>0.img1 l.text>0.prompt")).api.branchRows({ mode: "forward", from: end("u", "image") }, true).length;
  ok(behind({}) === 0 && behind({ text: "a boat" }) === 1, "nor from a generator whose prompt is wired from a blank card");
  const voice = (wire) => offers(SONG, wires("llm", wire)).api.branchRows({ mode: "forward", from: end(wire.split(".")[0], wire.startsWith("u") ? "image" : "text") }, true).length;
  ok(voice("u.image>0.img1 0.text>s.instructions") === 0, "no voice direction from a picture alone: there is nothing to read aloud");
  const spoken = (types, wire) => offers({ nodes: [["u", "upload", 0], ["brief", "text", 0, 400, { text: "a museum tour" }], ["w", "llm", 400, 400], ["other", "text", 0, 800, { text: "a shopping list" }], ["s", "tts", 800]], links: [["brief.text", "w.prompt"], ["w.text", "s.prompt"]] },
    wires(types, wire)).api.branchRows({ mode: "backward", to: { node: "s", port: "instructions", kind: "text" } }, true).length;
  ok(spoken("llm", "w.text>0.prompt 0.text>s.instructions") === 1, "a voice direction reads the script");
  ok(spoken("llm", "brief.text>0.prompt 0.text>s.instructions") === 1, "or what the script was written from");
  ok(spoken("llm join", "w.text>0.prompt 0.text>1.a brief.text>1.b 1.text>s.instructions") === 1, "also through a Join");
  ok(!spoken("llm", "other.text>0.prompt 0.text>s.instructions") && !spoken("vision llm", "u.image>0.image 0.text>1.prompt 1.text>s.instructions"), "not some other text, nor a description of a picture");
  const edit = (from) => offers({ nodes: [["p", "text", 0, 0, { text: "a harbour at night" }], ["q", "text", 0, 400, { text: "make it snow" }], ["v", "tvideo", 400]], links: [["p.text", "v.prompt"]] },
    wires("vedit", "v.video>0.video " + from + ".text>0.prompt")).api.branchRows({ mode: "forward", from: end("v", "video") }, true).length;
  ok(edit("p") === 0 && edit("q") === 1, "a clip's own description is not offered as the instruction for editing it");
  const { api } = editor({ nodes: [["u", "upload", 0], ["d", "model3d", 400]], links: [] });
  const mesh = api.branchText({ query: { mode: "forward", from: end("u", "image") }, branch: wires("model3d", "u.image>0.image d.model>0.model") })[1];
  ok(mesh === "uses Model3d as mesh", "a mesh wired into a new 3D card is called a mesh, got " + mesh);
}

// ---- which card is meant, in one line -------------------------------------------------------
{
  const names = (...nodes) => { const { api } = editor({ nodes, links: [] }); return nodes.map((n) => api.branchNodeName(n[0])).join("; "); };
  const blank = (id, x, y) => [id, "text", x, y];
  ok(names(blank("a", 0, 0), blank("b", 600, 40)) === "Text (on the left); Text (on the right)", "blank cards are told apart by where they sit, got " + names(blank("a", 0, 0), blank("b", 600, 40)));
  ok(names(blank("a", 0, 0), blank("b", 40, 600)) === "Text (at the top); Text (at the bottom)", "up and down too");
  ok(names(blank("a", 0, 0), blank("b", 600, 0), blank("c", 1200, 0)) === "Text (on the left); Text (in the middle); Text (on the right)", "and three in a row, got " + names(blank("a", 0, 0), blank("b", 600, 0), blank("c", 1200, 0)));
  const { api } = editor({ nodes: [["p", "text", 0, 0, { text: "sunrise over dunes" }], ["q", "text", 0, 400, { text: "the dunes at night" }], ["v", "tvideo", 400], ["w", "tvideo", 400, 400]], links: [["p.text", "v.prompt"], ["q.text", "w.prompt"]] });
  ok(api.branchNodeName("v") === "Tvideo “sunrise over dunes”" && api.branchNodeName("w") === "Tvideo “the dunes at night”", "a card with no words of its own shows the ones wired into it, got " + api.branchNodeName("v") + " / " + api.branchNodeName("w"));
  const long = editor({ nodes: [["a", "llm", 0], ["b", "llm", 400]], links: [] });
  long.env.byId("a").name = "Describe the original drawing"; long.env.byId("b").name = "Describe the new drawing today";
  const row = { query: { mode: "between", a: "a", b: "b" }, branch: wires("vision", "a.text>0.q 0.text>b.system") };
  const detail = long.api.branchText(row)[1], html = long.api.branchRow(row, 0);
  ok(detail === "→ Describe the new drawing today: system prompt", "a name is left whole while the line has room, got " + detail);
  const both = { query: { mode: "forward", from: end("x", "text") }, branch: wires("vision", "a.text>0.q 0.text>b.system") }, cut = long.api.branchText(both)[1];
  ok(cut.length <= 60 && cut.includes("system prompt") && /Describe the orig…/.test(cut) && /Describe the new…/.test(cut), "two long names are cut to make one line, got " + cut.length + " " + cut);
  long.env.byId("b").name = "Google Lyria 4 · full song with vocals and a long tail";
  const tidy = long.api.branchText(both)[1];
  ok(tidy.includes("Google Lyria 4…"), "and not cut in front of a stray separator, got " + tidy);
  long.env.byId("b").name = "Describe the new drawing today";
  // Kana takes over twice the width, so a Japanese name is cut long before it has as many characters.
  long.env.byId("a").name = "もとのえをくわしくせつめいするためのカードそのいちばんめ";
  const kana = long.api.branchText({ query: { mode: "forward", from: end("x", "text") }, branch: wires("vision", "a.text>0.q") })[1];
  const name = kana.match(/も.*…/)?.[0] || "";
  ok(name && name.length <= 22, "a long Japanese name is cut to keep one line, got " + kana.length + " " + kana);
  ok(/#selmenu\{ width:max-content;/.test(SRC), "the selection menu takes its full width wherever it opens");
  ok(/aria-label="Connect Describe the original drawing to Describe the new drawing today [^"]*→ Describe the new drawing today: system prompt/.test(html), "and a screen reader gets the whole names, got " + html.match(/aria-label="[^"]*"/));
}

// ---- cards move only for a branch that then sits between the pair ---------------------------
{
  const run = (nodes, links, wire, types = "resize") => {
    const e = offers({ nodes, links }, wires(types, wire)), [a, b] = [nodes[0][0], nodes[1][0]];
    const row = e.api.branchRows({ mode: "between", a, b }, true)[0], was = nodes.length;
    ok(row && e.api.insertBranch(row), "a row goes in");
    const old = e.env.graph.nodes.slice(0, was), added = e.env.graph.nodes.slice(was);
    ok(added.every((n) => e.env.graph.nodes.every((m) => m === n || !e.api.geoOverlap({ x: n.x, y: n.y, w: 200, h: 180 }, { x: m.x, y: m.y, w: 200, h: 180 }, 0))), "covering nothing");
    return { still: old.every((n, i) => n.x === nodes[i][2] && n.y === (nodes[i][3] || 0)), at: Object.fromEntries(old.map((n) => [n.id, n.x])), added };
  };
  const stacked = run([["p", "text", 0, 0], ["m", "music", 0, 330]], [], "p.text>0.prompt 0.text>m.prompt", "llm");
  ok(stacked.still, "a pair one above the other is not pushed sideways, got " + JSON.stringify(stacked.at));
  const lower = run([["u", "upload", 0, 0], ["e", "edit", 20, 420]], [["u.image", "e.image"]], "u.image>0.image 0.image>e.image2");
  ok(lower.still, "nor when the second card is a little to the right below, got " + JSON.stringify(lower.at));
  const full = run([["u", "upload", 0], ["e", "edit", 260], ["x", "text", 150, 200], ["y", "text", 150, -200]], [["u.image", "e.image"]], "u.image>0.image 0.image>e.image2");
  ok(full.still, "with the line between the pair taken, nothing moves, got " + JSON.stringify(full.at));
  const column = run([["u", "upload", 0], ["e", "edit", 260], ["s", "resize", 260, 200], ["y", "text", 150, -200]], [["u.image", "e.image"], ["u.image", "s.image"]], "u.image>0.image 0.image>e.image2");
  ok(column.at.e === 472 && column.at.s === 472 && column.added[0].x === 236 && Math.abs(column.added[0].y) <= 126, "a card of the second card's column that is in the way moves with it, got " + JSON.stringify([column.at, column.added[0].x, column.added[0].y]));
}
{
  const { env, api } = editor({ nodes: [["u", "upload", 0], ["e", "edit", 700]], links: [] });
  env.folds = { "e.prompt": { open: false } };
  env.window.__nextAction.branches = { compute: () => ({ rows: [wires("llm", "u.image>0.img1 0.text>e.prompt")] }), validate: () => ({ ok: true }) };
  ok(api.insertBranch(api.branchRows({ mode: "between", a: "u", b: "e" }, true)[0]) && env.folds["e.prompt"].open, "a folded section is opened for the wire that ends in it");
}
{
  // Leaving the window, and closing or redrawing a menu, take the highlight with them.
  const { env, api } = editor(PHOTO), on = {}, watched = [];
  const page = { document: { addEventListener: (type, f) => (on[type] = f) }, graph: env.graph, $: (id) => id, MutationObserver: class { constructor(f) { this.f = f; } observe(id, how) { watched.push({ id, how, f: this.f }); } } };
  vm.runInNewContext("let branchGlowing = false;\n" + SRC.slice(SRC.indexOf("function glowBranch("), SRC.indexOf("// A chat node's image socket is gated")), page);
  const lit = () => env.graph.nodes[0].el.classList.contains("branch-uses"), point = () => on.pointerover({ target: { closest: () => ({ dataset: { uses: '["i"]' } }) } });
  point(); ok(lit(), "pointing at a row marks its cards");
  on.pointerout({ relatedTarget: {} }); ok(lit(), "which stays while the pointer moves about inside");
  on.pointerout({ relatedTarget: null }); ok(!lit(), "and goes when the pointer leaves the window");
  point(); on.pointerover({ target: { closest: () => null } }); ok(!lit(), "or moves off the row");
  ok(watched.map((w) => w.id).join() === "quickadd,addpop,selmenu" && watched.every((w) => w.how.childList && w.how.attributeFilter.join() === "class"), "every menu is watched");
  for (const w of watched) { point(); w.f(); ok(!lit(), "closing or redrawing " + w.id + " takes the mark"); }
}

// ---- two different cards never share a label ----------------------------------------------
{
  const named = (...names) => { const { env, api } = editor({ nodes: names.map((_, i) => ["c" + i, "text", i * 400]), links: [] }); env.graph.nodes.forEach((n, i) => (n.name = names[i])); return (max) => env.graph.nodes.map((n) => api.branchNodeName(n.id, max)).join("; "); };
  const night = named("Night keyframe · instruction", "Night keyframe · Muse Edit");
  ok(night(14) === "…instruction; …Muse Edit" && night(40) === "Night keyframe · instruction; Night keyframe · Muse Edit", "names that would be cut alike keep the part that differs, got " + night(14));
  ok(night(18) === "Night…instruction; Night…Muse Edit", "and the first word where there is room, got " + night(18));
  const clip = named("Performance · motion prompt", "Performance clip · 480p")(14);
  ok(clip.startsWith("…motion"), "a kept part never starts at the separator, got " + clip);
  const kana = named("夜のキーフレーム用の長い指示文", "夜のキーフレーム用の長い編集文")(12).split("; ");
  ok(kana[0] !== kana[1], "without word breaks too, got " + kana);
  // Every gallery workflow, at every length a row cuts to.
  const gallery = new URL("../examples/gallery/", import.meta.url), alike = [];
  for (const dir of readdirSync(gallery)) {
    let graph; try { graph = JSON.parse(readFileSync(new URL(dir + "/graph.json", gallery), "utf8")); } catch { continue; }
    const { env, api } = editor({ nodes: [], links: [] }); env.graph = { nodes: graph.nodes.filter((n) => n.type !== "comment"), links: graph.links };
    for (const max of [12, 14, 18, 22, 28, 40]) {
      const labels = env.graph.nodes.map((n) => api.branchNodeName(n.id, max));
      // Nor may a cut-off start be the start of another card's name too.
      const opens = (l, i) => /^[^…“(]+…$/.test(l) && env.graph.nodes.some((m, j) => j !== i && m.name && m.name !== env.graph.nodes[i].name && m.name.startsWith(l.slice(0, -1)));
      labels.forEach((l, i) => { if (labels.indexOf(l) !== i || opens(l, i)) alike.push(`${dir} ${max} ${l}`); });
    }
  }
  ok(!alike.length, "no two gallery cards are called the same, got " + alike.length + ": " + alike.slice(0, 4).join(", "));
}

// ---- off switches and strings ----------------------------------------------------------
{
  const { env, api, port, pages } = editor({ ...PHOTO, na: false }); api.prepareBranches(api.wireBranchQuery(port("i", "image", "out"))); api.openQuickAdd(500, 50, port("i", "image", "out"), true);
  ok(!pages.quickadd.querySelector("button[data-branch]") && pages.quickadd.items().length > 3 && env.graph.nodes.length === 1, "switched off, the menus are as before");
  for (const s of ["Continue with", "Connect through", "uses {names}", "on the left", "on the right", "at the top", "at the bottom", "in the middle", "no. {n} from the left", "no. {n} from the top", "{name} as mesh", "from {name}", "replaces your text", "for {name}", "Added: {name}. About ${cost} more per run.", "Delete selection", "Connect {from} to {to} through {steps}", "Added: {name}", "Couldn’t add those nodes. Your workflow is unchanged."]) ok(inAllLanguages(s), `"${s}" is in all five language maps`);
  ok(!/ParticleGAN/.test(SRC.slice(SRC.indexOf("/* Branches: one menu row"), SRC.indexOf("// pan (one finger / drag)"))), "the branch rows are not a ParticleGAN");
  for (const table of ["BRANCH_FILLS", "BRANCH_AS"]) for (const [, s] of line(table).matchAll(/:"([^"]+)"/g)) ok(inAllLanguages(s), `"${s}" is in all five language maps`);
  ok(inAllLanguages("into {name}"), `"into {name}" is in all five language maps`);
  ok(/closest\("[^"]*\bimg, \.rtext\b[^"]*"\)\) return;/.test(SRC.slice(SRC.indexOf("let cardHold = 0;"), SRC.indexOf('$("seldelete").onclick'))), "holding a result picture or text on touch is left to the browser");
  ok(/Continue with/.test(readFileSync(new URL("../CONTRIBUTING.md", import.meta.url), "utf8")), "CONTRIBUTING.md describes the rows");
}
if (failed) { console.error(`✗ branch-menus: ${failed} of ${failed + passed} failed`); process.exit(1); }
console.log(`✓ branch-menus: ${passed} assertions on rows, keys, one undo, rollback at every wire and the off switch`);

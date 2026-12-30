#!/usr/bin/env node
// Pins the pure pre/post-processing of the "describe changes" graph copilot in
// index.html — the path that turns a natural-language edit into an applied graph:
//
//   toSimple → (LLM rewrite, NOT tested) → fromSimple → sanitizeFields →
//   validate → diff, with placeNew / normalizeLinks as helpers.
//
// The copilot itself calls an LLM. This check NEVER does: it lifts the shipped
// PURE functions out of index.html as text and runs them in a sandbox against
// stubs, so we exercise the exact code that decides what the user ends up with
// after a described edit — no network, no browser, no API spend.
//
// Invariants pinned (see each check() below):
//   1. MEDIA CARRY — a described edit must not silently destroy the user's
//      uploaded photo/song: fromSimple carries the stripped-away media fields of
//      a SURVIVING node back into the applied graph.
//   2. DELETION RESPECTED (audit M4) — a *visible* field the planner omitted
//      from a surviving node stays deleted, not resurrected from prev.
//   3. SANITIZE — an out-of-range paid option (duration 60 on a 5/10s model, a
//      bad inpaint size, an over-cap vframes count) is brought back to a legal
//      value before it can reach a run payload: the nearest number, else the old
//      value, else the default. What was asked for is noted for the result line.
//   4. VALIDATE — a hand-built cycle, a portless link, a wire between different
//      port types and two wires in one input are all rejected.
//   5. PLACEMENT / LINK SHAPE — new nodes get numeric coordinates; links
//      normalize to the internal string form (survivors keep their exact spot).

import { readFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runRules, videoRules } from "./lib/editor-vm.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const window = {};
new Function("window", readFileSync(join(ROOT, "vendor/njs-engine.js"), "utf8"))(window);

// ---- JS-string/comment/template-aware `{ ... }` matcher (house pattern; see
//      check-share-link.mjs). Returns the index of the `}` closing `{` at openIdx.
function matchBrace(src, openIdx) {
  let depth = 0;
  const tmpl = [];
  let mode = "code"; // code | sq | dq | tpl | line | block
  for (let i = openIdx; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (mode === "code") {
      if (c === "/" && n === "/") { mode = "line"; i++; }
      else if (c === "/" && n === "*") { mode = "block"; i++; }
      else if (c === "'") mode = "sq";
      else if (c === '"') mode = "dq";
      else if (c === "`") mode = "tpl";
      else if (c === "{") depth++;
      else if (c === "}") {
        depth--;
        if (tmpl.length && depth === tmpl[tmpl.length - 1]) { tmpl.pop(); mode = "tpl"; }
        else if (depth === 0) return i;
      }
    } else if (mode === "line") { if (c === "\n") mode = "code"; }
    else if (mode === "block") { if (c === "*" && n === "/") { mode = "code"; i++; } }
    else if (mode === "sq") { if (c === "\\") i++; else if (c === "'") mode = "code"; }
    else if (mode === "dq") { if (c === "\\") i++; else if (c === '"') mode = "code"; }
    else if (mode === "tpl") {
      if (c === "\\") i++;
      else if (c === "`") mode = "code";
      else if (c === "$" && n === "{") { mode = "code"; tmpl.push(depth); depth++; i++; }
    }
  }
  throw new Error("unbalanced braces from index " + openIdx);
}

// pull `function <name>(...) { ... }` out as text
function extractFunction(src, name) {
  const sig = new RegExp("function\\s+" + name + "\\s*\\([^)]*\\)\\s*\\{");
  const m = sig.exec(src);
  if (!m) throw new Error(`could not find function ${name}() in index.html`);
  const open = src.indexOf("{", m.index);
  const close = matchBrace(src, open);
  return src.slice(m.index, close + 1);
}

// Assemble a runnable module from the SHIPPED source pieces + stubbed dependencies.
// The stubs stand in for the editor's live catalog/registry (NODE_TYPES, dimDefs,
// SIZES, …) — they are NOT the logic under test; the extracted functions are.
const COPILOT_FNS = ["splitBetween", "mayShare", "strip", "fieldView", "toSimple", "placeNew", "fromSimple", "sanitizeFields", "outPort", "validate", "diff", "normalizeLinks", "wireEnds", "replaceWires", "severalPlaces", "mendCommas"];

function buildModule(src) {
  const bodies = COPILOT_FNS.map((f) => extractFunction(src, f)).join("\n\n");
  const media = src.match(/const MEDIA_KEYS = new Set\(\[.*?\]\);/)[0];
  const program = `
    "use strict";
    ${media}
    // Port-name regexes lifted verbatim from index.html — validate()'s port check reads them.
    const IMG_PORT_RE = /^img\\d+$/, EDIT_IMG_RE = /^image\\d*$/, VID_PORT_RE = /^vid\\d+$/, AUD_PORT_RE = /^audio\\d*$/, MESH_PORT_RE = /^mesh\\d*$/, REF_PORT_RE = /^ref\\d+$/;
    ${videoRules}
    ${runRules}
    // Stubs of the live registry. validate() now derives a type's REAL ports from outputs/body/the
    // dynamic-port flags, so those must be present (the extracted functions are the logic under test,
    // not these shapes). bodies use single quotes so their attr quotes survive this template literal.
    const P = (name)=> '<textarea data-f="' + name + '"></textarea>';   // one wirable field port
    const NODE_TYPES = {
      game:{}, mupload:{},
      text:{ outputs:[{name:"text",type:"text"}], body:()=> P("text") },
      choice:{ outputs:[{name:"text",type:"text"}], body:()=> "" },
      transitionimage:{ textPorts:["word","plan","effect"], outputs:[{name:"video",type:"video"}], body:()=> "" },
      transitionvideo:{ textPorts:["effect"], outputs:[{name:"video",type:"video"}], body:()=> "" },
      edit:{ modelKind:true, imageInputs:{multi:true}, outputs:[{name:"image",type:"image"}], body:()=> P("system")+P("prompt") },
      llm:{ modelKind:true, imageInputs:"vision", audioInput:"audio_input", outputs:[{name:"text",type:"text"}], body:()=> P("system")+P("prompt") },
      decide:{ modelKind:true, inputs:[{name:"text",type:"text"}], outputs:[{name:"yes",type:"text"},{name:"no",type:"text"}], body:()=> P("question") },
      image:{ modelKind:true, outputs:[{name:"image",type:"image"}], body:()=> P("prompt") },
      tvideo:{ modelKind:true, refInputs:true, outputs:[{name:"video",type:"video"}], body:()=> P("prompt") },
      ivideo:{ modelKind:true, endFrame:true, outputs:[{name:"video",type:"video"}], body:()=> P("prompt") },
      inpaint:{ modelKind:true, imageInputs:{multi:true}, outputs:[{name:"image",type:"image"}], body:()=> P("prompt") },
      split:{ inputs:[{name:"text",type:"text"}], outputs:(n)=> String(n.fields.names || "").split("\\n").map((name)=> ({ name, type:"text" })), body:()=> "" },
      vframes:{ inputs:[{name:"video",type:"video"}], outputs:(n)=> [{name:"frame1",type:"image"}], body:()=> "" },
      music:{ modelKind:true, outputs:[{name:"audio",type:"audio"}], body:()=> P("prompt") },
      tts:{ modelKind:true, outputs:[{name:"audio",type:"audio"}], body:()=> P("prompt") },
      transcribe:{ modelKind:true, audioInput:"audio_input", outputs:[{name:"text",type:"text"}], body:()=> "" },
      endpoint:{ inputs:[{name:"text",type:"text"}], outputs:[{name:"text",type:"text"}],
        body:()=> '<input data-f="url"/><select data-f="mode"></select>'+P("prompt") },
    };
    // Audio nodes render these param textareas into the empty data-params slot AFTER body() runs, so
    // validate()'s port check reads them from AUDIO_PARAMS (mirrors the real table's shape — textarea
    // params become wirable text ports; number/select/boolean ones never do).
    const AUDIO_PARAMS = {
      music: [ { id:"lyrics", type:"textarea" }, { id:"negative_prompt", type:"textarea" }, { id:"seed", type:"number" } ],
      tts:   [ { id:"instructions", type:"textarea" }, { id:"speed", type:"number" } ],
    };
    function defModelFor(type){ return "stub-default-model"; }
    // real dimDefs returns [{ f, options:[[value,label],…], def }]; stub the shape,
    // not the loop under test (sanitizeFields snaps against whatever table this yields).
    function dimDefs(type, model){
      if(type==="tvideo" || type==="ivideo") return [{ f:"duration", options:[["5","5"],["10","10"]], def:"5", known:true }];
      if(type==="image" || type==="edit" || type==="inpaint") return [{ f:"size", options:[["1024x1024","1024x1024"],["512x512","512x512"]], def:"1024x1024", known:true, shapes: type==="edit" ? [] : undefined }];
      return [];
    }
    function audioFields(t, it){ return []; }
    function catItem(kind, model){ return null; }
    const SIZES = [["1024x1024"],["512x512"]];
    const MAX_FRAMES = 8;

    ${bodies}

    return { strip, toSimple, placeNew, fromSimple, sanitizeFields, validate, diff, normalizeLinks, replaceWires, severalPlaces, mendCommas };
  `;
  return new Function("window", program)(window);
}

// ---- the invariant checks: each returns a list of failure strings ----
function runInvariants(mod) {
  const F = [];
  const { fromSimple, sanitizeFields, validate, placeNew, normalizeLinks, diff, replaceWires, severalPlaces, mendCommas } = mod;

  // 1. MEDIA CARRY — a surviving node's uploaded media (stripped before the planner
  //    ever saw it) survives the described edit.
  {
    const prev = { nodes: [{ id: "n1", type: "edit", x: 100, y: 50,
      fields: { prompt: "make it pop", image: "data:image/png;base64,AAAA" } }], links: [] };
    const simple = { nodes: [{ id: "n1", type: "edit", fields: { prompt: "make it dramatic" } }], links: [] };
    const out = fromSimple(simple, prev);
    const n1 = out.nodes.find((n) => n.id === "n1");
    if (!n1) F.push("MEDIA CARRY: surviving node n1 vanished from the applied graph");
    else {
      if (n1.fields.image !== "data:image/png;base64,AAAA")
        F.push(`MEDIA CARRY: fromSimple dropped the user's uploaded image (fields.image=${JSON.stringify(n1.fields.image)}) — a described edit would silently destroy the upload`);
      if (n1.fields.prompt !== "make it dramatic")
        F.push(`MEDIA CARRY: the planner's prompt edit was lost (fields.prompt=${JSON.stringify(n1.fields.prompt)})`);
    }
  }

  // A linked file is private by field name alone. The nested data URL
  // fallback cannot recover it if the top-level carry is lost.
  {
    const image = "https://example.com/photo.png";
    const prev = { nodes: [{ id:"n1", type:"edit", fields:{ image, prompt:"soft light" } }], links:[] };
    const seen = mod.toSimple(prev);
    if ("image" in seen.nodes[0].fields) F.push("MEDIA CARRY: the linked picture was sent to the planner");
    seen.nodes[0].fields.prompt = "sunset";
    const kept = fromSimple(seen, prev).nodes[0].fields;
    if (kept.image !== image || kept.prompt !== "sunset") F.push("MEDIA CARRY: lost the linked picture or its prompt edit");
  }

  // A saved game can be HTML, not just a data URL. Only the prompt is editable here.
  {
    const game = '<!doctype html><img src="data:image/png;base64,AAAA">';
    const prev = { nodes: [{ id: "n1", type: "game", x: 0, y: 0, fields: { game, prompt: "jump" } }], links: [] };
    const seen = mod.toSimple(prev);
    if ("game" in seen.nodes[0].fields) F.push("MEDIA CARRY: the saved game was sent to the planner");
    seen.nodes[0].fields.prompt = "jump higher";
    const kept = fromSimple(seen, prev).nodes[0].fields;
    if (kept.game !== game || kept.prompt !== "jump higher") F.push("MEDIA CARRY: lost the saved game or its prompt edit");
  }

  // A text step can include a picture inside otherwise editable instructions.
  {
    const data = "data:image/png;base64," + "QUJD".repeat(10000);
    const words = 'red bike <img src="' + data + '"> at sunset';
    const prev = { nodes: [{ id:"n1", type:"text", fields:{ text:words } }], links:[] };
    const seen = mod.toSimple(prev), field = seen.nodes[0].fields;
    if (!field.text?.includes("red bike") || !field.text.includes("at sunset") || !field.text.includes("NANOODLE_MEDIA_") ||
      /QUJD|base64/i.test(JSON.stringify(seen))) F.push("MEDIA CARRY: inline image hid the surrounding text or exposed bytes");
    field.text = field.text.replace("red bike", "green bike");
    const result = () => fromSimple(seen, prev).nodes[0].fields.text;
    if (result()!==words.replace("red bike", "green bike")) F.push("MEDIA CARRY: inline image or adjacent edit lost");
    field.text += field.text;
    if (result()!==words) F.push("MEDIA CARRY: duplicated inline image accepted");
    field.text = "green bike";
    if (result()!==words) F.push("MEDIA CARRY: removed inline image accepted");
  }

  // "model" can be a model name or the 3D input's entire GLB.
  {
    const file = " DATA:model/gltf-binary;base64," + "QUJD".repeat(10000);
    const extra = '<audio src="data:audio/wav;base64,BBB">';
    const prev = { nodes: [
      { id:"n1", type:"mupload", fields:{ model:file } },
      { id:"n2", type:"llm", fields:{ model:"chat", options:{ target:1, refs:[extra,{clip:file, label:"quiet"}] } } }
    ], links:[] };
    const seen = mod.toSimple(prev);
    if(/QUJD|BBB|base64/i.test(JSON.stringify(seen)) || seen.nodes[1].fields.model!=="chat" || "model" in seen.nodes[0].fields)
      F.push("MEDIA CARRY: leaked a GLB, embedded audio, or lost the model id");
    seen.nodes[1].fields.options.refs[1].label = "louder";
    delete seen.nodes[1].fields.options.target;
    const [mesh, step] = fromSimple(seen, prev).nodes;
    const { options } = step.fields;
    if(mesh.fields.model!==file || options.refs[0]!==extra || options.refs[1].clip!==file || options.refs[1].label!=="louder" || "target" in options)
      F.push("MEDIA CARRY: nested file or sibling setting lost");
  }

  // 1b. ENDPOINT KEY — the Authorization value of a Custom endpoint is for its own host. It never
  //     goes to the planner, and it is still on the card after the edit.
  {
    const prev = { nodes: [{ id: "n1", type: "endpoint", x: 0, y: 0,
      fields: { url: "http://127.0.0.1:8787/v1/chat/completions", auth: "Bearer secret-key", prompt: "hello" } }], links: [] };
    const seen = mod.toSimple(prev);
    if (JSON.stringify(seen).includes("secret-key")) F.push("ENDPOINT KEY: the Authorization value was sent to the planner");
    seen.nodes[0].fields.prompt = "good evening";
    const kept = fromSimple(seen, prev).nodes[0].fields;
    if (kept.auth !== "Bearer secret-key" || kept.prompt !== "good evening") F.push(`ENDPOINT KEY: the card lost its key or the edit (${JSON.stringify(kept)})`);
  }

  // 2. DELETION RESPECTED (audit M4) — a VISIBLE field the planner omitted stays
  //    gone; only the invisible media is carried back.
  {
    const prev = { nodes: [{ id: "n1", type: "edit", x: 0, y: 0,
      fields: { prompt: "keep", system: "delete me", image: "data:image/png;base64,BBBB" } }], links: [] };
    const simple = { nodes: [{ id: "n1", type: "edit", fields: { prompt: "keep" } }], links: [] };
    const out = fromSimple(simple, prev);
    const n1 = out.nodes.find((n) => n.id === "n1");
    if (n1 && "system" in n1.fields)
      F.push(`DELETION RESPECTED: an omitted visible field was resurrected (fields.system=${JSON.stringify(n1.fields.system)}) — the planner's deletion was undone`);
    if (n1 && n1.fields.image !== "data:image/png;base64,BBBB")
      F.push("DELETION RESPECTED: media should still be carried even while a visible field is deleted");
  }

  // 3. SANITIZE — out-of-range paid options come back to legal values.
  {
    // duration 60 on a 5/10s model → the longest it offers
    const bad = { id: "n2", type: "tvideo", fields: { model: "m", duration: 60 } };
    sanitizeFields(bad);
    if (String(bad.fields.duration) !== "10")
      F.push(`SANITIZE: an illegal duration survived (duration=${JSON.stringify(bad.fields.duration)}) — an invalid paid option could reach a run payload`);
    // …and the limit is noted, unless the value was there before the request
    const noted = (type, fields, was) => { const notes = [], n = { id: "n9", type, fields: { ...fields } }; sanitizeFields(n, was && { fields: was }, notes); return JSON.stringify([n.fields, notes.map((x) => [x.key, x.asked, x.got, x.why, x.stays])]); };
    for (const [what, got, want] of [
      ["asked for more than the longest", noted("ivideo", { duration: "60" }, { duration: "5" }), [{ duration: "10" }, [["duration", "60", "10", "most", false]]]],
      ["already at the longest", noted("ivideo", { duration: "60 s" }, { duration: "10" }), [{ duration: "10" }, [["duration", "60 s", "10", "most", true]]]],
      ["between two offers", noted("ivideo", { duration: 8 }, { duration: "5" }), [{ duration: "10" }, [["duration", 8, "10", "closest", false]]]],
      ["not a number: the old value stays", noted("image", { size: "poster" }, { size: "512x512" }), [{ size: "512x512" }, [["size", "poster", "512x512", "none", true]]]],
      ["not a number on a new card: the default", noted("image", { size: "poster" }), [{ size: "1024x1024" }, [["size", "poster", "1024x1024", "none", false]]]],
      ["left over from another model: no note", noted("ivideo", { duration: "8" }, { duration: "8" }), [{ duration: "10" }, []]],
    ]) if (got !== JSON.stringify(want)) F.push(`SANITIZE: ${what}: got ${got}, want ${JSON.stringify(want)}`);
    // a legal value is left untouched
    const ok = { id: "n3", type: "tvideo", fields: { model: "m", duration: "10" } };
    sanitizeFields(ok);
    if (String(ok.fields.duration) !== "10")
      F.push(`SANITIZE: a legal duration was wrongly changed (duration=${JSON.stringify(ok.fields.duration)})`);
    // inpaint size not in the catalog list → snapped to the model default (dimDefs, not SIZES-strip)
    const inp = { id: "n4", type: "inpaint", fields: { size: "9999x9999" } };
    sanitizeFields(inp);
    if (String(inp.fields.size) === "9999x9999")
      F.push(`SANITIZE: an out-of-catalog inpaint size survived (size=${JSON.stringify(inp.fields.size)})`);
    else if (String(inp.fields.size) !== "1024x1024")
      F.push(`SANITIZE: an out-of-catalog inpaint size snapped to ${JSON.stringify(inp.fields.size)} (want the catalog default)`);
    // a described change that names a shape ends "match source"; one that doesn't keeps it, and a new card starts on it
    const card = { model: "m", size: "1024x1024", matchSource: true }, plain = { model: "m", size: "1024x1024" };
    const matches = [[{ ...card, size: "512x512" }, card], [{ ...card, prompt: "red" }, card], [{ model: "m" }], [{ ...plain, prompt: "red" }, plain], [{ ...plain, matchSource: "true" }, plain]]
      .map(([fields, was]) => { const n = { id: "n6", type: "edit", fields: { ...fields } }; sanitizeFields(n, was && { fields: was }); return n.fields.matchSource === true; });
    if (matches.join() !== "false,true,true,false,true") F.push(`SANITIZE: match source after a described change: ${matches}`);
    // vframes count over MAX_FRAMES → clamped
    const vf = { id: "n5", type: "vframes", fields: { frames: "20" } };
    sanitizeFields(vf);
    if (parseInt(vf.fields.frames, 10) > 8)
      F.push(`SANITIZE: a vframes count above the cap survived (frames=${JSON.stringify(vf.fields.frames)})`);
  }

  // 4. VALIDATE — cycles and portless links are rejected; a clean graph passes.
  {
    const okG = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "llm", fields: {} }],
      links: [{ from: "n1.text", to: "n2.prompt" }] };
    if (!validate(okG).ok)
      F.push(`VALIDATE: a legal feed-forward graph was rejected (${validate(okG).errs.join("; ")})`);

    // two llm nodes wired prompt↔text: every port is REAL, so the ONLY defect is the loop —
    // keeps this pin measuring the cycle check, not the new port check.
    const cyc = { nodes: [{ id: "n1", type: "llm", fields: {} }, { id: "n2", type: "llm", fields: {} }],
      links: [{ from: "n1.text", to: "n2.prompt" }, { from: "n2.text", to: "n1.prompt" }] };
    const cr = validate(cyc);
    if (cr.ok) F.push("VALIDATE: a cyclic graph was accepted — the run engine would loop");
    else if (!cr.errs.some((e) => /loop|flow one way/.test(e)))
      F.push(`VALIDATE: a cycle was rejected but without a loop-specific message (${cr.errs.join("; ")})`);

    // portless link (audit L3): "n1" has no `.port` → rejected (verified: shipped
    // code guards `!fp || !tp`, so this is a real pin, not a FINDING).
    const portless = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "llm", fields: {} }],
      links: [{ from: "n1", to: "n2.prompt" }] };
    const pr = validate(portless);
    if (pr.ok) F.push("VALIDATE: a portless link (no nodeId.port) was accepted");
    else if (!pr.errs.some((e) => /port/.test(e)))
      F.push(`VALIDATE: a portless link was rejected but without a port-specific message (${pr.errs.join("; ")})`);
  }

  // 4b. WIRES — types match and an input holds one wire: a new wire replaces the old one, as by hand.
  {
    const nodes = [["n1", "text"], ["n2", "image"], ["n3", "edit"], ["n4", "tts"], ["n5", "image"], ["n6", "vframes"], ["n7", "tvideo"]].map(([id, type]) => ({ id, type, fields: {} }));
    const L = (...w) => w.map((x) => { const [from, to] = x.split(">"); return { from, to }; }), errs = (...w) => validate({ nodes, links: L(...w) }).errs;
    for (const w of ["n4.audio>n3.image", "n1.text>n3.image", "n2.image>n3.prompt", "n2.image>n6.video", "n4.audio>n7.ref1"])
      if (!errs(w).some((e) => /which takes/.test(e))) F.push(`WIRES: ${w} joins two port types and was accepted`);
    for (const w of ["n2.image>n3.image2", "n1.text>n3.model", "n7.video>n6.video", "n2.image>n7.ref1", "n1.text>n4.instructions"])
      if (errs(w).length) F.push(`WIRES: ${w} was refused (${errs(w)})`);
    if (!errs("n2.image>n3.image", "n5.image>n3.image").some((e) => /two wires/.test(e))) F.push("WIRES: two wires in one input were accepted");
    const fork = [{ id: "d", type: "decide", fields: { mode: "yesno", branch: true } }, ...["a", "b"].map((id) => ({ id, type: "llm", fields: {} })), { id: "v", type: "tts", fields: {} }];
    const met = validate({ nodes: fork, links: L("d.yes>a.prompt", "d.no>b.prompt", "a.text>v.prompt", "b.text>v.prompt") }).errs;
    if (met.length) F.push(`WIRES: the two sides of a Decide in one input were refused (${met})`);
    const only = [["d.yes>a.runIf", "d.no>b.runIf", "n1.text>a.prompt"], ["d.yes>n2.runIf", "e.no>n2.runIf"]], two = [...fork, { ...fork[0], id: "e" }];
    for (const wires of only) { const no = validate({ nodes: [...nodes, ...two], links: L(...wires) }).errs; if (no.length) F.push(`WIRES: ${wires.join(", ")} was refused (${no})`); }
    for (const [why, ...wires] of [["doesn't have", "d.yes>n1.runIf"], ["two wires", "d.yes>n2.runIf", "d.no>n2.runIf"], ["which takes", "n2.image>n3.runIf"]])
      if (!validate({ nodes: [...nodes, ...two], links: L(...wires) }).errs.some((e) => e.includes(why))) F.push(`WIRES: ${wires.join(", ")} was accepted`);
    const swap = (links, before) => replaceWires(L(...links), L(...before), [...nodes, ...fork]).map((l) => l.from + ">" + l.to).join();
    const sides = ["d.yes>a.prompt", "d.no>b.prompt"], [a, b] = ["a.text>v.prompt", "b.text>v.prompt"];
    for (const [what, got, want] of [
      ["a new wire after the old one", swap(["n2.image>n3.image", "n5.image>n3.image"], ["n2.image>n3.image"]), "n5.image>n3.image"],
      ["a new wire before the old one", swap(["n5.image>n3.image", "n2.image>n3.image"], ["n2.image>n3.image"]), "n5.image>n3.image"],
      ["the same wire twice", swap(["n2.image>n3.image", "n2.image>n3.image"], []), "n2.image>n3.image"],
      ["two new wires", swap(["n2.image>n3.image", "n5.image>n3.image"], []), "n2.image>n3.image,n5.image>n3.image"],
      ["the two sides of a Decide, both there before", swap([...sides, a, b], [...sides, a, b]), [...sides, a, b].join()],
      ["the second side added to the first", swap([...sides, a, b], [...sides, a]), [...sides, a, b].join()],
      ["the second side written first", swap([...sides, b, a], [...sides, a]), [...sides, b, a].join()],
      ["a wire that replaces both sides", swap([...sides, a, b, "n1.text>v.prompt"], [...sides, a, b]), [...sides, "n1.text>v.prompt"].join()],
      ["both sides once the Decide no longer picks one", swap(["n1.text>a.prompt", ...sides, a, b], [...sides, a, b]), ["n1.text>a.prompt", sides[1], b].join()],
      ["a second answer into run only if", swap(["d.yes>a.runIf", "n1.text>a.runIf"], ["d.yes>a.runIf"]), "d.yes>a.runIf,n1.text>a.runIf"],
      ["from yes to no there", swap(["d.yes>a.runIf", "d.no>a.runIf"], ["d.yes>a.runIf"]), "d.no>a.runIf"],
      ["from yes to no", swap(["d.yes>a.prompt", "d.no>a.prompt"], ["d.yes>a.prompt"]), "d.no>a.prompt"],
    ]) if (got !== want) F.push(`WIRES: ${what}: ${got}, want ${want}`);
  }

  // 4c. NEVER A GUESS — a hunk that fits on several cards is refused unless its line number is exactly one of them.
  {
    const file = JSON.stringify({ nodes: ["n1", "n2", "n3"].map((id) => ({ id, type: "image", fields: { model: "m/a", size: "1024x1024" } })), links: [{ from: "n1.image", to: "n2.prompt" }, { from: "n1.image", to: "n3.prompt" }] }, null, 2);
    const at = file.split("\n").findIndex((l, i, all) => l.includes('"size"') && all[i - 4]?.includes('"n3"')) + 1;
    const hunk = (head, ...ctx) => `--- a/noodle-graph.json\n+++ b/noodle-graph.json\n${head}\n${ctx.map((l) => " " + l + "\n").join("")}-        "size": "1024x1024"\n+        "size": "512x512"`;
    const node = (id) => [`      "id": "${id}",`, '      "type": "image",', '      "fields": {', '        "model": "m/a",'];
    for (const [what, got, want] of [
      ["no number", severalPlaces(file, hunk("@@")), ["n1", "n2", "n3"]],
      ["a wrong number", severalPlaces(file, hunk("@@ -3,1 +3,1 @@")), ["n1", "n2", "n3"]],
      ["the exact number", severalPlaces(file, hunk(`@@ -${at},1 +${at},1 @@`)), null],
      ["the card's id as context", severalPlaces(file, hunk("@@", ...node("n2"))), null],
      ["shifted indentation", severalPlaces(file, hunk("@@").replaceAll('        "', '  "')), ["n1", "n2", "n3"]],
      ["a whole card between two others", severalPlaces(file, `@@\n       }\n     },\n${JSON.stringify({ id: "n100", type: "text", fields: { text: "new" } }, null, 2).replace(/^/gm, "+    ")},\n     {`), null],
      ["a card in the list of nodes or of wires", severalPlaces(file, '@@\n     },\n+    {"id": "n100", "type": "text", "fields": {}},\n     {')?.length > 1, true],
      ["a repeated wire end", severalPlaces(file, '@@\n-      "from": "n1.image",\n+      "from": "n2.image",'), []],
      ["old lines that are not in the file", severalPlaces(file, '@@\n-nothing\n+x'), null],
    ]) if (JSON.stringify(got) !== JSON.stringify(want)) F.push(`NEVER A GUESS: ${what}: ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
  }

  // 4d. COMMAS — one missing or left over between lines is mended, and nothing else changes.
  {
    const g = { nodes: [{ id: "n1", type: "text", fields: { text: "a, b [c] {d}:", n: 2 } }, { id: "n2", type: "llm", fields: {} }], links: [{ from: "n1.text", to: "n2.prompt" }] }, file = JSON.stringify(g, null, 2);
    if (JSON.stringify(JSON.parse(mendCommas(file))) !== JSON.stringify(g)) F.push("COMMAS: a good file was changed");
    for (const [from, to] of [['"n1",\n', '"n1"\n'], ["    },\n    {", "    }\n    {"], ['"n": 2\n', '"n": 2,\n'], ["  ],\n", "  ]\n"]]) {
      let back = ""; try { back = JSON.stringify(JSON.parse(mendCommas(file.replace(from, to)))); } catch { /* reported below */ }
      if (back !== JSON.stringify(g)) F.push(`COMMAS: ${JSON.stringify(to)} was not mended`);
    }
  }

  // 5. PLACEMENT / LINK SHAPE — new nodes get numeric coords; survivors keep their
  //    spot; links normalize to the internal string form.
  {
    const prev = { nodes: [{ id: "n1", x: 100, y: 50 }] };
    const simple = { nodes: [{ id: "n1" }, { id: "n100" }],
      links: [{ from: "n1.text", to: "n100.prompt" }] };
    const pos = placeNew(simple, prev);
    if (!(pos.n1 && pos.n1.x === 100 && pos.n1.y === 50))
      F.push(`PLACEMENT: a surviving node lost its exact position (pos.n1=${JSON.stringify(pos.n1)})`);
    if (!(pos.n100 && Number.isFinite(pos.n100.x) && Number.isFinite(pos.n100.y)))
      F.push(`PLACEMENT: a new node got non-numeric coordinates (pos.n100=${JSON.stringify(pos.n100)})`);

    const norm = normalizeLinks([
      { from: { node: "n1", port: "text" }, to: { node: "n2", port: "prompt" } },
      { from: "n3.image", to: "n4.image" },
    ]);
    if (norm[0].from !== "n1.text" || norm[0].to !== "n2.prompt")
      F.push(`LINK SHAPE: object-form link not normalized to string form (${JSON.stringify(norm[0])})`);
    if (norm[1].from !== "n3.image" || norm[1].to !== "n4.image")
      F.push(`LINK SHAPE: already-string link was mangled (${JSON.stringify(norm[1])})`);

    // a new node lands with numeric coords through the full fromSimple path too.
    const out = fromSimple(simple, { nodes: [{ id: "n1", x: 100, y: 50, fields: {} }], links: [] });
    const nn = out.nodes.find((n) => n.id === "n100");
    if (!(nn && Number.isFinite(nn.x) && Number.isFinite(nn.y)))
      F.push(`PLACEMENT: fromSimple emitted a new node without numeric coords (${JSON.stringify(nn)})`);
    // …and a SURVIVOR keeps its EXACT spot through fromSimple (not just via placeNew):
    // fromSimple copies old.x/old.y straight over, so a described edit never nudges an
    // untouched node — the user's canvas layout is preserved.
    const sv = out.nodes.find((n) => n.id === "n1");
    if (!(sv && sv.x === 100 && sv.y === 50))
      F.push(`PLACEMENT: fromSimple moved a surviving node from its exact spot (x=${sv && sv.x}, y=${sv && sv.y}) — a described edit shifted an untouched node`);

    // diff sanity: it reports the changed field so the user's review panel isn't blank.
    const d = diff(
      { nodes: [{ id: "n1", type: "llm", fields: { prompt: "a" } }], links: [] },
      { nodes: [{ id: "n1", type: "llm", fields: { prompt: "b" } }], links: [] });
    if (!(d.changed && d.changed.length === 1 && d.changed[0].fields.some((f) => f.key === "prompt")))
      F.push(`DIFF: a changed prompt field was not reported (${JSON.stringify(d.changed)})`);
  }

  // 6. PORT EXISTS (audit L3) — a wire aimed at a port the target type doesn't have is rejected
  //    (else it applies as a phantom wire that looks connected but the run engine reads nothing
  //    from), while a wire to a REAL structural/field port still passes (no false alarm).
  {
    const phantom = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "image", fields: {} }],
      links: [{ from: "n1.text", to: "n2.styl" }] };   // image nodes have no "styl" input port
    const pr = validate(phantom);
    if (pr.ok) F.push("PORT EXISTS: a wire to a non-existent input port (n2.styl on an image node) was accepted — a phantom dead wire");
    else if (!pr.errs.some((e) => /port/.test(e) && /styl/.test(e)))
      F.push(`PORT EXISTS: the phantom input port was rejected but not named in the recap (${pr.errs.join("; ")})`);

    const badOut = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "image", fields: {} }],
      links: [{ from: "n1.imagine", to: "n2.prompt" }] };   // a text node only outputs "text"
    if (validate(badOut).ok) F.push("PORT EXISTS: a wire FROM a non-existent output port (n1.imagine) was accepted");

    const good = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "image", fields: {} }],
      links: [{ from: "n1.text", to: "n2.prompt" }] };   // image DOES have a wirable prompt field port
    if (!validate(good).ok)
      F.push(`PORT EXISTS: a legal wire to a real field port was wrongly rejected (${validate(good).errs.join("; ")})`);

    // Split text calls its outputs what was typed in it, dots included.
    const path = { nodes: [{ id: "n1", type: "split", fields: { names: "title\nscenes.0.prompt" } }, good.nodes[1]], links: [{ from: "n1.scenes.0.prompt", to: "n2.prompt" }] };
    if (!validate(path).ok) F.push(`PORT EXISTS: an output with dots in its name was rejected (${validate(path).errs.join("; ")})`);
    const from = fromSimple(path, { nodes: [], links: [] }).links[0].from;
    if (from.node !== "n1" || from.port !== "scenes.0.prompt") F.push(`an output with dots in its name became ${JSON.stringify(from)}`);

    // dynamic slots still resolve: an edit node's image2 port and a tvideo ref1 port are real.
    const dyn = { nodes: [{ id: "n1", type: "image", fields: {} }, { id: "n2", type: "edit", fields: {} }],
      links: [{ from: "n1.image", to: "n2.image2" }] };
    if (!validate(dyn).ok)
      F.push(`PORT EXISTS: a real dynamic image slot (n2.image2) was wrongly rejected (${validate(dyn).errs.join("; ")})`);
  }

  // 7. AUDIO FIELD PORTS — an audio node's param textareas (music.lyrics, tts.instructions) are wired
  //    by addFieldPorts once refreshAudioParams injects them into the data-params slot, but they never
  //    show up in body()'s STATIC html. validate must read them from AUDIO_PARAMS or it false-rejects
  //    a valid plan and aborts the whole apply (the PR #238 blocking finding).
  {
    const lyr = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "music", fields: {} }],
      links: [{ from: "n1.text", to: "n2.lyrics" }] };
    if (!validate(lyr).ok)
      F.push(`AUDIO FIELD PORTS: a wire into music.lyrics was wrongly rejected (${validate(lyr).errs.join("; ")}) — a legit copilot plan would abort`);

    const ins = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "tts", fields: {} }],
      links: [{ from: "n1.text", to: "n2.instructions" }] };
    if (!validate(ins).ok)
      F.push(`AUDIO FIELD PORTS: a wire into tts.instructions was wrongly rejected (${validate(ins).errs.join("; ")})`);

    // still bites a genuinely bogus audio port — the fix widens the port set, it doesn't accept-all.
    const bogus = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "music", fields: {} }],
      links: [{ from: "n1.text", to: "n2.chorus" }] };   // music has no "chorus" field port
    if (validate(bogus).ok)
      F.push("AUDIO FIELD PORTS: a wire into a non-existent audio port (music.chorus) was accepted — the widened set lost its teeth");
  }

  // 8. ENDPOINT URL/MODE FIELD PORTS — Custom endpoint URL + mode are <input>/<select>
  //    field ports (addFieldPorts), not textareas. validate must accept a Choice wire into
  //    endpoint.url / endpoint.mode or a copilot plan that retargets the fetch is rejected.
  {
    const urlWire = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "endpoint", fields: {} }],
      links: [{ from: "n1.text", to: "n2.url" }] };
    if (!validate(urlWire).ok)
      F.push(`ENDPOINT FIELD PORTS: a wire into endpoint.url was wrongly rejected (${validate(urlWire).errs.join("; ")})`);

    const modeWire = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "endpoint", fields: {} }],
      links: [{ from: "n1.text", to: "n2.mode" }] };
    if (!validate(modeWire).ok)
      F.push(`ENDPOINT FIELD PORTS: a wire into endpoint.mode was wrongly rejected (${validate(modeWire).errs.join("; ")})`);

    const bogusEp = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "endpoint", fields: {} }],
      links: [{ from: "n1.text", to: "n2.auth" }] };
    if (validate(bogusEp).ok)
      F.push("ENDPOINT FIELD PORTS: a wire into endpoint.auth was accepted — auth must stay unwired");
  }

  // 9. A Choice can drive either Effect menu. Selectors only take text.
  for (const type of ["transitionimage", "transitionvideo"]) {
    const nodes = [{ id:"pick", type:"choice", fields:{} }, { id:"pic", type:"image", fields:{} }, { id:"film", type, fields:{} }];
    const wire = (from, port) => validate({ nodes, links:[{ from, to:"film." + port }] });
    if (!wire("pick.text", "effect").ok) F.push(type + " rejected a Choice wire into Effect");
    if (wire("pic.image", "effect").ok) F.push(type + " accepted a picture into Effect");
    if (wire("pick.text", "unknown").ok) F.push(type + " accepted a wire into a missing option");
  }

  // 10. NODE PROPS CARRY — a survivor keeps everything outside `fields` the planner never sees:
  //     its custom title (`name`), layout, and any other node-level prop. Live repro 2026-10-06
  //     (#692, glm-5.2 on main AND gpt-6.1-sol): a "rainy neon night" edit on the postcard graph
  //     reset Place→Text, Vibe→Choice, Spec→Join, Postcard prompt→LLM, Postcard→Image.
  {
    const prev = { nodes: [
      { id: "n2", type: "text", x: 10, y: 20, w: 300, sizes: { text: 120 }, name: "Place", fields: { text: "Taipei" }, futureProp: { keep: 1 } },
      { id: "n5", type: "llm", x: 400, y: 20, name: "Postcard prompt", fields: { model: "m", system: "be brief", prompt: "" } },
      { id: "n6", type: "image", x: 800, y: 20, name: "Postcard", fields: { model: "m" } },
    ], links: [] };
    // what the planner returns: id/type/fields only — every name/layout prop absent, n2's text edited
    const simple = { nodes: [
      { id: "n2", type: "text", fields: { text: "Taipei on a rainy neon night" } },
      { id: "n5", type: "llm", fields: { model: "m", system: "be brief" } },
      { id: "n6", type: "image", fields: { model: "m" } },
      { id: "n100", type: "text", fields: { text: "new" } },
    ], links: [] };
    const out = fromSimple(simple, prev);
    const by = Object.fromEntries(out.nodes.map((n) => [n.id, n]));
    for (const [id, want] of [["n2", "Place"], ["n5", "Postcard prompt"], ["n6", "Postcard"]])
      if (!by[id] || by[id].name !== want)
        F.push(`NODE PROPS CARRY: ${id}'s custom title "${want}" was dropped (name=${JSON.stringify(by[id] && by[id].name)}) — a described edit reset it to the node type`);
    const n2 = by.n2 || {};
    if (n2.w !== 300 || !n2.sizes || n2.sizes.text !== 120 || !n2.futureProp || n2.futureProp.keep !== 1)
      F.push(`NODE PROPS CARRY: n2 lost a node-level prop the plan never saw (w=${n2.w}, sizes=${JSON.stringify(n2.sizes)}, futureProp=${JSON.stringify(n2.futureProp)})`);
    if (n2.fields && n2.fields.text !== "Taipei on a rainy neon night")
      F.push(`NODE PROPS CARRY: the planner's field edit was lost (text=${JSON.stringify(n2.fields.text)})`);
    if (by.n100 && "name" in by.n100)
      F.push(`NODE PROPS CARRY: a brand-new node inherited a title (${JSON.stringify(by.n100.name)})`);
    if (prev.nodes[0].fields.text !== "Taipei")
      F.push("NODE PROPS CARRY: fromSimple mutated the previous graph's fields (version snapshots would change)");
  }

  // 9. MODEL FIELD PORTS — every modelKind node exposes a wirable model input (hidden twin of
  //    .modelpick via modelFieldHTML). validate must accept Choice → llm.model or a copilot plan
  //    that swaps the paid model id is rejected as a phantom port.
  {
    const modelWire = { nodes: [{ id: "n1", type: "choice", fields: {} }, { id: "n2", type: "llm", fields: {} }],
      links: [{ from: "n1.text", to: "n2.model" }] };
    if (!validate(modelWire).ok)
      F.push(`MODEL FIELD PORTS: a wire into llm.model was wrongly rejected (${validate(modelWire).errs.join("; ")})`);

    const imgModel = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "image", fields: {} }],
      links: [{ from: "n1.text", to: "n2.model" }] };
    if (!validate(imgModel).ok)
      F.push(`MODEL FIELD PORTS: a wire into image.model was wrongly rejected (${validate(imgModel).errs.join("; ")})`);

    const epModel = { nodes: [{ id: "n1", type: "text", fields: {} }, { id: "n2", type: "endpoint", fields: {} }],
      links: [{ from: "n1.text", to: "n2.model" }] };
    if (!validate(epModel).ok)
      F.push(`MODEL FIELD PORTS: a wire into endpoint.model was wrongly rejected (${validate(epModel).errs.join("; ")})`);
  }

  return F;
}

// ---- 6. CONTRACT COVERAGE (pure text; PR #259 regression) — every NODE_TYPE must have a
//      DESC_FIELDS entry, or the planner contract advertises "fields: —" and the LLM dutifully
//      emits the node EMPTY ("add a comment that says X" → blank sticky note). Types whose only
//      field is user media (stripped from the contract by design) are allowlisted instead. ----
const CONTRACT_FIELDLESS_OK = new Set(["aupload", "vupload", "mupload"]); // media-only: the user records/uploads in the app; nothing for the planner to set
function contractCoverage(src) {
  const F = [];
  const keysOf = (blockRe, label) => {
    const m = src.match(blockRe);
    if (!m) { F.push(`CONTRACT: could not locate ${label} in index.html — the extractor is stale`); return null; }
    return [...m[1].matchAll(/^ {4}"?([a-z][a-z0-9-]*)"?:\s*\{/gm)].map((k) => k[1]);
  };
  // NODE_TYPES entries sit at 2-space indent; DESC_FIELDS entries at 4-space.
  const ntm = src.match(/NODE_TYPES = \{([\s\S]*?)\n\};/);
  const nodeTypes = ntm ? [...ntm[1].matchAll(/^ {2}"?([a-z][a-z0-9-]*)"?: \{/gm)].map((k) => k[1]) : null;
  if (!nodeTypes) F.push("CONTRACT: could not locate NODE_TYPES in index.html — the extractor is stale");
  const descKeys = keysOf(/const DESC_FIELDS = \{([\s\S]*?)\n {2}\};/, "DESC_FIELDS");
  if (!nodeTypes || !descKeys) return F;
  if (nodeTypes.length < 20) F.push(`CONTRACT: NODE_TYPES extractor found only ${nodeTypes.length} types — the extractor is stale`);
  for (const t of nodeTypes) {
    if (!descKeys.includes(t) && !CONTRACT_FIELDLESS_OK.has(t))
      F.push(`CONTRACT COVERAGE: node type "${t}" has no DESC_FIELDS entry — the describe-changes planner is told it has NO fields and will emit it empty. Add one (or allowlist it in CONTRACT_FIELDLESS_OK if its only field is user media).`);
  }
  for (const k of descKeys) {
    if (!nodeTypes.includes(k))
      F.push(`CONTRACT COVERAGE: DESC_FIELDS entry "${k}" has no matching NODE_TYPE — dead entry or typo'd type name.`);
  }
  return F;
}

// ---- self-test: mutate the source for the 3 load-bearing invariants and confirm
//      each mutation produces a POINTED failure (proves the check actually bites). ----
function selfTest() {
  const src = readFileSync(join(ROOT, "index.html"), "utf8");
  const cases = [
    { name: "media-carry", need: /MEDIA CARRY/,
      // stop carrying the stripped-away media fields
      from: "if(!(k in seen)) carried[k] = old.fields[k];",
      to:   "if(false) carried[k] = old.fields[k];" },
    { name: "inline-media", need: /MEDIA CARRY: inline image/,
      from: "if(view?.note && !file.test(view.text))",
      to:   "if(false)" },
    { name: "nested-media", need: /MEDIA CARRY: nested file/,
      from: "if(part.keep) fields[key] = part.restored;",
      to:   "if(false) fields[key] = part.restored;" },
    { name: "sanitize-snap", need: /SANITIZE/,
      // never bring an out-of-range dim value back to what is offered
      from: "!d.options.some(o=> String(o[0])===String(cur))) snap(d.f, d.options.map(o=>o[0]), d.def);",
      to:   "!d.options.some(o=> String(o[0])===String(cur))) void 0;" },
    { name: "wire-types", need: /WIRES/,
      // stop comparing the two ends of a wire
      from: '!inPortType(toN.type, tp).split(" or ").includes(out.type))',
      to:   "false)" },
    { name: "ambiguous-hunk", need: /NEVER A GUESS/,
      // let a hunk that fits several cards through
      from: "if(at.length<2 || at.includes(start-1)) continue;",
      to:   "continue;" },
    { name: "validate-cycle", need: /VALIDATE: a cyclic graph was accepted/,
      // drop the cycle error
      from: 'if(cyclic) errs.push("that change would create a loop — workflows must flow one way");',
      to:   'if(cyclic) void 0;' },
    { name: "phantom-port", need: /PORT EXISTS/,
      // stop rejecting a wire to a port the target type doesn't have (audit L3)
      from: "if(toN && NODE_TYPES[toN.type] && !inPortOk(toN.type, tp))",
      to:   "if(false && toN && NODE_TYPES[toN.type] && !inPortOk(toN.type, tp))" },
    { name: "audio-field-port", need: /AUDIO FIELD PORTS/,
      // stop pulling audio param textareas (lyrics/instructions) into the wirable port set — the
      // PR #238 regression that false-rejected a valid wire into music.lyrics / tts.instructions
      from: 'for(const p of (AUDIO_PARAMS[type]||[])) if(p.type==="textarea" && !out.includes(p.id)) out.push(p.id);',
      to:   'for(const p of []) if(p.type==="textarea" && !out.includes(p.id)) out.push(p.id);' },
    { name: "contract-missing-type", need: /CONTRACT COVERAGE: node type "comment"/,
      // drop the comment entry from the planner contract — the PR #259 bug reintroduced
      from: '    comment:{ fields:{ text:"the note text", color:"yellow|pink|green|blue|purple|gray" } },',
      to:   "" },
    { name: "contract-dead-entry", need: /CONTRACT COVERAGE: DESC_FIELDS entry "commment"/,
      // typo the type name — the entry goes dead AND the real type loses coverage
      from: '    comment:{ fields:{ text:"the note text", color:"yellow|pink|green|blue|purple|gray" } },',
      to:   '    commment:{ fields:{ text:"the note text", color:"yellow|pink|green|blue|purple|gray" } },' },
    { name: "deletion-respected", need: /DELETION RESPECTED/,
      // the pre-04520f1 regression: merge ALL old fields under the planner's, resurrecting
      // a field the planner deliberately omitted (audit M4)
      from: "const fields = { ...carried, ...(sn.fields||{}) };",
      to:   "const fields = { ...(old ? old.fields : {}), ...(sn.fields||{}) };" },
  ];
  const out = [];
  for (const c of cases) {
    if (!src.includes(c.from)) { out.push(`  ✗ ${c.name}: anchor not found — the mutation is stale`); continue; }
    const mutated = src.replace(c.from, c.to);
    let failures;
    try { failures = runInvariants(buildModule(mutated)).concat(contractCoverage(mutated)); }
    catch (e) { out.push(`  ✗ ${c.name}: mutated build threw ${e.message}`); continue; }
    const hit = failures.some((f) => c.need.test(f));
    out.push(hit
      ? `  ✓ ${c.name}: caught (${failures.filter((f) => c.need.test(f)).length} pointed failure)`
      : `  ✗ ${c.name}: mutation NOT caught — check is blind here (got: ${failures.join(" | ") || "no failures"})`);
  }
  // sanity: the UNMUTATED source must pass clean, or the self-test proves nothing.
  const clean = runInvariants(buildModule(src)).concat(contractCoverage(src));
  out.push(clean.length ? `  ✗ baseline: clean source has failures — ${clean.join(" | ")}` : "  ✓ baseline: clean source passes");
  return out;
}

// ---- main ----
if (process.argv.includes("--self-test")) {
  const lines = selfTest();
  process.stdout.write("describe-apply self-test:\n" + lines.join("\n") + "\n");
  process.exit(lines.some((l) => l.includes("✗")) ? 1 : 0);
}

let failures;
try {
  const src = readFileSync(join(ROOT, "index.html"), "utf8");
  failures = runInvariants(buildModule(src)).concat(contractCoverage(src));
} catch (e) {
  process.stderr.write("✗ check-describe-apply harness error: " + (e && e.stack ? e.stack : e) + "\n");
  process.exit(1);
}

if (failures.length) {
  process.stderr.write("✗ the describe-changes copilot apply path is broken:\n\n- " + failures.join("\n- ") + "\n");
  process.exit(1);
}
process.stdout.write("✓ describe-changes apply path holds (media carry, deletion, sanitize, validate, placement, contract coverage).\n");

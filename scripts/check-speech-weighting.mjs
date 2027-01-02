#!/usr/bin/env node
// Run real Speech graphs in the editor and exported app, with either sender
// selected. Only the model catalog and the silent audio responses are mocked.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chrome, withPage } from "./lib/chrome-page.mjs";
import { probeSite } from "./lib/probe-site.mjs";

const site = probeSite();
if (!chrome) {
  console.log("Skipping the Speech browser check. Set NANOODLE_CHROMIUM to run it.");
  process.exit(0);
}

const rule = "Han characters count twice. Other Unicode code points count once.";
const qwen = "qwen-audio-4-tts", voice = "longanhuan_v4";
const model = (id, max_chars, character_weighting = rule) => ({
  id, name: id, category: "audio_tts", architecture: { modality: "text->audio" },
  capabilities: { text_to_speech: true }, pricing: { per_thousand_chars: 0.02, currency: "USD" },
  supported_parameters: { max_chars, character_weighting, voices: [voice], default_voice: voice },
});
const kotoba = "kotoba-technologies/kotoba-tts/v2/tts/ws";
const byteModel = (id, max_input_bytes) => ({
  ...model(id), pricing:{ per_thousand_utf8_bytes:0.0255, currency:"USD" },
  supported_parameters:{ max_input_bytes, voices:[voice], default_voice:voice },
});
const catalog = [
  model(qwen, 20000), model("six", 6), model("ten", 10), model("two", 2), model("one", 1),
  model("learned", 20000), model("plain", 6, "Han characters count twice."),
  byteModel(kotoba,12000), byteModel("five-bytes",5), byteModel("learned-bytes",12000),
  byteModel("three-bytes",3), byteModel("four-bytes",4),
  { ...model("char-limit",6,""), supported_parameters:{ max_chars:6, max_input_bytes:2 },
    pricing:{ per_thousand_chars:0.02, per_thousand_utf8_bytes:0.0255, currency:"USD" } },
  { ...model("file-limit"), supported_parameters:{ max_input_bytes:2 } },
];
function stub(rows) {
  for (const [k, v] of Object.entries({ noodle_hint_dismissed:"1", noodle_lang:"en", ngpt_key:"offline",
    njs_engine:"0", nn_prompt_caps:'{"audio:learned":6,"audio:learned-bytes":5}' })) localStorage.setItem(k, v);
  window.posts = [];
  window.billed = [];
  const real = window.fetch;
  window.fetch = async (input, opt = {}) => {
    const url = new URL(input.url || input, location.href);
    if (url.origin === location.origin || /^(blob|data):/.test(url.protocol)) return real(input, opt);
    if (url.hostname !== "nano-gpt.com") throw new Error("Offline Speech check");
    if (url.pathname === "/api/v1/audio/speech" && opt.method === "POST") {
      const body = JSON.parse(opt.body);
      posts.push([body.model, body.input]);
      // A silent 100 ms mono WAV. No x-cost, so every request must be metered.
      const wav = new Uint8Array(1644), view = new DataView(wav.buffer);
      for (const [at, text] of [[0,"RIFF"],[8,"WAVEfmt "],[36,"data"]]) wav.set(new TextEncoder().encode(text), at);
      for (const [at, value] of [[4,1636],[16,16],[24,8000],[28,16000],[40,1600]]) view.setUint32(at,value,true);
      for (const [at, value] of [[20,1],[22,1],[32,2],[34,16]]) view.setUint16(at,value,true);
      return new Response(wav, { headers: { "Content-Type":"audio/wav" } });
    }
    return Response.json({ data: url.pathname === "/api/v1/audio-models" ? rows : [] });
  };
}

// Expose the real calculator and observe charges without replacing either.
const app = readFileSync(join(site, "play.html"), "utf8")
  .replace("function bumpCost(c, credential){", "$& billed.push(c.usd);")
  .replace("return { mount, runGraph,", `return { mount, runGraph,
    async forecast(graph) {
      STATE = { graph };
      const step = graph.byId("v");
      return [await nodeUnitUsdPlay(step), (await sendsInPartsPlay(step)).count];
    },`);
const prefix = "汉".repeat(9999) + "😀";
const bytePrefix = "こ".repeat(3999) + "é"; // 11,999 UTF-8 bytes
const cases = [
  // Expected request strings and the independently counted units per request.
  [qwen, prefix + "𠀀A", [prefix,"𠀀A"], [19999,3], { count:"20,002 / 20,000" }],
  ["six", "汉𠀀😀A", ["汉𠀀😀A"], [6], { count:"6 / 6", delegate:true }],
  ["six", "汉𠀀A", ["汉𠀀A"], [5], { wire:true, count:"5 / 6", delegate:true }],
  ["six", "汉汉汉汉", ["汉汉汉","汉"], [6,2], { wire:true, count:"8 / 6" }],
  ["six", "😀".repeat(6), ["😀".repeat(6)], [6], { count:"6 / 6" }],
  ["learned", "汉汉汉汉", ["汉汉汉","汉"], [6,2], { count:"8 / 6" }],
  ["ten", "汉汉。  abc漢漢", ["汉汉。","abc漢漢"], [5,7]],
  ["plain", "汉汉汉汉", ["汉汉汉汉"], [4], { count:"4 / 6" }],
  ["six", "汉汉汉汉", ["  汉  "], [6], { input:"  汉  ", count:"JSON 6 / 6" }],
  ["six", "hi", ["汉汉汉","汉"], [6,2], { input:"汉汉汉汉", count:"JSON 8 / 6" }],
  ["plain", "123456789", ["hi"], [2], { input:"hi" }],
  ["six", "hi", [], [], { input:42, refusal:/nonempty string/ }],
  ["six", "hi", [], [], { input:"  ", refusal:/nonempty string/ }],
  ["one", "A汉", [], [], { refusal:/Han character needs two/ }],
  ["two", "汉".repeat(41), [], [], { refusal:/82 characters.*80 go in one/ }],
  [kotoba, bytePrefix + "𠀀x", [bytePrefix,"𠀀x"], [11999,5], { wire:true, bytes:true, count:"12,004 / 12,000" }],
  [kotoba, "😀".repeat(3000), ["😀".repeat(3000)], [12000], { bytes:true, count:"12,000 / 12,000" }],
  [kotoba, "Aé漢😀", ["Aé漢😀"], [10], { bytes:true, delegate:true, count:"10 / 12,000" }],
  ["five-bytes", "é 😀", ["é","😀"], [2,4], { bytes:true, count:"7 / 5" }],
  ["five-bytes", "x", ["é","😀"], [2,4], { input:"é😀", bytes:true, count:"JSON 6 / 5" }],
  ["learned-bytes", "A😀é", ["A😀","é"], [5,2], { bytes:true, count:"7 / 5" }],
  ["three-bytes", "ok😀", [], [], { bytes:true, refusal:/more UTF-8 bytes/ }],
  ["four-bytes", "😀".repeat(41), [], [], { bytes:true, refusal:/164 UTF-8 bytes.*160 go in one/ }],
  ["char-limit", "漢😀", ["漢😀"], [3], { plain:true, count:"3 / 6" }],
  ["file-limit", "漢😀", ["漢😀"], [3], { plain:true }],
];
const node = (id,type,fields) => ({ id, type, fields, x:0, y:0 });
function workflow(model, prompt, opts) {
  const fields = { model:opts.wire ? "plain" : model, voice, prompt:opts.wire ? "stale prompt" : prompt };
  if ("input" in opts) fields.extraJson = JSON.stringify({ input:opts.input });
  const nodes = [node("v","tts",fields)], links = [];
  if (opts.wire) for (const [port,text] of Object.entries({model,prompt})) {
    nodes.push(node(port,"text",{text}));
    links.push({id:"to-"+port,from:{node:port,port:"text"},to:{node:"v",port}});
  }
  return { v:1, nodes, links };
}

async function exercise(player, library, data) {
  localStorage.setItem("njs_engine", String(library));
  posts.length = billed.length = window.delegations = 0;
  let price, count, error, note, limit, counter, maxlength;
  if (player) {
    const graph = NoodleApp.materialize(data);
    [price, count] = await NoodleApp.forecast(graph);
    await NoodleApp.runGraph(graph, { onStatus(id, status, text) { if (status === "error") error = text; } });
  } else {
    applyGraphData(data);
    const step = byId("v"), onCard = s => step.el.querySelector(s)?.textContent || "";
    price = nodeUnitUsd(step);
    count = sendsInParts(step).count;
    counter = onCard(".inputcount");
    limit = onCard("[data-limit-text]");
    maxlength = step.el.querySelector('[data-f="prompt"]').maxLength;
    note = onCard(".partnote");
    await runGroup(["v"]);
  }
  return { price, count, posts, billed, delegations, error, note, limit, counter, maxlength };
}

await withPage("(" + stub + ")(" + JSON.stringify(catalog) + ")", async ({open,run,until}) => {
  for (const player of [false,true]) {
    if (player) await open("/play.html", "!!window.NoodleApp?.mount && !!window.NanoodleEngine");
    else {
      await open("/", "typeof catalogs !== 'undefined' && catalogs.audio?.length && !!loadNjsEngine()");
      await until("!!window.NanoodleEngine");
      await run("const book = accrue; accrue = (j,est,...args) => { billed.push(est); return book(j,est,...args); }; 0");
    }
    await run(`const engine = window.NanoodleEngine;
      window.NanoodleEngine = { ...engine, RUNNERS:{ ...engine.RUNNERS,
        tts(...args){ delegations++; return engine.RUNNERS.tts(...args); } } }; 0`);
    for (const library of [0,1]) for (const [model,text,parts,units,opts = {}] of cases) {
      const label = [player ? "app" : "editor", library ? "SDK" : "local", model, text.length, JSON.stringify(opts)].join(" ");
      const result = await run("(" + exercise + ")(" + [player, library, JSON.stringify(workflow(model,text,opts))] + ")");
      assert.deepEqual(result.posts, parts.map(part => [model,part]), label);
      assert.equal(result.billed.length, parts.length, label);
      if (opts.refusal) {
        assert.match(player ? result.error : result.note, opts.refusal, label);
        assert.equal(result.price, null, label);
        continue;
      }
      if (opts.delegate) assert.equal(result.delegations, library, label);
      assert.equal(result.count, parts.length, label);
      const near = (got,n) => assert.ok(Math.abs(got - n * (opts.bytes ? 0.0255 : 0.02) / 1000) < 1e-12, label + " estimated " + got);
      units.forEach((n,i) => near(result.billed[i], n));
      near(result.price, units.reduce((a,b) => a+b));
      if (!player) {
        assert.equal(result.limit.includes("Han characters count twice."), model !== "plain" && !opts.plain && !opts.bytes, label);
        assert.equal(result.limit.includes("UTF-8 bytes per request"), !!opts.bytes, label);
        if (opts.count) assert.ok(result.counter.includes(opts.count), label + " observed " + result.counter);
        if (model !== "plain" && !opts.plain) assert.equal(result.maxlength, -1, label);
        if (parts.length > 1) assert.match(result.note, /2 parts, one paid request each/, label);
      }
    }
  }
}, { "/play.html":{ body:app } }, site);
console.log("✓ Speech counted, priced and sent " + cases.length*4 + " graphs in the editor and player with both engines");

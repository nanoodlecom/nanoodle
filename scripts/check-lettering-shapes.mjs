#!/usr/bin/env node
/**
 * What a Lettering card hands on: a square as before, the shape of a connected photo, or the words alone on nothing.
 * Drawn by the real card in the editor and by an app. No key, no request. Skipped when no browser is found.
 */
import assert from "node:assert/strict";
import { chrome, withPage } from "./lib/chrome-page.mjs";

if (!chrome) { console.log("⊘ lettering-shapes: no Chrome, skipped"); process.exit(0); }
let n = 0;
const stub = () => {
  localStorage.setItem("noodle_hint_dismissed", "1"); localStorage.setItem("noodle_lang", "en");
  window.photo = (w, h) => { const c = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = c.getContext("2d"); g.fillStyle = "#2a7"; g.fillRect(0, 0, w, h); g.fillStyle = "#fd2"; g.fillRect(0, 0, w / 8, h); return c.toDataURL("image/jpeg", .95); };
  // [type, width, height, the opacity of a corner, how much is see-through, the strip at the left edge is still there]
  window.look = async (url) => { const i = new Image(); i.src = url; await i.decode(); const w = i.naturalWidth, h = i.naturalHeight, c = Object.assign(document.createElement("canvas"), { width: w, height: h }), g = c.getContext("2d"); g.drawImage(i, 0, 0); const d = g.getImageData(0, 0, w, h).data; let clear = 0, half = 0; for (let p = 3; p < d.length; p += 4) { clear += d[p] === 0; half += d[p] > 0 && d[p] < 250; }
    const e = (h / 2 * w + 4 | 0) * 4; return { type: url.slice(5, 15), w, h, clear: clear * 4 / d.length, half: half * 4 / d.length, strip: d[e] > 200 && d[e + 2] < 90 }; };
};
const step = (id, fields) => ({ id, type: "lettering", x: 400, y: 0, fields: { text: "Merry Christmas", ...fields } });
const pic = { id: "pic", type: "upload", x: 0, y: 0, fields: {} }, wire = { id: "l", from: { node: "pic", port: "image" }, to: { node: "s", port: "background" } };
// What the card holds, whether a photo is connected, and what has to come out.
const CASES = [
  ["a saved card", {}, false, { type: "image/jpeg", w: 1024, h: 1024, strip: false }],
  ["a saved card with a photo", {}, true, { type: "image/jpeg", w: 1024, h: 1024, strip: false }],
  ["the shape of a photo", { shape: "background" }, true, { type: "image/jpeg", w: 1600, h: 800, strip: true }],
  ["see-through", { backing: "transparent", finish: "thread" }, false, { type: "image/png;" }],
  ["a photo wins over see-through", { backing: "transparent", shape: "background" }, true, { type: "image/jpeg", w: 1600, h: 800, strip: true }],
];
await withPage(stub, async ({ run, until, open }) => {
  const see = (where, name, want, got) => {
    for (const [k, v] of Object.entries(want)) assert.equal(got[k], v, `${where}, ${name}: ${k} of ${JSON.stringify(got)}`), n++;
    if (want.type === "image/png;") assert.ok(got.w > 500 && got.w < 1024 && got.h > 200 && got.h < got.w && got.clear > .2 && got.clear < .8 && got.half > .02, `${where}: only the words, with a soft shadow: ${JSON.stringify(got)}`), n++;
  };
  await open("/", "typeof catalogs !== 'undefined' && !!window.crypto && graph.nodes.length > 0");
  for (const [name, fields, wired, want] of CASES) {
    await run(`applyGraphData({ v: 1, nodes: ${JSON.stringify([pic, step("s", fields)])}.map((n) => n.id === "pic" ? { ...n, fields: { image: photo(1600, 800) } } : n), links: ${wired ? JSON.stringify([wire]) : "[]"} }), runGroup(["s"]).then(() => 0)`);
    see("editor", name, want, JSON.parse(await run(`look(byId("s").out.image).then(JSON.stringify)`)));
  }
  // The controls on a new card follow the wire and the choice. A see-through picture is no larger than its words, so it has no X and Y. A saved card says that it is a square.
  // The visible Font and Finish buttons keep hidden selects for the existing field bindings.
  const shown = `[...byId("s").el.querySelectorAll("[data-f], .fontpick, .finpick")].filter((x) => x.offsetParent).map((x) => x.dataset.f || x.parentElement.querySelector("select[hidden]").dataset.f).join()`;
  await run(`applyGraphData({ v: 1, nodes: [${JSON.stringify(step("s", {}))}], links: [] }), 0`);
  assert.equal(await run(shown), "text,font,finish,x,y,color,backing,backgroundColor");
  assert.equal(await run(`[...byId("s").el.querySelectorAll(".fontpick,.finpick")].map(b=>b.labels[0].textContent).join()`), "Font,Finish"); n++;
  await run(`{ const x = byId("s").el.querySelector('[data-f="backing"]'); x.value = "transparent"; x.dispatchEvent(new Event("change")); }`);
  assert.equal(await run(shown), "text,font,finish,color,backing");
  assert.equal(await run(`connect(addNode("upload", 0, 0, { image: photo(80, 40) }).id, "image", "s", "background"), ${shown} + byId("s").el.querySelector('[data-f="shape"]').value + addNode("lettering", 900, 0).fields.shape`), "text,font,finish,x,y,color,shapesquarebackground"); n += 3;

  await open("/play.html", "!!window.NoodleApp?.mount");
  for (const [name, fields, wired, want] of CASES.slice(2, 4)) {
    const graph = { v: 1, nodes: [...(wired ? [pic] : []), step("s", fields)], links: wired ? [wire] : [] };
    const got = await run(`(async () => { const g = NoodleApp.materialize(${JSON.stringify(graph)}); for (const n of g.nodes) if (n.id === "pic") n.fields.image = photo(1600, 800); await NoodleApp.runGraph(g, {}); return JSON.stringify(await look(g.byId("s").out.image)); })()`);
    see("app", name, want, JSON.parse(got));
  }
}).catch((e) => { console.error("✗ check-lettering-shapes: " + e.message); process.exit(1); });
console.log(`✓ check-lettering-shapes: ${n} checks`);

#!/usr/bin/env node
// A real brush mark, two connected replacements and the exact picture/mask pairs
// prepared for a run by both engines. All model replies come from this test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chrome, withPage } from "./lib/chrome-page.mjs";

if (!chrome) { console.log("⊘ inpaint-preview: no Chrome, skipped"); process.exit(0); }
const models = JSON.parse(readFileSync(new URL("./fixtures/image-steps.json", import.meta.url))).image;
function stub(models) {
  localStorage.setItem("noodle_hint_dismissed", "1");
  localStorage.setItem("noodle_lang", "en");
  localStorage.setItem("ngpt_key", "offline-key");
  const real = window.fetch;
  window.posts = [];
  window.fetch = async (input, init = {}) => {
    const u = new URL(input.url || input, location.href);
    if (u.origin === location.origin || /^(data|blob):/.test(u.protocol)) return real(input, init);
    if (u.hostname !== "nano-gpt.com") throw new TypeError("Offline");
    if ((init.method || "GET") === "GET") return Response.json({ data: /image-models/.test(u.pathname) ? models : [] });
    if (!u.pathname.includes("/images/")) throw new TypeError("Offline");
    posts.push(JSON.parse(init.body));
    return Response.json({ data: [{ b64_json: P.blue.split(",")[1] }], cost: 0 });
  };
}

// Work in page coordinates, also on a very wide source whose height is less
// than the minimum height of the card's empty placeholder.
function setup() {
  const picture = (left, right, w = 320, h = 180) => {
    const c = Object.assign(document.createElement("canvas"), { width: w, height: h }), ctx = c.getContext("2d");
    [left, right].forEach((color, i) => { if (color) { ctx.fillStyle = color; ctx.fillRect(i * w / 2, 0, w / 2, h); } });
    return c.toDataURL();
  };
  window.P = { red: picture("red", "red"), blue: picture("blue", "blue"), wide: picture("lime", "lime", 320, 40),
    right: picture("black", "white", 16, 8), cutout: picture("#36c", null), grey: picture("#808080", "black"),
    black: picture("black", "black") };
  const node = (id, type, fields, x) => ({ id, type, fields, x, y: 0 });
  applyGraphData({ v: 1, nodes: [
    node("p", "inpaint", { model: "pruna-ai/p-image/edit", image: P.red, prompt: "a small yellow star" }, 0),
    node("s", "upload", { image: P.blue }, 500), node("m", "upload", { image: P.right }, 1000),
    node("empty", "upload", { optional: true }, 1500), node("resize", "resize", { mode: "exact", width: 160, height: 90 }, 2000)
  ], links: [] });
  scale = 1; panX = 120; panY = 100; applyWorld(); redraw();
  window.find = (css) => byId("p").el.querySelector(css);
  window.detach = (port) => removeLink(graph.links.find(l => l.to.node === "p" && l.to.port === port).id);
  window.sample = (media, channel) => {
    const width = media.naturalWidth || media.width, height = media.naturalHeight || media.height;
    const ctx = Object.assign(document.createElement("canvas"), { width, height }).getContext("2d");
    ctx.drawImage(media, 0, 0);
    return [0.2, 0.8].map(x => ctx.getImageData(width * x, height * 0.5, 1, 1).data[channel]);
  };
  window.sent = async () => {
    const body = posts.shift(), read = async (src, channel) => {
      const img = new Image(); img.src = src; await img.decode();
      return [img.naturalWidth, img.naturalHeight, ...sample(img, channel)];
    };
    return [await read(body.imageDataUrl, 2), await read(body.maskDataUrl, 0)];
  };
}

await withPage(`(${stub})(${JSON.stringify(models)})`, async ({ open, run, until, send }) => {
  await open("/", "typeof catalogs !== 'undefined' && catalogs.image?.length && !!loadNjsEngine()");
  await run(`(${setup})()`);
  const img = 'find("[data-maskwrap] img")', cv = 'find("[data-mcanvas]")', note = 'find("[data-masknote]").innerText';
  const waitFor = expr => until(expr, 30000);
  const pair = async (name, pic, left, right) => {
    await waitFor(`${img}?.src===P.${pic} && !!${cv}`);
    assert.deepEqual(await run(`sample(${cv}, 3)`), [left, right], name);
    assert.ok(await run(`Math.abs(${img}.getBoundingClientRect().height - ${cv}.getBoundingClientRect().height)<1`), name + " aligned");
  };
  await pair("initial source", "red", 0, 0);
  const point = await run(`(()=>{const r=${cv}.getBoundingClientRect();return {x:r.x+r.width*.2,y:r.y+r.height*.5}})()`);
  for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { ...point, type, button: "left", clickCount: 1 });
  await waitFor('!!byId("p").fields.mask');
  await pair("inline stroke", "red", 140, 0);
  await run('window.brush = byId("p").fields.mask; connect("s","image","p","image")');
  await pair("connected picture with saved brush", "blue", 140, 0);
  await run('connect("m","image","p","mask")');
  await pair("white right half of a smaller opaque mask", "blue", 0, 140);
  assert.equal(await run('!!find("[data-maskctrls]").hidden && !!find("[data-upfile]").disabled'), true);
  assert.equal(await run("posts.length"), 0, "previewing is local");
  await run('find("[data-maskonly]").click()');
  assert.deepEqual(await run(`sample(${cv},0)`), [0, 255], "mask-only view");
  await run('find("[data-maskonly]").click()');
  await run('applyGraphData(serializeGraph())');
  await pair("reloaded wires and hidden local media", "blue", 0, 140);

  await waitFor("!!window.NanoodleEngine");
  await run('window.libraryCalls=0; {const E=NanoodleEngine.RUNNERS, f=E.inpaint; E.inpaint = (...a)=>{libraryCalls++;return f(...a)}}');
  for (const mode of ["1", "0"]) {
    await run(`localStorage.setItem("njs_engine", "${mode}"); runGroup(["p"], undefined, true).then(()=>0)`);
    assert.equal(await run("posts.length"), 1);
    assert.deepEqual(await run("sent()"), [[320, 180, 255, 255], [320, 180, 0, 255]], "blue source and right-hand edit sent");
  }
  assert.equal(await run("libraryCalls"), 1, "one library run and one built-in run");
  // Hold a decode open, replace both files, then finish decoding the old mask.
  await run(`window.decodeOriginal = Image.prototype.decode;
    Image.prototype.decode = function() {
      if (this.src !== P.grey) return decodeOriginal.call(this);
      return decodeOriginal.call(this).then(() => new Promise(resolve => { window.releaseOld = resolve; }));
    };
    byId("m")._setSamplePhoto(P.grey)`);
  await waitFor("!!window.releaseOld");
  await run('Image.prototype.decode=decodeOriginal; byId("s")._setSamplePhoto(P.wide); byId("m")._setSamplePhoto(P.cutout)');
  await pair("changed uploads and cutout alpha", "wide", 140, 0);
  await run("releaseOld(); new Promise(resolve=>requestAnimationFrame(()=>resolve(0)))");
  await pair("late mask decode discarded", "wide", 140, 0);
  await run('byId("m")._setSamplePhoto(P.black)');
  await pair("an opaque black mask selects nothing", "wide", 0, 0);
  assert.match(await run(note), /selects no area/);
  await run('byId("m")._setSamplePhoto(P.grey)');
  await pair("soft opaque mask", "wide", 70, 0);
  await run('connect("empty","image","p","mask")');
  await waitFor(`!!${img} && !${cv} && /Add a mask/.test(${note})`);
  for (const mode of ["1", "0"]) {
    await run(`localStorage.setItem("njs_engine", "${mode}"); runGroup(["p"], undefined, true).then(()=>0)`);
    assert.equal(await run("posts.length"), 0, "a blank wired mask cannot send old brushwork");
  }
  await run('connect("m","image","resize","image"); connect("resize","image","p","mask")');
  await waitFor(`!${cv} && /update the mask/.test(${note})`);
  await run('runGroup(["resize"]).then(()=>0)');
  await pair("mask arrives from a run", "wide", 70, 0);
  await run('byId("resize").fields.width=120; save()');
  await waitFor(`!${cv} && /update the mask/.test(${note})`);
  await run('detach("mask"); connect("resize","image","p","image")');
  await waitFor(`!${img} && !${cv} && /source image/.test(find("[data-maskwrap]").innerText)`);
  await run('runGroup(["resize"]).then(()=>0)');
  await waitFor(`${cv}?.width === 120`);
  assert.deepEqual(await run(`sample(${cv}, 3)`), [140, 0], "brush restored on a generated source");
  await run('removeNode("resize")');
  await pair("source removed", "red", 140, 0);
  assert.equal(await run('byId("p").fields.mask===brush && !find("[data-maskctrls]").hidden && !find("[data-upfile]").disabled'), true);
  await run('find("[data-clearmask]").click()');
  await pair("clear", "red", 0, 0);
  assert.match(await run(note), /Brush the area/);

  // The same runtime drives the live and exported form. Compare both connected
  // inputs, each connected separately, and an opaque inline mask on the brush.
  const pics = await run("P"), sample = await run("sample.toString()");
  const nodes = ["s","m","both","picture","mask","inline"].map((id,i)=>({ id, x: i*400, y: 0,
    type: i<2 ? "upload" : "inpaint", fields: i<2 ? { image:i ? pics.right : pics.blue }
      : { model:"pruna-ai/p-image/edit", image:pics.red, mask:id==="inline" ? pics.right : pics.cutout } }));
  const links = [["s","both","image"],["m","both","mask"],["s","picture","image"],["m","mask","mask"]]
    .map(([node,to,port])=>({ id:node+to, from:{node,port:"image"}, to:{node:to,port} }));
  await open("/play.html", "!!window.NoodleApp?.mount");
  await run(`document.body.innerHTML='<div id="app-inputs"></div><button id="app-run">Run</button><div id="app-status"></div><div id="app-output"></div>';
    window.NOODLE_GRAPH=${JSON.stringify({v:1,nodes,links})}; NoodleApp.mount(); document.querySelector("details.opt").open=true;
    window.readPair=${sample}; window.formPairs=()=>[...document.querySelectorAll(".ip-picture, .maskwrap2")].map(box=>
      [readPair(box.querySelector("img"),2)[0],...readPair(box.querySelector("canvas"),3)]); 0`);
  await waitFor('document.querySelectorAll(".ip-picture canvas, .maskwrap2 canvas").length===4');
  assert.deepEqual(await run("formPairs()"), [[0,0,140],[255,0,140],[255,140,0],[0,0,140]]);
  await run(`(async ()=>{
    document.querySelector("details.opt").open = false;
    const files = new DataTransfer(), input = document.querySelectorAll("input[type=file]")[1];
    files.items.add(new File([await (await fetch("${pics.cutout}")).blob()], "cutout.png", {type:"image/png"}));
    input.files=files.files; input.dispatchEvent(new Event("change"));
  })()`);
  await waitFor('document.querySelectorAll(".ip-picture canvas").length===1');
  await run('document.querySelector("details.opt").open = true');
  await waitFor('document.querySelectorAll(".ip-picture canvas").length===3');
  assert.deepEqual(await run("formPairs()"), [[0,0,140],[255,140,0],[255,140,0],[0,140,0]], "new mask follows its wires only");
});
console.log("✓ Inpaint previews, brush recovery and both offline requests agree");

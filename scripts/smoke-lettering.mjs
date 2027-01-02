// The Lettering card: typed words are sewn from two cloths, signed out, in the editor, an app and a download.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { ENDPOINTS } from "./check-example-models.mjs";
import { letteringPorts } from "./lib/lettering-ports.mjs";

const WORD = "Maya", FELT = [[239, 230, 210], [39, 69, 107]], CLOTHS = [[152, 52, 56], [210, 193, 153]]; // the letters' tone, the ground's tone
// A picture's pixels, read in the page it is in.
const pixels = (img) => img.evaluate(async (el) => {
  await el.decode();
  const c = Object.assign(document.createElement("canvas"), { width:el.naturalWidth, height:el.naturalHeight }), g = c.getContext("2d");
  g.drawImage(el, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let s = ""; for(let i=0; i<d.length; i+=32768) s += String.fromCharCode(...d.subarray(i, i+32768));
  return { width:c.width, height:c.height, data:btoa(s) };
});
async function sewn(img, [letters, ground]){ // letters of one cloth in the middle, the other cloth all round
  const p = await pixels(img), d = Buffer.from(p.data, "base64"), far = (q, c)=> Math.hypot(d[q] - c[0], d[q+1] - c[1], d[q+2] - c[2]);
  assert.deepEqual([p.width, p.height], [1024, 1024]);
  let inside = 0, edge = 0;
  for(let y=0; y<1024; y+=4) for(let x=0; x<1024; x+=4) if(far((y*1024 + x)*4, letters) < far((y*1024 + x)*4, ground)) Math.min(x, y, 1023-x, 1023-y) < 60 ? edge++ : inside++;
  assert.ok(inside > 1500 && inside < 40000 && edge < 150, "the word is sewn on the ground: " + JSON.stringify({ inside, edge }));
}


// Exercise the picker before any lettering has run. Previewing a font must not start a render or fetch a film.
async function verifyLetterPicker(context, origin, shot) {
  const page = await context.newPage(), fetched = [];
  page.on("request", r => { const path = new URL(r.url()).pathname; if (/^\/vendor\/(lettering|righteous)\//.test(path)) fetched.push(path); });
  const nodes = [
    ["sign", "lettering", { text:"Maple" }], ["title", "vlettering", { text:"Hidden" }],
    ["choice", "choice", { options:"Pine\nOcean", selected:"missing" }], ["word", "text", { text:"Łódź 日" }],
    ["join", "join", { sep:" & " }],
  ].map(([id,type,fields],i)=>({id,type,fields,x:i*360,y:0}));
  const links = [["choice","title","text"],["word","join","a"],["choice","join","b"]].map(([from,to,port],i)=>({ id:"p"+i, from:{node:from,port:"text"}, to:{node:to,port} }));
  await page.goto(origin + "/?product=off&na=0#g=" + gzipSync(JSON.stringify({v:1,nodes,links})).toString("base64url"), {waitUntil:"domcontentloaded"});
  await page.waitForFunction(()=>typeof byId==="function" && byId("sign")?.el && appWorkspaceReady);
  const hold = id=>page.evaluate(id=>{ const n=byId(id); scale=1; panX=(innerWidth-n.el.clientWidth)/2-n.x; panY=135-n.y; applyWorld(); redraw(); }, id);
  const font = id=>page.locator('.node[data-id="'+id+'"] .fontpick'), dialog = page.getByRole("dialog",{name:"Font",exact:true});
  const open = async id=>{ await font(id).click(); await dialog.locator(".lf-grid:not([aria-busy])").waitFor(); };
  const words = ()=>dialog.locator(".lf-word").allTextContents();
  const close = async ()=>{ await page.keyboard.press("Escape"); await dialog.waitFor({state:"detached"}); };
  await hold("sign");
  assert.ok(fetched.every(p=>p.endsWith("shelf.webp")), "no bundled font or drawing files until opened");
  await open("sign");
  assert.deepEqual(await words(), Array(8).fill("Maple"));
  assert.equal(fetched.filter(p=>p.endsWith(".woff2")).length, 8, "only the western Latin files for Maple");
  assert.equal(await dialog.locator(".lf-other").count(), 0);
  const faces = await dialog.locator("[role=option]").evaluateAll(options=>options.map(b=>{
    const name="Lettering "+b.dataset.key;
    return getComputedStyle(b.querySelector(".lf-word")).fontFamily.includes(name) && [...document.fonts].some(f=>f.family.includes(name)&&f.status==="loaded");
  }));
  assert.deepEqual(faces, Array(8).fill(true), "each option draws with its own loaded face");
  await shot(dialog,"font-picker");
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(()=>byId("sign").fields.font), "script");
  assert.ok(await font("sign").evaluate(b=>b===document.activeElement));
  await page.evaluate(()=>undo());
  assert.equal(await font("sign").locator(".fontname").innerText(), "Rounded");
  await hold("sign");
  await page.locator('[data-id="sign"] .finpick').click();
  assert.equal(await page.locator("#finpop .finpic").count(),3);
  assert.equal(await page.locator("#finpop input, #finpop img").count(),0,"an image has no motion previews");
  await page.keyboard.press("End"); await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(()=>byId("sign").fields.finish), "inlay");
  await page.locator('[data-id="sign"] textarea[data-f="text"]').fill("A <b> café");
  await open("sign");
  assert.deepEqual(await words(),Array(8).fill("A <b> café"));
  assert.equal(await dialog.locator(".lf-word b").count(),0);
  await close();
  await page.setViewportSize({width:360,height:680}); await hold("title"); await open("title");
  assert.equal(await dialog.locator(".lf-auto[aria-selected=true]").count(),1);
  assert.deepEqual(await words(),["Pine","PINE",...Array(6).fill("Pine")], "a stale Choice selection uses the first real option");
  assert.ok(await dialog.evaluate(d=>d.scrollWidth===d.clientWidth && d.getBoundingClientRect().right<=innerWidth));
  await dialog.locator('[data-key="retro"]').click();
  assert.equal(await page.evaluate(()=>byId("title").fields.font),"retro");
  await page.locator('[data-id="title"] .finpick').click();
  for (const key of ["ArrowRight","ArrowRight","ArrowRight","Enter"]) await page.keyboard.press(key);
  assert.equal(await page.evaluate(()=>byId("title").fields.finish),"neon");
  await open("title"); await dialog.getByText("Uses the finish’s font").waitFor();
  await page.keyboard.press("Home"); await page.keyboard.press("Enter");
  assert.equal(await page.evaluate(()=>byId("title").fields.font),"");
  assert.ok(!fetched.some(p=>p.endsWith("/film.mjs") || p.endsWith(".json")));
  await hold("sign"); await page.evaluate(()=>connect("word","text","sign","text"));
  const missingFile = "**/fonts/rye-latin-ext.woff2";
  await page.route(missingFile, route=>route.abort());
  await open("sign");
  assert.equal(await dialog.locator('[data-key="western"] .lf-word').innerText(),"Preview unavailable");
  assert.equal(await dialog.locator('[data-key="serif"] .lf-word').innerText(),"Łódź 日");
  await close(); await page.unroute(missingFile);
  await open("sign");
  assert.deepEqual(await words(),Array(8).fill("Łódź 日"));
  assert.match(await dialog.locator('[data-key="varsity"] .lf-other').innerText(),/Ł.*ź.*日/);
  assert.equal(await dialog.locator('[data-key="serif"] .lf-other').innerText(),"From another font · 日");
  await close();
  await page.evaluate(()=>{ removeLink(graph.links.find(l=>l.to.node==="sign").id); connect("join","text","sign","text"); });
  await open("sign"); await dialog.getByText("Sample until the connected words are ready").waitFor(); await close();
  await page.evaluate(()=>runGroup(["join"])); await open("sign");
  assert.equal((await words())[0],"Łódź 日 & Pine");
  await close();
  await page.evaluate(()=>{ byId("word").fields.text = "New"; });
  await open("sign");
  await dialog.getByText("Sample until the connected words are ready").waitFor();
  assert.ok(await page.evaluate(()=>!byId("sign").out?.image && !byId("title").out?.video));
  await page.close();
}

export async function verifyLettering(browser, { origin }){
  const context = await browser.newContext({ locale:"en-US", viewport:{ width:1280, height:900 } });
  const offline = await browser.newContext({ locale:"en-US", offline:true });
  const dir = await mkdtemp(join(tmpdir(), "nanoodle-lettering-")), shots = process.env.NANOODLE_SMOKE_ARTIFACTS && resolve(process.env.NANOODLE_SMOKE_ARTIFACTS, "lettering");
  const errors = [];
  if(shots) await mkdir(shots, { recursive:true });
  const shot = (what, name)=> shots ? what.screenshot({ path:join(shots, name + ".png") }) : null;
  try {
    for(const ctx of [context, offline]){
      await ctx.addInitScript(()=>{ delete Navigator.prototype.serviceWorker; });
      ctx.on("page", page=>page.on("pageerror", err=>errors.push(err.message)));
    }
    await context.route("**/*", route=>{
      const req = route.request();
      if(req.method()!=="GET") errors.push(req.method() + " " + req.url());
      return new URL(req.url()).origin===origin && req.method()==="GET" ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    page.on("console", m=>{ if(/Content Security Policy/.test(m.text())) errors.push(m.text()); });
    await page.goto(origin + "/?product=off&na=0#g=" + gzipSync(JSON.stringify({ v:1, nodes:[{ id:"note", type:"comment", x:40, y:900, fields:{ text:"" } }], links:[] })).toString("base64url"), { waitUntil:"domcontentloaded" });
    await page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
    // The add menu finds it by what it does.
    await page.locator("#addbtn").click();
    await page.locator("#addsearch").fill("embroider");
    await page.locator('#addlist button[data-type="lettering"]').click();
    const id = await page.evaluate(()=> graph.nodes.find(n=>n.type==="lettering").id), card = page.locator(`.node[data-id="${id}"]`);
    // Hold the card still in the upper middle, whatever the canvas did to show it.
    await page.evaluate((id)=>{ const n = byId(id); scale = 1; panX = 500 - n.x; panY = 40 - n.y; applyWorld(); redraw(); }, id);
    const run = ()=> card.locator('header [data-act="run"]').click(), result = card.locator(".result img").first(), done = ()=> page.waitForFunction(id=> !["running","idle"].includes(byId(id).el.dataset.status), id);
    // Nothing to sew yet
    await run(); await done();
    await card.getByText("Type some words first.").waitFor();
    await card.getByLabel("Words", { exact:true }).fill(WORD);
    await run(); await result.waitFor(); await done();
    await sewn(result, FELT);
    await shot(card, "editor-felt");
    // Two cloths, wired in. Their color controls go away.
    const cloths = await page.evaluate((id)=>{
      const cloth = (a, b)=>{ const c = Object.assign(document.createElement("canvas"), { width:256, height:256 }), g = c.getContext("2d"); for(let y=0; y<256; y+=4) for(let x=0; x<256; x+=4){ g.fillStyle = (x/4 + y/4) % 2 ? a : b; g.fillRect(x, y, 4, 4); } return c.toDataURL(); };
      for(const [port, y, a, b] of [["material", 60, "#a33a3a", "#8c2f35"], ["background", 420, "#d9c9a3", "#cbb98f"]]) connect(addNode("upload", -380, y, { image:cloth(a, b) }).id, "image", id, port);
      return ["material", "background"].map(port=> byId(graph.links.find(l=>l.to.port===port).from.node).fields.image);
    }, id);
    assert.equal(await card.getByLabel("Letter color").isVisible(), false);
    assert.equal(await card.getByLabel("Background color").isVisible(), false);
    const plain = await result.getAttribute("src");
    await run(); await page.waitForFunction(([id, was])=> byId(id).out?.image && byId(id).out.image!==was && byId(id).el.dataset.status==="done", [id, plain]);
    await sewn(result, CLOTHS);
    await shot(card, "editor-cloths");
    // Every font draws the same word its own way, from its own file. Accents, an emoji and other scripts leave a mark too.
    const FONTS = ["rounded", "varsity", "slab", "serif", "script", "western", "blackletter", "retro"];
    const pictures = await page.evaluate(async ([id, fonts])=>{
      const n = byId(id), out = [], all = [...fonts.map(font=> ["Zoë & Łukasz", "patch", font]), ["Maya ❤️", "thread", "script"], ["مرحبا", "inlay", "rounded"], ["ありがとう", "patch", "slab"], ["Grandma\nPeggy", "thread", "blackletter"]];
      for(const [text, finish, font] of all){ Object.assign(n.fields, { text, finish, font }); await runGroup([id]); out.push(n.out?.image || n.el.querySelector(".err, .result")?.innerText || "nothing"); }
      return out;
    }, [id, FONTS]);
    assert.equal(new Set(pictures).size, pictures.length); assert.ok(pictures.every(p=>/^data:image\/jpeg/.test(p)), pictures.map(p=>String(p).slice(0, 80)).join("\n"));
    const loaded = await page.evaluate(()=> [...document.fonts].filter(f=>/Lettering/.test(f.family)).map(f=>f.status));
    assert.ok(loaded.length===15 && loaded.every(s=>s==="loaded"), "each font came from its own files: " + loaded);
    for(const [i, src] of pictures.entries()) if(shots){ const view = await context.newPage(); await view.setViewportSize({ width:1024, height:1024 }); await view.setContent(`<style>body{margin:0}</style><img src="${src}">`); await shot(view, "letters-" + (i+1)); await view.close(); }
    // The announcement's own steps: open its workflow, type a name over the sample, press Run.
    const news = JSON.parse(await readFile(new URL("../updates.json", import.meta.url), "utf8")).find(e=>e.media?.src==="updates-media/lettering-name.mp4");
    if(news){
      const first = await context.newPage();
      await first.goto(origin + "/?na=0" + new URL(news.workflow).hash, { waitUntil:"domcontentloaded" });
      const name = first.locator('.node[data-id="name"] textarea'), sewn = first.locator('.node[data-id="sewn"]');
      await first.waitForFunction(()=> ["cloth", "back"].every(id=> byId(id)?.fields.image));
      await name.fill("Rosie");
      await first.locator("#run").click();
      await sewn.locator(".result img").first().waitFor();
      assert.match(await sewn.locator(".wire-chip").first().innerText(), /"Rosie"/, "the Lettering card quotes the name just typed");
      await shot(first, "announcement");
      await first.close();
    }
    // The app: the box is an input, the finish a setting, and each cloth is asked for by its part. The preview and a downloaded copy sew the same word.
    const graph = await page.evaluate((id)=>{ byId(id).fields.text = ""; Object.assign(byId(id).fields, { finish:"patch", font:"varsity" }); return serializeGraph(); }, id);
    await page.goto(origin + "/play#g=" + gzipSync(JSON.stringify(graph)).toString("base64url"), { waitUntil:"domcontentloaded" });
    const app = page.frameLocator("#appframe");
    await app.locator("#app-run").waitFor();
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export").click()]);
    const file = join(dir, "lettering.html"); await download.saveAs(file);
    const copy = await offline.newPage(); await copy.setViewportSize({ width:390, height:844 }); await copy.goto(pathToFileURL(file).href);
    for(const [name, view] of [["app", app], ["download", copy]]){
      await view.getByLabel("Words", { exact:true }).fill(WORD);
      for(const [i, part] of ["Material", "Background"].entries())
        await view.getByLabel(part, { exact:true }).setInputFiles({ name:part + ".png", mimeType:"image/png", buffer:Buffer.from(cloths[i].split(",")[1], "base64") });
      await view.locator(".file-prev img").nth(1).waitFor();
      await view.locator("#app-run").click();
      const picture = view.locator(`.card.nd-latest[data-node="${id}"] img`).first();
      await picture.waitFor().catch(async ()=>{ throw new Error(name + " drew nothing: " + await view.locator("body").innerText()); });
      await sewn(picture, CLOTHS);
      assert.deepEqual(await picture.evaluate(()=> [...document.fonts].filter(f=>f.family.includes("Lettering varsity")).map(f=>f.status)), ["loaded"], name + " carries the font");
      await shot(name==="app" ? page : copy, name);
      await view.locator("details.opt > summary").click();
      await view.locator(".fontpick").click();
      const picker = view.locator(".lf-grid:not([aria-busy])");
      await picker.waitFor();
      assert.deepEqual(await picker.locator(".lf-word").allTextContents(), Array(8).fill(WORD), name + " previews the typed words in every font");
      await picker.locator('[data-key="slab"]').click();
      assert.equal(await view.locator(".fontpick .fontname").innerText(), "Slab");
      assert.equal(await view.locator(".cloth-pic").count(), 3);
      assert.equal(await view.locator(".cloth-pic img").count(), 0, "still Lettering stays still");
      await view.locator(".cloth-choice").nth(1).click();
      assert.deepEqual(await view.locator(".setgroup select").evaluateAll(list=>list.slice(0,2).map(el=>el.value)), ["slab","thread"], name + " uses the same controls as a run");
    }
    await verifyLetterPicker(context, origin, shot);
    assert.deepEqual(errors, []);
    console.log("✓ Lettering: a word sewn signed out in the editor, the app and a download, in eight fonts");
  } catch(error) {
    if(shots) for(const [i, p] of context.pages().entries()) await p.screenshot({ path:join(shots, `failed-${i}.png`) }).catch(()=>{});
    throw error;
  } finally {
    await Promise.all([context.close(), offline.close()]);
    await rm(dir, { recursive:true, force:true });
  }
}

// What Case and Program need beside the picture: the smallest circuit, one light on a module.
const BOARD = JSON.stringify({ format:"nanoodle-circuit/1", code:"export default () => <board />", status:"done", board:{ width:30, height:30 },
  parts:[{ ref:"U1", what:"Seeed XIAO RP2040" }, { ref:"D1", what:"LED" }], nets:[{ name:"GLOW", pins:["U1.D0", "D1.anode"] }, { name:"GND", pins:["U1.GND", "D1.cathode"] }] });

// The picture goes on to every card that takes one. Each card runs for real, up to the request it would send, which stops here.
export async function verifyLetteringWires(browser, { origin }){
  const context = await browser.newContext({ locale:"en-US", viewport:{ width:1280, height:900 } }), errors = [], sent = [];
  // Shot Edit needs a clip with the same aspect as the square Lettering picture.
  const clip = "https://nanoodle.com/examples/gallery/orbit-the-character/orbit.mp4", time = 1.25, edits = [];
  const catalogs = JSON.parse(await readFile(new URL("./fixtures/example-catalogs.json", import.meta.url), "utf8")), kinds = new Map(Object.entries(ENDPOINTS).map(([kind, path])=> [path.split("?")[0], kind]));
  const headers = { "access-control-allow-origin":"*", "access-control-allow-headers":"*" };
  try {
    await context.addInitScript(()=>{ delete Navigator.prototype.serviceWorker; if(self.origin!=="null") localStorage.setItem("ngpt_key", "test-only"); }); // a sandboxed preview has no storage
    context.on("page", page=> page.on("pageerror", err=> errors.push(err.message)));
    await context.route("**/*", route=>{
      const req = route.request(), url = new URL(req.url());
      if(url.origin===origin && req.method()==="GET") return route.continue();
      if(req.url()===clip && req.method()==="GET") return route.fulfill({ path:fileURLToPath(new URL(".." + url.pathname, import.meta.url)), headers, contentType:"video/mp4" });
      if(req.method()==="OPTIONS") return route.fulfill({ status:204, headers });
      if(req.method()==="POST" && url.pathname==="/api/generate-video") edits.push(req.postDataJSON());
      if(req.method()==="POST"){ sent.push((req.postDataBuffer() || Buffer.alloc(0)).toString("latin1")); return route.fulfill({ status:400, headers, json:{ error:{ message:"Stopped by the test" } } }); }
      return kinds.has(url.pathname) ? route.fulfill({ headers, json:{ data:catalogs[kinds.get(url.pathname)] } }) : route.abort();
    });
    const page = await context.newPage();
    const start = { v:1, nodes:[{ id:"word", type:"lettering", x:40, y:40, fields:{ text:WORD, font:"slab", finish:"inlay" } }], links:[] };
    await page.goto(origin + "/?product=off&na=0#g=" + gzipSync(JSON.stringify(start)).toString("base64url"), { waitUntil:"domcontentloaded" });
    await page.waitForFunction(()=> typeof appWorkspaceReady!=="undefined" && appWorkspaceReady && !wsRestorePending && byId("word")?.el);
    assert.ok(await page.evaluate(async ()=> !!(await loadNjsEngine())?.RUNNERS?.vedit), "the editor loaded the video-edit runner");
    const picture = await page.evaluate(async ()=>{ await Promise.all(Object.keys(catalogs).map(kind=> loadCatalog(kind))); await runGroup(["word"]); return byId("word").out?.image; });
    assert.match(picture, /^data:image\/jpeg;base64,/);
    const bytes = picture.split(",")[1];
    for(const { type, port, fields, also = {}, pixels:reads, free } of letteringPorts){
      sent.length = edits.length = 0;
      const frame = type==="vedit" && port==="keyframe";
      const to = await page.evaluate(async ({ type, port, fields, also, clip, model, board })=>{
        const c = Object.assign(document.createElement("canvas"), { width:64, height:64 }), g = c.getContext("2d");
        g.fillRect(0, 0, 64, 64); g.fillStyle = "#fff"; g.fillRect(16, 16, 32, 32);
        const media = { image:["upload", { image:c.toDataURL() }], audio:["aupload", { audio:"data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=" }], video:["vupload", { video:clip }], model:["mupload", { model }], text:["text", { text:board }] };
        const n = addNode(type, 500, 40, fields), extra = [];
        // The other wires first: image 2 shows once image 1 is taken.
        for(const [p, kind] of Object.entries(also)){ const m = addNode(media[kind][0], 40, 500, media[kind][1]); extra.push(m.id); connect(m.id, kind, n.id, p); }
        const offered = !!n.el.querySelector(`.port[data-dir="in"][data-port="${port}"]`), joined = connect("word", "image", n.id, port);
        await runGroup([n.id]);
        const out = { offered, joined, status:n.el.dataset.status, made:n.out?.image || n.out?.video || "", says:n.el.innerText.slice(0, 600) };
        for(const id of [n.id, ...extra]) removeNode(id);
        return out;
      }, { type, port, fields:frame ? { ...fields, keyframeTime:time } : fields, also, clip, board:BOARD,
        model:also.mesh && "data:model/gltf-binary;base64," + await readFile(new URL("../examples/gallery/build-a-3d-game/knight.glb", import.meta.url), "base64") });
      const what = type + "." + port + ": " + to.says;
      assert.ok(to.offered && to.joined, "the port takes the wire. " + what);
      if(free) assert.ok(to.status==="done" && /^(data:image\/|blob:)/.test(to.made) && !sent.length, "it makes a new picture or film on the device. " + what);
      else if(reads) assert.ok(sent.some(body=> /data:image\/\w+;base64,[\w+/]{6000}/.test(body.replaceAll("\\/", "/"))), "it sends the picture, resized. " + what);
      else assert.ok(sent.some(body=> body.replaceAll("\\/", "/").includes(bytes)), "it sends the picture as drawn. " + what);
      if(type==="animated"){
        assert.equal(sent.length, 1, what);
        assert.equal((sent[0].match(/"type"\s*:\s*"image_url"/g) || []).length, 2, "the model at rest and the reference. " + what);
        assert.ok(!sent[0].includes("data:model"), "the mesh stays local");
      }
      if(frame){
        const [body] = edits;
        assert.ok(edits.length===1 && body.model===fields.model && body.videoUrl===clip, "one edit with the chosen clip. " + what);
        assert.ok(body.keyframes?.length===1 && body.keyframes[0].time===time && body.keyframes[0].image_url===picture, "one unaltered keyframe at the chosen time. " + what);
      }
    }
    assert.deepEqual(errors, []);
    console.log(`✓ Lettering: its picture reaches ${letteringPorts.length} ports in the editor`);
  } finally { await context.close(); }
}

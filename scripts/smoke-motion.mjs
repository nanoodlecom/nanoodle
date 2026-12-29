#!/usr/bin/env node
// Real editor, sandboxed app and downloaded HTML. Every HTTP request is
// answered here from disk or a scripted NanoGPT response, even for the file.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { imagePicker, videoPicker } from "./lib/transition-smoke.mjs";

const root = resolve(import.meta.dirname, "..");
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const origin = "https://nanoodle.invalid", model = "google/gemini-4-helium";
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".css":"text/css", ".svg":"image/svg+xml", ".webp":"image/webp", ".png":"image/png", ".woff2":"font/woff2" };
const rules = (await readFile(join(root, "_headers"), "utf8")).split("\n");
const policy = path => rules.slice(rules.indexOf(path) + 1).find(line => line.includes("Content-Security-Policy:")).split("Policy: ")[1];
const reply = ["```diff", "--- a/motion.json", "+++ b/motion.json", "@@ -2,1 +2,1 @@",
  '-  "path": "drift",', '+  "path": "orbit",', "@@ -10 +10 @@", '-  "effect": "none",', '+  "effect": "fireflies",', "```"].join("\n");

const film = { id:"film", type:"animate2d", x:480, y:40, fields:{ duration:"2", aspect:"16:9" } };
const jelly = { v:1, nodes:[film], links:[] };
const backdrop = JSON.parse(await readFile(join(root,"examples/motion/particle-backdrop.noodle-graph.json"),"utf8"));
backdrop.nodes.find(n=>n.id==="film").fields.duration = "2";
const into = (node, port, input) => ({ id:input, from:{ node, port }, to:{ node:"film", port:input } });
const layout = JSON.stringify({ cell:[48,48], clips:{ idle:{ row:0, frames:2, seconds:1 }, blink:{ row:1, frames:2, seconds:1 } } });
const invalid = [[{ plan:"{" }, /motion plan needs valid JSON/i], [{ rows:"{" }, /sprite layout needs valid JSON/i],
  [{ badEffect:true }, /choose fireflies/i],
  [{ wrongWire:true }, /connect a text output/i], [{ joined:true }, /Motion director takes text/i]];
function directed({ plan, rows = layout, wrongWire, joined, badEffect } = {}) {
  const nodes = [
    { id:"director", type:"motiondirector", x:20, y:20, fields:{ model, prompt:"Use an orbit through fireflies", plan } },
    { id:"sprite", type:"upload", x:20, y:440, fields:{} },
    { id:"rows", type:"text", x:20, y:850, fields:{ text:rows } },
    { ...film, fields:{ ...film.fields, clip:"blink" } },
  ];
  const links = [into("director","text","plan"), into("sprite","image","image"), into("rows","text","layout")];
  const prompt = { node:"director", port:"prompt" };
  if (badEffect) {
    nodes.push({id:"bad",type:"text",x:450,y:1000,fields:{text:"unknown scene"}});
    links.push(into("bad","text","effect"));
  }
  if (wrongWire) links.push({id:"wrong",from:{node:"sprite",port:"image"},to:prompt});
  if (joined) {
    // A malformed import can pass an image through an ordinary text output.
    nodes.push({id:"prefix",type:"text",x:0,y:1250,fields:{text:"Move"}}, {id:"join",type:"join",x:430,y:1250,fields:{sep:""}});
    links.push({id:"a",from:{node:"prefix",port:"text"},to:{node:"join",port:"a"}},
      {id:"b",from:{node:"sprite",port:"image"},to:{node:"join",port:"b"}},
      {id:"joined",from:{node:"join",port:"text"},to:prompt});
  }
  return { v:1, nodes, links };
}

// Run the top-level classic bundle directly. The app UI supplies its own renderers
// and Patchling loader, which can mask an unresolved import in the SDK.
async function checkEmbeddedEngine(page) {
  const result = await page.evaluate(async ({ director, reply }) => {
    if (location.pathname === "/") await loadNjsEngine();
    const { Workflow, RUNNERS } = window.NanoodleEngine;
    const qr = { id:"qr", type:"qr", fields:{ text:"motion", look:"plain" } };
    const run = await Workflow.fromJSON({ nodes:[qr], links:[] }).run();
    const image = new Image();
    image.src = run.nodes.qr.out.image;
    await image.decode();
    let calls = 0;
    const out = await RUNNERS.motiondirector(director, {}, { chat:async () => { calls++; return reply; } });
    const { path, effect } = JSON.parse(out.text);
    return { square:image.naturalWidth > 0 && image.naturalWidth === image.naturalHeight, calls, path, effect };
  }, { director:directed().nodes.find(n => n.type === "motiondirector"), reply });
  assert.deepEqual(result, { square:true, calls:1, path:"orbit", effect:"fireflies" }, page.url().split("#")[0]);
}

// The chosen clip alternates red and blue. The other row must never appear.
async function sheet(page) {
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = c.height = 96;
    for (const [i, color] of ["lime", "lime", "red", "blue"].entries()) {
      g.fillStyle = color;
      g.beginPath(); g.arc(24 + 48 * (i % 2), i < 2 ? 24 : 72, 16, 0, Math.PI * 2); g.fill();
    }
    return c.toDataURL().split(",")[1];
  });
  return { name:"sprite.png", mimeType:"image/png", buffer:Buffer.from(png, "base64") };
}

// Use the same MP4 sample tables as Video → frames. Decode every picture
// in presentation order, without seeking a player or relying on wall time.
async function inspect(video, sprite, particles, transition) {
  const result = await video.evaluate(async el => {
    const bytes = new Uint8Array(await (await fetch(el.src)).arrayBuffer());
    const tracks = window.NanoodleEngine.MP4CAT.parseMp4(bytes, true).tracks;
    const [track] = tracks;
    const { width, height, samples, timescale } = track, description = track.codecCfg.subarray(8);
    const codec = "avc1." + [...description.slice(1, 4)].map(n => n.toString(16).padStart(2, "0")).join("");
    const ctx = new OffscreenCanvas(160, 90).getContext("2d", { willReadFrequently:true });
    const rows = [];
    let first, failure, ticks = 0;
    const decoder = new VideoDecoder({ error:e => { failure = e; }, output(frame) {
      ctx.drawImage(frame, 0, 0, 160, 90); frame.close();
      const pixels = ctx.getImageData(0, 0, 160, 90).data;
      first ??= pixels;
      let red = 0, blue = 0, green = 0, bright = 0, warm = 0, x = 0, y = 0, moved = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
        if (Math.abs(r-first[i]) + Math.abs(g-first[i+1]) + Math.abs(b-first[i+2]) > 40) moved++;
        if (r > 140 && g > 170 && b > 170) bright++;
        if (r > 195 && g > 110 && r > b+45) warm++;
        if (g > 170 && r < 70 && b < 70) green++;
        if (r > 170 && b < 70 && g < 70) red++;
        else if (b > 170 && r < 70 && g < 70) blue++;
        else continue;
        x += i / 4 % 160; y += Math.floor(i / 640);
      }
      rows.push({ red, blue, green, bright, warm, x:x/(red+blue || 1), y:y/(red+blue || 1), moved });
    } });
    decoder.configure({ codec, description });
    for (const s of samples) {
      decoder.decode(new EncodedVideoChunk({ type:s.sync ? "key" : "delta",
        timestamp:Math.round((ticks + s.cts) * 1e6 / timescale), data:bytes.subarray(s.offset, s.offset + s.size) }));
      ticks += s.dur;
    }
    await decoder.flush();
    if (failure) throw failure;
    decoder.close();
    return { width, height, seconds:ticks / timescale, rows, tracks:tracks.length };
  });
  const { width, height, seconds, rows } = result;
  assert.equal(result.tracks,1,"only the silent movie");
  assert.ok(Math.abs(width / height - 16 / 9) < .01 && Math.abs(seconds - 2) < .01, JSON.stringify({ width, height, seconds }));
  assert.equal(rows.length, 48, "two seconds at 24 fps");
  assert.ok(rows.some(r => r.moved > 80), "there is visible movement");
  if (transition) {
    assert.ok(rows[24].moved > 400, "the middle of the transition differs from the first picture");
    if (transition === "particle-morph") {
      assert.ok(rows[24].warm > rows[0].warm * 2, "embroidered letters at the turn");
      // H.264 can change fine edges at a held frame. Compare the residual
      // to the full change of subject, then test the raw loop exactly below.
      assert.ok(rows.at(-1).moved < rows[24].moved / 8, "the butterfly returns for the loop");
    } else {
      assert.ok(rows.at(-1).moved > 5000, "the one-way reveal finishes on the second scene");
    }
    return;
  }
  if (sprite || particles) assert.ok(rows.every(r => r.warm > 100), "the meadow behind the lights is visible");
  if (particles) return;
  if (!sprite) {
    assert.ok(rows.some(r => r.bright > 20), "the moon jelly is visible against the water");
    return;
  }
  assert.ok(rows.every(r => r.green < 10), "the idle row stayed hidden");
  assert.ok(rows.every((r, i) => i % 24 < 12 ? r.red > 50 && r.blue < 10 : r.blue > 50 && r.red < 10),
    "the blink clip switched frames every half second");
  assert.ok(rows[0].x - rows[24].x > 30 && rows[12].y - rows[36].y > 15,
    "the sprite orbited right, down, left, up");
}

// The red sprite starts at (70%,50%) on this orbit. Both the smaller size
// control and the other sprite row must stay out of the preview.
async function checkAnimateControls(page, url, art) {
  const source = { id:"sprite",type:"upload",x:0,y:0,fields:{} };
  const settings = { ...film, fields:{ ...film.fields, path:"orbit", size:"37", travel:"20", layout, clip:"blink" } };
  const graph = { v:1,nodes:[source,settings],links:[into("sprite","image","image")] };
  const partial = '{"size":65}', alternate = '{"path":"bounce"}';
  const checkFrame = async root => {
    const view = root.locator("[data-motion-preview]");
    await view.locator("[data-motion-summary]").filter({hasText:"Orbit · Size 65% · Travel 20%"}).waitFor();
    const play = view.getByRole("button",{name:"Play preview"});
    await play.waitFor();
    const [x, y, width, plays, stopped] = await play.evaluate(button=>{
      const canvas = button.querySelector("canvas"), w = canvas.width, h = canvas.height;
      const data = canvas.getContext("2d").getImageData(0,0,w,h).data;
      let left=w, top=h, right=0, bottom=0;
      for(let i=0; i<data.length; i+=4) if(data[i]>220 && data[i+1]<10 && data[i+2]<10){
        const x=i/4%w, y=Math.floor(i/4/w);
        left=Math.min(x,left); top=Math.min(y,top); right=Math.max(x,right); bottom=Math.max(y,bottom);
      }
      button.click();
      const running = button.getAttribute("aria-label");
      button.click();
      return [(left+right+1)/2/w,(top+bottom+1)/2/h,(right-left+1)/h,running,button.getAttribute("aria-label")];
    });
    assert.ok(Math.abs(x-.7)<.01 && Math.abs(y-.5)<.01, "partial plan kept the orbit");
    assert.ok(Math.abs(width-.65*32/48)<.035, "the 65% size is visible");
    assert.deepEqual([plays,stopped], ["Stop preview","Play preview"]);
  };
  await page.goto(url("/?product=off&na=0",graph));
  const card = page.locator('.node[data-id="film"]'), field = name=>card.locator('[data-f="'+name+'"]');
  await page.locator('.node[data-id="sprite"] [data-upfile]').setInputFiles(art);
  await field("plan").fill(partial);
  await checkFrame(card);
  assert.ok(await field("path").isEnabled() && await field("size").isDisabled());
  assert.equal(await field("size").inputValue(),"65");
  await field("plan").fill(alternate);
  await card.locator("[data-motion-summary]").filter({hasText:"Bounce · Size 37%"}).waitFor();
  assert.equal(await field("path").inputValue(),"bounce");
  assert.ok(await field("path").isDisabled() && await field("size").isEnabled());
  assert.equal(await page.evaluate(()=>byId("film").fields.path),"orbit");
  await field("plan").fill("{");
  await card.locator("[data-motion-hint]").filter({hasText:"valid JSON"}).waitFor();
  assert.ok(await card.locator("[data-play-particles]").isHidden());
  await field("plan").fill("");
  await field("travel").fill("0");
  await card.locator("[data-motion-summary]").filter({hasText:"Orbit · Size 37% · Travel 0%"}).waitFor();

  graph.nodes.push({id:"choice",type:"choice",x:0,y:450,fields:{options:partial+"\n"+alternate}});
  graph.links.push(into("choice","text","plan"));
  await page.goto(url("/play",graph));
  const app = page.frameLocator("#appframe");
  await app.locator('#app-inputs input[type="file"]').setInputFiles(art);
  await app.locator("#app-inputs details.opt > summary").click();
  await checkFrame(app);
  await app.locator('select[data-ns="in"]').selectOption(alternate);
  await app.locator("[data-motion-summary]").filter({hasText:"Bounce · Size 37%"}).waitFor();
  await app.locator('select[data-ns="in"]').selectOption(partial);
  await checkFrame(app);
}

// Sample the real painters before video compression. Each loop must be
// repeatable out of order, including the transparent layer over a photo.
async function particleFrames(page) {
  const checks = await page.evaluate(async () => {
    const { makeParticles, particleScenes } = await import("./vendor/motion/particles.mjs");
    const { animate } = await loadMotion();
    const results = [];
    const menu = particleOptions();
    if (JSON.stringify(menu) !== JSON.stringify(Object.entries(particleScenes).map(([id,scene])=>[id,scene.label])))
      throw new Error("Editor particle options and painters disagree");
    for(const effect of Object.keys(particleScenes)){
      for(const [w,h,density] of [[320,180,"medium"],[180,320,"dense"],[240,240,"light"]]){
        const canvas = new OffscreenCanvas(w,h), ctx = canvas.getContext("2d",{willReadFrequently:true});
        const paint = (seed, overlay=false)=>makeParticles(w,h,{effect,seed,density,cycles:2},overlay);
        const frame = (draw, t)=>{
          ctx.clearRect(0,0,w,h);
          draw(ctx,t);
          return new Uint32Array(ctx.getImageData(0,0,w,h).data.buffer);
        };
        const same = (a,b)=>a.every((x,i)=>x===b[i]);
        const draw = paint(0), first = frame(draw,0), middle = frame(draw,.25);
        const lights = paint(0,true), overlay = frame(lights,0), clear = overlay.filter(x=>x===0).length;
        const paper = t=>{
          ctx.fillStyle = "white";
          ctx.fillRect(0,0,w,h);
          lights(ctx,t);
          return new Uint32Array(ctx.getImageData(0,0,w,h).data.buffer);
        };
        results.push([effect,density,!same(first,middle),same(first,frame(draw,.5)),same(first,frame(draw,1)),
          same(first,frame(paint(0),0)),!same(first,frame(paint(1),0)),first.every(x=>(x>>>24)===255),
          clear > w*h*.2 && clear < w*h, !same(paper(0),paper(.25)),
          ctx.globalAlpha===1 && ctx.globalCompositeOperation==="source-over"]);
      }
      // Green covers the whole picture. A red square marks the cutout.
      const picture = color=>{
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 32;
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = color; ctx.fillRect(0,0,32,32);
        return Object.assign(canvas,{naturalWidth:32,naturalHeight:32});
      };
      const media = { animationReady:async()=>{}, readPicture:async src=>picture(src),
        animateFrames:async({width,height}, draw)=>{
          const ctx = new OffscreenCanvas(width,height).getContext("2d",{willReadFrequently:true});
          draw(ctx,.35,.7);
          const pixels = new Uint32Array(ctx.getImageData(0,0,width,height).data.buffer);
          const green = pixels.filter(px=>px===0xff00ff00).length;
          const center = ctx.getImageData(width/2,height/2,1,1).data;
          results.push([effect,"layering",green>pixels.length*.3 && green<pixels.length*.98,
            center[0]===255 && center[1]===0 && center[2]===0]);
          return "movie";
        }
      };
      await animate({type:"animate2d",fields:{effect,path:"still",duration:2}},
        {image:"red",background:"lime"},{media});
    }
    return results;
  });
  for(const [effect,kind,...ok] of checks) assert.ok(ok.every(Boolean), JSON.stringify({effect,kind,ok}));
}

// Exercise the same pair of stills the editor shows. Distinct colors catch
// a loop that samples the return to the start instead of the turn.
async function morphFraming(page) {
  const result = await page.evaluate(async ()=>{
    const { transitionPreview, particlePlayback } = await loadMotion();
    const fresh = addNode("transitionimage", 0, 0).fields.morphFit;
    undo();
    const picture = (color, w,h, x,y, width,height)=>{
      const ctx = new OffscreenCanvas(w,h).getContext("2d");
      ctx.fillStyle = color;
      ctx.fillRect(x,y,width,height);
      return ctx.canvas;
    };
    const image = picture("red",400,400,0,140,120,120), image2 = picture("blue",400,400,160,80,240,240);
    const button = document.createElement("button");
    button.append(document.createElement("canvas"));
    function pair(aspect, fit, photos = {image,image2}){
      const fields = { aspect, effect:"particlemorph", morphFit:fit, backdrop:"solid", color:"#000000", hold:0, duration:25/24 };
      particlePlayback(button,transitionPreview({type:"transitionimage",fields},photos),t);
      return [...button.querySelectorAll("canvas")].map((canvas,i)=>{
        const {width:w,height:h} = canvas;
        const px = canvas.getContext("2d").getImageData(0,0,w,h).data;
        let l=w, r=0, top=h, b=0, solid=0;
        for(let y=0;y<h;y++) for(let x=0;x<w;x++){
          const channel = px[4*(y*w+x)+2*i];
          if(channel<128) continue;
          if(channel>245) solid++;
          l=Math.min(l,x); r=Math.max(r,x+1); top=Math.min(top,y); b=Math.max(b,y+1);
        }
        return { x:(l+r-w)/2, y:(top+b-h)/2, width:r-l, height:b-top, w, h, solid };
      });
    }
    const ratios = ["16:9","9:16","1:1"].map(a=>pair(a,fresh));
    const old = pair("16:9");
    const [tiny] = pair("1:1",fresh,{image:picture("red",400,400,100,300,1,1),image2});
    const mixed = pair("1:1",fresh,{
      image:picture("red",200,100,0,0,200,100), // Opaque, fit the entire picture.
      image2:picture("blue",1400,1500,940,500,250,500) // Spans two readback strips.
    });
    let transparent;
    try { pair("1:1",fresh,{ image, image2:new OffscreenCanvas(400,400) }); }
    catch (e) { transparent = e.message; }
    return { fresh,ratios,old,mixed,tiny,transparent };
  });
  assert.equal(result.fresh,"auto");
  for(const pair of result.ratios){
    assert.equal(pair.length,2);
    for(const {x,y,width,height,w,h} of pair){
      assert.ok(Math.abs(x)<=1 && Math.abs(y)<=1,"both subjects centered");
      assert.ok(Math.abs(width-height)<=1 && Math.abs(width-Math.min(w,h)*460/576)<=2,"same margin in each shape");
    }
  }
  assert.ok(result.old[0].x < -80 && result.old[1].x > 40,"existing compositions keep their empty space");
  assert.ok(result.tiny.solid>256*256,"a single solid pixel stays solid after magnification");
  assert.ok(Math.abs(result.mixed[0].width/result.mixed[0].height - 2)<.03);
  assert.ok(Math.abs(result.mixed[1].height/result.mixed[1].width - 2)<.03);
  assert.equal(result.transparent,"The image is fully transparent.");
}

async function transitionFrames(page, type, effect) {
  const results = await page.evaluate(async ({ type, effect })=>{
    const { transitionPreview } = await loadMotion();
    const picture = color=>{
      const ctx = new OffscreenCanvas(120,120).getContext("2d");
      ctx.fillStyle = color;
      ctx.fillRect(0,0,120,120);
      return ctx.canvas;
    };
    const image = picture("red"), image2 = picture("blue");
    const samples = (aspect, extra={})=>{
      const clip = transitionPreview({ type, fields:{ effect, aspect, duration:1, hold:0, playback:"once", ...extra } }, { image, image2 });
      const draw = clip.build(), { width, height } = clip.size;
      const ctx = new OffscreenCanvas(width,height).getContext("2d", { willReadFrequently:true });
      return [0, 11, 23, 11, 0].map(i=>{
        draw(ctx, i/24);
        const pixels = ctx.getImageData(0,0,width,height).data;
        let hash = 0;
        for (let j=0;j<pixels.length;j+=4)
          hash = Math.imul(hash ^ (pixels[j] + 256*pixels[j+2]), 16777619) >>> 0;
        return { hash, rgb:[...ctx.getImageData(width/2,height/2,1,1).data] };
      });
    };
    return ["16:9","9:16","1:1"].map(aspect=>{
      const [first, middle, last, replay, restart] = samples(aspect);
      const changed = samples(aspect,{ seed:53 })[1];
      const loop = samples(aspect,{ playback:"loop", hold:10 });
      return { aspect, first, middle, last, replay, restart, changed, loop };
    });
  },{type, effect});
  for (const { aspect, first, middle, last, replay, restart, changed, loop } of results) {
    assert.deepEqual(first.rgb,[255,0,0,255],type+" start at "+aspect);
    assert.deepEqual(last.rgb,[0,0,255,255],type+" end at "+aspect);
    assert.deepEqual(first,restart);
    assert.deepEqual(middle,replay,"the same time looks the same after seeking");
    assert.notEqual(middle.hash,changed.hash,"changing the seed changes the pattern");
    assert.deepEqual(loop[0],loop[2],"the held loop ends exactly where it starts");
    assert.deepEqual(loop[1],last,"the held loop reaches the second image");
  }
}

// One Lettering run supplies a start picture, a background and a newly
// connected destination. The previews must also retire its previous result.
async function connectedArtwork(page, url) {
  const mark = {id:"mark", type:"lettering", name:"Studio title", x:0, y:0,
    fields:{ text:"Maple", backing:"color", backgroundColor:"#e11012", color:"#ffffff" }};
  const cards = ["inktransition","particles","particlemorph"].map((type,i)=>({
    id:type, type, x:(i+1)*400, y:0, fields:{ duration:"2", aspect:"1:1", ...(type==="particlemorph"?{fit:"auto"}:{}) }
  }));
  const links = ["image","background"].map((port,i)=>({
    id:port, from:{node:"mark",port:"image"}, to:{node:cards[i].id,port}
  }));
  await page.goto(url("/?product=off&na=0", {v:1,nodes:[mark,...cards],links}));
  const card = id=>page.locator('.node[data-id="'+id+'"]');
  for(const [id,label] of [["inktransition","Start image"],["particles","Background"]]){
    const note = card(id).locator("[data-motion-hint]");
    await note.waitFor();
    assert.ok((await note.innerText()).includes(label));
    assert.match(await note.innerText(),/Run “Studio title”/);
  }
  const render = async ()=>{
    await card("mark").locator('[data-act="run"]').click();
    await page.locator('.node[data-id="mark"][data-status="done"]').waitFor();
  };
  const check = async channel=>{
    for(const {id} of cards){
      const target = card(id).locator(id==="particlemorph" ? "[data-morph-end]" : "[data-particle-preview]");
      await target.waitFor();
      // Check the actual pixels, so substituting a sample scene cannot pass.
      const colored = await target.evaluate((canvas,channel)=>{
        const data = canvas.getContext("2d").getImageData(0,0,canvas.width,canvas.height).data;
        let count = 0;
        for(let i=0; i<data.length; i+=4) if(data[i+channel]>145 && data[i+2-channel]<85) count++;
        return count/(canvas.width*canvas.height);
      },channel);
      assert.ok(colored>.15,id+" shows the current picture");
      assert.ok(await card(id).locator("[data-motion-hint]").isHidden());
      assert.equal(await card(id).getAttribute("data-status"),"idle","preview doesn't run the film");
    }
  };
  await render();
  assert.ok(await page.evaluate(()=>connect("mark","image","particlemorph","image2")));
  await check(0);
  const field = name=>card("particlemorph").locator('[data-f="'+name+'"]');
  assert.ok(await field("morphFit").isVisible());
  assert.equal(await field("morphFit").inputValue(),"auto");
  await field("morphFit").selectOption("original");
  await field("effect").selectOption("inktransition");
  assert.ok(await field("morphFit").isHidden());
  assert.equal(await field("fit").inputValue(),"cover");
  await field("fit").selectOption("contain");
  await field("effect").selectOption("particlemorph");
  assert.equal(await field("morphFit").inputValue(),"original");
  assert.ok(await field("fit").isHidden());
  const saved = await page.evaluate(()=>serializeGraph().nodes.find(n=>n.id==="particlemorph"));
  assert.equal(saved.type,"transitionimage");
  assert.equal(saved.fields.fit,"contain");
  assert.equal(saved.fields.morphFit,"original");
  await card("particlemorph").getByRole("button",{name:"Play preview"}).click();
  await card("mark").locator('[data-f="backgroundColor"]').evaluate(el=>{
    el.value="#132be7"; el.dispatchEvent(new Event("input",{bubbles:true}));
  });
  for(const {id} of cards){
    await card(id).locator("[data-motion-hint]").filter({hasText:"Run “Studio title” again"}).waitFor();
    assert.ok(await card(id).locator("[data-play-particles]").isHidden());
    assert.equal(await card(id).locator("[data-playing]").count(),0);
  }
  await render();
  await check(2);
  await page.goto("about:blank");
}

const browser = await chromium.launch({ executablePath:process.env.NANOODLE_CHROMIUM || undefined });
const temp = await mkdtemp(join(tmpdir(), "nanoodle-motion-"));
async function journey(paid, particles = false, transition) {
  const context = await browser.newContext({ locale:"en-US", viewport:{ width:1280, height:900 } });
  const errors = [], asked = [];
  let file = false;
  await context.addInitScript(signed => {
    delete Navigator.prototype.serviceWorker; // inaccessible in the sandboxed player
    if (window === window.top && signed && location.protocol !== "about:") localStorage.setItem("ngpt_key", "nano-offline-fixture");
  }, paid);
  context.on("page", page => page.on("pageerror", e => errors.push(e.message)));
  await context.route(/^https?:/, async route => {
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (!file && url.origin === origin && req.method() === "GET") {
      const name = resolve(root, "." + ({ "/":"/index.html", "/play":"/play.html" }[path] || path));
      if (!name.startsWith(root + sep)) return route.abort();
      const body = await readFile(name).catch(() => null);
      if (!body) return route.fulfill({ status:404 });
      const headers = path === "/" || path === "/play" ? { "Content-Security-Policy":policy(path) } : {};
      return route.fulfill({ body, headers, contentType:mime[extname(name)] || "application/octet-stream" });
    }
    if (url.origin === "https://nano-gpt.com" && (!file || paid)) {
      const headers = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"*" };
      if (req.method() === "OPTIONS") return route.fulfill({ headers, status:204 });
      if (paid && path === "/api/check-balance") return route.fulfill({ headers, json:{ usd_balance:10 } });
      if (req.method() === "GET" && /^\/api\/v1\/(?:decision-|image-|video-|audio-)?models$/.test(path)) return route.fulfill({ headers, json:{
        data:path === "/api/v1/models" ? [{ id:model, name:"Offline director", pricing:{ prompt:1, completion:4 } }] : [] } });
      if (path === "/api/v1/chat/completions" && req.method() === "POST") {
        const body = req.postDataJSON();
        asked.push(body);
        if (body.stream) return route.fulfill({ headers, contentType:"text/event-stream",
          body:"data: " + JSON.stringify({ choices:[{ delta:{ content:reply }, finish_reason:"stop" }], cost:.01 }) + "\n\ndata: [DONE]\n\n" });
        return route.fulfill({ headers, json:{ choices:[{ message:{ content:reply } }], cost:.01 } });
      }
    }
    errors.push(req.method() + " " + url.origin + path);
    return route.abort();
  });
  const url = (path, graph) => origin + path + "#g=" + gzipSync(JSON.stringify(graph)).toString("base64url");
  if (transition === "pickers") {
    try {
      await imagePicker(await context.newPage(), url);
      await videoPicker(context, url, temp, async () => { file = true; await context.setOffline(true); });
      assert.deepEqual(asked, []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
    return;
  }
  const expected = transition ? JSON.parse(await readFile(join(root,"examples/motion/"+transition+".noodle-graph.json"),"utf8"))
    : paid ? directed() : particles ? backdrop : jelly;
  const movie = expected.nodes.find(n=>n.id==="film");
  if (transition) {
    movie.fields.duration = "2";
    if (transition === "ink-transition") movie.fields.playback = "once";
  }
  const checkRequests = () => {
    assert.equal(asked.length, paid ? 1 : 0, "one chat for direction, none for rendering");
    if (paid) {
      const body = asked.pop();
      assert.equal(body.model, model);
      const text = body.messages.map(m => m.content).join("\n");
      assert.match(text, /Use an orbit/); assert.match(text, /motion\.json/); assert.match(text, /"path": "drift",/);
    }
    assert.deepEqual(errors, []);
  };
  try {
    const page = await context.newPage(), art = await sheet(page);
    const exportApp = async filename=>{
      const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export").click()]);
      const saved = join(temp,filename);
      await download.saveAs(saved);
      return saved;
    };
    let checkMorphDownload;
    if(!paid && !particles && !transition) await checkAnimateControls(page, url, art);
    if (transition === "particle-morph") {
      await connectedArtwork(page,url);
      const plans = ['{"scatter":20}', '{"hold":8}'];
      const alternate = { v:1, nodes:[
        { ...movie, fields:{ ...movie.fields, word:"Luna" } },
        { id:"picture", type:"upload", x:0, y:0, fields:{ optional:true } },
        { id:"pick", type:"choice", x:0, y:480, fields:{ options:plans.join("\n"), selected:plans[0] } }
      ], links:[into("picture","image","image2"),into("pick","text","plan")] };
      await page.goto(url("/?product=off&na=0",alternate));
      const card = page.locator('.node[data-id="film"]');
      await card.locator('[data-f="word"]').waitFor();
      await card.locator('[data-f="scatter"]').waitFor({state:"hidden"});
      await page.locator('[data-choicesel]').selectOption(plans[1]);
      await card.locator('[data-f="hold"]').waitFor({state:"hidden"});
      assert.ok(await card.locator('[data-f="scatter"]').isVisible());
      const verifyEnd = async (action, root)=>{
        await root.locator("[data-morph-action]").filter({hasText:"Scatter and Gather"}).waitFor();
        assert.equal(await action.getAttribute("aria-invalid"),"true");
        assert.deepEqual(await action.evaluate(el=>[...el.options].filter(o=>o.disabled).map(o=>o.value)),["scatter","gather"]);
      };
      const editorAction = card.locator('[data-f="mode"]');
      await editorAction.selectOption("gather");
      await page.locator('.node[data-id="picture"] [data-upfile]').setInputFiles(art);
      await verifyEnd(editorAction,card);
      assert.ok(await card.locator("[data-play-particles]").isHidden());
      await page.evaluate(()=>removeLink(graph.links.find(l=>l.to.port==="image2").id));
      assert.equal(await editorAction.inputValue(),"gather","disconnect restores the original action");
      assert.equal(await editorAction.locator("option:disabled").count(),0);
      await card.getByRole("button",{name:"Play preview"}).waitFor();
      await page.goto(url("/play", alternate));
      const checkUpload = async app=>{
        await app.locator("#app-inputs details.opt > summary").click();
        const row = label => app.locator("#app-inputs .field").filter({hasText:label});
        const action = app.locator('select:has(option[value="gather"])');
        await row("End word").waitFor();
        assert.ok(await row("Scatter (%)").isHidden());
        await app.locator('select[data-ns="in"]').selectOption(plans[1]);
        assert.ok(await row("Hold each end").isHidden());
        assert.ok(await row("Scatter (%)").isVisible());
        await action.selectOption("scatter");
        assert.ok(await row("End word").isHidden());
        await app.locator('#app-inputs input[type="file"]').setInputFiles(art);
        await app.locator('.file-prev img').waitFor();
        await verifyEnd(action,app);
        await action.selectOption("morph");
        assert.equal(await action.getAttribute("aria-invalid"),null);
        assert.ok(await row("End word").isHidden(), "a picture overrides the word");
        const choice = option => app.locator('select:has(option[value="'+option+'"])');
        const framing = choice("original"), crop = choice("cover");
        assert.ok(await framing.isVisible());
        await framing.selectOption("auto");
        await choice("particlemorph").selectOption("inktransition");
        assert.ok(await framing.isHidden());
        await crop.selectOption("contain");
        await choice("particlemorph").selectOption("particlemorph");
        assert.equal(await framing.inputValue(),"auto");
        assert.ok(await crop.isHidden());
        assert.equal(await crop.inputValue(),"contain");
        assert.equal(asked.length,0);
        const view = app.locator('[data-motion-preview="film"]');
        const play = view.getByRole("button",{name:"Play preview"});
        await view.locator("[data-morph-end]").waitFor();
        // The uploaded sprite has a red and a blue circle. A sample word
        // or the butterfly cannot stand in for this destination.
        const [red,blue,playing,stopped] = await play.evaluate(button=>{
          const end = button.querySelector("[data-morph-end]");
          const pixels = end.getContext("2d").getImageData(0,0,end.width,end.height).data;
          let red=0,blue=0;
          for(let i=0;i<pixels.length;i+=4){
            if(pixels[i]>190 && pixels[i+1]<60 && pixels[i+2]<60) red++;
            if(pixels[i+2]>190 && pixels[i+1]<60 && pixels[i]<60) blue++;
          }
          button.click();
          const playing = button.getAttribute("aria-label");
          button.click();
          return [red,blue,playing,button.getAttribute("aria-label")];
        });
        assert.ok(red>500 && blue>500,"the player previews the uploaded end image");
        assert.deepEqual([playing,stopped],["Stop preview","Play preview"]);
        checkRequests();
      };
      await checkUpload(page.frameLocator("#appframe"));
      const uploadApp = await exportApp("upload-morph.html");
      checkMorphDownload = async ()=>{
        const copy = await context.newPage();
        await copy.goto(pathToFileURL(uploadApp).href);
        await checkUpload(copy);
        await copy.close();
      };
    }
    if (particles) {
      const named = {v:1,links:[],nodes:[
        {id:"film",type:"particles",x:0,y:0,fields:{effect:" Spiral galaxy "}},
        {id:"subject",type:"animate2d",x:480,y:0,fields:{effect:"NEON RAIN"}}
      ]};
      await page.goto(url("/?product=off&na=0", named));
      for (const [id, expected] of [["film","galaxy"],["subject","rain"]])
        assert.equal(await page.locator('.node[data-id="'+id+'"] select[data-f="effect"]').inputValue(), expected);
      await page.goto(url("/play", named));
      const app = page.frameLocator("#appframe");
      await app.locator("#app-run").waitFor();
      const picked = await app.locator('select:has(option[value="galaxy"])').evaluateAll(menus=>menus.map(s=>s.value));
      assert.deepEqual(picked, ["galaxy","rain"], "player selects names supplied instead of IDs");
    }
    const editor = async (graph, flash) => {
      await page.goto("about:blank");
      await page.goto(url("/?product=off&na=0", graph), { waitUntil:"domcontentloaded" });
      await page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
      assert.equal(await page.evaluate(() => byId("film")?.type), movie.type);
      if (paid) {
        await page.locator('.node[data-id="sprite"] [data-upfile]').setInputFiles(art);
        await page.waitForFunction(() => byId("sprite").fields.image);
      }
      await page.locator("#run").click();
      if (flash) {
        await page.locator("#status").filter({ hasText:flash }).waitFor({ state:"attached" });
        return;
      }
      await page.locator('.node[data-id="film"][data-status="done"], .node[data-status="error"]').first().waitFor({ state:"attached", timeout:60000 });
    };
    if (paid) {
      for (const [bad, reason] of invalid) {
        await editor(directed(bad), bad.wrongWire && reason);
        if (!bad.wrongWire) assert.match(await page.locator('.node[data-status="error"] .result').first().innerText(), reason);
        assert.equal(asked.length, 0, "invalid static inputs stopped the director");
        assert.equal(await page.evaluate(() => !!byId("film").out?.video), false);
      }
    }
    await editor(expected);
    if (expected === jelly) await checkEmbeddedEngine(page);
    const card = page.locator('.node[data-id="film"]');
    assert.equal(await card.getAttribute("data-status"), "done", await card.innerText());
    if (paid) {
      const plan = JSON.parse(await page.evaluate(() => byId("director").out.text));
      assert.equal(plan.path, "orbit");
      assert.equal(plan.effect, "fireflies");
    }
    await inspect(card.locator(".result video").first(), paid, particles, transition);
    checkRequests();
    // Retrying the same output reuses its video and never repeats the chat.
    const reused = await page.evaluate(async () => {
      const video = byId("film").out.video;
      await runGroup(["film"]);
      return byId("film").el.dataset.status === "done" && byId("film").out.video === video;
    });
    assert.ok(reused, "the same inputs gave the same file");
    assert.equal(asked.length, 0);
    if (particles) {
      await card.locator("[data-particle-preview]").waitFor({ state:"visible", timeout:5000 });
      assert.ok(await card.locator('[data-f="effect"]').isDisabled());
      const menu = page.locator('.node[data-id="scene"] [data-choicesel]');
      const still = () => card.locator("canvas[data-particle-preview]").evaluate(el=>el.toDataURL());
      const meadow = await still();
      const preview = card.getByRole("button", {name:"Play preview"});
      await preview.click();
      await page.waitForFunction(first=>document.querySelector("[data-particle-preview]").toDataURL()!==first, meadow);
      await card.getByRole("button", {name:"Stop preview"}).click();
      assert.equal(await still(), meadow, "stopping restores the first frame");
      await preview.click();
      const previews = new Set([meadow]);
      const selectScene = async label => {
        await menu.selectOption(label);
        // Its Play handler is reattached only after the new first frame is drawn.
        await page.waitForFunction(() => typeof document.querySelector("[data-play-particles]")?.onclick === "function",
          null, {timeout:5000});
        assert.ok(await preview.isVisible(), "changing scenes stops the previous preview");
        return still();
      };
      for(const label of (await menu.locator("option").evaluateAll(opts=>opts.map(o=>o.value))).slice(1)) {
        const next = await selectScene(label);
        assert.ok(!previews.has(next), label+" has its own preview");
        previews.add(next);
      }
      assert.equal(await selectScene("Fireflies"), meadow, "the same seed recovers the preview");
      await preview.click();
      await preview.waitFor({state:"visible", timeout:6000});
      assert.equal(await still(), meadow, "preview stops after one pass");
      // Load a square image through the real input. Its green circle
      // should sit inside the centered crop, under moving particles.
      await page.locator('.node[data-id="photo"] [data-upfile]').setInputFiles(art);
      await page.waitForFunction(()=>{
        const c = document.querySelector("[data-particle-preview]");
        const [r,g,b] = c.getContext("2d").getImageData(c.width/4,c.height*.14,1,1).data;
        return g>210 && r<50 && b<50;
      }, null, {timeout:5000});
      const overlay = await still();
      await preview.click();
      await page.waitForFunction(first=>document.querySelector("[data-particle-preview]").toDataURL()!==first, overlay);
      await card.getByRole("button", {name:"Stop preview"}).click();
      assert.equal(await still(), overlay, "photo preview returns to the same composite");
      await page.evaluate(()=>{
        const photo = byId("photo");
        delete photo.fields.image;
        photo.fields.url = "https://unopened.invalid/photo.jpg";
        rerenderNode(photo);
      });
      assert.ok(await card.locator("[data-play-particles]").isHidden(), "an unopened link waits for the user");
      assert.match(await card.locator("[data-motion-hint]").innerText(),/Show the linked picture/);
      await page.evaluate(()=>{
        const photo = byId("photo");
        delete photo.fields.url;
        rerenderNode(photo);
      });
      await preview.waitFor();
      assert.equal(await still(), meadow, "clearing an optional photo restores the scene");
      assert.equal(asked.length, 0, "preview makes no model request");
      await particleFrames(page);
    } else if (transition) {
      await transitionFrames(page, movie.type, movie.fields.effect);
      if(movie.fields.effect==="particlemorph") await morphFraming(page);
    } else if (!paid) {
      const paired = await page.evaluate(() => {
        const art = addNode("draw2d", 0, 0, {});
        const port = art.el.querySelector('.port[data-dir="out"][data-port="layout"]');
        quickSpawn("animate2d", 400, 400, "out", "text", port);
        const wires = graph.links.filter(l => l.from.node === art.id).map(l => [l.from.port,l.to.port]);
        undo();
        return { wires, left:graph.links.length, types:graph.nodes.map(n=>n.type).sort() };
      });
      assert.deepEqual(paired, { wires:[["sheet","image"],["layout","layout"]], left:0, types:["animate2d","draw2d"] });
      const sources = await page.evaluate(async () => {
        const tools = await motionMedia(), { animate } = await loadMotion();
        const film = { fields:{ duration:1, path:"still" } };
        const render = async (label, width = "16") => {
          const src = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect width="'
            + width + '" height="16" fill="white"/><text y="14">' + label + '</text></svg>';
          return (await animate(film, { image:src }, tools)).video;
        };
        return [await render("A"), await render("A"), await render("Ł"), await render("A", "100%")];
      });
      assert.equal(sources[0], sources[1]);
      assert.equal(new Set(sources).size, 3, "SVG text and literal percentages survive the cache key");
    }

    const runApp = async (app, reason) => {
      if(!paid){
        const menu = app.locator("#app-inputs details.opt > summary");
        await menu.click();
        const view = app.locator('[data-motion-preview="film"]');
        if(transition==="particle-morph"){
          // This example generates the destination during Run. Until then
          // the player must name the pending step and keep the sample hidden.
          await view.locator("[data-motion-hint]").filter({hasText:"Run the app to use the result from “Lettering”."}).waitFor();
          assert.ok(await view.locator("[data-play-particles]").isHidden());
        }else await view.getByRole("button",{name:"Play preview"}).waitFor();
        await menu.click();
      }
      if (paid) await app.locator('#app-inputs input[type="file"]').first().setInputFiles(art);
      await app.locator("#app-run").click();
      if (reason) {
        await app.locator("#app-status").filter({ hasText:reason }).waitFor();
        assert.equal(asked.length, 0, "the app rejected invalid inputs before chat");
        return;
      }
      const video = app.locator('.card.nd-latest[data-node="film"] video').first();
      await video.waitFor({ timeout:60000 }).catch(async () => { throw Error((await app.locator("body").innerText()).slice(0, 900)); });
      await inspect(video, paid, particles, transition);
      checkRequests();
    };
    const player = async (graph, reason) => {
      await page.goto("about:blank");
      await page.goto(url("/play", graph), { waitUntil:"domcontentloaded" });
      await runApp(page.frameLocator("#appframe"), reason);
    };
    if (paid) for (const [bad, reason] of invalid) await player(directed(bad), reason);
    await player(expected);
    if (expected === jelly) await checkEmbeddedEngine(page);
    const saved = await exportApp("motion.html");
    const html = await readFile(saved, "utf8");
    assert.ok(!html.includes("nano-offline-fixture"), "the file includes no saved key");
    file = true;
    await context.setOffline(true);
    if(checkMorphDownload) await checkMorphDownload();
    const copy = await context.newPage();
    await copy.goto(pathToFileURL(saved).href);
    assert.equal(await copy.evaluate(() => typeof window.NoodleMotion?.animate), "function");
    await runApp(copy);
    if (particles) {
      // The offline player packs the same modules as the editor. Run a new
      // effect there too, with the original Fireflies result still on screen.
      const output = copy.locator('.card.nd-latest[data-node="film"] video').first();
      const before = await output.evaluate(v=>v.src);
      await copy.locator('#app-inputs select[data-ns="in"]').first().selectOption("Neon rain");
      await copy.locator("#app-run").click();
      await copy.waitForFunction(old=>{
        const result = document.querySelector('.card.nd-latest[data-node="film"] video');
        return result?.src && result.src!==old && result.videoWidth>0;
      }, before, {timeout:60000});
      checkRequests();
    }
    console.log(transition ? "✓ " + transition + " renders signed out in the editor, app and offline download"
      : paid ? "✓ One mocked chat per orbit through fireflies, applied by Patchling in the editor, app and download"
      : particles ? "✓ Particle backdrop renders signed out in the editor, app and offline download"
      : "✓ Animate 2D runs signed out in the editor and app, and offline in one downloaded file");
  } finally {
    await context.close();
  }
}
try {
  await journey(false,false,"pickers");
  await journey(false);
  await journey(false,true);
  await journey(false,false,"particle-morph");
  await journey(false,false,"ink-transition");
  await journey(true);
} finally {
  await browser.close();
  await rm(temp, { recursive:true, force:true });
}

// Part of smoke-motion.mjs. Check a real edit and outputs in the editor,
// the player and the exported app. Only local files and the browser are used.
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

export async function imagePicker(page, url) {
  const links = ["image","image2"].map((port,i)=>({ id:port, from:{node:"u"+i,port:"image"},to:{node:"film",port} }));
  const old = { v:1, links, nodes:[
    ...[0,1].map(i=>({ id:"u"+i, type:"upload", fields:{optional:true}, x:0, y:i*340 })),
    { id:"film", name:"Reveal", type:"inktransition", x:440, y:0, fields:{ word:"Luna", detail:"55", hold:0 } }
  ]};
  await page.goto(url("/?product=off&na=0",old));
  const card = page.locator('.node[data-id="film"]');
  const field = name=>card.locator('[data-f="'+name+'"]');
  await card.locator("[data-play-particles]").waitFor();
  assert.equal(await field("effect").inputValue(),"inktransition");
  assert.ok(await field("word").isHidden() && await field("direction").isVisible());
  assert.equal(await field("seed").inputValue(),"42");
  assert.ok(await card.evaluate(el=>el.offsetWidth) >= 320);
  assert.deepEqual(await page.evaluate(()=>Object.keys(NODE_TYPES).filter(t=>/transition|particlemorph/.test(t)).sort()),["transitionimage","transitionvideo"]);
  await field("direction").selectOption("down");
  await field("effect").selectOption("particlemorph");
  assert.ok(await field("direction").isHidden() && await field("word").isVisible());
  assert.equal(await field("word").inputValue(),"Luna");
  assert.equal(await field("seed").inputValue(),"1");
  assert.equal(await field("hold").inputValue(),"0");
  await page.evaluate(()=>undo());
  assert.equal(await field("effect").inputValue(),"inktransition");
  await page.evaluate(()=>redo());
  assert.equal(await field("effect").inputValue(),"particlemorph");
  await field("scatter").fill("31");
  await field("effect").selectOption("inktransition");
  const saved = await page.evaluate(()=>serializeGraph());
  assert.deepEqual(saved.links,links);
  const film = saved.nodes.find(n=>n.id==="film");
  assert.equal(film.type,"transitionimage");
  assert.equal(film.name,"Reveal");
  assert.equal(film.fields.direction,"down");
  assert.equal(film.fields.scatter,"31");
  assert.equal(film.fields.effect,"inktransition");
  // An effect name must open its own card, even though the same words
  // appear in Motion director, its description and the search keywords.
  await page.setViewportSize({width:1366,height:768});
  await page.goto(url("/?product=off&na=0",{v:1,nodes:[],links:[]}));
  for(const [query, effect] of [["Particle morph","particlemorph"],["Ink transition","inktransition"]]){
    await page.locator("#addbtn").click();
    await page.locator("#addsearch").fill(query);
    assert.equal(await page.locator("#addlist button.sel").getAttribute("data-type"),"transitionimage");
    await page.locator("#addsearch").press("Enter");
    const last = await page.evaluate(()=>serializeGraph().nodes.at(-1));
    assert.equal(last.type,"transitionimage");
    assert.equal(last.fields.effect,effect);
    assert.equal(last.fields.morphFit,"auto");
    // The preview arrives after the card is placed. Its last controls
    // should still sit above the toolbars on a laptop display.
    const added = page.locator('.node[data-id="'+last.id+'"]');
    await added.locator("[data-play-particles]").waitFor();
    await page.waitForFunction(id=>{
      const rect = byId(id).el.getBoundingClientRect();
      const bars = ["describebar","cornerpills","controlbar"].map(k=>document.getElementById(k));
      return rect.top >= document.getElementById("editor").getBoundingClientRect().top &&
        bars.every(bar=>!bar?.offsetHeight || rect.bottom <= bar.getBoundingClientRect().top);
    },last.id);
    if(effect==="inktransition"){
      await added.locator("[data-transition-more] summary").click();
      await page.waitForFunction(id=>{
        const timing = byId(id).el.querySelector("[data-transition-more]");
        return timing.open && timing.getBoundingClientRect().bottom <= document.getElementById("describebar").getBoundingClientRect().top;
      },last.id);
    }
  }
  await page.evaluate(()=>openQuickAdd(200,240,null));
  const quick = page.locator("#addpop.open #addsearch");
  await quick.fill("Wipe up");
  await quick.press("Enter");
  const join = await page.evaluate(()=>serializeGraph().nodes.at(-1));
  assert.equal(join.type,"transitionvideo");
  assert.equal(join.fields.effect,"wipeup");
  console.log("✓ Add node and quick-add find a single card and select the requested effect");
  await page.goto(url("/play",saved));
  const app = page.frameLocator("#appframe");
  await app.locator("#app-inputs details.opt > summary").click();
  const choose = app.locator('select:has(option[value="particlemorph"])');
  const row = label => app.locator("#app-inputs .field").filter({hasText:label});
  await row("Ink direction").waitFor();
  assert.ok(await row("End word").isHidden());
  await choose.selectOption("particlemorph");
  assert.equal(await row("Scatter (%)").locator("input").inputValue(),"31");
  assert.equal(await row("End word").locator("input").inputValue(),"Luna");
  assert.ok(await row("Ink direction").isHidden());
  await choose.selectOption("inktransition");
  assert.equal(await row("Ink direction").locator("select").inputValue(),"down");
  console.log("✓ Legacy image cards, undo, settings, both wires and the name survive switching effects");

  // A saved value hidden under a wire must not replace the actual input
  // during preview, even if it is no longer a valid option.
  const wired = { v:1, nodes:[
    { id:"src", type:"text", name:"Crop", x:0, y:0, fields:{text:"contain"} },
    { id:"film", type:"inktransition", x:440, y:0, fields:{fit:"stretch"} }
  ], links:[{ id:"crop", from:{node:"src",port:"text"}, to:{node:"film",port:"fit"} }] };
  await page.goto(url("/?product=off&na=0",wired));
  const socket = card.locator('[data-transition-wire="fit"]');
  await socket.locator(".port.filled").waitFor();
  assert.match(await socket.innerText(),/Crop.*contain/);
  assert.ok(await field("fit").isHidden());
  await card.locator("[data-play-particles]").waitFor();
  await field("effect").selectOption("particlemorph");
  assert.ok(await socket.isVisible());
  await field("effect").selectOption("inktransition");
  await page.evaluate(()=>removeLink("crop"));
  await field("fit").waitFor();
  assert.ok(await socket.isHidden());
  await page.evaluate(()=>localStorage.setItem("noodle_lang","de"));
  await page.goto(url("/play",wired));
  await app.locator("#app-inputs details.opt > summary").click();
  await app.locator('[data-motion-preview="film"] [data-play-particles]').waitFor();
  assert.equal(await page.locator("html").getAttribute("lang"),"de");
  assert.equal(await app.locator("html").getAttribute("lang"),"de");
  await page.evaluate(()=>localStorage.removeItem("noodle_lang"));
  console.log("✓ A wired crop controls both previews and stays reachable across effect changes");
}

// These two clips are also used for Overlay video. The region sampled
// below is blue throughout the first clip, red throughout the second.
// The tones are at 0.5–0.7 s and 0.1–0.25 s in the respective files.
const clips = ["overlay-below.mp4","overlay-top-vp9.webm"].map(file=>fileURLToPath(new URL("../fixtures/"+file,import.meta.url)));
const effects = ["crossfade","wipeleft","wiperight","wipeup","wipedown"];
const workflow = {v:1,nodes:[
  ...[0,1].map(i=>({ id:"u"+i, type:"vupload", fields:{}, x:0, y:i*400 })),
  { id:"film", type:"transitionvideo", x:420, y:100, fields:{ duration:"0.4" } }
],links:["video","video2"].map((port,i)=>({ id:port, from:{node:"u"+i,port:"video"},to:{node:"film",port} }))};

const middle = {crossfade:[120,120],wipeleft:[200,200],wiperight:[40,40],wipeup:[40,200],wipedown:[200,40]};

// Sample the same places as in the exported video. Scrubbing is local
// and must not alter the overlap or start a run.
async function preview(root, effect){
  const box = root.locator("[data-transition-preview]");
  const scrub = box.getByRole("slider",{name:"Preview on still frames"});
  await scrub.waitFor({timeout:45000});
  assert.match(await box.innerText(),/0[.,]4 s overlap · 1[.,]4 s total/);
  const rows = await scrub.evaluate(slider=>{
    const c = slider.parentElement.querySelector("canvas"), ctx = c.getContext("2d");
    return [0,100,50].map(p=>{
      slider.value = p;
      slider.dispatchEvent(new Event("input",{bubbles:true}));
      return [62,118].map(y=>ctx.getImageData(230,y,1,1).data[0]);
    });
  });
  for(const [i,expected] of [[40,40],[200,200],middle[effect]].entries()){
    assert.ok(expected.every((v,j)=>Math.abs(rows[i][j]-v)<20),effect+" preview "+JSON.stringify(rows));
  }
}

async function checkVideo(video, effect) {
  await video.waitFor({ timeout:60000 });
  const result = await video.evaluate(async el=>{
    const bytes = new Uint8Array(await (await fetch(el.src)).arrayBuffer());
    const { tracks } = NanoodleEngine.MP4CAT.parseMp4(bytes, true), film = tracks.find(t=>t.kind==="video");
    const cfg = film.codecCfg.subarray(8), codec = "avc1."+[...cfg.slice(1,4)].map(n=>n.toString(16).padStart(2,"0")).join("");
    const ctx = new OffscreenCanvas(320,180).getContext("2d",{willReadFrequently:true}), rows = [];
    let error, at = 0;
    const d = new VideoDecoder({error:e=>{error=e;},output:f=>{
      ctx.drawImage(f,0,0); f.close();
      rows.push([62,118].map(y=>ctx.getImageData(230,y,1,1).data[0]));
    }});
    d.configure({ codec, description:cfg });
    for(const s of film.samples){
      d.decode(new EncodedVideoChunk({type:s.sync?"key":"delta",timestamp:Math.round((at+s.cts)*1e6/film.timescale),data:bytes.subarray(s.offset,s.offset+s.size)}));
      at += s.dur;
    }
    await d.flush(); d.close();
    if(error) throw error;
    const audio = await new OfflineAudioContext(1,1,48000).decodeAudioData(bytes.buffer);
    const level = time=>{
      const pos = Math.round(time*audio.sampleRate);
      return Math.max(...audio.getChannelData(0).slice(pos,pos+960).map(Math.abs));
    };
    return { shape:[film.width,film.height], frames:rows.length, duration:at/film.timescale,
      first:rows[0], mid:rows[30], last:rows.at(-1), loud:[.56,.99].map(t=>level(t)>.01), quiet:level(.3)<.01 };
  });
  assert.deepEqual(result.shape,[320,180]);
  assert.equal(result.frames,42);
  assert.ok(Math.abs(result.duration-1.4)<.002);
  assert.deepEqual(result.loud,[true,true]);
  assert.ok(result.quiet);
  const near = (got,want)=>got.every((value,i)=>Math.abs(value-want[i])<20);
  assert.ok(near(result.first,[40,40]) && near(result.last,[200,200]),JSON.stringify(result));

  assert.ok(near(result.mid,middle[effect]),effect+" "+JSON.stringify(result));
}

export async function videoPicker(context, url, folder, goOffline) {
  const page = await context.newPage();
  for(const engine of ["0","1"]){
    await page.goto(url("/?product=off&na=0",workflow));
    const card = page.locator('.node[data-id="film"]');
    await card.waitFor();
    await page.evaluate(flag=>localStorage.setItem("njs_engine",flag), engine);
    for(const [i,file] of clips.entries()) await page.locator('.node[data-id="u'+i+'"] [data-upfile]').setInputFiles(file);
    await page.waitForFunction(()=>byId("u0").fields.video && byId("u1").fields.video);
    const selector = card.locator('[data-f="effect"]');
    assert.deepEqual(await selector.locator("option").evaluateAll(a=>a.map(el=>el.value)),effects);
    for(const effect of engine==="0"?effects:["crossfade"]){
      await selector.selectOption(effect);
      await preview(card,effect);
      const result = await page.evaluate(async ()=>{
        await runGroup(["film"]);
        const el = byId("film").el;
        return el.dataset.status==="done" ? "" : el.querySelector(".result")?.innerText || "No output";
      });
      assert.equal(result,"");
      await checkVideo(card.locator(".result video").first(),effect);
    }
    await page.evaluate(()=>removeLink("video2"));
    await card.locator("[data-transition-preview] canvas").waitFor({state:"detached"});
    await page.goto("about:blank");
  }
  // Text wires also choose both the preview and the real export. A
  // disconnected value in the saved card must not overrule either wire.
  const wired = structuredClone(workflow);
  wired.nodes.at(-1).fields = { effect:"wiperight", duration:"oops" };
  for(const [port,text] of [["effect","wipeleft"],["duration","0.4"]]){
    wired.nodes.push({ id:port, type:"text", fields:{text}, x:-360, y:wired.nodes.length*100 });
    wired.links.push({ id:port, from:{node:port,port:"text"}, to:{node:"film",port} });
  }
  await page.goto(url("/?product=off&na=0",wired));
  const card = page.locator('.node[data-id="film"]');
  for(const [i,file] of clips.entries()) await page.locator('.node[data-id="u'+i+'"] [data-upfile]').setInputFiles(file);
  await card.locator('[data-transition-wire="duration"] .port.filled').waitFor();
  assert.ok(await card.locator('[data-f="duration"]').isHidden());
  await preview(card,"wipeleft");
  await page.evaluate(()=>runGroup(["film"]));
  await checkVideo(card.locator(".result video").first(),"wipeleft");
  const runApp = async (app,effect)=>{
    const files = app.locator('#app-inputs input[type="file"]');
    for(const [i,file] of clips.entries()) await files.nth(i).setInputFiles(file);
    await app.locator("#app-inputs details.opt > summary").click();
    await app.locator('select:has(option[value="crossfade"])').selectOption(effect);
    await preview(app,effect);
    await app.locator("#app-run").click();
    await checkVideo(app.locator('.card.nd-latest[data-node="film"] video').first(),effect);
  };
  await page.goto(url("/play",workflow));
  await page.locator("#agentbtn").click();
  await page.waitForFunction(()=>document.getElementById("agentraw").textContent.startsWith("npx nanoodle@"));
  const command = await page.locator("#agentraw").textContent();
  assert.ok(command.startsWith("npx nanoodle@0.39.2 run "), "expected the pinned Agent run command");
  assert.ok(command.includes("@video1.mp4") && command.includes("@video2.mp4"));
  const requirements = page.locator("#agentmedia a");
  assert.ok(await requirements.isVisible());
  assert.equal(await requirements.getAttribute("href"),"/guide/run-headless#media-runner");
  await page.keyboard.press("Escape");
  await runApp(page.frameLocator("#appframe"), "wipedown");
  const [download] = await Promise.all([page.waitForEvent("download"),page.locator("#export").click()]);
  const saved = join(folder,"transition.html");
  await download.saveAs(saved);
  await goOffline();
  const copy = await context.newPage();
  await copy.goto(pathToFileURL(saved).href);
  await runApp(copy, "wipeup");
  console.log("✓ Crossfade and four wipes join pictures and sound in both editor engines, the player and an offline app");
}

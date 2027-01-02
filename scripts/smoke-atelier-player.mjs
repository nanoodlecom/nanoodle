#!/usr/bin/env node
// Exercise /play and its downloaded apps. All requests are handled here, including
// recorded Google Helium edits and a scripted Build 3D reply. Spell Forge and
// Living Worlds run without a key.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const root = resolve(import.meta.dirname, "..");
const buildReply = ["```js", await readFile(join(root, "examples/atelier/apricot.js"), "utf8"), "```"].join("\n");
const playwright = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const engine = process.env.NANOODLE_TEST_BROWSER || "chromium";
assert.ok(["chromium","firefox","webkit"].includes(engine));
const browser = await playwright[engine].launch({ executablePath:process.env["NANOODLE_"+engine.toUpperCase()] || undefined });
const temp = await mkdtemp(join(tmpdir(), "atelier-player-"));
const shots = process.env.NANOODLE_SMOKE_ARTIFACTS && resolve(process.env.NANOODLE_SMOKE_ARTIFACTS, "atelier-player");
if (shots) await mkdir(shots, { recursive:true });
const site = "https://nanoodle.invalid", model = "google/gemini-4-helium";
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".css":"text/css", ".svg":"image/svg+xml", ".jpg":"image/jpeg", ".png":"image/png" };
const rules = (await readFile(join(root, "_headers"), "utf8")).split("\n");
const csp = rules.slice(rules.indexOf("/play") + 1).find(l=>l.includes("Content-Security-Policy:")).split("Policy: ")[1];
const node = (id, type, fields = {})=>({ id, type, fields, x:50, y:50 });
const link = (a, from, b, to)=>({ id:a+"-"+b+"-"+to, from:{node:a,port:from}, to:{node:b,port:to} });
const graph = (nodes, links = [])=>({ v:1, nodes, links });
const shot = async (page, name)=>shots && page.screenshot({ path:join(shots, name + ".png") });
const reply = ["```diff","--- a/design.json","+++ b/design.json","@@ -2,1 +2,1 @@",'-  "biome": "meadow",','+  "biome": "sakura",',"```"].join("\n");

async function appTest(data, test, { paid = false, width = 1280, signed = paid, answer = reply, still = false, locale = "en-US" } = {}) {
  const context = await browser.newContext({ locale, viewport:{ width, height:900 }, reducedMotion:still ? "reduce" : "no-preference" });
  context.setDefaultTimeout(60000);
  const errors = [], calls = [];
  const answers = Array.isArray(answer) ? answer : [answer];
  let file = false;
  await context.addInitScript(signed=>{
    delete Navigator.prototype.serviceWorker;
    if (signed && window.top === window && location.protocol !== "about:") localStorage.ngpt_key = "offline-scripted-reply";
  }, signed);
  context.on("page", p=>p.on("pageerror", err=>errors.push(err.message)));
  await context.route(/^https?:/, async route=>{
    const req = route.request(), url = new URL(req.url()), path = url.pathname;
    if (!file && url.origin === site && req.method() === "GET") {
      const name = resolve(root, "." + (path === "/play" ? "/play.html" : path));
      if (!name.startsWith(root + sep)) return route.abort();
      const body = await readFile(name).catch(()=>null);
      if (!body) return route.fulfill({ status:404 });
      const headers = path === "/play" ? { "Content-Security-Policy":csp } : {};
      return route.fulfill({ body, headers, contentType:mime[extname(name)] || "application/octet-stream" });
    }
    if (url.origin === "https://nano-gpt.com" && (!file || paid)) {
      const headers = { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"*" };
      if (req.method() === "OPTIONS") return route.fulfill({ status:204, headers });
      if (signed && path === "/api/check-balance") return route.fulfill({ headers, json:{ usd_balance:5 } });
      if (req.method() === "GET" && /models$/.test(path)) return route.fulfill({ headers, json:{
        data:path === "/api/v1/models" ? [{ id:model, name:"Offline Helium", capabilities:{vision:true}, pricing:{prompt:1,completion:4} }] : [] } });
      if (req.method() === "POST" && path === "/api/v1/chat/completions") {
        calls.push(req.postDataJSON());
        const content = answers[(calls.length-1) % answers.length];
        return route.fulfill({ headers, json:{ choices:[{message:{content}}], cost:.01 } });
      }
    }
    errors.push(req.method()+" "+url.origin+path);
    return route.abort();
  });
  try {
    const page = await context.newPage();
    await page.goto(site + "/play#g=" + gzipSync(JSON.stringify(data)).toString("base64url"), { waitUntil:"domcontentloaded" });
    const app = page.frameLocator("#appframe");
    await app.locator("#app-run").waitFor();
    const standalone = async (artifact)=>{
      if(!await page.locator("#export").isVisible()) await page.locator("#barmore").click();
      const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export").click()]);
      const path = join(temp, "app.html");
      await download.saveAs(path);
      if(shots && artifact) await download.saveAs(join(shots,artifact));
      await page.close();
      file = true;
      const copy = await context.newPage();
      await copy.goto(pathToFileURL(path).href);
      await copy.locator("#app-run").waitFor();
      return copy;
    };
    await test({ page, app, calls, standalone });
    assert.equal(calls.length, paid ? answers.length * (file ? 2 : 1) : 0);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
}

async function run(app, id) {
  await app.locator("#app-run").click();
  const card = app.locator('#app-output [data-node="'+id+'"][data-design]').last();
  await card.or(app.locator("#app-status").filter({hasText:/Finished .*error/})).first().waitFor({ timeout:90000 });
  if (!await card.count()) {
    throw Error("Missing "+id+" output. "+(await app.locator("body").innerText()).slice(-1100));
  }
  return card;
}
async function save(card, label, filename) {
  const button = card.locator(".dlrow button").filter({ hasText:label });
  await button.scrollIntoViewIfNeeded();
  const [file] = await Promise.all([
    card.page().waitForEvent("download", {timeout:90000}), button.click(),
  ]);
  assert.equal(file.suggestedFilename(), filename);
  const bytes = await readFile(await file.path());
  if (filename.endsWith(".json")) return JSON.parse(bytes);
  if (filename.endsWith(".glb")) {
    assert.equal(bytes.toString("ascii", 0, 4), "glTF");
    assert.equal(bytes.readUInt32LE(8), bytes.length);
  } else if (filename.endsWith(".jpg")) assert.equal(bytes.readUInt16BE(), 0xffd8);
  else assert.equal(bytes.toString("ascii", 1, 4), "PNG");
  return bytes;
}
async function animated(card, clips) {
  const stage = card.locator("[data-craftstage]");
  const canvas = stage.locator("canvas");
  await canvas.waitFor({ timeout:20000 });
  await canvas.scrollIntoViewIfNeeded();
  if (clips) assert.deepEqual(await stage.locator("option").allTextContents(), clips);
  assert.ok(await canvas.evaluate(async c=>{
    const ctx = c.getContext("2d"), seen = new Set();
    for (let i=0; i<32; i++) {
      const d = ctx.getImageData(0,0,c.width,c.height).data;
      let sum = 0;
      for (let j=0; j<d.length; j+=4) sum = (sum*31 + d[j] + d[j+1]+ d[j+2] + d[j+3])|0;
      if (sum) seen.add(sum);
      if (seen.size > 1) return true;
      await new Promise(r=>setTimeout(r,80));
    }
    return false;
  }), "the generated clip plays on the card");
  await stage.locator('button[aria-label="pause"]').click();
}
async function localNetworks(ui){
  const fields = ui.locator("[data-design-settings]");
  assert.equal(await fields.getByLabel("Style").inputValue(), "sparks");
  await fields.getByLabel("Style").selectOption("dust");
  await fields.getByLabel("Strength (%)").fill("91");
  await fields.getByLabel("Seed",{exact:true}).fill("25");
  await ui.locator("#app-run").click();
  const card = ui.locator('#app-output [data-node="net"]').last();
  await card.waitFor();
  const preview = card.getByRole("button",{name:"Play preview"});
  // The short preview can finish before Playwright's next round trip. Observe
  // the same button from before Enter until it returns to its resting state.
  const playback = await preview.evaluateHandle(button=>{
    const playing = ()=>button.hasAttribute("data-playing");
    const states = [playing()];
    const observer = new MutationObserver(()=>states.push(playing()));
    observer.observe(button,{attributes:true,attributeFilter:["data-playing"]});
    return { button, states, observer };
  });
  await preview.press("Enter");
  await card.locator("[data-network-preview]:not([data-playing])").waitFor();
  const states = await preview.evaluate((button,record)=>{
    record.observer.disconnect();
    return record.button === button ? record.states : [];
  },playback);
  await playback.dispose();
  assert.deepEqual(states,[false,true,false],"Enter must start the preview and it must finish");
  const recipe = {version:1,kind:"effects",style:"dust",strength:91,seed:25};
  const details = card.locator("details[data-network-recipe] summary");
  assert.equal(await details.innerText(),"Dust · 91% · Seed 25");
  await details.click();
  assert.deepEqual(JSON.parse(await card.locator(".text").innerText()),recipe);
  await details.click();
  assert.deepEqual(await save(card,"Save recipe","effectsnet.json"),recipe);
}

const tests = {
  async networks(){
    await appTest(graph([node("edit","game",{model,prompt:"Change the colors",game:"<!doctype html><canvas></canvas>"})]),async ({page})=>{
      if(!await page.locator("#agentbtn").isVisible()) await page.locator("#barmore").click();
      await page.locator("#agentbtn").click();
      await page.locator("#agentraw").filter({hasText:" inspect "}).waitFor({state:"attached"});
      await page.locator("#agentcopy:enabled").waitFor({state:"attached"});
      assert.match(await page.locator("#agentraw").textContent(),/^npx nanoodle@\d+\.\d+\.\d+ inspect /);
      await page.locator("#agentmode").selectOption("run");
      await page.locator("#agentraw").filter({hasText:"@game1.html"}).waitFor({state:"attached"});
      await page.locator("#agentcopy:enabled").waitFor({state:"attached"});
      assert.match(await page.locator("#agentraw").textContent(),/^npx nanoodle@\d+\.\d+\.\d+ run /);
    });
    await appTest(graph([node("net","effectsnet")]), async ({page,app,calls,standalone})=>{
      await localNetworks(app);
      await shot(page,"local-network");
      await localNetworks(await standalone());
      assert.equal(calls.length,0);
    },{ width:390, still:true });
  },
  async networkCards(){
    const reef = JSON.parse(await readFile(join(root,"examples/game-networks/noodle-graph.json"),"utf8"));
    // Arrange the free cards side by side so fitting the workflow leaves the controls readable.
    const controls = reef.nodes.filter(n=>n.type!=="game" && n.type!=="voicenet").map((n,i)=>({...n,name:"",x:60+416*i,y:239}));
    assert.deepEqual(controls.map(n=>n.type),["collisionnet","effectsnet","steeringnet"]);
    const help = { ...node("help","comment",{
      text:"Game networks\n\nChange a style, strength or seed. Choose Run to compare previews and save recipes as JSON.\n\nStart with Rubber and Gel to compare bounces.",
    }),name:"Start here",x:245,y:30,w:827 };
    const local = graph([help,...controls]);
    if(shots) await writeFile(join(shots,"network-cards.json"),JSON.stringify(local,null,2)+"\n");
    await appTest(local,async ({app,standalone})=>{
      const preview = async ui=>{
        assert.equal(await ui.locator("[data-design-settings]").count(),controls.length);
        await ui.locator("#app-run").click();
        for(const {id,type,fields} of controls){
          const card = ui.locator('#app-output [data-node="'+id+'"]').last();
          await card.locator("[data-network-preview]").waitFor();
          const kind = type.slice(0,-3);
          assert.deepEqual(await save(card,"Save recipe",type+".json"),{version:1,kind,...fields});
        }
      };
      await preview(app);
      const file = await standalone("network-cards.html");
      // The file route rejects every HTTP request. WebKit also rejects file:
      // navigation in offline mode, so switch it offline immediately after reload.
      if(engine!=="webkit") await file.context().setOffline(true);
      await file.reload();
      if(engine==="webkit") await file.context().setOffline(true);
      await file.locator("#app-run").waitFor();
      await preview(file);
      if(shots){
        await file.setViewportSize({width:1280,height:1440});
        await file.locator("#app-title").scrollIntoViewIfNeeded();
        await file.screenshot({path:join(shots,"network-cards.png")});
      }
    },{still:true});
  },
  language: ()=>appTest(graph([node("design","artdirector",{
    model, target:"livingworlds", prompt:"Quiero una isla con cerezos.",
  })]), async ({app,calls})=>{
    assert.equal(await app.getByLabel("Instrucciones de diseño").inputValue(), "Quiero una isla con cerezos.");
    const card = await run(app,"design");
    const messages = JSON.stringify(calls[0].messages);
    assert.match(messages, /Quiero una isla con cerezos/);
    assert.doesNotMatch(messages, /Respond in Spanish/);
    assert.equal((await save(card,"Guardar plan","artdirector-plan.json")).biome, "sakura");
  }, { paid:true, locale:"es-ES" }),
  async replays() {
    const example = async slug=>JSON.parse(await readFile(join(root,"examples",slug+".json"),"utf8"));
    const recordings = await example("atelier/helium");
    for (const [name,id] of [["sakura","island"],["thunder-gate","portal"]]) {
      const data = await example("atelier/"+name), recording = recordings[name];
      await appTest(data, async ({app,calls})=>{
        const card = await run(app,id);
        assert.equal(calls[0].model, model);
        assert.ok(calls[0].messages.some(m=>m.content.includes(recording.fields.prompt)));
        assert.doesNotMatch(JSON.stringify(calls[0]), /data:image|data:model/);
        const type = data.nodes.find(n=>n.id===id).type;
        assert.deepEqual(await save(card,"Save plan",type+"-plan.json"), recording.plan);
      }, { paid:true, answer:recording.reply, still:true });
    }
  },
  async palette() {
    const data = JSON.parse(await readFile(join(root,"examples/teaching/foxglove.json"),"utf8"));
    const recording = JSON.parse(await readFile(join(root,"examples/atelier/helium.json"),"utf8"))["thunder-gate"];
    await appTest(data, async ({app,page,calls})=>{
      const biome = app.locator("#app-inputs select[data-no-i18n]");
      assert.equal(await biome.inputValue(), "sakura");
      await biome.selectOption("alpine");
      const land = await run(app,"world");
      const fox = app.locator('#app-output [data-node="fox"][data-design]').last();
      await fox.waitFor({timeout:120000});
      assert.deepEqual(calls.map(c=>c.model), [model, model]);
      assert.doesNotMatch(JSON.stringify(calls[0]), /data:image|data:model/);
      assert.match(JSON.stringify(calls[1].messages), /data:image/);
      await save(fox,"Download","build3d.glb");
      const world = await save(land,"Save plan","livingworlds-plan.json");
      assert.equal(world.biome, "alpine");
      assert.match(world.color, /^#[a-f0-9]{6}$/);
      // A non-terminal maker stays available from the full list of steps.
      await app.locator("[data-open-lane]").first().click();
      const spell = app.locator('#noodle-steps .card[data-node="spell"]');
      const sheet = await save(spell,"Save sprite sheet","spellforge-sheet.png");
      assert.equal(sheet.readUInt32BE(16), recording.plan.frames * 256);
      const director = app.locator('#noodle-steps .card[data-node="design"]');
      assert.equal((await save(director,"Save plan","artdirector-plan.json")).spell, "portal");
      await shot(page,"foxglove-steps");
    }, { paid:true, answer:[recording.reply,buildReply], still:true });
  },
  preflight: ()=>appTest(graph([node("land","livingworlds")]), async ({app})=>{
    const mismatch = /matching asset or Art Director target/;
    const art = node("d","artdirector",{model,prompt:"Make a new island.",target:"livingworlds"});
    const motion = node("m","motiondirector",{model,prompt:"Drift slowly."});
    const land = node("w","livingworlds"), spell = node("p","spellforge");
    const controls = await app.locator("body").evaluate((_,examples)=>{
      const fields = examples.map(g=>NoodleApp.deriveSettings(NoodleApp.materialize(g))
        .filter(s=>s.nodeId==="p").map(s=>s.field));
      const target = NoodleApp.deriveSettings(NoodleApp.materialize(examples[0])).find(s=>s.field==="target");
      return { fields, target:NoodleApp.isSettingPort("artdirector","target"),
        def:target.def, choices:target.options.map(([id])=>id) };
    }, [
      graph([node("d","artdirector",{model}),spell], [link("d","plan","p","plan")]),
      graph([node("a","upload"),spell], [link("a","image","p","image")]),
      graph([node("a","upload",{optional:true}),spell], [link("a","image","p","image")]),
      graph([node("p","spellforge",{plan:{seed:2}})]),
    ]);
    assert.equal(controls.target, false);
    assert.equal(controls.def, "spellforge");
    assert.deepEqual(controls.choices, ["spellforge","livingworlds"]);
    assert.deepEqual(controls.fields[0], []);
    assert.equal(controls.fields[1].includes("color"), false);
    assert.ok(controls.fields[2].includes("color"));
    assert.ok(controls.fields[3].includes("seed"));
    const linkCase = (src, target, pattern, from = "plan", to = "plan")=>
      [graph([src,target],[link(src.id,from,target.id,to)]), pattern];
    const cases = [
      linkCase(motion, land, mismatch, "text"), linkCase(motion, art, mismatch, "text"),
      linkCase(art, motion, mismatch), linkCase(land, node("a","animate2d"), mismatch),
      linkCase(art, spell, mismatch), linkCase(land, spell, mismatch),
      linkCase(node("txt","text",{text:"blue"}),land,/Palette image/,"text","image"),
      linkCase(node("u","upload"),art,/text to this design setting/,"image","prompt"),
      [graph([node("d","artdirector",{...art.fields,plan:{seed:25000}})]), /whole number/],
      [graph([node("d","artdirector",{...art.fields,plan:{spell:"portal"}})]), /JSON design plan/],
      [graph([node("d","artdirector",{...art.fields,target:"build3d"})]), /Choose Spell Forge or Living Worlds/],
      [graph([node("d","artdirector",{...art.fields,prompt:"data:image/png;base64,AAAA"})]), /Connect artwork to the asset/],
    ];
    const messages = await app.locator("body").evaluate(async (_,graphs)=>{
      const result = [];
      for (const g of graphs) {
        const errors = [];
        try { await NoodleApp.runGraph(NoodleApp.materialize(g), {
          onStatus:(id,status,reason)=>{ if(status==="error") errors.push(reason); }
        }); } catch (e) { errors.push(e.message); }
        result.push(errors.join(" "));
      }
      return result;
    }, cases.map(([g])=>g));
    cases.forEach(([,pattern],i)=>assert.match(messages[i], pattern, "case "+i+" gave "+messages[i]));
  }, { signed:true }),
  build: ()=>appTest(graph([node("fox","build3d",{model, prompt:"Make a red fox.", rounds:0})]), async ({app,page,calls})=>{
    const card = await run(app,"fox");
    assert.equal(calls[0].model, model);
    await animated(card, ["Idle","Run","Jump"]);
    await shot(page,"build");
    await save(card,"Download","build3d.glb");
    await save(card,"Save poses","build3d-sheet.jpg");
    await save(card,"Save still","build3d-still.png");
    // Shared links carry the still, never a truncated 3D model.
    const [sample] = await page.evaluate(()=>new Promise(resolve=>{
      const frame = document.querySelector("#appframe").contentWindow;
      const timer = setTimeout(()=>resolve([]), 10000);
      window.addEventListener("message", function samples(event) {
        if (event.source!==frame || event.data?.type!=="__samples__" || event.data.reqId!=="fox") return;
        window.removeEventListener("message", samples);
        clearTimeout(timer);
        resolve(event.data.samples);
      });
      frame.postMessage({type:"__getsamples__",reqId:"fox"}, "*");
    }));
    assert.equal(sample?.id,"fox");
    assert.equal(sample.port,"image");
    assert.match(sample.v,/^data:image\//);
  }, {paid:true, answer:buildReply}),
  world: ()=>appTest(graph([node("world","livingworlds",{ plan:{biome:"lagoon",seed:23} })]), async ({app,page})=>{
    await app.locator("details.opt summary").click();
    const planBox = app.locator('[data-design-settings] textarea');
    assert.equal(JSON.parse(await planBox.inputValue()).seed, 23);
    await app.locator("[data-design-seed]").click();
    const seed = JSON.parse(await planBox.inputValue()).seed;
    assert.notEqual(seed, 23);
    await shot(page,"world-controls");
    assert.ok(await app.locator("body").evaluate(el=>el.scrollWidth<=el.clientWidth+1), "mobile controls fit");
    const card = await run(app,"world");
    await animated(card, ["Breeze"]);
    await shot(page,"world");
    const plan = await save(card,"Save plan","livingworlds-plan.json");
    assert.equal(plan.seed, seed);
    assert.equal(plan.biome, "lagoon");
    assert.ok((await save(card,"Save map","livingworlds-map.json")).tiles.length);
    await save(card,"Download","livingworlds.glb");
    await save(card,"Save views","livingworlds-sheet.png");
  }, { width:390 }),
  spell: ()=>appTest(graph([node("spell","spellforge",{ frames:8, duration:1 })]), async ({standalone})=>{
    const file = await standalone();
    await file.locator("[data-design-settings] select").first().selectOption("lightning");
    await file.locator("[data-design-seed]").click();
    const seed = Number(await file.locator("[data-design-settings] input[type=number]").first().inputValue());
    assert.notEqual(seed, 1);
    await file.locator("details.opt summary").click();
    await file.locator("[data-design-color]").evaluate(el=>{
      el.value = "#127acd"; el.dispatchEvent(new Event("input", { bubbles:true }));
    });
    const card = await run(file,"spell");
    await animated(card);
    await shot(file,"spell-file");
    const plan = await save(card,"Save plan","spellforge-plan.json");
    assert.equal(plan.spell, "lightning");
    assert.equal(plan.seed, seed);
    assert.equal(plan.color, "#127acd");
    const layout = await save(card,"Save layout","spellforge-layout.json");
    const [clip] = Object.values(layout.clips);
    assert.equal(clip.frames, 8);
    assert.equal(clip.seconds, 1);
    const sheet = await save(card,"Save sprite sheet","spellforge-sheet.png");
    assert.equal(sheet.readUInt32BE(16), layout.cell[0] * clip.frames);
    assert.equal(sheet.readUInt32BE(20), layout.cell[1]);
    assert.equal(sheet[25], 6, "the sheet's PNG color type includes alpha");
  }),
  director: ()=>appTest(graph([
    node("paint","upload"), node("brief","artdirector",{ model, target:"livingworlds", prompt:"Use the cherry blossom biome.", plan:{village:70} }),
    node("land","livingworlds"),
  ], [link("brief","plan","land","plan"), link("paint","image","land","image")]), async ({page,app,standalone,calls})=>{
    const palette = await page.evaluate(()=>{
      const c = document.createElement("canvas"); c.width = c.height = 8;
      const x = c.getContext("2d"); x.fillStyle = "#27c495"; x.fillRect(0,0,8,8);
      return c.toDataURL().split(",")[1];
    });
    const directed = async (root, count)=>{
      assert.equal(await root.locator("[data-design-settings]").count(), 0, "the full plan owns the controls");
      await root.locator('input[type="file"]').setInputFiles({ name:"palette.png", mimeType:"image/png", buffer:Buffer.from(palette,"base64") });
      const card = await run(root,"land");
      await card.locator('[data-craftstage] button[aria-label="pause"]').click();
      assert.equal(calls.length, count);
      const request = calls.at(-1);
      assert.equal(request.model, model);
      assert.equal(request.temperature, 0);
      assert.equal(request.reasoning_effort, "low");
      assert.ok(!request.stream);
      const text = request.messages.map(m=>m.content).join("\n");
      assert.match(text, /Use the cherry blossom biome\./);
      assert.match(text, /design\.json/);
      assert.match(text, /"village": 70/);
      assert.doesNotMatch(JSON.stringify(request), /data:image|data:model|#27c495/);
      const plan = await save(card,"Save plan","livingworlds-plan.json");
      assert.equal(plan.biome, "sakura");
      assert.equal(plan.village, 70);
      // The player's normal photo upload makes a JPEG. One or two channel steps
      // can change even on a flat swatch.
      const rgb = plan.color.match(/[0-9a-f]{2}/ig).map(x=>parseInt(x,16));
      assert.ok([39,196,149].every((n,i)=>Math.abs(rgb[i]-n)<=3), "local palette "+plan.color);
    };
    await directed(app, 1);
    await shot(page,"directed-world");
    await directed(await standalone(), 2);
  }, { paid:true }),
};
try {
  const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(tests);
  for (const name of names) {
    await tests[name]();
    console.log("✓ "+engine+" player: "+name);
  }
} finally {
  await browser.close();
  await rm(temp, { recursive:true, force:true });
}

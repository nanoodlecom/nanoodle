#!/usr/bin/env node
// Real editor, worker, upload, download, app and file paths. No account, external
// requests, synthetic inference, server-side renderer or model API is needed.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { localEditor } from "./studio-preview.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const artifacts = process.env.NANOODLE_SMOKE_ARTIFACTS;
const out = artifacts ? resolve(artifacts,"image-studio") : await mkdtemp(join(tmpdir(),"studio-"));
await mkdir(out,{ recursive:true });
const { origin,server } = await localEditor();
let browser;
try {
  browser = await chromium.launch({
    headless:true, executablePath:process.env.NANOODLE_CHROMIUM || undefined,
    args:["--disable-background-networking","--enable-unsafe-swiftshader","--disable-dev-shm-usage",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"]
  });
  const context = await browser.newContext({ locale:"en-US", viewport:{ width:1320,height:890 } });
  const assets = [], problems = [];
  context.setDefaultTimeout(90000);
  await context.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (request.method() !== "GET") problems.push("unexpected method " + request.method());
    if (["app.html","app-motion.html","poster-paths.svg"].some(file => url.href === pathToFileURL(join(out,file)).href)) return route.continue();
    if (url.origin === origin && request.method() === "GET") {
      if (url.pathname.startsWith("/vendor/studio/")) assets.push(url.pathname);
      return route.continue();
    }
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", e => problems.push(e.message));
  page.on("dialog", async d => { problems.push(d.message()); await d.dismiss(); });
  const shot = name => artifacts ? page.screenshot({ path:join(out,name+".png") }) : null;
  const modal = page.locator("#image-studio");
  const tab = key => modal.locator('[data-mode="'+key+'"]');
  const button = name => modal.getByRole("button",{ name,exact:true });
  const field = key => modal.locator('[data-setting="'+key+'"]');
  const ready = () => modal.locator(".is-actions button:first-child:not([disabled])").waitFor();
  const still = () => modal.locator(".is-stage canvas").evaluate(c => c.toDataURL());
  const painted = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  const status = () => modal.locator(".is-status").innerText();
  async function clickCard(id, action) {
    // Panning to the new card can put its older source offscreen.
    const target = page.locator('[data-id="'+id+'"] ['+action+']');
    await target.waitFor();
    const r = await target.boundingBox(), viewport = page.viewportSize();
    if (r.x < 0 || r.y < 95 || r.x + r.width > viewport.width || r.y + r.height > viewport.height - 70)
      await page.keyboard.press("f");
    await target.click({timeout:12000});
  }
  const runStudio = id => clickCard(id,"data-studio");
  const edit = id => clickCard(id,"data-studio-edit");
  const exit = async () => {
    await page.keyboard.press("Escape");
    await modal.waitFor({ state:"detached" });
  };
  const capture = async (trigger,name) => {
    const [download] = await Promise.all([page.waitForEvent("download"),trigger()]);
    const file = join(out,name);
    await download.saveAs(file);
    return readFile(file);
  };
  const stroke = async points => {
    const box = await modal.locator(".is-stage canvas").boundingBox();
    const move = ([x,y]) => page.mouse.move(box.x+x*box.width,box.y+y*box.height,{steps:5});
    await move(points[0]);
    await page.mouse.down();
    for (const target of points.slice(1)) await move(target);
    await page.mouse.up();
    await ready();
  };
  await page.goto(origin + "/studio");
  await page.locator("[data-id=n1] [data-studio]").waitFor();
  assert.equal(assets.length,0,"idle editor downloaded studio files");
  await shot("start");

  // Get a real Lettering result via the ordinary Run path. Reaching the studio
  // from it should open the pen without loading layout or lighting parameters.
  await page.locator("#run").click();
  await page.locator("[data-id=n2] .result [data-studio]").waitFor();
  const before = await page.evaluate(()=>JSON.stringify(serializeGraph()));
  await runStudio("n2");
  await ready();
  assert.equal(await field("format").inputValue(),"picture");
  assert.ok(!assets.some(p=>p.endsWith(".json") && (p.includes("/layout/") || p.includes("/materials/"))));
  await exit();
  assert.equal(await page.evaluate(()=>JSON.stringify(serializeGraph())),before);

  // Stop one job. Retry from the same dialog and change model, finish and light.
  await runStudio("n1");
  await modal.locator(".is-working button").click();
  assert.match(await status(),/Stopped/);
  await button("Try again").click();
  await ready();
  assert.equal(await field("family").inputValue(),"brick");
  const neutral = await still();
  await field("model").selectOption("relief");
  await ready();
  assert.notEqual(await still(),neutral);
  await field("style").selectOption("Bricks037");
  await ready();
  const earlier = await still();
  await stroke([[.35,.35],[.1,.72]]);
  await page.waitForFunction(()=>document.querySelector('[data-setting="azimuth"]').value!=="140");
  assert.notEqual(await still(),earlier);
  const fixed = await still();
  const thumbnails = () => modal.locator("[data-map=normal] canvas,[data-map=roughness] canvas").evaluateAll(all=>all.map(c=>c.toDataURL()));
  const both = await thumbnails();
  assert.equal(await field("room").locator("option").count(),19);
  await field("room").selectOption("hamburg_canal"); await painted();
  const cool = await still();
  assert.notEqual(cool,fixed);
  await field("mix").fill("0"); await painted();
  assert.equal(await still(),fixed);
  await field("mix").fill("100");
  await field("room").selectOption("de_balie"); await painted();
  assert.notEqual(cool,await still());
  await field("roll").fill("76");
  await field("exposure").fill("0.3"); await painted();
  assert.deepEqual(await thumbnails(),both);
  assert.equal(await modal.locator(".is-room-source a").getAttribute("href"),"https://polyhaven.com/a/de_balie");
  await shot("lighting");
  const zip = await capture(()=>modal.locator("[data-map-set]").click(),"maps.zip");
  assert.equal(zip.readUInt32LE(0),0x04034b50);
  assert.ok(zip.includes(Buffer.from("normal-gl.png")) && zip.includes(Buffer.from("Bricks037")));
  assert.ok(zip.includes(Buffer.from("https://polyhaven.com/a/de_balie")) && zip.includes(Buffer.from("sourceSHA256")));
  await modal.locator("[data-map=normal]").click();
  await page.waitForFunction(()=>document.querySelector(".is-status").textContent.includes("OpenGL"));
  const normal = await capture(()=>button("Save PNG").click(),"normal.png");
  assert.equal(normal.readUInt32BE(16),256);
  assert.equal(normal.readUInt32BE(20),256);
  const originalCard = await page.evaluate(()=>byId("n1").fields.image);
  await button("Add both maps").click();
  await modal.waitFor({state:"detached"});
  const [fresh,rough] = await page.evaluate(()=>serializeGraph().nodes.slice(-2));
  assert.equal(rough.studio.settings.view,"roughness");
  assert.notEqual(rough.fields.image,fresh.fields.image);
  assert.equal(fresh.fields.image,"data:image/png;base64,"+normal.toString("base64"));
  assert.equal(fresh.studio.settings.style,"Bricks037");
  assert.equal(fresh.studio.settings.room,"de_balie");
  assert.equal(fresh.studio.settings.exposure,.3);
  assert.equal(await page.evaluate(()=>byId("n1").fields.image),originalCard);
  assert.equal(await page.evaluate(()=>graph.links.length),1);
  await page.keyboard.press("Control+z");
  await page.waitForFunction(()=>graph.nodes.length===2);
  await page.keyboard.press("Control+Shift+z");
  await page.waitForFunction(()=>graph.nodes.length===4);
  await edit(fresh.id); await ready();
  assert.equal(await field("room").inputValue(),"de_balie");
  assert.equal(await field("roll").inputValue(),"76");
  await exit();
  console.log("✓ Texture maker → Lighting → aligned ZIP, PNG, editable map");

  // Print formats, timed pen and pencil strokes, backup and re-edit.
  await runStudio("n1");
  await tab("poster").click();
  await ready();
  const privateTitle = "Ridge test 1064";
  await field("title").fill(privateTitle);
  await field("format").selectOption("story");
  await button("Next layout").click();
  await button("Try new inks").click();
  await ready();
  assert.match(await status(),/810 × 1440/);
  await button("Pencil line").click();
  await stroke([[.2,.8],[.8,.8]]);
  await button("Pen").click(); await ready();
  const plain = await still();
  await stroke([[.1,.75],[.27,.66],[.45,.76],[.6,.64],[.83,.73]]);
  assert.notEqual(plain,await still());
  await button("Undo stroke").click(); await ready();
  assert.equal(plain,await still());
  await stroke([[.19,.76],[.4,.77],[.47,.68],[.5,.76],[.81,.71]]);
  await shot("poster");
  await button("Add image card").click();
  await modal.waitFor({ state:"detached" });
  const item = await page.evaluate(()=>serializeGraph().nodes.at(-1));
  assert.deepEqual(item.studio.settings.strokes.map(a=>a.kind),["line","pen"]);
  assert.ok(item.studio.settings.strokes[1].points.length > 3);
  assert.ok(!JSON.stringify(item.studio).includes("timeMs"));
  assert.ok(await page.evaluate(()=>!JSON.stringify(shareableGraph()).includes("Ridge test 1064")));
  const backup = JSON.parse(await capture(()=>page.locator("#save").click(),"workflow.json"));
  assert.equal(backup.nodes.at(-1).studio.settings.title,privateTitle);
  await page.keyboard.press("Control+z");
  await page.waitForFunction(id=>!byId(id),item.id);
  await page.locator("#loadfile").setInputFiles(join(out,"workflow.json"));
  await page.waitForFunction(id=>byId(id)?.studio?.mode==="poster",item.id);
  await edit(item.id); await ready();
  assert.equal(await field("title").inputValue(),privateTitle);
  assert.equal(await still(),item.fields.image);
  await field("title").fill("Updated locally");
  await ready();
  await page.evaluate(id=>lockRunIds([id]),item.id);
  await button("Update card").click();
  assert.match(await status(),/Stop the run/);
  assert.equal(await field("title").inputValue(),"Updated locally");
  assert.equal(await page.evaluate(id=>byId(id).studio.settings.title,item.id),privateTitle);
  await page.evaluate(id=>unlockRunIds([id]),item.id);
  await button("Update card").click();
  await modal.waitFor({state:"detached"});
  assert.equal(await page.evaluate(id=>byId(id).studio.settings.title,item.id),"Updated locally");
  const updated = JSON.parse(await capture(()=>page.locator("#save").click(),"updated.json"));
  await edit(item.id); await ready();
  await field("title").fill("Keep this draft"); await ready();
  // Simulate an earlier file selection finishing while the studio is open.
  await page.locator('[data-id="'+item.id+'"] [data-upfile]').setInputFiles(join(out,"normal.png"));
  await page.waitForFunction(id=>!byId(id).studio,item.id);
  const replacement = await page.evaluate(id=>byId(id).fields.image,item.id);
  assert.notEqual(replacement,updated.nodes.at(-1).fields.image);
  await button("Update card").click();
  assert.match(await status(),/picture changed/);
  assert.equal(await field("title").inputValue(),"Keep this draft");
  assert.equal(await page.evaluate(id=>byId(id).fields.image,item.id),replacement);
  await exit();
  await page.locator("#loadfile").setInputFiles(join(out,"updated.json"));
  await page.waitForFunction(id=>byId(id)?.studio?.settings.title==="Updated locally",item.id);
  console.log("✓ Lettering, composition, reformatting, inks, pen, pencil, undo, private backup and safe updates");

  // Use that new card as the camera subject, play and scrub, then encode for real.
  await runStudio(item.id); await tab("camera").click(); await ready();
  await field("object").selectOption("book");
  const house = await still();
  await field("room").selectOption("hamburg_canal");
  assert.notEqual(await still(), house);
  await field("mix").fill("0");
  assert.equal(await still(), house);
  await field("room").selectOption("thatch_chapel");
  await field("mix").fill("80");
  const first = await still();
  assert.notEqual(first,house);
  await button("Play preview").click();
  await page.waitForFunction(()=>Number(document.querySelector(".is-strip input").value)>60);
  await modal.locator(".is-strip input").press("End");
  assert.notEqual(first,await still());
  await shot("camera");
  const movie = await capture(()=>button("Save MP4").click(),"product.mp4");
  assert.equal(movie.subarray(4,8).toString(),"ftyp");
  await ready(); await button("Add video card").click();
  await modal.waitFor({state:"detached"});
  const movieCard = await page.evaluate(()=>serializeGraph().nodes.at(-1));
  assert.equal(movieCard.type,"vupload");
  assert.equal(movieCard.fields.video,"data:video/mp4;base64,"+movie.toString("base64"));
  assert.equal(movieCard.studio.source,item.id);
  assert.equal(movieCard.studio.settings.room,"thatch_chapel");
  const video = page.locator('[data-id="'+movieCard.id+'"] video');
  await page.waitForFunction(v=>v.readyState>=1,await video.elementHandle());
  assert.deepEqual(await video.evaluate(v=>[v.videoWidth,v.videoHeight]),[768,768]);
  await shot("video-card");
  console.log("✓ Poster → Camera → playable H.264 MP4 and ordinary Video input");

  // Animate the pressure, two measured pencil profiles and the poster backing.
  // Reconstruct from the original source so no fully drawn ink sits underneath.
  const posterCard = await page.evaluate(id=>serializeGraph().nodes.find(n=>n.id===id),item.id);
  await clickCard(item.id,"data-studio-motion"); await ready();
  assert.equal(await field("design").inputValue(),"marks");
  const finalPoster = await still();
  const difference = await page.evaluate(async original=>{
    const image = new Image();
    image.src = original; await image.decode();
    const canvas = document.querySelector("#image-studio .is-stage canvas");
    const copy = Object.assign(document.createElement("canvas"),{width:image.width,height:image.height});
    copy.getContext("2d").drawImage(image,0,0);
    const read = c => c.getContext("2d").getImageData(0,0,c.width,c.height).data;
    const a = read(canvas), b = read(copy);
    if (a.length!==b.length) return Infinity;
    return a.reduce((sum,v,i)=>sum+Math.abs(v-b[i]),0) / a.length;
  },posterCard.fields.image);
  assert.ok(difference<.08,"mean poster channel difference "+difference);
  const savePaths = async file=>JSON.parse(await capture(()=>button("Save paths").click(),file));
  const pressure = await savePaths("poster-paths.json");
  assert.equal(pressure.paths.length,3);
  assert.deepEqual(pressure.styles.map(s=>s.kind),["line","line","pen"]);
  assert.ok(pressure.styles[2].profile.length > 2);
  const inkSVG = await capture(()=>button("Save SVG").click(),"poster-paths.svg");
  assert.ok(!inkSVG.includes(Buffer.from("Updated locally")) && !inkSVG.includes(Buffer.from("data:image")));
  const standalone = await context.newPage();
  await standalone.goto(pathToFileURL(join(out,"poster-paths.svg")).href);
  const [empty,complete] = await standalone.evaluate(()=>{
    const svg = document.documentElement;
    svg.pauseAnimations();
    const paths = [...svg.querySelectorAll("path")];
    return [0,5].map(t=>{
      svg.setCurrentTime(t);
      return [parseFloat(getComputedStyle(paths[0]).strokeDashoffset),getComputedStyle(paths.at(-1)).visibility];
    });
  });
  assert.deepEqual(empty,[1,"hidden"]);
  assert.deepEqual(complete,[0,"visible"]);
  await standalone.close();
  const scrub = value => modal.locator(".is-strip input").fill(String(value));
  await scrub(0);
  assert.notEqual(await still(),finalPoster);
  await scrub(1000);
  assert.equal(await still(),finalPoster);
  await field("duration").fill("1.25");
  await button("Model timing").click();
  await scrub(450);
  await shot("draw-on-poster");
  const learnedPoster = await still();
  await button("Even speed").click();
  assert.notEqual(await still(),learnedPoster);
  const uniform = await savePaths("even-paths.json");
  assert.equal(uniform.timing.duration,1.25);
  assert.equal(uniform.timing.strength,0);
  assert.deepEqual(uniform.paths,pressure.paths);
  assert.deepEqual(uniform.styles,pressure.styles);
  assert.ok(uniform.strokes.every((s,i)=>!i || s.start===uniform.strokes[i-1].end));
  await button("Learned timing").click();
  assert.equal(await still(),learnedPoster);
  await button("Next take").click();
  const changedPoster = await savePaths("clock-paths.json");
  assert.notDeepEqual(changedPoster.strokes,uniform.strokes);
  assert.equal(changedPoster.strokes.at(-1).end,1.25);
  assert.deepEqual(changedPoster.paths,pressure.paths);
  await scrub(1000);
  assert.equal(await still(),finalPoster);

  // Save a real movie, add an editable card and recover it through Load.
  const drawVideo = await capture(()=>button("Save MP4").click(),"draw-on.mp4");
  assert.equal(drawVideo.subarray(4,8).toString(),"ftyp");
  await ready(); await button("Add video card").click();
  await modal.waitFor({state:"detached"});
  const drawing = await page.evaluate(()=>serializeGraph().nodes.at(-1));
  assert.equal(drawing.type,"vupload");
  assert.equal(drawing.studio.mode,"drawon");
  assert.equal(drawing.studio.source,item.studio.source);
  assert.equal(drawing.fields.video,"data:video/mp4;base64,"+drawVideo.toString("base64"));
  assert.deepEqual(drawing.studio.settings.paths,pressure.paths);
  assert.ok(await page.evaluate(()=>!JSON.stringify(shareableGraph()).includes("Updated locally")));
  await capture(()=>page.locator("#save").click(),"drawing-workflow.json");
  await page.keyboard.press("Control+z");
  await page.waitForFunction(id=>!byId(id),drawing.id);
  await page.locator("#loadfile").setInputFiles(join(out,"drawing-workflow.json"));
  await page.waitForFunction(id=>byId(id)?.studio?.mode==="drawon",drawing.id);
  await edit(drawing.id); await ready();
  assert.equal(await field("duration").inputValue(),"1.25");
  assert.equal(await still(),finalPoster);

  // Exercise original examples, editable stroke order and imported JSON / SVG.
  for (const name of ["sun","cloud","flower","star","arrow"]) {
    await field("design").selectOption(name);
    await scrub(450); const middle = await still(); await scrub(1000);
    assert.notEqual(await still(),middle,name);
    if (name==="star") await shot("draw-on");
  }
  await field("design").selectOption("empty");
  assert.ok(await button("Save MP4").isDisabled());
  await stroke([[.1,.25],[.3,.2],[.45,.47],[.58,.2]]);
  await stroke([[.7,.25]]);
  const beforeMove = await savePaths("ink.json");
  assert.ok(beforeMove.strokes[1].dot);
  await button("Move").click(); await button("Earlier").click();
  assert.equal(await field("path").inputValue(),"0");
  await field("ink").fill("#a12344");
  const reordered = await savePaths("reorder.json");
  assert.deepEqual(reordered.paths[0],beforeMove.paths[1]);
  assert.equal(reordered.styles[0].color,"#a12344");
  await stroke([[.7,.25],[.76,.37]]);
  const moved = await savePaths("move.json");
  assert.notDeepEqual(moved.paths[0],beforeMove.paths[1]);
  await button("Remove").click(); await button("Undo").click();
  await button("Redo").click();
  assert.equal(await field("path").locator("option").count(),1);
  const uploadPaths = modal.locator('input[accept*=".json"]');
  await uploadPaths.setInputFiles(join(out,"poster-paths.svg"));
  await page.waitForFunction(()=>document.querySelector('[data-setting="path"]').options.length===3);
  const imported = await savePaths("imported.json");
  assert.deepEqual(imported.paths,pressure.paths);
  assert.deepEqual(imported.styles,pressure.styles);
  await uploadPaths.setInputFiles(join(out,"ink.json"));
  await page.waitForFunction(()=>document.querySelector('[data-setting="path"]').options.length===2);
  const shapes = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200"><g transform="translate(20 40)"><polyline points="0,0 50,20 100,0" stroke="#c12345"/><path d="M30 70 Q 70 110 150 70"/><circle cx="200" cy="80" r="20"/></g></svg>';
  await uploadPaths.setInputFiles({name:"motion.svg",mimeType:"image/svg+xml",buffer:Buffer.from(shapes)});
  await page.waitForFunction(()=>document.querySelector('[data-setting="path"]').options.length===3);
  const converted = await savePaths("shape-import.json");
  assert.deepEqual(converted.paths[0],[[20,40],[70,60],[120,40]]);
  assert.equal(converted.styles[0].color,"#c12345");
  await uploadPaths.setInputFiles({name:"broken.json",mimeType:"application/json",buffer:Buffer.from("[[]]")});
  await modal.getByText("Use up to 64 ordered strokes",{exact:false}).waitFor();
  assert.equal(await field("path").locator("option").count(),3);
  await field("design").selectOption("cloud");
  await field("duration").fill("1.5");
  await button("Update card").click();
  await modal.waitFor({state:"detached"});
  assert.equal(await page.evaluate(id=>byId(id).studio.settings.design,drawing.id),"cloud");
  console.log("✓ Poster ink → draw-on, comparison, JSON/SVG, duration, stroke edits, MP4, privacy and reopening");

  // A blank Video input can become a drawing without a picture or upload.
  await page.goto(origin+"/draw");
  await clickCard("n1","data-studio-paper"); await ready();
  assert.equal(await field("design").inputValue(),"sun");
  await field("seed").fill("2147483647");
  await field("seed").press("Tab");
  await field("strength").fill("42");
  await field("variation").fill("59");
  await field("pauseScale").fill("94");
  await field("duration").fill("1.75");
  const fractional = await savePaths("fractional.json");
  assert.match(await modal.locator(".is-strip output").innerText(),/1\.75 s/);
  assert.deepEqual(fractional.timing,{seed:2147483647,duration:1.75,variation:.59,pauseScale:.94,strength:.42});
  await button("Even speed").click();
  await button("Learned timing").click();
  assert.equal(await field("strength").inputValue(),"42");
  await shot("paper");
  const directory = process.env.NANOODLE_DRAWON_IMPORT_DIR;
  const imports = directory ? ["draw-on.svg","draw-on.json"] : ["poster-paths.svg","fractional.json"];
  let importedData;
  for(const file of imports) {
    const fromSvg = file.endsWith(".svg");
    const bytes = await readFile(join(directory || out,file));
    const input = JSON.parse(fromSvg ? bytes.toString().match(/<metadata id="nanoodle-paths">([^<]+)<\/metadata>/)[1] : bytes.toString());
    await uploadPaths.setInputFiles({name:file,mimeType:fromSvg ? "image/svg+xml" : "application/json",buffer:bytes});
    await page.waitForFunction(({count,seed})=>document.querySelector('[data-setting="path"]').options.length===count &&
      document.querySelector('[data-setting="seed"]').value===String(seed),{count:input.paths.length,seed:input.timing.seed},{timeout:10000});
    if (input.timing.strength) {
      await button("Even speed").click();
      await button("Learned timing").click();
    }
    const copy = await savePaths(file + "-imported.json");
    for (const key of ["paths","styles","strokes","timing","viewBox"]) assert.deepEqual(copy[key],input[key],file+" "+key);
    importedData = copy;
  }
  await button("Use video").click();
  await modal.waitFor({state:"detached"});
  const sheet = await page.evaluate(()=>serializeGraph());
  assert.equal(sheet.nodes.length,1);
  assert.equal(sheet.nodes[0].studio.paper,true);
  assert.equal(sheet.nodes[0].studio.mode,"drawon");
  assert.deepEqual(sheet.nodes[0].studio.settings.recording,importedData.strokes);
  assert.ok(sheet.nodes[0].fields.video.startsWith("data:video/mp4;base64,"));
  assert.ok(await page.evaluate(()=>!JSON.stringify(shareableGraph()).includes("studio")));
  await capture(()=>page.locator("#save").click(),"paper-workflow.json");
  await page.keyboard.press("Control+z");
  await page.waitForFunction(()=>!byId("n1").fields.video);
  await page.locator("#loadfile").setInputFiles(join(out,"paper-workflow.json"));
  await page.waitForFunction(()=>byId("n1")?.studio?.paper===true);
  await edit("n1"); await ready();
  const reopened = await savePaths("reopened.json");
  assert.deepEqual(reopened,importedData);
  await exit();
  console.log("✓ Blank Video input, precise fractional timing, standalone SVG, JSON and SVG round-trip and editable reload");

  // Send the ordinary generated card through the production app packer. Local
  // pixels and studio notes must stay private. The downloaded file must accept
  // a replacement PNG and run the connected Lettering step offline.
  const graph = {v:1,nodes:[
    {...fresh,id:"cloth",name:"Material",studio:item.studio},
    {id:"letters",type:"lettering",x:600,y:100,fields:{text:"Canyon",font:"rounded",finish:"inlay"}}
  ],links:[{id:"edge",from:{node:"cloth",port:"image"},to:{node:"letters",port:"material"}}]};
  await page.goto(origin+"/play#g="+gzipSync(JSON.stringify(graph)).toString("base64url"));
  await page.frameLocator("#appframe").locator("#app-run").waitFor();
  const html = await capture(()=>page.locator("#export").click(),"app.html");
  assert.ok(!html.includes(Buffer.from(privateTitle)) && !html.includes(Buffer.from(fresh.fields.image.slice(40,200))));
  await context.setOffline(true);
  await page.goto(pathToFileURL(join(out,"app.html")).href);
  await page.locator('input[type="file"][accept*="image"]').first().setInputFiles(join(out,"normal.png"));
  await page.locator(".file-prev img").first().waitFor();
  await page.locator("#app-run").click();
  await page.locator('.card.nd-latest[data-node="letters"] img').first().waitFor();
  console.log("✓ App export strips private settings and inputs, accepts the PNG and runs offline");

  // A video carrying an editable drawing must receive the same treatment.
  // Load the exported MP4 as a new user of the app and extract its last frame.
  await context.setOffline(false);
  const motionGraph = {v:1,nodes:[
    {...drawing,id:"animation",name:"Drawing"},
    {id:"frames",type:"vframes",x:600,y:100,fields:{frames:1,dir:"end"}}
  ],links:[{id:"edge",from:{node:"animation",port:"video"},to:{node:"frames",port:"video"}}]};
  await page.goto(origin+"/play#g="+gzipSync(JSON.stringify(motionGraph)).toString("base64url"));
  await page.frameLocator("#appframe").locator("#app-run").waitFor();
  const videoApp = await capture(()=>page.locator("#export").click(),"app-motion.html");
  for (const privateValue of ["Updated locally", drawing.fields.video.slice(80,280),
    JSON.stringify(drawing.studio.settings.paths[0]).slice(0,100)])
    assert.ok(!videoApp.includes(Buffer.from(privateValue)));
  await context.setOffline(true);
  await page.goto(pathToFileURL(join(out,"app-motion.html")).href);
  await page.locator('input[type="file"][accept*="video"]').first().setInputFiles(join(out,"draw-on.mp4"));
  await page.locator(".file-prev video").first().waitFor({timeout:15000});
  await page.locator("#app-run").click();
  const extracted = page.locator(".card.nd-latest img").first();
  await extracted.waitFor({timeout:15000});
  await extracted.evaluate(image=>image.decode());
  assert.deepEqual(await extracted.evaluate(img=>[img.naturalWidth,img.naturalHeight]),[810,1440]);
  console.log("✓ Offline Video → frames app strips the drawing and extracts a native MP4 frame");

  // A narrow screen with longer translated labels must keep the controls
  // usable. Use a small crop of the same generated tile for this layout check.
  const png = await page.evaluate(({rgb,width,height})=>{
    const c = Object.assign(document.createElement("canvas"),{width,height}), g = c.getContext("2d");
    const bytes = atob(rgb), image = g.createImageData(width,height);
    for(let i=0; i<width*height; i++)
      image.data.set([bytes.charCodeAt(i*3),bytes.charCodeAt(i*3+1),bytes.charCodeAt(i*3+2),255],i*4);
    g.putImageData(image,0,0);
    return c.toDataURL();
  },JSON.parse(await readFile(new URL("./studio/brick.json",import.meta.url))));
  await context.setOffline(false);
  await page.addInitScript(() => { if (self === top) localStorage.setItem("noodle_lang","de"); });
  const small = {v:1,nodes:[{id:"s",type:"upload",x:35,y:20,w:310,fields:{image:png}}],links:[]};
  await page.setViewportSize({width:390,height:844});
  await page.goto(origin+"/editor#g="+gzipSync(JSON.stringify(small)).toString("base64url"));
  await runStudio("s");
  for(const mode of ["light","poster","drawon","camera"]){
    if (mode!=="light") await tab(mode).click();
    await ready();
    if (mode==="light" || mode==="camera") await field("room").selectOption("industrial_wooden_attic");
    assert.equal(await modal.locator("h2").innerText(),"Bildstudio");
    for(const [width,height] of [[390,844],[320,600],[667,375]]){
      await page.setViewportSize({width,height});
      const overflow = await modal.evaluate(el => {
        const parts = [el,...el.querySelectorAll(".is-panel,.is-row,.is-actions,button")];
        return parts.filter(item=>item.scrollWidth>item.clientWidth+1).map(item=>item.textContent.slice(0,45));
      });
      assert.deepEqual(overflow,[],mode+" at "+width+" pixels");
      if(width===390) await shot("phone-"+mode);
    }
  }
  await exit();
  assert.deepEqual(problems,[]);
  console.log("✓ All four tools fit German phone and landscape layouts");
  await page.setViewportSize({width:1240,height:860});
  await page.goto(origin+"/draw-on");
  await clickCard("n2","data-studio-motion"); await ready();
  assert.equal(await field("design").inputValue(),"marks");
  assert.equal(await field("path").locator("option").count(),14);
  await shot("daybreak");
  await exit();
  console.log("✓ Daybreak opens 14 editable strokes from the native draw-on sample");
  await page.goto(origin+"/editor#g="+gzipSync(JSON.stringify(small)).toString("base64url"));
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.setViewportSize({width:390,height:844});
  await runStudio("s"); await ready();
  assert.match(await status(),/64 × 48/);
  await field("room").selectOption("de_balie"); await painted();
  assert.equal(await modal.locator(".is-room-source a").count(),1);
  await tab("drawon").click(); await ready();
  await field("design").selectOption("flower");
  await modal.locator(".is-strip input").fill("550");
  assert.equal(await field("design").inputValue(),"flower");
  await exit();
  assert.deepEqual(problems,[]);
  console.log("✓ A new map worker renders from the service worker cache while offline");
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0];
  if (artifacts && page) await page.screenshot({ path:join(out,"failure.png"), timeout:5000 }).catch(()=>{});
  throw error;
} finally {
  await browser?.close();
  server.close();
  if (!artifacts) await rm(out,{recursive:true,force:true});
}

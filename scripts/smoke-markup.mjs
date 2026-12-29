#!/usr/bin/env node
// Exercise real editor controls, uploads, downloads and the selected-result
// path. Use a locally rendered still for the gallery. Never invoke a provider.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { localEditor } from "./studio-preview.mjs";

const playwright = await import(process.env.PLAYWRIGHT_MODULE || "playwright-core");
const engine = process.env.NANOODLE_TEST_BROWSER || "chromium";
assert.ok(["chromium","webkit","firefox"].includes(engine));
const artifacts = process.env.NANOODLE_SMOKE_ARTIFACTS;
const out = artifacts ? resolve(artifacts,"markup") : await mkdtemp(join(tmpdir(),"markup-"));
await mkdir(out,{recursive:true});
const { origin, server } = await localEditor();
let browser;
try {
  browser = await playwright[engine].launch(engine === "chromium" ? {
    headless:true, executablePath:process.env.NANOODLE_CHROMIUM || undefined,
    args:["--disable-background-networking","--disable-dev-shm-usage","--enable-unsafe-swiftshader",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"]
  } : {headless:true});
  const context = await browser.newContext({locale:"en-US",viewport:{width:1320,height:890},serviceWorkers:"block"});
  const problems = [], ink = [];
  await context.route("**/*",route=>{
    const r = route.request(), u = new URL(r.url());
    if (r.method() !== "GET") problems.push("Unexpected "+r.method()+" to "+u.origin);
    if (u.origin !== origin || r.method() !== "GET") return route.abort();
    if (/\/markup\/.*\.json$/.test(u.pathname)) ink.push(u.pathname);
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on("pageerror",e=>problems.push(e.message));
  page.on("dialog",async d=>{ problems.push(d.message()); await d.dismiss(); });
  const image = name => join(out,name+".png");
  const shot = name => artifacts ? page.screenshot({path:image(name)}) : null;
  const card = id => page.locator('[data-id="'+id+'"]');
  const modal = page.locator("#image-studio");
  const canvas = modal.locator(".is-stage canvas");
  const b = name => modal.getByRole("button",{name,exact:true});
  const status = modal.locator(".is-status");
  const note = modal.locator('[data-setting="mark-note"]');
  const instructions = modal.locator('[data-setting="instructions"]');
  const close = async () => { await page.keyboard.press("Escape"); await modal.waitFor({state:"detached"}); };
  const apply = async name => { await b(name).click(); await modal.waitFor({state:"detached"}); };
  const graph = () => page.evaluate(()=>serializeGraph());
  const mark = async (id,edit=false) => {
    const node = card(id).locator(edit ? "[data-studio-edit]" : "[data-markup]");
    await node.waitFor();
    const r = await node.boundingBox();
    if (r.x < 0 || r.x+r.width > 1320 || r.y < 80 || r.y+r.height > 800) await page.keyboard.press("f");
    await node.click();
    await b("For a person").waitFor();
  };
  const point = async (x,y,x2,y2) => {
    const r = await canvas.boundingBox();
    const move = (x,y) => page.mouse.move(r.x+r.width*x,r.y+r.height*y,{steps:4});
    await move(x,y);
    await page.mouse.down();
    if (x2 !== undefined) await move(x2,y2);
    await page.mouse.up();
  };
  const capture = async (button,file) => {
    const [download] = await Promise.all([page.waitForEvent("download"),button.click()]);
    await download.saveAs(file);
    return readFile(file);
  };

  await page.goto(origin+"/draw-on");
  await card("n2").locator("[data-studio-motion]").waitFor();
  const target = await card("n2").locator("[data-studio-motion]").boundingBox();
  await page.screenshot({path:image("workflow")});
  const x = (target.x+target.width*.5)/1320, y = (target.y+target.height*.5)/890;
  await page.goto(origin+"/studio");
  await card("n1").locator("[data-upfile]").setInputFiles(image("workflow"));
  await page.waitForFunction(()=>byId("n1")?.fields.image && !byId("n1").fields.texture);
  const before = await graph();
  const original = before.nodes[0].fields.image;
  await mark("n1");
  assert.ok(await b("Add image card").isDisabled());
  await point(x,y);
  const quick = await capture(b("Save PNG"),image("quick"));
  assert.equal(quick.readUInt32BE(16),1320);
  assert.equal(quick.readUInt32BE(20),890);
  await canvas.press("ArrowRight");
  await b("Undo").click();
  await b("Redo").click();
  const caption = "Animate the strokes on this card. <b>Local note</b>";
  await note.fill(caption);
  await b("Preview").click();
  await shot("review");
  const sheet = await capture(b("Save PNG"),image("review-sheet"));
  assert.ok(sheet.readUInt32BE(20)>890);
  await b("Focus on marks").click();
  await shot("focused");
  const cropped = await capture(b("Save PNG"),image("detail"));
  assert.equal(cropped.readUInt32BE(16),1080);
  assert.equal(ink.length,0);
  await b("Edit marks").click();
  await b("Sketch ink").click();
  await page.waitForFunction(()=>!document.querySelector(".is-actions button").disabled);
  assert.equal(ink.length,3);
  await apply("Add image card");
  const saved = await graph(), item = saved.nodes.at(-1);
  assert.equal(saved.nodes.length,before.nodes.length+1);
  assert.deepEqual(saved.links,before.links);
  assert.equal(saved.nodes[0].fields.image,original);
  assert.equal(item.type,"upload");
  assert.equal(item.studio.source,"n1");
  assert.equal(item.studio.settings.marks[0].note,caption);
  assert.doesNotMatch(JSON.stringify(await page.evaluate(()=>shareableGraph())),/Local note|studio":|data:image\//);
  const file = join(out,"local-backup.json");
  await capture(page.locator("#save"),file);
  await page.keyboard.press("Control+z");
  await page.waitForFunction(id=>!byId(id),item.id);
  await page.locator("#loadfile").setInputFiles(file);
  await page.waitForFunction(id=>byId(id)?.studio?.mode==="markup",item.id);
  await mark(item.id,true);
  assert.equal(await note.inputValue(),caption);
  await note.fill("Edit this animation.");
  await apply("Update card");
  assert.equal((await graph()).nodes.at(-1).studio.settings.marks[0].note,"Edit this animation.");
  await card(item.id).locator("[data-studio]").click();
  await modal.waitFor();
  assert.equal(await modal.locator('[data-mode="markup"]').count(),0);
  await close();
  console.log("✓ Screenshot → arrow, note, focus, sketch, private backup, update and protected flattened output");

  await mark("n1");
  await b("For a model").click();
  const include = b("Include the numbered guide as image 2");
  assert.equal(await include.getAttribute("aria-pressed"),"false");
  await point(.36,.41,.49,.61);
  assert.ok(await b("Add edit draft").isDisabled());
  await note.fill("Make the paper light blue.");
  await point(.61,.6);
  await b("Keep as is").click();
  await note.fill("Preserve the sun.");
  assert.match(await instructions.inputValue(),/1\. Change · area centered/);
  assert.match(await instructions.inputValue(),/2\. Keep · point/);
  assert.doesNotMatch(await instructions.inputValue(),/Image 2|guide/);
  const count = saved.nodes.length;
  await apply("Add edit draft");
  const plain = await graph();
  assert.deepEqual(plain.nodes.slice(count).map(n=>n.type),["upload","text","edit"]);
  assert.deepEqual(plain.links.slice(saved.links.length).map(l=>l.to.port),["image","prompt"]);
  assert.doesNotMatch(plain.nodes.at(-2).fields.text,/Image 2|guide/);
  assert.equal(plain.nodes.at(-1).fields.model,"nano-banana-edit");
  await shot("source-only");
  await page.keyboard.press("Control+z");
  await page.waitForFunction(n=>graph.nodes.length===n,count);
  await page.keyboard.press("Control+Shift+z");
  await page.waitForFunction(n=>graph.nodes.length===n+3,count);
  await mark(plain.nodes[count].id,true);
  assert.equal(await include.getAttribute("aria-pressed"),"false");
  await include.click();
  assert.match(await instructions.inputValue(),/Image 2 is a matching location guide only/);
  assert.match(await modal.locator("footer").innerText(),/Shared links include the instructions/);
  await shot("guide");
  await apply("Add edit draft");
  const both = await graph();
  const [clean,guide,text,edit] = both.nodes.slice(-4);
  assert.equal(both.nodes.length,count+7);
  assert.equal(plain.nodes[count].fields.image,clean.fields.image);
  assert.notEqual(clean.fields.image,guide.fields.image);
  assert.equal(guide.studio.source,clean.id);
  assert.match(text.fields.text,/Image 2.+location guide/);
  assert.ok(text.sizes.text > 84 && text.x + text.w < edit.x);
  assert.equal(await card(text.id).locator('textarea[data-f="text"]').evaluate(el => el.scrollHeight - el.clientHeight), 0);
  assert.deepEqual(both.links.slice(-3).map(l=>[l.from.node,l.from.port,l.to.node,l.to.port]),
    [[clean.id,"image",edit.id,"image"],[guide.id,"image",edit.id,"image2"],[text.id,"text",edit.id,"prompt"]]);
  assert.deepEqual(both.links.slice(0,-3),plain.links);
  const shared = JSON.stringify(await page.evaluate(()=>shareableGraph()));
  assert.doesNotMatch(shared,/data:image\/|"studio":|Edit this animation/);
  assert.match(shared,/Preserve the sun/);
  await shot("wired");
  await mark(guide.id,true);
  assert.equal(await include.getAttribute("aria-pressed"),"true");
  await b("For a person").click();
  assert.ok(await b("Update card").isHidden());
  await close();
  await page.keyboard.press("Control+z");
  await page.waitForFunction(n=>graph.nodes.length===n+3,count);
  assert.deepEqual((await graph()).links,plain.links);
  console.log("✓ Clean-only and two-reference drafts, separate prompt, correct ports, disclosure and single-step undo");

  // Exercise the real picker with two same-size local variants and no generation.
  await page.goto(origin+"/draw-on");
  await card("n2").locator("[data-studio-motion]").waitFor();
  const second = await page.evaluate(()=>{
    const n = addNode("image",850,30);
    const images = [byId("n1").fields.image,byId("n2").fields.image];
    n.out = {images,image:images[0]};
    showResult(n);
    return { id:n.id, image:images[1] };
  });
  await page.keyboard.press("f");
  const variant = i => card(second.id).locator('[data-vi="'+i+'"]');
  await variant(1).click();
  await mark(second.id);
  await point(.53,.52);
  await note.fill("Selected sunrise");
  await apply("Add image card");
  const marked = (await graph()).nodes.at(-1);
  assert.equal(marked.studio.source,second.id);
  await page.keyboard.press("f");
  await variant(0).click();
  await card(marked.id).locator("[data-studio-edit]").click();
  await page.waitForFunction(()=>document.querySelector(".is-status")?.textContent.includes("original picture"));
  assert.ok(await b("Update card").isDisabled());
  await close();
  await variant(1).click();
  await mark(marked.id,true);
  assert.equal(await note.inputValue(),"Selected sunrise");
  await b("For a model").click();
  await apply("Add edit draft");
  const chosen = (await graph()).nodes.at(-3);
  const rendered = await page.evaluate(async url=>{
    const img = new Image(); img.src = url; await img.decode();
    const c = Object.assign(document.createElement("canvas"),{width:img.naturalWidth,height:img.naturalHeight});
    c.getContext("2d").drawImage(img,0,0);
    return c.toDataURL();
  },second.image);
  assert.equal(chosen.fields.image,rendered);
  assert.equal(ink.length,3);
  console.log("✓ Selected result, same-size mismatch, restored original and clean draft pixels. No paid runs.");

  // Chromium's isolated headless clipboard. Paste the screenshot as a new
  // input, then paste back the PNG copied from the local detail preview.
  if (engine === "chromium") {
    await context.grantPermissions(["clipboard-write"], {origin});
    await page.goto(origin+"/draw");
    await card("n1").locator("[data-studio-paper]").waitFor();
    const paste = async () => {
      const old = await page.evaluate(()=>graph.nodes.length);
      await page.keyboard.press("Control+v");
      await page.waitForFunction(count=>graph.nodes.length===count+1 && graph.nodes.at(-1).fields.image,old);
      return (await graph()).nodes.at(-1);
    };
    await page.evaluate(async url=>{
      const bytes = Uint8Array.from(atob(url.split(",")[1]), c => c.charCodeAt(0));
      const blob = new Blob([bytes], {type:"image/png"});
      await navigator.clipboard.write([new ClipboardItem({"image/png":blob})]);
    },"data:image/png;base64,"+(await readFile(image("workflow"))).toString("base64"));
    const pasted = await paste();
    assert.equal(pasted.type,"upload");
    await mark(pasted.id);
    assert.deepEqual(await canvas.evaluate(c=>[c.width,c.height]),[1320,890]);
    await point(x,y);
    await note.fill("Animate the strokes here.");
    await b("Focus on marks").click();
    const previewSize = await canvas.evaluate(c=>[c.width,c.height]);
    await b("Copy image").click();
    await page.waitForFunction(()=>document.querySelector(".is-status").textContent.includes("Image copied"));
    await close();
    assert.equal((await graph()).nodes.length,2);
    const copy = await paste();
    assert.notEqual(copy.fields.image,pasted.fields.image);
    assert.deepEqual(await page.evaluate(async url=>{
      // The card can display a 1024 px thumbnail. Inspect the same local
      // full-resolution pixels that Studio and the model runner will read.
      const img = new Image(); img.src = await fullPicture(url); await img.decode();
      return [img.naturalWidth,img.naturalHeight];
    },copy.fields.image),previewSize);
    console.log("✓ Clipboard paste → Mark up → Copy image → fresh Image input at preview dimensions");
  }
  assert.deepEqual(problems,[]);
} finally {
  await browser?.close();
  server.close();
  if (!artifacts) await rm(out,{recursive:true,force:true});
}

// Use the three-step greeting shape. No models, network services or keys.
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const first = "\nFirst line";
const last = "Second line";
const cases = ["\n\nNotes <draft> & \"final\"\n", "", " ", "\\n\\n"];
const replacement = "\n\nParagraph two\n";

function joinGraph(){
  const nodes = [
    { id:"a", type:"text", name:"Opening", x:30, y:40, fields:{text:first} },
    { id:"b", type:"text", name:"Ending", x:30, y:400, fields:{text:last} },
  ];
  const links = [];
  for(const [i,sep] of cases.entries()){
    const id = "join"+i;
    nodes.push({ id, type:"join", name:"Combine "+i, x:420, y:40+i*540, fields:{sep} });
    for(const port of ["a","b"]) links.push({ id:id+port, from:{node:port,port:"text"}, to:{node:id,port} });
  }
  return {v:1, nodes, links};
}

const output = sep => first + sep.replace(/\\n/g,"\n") + last;
async function checkApp(app){
  assert.equal(await app.getByLabel("Opening").inputValue(), first);
  const controls = app.getByLabel("Separator between the two texts");
  await controls.first().waitFor({ state:"attached" });
  assert.deepEqual(await controls.evaluateAll(els=>els.map(el=>el.value)),cases);
  const run = async values=>{
    await app.locator("#app-run").click();
    await app.locator("#app-run:not(.stop)").waitFor();
    for(const [i,sep] of values.entries()){
      const card=app.locator(`.card.nd-latest[data-node="join${i}"] .text`);
      assert.equal(await card.textContent(),output(sep),"app output "+i);
    }
  };
  await run(cases);
  await app.locator("details.opt > summary").click();
  await controls.first().fill(replacement);
  await controls.nth(2).fill("");
  await run([replacement,"","",cases[3]]);
}

export async function verifyJoin(browser,{origin}){
  const context = await browser.newContext({locale:"en-US"});
  const offline = await browser.newContext({locale:"en-US", offline:true});
  const dir = await mkdtemp(join(tmpdir(),"nanoodle-join-"));
  const errors = [];
  try {
    for(const ctx of [context,offline]){
      await ctx.addInitScript(()=>{ delete Navigator.prototype.serviceWorker; });
      ctx.on("page",page=>page.on("pageerror",err=>errors.push(err.message)));
    }
    await context.route("**/*",route=>{
      const req=route.request();
      if(req.method()!=="GET") errors.push(req.method());
      if(new URL(req.url()).origin!==origin || req.method()!=="GET") return route.abort();
      return route.continue();
    });
    const link="#g="+gzipSync(JSON.stringify(joinGraph())).toString("base64url");
    const page=await context.newPage();
    await page.goto(origin+"/"+link,{waitUntil:"domcontentloaded"});
    const boxes=page.locator("textarea[data-f=sep]");
    await boxes.first().waitFor({state:"attached"});
    assert.deepEqual(await boxes.evaluateAll(els=>els.map(el=>el.value)),cases);
    assert.equal(await page.locator('[data-id="a"] textarea[data-f="text"]').inputValue(),first);
    await boxes.first().fill(replacement);
    const result=await page.evaluate(async ()=>{
      await runGroup(["join0"]);
      return { text:byId("join0").out.text, sep:serializeGraph().nodes.find(n=>n.id==="join0").fields.sep };
    });
    assert.deepEqual(result,{text:output(replacement),sep:replacement});
    // The separator is also a text input socket. Disconnecting a source
    // restores the edited separator without dropping any blank lines.
    const wired=await page.evaluate(async ()=>{
      const source=addNode("text",30,740);
      source.fields.text=" | ";
      connect(source.id,"text","join0","sep");
      const box=byId("join0").el.querySelector("textarea[data-f=sep]");
      const hidden=box.disabled && box.hidden;
      await runGroup(["join0"]);
      const text=byId("join0").out.text;
      removeLink(graph.links.find(l=>l.to.port==="sep").id);
      return {hidden,text,restored:!box.disabled && !box.hidden && box.value};
    });
    assert.deepEqual(wired,{hidden:true,text:output(" | "),restored:replacement});
    await page.goto(origin+"/play"+link,{waitUntil:"domcontentloaded"});
    const app=page.frameLocator("#appframe");
    await app.locator("#app-run").waitFor();
    const [download]=await Promise.all([page.waitForEvent("download"),page.locator("#export").click()]);
    const file=join(dir,"join.html");
    await download.saveAs(file);
    await checkApp(app);
    const copy=await offline.newPage();
    await copy.goto(pathToFileURL(file).href);
    await checkApp(copy);
    assert.deepEqual(errors,[]);
    console.log("✓ editor, player and offline export preserve empty separators and leading line breaks");
  } finally {
    await Promise.all([context.close(),offline.close()]);
    await rm(dir,{recursive:true,force:true});
  }
}

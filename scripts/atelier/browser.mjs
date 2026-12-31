// Verify the site against its real examples policy, then an optional offline pack.
// Only the simulated origin can serve assets. No requests reach a provider.
import assert from "node:assert/strict";
import { resolve, extname, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdir, readFile } from "node:fs/promises";

const root = resolve(import.meta.dirname, "../.."), origin = "https://nanoodle.invalid";
const dir = resolve(process.env.SHOTS || "atelier-shots");
await mkdir(dir,{recursive:true});
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const errors = [], offline = process.argv[2] && resolve(process.argv[2]);
const mime = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".svg":"image/svg+xml", ".ico":"image/x-icon", ".webp":"image/webp", ".glb":"model/gltf-binary", ".json":"application/json", ".woff2":"font/woff2" };
const policy = (await readFile(resolve(root,"_headers"),"utf8")).split("/examples/*\n")[1].split("\n")[0].split("Policy: ")[1];
assert(policy);
const browser = await chromium.launch({executablePath:process.env.NANOODLE_CHROME || undefined,
  args:["--mute-audio","--use-angle=swiftshader","--enable-unsafe-swiftshader"]});
const rec = JSON.parse(await readFile(resolve(root,"examples/atelier/helium.json"),"utf8"));
const get = file => readFile(resolve(root,"examples/atelier",file),"utf8").then(JSON.parse);
const view = {width:1390,height:1040};
const context = await browser.newContext({ viewport:view,reducedMotion:"reduce",acceptDownloads:true });
await context.route("**/*", async route=>{
  const url = new URL(route.request().url());
  if (url.protocol === "file:" && offline && url.href === pathToFileURL(offline).href) return route.continue();
  if (offline || url.origin !== origin) { errors.push("unexpected destination " + url.origin); return route.abort(); }
  const file = resolve(root,"."+url.pathname+(url.pathname.endsWith("/")?"index.html":""));
  assert(file.startsWith(root+sep));
  const body = await readFile(file).catch(()=>null);
  if (!body) { errors.push("missing " + file); return route.abort(); }
  await route.fulfill({body, contentType:mime[extname(file)],headers:{"Content-Security-Policy":policy}});
});
const page = await context.newPage();
page.setDefaultTimeout(120000);
page.on("pageerror",err=>errors.push(err.message));
page.on("console",message=>{ if(message.type()==="error") errors.push(message.text().slice(0,320)); });
const snap = name => page.screenshot({path:resolve(dir,name+".png"), fullPage:true,animations:"disabled"});
async function download(id) {
  const [file] = await Promise.all([page.waitForEvent("download"),page.locator("#"+id).click()]);
  assert.equal(await file.failure(), null);
  return readFile(await file.path());
}
const read = async id => JSON.parse((await download(id)).toString());
async function graph(id = "open") {
  const url = new URL(await page.locator("#"+id).evaluate(a => a.href));
  assert.equal(url.origin, offline ? "https://nanoodle.com" : origin);
  assert.equal(url.pathname, "/");
  assert.match(url.hash, /^#j=/);
  return JSON.parse(Buffer.from(url.hash.slice(3), "base64url"));
}
const lesson = await get("../teaching/foxglove.json");
async function connected() {
  const g = await graph();
  assert.deepEqual(g.nodes.map(n=>[n.id,n.type]),lesson.nodes.map(n=>[n.id,n.type]));
  assert.deepEqual(g.links,lesson.links);
  return Object.fromEntries(g.nodes.map(n=>[n.id,n.fields]));
}
async function original() {
  const url = new URL(await page.locator("#open").evaluate(a => a.href));
  assert.equal(url.href,(offline ? "https://nanoodle.com" : origin)+"/#example=foxglove");
}
async function fullWidth() {
  const dims = await page.evaluate(()=>[document.documentElement.scrollWidth,window.innerWidth]);
  assert.equal(dims[0],dims[1],"horizontal overflow");
  const box = await page.locator("#open").boundingBox();
  assert(box && box.y >= 0 && box.y < 70 && box.x >= 0 && box.x + box.width <= dims[1], "primary action in view");
  assert.equal(await page.locator(".tabs button").count(),3);
}
try {
  const address = offline ? pathToFileURL(offline).href : origin+"/examples/atelier/";
  await page.goto(address, {waitUntil:"load"});
  await page.waitForFunction(()=>document.querySelector("#stage canvas") || document.querySelector("#notice.error"));
  const ready = async () => {
    assert.equal(await page.locator("#notice.error").count(),0,await page.locator("#notice").textContent());
    await page.waitForFunction(()=> {
      const c = document.querySelector("#stage canvas");
      return c?.width > 96 && c.getContext("2d").getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>200);
    });
  };
  await ready();
  await snap("apricot");
  await fullWidth();
  console.log("✓ Opened the workshop",offline?"without a network":"on a local site");
  assert.match(await page.locator("#open").textContent(), /Open Nanoodle workflow/);
  assert.equal(await page.getByRole("button",{ name:/workflow|remix|plan json/i }).count(), 0);
  await original();
  const apricot = await get("apricot.json");
  assert.deepEqual(await graph("solo"), apricot);
  const prompt = "Give the fox an apricot blossom ✿ and a sky blue scarf.";
  await page.fill("#prompt",prompt);
  assert.equal((await connected()).fox.prompt,prompt);
  assert.equal((await graph("solo")).nodes[0].fields.prompt,prompt);
  assert.deepEqual(await page.locator("#stage select option").allTextContents(),["Idle","Run","Jump"]);
  await page.selectOption("#stage select","Jump");
  for (const width of [320,390,768]) {
    await page.setViewportSize({width,height:850});
    await fullWidth();
    if (width===390) await snap("phone-apricot");
    await page.evaluate(()=>scrollTo(0,document.body.scrollHeight));
    await fullWidth();
    await page.evaluate(()=>scrollTo(0,0));
  }
  await page.setViewportSize(view);
  await page.click(".saves summary");
  const data = await download("download");
  assert.equal(data.subarray(0,4).toString(),"glTF");
  const fox = JSON.parse(data.subarray(20,20+data.readUInt32LE(12)));
  assert.deepEqual(fox.animations.map(a=>a.name).sort(), ["Idle","Jump","Run"]);
  assert.equal(fox.asset.extras.nanoodle.code, await readFile(resolve(root,"examples/atelier/apricot.js"),"utf8"));
  console.log("✓ Edited the prompt and exported the animated sample");
  for (const [key,record] of Object.entries(rec)) {
    const tab = page.locator('[data-design="'+key+'"]');
    await tab.click();
    await ready();
    const local = await get(key+"-local.json");
    const plan = async () => (await graph("solo")).nodes[0].fields;
    assert.equal((await connected()).fox.prompt,prompt);
    assert.equal((await graph("solo")).nodes.length,1);
    assert.equal((await graph("solo")).nodes[0].type,local.nodes[0].type);
    assert.deepEqual(await plan(),record.plan);
    assert.deepEqual(await graph("brief"),await get(key+".json"));
    await page.click(".process summary");
    assert.match(await page.locator("#delta").textContent(),/--- a\/design.json/);
    await page.evaluate(()=>scrollTo(0,0));
    await page.setViewportSize({width:390,height:850});
    await fullWidth(); await snap("phone-"+key);
    await page.setViewportSize(view);
    await page.click(".saves summary");
    const data = await download("download"), extra = await read("meta");
    if(key === "thunder-gate") {
      assert.equal(data.readUInt32BE(16),24*256);
      assert.equal(data.readUInt32BE(20),256);
      assert.equal(extra.clips.portal.frames,24);
      assert(data.includes("nanoodle.sheet"));
    } else {
      assert.equal(data.subarray(0,4).toString(),"glTF");
      const gltf = JSON.parse(data.subarray(20,20+data.readUInt32LE(12)));
      assert.deepEqual(gltf.asset.extras.nanoodleWorld.map,extra);
      assert.equal((await download("poses")).subarray(1,4).toString(),"PNG");
    }
    assert.equal((await download("still")).subarray(1,4).toString(),"PNG");
    await page.click("#reroll");
    assert.equal((await plan()).seed, record.plan.seed+1);
    const fields = await connected();
    assert.equal(fields.fox.prompt,prompt);
    if (key==="thunder-gate") {
      assert.deepEqual(fields.spell,await plan());
      assert.deepEqual(JSON.parse(fields.design.plan),record.plan);
      assert.match(fields.design.prompt,/seed\D+18/);
    } else {
      assert.equal(fields.world.seed,record.plan.seed+1);
      await page.selectOption("#settings select","alpine");
      assert.equal((await connected()).biome.selected,"alpine");
      await page.fill('#settings input[type="color"]',"#123abc");
      const custom = await graph();
      assert.equal(custom.nodes.find(n=>n.id==="world").fields.color,"#123abc");
      assert.deepEqual(custom.links,lesson.links.filter(l=>l.id!=="spell-image-world-image"));
      await page.click(".color button");
      assert.equal((await connected()).biome.selected,"alpine");
    }
    if (!offline) {
      const hash = await page.locator(".play").evaluate(a=>a.hash);
      const recipes = JSON.parse(Buffer.from(hash.slice(5),"base64url"));
      assert.deepEqual(Object.keys(recipes).sort(),["island","portal"]);
      assert.deepEqual(recipes[local.nodes[0].id],await plan());
    }
    await page.click("#reset");
    assert.deepEqual(await plan(),record.plan);
    assert.deepEqual((await connected()).design,rec["thunder-gate"].fields);
    await snap(key+"-replay");
    console.log("✓ Replayed the edit, opened the updated workflow link and exported",key);
  }
  await page.locator('[data-design="apricot"]').click();
  assert.equal((await connected()).fox.prompt,prompt);
  await page.click("#reset");
  await original();
  assert.deepEqual(await graph("solo"),apricot);
  if (offline) {
    await page.locator(".play").click();
    const game = page.frameLocator("dialog iframe");
    await game.locator('body[data-scene="title"]').waitFor();
    await snap("embedded-game");
    await page.locator("dialog button").click();
    await page.locator("dialog").waitFor({state:"detached"});
    assert.equal(await page.locator("dialog").count(),0);
  }
  assert.deepEqual(errors,[]);
  console.log("✓ Kept edits across tabs and all preview requests local");
} catch (e) {
  console.error("Workshop",await page.locator("#notice").textContent().catch(()=>null),errors);
  await snap("issue").catch(()=>{});
  throw e;
} finally { await browser.close(); }

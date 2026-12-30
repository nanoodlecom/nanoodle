// Verify the site against its real examples policy, then an optional offline pack.
// Only the simulated origin can serve assets. No requests reach a provider.
import assert from "node:assert/strict";
import { resolve, extname, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdir, readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";

const root = resolve(import.meta.dirname, "../.."), origin = "https://nanoodle.invalid";
const dir = resolve(process.env.SHOTS || "atelier-shots");
await mkdir(dir,{recursive:true});
const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT || "playwright");
const errors = [], offline = process.argv[2] && resolve(process.argv[2]);
const mime = { ".html":"text/html", ".js":"text/javascript", ".css":"text/css", ".webp":"image/webp", ".json":"application/json", ".woff2":"font/woff2" };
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
async function fullWidth() {
  const dims = await page.evaluate(()=>[document.documentElement.scrollWidth,window.innerWidth]);
  assert.equal(dims[0],dims[1],"horizontal overflow");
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
  for (const [key,record] of Object.entries(rec)) {
    const tab = page.locator('[data-design="'+key+'"]');
    await tab.click();
    await ready();
    assert.deepEqual(await read("plan"),record.plan);
    assert.deepEqual(await read("local"),await get(key+"-local.json"));
    assert.deepEqual(await read("live"),await get(key+".json"));
    await page.click("#diff");
    assert.match(await page.locator("#delta").textContent(),/--- a\/design.json/);
    if (!offline) {
      const url = new URL(await page.locator("#open").evaluate(a=>a.href));
      assert.equal(url.origin,origin);
      assert.deepEqual(JSON.parse(gunzipSync(Buffer.from(url.hash.slice(3),"base64url"))),await get(key+".json"));
    }
    await page.setViewportSize({width:390,height:850});
    await fullWidth(); await snap("phone-"+key);
    await page.setViewportSize(view);
    const data = await download("download"), extra = await read("meta");
    if(key === "thunder-gate") {
      assert.equal(data.readUInt32BE(16),24*256);
      assert.equal(data.readUInt32BE(20),256);
      assert.equal(extra.clips.portal.frames,24);
      assert(data.includes("nanoodle.sheet"));
    } else {
      assert.equal(data.subarray(0,4).toString(),"glTF");
      const gltf = JSON.parse(data.subarray(20,20+data.readUInt32LE(12)));
      if(key === "apricot") {
        assert.deepEqual(gltf.asset.extras.nanoodleCreature, extra);
        assert.equal(extra.ears, "frost");
      } else assert.deepEqual(gltf.asset.extras.nanoodleWorld.map,extra);
    }
    await page.click("#reroll");
    assert.equal((await read("plan")).seed, record.plan.seed+1);
    await page.click("#replay");
    await page.waitForFunction(()=>document.getElementById("notice").textContent.includes("Patchling"));
    assert.deepEqual(await read("plan"),record.plan);
    await snap(key+"-replay");
    console.log("✓ Replayed, remixed and downloaded",key);
  }
  assert.deepEqual(await read("lesson"),await get("../teaching/foxglove.json"));
  assert.deepEqual(await read("free-lesson"),await get("foxglove-local.json"));
  const original = await get("trio-local.json");
  assert.deepEqual(await read("remix"),original);
  await page.locator('[data-design="apricot"]').click();
  await page.locator("#settings select").nth(0).selectOption("grove");
  const changed = await read("local");
  assert.equal(changed.nodes.find(n=>n.id==="hare").fields.family,"grove");
  assert.equal((await download("still")).readUInt32BE(16),1024);
  const all = await read("remix");
  assert.equal(all.nodes.find(n=>n.id==="hare").fields.family,"grove");
  assert.equal(all.nodes.length,5);
  async function reopen(value, status) {
    const [picker] = await Promise.all([page.waitForEvent("filechooser"),page.click("#restore")]);
    await picker.setFiles({name:"trio-local.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(value))});
    await page.locator("#remix-message").filter({hasText:status}).waitFor();
  }
  const broken = structuredClone(original);
  broken.nodes.at(-1).fields.seed = -1;
  await reopen(broken, "unchanged");
  assert.deepEqual(await read("remix"),all);
  await reopen(original, "ready to play");
  assert.deepEqual(await read("remix"),original);
  await reopen(all, "ready to play");
  assert.deepEqual(await read("remix"),all);
  console.log("✓ Round-tripped all five local nodes and refused an invalid remix");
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
  console.log("✓ Changed parent, exported portrait and kept all requests local");
} catch (e) {
  console.error("Workshop",await page.locator("#notice").textContent().catch(()=>null),errors);
  await snap("issue").catch(()=>{});
  throw e;
} finally { await browser.close(); }

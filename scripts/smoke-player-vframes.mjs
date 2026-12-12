import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

import { checkFramePixels, fastFields, fastIndices } from "./lib/frame-check.mjs";

const fixtures = [
  { file:"cfr", title:"CFR stride", indices:[3,5,7],
    fields:{ frames:5, dir:"start", gap:1.2, stride:2, startSec:0.125, endSec:0.292 } },
  { file:"vfr", title:"VFR reverse", indices:[5,3],
    fields:{ frames:5, dir:"end", stride:2, startSec:0.09, endSec:0.6 } },
  // Ordinary time-based sampling repeats a boundary frame if a requested
  // time falls outside the clip, unlike a bounded stride.
  { id:"forward", file:"cfr", title:"From the start", indices:[0,24,48,59,59],
    fields:{ frames:5, dir:"start", gap:1 } },
  { id:"back", file:"cfr", title:"From the end", indices:[59,35,11,0,0,0],
    fields:{ frames:6, dir:"end", gap:1 } },
  { id:"fast", file:"fast", title:"Last picture at 60 fps", indices:fastIndices, fields:fastFields },
  { id:"still", file:"cfr", title:"Same moment", indices:[0,0,0,0],
    fields:{ frames:4, dir:"start", gap:0 } },
];

function savedGraph() {
  const nodes = [], links = [];
  for (const { file, id = file, title, fields } of fixtures) {
    nodes.push({ id, type:"vupload", name:id.toUpperCase()+" source", fields:{} });
    nodes.push({ id:id+"-frames", type:"vframes", name:title, fields });
    links.push({ id:id+"-wire", from:{ node:id, port:"video" }, to:{ node:id+"-frames", port:"video" } });
  }
  return { v:1, nodes, links };
}

async function replay(app, root) {
  for (const { file, id = file, title, fields } of fixtures) {
    const group = app.locator(".setgroup").filter({hasText:title});
    for (const [label, value] of [["Frame stride",fields.stride],["Range start (s)",fields.startSec],["Range end (s)",fields.endSec]]) {
      if (value === undefined) continue;
      const knob = group.getByLabel(label, { exact:true });
      await knob.waitFor({state:"attached",timeout:10000});
      assert.equal(await knob.inputValue(),String(value));
    }
    await app.getByLabel(id.toUpperCase()+" source")
      .setInputFiles(join(root,"scripts/fixtures/rotoscope",file+".mp4"));
  }
  assert.equal(await app.locator("#app-auth").innerText(), "Runs on this device. No model charge.");
  assert.equal(await app.locator("#app-auth a, #app-auth button").count(), 0);
  const previews = app.locator("#app-inputs video");
  await previews.nth(fixtures.length-1).waitFor({state:"attached",timeout:10000});
  await app.locator("#app-run").click();

  const cards = app.locator("#app-output .card:has(.frames img)");
  try {
    await cards.nth(fixtures.length-1).waitFor({state:"visible",timeout:15000});
  } catch (cause) {
    const status = await app.locator("#app-status").textContent();
    throw new Error("Exact frames did not render. Player status: "+status,{cause});
  }
  const rendered = await cards.evaluateAll(async cards=>{
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d");
    return Promise.all(cards.map(async card=>({
      heading: card.querySelector(".rhead").textContent,
      values: await Promise.all(Array.from(card.querySelectorAll(".frames img"),async image=>{
        await image.decode();
        ctx.drawImage(image,0,0,1,1);
        return ctx.getImageData(0,0,1,1).data[0];
      })),
    })));
  });
  assert.equal(rendered.length,fixtures.length);
  for (const { title, file, indices } of fixtures) {
    const values = rendered.find(card=>card.heading.includes(title))?.values;
    checkFramePixels(title, file, values, indices);
  }
}

export async function verifyPlayerVframes(browser, { origin, root }) {
  const requestedPosts = [];
  // Avoid the serviceWorkers:block shim. It accesses navigator.serviceWorker
  // inside the opaque preview, where Chromium raises a SecurityError.
  const player = await browser.newContext({locale:"en-US"});
  const standalone = await browser.newContext({locale:"en-US",offline:true});
  const errors = [];
  const observe = page => page.on("pageerror", error => errors.push(error.message));
  let release;
  const tools = new Promise(resolve => { release = resolve; });
  const dir = await mkdtemp(join(tmpdir(),"nanoodle-player-vframes-"));
  try {
    await player.route("**/*", async route=>{
      const request = route.request();
      if (request.method()==="POST") requestedPosts.push(new URL(request.url()).pathname);
      const url = new URL(request.url());
      if (url.origin!==origin || request.method()!=="GET") return route.abort();
      if (url.pathname === "/sw.js") return route.fulfill({contentType:"text/javascript",body:"// test only"});
      if (url.pathname === "/vendor/rotoscope-player.js") await tools;
      return route.continue();
    });
    const page = await player.newPage();
    observe(page);
    await page.goto(origin+"/play#g="+gzipSync(JSON.stringify(savedGraph())).toString("base64url"), {waitUntil:"domcontentloaded"});
    const loading = page.locator("#local-tools-status");
    await loading.waitFor({state:"visible"});
    assert.equal(await page.locator("#appframe").getAttribute("srcdoc"), null, "no competing empty preview");
    release();
    await replay(page.frameLocator("#appframe"),root);
    await loading.waitFor({state:"hidden"});

    const [download] = await Promise.all([
      page.waitForEvent("download",{timeout:15000}),
      page.locator("#export").click(),
    ]);
    const exported = join(dir,"exact-frames.html");
    await download.saveAs(exported);
    const exportedPage = await standalone.newPage();
    observe(exportedPage);
    await exportedPage.goto(pathToFileURL(exported).href);
    await replay(exportedPage,root);
    assert.deepEqual(requestedPosts,[]);
    assert.deepEqual(errors,[]);
    console.log("✓ player and offline export replay 60 fps endings, boundary repeats, CFR stride and VFR reverse ranges");
  } finally {
    release();
    await Promise.all([player.close(),standalone.close()]);
    await rm(dir,{recursive:true,force:true});
  }
}

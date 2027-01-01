// A saved file should only look current while the corresponding inputs match.
// Exercise real local renderers in the editor, the player and an offline copy.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const original = "https://example.com", changed = "https://example.net";
const node = (id, type, fields, x = 0) => ({ id, type, x, y:0, w:355, fields });
const wire = (from, to, port, out = "text") => ({ id:from+"-"+to, from:{ node:from, port:out }, to:{ node:to, port } });
const graph = (nodes, links = []) => "#g=" + gzipSync(JSON.stringify({ v:1, nodes, links })).toString("base64url");
const qr = node("q", "qr", { look:"plain", text:original });
const mark = node("mark", "lettering", { text:"Maple", color:"#ffcc55", backing:"transparent" }, 450);

async function check(card, previous) {
  assert.equal(await card.evaluate(el=>el.hasAttribute("data-previous")), previous);
  assert.deepEqual(await card.locator(".previous-result").allTextContents(), previous ? ["Previous result · Run to update"] : []);
  assert.match(await card.locator(".result [data-dl], .dlrow .dl").first().textContent(), previous ? /Save previous$/ : /(?:save|Download)$/);
}

async function checkQr(card, text) {
  const read = await card.locator(".result img").evaluate(async (img, text)=>{
    const { qr, contents, squaresFor, readBack } = await import("/vendor/qr/qr.mjs");
    await img.decode();
    const size = img.naturalWidth, canvas = Object.assign(document.createElement("canvas"), { width:size, height:size });
    const g = canvas.getContext("2d"); g.drawImage(img, 0, 0);
    const squares = squaresFor(qr(contents(text))), n = Math.sqrt(squares.length);
    const cell = Math.floor(size/n), at = (size - cell*n) >> 1;
    return readBack(g.getImageData(0, 0, size, size).data, size, squares, cell, at, at);
  }, text);
  assert.equal(read.wrong, 0, "every square matches "+text);
}

export async function verifyResultState(browser, { origin }) {
  const context = await browser.newContext({ locale:"en-US", viewport:{ width:1360, height:1100 } });
  const offline = await browser.newContext({ locale:"en-US", offline:true, viewport:{ width:390, height:844 } });
  const dir = await mkdtemp(join(tmpdir(), "nanoodle-results-")), errors = [];
  try {
    for(const ctx of [context, offline]){
      ctx.setDefaultTimeout(90000);
      await ctx.addInitScript(()=>{ delete Navigator.prototype.serviceWorker; });
      ctx.on("page", page=> page.on("pageerror", err=> errors.push(err.message)));
    }
    await context.route("**/*", route=>{
      const req = route.request();
      if(req.method()!=="GET") errors.push(req.method()+" "+req.url());
      return new URL(req.url()).origin===origin && req.method()==="GET" ? route.continue() : route.abort();
    });
    const page = await context.newPage();
    await page.goto(origin+"/?product=off&na=0"+graph([qr, mark]), { waitUntil:"domcontentloaded" });
    await page.locator('#emptycanvas[data-ready="1"]').waitFor({ state:"attached" });
    if(await page.locator("#hintx").isVisible()) await page.locator("#hintx").click();
    await page.evaluate(()=>{ scale = 1; panX = 260; panY = 60; applyWorld(); redraw(); });
    const q = page.locator('.node[data-id="q"]'), letters = page.locator('.node[data-id="mark"]');
    const url = q.locator('[data-f="text"]'), image = card=>card.locator(".result img").first().getAttribute("src");
    const run = async card=>{
      const id = await card.getAttribute("data-id");
      await card.locator('header [data-act="run"]').click();
      await page.waitForFunction(id=> !runningNodes.has(id) && byId(id).el.dataset.status==="done", id);
      await check(card, false);
      return image(card);
    };
    const first = await run(q), dot = ()=>q.locator("header .dot").evaluate(el=>getComputedStyle(el).backgroundColor);
    const good = await dot();
    await url.fill(changed);
    await check(q, true);   // no blur or autosave delay required
    assert.notEqual(await dot(), good);
    await checkQr(q, original);
    const [download] = await Promise.all([page.waitForEvent("download"), q.getByRole("button", { name:/Save previous/ }).click()]);
    const saved = join(dir, "previous.jpg"); await download.saveAs(saved);
    assert.ok((await readFile(saved)).equals(Buffer.from(first.split(",")[1], "base64")));
    await url.fill(original); await check(q, false);
    assert.equal(await dot(), good);
    await url.fill(changed);
    assert.ok(await run(q)!==first, "a successful rerun replaces the old QR code");
    await checkQr(q, changed);

    const maple = await run(letters);
    await letters.locator('[data-f="text"]').fill("Pine");
    await check(letters, true); await check(q, false);
    await letters.locator('select[data-f="font"]').evaluate(el=>{
      el.value = "script"; el.dispatchEvent(new Event("change", { bubbles:true }));
    });
    assert.equal(await image(letters), maple);
    await check(letters, true);
    assert.ok(await run(letters)!==maple, "Lettering now shows Pine in Script");

    // Editing a wire or a field two steps back only affects the corresponding branch.
    const textId = await page.evaluate(()=>{
      const text = addNode("text", -800, 0, { text:"Oak" });
      const join = addNode("join", -400, 0, { sep:"" });
      connect(text.id, "text", join.id, "a");
      connect(join.id, "text", "q", "text");
      return text.id;
    });
    await check(q, true);
    await page.evaluate(()=>undo()); await check(q, false);
    await page.evaluate(()=>redo()); await check(q, true);
    await run(q);
    const source = page.locator('.node[data-id="'+textId+'"] [data-f="text"]');
    await source.fill("Elm"); await check(q, true); await check(letters, false);
    await source.fill("Oak"); await check(q, false);
    await page.evaluate(()=>runGroup([graph.nodes.find(n=>n.type==="join").id], undefined, true));
    await check(q, true);   // different upstream result, same settings
    await run(q);
    const kept = await image(q);
    await source.fill("");
    await page.evaluate(()=>runGroup(["q"]));
    assert.equal(await q.getAttribute("data-status"), "error");
    assert.equal(await image(q), kept); await check(q, true);

    // One inactive alternative is expected. Neither side of the switch should
    // make a newly rendered result look out of date.
    const routes = { v:1, nodes:[node("text", "text", { text:"yes" }), node("is", "compare", { op:"equals", value:"yes" }),
      node("a", "join", {}), node("b", "join", {}), qr],
      links:[wire("text","is","text"), wire("is","a","runIf","yes"), wire("is","b","runIf","no"),
        wire("text","a","a"), wire("text","b","b"), wire("a","q","text"), wire("b","q","text")] };
    await page.evaluate(async g=>{ applyGraphData(g); await runGroup(["q"]); }, routes);
    await check(q, false);
    await page.evaluate(async ()=>{ byId("text").fields.text = "no"; save(); await runGroup(["q"]); });
    await check(q, false);

    // A result may not hide the step below it, nor be hidden by it. Undo still takes back the last edit, not the move.
    const edits = await page.evaluate(g=>{
      applyGraphData(g);
      byId("mark").x = 20; byId("mark").y = byId("q").el.offsetHeight+30;
      byId("far").y = byId("mark").y; byId("mark").el.style.left = "20px";
      for(const id of ["mark","far"]) byId(id).el.style.top = byId(id).y+"px";
      return undoStack.length;
    }, { v:1, nodes:[qr, mark, { ...mark, id:"far", x:900 }], links:[] });
    const rects = ()=> page.evaluate(()=>{
      const box = id=>{ const n = byId(id); return { y:n.y, top:parseFloat(n.el.style.top), end:n.y+n.el.offsetHeight }; };
      return { q:box("q"), mark:box("mark"), far:box("far"), edits:undoStack.length };
    });
    const before = await rects();
    await page.evaluate(()=>{ pushUndo(); byId("far").fields.text = "Birch"; save(); });
    await page.evaluate(()=>runGroup(["q"]));
    await page.waitForFunction(was=>{
      const n = byId("mark");
      return n.y>was && parseFloat(n.el.style.top)===n.y && n.y>=byId("q").el.offsetHeight && byId("q").el.querySelector(".result img")?.complete;
    }, before.mark.y);
    const after = await rects();
    assert.ok(after.mark.y-after.q.end>=8 && after.mark.y-after.q.end<=40, "the step below is moved by just enough");
    assert.equal(after.far.y, before.far.y, "another column stays");
    assert.equal(after.edits, edits+1, "the move is no undo step");
    await page.evaluate(()=>runGroup(["q"], undefined, true));
    await page.waitForTimeout(400);
    assert.equal((await rects()).mark.y, after.mark.y, "running again moves nothing");
    assert.equal(await page.evaluate(()=>{ undo(); return byId("far").fields.text; }), "Maple", "undo takes back the last edit");
    // It brings back the old places too, and the result makes its room again. A result that grew in two steps left a
    // little less the first time, so only the gap counts.
    const gap = box=> box.mark.y-box.q.end;
    let undone = await rects();
    for(let i = 0; i<50 && !(gap(undone)>=8 && gap(undone)<=40); i++){ await page.waitForTimeout(200); undone = await rects(); }
    assert.ok(gap(undone)>=8 && gap(undone)<=40, "after an undo the result still hides nothing: "+JSON.stringify({ before, after, undone }));

    // The shared player and standalone export use their own per-run inputs.
    const app = page.frameLocator("#appframe"), copy = await offline.newPage();
    await page.goto(origin+"/play"+graph([node("text", "text", { text:original }), qr, node("other", "qr", { look:"plain", text:"Other" })],
      [wire("text","q","text")]), { waitUntil:"domcontentloaded" });
    await app.locator("#app-run").waitFor();
    const [file] = await Promise.all([page.waitForEvent("download"), page.locator("#export").click()]);
    const html = join(dir, "app.html"); await file.saveAs(html); await copy.goto(pathToFileURL(html).href);
    for(const view of [app, copy]){
      const input = view.locator("#in_0"), run = view.locator("#app-run"), outputs = view.locator("#app-output");
      const current = outputs.locator('.nd-latest[data-node="q"]'), other = outputs.locator('.nd-latest[data-node="other"]');
      await run.click(); await outputs.locator(".nd-latest img").nth(1).waitFor();
      await check(current, false);
      await input.fill(changed); await check(current, true); await check(other, false);
      await input.fill(original); await check(current, false);
      await input.fill(changed); await run.click(); await outputs.locator(".nd-latest img").nth(1).waitFor();
      await check(current, false);
      assert.equal(await outputs.locator(".nd-earlier").count(), 2);
    }
    assert.deepEqual(errors, []);
    console.log("✓ Previous results stay downloadable until updated in the editor, player and offline export");
  } finally {
    await context.close(); await offline.close(); await rm(dir, { recursive:true, force:true });
  }
}

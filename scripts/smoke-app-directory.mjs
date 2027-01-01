#!/usr/bin/env node
// Walk the public routes in a fresh browser. No live account, uploads,
// provider requests, or writes outside the temporary browser profile.
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {extname, resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {apps} from "../apps/catalog.mjs";

const kind = process.env.NANOODLE_TEST_BROWSER || "chromium";
const root = new URL("../", import.meta.url), origin = "https://nanoodle.com";
const site = file => readFile(new URL(file, root));
const catalogs = JSON.parse(await site("scripts/fixtures/example-catalogs.json"));
const headers = new Map();
let section;
for (const line of String(await site("_headers")).split("\n")) {
  if (line.startsWith("/")) headers.set(line, section = {});
  const match = line.match(/^  ([\w-]+): (.*)$/);
  if (match) section[match[1]] = match[2];
}
const types = {
  ".html":"text/html; charset=utf-8", ".js":"text/javascript", ".mjs":"text/javascript",
  ".css":"text/css", ".json":"application/json", ".svg":"image/svg+xml", ".png":"image/png",
  ".webp":"image/webp", ".jpg":"image/jpeg", ".woff2":"font/woff2", ".gif":"image/gif",
  ".glb":"model/gltf-binary", ".mp4":"video/mp4", ".mp3":"audio/mpeg", ".ico":"image/x-icon",
};
const errors = [], runs = [], requests = [];
async function session(browser, width, signedIn = false) {
  const context = await browser.newContext({viewport:{width, height:width<500 ? 844 : 940},
    hasTouch:width<500, isMobile:width<500 && kind!=="firefox", reducedMotion:"reduce"});
  // Playwright's built-in blocking reads navigator.serviceWorker in the
  // opaque app frame. Hide it before any scripts run, as in smoke-examples.
  await context.addInitScript(()=>{ delete Navigator.prototype.serviceWorker; });
  context.on("serviceworker", worker=>errors.push("unexpected worker " + worker.url()));
  context.setDefaultTimeout(25000);
  context.on("page", p => p.on("pageerror", e => errors.push(e.message)));
  if (signedIn) await context.addInitScript(() => {
    if (window.top===window && location.origin==="https://nanoodle.com") localStorage.ngpt_key = "offline-test-key";
  });
  // WebKit routes blob reads (including Response.blob) through Playwright.
  await context.route(u=>u.protocol!=="blob:" && u.protocol!=="data:", async route => {
    const req = route.request(), u = new URL(req.url()), path = u.pathname;
    if (u.origin===origin && req.method()==="GET") {
      requests.push(path);
      const entry = ["/", "/editor", "/app"].includes(path) ? "/index.html"
        : path.endsWith("/") ? path+"index.html" : extname(path) ? path : path+".html";
      const body = await site(entry.slice(1)).catch(()=>null);
      if (!body) {
        errors.push("missing " + path);
        return route.fulfill({status:404});
      }
      return route.fulfill({body, contentType:types[extname(entry)] || "application/octet-stream",
        headers:{...headers.get("/*"), ...headers.get(path.startsWith("/apps/") ? "/apps/*" : path)}});
    }
    if (u.origin==="https://nano-gpt.com") {
      const model = path.match(/^\/api\/v1\/(?:(\w+)-)?models$/);
      if (model) return route.fulfill({json:{data:catalogs[model[1]==="3d" ? "model3d" : model[1] || "chat"] || []}});
      if (path==="/api/check-balance") return route.fulfill({json:{balance:100}});
      if (req.method()==="POST") {
        runs.push(path);
        if (path==="/v1/images/generations") {
          const b64_json = (await site("icon-192.png")).toString("base64");
          return route.fulfill({json:{data:[{b64_json}]}});
        }
        if (path==="/api/v1/chat/completions")
          return route.fulfill({json:{choices:[{message:{role:"assistant",content:"Photo review complete"}}]}});
      }
    }
    errors.push(req.method()+" "+u.origin+path);
    return route.abort();
  });
  return context;
}
async function visit(ctx, path) {
  const page = await ctx.newPage();
  await page.goto(origin + path, {waitUntil:"domcontentloaded"});
  return page;
}
async function follow(page, selector) {
  const [tab] = await Promise.all([page.context().waitForEvent("page"), page.locator(selector).click()]);
  await tab.waitForLoadState("domcontentloaded");
  return tab;
}
async function fits(scope) {
  const overflow = await scope.locator("html").evaluate(el => el.scrollWidth - el.clientWidth);
  assert(overflow<=1, "page spills by "+overflow+"px");
}
// The canvas paints before the editor finishes fetching suggestion files.
// Closing or navigating the tab mid-fetch can surface as access errors in
// WebKit. The editor publishes branches.ready after the last corpus fetch.
async function finishEditorLoad(page) {
  await page.waitForFunction(()=>!!window.__nextAction?.branches?.ready);
  assert(await page.evaluate(()=>window.__nextAction.hasPortPriors()), "editor loaded port suggestions");
}
async function editorHome(browser) {
  const ctx = await session(browser, 1280);
  const start = requests.length;
  const p = await visit(ctx, "/");
  const canvas = () => p.waitForFunction(() => typeof graph !== "undefined" &&
    graph.nodes.length > 0 && appWorkspaceReady && !wsRestorePending);
  await canvas();
  assert.equal(p.url(), origin+"/");
  assert(!requests.slice(start).some(path => path.startsWith("/apps/")), "the editor fetched the directory");
  // Visiting the optional directory must leave the user's work alone.
  const prompt = p.locator('.node textarea[data-f="q"]').first();
  const edit = "Describe the sketch in the voice of a moonlit storyteller.";
  await prompt.fill(edit);
  await prompt.blur();
  await p.waitForFunction(value => localStorage.noodle_graph?.includes(value), edit);
  const link = '#exampleslinks a[href="/apps/"]';
  assert(!await p.locator(link).isVisible());
  await p.locator("#examples").click();
  const directory = await follow(p, link);
  await directory.locator("#save[href]").waitFor();
  assert.equal(directory.url(), origin+"/apps/");
  assert.equal(await directory.evaluate(() => window.opener), null);
  assert.equal(await directory.locator("a.brand").getAttribute("href"), "/");
  assert.equal(await directory.locator("a.editor").getAttribute("href"), "/");
  await directory.close();
  assert.equal(p.url(), origin+"/");
  assert.equal(await prompt.inputValue(), edit);
  await finishEditorLoad(p);
  await p.reload();
  await canvas();
  assert.equal(await prompt.inputValue(), edit);
  await finishEditorLoad(p);
  await ctx.close();
  console.log(kind, "fresh home opens the editor, Apps opens separately from Examples");
}

async function directory(browser) {
  const ctx = await session(browser, 390);
  const p = await visit(ctx, "/apps/");
  await p.locator("#save[href]").waitFor();
  await fits(p);
  assert.equal(requests.filter(path=>path==="/apps/").length, 1, "one directory navigation");
  assert.equal(await p.evaluate(()=>localStorage.noodle_workspaces), undefined);
  assert.equal(await p.locator("#picture").evaluate(i=>i.naturalWidth), 1024);
  assert.equal(await p.locator("#cards a").count(), apps.length);
  assert.equal(await p.locator("#saved:visible, #mine-filter:visible, #library:visible").count(), 0);
  assert(!requests.some(s=>s.startsWith("/examples/") && /\.(glb|mp4|mp3|json)$/.test(s)));
  await p.locator("#words").fill("");
  assert.equal(await p.locator("#save").getAttribute("href"), null);
  await p.locator("#words").fill("Mira");
  await p.locator("#colors label").nth(1).click();
  await p.locator("#fonts label").nth(1).click();
  await p.locator("#words").fill("Míra");
  await p.locator("#save[href^='data:image/jpeg']").waitFor();
  const patchUrl = await p.locator("#save").getAttribute("href");
  await p.locator("#language").selectOption("es");
  assert.equal(await p.locator("html").getAttribute("lang"), "es");
  assert.equal(await p.locator("#words").inputValue(), "Míra");
  assert.equal(await p.locator("#save").getAttribute("href"), patchUrl);
  assert.equal(await p.locator("#query").getAttribute("aria-label"), "Buscar apps");
  await p.locator("#language").selectOption("en");
  await p.locator("#zoom").click();
  assert.equal(await p.locator("#lightbox[open] img").getAttribute("alt"), "Míra");
  await p.locator("#close").click();
  const [download] = await Promise.all([p.waitForEvent("download"), p.locator("#save").click()]);
  assert.equal(download.suggestedFilename(), "patch.jpg");
  const jpeg = await readFile(await download.path());
  assert.equal(jpeg.readUInt16BE(), 0xffd8);
  assert(jpeg.length > 10000);
  const draft = JSON.stringify({id:"other"});
  await p.evaluate(value=>localStorage.noodle_app_state=value, draft);
  await p.locator("#agent").click();
  await p.locator("#agent-panel[open]").waitFor();
  await fits(p);
  const command = await p.locator("#command").inputValue();
  const url = await p.locator("#remix").evaluate(a=>a.href);
  assert.match(command, /^npx nanoodle@[\d.]+ run /);
  assert(command.endsWith('"' + url + '"'));
  const graph = JSON.parse(Buffer.from(url.split("#j=")[1], "base64url"));
  await p.evaluate(()=>Object.defineProperty(navigator, "clipboard", {value:{
    writeText: async text => { window.copiedText = text; }
  }}));
  await p.locator("#copy").click();
  assert.equal(await p.evaluate(()=>window.copiedText), command);
  const [file] = await Promise.all([p.waitForEvent("download"), p.locator("#graph").click()]);
  assert.equal(file.suggestedFilename(), "patch.noodle");
  assert.deepEqual(JSON.parse(await readFile(await file.path())), graph);
  await p.evaluate(()=>navigator.clipboard.writeText = async ()=>{ throw new Error("Clipboard unavailable"); });
  await p.locator("#copy").click();
  await p.locator("#review[open]").waitFor();
  assert.equal(await p.locator("#command").evaluate(el=>el.selectionEnd - el.selectionStart), command.length);
  assert(!requests.includes("/play"), "no second player needed to copy a design");
  const [patch] = graph.nodes;
  assert.equal(patch.type, "lettering");
  assert.equal(patch.fields.text, "Míra");
  assert.equal(patch.fields.font, "slab");
  assert.equal(patch.fields.backgroundColor, "#b93148");
  assert.equal(await p.evaluate(()=>localStorage.noodle_app_state), draft);
  await p.locator("#agent-panel .dismiss").click();
  const editor = await follow(p, "#remix");
  await editor.waitForFunction(()=>typeof graph!=="undefined" && graph.nodes.some(n=>n.id==="patch"));
  const fields = await editor.evaluate(()=>graph.nodes.find(n=>n.id==="patch").fields);
  for (const key of ["text","font","finish","color","backgroundColor"]) assert.equal(fields[key], patch.fields[key], key);
  await editor.waitForFunction(()=>localStorage.noodle_workspaces);
  await finishEditorLoad(editor);
  await editor.goto(origin+"/");
  await editor.waitForFunction(()=>typeof graph!=="undefined" && graph.nodes.some(n=>n.id==="patch"));
  assert.equal(new URL(editor.url()).pathname, "/");
  await finishEditorLoad(editor);
  await editor.close();
  await p.locator(".browse").click();
  await p.locator('#filters [value="Free on device"]').click();
  assert.equal(await p.locator("#cards a:visible").count(), apps.filter(a=>a.local).length);
  await p.locator("#query").fill("Campaign");
  await p.locator("#clear").click();
  await p.locator('#filters [value="Free on device"]').click();
  await p.locator("#query").fill("FOX");
  assert.equal(await p.locator("#cards a:visible").count(), 1);
  await p.locator("#cards a:visible").click();
  const frame = p.frameLocator("#appframe");
  await frame.locator("video").waitFor();
  await p.goBack();
  await p.locator("#save[href^='data:image/jpeg']").waitFor();
  assert.equal(await p.locator("#query").inputValue(), "FOX");
  assert.equal(await p.locator('#filters [aria-pressed="true"]').getAttribute("value"), "Free on device");
  assert.equal(await p.locator("#words").inputValue(), "Míra");
  assert.equal(await p.locator("#command").inputValue(), command);
  assert.equal(await p.locator("#cards a:visible").count(), 1);
  await p.locator("#cards a:visible").click();
  await frame.locator("video").waitFor();
  assert.equal(await p.locator("#signin").isVisible(), false);
  for (const id of ["#openeditor","#agentbtn","#barmore"]) await p.locator(id).waitFor();
  await fits(p);
  await fits(frame);
  assert.equal(await p.evaluate(()=>localStorage.noodle_apps), undefined);
  await p.locator("#agentbtn").click();
  const mesh = p.locator("#agentsamples a");
  await mesh.waitFor();
  assert.equal(await mesh.getAttribute("href"), "/examples/gallery/slice-3d/Fox.glb");
  assert.match(await p.locator("#agentraw").textContent(), /=@model1\.glb"/);
  const [fox] = await Promise.all([p.waitForEvent("download"), mesh.click()]);
  assert.equal(fox.suggestedFilename(), "model1.glb");
  assert.deepEqual(await readFile(await fox.path()), await site("examples/gallery/slice-3d/Fox.glb"));
  await p.keyboard.press("Escape");
  await p.locator("#agentpop").waitFor({state:"hidden"});
  await frame.locator(".use-example").click();
  await frame.locator(".use-example").waitFor({state:"hidden"});
  assert.equal(await frame.locator('input[type="file"]').first().evaluate(i=>i.files[0].name), "Fox.glb");
  await frame.locator('.motion-choices [value="Run"]').click();
  assert.equal(await frame.locator('[data-slice-animation] input').first().inputValue(), "Run");
  assert.equal(await p.evaluate(()=>localStorage.noodle_apps), undefined);
  if (kind==="chromium") {
    await frame.locator("#app-run").click();
    await frame.locator("#app-output .card:not(.nd-sample) .dl").first().waitFor({timeout:60000});
    await p.waitForFunction(()=>JSON.parse(localStorage.noodle_apps || "[]")[0]?.ranOnce);
    assert.equal(await p.locator("#bar .brand").getAttribute("href"), "/apps/#browse");
    await p.locator("#bar .brand").click();
    await p.locator("#mine a").waitFor();
    const [saved] = await p.evaluate(()=>JSON.parse(localStorage.noodle_apps));
    assert.equal(await p.locator("#mine bdi").textContent(), saved.title);
    assert.equal(await p.locator("#mine a").getAttribute("href"), "/play#mine="+saved.id);
    await fits(p);
    await p.locator("#saved").click();
    await p.locator("#appsmenu").waitFor();
  }
  await ctx.close();
  assert.deepEqual(runs, []);
  console.log(kind, "directory, design, download, agent, editor, return, filters, free app");
}

async function savedLibrary(browser) {
  const ctx = await session(browser, 1280, true);
  const p = await visit(ctx, "/apps/#browse");
  const mine = p.locator("#mine a:visible");
  // Create and rename an app in another tab while the directory stays open.
  const graph = {v:1, nodes:[{id:"note", type:"text", fields:{text:"Private draft"}}], links:[]};
  const editor = await visit(ctx, "/play#j="+Buffer.from(JSON.stringify(graph)).toString("base64url"));
  await mine.waitFor();
  const title = "Café <b>morning</b>";
  await editor.locator("#bar-title").click();
  await editor.locator("#bar-title").fill(title);
  await editor.locator("#bar-title").press("Enter");
  await p.getByText(title, {exact:true}).waitFor();
  const [app] = await editor.evaluate(()=>JSON.parse(localStorage.noodle_apps));
  // Older records may lack timestamps, versions and directory metadata.
  const other = {id:"app_other", title:"Image", imported:true, graph, files:{"index.html":"<title>Image</title>"}};
  const library = JSON.stringify([other, app]);
  await editor.evaluate(data=>{
    localStorage.noodle_app_state = JSON.stringify({v:1, id:"app_other"});
    localStorage.noodle_apps = data;
  }, library);
  await mine.nth(1).waitFor();
  assert.deepEqual(await p.locator("#mine bdi").allTextContents(), [title,"Image"]);
  assert.equal(await p.locator("#results").textContent(), "Results " + (apps.length+2));
  const path = await mine.first().getAttribute("href");
  assert.equal(path, "/play#mine="+app.id);
  await p.locator('#filters [value="Free on device"]').click();
  assert.equal(await mine.count(), 0);
  await p.locator("#mine-filter").click();
  assert.equal(await p.locator("#cards a:visible").count(), 0);
  // The saved-app link and the long French browse label compete for space
  // just above the phone layout. The editor label must stay on one line.
  const desktop = p.viewportSize();
  await p.locator("#language").selectOption("fr");
  for (const width of [320, 541]) {
    await p.setViewportSize({ width, height:844 });
    await fits(p);
    assert(await p.locator(".editor span").evaluate(el =>
      el.offsetHeight < 2 * parseFloat(getComputedStyle(el).lineHeight)), "split editor label at "+width);
    assert(await p.locator("#language").evaluate(el => {
      const target = el.getBoundingClientRect();
      return target.width >= 44 && [...el.closest("nav").querySelectorAll("a")].every(a => {
        const link = a.getBoundingClientRect();
        return link.right <= target.left || link.left >= target.right;
      });
    }), "language picker overlaps a link at "+width);
  }
  await p.setViewportSize(desktop);
  await p.locator("#language").selectOption("es");
  assert.equal(await p.locator("#mine-filter").textContent(), "Mis apps");
  assert.deepEqual(await p.locator("#mine bdi").allTextContents(), [title,"Image"]);
  await p.locator("#query").fill("CAFE");
  assert.equal(await mine.count(), 1);
  assert.equal(await p.locator("#empty").isVisible(), false);
  await mine.click();
  await p.frameLocator("#appframe").locator("#app-run").waitFor();
  assert.equal(await p.locator("#bar-title").textContent(), title);
  assert.equal(await p.locator("#bar .brand").getAttribute("href"), "/apps/#browse");
  assert.equal(await p.evaluate(()=>JSON.parse(localStorage.noodle_app_state).id), app.id);
  assert.equal(await p.evaluate(()=>localStorage.noodle_apps), library);
  assert.deepEqual(runs, []);
  await p.goBack();
  await mine.first().waitFor();
  assert.equal(await p.locator("#query").inputValue(), "CAFE");
  assert.equal(await p.locator("#mine-filter").getAttribute("aria-pressed"), "true");

  // A second browser profile with the same model sign-in has its own library.
  const separate = await session(browser, 390, true);
  const direct = await visit(separate, path);
  await direct.locator("#linkerr").waitFor();
  assert.equal(await direct.locator("#appframe").isVisible(), false);
  assert.equal(await direct.evaluate(()=>localStorage.noodle_apps), undefined);
  await direct.evaluate(()=>localStorage.noodle_apps = "broken");
  await direct.goto(origin+"/apps/#browse");
  await direct.locator("#save[href]").waitFor();
  assert.equal(await direct.locator("#mine a").count(), 0);
  assert.equal(await direct.locator("#cards a:visible").count(), apps.length);
  assert.equal(await direct.evaluate(()=>localStorage.noodle_apps), "broken");
  await separate.close();
  assert.equal(await p.evaluate(()=>localStorage.noodle_apps), library);

  await editor.evaluate(()=>localStorage.removeItem("noodle_apps"));
  await p.locator("#empty").waitFor();
  assert.equal(await p.locator("#saved:visible, #mine-filter:visible, #library:visible").count(), 0);
  await p.locator("#clear").click();
  assert.equal(await p.locator("#cards a:visible").count(), apps.length);
  await ctx.close();

  console.log(kind, "live saved app list, newest first, localized search, reopen by ID, Back, removal, profile isolation");
}

async function previews(browser) {
  const ctx = await session(browser, 1280, true);
  const path = "/play#app=one-photo-whole-campaign";
  const p = await visit(ctx, path);
  const frame = p.frameLocator("#appframe");
  await frame.locator(".samples button").nth(2).click();
  assert.equal(await frame.locator(".art-direction textarea").count(), 2);
  assert.equal(await frame.locator("#app-inputs textarea:visible").count(), 1);
  const sample = frame.locator(".nd-sample:visible");
  assert.equal(await sample.getAttribute("data-node"), "edit3");
  await sample.locator("img[data-zoom]").click();
  await frame.locator("dialog[open] img").waitFor();
  await p.keyboard.press("Escape");
  await frame.locator("dialog[open]").waitFor({state:"hidden"});
  await frame.locator(".use-example").click();
  await frame.locator(".use-example").waitFor({state:"hidden"});
  await p.locator("#share").click();
  await p.locator("#sm-url").waitFor();
  assert.equal(await p.locator("#sm-url").inputValue(), origin+path);
  assert.equal(await p.evaluate(()=>localStorage.noodle_apps), undefined);
  assert.deepEqual(runs, []);
  await p.keyboard.press("Escape");
  const editor = await follow(p, "#openeditor");
  await editor.waitForFunction(()=>typeof graph!=="undefined" && graph.nodes.some(n=>n.id==="edit3"));
  const campaign = JSON.parse(await site("."+apps.find(a=>a.slug==="one-photo-whole-campaign").graph));
  assert.equal(await editor.evaluate(()=>graph.nodes.length), campaign.nodes.length);
  await finishEditorLoad(editor);
  await editor.close();
  await p.close();
  const restore = await visit(ctx, "/play#app=restore-the-photo");
  const repair = restore.frameLocator("#appframe");
  const range = repair.locator(".nd-sample .photo-compare input");
  await range.waitFor({state:"attached"});
  await range.press("End");
  assert.equal(await range.inputValue(), "100");
  await repair.locator(".use-example").click();
  await repair.locator(".use-example").waitFor({state:"hidden"});
  // Even with a saved key, zooming a creator's baked sample never runs
  // the workflow, or gives the app a place in the library.
  const graph = JSON.parse(await site("examples/gallery/restore-the-photo/workflow.json"));
  const url = "data:image/png;base64,"+(await site("icon-192.png")).toString("base64");
  const spec = {v:1, graph, samples:[{id:"upscale", type:"edit", port:"image", ptype:"image", v:url}]};
  const share = await visit(ctx, "/play#a=u"+Buffer.from(JSON.stringify(spec)).toString("base64url"));
  const shared = share.frameLocator("#appframe");
  await shared.locator(".nd-sample img").click();
  await shared.locator("dialog[open] img").waitFor();
  assert.equal(await share.locator("#bar .brand").getAttribute("href"), "/");
  assert.equal(await share.evaluate(()=>localStorage.noodle_apps), undefined);
  await share.close();
  assert.deepEqual(runs, []);
  await repair.locator("#app-run").click();
  await repair.locator(".card[data-reviewed] .photo-compare img.rmain").waitFor();
  await repair.locator(".card:not(.nd-sample)").filter({hasText:"Photo review complete"}).first().waitFor();
  assert(runs.includes("/v1/images/generations") && runs.includes("/api/v1/chat/completions"));
  const broken = await visit(ctx, "/play#app=not-listed");
  await broken.locator("#linkerr").waitFor();
  assert.equal(await broken.locator("#appframe").isVisible(), false);
  await ctx.close();
  console.log(kind, "samples, no automatic calls, share, mocked repair, invalid link");
}

// Reuse the installed browser in the studio checks. Also support running
// this journey by itself when iterating on a directory or player change.
export async function checkAppDirectory(browser) {
  await directory(browser);
  await editorHome(browser);
  await savedLibrary(browser);
  await previews(browser);
  assert.deepEqual(errors, []);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const pw = await import(process.env.NANOODLE_PLAYWRIGHT
    ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
  const browser = await pw[kind].launch({executablePath:process.env["NANOODLE_"+kind.toUpperCase()]});
  try { await checkAppDirectory(browser); }
  finally { await browser.close(); }
}

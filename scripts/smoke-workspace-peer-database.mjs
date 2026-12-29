#!/usr/bin/env node
// Two windows of the editor share one browser profile. Window B fills
// localStorage, so its workspaces move to IndexedDB; from then on every reload
// reads IndexedDB. Window A was opened earlier and still saves to localStorage.
// Before the fix, A's later edit and new tab vanished on the next reload (they
// stayed only in the hidden legacy backup). Also covers a slow first database
// read in B, which moved the workspaces the same way without a full disk.
// Offline: synthetic graphs in a throwaway context, no key, no network.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, extname, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const playwright = await import(process.env.NANOODLE_PLAYWRIGHT
  ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)).href : "playwright");
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json", ".css":"text/css" };
const server = createServer((req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p === "/" || p === "/editor") p = "/index.html";
    const file = resolve(ROOT, "." + p);
    if (!file.startsWith(ROOT + sep)) { res.writeHead(403); res.end(); return; }
    const body = readFileSync(file);
    res.writeHead(200, { "Content-Type": mime[extname(file)] || "application/octet-stream" }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const origin = `http://localhost:${server.address().port}`;
const browser = await playwright.chromium.launch({ executablePath: process.env.NANOODLE_CHROMIUM || undefined, headless: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function open(context, init) {
  const page = await context.newPage();
  page.on("pageerror", e => { throw e; });
  page.on("dialog", d => d.dismiss());
  if (init) await page.addInitScript(init);
  await page.goto(origin + "/editor");
  await page.waitForFunction(() => typeof readWorkspaces === "function" && !wsRestorePending);
  await sleep(300);
  return page;
}
const setText = (page, text) => page.evaluate(text => {
  const n = graph.nodes.find(n => n.type === "text"); n.fields.text = text; save();
}, text);
const texts = page => page.evaluate(() => {
  const d = readWorkspaces();
  return d.tabs.map(t => {
    const raw = workspaceStorage.getItem(t.id === d.active ? "noodle_graph" : "noodle_ws_" + t.id);
    try { return JSON.parse(raw).nodes.map(n => n.fields?.text).filter(Boolean).join("|").slice(0, 40); } catch { return null; }
  });
});

async function scenario(name, makeB) {
  const context = await browser.newContext();
  await context.route(u => !u.href.startsWith(origin), r => r.abort());
  const A = await open(context);
  await A.evaluate(() => chooseWorkspace("t2i")); await sleep(400);
  await setText(A, "A first edit"); await sleep(500);
  const B = await makeB(context);
  await sleep(2500);
  assert.equal(await B.evaluate(() => !!wsValues), true, name + ": B now saves to IndexedDB");
  // A keeps working after B moved the workspaces.
  await setText(A, "A edit after B moved"); await sleep(500);
  await A.evaluate(() => chooseWorkspace("ask")); await sleep(400);
  await setText(A, "A new tab"); await sleep(800);
  await A.close(); await B.close();
  const C = await open(context);
  const after = await texts(C);
  assert.ok(after.some(t => t.includes("A edit after B moved")), name + ": A's edit survives reload " + JSON.stringify(after));
  assert.ok(after.some(t => t.includes("A new tab")), name + ": A's new tab survives reload " + JSON.stringify(after));
  console.log("✓ " + name + ": " + after.length + " tabs after reload, A's later work kept");
  await context.close();
}

try {
  await scenario("full localStorage in another window", async context => {
    await context.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (k, v) {
        if (this === window.localStorage && /^noodle_(graph|ws_)/.test(k) && String(v).length > 100000)
          throw new DOMException("synthetic quota", "QuotaExceededError");
        return set.call(this, k, v);
      };
    });
    const B = await open(context);
    await setText(B, "B big " + "x".repeat(150000));
    return B;
  });
  await scenario("slow first database read in another window", context => open(context, () => {
    const orig = IDBFactory.prototype.open; let first = true;
    IDBFactory.prototype.open = function (...a) {
      const req = orig.apply(this, a); if (!first) return req; first = false;
      const h = {}, proxy = {};
      for (const k of ["onsuccess", "onerror", "onupgradeneeded", "onblocked"]) Object.defineProperty(proxy, k, { set(v) { h[k] = v; }, get() { return h[k]; } });
      Object.defineProperty(proxy, "result", { get: () => req.result });
      Object.defineProperty(proxy, "error", { get: () => req.error });
      req.onupgradeneeded = e => h.onupgradeneeded?.(e);
      req.onsuccess = e => setTimeout(() => h.onsuccess?.(e), 3000);
      req.onerror = e => h.onerror?.(e);
      return proxy;
    };
  }));
} finally {
  await browser.close();
  server.close();
}

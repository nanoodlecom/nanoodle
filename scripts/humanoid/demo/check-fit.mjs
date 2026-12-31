#!/usr/bin/env node
// File download → local chat endpoint → Skeleton → browser-only Moveset.
// No credentials or external services. The transient endpoint is deliberately
// on a different origin to exercise the browser's real preflight and CSP.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";

const engine = process.env.NANOODLE_TEST_BROWSER || "chromium";
assert.ok(["chromium", "webkit", "firefox"].includes(engine));
const playwright = await import(
  process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(resolve(process.env.NANOODLE_PLAYWRIGHT)) : "playwright"
);
const dest = resolve(process.argv[2] || "humanoid-runs/demo");
const url = pathToFileURL(join(dest, "Motion-Studio.html")).href;
const scratch = mkdtempSync(join(tmpdir(), "bracken-fit-"));
const plan = `--- a/motion.json
+++ b/motion.json
@@ -1 +1 @@
-{"fit":null}
+{"fit":{"facing":"+Z","hips":35,"shoulders":58,"neck":65,"wrists":34,"reach":24.3}}`;
const requests = [],
  errors = [];
let reply = plan,
  received;
const server = createServer(async (req, res) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Private-Network": "true",
    "Content-Type": "application/json",
  };
  if (req.method === "OPTIONS") {
    res.writeHead(204, headers).end();
    return;
  }
  try {
    assert.equal(req.method, "POST");
    assert.equal(req.url, "/v1/chat/completions");
    assert.ok(!req.headers.cookie && !req.headers.authorization && !req.headers.referer);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks).toString();
    assert.ok(!body.includes("model/gltf-binary") && !body.includes("Z2xURg"));
    requests.push(JSON.parse(body));
    if (reply === null) {
      received();
      return;
    }
    res.writeHead(200, headers).end(JSON.stringify({ choices: [{ message: { content: reply } }] }));
  } catch (e) {
    errors.push(e.message);
    res.writeHead(400, headers).end();
  }
});
const executablePath = process.env["NANOODLE_" + engine.toUpperCase()] || undefined;
const browser = await playwright[engine].launch({ executablePath });
try {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = String(server.address().port);
  const page = await browser.newPage({ acceptDownloads: true });
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && r.url() !== "http://127.0.0.1:" + port + "/v1/chat/completions")
      errors.push("Unexpected network request");
  });
  await page.goto(url);
  await page.waitForSelector("#take-buttons [aria-pressed=true]");
  await page.click("#openFit");
  const fits = async () => {
    for (const width of [320, 360, 390, 414, 576, 752, 870, 1280]) {
      await page.setViewportSize({ width, height: width < 600 ? 675 : 824 });
      const over = await page.evaluate(() =>
        [document.documentElement, ...document.querySelectorAll("header,#settings,#fitDialog")].map(
          (el) => el.scrollWidth - el.clientWidth,
        ),
      );
      assert.ok(
        over.every((n) => n <= 1),
        "Overflow at " + width + "px " + over.join(","),
      );
    }
  };
  await fits();
  const run = async () => {
    await page.click("#runFit");
    await page.waitForSelector("#runFit:enabled", { state: "attached" });
  };
  await page.fill("#fitPort", "65536");
  await run();
  assert.match(await page.textContent("#fitProgress"), /65535/);
  await page.fill("#fitPort", port);
  await page.setInputFiles("#staticGLB", join(dest, "Bracken-Skeleton.glb"));
  await run();
  assert.equal(await page.getAttribute("#fitProgress", "data-error"), "true");
  assert.equal(requests.length, 0);
  await page.click("#useBracken");
  await page.fill("#fitModel", "test-local-model");
  await page.locator("#jointNotes").pressSequentially("Fit low wrists");
  assert.equal(await page.inputValue("#jointNotes"), "Fit low wrists");
  await page.uncheck("#fitVision");
  reply = plan.replace('"wrists":34', '"wrists":300');
  await run();
  assert.equal(await page.getAttribute("#fitProgress", "data-error"), "true");
  assert.equal(await page.isVisible("#fitReview"), false);
  assert.equal(requests.length, 1, "One invalid plan ends the fit");
  assert.ok(!JSON.stringify(requests[0]).includes("image_url"));
  assert.ok(JSON.stringify(requests[0]).includes("Fit low wrists"));
  assert.equal(requests[0].model, "test-local-model");
  reply = null;
  const reached = new Promise((r) => {
    received = r;
  });
  await page.click("#runFit");
  await reached;
  await page.click("#closeFit");
  await page.waitForSelector("#fitDialog", { state: "hidden" });
  assert.equal(requests.length, 2);
  reply = plan;
  await page.click("#openFit");
  await page.setInputFiles("#staticGLB", {
    name: "Fern.glb",
    mimeType: "model/gltf-binary",
    buffer: readFileSync(join(dest, "Bracken.glb")),
  });
  await page.check("#fitVision");
  await run();
  assert.equal(requests.length, 3);
  assert.ok(JSON.stringify(requests[2]).includes("data:image/jpeg;base64,"));
  assert.ok(await page.isVisible("#fitReview"), (await page.textContent("#fitProgress")).slice(0, 280));
  assert.match(await page.textContent("#fitReport"), /19 joints/);
  await fits();
  const save = async (id) => {
    const [file] = await Promise.all([page.waitForEvent("download"), page.click("#" + id)]);
    const path = join(scratch, id + ".glb");
    await file.saveAs(path);
    const b = readFileSync(path);
    assert.equal(b.readUInt32LE(8), b.length);
    return JSON.parse(b.toString("utf8", 20, 20 + b.readUInt32LE(12)));
  };
  assert.equal((await save("saveFit")).skins[0].joints.length, 19);
  await page.click("#animateFit");
  await page.waitForFunction(() => document.getElementById("name").textContent === "Fern");
  await page.click("#exports summary");
  const moves = await save("all");
  assert.equal(moves.animations.length, 24);
  assert.equal(moves.skins[0].joints.length, 19);
  assert.equal(requests.length, 3, "Animating and saving should stay offline");
  assert.deepEqual(errors, []);
  console.log("Skeleton • input checks, notes, refusal, cancellation, four views, 19 joints, 24 clips and 8 viewports");
} finally {
  await browser.close();
  server.closeAllConnections();
  server.close();
  rmSync(scratch, { recursive: true, force: true });
}

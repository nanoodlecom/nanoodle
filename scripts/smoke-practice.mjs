// The same public clips as the articles. Nothing in these workflows needs a key.
// Run with the local origin and delivery policy supplied by smoke-first-run.
import assert from "node:assert/strict";
import { verifyLinkedFrames } from "./lib/frame-check.mjs";
import { checkPlayback, durationOf } from "./lib/recording-check.mjs";
import { fieldWorkflows } from "./lib/workflow-catalog.mjs";
import { inspectNode, openOutline, zoomToNode } from "./lib/example-outline.mjs";
import { edits, changes } from "./lib/practice.mjs";

export async function verifyPractice(browser, { origin }) {
  const context = await browser.newContext({locale:"en-US", serviceWorkers:"block"});
  const writes = [];
  await context.route("**/*", route => {
    const req = route.request();
    if (req.method() !== "GET") writes.push(req.method());
    return new URL(req.url()).origin === origin && req.method() === "GET" ? route.continue() : route.abort();
  });
  try {
    for (const edit of edits) {
      const page = await context.newPage();
      await page.goto(origin+"/?product=off&na=0"+edit.href.slice(1), {waitUntil:"domcontentloaded"});
      await openOutline(page);
      const link = page.getByRole('link', {name:/See the sample result/});
      assert.equal(await link.getAttribute('href'), '/guide/local-edits#' + edit.slug, edit.slug);
      assert.equal(await link.getAttribute('target'), '_blank');
      assert.equal(await link.getAttribute('rel'), 'noopener');
      await page.locator("#egsample").click();
      assert.equal(await page.locator('.eg-current').count(), 0, edit.slug + ' sample changed selection');
      await verifyEdit(page, edit);
      assert.deepEqual(writes,[]);
      await page.close();
    }
  } finally { await context.close(); }
}

async function verifyEdit(page, edit) {
  const { slug, sink, copy } = edit;
  const comparison = page.locator('#eglesson');
  assert.equal(await page.locator('#egready').innerText(), 'Sample ready', slug);
  const resultRow = await inspectNode(page, sink);
  const inputRow = await inspectNode(page, copy.first);
  const name = edit.graph.nodes.find(n => n.id === sink).name;
  assert.equal(await inputRow.locator('p').innerText(), `Choose Run to see the result in “${name}”.`, slug);
  assert.equal(await resultRow.locator('p').innerText(), copy.practice.result, slug + ' sample result');
  assert(await comparison.isVisible(), slug + ' sample result link');
  assert.equal(await comparison.getAttribute('href'), '/guide/local-edits#' + slug);
  // Keep the output in view during playback. Following an input link
  // only highlights its wire and must never zoom to the result.
  await zoomToNode(page, sink);
  const original = await timedRun(page, edit);
  const changed = changes[slug];
  for (const [key, value] of Object.entries(changed.set)) {
    const [id, field] = key.split(".");
    await zoomToNode(page, id);
    const node = page.locator('[data-id="' + id + '"]');
    const input = node.locator('[data-f="' + field + '"]');
    if (field === "stride") await node.locator('details summary').click();
    if (typeof value === "boolean") await input.setChecked(value);
    else if (field === "dir") await input.selectOption(value);
    else await input.fill(value);
    await input.blur();
  }
  await openOutline(page);
  assert(await comparison.isVisible(), slug + ' compare edited settings');
  const revised = await resultRow.locator('p').innerText();
  assert.notEqual(revised, copy.practice.result, slug + ' stale sample check');
  if (sink === 'frames') assert.match(revised, /fewer pictures/);
  if (sink === 'mix') assert.match(revised, /Looping is off/);
  if (sink === 'short') assert.match(revised, /kitchen table/);
  await zoomToNode(page, sink);
  const result = await timedRun(page, { ...edit, ...changed });
  if (sink === 'frames') {
    assert.deepEqual(result.pictures, original.pictures.slice(1).reverse(), 'reversed lighthouse frames');
  } else if (sink === 'mix') {
    assert(original.end > 0.001 && result.end < 0.001, 'Looping should fill the last 75 ms with rain');
  } else if (sink === 'short') {
    assert(original.end > 0.01 && result.end < 0.001 && result.speech > 0.01, 'Missing words or pause at the end');
  }
}

async function timedRun(page, edit) {
  // Keep a stalled media callback from blocking the rest of the browser job.
  const slug = edit.slug + (edit.set ? ' after editing' : '');
  let timer;
  try {
    return await Promise.race([runAndCheck(page, edit), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(slug + ' did not finish in 120 seconds')), 120000);
    })]);
  } finally {
    clearTimeout(timer);
  }
}

async function runAndCheck(page, {slug, paths, sink, kind, expected, frames}) {
  const result = await page.evaluate(async ({paths,sink,kind}) => {
    for (const [id, path] of Object.entries(paths)) {
      const n = byId(id);
      if ((n.fields.video || n.fields.audio) !== path) throw new Error("Missing sample for " + id);
    }
    await runGroup([sink]);
    const errors = graph.nodes.filter(n => n.type !== "comment" && n.el.dataset.status !== "done")
      .map(n => [n.id,n.el.dataset.status,n.el.innerText.slice(-250)]);
    if (errors.length) return { errors };
    const out = byId(sink).out;
    if (kind === "images") {
      // Compare the actual JPEGs a reader can save. Redrawing successive
      // thumbnails into one small canvas can repeat the previous picture
      // on WebKit, and unrelated pictures can have the same pixel sum.
      const files = Object.values(out), pictures = [];
      const previews = byId(sink).el.querySelectorAll('.result img');
      for (const [i, url] of files.entries()) {
        const img = previews[i];
        if (!img || img.getAttribute('src') !== url) throw new Error("Missing preview for picture " + (i + 1));
        await img.decode();
        if (img.naturalWidth !== 640 || img.naturalHeight !== 360) throw new Error("Unexpected still size");
        const { bytes } = window.NanoodleEngine.dataUrlBytes(url);
        if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("Expected a JPEG");
        const hash = await crypto.subtle.digest("SHA-256", bytes);
        pictures.push(Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join(''));
      }
      return { frames:new Set(pictures).size, pictures, previews:previews.length };
    }
    const bytes = await (await fetch(out[kind])).arrayBuffer();
    const frames = kind === "video" ? window.NanoodleEngine.MP4CAT.parseMp4(new Uint8Array(bytes), true).tracks[0].samples.length : null;
    const audio = await new OfflineAudioContext(1,1,16000).decodeAudioData(bytes);
    const samples = audio.getChannelData(0);
    const peak = part => part.reduce((p,v) => Math.max(p, Math.abs(v)), 0);
    return { duration:audio.duration, tail:peak(samples.subarray(-32000)), frames,
      end:peak(samples.subarray(-1200)), speech:peak(samples.subarray(56000,59200)) };
  },{ paths, sink, kind });
  assert.ok(!result.errors,slug+" "+JSON.stringify(result.errors));
  if (kind === "images") {
    assert.equal(result.frames,expected,slug);
    assert.equal(result.previews,expected,slug + ' stale preview');
  } else {
    const preview = page.locator('[data-id="' + sink + '"] .result ' + kind);
    const previewDuration = await durationOf(preview);
    assert.ok(Math.abs(previewDuration - expected) < 0.04, slug+" preview duration "+previewDuration);
    if (kind === "video") assert.equal(result.frames,frames,slug+" saved every frame");
    assert.ok(Math.abs(result.duration - expected) < 0.04, slug+" duration "+result.duration);
    assert.ok(result.tail > 0.0001,slug+" lost its audio");
  }
  console.log("✓ " + slug + " from saved files", result);
  return result;
}
// Public article inputs may be previewed, but only the local edits above
// can be run here. The request log also catches accidental preloading.
export async function verifyInputPreviews({ open, requests, width }) {
  const inputs = graph => graph.nodes.filter(n => n.type === "vupload" || n.type === "aupload");
  const seen = new Set();
  const recordings = () => requests.filter(path => /\.(?:mp3|mp4|wav)$/.test(path));
  async function preview(flow, retry = true) {
    const local = edits.includes(flow);
    const before = recordings().length;
    const page = await open(flow.slug, flow.href);
    const browser = page.context().browser();
    const pageEvent = browser?.browserType().name() === "webkit" && new Promise(done => {
      for (const event of ["close", "crash", "pageerror"]) page.once(event, () => done(event));
    });
    if (local) {
      await page.locator("#egsample").click();
      assert.ok(await page.locator("#egpanel").isHidden(), flow.slug + " opened the outline on sample import");
      assert.equal(await page.locator(".eg-current").count(), 0, flow.slug + " zoomed on sample import");
    }
    const nodes = inputs(flow.graph);
    const pressed = [];
    for (const {id, fields, type} of nodes) {
      const path = local ? flow.paths[id] : fields.video || fields.audio;
      const kind = type === "vupload" ? "video" : "audio";
      const node = page.locator('[data-id="' + id + '"] [data-uprev]');
      await zoomToNode(page, id);
      const button = node.getByRole("button", { name: new RegExp("^Play " + kind) });
      if (kind === "video") await button.locator("img").evaluate(img => img.decode());
      assert(await button.evaluate(b => b.offsetHeight >= 44), path + " play target");
      assert(await button.evaluate(b => b.getAttribute("aria-label").startsWith(b.textContent.trim() + " · ")),
        path + " play control must start with its visible action and duration");
      assert.deepEqual(recordings().slice(before), pressed, path + " loaded before Play");
      if (width < 600) await button.click();
      else await button.press("Enter");
      const media = node.locator(kind);
      try {
        assert.equal(await media.evaluate(checkPlayback, path), path);
      } catch (error) {
        // WebKit can reject the evaluation just before reporting a lost page.
        if (!pageEvent || error.message !== "locator.evaluate: Target page, context or browser has been closed") throw error;
        const event = await Promise.race([pageEvent, new Promise(done => setTimeout(done, 1000, "no close event"))]);
        const reason = browser.isConnected() ? event : "browser disconnected";
        const reopen = retry && reason === "close";
        console.warn(width + "px: WebKit lost the " + flow.slug + " playback target (" + reason + "). " +
          (reopen ? "Checking the whole preview again." : "Stopping."));
        if (!reopen) throw error;
        assert.deepEqual(recordings().slice(before), [...pressed, "/" + path], path + " before page loss");
        return preview(flow, false);
      }
      const measured = await media.evaluate((el, path) => ({
        duration: el.duration,
        seconds: el.tagName === "VIDEO" ? inputVideoMeasuredSecs(path) : avatarMeasuredSecs(path),
      }), path);
      assert.ok(Math.abs(measured.seconds - measured.duration) < 0.06, path + " duration for estimates");
      pressed.push("/" + path);
      assert.deepEqual(recordings().slice(before), pressed, path + " should only load once");
      assert.equal(await page.evaluate(({id, kind}) => byId(id).fields[kind], {id, kind}), path);
      seen.add(path);
    }
    // Test each editor result once per browser, with no credentials.
    if (local && width < 600) {
      await verifyEdit(page, flow);
      if (flow.slug === "inspect-four-frames") await verifyLinkedFrames(page);
    }
  }
  for (const flow of [...edits, ...fieldWorkflows.filter(w => inputs(w.graph).length)]) await preview(flow);
  console.log(width + "px: played, sought and replayed " + seen.size + " original inputs");
}

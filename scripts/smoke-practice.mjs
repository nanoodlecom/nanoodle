// The same public clips as the articles. Nothing in these workflows needs a key.
// Run with the local origin and delivery policy supplied by smoke-first-run.
import assert from "node:assert/strict";
import { edits } from "./lib/practice.mjs";

export async function verifyPractice(browser, { origin }) {
  const context = await browser.newContext({locale:"en-US", serviceWorkers:"block"});
  const writes = [];
  await context.route("**/*", route => {
    const req = route.request();
    if (req.method() !== "GET") writes.push(req.method());
    return new URL(req.url()).origin === origin && req.method() === "GET" ? route.continue() : route.abort();
  });
  try {
    for (const {slug, href, paths, sink, kind, expected, frames} of edits) {
      const page = await context.newPage();
      await page.goto(origin+"/?product=off&na=0"+href.slice(1), {waitUntil:"domcontentloaded"});
      await page.locator("#egsample").click();
      await page.waitForFunction(() => typeof byId === "function" && !document.getElementById("egstep").hidden);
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
          const files = Object.values(out);
          for (const url of files) {
            const img = new Image();
            img.src = url;
            await img.decode();
            if (img.naturalWidth !== 640 || img.naturalHeight !== 360) throw new Error("Unexpected still size");
          }
          return { frames:new Set(files).size };
        }
        if (kind === "video") {
          const media = byId(sink).el.querySelector("video");
          if (!media.readyState) await new Promise((resolve,reject) => {
            media.onloadedmetadata = resolve;
            media.onerror = () => reject(new Error("No video track"));
          });
          if (!media.videoWidth) throw new Error("No picture in " + sink);
        }
        const bytes = await (await fetch(out[kind])).arrayBuffer();
        const frames = kind === "video" ? window.NanoodleEngine.MP4CAT.parseMp4(new Uint8Array(bytes), true).tracks[0].samples.length : null;
        const audio = await new OfflineAudioContext(1,1,16000).decodeAudioData(bytes);
        let tail = 0;
        for (const v of audio.getChannelData(0).subarray(-32000)) tail = Math.max(tail,Math.abs(v));
        return { duration:audio.duration, tail, frames };
      },{ paths, sink, kind });
      assert.ok(!result.errors,slug+" "+JSON.stringify(result.errors));
      if (kind === "images") assert.equal(result.frames,expected,slug);
      else {
        if (kind === "video") assert.equal(result.frames,frames,slug+" saved every frame");
        assert.ok(Math.abs(result.duration - expected) < 0.04, slug+" duration "+result.duration);
        assert.ok(result.tail > 0.0001,slug+" lost its audio");
      }
      assert.deepEqual(writes,[]);
      console.log("✓ " + slug + " from saved files", result);
      await page.close();
    }
  } finally { await context.close(); }
}

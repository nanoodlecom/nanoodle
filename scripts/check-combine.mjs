#!/usr/bin/env node
// Run the editor bundle and the copy shipped inside offline apps on the same
// local clips. Also guard against a hand-written parser creeping back in.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

async function extractMP4CAT(file) {
  const page = readFileSync(join(root, file), "utf8");
  const bundle = /<script id="njs-engine"[^>]*>([\s\S]+?)<\/script>/;
  const source = file === "index.html"
    ? readFileSync(join(root, "vendor/njs-engine.js"), "utf8") : page.match(bundle)?.[1];
  const hand = page.replace(bundle, "");
  if (!source || !hand.includes("combineBrowserVideos(") || !hand.includes("MP4CAT")
      || hand.includes("function parseMp4(")) throw new Error("check-combine: wrong MP4 source in " + file);
  // Some browsers can play both shots but cannot record a new file.
  // Offer the same way forward in the editor and the exported player.
  const picker = hand.match(/^([ \t]*)function pickVideoMime\(\)\{[\s\S]*?\n\1\}/m)?.[0];
  assert(picker, file);
  const choose = new Function("MediaRecorder", picker + "\nreturn pickVideoMime();");
  for (const recorder of [undefined, {}, { isTypeSupported:() => false }]) {
    assert.throws(() => choose(recorder), /can’t save.*another browser/, file);
  }
  assert.equal(choose({ isTypeSupported:m => m === "video/webm" }), "video/webm");
  // Firefox accepts a VP8-only string in a probe but refuses to record sound with it.
  assert.equal(choose({ isTypeSupported:m => /webm;codecs=vp8/.test(m) }), "video/webm;codecs=vp8,opus");
  assert.equal(choose({ isTypeSupported:() => true }), "video/mp4;codecs=avc1.42E01E");
  // Exercise the actual browser dispatcher and its preflight, not just the MP4 helper.
  // A compatible pair of clips should need no renderer, network or provider.
  const local = (url, options) => {
    assert.match(String(url), /^blob:/);
    return fetch(url, options);
  };
  const browser = { fetch: local };
  browser.document = { body: {}, defaultView: browser };
  new Function("window", "globalThis", "fetch", source)(browser, browser, local);
  const { Workflow, MP4CAT } = browser.NanoodleEngine;
  const clips = [A, B].map((bytes, i) => ({ id: "clip" + i, type: "vupload",
    fields: { video: "data:video/mp4;base64," + Buffer.from(bytes).toString("base64") } }));
  const graph = {
    nodes: [...clips, { id: "joined", type: "combine", fields: { dedup: "false" } }],
    links: clips.map(({ id }, i) => ({ from: { node: id, port: "video" }, to: { node: "joined", port: "vid" + (i + 1) } })),
  };
  const run = await Workflow.fromJSON(graph, { quiet: true, fetch: local }).run();
  const output = run.nodes.joined.out.video;
  assert.match(output, /^data:video\/mp4;base64,/);
  assert.deepEqual(Buffer.from(output.split(",")[1], "base64"), Buffer.from(MP4CAT.concatMp4([A, B], { dedup: false })), file);
  return MP4CAT;
}

const A = new Uint8Array(readFileSync(join(root, "scripts/fixtures/clipA.mp4")));
const B = new Uint8Array(readFileSync(join(root, "scripts/fixtures/clipB.mp4")));

let failed = 0;

function runEngine(label, MP4CAT) {
  console.log("• " + label);
  const ok = (cond, msg) => { if (cond) { console.log("  ✓ " + msg); } else { console.error("  ✗ " + msg); failed++; } };
  const trackOf = (buf, kind) => MP4CAT.parseMp4(buf).tracks.find(t => t.kind === kind);
  const dur = (t) => t.samples.reduce((a, s) => a + s.dur, 0) / t.timescale;

  const va = trackOf(A, "video"), aa = trackOf(A, "audio");
  const vb = trackOf(B, "video"), ab = trackOf(B, "audio");

  ok(MP4CAT.isMp4(A) && MP4CAT.isMp4(B), "fixtures sniff as mp4");
  ok(MP4CAT.mp4ParamsMatch([A, B]) === true, "matching fixtures pass the remux gate");

  const out = MP4CAT.concatMp4([A, B], { dedup: false });
  ok(MP4CAT.isMp4(out), "remux output is a valid mp4 (ftyp)");
  const vo = trackOf(out, "video"), ao = trackOf(out, "audio");

  ok(vo.samples.length === va.samples.length + vb.samples.length,
     "video sample count == sum (" + vo.samples.length + " == " + va.samples.length + "+" + vb.samples.length + ")");
  // The audio track surviving the concat is the #119 root-cause guard: the old recorder mangled it.
  // Sound packets never end exactly with the picture. The ones past the end of a clip are left out,
  // so that the next clip's sound starts with its own picture: the delay must not grow with each clip.
  const packets = (buf, samples) => samples.map((x) => Buffer.from(buf.subarray(x.offset, x.offset + x.size)).toString("base64"));
  const kept = ao ? ao.samples.length - ab.samples.length : -1;
  ok(ao && assert.deepEqual(packets(out, ao.samples), [...packets(A, aa.samples).slice(0, kept), ...packets(B, ab.samples)]) === undefined,
     "audio track survives, in order, with every packet of the last clip (" + (ao ? ao.samples.length : "MISSING") + ")");
  const packet = aa.samples[0].dur / aa.timescale;
  const secondSound = ao.samples.slice(0, kept).reduce((a, x) => a + x.dur, 0) / ao.timescale;
  ok(aa.samples.length - kept <= 2 && Math.abs(secondSound - dur(va)) <= packet / 2,
     "the second clip's sound starts with its picture (" + ((secondSound - dur(va)) * 1000).toFixed(1) + " ms off)");

  const expVideo = dur(va) + dur(vb), expAudio = dur(aa) + dur(ab);
  const oneFrame = 1 / (va.samples.length / dur(va));
  ok(Math.abs(dur(vo) - expVideo) <= oneFrame, "video duration == sum within one frame (" + dur(vo).toFixed(3) + "s)");
  ok(Math.abs(dur(ao) - expAudio) <= 0.05, "audio duration == sum (" + dur(ao).toFixed(3) + "s)");

  // dedup must drop exactly one video sample per later clip (and NOT touch audio).
  const outD = MP4CAT.concatMp4([A, B], { dedup: true });
  const voD = trackOf(outD, "video"), aoD = trackOf(outD, "audio");
  ok(voD.samples.length === va.samples.length + vb.samples.length - 1, "dedup drops exactly one video sample");
  ok(aoD.samples.length === ao.samples.length, "dedup leaves audio untouched");

  const indexed = MP4CAT.parseMp4(A, true).tracks;
  ok(indexed.length === 1 && indexed[0].kind === "video" && indexed[0].samples.length === va.samples.length,
    "indexed reads use the same video samples");
  const C = new Uint8Array(readFileSync(join(root, "scripts/fixtures/clipC.mp4")));
  ok(!MP4CAT.mp4ParamsMatch([A,C]), "different sizes and audio settings require decoding");
  ok(MP4CAT.mp4ParamsMatch([A, A, B]) === true, "3-clip matching set passes the gate");

  return out;
}

const outIndex = runEngine("index.html (editor)", await extractMP4CAT("index.html"));
const outPlay = runEngine("play.html (exported app RUNTIME_JS)", await extractMP4CAT("play.html"));

// The two engines must remux to byte-identical output — same lossless copy, no divergence.
const same = outIndex.length === outPlay.length && outIndex.every((b, i) => b === outPlay[i]);
if (same) console.log("  ✓ both engines produce byte-identical remux output (" + outIndex.length + " bytes)");
else { console.error("  ✗ engines diverge: index=" + outIndex.length + "B play=" + outPlay.length + "B"); failed++; }

if (failed) { console.error("✗ check-combine: " + failed + " assertion(s) failed."); process.exit(1); }
console.log("✓ Combine remux produces an exact-duration, correctly-tracked mp4 in both engines.");

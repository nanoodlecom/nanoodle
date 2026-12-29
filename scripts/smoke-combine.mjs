// Mixed clips like the train example exercise both encoders. clipA.mp4 is a
// 4:3 red frame with 44.1 kHz mono audio. clipC.mp4 is a wide blue frame:
// ffmpeg -f lavfi -i color=blue:s=192x96:r=25:d=1 -f lavfi -i sine=frequency=880:sample_rate=32000:duration=1 \
//   -c:v libx264 -preset ultrafast -c:a aac -ac 2 -b:a 48k -movflags +faststart clipC.mp4
import assert from "node:assert/strict";
import { join } from "node:path";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const ids = ["clipA", "clipC"];
const graph = {
  v:1, nodes:[
    ...ids.map((id,i) => ({ id, name:id, type:"vupload", fields:{}, x:30, y:30 + i*350 })),
    { id:"cut", name:"Both shots", type:"combine", x:370, y:130, fields:{ dedup:"false" } },
    { id:"extract", type:"extractaudio", x:370, y:430, fields:{} },
    { id:"sound", type:"trim", x:710, y:430, fields:{ start:0.2, length:0.4 } },
  ],
  links:[
    ...ids.map((id,i) => ({ id:"wire"+i, from:{ node:id, port:"video" }, to:{ node:"cut", port:"vid"+(i+1) } })),
    { id:"audio", from:{node:"clipA",port:"video"}, to:{node:"extract",port:"video"} },
    { id:"trim", from:{node:"extract",port:"audio"}, to:{node:"sound",port:"audio"} },
  ],
};

async function checkRecording(output, label) {
  await output.waitFor({ state:"attached", timeout:20000 });
  const result = await output.evaluate(async video => {
    const bytes = await (await fetch(video.src)).arrayBuffer();
    const ac = new OfflineAudioContext(1,1,16000);
    const audio = await ac.decodeAudioData(bytes);
    const samples = audio.getChannelData(0);
    const peak = start => {
      let max = 0;
      for (const v of samples.subarray(start*audio.sampleRate,(start+0.3)*audio.sampleRate)) {
        max = Math.max(max,Math.abs(v));
      }
      return max;
    };
    // Play the blob. MediaRecorder output need not have a seek table.
    const v = document.createElement("video");
    v.muted = v.playsInline = true;
    v.src = video.src;
    const canvas = document.createElement("canvas");
    canvas.width = 160;
    canvas.height = 120;
    const ctx = canvas.getContext("2d",{willReadFrequently:true});
    let red = false, blue = false, bars = false;
    await new Promise((resolve,reject) => {
      const timer = setTimeout(() => reject(new Error("recording did not finish")), 12000);
      v.onended = () => { clearTimeout(timer); resolve(); };
      v.onerror = () => reject(new Error("recording did not decode"));
      const sample = () => {
        ctx.drawImage(v,0,0,160,120);
        const center = ctx.getImageData(80,60,1,1).data;
        if (center[0] > 180) red = true;
        if (red && center[2] > 180) {
          blue = true;
          if (ctx.getImageData(80,6,1,1).data[2] < 30) bars = true;
        }
        if (!v.ended) v.requestVideoFrameCallback(sample);
      };
      v.requestVideoFrameCallback(sample);
      v.play().catch(reject);
    });
    return { red, blue, bars, duration:audio.duration, first:peak(0.4), second:peak(audio.duration-0.55) };
  });
  const detail = label+" "+JSON.stringify(result);
  assert.ok(result.duration > 1.6 && result.duration < 3.6,detail);
  assert.ok(result.first > 0.01 && result.second > 0.01,detail);
  assert.ok(result.red && result.blue && result.bars,detail);
}

async function checkTrim(output, label) {
  await output.waitFor({ state:"attached", timeout:15000 });
  const { duration, peak } = await output.evaluate(async el => {
    const ab = await (await fetch(el.src)).arrayBuffer();
    const data = await new OfflineAudioContext(1,1,16000).decodeAudioData(ab);
    return { duration:data.duration, peak:Math.max(...data.getChannelData(0)) };
  });
  assert.ok(Math.abs(duration-0.4) < 0.01 && peak > 0.01,label+" trimmed audio");
}

export async function verifyCombine(browser, { origin, root }) {
  const context = await browser.newContext({locale:"en-US", serviceWorkers:"block"});
  const offline = await browser.newContext({locale:"en-US", offline:true, serviceWorkers:"block"});
  const dir = await mkdtemp(join(tmpdir(),"nanoodle-combine-"));
  const writes = [];
  await context.route("**/*", route => {
    const req = route.request();
    if (req.method() !== "GET") writes.push(req.method());
    return new URL(req.url()).origin === origin && req.method() === "GET" ? route.continue() : route.abort();
  });
  const file = id => join(root,"scripts/fixtures",id+".mp4");
  const hash = "#g="+gzipSync(JSON.stringify(graph)).toString("base64url");
  const replay = async (app, label) => {
    for (const id of ids) await app.getByLabel(id).setInputFiles(file(id));
    await app.locator("#app-inputs video").nth(1).waitFor({state:"attached"});
    await app.locator("#app-run").click();
    await checkRecording(app.locator("#app-output video"), label);
    await checkTrim(app.locator("#app-output audio"), label);
  };
  try {
    const page = await context.newPage();
    // The opt-out disables network delegation. Local tools still load on demand.
    await page.goto(origin+"/?product=off&na=0&engine=play"+hash);
    assert.equal(await page.locator('[data-id="cut"] [data-f="dedup"]').isChecked(), false);
    for (const id of ids) {
      await page.locator('[data-id="'+id+'"] input[type=file]').setInputFiles(file(id));
      await page.waitForFunction(id => byId(id)?.fields.video, id);
    }
    await page.evaluate(() => runGroup(["cut","sound"]));
    await checkRecording(page.locator('[data-id="cut"] video'), "editor");
    await checkTrim(page.locator('[data-id="sound"] .result audio'), "editor");
    // Exercise the recorder path with Firefox's stream-level frame control.
    // The offline export gets a fresh context with all codecs available.
    await page.addInitScript(() => {
      Object.defineProperty(window,"AudioEncoder",{value:undefined});
      const canvas = HTMLCanvasElement.prototype, capture = canvas.captureStream;
      canvas.captureStream = function (...args) {
        const stream = capture.apply(this, args), [track] = stream.getVideoTracks();
        if (track?.requestFrame) {
          stream.requestFrame = track.requestFrame.bind(track);
          Object.defineProperty(track, "requestFrame", { value:undefined });
        }
        return stream;
      };
    });
    await page.goto(origin+"/play"+hash);
    const app = page.frameLocator("#appframe");
    await replay(app, "player");
    assert.equal(await app.locator("body").evaluate(() => typeof AudioEncoder), "undefined");
    const [download] = await Promise.all([page.waitForEvent("download"), page.locator("#export").click()]);
    const saved = join(dir,"cut.html");
    await download.saveAs(saved);
    const standalone = await offline.newPage();
    await standalone.goto(pathToFileURL(saved).href);
    await replay(standalone, "offline export");
    // Soundtrack also captures the canvas when its fast MP4 path isn't available.
    const score = {
      v:1, nodes:[...graph.nodes.filter(n => n.id === "clipA" || n.id === "extract"),
        { id:"score", name:"Scored shot", type:"soundtrack", x:720, y:140, fields:{} }],
      links:[graph.links.find(w => w.id === "audio"),
        { id:"picture", from:{node:"clipA",port:"video"}, to:{node:"score",port:"video"} },
        { id:"music", from:{node:"extract",port:"audio"}, to:{node:"score",port:"audio"} }],
    };
    // A fragment change alone would keep the previous app mounted.
    await page.goto("about:blank");
    await page.goto(origin+"/play#g="+gzipSync(JSON.stringify(score)).toString("base64url"));
    await app.getByLabel("clipA").setInputFiles(file("clipA"));
    await app.locator("#app-inputs video").waitFor({ state:"attached" });
    await app.locator("#app-run").click();
    const scored = app.locator("#app-output video");
    await scored.waitFor({ state:"attached", timeout:20000 });
    const sound = await scored.evaluate(async video => {
      const bytes = await (await fetch(video.src)).arrayBuffer();
      const track = await new OfflineAudioContext(1,1,16000).decodeAudioData(bytes);
      return { seconds:track.duration, audible:track.getChannelData(0).some(x => Math.abs(x) > 0.01) };
    });
    assert.ok(sound.audible && sound.seconds > 0.65 && sound.seconds < 3, JSON.stringify(sound));
    assert.deepEqual(writes,[]);
    console.log("✓ editor, player and offline export join mixed clips, retain audio and trim an extracted track");
  } finally {
    await Promise.all([context.close(), offline.close()]);
    await rm(dir,{ recursive:true, force:true });
  }
}

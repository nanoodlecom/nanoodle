#!/usr/bin/env node
// node scripts/gen-model-samples.mjs builds the picker's small, silent previews with FFmpeg.
// The source files are existing Nanoodle captures. --check reads the same inputs and the
// shipped bytes, and needs neither FFmpeg nor a provider. Never run a workflow here.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { allSamples, reruns } from "./lib/workflow-catalog.mjs";
import { imageSize } from "./lib/image-dimensions.mjs";

const root = fileURLToPath(new URL("../", import.meta.url)), dir = "media/model-samples/";
const read = file => readFileSync(root + file);
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

// A capture's graph records the model and prompt. The newer workflow can name an
// entirely different model. Each pair joins a graph node to its recorded output index.
// Slots 0 and 2 in the night film are the day still and clip, 1 is a second input.
const sets = [
  { key:"bike", title:"Bicycle poster", slug:"image-model-arena", rows:[["n3",0],["n5",2],["n6",3]] }, // Krea (n4) retired
  { key:"ducks", title:"Five ducks", slug:"image-model-arena", rerun:true, rows:[["n3",0],["n4",1],["n5",2],["n6",3]] },
  { key:"ramen", title:"Ramen poster", slug:"flux3-seedream-ideogram-arena", rows:[["n3",0],["n4",1],["n5",2],["n6",3],["n7",4]] },
  { key:"fox", title:"Fox in a mug · GIF", slug:"one-prompt-looping-gif", rerun:true, rows:[["flare",0],["sunburst",1]] },
  { key:"dragon", title:"Dragon sticker", slug:"sketch-to-svg", rows:[["paint",0]] },
  { key:"train", slug:"photo-to-video", rerun:true, rows:[["n3",0]], frame:1 },
  { key:"night", slug:"day-to-night", rows:[["clip",2]], frame:0, end:1 },
  { key:"mill", slug:"tiny-world-film", rows:[["n4",1]], frame:0 }, // before the sound-effects step
  { key:"cat", rows:[["n6",0]], frame:1 }, // signed-out starter, captured in 1d433440
  { key:"orbit", slug:"orbit-the-character", rows:[["n4",1]], frame:0 },
  { key:"lake", slug:"add-snow-to-a-clip", rows:[["plain",1]], frame:0 }, // before the weather edit
  { key:"tea", slug:"photo-to-video", rows:[["n3",0]] }, // only the still brief survived
  { key:"balloon", title:"Two balloons", slug:"grok-heygen-minimax-video-arena", rerun:true, rows:[["n3",0],["n4",1],["n5",2]] },
];

export function modelSamples(write = false){
  const digest = createHash("sha256").update(readFileSync(fileURLToPath(import.meta.url)));
  const files = new Set(), samples = [];
  if(write) mkdirSync(root + dir, { recursive:true });
  function encode(input, key, clip, seek = 0){
    const file = key + (clip ? ".mp4" : ".webp");
    assert(!files.has(file) && /^[a-z0-9-]+$/.test(key));
    files.add(file);
    if(write){
      const args = clip
        ? ["-vf", "scale=448:-2:flags=lanczos,format=yuv420p", "-c:v","libx264","-crf","26","-preset","slow","-movflags","+faststart"]
        : ["-frames:v","1","-vf","scale=352:-2:flags=lanczos","-c:v","libwebp","-quality","79"];
      execFileSync(process.env.FFMPEG || "ffmpeg", ["-v","error","-y","-threads","2","-i",input,"-map","0:v:0","-an","-map_metadata","-1",
        "-ss",String(seek),"-threads","2",...args,dir + file], { cwd:root });
    }
    const data = read(dir + file);
    digest.update(file).update(sha(data));
    if(clip){
      assert(data.length < 350000 && data.includes("avc1") && !data.includes("soun"), file + " must be a small, silent clip");
      assert(data.indexOf("moov") > 0 && data.indexOf("moov") < data.indexOf("mdat"), file + " needs faststart");
    } else assert(data.length < 40000 && imageSize(data)?.w === 352, file + " must be a small thumbnail");
    return key;
  }
  for(const set of sets){
    const original = allSamples.find(row => row.slug === set.slug);
    const run = set.rerun ? reruns[set.slug] : original;
    const graphFile = set.slug ? "examples/gallery/" + (set.rerun ? original.workflow : set.slug + "/graph.json") : "noodle-graph.json";
    const graph = read(graphFile);
    if(set.slug) assert.equal(sha(graph), set.rerun ? run.workflowSha256 : run.graphSha256, graphFile);
    const { nodes, links } = JSON.parse(graph);
    const node = id => nodes.find(n => n.id === id);
    const from = (n, port) => node(links.find(l => l.to.node === n.id && l.to.port === port)?.from.node);
    function source(i){
      const out = run?.outputs[i];
      const path = set.slug ? "examples/gallery/" + out.src : ["demo-sample.mp4","demo-sample.jpg"][i];
      const hash = sha(read(path));
      if(out?.sha256) assert.equal(hash, out.sha256, path);
      digest.update(path).update(hash);
      return path;
    }
    const group = { title:set.title, items:[] };
    for(const [id, i] of set.rows){
      const n = node(id), mode = { image:"gen", tvideo:"t2v", ivideo:"i2v" }[n.type];
      const prompt = from(n,"prompt")?.fields.text || n.fields.prompt;
      assert(mode && prompt && n.fields.model);
      if(group.items.length){
        assert.equal(mode, group.mode);
        assert.equal(prompt, group.prompt, "Only compare outputs from the same prompt");
      } else {
        group.mode = mode;
        group.prompt = prompt;
        if(mode === "i2v"){
          assert(from(n,"image"));
          if(set.frame == null) group.stillPrompt = from(from(n,"image"),"prompt").fields.text;
          else group.frame = encode(source(set.frame), set.key + "-frame", false);
          assert.equal(!!from(n,"endframe"), set.end != null);
          if(set.end != null) group.end = encode(source(set.end), set.key + "-end", false);
        }
      }
      const input = source(i), key = set.key + "-" + i, animated = /\.(gif|mp4)$/.test(input);
      const item = { id:n.fields.model, key };
      if(animated){
        encode(input, key, true);
        item.clip = true;
      }
      encode(input, key, false, !animated ? 0 : mode === "gen" ? .45 : Number(n.fields.duration)/2);
      if(mode !== "gen") item.settings = n.fields.resolution + " · " + n.fields.duration + " s";
      group.items.push(item);
    }
    samples.push(group);
  }
  assert.deepEqual(readdirSync(root + dir).sort(), [...files].sort(), "Remove unreferenced previews");
  const html = read("index.html").toString(), anchor = /\/\/ BEGIN model samples[\s\S]*?\/\/ END model samples/;
  const literal = samples.map(s => "  " + JSON.stringify(s).replaceAll("<","\\u003c")).join(",\n");
  const result = "// BEGIN model samples · scripts/gen-model-samples.mjs · " + digest.digest("hex") +
    "\nconst MODEL_SAMPLE_SETS = [\n" + literal + "\n];\n// END model samples";
  assert(anchor.test(html));
  if(write) writeFileSync(root + "index.html", html.replace(anchor, ()=> result));
  else assert(html.match(anchor)[0] === result, "Sample sources, prompts or previews changed. Review and run node scripts/gen-model-samples.mjs");
  return samples;
}

if(import.meta.url === pathToFileURL(process.argv[1]).href){
  console.log("✓ " + modelSamples(!process.argv.includes("--check")).length + " model sample sets");
}

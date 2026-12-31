// Build the portable audition from the SDK and a successfully played Star Catcher.
// No credentials, recorded utterances, browser voices or network requests.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const files = resolve(process.argv[2] || "face-runs");
const sdk = resolve(process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url)), "src");
const { unpackGame } = await import(pathToFileURL(resolve(sdk, "game-kit.mjs")));
const { art } = unpackGame(readFileSync(resolve(files, "star-catcher.html"),"utf8"));
assert.ok(art.model && !art.audio);
const read = file => readFileSync(new URL(file,import.meta.url));
const utf8 = file => read(file).toString();
const branding = path => read("../../brand/nanoodle-v1.0.0/"+path);
const graph = name => JSON.parse(utf8("../../examples/face/"+name+".json"));
const source = {
  solo:graph("voice-game"), pip:graph("pip-dialogue"),
  takes:JSON.parse(utf8("../../vendor/face/voice.json")).particlegan.delivery.priorIds,
  stars:utf8("star-catcher.html"), echo:utf8("../../examples/face/echo-steps/game.txt"),
  model:art.model, rig:read("../../examples/face/pip-rig.glb").toString("base64"),
};
// The engine uses Function.toString to install the kits in an isolated page.
// Keep function names and the references between them intact.
const engine = execFileSync(process.env.ESBUILD || "esbuild",[
  "--bundle","--platform=browser","--format=iife","--global-name=VoiceLab","--target=es2022","--charset=utf8",
],{
  cwd:sdk,maxBuffer:8*1024*1024, encoding:"utf8",
  input:[
    'export { stageKit } from "./stage-kit.mjs";',
    'export { voicePreview } from "./voice/player.mjs";',
    'export { voiceSettings } from "./voice/settings.mjs";',
    'export { voicePlanner } from "./voice/plan.mjs";',
    'export { VOICE } from "./page-assets/face/voice.mjs";',
    'export { PHONES } from "./page-assets/face/phones.mjs";',
    'export { gamePage } from "./game-kit.mjs";',
  ].join("\n"),
});
let page=utf8("voice-preview.html");
const credits=[readFileSync(resolve(sdk,"../LICENSE"),"utf8"),branding("fonts/Manrope-OFL.txt"),utf8("../../vendor/face/NOTICE.md")].join("\n\n");
const embed=js=>js.replaceAll("<!--","\\x3c!--").replace(/<\/script/gi,"<\\/script");
for (const [token,replacement] of [
  ["/*FONT*/",branding("fonts/manrope-latin-variable.woff2").toString("base64")],
  ["<!--WORDMARK-->",branding("assets/wordmark-gradient.svg").toString()],
  ["/*ENGINE*/",embed("/* "+credits.replaceAll("*/","* /")+" */\n"+engine)],
  ["/*PREVIEW*/",embed(utf8("voice-preview.js").replace("/*SOURCE*/",()=>JSON.stringify(source).replaceAll("<","\\u003c")))],
]) {
  assert.equal(page.split(token).length,2,token);
  page=page.replace(token,()=>replacement);
}
writeFileSync(resolve(files,"voice-preview.html"),page);
console.log("Built voice-preview.html",Buffer.byteLength(page),"bytes");

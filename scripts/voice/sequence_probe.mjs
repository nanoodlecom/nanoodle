/** Exercise the actual int8 player, independently of Python weight decoding. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const load = path => import(pathToFileURL(resolve(root, "src", path + ".mjs")));
const { convolve } = await load("face/temporal");
const { makeSpeller } = await load("face/align");
const { articulator, voiceLayers, sequenceLayers, voiceKey } = await load("voice/network");
const weights = name => import(pathToFileURL(resolve(process.argv[2], name + ".mjs")));
const { PHONES } = await weights("phones");
const { group, x, keys, words } = JSON.parse(readFileSync(0, "utf8"));

if (words) {
  const spell = makeSpeller({ ...PHONES, common: {} }, PHONES.phones.length, layers => {
    const select = sequenceLayers(PHONES, voiceLayers(PHONES.counts)(layers));
    return word => select(voiceKey(word));
  }, convolve);
  process.stdout.write(JSON.stringify(words.map(spell)));
} else {
  const { VOICE } = await weights("voice");
  const model = group === "phones" ? PHONES : group === "affinity" ? VOICE.accents.affinity : VOICE[group];
  const channels = x[0].length, input = Float32Array.from(x.flat());
  let predict;
  if (group === "filter") {
    const net = articulator(model);
    predict = key => net(input, channels, undefined, key);
  } else {
    const layers = voiceLayers(model.counts)(model.layers);
    const slope = group === "phones" ? 0 : model.slope ?? 0.1;
    for (const layer of layers.slice(0, -1)) layer.slope = slope;
    const select = sequenceLayers(model, layers);
    predict = key => convolve(input, channels, select(key));
  }
  process.stdout.write(JSON.stringify(keys.map(key => Array.from(predict(key)))));
}

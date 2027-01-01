/** Compare a phrase with and without a specified duration, pitch and energy movement. */
import { readFileSync, writeFileSync } from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
const engine = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const {articulator} = await import(pathToFileURL(resolve(engine,"src/voice/network.mjs")));
const {VOICE} = await import(pathToFileURL(resolve(process.argv[2])));
const size = Number(process.argv[3]);
const info = JSON.parse(readFileSync(0,"utf8"));
const features = new Float32Array(info.x), changes = new Float32Array(info.emphasis);
const predict = articulator(VOICE.filter);
for (const take of [undefined,changes]) {
  const trace = predict(features,size,take);
  writeFileSync(1,Buffer.from(trace.buffer,trace.byteOffset,trace.byteLength));
}

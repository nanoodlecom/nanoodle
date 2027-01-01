/** Produce aligned training excitations using exactly the ParticleGAN rows
 * and waveform generator in an exported browser game. Each input record is
 * (speaker, frames, pitch[frames]) in little-endian 32-bit words. */
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const engine = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const { transforms, voiceSources } = await import(pathToFileURL(resolve(engine, "src/voice/source.mjs")));
const { VOICE } = await import(pathToFileURL(resolve(process.argv[2])));
if (process.argv[3] === "--profiles") {
  const { pulseBank } = await import(pathToFileURL(resolve(engine, "src/voice/network.mjs")));
  const bank = pulseBank(VOICE);
  writeFileSync(1, JSON.stringify(VOICE.profiles.map((_, label) => bank(label).timbre)));
  process.exit(0);
}
const sources = voiceSources(VOICE, transforms(512), 512);
const payload = readFileSync(0);
let offset = 0;
const send = v => writeFileSync(1, Buffer.from(Float32Array.from(v).buffer));
for (let i = 0; i < VOICE.profiles.length; i++) {
  send(sources(i).fold);
  send(sources(i).air);
}
while (offset < payload.length) {
  const speaker = payload.readUInt32LE(offset), n = payload.readUInt32LE(offset + 4);
  offset += 8;
  const hz = new Float32Array(payload.buffer, payload.byteOffset + offset, n);
  offset += n * 4;
  const drive = ["--drive", "--voiced"].includes(process.argv[3]) && new Float32Array(payload.buffer, payload.byteOffset + offset, n);
  if (drive) offset += 4 * n;
  const voiced = process.argv[3] === "--voiced" && new Float32Array(payload.buffer, payload.byteOffset + offset, n);
  if (voiced) offset += n * 4;
  const { source, noise } = sources(speaker).excite(hz, 80, drive, voiced);
  send(source.subarray(0, n * 80));
  send(noise.subarray(0, n * 80));
}

/** All dictionary entries must yield exactly the same words, phones and stresses. */
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { PHONES } from "../../vendor/face/phones.mjs";

const engine = process.env.NANOODLE_JS || fileURLToPath(new URL("../../../nanoodle-js", import.meta.url));
const { englishWords } = await import(pathToFileURL(resolve(engine, "src/voice/english.mjs")));
const original = readFileSync(process.argv[2], "utf8");
const packed = readFileSync(process.argv[3], "utf8");
const before = englishWords(() => [], PHONES, original);
const after = englishWords(() => [], PHONES, packed);
const entries = original.trim().split(/\s+/);
assert.equal(packed.trim().split(/\s+/).length, entries.length);
for (let i = 0; i < entries.length; i += 2) {
  const text = entries[i];
  assert.deepEqual(after(text, ""), before(text, ""), text);
}
assert.throws(() => englishWords(() => [], PHONES, "~_broken key"), /prefix/);
console.log(entries.length / 2, "entries, original and packed bytes", original.length, packed.length);

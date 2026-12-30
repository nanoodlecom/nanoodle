// Build the small illustrations from the same local makers used by the editor.
// Run after a change to the networks or the artwork. Needs the JS development
// dependencies (sharp) and a working sandboxed Chromium. No account or network.
import { createRequire } from "node:module";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, "../../examples/atelier");
const sdk = process.env.NANOODLE_JS || resolve(here, "../../../nanoodle-js");
const js = file => import(pathToFileURL(resolve(sdk, "src", file)));
const sharp = createRequire(resolve(sdk, "package.json"))("sharp");
const { openGameHost } = await js("game-host.mjs");
const { RUNNERS, SETTING_SPECS, dataUrlBytes } = await js("browser.mjs");
const { inspectCraft, craftFinished } = await js("craft.mjs");
const clips = JSON.parse(await readFile(resolve(source, "helium.json"), "utf8"));
const dir = resolve(source, "samples");
await mkdir(dir, { recursive: true });
const filter = process.argv.slice(2);
const use = id => !filter.length || filter.includes(id);
const host = await openGameHost({ three: true, step: "Game assets" });
async function paint(id, type, fields, size) {
  const out = await RUNNERS[type]({ id, type, fields }, {}, { playGame: host.play });
  return thumbnail(id, out.image, size);
}
async function thumbnail(id, image, size) {
  const file = resolve(dir, id + ".webp");
  const input = sharp(dataUrlBytes(image).bytes);
  const crop = await input.trim({ threshold: 6 }).resize(size, size, { fit: "contain", background: "#00000000" })
    .webp({ quality: size === 224 ? 84 : 90, alphaQuality: 93, effort: 5 }).toFile(file);
  assert(crop.size > 1024 && crop.size < 180000, id);
  console.log(id, crop.size);
}
try {
  if (use("apricot") || use("build3d")) {
    // Keep the build script in the sample GLB so a later Build 3D can edit it.
    const code = await readFile(resolve(source, "apricot.js"), "utf8");
    const result = await inspectCraft(host.play, code, "build3d", { extras: { nanoodle: { code } } });
    assert(craftFinished(result), JSON.stringify(result.why));
    await writeFile(resolve(dir, "apricot.glb"), Buffer.from(result.model, "base64"));
    await thumbnail("apricot", result.image, 512);
  }
  for (const type of ["spellforge", "livingworlds"]) {
    if (!use(type)) continue;
    const { f, options } = SETTING_SPECS[type][0];
    for (const key of options) {
      const fields = { [f]: key, seed: 1, ...(type === "spellforge" && { frames: 4 }) };
      await paint(type + "-" + key, type, fields, 224);
    }
  }
  for (const [key, { fields, plan }] of Object.entries(clips)) {
    if (!use(key) && !use(fields.target)) continue;
    await paint(key, fields.target, plan, 512);
  }
} finally {
  await host.close();
}

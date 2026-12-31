#!/usr/bin/env node
// Produce self-contained offline files. Pass the example character through Skeleton first.
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

const dir = dirname(fileURLToPath(import.meta.url)),
  site = resolve(dir, "../../..");
const js = resolve(process.env.NANOODLE_JS || join(site, "../nanoodle-js"), "src");
const [input, dest, ...extra] = process.argv.slice(2);
if (!input || !dest) throw Error("Pass the rigged Bracken GLB and an output folder.");
mkdirSync(dest, { recursive: true });
const get = (f) => readFileSync(join(dir, f), "utf8");
const moduleAt = (name) => import(pathToFileURL(join(js, name)));
const { modelFile } = await moduleAt("humanoid/file.mjs");
const { readRig } = await moduleAt("humanoid/rig.mjs");
const { addMoves } = await moduleAt("humanoid/motions.mjs");
const { moveOptions } = await moduleAt("humanoid/catalog.mjs");
const { gamePage } = await moduleAt("game-kit.mjs");
const glb = (bytes) => "data:model/gltf-binary;base64," + Buffer.from(bytes).toString("base64");
const rig = readFileSync(input),
  raw = readFileSync(join(site, "examples/humanoid/bracken.glb"));
// Optional extra examples travel with the studio, never with a different character's game.
const cast = extra.map((path) => {
  const data = readFileSync(path);
  const file = modelFile(data, true);
  readRig(file);
  if (file.g.animations?.length) throw Error("Use a saved Skeleton file without clips for each extra character.");
  const name = basename(path).replace(/(?:-skeleton)?\.glb$/i, "");
  return { name, encoded: data.toString("base64") };
});
const all = addMoves(modelFile(rig, true), moveOptions({})).bytes;
const save = (name, body) => writeFileSync(join(dest, name), body);
const license = (source) => "\n<!--\n" + readFileSync(source, "utf8").replaceAll("--", "- -") + "-->\n";
const nanoodleNotice = license(join(js, "../LICENSE"));
const patchlingNotice = license(join(js, "patchling/LICENSE"));
const game = get("game.html") + nanoodleNotice;
save("Bramble-Run.html", gamePage(game, { art: { model: glb(all) } }));
save("Bracken.glb", raw);
save("Bracken-Skeleton.glb", rig);
save("Bracken-Moveset.glb", all);
const source = `import { stageKit } from "./stage-kit.mjs";
import { modelFile, LIMIT } from "./humanoid/file.mjs";
import { readRig } from "./humanoid/rig.mjs";
import { addMoves, addMovesAsync } from "./humanoid/motions.mjs";
import { checkFitFields, clipSpec, MOVE_LIST, moveOptions } from "./humanoid/catalog.mjs";
import { PARENTS } from "./humanoid/fit.mjs";
import { fitCharacter } from "./humanoid/skeleton.mjs";
import { glbURL } from "./humanoid/preview.mjs";
import { framePlayer } from "./game-frame.mjs";
import * as patchling from "./patchling/index.js";
import { gamePage } from "./game-kit.mjs";
import { base64ToBytes, bytesToBase64 } from "./data-url.mjs";
const character = "${rig.toString("base64")}", original = "${raw.toString("base64")}";
const gameSource = ${JSON.stringify(game)};
const extraCharacters = ${JSON.stringify(cast).replaceAll("<", "\\u003c")};
${get("studio.js")}
${get("fit-local.js")}`;
// gamePage serializes stageKit as source, so retain self-contained function bodies.
const script = execFileSync(
  process.env.ESBUILD || "esbuild",
  ["--bundle", "--format=iife", "--platform=browser", "--target=es2022", "--log-level=warning"],
  { cwd: js, input: source, maxBuffer: 12 * 1024 * 1024 + Buffer.byteLength(source), encoding: "utf8" },
);
save(
  "Motion-Studio.html",
  get("studio.html").replace("/* INLINE */", () => script.replaceAll("<!--", "\\x3c!--").replaceAll(/<\/script/gi, "<\\/script")) + nanoodleNotice + patchlingNotice,
);

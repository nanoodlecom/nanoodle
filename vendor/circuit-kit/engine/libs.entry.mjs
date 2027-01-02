// What the engine takes from other packages. scripts/build.mjs bundles it into vendor/libs.mjs, for Node and for a browser alike,
// because installing these packages brings 900 MB of which the engine needs a few.
export * as drc from "@tscircuit/checks";
export { convertCircuitJsonToGerberFiles } from "circuit-json-to-gerber";
export { convertCircuitJsonToGltf } from "circuit-json-to-gltf";
export { convertCircuitJsonToSchematicSvg } from "circuit-to-svg";
export { strToU8, unzipSync, zipSync } from "fflate"; // unzipSync: for test/parity.mjs
export { symbols } from "schematic-symbols";
export { parse } from "@babel/parser";
export { startPainter } from "./paint.mjs";
export * as letters from "gerber-letters"; // the @tscircuit/alphabet that circuit-json-to-gerber itself uses

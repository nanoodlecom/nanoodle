/**
 * What the engine cannot do by itself. Each edition brings its own: node/host.mjs with files and a Chromium, web-src/host.mjs with what a browser has.
 *
 *   text(name)              → a file of this kit as text
 *   bytes(name)             → a file of this kit as bytes
 *   page(kind, { answer })  → a bundle of engine/page/ in a locked frame: { call(name, ...args), lost, said(), close() }
 *                             lost: a promise that says why, when the frame ends by itself
 *   store                   → { get(kind, id), set(kind, id, text) }: what was answered before. kind: "answers" or, in Node, "models"
 *   supplier                → circuit-supplier.mjs, where this edition may ask the supplier for a drawing that the kit does not have. Else nothing
 */
import { readPack } from "./circuit-drawings.mjs";
import { geometry } from "./geometry.mjs";

/** The engine's view of a host: with what both editions do alike. */
export function withEngine(host) {
  let pack = null;
  return Object.assign(host, {
    /** A fresh geometry library. */
    geometry: async () => geometry(await host.bytes("manifold.wasm")),
    /** The kit's own drawings of parts. */
    drawings: () => (pack ||= host.text("drawings.json").then(readPack)),
  });
}

#!/usr/bin/env node
// Regenerate vendor/qr/shelf.webp after changing LOOKS, MATERIALS or the first texture network.
// The first seven tiles show a QR finder drawn with each look. The next 25 are the materials, in order.
import { readFileSync } from "node:fs";
import { calm, LOOKS, MATERIALS, tint } from "../vendor/qr/qr.mjs";
import * as texture from "../vendor/texture/texture.mjs";
import { writeShelf } from "./draw-texture-shelf.mjs";
import { drawRows, grid, shrink } from "./texture-sheet.mjs";

const cell = 20, size = 192, tile = 80, side = 9, at = (size - side * cell) >> 1;
const squares = Float32Array.from({ length: side ** 2 }, (_, i) => {
  const ring = Math.max(Math.abs(i % side - 4), Math.abs(Math.floor(i / side) - 4));
  return +(ring === 3 || ring < 2);
});
const w = await texture.decodeWeights(JSON.parse(readFileSync(new URL("../vendor/texture/texture-net.json", import.meta.url))));
function corner(look) {
  const rgb = new Uint8Array(size * size * 3);
  if (!look) {
    rgb.fill(255);
    squares.forEach((on, i) => {
      if (!on) return;
      for (let y = 0; y < cell; y++) {
        const start = ((at + Math.floor(i / side) * cell + y) * size + at + (i % side) * cell) * 3;
        rgb.fill(0, start, start + cell * 3);
      }
    });
  } else {
    const grow = texture.growing(w, { dark: look.dark, squares, cell }, size);
    const draw = texture.generateJS(w, texture.code(w, { particle: look.light }), 1, size / 16, size / 16, undefined, 1, grow);
    let step;
    while (!(step = draw.next()).done);
    const d = step.value;
    tint(d, size, squares, cell, at, at);
    calm(d, size, squares, cell, at, at);
    for (let i = 0; i < size ** 2; i++) rgb.set(d.subarray(i * 4, i * 4 + 3), i * 3);
  }
  return shrink(rgb, size, tile);
}
const materials = await drawRows(Object.values(MATERIALS).map(([row]) => row), size, 1, 1);
const pictures = [...Object.values(LOOKS).map(corner), ...materials.map(p => shrink(p, size, tile))];
writeShelf(new URL("../vendor/qr/shelf.webp", import.meta.url).href, grid(pictures, tile, 8));

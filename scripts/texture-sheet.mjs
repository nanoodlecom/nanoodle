#!/usr/bin/env node
// Contact sheets of the particle table, for choosing the shelf after a retrain. No dependencies.
//   node scripts/texture-sheet.mjs shelf.png                    the shelf
//   node scripts/texture-sheet.mjs sheet.png 0-63               a range of rows
//   node scripts/texture-sheet.mjs sheet.png 50,906,12 --cell 256 --cols 3
// Rows are those of network 2, or of the older one with --net 1. Each is drawn at 256 px (--size) and carries its row number: the shelf with its own seeds, other rows with
// seed 1, as "Surprise me" shows them.
// It uses the module's JavaScript path on every processor core: a few seconds of one core for each row.
// draw-texture-shelf.mjs uses the same drawing and shrinking for the pictures the editor ships.
import { writeFileSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { crc32, deflateSync } from "node:zlib";
import * as texture from "../vendor/texture/texture.mjs";

async function drawHere({ jobs, size, net }) {
  const file = JSON.parse(readFileSync(new URL("../vendor/texture/" + texture.NETS[net].file, import.meta.url)));
  const w = await texture.decodeWeights(file), n = size / 16;
  return jobs.map(({ particle, seed }) => {
    const work = texture.generateJS(w, texture.code(w, { particle }), seed, n, n);
    let step; while (!(step = work.next()).done);
    const rgb = new Uint8Array(size * size * 3);
    for (let i = 0; i < size * size; i++) rgb.set(step.value.subarray(i * 4, i * 4 + 3), i * 3);
    return rgb;
  });
}

// One RGB picture for each row of a network, in order. seed is one number for them all, or a list with one for each.
export async function drawRows(rows, size, seed = 1, net = 2) {
  const jobs = rows.map((particle, i) => ({ particle, seed: Array.isArray(seed) ? seed[i] : seed }));
  const threads = Math.min(rows.length, availableParallelism()), out = [];
  await Promise.all(Array.from({ length: threads }, (_, t) => new Promise((done, fail) => {
    const mine = jobs.filter((_, i) => i % threads === t);
    const worker = new Worker(new URL(import.meta.url), { workerData: { textureRows: { jobs: mine, size, net } } });
    worker.once("message", pictures => { pictures.forEach((p, k) => { out[k * threads + t] = p; }); done(); });
    worker.once("error", fail);
    worker.once("exit", code => code && fail(new Error("A drawing thread stopped with code " + code)));
  })));
  return out;
}

// A square RGB picture made smaller, each new pixel the average of the area it covers.
export function shrink(rgb, from, to) {
  const k = from / to, out = new Uint8Array(to * to * 3);
  const spans = Array.from({ length: to }, (_, i) => { // the old pixels under new pixel i, and the share of each
    const a = i * k, b = a + k, span = [];
    for (let s = Math.floor(a); s < b - 1e-9; s++) span.push([s, (Math.min(b, s + 1) - Math.max(a, s)) / k]);
    return span;
  });
  for (let y = 0; y < to; y++) for (let x = 0; x < to; x++) for (let c = 0; c < 3; c++) {
    let v = 0; for (const [sy, fy] of spans[y]) for (const [sx, fx] of spans[x]) v += fy * fx * rgb[(sy * from + sx) * 3 + c];
    out[y * to * 3 + x * 3 + c] = Math.round(v);
  }
  return out;
}

const DIGITS = "111101101101111 010110010010111 111001111100111 111001111001111 101101111001001 111100111001111 111100111101111 111001001001001 111101111101111 111101111001111".split(" ");

// Square pictures of one size laid out in rows of `cols`, with an optional number in each top left corner.
export function grid(pictures, cell, cols, { gap = 0, labels } = {}) {
  const step = cell + gap, width = cols * step - gap, height = Math.ceil(pictures.length / cols) * step - gap, rgb = new Uint8Array(width * height * 3).fill(255);
  const box = (x, y, w, h, v) => { for (let row = y; row < y + h; row++) rgb.fill(v, (row * width + x) * 3, (row * width + x + w) * 3); };
  pictures.forEach((picture, i) => {
    const left = i % cols * step, top = Math.floor(i / cols) * step;
    for (let y = 0; y < cell; y++) rgb.set(picture.subarray(y * cell * 3, (y + 1) * cell * 3), ((top + y) * width + left) * 3);
    if (!labels) return;
    const text = String(labels[i]);
    box(left, top, text.length * 8 + 2, 14, 0);
    [...text].forEach((digit, d) => [...DIGITS[digit]].forEach((on, p) => on === "1" && box(left + 2 + d * 8 + p % 3 * 2, top + 2 + Math.floor(p / 3) * 2, 2, 2, 255)));
  });
  return { width, height, rgb };
}

export function png({ width, height, rgb }) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2], 8); // 8-bit RGB
  const lines = Buffer.alloc((width * 3 + 1) * height); // each line starts with filter 0
  for (let y = 0; y < height; y++) lines.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(lines)), chunk("IEND", Buffer.alloc(0))]);
}

if (!isMainThread && workerData?.textureRows) parentPort.postMessage(await drawHere(workerData.textureRows));
else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), option = (name, fallback) => { const i = args.indexOf("--" + name); return i < 0 ? fallback : Number(args.splice(i, 2)[1]); };
  const size = option("size", 256), cell = option("cell", 128), cols = option("cols", 8), net = option("net", 2);
  const [out, list] = args;
  const rows = !list ? texture.shelves[net].materials.map(s => s.particle) : list.split(",").flatMap(part => {
    const [a, b = a] = part.split("-").map(Number);
    return Array.from({ length: b - a + 1 }, (_, i) => a + i);
  });
  const good = out && rows.length && rows.every(r => Number.isInteger(r) && r >= 0 && r < texture.PARTICLES)
    && size % texture.SIZE_STEP === 0 && size >= texture.MIN_SIZE && size <= texture.MAX_SIZE && cell > 0 && cell <= size && cols > 0;
  if (!good) { console.error("usage: node scripts/texture-sheet.mjs out.png [rows such as 0-63 or 50,906] [--size 256] [--cell 128] [--cols 8] [--net 2]"); process.exit(1); }
  const pictures = (await drawRows(rows, size, list ? 1 : texture.shelves[net].materials.map(s => s.seed), net)).map(p => shrink(p, size, cell));
  writeFileSync(out, png(grid(pictures, cell, Math.min(cols, rows.length), { gap: 4, labels: rows })));
  console.log(`${out}: ${rows.length} rows`);
}

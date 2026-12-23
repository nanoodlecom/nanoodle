#!/usr/bin/env node
/** Branch engine in the real editor surface: it loads after mount, its votes lead today's rows, and every failure is quiet. */
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const NA = join(resolve(dirname(fileURLToPath(import.meta.url)), ".."), "vendor/next-action");
const assert = (ok, msg) => { if (!ok) { console.error("✗ next-action-votes: " + msg); process.exit(1); } };
globalThis.fetch = async (url) => ({ ok: true, json: async () => JSON.parse(readFileSync(fileURLToPath(url), "utf8")) });
const queue = []; globalThis.requestIdleCallback = (f) => queue.push(f);
const settle = () => new Promise((r) => setTimeout(r, 20));
const wire = (a, p, b, q) => ({ from: { node: a, port: p }, to: { node: b, port: q } });

// Which modes the shipped data has on depends on its last scores, so the votes under test are written here.
const shipped = (await import(pathToFileURL(join(NA, "branch-data.mjs")).href)).default, ix = (type) => shipped.spec.types.indexOf(type);
// the table is keyed by the last card's type
const voting = { ...shipped, thresholds: { ...shipped.thresholds, next: 0.4, forward: 0 }, sources: { ...shipped.sources, next: "table", forward: "autoregressive" }, tables: { ...shipped.tables, next: { mupload: [ix("render3d"), 1], inpaint: [ix("inpaint"), 1] } } };
const copies = [];
/** The editor surface from a copy of vendor/next-action that ships `data`, or no data file at all. */
async function surface(data) {
  const copy = mkdtempSync(join(tmpdir(), "na-votes-")); copies.push(copy);
  cpSync(NA, copy, { recursive: true, filter: (f) => !/\.(gif|png)$|gallery-synth|demo$|branch-data/.test(f) });
  if (data) writeFileSync(join(copy, "branch-data.mjs"), "export default " + JSON.stringify(data) + ";\n");
  return (await import(pathToFileURL(join(copy, "editor-surface.mjs")).href)).mount;
}
process.on("exit", () => { for (const copy of copies) rmSync(copy, { recursive: true, force: true }); });
const mount = await surface(voting);
const load4 = async (api) => { let slices = 0; for (; slices < 9; slices++) { if (!queue.length) await settle(); if (!queue.length) break; queue.shift()(); await settle(); } return [slices, await api.branches.ready]; };
const editor = async (graph, load = mount) => { globalThis.window = {}; let paints = 0; const state = { graph }, api = await load({ getGraph: () => state.graph, onHints: () => { paints++; } }); return { api, state, paints: () => paints, types: () => (api.peek()?.adds || []).map((a) => a.type) }; };
const photo = { nodes: [{ id: "m", type: "mupload", x: 0 }], links: [], selectedId: "m" }, forward = { mode: "forward", from: { node: "m", port: "model" } };

const e = await editor(photo), before = e.types(), paints = e.paints();
assert(e.api.branches.compute(photo, forward) === null && e.api.branches.peek(photo, forward) === null, "nothing is answered before the engine is ready");
const [slices, ready] = await load4(e.api);
assert(slices === 4 && ready === true, `the engine loads in four idle slices, not ${slices}`);
assert(!before.includes("render3d") && e.types()[0] === "render3d", `Render 3D should lead after a 3D file, got ${e.types()}`);
assert(e.types().slice(1).join() === before.filter((t) => t !== "render3d").slice(0, 2).join(), "today's rows follow the votes");
assert(e.paints() === paints, "loading the engine must not repaint an open menu");
const rows = e.api.branches.compute(photo, forward).rows;
assert(rows.length && rows.every((r) => e.api.branches.validate(r, photo, forward).ok), "forward rows and their live check");
assert(!e.api.branches.validate(rows[0], { nodes: [], links: [] }, forward).ok, "a row for a canvas that changed is refused");
e.api.branches.prepare({ ...photo, links: [], nodes: [...photo.nodes, { id: "t", type: "text", x: 9 }] }, forward); assert(queue.length === 1, "prepare waits for idle"); queue.shift()();
for (let i = 0; i < 4; i++) e.api.noteChoice("add:music", ["add:render3d"]);
assert(e.types()[0] !== "render3d", "a vote the user keeps passing over drops out");

e.state.graph = { nodes: [], links: [] };   // as after Delete or undo: nobody calls refresh()
assert(e.types()[0] === "text", "an empty canvas gets its first-node rows without a refresh");
e.state.graph = { nodes: [{ id: "u", type: "upload", x: 0 }, { id: "n", type: "inpaint", x: 300 }], links: [] }; e.api.refresh();
assert(!(e.api.peek()?.adds || []).some((a) => a.source === "votes" && a.type === "inpaint"), "a second empty Inpaint is not suggested");
e.state.graph = { nodes: [{ id: "x", type: "brand-new", x: 0 }], links: [wire("x", "a", "y", "b")] }; e.api.refresh();   // an unknown card must not throw

// With next switched off, or without its data file, the menus stay as they are today.
const off = await editor(photo, await surface({ ...voting, sources: { ...voting.sources, next: "off" } }));
assert((await load4(off.api))[1] === true && off.types().join() === before.join(), "next switched off leaves today's rows");
const warn = console.warn; let warned = 0; console.warn = () => { warned++; };
const broken = await editor(photo, await surface(null));
const [, loaded] = await load4(broken.api);
console.warn = warn;
assert(loaded === false && warned === 1, "a missing data file warns once");
assert(broken.types().join() === before.join() && broken.api.branches.compute(photo, forward) === null, "a missing data file leaves the menus alone");

globalThis.location = { search: "?na=0" };
assert((await editor(photo)).api.branches === undefined && !queue.length, "?na=0 loads nothing");
console.log("✓ next-action-votes: four idle slices, votes first, today's rows after, quiet when missing or switched off, next off included");

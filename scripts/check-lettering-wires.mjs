#!/usr/bin/env node
// A Lettering card's picture must reach every card that takes a picture. This runs the player's own engine, with no
// network, once for each picture port, and looks for the picture in what the card would send. smoke-lettering.mjs does
// the same in the editor, with a picture that the card really drew.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine, calls, catalog, recordingFetch } from "./play-engine.mjs";
import { letteringPorts } from "./lib/lettering-ports.mjs";

const fixtures = JSON.parse(readFileSync(new URL("./fixtures/example-catalogs.json", import.meta.url), "utf8"));
for (const kind of Object.keys(catalog)) catalog[kind].push(...fixtures[kind]);
let drawn = 0; // each picture a model draws gets its own bytes, to follow it through the example
const app = loadEngine(ctx => { ctx.fetch = async (url, options) => {
  if (!/images\/generations/.test(url)) return recordingFetch(url, options);
  const body = { data: [{ b64_json: Buffer.from("picture " + ++drawn).toString("base64") }] };
  return { ...await recordingFetch(url, options), json: async () => body, text: async () => JSON.stringify(body) };
}; }), T = app.NODE_TYPES;
const PICTURE = "data:image/jpeg;base64," + Buffer.from("letters cut from stone").toString("base64");
const OTHER = "data:image/png;base64," + Buffer.from("another picture").toString("base64"), SOUND = "data:audio/wav;base64," + Buffer.from("a voice").toString("base64");
const media = { image: { type: "upload", fields: { image: OTHER } }, audio: { type: "aupload", fields: { audio: SOUND } }, video: { type: "vupload", fields: { video: "https://media.invalid/shot.mp4" } } };
assert.equal(JSON.stringify(T.lettering.outputs), JSON.stringify([{ name: "image", type: "image" }]));
T.lettering.run = async () => ({ image: PICTURE }); // the drawing itself needs a browser

// Every card with a picture port is in the list, so a new one has to be added here.
const ports = letteringPorts.filter(p => !p.pixels && p.type !== "model3d"); // its runner is the packed engine, which this harness leaves out
const inputs = k => typeof T[k].inputs === "function" ? T[k].inputs({ fields: {} }) : T[k].inputs || [];
const takes = Object.keys(T).filter(k => !T[k].note && (inputs(k).some(p => p.type === "image") || T[k].imageInputs || T[k].endFrame || T[k].refInputs || T[k].charInput));
assert.deepEqual([...takes, "model3d"].filter(k => !/^s(lice|prite)-/.test(k)).sort(), [...new Set(letteringPorts.map(p => p.type))].sort(), "cards that take a picture");

const bad = [];
for (const { type, port, fields, also = {} } of ports) {
  const nodes = [{ id: "word", type: "lettering", fields: { text: "Rowan" } }, { id: "to", type, fields }], links = [{ id: "l0", from: { node: "word", port: "image" }, to: { node: "to", port } }];
  for (const [i, [p, kind]] of Object.entries(also).entries()) {
    nodes.push({ id: "also" + i, ...media[kind] });
    links.push({ id: "m" + i, from: { node: "also" + i, port: kind }, to: { node: "to", port: p } });
  }
  calls.length = 0;
  const g = app.materialize({ v: 1, nodes, links }); let failed; await app.runGraph(g, {}).catch(e => { failed = e; });
  const sent = calls.filter(c => c.body), found = sent.some(c => JSON.stringify(c.body).includes(PICTURE.split(",")[1]));
  if (!found) bad.push(`${type}.${port} never sent the lettering. ${failed?.message || g.byId("to").error || g.byId("to").err || Object.keys(g.byId("to")).join()} ${JSON.stringify(sent).slice(0, 300)}`);
}
assert.deepEqual(bad, []);

// The example: the plan becomes a photo, the photo loses its walls, and the clip starts on the second and ends on the first.
const example = JSON.parse(readFileSync(new URL("../examples/gallery/your-name-in-stone/workflow.json", import.meta.url), "utf8"));
for (const n of example.nodes) if (n.type === "upload") n.fields.image = OTHER; // the textures need a browser too
calls.length = drawn = 0;
await app.runGraph(app.materialize(example), {}).catch(() => {});
const sent = calls.filter(c => c.body), picture = i => Buffer.from("picture " + i).toString("base64"), film = sent.find(c => /generate-video/.test(c.url))?.body || {};
assert.equal(sent.length, 3, "two pictures and one clip: " + JSON.stringify(sent).slice(0, 600));
assert.ok(JSON.stringify(sent[0].body).includes(PICTURE.split(",")[1]), "the photo is made from the plan");
assert.ok(JSON.stringify(sent[1].body).includes(picture(1)), "the empty hillside is made from the photo");
const frames = Object.entries(film).filter(([, v]) => typeof v === "string" && v.startsWith("data:")).map(([k, v]) => [k, Buffer.from(v.split(",")[1], "base64").toString()]);
assert.deepEqual(Object.fromEntries(frames), { imageDataUrl: "picture 2", last_image: "picture 1" }, "the clip ends on the photo with the word in it");
console.log(`✓ check-lettering-wires: the picture reaches ${ports.length} ports on ${new Set(ports.map(p => p.type)).size} cards`);

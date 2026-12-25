#!/usr/bin/env node
// A Lettering card's picture must reach every card that takes a picture. This runs the player's own engine, with no
// network, once for each picture port, and looks for the picture in what the card would send. smoke-lettering.mjs does
// the same in the editor, with a picture that the card really drew.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadEngine, calls, catalog } from "./play-engine.mjs";
import { letteringPorts } from "./lib/lettering-ports.mjs";

const fixtures = JSON.parse(readFileSync(new URL("./fixtures/example-catalogs.json", import.meta.url), "utf8"));
for (const kind of Object.keys(catalog)) catalog[kind].push(...fixtures[kind]);
const app = loadEngine(), T = app.NODE_TYPES;
// The video steps list the ports that come and go with the model in one shared place.
const videoPorts = new Function(readFileSync(new URL("./lib/video-reference.js", import.meta.url), "utf8") + "\nreturn VIDEO_EXTRA_PORTS;")();
const PICTURE = "data:image/jpeg;base64," + Buffer.from("letters cut from stone").toString("base64");
const OTHER = "data:image/png;base64," + Buffer.from("another picture").toString("base64"), SOUND = "data:audio/wav;base64," + Buffer.from("a voice").toString("base64");
const media = { image: { type: "upload", fields: { image: OTHER } }, audio: { type: "aupload", fields: { audio: SOUND } }, video: { type: "vupload", fields: { video: "https://media.invalid/shot.mp4" } } };
assert.equal(JSON.stringify(T.lettering.outputs), JSON.stringify([{ name: "image", type: "image" }]));
T.lettering.run = async () => ({ image: PICTURE }); // the drawing itself needs a browser

// Every card with a picture port is in the list, so a new one has to be added here.
const ports = letteringPorts.filter(p => !p.pixels && p.type !== "model3d"); // its runner is the packed engine, which this harness leaves out
const inputs = k => typeof T[k].inputs === "function" ? T[k].inputs({ fields: {} }) : T[k].inputs || [];
const takes = Object.keys(T).filter(k => !T[k].note && (inputs(k).some(p => p.type === "image") || T[k].imageInputs || T[k].charInput || ["ref1", "endframe"].some(p => videoPorts[k]?.test(p))));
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
console.log(`✓ check-lettering-wires: the picture reaches ${ports.length} ports on ${new Set(ports.map(p => p.type)).size} cards`);

// node examples/game-networks/pack.mjs ../glimmer-reef.html
import { standalone } from "./standalone.mjs";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const root = resolve(process.env.NANOODLE_JS || resolve(import.meta.dirname, "../../../nanoodle-js"));
export const sdk = name => import(pathToFileURL(resolve(root, "src", name + ".mjs")));
const read = name => readFileSync(new URL(name, import.meta.url), "utf8");

export async function pack() {
  const { gamePage, unpackGame } = await sdk("game-kit");
  const { gameNetwork } = await sdk("game-networks");
  const { materialize } = await sdk("graph");
  let source = read("index.html");
  const graph = JSON.parse(read("noodle-graph.json"));
  const { nodes, links, issues } = materialize(graph);
  assert.deepEqual(issues, []);
  assert.deepEqual(JSON.parse(source.split('id="workflow" type="application/json">')[1].split("</script>")[0]), graph);
  assert.equal(nodes.length, 5);
  assert.equal(links.length, 4);
  const networks = {};
  for (const { from, to } of links) {
    const node = nodes.find(n => n.id === from.node);
    assert.equal(nodes.find(n => n.id === to.node)?.type, "game");
    assert.equal(from.port, "network");
    assert.equal(node?.type, to.port + "net");
    networks[to.port] = gameNetwork(node.type, node.fields).network;
  }
  assert.deepEqual(Object.keys(networks), ["collision", "effects", "steering", "voice"]);
  source = await standalone(graph, name => read(name === "./" ? "index.html" : name));
  assert.doesNotMatch(source, /<script[^>]* src=|<link[^>]* href=|NanoodleEngine/);
  const html = gamePage(source, { networks });
  assert(html.slice(0, 1024).includes('<meta charset="utf-8">'));
  // Voice is granted by a current wire. An imported game keeps only the behavior recipes.
  const { voice, ...behaviors } = networks;
  assert(voice && html.includes("function voicePlayer"));
  assert.deepEqual(unpackGame(html), { html: source, art: {}, networks: behaviors });
  const silent = gamePage(source, { networks: behaviors });
  assert(!silent.includes("function voicePlayer"));
  return { html, source, networks, graph };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3 || !/\.html$/i.test(process.argv[2])) throw Error("Supply the destination HTML file.");
  const target = resolve(process.argv[2]);
  if (target === resolve(import.meta.dirname, "index.html")) throw Error("Keep the packed game separate from its source.");
  const { html } = await pack();
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, html);
  console.log("Glimmer Reef", target, Buffer.byteLength(html), "bytes");
}

// Put the recorded network and the recorded game together in the browser, the way the Game step does.
// Nothing here calls a model.
"use strict";
const byId = id => document.getElementById(id);
async function read(path) {
  const response = await fetch(path, { credentials: "omit" });
  if (!response.ok) throw Error("Could not load " + path);
  return response.text();
}
function save(filename, content, type) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([content], { type }));
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
async function start() {
  const engine = window.NanoodleEngine;
  const [network, source, file] = await Promise.all([read("jellyfish-network.json"), read("game.txt"), read("tidal-glow.json")]);
  const graph = JSON.parse(file);
  const [train, game] = graph.nodes;
  const [wire] = graph.links;
  if (train.type !== "trainnet" || game.type !== "game" || wire.from.node !== train.id || wire.from.port !== "network"
      || wire.to.node !== game.id || wire.to.port !== "trained")
    throw Error("Expected Train Network connected to Game");
  const page = engine.gamePage(source, { networks: { [wire.to.port]: network } });
  byId("play").srcdoc = page;
  byId("play").hidden = false;
  byId("loading").hidden = true;
  byId("preview").srcdoc = engine.networkPreview(network, { scheme: "dark", another: "Another jellyfish", play: "Play", pause: "Pause" });
  byId("preview").hidden = false;
  byId("size").textContent = (new Blob([page]).size / 1000).toFixed(0) + " kB";
  // The finished network takes the place of Train Network, as text.
  const saved = { ...graph,
    nodes: [{ id: "network", type: "text", name: "Trained jellyfish", x: train.x, y: train.y, fields: { text: network } }, game],
    links: [{ ...wire, from: { node: "network", port: "text" } }] };
  byId("save").onclick = () => save("tidal-glow.html", page, "text/html");
  byId("graph").onclick = () => save("tidal-glow.noodle", JSON.stringify(saved, null, 2) + "\n", "application/json");
  byId("save").disabled = byId("graph").disabled = false;
}
start().catch(error => {
  byId("loading").textContent = "The game could not load. Refresh the page to try again.";
  console.error(error);
});

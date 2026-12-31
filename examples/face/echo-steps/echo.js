// Use only the local example graph and authored game. Changing the wire
// rebuilds the same export that the player can save, without a model call.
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
  const [file, source] = await Promise.all([read("../voice-game.json"), read("game.txt")]);
  const graph = JSON.parse(file);
  const [network, game] = graph.nodes;
  const [wire] = graph.links;
  if (network.type !== "voicenet" || wire.from.node !== network.id || wire.from.port !== "network"
      || game.type !== "game" || wire.to.node !== game.id || wire.to.port !== "voice")
    throw Error("Expected Voice Network connected to Game");
  const voice = byId("voice"), toggle = byId("wire"), frame = byId("play");
  voice.value = network.fields.speaker;
  function refresh() {
    network.fields.speaker = voice.value;
    const connected = graph.links.length > 0;
    const networks = {};
    if (connected) networks[wire.to.port] = engine.gameNetwork(network.type, network.fields).network;
    const page = engine.gamePage(source, { networks });
    frame.srcdoc = page;
    frame.hidden = false;
    byId("loading").hidden = true;
    toggle.setAttribute("aria-pressed", String(connected));
    toggle.firstElementChild.textContent = connected ? "Disconnect" : "Connect";
    voice.disabled = !connected;
    byId("route").textContent = connected ? "Voice connected" : "Captions only";
    const bytes = new Blob([page]).size;
    byId("size").textContent = bytes < 1e6 ? (bytes / 1000).toFixed(1) + " kB" : (bytes / 1e6).toFixed(2) + " MB";
    const json = JSON.stringify(graph, null, 2) + "\n";
    const data = new TextEncoder().encode(JSON.stringify(graph));
    byId("edit").href = "/#j=" + btoa(String.fromCharCode(...data)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    byId("save").onclick = () => save("echo-steps.html", page, "text/html");
    byId("graphFile").onclick = () => save("echo-steps.noodle", json, "application/json");
  }
  refresh();
  voice.onchange = refresh;
  toggle.onclick = () => {
    graph.links = graph.links.length ? [] : [wire];
    refresh();
  };
  toggle.disabled = byId("save").disabled = byId("graphFile").disabled = false;
}
start().catch(error => {
  byId("loading").textContent = "The game could not load. Refresh the page to try again.";
  console.error(error);
});

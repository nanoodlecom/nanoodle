// Rebuild from the same two-node graph as the editor. Only the fixed cast
// permutation and the wire state belong in the URL. The line stays in the game.
"use strict";
const byId = id => document.getElementById(id);
async function read(path) {
  const response = await fetch(path, { credentials: "omit" });
  if (!response.ok) throw Error("Could not load " + path);
  return response.text();
}
function save(file, data, type) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(new Blob([data], { type }));
  link.href = url;
  link.download = file;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

async function start() {
  const engine = window.NanoodleEngine;
  const [raw, source] = await Promise.all([read("../starport-radio.json"), read("game.txt")]);
  const graph = JSON.parse(raw);
  const [network, game] = graph.nodes;
  const [wire] = graph.links;
  if (network.type !== "voicenet" || game.type !== "game" || wire.from.node !== network.id ||
      wire.to.node !== game.id || wire.from.port !== "network" || wire.to.port !== "voice")
    throw Error("Expected one Voice Network connected to Game");
  const entries = network.fields.cast.split("\n").map(line => line.split(" = "));
  const profiles = entries.map(entry => entry[1]);
  const people = entries.map(entry => entry[0]);
  const selectors = people.map(name => byId(name.toLowerCase()));
  const frame = byId("play");
  const initial = profiles.map((_, i) => i).join("");
  const hash = /^#([0-3]{4})(-off)?$/.exec(location.hash);
  const order = hash && new Set(hash[1]).size === 4 ? hash[1] : initial;
  const selected = Array.from(order, Number);
  let connected = !hash?.[2];

  // The sandbox relays just its content height. The downloaded game stands alone.
  const measure = '<script>new ResizeObserver(([entry]) => parent.postMessage({ radioHeight: Math.ceil(entry.target.getBoundingClientRect().height) }, "*")).observe(document.querySelector("main"));</script>';
  window.addEventListener("message", event => {
    if (event.source !== frame.contentWindow) return;
    const height = event.data?.radioHeight;
    if (Number.isInteger(height) && height >= 250 && height <= 2600) frame.style.height = height + "px";
  });

  function update(message) {
    selectors.forEach((select, i) => { select.value = String(selected[i]); });
    network.fields.cast = people.map((name, i) => name + " = " + profiles[selected[i]]).join("\n");
    graph.links = connected ? [wire] : [];
    const networks = {};
    if (connected) networks.voice = engine.gameNetwork(network.type, network.fields).network;
    const page = engine.gamePage(source, { networks });
    frame.srcdoc = page.replace("</html>", measure + "</html>");
    frame.hidden = false;
    byId("loading").hidden = true;
    byId("wire").setAttribute("aria-pressed", String(connected));
    byId("wire").title = connected ? "Disconnect Voice Network" : "Connect Voice Network";
    byId("toggle").textContent = connected ? "Disconnect" : "Connect";
    byId("cast").disabled = !connected;
    byId("reset").disabled = !connected || selected.join("") === initial;
    byId("status").textContent = connected
      ? message || "Changing the cast restarts the game."
      : "Captions only. The saved game leaves out the voice model.";
    const urlCode = selected.join("") + (connected ? "" : "-off");
    history.replaceState(null, "", location.pathname + location.search + (urlCode === initial ? "" : "#" + urlCode));
    const bytes = new TextEncoder().encode(JSON.stringify(graph));
    byId("edit").href = "/#j=" + btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
    byId("save").onclick = () => save("starport-radio.html", page, "text/html");
    byId("graphFile").onclick = () => save("starport-radio.noodle", JSON.stringify(graph, null, 2) + "\n", "application/json");
  }
  for (const [i, select] of selectors.entries()) {
    for (const [j, name] of profiles.entries()) select.add(new Option(name[0].toUpperCase() + name.slice(1), j));
    select.onchange = () => {
      const j = selected.indexOf(Number(select.value));
      [selected[i], selected[j]] = [selected[j], selected[i]];
      update(people[i] + " and " + people[j] + " swapped voices. The game restarted.");
    };
  }
  byId("wire").onclick = byId("toggle").onclick = () => { connected = !connected; update(); };
  byId("reset").onclick = () => { selected.sort(); update("Original cast restored."); };
  update();
  for (const id of ["save", "graphFile", "toggle", "wire"]) byId(id).disabled = false;
}
start().catch(error => {
  byId("loading").textContent = "Unable to tune in. Refresh the page to try again.";
  console.error(error);
});

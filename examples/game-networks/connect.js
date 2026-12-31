// Only the hosted pages load this adapter. An offline game carries its own kit.
window.reefNetworks = (() => {
  const engine = window.NanoodleEngine;
  function read(graph) {
    const params = new URLSearchParams(location.hash.slice(1));
    const recipes = {};
    for (const { from, to } of graph.links) {
      const n = graph.nodes.find(n => n.id === from.node);
      if (n.type !== to.port + "net" || from.port !== "network") throw Error("Unexpected Network wire.");
      // Only use valid settings for this node. No arbitrary graph, file or code in a link.
      const m = to.port !== "voice" && /^([a-z]+)\.([0-9]{1,3})\.([0-9]{1,4})$/.exec(params.get(to.port) || "");
      if (m) {
        const fields = { style: m[1], strength: Number(m[2]), seed: Number(m[3]) };
        try { engine.gameNetwork(n.type, fields); n.fields = fields; }
        catch { /* Keep this card's original settings. */ }
      }
      recipes[to.port] = engine.gameNetwork(n.type, n.fields).network;
    }
    return engine.gameKit(recipes);
  }
  function fragment(graph) {
    const params = new URLSearchParams();
    for (const { from, to } of graph.links) {
      if (to.port === "voice") continue;
      const { style, strength, seed } = graph.nodes.find(n => n.id === from.node).fields;
      params.set(to.port, [style, strength, seed].join("."));
    }
    return "#" + params;
  }
  const workflow = document.getElementById("workflow");
  if (workflow && engine?.gameNetwork && engine.gameKit) {
    const graph = JSON.parse(workflow.textContent);
    window.kitNetwork = read(graph);
    if (/^https?:$/.test(location.protocol)) document.getElementById("edit").hidden = false;
  }
  return { read, fragment };
})();

// The part of the Video lettering card that the editor and an app share. Each brings the drawing and its own way to reach a file.
export const LIVING = ["neon", "marquee", "lightpen", "fireflies", "fire", "fireworks", "stardust", "aurora", "cloud", "snow", "koi", "petals", "train", "candycane", "swings", "tiles", "chrome", "gold", "glitch"]; // each has its file in film/
const cloth = (key) => /^(patch|thread|inlay)$/.test(key);
const RENAMED = { northernlights: "aurora" }; // the one name on the card that isn't the finish's name in a workflow

/** A finish may arrive on a wire as people read it, such as "Candy cane". Nothing means Patch. */
export function finishKey(value) {
  const key = String(value ?? "").toLowerCase().replace(/[^a-z]/g, "") || "patch";
  return RENAMED[key] ?? key;
}
const into = (graph, id, port) => graph.links?.find((l) => l.to?.node === id && (!port || l.to.port === port));
// What a run will find in a setting: the card's own, or what a Text or Choice card brings. Nothing when another step decides it.
function given(graph, n, port) {
  const wire = into(graph, n.id, port), from = wire && graph.nodes.find((m) => m?.id === wire.from?.node), f = from?.fields ?? {};
  if (!wire) return [n.fields?.[port]];
  if (!/^(text|choice)$/.test(from?.type) || into(graph, from.id)) return [];
  if (from.type === "text") return [f.text];
  const options = optionsOf(f);
  return [options.includes(f.selected) ? f.selected : options[0]];
}
const optionsOf = (f) => String(f?.options ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
/** The finish files that an app made from this graph has to carry: a card's own, those a Choice lists, or all when anything can arrive. */
export function finishFiles(graph) {
  const names = graph.nodes.filter((n) => n?.type === "vlettering").flatMap((n) => {
    const wire = into(graph, n.id, "finish"), from = wire && graph.nodes.find((m) => m?.id === wire.from?.node);
    return !wire ? [n.fields?.finish] : from?.type === "choice" && !into(graph, from.id) ? optionsOf(from.fields) : LIVING;
  });
  return [...new Set(names.map(finishKey))].filter((key) => LIVING.includes(key));
}

let drawn = false; // once this page has had WebGL it isn't asked again: a page may hold only a few of these
function webgl() {
  if (!drawn && typeof WebGL2RenderingContext !== "undefined") {
    const gl = document.createElement("canvas").getContext("webgl2");
    drawn = !!gl; gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return drawn;
}
/**
 * Asked before a run. A paid step may stand in front of the card, so whatever can be known to go wrong is said before anything is
 * sent, and what the film needs is loaded here. load() gives { lettering, film, engine }. Gives the card and what to say, or null.
 */
export async function blocked(graph, ids, load) {
  for (const n of graph.nodes.filter((n) => n?.type === "vlettering" && ids.has(n.id))) {
    try {
      const names = given(graph, n, "finish").map(finishKey), [text] = given(graph, n, "text"), known = given(graph, n, "text").length > 0;
      if (known && !String(text ?? "").trim()) throw new Error("Type some words first.");
      if (names.some((key) => !cloth(key) && !LIVING.includes(key))) throw new Error("This finish isn’t known. Pick another one.");
      if (names.some((key) => !cloth(key)) && !webgl()) throw new Error("This finish needs WebGL, which is off here. Patch, Thread and Inlay work without it.");
      const tools = await load();
      if (known && !tools.film.pagesFrom(text).length) throw new Error("Type some words first.");
      // A connected clip or song sets the length, and is read when the film is made.
      const alone = !into(graph, n.id, "video") && !into(graph, n.id, "audio");
      await tools.film.ready({ finish: names[0], font: given(graph, n, "font")[0], text, audio: !!into(graph, n.id, "audio"), duration: alone ? given(graph, n, "duration")[0] : null }, tools);
    } catch (e) { return { id: n.id, message: e.message }; }
  }
  return null;
}

/** localize(url) gives { src, revoke } for a file the page may read. */
export async function run(n, inp, { localize, signal, progress }, { lettering, film, engine }) {
  const held = [], here = async (url) => { if (!url) return null; const m = await localize(url); if (m.revoke) held.push(m.revoke); return m.src; };
  // A song can play from its maker's address and still not be readable there.
  const song = async (url) => {
    const src = await here(url).catch((e) => { if (e?.name === "AbortError") throw e; return url; });
    if (/^https?:/.test(src ?? "")) throw new Error("This song can’t be read in the browser. Download it and add it with an Audio input.");
    return src;
  };
  try {
    const { video, poster, sound } = await film.film({ size: "medium", crop: !!n.fields?.aspect, ...n.fields, video: await here(inp.video), background: inp.video ? null : await here(inp.background), audio: await song(inp.audio), material: await here(inp.material),
      signal, progress: (k) => progress?.(Math.round(100 * k) + "%") }, { lettering, engine });
    return { video, poster, sound };
  } finally { held.forEach((free) => free()); }
}

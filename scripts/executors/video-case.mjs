// Graphs and fixed-point units used by the independent video price tests.
export function rate(value) {
  const scaled = Math.round(value * 10000);
  if (!Number.isSafeInteger(scaled) || scaled <= 0 || scaled / 10000 !== value) {
    throw new Error("Missing or unsupported video rate " + value);
  }
  return scaled;
}
export const range = (lo, hi) => Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
export const clips = [...range(1, 31), 1.5, 3.01, 5.1, 29.01, 30.25, 0, null];
export const options = (model, key) => model.supported_parameters.parameters[key].options.map(o => o.value);

// A denominator keeps minute and partial-second tariffs exact until the final division.
// A saved duration on the destination is deliberately different from the clip.
export function example(model, fields, source, amount, {
  image = false, guess = false, divisor = 1, tag, dimensions, measure = false, type = "vedit",
} = {}) {
  const id = [model.id, fields.modelOpts?.mode, fields.modelOpts?.generation_mode, fields.modelOpts?.task, fields.modelOpts?.variant, fields.resolution,
    fields.duration && "new-" + fields.duration, "source-" + source, fields.modelOpts?.reference_videos && "extra-reference", tag].filter(Boolean).join("/");
  const graph = {
    nodes: [
      { id: "clip", type: "vupload", fields: { video: "https://example.invalid/clip.mp4", duration: source, ...dimensions } },
      { id: "v", type, fields: { model: model.id, prompt: "A ferry", ...fields } },
    ],
    links: [{ id: "link", from: { node: "clip", port: "video" }, to: { node: "v", port: "video" } }],
  };
  if (type !== "vedit") {
    graph.nodes.shift();
    graph.links = [];
  }
  if (image || type === "ivideo") {
    graph.nodes.push({ id: "pic", type: "upload", fields: { image: "https://example.invalid/pic.png" } });
    graph.links.push({ id: "picture", from: { node: "pic", port: "image" }, to: { node: "v", port: "image" } });
  }
  if (amount !== null && !(Number.isSafeInteger(amount) && amount > 0)) throw new Error("Bad price " + id);
  if (!Number.isSafeInteger(divisor) || divisor < 1) throw new Error("Bad denominator " + id);
  const expected = amount === null ? { usd: null, basis: null } : { usd: amount / (10000 * divisor), basis: guess ? "guess" : "catalog" };
  // Give the page the same length via its media cache, overriding a stale hint.
  const measured = measure && source > 0 ? { clip: source } : undefined;
  return { id, graph, model, expected, measured };
}

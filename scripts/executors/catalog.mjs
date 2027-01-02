// Exercise the actual model menus with a fixed catalog. Selects, a stepped range,
// a compound size, and wire names different from their saved names are deliberate.
const select = (...choices) => ({ type: "select", options: choices.map(value => ({ value })), default: choices[0] });
const params = {
  resolution: select("720p", "1080p"), orientation: select("landscape", "portrait"),
  size: select("720p_16:9", "720p_9:16"), seconds: { type: "number", min: 2, max: 6, step: 2, default: 4 },
  frames_per_second: select("24", "30"),
};
const row = { id: "fixture-video", capabilities: { image_to_video: true }, supported_parameters: { parameters: params } };
const wires = { resolution: "resolution", aspect: "orientation", duration: "seconds", size: "size", fps: "frames_per_second" };
const choices = Object.fromEntries(Object.entries(wires).map(([field, key]) =>
  [field, key === "seconds" ? ["2", "4", "6"] : params[key].options.map(o => o.value)]));
const sources = {
  tvideo: {}, ivideo: { image: "imageDataUrl" }, vedit: { video: "videoUrl" }, lipsync: { image: "imageDataUrl", audio: "audioUrl" },
};
const media = { image: "https://cdn.example/i.png", video: "https://cdn.example/in.mp4", audio: "https://cdn.example/in.mp3" };
export const video = { row, types: Object.keys(sources), fields: { model: row.id, prompt: "p" } };

export function verifyMenus({ editor, player }, settingKit, check) {
  const { types, fields } = video;
  for (const type of types) {
    const sdk = settingKit({ type, fields }, { video: [row] }).settings(fields);
    const menu = editor.videoOptions[type], app = player.videoOptions[type];
    const path = "catalog." + type;
    check(path + ".ports", Object.keys(choices).sort(), Object.keys(menu).sort());
    for (const [key, wire] of Object.entries(wires)) {
      const start = String(params[wire].default);
      const item = sdk.find(s => s.port === key);
      check(path + "." + key, { wire, choices: choices[key], start }, menu[key]);
      check(path + "." + key + ".player", choices[key], app[key]?.map(o => o[0]).filter(Boolean));
      check(path + "." + key + ".default", start, app.def[key]);
      check(path + "." + key + ".sdk", choices[key], item?.options.map(o => o[0]));
    }
  }
}

function feed(nodes, links, port, text) {
  nodes.push({ id: port, type: "text", fields: { text } });
  links.push({ id: "to-" + port, from: { node: port, port: "text" }, to: { node: "v", port } });
}

// A catalog update can replace the wire keys and remove saved choices.
// Keep the expected requests independent of the editor and executor parsers.
export function changedVideoChoices() {
  const model = "sora-like", prompt = "waves";
  const parameters = {
    orientation: select("landscape", "portrait"),
    seconds: { ...select("4", "8"), default: "8" },
  };
  const catalog = { id: model, supported_parameters: { parameters } };
  const stale = { aspect: "square", duration: "7" };
  return [
    ["listed", { aspect: "portrait", duration: "" }, "portrait"],
    ["removed", stale, "landscape"],
    ["override", {}, "landscape"],
    ["wired", {}, "portrait"],
  ].map(([source, fields, orientation]) => {
    const nodes = [{ id: "v", type: "tvideo", name: "Clip", fields: { model, ...fields } }], links = [];
    feed(nodes, links, "prompt", prompt);
    // The text wire accepts a ratio even when the menu only lists named shapes.
    if (source === "wired") feed(nodes, links, "aspect", "9:16");
    const settings = source === "override" ? { "v.aspect": stale.aspect, "v.duration": stale.duration } : null;
    return clip("dimensions-" + source, catalog, nodes, links, { model, prompt, orientation, seconds: "8" }, settings);
  });
}

// Save, wire and override each choice. The request must contain the provider's
// exact spelling, values and types, with no leftovers.
export function catalogCases() {
  const cases = [];
  const rows = Math.max(...Object.values(choices).map(v => v.length));
  for (const type of video.types) for (const mode of ["saved", "wired", "override"]) for (let i = 0; i < rows; i++) {
    const fields = { ...video.fields };
    const bodyExact = { ...fields };
    const settings = {};
    const nodes = [{ id: "v", type, name: "Clip", fields }], links = [];
    for (const [port, key] of Object.entries(sources[type])) {
      feed(nodes, links, port, media[port]);
      bodyExact[key] = media[port];
    }
    for (const [field, values] of Object.entries(choices)) {
      const value = values[i % values.length];
      bodyExact[wires[field]] = value;
      if (mode === "wired") feed(nodes, links, field, value);
      else if (mode === "override") settings["v." + field] = value;
      else fields[field] = value;
    }
    cases.push(clip([type, mode, i].join("-"), row, nodes, links, bodyExact, mode === "override" ? settings : null));
  }
  // The forecast and the request must both ignore blank or unsupported LoRAs.
  const url = "https://files.example/a.safetensors";
  for (const name of ["saved", "blank", "unsupported"]) {
    const parameters = { duration: select("5"), resolution: select("480p") };
    if (name !== "unsupported") parameters.lora_url_1 = {};
    const model = { id: "minimax-h3", supported_parameters: { parameters }, pricing: { included_reference_images: 5 } };
    const body = { model: model.id, prompt: "p", duration: "5", resolution: "480p" };
    const fields = { ...body, loras: [{ url: name === "blank" ? "  " : url, strength: "0.8" }] };
    if (name === "saved") Object.assign(body, { lora_url_1: url, lora_scale_1: 0.8 });
    const picture = { id: "ref", type: "text", fields: { text: media.image } };
    const link = { from: { node: "ref", port: "text" }, to: { node: "v", port: "ref1" } };
    const graph = [picture, { id: "v", type: "tvideo", name: "Clip", fields }];
    cases.push(clip("h3-" + name, model, graph, [link], { ...body, reference_images: [media.image] }));
  }
  return cases.concat(changedVideoChoices());
}

function clip(name, row, nodes, links, bodyExact, settings) {
  return {
    name, ...(settings && { settings }),
    graph: { v: 1, nodes, links }, catalog: { video: [row] },
    assets: { clip: { base64: "AAAAGGZ0eXBpc29tAAAAAGlzb21tcDQyAAAACG1kYXQ=", mime: "video/mp4" } },
    routes: [
      { method: "POST", path: "^/api/generate-video$", json: { runId: "run-1", cost: 0.5 } },
      { path: "^/api/video/status", json: { data: { status: "COMPLETED", output: { video: { url: "{{other}}/v.mp4" } } } } },
      { origin: "other", path: "^/v[.]mp4$", asset: "clip", record: false },
    ],
    expect: { nodes: { v: { status: "done", runId: "run-1" } }, costUsd: 0.5, costExact: true,
      outputs: { Clip: { $media: "video/mp4" } }, ordered: true,
      requests: [{ method: "POST", path: "/api/generate-video", auth: true, bodyExact },
        { method: "GET", path: "/api/video/status?requestId=run-1", auth: true }] },
  };
}

// Exercise each listed voice, language and response format, plus the
// speed bounds and default. Read reviewed rows from disk only. A live
// catalog never becomes an executor input or HTTP destination.
import { readFileSync } from "node:fs";
import { caseDigest } from "./inventory.mjs";

const reviewed = () => JSON.parse(readFileSync(new URL("./model-index.json", import.meta.url))).audio;
const modes = ["saved", "wired", "override"];
const batchSize = 24;
function speechRows(audio) {
  return Object.entries(audio).filter(([, row]) => {
    const sp = row.supported_parameters;
    return row.capabilities?.text_to_speech && (sp?.voices != null || sp?.language?.values != null ||
      sp?.response_format != null || sp?.speed != null);
  });
}

// Defaults can be significant. A saved MP3 request used to disappear even
// when the model would send WAV in its absence.
function options(id, row) {
  const sp = row.supported_parameters, format = sp.response_format, speed = sp.speed;
  const words = (values, blank = false) => Array.isArray(values) && values.length && values.length === new Set(values).size &&
    values.every(v => typeof v === "string" && v.trim() === v && (v || blank) && !/[{}\p{C}]/u.test(v));
  if (!/^[\w./-]+$/.test(id) || id !== row.id || (format != null && (!words(format.values) || !format.values.includes(format.default))) ||
      (sp.voices != null && !words(sp.voices)) ||
      (sp.default_voice != null && !sp.voices?.includes(sp.default_voice)) ||
      (sp.language?.values != null && (!words(sp.language.values, sp.language.default === "") ||
        (sp.language.default != null && !sp.language.values.includes(sp.language.default)))) ||
      sp.upload_audio_format || sp.output_format ||
      (speed != null && ![speed.min, speed.default, speed.max].every(v => Number.isFinite(v) && v > 0)) ||
      (speed && !(speed.min < speed.default && speed.default < speed.max))) {
    throw new Error("Review the supported speech options for " + id);
  }
  const choices = {};
  if (sp.voices) choices.voice = sp.voices;
  if (format) choices.response_format = format.values;
  if (sp.language?.values) choices.language = sp.language.values;
  if (speed) choices.speed = [speed.min, speed.default, speed.max];
  return choices;
}

function batch(row, choices, mode, start, end) {
  const model = row.id, sp = row.supported_parameters;
  const graph = { v: 1, nodes: [], links: [] }, settings = {}, outputs = {}, requests = [];
  for (let i = start; i < end; i++) {
    const id = "line" + i, prompt = mode + " line " + i;
    const fields = { model, prompt };
    const bodyExact = { model, input: prompt };
    // Rotate independent lists so that even the largest menu is exhausted
    // on all three paths, without multiplying every pair of unrelated choices.
    for (const [port, menu] of Object.entries(choices)) {
      const value = menu[i % menu.length];
      if (mode === "saved") {
        fields[port] = value;
        if (port === "language") fields.languagePicked = value;
      } else if (mode === "override") {
        settings[id + "." + port] = String(value);
      } else {
        const source = port + i;
        // These models use the empty choice for automatic language.
        // An empty Text must be optional or it stops the whole graph.
        graph.nodes.push({ id: source, type: "text", fields: { text: String(value), ...(value === "" && { optional: true }) } });
        graph.links.push({ id: "to" + source, from: { node: source, port: "text" }, to: { node: id, port } });
      }
      if (port === "voice" || value !== sp[port].default) bodyExact[port] = value;
    }
    graph.nodes.push({ id, type: "tts", name: id, fields });
    outputs[id] = { $media: "audio/wav", same: "{{data:sample}}" };
    requests.push({ method: "POST", path: "/api/v1/audio/speech", auth: true, bodyExact });
  }
  return {
    name: "speech-" + model.replaceAll("/", "-") + "-" + mode + "-" + start,
    graph, catalog: { audio: [row] }, ...(mode === "override" && { settings }),
    assets: { sample: { wav: { seconds: 0.05, level: [500] } } },
    routes: [{ method: "POST", path: "^/api/v1/audio/speech$", asset: "sample", headers: { "x-cost": "0.01" } }],
    expect: { outputs, requests, costUsd: requests.length / 100, costExact: true, promptTrims: [] },
  };
}

export function speechRequests(audio = reviewed()) {
  const cases = [], menus = [], inventory = {};
  for (const [id, data] of speechRows(audio)) {
    const row = { id, ...data }, choices = options(id, row);
    menus.push({ row, choices });
    const length = Math.max(...Object.values(choices).map(values => values.length));
    for (const mode of modes) for (let i = 0; i < length; i += batchSize) {
      const item = batch(row, choices, mode, i, Math.min(i + batchSize, length));
      cases.push(item);
      if (Object.hasOwn(inventory, item.name)) throw new Error("Duplicate speech case " + item.name);
      inventory[item.name] = caseDigest(item);
    }
  }
  if (!cases.length) throw new Error("Missing reviewed Speech requests");
  return { cases, menus, inventory, requests: cases.reduce((n, c) => n + c.expect.requests.length, 0) };
}

export function verifySpeechMenus(menus, settingKit, check) {
  for (const { row, choices } of menus) {
    const fields = { model: row.id };
    const settings = settingKit({ type: "tts", fields }, { audio: [row] }).settings(fields);
    for (const [port, expected] of Object.entries(choices)) {
      const item = settings.find(s => s.port === port);
      const values = port === "speed" ? [item?.min, item?.max] :
        item?.options?.map(o => o[0]).filter(v => v !== "" || expected.includes(""));
      check("speech." + row.id + "." + port, port === "speed" ? [expected[0], expected.at(-1)] : expected, values);
    }
  }
}

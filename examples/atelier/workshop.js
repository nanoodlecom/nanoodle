// This page has no API client, key or live-model fallback. The saved diff goes
// through the same patch and validation path as an Art Director run.
(async () => {
"use strict";
const $ = id => document.getElementById(id);
const engine = window.NanoodleEngine;
const keys = ["apricot", "thunder-gate", "sakura"];
const edits = ["thunder-gate", "sakura"];
const process = document.querySelector(".process");
const exportsMenu = document.querySelector(".saves");
const game = document.querySelector(".play");
const original = $("open").href;
const titleCase = text => text.slice(0,1).toUpperCase() + text.slice(1);
const current = {};
let kit, key, stage, latest, timer, busy = false;
const tabs = [...document.querySelectorAll("[data-design]")];
const make = (name, text, cls) => {
  const el = document.createElement(name);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  return el;
};
function say(message = "", error = false) {
  $("notice").textContent = message;
  $("notice").classList.toggle("error", error);
}
function fail(error) { say(error.message || String(error), true); }
function save(name, bytes, type = "application/json") {
  const blob = new Blob([bytes], { type });
  const link = make("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  say("Saved " + name);
}
function json(name, value) { save(name + ".json", JSON.stringify(value,null,2) + "\n"); }
async function load() {
  if (window.FOXGLOVE) return window.FOXGLOVE;
  const get = async file => {
    const response = await fetch(file);
    if (!response.ok) throw Error("Could not load " + file);
    return response.json();
  };
  const [saved, fox, lesson, ...originals] = await Promise.all([
    get("helium.json"), get("apricot.json"), get("../teaching/foxglove.json"), ...edits.map(id => get(id + ".json")),
  ]);
  return { saved, fox, lesson, graphs:Object.fromEntries(edits.map((id,i) => [id, originals[i]])) };
}
async function replay(id) {
  const rec = kit.saved[id];
  const graph = kit.graphs[id];
  const director = graph.nodes.find(n => n.type === "artdirector");
  const node = graph.nodes.find(n => n.id === graph.links.find(l => l.from.node === director.id).to.node);
  if (node.type !== director.fields.target || rec.fields.prompt !== director.fields.prompt) throw Error("This brief has no matching recorded edit.");
  let calls = 0;
  const result = await engine.RUNNERS.artdirector(director, {}, {
    patchling: async () => window.NoodlePatchling,
    chat: async (messages, model, options, stream) => {
      if (++calls !== 1 || model !== rec.fields.model || stream || options.temperature !== 0 || options.reasoning_effort !== "low" ||
          !messages.some(m => m.content.includes(rec.fields.prompt))) throw Error("The request no longer matches the recording.");
      return rec.reply;
    },
  });
  const plan = JSON.parse(result.plan);
  if (calls !== 1 || JSON.stringify(plan) !== JSON.stringify(rec.plan)) throw Error("The edit no longer reproduces the recorded settings.");
  current[id] = { node, plan, initial:{ ...plan } };
}
function encode(value) {
  return engine.bytesToBase64(new TextEncoder().encode(JSON.stringify(value)))
    .replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
}
// Keep edits in the URL fragment. No upload, API or round trip.
const editor = graph => (window.FOXGLOVE ? "https://nanoodle.com" : "") + "/#j=" + encode(graph);
function changes(id) {
  const { plan, initial } = current[id];
  return Object.entries(plan).filter(([field,value]) => value !== initial[field]);
}
function workflow() {
  if (!keys.some(id => changes(id).length)) return original;
  // Start fresh so resetting one tab also restores its original wires and brief.
  const graph = structuredClone(kit.lesson);
  const { fox, design, spell, biome, world, note } = Object.fromEntries(graph.nodes.map(n => [n.id,n.fields]));
  if (changes("apricot").length) fox.prompt = current.apricot.plan.prompt;
  const spellEdits = changes("thunder-gate");
  if (spellEdits.length) {
    // A wired plan wins over Spell Forge's own controls. Give Art Director
    // the recorded starting point and the edits, and keep the controls in sync
    // for anyone who disconnects the plan to run Spell Forge locally.
    design.plan = JSON.stringify(current["thunder-gate"].initial,null,2);
    design.prompt = "Change only these spell settings. Keep all other values unchanged.\n" +
      spellEdits.map(([name,value]) => name + " = " + JSON.stringify(value)).join(", ");
    Object.assign(spell,current["thunder-gate"].plan);
  }
  const { biome:selected, color, ...terrain } = current.sakura.plan;
  biome.selected = selected;
  Object.assign(world,terrain);
  // An image overrides the island accent. An explicit custom color should win.
  if (color && color !== current.sakura.initial.color) {
    graph.links = graph.links.filter(l => !(l.to.node === "world" && l.to.port === "image"));
    world.color = color;
    note.text = "One spell, three game assets\n\nThe spell guides the fox’s scarf. The island keeps your chosen roof color. Connect the spell image to Living Worlds to match the roofs too.\n\nArt Director and Build 3D use paid Google Helium calls.";
  }
  return editor(graph);
}
function handoff() {
  const { node, plan } = current[key];
  const step = { ...node, x:35, y:40, fields:plan };
  $("open").href = workflow();
  $("solo").href = editor({ v:1, nodes:[step], links:[] });
  $("reset").hidden = !changes(key).length;
  // The game only needs the two bounded local designs. Keep the prompt here.
  if (!kit.game) game.href = "foxglove/#kit=" + encode(recipes());
}
function recipes() {
  return { portal:current["thunder-gate"].plan, island:current.sakura.plan };
}
function playOffline() {
  const data = encode(recipes());
  const dialog = make("dialog"), close = make("button","← Workshop");
  const frame = make("iframe");
  frame.title = "Foxglove Crossing";
  frame.setAttribute("sandbox","allow-scripts");
  const runtime = $("runtime").textContent;
  const tag = "<script>window.FOXGLOVE_KIT=" + JSON.stringify(data) + ";\n" + runtime + "<" + "/script>";
  const html = kit.game.replace("<!--NANOODLE_ENGINE-->",() => tag);
  frame.srcdoc = html;
  dialog.append(close,frame);
  document.body.append(dialog);
  dialog.onclose = () => { dialog.remove(); game.focus(); };
  close.onclick = () => dialog.close();
  dialog.showModal();
  frame.focus();
}
function stageSpell(data, plan) {
  const canvas = make("canvas"), button = make("button", "", "pause");
  canvas.width = canvas.height = 640;
  const ctx = canvas.getContext("2d");
  canvas.setAttribute("role","img");
  canvas.setAttribute("aria-label", data.report);
  let frame, on = !matchMedia("(prefers-reduced-motion:reduce)").matches, phase = 0.5, last;
  const paint = () => {
    ctx.clearRect(0,0,canvas.width,canvas.height);
    engine.drawSpell(ctx,phase,data);
  };
  function tick(now) {
    const dt = now - (last ?? now);
    if (dt >= 1000/30) {
      phase = (phase + Math.min(dt,100)/(1000*plan.duration)) % 1;
      paint();
      last = now;
    } else last ??= now;
    if (on) frame = requestAnimationFrame(tick);
  }
  const toggle = () => {
    button.textContent = on ? "⏸" : "▶";
    button.setAttribute("aria-label",on ? "Pause" : "Play");
    if (on) frame = requestAnimationFrame(tick);
    else cancelAnimationFrame(frame);
  };
  button.onclick = () => { on = !on; last = undefined; toggle(); };
  $("stage").replaceChildren(canvas,button);
  paint(); toggle();
  return { close() { on = false; cancelAnimationFrame(frame); } };
}
function render() {
  clearTimeout(timer); timer = undefined;
  const { node, plan } = current[key];
  const spell = node.type === "spellforge", fox = node.type === "build3d";
  if (!fox) engine.designSettings(node.type, plan);
  stage?.close(); stage = null;
  $("stage").replaceChildren();
  $("stage").classList.toggle("fox",fox);
  $("hint").textContent = spell ? plan.frames+" frames · "+plan.duration+" s" : "Drag to turn";
  $("tag").textContent = fox ? "Apricot · Sample" : node.name + "  /  " + plan.seed;
  $("download").textContent = spell ? "Sprite sheet PNG" : "Animated GLB";
  $("meta").textContent = spell ? "Layout JSON" : "Map JSON";
  $("meta").hidden = $("still").hidden = fox;
  $("poses").hidden = spell || fox;
  latest = { key, f:{ ...plan }, type:node.type };
  if (spell) {
    stage = stageSpell(engine.generateSpell(plan),plan);
    return;
  }
  if (fox) {
    const { kit3d, sculpture } = window;
    latest.bytes = kit3d.write(sculpture.build(kit3d.build), {
      clips:sculpture.clips, ...(kit.code && { extras:{ nanoodle:{ code:kit.code } } }),
    }).bytes;
  } else {
    const scene = engine.generateWorld(plan);
    latest.meta = scene.map;
    latest.bytes = scene.model;
  }
  try { stage = engine.modelStage($("stage"), latest.bytes, { label:node.name }); }
  catch {
    const picture = make("img",undefined,"poster");
    picture.alt = "Original example of " + node.name;
    picture.src = tabs.find(el => el.dataset.design === key).querySelector("img").src;
    $("stage").replaceChildren(picture);
    $("hint").textContent = "Original sample";
    say("This browser needs WebGL 2 for 3D previews. You can still export the model.",true);
  }
}
function refresh(wait = false) {
  say(); handoff();
  clearTimeout(timer); timer = undefined;
  if (wait) timer = setTimeout(() => { try { render(); } catch (e) { fail(e); } }, 130);
  else { try { render(); } catch (e) { fail(e); } }
}
function populate() {
  const { node:{ type }, plan } = current[key];
  const area = $("settings");
  area.replaceChildren();
  const fox = type === "build3d";
  document.querySelector(".seed-row").hidden = fox;
  if (fox) {
    const label = make("label","Prompt for your version","brief");
    const input = make("textarea");
    input.id = "prompt";
    input.value = plan.prompt;
    input.oninput = () => { plan.prompt = input.value; handoff(); };
    label.append(input);
    area.append(label);
    return;
  }
  const pair = (...entries) => { const box = make("div",undefined,"pair"); box.append(...entries); area.append(box); };
  const spec = field => engine.SETTING_SPECS[type].find(s => s.f === field);
  const choice = (name,field) => {
    const label = make("label",name), select = make("select");
    for (const opt of spec(field).options) {
      const option = make("option",titleCase(opt));
      option.value = opt;
      select.append(option);
    }
    select.value = plan[field];
    select.onchange = () => { plan[field] = select.value; refresh(); };
    label.append(select);
    return label;
  };
  const slider = (name,field,unit = "%") => {
    const { min, max } = spec(field), box = make("label",name,"control"), input = make("input"), out = make("output",plan[field]+unit);
    input.type = "range"; input.min = min; input.max = max; input.step = field === "duration" ? 0.25 : 1;
    input.value = plan[field];
    input.setAttribute("aria-label",name);
    input.oninput = () => { plan[field] = Number(input.value); out.textContent = input.value+unit; refresh(true); };
    input.onchange = () => { if (timer !== undefined) refresh(); };
    box.append(input,out); area.append(box);
  };
  if (type === "livingworlds") {
    area.append(choice("Biome","biome"));
    slider("Relief","relief"); slider("Forest","forest"); slider("Village","village"); slider("River","river");
  } else {
    pair(choice("Spell","spell"),choice("Second spell","blendWith"));
    slider("Second spell","blend"); slider("Intensity","intensity"); slider("Length","duration"," s"); slider("Frames","frames","");
  }
  const row = make("div",undefined,"color"), label = make("label","Accent color"), input = make("input"), clear = make("button","Auto"), code = make("code",plan.color || "Auto");
  input.type = "color"; input.value = plan.color || "#58c8c8";
  input.oninput = () => { plan.color = input.value; code.textContent = input.value; refresh(true); };
  clear.onclick = () => { plan.color = ""; code.textContent = "Auto"; refresh(); };
  label.append(input,code); row.append(label,clear); area.append(row);
  $("seed").value = plan.seed;
}
function showBrief(rec) {
  process.hidden = !rec;
  process.open = false;
  if (!rec) return;
  $("quote").textContent = "“" + rec.fields.prompt + "”";
  $("price").textContent = "$" + Number(rec.usd.toFixed(7)) + " for the original edit · Free to replay";
  $("brief").href = editor(kit.graphs[key]);
  const delta = $("delta");
  delta.replaceChildren();
  for (const line of rec.reply.split("\n")) {
    if (line.startsWith("```")) continue;
    delta.append(make("span",line+"\n",line.startsWith("+") ? "addition" : line.startsWith("-") ? "deletion" : ""));
  }
}
function activate(id) {
  key = id;
  const { node } = current[id];
  const tab = tabs.find(t => t.dataset.design === id);
  for (const button of tabs) button.setAttribute("aria-pressed",String(tab === button));
  document.documentElement.style.setProperty("--glow",getComputedStyle(tab).getPropertyValue("--tint"));
  const title = engine.NODE_TYPES[node.type].title;
  $("title").textContent = title;
  $("solo").textContent = "Open only " + title + " ↗";
  $("info").textContent = node.type === "build3d" ?
    "The fox is a hand-built sample. Build 3D uses paid Google Helium calls to make a new fox from your prompt." :
    "Run " + title + " on its own for free with these exact settings.";
  exportsMenu.open = false;
  showBrief(kit.saved[key]);
  populate();
  refresh();
}
async function exportPort(which) {
  if (!latest || busy) return;
  if (timer !== undefined) render();
  const selected = latest, id = selected.key;
  if (selected.type === "build3d") {
    // Both samples include their source so Build 3D can edit the exported GLB.
    if (!kit.code) {
      const file = await fetch("samples/apricot.glb");
      if (!file.ok) throw Error("Could not load the example GLB.");
      return save("apricot.glb",await file.arrayBuffer(),"model/gltf-binary");
    }
    return save("apricot.glb",selected.bytes,"model/gltf-binary");
  }
  const name = id + "-" + selected.f.seed;
  const spell = selected.type === "spellforge";
  if (which === "download" && !spell) return save(name+".glb",selected.bytes,"model/gltf-binary");
  if (which === "meta" && !spell) return json(name+"-map",selected.meta);
  busy = true;
  const buttons = document.querySelectorAll(".saves button");
  buttons.forEach(button => button.disabled = true);
  try {
    say("Rendering the PNG files locally…");
    // Use the real maker on export so the PNG contains the Game clip note.
    selected.files ??= await engine.RUNNERS[selected.type]({ id,type:selected.type,fields:selected.f },{},{});
    if (which === "meta") json(name + "-layout", JSON.parse(selected.files.layout));
    else {
      const port = which === "still" ? "image" : "sheet";
      save(name+"-"+port+".png",engine.dataUrlBytes(selected.files[port]).bytes,"image/png");
    }
  } catch (error) { fail(error); }
  finally { busy = false; buttons.forEach(button => button.disabled = false); }
}
try {
  kit = await load();
  engine.stageKit(window);
  const node = kit.fox.nodes[0];
  current.apricot = { node, plan:{ ...node.fields }, initial:node.fields };
  await Promise.all(edits.map(replay));
  for (const button of tabs) button.onclick = () => {
    const id = button.dataset.design;
    if (location.protocol !== "file:") history.replaceState(null,"","#"+id);
    activate(id);
  };
  if (kit.game) game.onclick = event => {
    event.preventDefault();
    playOffline();
  };
  $("reset").onclick = () => {
    current[key].plan = { ...current[key].initial };
    populate(); refresh();
  };
  $("reroll").onclick = () => {
    const plan = current[key].plan;
    plan.seed = (plan.seed+1)%10000; $("seed").value = plan.seed;
    refresh();
  };
  $("seed").onchange = () => {
    const n = $("seed").valueAsNumber;
    if (Number.isInteger(n) && n >= 0 && n <= 9999) { current[key].plan.seed = n; refresh(); }
    else { $("seed").value = current[key].plan.seed; say("Choose a whole seed from 0 to 9999.",true); }
  };
  for (const id of ["download","meta","still","poses"]) $(id).onclick = () => exportPort(id).catch(fail);
  const first = location.hash.slice(1);
  activate(keys.includes(first) ? first : keys[0]);
} catch (error) {
  document.querySelectorAll("button").forEach(button => button.disabled = true);
  fail(error);
}
})();

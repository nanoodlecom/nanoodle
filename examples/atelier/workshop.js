// This page has no API client, key or live-model fallback. The saved diff goes
// through the same patch and validation path as an Art Director run.
(async () => {
"use strict";
const $ = id => document.getElementById(id);
const engine = window.NanoodleEngine;
const keys = ["apricot", "thunder-gate", "sakura"];
const creatures = { grove:"Grove fawn", reef:"Reef dragon", ember:"Ember drake", frost:"Snow hare", dusk:"Dusk bat-cat", storm:"Storm fox" };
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
  const graphs = {};
  await Promise.all(keys.map(async id => {
    const [original, local] = await Promise.all([get(id + ".json"), get(id + "-local.json")]);
    graphs[id] = { original, local };
  }));
  return { graphs, saved: await get("helium.json"), lesson: await get("../teaching/foxglove.json"),
    localLesson: await get("foxglove-local.json"), trio: await get("trio-local.json") };
}
async function replay(id) {
  const rec = kit.saved[id];
  const graph = kit.graphs[id].original;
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
  current[id] = {
    type: node.type, plan, start:engine.designSettings(node.type,{}), name:node.name,
    parents: graph.links.filter(w => w.from.port === "dna").map(w => ({
      port:w.to.port, id:w.from.node, fields:{ ...graph.nodes.find(n => n.id === w.from.node).fields },
    })),
  };
}
function play() {
  // Only the five bounded fields objects travel to the game. No names, media
  // or saved prompts. The game also validates incoming recipes on its side.
  const { parents, plan: child } = current.apricot;
  const recipes = { hare:parents[0].fields, fox:parents[1].fields, child,
    portal:current["thunder-gate"].plan, island:current.sakura.plan };
  const data = engine.bytesToBase64(new TextEncoder().encode(JSON.stringify(recipes)))
    .replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
  if (!kit.game) {
    // Keep the workshop's current choices alive for the return trip.
    window.open("foxglove/#kit=" + data, "_blank", "noopener");
    return;
  }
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
  dialog.onclose = () => { dialog.remove(); document.querySelector(".play").focus(); };
  close.onclick = () => dialog.close();
  dialog.showModal();
  frame.focus();
}
function localGraph(which = key) {
  const { plan, parents } = current[which];
  const graph = structuredClone(kit.graphs[which].local);
  for (const node of graph.nodes) {
    const parent = parents.find(p => p.id === node.id);
    node.fields = { ...(parent ? parent.fields : plan) };
    if (parent) node.name = parent.port.at(-1) + " · " + creatures[node.fields.family];
  }
  return graph;
}
function remix() {
  const graph = structuredClone(kit.trio);
  const nodes = keys.flatMap(id => localGraph(id).nodes);
  for (const node of graph.nodes) {
    const { fields, name } = nodes.find(n => n.id === node.id);
    Object.assign(node, { fields, name });
  }
  return graph;
}
// Only read the five expected sets of controls. Never import a link, prompt,
// user-supplied name, network node, renderer, HTML or script into the workshop.
async function restore(file) {
  if (!file) return;
  try {
    if (file.size > 65536) throw Error();
    const saved = JSON.parse(await file.text());
    if (saved.v !== 1 || !Array.isArray(saved.nodes) || saved.nodes.length !== kit.trio.nodes.length) throw Error();
    const checked = new Map();
    const shape = obj => JSON.stringify(Object.keys(obj).sort());
    for (const node of kit.trio.nodes) {
      const candidate = saved.nodes.find(n => n.id === node.id && n.type === node.type);
      const held = candidate.fields;
      if (shape(held) !== shape(node.fields)) throw Error();
      engine.designSettings(node.type, { plan: JSON.stringify(held) });
      checked.set(node.id, held);
    }
    for (const id of keys) {
      const item = current[id];
      for (const p of item.parents) p.fields = checked.get(p.id);
      const node = kit.graphs[id].local.nodes.find(n => !item.parents.some(p => p.id === n.id));
      item.plan = checked.get(node.id);
    }
    activate(key);
    $("remix-message").textContent = "Opened all three designs. Your remix is ready to play.";
  } catch {
    $("remix-message").textContent = "Choose a JSON file made with Save all three. Your designs are unchanged.";
  }
}
function fields(item) {
  const f = { ...item.plan };
  for (const p of item.parents) f[p.port] = JSON.stringify(engine.generateCreature(p.fields).dna);
  return f;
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
  const item = current[key], plan = item.plan;
  const spell = item.type === "spellforge", world = item.type === "livingworlds";
  const f = fields(item);
  engine.designSettings(item.type,f);
  stage?.close(); stage = null;
  $("stage").replaceChildren();
  $("hint").textContent = spell ? plan.frames+" frames · "+plan.duration+" s" : "Drag to turn";
  $("tag").textContent = item.name + "  /  " + plan.seed;
  $("mainfile").textContent = spell ? "Save sprite sheet" : "Save GLB";
  $("meta").textContent = spell ? "Layout" : world ? "Map" : "DNA";
  $("poses").hidden = spell;
  latest = { key, f, type:item.type };
  if (spell) {
    const s = engine.generateSpell(plan);
    stage = stageSpell(s,plan);
  } else {
    if (world) {
      const scene = engine.generateWorld(plan);
      latest.meta = scene.map;
      latest.bytes = scene.model;
    } else {
      const child = engine.generateCreature(f);
      latest.meta = child.dna;
      latest.bytes = engine.buildCreature(window.kit3d,child.dna);
    }
    try { stage = engine.modelStage($("stage"), latest.bytes, {label:item.name}); }
    catch {
      const picture = make("img",undefined,"poster");
      picture.alt = "Original example of " + item.name;
      picture.src = tabs.find(el => el.dataset.design === key).querySelector("img").src;
      $("stage").replaceChildren(picture);
      $("hint").textContent = "Original sample";
      say("This browser needs WebGL 2 to show the 3D preview. You can still save the model.",true);
    }
  }
}
function refresh(wait = false) {
  say();
  clearTimeout(timer); timer = undefined;
  if (wait) timer = setTimeout(() => { try { render(); } catch (e) { fail(e); } }, 130);
  else { try { render(); } catch (e) { fail(e); } }
}
function populate() {
  const { plan, type, parents } = current[key];
  const area = $("settings");
  area.replaceChildren();
  const pair = (...entries) => { const box = make("div",undefined,"pair"); box.append(...entries); area.append(box); };
  const spec = field => engine.SETTING_SPECS[type].find(s => s.f === field);
  const choice = (name,field,object = plan) => {
    const label = make("label",name), select = make("select");
    for (const opt of spec(field).options) {
      const option = make("option",field === "family" ? creatures[opt] : titleCase(opt));
      option.value = opt;
      select.append(option);
    }
    select.value = object[field];
    select.onchange = () => { object[field] = select.value; refresh(); };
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
  if (parents.length) {
    pair(choice("Parent A","family",parents[0].fields),choice("Parent B","family",parents[1].fields));
    area.append(choice("Mutation family","family"));
    slider("Parent B","blend"); slider("Mutation","mutation"); slider("Ear length","ears");
  } else if (type === "livingworlds") {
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
function showEdit(full) {
  const { start } = current[key], rec = kit.saved[key];
  $("diff").setAttribute("aria-expanded",String(full));
  $("diff").textContent = full ? "Show changes" : "Show diff";
  const delta = $("delta");
  delta.replaceChildren();
  if (full) {
    const pre = make("pre");
    for (const line of rec.reply.split("\n")) {
      if (line.startsWith("```")) continue;
      pre.append(make("span",line+"\n",line.startsWith("+") ? "addition" : line.startsWith("-") ? "deletion" : ""));
    }
    delta.append(pre);
    return;
  }
  for (const [field,value] of Object.entries(rec.plan)) {
    if (value === start[field]) continue;
    const row = make("div",undefined,"delta-row");
    for (const col of [field,start[field] === "" ? "auto" : start[field],"→",value]) row.append(make("span",String(col)));
    delta.append(row);
  }
}
function activate(id) {
  key = id;
  const rec = kit.saved[id], type = rec.fields.target;
  const tab = tabs.find(t => t.dataset.design === id);
  for (const button of tabs) button.setAttribute("aria-pressed",String(tab === button));
  document.documentElement.style.setProperty("--glow",getComputedStyle(tab).getPropertyValue("--tint"));
  $("title").textContent = $("maker").textContent = engine.NODE_TYPES[type].title;
  $("quote").textContent = "“" + rec.fields.prompt + "”";
  $("price").textContent = "$" + Number(rec.usd.toFixed(7)) + " recorded · $0 to replay";
  $("explain").textContent = type === "creaturebreeder" ? "The local workflow keeps the two parents and your settings. Save the DNA to use this child as a parent in the next generation." :
    type === "spellforge" ? "Send the sprite sheet and its layout into Animate 2D. A Game node can also read the timing from the sheet itself." :
    "Save the island and its tile map for a game. The map includes heights, buildings, a key for obstacles and the position of the bridge.";
  if (kit.links) $("open").href = kit.links[id];
  else $("open").hidden = true;
  showEdit(false); populate(); refresh();
}
async function again() {
  const id = key;
  try {
    await replay(id);
    if (id === key) { activate(id); say("Patchling reapplied the saved edit locally."); }
  } catch (error) { fail(error); }
}
async function exportPort(which) {
  if (!latest || busy) return;
  if (timer !== undefined) render();
  const selected = latest, id = selected.key, name = id + "-" + selected.f.seed;
  const spell = selected.type === "spellforge";
  if (which === "download" && !spell) return save(name+".glb",selected.bytes,"model/gltf-binary");
  if (which === "meta" && !spell) return json(name+(selected.type === "creaturebreeder" ? "-dna" : "-map"),selected.meta);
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
async function links() {
  if (kit.links || window.FOXGLOVE || !window.CompressionStream) return;
  const addresses = {};
  for (const [id,g] of Object.entries(kit.graphs)) {
    const stream = new Blob([JSON.stringify(g.original)]).stream().pipeThrough(new CompressionStream("gzip"));
    const data = new Uint8Array(await new Response(stream).arrayBuffer());
    addresses[id] = "/#g="+engine.bytesToBase64(data).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");
  }
  kit.links = addresses;
}
try {
  kit = await load();
  engine.stageKit(window);
  await Promise.all([...keys.map(replay), links()]);
  for (const button of tabs) button.onclick = () => {
    const id = button.dataset.design;
    if (location.protocol !== "file:") history.replaceState(null,"","#"+id);
    activate(id);
  };
  document.querySelector(".play").onclick = event => {
    event.preventDefault();
    play();
  };
  $("reset").onclick = $("replay").onclick = again;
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
  $("diff").onclick = () => showEdit($("diff").getAttribute("aria-expanded") !== "true");
  $("local").onclick = () => json(key+"-local",localGraph());
  $("plan").onclick = () => json(key+"-plan",current[key].plan);
  $("remix").onclick = () => {
    json("trio-local",remix());
    $("remix-message").textContent = "Saved all three in trio-local.json";
  };
  $("restore").onclick = () => $("pick").click();
  $("pick").onchange = event => { restore(event.target.files[0]); event.target.value = ""; };
  $("free-lesson").onclick = () => json("foxglove-local",kit.localLesson);
  $("lesson").onclick = () => json("foxglove",kit.lesson);
  $("live").onclick = () => json(key,kit.graphs[key].original);
  for (const id of ["download","meta","still","poses"]) $(id).onclick = () => exportPort(id).catch(fail);
  const first = location.hash.slice(1);
  activate(keys.includes(first) ? first : keys[0]);
} catch (error) {
  document.querySelectorAll("button").forEach(button => button.disabled = true);
  fail(error);
}
})();

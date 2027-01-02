// Shared by the editor naming form and the standalone builder.
// Published examples open with a short title and task in "Start here".
// Only use that format for an actual workflow. Ordinary sticky notes,
// credits and longer instructions stay out of the generated page header.
function exampleBrief(graph){
  if(!graph.nodes.some(n=>n && n.type!=="comment")) return null;
  const note = graph.nodes.find(n=>n?.type==="comment" && n.name==="Start here");
  const body = note?.fields?.text;
  if(typeof body!=="string") return null;
  const [title, task, check] = body.trim().split(/\r?\n\r?\n/);
  if(!title || !task || title.length>64 || /[\r\n]|^By\s/i.test(title)) return null;
  // Library guides name the first input in the final paragraph. Give their
  // one-line task room for a second sentence without lifting long freeform notes.
  const limit = check?.startsWith("Start with ") ? 360 : 180;
  return { title, task:check && task.length<=limit && !/[\r\n]/.test(task) ? task : "" };
}
function deriveTitle(graph){
  const brief = exampleBrief(graph);
  if(brief) return brief.title;
  const nodes = graph.nodes.filter(n=> n && n.type!=="comment");
  // 1) Prompt gist — a text node first, else the first prompt-ish field on any node.
  // A system prompt tells a model how to behave ("You receive a description…"),
  // so it never describes what the app makes. Leave it out.
  const PF = ["text","prompt","instruction","description","caption"];
  let promptStr = "";
  const txt = nodes.find(n=>n.type==="text" && typeof n.fields?.text==="string" && n.fields.text.trim());
  if(txt){ promptStr = txt.fields.text; }
  else { for(const n of nodes){ if(!n.fields) continue;
    for(const f of PF){ const v=n.fields[f]; if(typeof v==="string" && v.trim()){ promptStr=v; break; } }
    if(promptStr) break; } }
  if(promptStr){
    const phrase = promptStr.trim().split(/[\n.!?。！？]/,1)[0].trim().replace(/\s+/g," ");
    let w = phrase.length<=48 ? phrase : phrase.slice(0,49).replace(/\s*\S*$/, "");
    const tail = /[\s,;:.!…–—、。，-]+$/;
    w = w.replace(tail, "").replace(/(?:\s+(?:on|in|with|at|to|from|by|for|of|the|and|a|an))+$/i,"").replace(tail, "");
    if(w) return w.charAt(0).toUpperCase()+w.slice(1);   // capitalize the derived name
  }
  if(nodes.some(n=>n.type==="sprite-stack-render")) return "Sprite stack";
  const assets = { collisionnet:"Collision Network", effectsnet:"Effects Network", steeringnet:"Steering Network", trainnet:"Train Network",
    build3d:"Build 3D", spellforge:"Spell Forge", livingworlds:"Living Worlds" };
  const hardware = [...new Set(nodes.map(n=>({circuit:"Circuit",case:"Case",program:"Program"}[n.type])).filter(Boolean))];
  if(hardware.length) return hardware.length===1 ? hardware[0] : "Electronics project";
  const makers = new Set(nodes.filter(n=>Object.hasOwn(assets,n.type)).map(n=>assets[n.type]));
  if(makers.size) return makers.size===1 ? [...makers][0] : "Game assets";
  if(nodes.some(n=>n.type==="artdirector")) return "Art Director";
  // 2) Output kinds -> "<Kind> Generator", or "<A> & <B> Generator" for a mixed pipeline.
  const kinds=[...new Set(nodes.map(n=>({image:"Image",tvideo:"Video",ivideo:"Video",music:"Music",remix:"Music",
    tts:"Speech",llm:"Text",vision:"Vision"}[n.type])).filter(Boolean))];
  if(kinds.length===1) return kinds[0]+" Generator";
  if(kinds.length>1)  return kinds.slice(0,2).join(" & ")+" Generator";
  // 3) Never bake the frozen default into shareable files — distinct but graph-agnostic.
  return "AI Workflow";
}

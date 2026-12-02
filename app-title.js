// Shared by the editor naming form and the standalone builder.
function deriveTitle(graph){
  // Sticky-note captions are author scaffolding, not the app's purpose — exclude them
  // so a note-only graph never titles the app with a stray caption.
  const nodes = graph.nodes.filter(n=> n && n.type!=="comment");
  // 1) Prompt gist — a text node first, else the first prompt-ish field on any node.
  const PF = ["text","prompt","instruction","system","description","caption"];
  let promptStr = "";
  const txt = nodes.find(n=>n.type==="text" && ((n.fields&&n.fields.text)||"").trim());
  if(txt){ promptStr = txt.fields.text; }
  else { for(const n of nodes){ if(!n.fields) continue;
    for(const f of PF){ const v=n.fields[f]; if(typeof v==="string" && v.trim()){ promptStr=v; break; } }
    if(promptStr) break; } }
  if(promptStr){
    const phrase = promptStr.trim().split(/[\n.!?。！？]/,1)[0].trim().replace(/\s+/g," ");
    let w = phrase.length<=48 ? phrase : phrase.slice(0,49).replace(/\s*\S*$/, "");
    w = w.replace(/[\s,;:.!…–—、。，-]+$/, "").replace(/(?:\s+(?:on|in|with|at|to|from|by|for|of|the|and|a|an))+$/i,"");
    if(w) return w.charAt(0).toUpperCase()+w.slice(1);   // capitalize the derived name
  }
  // 2) Output kinds -> "<Kind> Generator", or "<A> & <B> Generator" for a mixed pipeline.
  const kinds=[...new Set(nodes.map(n=>({image:"Image",tvideo:"Video",ivideo:"Video",music:"Music",remix:"Music",
    tts:"Speech",llm:"Text",vision:"Vision"}[n.type])).filter(Boolean))];
  if(kinds.length===1) return kinds[0]+" Generator";
  if(kinds.length>1)  return kinds.slice(0,2).join(" & ")+" Generator";
  // 3) Never bake the frozen default into shareable files — distinct but graph-agnostic.
  return "AI Workflow";
}

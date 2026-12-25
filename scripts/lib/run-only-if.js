// ---------- run only if ----------
// Inlined in both the editor and the exported app by scripts/sync-video-reference.mjs.
// A wire into the port "runIf" of a step says whether the step runs, and nothing else: it brings no value and changes no
// setting. It is open when something comes through it, and of several such wires one open wire is enough. The other wires
// of the step keep their own rule beside it.
const takesRunIf = (type)=> !/^(text|choice|upload|aupload|vupload|mupload|dupload|comment)$/.test(type);
// A step that answers on one of its two ports, yes and no. A wire from one of those.
const answersYesNo = (n)=> n?.type==="decide" && n.fields?.branch===true;
const isAnswer = (l, find)=> /^(yes|no)$/.test(l.from.port) && answersYesNo(find(l.from.node));
// Can an answer keep a step of this workflow from running?
const canPassOver = (links, find)=> links.some(l=> l.to.port==="runIf" || isAnswer(l, find));
// The wires into a step that can keep it from running, in sets: it runs when every set has an open wire.
function runSets(into, answers, routed){
  const rest = into.filter(l=> l.to.port!=="runIf"), sides = rest.filter(answers);
  return [into.filter(l=> l.to.port==="runIf"), sides.length ? sides : rest.filter(l=> routed(l.from.node))].filter(set=> set.length);
}
// Which steps of a run are passed over, once those before them have settled. null when every step runs. The rule of
// planBranches in the library, with "run only if" added. order: the steps of the run, each after those it needs.
function planRoutes(links, order, find){
  if(!canPassOver(links, find)) return null;
  const answers = new Set(links.filter(l=> isAnswer(l, find)));
  const into = new Map(order.map(id=> [id, []])), sets = new Map(), skipped = new Map();
  for(const l of links) into.get(l.to.node)?.push(l);
  for(const id of order){
    const own = runSets(into.get(id), l=> answers.has(l), from=> sets.has(from));
    if(own.length) sets.set(id, own);
  }
  const closed = (l, outOf)=>{
    if(skipped.has(l.from.node)) return true;
    const out = outOf(l.from.node), side = answers.has(l) && out?.decision?.branch;
    return answers.has(l) ? /^(yes|no)$/.test(side) && side!==l.from.port : l.to.port==="runIf" && !!out && !String(out[l.from.port] ?? "").trim();
  };
  return {
    // The wires that bring something, or null when the step is passed over.
    // outOf(id): what a step gave, or null when it failed.
    activeLinks(id, outOf){
      const shut = sets.get(id)?.find(set=> set.every(l=> closed(l, outOf)));
      if(shut){ skipped.set(id, shut[0].to.port==="runIf" ? "skipped — “run only if” said no" : "skipped — branch not selected"); return null; }
      return into.get(id).filter(l=> !closed(l, outOf));
    },
    why:(id)=> skipped.get(id),   // what the card of such a step says
  };
}

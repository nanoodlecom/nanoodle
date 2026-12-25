// ---------- run only if ----------
// Inlined in both the editor and the exported app by scripts/sync-video-reference.mjs. The surrounding runtime supplies t().
// A wire into the port "runIf" of a step says whether the step runs, and nothing else: it brings no value and changes no
// setting. It is open when something comes through it, and of several such wires one open wire is enough. The other wires
// of the step keep their own rule beside it.
const takesRunIf = (type)=> !/^(text|choice|upload|aupload|vupload|mupload|dupload|comment)$/.test(type);
// A step that answers on one of its two ports, yes and no. A wire from one of those.
const answersYesNo = (n)=> n?.type==="compare" || n?.type==="decide" && n.fields?.branch===true;
const isAnswer = (l, find)=> /^(yes|no)$/.test(l.from.port) && answersYesNo(find(l.from.node));
// Such a wire can't turn a switch: it brings the text that was judged, and on the other answer the step doesn't run at all.
// What to say about it, or "". kit: what the page knows of the model (see fillWiredSettings).
function answerAtSwitch(l, kit, fields, find){
  const type = find(l.to.node)?.type, d = isAnswer(l, find) && isSettingPort(type, l.to.port) && wiredSettingDefs(type, kit.base(fields), kit.it, fields).find(d=> d.onoff && d.port===l.to.port);
  return d ? t("A yes or no only decides whether a step runs, so it can’t turn “{setting}” on or off. Connect it to “run only if” instead.").replace("{setting}", ()=> t(d.label)) : "";
}
// Can an answer keep a step of this workflow from running?
const canPassOver = (links, find)=> links.some(l=> l.to.port==="runIf" || isAnswer(l, find));
// The wires into a step that can keep it from running, in sets: it runs when every set has an open wire.
function runSets(into, answers, routed){
  const rest = into.filter(l=> l.to.port!=="runIf"), sides = rest.filter(answers);
  return [into.filter(l=> l.to.port==="runIf"), sides.length ? sides : rest.filter(l=> routed(l.from.node))].filter(set=> set.length);
}
// Which steps of a run are passed over, once those before them have settled. null when every step runs. The rule of
// planBranches in the library, with "run only if" and Compare added. order: the steps of the run, each after those it needs.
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
// ---------- Compare ----------
// Yes or no without a model: is the number in a text high enough, or is a word in it. The text goes on through that port, as it
// does from a Decide.
const COMPARE_WAYS = [["at least", "is at least"], ["at most", "is at most"], ["equals", "equals"], ["contains", "contains"]];
const compareWay = (f)=> COMPARE_WAYS.some(w=> w[0]===f.op) ? f.op : "at least";
const comparedNumber = (text)=> wiredNumber(String(text).replace(/%/g, ""));   // read as a setting reads one. 85% counts as 85
const shortText = (text, most)=> text.length>most ? text.slice(0, most)+"…" : text;
// Why a Compare can't answer whatever text arrives, or "". Asked before anything is paid.
function compareProblem(n, links){
  const wired = (port)=> links.some(l=> l.to.node===n.id && l.to.port===port);
  return n.type!=="compare" || wired("text") && wired("value") ? "" : wired("text") ? compareValueProblem(n.fields) : t("There is no text to compare.");
}
function compareValueProblem(f){
  const want = String(f.value ?? "").trim();
  if(!want) return t("Type what to compare with.");
  return !/^at /.test(compareWay(f)) || comparedNumber(want)!=null ? "" : t("“{value}” is not one number. Type one number to compare with.").replace("{value}", ()=> shortText(want, 60));
}
function runCompare(f, input){
  const want = String(f.value ?? "").trim(), way = compareWay(f), text = String(input ?? "").trim(), wrong = input==null ? t("There is no text to compare.") : compareValueProblem(f);
  if(wrong) throw new Error(wrong);
  const flat = s=> s.toLowerCase().replace(/\s+/g, " "), bare = s=> flat(s).replace(/^["'*_\x60 ]+|["'*_\x60.,;! ]+$/g, "") || flat(s);   // "Yes." is yes
  const got = way==="contains" || way==="equals" && !/^[-−–]?[\d.,]+ ?%?$/.test(want) ? null : comparedNumber(text), limit = got==null ? null : comparedNumber(want);
  if(got==null && /^at /.test(way)) throw new Error(t(text ? "“{text}” is not one number, so it can’t be compared. Have the step before answer with a number only." : "There is no text to compare.").replace("{text}", ()=> shortText(text, 60)));
  const yes = way==="at least" ? got>=limit : way==="at most" ? got<=limit : way==="contains" ? flat(text).includes(flat(want)) : got!=null && got===limit || bare(text)===bare(want);
  const branch = yes ? "yes" : "no";
  return { [branch]:text || branch, decision:{ branch, bare:!text, saw:got!=null ? String(got) : shortText(text, 60) } };
}
// What the card and an app show: the answer, and what it was about.
const compareSummary = (out)=> out?.decision ? [t(out.decision.branch), out.decision.saw].filter(Boolean).join(" · ") : "";

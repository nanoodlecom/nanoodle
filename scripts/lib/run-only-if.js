// ---------- run only if ----------
// Inlined in both the editor and the exported app by scripts/sync-video-reference.mjs. The surrounding runtime supplies t() and wireOutput().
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
    return answers.has(l) ? /^(yes|no)$/.test(side) && side!==l.from.port : l.to.port==="runIf" && !!out && !String(wireOutput(out, l.from.port) ?? "").trim();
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
// Does this wire open "run only if"? true or false when that is sure before the run, undefined when only the run can tell. A file is
// there once its step has finished; a text can be blank, and some steps can finish without a file.
function opensRunIf(l, links, find){
  const src = find(l.from.node), file = (NODE_TYPES[src?.type]?.outputs || []).some?.(p=> p.name===l.from.port && p.type!=="text");
  if(!src || links.some(x=> x.to.node===src.id) && !takesRunIf(src.type)) return undefined;
  if(takesRunIf(src.type)) return file && guaranteedWireOutput(l, find) && !/^(model3d|splitsong|videosound)$/.test(src.type) || undefined;
  return file ? !leftEmpty(src) : /^(text|choice)$/.test(src.type) ? !!writtenText(src).trim() : undefined;
}
// The steps that may turn out not to run: an answer, a gate, or a blank wire into "run only if" can switch each of them off, and all that
// follows. What is wrong with one is said when its turn comes, because the run may not need it.
function mayNotRun(links, find){
  const opens = new Map(), after = new Map(), pending = [], maybe = new Set();
  for(const l of links){
    const {from, to} = l, src = find(from.node), f = src?.fields || {}, wired = port=> links.some(x=> x.to.node===from.node && x.to.port===port);
    if(!after.has(from.node)) after.set(from.node, []);
    after.get(from.node).push(to.node);
    if(to.port==="runIf") opens.set(to.node, opens.get(to.node) || !isAnswer(l, find) && opensRunIf(l, links, find)===true);
    else if(isAnswer(l, find) || src?.type==="decide" && f.branch!==true && (f.gate===true || f.gate==="true" || wired("gate")) && (f.mode==="yesno" || wired("mode"))) pending.push(to.node);
  }
  for(const [id, sure] of opens) if(!sure) pending.push(id);
  while(pending.length){
    const id = pending.pop();
    if(!maybe.has(id)){ maybe.add(id); pending.push(...after.get(id) || []); }
  }
  return maybe;
}
// ---------- what a run leaves out ----------
// The steps that need not wait for their turn: each one that can't run (problems: id → why), and the paid steps whose result would go to
// such steps alone. The rest of the run goes on. sure: the steps that will certainly be reached. asked: those the user pressed Play on.
// paid(id): whether it is a paid step. Returns id → { problem } or, for a step that would be paid for nothing, { behind }: that one may
// still show a result it has, but sends nothing. A result that only lets a step run is one to show, so its step is not left out.
function leftOut(ids, sure, asked, links, problems, paid, find){
  const out = new Map([...problems].map(([id, problem])=> [id, { problem }])), dead = new Map([...problems.keys()].map(id=> [id, id])), idle = new Map();
  const shown = (id)=> !links.some(l=> l.from.node===id && (l.to.port!=="runIf" || isAnswer(l, find)));
  for(let more = dead.size>0; more;){   // what comes after a step that can't run is passed over too
    more = false;
    for(const l of links) if(sure.has(l.to.node) && dead.has(l.from.node) && !dead.has(l.to.node)){ dead.set(l.to.node, dead.get(l.from.node)); more = true; }
  }
  for(let more = dead.size>0; more;){
    more = false;
    for(const id of ids) if(!dead.has(id) && !idle.has(id) && !asked.has(id) && !shown(id)){
      const next = links.filter(l=> l.from.node===id && ids.has(l.to.node)).map(l=> dead.get(l.to.node) || idle.get(l.to.node));
      if(next.length && next.every(Boolean)){ idle.set(id, next[0]); more = true; }
    }
  }
  for(const [id, behind] of idle) if(paid(id)) out.set(id, { behind });
  return out;
}
const behindText = (name)=> t("skipped — {name} can’t run").replace("{name}", ()=> name);

// ---------- Compare ----------
// Yes or no without a model: is the number in a text high enough, or is a word in it. The text goes on through that port, as it
// does from a Decide.
const COMPARE_WAYS = [["at least", "is at least"], ["at most", "is at most"], ["equals", "equals"], ["contains", "contains"]];
const compareWay = (f)=> COMPARE_WAYS.some(w=> w[0]===f.op) ? f.op : "at least";
const comparedNumber = (text)=> wiredNumber(String(text).replace(/%/g, ""));   // read as a setting reads one. 85% counts as 85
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
  const flat = s=> s.toLowerCase().replace(/\s+/g, " "), bare = s=> bareWord(flat(s), "\"'*_\x60 ") || flat(s);   // "Yes." is yes
  const got = way==="contains" || way==="equals" && !/^[-−–]?[\d.,]+ ?%?$/.test(want) ? null : comparedNumber(text), limit = got==null ? null : comparedNumber(want);
  if(got==null && /^at /.test(way)) throw new Error(t(text ? "“{text}” is not one number, so it can’t be compared. Have the step before answer with a number only." : "There is no text to compare.").replace("{text}", ()=> shortText(text, 60)));
  const yes = way==="at least" ? got>=limit : way==="at most" ? got<=limit : way==="contains" ? flat(text).includes(flat(want)) : got!=null && got===limit || bare(text)===bare(want);
  const branch = yes ? "yes" : "no";
  return { [branch]:text || branch, decision:{ branch, bare:!text, saw:got!=null ? String(got) : shortText(text, 60) } };
}
// What the card and an app show: the answer, and what it was about.
const compareSummary = (out)=> out?.decision ? [t(out.decision.branch), out.decision.saw].filter(Boolean).join(" · ") : "";

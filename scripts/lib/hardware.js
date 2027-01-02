
// ---------- Circuit, Case and Program ----------
// Inlined in both the editor and the exported app by scripts/sync-video-reference.mjs. The surrounding runtime supplies t() and esc().
// A result that is not finished has to be as easy to see as one that is, and each says that nobody has built it.
const HARDWARE_STEP = /^(circuit|case|program)$/;
const HARDWARE_ROUNDS = 4, HARDWARE_ROUNDS_MAX = 8;
// What the first run of a step loads, in MB, as the kit counts it. scripts/check-circuit.mjs compares them with vendor/circuit-kit.
const HARDWARE_DOWNLOAD = { circuit:7.5, case:1.4, both:7.7 };
// Why this browser can't check a circuit or a case, or "". The kit asks the same before it starts. Here it is asked before anything is paid.
function hardwareProblem(type){
  if(type!=="circuit" && type!=="case") return "";
  const away = typeof kitAway==="function" ? kitAway() : "";
  if(away) return away;
  if(typeof Worker==="undefined" || typeof WebAssembly==="undefined") return t("This browser can’t check a circuit. Try a current version of Chrome, Edge, Firefox or Safari.");
  if(type==="case" && hardwareProblem.webgl===undefined){
    const gl = document.createElement("canvas").getContext("webgl2");
    hardwareProblem.webgl = !!gl;
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
  }
  return type==="case" && !hardwareProblem.webgl ? t("This browser can’t draw in 3D (no WebGL 2), and a case is checked in 3D.") : "";
}
// Why a wire of these steps can't bring what its input needs, or "". The files are for the person, and only a Circuit writes the
// text with the board in it: what another paid step answers would be paid for and then refused. Twin of the library's rule.
function hardwareWire(source, output, target, input){
  if(/^(circuit|case)$/.test(source?.type) && output==="files") return t("These files are for you to save. No step takes them.");
  const wrong = HARDWARE_STEP.test(target?.type) && input==="circuit" && source && (source.type==="circuit" ? output!=="circuit" : isPaidNanoType(source.type));
  return wrong ? t("Connect the circuit output of a Circuit step.") : "";
}
// What a Case or a Program says when the board it got has failed its checks, or "". The library stops them before their first paid
// request and words it in English. The names of the checks stay as they are.
function hardwareError(type, message){
  const [found, checks] = /^(case|program)$/.test(type) && /^the board is not finished: its checks failed(?: \((.*?)\))?\. /.exec(message) || [];
  return !found ? "" : t(type==="case" ? "The board is not finished, so no case was made around it and nothing was paid for one. Run the Circuit step again first."
    : "The board is not finished, so no program was written for it and nothing was paid for one. Run the Circuit step again first.") + (checks ? " " + t("Failed checks: {checks}.").replace("{checks}", ()=> checks) : "");
}
// A failed step with these words in its error.
function hardwareStop(type, err){
  const says = hardwareError(type, err?.message);
  if(says) err.message = says;
  return err;
}
// Check a pasted board before an unrelated step can spend anything. A
// circuit not yet written is checked by the runner when it arrives.
function hardwareBoardProblem(n, links, find, engine){
  const wire = links.find(l=> l.to.node===n.id && l.to.port==="circuit");
  const text = wire && sureText(wire, links, find);
  if(!text) return "";
  if(!engine?.checkCircuitInput) return t("Could not load the design tools. Check your connection and run again.");
  try{ engine.checkCircuitInput(n.type, text); }
  catch(err){ return hardwareError(n.type, err.message) || err.message; }
  return "";
}
// The report says whether the board came from the Circuit
// step or was pasted as text. Include that difference in the result cache.
function boardSource(n, inp, links, find){
  if(n.type!=="case" && n.type!=="program") return;
  const wire = links.find(l=> l.to.port==="circuit");
  if(wire) inp.circuitSource = find(wire.from.node)?.type;
}
// The images output is a list. Match the library's conservative bound
// (picture-sets.mjs) while a setting or the model can still change its size.
function hardwarePictureCount(source, links, imageRow){
  const unknown = 99;
  if(!source || !PICTURE_STEP.test(source.type)) return unknown;
  const f = source.fields, row = imageRow(f.model);
  if(!row || splitsLayers(f)) return unknown;
  const fixed = (row.fixedCount ?? row.supported_parameters?.fixed_image_count)>1;
  if(links.some(l=> l.to.node===source.id && (l.to.port==="model" || l.to.port==="modelOpts" ||
    COUNT_SETTINGS.test(l.to.port) && !(fixed && l.to.port==="variations")))) return unknown;
  const asked = picturesAsked(f, row);
  return !fixed && asked===1 && /sequential/i.test(f.model) ? unknown : asked;
}
function hardwareGraphTokens(n, fields, links, find, imageRow){
  const options = { ...fields }, counts = new Map();
  let changing = false;
  for(const l of links){
    if(l.to.node!==n.id) continue;
    const port = l.to.port;
    if(port==="rounds" || port==="reasoningEffort"){
      const value = sureText(l, links, find);
      if(value!=null) options[port] = value;
    }else if(port==="circuit" && n.type==="circuit"){
      const value = sureText(l, links, find);
      changing = value===undefined || !!value?.trim();
    }else if(EDIT_IMG_RE.test(port)){
      const count = l.from.port==="images" ? hardwarePictureCount(find(l.from.node), links, imageRow) : 1;
      counts.set(port, Math.max(counts.get(port) || 0, count));   // only one branch can fill a port
    }
  }
  return hardwareTokens(n.type, options, [...counts.values()].reduce((sum, count)=> sum+count, 0), changing, n.most);
}
// The tokens of a run, [in, out]: a list of what is asked for, the code, a repair and a look at the result. Twin of the library's estimate.
// pictures: how many are wired in. changing: a circuit that is there already is wired in. most: with every repair that the step allows.
function hardwareTokens(type, fields, pictures, changing, most){
  const extra = Math.max(0, pictures-1), raw = fields.reasoningEffort;
  const effort = typeof raw==="string" ? (+raw===0 ? "low" : raw) : Number.isFinite(raw) && raw || "low";
  const asked = typeof fields.rounds==="string" && fields.rounds.trim() ? Number(fields.rounds) : fields.rounds;
  const rounds = Number.isFinite(asked) ? Math.min(HARDWARE_ROUNDS_MAX, Math.max(0, Math.trunc(asked))) : HARDWARE_ROUNDS;
  if(type==="program"){
    const repairs = most ? rounds : 0;
    return [3400 + extra*1100 + repairs*(8400 + extra*1100), (/^(none|minimal|low|medium)$/.test(effort) ? 1 : 3)*(5000 + repairs*3000)];
  }
  const design = changing ? 0 : 1, all = Math.max(changing ? 1 : 0, rounds), usual = Math.min(all, 2-design), every = most && all>usual;
  const repairs = every ? all : usual, looks = every ? Math.min(4, all+design) : usual+design>1 ? 2 : 1;
  // The request pictures accompany the plan, the first design or change, and each comparison.
  return [1800 + design*9000 + repairs*14000 + looks*8500 + extra*(2+looks)*1100, (effort==="low" ? 1 : 6)*(1000 + design*6500 + repairs*3000 + looks*1500)];
}
// How a result went: the first line of its report, in short and in full, and what nobody has tried.
function hardwareVerdict(type, report){
  const line = String(report || "").trim().split("\n")[0], says = line.replace(/^[^:]*:\s*/, "");
  const [, state, title] = [[/^finished\b/, "done", type==="program" ? "Finished, but nobody has run it" : "Finished in simulation"], [/^NOT AS ASKED\b/, "missing", "Not as asked"],
    [/^NOT FULLY CHECKED\b/, "open", "Not fully checked"], [/^NOT COMPARED\b/, "open", "Not compared with your request"], [/^/, "failed", "Not finished"]].find(([start])=> start.test(line));
  return { state, title:t(title), says:says && says[0].toUpperCase() + says.slice(1),
    limit:t(type==="program" ? "Checked by reading only. Nobody has run it on a board." : type==="case" ? "Checked in simulation only. Nothing was printed or built." : "Checked in simulation only. No board was built.") };
}
// The list of parts as a table, or as it came when it has another shape.
function hardwareParts(text){
  const groups = [], price = /about (\$[\d.]+) a board/.exec(text)?.[1], title = (line)=> /^PLACED BY THE FACTORY/.test(line) ? t("Placed by the factory") : /^BOUGHT AND FITTED BY HAND/.test(line) ? t("Bought and fitted by hand") : line;
  for(const line of String(text || "").trim().split("\n")){
    const [, count, rest] = /^(\d+) x (.+)$/.exec(line) || [], cells = rest?.split(" | ") || [];
    if(!count){ if(line.trim()) groups.push({ title:title(line), rows:[] }); continue; }
    if(!groups.length || cells.length<2) return '<pre data-no-i18n>' + esc(text) + '</pre>';
    const each = /^(\$[\d.]+) each$/.exec(cells.at(-1))?.[1] || "", more = cells.slice(2, each ? -1 : undefined).map(cell=> cell.replace(/^JLCPCB part /, "JLCPCB "));
    groups.at(-1).rows.push('<tr><td>' + esc(count) + ' ×</td><td><b>' + esc(cells[0]) + '</b><small>' + esc([cells[1], ...more].join(" · ")) + '</small></td><td>' + esc(each) + '</td></tr>');
  }
  return (price ? '<p>' + esc(t("The parts cost about {price} a board. The board itself, assembly and shipping come on top.").replace("{price}", price)) + '</p>' : "")
    + groups.map(group=> '<h4>' + esc(group.title) + '</h4><table data-no-i18n>' + group.rows.join("") + '</table>').join("");
}
// What can be saved of a result: [label, address, name of the file]. The files to order or print from come first. Without them a check failed.
function hardwareFiles(type, out){
  const text = (s)=> "data:text/plain;charset=utf-8," + encodeURIComponent(s);
  const all = type==="program" ? [["Save code.py", out.program && text(out.program), "code.py"]]
    : type==="case" ? [["Save files to print (ZIP)", out.files, "case-files.zip"], ["Save 3D model", out.model, "case.glb"], ["Save picture", out.image, "case.png"]]
    : [["Save files for the factory (ZIP)", out.files, "circuit-files.zip"], ["Save board", out.board, "board.png"], ["Save schematic", out.schematic, "schematic.png"], ["Save 3D model", out.model, "board.glb"]];
  return [...all, ["Save report", out.report && text(out.report), type + "-report.txt"]].filter(([, url])=> url);
}
// What to do with the files. Whoever has never ordered a board or printed a case learns it here, and again in the ZIP.
function hardwareNext(type, out, open){
  if(type==="program" || !out.files) return "";
  const link = (url, name)=> '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + name + '</a>', item = (text)=> '<li>' + esc(t(text)).replace("{shop}", link("https://jlcpcb.com", "JLCPCB")) + '</li>';
  const head = (title)=> '<details class="hw-next"' + (open ? " open" : "") + '><summary>' + esc(t(title)) + '</summary>';
  if(type==="circuit") return head("How to order it") + '<ol>' + ["Save the files for the factory. The part numbers in them are those of {shop}, which makes the board and places the parts.",
    "Start a quote there and upload gerbers.zip as it is. Then turn on PCB Assembly for the top side.", "Upload bom.csv and cpl.csv when it asks for the parts. Compare its preview with report.txt before you pay.",
    "Buy the parts that are fitted by hand yourself. Nothing is ordered for you."].map(item).join("") + '</ol></details>';
  const buy = String(out.report || "").split("\n").map(line=> /^- (.+?: [\d.]+ x [\d.]+ x [\d.]+ mm) in place .*, bought, not printed$/.exec(line)?.[1] || /^- (screws for the board: .+)$/.exec(line)?.[1]).filter(Boolean);
  return head("How to print it") + '<p>' + esc(t("Print the STL files in the ZIP. Its READ ME.txt names the parts that light has to shine through: print those in white or clear plastic.")) + '</p>'
    + (buy.length ? '<p>' + esc(t("You also need:")) + '</p><ul data-no-i18n lang="en">' + buy.map(what=> '<li>' + esc(what) + '</li>').join("") + '</ul>' : "") + '</details>';
}
// Phones have little memory, and a page that takes too much of it is closed without a word.
function hardwareMemory(type){
  return type!=="program" && typeof matchMedia==="function" && matchMedia("(pointer:coarse)").matches ? t("Checking a board takes about 1.4 GB of memory for a moment. On a phone, close other apps first, or use a computer.") : "";
}
function ensureHardwareStyle(){
  if(document.getElementById("hardware-style")) return;
  const style = document.createElement("style");
  style.id = "hardware-style";
  style.textContent = [
    ".hw{ display:grid; gap:.5rem; min-width:0; text-align:left }",
    ".hw [role=status]{ border:1px solid; border-left-width:.35rem; border-radius:.45rem; padding:.5rem .65rem; font-size:.84rem; line-height:1.45; overflow-wrap:anywhere }",
    ".hw [role=status] b{ display:block; font-size:1.02rem; line-height:1.3 }",
    ".hw [role=status] small{ display:block; margin-top:.3rem; font-size:.8rem; font-weight:600 }",
    ".hw[data-state=done] [role=status]{ border-color:#3ddc97 } .hw[data-state=done] [role=status] b{ color:#3ddc97 }",
    ".hw:is([data-state=missing],[data-state=open]) [role=status]{ border-color:#ffb454; background:rgba(255,180,84,.12) } .hw:is([data-state=missing],[data-state=open]) [role=status] b{ color:#ffb454 }",
    ".hw[data-state=failed] [role=status]{ border-color:#ff7b7b; background:rgba(255,123,123,.12) } .hw[data-state=failed] [role=status] b{ color:#ff7b7b }",
    ".hw-views{ display:flex; flex-wrap:wrap; gap:.35rem }",
    ".hw-views button{ font:inherit; font-size:.8rem; min-height:2.1rem; padding:.3rem .8rem; border-radius:99px; border:1px solid #4a5570; background:none; color:inherit; cursor:pointer }",
    ".hw-views button[aria-pressed=true]{ background:#dfe6f7; border-color:#dfe6f7; color:#10131a }",
    ".hw-stage{ position:relative; aspect-ratio:4/3; background:#10131a; border-radius:.45rem; overflow:auto }",
    ".result .hw-stage img, .hw-stage img{ display:block; width:100%; height:100%; max-width:none; max-height:none; object-fit:contain; margin:0; border:0; border-radius:0; cursor:zoom-in }",
    ".hw-stage[data-large] img{ width:300%; height:300%; cursor:zoom-out }",
    ".hw-stage .hw-3d{ position:absolute; inset:0 }",
    ".hw details > summary{ cursor:pointer; font-size:.86rem; font-weight:600; padding:.2rem 0 }",
    ".hw ol, .hw ul{ margin:.25rem 0; padding-inline-start:1.3rem; font-size:.82rem; line-height:1.45 } .hw li{ margin:.2rem 0; overflow-wrap:anywhere } .hw a{ color:inherit; text-decoration:underline } .hw .hw-source{ opacity:.8; font-size:.76rem }",
    ".hw p{ margin:.25rem 0; font-size:.82rem } .hw h4{ margin:.5rem 0 .2rem; font-size:.8rem }",
    ".hw table{ width:100%; border-collapse:collapse; font-size:.8rem } .hw td{ padding:.25rem .3rem .25rem 0; vertical-align:top; border-top:1px solid rgba(128,140,170,.3); overflow-wrap:anywhere }",
    ".hw td:first-child, .hw td:last-child{ white-space:nowrap } .hw td:last-child{ text-align:right; padding-right:0 } .hw td small{ display:block; opacity:.75 }",
    ".hw pre{ white-space:pre-wrap; overflow-wrap:anywhere; font-size:.74rem; line-height:1.5; max-height:18rem; overflow:auto; margin:.3rem 0 0 }",
    // In an app: the buttons below the result, and the short form in the shelf of earlier results, where the verdict stays.
    ".card .hw ~ .dlrow, #app-output .card.nd-earlier.nd-open .hw ~ .dlrow{ display:flex; flex-wrap:wrap; gap:.45rem }",
    ".card.nd-earlier:not(.nd-open) .hw{ order:2; flex:1 1 100% } .card.nd-earlier:not(.nd-open) .hw > :not([role=status]){ display:none }"
  ].join("\n");
  document.head.append(style);
}
function hardwareHTML(type, out){
  ensureHardwareStyle();
  const { state, title, says, limit } = hardwareVerdict(type, out.report);
  const views = type==="case" ? [["3D", "model"], ["Picture", "image"]] : type==="circuit" ? [["Board", "board"], ["Schematic", "schematic"], ["3D", "model"]] : [], shown = views.filter(([, port])=> out[port]);
  return '<div class="hw" data-state="' + state + '"><div role="status"><b>' + esc(title) + '</b><span data-no-i18n lang="en">' + esc(says) + '</span><small>' + esc(limit) + '</small></div>'
    + (shown.length ? '<div class="hw-views" role="group">' + shown.map(([label, port], i)=> '<button type="button" data-hwview="' + port + '" aria-pressed="' + !i + '">' + esc(t(label)) + '</button>').join("") + '</div><div class="hw-stage" tabindex="0"></div>' : "")
    + (out.program ? '<details open><summary>' + esc(t("The program")) + '</summary><pre data-no-i18n>' + esc(out.program || "") + '</pre></details>' : "")
    + (out.parts ? '<details class="hw-parts"' + (state==="done" ? " open" : "") + '><summary>' + esc(t("Parts and prices")) + '</summary>' + hardwareParts(out.parts) + '</details>' : "")
    + hardwareNext(type, out, state==="done")
    + (type==="program" || out.files ? "" : '<p>' + esc(t(type==="case" ? "There are no files to print, because the checks found a fault. Read the report, then run again." : "There are no files for the factory, because the checks found a fault. Read the report, then run again.")) + '</p>')
    + '<details class="hw-report"' + (state==="done" ? "" : " open") + '><summary>' + esc(t("Report")) + '</summary><pre data-no-i18n lang="en">' + esc(out.report || "") + '</pre></details>' + (type==="circuit" ? '<p class="hw-source">' + esc(t("The drawings of the parts are our own, made from the makers’ datasheets.")) + '</p>' : "") + '</div>';
}
// The pictures and the 3D model share one place. stage(element, model): shows a model that can be turned.
function mountHardware(host, type, out, stage){
  const place = host.querySelector(".hw-stage"), buttons = [...host.querySelectorAll("[data-hwview]")];
  if(!place) return;
  host.querySelector(".hw-views").setAttribute("aria-label", t("Views"));
  const show = (port)=>{
    buttons.forEach(b=> b.setAttribute("aria-pressed", String(b.dataset.hwview===port)));
    delete place.dataset.large;
    const label = buttons.find(b=> b.dataset.hwview===port).textContent;
    if(port==="model"){
      const box = document.createElement("div"), still = new Image();
      box.className = "hw-3d"; still.src = out.image || out.board || ""; still.alt = "";
      box.append(still); place.replaceChildren(box);
      // Only once it is in view: a page can hold many earlier results, and each 3D view takes memory of the graphics card.
      new IntersectionObserver((seen, watch)=>{
        if(!seen.some(s=> s.isIntersecting)) return;
        watch.disconnect();
        Promise.resolve().then(()=> stage(box, out.model)).catch(()=>{});   // the picture stays
      }).observe(box);
      return;
    }
    const img = new Image(); img.src = out[port]; img.alt = label;
    img.onclick = (e)=>{   // closer, at the place that was touched
      const at = img.getBoundingClientRect(), x = (e.clientX-at.left)/at.width, y = (e.clientY-at.top)/at.height;
      if(place.toggleAttribute("data-large")) place.scrollTo(img.offsetWidth*x - place.clientWidth/2, img.offsetHeight*y - place.clientHeight/2);
    };
    place.replaceChildren(img);
  };
  buttons.forEach(b=> b.onclick = ()=> show(b.dataset.hwview));
  show(buttons[0].dataset.hwview);
}
// What a run says while the tools are on their way. bytes: what this browser still has to load, 0 once they are there.
const hardwareLoading = (bytes)=> bytes>0 ? t("Loading the circuit tools, {size} MB. Your browser keeps them for later runs.").replace("{size}", (bytes/1e6).toFixed(1)) + (hardwareMemory() && " " + hardwareMemory()) : "";

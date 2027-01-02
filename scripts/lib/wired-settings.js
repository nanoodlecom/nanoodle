// Known field overrides, including runtime settings in hand-authored workflows
// that do not have an inline socket in every canvas view.
const WIRE_INPUT_FIELDS = {
  text:"text", choice:"options selected", upload:"image", aupload:"audio", vupload:"video", mupload:"model", dupload:"document",
  join:"sep", split:"missing", compare:"value", llm:"model prompt system temperature maxTokens format reasoningEffort showThinking",
  motiondirector:"model prompt plan",
  artdirector:"model prompt plan",
  spellforge:"spell blendWith blend intensity seed duration frames color plan",
  livingworlds:"biome seed relief forest village river color plan",
  particles:"effect",
  transitionimage:"effect word plan mode scatter morphFit direction detail fit backdrop color playback duration aspect hold seed",
  transitionvideo:"effect duration",
  animate2d:"plan layout clip effect",
  collisionnet:"style strength seed", effectsnet:"style strength seed", steeringnet:"style strength seed",
  game:"model prompt rounds reasoningEffort", draw2d:"model prompt rounds reasoningEffort", build3d:"model prompt rounds reasoningEffort", trainnet:"model prompt training rounds reasoningEffort",
  circuit:"model prompt rounds reasoningEffort", case:"model prompt rounds reasoningEffort", program:"model prompt rounds reasoningEffort",
  skeleton:"model prompt",
  localskeleton:"prompt",
  moveset:"moves take speed",
  animated:"model prompt clip duration loop rounds reasoningEffort",
  facerig:"model prompt reasoningEffort", lipsync3d:"mode take strength expression blink dialogue cues", voicenet:"speaker delivery pace pronunciations cast",
  vision:"model q", decide:"model mode question options levels gate",
  image:"model prompt size aspect variations seed customCivitaiAir negativePrompt steps guidance promptExpansion modelOpts loras loraUrl loraStrength",
  edit:"model prompt size aspect variations seed modelOpts loras loraUrl loraStrength",
  inpaint:"model prompt size aspect variations seed modelOpts loras loraUrl loraStrength",
  model3d:"model prompt modelOpts",
  tvideo:"model prompt duration aspect resolution modelOpts loras loraUrl loraStrength",
  ivideo:"model prompt duration aspect resolution modelOpts loras loraUrl loraStrength",
  vedit:"model prompt duration aspect resolution modelOpts loras loraUrl loraStrength",
  lipsync:"model prompt duration aspect resolution modelOpts loras loraUrl loraStrength",
  music:"model prompt extraJson",
  remix:"model prompt extraJson",
  tts:"model prompt extraJson",
  transcribe:"model language output", cleanvoice:"model url", splitsong:"model", videosound:"model prompt",
  vframes:"frames gap dir stride startSec endSec", qr:"text look place", resize:"mode width height", lettering:"text font finish x y color backgroundColor backing shape", vlettering:"text font finish color backgroundColor size place x y start ending aspect duration", composite:"layout gap background scale x y", mask:"from level invert grow",
  combine:"dedup", soundtrack:"loop keepSound videoVolume audioVolume", mixaudio:"mode", trimvideo:"start length size", overlayvideo:"place scale fitInside x y start ending sound", trim:"start length", extractaudio:"start length",
  "slice-3d":"preset clip frames slices resolution palette outline upAxis",
  "sprite-stack-render":"yaw pitch spacing scale turntable duration fps yawStart yawEnd",
  render3d:"mode width height azimuth elevation distance background isolate explode clipAxis clipPos animClip animTime fps duration turntable clipSweep",
  endpoint:"url mode model prompt system size auth",
};

// Only a complete, generated plan always supplies every control. A partial
// JSON object or an optional palette still needs the fallback fields.
function designWires(n, links, byId){
  const from = name=> links.filter(l=> l.to.node===n.id && l.to.port===name);
  const plans = from("plan"), pictures = from("image");
  const complete = plans.length>0 && plans.every(l=>l.from.port==="plan" && /^(artdirector|spellforge|livingworlds)$/.test(byId(l.from.node)?.type));
  const palette = pictures.length>0 && pictures.every(l=>{
    const source = byId(l.from.node);
    // Only a picture upload can leave this wire empty through the optional checkbox.
    return source && !(source.type==="upload" && optNode(source));
  });
  return { complete, palette };
}

// ---------- a text wire into a setting ----------
// Inlined in both the editor and the exported app by scripts/sync-video-reference.mjs.
// The surrounding runtime supplies t(), dimShape(), selOpts(), showWhenOK(), videoMode(), leftEmpty() and optNode().
// A Choice, a Text, a Decide or an LLM can fill a setting of a step: its length, shape, seed, voice or a model option.
// The text is read when it arrives, as a value the control itself could hold. A text that fits nothing stops the step
// before its request goes out. The settings a wire can fill, by step; an option of the model is modelOpts.<its name>.
const SETTING_WIRES = {
  image:"size aspect variations seed", edit:"size aspect variations seed", inpaint:"size aspect variations seed",
  tvideo:"resolution aspect size duration fps num_samples", ivideo:"resolution aspect size duration fps num_samples",
  vedit:"resolution aspect size duration fps num_samples", lipsync:"resolution aspect size duration fps num_samples",
  music:"duration num_samples seed response_format instrumental", remix:"duration response_format music_mode strength repainting_start repainting_end",
  tts:"voice language speed response_format", transcribe:"language",
  trim:"start length", extractaudio:"start length", trimvideo:"start length", overlayvideo:"scale x y start",
  llm:"temperature showThinking", resize:"width height",
  lettering:"x y", vlettering:"x y",
};
const OPTION_WIRES = /^(image|edit|inpaint|tvideo|ivideo|vedit|lipsync)$/;
function isSettingPort(type, port){
  return Object.hasOwn(SETTING_WIRES, type) && (SETTING_WIRES[type].split(" ").includes(port) || OPTION_WIRES.test(type) && /^modelOpts\.\w[\w-]*$/.test(port));
}
// The one number in a text: "8", "8 seconds", "about 8s", ".5". With time, minutes count too ("1:30", "2 min"). A minus can be
// the one of the keyboard, the real one or a short dash, right before the number.
// null when there is none, more than one, or one of something else ("3 shots" is no length). "30%" only counts for a percentage.
// A row of spaces is read as one: patterns that allow any number of them take minutes on a long row.
function wiredNumber(text, time, percent){
  const s = String(text).toLowerCase().replace(/\s+/g, " "), clock = time && /^ ?(\d{1,2})(?::([0-5]\d)| ?m(?:in[a-z]*)?\.? ?(\d+) ?s?(?:ec[a-z]*)?\.?) ?$/.exec(s);
  if(clock) return clock[1]*60 + +(clock[2] ?? clock[3]);
  const all = [...s.matchAll(/\d+(?:[.,]\d+)*/g)];
  if(all.length!==1) return null;
  const raw = all[0][0], at = all[0].index, rest = s.slice(at+raw.length), before = s.slice(Math.max(0, at-3), at), head = before.replace(/(^|[^\w.,])[.,]$/, "$1");
  const x = +(head!==before ? "."+raw : /^\d{1,3}(,\d{3})+$/.test(raw) ? raw.replace(/,/g, "") : raw.replace(",", ".")) * (/(^|[^\w.])[-−–]$/.test(head) ? -1 : 1);
  if(!isFinite(x)) return null;
  if(/^ ?%/.test(rest)) return percent ? x : null;
  const unit = time ? (/^ ?-?([a-zà-ÿ秒分]+)/.exec(rest) || [])[1] || "s" : "s";
  return /^(s|se[ckg].*|秒.*)$/.test(unit) ? x : /^(m|min.*|分.*)$/.test(unit) ? x*60 : /^(ms|milli.*)$/.test(unit) ? x/1000 : null;
}
// What a text says about a switch, or null.
const wiredSwitch = (text)=> /^(yes|on|true|1)$/i.test(text) ? true : /^(no|off|false|0)$/i.test(text) ? false : null;
// The shape a text names: "9:16", "1080 x 1920", "portrait mode" → { ar: width/height, px: pixels or null, word: true for a
// word }. null when it names none, or more than one.
const SHAPE_WORDS = { landscape:16/9, horizontal:16/9, wide:16/9, widescreen:16/9, portrait:9/16, vertical:9/16, tall:9/16, square:1 };
function wiredShape(text){
  const s = String(text).toLowerCase(), all = [...s.matchAll(/(\d{1,9}(?:\.\d{1,9})?)\s{0,9}([:\/x×*])\s{0,9}(\d{1,9}(?:\.\d{1,9})?)/g)];   // bounded: a model that repeats itself sends long texts
  if(all.length){
    const [, a, by, b] = all[0], ar = a/b;
    return all.length===1 && ar>=0.25 && ar<=4 ? { ar, px: /[x×*]/.test(by) && +a>=64 && +b>=64 ? a*b : null } : null;
  }
  const words = s.match(/[a-z]+/g) || [], asked = [...new Set(words.filter(w=> Object.hasOwn(SHAPE_WORDS, w)).map(w=> SHAPE_WORDS[w]))];
  return asked.length===1 && words.length<4 ? { ar:asked[0], px:null, word:true } : null;
}
// The shape of a listed choice: "9:16", "1024x1536", "portrait_16_9", "720p_9:16" (tier 720p). 1k and 2k are sizes, not shapes.
function optionShape(v){
  const [, tier, rest] = /^(\d+p|)_?(.*)$/.exec(String(v ?? "").trim().toLowerCase()) || [];
  if(!rest || /^[\d.]+k$/.test(rest)) return null;
  const ratio = /^([\d.]+):([\d.]+)$/.exec(rest), d = ratio ? { ar:ratio[1]/ratio[2], px:null } : dimShape(rest);
  return d && d.ar>0 && isFinite(d.ar) ? { ar:d.ar, px:d.px, exact:!!d.explicitPixels, tier } : null;
}
const listsShapes = (options)=> new Set((options || []).map(o=> optionShape(o[0])).filter(Boolean).map(d=> d.ar.toFixed(2))).size>1;
// The listed choice nearest to a shape, always on its own side: a portrait never becomes a landscape or a square. Of the
// choices with that shape, the largest that is no bigger than the size asked for, else than the saved choice. A word such as
// "landscape" never makes the picture bigger than the saved one while a smaller landscape is listed: bigger often costs more.
// That goes by listed pixels only: how big "portrait_4_3" and "portrait_16_9" are is a guess.
function shapedOption(options, want, saved){
  const side = ar=> Math.abs(ar-1)<0.02 ? 0 : ar>1 ? 1 : -1, was = optionShape(saved), px = want.px || was?.px;
  let fit = options.map(o=> ({ v:o[0], ...optionShape(o[0]) })).filter(o=> o.ar && side(o.ar)===side(want.ar));
  if(fit.some(o=> o.tier===(was?.tier || ""))) fit = fit.filter(o=> o.tier===(was?.tier || ""));   // the same resolution: the price stays
  if(want.word && fit.every(o=> o.exact)){
    const most = Math.max(was?.px || 1024*1024, Math.min(...fit.map(o=> o.px)))*1.05;
    fit = fit.filter(o=> o.px<=most);
  }
  const off = o=> Math.abs(Math.log(o.ar/want.ar)), best = Math.min(...fit.map(off));
  const size = o=> !px || !o.px ? 0 : o.px<=px*1.05 ? px/o.px : 100*o.px/px;
  return fit.filter(o=> off(o)<=best+0.03).sort((a, b)=> size(a)-size(b) || off(a)-off(b))[0]?.v ?? null;
}
// The listed size step nearest to a number of pixels, a tie to the smaller: "1k", "1.5K", "4mp", or "1080p", which is a wide frame.
function sizeStep(options, px){
  const wide = options.some(o=> /^\d+p$/i.test(o[0])) ? 9/16 : 1, steps = [];
  for(const [v] of options){
    const [, x, by] = /^([\d.]+)(k|p|mp)$/i.exec(v) || [];
    if(x>0) steps.push({ v, off:Math.abs(Math.log(px/(/^p/i.test(by) ? x*x*16/9 : /^k/i.test(by) ? (x*1024)**2*wide : x*2**20))), x:+x });
  }
  return steps.sort((a, b)=> a.off-b.off || a.x-b.x)[0]?.v ?? null;
}
// The choice a text names word for word, in any case, or null.
function namedChoice(text, options){
  const flat = v=> String(v).toLowerCase().replace(/[×*]/g, "x").replace(/[\s_]+|-(?!\d)/g, ""), s = flat(text);
  return (options.find(o=> o[0]===text) || options.find(o=> flat(o[0])===s) || options.find(o=> flat(o[1])===s) || [null])[0];
}
// The listed choice a text means, or null. A number between two listed ones goes to the nearest, a tie to the lower.
function wiredChoice(text, options, time, saved){
  const same = namedChoice(text, options);
  if(same!=null) return same;
  const num = o=> /^-?\d+(\.\d+)?\s*(s|sec|x|fps)?$/i.test(o[0]) ? parseFloat(o[0]) : null, nums = options.filter(o=> num(o)!=null);
  if(nums.length && options.every(o=> nums.includes(o) || /^(auto|source|original|default)$/i.test(o[0]))){
    const x = wiredNumber(text, time), off = o=> Math.abs(num(o)-x);
    return x==null ? null : [...nums].sort((a, b)=> off(a)-off(b) || num(a)-num(b))[0][0];
  }
  const want = wiredShape(text), shape = want && listsShapes(options) ? shapedOption(options, want, saved) : null;
  if(shape!=null) return shape;
  const words = String(text).toLowerCase().split(/[^a-z0-9.:]+/).filter(Boolean);   // "720", "in 720p"
  const named = options.filter(o=> /\d/.test(o[0]) && words.some(w=> w===o[0].toLowerCase() || w+"p"===o[0].toLowerCase()));
  return named.length===1 ? named[0][0] : want?.px ? sizeStep(options, want.px) : null;
}
// A number as a setting takes it: whole where the setting is, and inside its limits.
function inLimits(v, d){
  if(d.int) v = Math.round(v);
  if(d.min!=null && isFinite(+d.min)) v = Math.max(+d.min, v);
  if(d.max!=null && isFinite(+d.max)) v = Math.min(+d.max, v);
  return v;
}

// Only a model-level declaration for automatic routing describes all the
// routes this request can take. A partial list or a provider hint cannot.
function chatTemperatureRange(m){
  const s = m?.sampling_parameters, params = s?.supported_parameters;
  const record = v=> v && typeof v==="object" && !Array.isArray(v);
  if(!record(s) || s.status!=="declared" || s.scope!=="automatic_routes" ||
     !Array.isArray(params) || !params.every(name=> typeof name==="string") || !params.includes("temperature")) return null;
  const bounds = s.constraints?.temperature;
  if(!record(s.constraints) || !record(bounds)) return null;
  const low = Object.hasOwn(bounds, "minimum"), high = Object.hasOwn(bounds, "maximum");
  if(!low && !high) return null;
  const min = low ? bounds.minimum : 0, max = high ? bounds.maximum : 2;
  return Number.isFinite(min) && Number.isFinite(max) && 0<=min && min<=max && max<=2 ? { min, max } : null;
}
function fittedTemperature(value, range){
  const n = typeof value==="number" || (typeof value==="string" && value.trim()) ? +value : NaN;
  return Math.min(range.max, Math.max(range.min, Number.isFinite(n) ? n : 0.8));
}

// What a wire can put into an option of the model: one of its choices, a number, or on and off. null when it can't fill it: a
// set of choices, a free text, the job (it follows from the inputs), or a size that has a port of its own.
function wiredOption(type, it, key, opts){
  const d = it.params?.[key], own = /^(task|duration|seconds|aspect_ratio|resolution|resolution_ratio|size|orientation|fps|frames_per_second|num_frames)$|^lora(_|$)/;
  if(!d || typeof d!=="object" || d.hidden || own.test(key) && !d.more || key===it.pricing?.multiplier_parameter) return null;
  if(!/^(image|edit|inpaint)$/.test(type) && key===videoMode(type, it, opts || {})?.key) return null;
  if(d.type==="number" || d.type==="integer") return { min:d.min, max:d.max, int:d.type==="integer" };
  if(d.type==="switch" || d.type==="boolean") return { onoff:true };
  const options = selOpts(d);
  return options.length && /^(select|string|text)$/.test(d.type) ? { options, num:!!d.more && typeof d.default==="number" } : null;
}
// Why a wire into an option of the model is refused before anything is paid, or "": a wire can't fill it, or no model has it.
// One that only other models have is left out, so that changing the model doesn't break the wire.
function refusedOption(type, port, kit, opts){
  const key = OPTION_WIRES.test(type) && kit.it && port.startsWith("modelOpts.") ? port.slice(10) : "", d = key && kit.it.params?.[key];
  if(!key || (d ? wiredOption(type, kit.it, key, opts) : kit.elsewhere(key))) return "";
  return t("A wire can’t set “{setting}” on this model. Remove that wire from the workflow.").replace("{setting}", ()=> d?.label || key);
}
// The settings of a step a wire can fill, with the model that runs: { port, label, options or min and max, time, int, own, onoff }.
// base: those on the card, in this form. it: the catalog entry with the model's own options.
function wiredSettingDefs(type, base, it, fields){
  if(/^(trim|extractaudio|trimvideo)$/.test(type)) return [["start", "start (sec)"], ["length", "length (sec)"]].map(([port, label])=> ({ port, label, min:0, time:true }));
  if(type==="overlayvideo") return [...[["scale", "Size (%)", 1, 400], ["x", "Left to right (%)", 0, 100], ["y", "Top to bottom (%)", 0, 100]].map(([port, label, min, max])=> ({ port, label, min, max, percent:true })), { port:"start", label:"Start (s)", min:0, time:true }];
  if(type==="resize") return ["width", "height"].map(port=> ({ port, label:port+" (px)", min:1, int:true }));
  if(/^v?lettering$/.test(type)) return [["x", "Left to right (%)"], ["y", "Top to bottom (%)"]].map(([port, label])=> ({ port, label, min:0, max:100, percent:true }));
  const out = base.filter(d=> isSettingPort(type, d.port)), image = /^(image|edit|inpaint)$/.test(type), opts = fields.modelOpts || {};
  if(image) out.push({ port:"seed", label:"Seed", int:true });
  if(!OPTION_WIRES.test(type) || !it) return out;
  const now = image ? { size:fields.size, ...opts } : opts;
  for(const [key, d] of Object.entries(it.params || {})){
    const takes = wiredOption(type, it, key, opts);
    if(takes && takes.options?.length!==1 && !(d.only && (d.only==="+")===(type==="image")) && !(d.noMask && type==="inpaint")) out.push({ port:"modelOpts."+key, label:d.label || key, ...takes, idle:!showWhenOK(d.showWhen, now, it), from:d.showWhen });
  }
  return out;
}
const unreadSetting = ()=> t("This model’s settings are not known, so the value from the wire can’t be used. Check your connection or pick another model.");
// The start of a long text, for a message. Never half of a sign that takes two places, such as an emoji.
const shortText = (text, most)=> text.length>most ? text.slice(0, most).replace(/[\ud800-\udbff]$/, "")+"…" : text;
// What stops the step when the text on a wire fits nothing.
function wiredSettingProblem(d, text){
  const got = String(text).trim().replace(/\s+/g, " "), list = (d.options || []).map(o=> o[0]).filter(Boolean), all = list.map(Number);
  const cap = s=> s.charAt(0).toUpperCase()+s.slice(1), name = cap(t(d.label)===d.label ? t(cap(d.label)) : t(d.label)), row = list.length>8 && all.every((x, i)=> isFinite(x) && (!i || x-all[i-1]===all[1]-all[0]));
  const lo = row ? all[0] : d.min, hi = row ? all[all.length-1] : d.max;
  const says = d.onoff ? t("{setting} got “{value}” from its wire. Use yes or no.") : list.length && !row ? t("{setting} got “{value}” from its wire. Use one of these: {options}.")
    : lo!=null && hi!=null ? t("{setting} got “{value}” from its wire. Use one number from {min} to {max}.") : t("{setting} got “{value}” from its wire. Use one number.");
  const put = { setting:name, value:shortText(got, 60), options:list.slice(0, 24).join(", ")+(list.length>24 ? " …" : ""), min:lo, max:hi };
  return says.replace(/\{(\w+)\}/g, (all, key)=> put[key] ?? all);
}
// The text of a Choice or Text that no other step fills.
function writtenText(src){
  const f = src?.fields || {}, opts = src?.type==="choice" ? String(f.options || "").split("\n").map(s=> s.trim()).filter(Boolean) : [];
  return String((src?.type==="text" ? f.text : opts.includes(f.selected) ? f.selected : opts[0]) ?? "");
}
// The text a wire is sure to bring, known before the run: from a Choice, Text or held document that no other step fills, on the only wire into its port.
// "" from a blank Text, null from an optional one that is blank (it changes nothing), undefined when only the run can tell.
function sureText(wire, links, find){
  if(links.some(l=> l.to.node===wire.from.node || l!==wire && l.to.node===wire.to.node && l.to.port===wire.to.port)) return undefined;
  const src = find(wire.from.node);
  if(src?.type==="dupload" && wire.from.port==="text"){
    const doc = src.fields?.document && documentParts(src.fields.document);
    const held = doc && documentText(doc);
    if(held!=null && held.trim()) return held;
    return optNode(src) ? null : doc && held!=null ? "" : undefined;
  }
  const text = writtenText(src);
  return text.trim() ? text : src?.type!=="text" ? undefined : optNode(src) ? null : "";
}
// A whole JSON setting arrives before its individual option wires. Never
// spread the text itself into a request as one numeric key per character.
function jsonSettingPort(type, port){
  return (port==="modelOpts" || port==="loras") && Object.hasOwn(WIRE_INPUT_FIELDS, type)
    && WIRE_INPUT_FIELDS[type].split(" ").includes(port);
}
function wiredJsonSetting(port, text){
  const list = port==="loras";
  if(text==null || typeof text==="string" && !text.trim()) return list ? [] : {};
  let value;
  try{ value = JSON.parse(typeof text==="string" ? text : JSON.stringify(text)); }catch{ return null; }
  if(!value || typeof value!=="object" || Array.isArray(value)!==list) return null;
  // Match the library's JSON reader before the request is serialized.
  const deep = (v, left)=> !!v && typeof v==="object" && (!left || Object.values(v).some(item=> deep(item, left-1)));
  return deep(value, 512) ? null : value;
}
function fillJsonFields(type, fields, wired){
  for(const port of Object.keys(wired)){
    if(!jsonSettingPort(type, port)) continue;
    const value = wiredJsonSetting(port, wired[port]);
    if(value===null) return t(port==="loras" ? "loras expects a JSON list." : "modelOpts expects a JSON object.");
    fields[port] = value;
  }
  return "";
}
// An optional blank leaves the saved value alone. An upstream writer
// replaces it, so do not check the saved options while the result is pending.
function plannedJsonSettings(n, links, find){
  const wired = {};
  for(const l of links || []){
    if(l.to.node!==n.id || !jsonSettingPort(n.type, l.to.port)) continue;
    const text = sureText(l, links, find);
    if(text===""){
      // Text with no value is a missing input. A nonempty all-space value clears the setting.
      const source = find(l.from.node);
      if(source?.type==="text" && !source.fields?.text) return null;
    }
    if(text!==null) wired[l.to.port] = text;
  }
  return wired;
}
function plannedJsonFields(n, fields, links, find){
  const wired = plannedJsonSettings(n, links, find);
  if(!wired || !Object.keys(wired).length) return fields;
  const next = { ...fields };
  fillJsonFields(n.type, next, wired);
  return next;
}
function wiredJsonProblem(n, links, find){
  const wired = plannedJsonSettings(n, links, find);
  return wired ? fillJsonFields(n.type, {}, wired) : t("Fill in the Text step or mark it optional.");
}
// A fresh copy for the card's controls, cost preview and request. Keep legacy single-row graphs working.
function nodeLoras(n){
  // Null rows and whitespace are blank. Zero and false still need URL validation.
  const { loras, loraUrl, loraStrength } = n.fields;
  if(Array.isArray(loras)) return loras.map(r=> ({ ...r, url:String(r?.url ?? "").trim() }));
  const url = String(loraUrl ?? "").trim();
  return url || loraStrength!=null && loraStrength!=="" ? [{ url, strength:loraStrength ?? "" }] : [];
}
function loraParams(n, row){
  if(!modelTakesLora(loraKind(n.type), n.fields.model, row)) return {};
  const rows = nodeLoras(n).filter(r=> r.url);
  if(!rows.length) return {};
  const items = rows.slice(0, loraCap(n.fields.model)).map(function(r){
    return { url: normalizeLoraUrl(r.url), scale: (r.strength==null||r.strength==="") ? 1 : Number(r.strength) };
  });
  return loraBodyFor(n.fields.model, items);
}
// The request builder checks only the adapters the chosen model actually sends.
// A pending list has no rows yet. Never validate the saved list in its place.
function wiredLoraProblem(n, fields, links, row){
  if(!fields?.loras?.length || !jsonSettingPort(n.type, "loras") || !links.some(l=> l.to.node===n.id && l.to.port==="loras")) return "";
  try{ loraParams({ type:n.type, fields }, row); }catch(e){ return e.message; }
  return "";
}
// The settings of a step whose text is sure before the run. A blank Text clears the setting. An optional one that is blank leaves it as it
// is, so it is not in the list.
function sureSettings(type, id, links, find){
  const out = {};
  for(const l of links) if(l.to.node===id && isSettingPort(type, l.to.port)){
    const text = sureText(l, links, find);
    if(text!=null) out[l.to.port] = text;
  }
  return out;
}
// A step as its run will find it, with the texts that are sure to arrive filled in. waits: the options of the model that an earlier
// step still has to write. kit: as for fillWiredSettings.
function settledStep(n, links, find, kit){
  const sure = sureSettings(n.type, n.id, links, find), fields = { ...n.fields };
  if(kit.known) fillWiredSettings(n.type, fields, sure, kit);
  return { ...n, fields, waits:links.filter(l=> l.to.node===n.id && l.to.port.startsWith("modelOpts.") && !(l.to.port in sure) && !leftEmpty(find(l.from.node))).map(l=> l.to.port.slice(10)) };
}
// What stops a step whatever an earlier step still writes into its options (n.waits), or "": the saved value and every choice they have
// are tried (a Decide can leave the saved one as it is).
// test(n) gives the sentence that stops the step, or "". it: the catalog entry of its model.
function sureProblem(n, it, test){
  let all = [n.fields.modelOpts];
  for(const key of it ? n.waits : []){
    const takes = wiredOption(n.type, it, key, n.fields.modelOpts), list = takes?.onoff ? [true, false] : (takes?.options || []).map(o=> o[0]);   // nothing here depends on a number
    if(list.length) all = all.flatMap(opts=> [opts, ...list.map(value=> ({ ...opts, [key]:value }))]);
    if(all.length>500) return "";   // too many to try: the step is asked again when its turn comes
  }
  const said = all.map(modelOpts=> test({ ...n, waits:null, fields:{ ...n.fields, modelOpts } }));
  return said.every(Boolean) ? said[0] : "";
}
// The setting that holds the shape on a model where the wired one doesn't: size and aspect go by either name.
const shapeSetting = (defs, taken)=> defs.find(d=> /^(size|aspect|resolution)$/.test(d.port) && listsShapes(d.options) && !taken(d.port));
// Put the texts on the wires ({ port: text }) into fields, a copy of the step's own. kit is what the page knows of the model:
// base(fields), its settings on the card (a size can change which lengths there are); it, its catalog entry; elsewhere(key),
// whether another model has that option; known, false when there is no list or the model isn't in it: then no text can be read.
// Returns { bad: { port: message }, set: { port: [[setting, value], …] } }: "1024x1024" can set a size step and an aspect. A
// setting the model doesn't have is left out of both.
// The text without the quotes and marks around it. By hand, because a pattern takes minutes on a long row of them.
function bareWord(s, marks = "\"'*_\x60"){
  let from = 0, to = s.length;
  while(from<to && marks.includes(s[from])) from++;
  while(to>from && (marks+".,;!").includes(s[to-1])) to--;
  return s.slice(from, to).trim();
}
function fillWiredSettings(type, fields, wired, kit){
  const bad = {}, set = {}, defsOf = ()=> wiredSettingDefs(type, kit.base(fields), kit.it, fields), first = defsOf();
  const rank = port=> /^(size|aspect|resolution)$/.test(port) ? 0 : !port.startsWith("modelOpts.") ? 1 : first.find(d=> d.port===port)?.from ? 3 : 2;
  if(fields.modelOpts && typeof fields.modelOpts==="object") fields.modelOpts = { ...fields.modelOpts };
  for(const port of Object.keys(wired).sort((a, b)=> rank(a)-rank(b))){
    const refused = kit.known ? refusedOption(type, port, kit, fields.modelOpts) : unreadSetting();
    if(refused){ bad[port] = refused; continue; }
    const defs = defsOf(), raw = String(wired[port] ?? "").trim(), text = bareWord(raw);
    const own = defs.find(d=> d.port===port), source = /^(auto|match|(match|same|same as|as)?[ _]?(the )?(source|input|input image|picture))$/i.test(text);
    let d = own, step = null;
    // The shape goes by another name on some models: one named by a wire, or picked after the wire was drawn. A size that
    // lists steps such as 1k and 2k keeps the step a text names, or the one nearest to its pixels.
    if(/^(size|aspect)$/.test(port) && !listsShapes(own?.options) && (!own || (wiredShape(text) || source) && namedChoice(text, own.options)==null)){
      const other = shapeSetting(defs, port=> port in wired);
      if(other && (!own || !source || other.match!=null)){ d = other; step = own ? wiredChoice(text, own.options) : null; }
    }
    if(!d || d.idle || d.locked) continue;
    const key = d.port.replace(/^modelOpts\./, ""), option = key!==d.port;
    let v = "";
    if(d.match!=null && source){   // an edit in the shape of its picture
      fields.matchSource = true; set[port] = [[d.port, t("match source")]];
      if(d.match) fields[key] = d.match;
      continue;
    }
    if(d.onoff){
      if(!text) continue;   // nothing to read: the switch stays as it is
      v = wiredSwitch(text);
    }else if(text && d.options){
      v = d.options.some(o=> o[0]===raw) ? raw : wiredChoice(text, d.options, d.time, fields[key]);
      if(v==null && (d.free || d.own?.(text))) v = d.time ? wiredNumber(text, true) : text;
    }else if(text){
      v = wiredNumber(text, d.time, d.percent);
      if(v!=null) v = inLimits(v, d);
    }
    if(v==null){ bad[port] = wiredSettingProblem(d, raw); continue; }
    if(d.match!=null && text) fields.matchSource = false;
    if(option){
      if(!fields.modelOpts || typeof fields.modelOpts!=="object") fields.modelOpts = {};
      if(v==="") delete fields.modelOpts[key]; else fields.modelOpts[key] = d.num ? +v : v;
    }else{
      fields[key] = typeof v==="number" ? String(v) : v;
      if(key==="language") fields.languagePicked = v;   // a wired language is a choice (spokenLanguage)
    }
    if(step!=null) fields[own.port] = step;
    if(v!=="") set[port] = [...(step!=null ? [[own.port, step]] : []), [d.port, d.onoff ? t(v ? "on" : "off") : String(v)]];
  }
  // An option that doesn't apply beside the size and the other options now set stays home, as when it is picked by hand.
  const image = /^(image|edit|inpaint)$/.test(type), opts = fields.modelOpts || {};
  for(let gone = true; gone;){
    const idle = Object.keys(opts).filter(key=> !showWhenOK(kit.it?.params?.[key]?.showWhen, image ? { size:fields.size, ...opts } : opts, kit.it));
    idle.forEach(key=> delete opts[key]); gone = idle.length>0;
  }
  return { bad, set };
}

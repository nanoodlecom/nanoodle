// Inlined by scripts/sync-video-reference.mjs. A recording is keyed by BOTH model and
// preset. Never interpolate text, custom IDs or a URL from the graph into a request.
function voiceLibrary(model){
  if(/^(gpt-4o-mini-tts(?:-2025-(?:03-20|12-15))?|tts-1(?:-hd)?)$/.test(model)){
    // OpenAI's Speech guide examples. The remaining four were recorded with
    // gpt-4o-mini-tts by OrgoAI (scripts/make-voice-samples.mjs at this commit).
    const clips = Object.create(null);
    for(const id of "alloy ash coral echo fable nova onyx sage shimmer".split(" "))
      clips[id] = "https://cdn.openai.com/API/docs/audio/" + id + ".wav";
    if(model.startsWith("gpt-4o-")) for(const id of ["ballad", "verse", "cedar", "marin"])
      clips[id] = "https://raw.githubusercontent.com/OrgoAI/bops/88fbe03269ddca4da2ef3eb305f5809f6a08a677/public/voices/" + id + ".mp3";
    return { provider:clips.marin ? t("OpenAI or GitHub (OrgoAI)") : "OpenAI", clips };
  }
  if(model==="bytedance/seed-speech-tts-2.0") return { provider:"ByteDance (BytePlus)", key:"seed2" };
  if(model==="bytedance/seed-tts-3.0") return { provider:"ByteDance (BytePlus)", key:"seed3" };
  return null;
}

// Labels for filtering the voice catalog. Independent of the output language sent on Run.
// Only decode families with a known naming scheme. An arbitrary ID ending in "en" is not a locale.
function voiceLanguages(model, id){
  if(model==="bytedance/seed-tts-3.0"){
    const code = /_(es_(?:mx|ar)|pt_br|[a-z]{2,3})$/.exec(id)?.[1];
    return code ? [code.replace("_","-")] : [];
  }
  if(/^bytedance\/seed-(?:speech-tts-2\.0|audio-1\.0)$/.test(model))
    return id.split("_").slice(1).filter(s=> /^(en|zh|ja|es|id|pt|ko|de|fr|it)$/.test(s));
  if(model==="Kokoro-82m" && /^[abzjefhip][fm]_/.test(id))
    return [{a:"en-US", b:"en-GB", z:"zh", j:"ja", e:"es", f:"fr", h:"hi", i:"it", p:"pt-BR"}[id[0]]];
  if(/^microsoft\/(?:mai-voice-2|vibevoice)/.test(model)){
    const code = /^([a-z]{2}(?:-[A-Z]{2})?)-/.exec(id)?.[1];
    return code ? [code] : [];
  }
  return [];
}

// Only the editor and the builder have a normal origin. A saved HTML app can live on
// another site or disk. Use the published index there, never an app-relative address.
async function voiceRecordingList(key, request, signal){
  if(!voiceRecordingList.index){
    const r = await request("https://nanoodle.com/voice-previews.json", { credentials:"omit", referrerPolicy:"no-referrer", signal });
    if(!r.ok) throw Error();
    voiceRecordingList.index = await r.json();
  }
  const rows = voiceRecordingList.index[key], clips = Object.create(null);
  const allowed = key==="seed2"
    ? /^https:\/\/sf-bpcms\.bytepluscdn\.com\/obj\/byteplus-public-aiso\/cloud-universal-doc\/\d+-\d+\.wav$/
    : /^https:\/\/(?:lf(?:3|6|9|26)-bigspeech-sign\.bytetos\.com\/bigspeech-platform\/|lf3-static\.bytednsdoc\.com\/obj\/eden-cn\/)[\w./%=-]+\.(?:wav|mp3)(?:\?[\w&%=-]+)?$/;
  for(const [id, src] of Object.entries(rows || {})){
    if(typeof src==="string" && allowed.test(src)) clips[id] = src;
  }
  if(!Object.keys(clips).length) throw Error();
  return clips;
}

// A native dialog stays in screen space even on a zoomed or panned graph. The existing
// select (editor) or text input (player) remains the sole field, including custom IDs.
function attachVoiceBrowser(field, model, voices, request){
  ensureVoiceBrowserStyle();
  const button = document.createElement("button"), lib = voiceLibrary(model);
  button.type = "button"; button.className = "voicebrowse";
  button.setAttribute("aria-haspopup","dialog");
  button.textContent = (lib ? "▶ " + t("Search & listen") : t("Search voices")) + " · " + voices.length;
  button.addEventListener("pointerdown", e=>e.stopPropagation());
  button.onclick = ()=>{
    if(!field.disabled) openVoiceBrowser(model, voices, field.value, lib, request, id=>{
      if(!field.isConnected || !button.isConnected || field.disabled) return;
      field.value = id;
      field.dispatchEvent(new Event(field.tagName==="SELECT" ? "change" : "input", { bubbles:true }));
    });
  };
  field.parentElement.append(button);
  return button;
}

function openVoiceBrowser(model, voices, selected, lib, request, choose){
  const dialog = document.createElement("dialog"), life = new AbortController();
  dialog.className = "voicebrowser";
  dialog.setAttribute("aria-label", t("Search voices"));
  dialog.setAttribute("data-no-i18n", "");
  const display = typeof Intl.DisplayNames==="function" ? new Intl.DisplayNames([LANG], {type:"language"}) : null;
  const language = code=> display?.of(code) || code;
  const fold = s=> s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[_-]+/g," ");
  const entries = voices.map(id=>({ id, codes:voiceLanguages(model,id) }));
  const codes = [...new Set(entries.flatMap(v=>v.codes))].sort((a,b)=>language(a).localeCompare(language(b), LANG));
  for(const v of entries){
    v.lang = v.codes.map(language).join(" · ");
    v.search = fold(v.id + " " + v.lang);
  }
  dialog.innerHTML = '<div class="vb-head"><strong>'+esc(t("Search voices"))+'</strong><button type="button" data-close>×</button></div>'
    + '<div class="vb-about">'+esc(lib ? t("Only “Listen” contacts {source} for a free AI sample. Your text and API key stay private.").replace("{source}", lib.provider)
      : t("No samples for this model. Try another model to hear previews."))+'</div>'
    + '<div class="vb-filters"><input type="search" autocomplete="off" spellcheck="false">'
    + (codes.length>1 ? '<select><option value="">'+esc(t("All languages"))+'</option>'
      + codes.map(c=>'<option value="'+esc(c)+'">'+esc(language(c))+'</option>').join("")+'</select>' : "")+'</div>'
    + '<div class="vb-info"><span role="status"></span><span data-count aria-live="polite"></span></div>'
    + '<div class="vb-list"></div>';
  const find = s=>dialog.querySelector(s), list = find(".vb-list"), search = find("input"), filter = find("select");
  const status = find('[role="status"]'), count = find("[data-count]");
  find("[data-close]").setAttribute("aria-label", t("Close"));
  search.setAttribute("aria-label", search.placeholder = t("Search voices"));
  filter?.setAttribute("aria-label", t("Filter voices by language"));
  let clips = lib?.clips, active = null;
  function stop(){
    if(!active) return;
    const { audio, btn, controller, url, timer } = active;
    active = null; clearTimeout(timer); controller.abort();
    audio.pause(); audio.removeAttribute("src");
    if(url) URL.revokeObjectURL(url);
    btn.textContent = "▶ " + t("Listen"); btn.removeAttribute("aria-pressed");
    btn.setAttribute("aria-label", btn.title);
    status.textContent = "";
  }
  async function listen(btn){
    const same = active?.btn===btn;
    stop(); if(same) return;
    const id = btn.dataset.listen;
    if(!clips || !Object.hasOwn(clips,id)) return;
    const audio = new Audio(), controller = new AbortController();
    const fail = ()=>{
      if(active?.audio!==audio) return;
      stop(); status.textContent = t("Couldn’t play the sample. Check your connection or try another voice.");
    };
    active = { btn, controller, audio, timer:setTimeout(fail, 20000) };
    btn.textContent = "■ " + t("Stop sample");
    btn.setAttribute("aria-label", t("Stop sample") + " · " + id);
    btn.setAttribute("aria-pressed","true");
    status.textContent = t("Loading sample…");
    audio.onended = ()=>{ if(active?.audio===audio) stop(); };
    audio.onerror = fail;
    try{
      const r = await request(clips[id], { credentials:"omit", referrerPolicy:"no-referrer", signal:controller.signal });
      if(!r.ok) throw Error();
      const blob = await r.blob();
      if(active?.audio!==audio) return;
      if(!blob.type.startsWith("audio/") || blob.size>5*1024*1024) throw Error();
      audio.src = active.url = URL.createObjectURL(blob);
      await audio.play();
      if(active?.audio===audio){ clearTimeout(active.timer); status.textContent = id; }
    }catch{ fail(); }
  }
  function draw(){
    stop();
    const words = fold(search.value).trim().split(/\s+/);
    const rows = entries.filter(v=>(!filter?.value || v.codes.some(c=>c===filter.value || c.startsWith(filter.value+"-"))) && words.every(w=>v.search.includes(w)));
    count.textContent = rows.length + " / " + entries.length;
    list.innerHTML = rows.map(({id,lang})=>{
      const current = id===selected, label = esc(t("Listen")+" · "+id);
      const sample = !lib ? "" : !clips || !Object.hasOwn(clips,id) ? '<small>'+esc(clips ? t("No sample") : "…")+'</small>'
        : '<button type="button" data-listen="'+esc(id)+'" title="'+label+'" aria-label="'+label+'">▶ '+esc(t("Listen"))+'</button>';
      return '<div class="vb-row"><button type="button" data-choose="'+esc(id)+'" aria-pressed="'+current+'">'
        + (current ? "✓ " : "") + esc(id) + (lang ? "<small>"+esc(lang)+"</small>" : "") + '</button>' + sample + '</div>';
    }).join("") || '<button type="button" data-reset>'+esc(t("No matching voices · Clear filters"))+'</button>';
    list.scrollTop = 0;
  }
  function close(){ stop(); life.abort(); dialog.close(); dialog.remove(); }
  dialog.oncancel = e=>{ e.preventDefault(); close(); };
  dialog.onkeydown = e=>{
    e.stopPropagation();
    if(e.key==="Escape"){ e.preventDefault(); close(); return; }
    const step = {ArrowUp:-1,ArrowDown:1}[e.key];
    if(!step || e.target===filter) return;
    const buttons = [...list.querySelectorAll(e.target.hasAttribute("data-listen") ? "[data-listen]" : "[data-choose]")];
    const next = buttons[buttons.indexOf(e.target)+step];
    if(next){ e.preventDefault(); next.focus(); }
  };
  dialog.onclick = e=>{
    const button = e.target.closest("button");
    if(e.target===dialog){
      const rect = dialog.getBoundingClientRect();
      if(e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom) close();
    }
    if(!button) return;
    if(button.hasAttribute("data-close")) close();
    else if(button.hasAttribute("data-reset")){ search.value = ""; if(filter) filter.value = ""; draw(); search.focus(); }
    else if(button.hasAttribute("data-listen")) listen(button);
    else if(button.hasAttribute("data-choose")){ close(); choose(button.dataset.choose); }
  };
  search.oninput = draw;
  if(filter) filter.onchange = draw;
  draw(); document.body.append(dialog); dialog.showModal();
  list.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block:"center" });
  if(!window.matchMedia("(pointer:coarse)").matches) search.focus();
  window.addEventListener("pagehide", close, {signal:life.signal});
  if(lib?.key){
    status.textContent = t("Loading samples…");
    voiceRecordingList(lib.key,request,life.signal).then(result=>{
      if(!dialog.open) return;
      const top = list.scrollTop, focus = document.activeElement;
      clips = result; status.textContent = ""; draw(); list.scrollTop = top;
      if(focus?.dataset.choose) [...list.querySelectorAll("[data-choose]")].find(b=>b.dataset.choose===focus.dataset.choose)?.focus({preventScroll:true});
    }).catch(()=>{
      if(!dialog.open) return;
      clips = {};
      status.textContent = t("Samples unavailable. Check your connection and reopen this list.");
      list.querySelectorAll(".vb-row > small").forEach(el=>el.textContent=t("No sample"));
    });
  }
}

// Keep the dialog styles with its shared markup in both the editor and single-file export.
function ensureVoiceBrowserStyle(){
  if(document.getElementById("voice-browser-style")) return;
  const style = document.createElement("style");
  style.id = "voice-browser-style";
  style.textContent = [
    ".voicebrowse{ margin-top:.35rem; padding:.4rem .62rem; font:inherit; font-size:.8rem; color:var(--ink,#eef1f7); cursor:pointer;",
    "  border:1px solid var(--line,#394566); border-radius:.5rem; background:var(--panel2,#171b25); min-height:2rem }",
    ".voicebrowse:hover{ border-color:var(--accent,#7c8cff) }",
    ".voicebrowser{ width:min(32rem,100vw - 1.25rem); max-width:none; padding:1rem; box-sizing:border-box; border-radius:1rem;",
    "  color:var(--ink,#eef1f7); background:var(--panel,#12151d); border:1px solid var(--line,#394566); box-shadow:0 22px 70px #0009;",
    "  max-height:calc(100dvh - 1.2rem); font:inherit; line-height:1.35; overflow:auto; overscroll-behavior:contain }",
    ".voicebrowser[open]{ display:flex; flex-direction:column; gap:.55rem }",
    ".voicebrowser::backdrop{ background:#03050cb8 }",
    ".voicebrowser :is(button,input,select){ box-sizing:border-box; padding:.5rem .7rem; min-width:0; border:1px solid var(--line,#394566);",
    "  background:var(--panel2,#171b25); color:inherit; font:inherit; font-size:.9rem; border-radius:.55rem; min-height:2.5rem }",
    ".voicebrowser :is(button,select){ cursor:pointer }",
    ".voicebrowser button:hover, .voicebrowser button[aria-pressed=true]{ background:color-mix(in srgb,var(--accent,#7c8cff) 18%,var(--panel2,#171b25)); border-color:var(--accent,#7c8cff) }",
    ".voicebrowser :focus-visible, .voicebrowse:focus-visible{ outline:2px solid var(--accent,#7c8cff); outline-offset:1px }",
    ".voicebrowser :is(.vb-head,.vb-filters,.vb-info,.vb-row){ display:flex; align-items:center; justify-content:space-between; gap:.6rem }",
    ".voicebrowser .vb-head{ font-size:1.12rem }",
    ".voicebrowser [data-close]{ font-size:1.4rem; line-height:1; width:2.5rem }",
    ".voicebrowser :is(.vb-about,.vb-info,small){ color:var(--dim,#b5bcd4); font-size:.8rem }",
    ".voicebrowser .vb-info{ min-height:1.2rem }",
    ".voicebrowser [data-count]{ white-space:nowrap }",
    ".voicebrowser input{ flex:1; font-size:1rem }",
    ".voicebrowser select{ max-width:49%; text-overflow:ellipsis }",
    ".voicebrowser .vb-list{ height:min(25rem,55dvh); min-height:4.5rem; overflow:auto; overscroll-behavior:contain; padding:.25rem }",
    ".voicebrowser .vb-row{ padding:.2rem .25rem; border-bottom:1px solid var(--line,#394566) }",
    ".voicebrowser [data-choose]{ flex:1; text-align:left; overflow-wrap:anywhere; border-color:transparent; background:none; min-height:2.75rem }",
    ".voicebrowser [data-choose] small{ display:block; margin-top:.12rem }",
    ".voicebrowser [data-listen], .voicebrowser .vb-row > small{ max-width:42%; overflow-wrap:anywhere }",
    ".voicebrowser [data-listen]{ min-height:2.75rem; font-size:.83rem }",
    "@media(max-width:440px){ .voicebrowser .vb-filters{ flex-wrap:wrap } .voicebrowser :is(input,select){ width:100%; flex:auto; max-width:none } }",
  ].join(" ");
  document.head.append(style);
}

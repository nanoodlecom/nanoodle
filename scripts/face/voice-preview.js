// The preview, example graph and offline game use the same two input wires.
(() => {
  "use strict";
  const { stageKit, voicePreview, voiceSettings, gamePage } = VoiceLab;
  const source = /*SOURCE*/;
  const find = id => document.getElementById(id);
  const pressed = (id, value) => find(id).setAttribute("aria-pressed", String(value));
  const toggle = find("toggle"), line = find("line"), caption = find("caption");
  const dialog = document.querySelector("dialog"), reduced = matchMedia("(prefers-reduced-motion:reduce)");
  const talk = find("speak"), play = find("play"), status = find("status");
  const sky = find("space"), c = sky.getContext("2d");
  let solo = false, speaker = "bright", connected = true, speaking, score = 0;
  let gameUrl, kit, view, model, idle, middle, span, front, last = 0;
  let uploaded, rotation=0;
  let width, height, drawn = "", blink = 0, look = 0, stars = [];
  const names = find("names"), readings = find("pronunciations"), dictionary = find("dictionary");
  const settings = () => ({
    speaker, delivery: find("delivery").value, pace: Number(find("pace").value),
    ...(readings.value.trim() && { pronunciations: readings.value.trim() }),
  });
  function validateNames() {
    const error = find("nameError");
    let message = "";
    if (connected) {
      try { voiceSettings(settings()); }
      catch (e) { message = e.message; }
    }
    error.textContent = message;
    error.hidden = !message;
    readings.setAttribute("aria-invalid",String(!!message));
    names.hidden = !connected;
    names.classList.toggle("saved",!!readings.value.trim() && !message);
    if (message) names.setAttribute("aria-expanded","true");
    dictionary.hidden = !connected || names.getAttribute("aria-expanded") !== "true";
    for (const button of [talk, play, replay, find("graph"), find("game")]) button.disabled = !!message;
  }

  function graph() {
    const g = JSON.parse(JSON.stringify(solo ? source.solo : source.pip));
    g.nodes.find(n => n.type === "voicenet").fields = settings();
    if (!connected) {
      g.links = g.links.filter(l => l.to.port !== "voice");
      g.nodes = g.nodes.filter(n => n.type !== "voicenet");
      for (const n of g.nodes) n.y = 60;
    }
    return g;
  }
  function inputs(g) {
    const take = key => {
      const link = g.links.find(l => l.to.node === "game" && l.to.port === key);
      return link && g.nodes.find(n => n.id === link.from.node);
    };
    const v = take("voice"), face = take("mesh");
    return {
      voice: v?.type === "voicenet" ? voiceSettings(v.fields) : undefined,
      art: face?.type === "lipsync3d" ? { model: uploaded || source.model } : {},
    };
  }
  function offlineGame() {
    const { voice, art } = inputs(graph());
    return gamePage(solo ? source.echo : source.stars, { art, networks: voice ? { voice: JSON.stringify(voice) } : {} });
  }
  // Keep this diagnostic local to the preview. Only run the phone planner while
  // the panel is visible. The graph never stores the audition text.
  const inside = find("inside");
  const list = find("phonemes"), mouth = find("mouth"), replay = find("replay");
  let planner, refresh, current;
  function showCue() {
    const word = speaking?.word;
    const chip = word ? list.children[word.index] : undefined;
    if (current !== chip) {
      current?.removeAttribute("aria-current");
      chip?.setAttribute("aria-current", "true");
      current = chip;
    }
    const shape = speaking?.viseme || "rest";
    if (mouth.textContent !== shape) mouth.textContent = shape;
  }
  function inspect() {
    clearTimeout(refresh);
    if (!inside.open) return;
    if (talk.disabled) {
      find("steps").textContent = "Check the pronunciation list before using this voice.";
      find("when").textContent = "";
      find("example").textContent = "";
      find("speech").hidden = true;
      return;
    }
    const { voice, art } = inputs(graph());
    find("steps").textContent = !voice ?
      "Connect Voice Network to the violet Network input on Game to restore speech." :
      "Choose Voice Network from Game’s Network input. The wire carries the speaker, delivery and pace. " +
      (art.model ? "Set Lip Sync 3D to Game dialogue and connect its model to Game’s mesh input." :
        "This narrator needs just two nodes. The game can still use its audio input for effects.");
    find("when").textContent = voice ?
      "Create the speaker once. Call say after a tap or key press with the current line." :
      "Game keeps the captions. The exported page leaves out the speech model.";
    const assignment = voice ? "const voice = kitNetwork.voice(" + (art.model ? "pip" : "") + ");\n" : "";
    find("example").textContent = assignment + "function onTurn(line) {\n  caption.textContent = line;" +
      (voice ? "\n  voice.say(line);" : "") + "\n}";
    find("speech").hidden = !voice;
    if (!voice) return;
    const { voicePlanner, VOICE, PHONES } = VoiceLab;
    planner ||= voicePlanner(VOICE, PHONES);
    const { duration, spoken, words, segments } = planner(line.value.trim(), voice);
    find("duration").textContent = words.length ? duration.toFixed(2) + " s" : "";
    find("reading").textContent = words.length ? spoken : "Enter a line with English words or numbers.";
    list.replaceChildren();
    for (const { word, sounds } of words) {
      const chip = document.createElement("span");
      const title = document.createElement("b"), phones = document.createElement("code");
      title.textContent = word;
      phones.textContent = sounds.map(([id, stress]) => PHONES.phones[id].toUpperCase() + (stress || "")).join(" ");
      chip.append(title, phones);
      list.append(chip);
    }
    showCue();
    const ids = segments.map(segment => "#" + source.takes[segment.row]);
    find("takes").textContent = !ids.length ? "" :
      "ParticleGAN supplies " + VOICE.pulses.gain.length + " vocal pulses and " + VOICE.fricatives.gain.length +
      " breath sounds. The rhythm and pitch for " + (ids.length === 1 ? "this phrase use particle " : "these phrases use particles ") +
      ids.join(", ") + ". A trained filter shapes the sounds into words.";
  }
  inside.ontoggle = () => {
    inspect();
    if (inside.open) inside.scrollIntoView({ block: "nearest" });
  };
  function resize() {
    width = sky.clientWidth; height = sky.clientHeight;
    const d = Math.min(2, devicePixelRatio || 1);
    sky.width = Math.round(width * d); sky.height = Math.round(height * d);
    c.setTransform(d,0,0,d,0,0);
    stars = Array.from({length:100},(_,i) => [width*(i*.754877666%1),height*(i*.61803399%1),i]);
    drawn = "";
  }
  new ResizeObserver(resize).observe(sky);
  function space(time, active) {
    const x = width/2 + (width<470 && height<=340 ? 27 : 0), y = height/2 - 15;
    const unit = Math.min(width*.38, height*.29);
    if (!solo && drawn === "pip" || solo && !active && drawn === "solo") return;
    drawn = active && solo ? "talk" : solo ? "solo" : "pip";
    c.clearRect(0,0,width,height);
    for (const [a,b,i] of stars) {
      c.fillStyle = i%4===0 ? "#acd8f3aa" : "#c7c6ff70";
      c.beginPath(); c.arc(a,b,i%7===0 ? 1.6 : .9,0,Math.PI*2); c.fill();
    }
    for (let i=0;i<3;i++) {
      c.lineWidth = 1.2; c.strokeStyle = i ? "#aaa8ef38" : "#acdbe953";
      c.beginPath(); c.ellipse(x,y,unit*(1.46+i*.27),unit*(.66+i*.21),-.42,0,Math.PI*2); c.stroke();
    }
    for (const [a,b,r,color] of [[1.08,-.71,10,"#ffcd6a"],[-1.09,.16,8,"#99f3e0"],[1.22,.51,5,"#afa8ff"],[-.81,-.92,4,"#ff9987"]]) {
      c.save(); c.translate(x+a*unit,y+b*unit); c.rotate(.18);
      c.beginPath();
      for(let j=0;j<8;j++) {
        const radius = r*(j%2 ? .32 : 1);
        c.lineTo(radius*Math.cos(j*Math.PI/4),radius*Math.sin(j*Math.PI/4));
      }
      c.closePath(); c.fillStyle=color; c.fill(); c.restore();
    }
    if (solo || !view) {
      const start=x-unit*.88;
      for (let j=0;j<=22;j++) {
        const phase=active && !reduced.matches ? 9*time : 0;
        const h=unit*(.09+.82*Math.sin(Math.PI*j/22)*(.67+.32*Math.sin(phase+j*1.43)));
        c.fillStyle=["#78e7da","#7bdcf4","#a4adff","#d3a0ff"][Math.min(3,Math.floor(j/6))];
        c.beginPath(); c.roundRect(start+j*.08*unit-unit*.022,y-h/2,unit*.044,h,unit*.022); c.fill();
      }
    }
  }
  function fit(character) {
    if(!character?.face || !character.json?.asset?.extras?.nanoodleFace?.poses) throw Error("This face needs a rig.");
    const heading={"+Z":0,"-Z":Math.PI,"+X":Math.PI/2,"-X":-Math.PI/2}[character.face.front]||0;
    const sizes=character.size;
    if (!sizes.every(n=>Number.isFinite(n)&&n>=0) || !(sizes[1]>0)) throw Error("Invalid dimensions");
    model=character;
    middle=model.min.map((v,i)=>v+model.size[i]/2);
    span=Math.max(...sizes);
    front=Math.max(sizes[heading===Math.PI/2||heading===-Math.PI/2?2:0],sizes[1]);
    rotation=heading;
    idle=model.clips.find(c=>/^idle$/i.test(c.name))?.name;
  }
  function loadPip() {
    const target = {};
    try {
      stageKit(target); kit=target.kit3d;
      fit(kit.model(source.model));
      view=kit.view(544,544);
      find("hero").replaceChildren(view.canvas);

    } catch {
      view = null; model = null;
      find("pip").disabled=true;
      find("pip").title="Pip needs WebGL 2";
      solo=true;
    }
  }
  function stop() {
    speaking?.stop(); speaking=undefined;
    showCue();
    showState(false);
    if (caption.textContent !== line.value) caption.textContent = line.value;
  }
  function showState(active) {
    replay.textContent=active?"Stop":"Play line";
    talk.classList.toggle("playing",active);
    caption.classList.toggle("speaking",active);
    talk.querySelector("span").textContent=active?"Stop":connected?"Speak":"Show caption";
    talk.querySelector("path").setAttribute("d",active?"M5 5h14v14H5Z":"M6 4a1 1 0 0 1 1.5-.8l13 8a1 1 0 0 1 0 1.6l-13 8A1 1 0 0 1 6 20Z");
  }
  function update() {
    stop();
    validateNames();
    const name = solo ? "Echo Steps" : "Star Catcher";
    find("hero").hidden=solo;
    find("rig").hidden=solo;
    find("custom").hidden=solo;
    find("pip").textContent=uploaded?"My face":"Pip";
    find("custom").textContent=uploaded?"Use Pip":"Load fitted GLB";
    find("name").textContent=find("title").textContent=name;
    play.lastChild.textContent="Play "+name;
    pressed("pip",!solo);pressed("solo",solo);pressed("bright",speaker==="bright");pressed("warm",speaker==="warm");
    toggle.setAttribute("aria-checked",String(connected));
    toggle.querySelector("b").textContent=connected?"Voice connected":"Voice disconnected";
    find("flow").classList.toggle("solo",solo);
    find("flow").classList.toggle("muted",!connected);
    find("explain").textContent=!connected ? "Game keeps its captions. Reconnect voice to give it speech again." :
      solo ? "Voice Network lets Game read new lines aloud. A narrator only needs these two nodes." :
      uploaded ? "Your fitted GLB stays on the device. Save game includes this face. Save graph keeps the file input empty." :
      "Voice Network gives Game speech. Lip Sync 3D moves Pip’s mouth. The audio input stays free.";
    find("percent").textContent=find("pace").value+"%";
    find("score").textContent=solo?"Sequence":"Score";
    status.classList.remove("problem");
    status.textContent=connected?"ParticleGAN · Generated on this device":"Captions only · Voice Network disconnected";
    inspect();
    drawn="";
  }
  function count() {
    find("count").textContent=line.value.length+" / "+line.maxLength;
    if (inside.open) {
      clearTimeout(refresh);
      refresh=setTimeout(inspect,140);
    }
  }
  function say(text) {
    stop();
    if (talk.disabled) { readings.focus(); return; }
    if (!text.trim()) {line.focus();return;}
    line.value=text;count();
    if (inside.open) inspect();
    caption.textContent=text;
    caption.scrollTop=0;
    const { voice, art }=inputs(graph());
    if (!voice) return;
    if (!/[a-z0-9]/i.test(text.normalize("NFKD"))) {
      status.classList.add("problem");status.textContent="Try a line with English letters or numbers.";return;
    }
    try {
      speaking=voicePreview(window,voice,art.model?model:undefined);
      speaking.say(text);
      showState(speaking.active);
      status.classList.remove("problem");status.textContent="ParticleGAN · Generated on this device";
    } catch {
      status.classList.add("problem");status.textContent="Could not start the voice. Try reloading this page.";
    }
  }
  // The word display can be a full screen below Pip on a phone. Keep its
  // clock running, and leave the 3D scene alone while it is out of view.
  let visible = true;
  if (window.IntersectionObserver) {
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) blink = 0;
    }).observe(sky);
  }
  function draw(now) {
    requestAnimationFrame(draw);
    if (dialog.open || now-last < 1000/30) return;
    last=now;
    const active=!!speaking?.active;
    const motion=reduced.matches ? 0 : now/1000;
    if (!active && speaking) stop();
    if (active && inside.open) showCue();
    if (!visible) return;
    space(motion,active);
    if (!view || solo) return;
    // Keep the preview still at rest on devices that request reduced motion.
    if (!active && look && now < blink) return;
    blink=now+(reduced.matches ? 1000:1000/15);
    look=rotation-.135+Math.sin(.91*motion)*.115;
    view.draw({
      eye:[middle[0]+span*3*Math.sin(look),middle[1],middle[2]+span*3*Math.cos(look)],
      look:middle,flat:front*1.07,near:span*.001,far:span*6,shadows:false,
      sun:{from:[-4,4,6],power:1.9,color:"#fff2dd"},light:["#ddedff","#cbb9cf"],
      things:[{model,clip:idle,time:motion,speech:speaking}]
    });
  }
  function file(name, text, type) {
    const url=URL.createObjectURL(new Blob([text],{type}));
    const a=document.createElement("a");a.download=name;a.href=url;
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  replay.onclick=talk.onclick=()=>speaking?.active?stop():say(line.value);
  line.oninput=()=>{
    if (speaking) stop();
    count();
    caption.textContent=line.value;
  };
  line.onkeydown=e=>{
    if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){e.preventDefault();say(line.value);}
    if(e.key==="Escape")stop();
  };
  for(const id of ["bright","warm"])find(id).onclick=()=>{speaker=id;update();};
  names.onclick=()=>{
    if (talk.disabled) { readings.focus(); return; }
    names.setAttribute("aria-expanded", String(dictionary.hidden));
    dictionary.hidden = !dictionary.hidden;
    if (!dictionary.hidden) readings.focus();
  };
  readings.oninput=update;
  find("pace").oninput=update;
  find("delivery").onchange=()=>{
    update();
    if (connected && !talk.disabled && line.value.trim()) say(line.value);
  };
  toggle.onclick=()=>{connected=!connected;update();};
  find("solo").onclick=()=>{solo=true;update();};
  find("pip").onclick=()=>{solo=false;update();};
  find("hint").onclick=()=>say(solo?"Press number four.":"Move left to catch the next star.");
  find("score").onclick=()=>{
    score=score%3+1;
    say(solo ? ["Two. Four. One. Three.","Three. One. Four. Two.","One. Four. Two. Four."][score-1]
      : "You caught "+score+" "+(score===1?"star.":"stars."));
  };
  find("victory").onclick=()=>say(solo?"Well done! You got all four.":"You did it! All three stars are yours.");
  find("rig").onclick=()=>file("pip-rig.glb",Uint8Array.from(atob(source.rig),v=>v.charCodeAt(0)),"model/gltf-binary");
  find("custom").onclick=()=>{
    if(!uploaded){ find("file").click();return; }
    fit(kit.model(source.model));uploaded=undefined;update();
  };
  find("file").onchange=async e=>{
    const f=e.target.files[0];
    if(!f)return;
    e.target.value="";
    try {
      if(f.size>16*1024*1024)throw Error("Too large");
      const reader=new FileReader();
      const url=await new Promise((ok,no)=>{
        reader.onload=()=>ok(reader.result);
        reader.onerror=no;
        reader.readAsDataURL(f);
      });
      const modelUrl="data:model/gltf-binary;base64,"+url.split(",")[1];
      fit(kit.model(modelUrl));
      uploaded=modelUrl;
      update();
    } catch {
      status.classList.add("problem");
      status.textContent="Use a fitted Face Rig or Lip Sync 3D GLB up to 16 MB.";
    }
  };
  find("graph").onclick=()=>file(solo?"voice-game.json":"pip-dialogue.json",JSON.stringify(graph(),null,2)+"\n","application/json");
  find("game").onclick=()=>file(solo?"echo-steps.html":"star-catcher.html",offlineGame(),"text/html");
  play.onclick=()=>{
    stop();
    const frame=document.createElement("iframe");
    frame.title=find("name").textContent;
    frame.setAttribute("sandbox","allow-scripts");
    gameUrl=URL.createObjectURL(new Blob([offlineGame()],{type:"text/html"}));
    frame.src=gameUrl;
    find("stage").replaceChildren(frame);
    dialog.showModal();
    frame.onload=()=>frame.focus();
  };
  find("close").onclick=()=>dialog.close();
  dialog.onclose=()=>{
    find("stage").replaceChildren();URL.revokeObjectURL(gameUrl);
    play.focus();
  };
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stop();});
  resize();loadPip();count();update();requestAnimationFrame(draw);
})();

/* Player preferences live outside the campaign. Only known values from
   storage may reach the controls, styles or animation clocks. */
window.GrimSettings = (() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const flames = {
    ember: { name: "Ember", spark: "#ff882c", light: "#ffe59d", glow: "#ff570e", shift: 0 },
    frost: { name: "Frost", spark: "#55cfff", light: "#c1f6ff", glow: "#188bff", shift: 175 },
    wisp:  { name: "Wisp",  spark: "#59efb7", light: "#c7ffe3", glow: "#00bc83", shift: 129 },
    void:  { name: "Void",  spark: "#c194ff", light: "#efd3ff", glow: "#a146ff", shift: 244 },
  };
  const speeds = [[.75, "Slow"], [1, "Normal"], [1.6, "Fast"]];
  const voices = [["harp", "Harp"], ["bell", "Bells"], ["choir", "Choir"]];
  const visuals = { mapAnimation: true, packAnimation: true, autoOpen: false, pace: 1, flame: "ember" };

  function load(saved) {
    const s = { ...visuals, muted: false, music: .5, effects: .65, packSounds: true, instrument: "harp",
      hints: true, steps: false, race: false, subdued: false };
    for (const key of Object.keys(s)) {
      const v = saved[key];
      if (typeof v !== typeof s[key]) continue;
      if (key === "pace" && !speeds.some(([n]) => n === v)) continue;
      if (key === "flame" && !Object.hasOwn(flames, v)) continue;
      if (key === "instrument" && !voices.some(([name]) => name === v)) continue;
      if ((key === "music" || key === "effects") && !(v >= 0 && v <= 1)) continue;
      s[key] = v;
    }
    // Shared renderers also serve paused studies. Live play always has
    // motion. Keep the legacy flag out of both the loader and JSON saves.
    return Object.defineProperty(s, "reduced", { value: false });
  }

  function syncAudio(s) {
    $("setting-mute").checked = s.muted;
    document.querySelector(".options-instrument").disabled = !s.packSounds;
    $("listen-chord").disabled = s.muted || !s.effects || !s.packSounds;
  }
  function apply(s) {
    const { spark, light, glow, shift } = flames[s.flame];
    const style = document.documentElement.style;
    style.setProperty("--spark", spark);
    style.setProperty("--spark-light", light);
    style.setProperty("--spark-glow", glow);
    style.setProperty("--flame-shift", shift + "deg");
    $("flame-hue").setAttribute("values", shift);
    style.setProperty("--scene-time", 1 / s.pace);
    document.body.dataset.flame = s.flame;
    if ($("setting-mute")) syncAudio(s); // Also handles the M shortcut.
    for (const [box, on] of [[$("pilgrimage"), s.mapAnimation], [$("pack-modal"), s.packAnimation]]) {
      box.classList.toggle("animate-opening", on);
      box.classList.toggle("still", !on);
    }
  }

  // A miniature made from the real map figures, seal and card backs.
  // Replaying it never asks the engine to travel or roll a hand.
  const preview = `
    <button id="effect-preview" class="animate-opening" type="button" aria-label="Replay animation preview" title="Replay animation preview">
      <svg class="sample-scene" viewBox="0 0 480 108" aria-hidden="true">
        <path class="sample-track" d="M51 87 Q85 57 124 70 T199 50"/>
        <path class="sample-line" pathLength="1" d="M51 87 Q85 57 124 70 T199 50"/>
        <g transform="translate(199 50)">
          <g class="sample-halo"><use href="#seal-dial" transform="scale(.155)" stroke-width="5"/></g>
          <path d="M0 -26L26 0L0 26L-26 0Z M0 -19L19 0L0 19L-19 0Z" fill="#160e0c" stroke-width="1.5"/>
          <use href="#i-flame" x="-12" y="-12" width="24" height="24" stroke-width="1.8"/>
        </g>
        <g class="sample-knight">
          <svg x="6" y="2" width="96" height="96" viewBox="0 0 100 100" overflow="hidden">
            <image href="assets/road/wayfarers.webp" width="200" height="200"/>
            <image class="torch" href="assets/road/wayfarers.webp" width="200" height="200"/>
          </svg>
        </g>
        <g transform="translate(346 55)">
          <g class="sample-seal"><use href="#seal-dial" transform="scale(.31)" stroke-width="2.3"/></g>
          <image class="sample-card left" href="assets/card-back.jpg" x="-26" y="-37" width="52" height="74"/>
          <image class="sample-card right" href="assets/card-back.jpg" x="-26" y="-37" width="52" height="74"/>
          <image class="sample-pack" href="assets/spr/spr-pack.webp?v=2" x="-36" y="-50" width="74" height="100"/>
        </g>
      </svg>
      <svg class="replay-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/></svg>
    </button>`;

  function toggle(id, label, checked, detail = "") {
    return `<label class="option-row"><span>${label}${detail ? "<small>"+detail+"</small>" : ""}</span>
      <input id="setting-${id}" type="checkbox" role="switch" ${checked ? "checked" : ""}></label>`;
  }
  function choices(key, title, list, selected) {
    return `<fieldset class="options-${key}"><legend>${title}</legend><div class="choice-row">${list.map(([value, label, color]) =>
      `<label><input name="${key}" value="${value}" type="radio" ${value === selected ? "checked" : ""}>
        <span>${color ? '<i style="--gem:'+color+'"></i>' : ""}${label}</span></label>`).join("")}</div></fieldset>`;
  }
  function slider(id, title, volume) {
    return `<label class="volume-row"><span>${title}</span>
      <input id="setting-${id}" type="range" min="0" max="1" step="0.05" value="${volume}">
      <output for="setting-${id}">${Math.round(volume * 100)}%</output></label>`;
  }

  function render(s, { playing, onRoad, classic, canRace, racing, icon, saved }) {
    const tabs = [["animations", "Animations", "flame"], ["game", "Game", "tower"], ["audio", "Audio", "audio"]];
    return `<h2>${playing ? "Paused" : "Settings"}</h2>
      <div role="tablist" aria-label="Settings" class="settings-tabs">
        ${tabs.map(([id, name, glyph], i) => `<button id="tab-${id}" role="tab" aria-controls="options-${id}"
          aria-selected="${!i}" tabindex="${i ? -1 : 0}">${icon(glyph)}${name}</button>`).join("")}
      </div>
      <div class="setting-list">
        <section id="options-animations" role="tabpanel" aria-labelledby="tab-animations">
          ${preview}
          ${toggle("mapAnimation", "Stage select animation", s.mapAnimation, "Follow the knight along the chosen road.")}
          ${toggle("packAnimation", "Pack opening animation", s.packAnimation, "Tear the seal and watch the cards turn.")}
          ${toggle("autoOpen", "Auto-open packs", s.autoOpen, "Start the tear without a tap.")}
          ${choices("pace", "Animation speed", speeds, s.pace)}
          ${choices("flame", "Flame color", Object.entries(flames).map(([id, {name, spark}]) => [id, name, spark]), s.flame)}
          <button id="reset-animations" class="text-btn">Reset animations</button>
        </section>
        <section id="options-game" role="tabpanel" aria-labelledby="tab-game" inert>
          ${playing ? "" : toggle("journey", "The Bell Road", onRoad) + toggle("classic", "Classic monsters", classic)}
          ${toggle("subdued", "Soften horror effects", s.subdued, "Less blood, fewer apparitions and quieter cries.")}
          <div id="road-settings" ${onRoad ? "" : "hidden"}>
            ${toggle("hints", "Tower, chain and card suggestions", s.hints)}
            ${toggle("steps", "Show the Double’s next step · H", s.steps, "One arrow to move, two to dash. A blue ring marks the suggested skill.")}
            ${canRace ? toggle("race", "Race the Double", racing, "Play the same seed. Save more fires, take less damage, then finish faster.") : ""}
          </div>
          ${saved ? '<p class="muted">Saved on this device. If you leave during battle, resume from the start of this night.</p>' : ""}
          ${playing ? "" : '<p class="muted">Original art and sound made with Nanoodle and NanoGPT. Choir of Teeth features new artwork, a live score and instruments from Versilian Studios.</p>'}
        </section>
        <section id="options-audio" role="tabpanel" aria-labelledby="tab-audio" inert>
          ${toggle("mute", "Mute all · M", s.muted)}
          ${slider("music", "Music", s.music)}
          ${slider("effects", "Effects", s.effects)}
          ${toggle("packSounds", "Pack sounds", s.packSounds, "Play the tear, card flips and reveal chord.")}
          ${choices("instrument", "Reveal instrument", voices, s.instrument)}
          <button class="listen-btn" id="listen-chord">${icon("bell")} Play reveal chord</button>
        </section>
      </div>`;
  }

  function bind(s, save, audio) {
    const tabs = [...document.querySelectorAll(".settings-tabs button")];
    function select(tab) {
      for (const item of tabs) {
        const active = tab === item;
        item.setAttribute("aria-selected", active);
        item.tabIndex = active ? 0 : -1;
        $(item.getAttribute("aria-controls")).inert = !active;
      }
      tab.focus({ preventScroll: true });
      $("menu").scrollTop = 0;
      // Give the selected recording time to decode before the first audition.
      if (tab.id === "tab-audio") audio.open();
    }
    tabs.forEach((tab, i) => {
      tab.onclick = () => select(tab);
      tab.onkeydown = e => {
        const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
        if (next === undefined) return;
        e.preventDefault();
        select(tabs[(next + tabs.length) % tabs.length]);
      };
    });
    const sample = $("effect-preview");
    function replay() {
      if (sample.disabled) return;
      sample.classList.remove("playing");
      void sample.offsetWidth;
      sample.classList.add("playing");
    }
    function update() {
      sample.classList.toggle("show-road", s.mapAnimation);
      sample.classList.toggle("show-pack", s.packAnimation);
      sample.disabled = !s.mapAnimation && !s.packAnimation;
      $("setting-autoOpen").disabled = !s.packAnimation;
      document.querySelector(".options-pace").disabled = sample.disabled;
    }
    sample.onclick = replay;
    $("listen-chord").onclick = audio.previewChord;
    $("reset-animations").onclick = () => {
      Object.assign(s, visuals);
      for (const key of ["mapAnimation", "packAnimation", "autoOpen"]) $("setting-" + key).checked = s[key];
      for (const key of ["pace", "flame"]) document.querySelector(`input[name="${key}"][value="${s[key]}"]`).checked = true;
      update();
      save();
      replay();
    };
    for (const key of ["mute", "music", "effects", "packSounds", "mapAnimation", "packAnimation", "autoOpen", "subdued"]) {
      const input = $("setting-" + key);
      input.oninput = () => {
        const volume = input.type === "range";
        s[key === "mute" ? "muted" : key] = volume ? input.valueAsNumber : input.checked;
        if (volume) input.nextElementSibling.value = Math.round(input.valueAsNumber * 100) + "%";
        update();
        save(key);
      };
    }
    for (const input of document.querySelectorAll(".choice-row input")) {
      input.onchange = () => {
        s[input.name] = input.name === "pace" ? +input.value : input.value;
        save();
        if (input.name !== "instrument") replay();
      };
    }
    update();
    syncAudio(s);
  }
  return { load, apply, render, bind, flames };
})();

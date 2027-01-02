function wav(samples) {
  const file = new DataView(new ArrayBuffer(44 + 2 * samples.length));
  const str = (p, s) => [...s].forEach((c, i) => file.setUint8(p + i, c.charCodeAt(0)));
  const u = (p, v) => file.setUint32(p, v, true);
  const s = (p, v) => file.setUint16(p, v, true);
  str(0, "RIFF");
  u(4, file.byteLength - 8);
  str(8, "WAVEfmt ");
  u(16, 16);
  s(20, 1);
  s(22, 1);
  u(24, 16000);
  u(28, 32000);
  s(32, 2);
  s(34, 16);
  str(36, "data");
  u(40, 2 * samples.length);
  samples.forEach((v, i) => file.setInt16(44 + 2 * i, Math.round(32767 * Math.min(1, Math.max(-1, v))), true));
  return file.buffer;
}
const byId = (id) => document.getElementById(id);
const clip = byId("wave"),
  pen = clip.getContext("2d");
const cards = [],
  buttons = [],
  modes = ["natural", "upbeat", "gentle"];
const models = new Map(),
  cache = new Map();
const title = (s) => s[0].toUpperCase() + s.slice(1);
let actor = 0,
  version = 5,
  device,
  node,
  frame,
  generation = 0,
  url,
  current,
  at = 0;
function draw(i, shape = "rest", talking = false) {
  ctx = cards[i].querySelector("canvas").getContext("2d");
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  sky(i, 193);
  ctx.save();
  ctx.translate(0, -4);
  portrait(i, shape, talking);
  ctx.restore();
}
for (const [i, person] of crew.entries()) {
  const b = document.createElement("button"),
    art = document.createElement("canvas"),
    tag = document.createElement("span");
  art.width = 460;
  art.height = 386;
  art.setAttribute("aria-hidden", "true");
  b.style.setProperty("--accent", person.c);
  tag.textContent = person.name;
  b.append(art, tag);
  b.onclick = () => {
    actor = i;
    reset();
  };
  byId("crew").append(b);
  cards.push(b);
}
for (const name of modes) {
  const b = document.createElement("button");
  b.innerHTML = '<svg viewBox="0 0 13 16" aria-hidden="true"><path d="M1 1 12 8 1 15Z"/></svg>' + title(name);
  b.dataset.delivery = name;
  b.onclick = () => play([name]);
  buttons.push(b);
  byId("directions").append(b);
}
function drawWave() {
  const w = clip.width,
    h = clip.height;
  pen.clearRect(0, 0, w, h);
  for (let i = 0; i < 230; i++) {
    const level = Math.max(4, Math.min(1, current?.peaks[i] || 0) * h);
    pen.fillStyle = i / 230 < at ? crew[actor].c : "#63718e";
    pen.fillRect(i * 6, (h - level) / 2, 4, level);
  }
}
function mark(delivery) {
  for (const b of buttons) b.setAttribute("aria-pressed", b.dataset.delivery === delivery ? "true" : "false");
}
function stop() {
  generation++;
  cancelAnimationFrame(frame);
  if (node) {
    node.onended = null;
    node.stop();
    node.disconnect();
    node = null;
  }
  byId("stop").disabled = true;
  mark(null);
  clock = 1;
  draw(actor);
  for (const span of byId("words").children) span.classList.remove("on");
}
function inputOff() {
  return version === 5 && byId("disable").checked;
}
function reset() {
  stop();
  cache.clear();
  if (url) {
    URL.revokeObjectURL(url);
    url = null;
  }
  byId("save").hidden = true;
  byId("disable").disabled = version !== 5;
  for (const [i, b] of cards.entries()) {
    b.setAttribute("aria-pressed", String(i === actor));
    draw(i);
  }
  for (const b of document.querySelectorAll("[data-model]"))
    b.setAttribute("aria-pressed", String(+b.dataset.model === version));
  const valid = /[a-z0-9]/i.test(byId("input").value.normalize("NFKD"));
  for (const b of [byId("chain"), ...buttons]) b.disabled = !valid;
  byId("words").textContent = byId("input").value.trim();
  byId("status").textContent = valid ? crew[actor].name + " · ready" : "Type a line in English.";
  byId("time").textContent = "16 kHz · mono";
  byId("cost").textContent = "";
  byId("note").textContent =
    version === 4
      ? "Studio 4 uses the earlier delivery controls. Switch to Studio 5 to compare the same line."
      : inputOff()
        ? "Delivery input disconnected. All three buttons now use the Natural reading."
        : "Studio 5 sends the delivery into the voice network. Switch to Studio 4 to hear the previous controls.";
  byId("check").textContent = inputOff()
    ? "Play all three to compare the samples."
    : version === 4
      ? "Switch to Studio 5 to try this."
      : "";
  current = undefined;
  at = 0;
  drawWave();
}
function generate(mode) {
  if (cache.has(mode)) return cache.get(mode);
  const start = performance.now();
  const key = version + (inputOff() ? "-off" : "");
  if (!models.has(key)) models.set(key, builds[version](inputOff()));
  const { plan, render, speakers } = models.get(key);
  const text = byId("input").value.trim(),
    take = Number(byId("take").value);
  const line = plan(
    text,
    { version: 1, kind: "voice", speaker: speakers[actor], delivery: mode, pace: 100 },
    1,
    take
  );
  if (!(line.duration > 0 && line.words.length)) throw new Error("Try a different line in English.");
  const samples = render(line);
  const cost = Math.round(performance.now() - start);
  const peaks = Float32Array.from({ length: 230 }, (_, i) => {
    let max = 0;
    for (let j = Math.floor((i * samples.length) / 230); j < Math.floor(((i + 1) * samples.length) / 230); j++)
      max = Math.max(max, Math.abs(samples[j]));
    return max;
  });
  const result = { samples, peaks, line, cost };
  cache.set(mode, result);
  if (inputOff() && cache.size === 3) {
    const same = modes.every((name) => {
      const alt = cache.get(name).samples;
      return alt.length === samples.length && alt.every((v, i) => v === samples[i]);
    });
    byId("check").textContent = same
      ? "All three match exactly across " + samples.length.toLocaleString("en-US") + " audio samples."
      : "The waveforms differ.";
  }
  return result;
}
async function play(queue) {
  stop();
  const token = generation;
  const again = async () => {
    if (token !== generation) return;
    const mode = queue.shift();
    const label = crew[actor].name + " · " + title(mode) + " · take " + byId("take").value;
    mark(mode);
    byId("status").textContent = "Preparing " + label;
    try {
      if (!device) device = new (window.AudioContext || window.webkitAudioContext)();
      byId("stop").disabled = false;
      await device.resume();
      await new Promise(requestAnimationFrame);
      if (token !== generation) return;
      current = generate(mode);
      const { line, samples, cost } = current;
      const buffer = device.createBuffer(1, samples.length, 16000);
      buffer.getChannelData(0).set(samples);
      node = device.createBufferSource();
      node.buffer = buffer;
      node.connect(device.destination);
      byId("status").textContent = label;
      byId("time").textContent = buffer.duration.toFixed(2) + " s";
      byId("cost").textContent = "Rendered in " + cost + " ms";
      const words = byId("words");
      words.replaceChildren(
        ...line.words.map((w) => {
          const span = document.createElement("span");
          span.textContent = line.spoken.slice(w.index, w.index + w.word.length) + (w.mark || "") + " ";
          return span;
        })
      );
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(new Blob([wav(samples)], { type: "audio/wav" }));
      const save = byId("save");
      save.href = url;
      save.download =
        [
          "Studio",
          version,
          crew[actor].name,
          mode,
          "take" + byId("take").value,
          inputOff() ? "disabled" : "game",
        ].join("-") + ".wav";
      save.hidden = false;
      const start = device.currentTime;
      const tick = () => {
        if (token !== generation) return;
        const t = device.currentTime - start;
        at = Math.min(1, t / buffer.duration);
        for (const [i, w] of line.words.entries())
          words.children[i].classList.toggle("on", t >= w.start && t < w.end);
        clock = t + 1;
        draw(actor, line.mouthCues.find((c) => t >= c.start && t < c.end)?.value || "rest", true);
        drawWave();
        frame = requestAnimationFrame(tick);
      };
      node.onended = () => {
        if (token !== generation) return;
        node.disconnect();
        node = null;
        cancelAnimationFrame(frame);
        for (const span of words.children) span.classList.remove("on");
        at = 1;
        drawWave();
        clock = 1;
        draw(actor);
        mark(null);
        if (queue.length) setTimeout(again, 350);
        else byId("stop").disabled = true;
      };
      node.start();
      tick();
    } catch (e) {
      if (token !== generation) return;
      stop();
      byId("status").textContent = e.message || "Playback failed.";
    }
  };
  await again();
}
byId("input").oninput = reset;
byId("take").onchange = reset;
byId("disable").onchange = reset;
for (const b of document.querySelectorAll("[data-model]"))
  b.onclick = () => {
    version = Number(b.dataset.model);
    reset();
  };
for (const b of document.querySelectorAll("[data-text]"))
  b.onclick = () => {
    byId("input").value = b.dataset.text;
    reset();
  };
byId("chain").onclick = () => play([...modes]);
byId("stop").onclick = () => {
  stop();
  byId("status").textContent = "Stopped.";
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden && !byId("stop").disabled) byId("stop").click();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") byId("stop").click();
});
reset();

// Share the comparison itself. Never put a player's text in a URL.
let resetCopy;
const canonical = document.querySelector('link[rel="canonical"]').href;
byId("copy").onclick = async () => {
  const button = byId("copy");
  try {
    await navigator.clipboard.writeText(canonical);
    byId("copy-help").hidden = true;
    button.textContent = "Link copied";
    clearTimeout(resetCopy);
    resetCopy = setTimeout(() => {
      button.textContent = "Copy link";
    }, 2500);
  } catch {
    byId("copy-help").hidden = false;
    const input = byId("address");
    input.value = canonical;
    input.focus();
    input.select();
  }
};

// A saved copy contains every voice. Only the optional film needs a connection.
if (location.protocol === "file:") {
  byId("offline").hidden = true;
  byId("home").href = new URL("/", canonical).href;
} else {
  const dialog = document.querySelector("dialog");
  const film = dialog.querySelector("video");
  const languages = { en: "English", es: "Español", fr: "Français", de: "Deutsch", pt: "Português", ja: "日本語" };
  byId("watch").onclick = (event) => {
    if (!dialog.showModal || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    byId("stop").click();
    if (!film.hasAttribute("src")) {
      film.poster = "delivery.webp";
      for (const [lang, name] of Object.entries(languages)) {
        const track = document.createElement("track");
        track.kind = lang === "en" ? "captions" : "subtitles";
        track.src = "delivery." + lang + ".vtt";
        track.label = name;
        track.srclang = lang;
        track.default = navigator.language.split("-")[0] === lang && lang !== "en";
        film.append(track);
      }
      film.src = "delivery.mp4";
    }
    dialog.showModal();
    film.currentTime = 0;
    film.play().catch(() => {}); // Playback controls stay available.
  };
  byId("close").onclick = () => dialog.close();
  dialog.onclose = () => film.pause();
}

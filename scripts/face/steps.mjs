// A fixed, offline run of pip-complete.json with three alternatives for the timing.
// All network-style calls from Workflow go to this local function. It has no network fallback.
const $ = (id) => document.getElementById(id);
const kit = JSON.parse($("input").textContent);
$("input").remove();
const engine = window.NanoodleEngine;
let data, line, wav;
const rows = [...document.querySelectorAll(".node")];
const names = Object.fromEntries(
  rows.map((el) => [el.id, el.querySelector("strong").textContent]),
);
const short = rows.map((el) => el.querySelector("small").textContent);
const still = $("still");
const portraitURL = (key) => "data:image/jpeg;base64," + kit.portraits[key];
const fields = (id) => data.graph.nodes.find((n) => n.id === id).fields;
const media = matchMedia("(max-width:760px)");
function settingsLayout() {
  $(media.matches ? "below" : "left").append($("options"));
}
settingsLayout();
media.addEventListener("change", settingsLayout);
const targets = {
  portrait: [
    "Image",
    "This is the reference sent to Build 3D. Compare the headgear and silhouette with the model in the next step.",
  ],
  draw: [
    "Build 3D",
    "Drag to orbit the original sculpture. The Idle animation moves the whole character. The mouth has no speech animation yet.",
  ],
  rig: [
    "Face Rig",
    "Open the animation list on Pip to try a gesture. Patchling applied a saved placement to Pip’s parts. Keep this rig for another line.",
  ],
  voice: [
    "Speech",
    "Each radio call is a saved performance. Open the editor to type a new line for both Speech and Lip Sync 3D.",
  ],
  sync: [
    "Lip Sync 3D",
    "Press play on the model to hear the line. Drag the slider to inspect individual sounds. The speech clock is independent of the Idle clip.",
  ],
  game: [
    "Moon Scout",
    "Tap the game to start. Tap a moon to scan it. Find the blue moon to unlock Star Dash. Press B or tap Grab the loot, then catch eight stars. Use the arrows and Space or tap each target.",
  ],
};
const emit = (message, failed = false) => {
  $("notice").dataset.error = String(failed);
  $("notice").textContent = message;
};
function link(host, label, name, source, mime) {
  const el = document.createElement("a");
  el.className = "save";
  el.download = name;
  el.textContent = label;
  // Files stay as text or data URLs until a user explicitly saves one.
  el.href = "#";
  el.addEventListener("click", (e) => {
    e.preventDefault();
    const bytes = mime
      ? source
      : Uint8Array.from(atob(source.slice(source.indexOf(",") + 1)), (c) =>
          c.charCodeAt(0),
        );
    const url = URL.createObjectURL(
      new Blob([bytes], { type: mime || source.slice(5, source.indexOf(";")) }),
    );
    const a = document.createElement("a");
    a.download = name;
    a.href = url;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  });
  host.append(el);
  return el;
}
function jsonLink(host, label, name, value) {
  return link(
    host,
    label,
    name,
    (typeof value === "string"
      ? value
      : JSON.stringify(value, null, 2)
    ).trim() + "\n",
    "application/json",
  );
}
const posted = $("sourceLinks");

let output,
  active,
  stageHandle,
  startedAt = 0,
  done = 0;
function clearStage() {
  stageHandle?.close();
  stageHandle = null;
  const audio = $("display").querySelector("audio");
  if (audio) audio.pause();
  $("display").replaceChildren();
  $("links").replaceChildren();
  $("more").hidden = true;
  $("more").open = false;
  $("result").textContent = "";
}
function snapshot(src, caption) {
  still.querySelector("img").src = src;
  still.querySelector("img").alt = caption;
  still.querySelector("figcaption").textContent = caption;
  $("display").replaceChildren(still);
}
function settings() {
  const graph = structuredClone(data.graph);
  const s = graph.nodes.find((n) => n.type === "lipsync3d").fields;
  s.take = Number($("take").value);
  s.strength = Number($("strength").value);
  s.blink = $("blink").checked;
  s.expression = $("mood").value;
  if ($("timing").value !== "guided") delete s.dialogue;
  if ($("timing").value === "review") s.cues = data.cues;
  return graph;
}
function clearSteps() {
  done = 0;
  $("meter").value = 0;
  rows.forEach((el, i) => {
    el.dataset.state = "waiting";
    el.setAttribute("aria-pressed", "false");
    el.disabled = true;
    el.querySelector(".number").textContent = "0" + (i + 1);
    el.querySelector("small").textContent = short[i];
  });
}
function chooseOutfit(key) {
  if (active) return;
  output = null;
  clearStage();
  clearSteps();
  posted.replaceChildren();
  if (kit.crew) {
    const pilot = kit.crew.profiles[key];
    const pirate = pilot.sound === "captain";
    $("editPilot").href = pilot.editor;
    const game = pirate
      ? kit.crew.game.replace(
          /const captions=.*?;\n/,
          () => "const captions=" + JSON.stringify(kit.crew.caption) + ";\n",
        )
      : kit.crew.game;
    data = {
      ...pilot,
      file: key,
      portrait: portraitURL(key),
      voice: kit.voices[pilot.sound],
      cues: kit.crew.cues,
      replies: [pilot.drawing, "DONE", kit.crew.fit, game],
    };
    for (const item of $("pick").children)
      item.setAttribute("aria-pressed", String(item.dataset.look === key));
    const review = $("timing").querySelector('[value="review"]');
    review.disabled = pirate;
    if (pirate && $("timing").value === "review") $("timing").value = "guided";
    $("stage").textContent = "Portrait · " + pilot.title;
    $("title").textContent = pirate
      ? "Captain Pip needs a navigator"
      : "Can you guide Pip home?";
    $("intro").textContent =
      "Compare the portrait with the pilot in Build 3D. Then find the blue moon in Game to unlock Star Dash. You can inspect and save every step.";
    $("interface").hidden = true;
    $("request").textContent = $("interface").textContent = "";
    $("gameDetail").open = false;
    $("gameDetail").hidden = true;
    $("bytes").textContent = "Awaiting the face";
    $("explain").textContent =
      "After the run, inspect what Game received about the face.";
    $("api").replaceChildren();
    $("meter").value = 0;
    $("clock").textContent = "0 of " + rows.length;
    $("go").textContent = "Run all six steps";
    $("next").textContent = pirate
      ? "This call uses Captain Pip’s voice. Choose a different outfit for the original line."
      : "Changes apply on the next run.";
    emit("Ready to run locally");
    jsonLink(posted, "Editable graph", key + "-workflow.json", pilot.live);
    link(
      posted,
      "Build 3D code",
      key + ".js",
      pilot.drawing.slice(6, -3).trim() + "\n",
      "text/plain",
    );
  } else {
    data = kit;
    data.portrait = still.querySelector("img").src;
    jsonLink(posted, "Original graph", "pip-complete.json", data.graph);
  }
  link(posted, "Fit edit", "pip-fit.diff", data.replies[2], "text/plain");
  snapshot(data.portrait, data.title || "Pip’s reference portrait");
  $("portraitPrompt").textContent = fields("portrait").prompt;
  $("buildPrompt").textContent = fields("draw").prompt;
  line = fields("voice").prompt;
  wav = Uint8Array.from(atob(data.voice), (c) => c.charCodeAt(0));
}
if (kit.crew) {
  $("outfits").hidden = false;
  for (const [key, pilot] of Object.entries(kit.crew.profiles)) {
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.look = key;
    const image = document.createElement("img");
    image.alt = "";
    image.src = portraitURL(key);
    const name = document.createElement("span");
    name.textContent = pilot.title;
    const detail = document.createElement("small");
    detail.textContent =
      key === "pirate"
        ? "Feathered hat"
        : key === "bunny"
          ? "Long ears"
          : "Radio antenna";
    name.append(detail);
    button.append(image, name);
    button.addEventListener("click", () => chooseOutfit(key));
    $("pick").append(button);
  }
}
const initial = location.hash.slice(1);
chooseOutfit(
  kit.crew && Object.hasOwn(kit.crew.profiles, initial) ? initial : "pirate",
);
function render(id) {
  if (!output) return;
  const out = output[id].out;
  const file = data.file || "pip";
  clearStage();
  for (const el of rows) el.setAttribute("aria-pressed", String(el.id === id));
  const host = $("display"),
    links = $("links");
  $("stage").textContent = names[id] + " · Output";
  emit("All six steps complete");
  $("title").textContent = targets[id][0];
  $("intro").textContent = targets[id][1];
  if (out.report) {
    $("more").hidden = false;
    $("result").textContent = out.report;
  }
  if (id === "game") {
    const frame = document.createElement("iframe");
    frame.title = "Moon Scout with Pip’s new performance";
    frame.setAttribute("sandbox", "allow-scripts");
    frame.setAttribute("allow", "fullscreen");
    const bytes = Uint8Array.from(atob(out.game.split(",")[1]), (c) =>
      c.charCodeAt(0),
    );
    frame.srcdoc = new TextDecoder().decode(bytes);
    host.append(frame);
    link(
      links,
      "Save playable HTML",
      "moon-scout.html",
      out.game,
    ).classList.add("primary");
    const full = document.createElement("button");
    if (document.fullscreenEnabled) {
      full.type = "button";
      full.id = "playFull";
      full.textContent = "Full screen";
      full.onclick = () =>
        frame
          .requestFullscreen()
          .then(() => frame.focus())
          .catch(() => emit("Open the saved game for a larger view."));
      links.append(full);
    }
    link(links, "Animated GLB", file + "-speech.glb", output.sync.out.model);
    link(links, "WAV", (data.sound || "pip") + ".wav", output.sync.out.audio);
    jsonLink(links, "Cues", file + "-speech.cues.json", output.sync.out.cues);
  } else if (id === "portrait") {
    snapshot(out.image, data.title || "Pip’s reference portrait");
    link(links, "Save portrait", file + "-portrait.jpg", out.image).classList.add("primary");
    link(links, "Build instructions", file + "-instructions.txt", fields("draw").prompt + "\n", "text/plain");
  } else if (id === "voice") {
    const block = document.createElement("div");
    block.className = "voice";
    const text = document.createElement("p");
    text.textContent = "“" + line + "”";
    const audio = document.createElement("audio");
    audio.setAttribute("aria-label", "Pip’s radio call");
    audio.controls = true;
    audio.src = out.audio;
    block.append(text, audio);
    host.append(block);
    link(links, "Save voice", (data.sound || "pip") + ".wav", out.audio);
  } else {
    const view = document.createElement("div");
    view.className = "model";
    host.append(view);
    try {
      stageHandle = engine.modelStage(view, out.model, {
        audio: out.audio,
        label: names[id] + " preview of Pip",
      });
    } catch {
      snapshot(out.image || data.portrait, "3D preview unavailable");
      emit(
        "The files are ready. Try a browser with WebGL 2 for the 3D preview.",
        true,
      );
    }
    const prefix =
      id === "draw" ? file : file + (id === "rig" ? "-rig" : "-speech");
    link(
      links,
      id === "sync"
        ? "Animated GLB"
        : id === "rig"
          ? "Rig GLB"
          : "Original GLB",
      prefix + ".glb",
      out.model,
    ).classList.add("primary");
    if (out.sheet) link(links, "Pose sheet", prefix + ".jpg", out.sheet);
    if (out.audio)
      link(links, "WAV", (data.sound || "pip") + ".wav", out.audio);
    if (out.cues) jsonLink(links, "Cues", file + "-speech.cues.json", out.cues);
    if (out.controls)
      jsonLink(links, "Game API", prefix + ".controls.json", out.controls);
    if (id === "rig")
      link(links, "Fit edit", "pip-fit.diff", data.replies[2], "text/plain");
  }
  if (media.matches && !active)
    $("preview").scrollIntoView({ block: "nearest" });
}
for (const node of rows) node.addEventListener("click", () => render(node.id));
$("options").addEventListener("input", () => {
  $("strengthValue").textContent = Number($("strength").value).toFixed(2);
  if (output)
    $("next").textContent =
      "Run again to apply the new settings. The last result is still available.";
});
function clock() {
  const s = (performance.now() - startedAt) / 1000;
  $("clock").textContent =
    done +
    " of " + rows.length + " · " +
    Math.floor(s / 60) +
    ":" +
    String(Math.floor(s % 60)).padStart(2, "0");
}
function progress(ev) {
  if (!ev.nodeId || !(ev.nodeId in targets)) return;
  const el = $(ev.nodeId);
  if (ev.type === "node-start") {
    el.dataset.state = "active";
    el.querySelector("small").textContent = "Running…";
    $("stage").textContent = names[ev.nodeId];
    emit("Running locally…");
  } else if (ev.type === "node-progress") {
    emit(ev.message);
    $("stage").textContent = names[ev.nodeId];
  } else if (ev.type === "node-live") {
    if (ev.picture && /^data:image\/(png|jpeg);base64,/.test(ev.picture)) {
      snapshot(ev.picture, ev.label || "Live check");
    }
  } else if (ev.type === "node-done") {
    el.dataset.state = "done";
    el.querySelector(".number").textContent = "✓";
    el.querySelector("small").textContent =
      "Done · " + (ev.ms / 1000).toFixed(1) + " s";
    $("meter").value = ++done;
    clock();
  } else if (ev.type === "node-error") {
    el.dataset.state = "failed";
    el.querySelector("small").textContent = "Failed";
  }
}
// Contract checks apply to the actual outgoing request, before supplying the code reply.
// The result panel shows that request's body, never its transport headers.
function inspectGame(body) {
  const request = JSON.stringify(body);
  if (
    /data:(model|image|audio)|base64|image_url|window\.sculpture|nanoodleFace|mouthCues|Eye\.L|Antenna|GENERATORS/.test(
      request,
    ) ||
    [line, fields("draw").prompt, fields("portrait").prompt].some((text) => request.includes(text))
  )
    throw Error("Unexpected face data in Game chat. The replay stopped.");
  const input = body.messages.find((m) => m.role === "user")?.content;
  const lines =
    typeof input === "string"
      ? input.split("\n").filter((l) => l.startsWith("- art.model"))
      : [];
  // A cached 0.31 engine can still label the same interface using model.face.
  // Require exactly one entry and the complete, byte-identical public contract.
  const prefix = ["- art.model face rig: ", "- art.model · model.face = "]
    .find((label) => lines[0] === label + data.contract);
  if (lines.length !== 1 || !prefix)
    throw Error("Unexpected face interface in Game chat.");
  const contract = lines[0].slice(prefix.length);
  const count = new TextEncoder().encode(contract).length;
  $("bytes").textContent = count + " bytes · face only";
  $("explain").textContent =
    "This is the complete face description in Game chat. The game instructions travel separately in that request. Pip’s geometry, trained weights, recording, transcript and motion curves stay out of the chat. The playable file includes the model and sound.";
  $("interface").hidden = false;
  $("interface").textContent = contract;
  $("request").textContent = JSON.stringify(body, null, 2);
  $("gameDetail").hidden = false;
  jsonLink(
    $("api"),
    "Save interface",
    (data.file || "pip") + "-speech.controls.json",
    contract,
  );
  jsonLink($("api"), "Save request", "game-request.json", body);
}
function recorded() {
  let chat = 0,
    image = 0,
    voice = 0;
  const json = (body) =>
    new Response(JSON.stringify(body), {
      headers: { "Content-Type": "application/json" },
    });
  const origin = "https://replay.invalid";
  async function localResponse(url, options) {
    const u = new URL(url);
    if (u.origin !== origin)
      throw Error("This example uses only the embedded recording.");
    if (u.pathname === "/api/v1/audio-models")
      return json({
        data: [
          {
            id: fields("voice").model,
            capabilities: { text_to_speech: true },
            supported_parameters: { voices: ["Algenib"] },
          },
        ],
      });
    if (options?.method !== "POST")
      throw Error("Unexpected request in the saved performance.");
    const body = JSON.parse(options.body);
    if (
      u.pathname === "/v1/images/generations" &&
      !image++ &&
      body.model === fields("portrait").model &&
      body.prompt === fields("portrait").prompt
    )
      return json({ data: [{ b64_json: data.portrait.split(",")[1] }], cost: 0 });
    if (
      u.pathname === "/api/v1/audio/speech" &&
      !voice++ &&
      JSON.stringify(body).includes(line)
    )
      return new Response(wav, { headers: { "Content-Type": "audio/wav" } });
    if (
      u.pathname === "/api/v1/chat/completions" &&
      chat < data.replies.length
    ) {
      if (chat === 0) {
        const parts = body.messages.find((m) => m.role === "user")?.content;
        if (
          !Array.isArray(parts) ||
          !parts.some((p) => p.type === "image_url" && p.image_url.url.startsWith("data:image/")) ||
          !parts.some((p) => p.type === "text" && p.text.includes(fields("draw").prompt))
        )
          throw Error("Build 3D needs the portrait and build instructions.");
      }
      if (chat === 3) inspectGame(body);
      const content = data.replies[chat++];
      return json({ choices: [{ message: { content } }], cost: 0 });
    }
    throw Error("No recorded reply for this step.");
  }
  return {
    start: {
      apiKey: "offline-replay",
      baseUrl: origin,
      fetch: localResponse,
      quiet: true,
    },
    verify(nodes) {
      if (
        chat !== 4 ||
        voice !== 1 ||
        image !== 1 ||
        nodes.portrait.out.image !== data.portrait ||
        done !== rows.length ||
        !rows.every((el) => nodes[el.id].status === "done")
      )
        throw Error("The six-step replay was incomplete.");
      if (
        nodes.sync.out.audio !== nodes.voice.out.audio ||
        nodes.sync.out.controls.trim() !== $("interface").textContent
      )
        throw Error("The rig and the Game request did not agree.");
      if (!nodes.game.out.report.startsWith("finished"))
        throw Error(
          "The game did not pass its checks. Try again with WebGL 2.",
        );
    },
  };
}
async function run() {
  if (active) {
    active.abort();
    return;
  }
  const button = $("go");
  active = new AbortController();
  const controller = active,
    session = recorded();
  output = null;
  clearStage();
  clearSteps();
  snapshot(data.portrait, "Building " + (data.title || "Pip"));
  for (const item of $("pick").children) item.disabled = true;
  $("options").disabled = true;
  $("next").textContent = "Running with these settings.";
  $("stage").textContent = "Starting";
  $("title").textContent = "Rebuilding Pip";
  $("intro").textContent =
    "The runner builds and checks a fresh GLB, applies the fit and bakes the speech. Game then runs its play tests. Keep this tab open while it works.";
  $("api").replaceChildren();
  $("interface").hidden = true;
  $("interface").textContent = "";
  $("request").textContent = "";
  $("explain").textContent =
    "The last step will show its complete face interface and the actual Game chat request here.";
  $("bytes").textContent = "Awaiting the face";
  $("gameDetail").hidden = true;
  $("gameDetail").open = false;
  button.textContent = "Stop";
  button.dataset.busy = "true";
  startedAt = performance.now();
  clock();
  const timer = setInterval(clock, 250);
  try {
    const flow = engine.Workflow.fromJSON(settings(), session.start);
    const res = await flow.run(
      {},
      { signal: controller.signal, onProgress: progress },
    );
    controller.signal.throwIfAborted();
    session.verify(res.nodes);
    output = res.nodes;
    rows.forEach((n) => (n.disabled = false));
    render("game");
  } catch (e) {
    const stopped = controller.signal.aborted;
    emit(stopped ? "Stopped" : String(e.message).slice(0, 280), !stopped);
    $("stage").textContent = stopped ? "Stopped" : "Unable to finish";
    $("title").textContent = stopped ? "Replay stopped" : "Check your browser";
    $("intro").textContent = stopped
      ? "Run again to start from the portrait."
      : "Use a recent browser with WebGL 2 and keep this tab active. You can play the supplied game and inspect the saved examples without running these steps.";
    for (const row of rows)
      if (row.dataset.state === "active") {
        row.dataset.state = stopped ? "waiting" : "failed";
        row.querySelector("small").textContent = stopped ? "Stopped" : "Failed";
      }
  } finally {
    clearInterval(timer);
    clock();
    active = null;
    button.dataset.busy = "false";
    button.textContent = "Run again";
    $("options").disabled = false;
    for (const item of $("pick").children) item.disabled = false;
    $("next").textContent = "Changes apply on the next run.";
  }
}
$("go").addEventListener("click", run);

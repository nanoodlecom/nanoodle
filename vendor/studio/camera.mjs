import { Dense } from "./core/reader.mjs";
import { element, fitCanvas, resource, size } from "./ui.mjs";
import { settings, setup, makePainter } from "./shot.mjs";
import { environments, roomControls } from "./rooms.mjs";

let timing;
async function localVideo(url, signal) {
  // The shared media engine owns its cached blob URLs. Materialize the movie
  // for backups, which have to survive reopening in a different browser.
  if (url.startsWith("data:video/mp4")) return url;
  if (!url.startsWith("blob:")) throw new Error("Expected a local clip");
  const blob = await (await fetch(url, { signal })).blob();
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function mount({ t, picture, previous, canvas, strip, hint, field, row, media, note,
  button, signal, show, remember }) {
  const [model, rooms] = await Promise.all([resource("./timing/model.json"), environments()]);
  timing ??= new Dense(model);
  signal.throwIfAborted();
  const p = settings(previous, rooms);
  let started, playing = false, frame, hold = 0, shot, draw;
  const tick = element("input");
  tick.type = "range";
  tick.min = tick.value = 0;
  tick.max = 1000;
  tick.setAttribute("aria-label", t("Camera position"));
  const time = element("output");
  const play = button("Play preview", () => {
    if (playing) return pause();
    playing = true;
    if (hold >= 1) hold = 0;
    started = performance.now() - hold * shot.seconds * 1000;
    play.textContent = t("Pause");
    frame = requestAnimationFrame(animate);
  });
  function pause() {
    playing = false;
    cancelAnimationFrame(frame);
    play.textContent = t("Play preview");
  }
  function seek(position) {
    hold = position;
    tick.value = Math.round(1000 * position);
    draw(canvas.getContext("2d"), position);
    time.textContent = (position * shot.seconds).toFixed(1) + " / " + shot.seconds.toFixed(1) + " s";
  }
  function animate(now) {
    if (signal.aborted || !playing) return;
    seek(Math.max(0, Math.min(1, (now - started) / (shot.seconds * 1000))));
    if (hold === 1) pause();
    else frame = requestAnimationFrame(animate);
  }
  tick.oninput = () => { pause(); seek(tick.valueAsNumber / 1000); };
  signal.addEventListener("abort", pause, { once:true });
  strip.append(play, tick, time);
  const select = (key, name, options) =>
    field(key, name, { options, value:p[key] }, v => { p[key] = v; refresh(); }).label;
  const range = (key, name, min, max, unit = "°") =>
    field(key, name, { type:"range", min, max, value:p[key], unit }, v => { p[key] = v; refresh(); }).label;
  const tint = (key, name) =>
    field(key, name, { type:"color", value:p[key] }, v => { p[key] = v; refresh(); }).label;
  row(select("object","Product",[["box","Box"],["book","Book"],["frame","Framed print"]]),
    select("format","Format",[["square","Square"],["wide","Wide · 16:9"],["tall","Story · 9:16"]]));
  roomControls({ p, library:rooms, camera:true, t, field, row, note, changed:refresh });
  row(select("role","Pace",[["settle","Ease out"],["glide","Steady glide"],["pickup","Pick up speed"]]),
    select("from","Start from",[["left","Left"],["right","Right"]]));
  const take = field("row","Take",{ type:"number", value:p.row + 1, min:1, max:512 }, v => {
    p.row = v - 1;
    refresh();
  });
  const next = button("Next take", () => {
    p.row = (p.row + 1) % 512;
    take.set(p.row + 1);
    refresh();
  });
  row(take.label, next);
  row(range("turn", "Turn", 12, 55), range("pitch", "Camera height", 5, 24));
  row(range("dolly", "Final distance", 80, 120, "%"));
  row(tint("paper", "Backdrop"), tint("edge", "Edge color"));
  note("Each take sets the pace and duration of the same camera move.");
  const info = note("");
  function refresh() {
    pause();
    try {
      shot = setup(timing, p, picture.naturalWidth / picture.naturalHeight);
    } catch {
      tick.disabled = play.disabled = true;
      show(t("No take for this move. Try another take."), null, true);
      return;
    }
    play.disabled = tick.disabled = false;
    // Render each preview from the same 3D camera as the movie, at half size.
    fitCanvas(canvas, shot.width / 2, shot.height / 2);
    draw = makePainter(shot, picture, canvas, rooms);
    seek(hold);
    remember({ ...p });
    const label = t("Product shot");
    const { width, height, seconds, fps } = shot;
    const digital = size(width, height) + " · " + seconds.toFixed(2) + " s · " + t("Silent");
    const selected = shot;
    hint.textContent = t("Play or drag to preview the camera move.");
    info.textContent = shot.timing.draws > 1 ? t("Closest available take") + " · " + (shot.timing.row + 1) : "";
    show(digital, { file:"product-shot.mp4", label, async movie(progress) {
      pause();
      progress(0);
      const { media:engine, mp4 } = await media();
      signal.throwIfAborted();
      const dimensions = { width, height, seconds, fps };
      await engine.animationReady(dimensions);
      signal.throwIfAborted();
      const paint = makePainter(selected, picture, selected, rooms);
      const count = Math.round(seconds * fps);
      const video = await engine.animateFrames(dimensions, (ctx, phase) =>
        paint(ctx, Math.min(1, phase * count / (count-1))), {
          mp4, signal, progress, pictures:[picture],
          recipe:{ studio:"shot-v2", settings:selected.p, timing:selected.timing }
        });
      return localVideo(video, signal);
    } });
  }
  refresh();
}

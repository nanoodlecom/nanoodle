import { Dense } from "./core/reader.mjs";
import { fitCanvas, resource, size } from "./ui.mjs";
import { settings, setup, makePainter } from "./shot.mjs";
import { environments, roomControls } from "./rooms.mjs";
import { encodeMovie, transport } from "./clip.mjs";

let timing;
export async function mount({ t, picture, previous, canvas, strip, hint, field, row, media, note,
  button, signal, show, remember }) {
  const [model, rooms] = await Promise.all([resource("./timing/model.json"), environments()]);
  timing ??= new Dense(model);
  signal.throwIfAborted();
  const p = settings(previous, rooms);
  const player = transport({canvas, strip, button, t, signal, label:"Camera position"});
  let shot;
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
    player.pause();
    try {
      shot = setup(timing, p, picture.naturalWidth / picture.naturalHeight);
    } catch {
      player.disable();
      show(t("No take for this move. Try another take."), null, true);
      return;
    }
    // Render each preview from the same 3D camera as the movie, at half size.
    fitCanvas(canvas, shot.width / 2, shot.height / 2);
    player.bind(shot.seconds, makePainter(shot, picture, canvas, rooms));
    remember({ ...p });
    const label = t("Product shot");
    const { width, height, seconds, fps } = shot;
    const digital = size(width, height) + " · " + seconds.toFixed(2) + " s · " + t("Silent");
    const selected = shot;
    hint.textContent = t("Play or drag to preview the camera move.");
    info.textContent = shot.timing.draws > 1 ? t("Closest available take") + " · " + (shot.timing.row + 1) : "";
    show(digital, { file:"product-shot.mp4", label, async movie(progress) {
      player.pause();
      return encodeMovie({
        media, dimensions:{width,height,seconds,fps}, progress, signal, pictures:[picture],
        draw:makePainter(selected, picture, selected, rooms),
        recipe:{studio:"shot-v2", settings:selected.p, timing:selected.timing}
      });
    } });
  }
  refresh();
}

// Shared edit controls for a flat material and the product-shot renderer.
// The full-resolution HDRs stay outside the app. Neither path requests them.
import { clamp, element, numeric, resource } from "./ui.mjs";
import { createRooms } from "./lightrooms/index.mjs";

let installed;
export async function environments() {
  return installed ??= createRooms(await resource("./lightrooms/rooms.json"));
}

export function roomSettings(p = {}, library) {
  return {
    room:library?.presets.some(r => r.id === p.room) ? p.room : "single",
    azimuth:numeric(p.azimuth, 0, 360, 140), elevation:numeric(p.elevation, 5, 90, 36),
    roll:numeric(p.roll, -180, 180, 0),
    mix:Number.isFinite(p.mix) ? clamp(p.mix, 0, 1) : 1,
    exposure:Number.isFinite(p.exposure) ? clamp(p.exposure, -3, 3) : 0
  };
}

function swatch(profile) {
  // Show a sweep from opposite through the horizontal peak and back again.
  const canvas = element("canvas", "is-room-colors");
  canvas.width = profile.length;
  canvas.height = 1;
  canvas.setAttribute("aria-hidden", "true");
  const ctx = canvas.getContext("2d");
  for (let i = 0; i < profile.length; i++) {
    const rgb = profile[(i + 24) % 48].map(q => Math.min(255, Math.round(206 * Math.sqrt(q))));
    ctx.fillStyle = "rgb(" + rgb.join(",") + ")";
    ctx.fillRect(i, 0, 1, 1);
  }
  return canvas;
}

export function roomControls({ p, library, camera = false, t, field, row, note, changed }) {
  const range = (name, label, min, max, unit = "°", step = 1) =>
    field(name, label, {type:"range", min, max, unit, step, value:p[name]}, v => {
      p[name] = v;
      changed();
    });
  const select = field("room", "Environment", {
    options:[["single",camera ? "Studio light" : "Single light"]], value:"single"
  }, id => {
    p.room = id;
    update();
    changed();
  });
  select.label.classList.add("is-wide");
  for (const group of ["indoor", "outdoor"]) {
    const choices = element("optgroup");
    choices.label = t(group === "indoor" ? "Indoor" : "Outdoor");
    const ordered = library.presets.filter(r => r.environment === group).sort((a,b) => a.name.localeCompare(b.name));
    for (const r of ordered) choices.append(new Option(r.name + " · " + Math.round(r.fill * 100) + "%", r.id));
    select.control.append(choices);
  }
  select.set(p.room);
  const exposure = range("exposure", "Exposure", -3, 3, " EV", .1);
  row(select.label, exposure.label);
  const reference = note("");
  reference.classList.add("is-room-source");
  const direction = range("azimuth", "Light direction", 0, 360);
  const height = range("elevation", "Light height", 5, 90);
  const keyRow = row(direction.label, height.label);
  const roll = range("roll", "Room rotation", -180, 180);
  const mix = field("mix", "Room mix", { type:"range", value:Math.round(p.mix * 100), unit:"%" },
    value => { p.mix = value / 100; changed(); });
  const mixRow = row(roll.label, mix.label);
  function update() {
    const selection = library.presets.find(r => r.id === p.room);
    reference.replaceChildren();
    reference.hidden = mixRow.hidden = !selection;
    keyRow.hidden = camera && !selection;
    if (!selection) return;
    const author = element("a", "", "Poly Haven");
    author.href = selection.url;
    author.rel = "noopener noreferrer";
    author.target = "_blank";
    author.title = selection.name + " · " + selection.author + " · CC0";
    reference.append(swatch(selection.profile), t("Opposite fill") + " " + Math.round(100 * selection.fill) + "% · ", author);
    reference.title = t("Light measured around a vertical surface.");
  }
  update();
  return {
    direction, height,
    reset() {
      const defaults = roomSettings();
      for (const [key, item] of Object.entries({azimuth:direction, elevation:height, roll, exposure}))
        item.set(p[key] = defaults[key]);
      p.mix = 1;
      mix.set(100);
    }
  };
}

// Local placement aid for an unlabelled solid face. Show the original model
// with the same axis, projected head bounds and percentages as Face Rig.
import { ident } from "@sdk/gltf-scene.mjs";
import { faceFile } from "@sdk/face/file.mjs";
import { coordinates, bounds } from "@sdk/face/geometry.mjs";
import { rigidParts, supportsHead } from "@sdk/face/joint.mjs";

export function placementEditor(el) {
  const box = el("anchorEditor"),
    select = el("onHead"),
    axis = el("axis"),
    canvas = el("mouthGuide"),
    width = el("span"),
    out = el("anchorPos"),
    hint = el("anchorHint"),
    json = el("placement");
  const side = canvas.width,
    brush = canvas.getContext("2d"),
    surface = document.createElement("canvas");
  surface.width = surface.height = side;
  let model, file, view, rect, initial;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const percent = (x) => Math.round(x * 100) / 100;
  const note = (message, error = false) => {
    hint.textContent = message;
    hint.classList.toggle("error", error);
  };
  function update(x, y, w) {
    if (!rect) return;
    const head = Number(select.value),
      fit = JSON.parse(json.value).fit;
    if (!fit?.parts || !Array.isArray(fit.anchor)) throw Error("Restore a head placement in the JSON first.");
    const anchor = fit.anchor;
    w = clamp(percent(w ?? anchor[2]), 2, 80);
    x = clamp(percent(x ?? anchor[0]), w / 2, 100 - w / 2);
    y = clamp(percent(y ?? anchor[1]), 0, 100);
    if (![x, y, w].every(Number.isFinite)) throw Error("Use three percentages for the mouth.");
    const parts = { head };
    for (const [key, id] of Object.entries(fit.parts)) {
      if (id !== head && /^(eyes|leftEye|rightEye|leftBrow|rightBrow)$/.test(key)) parts[key] = id;
    }
    json.value = JSON.stringify({ fit: { front: axis.value, parts, keys: [], anchor: [x, y, w] } }, null, 2);
    width.value = w;
    out.textContent = w + "%  ·  (" + x + ", " + y + ")";
    const [left, top, bw, bh] = rect;
    brush.drawImage(surface, 0, 0);
    brush.save();
    brush.strokeStyle = "#bee3efaa";
    brush.setLineDash([5, 8]);
    brush.lineWidth = 2;
    brush.strokeRect(left, top, bw, bh);
    brush.setLineDash([]);
    brush.translate(left + (bw * x) / 100, top + bh * (1 - y / 100));
    const span = (bw * w) / 200;
    brush.lineCap = "round";
    brush.beginPath();
    brush.moveTo(-span, -span * 0.057);
    brush.quadraticCurveTo(0, span * 0.1, span, -span * 0.057);
    brush.lineWidth = 12;
    brush.strokeStyle = "#082438";
    brush.stroke();
    brush.lineWidth = 6;
    brush.strokeStyle = "#ffe477";
    brush.stroke();
    for (const fx of [-span, span]) {
      brush.beginPath();
      brush.arc(fx, -span * 0.057, 8, 0, Math.PI * 2);
      brush.fillStyle = "#fffbe7";
      brush.strokeStyle = "#082438";
      brush.lineWidth = 3;
      brush.fill();
      brush.stroke();
    }
    brush.restore();
    note(
      "Tap the neutral face or use the arrow keys. Keep the yellow line on the surface. Apply to check the actual fit.",
    );
  }
  function preview() {
    if (!file || box.hidden || !box.closest("details").open) return;
    rect = undefined;
    brush.clearRect(0, 0, side, side);
    el("place").disabled = width.disabled = true;
    out.textContent = "";
    if (select.value === "") {
      note("Choose the mesh that contains the head.");
      return;
    }
    const id = Number(select.value),
      item = file.nodes.get(id),
      front = axis.value;
    const frame = coordinates(file.world.get(id), front);
    const pieces = item.node.skin == null ? item.parts.map((p) => ({ ...p, frame })) : rigidParts(file, item, front);
    const { mid, size } = bounds(pieces),
      [x, y, z] = mid;
    if (!(size[0] > 1e-7 && size[1] > 1e-7)) throw Error("Choose the front of a head.");
    const fit = coordinates(ident(), front),
      flat = Math.max(size[0], size[1]) * 1.16;
    const length = Math.max(flat, size[2]) * 3;
    const w = (side * size[0]) / flat,
      h = (side * size[1]) / flat;
    view ??= kit3d.view(side, side);
    const stage = view.draw({
      eye: fit.place(x, y, z + length),
      look: fit.place(x, y, z),
      flat,
      near: length / 500,
      far: length * 3,
      sky: ["#24385a", "#0e2038"],
      light: ["#d8eaff", "#997281"],
      sun: { from: fit.place(-3, 5, 6), color: "#fff3df", power: 1.9 },
      shadows: false,
      things: [{ model }],
    });
    surface.getContext("2d").drawImage(stage, 0, 0);
    rect = [(side - w) / 2, (side - h) / 2, w, h];
    el("place").disabled = width.disabled = false;
    update();
  }
  const handle = (fn) => (e) => {
    try {
      fn(e);
    } catch (error) {
      note(error.message || String(error), true);
    }
  };
  const refresh = handle(preview);
  axis.onchange = select.onchange = refresh;
  width.oninput = handle(() => update(null, null, width.valueAsNumber));
  const locate = handle((e) => {
    if (!rect) return;
    const b = canvas.getBoundingClientRect(),
      [x, y, w, h] = rect;
    update(
      (100 * (((e.clientX - b.left) / b.width) * side - x)) / w,
      100 * (1 - (((e.clientY - b.top) / b.height) * side - y) / h),
    );
  });
  canvas.onpointerdown = (e) => {
    canvas.setPointerCapture(e.pointerId);
    locate(e);
  };
  canvas.onpointermove = (e) => {
    if (canvas.hasPointerCapture(e.pointerId)) locate(e);
  };
  canvas.onkeydown = handle((e) => {
    const d = { ArrowLeft: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowRight: [1, 0] }[e.key];
    if (!d) return;
    e.preventDefault();
    const [x, y] = JSON.parse(json.value).fit.anchor;
    update(x + d[0], y + d[1]);
  });
  el("place").onclick = () => el("refit").click();
  function prepare() {
    if (!initial || file || !box.closest("details").open) return;
    file = faceFile(initial.original);
    select.replaceChildren(new Option("Select a mesh", ""));
    for (const [id, item] of file.nodes) {
      if (item.targets || (item.node.skin != null && !supportsHead(file, item))) continue;
      select.add(new Option(id + "  " + (item.node.name || item.mesh.name || "Mesh " + id), String(id)));
    }
    if (select.length === 1) {
      box.hidden = true;
      return;
    }
    const plan = JSON.parse(json.value).fit;
    axis.value = plan.front;
    if (plan.parts.head != null) select.value = String(plan.parts.head);
    model = kit3d.model(initial.original);
    const requested = model;
    for (const pic of new Set(model.parts.map((p) => p.look.picture).filter(Boolean))) {
      if (!pic.complete)
        pic.addEventListener(
          "load",
          () => {
            if (requested === model) refresh();
          },
          { once: true },
        );
    }
    preview();
  }
  box.closest("details").addEventListener("toggle", handle(prepare));
  return (entry) => {
    initial = entry.plan?.anchor ? entry : undefined;
    box.hidden = !initial;
    model = file = rect = undefined;
    if (!initial && view) {
      view.close();
      view = undefined;
    }
    if (initial) handle(prepare)();
  };
}

// Draws the sheet of a case: its shapes with three.js, the words over them on a flat canvas. Bundled by scripts/build.mjs into web/views-page.js.
// Runs in a worker where a worker can draw in 3D, else in the page of the frame.
import * as T from "./three.mjs";
import { fromBase64, toBase64 } from "../bytes.mjs";
import { serve } from "./serve.mjs";

const FONT = "system-ui, sans-serif", INK = "#24262a", QUIET = "#6b6e75", BACK = "#f4f2ee";
const canvasOf = (width, height) => { if (typeof document === "undefined") return new OffscreenCanvas(width, height); return Object.assign(document.createElement("canvas"), { width, height }); };
const pngOf = async (canvas) => { const blob = canvas.convertToBlob ? await canvas.convertToBlob({ type: "image/png" }) : await new Promise((ok) => canvas.toBlob(ok, "image/png")); return toBase64(new Uint8Array(await blob.arrayBuffer())); };
const shape = (m) => {
  if (!m) return null;
  const g = new T.BufferGeometry(), of = (s, A) => new A(fromBase64(s).buffer);
  g.setAttribute("position", new T.BufferAttribute(of(m.pos, Float32Array), 3)); g.setAttribute("normal", new T.BufferAttribute(of(m.nor, Float32Array), 3)); g.setIndex(new T.BufferAttribute(of(m.idx, Uint32Array), 1));
  return g;
};

async function drawViews({ scene, panels, title, width, height }) {
  const r = new T.WebGLRenderer({ canvas: canvasOf(width, height), antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(width, height, false); r.autoClear = false; r.setScissorTest(true); r.sortObjects = true;
  const words = []; // over the shapes, when those are drawn
  const flat = canvasOf(width, height), c2 = flat.getContext("2d", { alpha: false }), wide = (text, font) => { c2.font = font; return c2.measureText(text).width; };
  const say = (text, x, y, { size = 19, weight = 500, color = INK } = {}) => words.push(() => { c2.font = `${weight} ${size}px ${FONT}`; c2.fillStyle = color; c2.textBaseline = "top"; c2.fillText(text, x, y + size * 0.14); });
  const top = title ? 44 : 0; if (title) say(title, 24, 14, { size: 23, weight: 650, color: "#b3261e" });
  const W = width / 2, H = (height - top) / 2;
  const geo = scene.map((p) => ({ whole: shape(p.whole), half: shape(p.half), face: shape(p.face) }));
  panels.forEach((v, n) => {
    const world = new T.Scene(), px = (n % 2) * W, py = top + Math.floor(n / 2) * H; world.up.set(0, 0, 1);
    const a = v.turn * Math.PI / 180, e = v.lift * Math.PI / 180, dir = new T.Vector3(Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e));
    const right = new T.Vector3(Math.cos(a), Math.sin(a), 0), up = new T.Vector3().crossVectors(dir, right);
    world.add(new T.HemisphereLight(0xffffff, 0xb9b2a6, 1.9));
    const key = new T.DirectionalLight(0xffffff, 1.7); key.position.copy(dir).multiplyScalar(2).addScaledVector(right, -1.4).addScaledVector(up, 1.6); world.add(key);
    const box = [Infinity, -Infinity, Infinity, -Infinity], labels = []; let deep = 0;
    scene.forEach((p, i) => {
      const g = v.mode === "half" ? geo[i].half : geo[i].whole, move = v.mode === "apart" ? p.shift : [0, 0, 0], clear = p.opacity < 1 && v.mode !== "half";
      const own = [Infinity, -Infinity, Infinity, -Infinity], q = new T.Vector3(), feel = (gg) => { const s = gg.attributes.position; for (let k = 0; k < s.count; k++) { q.set(s.getX(k) + move[0], s.getY(k) + move[1], s.getZ(k) + move[2]); const x = q.dot(right), y = q.dot(up); own[0] = Math.min(own[0], x); own[1] = Math.max(own[1], x); own[2] = Math.min(own[2], y); own[3] = Math.max(own[3], y); deep = Math.max(deep, q.length()); } };
      if (g) {
        const m = new T.Mesh(g, new T.MeshStandardMaterial({ color: p.color, roughness: 0.75, metalness: 0, transparent: clear, opacity: clear ? Math.max(0.28, p.opacity * 0.75) : 1, side: T.DoubleSide, depthWrite: !clear, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
        m.position.set(...move); m.renderOrder = clear ? 2 : 0; world.add(m); feel(g);
        const l = new T.LineSegments(new T.EdgesGeometry(g, 28), new T.LineBasicMaterial({ color: 0x16181c, transparent: true, opacity: clear ? 0.35 : 0.55 })); l.position.set(...move); l.renderOrder = 3; world.add(l);
      }
      if (v.mode === "half" && geo[i].face) {
        const c = new T.Color(p.color), f = geo[i].face; c.lerp(new T.Color("#d8432f"), 0.55);
        world.add(new T.Mesh(f, new T.MeshBasicMaterial({ color: c, side: T.DoubleSide }))); world.add(new T.LineSegments(new T.EdgesGeometry(f, 1), new T.LineBasicMaterial({ color: 0x5a140b }))); feel(f);
      }
      if (own[0] < Infinity) { for (const k of [0, 2]) box[k] = Math.min(box[k], own[k]); for (const k of [1, 3]) box[k] = Math.max(box[k], own[k]); if (p.label) labels.push({ name: p.name, x: own[1], y: (own[2] + own[3]) / 2, color: p.color, hidden: p.hidden }); }
    });
    const pad = { l: 40, r: 150, t: 86, b: 34 }, s = Math.min((W - pad.l - pad.r) / (box[1] - box[0]), (H - pad.t - pad.b) / (box[3] - box[2]));
    const cx = (box[0] + box[1]) / 2, cy = (box[2] + box[3]) / 2, midX = pad.l + (W - pad.l - pad.r) / 2, midY = pad.t + (H - pad.t - pad.b) / 2;
    const cam = new T.OrthographicCamera(-midX / s, (W - midX) / s, midY / s, -(H - midY) / s, 0.1, 8 * deep + 400); cam.up.set(0, 0, 1);
    const c = new T.Vector3().addScaledVector(right, cx).addScaledVector(up, cy); cam.position.copy(c).addScaledVector(dir, 4 * deep + 200); cam.lookAt(c);
    r.setViewport(px, height - py - H, W, H); r.setScissor(px, height - py - H, W, H); r.setClearColor(n === 0 || n === 3 ? 0xf4f2ee : 0xebe8e2, 1); r.clear(); r.render(world, cam);
    say(v.title, px + 24, py + 18, { size: 23, weight: 650 }); if (v.note) say(v.note, px + 24, py + 48, { color: QUIET });
    // names beside the parts, pushed apart so that none covers another
    if (v.mode === "whole") labels.splice(0, labels.length, ...labels.filter((l) => !l.hidden)); // no name for what cannot be seen
    labels.sort((p, q) => q.y - p.y); let last = -1e9;
    for (const l of labels) {
      const y = Math.max(py + midY - (l.y - cy) * s, last + 27), long = 21 + wide(l.name, `500 17px ${FONT}`), x = Math.min(px + midX + ((v.mode === "apart" ? l.x : box[1]) - cx) * s + 14, px + W - long - 8); last = y;
      words.push(() => { c2.fillStyle = "#fffdf9e6"; c2.beginPath(); c2.roundRect(x, y - 12, long, 24, 4); c2.fill(); c2.fillStyle = l.color; c2.beginPath(); c2.roundRect(x, y - 12, 7, 24, [4, 0, 0, 4]); c2.fill(); });
      say(l.name, x + 14, y - 10, { size: 17 });
    }
    const bar = [100, 50, 20, 10, 5, 2, 1].find((k) => k * s < 190) || 1, x = px + W - 24 - bar * s, y = py + H - 48;
    words.push(() => { c2.fillStyle = QUIET; c2.fillRect(x, y + 20, bar * s, 3); });
    say(`${bar} mm`, x + (bar * s - wide(`${bar} mm`, `500 16px ${FONT}`)) / 2, y, { size: 16, color: QUIET });
  });
  c2.fillStyle = BACK; c2.fillRect(0, 0, width, height); c2.drawImage(r.domElement, 0, 0);
  for (const f of words) f();
  const png = await pngOf(flat);
  r.dispose(); r.forceContextLoss?.();
  return png;
}
serve({ drawViews });

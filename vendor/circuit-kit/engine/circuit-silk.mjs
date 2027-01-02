// The white lettering. tscircuit prints 0.35 mm high letters where they happen to fall, in lines of 0.03 mm.
// The factory prints what is 1.0 mm high or more, in lines of 0.15 mm or more (https://jlcpcb.com/capabilities/pcb-capabilities, "Legend").
// tidySilkscreen moves and enlarges them in the Circuit JSON itself. inkLines turns letters into lines that are wide enough,
// and both the picture and the Gerber files are made from those lines, so they say the same.
import { letters } from "../vendor/libs.mjs";
import { box, grow, hit, overlapArea, around, join, turn, inside, edgeDistance, padShape, isPad, boardOutline, r3 } from "./circuit-geometry.mjs";

// The letters the Gerber writer uses, so that what is drawn is what is printed.
const { lineAlphabet, glyphAdvanceRatio, glyphWidthRatio, spaceWidthRatio, strokeWidthRatio } = letters;

const advance = (ch, size) => size * (ch === " " ? spaceWidthRatio : glyphAdvanceRatio[ch] ?? glyphWidthRatio);
export const textWidth = (text, size) => [...text].reduce((w, c) => w + advance(c, size), 0);
const CAP = 0.7; // letter height per unit of font_size, as in circuit-json-to-gerber
export const INK = { line: 0.15, tall: 1.0 }; // the least the factory prints, in mm
const PEN = 0.16; // what letters are drawn with: a little more than the least

/** The strokes of a pcb_silkscreen_text: { width, lines: [[{x,y},{x,y}]] } in board mm. The shapes of the Gerber writer, drawn with a wider pen. */
export function textStrokes(e) {
  const size = e.font_size, w = textWidth(e.text, size), h = size * CAP, a = e.anchor_position;
  const al = e.anchor_alignment || "center";
  const x0 = a.x - (/left/.test(al) ? 0 : /right/.test(al) ? w : w / 2), y0 = a.y - (/bottom/.test(al) ? 0 : /top/.test(al) ? h : h / 2);
  const mirror = e.is_mirrored ?? e.layer === "bottom";
  const place = (x, y) => { let p = { x, y }; if (e.ccw_rotation) p = turn(p, mirror ? -e.ccw_rotation : e.ccw_rotation, a); return mirror ? { x: 2 * a.x - p.x, y: p.y } : p; };
  const lines = [];
  let x = x0;
  for (const ch of e.text) {
    for (const s of lineAlphabet[ch] || []) lines.push([place(x + s.x1 * h, y0 + s.y1 * h), place(x + s.x2 * h, y0 + s.y2 * h)]);
    x += advance(ch, size);
  }
  return { width: Math.max(PEN, size * strokeWidthRatio), lines };
}

/** The same Circuit JSON with every letter as lines. The Gerber writer would draw small letters thinner than the factory can print. */
export function inkLines(json) {
  return json.flatMap((e) => {
    if (e.type !== "pcb_silkscreen_text") return [e];
    const s = textStrokes(e);
    return s.lines.map((route, i) => ({ type: "pcb_silkscreen_path", pcb_silkscreen_path_id: `${e.pcb_silkscreen_text_id}_line_${i}`, pcb_component_id: e.pcb_component_id, layer: e.layer, stroke_width: s.width, route: route.map((p) => ({ x: r3(p.x), y: r3(p.y) })) }));
  });
}

/** Reads the finished Gerber file: the widths of the round pens that really draw lines in it. */
export function penWidths(gerber) {
  const pens = new Map([...gerber.matchAll(/%ADD(\d+)C,([\d.]+)[^*]*\*%/g)].map((m) => [m[1], Number(m[2])])), used = new Set();
  let pen = null, area = false;
  for (const l of gerber.split("\n")) {
    const pick = /^(?:G54)?D(\d{2,})\*/.exec(l.trim());
    if (pick) pen = pick[1];
    else if (/^G36\*/.test(l)) area = true; else if (/^G37\*/.test(l)) area = false; // inside an area the pen does not draw
    else if (/D01\*/.test(l) && !area && pens.has(pen)) used.add(pens.get(pen));
  }
  return [...used].sort((a, b) => a - b);
}

/** Lettering that the code wrote itself: is it on the board, and clear of pads and printed outlines? */
export function checkLettering(json, netlist) {
  const edge = boardOutline(json.find((e) => e.type === "pcb_board")), faults = [];
  const comps = new Map(netlist.comps.filter((c) => c.pcb).map((c) => [c.pcb.pcb_component_id, c.ref]));
  for (const e of json) {
    if (e.type !== "pcb_silkscreen_text" || e.pcb_component_id) continue;
    const s = textStrokes(e), what = `the text "${e.text}"`;
    if (!s.lines.length) { faults.push(`${what} has no letters that can be printed. Use plain letters and numbers`); continue; }
    const b = around(s.lines.flat()), corners = [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(([x, y]) => ({ x, y }));
    const tall = e.font_size * CAP + s.width, wide = Math.max(b.x1 - b.x0, b.y1 - b.y0) + s.width; // a lone + or - is much smaller than a letter
    if (tall < INK.tall - 1e-6 && /[\p{L}\p{N}]/u.test(e.text)) faults.push(`${what} is ${tall.toFixed(2)} mm high, the factory prints ${INK.tall.toFixed(1)} mm or more: fontSize="1.2mm" or more`);
    else if (wide < 0.8) faults.push(`${what} is a mark of ${wide.toFixed(2)} mm, too small to print. Draw it with <silkscreenpath strokeWidth="0.25mm" route={[{ x: ${r3((b.x0 + b.x1) / 2 - 0.6)}, y: ${r3((b.y0 + b.y1) / 2)} }, { x: ${r3((b.x0 + b.x1) / 2 + 0.6)}, y: ${r3((b.y0 + b.y1) / 2)} }]} />${e.text.trim() === "+" ? " and a second, upright line" : ""}`);
    if (corners.some((p) => !inside(edge, p))) faults.push(`${what} runs over the board edge`);
    const pad = json.find((p) => isPad(p) && [e.layer, "both"].includes(padShape(p).side) && hit(padShape(p).box, b));
    const line = json.find((p) => p.type === "pcb_silkscreen_path" && p.layer === e.layer && p.route.slice(1).some((q, i) => { const a = p.route[i], n = Math.ceil(Math.hypot(q.x - a.x, q.y - a.y) / 0.3); for (let k = 0; k <= n; k++) { const x = a.x + ((q.x - a.x) * k) / n, y = a.y + ((q.y - a.y) * k) / n; if (x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1) return true; } return false; }));
    const over = pad || line;
    if (over) faults.push(`${what} is printed over ${comps.get(over.pcb_component_id) || "another line"}. Move it with pcbX and pcbY`);
  }
  for (const e of json) { // lines that the code draws itself, such as a + beside a light
    if (e.type !== "pcb_silkscreen_path" || e.pcb_component_id) continue;
    const pad = json.find((p) => isPad(p) && [e.layer, "both"].includes(padShape(p).side) && e.route.slice(1).some((q, i) => hit(padShape(p).box, grow(around([e.route[i], q]), (e.stroke_width || INK.line) / 2 + 0.1))));
    if (pad) faults.push(`a line from ${r3(e.route[0].x)}, ${r3(e.route[0].y)} is printed over or right beside a pad of ${comps.get(pad.pcb_component_id) || "a part"}. Move it`);
    if (e.route.some((p) => !inside(edge, p))) faults.push(`a line from ${r3(e.route[0].x)}, ${r3(e.route[0].y)} runs over the board edge`);
  }
  return [...new Set(faults)];
}

const BIG = 1.4, SMALL = 1.25, MARK = 1.8; // font_size; letters 1.14, 1.04 and 1.42 mm high

export function tidySilkscreen(json, netlist, modules = []) {
  const board = json.find((e) => e.type === "pcb_board");
  if (!board) return;
  const edge = boardOutline(board);
  for (const e of json) if (/^pcb_silkscreen_(path|line|circle|rect)$/.test(e.type) && (e.stroke_width ?? 0) < INK.line) e.stroke_width = INK.line; // footprints draw their outlines with 0.05 to 0.12 mm
  const byComp = new Map(netlist.comps.filter((c) => c.pcb).map((c) => [c.pcb.pcb_component_id, c]));
  const pinOfPort = new Map(json.filter((e) => e.type === "pcb_port").map((p) => [p.pcb_port_id, p.source_port_id]));
  const pinById = new Map(netlist.pins.map((p) => [p.id, p]));

  const bare = { top: [], bottom: [] }; // no ink here: pads, holes
  const body = new Map();               // component → box of pads and printed outline
  const add = (m, k, b) => m.set(k, m.has(k) ? join([m.get(k), b]) : b);
  for (const e of json) {
    if (isPad(e)) {
      const s = padShape(e);
      for (const side of s.side === "both" ? ["top", "bottom"] : [s.side]) bare[side].push(s.box);
      if (e.pcb_component_id) add(body, e.pcb_component_id, s.box);
    } else if (e.type === "pcb_hole") {
      const b = box(e.x, e.y, e.hole_diameter ?? e.hole_width, e.hole_diameter ?? e.hole_height);
      bare.top.push(b); bare.bottom.push(b);
    } else if (e.type === "pcb_silkscreen_path" && e.pcb_component_id) add(body, e.pcb_component_id, around(e.route));
    else if (e.type === "pcb_silkscreen_circle" && e.pcb_component_id) add(body, e.pcb_component_id, box(e.center.x, e.center.y, 2 * e.radius, 2 * e.radius));
  }
  // tscircuit's own LED and diode footprints print their mark at pin 1. On many LEDs pin 1 is the anode; the mark belongs at the cathode.
  for (const [id, c] of byComp) {
    const k = /led|diode/.test(c.ftype) && c.footprint && c.pins.length === 2 && c.pins.find((p) => [p.name, ...p.labels].some((l) => /^(cathode|k|neg)$/i.test(l)));
    const ink = k ? json.filter((e) => e.type === "pcb_silkscreen_path" && e.pcb_component_id === id) : [];
    if (!k) continue;
    const pads = json.filter((e) => isPad(e) && e.pcb_component_id === id).map((e) => ({ ...padShape(e), pin: pinOfPort.get(e.pcb_port_id) }));
    const at = pads.find((p) => p.pin === k.id), other = pads.find((p) => p.pin !== k.id), m = c.pcb.center;
    if (!at || !other) continue;
    if (!ink.length) { // some print none at all: a bar outside the cathode pad
      const d = Math.hypot(at.x - other.x, at.y - other.y), ux = (at.x - other.x) / d, uy = (at.y - other.y) / d, flat = Math.abs(ux) > Math.abs(uy), out = (flat ? at.box.x1 - at.box.x0 : at.box.y1 - at.box.y0) / 2 + 0.3, half = Math.max(0.5, (flat ? at.box.y1 - at.box.y0 : at.box.x1 - at.box.x0) / 2 + 0.1);
      json.push({ type: "pcb_silkscreen_path", pcb_silkscreen_path_id: `cathode_${c.ref}`, pcb_component_id: id, layer: c.pcb.layer || "top", stroke_width: 0.2, route: [1, -1].map((t) => ({ x: r3(at.x + ux * out - uy * half * t), y: r3(at.y + uy * out + ux * half * t) })) });
      continue;
    }
    const b = around(ink.flatMap((e) => e.route));
    const reach = (p) => { const d = Math.hypot(p.x - m.x, p.y - m.y) || 1, ux = (p.x - m.x) / d, uy = (p.y - m.y) / d; return Math.max(...[[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1]].map(([x, y]) => (x - m.x) * ux + (y - m.y) * uy)); };
    if (reach(other) > reach(at) + 0.1) for (const e of ink) e.route = e.route.map((p) => ({ ...p, x: r3(2 * m.x - p.x), y: r3(2 * m.y - p.y) }));
  }
  const plugBoxes = modules.filter((m) => m.place).map((m) => m.place.box);

  const isRef = (e) => e.type === "pcb_silkscreen_text" && byComp.get(e.pcb_component_id)?.ref === e.text;
  const padsOf = new Map();
  for (const e of json) if (isPad(e) && e.pcb_component_id) { if (!padsOf.has(e.pcb_component_id)) padsOf.set(e.pcb_component_id, []); padsOf.get(e.pcb_component_id).push({ ...padShape(e), pin: pinById.get(pinOfPort.get(e.pcb_port_id)) }); }
  const isPinLabel = (e) => e.type === "pcb_silkscreen_text" && byComp.get(e.pcb_component_id)?.ftype === "simple_pin_header" && !isRef(e);

  // Everything the design wrote itself stays where it is, and nothing is put on top of it.
  const inked = { top: [], bottom: [] };
  const fixed = json.filter((e) => e.type === "pcb_silkscreen_text" && !isRef(e) && !isPinLabel(e));
  for (const e of json) if (e.type === "pcb_silkscreen_path" && !e.pcb_component_id) inked[e.layer]?.push(grow(around(e.route), e.stroke_width / 2));
  for (const e of fixed) { const s = textStrokes(e); if (s.lines.length) inked[e.layer]?.push(around(s.lines.flat())); }

  const size = (text, f, deg) => (deg ? { w: f * CAP + PEN, h: textWidth(text, f) } : { w: textWidth(text, f), h: f * CAP + PEN });
  const cost = (b, side, own) => {
    let c = 0;
    for (const p of bare[side]) c += 40 * overlapArea(b, grow(p, 0.15));
    for (const p of inked[side]) c += 40 * overlapArea(b, grow(p, 0.25));
    for (const [id, p] of body) if (id !== own && byComp.get(id)?.pcb.layer === side) c += 25 * overlapArea(b, p);
    if (side === "top") for (const p of plugBoxes) c += 2 * overlapArea(b, p);
    for (const p of [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]]) { const q = { x: p[0], y: p[1] }; if (!inside(edge, q)) c += 200; else if (edgeDistance(edge, q) < 0.4) c += 20; }
    return c;
  };
  const put = (e, options) => {
    const best = options.map((o, i) => ({ ...o, c: cost(o.box, e.layer, e.pcb_component_id) + o.bias + i * 1e-4 })).sort((a, b) => a.c - b.c)[0];
    Object.assign(e, { font_size: best.f, ccw_rotation: best.deg, anchor_alignment: "center", anchor_position: { x: r3((best.box.x0 + best.box.x1) / 2), y: r3((best.box.y0 + best.box.y1) / 2) } });
    inked[e.layer].push(best.box);
    return best.c;
  };

  // Corners that show where a module goes.
  const under = (m) => (x, y) => { const p = turn({ x, y }, m.place.rotation); return { x: r3(p.x + m.place.x), y: r3(p.y + m.place.y) }; };
  for (const m of modules) {
    if (!m.place) continue;
    const at = under(m), w = m.w / 2, h = m.h / 2, L = 2;
    for (const [i, j] of [[-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      const route = [at(i * w, j * (h - L)), at(i * w, j * h), at(i * (w - L), j * h)];
      const legs = [[route[0], route[1]], [route[1], route[2]]].map((l) => grow(around(l), 0.15));
      if (!route.every((p) => inside(edge, p) && edgeDistance(edge, p) > 0.3) || bare.top.some((b) => legs.some((l) => hit(l, grow(b, 0.1))))) continue;
      json.push({ type: "pcb_silkscreen_path", pcb_silkscreen_path_id: `module_${m.ref}_${i}_${j}`, layer: "top", stroke_width: 0.2, route });
      inked.top.push(...legs);
    }
  }

  // An arrow that points out at the plug end of the module. The word for it goes below the arrow, further down.
  for (const m of modules) {
    if (!m.place || !m.topMark) continue;
    const at = under(m), y = m.h / 2 - 0.3, route = [at(0, y), at(-1.6, y - 1.5), at(1.6, y - 1.5), at(0, y)], b = grow(around(route), 0.15);
    if (!route.every((p) => inside(edge, p) && edgeDistance(edge, p) > 0.3) || bare.top.some((p) => hit(b, grow(p, 0.15)))) continue;
    json.push({ type: "pcb_silkscreen_path", pcb_silkscreen_path_id: `plug_end_${m.ref}`, layer: "top", stroke_width: 0.25, route });
    inked.top.push(b);
    m.arrow = true;
  }

  // Names of socket pins next: they have the least freedom. Beside the pin, outside the plugged-in module.
  for (const [id, pads] of padsOf) {
    const c = byComp.get(id);
    if (c?.ftype !== "simple_pin_header") continue;
    const b = join(pads.map((p) => p.box)), upright = b.y1 - b.y0 >= b.x1 - b.x0;
    const old = json.filter((e) => isPinLabel(e) && e.pcb_component_id === id);
    const side = c.pcb.layer || "top";
    const wanted = pads.filter((p) => p.pin?.label);
    if (!wanted.length) continue;
    const plans = [1, -1].map((dir) => {
      const list = wanted.map((p) => {
        const f = SMALL, deg = upright ? 0 : 90, s = size(p.pin.label, f, deg);
        const x = upright ? (dir > 0 ? p.box.x1 + 0.45 + s.w / 2 : p.box.x0 - 0.45 - s.w / 2) : p.x;
        const y = upright ? p.y : dir > 0 ? p.box.y1 + 0.45 + s.h / 2 : p.box.y0 - 0.45 - s.h / 2;
        return { p, f, deg, box: box(x, y, s.w, s.h) };
      });
      return { list, c: list.reduce((n, l) => n + cost(l.box, side, id), 0) };
    }).sort((a, b) => a.c - b.c)[0];
    for (const e of old) json.splice(json.indexOf(e), 1);
    plans.list.forEach((l, i) => {
      json.push({ type: "pcb_silkscreen_text", pcb_silkscreen_text_id: `pin_label_${c.ref}_${i}`, pcb_component_id: id, layer: side, font: "tscircuit2024", text: l.p.pin.label, font_size: l.f, ccw_rotation: l.deg, anchor_alignment: "center", anchor_position: { x: r3((l.box.x0 + l.box.x1) / 2), y: r3((l.box.y0 + l.box.y1) / 2) }, is_pin_label: true });
      inked[side].push(l.box);
    });
  }

  const lettered = new Set(json.filter(isRef).map((e) => e.pcb_component_id));
  for (const [id, c] of byComp) if (!lettered.has(id) && body.has(id)) json.push({ type: "pcb_silkscreen_text", pcb_silkscreen_text_id: `ref_${c.ref}`, pcb_component_id: id, layer: c.pcb.layer || "top", font: "tscircuit2024", text: c.ref, font_size: BIG, anchor_position: { ...c.pcb.center } });
  const refs = json.filter(isRef).sort((a, b) => (padsOf.get(b.pcb_component_id)?.length || 0) - (padsOf.get(a.pcb_component_id)?.length || 0));
  for (const e of refs) {
    const b = body.get(e.pcb_component_id);
    if (!b) continue;
    const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, options = [];
    for (const f of [BIG, SMALL]) for (const deg of [0, 90]) {
      const s = size(e.text, f, deg), gap = 0.3, bias = (f === SMALL ? 1.2 : 0) + (deg ? 0.8 : 0);
      for (const slide of [0, -0.5, 0.5, -1, 1]) {
        const sx = slide * Math.max(0, (b.x1 - b.x0) / 2), sy = slide * Math.max(0, (b.y1 - b.y0) / 2), far = Math.abs(slide) * 0.3;
        options.push({ f, deg, bias: bias + far, box: box(cx + sx, b.y1 + gap + s.h / 2, s.w, s.h) }, { f, deg, bias: bias + far + 0.05, box: box(cx + sx, b.y0 - gap - s.h / 2, s.w, s.h) },
          { f, deg, bias: bias + far + 0.1, box: box(b.x1 + gap + s.w / 2, cy + sy, s.w, s.h) }, { f, deg, bias: bias + far + 0.1, box: box(b.x0 - gap - s.w / 2, cy + sy, s.w, s.h) });
      }
    }
    put(e, options);
  }

  // A mark at pin 1 of parts that can be turned the wrong way, where the footprint draws none.
  for (const [id, pads] of padsOf) {
    const c = byComp.get(id);
    if (!c || /resistor|capacitor|inductor|push_button|pin_header/.test(c.ftype) || pads.length < 3) continue;
    const one = pads.find((p) => p.pin?.n === 1);
    if (!one) continue;
    const b = join(pads.map((p) => p.box)), r = 0.25, side = c.pcb.layer || "top";
    const loops = json.filter((e) => e.pcb_component_id === id && (e.type === "pcb_silkscreen_circle" || e.type === "pcb_silkscreen_path")).map((e) => (e.type === "pcb_silkscreen_circle" ? box(e.center.x, e.center.y, 2 * e.radius, 2 * e.radius) : around(e.route)));
    const near = (q) => pads.reduce((a, p) => (Math.hypot(p.x - q.x, p.y - q.y) < Math.hypot(a.x - q.x, a.y - q.y) ? p : a));
    if (loops.some((l) => l.x1 - l.x0 < 1 && l.y1 - l.y0 < 1 && l.x1 - l.x0 > 0.1 && l.y1 - l.y0 > 0.1 && near({ x: (l.x0 + l.x1) / 2, y: (l.y0 + l.y1) / 2 }) === one)) continue; // has a dot already
    const lines = json.filter((e) => e.type === "pcb_silkscreen_path" && e.layer === side).flatMap((e) => e.route.slice(1).map((q, i) => [e.route[i], q]));
    const fromLines = (p) => Math.min(9, ...lines.map(([a, q]) => { const dx = q.x - a.x, dy = q.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); }));
    const spots = [[one.box.x0 - r - 0.3, one.y], [one.box.x1 + r + 0.3, one.y], [one.x, one.box.y1 + r + 0.3], [one.x, one.box.y0 - r - 0.3]]
      .map(([x, y]) => ({ x, y, box: box(x, y, 2 * r, 2 * r), in: x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1 })).filter((s) => !s.in && fromLines(s) > r + 0.2)
      .map((s) => ({ ...s, c: cost(s.box, side, id) })).sort((a, b) => a.c - b.c)[0];
    if (!spots || spots.c > 1) continue;
    json.push({ type: "pcb_silkscreen_circle", pcb_silkscreen_circle_id: `pin1_${c.ref}`, pcb_component_id: id, layer: side, center: { x: r3(spots.x), y: r3(spots.y) }, radius: r, stroke_width: 0.15, is_filled: true });
  }

  // The name of a module under it, and which end its plug is at.
  for (const m of modules) {
    if (!m.place) continue;
    const at = under(m);
    for (const t of [m.topMark && { text: m.topMark, y: m.h / 2 - (m.arrow ? 3.1 : 1.6), step: 0.5, sizes: [MARK, BIG] }, { text: m.ref, y: 0, step: 1.5, sizes: [BIG] }].filter(Boolean)) {
      const tries = t.sizes.flatMap((f, k) => { const s = size(t.text, f, 0); return [0, -1, 1, -2, 2, -3, 3].map((d) => at(0, t.y + d * t.step)).map((p, i) => ({ f, deg: 0, bias: i * 0.3 + k, box: box(p.x, p.y, s.w, s.h) })); });
      const saved = plugBoxes.splice(0); // this lettering belongs under the module
      const e = { type: "pcb_silkscreen_text", pcb_silkscreen_text_id: `module_text_${m.ref}_${t.text}`, layer: "top", font: "tscircuit2024", text: t.text };
      if (put(e, tries) < 30) json.push(e);
      plugBoxes.push(...saved);
    }
  }

}

// Circuit JSON → parts, pins and nets that the checks and the file writers can read.

const clean = (s) => String(s ?? "").trim();
/** "V5", "5V", "+5V", "VBUS", "3V3", "V3_3", "VCC" … → volts, or null when the name does not say. */
export function voltsOf(name) {
  const n = clean(name).toUpperCase().replace(/^\+/, "");
  let m;
  if (/^(GND|AGND|DGND|PGND|GROUND|VSS|0V)$/.test(n)) return 0;
  if ((m = /^(?:VCC|VDD|VIN|VOUT|VBAT|V)?_?(\d{1,2})V(\d{0,2})$/.exec(n))) return Number(`${m[1]}.${m[2] || 0}`);
  if ((m = /^V(?:CC|DD|IN|OUT)?_?(\d{1,2})(?:[_.PV](\d{1,2}))?$/.exec(n))) return Number(`${m[1]}.${m[2] || 0}`);
  if (/^(VBUS|VUSB|USB_?5V)$/.test(n)) return 5;
  return null;
}
export const isGroundName = (name) => /^(A|D|P)?GND\d*$|^GROUND$|^VSS\d*$|^0V$/i.test(clean(name));
export const isSupplyName = (name) => !isGroundName(name) && (voltsOf(name) !== null || /^(VCC|VDD|VDDIO|AVDD|DVDD|VIN|VBAT|VSYS|VPP|BAT\+?|VMOT)\d*$/i.test(clean(name).replace(/^\+/, "")));

/**
 * The two pins of a capacitor that works only one way round, such as an electrolytic one: { plus, minus }. null for a plain one.
 * The drawing of the part says it, and where there is none, `polarized` in the code, which makes pin 1 the plus.
 */
export function poles(c, drawing) {
  if (c.ftype !== "simple_capacitor") return null;
  const named = Object.entries(drawing?.pins || {}), pin = (re) => { const n = named.find(([, name]) => re.test(clean(name)))?.[0]; return n === undefined ? null : c.pins.find((p) => String(p.n) === n) || null; };
  const plus = pin(/^(\+|a|anode|p|pos|positive)$/i), minus = pin(/^(-|−|k|c|cathode|n|neg|negative)$/i);
  if (plus && minus) return { plus, minus };
  const one = c.pins.find((p) => p.n === 1), two = c.pins.find((p) => p.n === 2);
  return c.source.are_pins_interchangeable === false && one && two ? { plus: one, minus: two } : null;
}

class Union {
  constructor() { this.p = new Map(); }
  find(a) { if (!this.p.has(a)) this.p.set(a, a); let r = a; while (this.p.get(r) !== r) r = this.p.get(r); while (this.p.get(a) !== r) { const n = this.p.get(a); this.p.set(a, r); a = n; } return r; }
  join(a, b) { const x = this.find(a), y = this.find(b); if (x !== y) this.p.set(x, y); }
}

export function readNetlist(json) {
  const byType = (t) => json.filter((e) => e.type === t);
  const comps = new Map(), pins = new Map();
  for (const c of byType("source_component")) comps.set(c.source_component_id, { id: c.source_component_id, ref: c.name, ftype: c.ftype, source: c, pins: [] });
  for (const p of byType("source_port")) {
    const comp = comps.get(p.source_component_id);
    if (!comp) continue;
    const labels = (p.port_hints || []).map(clean).filter((h) => h && !/^(pin)?\d+$/i.test(h) && !/^unnamed/.test(h));
    const pin = { id: p.source_port_id, comp, n: p.pin_number, name: clean(p.name) || `pin${p.pin_number}`, labels: [...new Set([...(/^(pin)?\d+$/i.test(clean(p.name)) ? [] : [clean(p.name)]), ...labels])], unused: !!p.do_not_connect, mates: [] };
    pin.label = /^(pin)?\d+$/i.test(pin.name) ? "" : pin.name; // what the code calls it; other names stay in labels
    pin.at = `${comp.ref}.${pin.label || pin.n}`;
    comp.pins.push(pin);
    pins.set(pin.id, pin);
  }
  for (const c of comps.values()) c.pins.sort((a, b) => (a.n ?? 999) - (b.n ?? 999));
  for (const e of byType("source_component_internal_connection")) {
    const group = (e.source_port_ids || []).map((id) => pins.get(id)).filter(Boolean);
    for (const p of group) p.mates.push(...group.filter((o) => o !== p));
  }
  const pcb = new Map(byType("pcb_component").map((p) => [p.source_component_id, p]));
  for (const c of comps.values()) c.pcb = pcb.get(c.id) || null;

  const u = new Union(), named = new Map(), used = new Set();
  for (const n of byType("source_net")) named.set(n.source_net_id, n);
  for (const t of byType("source_trace")) {
    const ids = [...(t.connected_source_port_ids || []), ...(t.connected_source_net_ids || [])];
    ids.forEach((id) => used.add(id));
    for (const id of ids.slice(1)) u.join(ids[0], id);
    if (ids.length) u.find(ids[0]);
  }
  const groups = new Map();
  const groupOf = (id) => { const r = u.find(id); if (!groups.has(r)) groups.set(r, { names: [], ground: false, supply: false, pins: [] }); return groups.get(r); };
  for (const [id, n] of named) { const g = groupOf(id); g.names.push(n.name); g.ground ||= !!n.is_ground || isGroundName(n.name); g.supply ||= !!n.is_power || isSupplyName(n.name); }
  for (const [id, p] of pins) if (used.has(id)) { const g = groupOf(id); g.pins.push(p); p.net = g; }
  const nets = [...groups.values()];
  const taken = new Set(nets.flatMap((g) => g.names));
  const rank = (p) => (/header|chip|connector/.test(p.comp.ftype || "") && p.label ? 0 : p.label && !/^(anode|cathode|pos|neg)$/i.test(p.label) ? 1 : 2);
  for (const g of nets) {
    g.pins.sort((a, b) => a.comp.ref.localeCompare(b.comp.ref, "en", { numeric: true }) || a.n - b.n);
    if (g.names.length) { g.name = g.names[0]; continue; }
    const p = [...g.pins].sort((a, b) => rank(a) - rank(b))[0];
    let name = p ? `${p.comp.ref}_${p.label || p.n}` : "EMPTY";
    while (taken.has(name)) name += "_";
    taken.add(name);
    g.name = name; g.unnamed = true;
  }
  nets.sort((a, b) => b.ground - a.ground || b.supply - a.supply || a.name.localeCompare(b.name, "en", { numeric: true }));
  return { comps: [...comps.values()].sort((a, b) => a.ref.localeCompare(b.ref, "en", { numeric: true })), nets, pins: [...pins.values()] };
}

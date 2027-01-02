// The parts: what the parts search says of them, and how they are built. The kit has drawings of its own (circuit-drawings.mjs). For other parts
// the Node edition asks the supplier (circuit-supplier.mjs), and the browser edition has none.
// Only the engine talks to the network. Code of a model asks through here.
import { footprintOf, ownDrawing } from "./circuit-drawings.mjs";

const SEARCH = "https://jlcsearch.tscircuit.com";
const LISTS = new Set(["resistors", "capacitors"]);
const DAY = 864e5;
/** Questions to the supplier for one circuit. A board of 100 kinds of parts asks about 300, and code of a model may ask in a loop. */
export const MOST_QUESTIONS = 600;

export const NOT_HERE = "the browser edition has no drawing of it", TAKE_ANOTHER = "Take a part of the table, or one that the parts search gives with a footprint, and say what was exchanged";

/** patienceMs: how long one answer may take. It is asked for twice, and the page that waits for it has a minute for everything. */
export async function createParts({ host, online = true, pause = 150, patienceMs = 10000, fetch = (...a) => globalThis.fetch(...a) }) {
  const pack = await host.drawings(), flying = new Map(), { store, supplier } = host;
  let failures = 0;
  const stats = { asked: 0, disk: 0, network: 0, failed: 0 };

  // One question at a time, with a pause between them: many at once get the whole address refused for a while.
  let turn = Promise.resolve();
  const inTurn = (f) => { const mine = turn.then(f); turn = mine.catch(() => {}).then(() => new Promise((r) => setTimeout(r, pause))); return mine; };
  const refused = new Set(); // hosts that said no. They go on saying it for a while
  const silent = new Set(); // hosts that did not answer in time. To wait again for every part would take longer than the page lives
  async function fetchJson(url, shy) {
    const { host } = new URL(url);
    if (shy && refused.has(host)) throw Error("the supplier's drawings refuse to answer for now (403)");
    if (silent.has(host)) throw Error("no answer (timeout)");
    for (let tryNo = 0; ; tryNo++) {
      try {
        const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(patienceMs), redirect: "error" });
        if (r.status === 404) return { success: false };
        if (r.status === 403 || r.status === 429) { refused.add(host); tryNo = 9; }
        if (!r.ok) throw Error(`answered ${r.status}`);
        return await r.json();
      } catch (e) {
        if (tryNo >= 1 || failures > 3) { failures++; if (e.name === "TimeoutError") silent.add(host); throw Error(`no answer (${e.cause?.code || e.name === "TimeoutError" ? e.cause?.code || "timeout" : e.message})`); }
        await new Promise((r) => setTimeout(r, 600));
      }
    }
  }

  /** → { body, at } or throws. at = when the answer came from the supplier. shy: once this host refuses, it is not asked again. */
  async function get(url, maxAge, { shy = false } = {}) {
    try {
      const saved = JSON.parse(await store.get("answers", url));
      if (saved.url === url && Date.now() - saved.at < maxAge) { stats.disk++; return saved; }
    } catch { /* not asked before */ }
    if (!online) { stats.failed++; throw Error("the engine was told to stay offline"); }
    if (!flying.has(url)) {
      if (stats.asked++ >= MOST_QUESTIONS) throw Error("this circuit asks too many questions");
      flying.set(url, (async () => {
        const saved = { url, at: Date.now(), body: await inTurn(() => fetchJson(url, shy)) };
        await store.set("answers", url, JSON.stringify(saved)).catch(() => {}); // without it, it is asked again
        stats.network++;
        return saved;
      })());
      flying.get(url).catch(() => { stats.failed++; flying.delete(url); });
    }
    return flying.get(url);
  }

  const searchUrl = (q, limit = 10) => `${SEARCH}/api/search?${new URLSearchParams({ q: String(q).slice(0, 120), limit: String(limit), full: "true" })}`;
  const api = {
    stats,
    asks: !!supplier, // whether the supplier can be asked for a drawing that the kit does not have
    unreached: new Set(), // C numbers whose drawing the page asked for and did not get
    async search(q, limit = 10) {
      const { body, at } = await get(searchUrl(q, limit), DAY);
      return { components: Array.isArray(body?.components) ? body.components : [], at };
    },
    /** One part by its C number. → { part, at } ; part is null when the search does not know it. */
    async part(c) {
      const n = Number(String(c).replace(/^C/i, ""));
      const { components, at } = await api.search(`C${n}`);
      return { part: components.find((p) => p.lcsc === n) || null, at };
    },
    /** What to do when the factory has fewer than `need` of a part: null for a part that the code chose itself, else { other: a part of the table that does the same job and is in stock, twin }. */
    async instead(c, need) {
      const row = pack.table.get(c); if (!row) return null;
      for (const o of row.other || []) { const { part } = await api.part(o).catch(() => ({})); if (part?.stock >= need) return { other: part }; }
      return { twin: row.twin };
    },
    /** Is there a drawing for this part of the search, without asking anybody else? */
    drawn: (p) => !!ownDrawing(pack, `C${p.lcsc}`, p),
    /**
     * How a part is built: { pads: [{ n, x, y, w, h, hole }], pins: { "1": "G" }, package, joined, body, ... }, as it lies when the factory turns it by 0.
     * Ours, and else the supplier's. null when nobody has one. Throws when nobody could be asked. part: what the search says of it, if that is known.
     * body: false when only the pads and pins matter, which saves the supplier a question for its 3D model.
     */
    async drawing(c, part, { body = true } = {}) {
      if (part === undefined && !pack.parts.has(c)) part = (await api.part(c).catch(() => ({ part: null }))).part;
      const own = ownDrawing(pack, c, part); if (own) return own;
      if (!supplier) throw Error(NOT_HERE);
      const record = await supplier.recordOf(c, { ask: get }), d = record && (await supplier.drawingOf(record, { store, online, fetch, body }));
      return d && pack.unsettled.has(c) ? { ...d, unsettled: pack.unsettled.get(c) } : d;
    },
    /** The same for the page, which draws it: { own: Circuit JSON }, or the supplier's record as it came. */
    async footprint(c) {
      const own = ownDrawing(pack, c, pack.parts.has(c) ? null : (await api.part(c).catch(() => ({ part: null }))).part);
      if (own) return { own: footprintOf(own) };
      if (!supplier) throw Error(NOT_HERE);
      return supplier.recordOf(c, { ask: get });
    },
    /** Answers a request made by the page. Anything that is not a parts question is refused. */
    async answerPage(urlText) {
      const u = new URL(urlText);
      if (u.origin !== SEARCH) return null;
      const fp = /^\/footprint\/(C\d{1,10})$/.exec(u.pathname);
      if (fp) try { return (await api.footprint(fp[1])) || undefined; } catch (e) { api.unreached.add(fp[1]); throw e; }
      const list = /^\/([a-z_]+)\/list$/.exec(u.pathname)?.[1];
      if (u.pathname !== "/api/search" && !LISTS.has(list)) return null;
      if (u.search.length > 300) return null;
      return (await get(u.toString(), DAY)).body;
    },
  };
  return api;
}

const CHIP_SIZE = /(?:^|[^0-9])(0201|0402|0603|0805|1206|1210|1812|2010|2512)(?:[^0-9]|$)/;
export const chipSize = (s) => CHIP_SIZE.exec(String(s || ""))?.[1] || null;

/**
 * Lays the pads of a drawing over those on the board. ours: [{ n, x, y, w, h }] as drawn with pcbRotation 0.
 * → { fits, turn, err, limit, missing, extra, renumbered, mirrored }
 * turn = degrees the drawing has to be turned (counterclockwise) to lie on ours. That is what cpl.csv must add.
 */
export function layOver(ours, theirs) {
  const rot = (p, deg, m = 1) => { const a = (deg * Math.PI) / 180, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a)), x = p.x * m; return { x: x * c - p.y * s, y: x * s + p.y * c, w: s ? p.h : p.w, h: s ? p.w : p.h, n: p.n }; };
  const gaps = []; theirs.forEach((a, i) => theirs.slice(i + 1).forEach((b) => gaps.push(Math.hypot(a.x - b.x, a.y - b.y))));
  const limit = Math.max(0.12, Math.min(0.35, 0.15 * (gaps.length ? Math.min(...gaps.filter((g) => g > 0.05)) : 2)));
  const count = (list, n) => list.filter((p) => p.n === n).length;
  const shared = [...new Set(theirs.map((p) => p.n))].filter((n) => n && count(ours, n) === 1 && count(theirs, n) === 1);
  const bounds = (l) => ({ x: (Math.min(...l.map((p) => p.x - p.w / 2)) + Math.max(...l.map((p) => p.x + p.w / 2))) / 2, y: (Math.min(...l.map((p) => p.y - p.h / 2)) + Math.max(...l.map((p) => p.y + p.h / 2))) / 2 });
  const fit = (byNumber, mirror) => [0, 90, 180, 270].map((deg) => {
    const t = theirs.map((p) => rot(p, deg, mirror ? -1 : 1));
    let dx, dy, err = 0;
    if (byNumber) {
      const d = shared.map((n) => { const a = ours.find((p) => p.n === n), b = t.find((p) => p.n === n); return [a.x - b.x, a.y - b.y]; });
      dx = d.reduce((s, v) => s + v[0], 0) / d.length; dy = d.reduce((s, v) => s + v[1], 0) / d.length;
      err = Math.max(...d.map((v) => Math.hypot(v[0] - dx, v[1] - dy)));
    } else {
      const a = bounds(ours), b = bounds(t); dx = a.x - b.x; dy = a.y - b.y;
      err = Math.max(...t.map((p) => Math.min(...ours.map((q) => Math.hypot(q.x - p.x - dx, q.y - p.y - dy)))));
    }
    return { deg, err, shift: { x: dx, y: dy }, t: t.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) };
  }).sort((a, b) => a.err - b.err || a.deg - b.deg)[0];
  const covers = (a, b) => { const o = Math.max(0, Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2)) * Math.max(0, Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2)); return o > 0.25 * Math.min(a.w * a.h, b.w * b.h); };
  const places = fit(false, false), useNumbers = shared.length >= 2;
  const best = useNumbers ? fit(true, false) : places;
  const missing = [...new Set(best.t.filter((p) => !ours.some((q) => covers(p, q))).map((p) => p.n || "(unnumbered)"))];
  const extra = [...new Set(ours.filter((q) => !best.t.some((p) => covers(p, q))).map((p) => p.n || "(unnumbered)"))];
  const inLine = theirs.every((p) => Math.abs(p.x - theirs[0].x) < 0.05) || theirs.every((p) => Math.abs(p.y - theirs[0].y) < 0.05);
  const fits = best.err <= limit && !missing.length && !extra.length;
  return { fits, turn: best.deg, shift: best.shift, err: best.err, limit, missing, extra, byNumber: useNumbers, counts: [ours.length, theirs.length],
    renumbered: !fits && places.err <= limit && ours.length === theirs.length, mirrored: !fits && !inLine && useNumbers && ours.length === theirs.length && fit(true, true).err <= limit };
}

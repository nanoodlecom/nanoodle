// The workflow as "Describe changes" shows it to the planner: one statement per line, each naming its node.
//   node n5 image
//   n5.size = "1024x1024"
//   n5.prompt <- n4.text
// In pretty-printed JSON the same lines come back for every card, so an edit can fit several of them. Here a line fits
// one place only, and the reply is applied by key: line numbers, context and old values are never used to find it.
// Old values and context only show that a reply is mistaken, like one that takes n5's prompt off n6.
// Anything that would take a guess is refused with a reason, which goes back to the planner.
const TOKEN = '("(?:[^"\\\\]|\\\\.)*"|[\\w-]+)', END = '\\s*(?:[,;]\\s*)?$';   // names with spaces or dots are quoted
const PORT = TOKEN + '\\.' + TOKEN;
const PLUG = TOKEN + '\\.("(?:[^"\\\\]|\\\\.)*"|[\\w-]+(?:\\.[\\w-]+)*)';   // an end of a wire. An output of Split text can be a path: n4.scenes.0.prompt. A wire can also fill an option of the model: n5.modelOpts.quality
const NODE = new RegExp('^\\s*node\\s+' + TOKEN + '\\s+' + TOKEN + END);
const WIRE = new RegExp('^\\s*' + PLUG + '\\s*(<-|->)\\s*' + PLUG + END);
const FIELD = new RegExp('^\\s*' + PORT + '\\s*=\\s*([^]*)$');
const PLUG_ONLY = new RegExp('^' + PLUG + END);
// What may not follow a value on its line: a second statement, or a comment.
const MORE = '(?:#|//|node\\s+' + TOKEN + '\\s+' + TOKEN + '|' + PORT + '\\s*=|' + PLUG + '\\s*(?:<-|->))';
const MORE_QUOTED = new RegExp('(?:^|[^\\\\])"\\s*(?:[,;]\\s*)?' + MORE), MORE_BARE = new RegExp('[,;\\s]' + MORE);
const TAIL = /^(?:[^"\\]|\\.)*"\s*(?:[,;]\s*)?$/;   // the last row of a string broken over several rows

const word = (s) => /^[\w-]+$/.test(s) ? s : JSON.stringify(String(s));
const unword = (s) => s[0] === '"' ? JSON.parse(s) : s;
// "n4.scenes.0.prompt" as id and port. Both can have dots, so the longest id there is decides.
const cut = (end, ids) => {
  let at = -1;
  for (let i = end.indexOf('.'); i >= 0; i = end.indexOf('.', i + 1)) if (at < 0 || ids.has(end.slice(0, i))) at = i;
  return [end.slice(0, at), end.slice(at + 1)];
};
const fail = (why) => { throw new Error(why); };

/** What the planner is told about the file. Keep it in step with the reader below. */
export const guide = (file) => String.raw`The workflow lives in ${file}, a SIMPLIFIED view of the graph with one statement per line:
  node n5 image              a node: its id, then its type
  n5.size = "1024x1024"      one field of node n5. The value is JSON on ONE line: write a line break as \n and a quote as \"
  n5.prompt <- n4.text       a wire INTO the prompt port of n5 FROM the text port of n4. An input port holds one wire,
                             and a wire wins over a field of the same name. Only the two sides of a branching decide can
                             meet in one input: one wire from a step behind its yes, one from a step behind its no
                             A port can have dots, like n4.scenes.0.prompt. One with spaces goes in quotes: n4."big title"
Every line starts with the id of the node it belongs to. There are no braces, no indentation and no commas between lines.
- To change a field or a wire, remove its line and add the new one.
- To add a node, add its node line, then its fields and its incoming wires, at the end of the file.
- To remove a node, remove its node line, its fields, and every wire into it or out of it.
`;

/** { nodes:[{ id, type, fields }], links:[{ from:"n4.text", to:"n5.prompt" }] } as text. */
export function toLines(graph) {
  const out = [], ids = new Set(graph.nodes.map((n) => n.id));
  const plug = (end) => { const [id, port] = cut(end, ids); return word(id) + '.' + (/^[\w-]+(?:\.[\w-]+)*$/.test(port) ? port : JSON.stringify(port)); };
  for (const n of graph.nodes) {
    out.push(`node ${word(n.id)} ${word(n.type)}`);
    for (const [k, v] of Object.entries(n.fields || {})) out.push(`${word(n.id)}.${word(k)} = ${JSON.stringify(v)}`);
    for (const l of graph.links) if (cut(l.to, ids)[0] === n.id) out.push(`${plug(l.to)} <- ${plug(l.from)}`);
  }
  return out.join('\n') + '\n';
}

const trimmed = (text) => text.trim().replace(/[,;]$/, '').trimEnd();
// undefined = not one whole value, like a string that goes on in the next row
function readValue(text) {
  const bare = trimmed(text);
  for (const s of [text, bare]) try { return JSON.parse(s); } catch { /* not strict JSON */ }
  if (/^"[^]*"$/.test(bare) && bare.length > 1 && !MORE_QUOTED.test(bare)) try { return JSON.parse('"' + bare.slice(1, -1).replace(/\\.|"/g, (m) => m === '"' ? '\\"' : m) + '"'); } catch { return undefined; }
  return !bare || /^["'[{]/.test(bare) || MORE_BARE.test(bare) ? undefined : bare;
}
const same = (a, b) => typeof a === 'object' || typeof b === 'object' ? JSON.stringify(a) === JSON.stringify(b) : String(a) === String(b);

// known = the ids of the nodes. "n3.prompt = n4.text" can only mean a wire, so it is read as one.
function readStatement(row, known) {
  let m = NODE.exec(row);
  if (m) return { kind: 'node', id: unword(m[1]), type: unword(m[2]), key: 'node ' + unword(m[1]), name: unword(m[1]) };
  const wire = (to, from) => ({ kind: 'wire', id: to[0], to: to.join('.'), from: from.join('.'), key: 'wire ' + to.join('.'), name: to.join('.') });
  m = WIRE.exec(row);
  if (m) { const a = [unword(m[1]), unword(m[2])], b = [unword(m[4]), unword(m[5])]; return m[3] === '<-' ? wire(a, b) : wire(b, a); }
  m = FIELD.exec(row);
  if (!m) return null;
  const id = unword(m[1]), field = unword(m[2]), port = isNaN(trimmed(m[3])) && PLUG_ONLY.exec(m[3].trim()), from = port && unword(port[1]);
  if (port && (known.has(from) || /^n\d+$/.test(from))) return wire([id, field], [from, unword(port[2])]);
  return { kind: 'field', id, field, value: readValue(m[3]), raw: m[3], key: `field ${id}.${field}`, name: `${id}.${field}` };
}

// The statements in the rows with one marker; null ends a run of them. A string broken over several rows is joined again.
// was = the fields before the change, given for the removed rows. An old value that cannot be read ends at the next statement.
function readRows(rows, known, was) {
  const out = [];
  let open = null;
  const close = () => { if (open && !was) fail(`the new value of ${open.name} is cut off, or is not JSON on one line with nothing after it`); open = null; };
  for (const row of rows) {
    if (row === null) { close(); continue; }
    const s = readStatement(row, known);
    if (open) {
      const text = !s || (s.kind !== 'node' && !known.has(s.id)) || (was && String(was.get(open.id)?.get(open.field)).includes(row.trim()));
      if (!text) close();
      else {
        open.rows?.push(row);
        if (open.rows && TAIL.test(row)) try { open.value = JSON.parse(trimmed(open.rows.join('\\n'))); open = null; } catch { open.rows = null; }   // no later row can mend it
        continue;
      }
    }
    if (!row.trim()) continue;
    if (!s) fail(`this line cannot be read: ${row.trim().slice(0, 80)}`);
    if (s.kind === 'field' && s.value === undefined) { open = s; s.rows = [s.raw]; }
    out.push(s);
  }
  close();
  return out;
}

/** Whether a patch edits the JSON the planner used to be shown. */
export const isJson = (patch) => /^[-+]\s*(?:"[^"]*"\s*:|[{}[\]]+,?\s*$)/m.test(patch);

/** The graph with a unified diff of toLines(graph) applied. Throws, with the reason, when the diff is not clear.
 *  A new wire takes the place of the one in its input. With both = true they all stay, for the caller to sort out. */
export function applyLinesDiff(graph, patch, both = false) {
  const minus = [], plus = [], context = [];
  for (const line of patch.split(/\r?\n/)) {
    const mark = /^(?:--- |\+\+\+ )/.test(line) ? '@' : line[0], text = line.slice(1);
    minus.push(mark === '-' ? text : null);
    plus.push(mark === '+' ? text : null);
    if (mark && !'-+@\\'.includes(mark)) context.push(line);
  }
  const nodes = new Map(graph.nodes.map((n) => [n.id, { id: n.id, type: n.type, fields: new Map(Object.entries(n.fields || {})) }]));
  const was = new Map(graph.nodes.map((n) => [n.id, new Map(Object.entries(n.fields || {}))]));
  const known = new Set([...nodes.keys(), ...plus.map((row) => row && NODE.exec(row)).filter(Boolean).map((m) => unword(m[1]))]);
  const removed = readRows(minus, known, was), added = readRows(plus, known);
  if (!removed.length && !added.length) fail('it held no change');
  if (/^\+\+\+ \/dev\/null/m.test(patch)) fail('it deletes the whole file');
  let wires = graph.links.map((l) => ({ from: l.from, to: l.to }));
  const need = (s) => nodes.get(s.id) || fail(`there is no node ${s.id}`);
  const seen = new Map();
  for (const s of added) {
    if (both && s.kind === 'wire') continue;
    const v = JSON.stringify([s.type, s.from, s.value]);
    if (seen.has(s.key) && seen.get(s.key) !== v) fail(`it gives two different new values for ${s.name}`);
    seen.set(s.key, v);
  }
  // A new line without its "+" would leave only the removal.
  const lost = new Set(removed.map((s) => s.name));
  for (const s of added) lost.delete(s.name);
  if (lost.size) for (const row of context) {
    const s = readStatement(row, known);
    if (!s || !lost.has(s.name)) continue;
    const old = s.kind === 'node' ? nodes.get(s.id)?.type === s.type : s.kind === 'wire' ? wires.some((l) => l.to === s.to && l.from === s.from) : same(was.get(s.id)?.get(s.field), s.value);
    if (!old) fail(`${s.name} is removed, and its new line has no "+" in front: ${row.trim().slice(0, 80)}`);
  }
  const gone = new Set(), done = new Set(), going = new Set(removed.filter((s) => s.kind === 'node').map((s) => s.id));
  for (const s of removed) {
    const n = need(s), mine = was.get(s.id);
    if (s.kind === 'field' && !(mine.has(s.field) && same(mine.get(s.field), s.value))) {   // an old value quoted wrongly does no harm, one of another node does
      const others = graph.nodes.filter((o) => was.get(o.id).has(s.field) && same(was.get(o.id).get(s.field), s.value)).map((o) => `${o.id}.${s.field}`);
      if (others.length) fail(`the value it removes from ${s.name} is not there but in ${others.join(', ')}`);
      if (!mine.has(s.field) && !going.has(s.id)) fail(`${s.id} has no field ${s.field} to remove`);
    }
    const once = s.key + ' ' + s.from;
    if (done.has(once)) continue;   // the same hunk twice
    done.add(once);
    if (s.kind === 'node') { if (s.type !== n.type) fail(`node ${s.id} is of type ${n.type}, not ${s.type}`); gone.add(s.id); }
    else if (s.kind === 'field') n.fields.delete(s.field);
    else {
      const left = wires.filter((l) => l.to !== s.to || l.from !== s.from);
      if (left.length === wires.length) fail(`there is no wire ${s.to} <- ${s.from}`);
      wires = left;
    }
  }
  const fresh = new Set();
  for (const s of added) if (s.kind === 'node') {
    if (!nodes.has(s.id)) nodes.set(s.id, { id: s.id, type: s.type, fields: new Map() });
    else if (gone.delete(s.id)) nodes.get(s.id).type = s.type;
    else if (!fresh.has(s.id)) fail(`node id ${s.id} is already taken`);
    fresh.add(s.id);
  }
  for (const id of gone) {   // a removed node takes its fields and wires along, also those the reply forgot
    nodes.delete(id);
    wires = wires.filter((l) => cut(l.to, known)[0] !== id && cut(l.from, known)[0] !== id);
  }
  for (const s of added) {
    if (s.kind === 'node') continue;
    const n = need(s);
    if (s.kind === 'wire') { wires = wires.filter((l) => l.to !== s.to || (both && l.from !== s.from)).concat({ from: s.from, to: s.to }); continue; }   // an input holds one wire, as on the canvas
    const old = was.get(s.id)?.get(s.field);   // a number written where text was stays text
    n.fields.set(s.field, typeof old === 'string' && /^(?:number|boolean)$/.test(typeof s.value) ? String(s.value) : s.value);
  }
  return { nodes: [...nodes.values()].map((n) => ({ id: n.id, type: n.type, fields: Object.fromEntries(n.fields) })), links: wires };
}

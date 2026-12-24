// The workflow as "Describe changes" shows it to the planner: one statement per line, each naming its node.
//   node n5 image
//   n5.size = "1024x1024"
//   n5.prompt <- n4.text
// In pretty-printed JSON the same lines come back for every card, so an edit can fit several of them. Here a line fits
// one place only, and the reply is applied by key: line numbers, context and old values are never used to find it.
// Anything that would take a guess is refused with a reason, which goes back to the planner.
const TOKEN = '("(?:[^"\\\\]|\\\\.)*"|[\\w-]+)', END = '\\s*[,;]?\\s*$';   // names with spaces or dots are quoted
const NODE = new RegExp('^\\s*node\\s+' + TOKEN + '\\s+' + TOKEN + END);
const WIRE = new RegExp('^\\s*' + TOKEN + '\\.' + TOKEN + '\\s*(<-|->)\\s*' + TOKEN + '\\.' + TOKEN + END);
const FIELD = new RegExp('^\\s*' + TOKEN + '\\.' + TOKEN + '\\s*[=:]\\s*([^]*)$');

const word = (s) => /^[\w-]+$/.test(s) ? s : JSON.stringify(String(s));
const unword = (s) => s[0] === '"' ? JSON.parse(s) : s;
const cut = (end) => { const i = end.lastIndexOf('.'); return [end.slice(0, i), end.slice(i + 1)]; };   // a port has no dot, an id may
const wordEnd = (end) => cut(end).map(word).join('.');
const fail = (why) => { throw new Error(why); };

/** What the planner is told about the file. Keep it in step with the reader below. */
export const guide = (file) => String.raw`The workflow lives in ${file}, a SIMPLIFIED view of the graph with one statement per line:
  node n5 image              a node: its id, then its type
  n5.size = "1024x1024"      one field of node n5. The value is JSON on ONE line: write a line break as \n and a quote as \"
  n5.prompt <- n4.text       a wire INTO the prompt port of n5 FROM the text port of n4. An input port holds one wire
Every line starts with the id of the node it belongs to. There are no braces, no indentation and no commas between lines.
- To change a field or a wire, remove its line and add the new one.
- To add a node, add its node line, then its fields and its incoming wires, at the end of the file.
- To remove a node, remove its node line, its fields, and every wire into it or out of it.
`;

/** { nodes:[{ id, type, fields }], links:[{ from:"n4.text", to:"n5.prompt" }] } as text. */
export function toLines(graph) {
  const out = [];
  for (const n of graph.nodes) {
    out.push(`node ${word(n.id)} ${word(n.type)}`);
    for (const [k, v] of Object.entries(n.fields || {})) out.push(`${word(n.id)}.${word(k)} = ${JSON.stringify(v)}`);
    for (const l of graph.links) if (cut(l.to)[0] === n.id) out.push(`${wordEnd(l.to)} <- ${wordEnd(l.from)}`);
  }
  return out.join('\n') + '\n';
}

// undefined = not a whole value, like a string that goes on in the next row
function readValue(text) {
  const v = text.trim(), bare = v.replace(/\s*[,;]$/, '');
  for (const s of [v, bare]) try { return JSON.parse(s); } catch { /* not strict JSON */ }
  if (/^".*"$/.test(bare)) try { return JSON.parse('"' + bare.slice(1, -1).replace(/\\.|"/g, (m) => m === '"' ? '\\"' : m) + '"'); } catch { return undefined; }
  return !bare || /^["'[{]/.test(bare) ? undefined : bare;
}

function readStatement(row) {
  let m = NODE.exec(row);
  if (m) return { kind: 'node', id: unword(m[1]), type: unword(m[2]), key: 'node ' + unword(m[1]) };
  m = WIRE.exec(row);
  if (m) {
    const a = [unword(m[1]), unword(m[2])], b = [unword(m[4]), unword(m[5])], [to, from] = m[3] === '<-' ? [a, b] : [b, a];
    return { kind: 'wire', id: to[0], to: to.join('.'), from: from.join('.'), key: 'wire ' + to.join('.') };
  }
  m = FIELD.exec(row);
  if (m) { const id = unword(m[1]), field = unword(m[2]); return { kind: 'field', id, field, raw: m[3], key: `field ${id}.${field}` }; }
  return null;
}

// The statements in the rows with one marker; null ends a run of them. A string broken over several rows is joined again.
function readRows(rows, isNew) {
  const out = [];
  let open = null;
  const close = () => { if (open && isNew) fail(`the new value of ${open.id}.${open.field} is cut off`); open = null; };
  for (const row of rows) {
    if (row === null) { close(); continue; }
    if (open) {
      open.raw += '\n' + row;
      try { open.value = JSON.parse(open.raw.trim().replace(/[,;]$/, '').replace(/\n/g, '\\n')); open = null; } catch { /* goes on */ }
      continue;
    }
    if (!row.trim()) continue;
    const s = readStatement(row) || fail(`this line cannot be read: ${row.trim().slice(0, 80)}`);
    if (s.kind === 'field') { s.value = readValue(s.raw); if (s.value === undefined) open = s; }
    out.push(s);
  }
  close();
  return out;
}

/** Whether a patch edits the JSON the planner used to be shown. */
export const isJson = (patch) => /^[-+]\s*(?:"[^"]*"\s*:|[{}[\]]+,?\s*$)/m.test(patch);

/** The graph with a unified diff of toLines(graph) applied. Throws, with the reason, when the diff is not clear. */
export function applyLinesDiff(graph, patch) {
  const minus = [], plus = [];
  for (const line of patch.split(/\r?\n/)) {
    const mark = /^(?:--- |\+\+\+ )/.test(line) ? '' : line[0], text = line.slice(1);
    minus.push(mark === '-' ? text : null);
    plus.push(mark === '+' ? text : null);
  }
  const removed = readRows(minus, false), added = readRows(plus, true);
  if (!removed.length && !added.length) fail('it held no change');
  if (/^\+\+\+ \/dev\/null/m.test(patch)) fail('it deletes the whole file');
  const nodes = new Map(graph.nodes.map((n) => [n.id, { id: n.id, type: n.type, fields: new Map(Object.entries(n.fields || {})) }]));
  const was = new Map(graph.nodes.map((n) => [n.id, n.fields || {}]));
  let wires = graph.links.map((l) => ({ from: l.from, to: l.to }));
  const need = (s) => nodes.get(s.id) || fail(`there is no node ${s.id}`);
  const seen = new Map();
  for (const s of added) {
    const v = JSON.stringify([s.type, s.from, s.value]);
    if (seen.has(s.key) && seen.get(s.key) !== v) fail(`it gives two different new values for ${s.key.replace(/^\w+ /, '')}`);
    seen.set(s.key, v);
  }
  const gone = new Set(), done = new Set();
  for (const s of removed) {
    const once = s.key + ' ' + s.from;
    if (done.has(once)) continue;   // the same hunk twice
    done.add(once);
    const n = need(s);
    if (s.kind === 'node') gone.add(s.id);
    else if (s.kind === 'field') n.fields.delete(s.field);   // by name: an old value quoted wrongly does no harm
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
    wires = wires.filter((l) => cut(l.to)[0] !== id && cut(l.from)[0] !== id);
  }
  for (const s of added) {
    if (s.kind === 'node') continue;
    const n = need(s);
    if (s.kind === 'wire') { wires = wires.filter((l) => l.to !== s.to).concat({ from: s.from, to: s.to }); continue; }   // an input holds one wire, as on the canvas
    const old = was.get(s.id)?.[s.field];   // a number written where text was stays text
    n.fields.set(s.field, typeof old === 'string' && /^(?:number|boolean)$/.test(typeof s.value) ? String(s.value) : s.value);
  }
  return { nodes: [...nodes.values()].map((n) => ({ id: n.id, type: n.type, fields: Object.fromEntries(n.fields) })), links: wires };
}

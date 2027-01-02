import { DriftIndex, applyPatchToFile, parsePatchHunks, rowCheck } from './applydiff.js';
import { splitLines, splitLinesKeepEnds, stripBadOutput } from './text.js';

const RADIUS = 60;
const anchorKey = line => line.trim().replaceAll("'", '"');
const withoutEnding = (line) => line.replace(/(?:\r\n|\r|\n)$/, '');
const MARKER = '\\ No newline at end of file';

/**
 * Whether the last line of this hunk loses its line break. If the last old row is
 * marked in a terminated file, that is a mistake and does not ask for it. But a
 * diff repeats a row only to change the line break.
 * @param {string} hunk
 * @param {boolean} terminated whether the file ends with a line break
 */
function endsUnterminated(hunk, terminated) {
  const rows = hunk.split('\n');
  const marked = rows.at(-1) === MARKER;
  if (!terminated) return marked || !rows.includes(MARKER);
  const added = i => rows[i].startsWith('+') || (rows[i] === MARKER && rows[i - 1].startsWith('+'));
  const old = rows.filter((_, i) => !added(i));
  return marked && (old.at(-1) !== MARKER || old.at(-2) === '-' + rows.at(-2).slice(1));
}

// Every recognizable old-side line must agree on the same offset. A stale
// header, a repeated block or contradictory anchors cannot select a site.
function locate(ops, positions, lines, keys) {
  const old = ops.filter(op => op.kind !== 'add');
  let candidates;
  for (const [offset, op] of old.entries()) {
    const key = anchorKey(op.text);
    if (!/[\p{L}\p{N}_]/u.test(key) || !positions.has(key)) continue;
    candidates = candidates ? candidates.filter(start => keys[start + offset] === key)
      : positions.get(key).map(index => index - offset).filter(start => start >= 0 && start + old.length <= lines.length);
    if (!candidates.length) return null;
  }
  if (candidates?.length !== 1) return null;
  const [start] = candidates;
  // An anchor beside a deletion can survive while the target moves away.
  // A fuzzy deletion must resemble that row, or be bracketed by exact rows.
  for (const [i, op] of old.entries()) {
    if (op.kind !== 'del' || anchorKey(op.text) === anchorKey(lines[start + i])) continue;
    if (i === 0 || i + 1 === old.length
        || old[i - 1].text !== lines[start + i - 1]
        || old[i + 1].text !== lines[start + i + 1]) return null;
  }
  return { start, end: start + old.length };
}

// `^` would also match after a CR, which is part of a row in a patch with LF endings.
function planWindows(raw, patch) {
  if (/(?<![^\n])[ \t]+@@/.test(patch)) return null;
  const lines = raw.map(withoutEnding);
  const positions = new Map();
  const keys = raw.map(anchorKey);
  keys.forEach((key, i) => {
    if (!positions.has(key)) positions.set(key, []);
    positions.get(key).push(i);
  });
  const windows = [], index = new DriftIndex(lines, false);
  let cursor = 0;
  for (const hunk of patch.split(/(?<![^\n])(?=@@)/).filter(part => part.startsWith('@@'))) {
    // Joined patches for the same path can contain fresh file headers.
    if (/(?<![^\n])(?:diff --git |--- [^\n]*\n\+\+\+ )/.test(hunk)) return null;
    const parsed = parsePatchHunks(hunk);
    if (parsed?.length !== 1) return null;
    const { ops } = parsed[0];
    const span = locate(ops, positions, lines, keys);
    if (!span || span.start < cursor) return null;
    if (ops.some(op => op.kind === 'context' && /^(?:\.{2,4}|…)$/.test(op.text.trim()))) return null;
    cursor = span.end;
    const left = Math.max(0, span.start - RADIUS);
    const right = Math.min(raw.length, span.end + RADIUS);
    const [header, ...body] = splitLines(hunk);
    const section = header.match(/^@@.*?@@(.*)$/)?.[1] || '';
    const row = span.start - left + 1;
    const newCount = ops.filter(op => op.kind !== 'del').length;
    const localPatch = [`@@ -${row},${span.end - span.start} +${row},${newCount} @@${section}`, ...body].join('\n');
    windows.push({ ...span, left, right, ops, localPatch, allows: rowCheck(ops, index) });
  }
  return windows.length ? windows : null;
}

// Check the entire returned region, including its padding. Take unchanged
// lines from the original bytes so mixed line endings survive the splice.
function replacement(raw, win, response) {
  const lines = splitLines(response);
  const { left, right, start, end, ops, allows } = win;
  const addedCount = ops.filter(op => op.kind === 'add').length;
  const contextCount = ops.filter(op => op.kind === 'context').length;
  if (lines.length !== start - left + contextCount + addedCount + right - end) return null;
  let i = 0;
  for (let pos = left; pos < start; pos++) {
    if (lines[i++] !== withoutEnding(raw[pos])) return null;
  }
  let pos = start, run = start;
  const result = [];
  for (const [k, op] of ops.entries()) {
    if (op.kind === 'context') run = pos + 1;
    if (op.kind === 'add') {
      const added = lines[i++];
      if (!allows(k, added, run, anchorKey)) return null;
      const neighbor = raw[Math.max(start, pos - 1)];
      const ending = neighbor.match(/(?:\r\n|\r|\n)$/)?.[0]
        ?? raw[pos - 2]?.match(/(?:\r\n|\r|\n)$/)?.[0] ?? '\n';
      if (result.length && !/[\r\n]$/.test(result[result.length - 1])) result[result.length - 1] += ending;
      result.push(added + ending);
    } else {
      if (op.kind === 'context') {
        if (lines[i++] !== withoutEnding(raw[pos])) return null;
        result.push(raw[pos]);
      }
      pos++;
    }
  }
  for (let p = end; p < right; p++) {
    if (lines[i++] !== withoutEnding(raw[p])) return null;
  }
  if (end === raw.length && result.length && ops[ops.length - 1].kind === 'add'
      && endsUnterminated(win.localPatch, /[\r\n]$/.test(raw[end - 1]))) {
    result[result.length - 1] = withoutEnding(result[result.length - 1]);
  }
  return result.join('');
}

/**
 * Resolve every location against the immutable original before making a call.
 * A null result means the located reply failed validation.
 * @param {string} original
 * @param {string} patch
 * @param {(source: string, diff: string, windowed: boolean) => Promise<string>} repair
 * @returns {Promise<string | null>}
 */
export async function repairWithWindows(original, patch, repair) {
  const raw = splitLinesKeepEnds(original);
  const windows = planWindows(raw, patch);
  if (!windows || (windows.length === 1 && windows[0].left === 0 && windows[0].right === raw.length)) {
    return stripBadOutput(await repair(original, patch, false), original);
  }
  let cursor = 0;
  const pieces = [];
  for (const win of windows) {
    const region = raw.slice(win.left, win.right).join('');
    const clean = windows.length > 1 ? applyPatchToFile(region, win.localPatch) : null;
    const updated = clean ?? await repair(region, win.localPatch, true);
    let edit = replacement(raw, win, updated);
    if (edit === null && clean === null) {
      // A fenced block may itself be part of the document. Only unwrap a
      // reply after testing it verbatim against the source.
      const unwrapped = stripBadOutput(updated, region);
      if (unwrapped !== updated) edit = replacement(raw, win, unwrapped);
    }
    if (edit === null) return null;
    pieces.push(raw.slice(cursor, win.start).join(''), edit);
    cursor = win.end;
  }
  return pieces.join('') + raw.slice(cursor).join('');
}

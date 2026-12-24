/** Match against one immutable section input. Never use header proximity as evidence. */
const prose = /^[ \t]*\/\/ [A-Za-z][A-Za-z0-9 .,!?'-]{0,199}$/;
const directive = /\/\/ (?:go|build|pragma|region|endregion|fmt|lint|nolint|eslint|prettier|nolintnextline|noinspection|nosonar|cspell|swiftlint|biome|deno|clang|rustfmt|sourceMappingURL|sourceURL|ts|noqa|istanbul|coverage|c8|fallthrough)\b/i;
const multiline = /\x60|\/\*|\*\/|"""|'''|\\[ \t]*\r?$|<<|R"|@"/m;

/** @param {string} path */
export function safePath(path) {
  return !/^[A-Za-z]:|[\\\x00-\x1f\x7f]/.test(path)
    && path.split('/').every(part => !['', '.', '..'].includes(part));
}

function comment(line) {
  if (!prose.test(line) || directive.test(line)) return false;
  const body = line.trim().slice(3);
  return /[.!?]$/.test(body) || (body.includes(' ') && !body.includes(' - '));
}

function plainSource(source, lines) {
  if (multiline.test(source)) return false;
  return lines.every(line => line.trimStart().startsWith('//')
    || (!(line.match(/"/g)?.length % 2) && !(line.match(/'/g)?.length % 2)));
}

function spans(lines, ops, unterminated, comments) {
  const old = ops.filter(op => op.kind !== 'add');
  if (!old.length) return [];
  const allowGap = comments && old.length >= 4 && ops[0].kind === 'context'
    && ops.at(-1).kind === 'context' && old.some(op => op.kind === 'del');
  const hits = [];
  for (let start = 0; start + old.length <= lines.length; start++) {
    if (lines[start] !== old[0].text) continue;
    let pos = start, insert, valid = true;
    const gap = [];
    for (const [i, op] of ops.entries()) {
      if (op.kind === 'add') continue;
      if (allowGap && !gap.length && i && ops[i - 1].kind === 'context'
          && pos >= start + 2 && start + old.length - pos >= 2) {
        while (pos < lines.length && lines[pos] !== op.text && gap.length < 3
               && comment(lines[pos])) {
          insert = i;
          gap.push({ kind: 'context', text: lines[pos++] });
        }
      }
      if (lines[pos] !== op.text || (op.noNewline && !(unterminated && pos + 1 === lines.length))) {
        valid = false;
        break;
      }
      pos++;
    }
    if (!valid || (ops.some(op => op.noNewline && op.kind !== 'del') && pos !== lines.length)) continue;
    let aligned = ops;
    if (gap.length) {
      const anchor = op => op.kind !== 'add' && /[A-Za-z0-9]/.test(op.text);
      if (!ops.slice(0, insert).some(anchor) || !ops.slice(insert).some(anchor)) continue;
      aligned = [...ops.slice(0, insert), ...gap, ...ops.slice(insert)];
    }
    hits.push({ start, end: pos, ops: aligned });
    if (hits.length === 2) break;
  }
  return hits;
}

// Votes locate a diagnostic only. They can never authorize an edit.
function explain(lines, old, record) {
  const offsets = new Map();
  for (const [i, { text }] of old.entries()) {
    if (!text.trim()) continue;
    const hits = [];
    let at = 0;
    while ((at = lines.indexOf(text, at)) !== -1 && hits.length <= 32) hits.push(at++);
    if (hits.length > 32) continue;
    for (const pos of hits) {
      const start = pos - i;
      if (start >= 0 && start + old.length <= lines.length) {
        offsets.set(start, (offsets.get(start) ?? 0) + 1);
      }
    }
  }
  let best = 0;
  for (const score of offsets.values()) best = Math.max(best, score);
  const starts = [...offsets.keys()].filter(i => offsets.get(i) === best).sort((a, b) => a - b);
  record.candidates = starts.slice(0, 4).map(i => [i + 1, old.length]);
  if (starts.length !== 1) {
    record.reason = starts.length ? 'ambiguous_match' : 'no_anchor';
    return;
  }
  const start = starts[0];
  const index = old.findIndex((op, i) => op.text !== lines[start + i]);
  if (index === -1) {
    record.reason = 'newline_mismatch';
  } else {
    const expected = [...old[index].text], actual = [...lines[start + index]];
    let column = 0;
    while (expected[column] === actual[column]) column++;
    record.source_line = start + index + 1;
    record.column = column + 1;
    record.reason = old[index].kind === 'del' ? 'deletion_mismatch' : 'context_mismatch';
  }
  return { start, end: start + old.length };
}

/** @typedef {{ kind: string, text: string, noNewline?: boolean }} Operation */
/** @typedef {{ hint: number, ops: Operation[], ranges: number[][] | null }} Hunk */
/**
 * @typedef {{
 *   path: string, section: number, hunk: number, ranges: number[][] | null,
 *   status: string, method: string | null, reason: string | null, candidates: number[][],
 *   counts: number[], source?: number[], staged?: number[], source_line?: number, column?: number
 * }} HunkDecision
 */
/**
 * A plan stages independently matched hunks. Without a plan the smart
 * caller gets all hunks or a refusal, never a partial replacement.
 * @param {string} source
 * @param {string[]} lines
 * @param {Hunk[]} hunks
 * @param {boolean} unterminated
 * @param {boolean} literal
 * @param {{path: string, section: number, blocked: boolean, hunks: HunkDecision[]}} [plan]
 * @returns {Hunk[] | null}
 */
export function anchorHunks(source, lines, hunks, unterminated, literal, plan) {
  const comments = !literal && plainSource(source, lines);
  let cursor = 0, shift = 0, missing = false;
  const checked = [];
  if (!hunks.length) return null;
  for (const [number, { ops, ranges }] of hunks.entries()) {
    const old = ops.filter(o => o.kind !== 'add');
    const next = ops.filter(o => o.kind !== 'del');
    if (!ops.some(o => o.kind !== 'context') || !old.length
        || [old, next].some(side => side.slice(0, -1).some(o => o.noNewline))) {
      throw new SyntaxError('Invalid anchored hunk');
    }
    /** @type {HunkDecision} */
    const record = {
      path: plan?.path, section: plan?.section, hunk: number + 1, ranges: ranges ?? null,
      status: 'pending', method: null, reason: null, candidates: [], counts: [old.length, next.length],
    };
    plan?.hunks.push(record);
    if (plan?.blocked) {
      record.status = 'blocked';
      record.reason = 'prior_section';
      continue;
    }
    const hits = spans(lines, ops, unterminated, comments);
    let post = [];
    if ([ops[0], ops.at(-1)].every(o => o.kind === 'context' && o.text.trim())
        && (next.some(o => o.kind === 'add' && o.text.trim()) || !ops.some(o => o.kind === 'add'))
        && (old.length !== next.length || old.some((o, i) => o.text !== next[i].text
          || !!o.noNewline !== !!next[i].noNewline))) {
      post = spans(lines, next.map(o => ({ ...o, kind: 'context' })), unterminated, false);
    }
    record.candidates = [...hits, ...post].map(({ start, end }) => [start + 1, end - start]);
    if (record.candidates.length > 1) {
      if (!plan) throw new SyntaxError('Ambiguous hunk');
      record.reason = 'ambiguous_match';
      continue;
    }
    let match = hits[0] ?? post[0];
    if (!hits.length && !post.length) {
      // Matching only changed lines must not bypass a refused gap. A loose
      // subsequence can veto a smart match, never authorize an edit.
      let from = 0, gap = false;
      for (const [index, op] of old.entries()) {
        const pos = lines.indexOf(op.text, from);
        if (pos < 0) { gap = false; break; }
        if (index && pos > from) gap = true;
        from = pos + 1;
      }
      const estimate = explain(lines, old, record);
      if (record.reason !== 'newline_mismatch' && gap) record.reason = 'unverified_gap';
      if (!plan) {
        if (gap || record.reason === 'newline_mismatch') throw new SyntaxError('Unverified gap or EOF marker');
        missing = true;
      }
      if (!estimate) continue;
      match = { ...estimate, ops };
    }
    if (match.start < cursor) {
      if (!plan) throw new SyntaxError('Crossed or overlapping hunks');
      record.status = 'blocked';
      record.reason = 'overlapping_hunk';
    }
    cursor = Math.max(cursor, match.end);
    if (record.status === 'blocked') continue;
    const length = match.end - match.start;
    record.staged = [match.start + shift + 1, length];
    if (record.reason) continue;
    record.source = [match.start + 1, length];
    if (post.length) {
      record.method = 'postimage';
      record.status = 'satisfied';
    } else {
      record.method = match.ops === ops ? 'exact' : 'comment_gap';
      record.status = 'matched';
      record.counts = [length, next.length + length - old.length];
      record.staged[1] = record.counts[1];
      shift += record.counts[1] - length;
      checked.push({ hint: match.start, ops: match.ops, ranges });
    }
  }
  return missing ? null : checked;
}

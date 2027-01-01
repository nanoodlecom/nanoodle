/** Match against one immutable section input. Never use header proximity as evidence. */
import { LineIndex, blockSites, worthIndexing } from './line-index.js';
import { PatchError, trim, trimStart } from './patch-syntax.js';

const prose = /^[ \t]*\/\/ [A-Za-z][A-Za-z0-9 .,!?'-]{0,199}$/;
const directive = /\/\/ (?:go|build|pragma|region|endregion|fmt|lint|nolint|eslint|prettier|nolintnextline|noinspection|nosonar|cspell|swiftlint|biome|deno|clang|rustfmt|sourceMappingURL|sourceURL|ts|noqa|istanbul|coverage|c8|fallthrough)\b/i;
const multiline = /\x60|\/\*|\*\/|"""|'''|<<|R"|@"/;
const continuation = /\\[ \t]*$/;

function comment(line) {
  if (!prose.test(line) || directive.test(line)) return false;
  const body = trim(line).slice(3);
  return /[.!?]$/.test(body) || (body.includes(' ') && !body.includes(' - '));
}

function plainSource(source, lines) {
  if (multiline.test(source) || lines.some(line => continuation.test(line))) return false;
  return lines.every(line => trimStart(line).startsWith('//')
    || (!(line.match(/"/g)?.length % 2) && !(line.match(/'/g)?.length % 2)));
}

function* occurrences(lines, text) {
  for (let at = -1; (at = lines.indexOf(text, at + 1)) >= 0;) yield at;
}

/** `comments` tells whether the source allows comment gaps, or is null to refuse them. */
function spans(lines, ops, unterminated, comments, index, limit = 2) {
  const old = ops.filter(op => op.kind !== 'add');
  if (!old.length) return [];
  const allowGap = comments && old.length >= 4 && ops[0].kind === 'context'
    && ops.at(-1).kind === 'context' && old.some(op => op.kind === 'del');
  const hits = [];
  for (const start of index ? index.starts(old.map(op => op.text), allowGap ? 3 : 0) : occurrences(lines, old[0].text)) {
    if (start + old.length > lines.length) break;
    if (lines[start] !== old[0].text) continue;
    let pos = start, insert, valid = true;
    const gap = [];
    for (const [i, op] of ops.entries()) {
      if (op.kind === 'add') continue;
      if (allowGap && !gap.length && i && ops[i - 1].kind === 'context'
          && pos >= start + 2 && start + old.length - pos >= 2) {
        while (pos < lines.length && lines[pos] !== op.text && gap.length < 3
               && comment(lines[pos]) && comments()) {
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
    if (hits.length === limit) break;
  }
  return hits;
}

const indentation = line => line.length - trimStart(line).length;

/**
 * The changed part of a site, without the context rows around it. In a site of
 * the finished edit, the last added rows count as the point they were added at.
 * @param {Operation[]} ops
 * @param {{start: number, end: number}} site
 * @param {boolean} [finished]
 */
export function changedRows(ops, { start, end }, finished = false) {
  let first = 0, last = ops.length;
  while (first < last && ops[first].kind === 'context') first++;
  while (last > first && ops[last - 1].kind === 'context') last--;
  let to = end - (ops.length - last);
  if (finished) while (last > first && ops[--last].kind !== 'context') to -= Number(ops[last].kind === 'add');
  return { from: start + first, to };
}

/**
 * Narrow the sites of a hunk without line numbers. An End of File marker
 * prefers the last line. Otherwise a label found on exactly one line of the
 * file keeps the sites whose changes, `from` to `to`, are in the more deeply
 * indented block below it, or those which hold the label line itself. A lone
 * site below that block is refused. Several stay, so that the hunk is
 * ambiguous. Without such a block every site below the label remains.
 * @template {{start: number, end: number, from?: number, to?: number}} Site
 * @param {Site[]} sites
 * @param {{label?: string, atEnd?: boolean}} hunk
 * @param {LineIndex} index
 * @returns {Site[]}
 */
export function narrowSites(sites, { label, atEnd }, index) {
  const { lines } = index;
  const last = atEnd ? sites.filter(site => site.end === lines.length) : [];
  if (last.length) return last;
  if (!label) return sites;
  const row = index.labelRow(label);
  if (row < 0) return sites;
  const below = sites.filter(site => site.end > row);
  if (!below.length) return below;
  let end = row + 1, block = false;
  for (; end < lines.length; end++) {
    if (!trim(lines[end])) continue;
    if (indentation(lines[end]) <= indentation(lines[row])) break;
    block = true;
  }
  if (!block) return below;
  const inside = below.filter(({ start, end: stop, from = start, to = stop }) =>
    start <= row || (from > row && to <= end));
  if (inside.length) return inside;
  return below.length > 1 ? below : [];
}

/**
 * The whole result of a hunk can already be there and still hold its old rows.
 * So can added rows without context above or below them. Then the match does not
 * tell whether the file wants the added rows once more.
 * @param {string[]} lines
 * @param {Operation[]} ops
 * @param {{start: number, end: number}} site
 */
export function repeated(lines, ops, { start, end }) {
  const isOld = op => op.kind !== 'add';
  const text = rows => rows.map(op => op.text);
  const next = text(ops.filter(op => op.kind !== 'del'));
  if (ops.some(op => !isOld(op) && trim(op.text))) {
    for (const at of blockSites(lines, next, Math.max(0, start - next.length + 1), end)) {
      // Inside the old rows it says nothing about the file.
      if (at < start || at + next.length > end) return [{ start: at, end: at + next.length }];
    }
  }
  if (ops.some(op => op.kind === 'del')) return [];
  const above = text(ops.slice(0, ops.findIndex(isOld)));
  const below = text(ops.slice(ops.length - [...ops].reverse().findIndex(isOld)));
  const present = (rows, at) => at >= 0 && rows.every((row, i) => lines[at + i] === row);
  const from = present(above, start - above.length) ? start - above.length : start;
  const to = present(below, end) ? end + below.length : end;
  return from < start || to > end ? [{ start: from, end: to }] : [];
}

// Another copy of the old rows, if an end-of-file marker selected one that the line
// number does not name. A marker on the last old row is verified. So it gives way
// only to the copy that the line number names.
function disputed(lines, { ops, ranges }, start, cursor) {
  const old = ops.filter(op => op.kind !== 'add');
  if (!ranges || !old.length || ranges[0][0] - 1 === start || !ops.some(op => op.noNewline)) return [];
  for (const at of blockSites(lines, old.map(op => op.text), cursor)) {
    if (at !== start && (at === ranges[0][0] - 1 || !old.at(-1).noNewline)) return [{ start: at, end: at + old.length }];
  }
  return [];
}

/** Whether the source allows comment gaps. Quote balance matters only once one is under consideration. */
export function gapCheck(source, lines) {
  let plain;
  return () => plain ??= plainSource(source, lines);
}

/**
 * The places that hold the old rows of a hunk, and those that hold its whole result. Without a
 * line number its label and End of File flag narrow them. `mislabelled` tells that none is left.
 * @param {LineIndex} index
 * @param {Hunk} hunk
 * @param {{unterminated: boolean, comments: (() => boolean) | null, indexed: boolean}} file
 * @param {number} cursor sites from here on are preferred if there is no line number
 * @returns {{hits: Span[], post: Span[], mislabelled?: boolean}}
 */
export function findSites(index, hunk, { unterminated, comments, indexed }, cursor) {
  const { lines } = index;
  const { ops, bare } = hunk;
  const old = ops.filter(o => o.kind !== 'add');
  const next = ops.filter(o => o.kind !== 'del');
  const limit = bare ? Infinity : 2;
  // A long block in a repetitive file also needs the index.
  const lookup = indexed || old.length >= 32 ? index : null;
  const hits = spans(lines, ops, unterminated, comments, lookup, limit);
  let post = [];
  if ([ops[0], ops.at(-1)].every(o => o.kind === 'context' && trim(o.text))
      && (next.some(o => o.kind === 'add' && trim(o.text)) || !ops.some(o => o.kind === 'add'))
      && (old.length !== next.length || old.some((o, i) => o.text !== next[i].text
        || !!o.noNewline !== !!next[i].noNewline))) {
    post = spans(lines, next.map(o => ({ ...o, kind: 'context' })), unterminated, null, lookup, limit);
  }
  if (!bare) return { hits, post };
  const before = hits.map(hit => ({ ...hit, ...changedRows(hit.ops, hit) }));
  const after = post.map(site => ({ ...site, ...changedRows(ops, site, true) }));
  const sites = [...before, ...after];
  const ahead = sites.filter(site => site.start >= cursor);
  const kept = new Set(narrowSites(ahead.length ? ahead : sites, hunk, index));
  const chosen = side => side.filter(site => kept.has(site)).slice(0, 2);
  return { hits: chosen(before), post: chosen(after), mislabelled: sites.length > 0 && !kept.size };
}

/**
 * Models copy blank rows from the prompt that are past the end of the file. Leave out the fewest blank context rows at the
 * end of a hunk, so that the other old rows end at the last line. Null if the hunk fits as it is, or not even then.
 * @param {string[]} lines
 * @param {Operation[]} ops
 * @returns {{start: number, ops: Operation[]} | null}
 */
export function withoutBlankEnd(lines, ops) {
  const rows = list => list.filter(op => op.kind !== 'add').map(op => op.text);
  for (let end = ops.length - 1; end > 0; end--) {
    const { kind, text, noNewline } = ops[end];
    if (kind !== 'context' || trim(text) || noNewline) return null;
    const kept = ops.slice(0, end), old = rows(kept), start = lines.length - old.length;
    if (!old.some(trim) || start < 0 || old.some((text, i) => lines[start + i] !== text)) continue;
    const fits = !blockSites(lines, rows(ops)).next().done;
    return fits || blockSites(lines, old).next().value !== start ? null : { start, ops: kept };
  }
  return null;
}

/**
 * Say why the old rows of a hunk are nowhere in the file. The estimate is the closest place.
 * @param {LineIndex} index
 * @param {Operation[]} old
 * @param {Partial<HunkDecision>} record
 */
export function diagnose(index, old, record) {
  // Matching only changed lines must not bypass a refused gap. A loose
  // subsequence can veto a smart match, never authorize an edit.
  let from = 0, gap = false;
  for (const [i, op] of old.entries()) {
    const pos = index.lines.indexOf(op.text, from);
    if (pos < 0) { gap = false; break; }
    if (i && pos > from) gap = true;
    from = pos + 1;
  }
  const estimate = explain(index, old, record);
  if (record.reason !== 'newline_mismatch' && gap) record.reason = 'unverified_gap';
  return { estimate, gap };
}

// Votes locate a diagnostic only. They can never authorize an edit.
function explain(source, old, record) {
  const { lines } = source;
  const offsets = new Map();
  for (const [i, { text }] of old.entries()) {
    if (!trim(text)) continue;
    const hits = source.at(text);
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
/** @typedef {{ start: number, end: number, ops?: Operation[] }} Span */
/**
 * `bare` marks a header without line numbers. Its label and End of File flag can select a site.
 * @typedef {{ hint: number, ops: Operation[], ranges: number[][] | null, bare?: boolean, label?: string, atEnd?: boolean }} Hunk
 */
/**
 * @typedef {{
 *   path: string, section: number, hunk: number, ranges: number[][] | null,
 *   status: string, method: string | null, reason: string | null, candidates: number[][],
 *   counts: number[], source?: number[], staged?: number[], source_line?: number, column?: number
 * }} HunkDecision
 */
/**
 * A plan stages independently matched hunks. Without a plan the smart
 * caller gets all hunks or a refusal, never a partial replacement. It is also
 * refused a hunk if only an end-of-file marker selects one of several copies.
 * @param {string} source
 * @param {string[]} lines
 * @param {Hunk[]} hunks
 * @param {boolean} unterminated
 * @param {boolean} literal refuse comment gaps, since the patch is exact
 * @param {{path: string, section: number, blocked: boolean, hunks: HunkDecision[]}} [plan]
 * @returns {Hunk[] | null}
 */
export function anchorHunks(source, lines, hunks, unterminated, literal, plan) {
  const file = { unterminated, comments: literal ? null : gapCheck(source, lines), indexed: worthIndexing(hunks) };
  const index = new LineIndex(lines);
  let cursor = 0, shift = 0, missing = false;
  const checked = [];
  for (const [number, hunk] of hunks.entries()) {
    const { ops, ranges, bare } = hunk;
    const old = ops.filter(o => o.kind !== 'add');
    const next = ops.filter(o => o.kind !== 'del');
    // Without old rows only an empty file or its end can locate an insertion.
    if (!old.length && !(bare && hunk.atEnd) && (lines.length || ranges?.[0][0])) {
      throw new PatchError('Insertion without an anchor', { hunk: number + 1 });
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
    if (!old.length && checked.at(-1)?.ops.some(op => op.noNewline && op.kind !== 'del')) {
      throw new PatchError('Content after the end-of-file marker', { hunk: number + 1 });
    }
    const { mislabelled, ...found } = old.length ? findSites(index, hunk, file, cursor)
      : { hits: [{ start: lines.length, end: lines.length, ops }], post: [] };
    let { hits, post } = found, trailing = false;
    const cut = hits.length || post.length || mislabelled ? null : withoutBlankEnd(lines, ops);
    const site = cut && { ...cut, end: lines.length };
    if (site && narrowSites([{ ...site, ...changedRows(site.ops, site) }], hunk, index).length) {
      hits = [site];
      trailing = true;
    }
    if (mislabelled) {
      if (!plan) {
        throw new PatchError('The hunk label rules out every match', { code: 'no_match', reason: 'label_mismatch', hunk: number + 1 });
      }
      record.reason = 'label_mismatch';
      continue;
    }
    if (old.length && hits.length === 1 && !post.length) post = repeated(lines, trailing ? hits[0].ops : ops, hits[0]);
    const sites = [...hits, ...post];
    if (!plan && sites.length === 1) sites.push(...disputed(lines, hunk, sites[0].start, cursor));
    record.candidates = sites.map(({ start, end }) => [start + 1, end - start]);
    if (record.candidates.length > 1) {
      if (!plan) throw new PatchError('Ambiguous hunk', { code: 'ambiguous', reason: 'ambiguous_match', hunk: number + 1 });
      record.reason = 'ambiguous_match';
      continue;
    }
    let match = hits[0] ?? post[0];
    if (!hits.length && !post.length) {
      const { estimate, gap } = diagnose(index, old, record);
      if (!plan) {
        if (gap || record.reason === 'newline_mismatch') {
          throw new PatchError('Unverified gap or EOF marker', { code: 'no_match', reason: record.reason, hunk: number + 1 });
        }
        if (record.reason === 'ambiguous_match') {
          throw new PatchError('Several places are equally close', { code: 'ambiguous', reason: record.reason, hunk: number + 1 });
        }
        missing = true;
      }
      if (!estimate) continue;
      match = { ...estimate, ops };
    }
    if (match.start < cursor) {
      if (!plan) {
        throw new PatchError('Crossed or overlapping hunks', { code: 'no_match', reason: 'overlapping_hunk', hunk: number + 1 });
      }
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
      record.method = trailing ? 'trailing_blank' : match.ops === ops ? 'exact' : 'comment_gap';
      record.status = 'matched';
      record.counts = [length, next.length + length - old.length];
      record.staged[1] = record.counts[1];
      shift += record.counts[1] - length;
      checked.push({ hint: match.start, ops: match.ops, ranges });
    }
  }
  return missing ? null : checked;
}

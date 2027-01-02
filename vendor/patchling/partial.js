/** Apply each hunk that fits and report on every one. Nothing here calls a model. */
import {
  ALREADY_THERE, DriftIndex, END_OF_FILE, HUNK_HEADER_RE, WORD, applySinglePatch, checkOperation, contentLines,
  driftCopies, dropsNewline, fileLookup, hasGitIndex, hasLiteralCR, hasText, headerName, hunkOffset, isHunk, locateExact, placeDrifted, readsCR,
  looseEdits, readHunks, readReply, replacementBody, replayHunks, sectionKind,
} from './applydiff.js';
import { changedRows, diagnose, findSites, gapCheck, repeated, withoutBlankEnd } from './anchored.js';
import { BlockFile, elidesFile, locateBlock, readEditBlocks, writesDiff } from './editblocks.js';
import { blockSites, indexedSites, worthIndexing } from './line-index.js';
import { PatchError, checkArguments, headerPair, safeMapPath, trim, trimEnd } from './patch-syntax.js';
import { splitLines } from './text.js';

/** @typedef {'exact' | 'whitespace' | 'names' | 'context' | 'line_number'} PartialMethod */
/** From strict to loose. The last one is used only on request. @type {PartialMethod[]} */
const METHODS = ['exact', 'whitespace', 'names', 'context', 'line_number'];

/** The code and the message of each reason. @type {Record<string, [import('./patch-syntax.js').PatchErrorCode, string]>} */
const REASONS = {
  ambiguous_match: ['ambiguous', 'The hunk fits several places.'],
  maybe_already_there: ['ambiguous', 'The added lines may already be there.'],
  ambiguous_path: ['ambiguous', 'The header can name two files.'],
  no_anchor: ['no_match', 'No single place in the file looks like the old lines.'],
  deletion_mismatch: ['no_match', 'A removed line differs from the file.'],
  context_mismatch: ['no_match', 'A context line differs from the file.'],
  newline_mismatch: ['no_match', 'The end-of-file marker does not match the file.'],
  unverified_gap: ['no_match', 'The file has other lines between the old lines.'],
  label_mismatch: ['no_match', 'The label after @@ rules out every match.'],
  overlapping_hunk: ['no_match', 'An earlier hunk changed the same lines.'],
  unclear_names: ['no_match', 'The file may have renamed a name that the added lines use.'],
  not_accepted: ['no_match', 'The hunk fits only with a method that the caller did not accept.'],
  malformed_hunk: ['invalid_patch', 'The hunk cannot be read.'],
  no_hunk: ['invalid_patch', 'No hunk follows the file header.'],
  cut_off: ['invalid_patch', 'The reply ends before this edit is complete.'],
  no_file_header: ['invalid_patch', 'No complete header names the file.'],
  outside_fence: ['invalid_patch', 'The edit is outside the patch or its fences.'],
  unsupported_section: ['invalid_patch', 'The file section is invalid, or a rename, copy, link or binary patch.'],
  unreadable_reply: ['invalid_patch', 'The reply mixes formats, or has an edit that is incomplete or has no usable form.'],
  elided_file: ['invalid_patch', 'The whole-file block leaves out part of the file.'],
  unsafe_path: ['unsafe_path', 'The path is unsafe.'],
  missing_file: ['missing_file', 'The file is missing.'],
  already_exists: ['already_exists', 'The file already has other content.'],
  incomplete_deletion: ['incomplete_deletion', 'The deletion does not match the whole file.'],
};

/**
 * What happened to one hunk. All lines are one-based lines of the returned file.
 * @typedef {object} HunkReport
 * @property {string | null} path the file, or null if the reply does not name it
 * @property {number} index the number of the hunk among those for this path, from 1
 * @property {string} text the hunk as it stands in the reply, without a final line break
 * @property {'applied' | 'already_there' | 'refused'} status
 * @property {PartialMethod | null} method the loosest method it needed. Also set for the reason `not_accepted`.
 * @property {number | null} line where its first line is now
 * @property {number | null} declared the line that its header names, moved along with the edits above it
 * @property {number | null} offset how far below the declared line it fitted, or null without a line number
 * @property {number[]} places every line where it could go, so that a caller can choose one
 * @property {[old: string, now: string][]} names the names rewritten in its added lines, as [old, new]
 * @property {import('./patch-syntax.js').PatchErrorCode | null} code the stable code of a refusal
 * @property {string | null} reason the stable reason of a refusal
 * @property {string | null} message the same in a sentence, which can change
 */
/**
 * @typedef {object} PartialResult
 * @property {Record<string, string>} files a new map with every applied hunk
 * @property {HunkReport[]} hunks one report for each hunk, in the order of the reply
 * @property {string} refusedPatch the refused hunks as a patch for `files`, or an empty string
 */

/**
 * Apply each hunk of a diff or model reply that fits, and report on every one.
 * It works offline. A hunk that could go to several places is refused.
 * @param {string} diffText
 * @param {Record<string, string>} files
 * @param {{accept?: PartialMethod[]}} [options] `accept` lists the methods besides `exact` that may place a hunk.
 *   The default is `whitespace`, `names` and `context`.
 * @returns {PartialResult} The input is never mutated.
 * @throws {TypeError} for arguments of the wrong type or an unknown method
 */
export function applyPartial(diffText, files, { accept } = {}) {
  checkArguments('applyPartial(diffText, files)', diffText, files);
  if (accept !== undefined && !(Array.isArray(accept) && accept.every(method => METHODS.includes(method)))) {
    throw new TypeError(`applyPartial: accept must be an array of ${METHODS.join(', ')}`);
  }
  const accepted = new Set(['exact', ...accept ?? METHODS.slice(0, 4)]);
  const lookup = fileLookup(files), paths = Object.keys(files);
  const only = paths.length === 1 ? paths[0] : null;
  const ambiguous = new Set();
  let reply;
  try {
    reply = readReply(diffText, { lookup, ambiguous, only });
  } catch (error) {
    if (!(error instanceof PatchError)) throw error;
    const edits = looseEdits(diffText.replace(/^\ufeff/, ''), lookup);
    const items = (edits.length ? edits : [{ path: null, text: diffText }]).map(looseItem);
    for (const item of items) refuse(item, 'unreadable_reply');
    return { files: { ...files }, hunks: number(items), refusedPatch: diffText };
  }

  /**
   * `rows` and `index` keep the file split while SEARCH blocks change it.
   * @type {Map<string, {text: string | undefined, rows: BlockFile | null, index: DriftIndex | null, items: Item[], moved: boolean}>}
   */
  const states = new Map();
  const stateOf = path => {
    if (!states.has(path)) states.set(path, { text: lookup(path), rows: null, index: null, items: [], moved: false });
    return states.get(path);
  };
  // No edit outside the patch is applied, but its line numbers follow the others.
  const beside = reply.beside.map(({ follows, ...edit }) => {
    // With one file, an edit without a name would be read as an edit of it.
    if (edit.path === null && only !== null && follows !== null && follows !== only) {
      edit = { ...edit, path: follows, head: ['`' + follows + '`'] };
    }
    const item = looseItem(edit);
    refuse(item, 'outside_fence');
    if (edit.path !== null && lookup(edit.path) !== undefined) stateOf(edit.path).items.push(item);
    return { ...edit, item };
  });
  const blocks = reply.format === 'blocks';
  const sections = reply.sections.map(([named, patch, error = null, bare = false, label = null], at) => {
    // A hunk without a header belongs to the file that a line above it names, or else to the only file.
    const target = named ?? (error ? error.path ?? null : label === null ? only : lookup(label.name) !== undefined ? label.name : null);
    const path = target ?? (label === null || label.name === '/dev/null' ? null : label.name);
    const section = blocks ? { path, patch, head: [], hunks: [], items: [newItem(path, patch.slice(named === null ? 0 : patch.indexOf('\n') + 1))] }
      : splitSection(path, patch, bare, reply.format === 'envelope', label);
    section.label = named === null ? label : null;
    const last = at === reply.sections.length - 1 && reply.cutOff;
    const whole = !blocks && (!section.hunks.length || (!bare && sectionKind(patch) !== 'edit'));
    const reason = error ? 'unsupported_section' : target === null ? 'no_file_header'
      : !safeMapPath(path, lookup(path) !== undefined) ? 'unsafe_path' : ambiguous.has(path) ? 'ambiguous_path'
      : last && (whole || blocks) ? 'cut_off' : null;
    if (reason) {
      for (const item of section.items) refuse(item, reason);
      return { ...section, whole: whole || blocks || error !== null };
    }
    const state = stateOf(path);
    const open = last ? section.items.at(-1) : null;
    const placed = blocks ? applyBlock(state, patch, section.items[0], accepted)
      : whole ? applyWhole(state, section, patch) : applyHunks(state, section, patch, { accepted, open, headerless: named === null && label === null });
    if (!placed) for (const item of state.items) Object.assign(item, { row: null, places: [] }); // The whole file is new.
    else if (placed.length) {
      const move = rowMap(placed);
      for (const item of state.items) relocate(item, move);
    }
    state.items.push(...section.items);
    return { ...section, whole: whole || blocks };
  });

  const result = new Map(Object.entries(files));
  for (const [path, state] of states) {
    const { items } = state, text = textOf(state);
    if (text !== undefined) result.set(path, text);
    else {
      result.delete(path);
      for (const item of items) item.row = null;
    }
  }
  return {
    files: Object.fromEntries(result),
    hunks: number(inOrder(sections, beside)),
    refusedPatch: refusedPatch(sections, beside, reply.format),
  };
}

/**
 * A report with its rows still counted from zero. `declared` is the row that the header names.
 * @typedef {{report: HunkReport, row: number | null, places: number[], declared: number | null,
 *   header: string | null, body: string[], hunk: import('./anchored.js').Hunk | null}} Item
 */
function declaredRow(header) {
  const match = (header && plainHeader(header))?.match(HUNK_HEADER_RE);
  return match?.[1] === undefined || !Number.isSafeInteger(Number(match[1])) ? null : hunkOffset(match);
}

/** @returns {Item} */
const newItem = (path, text, header = null, body = []) => ({
  report: {
    path, index: 0, text: body.length ? text : text.replace(/(?:\r\n|\r|\n)$/, ''), status: 'refused', method: null, line: null, declared: null, offset: null,
    places: [], names: [], code: null, reason: null, message: null,
  },
  row: null, places: [], declared: declaredRow(header), header, body, hunk: null,
});

// An edit that no section holds.
function looseItem({ path, text }) {
  if (!text.startsWith('@@')) return newItem(path, text);
  const [header, ...body] = text.split('\n');
  return newItem(path, text, header, body);
}

/** @param {Item} item @param {string} reason @param {number[]} [places] */
function refuse(item, reason, places = []) {
  const [code, message] = REASONS[reason];
  Object.assign(item.report, { status: 'refused', code, reason, message });
  item.places = places;
}

/** @param {Item} item @param {'applied' | 'already_there'} status @param {number | null} row @param {number[]} [places] */
function settle(item, status, row, places = row === null ? [] : [row]) {
  Object.assign(item.report, { status, offset: row === null || item.declared === null ? null : row - item.declared });
  Object.assign(item, { row, places });
}

/** @param {Item[]} items @returns {HunkReport[]} */
function number(items) {
  const counts = new Map();
  const line = row => row === null ? null : row + 1;
  return items.map(({ report, row, declared, places }) => {
    counts.set(report.path, (counts.get(report.path) ?? 0) + 1);
    return { ...report, index: counts.get(report.path), line: line(row), declared: line(declared), places: places.map(line) };
  });
}

// An edit outside the patch goes before the hunk or block that follows it in the reply.
function inOrder(sections, beside) {
  const sorted = [];
  let above = 0, next = 0;
  for (const { items } of sections) {
    const isCounted = item => item.header?.startsWith('@@') || !items.some(({ header }) => header?.startsWith('@@'));
    for (const item of items) {
      while (beside[next]?.before <= above) sorted.push(beside[next++].item);
      sorted.push(item);
      above += Number(isCounted(item));
    }
  }
  return [...sorted, ...beside.slice(next).map(({ item }) => item)];
}

/**
 * Split a section into its header lines and its hunks. Changed rows above the first header
 * line are a hunk as well. A section without any is one item.
 */
function splitSection(path, patch, bare, envelope, label) {
  const lines = contentLines(patch, hasLiteralCR(patch));
  const found = lines.findIndex(isHunk), first = found < 0 ? lines.length : found;
  const pair = lines.slice(0, first).findIndex((_, i) => headerPair(lines, i));
  let start = bare ? Number(label !== null) : pair >= 0 ? pair + 2 : found >= 0 && patch.startsWith('*** ') ? 1 : first;
  // A misspelled header such as "++++ b/x" or a mail signature is no changed row.
  if (!lines.slice(start, first).some(row => bare ? /^[-+]/.test(row) : /^(?:\+(?!\+)|-(?!-))/.test(row))) start = first;
  const starts = [...start < first ? [start] : [], ...[...lines.keys()].filter(i => i === found || (i > first && lines[i].startsWith('@@')))];
  const items = starts.map((at, i) => {
    const header = at < first ? null : lines[at].replace(/\r$/, '');
    const body = withoutBlankTail(header, lines.slice(at + Number(header !== null), starts[i + 1]));
    return newItem(path, [...header === null ? [] : [header], ...body].join('\n'), header, body);
  });
  // The parser adds this line to a Git deletion without hunks.
  const shown = lines.filter((line, i) => i !== 1 || line !== '+++ /dev/null' || !lines[0].startsWith('diff --git '));
  const section = { path, patch: lines.join('\n'), head: lines.slice(0, start), hunks: items, items: items.length ? items : [newItem(path, shown.join('\n'))] };
  if (envelope && !bare && !patch.startsWith('***')) {
    // Show an Add or Delete File as it stands in the reply, not as the section that it was translated to.
    const directive = `*** ${sectionKind(patch) === 'create' ? 'Add' : 'Delete'} File: ${path}`, [{ body }] = section.items;
    section.items = [newItem(path, [directive, ...body].join('\n'), null, body)];
  }
  return section;
}

// Empty rows below a hunk separate it from the next one, unless its header counts them.
function withoutBlankTail(header, rows) {
  const match = header === null ? null : trim(header).match(HUNK_HEADER_RE);
  const wanted = match?.[1] === undefined ? 0 : Number(match[2] ?? 1);
  let end = rows.length;
  while (end && rows[end - 1] === '') end--;
  let old = rows.slice(0, end).filter(row => !/^[+\\]/.test(row) && trimEnd(row) !== END_OF_FILE).length;
  for (; end < rows.length && old < wanted; end++) old++;
  return rows.slice(0, end);
}

// The header in a form that can be read. Any text that is no line number is a label. Null for an impossible number.
function plainHeader(header) {
  const text = trim(header);
  const line = [text, text + ' @@'].find(line => line === '@@' || HUNK_HEADER_RE.test(line));
  if (line) return /[0-9]{16}/.test(line.match(HUNK_HEADER_RE)?.[0] ?? '') ? null : line;
  const label = trim(text.slice(2).replace(/@@$/, ''));
  return !label || /^(?:\.{3}|\u2026)$/.test(label) ? '@@' : '@@ @@ ' + label;
}

// Exact counts show that a hunk is complete, although the reply stops after it.
function isCounted({ header, body }) {
  const match = header?.match(HUNK_HEADER_RE);
  const count = marker => body.filter(row => row[0] !== marker && row[0] !== '\\').length;
  return match?.[1] !== undefined && match[3] !== undefined
    && count('+') === Number(match[2] ?? 1) && count('-') === Number(match[4] ?? 1);
}

/** @returns {import('./anchored.js').Hunk | null} */
function readHunk({ header, body }, git) {
  const line = header === null ? '@@' : plainHeader(header);
  try {
    return line && readHunks([line, ...body.filter(row => trimEnd(row) !== '\\')], git)[0];
  } catch (error) {
    if (error instanceof PatchError) return null;
    throw error;
  }
}

/**
 * A changed part of a file. `to` is exclusive, `added` the number of rows that replace it.
 * @typedef {{from: number, to: number, added: number}} Region
 */
/**
 * Tell the row in the new text for a row of the old one.
 * @param {Region[]} placed in file order
 * @returns {(row: number, own?: Region) => number} `own` is the change of the hunk that begins at `row`
 */
function rowMap(placed) {
  const shifts = [0];
  for (const { from, to, added } of placed) shifts.push(shifts.at(-1) + added - (to - from));
  return (row, own) => {
    let low = 0, high = placed.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (placed[middle].from < row) low = middle + 1;
      else high = middle;
    }
    const { from, to, added } = placed[low - 1] ?? { from: 0, to: 0, added: 0 };
    if (to > row) return from + shifts[low - 1] + Math.min(row - from, Math.max(added - 1, 0));
    while (placed[low]?.to === row && placed[low] !== own) low++; // Insertions above the row
    return row + shifts[low];
  };
}

/** @param {Item} item @param {ReturnType<typeof rowMap>} move @param {Region} [own] */
function relocate(item, move, own) {
  if (item.row !== null) item.row = move(item.row, own);
  if (item.declared !== null) item.declared = move(item.declared, own);
  item.places = item.places.map(row => move(row, own));
}

/** Create, delete or check a file as one operation. @returns {Region[] | null} null if it has a new text */
function applyWhole(state, { items, hunks }, patch) {
  const { text } = state;
  for (const item of items) item.declared = null;
  try {
    const action = checkOperation(text, patch);
    // A header pair alone is an edit without its hunks. Git writes one only with metadata.
    if (!hunks.length && sectionKind(patch) === 'edit' && !patch.startsWith('diff --git ')) {
      for (const item of items) refuse(item, 'no_hunk');
      return [];
    }
    const updated = action === 'delete' ? undefined : action === 'keep' ? text : applySinglePatch(text ?? '', patch.replace(/(\r\n|\r|\n)\1$/, '$1'));
    const status = updated === text ? 'already_there' : 'applied';
    let row = 0;
    for (const item of items) {
      settle(item, status, updated === undefined || !hunks.length ? null : row);
      if (status === 'applied') item.report.method = 'exact';
      row += item.body.filter(line => line.startsWith('+')).length;
    }
    state.text = updated;
    if (status === 'applied') return null;
  } catch (error) {
    if (!(error instanceof PatchError)) throw error;
    for (const item of items) refuse(item, REASONS[error.code] ? error.code : 'malformed_hunk');
  }
  return [];
}

/** @returns {Region[]} */
function applyHunks(state, { items }, patch, { accepted, open, headerless }) {
  const git = hasGitIndex(patch);
  for (const item of items) item.hunk = item === open && !isCounted(item) ? null : readHunk(item, git);
  const isOld = op => op.kind !== 'add';
  if (state.text === undefined && items.some(({ hunk }) => !hunk?.ops.length || hunk.ops.some(isOld))) {
    for (const item of items) refuse(item, 'missing_file');
    return [];
  }
  let source = state.text ?? '', mark = '';
  if (source.startsWith('\ufeff') && !items.some(item => item.body.some(row => row.slice(1).startsWith('\ufeff')))) {
    [mark, source] = ['\ufeff', source.slice(1)];
  }
  const literalCR = readsCR(patch, source);
  if (!literalCR) for (const { hunk } of items) for (const op of hunk?.ops ?? []) op.text = op.text.replace(/\r$/, '');
  const lines = contentLines(source, literalCR);
  const file = {
    index: new DriftIndex(lines, worthIndexing(items)), lines, accepted, indexed: worthIndexing(items),
    unterminated: !!source && !(literalCR ? source.endsWith('\n') : /[\r\n]$/.test(source)),
    comments: literalCR || git ? null : gapCheck(source, lines),
  };
  const placed = [];
  const own = new Map(); // The change that each hunk made, or repeats
  let floor = 0, highest = -1;
  for (const item of items) {
    const { hunk } = item;
    if (!hunk?.ops.length) {
      refuse(item, item === open ? 'cut_off' : 'malformed_hunk');
      continue;
    }
    item.declared = hunk.bare ? null : hunk.hint;
    const side = other => hunk.ops.filter(op => op.kind !== other);
    const [old, next] = [side('add'), side('del')];
    if (old.length === next.length && old.every((op, i) => op.text === next[i].text && !op.noNewline === !next[i].noNewline)) {
      // Without a change, a row that lacks its marker may be a lost one.
      if (item.body.some(row => row && !/^[-+ \\]/.test(row) && trimEnd(row) !== END_OF_FILE)) {
        refuse(item, 'malformed_hunk');
        item.hunk = null;
      } else {
        const reason = missesRows(old, file, placed);
        if (reason) refuse(item, reason);
        else settle(item, 'already_there', null);
      }
      continue;
    }
    // A reply can repeat a hunk. With the same line number, it means the same place.
    const twin = hunk.bare ? undefined : placed.find(({ item: { hunk: other } }) => !other.bare && other.hint === hunk.hint && sameRows(other.ops, hunk.ops));
    if (twin) {
      settle(item, 'already_there', twin.item.row, twin.item.places);
      own.set(item, twin);
      continue;
    }
    if (headerless && !old.length) {
      item.report.path = null; // They may belong to a new file.
      refuse(item, 'no_file_header');
      continue;
    }
    // Once a hunk for this file is missing, the numbers of a later section are off.
    const numbered = !hunk.bare && !state.moved;
    const site = place(numbered || hunk.bare ? hunk : { ...hunk, bare: true, label: '' }, file, numbered && hunk.hint < highest ? 0 : floor);
    if (numbered) highest = Math.max(highest, hunk.hint);
    const { reason, same } = site.ops ? conflict(placed, site) : site;
    if (reason) {
      refuse(item, reason, reason === 'overlapping_hunk' ? [] : site.places);
      continue;
    }
    if (same || !site.ops) {
      settle(item, 'already_there', site.row, site.places);
      own.set(item, same);
      continue;
    }
    const needs = METHODS.filter(method => site.needs.has(method));
    item.report.method = needs.at(-1);
    if (needs.some(method => !accepted.has(method))) {
      refuse(item, 'not_accepted', site.places);
      continue;
    }
    settle(item, 'applied', site.row, site.places);
    item.report.names = site.names ?? [];
    const { from, to, ops } = site;
    const region = { from, to, added: ops.filter(op => op.kind !== 'del').length, hint: from, ops, item, drifted: !!site.drifted };
    own.set(item, region);
    placed.push(region);
    floor = Math.max(floor, to);
  }
  // An insertion goes above a change that starts at the same row.
  placed.sort((a, b) => a.from - b.from || a.to - b.to);
  if (placed.length) {
    let text = replayHunks(source, lines, placed, literalCR, hunk => hunk.hint);
    // A drifted hunk does not say how the file ends.
    if (file.unterminated && placed.some(({ drifted, to }) => drifted && to === lines.length)) {
      text = text.replace(literalCR ? /\n$/ : /(?:\r\n|[\r\n])$/, '');
    }
    state.text = mark + text;
  }
  if (placed.length) {
    const move = rowMap(placed);
    for (const item of items) relocate(item, move, own.get(item));
  }
  state.moved ||= items.some(({ report, hunk }) => report.status === 'refused'
    && (!hunk || hunk.ops.filter(op => op.kind === 'add').length !== hunk.ops.filter(op => op.kind === 'del').length));
  return placed;
}

const sameRows = (a, b) => a.length === b.length
  && a.every((op, i) => op.kind === b[i].kind && op.text === b[i].text && !op.noNewline === !b[i].noNewline);

/**
 * Compare the place of a hunk with the changes of the earlier ones.
 * @param {any[]} placed
 * @param {{from?: number, to?: number, ops?: import('./anchored.js').Operation[]}} site
 * @returns {{reason?: string, same?: Region}} why it cannot be applied, or the change that it repeats
 */
function conflict(placed, { from, to, ops }) {
  const added = rows => rows.filter(op => op.kind === 'add').map(op => op.text);
  const holds = (rows, part) => part.some(hasText) && rows.some((_, i) => part.every((text, k) => rows[i + k] === text));
  for (const other of placed) {
    if (from > other.to || other.from > to) continue;
    if (from === other.from && to === other.to && sameRows(ops, other.ops)) return { same: other };
    if (from < other.to && other.from < to) return { reason: 'overlapping_hunk' };
    // Next to each other, an insertion can repeat lines of the other change.
    const [now, before] = [added(ops), added(other.ops)];
    if ((from === to && holds(before, now)) || (other.from === other.to && holds(now, before))) return { reason: 'maybe_already_there' };
  }
  return {};
}

/** A hunk that changes nothing is there if the file has its rows. @returns {string | undefined | false} why it is not */
function missesRows(old, { index, lines, indexed }, placed) {
  const block = old.map(op => op.text);
  const places = [...indexed ? indexedSites(index, block, 0) : blockSites(lines, block)];
  if (!places.length) return missingReason(index, old);
  return places.every(row => placed.some(other => row < other.to && other.from < row + block.length)) && 'overlapping_hunk';
}

/** Say why the old rows are nowhere in the file. */
function missingReason(index, old) {
  /** @type {Partial<import('./anchored.js').HunkDecision>} */
  const record = {};
  diagnose(index, old, record);
  return record.reason === 'ambiguous_match' ? 'no_anchor' : record.reason;
}

/**
 * Find the one place of a hunk in the original file. Hunks are in order, so a place after the
 * last change, `floor`, wins over equal ones above it.
 * @param {import('./anchored.js').Hunk} hunk
 * @param {{index: DriftIndex, lines: string[], indexed: boolean, unterminated: boolean, comments: (() => boolean) | null}} file
 * @param {number} floor
 * @returns {{reason?: string, same?: Region, places?: number[], row?: number, from?: number, to?: number, ops?: import('./anchored.js').Operation[],
 *   needs?: Set<string>, names?: [string, string][], drifted?: boolean}} Without `ops` its result is already there.
 */
function place(hunk, file, floor) {
  const { index, lines, indexed, unterminated } = file;
  const { ops } = hunk;
  const old = ops.filter(op => op.kind !== 'add');
  if (!old.length) return placeInsertion(hunk, file);
  const block = old.map(op => op.text);
  const exact = [...indexed ? indexedSites(index, block, 0) : blockSites(lines, block)];
  /** @type {PatchError | undefined} */
  let refusal;
  for (const cursor of new Set([0, floor])) {
    try {
      const start = locateExact(hunk, index, cursor, indexed, unterminated);
      return { row: start, places: exact, needs: new Set(['exact']), ...trimContext(ops, start, unterminated) };
    } catch (error) {
      if (!(error instanceof PatchError)) throw error;
      if (error.reason === ALREADY_THERE) return { reason: 'maybe_already_there', places: exact };
      refusal ??= error;
      if (error.code !== 'ambiguous') break;
    }
  }
  if (refusal.code === 'ambiguous') return { reason: 'ambiguous_match', places: exact };
  if (refusal.reason === 'label_mismatch') return { reason: 'label_mismatch', places: exact };

  // Blank rows past the end of the file are the only difference, so the other rows decide alone.
  const cut = withoutBlankEnd(lines, ops);
  if (cut) {
    const site = place({ ...hunk, ops: cut.ops }, file, floor);
    return site.needs ? { ...site, needs: new Set(['context']) } : site;
  }

  const { hits, post } = findSites(index, hunk, file, 0);
  if (hits.length + post.length > 1) return { reason: 'ambiguous_match', places: [...hits, ...post].map(site => site.start) };
  // Brackets and blank rows stand next to each other in many places.
  if (post.length) return ops.some(op => op.kind !== 'del' && hasText(op.text)) ? { row: post[0].start } : { reason: 'maybe_already_there', places: [post[0].start] };
  if (hits.length) {
    const [{ start, ops: aligned }] = hits;
    return { row: start, places: [start], needs: new Set(['context']), ...trimContext(aligned, start, unterminated) };
  }

  let unclear = false;
  // Without exact rows it is unknown which line an end-of-file marker belongs to.
  if (!ops.some(op => op.noNewline)) {
    try {
      const site = placeDrifted(hunk, index, floor);
      if (site?.ops) {
        const first = ops.findIndex(op => op.kind !== 'context');
        const row = site.rows[0] ?? Math.max(0, site.start - first);
        return { from: site.start, to: site.end, ops: site.ops, row, places: site.places.map(at => Math.max(0, at - site.start + row)),
          names: site.names, needs: driftMethods(ops, site, lines), drifted: true };
      }
      unclear = site !== null;
    } catch (error) {
      if (!(error instanceof PatchError)) throw error;
      return { reason: 'maybe_already_there' };
    }
  }
  if (unclear) return { reason: 'unclear_names' };
  const copies = driftCopies(hunk, index, floor);
  if (copies.length) return { reason: 'ambiguous_match', places: copies };
  return { reason: missingReason(index, old) };
}

/**
 * Without old rows only an empty file, its end or a line number can locate an insertion.
 * @param {import('./anchored.js').Hunk} hunk
 */
function placeInsertion({ hint, ops, bare, atEnd }, { lines, unterminated }) {
  const numbered = lines.length > 0 && !bare;
  if (hint > lines.length + 1 || (lines.length && bare && !atEnd)) return { reason: 'no_anchor' };
  const row = lines.length && bare ? lines.length : Math.min(hint, lines.length);
  const there = at => at >= 0 && ops.every((op, i) => op.text === lines[at + i]);
  if (ops.some(op => hasText(op.text)) && (there(row) || there(row - ops.length))) return { reason: 'maybe_already_there', places: [row] };
  return { from: row, to: row, row, places: [row], ops: trimContext(ops, row, unterminated).ops,
    needs: new Set([numbered ? 'line_number' : 'exact']) };
}

// Two hunks can share context rows, so only the changed part is written.
function trimContext(ops, start, unterminated) {
  const old = ops.filter(op => op.kind !== 'add').length;
  const { from, to } = changedRows(ops, { start, end: start + old });
  let first = 0, last = ops.length;
  while (ops[first].kind === 'context') first++;
  while (ops[last - 1].kind === 'context') last--;
  const drops = dropsNewline(ops, unterminated);
  return { from, to, ops: ops.slice(first, last).map(op => op.kind === 'add' && op.noNewline && !drops ? { ...op, noNewline: false } : op) };
}

/** What a drifted hunk had to overlook. @param {any[]} ops @param {ReturnType<typeof placeDrifted>} site @param {string[]} lines */
function driftMethods(ops, { rows: known, names }, lines) {
  const needs = new Set(['exact']);
  const plain = text => replacementBody(text).replace(/[ \t]+/g, ' ');
  const shape = text => text.replace(WORD, '\0');
  // The tier that ignores context does not look for rows that differ only in whitespace.
  const rows = [...known];
  for (const step of [1, -1]) {
    for (let k = step > 0 ? 1 : ops.length - 2; ops[k]; k += step) {
      if (ops[k].kind !== 'context' || rows[k] !== undefined || rows[k - step] === undefined) continue;
      const row = rows[k - step] + (step < 0 ? -1 : Number(ops[k - step].kind !== 'add'));
      if (lines[row] !== undefined && plain(lines[row]) === plain(ops[k].text)) rows[k] = row;
    }
  }
  let next;
  for (const [k, { kind, text }] of ops.entries()) {
    if (kind === 'add') continue;
    const line = lines[rows[k]];
    if (line === undefined || (next !== undefined && rows[k] !== next)) needs.add('context');
    next = line === undefined ? next : rows[k] + 1;
    if (line === undefined || line === text) continue;
    if (plain(line) === plain(text)) needs.add('whitespace');
    else if (shape(plain(line)) === shape(plain(text))) {
      needs.add('names');
      if (shape(line) !== shape(text)) needs.add('whitespace');
    } else needs.add('context');
  }
  if (names.length) needs.add('names');
  return needs;
}

function blankEnd(text) {
  let end = text.length;
  while (end && (text[end - 1] === ' ' || text[end - 1] === '\t')) end--;
  return end;
}

/** Apply one whole-file or SEARCH/REPLACE block. @returns {Region[] | null} null if the whole file is new */
function applyBlock(state, patch, item, accepted) {
  const [edit] = readEditBlocks(patch, true);
  const { search, replacement } = edit;
  const isAccepted = (method, places) => {
    item.report.method = method;
    if (!accepted.has(method)) refuse(item, 'not_accepted', places);
    return accepted.has(method);
  };
  if (!search?.length) {
    const text = textOf(state);
    if (text === replacement) settle(item, 'already_there', 0);
    else if (search && text) refuse(item, 'already_exists');
    else if (writesDiff(text, edit)) refuse(item, 'unsupported_section');
    else if (text && elidesFile(text, [edit])) refuse(item, 'elided_file');
    else if (isAccepted('exact')) {
      settle(item, 'applied', 0);
      Object.assign(state, { text: replacement, rows: null, index: null });
      return null;
    }
    return [];
  }
  if (state.text === undefined) {
    refuse(item, 'missing_file');
    return [];
  }
  state.rows ??= new BlockFile(state.text);
  const { lines } = state.rows, added = splitLines(replacement);
  const site = locateBlock(lines, search, added);
  if (!site) {
    // The next block that fits nowhere needs the same index, if the file stays as it is.
    state.index ??= new DriftIndex(lines, false);
    const ops = blockOps(search, added);
    const { post } = findSites(state.index, { hint: 0, ops, ranges: null, bare: true }, { unterminated: false, comments: null, indexed: false }, 0);
    if (site === false) {
      const exact = [...blockSites(lines, search)];
      refuse(item, 'ambiguous_match', exact.length ? exact : [...state.index.sites(blankEnds, search, 0)]);
    } else if (post.length === 1 && !added.some(hasText)) refuse(item, 'maybe_already_there', [post[0].start]);
    else if (post.length === 1) settle(item, 'already_there', post[0].start);
    else refuse(item, missingReason(state.index, ops.filter(op => op.kind !== 'add')));
    return [];
  }
  const { start } = site, end = start + search.length, old = lines.slice(start, end);
  const ops = blockOps(old, site.replacement);
  const { from, to } = changedRows(ops, { start, end });
  if (ops.every(op => op.kind === 'context')) {
    settle(item, 'already_there', start);
    return [];
  }
  if (repeated(lines, ops, { start, end }).length) {
    refuse(item, 'maybe_already_there', [start]);
    return [];
  }
  if (!isAccepted(search.every((row, i) => row === old[i]) ? 'exact' : 'whitespace', [start])) return [];
  settle(item, 'applied', start);
  const count = site.replacement.length;
  state.rows.replace(site, search.length);
  state.index = null;
  return [{ from, to, added: to - from + count - search.length }];
}

/** @param {{text: string | undefined, rows: BlockFile | null}} state */
const textOf = ({ text, rows }) => rows ? rows.text : text;

const blankEnds = text => text.slice(0, blankEnd(text)).replace(/^[ \t]+/, '');

// The rows that a block quotes only to find its place are context.
function blockOps(search, replacement) {
  let top = 0, bottom = 0;
  const least = Math.min(search.length, replacement.length);
  while (top < least && search[top] === replacement[top]) top++;
  while (bottom < least - top && search.at(-1 - bottom) === replacement.at(-1 - bottom)) bottom++;
  const op = kind => text => ({ kind, text });
  return [
    ...search.slice(0, top).map(op('context')), ...search.slice(top, search.length - bottom).map(op('del')),
    ...replacement.slice(top, replacement.length - bottom).map(op('add')), ...search.slice(search.length - bottom).map(op('context')),
  ];
}

/**
 * Write the refused hunks for the returned files. Those without a file come first, where no header
 * claims them, and then those with only a label.
 */
function refusedPatch(sections, beside, format) {
  const envelope = format === 'envelope';
  /** @type {string[][]} */
  const [unnamed, labelled, named] = [[], [], []];
  /** @type {Map<string, number>} */
  const shifts = new Map();
  const write = (path, item) => {
    const { text, shift } = writeHunk(item, shifts.get(path) ?? 0);
    shifts.set(path, shift);
    return text;
  };
  for (const { path, patch, head, items, whole, label } of sections) {
    const refused = items.filter(({ report }) => report.status === 'refused' && report.path === path);
    unnamed.push(...items.filter(({ report }) => report.path !== path).map(({ report }) => report.text));
    if (!refused.length) continue;
    const kind = envelope && !patch.startsWith('*** ') ? sectionKind(patch) : null;
    if (format === 'blocks' && !patch.startsWith('`')) { // A block whose file is not in its own text
      named.push(`${label === null || label.name === path ? '`' + path + '`' : label.line}\n${patch}`);
      continue;
    }
    if (whole && !kind) {
      named.push(patch);
      continue;
    }
    const texts = whole ? items.flatMap(({ body }) => body) : refused.map(item => write(path, item));
    const header = path === null || head.length && !envelope ? head
      : envelope ? [`*** ${{ create: 'Add', delete: 'Delete' }[whole ? kind : ''] ?? 'Update'} File: ${path}`]
      : [`--- ${headerName('a/' + path)}`, `+++ ${headerName('b/' + path)}`];
    (!header.length ? unnamed : label ? labelled : named).push([...header, ...texts].join('\n'));
  }
  for (const { path, head, complete, text, item } of beside) {
    const header = envelope && complete && item.header !== null ? [`*** Update File: ${path}`] : head;
    (complete ? named : header.length ? labelled : unnamed).push([...header, item.header === null ? text : write(path, item)].join('\n'));
  }
  const cutOff = sections.at(-1)?.items.at(-1).report.reason === 'cut_off';
  const looksComplete = patch => {
    try {
      return !readReply(patch, { lookup: () => undefined, ambiguous: new Set(), only: '' }).cutOff;
    } catch (error) {
      if (!(error instanceof PatchError)) throw error;
      return false; // Nobody can apply it as it is.
    }
  };
  const texts = envelope && named.length ? ['*** Begin Patch', ...named, ...cutOff ? [] : ['*** End Patch']] : named;
  const patch = [...unnamed, ...labelled, ...texts].map(text => text.endsWith('\n') ? text : text + '\n').join('');
  // An edit that was cut off must not look complete. An open fence tells so.
  return cutOff && looksComplete(patch) ? '```diff\n' + patch : patch;
}

/** @param {Item} item @param {number} shift how many lines the refused hunks above it add */
function writeHunk({ report, header, body, hunk, declared }, shift) {
  const line = header === null ? '@@' : plainHeader(header) ?? trim(header), match = line.match(HUNK_HEADER_RE);
  const numbers = (old, next) => {
    const at = (start, rows) => `${start + Number(rows > 0)},${rows}`;
    return line.replace(HUNK_HEADER_RE, `@@ -${at(declared, old)} +${at(declared + shift, next)} @@`);
  };
  if (!hunk) {
    // The counts stay as they are, since the rows do not tell them.
    const [old, next] = [match?.[2], match?.[4]].map(count => Number(count ?? 1));
    if (declared === null || (declared === declaredRow(header) && !shift)) return { text: header === null ? '@@\n' + report.text : report.text, shift };
    return { text: [numbers(old, next), ...body].join('\n'), shift: shift + next - old };
  }
  const count = kind => hunk.ops.filter(op => op.kind !== kind).length;
  const old = count('add'), next = count('del');
  const rows = hunk.ops.flatMap(({ kind, text, noNewline }) =>
    [{ add: '+', del: '-', context: ' ' }[kind] + text, ...noNewline ? ['\\ No newline at end of file'] : []]);
  return { text: [hunk.bare ? header === null ? line : trim(header) : numbers(old, next), ...rows, ...hunk.atEnd ? [END_OF_FILE] : []].join('\n'), shift: shift + next - old };
}

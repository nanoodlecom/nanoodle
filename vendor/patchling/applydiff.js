/**
 * Diff parsing and in-memory diff application, ported from gptdiff's
 * applydiff.py. The browser has no filesystem, so `applyDiff` operates on a
 * plain `{ path: content }` map instead of a project directory on disk.
 */

import {
  EXTENSION, FENCE, REPLACE, SEARCH, applyEditBlocks, elidesFile, infoTarget, isParsedEditBlock, isPatchFile, labelName, namesPath,
  readEditBlocks, writesDiff,
} from './editblocks.js';
import { extractDiffBlocks, splitLines } from './text.js';
import { anchorHunks, changedRows, narrowSites, repeated, withoutBlankEnd } from './anchored.js';
import { LineIndex, blockSites, indexedSites, worthIndexing } from './line-index.js';
import {
  PatchError, checkArguments, escapesRoot, headerPair, lineFraming, safeMapPath, safePath, startsFile, startsPatch, trim, trimEnd,
  trimStart,
} from './patch-syntax.js';

const hasOwn = (map, key) => Object.prototype.hasOwnProperty.call(map, key);

// Git frames patches with LF. Indexed Git hunks write literal line endings
// even for LF-only insertions into a CRLF file. Uniformly CRLF- or CR-framed
// patches and LF-only model edits still use logical lines. With mixed framing
// a CR in a body row is file data.
const INDEX_LINE = /^index [0-9a-f]+\.\.[0-9a-f]+(?: [0-7]+)?$/;
export function hasLiteralCR(patch) {
  const framing = lineFraming(patch);
  return framing === null || (framing === '\n' && hasGitIndex(patch));
}

/**
 * Whether the line endings in the rows of a patch for this file are data. If every line of the file ends the same way,
 * they say nothing, in whatever mixture a model or an editor left them. But they are data if Git wrote the patch and
 * its old rows still end like the file, or if a hunk removes a row and adds it again with another ending.
 * @param {string} patch
 * @param {string | undefined} original
 */
export function readsCR(patch, original) {
  if (!hasLiteralCR(patch)) return false;
  const framing = original && /[\r\n]/.test(original) ? lineFraming(original) : null;
  if (framing === null || /\r(?!\n)/.test(patch)) return true;
  const hasCR = patch.includes('\r');
  if (framing === '\r') return hasCR;
  const rows = contentLines(patch, true), body = rows.slice(rows.findIndex(isHunk));
  const isOld = row => /^[- ]/.test(row);
  // Chats and editors drop each CR from a Git patch. Without an old row, nothing shows it.
  if (!hasCR) return !body.some(isOld);
  return changesEndings(body) || (hasGitIndex(patch) && body.some(isOld)
    && body.every(row => !isOld(row) || row.endsWith('\r') === (framing === '\r\n')));
}

function changesEndings(rows) {
  let removed = new Set(), added = new Set();
  const other = text => text.endsWith('\r') ? text.slice(0, -1) : text + '\r';
  for (const row of rows) {
    const text = row.slice(1);
    if (row.startsWith('@@')) [removed, added] = [new Set(), new Set()];
    else if (row[0] === '-') removed.add(text);
    else if (row[0] === '+') added.add(text);
    if ((row[0] === '-' && added.has(other(text))) || (row[0] === '+' && removed.has(other(text)))) return true;
  }
  return false;
}

// Only the preamble can hold the index line. Added text may look like one.
export function hasGitIndex(patch) {
  const lines = patch.split(patch.includes('\n') ? /\r?\n/ : '\r');
  const start = lines.findIndex(line => line.startsWith('@@'));
  return lines.slice(0, start < 0 ? undefined : start).some(line => INDEX_LINE.test(line));
}

export function contentLines(text, literalCR) {
  if (!literalCR) return splitLines(text);
  const lines = text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/**
 * Parse unified diffs, Aider SEARCH/REPLACE edits, or path-labelled whole-file blocks.
 *
 * Handles file creations (`--- /dev/null`), deletions (`+++ /dev/null` or
 * "deleted file mode"), standard modifications, headerless LLM diffs, and the
 * `*** Begin Patch` envelopes with Add, Update and Delete File directives.
 *
 * @param {string} diffText
 * @returns {Array<[string, string]>} list of [filePath, patch] tuples
 * @throws {PatchError} for ambiguous Git paths, unsupported operations or malformed envelopes
 */
export function parseDiffPerFile(diffText) {
  const groups = parsePatchGroups(diffText, { complete: true }); // Only an apply function judges that.
  // This list has no way to report one bad path, so edit blocks stay all or nothing.
  if (groups.some(([path, [patch]]) => isParsedEditBlock(patch) && escapesRoot(path))) return [];
  return groups.map(([path, sections]) => {
    if (sections.length === 1) return [path, sections[0]];
    const eol = lineFraming(sections[0]) ?? '\n';
    // Update File envelopes carry the target outside each hunk body. Keep a
    // boundary in the public joined string so it can also be replayed directly.
    const joined = sections.map(patch => /^(?:diff --git |a\/|---?\s)/.test(patch)
      ? patch : `--- a/${path}\n+++ b/${path}\n${patch}`).join(eol);
    return [path, joined];
  });
}

/** @param {Section[]} diffs @returns {Array<[string,string[]]>} */
function groupSections(diffs) {
  const groups = new Map();
  for (const [path, patch] of diffs) {
    if (!groups.has(path)) groups.set(path, []);
    groups.get(path).push(patch);
  }
  return Array.from(groups);
}

// Git quotes path bytes with C escapes. Consecutive octal escapes form one
// UTF-8 sequence. A replacement character could select a different file.
function decodePath(label) {
  if (!label || label.includes('\0')) throw new PatchError('Invalid Git path');
  if (!label.startsWith('"')) return label;
  if (!/^"(?:[^"\\]|\\(?:[abtnvfr"\\]|[0-3][0-7]{2}))*"$/.test(label)) {
    throw new PatchError('Invalid quoted Git path');
  }
  const escapes = { a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r', '"': '"', '\\': '\\' };
  const path = label.slice(1, -1).replace(/(?:\\[0-3][0-7]{2})+|\\./g, escape => {
    if (escape.length === 2) return escapes[escape[1]];
    const bytes = Uint8Array.from(escape.slice(1).split('\\'), value => parseInt(value, 8));
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new PatchError('Invalid UTF-8 in quoted Git path');
    }
  });
  if (!path || path.includes('\0')) throw new PatchError('Invalid quoted Git path');
  return path;
}

// Git's diff.mnemonicPrefix names the two sides according to what is
// compared (e.g. index vs. worktree). Only strip those prefixes as a pair.
const gitPrefixes = new Set(['ab', 'ba', 'iw', 'wi', 'ci', 'ic', 'cw', 'wc', '12', '21']);

const isGitHeader = line => line.startsWith('diff --git ') || (line.startsWith('a/') && line.includes(' b/'));

function gitHeader(line) {
  if (!isGitHeader(line)) return null;
  const names = line.startsWith('diff --git ') ? line.slice('diff --git '.length) : line;
  // Git leaves spaces unquoted. The separator for a same-path edit is in
  // the middle, even if the path contains another literal " b/".
  const mid = (names.length - 1) / 2;
  const pair = names[mid] === ' ' ? [names.slice(0, mid), names.slice(mid + 1)] : trim(names).split(/[ \t\v\f]+/);
  if (pair.length !== 2) throw new PatchError('Ambiguous Git paths or unsupported rename');
  const [from, to] = pair.map(decodePath);
  if (from[1] === '/' && to[1] === '/' && gitPrefixes.has(from[0] + to[0])
      && from.length > 2 && from.slice(2) === to.slice(2)) {
    return { path: to.slice(2), from, to };
  }
  if (from && from === to) return { path: from, from, to }; // git diff --no-prefix
  throw new PatchError('Mismatched Git paths or unsupported rename');
}

function unifiedTarget(from, to, git, /** @type {ParseOptions} */ { anchored, lookup, ambiguous }) {
  function nameOf(match) {
    const raw = git || match[2] ? match[1] : trimEnd(match[1]);
    const name = decodePath(raw);
    if (name === '/dev/null' && raw !== name) throw new PatchError('Unexpected quoted /dev/null');
    return name;
  }
  const source = nameOf(from), dest = nameOf(to);
  const target = dest === '/dev/null' ? source : dest;
  if (!target || target === '/dev/null') throw new PatchError('Missing file path in unified diff');
  const stripPrefix = name => name.replace(/^[ab]\//, '');
  if (git) {
    const matches = (name, expected) => name === '/dev/null' || name === expected || stripPrefix(name) === git.path
      || name === git.path;
    if (!matches(source, git.from) || !matches(dest, git.to)) {
      throw new PatchError('Conflicting Git and unified diff paths');
    }
    return git.path;
  }
  if (source[1] === '/' && dest[1] === '/' && gitPrefixes.has(source[0] + dest[0])
      && source.length > 2 && source.slice(2) === dest.slice(2)) return dest.slice(2);
  if (source !== '/dev/null' && dest !== '/dev/null'
      && (anchored || (/^[ab]\//.test(source) && /^[ab]\//.test(dest)))
      && stripPrefix(source) !== stripPrefix(dest)) {
    throw new PatchError('Conflicting paths in file headers');
  }
  if (!stripPrefix(target)) throw new PatchError('Missing file path in unified diff');
  // Identical names can mean a real directory called a or b. Only the files can tell.
  if (lookup && source === dest && stripPrefix(target) !== target && lookup(target) !== undefined) {
    if (lookup(stripPrefix(target)) === undefined) return target;
    ambiguous?.add(stripPrefix(target));
  }
  return stripPrefix(target);
}

// Models often invent the hashes. Only INDEX_LINE makes a section literal.
const METADATA = /^(?:(?:old|new|new file|deleted file) mode [0-7]+|(?:(?:dis)?similarity )?index [^\n]*)$/;
const METADATA_NAME = /^(?:(?:old|new|new file|deleted file) mode|(?:(?:dis)?similarity )?index) /;
const SPECIAL_MODE = /^(?:(?:old|new|new file|deleted file) mode|index [^ ]+) (?:120000|160000)[ \t]*$/;
// A Git section names its operation in the metadata, and again in the header pair.
const modeOperation = line => ({ 'new file mode ': 'create', 'deleted file mode ': 'delete' })[line.match(/^(?:new|deleted) file mode (?=[0-7]+$)/)?.[0]];

// The number of edits in one section. Without a hunk, it is one edit.
const edits = lines => lines.filter(line => line.startsWith('@@')).length || 1;

// Translate envelope operations into the same sections as unified diffs.
// Parse the entire input before applying anything, so a malformed directive
// cannot leave a previous operation (particularly Delete File) in effect.
function parseEnvelopes(lines, anchored, /** @type {Salvage | undefined} */ salvage) {
  /** @type {Section[]} */
  const diffs = [];
  let inside = false, operation = null, path = null, body = [];
  let broken = null;
  let outside = [], above = 0;
  function leave() {
    salvage?.outside.push({ before: above, lines: outside });
    outside = [];
  }
  function refuse(message) {
    if (!salvage) throw new PatchError(message);
    broken ??= new PatchError(message);
  }
  function dropBlankTail() {
    while (body.at(-1) === '') body.pop();
  }
  function finish() {
    dropBlankTail();
    if (operation === 'Add' && body.some(line => !line.startsWith('+'))) refuse('Expected + lines in Add File');
    if (operation === 'Delete' && body.length) refuse('Unexpected Delete File contents');
    if (operation === 'Update' && !body.some(line => /^[-+]/.test(line))) refuse('Empty Update File');
    if (broken) {
      diffs.push([path, [`*** ${operation} File: ${path}`, ...body].join('\n'), broken]);
    } else if (operation === 'Add') {
      const header = `--- /dev/null\n+++ b/${path}`;
      // In an Add File envelope each + is a required marker. Carry that
      // information through the public patch string for literal + lines.
      const label = body.some(doubledPlus) ? ' *** Add File' : '';
      const hunk = body.length ? `\n@@ -0,0 +1,${body.length} @@${label}\n${body.join('\n')}` : '';
      diffs.push([path, header + hunk]);
    } else if (operation === 'Delete') {
      diffs.push([path, `--- a/${path}\n+++ /dev/null`]);
    } else if (operation === 'Update') {
      const first = skipBlank(body, 0);
      if (body[first].startsWith('@@')) body.splice(0, first);
      if (!body[0].startsWith('@@') && !salvage) body.unshift('@@');
      const section = [];
      for (let i = 0; i < body.length;) {
        const hunk = readCountedHunk(body, i);
        section.push(...(hunk?.rows ?? [body[i]]));
        i = hunk?.end ?? i + 1;
      }
      // Without its line feed, the CRLF of a last row would look like a lone carriage return.
      diffs.push([path, section.join('\n') + (section.at(-1).endsWith('\r') ? '\n' : ''), null, true]);
    }
    if (operation) above += edits(body);
    operation = path = broken = null;
    body = [];
  }
  for (const [i, line] of lines.entries()) {
    const marker = trimEnd(line);
    if (line === SEARCH || (!inside && (startsFile(lines, i) || line.startsWith('@@')))) {
      throw new PatchError('Mixed envelope and other edits');
    }
    if (marker === '*** Begin Patch') {
      if (inside) throw new PatchError('Nested Begin Patch');
      inside = true;
      leave();
    } else if (!inside) outside.push(line);
    else {
      const directive = /^\*\*\* (Add|Delete|Update) File:([^\n]*)$/.exec(marker);
      if (marker === '*** End Patch') {
        finish();
        inside = false;
      } else if (directive) {
        finish();
        operation = directive[1];
        path = trim(directive[2]);
        if (!path || /[\t\0]/.test(path)) throw new PatchError('Invalid file path in patch envelope');
      } else if (marker === END_OF_FILE && operation === 'Update') {
        if (anchored) dropBlankTail();
        body.push(END_OF_FILE);
      } else if (!operation && !marker) {
        continue;
      } else if (!operation) {
        throw new PatchError('Unexpected patch directive');
      } else if (marker.startsWith('***')) {
        refuse('Unexpected patch directive');
        body.push(line);
      } else {
        if (anchored && line.startsWith('@@')) dropBlankTail();
        // Envelope hunk labels may name a function instead of line numbers.
        // Write them as a Git section label, which survives a replay.
        body.push(!line.startsWith('@@') ? line : salvage ? line.replace(/\r$/, '')
          : HUNK_HEADER_RE.test(line) || marker === '@@' ? marker : '@@ @@ ' + trim(line.slice(2)));
      }
    }
  }
  if (inside && !salvage) throw new PatchError('Missing End Patch');
  if (inside) {
    salvage.cutOff = true;
    finish();
  }
  leave();
  return diffs;
}

const holdsEnvelope = lines => lines.some(line => trimEnd(line) === '*** Begin Patch');

const isPatchHeader = (lines, i) => /^(?:diff --git |\*\*\* Begin Patch[ \t\r\v\f]*$)/.test(lines[i])
  || (lines[i].startsWith('--- ') && !!lines[i + 1]?.startsWith('+++ '));

// The same with the misspelled pairs that models write. They count beside a fence.
const isLooseHeader = (lines, i) => isPatchHeader(lines, i) || !!headerPair(lines, i);

// A text that starts with a patch. A model may drop the marker above "a/x", but "a/x" alone is a label.
const RAW_PATCH = /^(?:diff --git |a\/[^\r\n]*(?: b\/|(?:\r\n|\r|\n)\+\+\+ )|---?\s|@@|\*\*\* Begin Patch)/;

// A Markdown file can contain a diff fence as hunk context. Unwrap only
// when no patch header precedes the first fence. An unindented ```diff fence is
// no hunk row, so it still overrides a raw sketch above it.
function unwrapFences(diffText, complete, /** @type {Salvage | undefined} */ salvage = undefined, labelled = new Map()) {
  if (!/```|~~~/.test(diffText) || RAW_PATCH.test(trimStart(diffText))) return diffText;
  const lines = splitLines(diffText);
  const header = lines.findIndex((_, i) => isPatchHeader(lines, i));
  const fence = lines.findIndex(line => trimStart(line).startsWith('```'));
  if (header >= 0 && header < fence && !/^```[ \t]*diff\b/.test(lines[fence])) return diffText;
  const { text, rest, open, outside: around } = labelPatchFences(diffText, salvage, labelled);
  // With mixed line endings, a CR inside a row is data. This row outside the fences says so.
  const blocks = extractDiffBlocks(salvage && lineFraming(diffText) === null ? '@@\n' + text : text);
  const body = blocks.join('\n');
  const rows = splitLines(body);
  const hasPatch = rows.some((line, i) => line.startsWith('@@') || isPatchHeader(rows, i));
  if (!blocks.length || !(hasPatch || header < 0)) return diffText;
  if (open && !complete && !salvage) throw new PatchError('Unclosed diff fence');
  const outside = rest.findIndex((line, i) => line === SEARCH || isLooseHeader(rest, i));
  if (outside >= 0 && (/^(?:<|\*)/.test(rest[outside])
      || (!salvage && rest.some((line, i) => i > outside && line.startsWith('@@'))))) {
    throw new PatchError('Edits outside the diff fences');
  }
  if (salvage) Object.assign(salvage, { cutOff: open, fenced: true, outside: around });
  return body;
}

// Models also wrap a patch in a bare or ```patch fence. Label these like ```diff
// fences. `rest` holds the lines below the first of them which belong to none.
// `open` tells that the last one is never closed. `outside` is the text around them. See Salvage.
// `labelled` holds the rows of the fences below a path whose text is a diff, in any language.
const OPENS_PATCH = /^(?:`{4,}|~{3,})[ \t]*(?:diff|patch)(?:[ \t]|$)/;
function labelPatchFences(diffText, /** @type {Salvage | undefined} */ salvage, labelled) {
  const eol = salvage && !diffText.includes('\n') ? '\r' : '\n';
  const lines = diffText.split(eol);
  const rest = [], outside = [{ before: 0, lines: [] }];
  let current = salvage?.only ?? null; // The file of the last fence
  let indent = null, run = '```', opener = '', found = false, other = false, start = 0, above = 0;
  for (const [i, line] of lines.entries()) {
    const fence = trim(line);
    if (indent !== null) {
      if (salvage && (isHeaderLine(line) || !/^[-+ @]/.test(line))) current = looseName(line, salvage.lookup) ?? current;
      if ([run, indent + run].includes(trimEnd(line))) {
        if (run !== '```') lines[i] = '```';
        indent = null;
        above += edits(lines.slice(start, i));
      }
      continue;
    }
    const opened = labelled.has(i) || OPENS_PATCH.test(fence) || (salvage && /^```(?:diff|patch)[ \t]+[^ \t]/.test(fence)) ? FENCE.exec(trimEnd(line)) : null;
    if (opened || /^```[ \t]*diff$/.test(fence) || (!other && /^```[ \t]*(?:patch)?$/.test(fence) && patchBelow(lines, i + 1))
        || (!other && /^```[ \t]*patch$/.test(fence) && hunkInside(lines, i + 1))
        // Without this, the line that closes the fence could pass for a row of a Markdown file.
        || (salvage && !other && /^```[^`]*$/.test(fence) && (trim(nextRow(lines, i)).startsWith('@@') || patchBelow(lines, i + 1))
          && (fence === '```' || fence === opener || lastLabel(outside.at(-1).lines, salvage.lookup) || namesTarget(outside.at(-1).lines, lines, i + 1)))) {
      run = opened?.[1] ?? '```';
      opener = fence;
      indent = line.slice(0, line.indexOf(run));
      lines[i] = indent + '```diff';
      // Keep a label that names the file of a hunk without a header.
      const named = !salvage || patchBelow(lines, i + 1) || looseName(nextRow(lines, i), salvage.lookup);
      const info = named ? null : fenceName(trimEnd(line), salvage.lookup);
      const label = named ? null : info ? { name: info, line: '`' + info + '`' }
        : labelAbove(outside.at(-1).lines, current, salvage.lookup);
      if (label) {
        current = label.name;
        lines[i] += eol + label.line;
        // Nothing else has this name, so the line is no edit of its own.
        const text = outside.at(-1).lines, row = text.lastIndexOf(label.line);
        if (row >= 0 && !text.slice(row + 1).some(trim)) text.length = row;
      }
      outside.push({ before: 0, lines: [] });
      found = true;
      other = false;
      start = i;
      continue;
    }
    outside.at(-1).before = above;
    outside.at(-1).lines.push(line);
    if (fence.startsWith('```')) other = !other || fence !== '```';
    if (found) rest.push(trimEnd(line));
  }
  return { text: lines.join(eol), rest, open: indent !== null, outside };
}

// One half of a header pair, or a line of another format that names the file.
const LONE_HEADER = /^(?:---|\+\+\+|(Index:|\*\*\* (?:Add|Delete|Update) File:))[ \t]+([^\t]+)/;

/**
 * The file that a line names, although it is no complete header.
 * @param {string} line
 * @param {(path: string) => string | undefined} lookup
 */
function looseName(line, lookup) {
  const match = LONE_HEADER.exec(line);
  if (!match) return labelName(line, lookup);
  let name = trimEnd(match[2]);
  try {
    name = decodePath(name);
  } catch {
    return null;
  }
  const plain = /^[ab]\/./.test(name) ? name.slice(2) : name;
  if (match[1] || name === '/dev/null' || (lookup(name) !== undefined && (plain === name || lookup(plain) === undefined))) return name;
  // "--- old" can also be a removed comment, or a line between two paragraphs.
  return plain !== name || namesPath(name) || lookup(name) !== undefined ? plain : null;
}

/** The file that the info string of a fence names. */
const fenceName = (line, lookup) => labelName(infoTarget(trim(FENCE.exec(line)?.[2] ?? '')), lookup);

// The text between two patches without the closed code fences in it. A name in an example or in the output of a
// command says nothing about the next hunk.
function withoutExamples(lines) {
  const kept = [];
  for (let i = 0; i < lines.length; i++) {
    const fence = FENCE.exec(trimEnd(lines[i]));
    const end = fence ? lines.findIndex((line, j) => j > i && trimEnd(line) === fence[1]) : -1;
    if (end < 0) kept.push(lines[i]);
    else i = end;
  }
  return kept;
}

/** @returns {Label | null} the last line that names a file */
function lastLabel(lines, lookup) {
  const text = withoutExamples(lines);
  for (let i = text.length - 1; i >= 0; i--) {
    const name = looseName(text[i], lookup);
    if (name) return { name, line: text[i] };
  }
  return null;
}

// Stands above such a hunk. No file has this name.
const UNCLEAR = '*** Update File: /dev/null';

// The words of a sentence that could be names of files. Those in backticks are kept as they are.
function fileWords(line) {
  return [...line.matchAll(/`([^`]+)`|[^ \t`*"'(),:;<>{}|=!?\u2013\u2014]+/g)].map(([word, quoted]) => {
    const text = quoted ?? word.replace(/\.+$/, '').replace(/^[[_~]+(.+?)[\]_~]+$/, '$1').replace(/^\[+([^\]]+)$|^([^[]+?)\]+$/, '$1$2');
    return { text: text.replace(/^\.\//, ''), quoted: quoted !== undefined };
  });
}

// Whether a word names a file of the map. A capital tells Makefile from an ordinary word.
const isKnown = ({ text, quoted }, lookup) => lookup(text) !== undefined
  && (quoted || namesPath(text) || (text.length > 1 && /[A-Z]/.test(text)));

/**
 * Whether a sentence speaks of a file, as in "Now `g.js`:".
 * @param {string} line
 * @param {string | null} path
 * @param {(path: string) => string | undefined} lookup
 * @returns {boolean | null} false if it speaks only of other files than `path`, null if of none
 */
function speaksOf(line, path, lookup) {
  line = trim(line);
  if (path?.includes(' ') && line.includes(path)) return true;
  const ending = name => /\.[A-Za-z0-9]+$/.exec(name ?? '')?.[0];
  let found = null;
  for (const word of fileWords(line)) {
    const { text, quoted } = word, known = isKnown(word, lookup);
    // People shorten a path.
    if (text === path || (!known && path?.endsWith('/' + text) && namesPath(text))) return true;
    const marked = quoted || line.endsWith(':');
    if (known || (namesPath(text) && !text.includes('//') && (text.includes('/') ? marked || EXTENSION.test(text)
      // Node.js is no file.
      : path !== null && ending(text) === ending(path) && (marked || !/^[A-Z]/.test(text))))) found = false;
  }
  return found;
}

/**
 * The label above a hunk. If a sentence below it speaks of another file, or of another one than `current` without a
 * label, the hunk may not belong to that file. But it is not certain that it belongs to the other one.
 * @param {string[]} lines
 * @param {string | null} current the file of the edits above
 * @param {(path: string) => string | undefined} lookup
 * @returns {Label | null}
 */
function labelAbove(lines, current, lookup) {
  const label = lastLabel(lines, lookup), path = label?.name ?? current;
  for (const line of withoutExamples(lines).reverse()) {
    if (line === label?.line) break;
    const same = speaksOf(line, path, lookup);
    if (same === false) return { name: '/dev/null', line: UNCLEAR };
    if (same) break;
  }
  return label;
}

// The end of the hunk rows from `i` on, without blank rows below them. With a `lookup`, a line that names a file ends them.
function looseEnd(lines, i, lookup = null) {
  const start = i;
  while (i < lines.length && (/^(?:[-+ \\]|$)/.test(lines[i]) || trimEnd(lines[i]) === END_OF_FILE) && !headerPair(lines, i)
    && !(lookup && isHeaderLine(lines[i]) && looseName(lines[i], lookup))) i++;
  while (i > start && !trim(lines[i - 1])) i--;
  return i;
}

const isChanged = line => /^[-+]/.test(line);
// In prose, a row with a - or + can be an item of a list. A removed row above an added one is an edit.
const startsRows = (lines, i, certain) => isChanged(lines[i]) && (certain || (lines[i][0] === '-' && lines[i + 1]?.[0] === '+'));
const isItem = line => /^[-+] [^ ]/.test(line); // It can be an item of a list.
// Rows below a label can also only add or only remove lines. A list has a - with one space, and no context rows.
function changesRows(rows) {
  // Git writes --- and a list of files below a commit message.
  const stat = rows.findIndex((row, i) => trimEnd(row) === '---' && /^ .*\| +(?:[0-9]|Bin )/.test(rows[i + 1] ?? ''));
  if (stat >= 0) rows = rows.slice(0, stat);
  return rows.some(row => row[0] === '+' || /^-(?! [^ ]|-*[ \t]*$)/.test(row))
    || (rows.some(row => row[0] === '-') && rows.some(row => /^ [^ ]/.test(row)));
}
// A line of a patch. Unlike a label in prose, it cannot be followed by a list.
const DELETES = /^\*\*\* Delete File:/;
const isHeaderLine = line => /^(?:---|\+\+\+|\*\*\*)[ \t]/.test(line);
const UNSUPPORTED = /^(?:(?:rename|copy) (?:from|to) |GIT binary patch|Binary files )/;

function attempt(check) {
  try {
    return check();
  } catch (error) {
    if (error instanceof PatchError) return null;
    throw error;
  }
}

/**
 * One edit in text without a usable structure. `path` is the file that the text names, and `head`
 * the lines that name it. They are `complete` if they are a header that every function can read.
 * @typedef {{path: string | null, head: string[], complete: boolean, text: string}} LooseEdit
 */
/**
 * Find every edit in text without a usable structure, whatever its format.
 * @param {string[]} lines
 * @param {(path: string | null) => string | undefined} lookup
 * @param {string[]} [source] the lines as they stand in the reply
 * @returns {LooseEdit[]}
 */
function scanEdits(lines, lookup, source = lines) {
  // An example without a path can show the output of a test, with a - row above a + row. It is an edit if the file that
  // the text above names has the - row.
  const quotesRows = (inner, above) => {
    const names = [...path !== null ? [path] : [], ...fileWords(above).filter(word => isKnown(word, lookup)).map(({ text }) => text)];
    const removed = inner.filter((row, j) => startsRows(inner, j, false)).map(row => trim(row.slice(1))).filter(Boolean);
    return removed.length > 0 && names.some(name => {
      const rows = new Set(splitLines(lookup(name) ?? '').map(trim));
      return removed.some(row => rows.has(row));
    });
  };
  const edits = [];
  let path = null, head = [], complete = false;
  let named = -1, last = -1; // The line that named the file, and the last one with text
  let pending = false; // No edit follows the header yet.
  let rows = false; // Rows below this line need no @@ line.
  let fence = null;
  const add = (from, to, above = head) => {
    edits.push({ path, head: above, complete, text: source.slice(from, to).join('\n') });
    pending = false;
  };
  const close = () => {
    if (pending) edits.push({ path, head: [], complete, text: head.join('\n') });
    pending = false;
  };
  const enter = (name, above, row, isHeader = false) => {
    close();
    [path, head, named, complete, pending, rows] = [name, above, row, isHeader, isHeader, isHeader];
  };
  const isUnmarked = i => trim(lines[i] ?? '') !== '' && !/^(?:@@|\*\*\*)/.test(lines[i]) && lines[i] !== SEARCH
    && !FENCE.test(lines[i]) && !startsFile(lines, i) && !looseName(lines[i], lookup);
  // Rows in the middle can lack their markers.
  const rowsEnd = i => {
    let end = looseEnd(lines, i, lookup);
    for (let next = end; isUnmarked(next);) {
      next++;
      if (/^[-+ \\]/.test(lines[next] ?? '')) next = end = looseEnd(lines, next, lookup);
    }
    return end;
  };
  for (let i = 0; i < lines.length;) {
    const line = lines[i], pair = headerPair(lines, i);
    const directive = /^\*\*\* (Add|Delete|Update) File:/.exec(line)?.[1];
    const opened = fence === null ? FENCE.exec(line) : null;
    let end = i + 1;
    if (line === SEARCH) {
      while (end < lines.length && lines[end - 1] !== REPLACE && lines[end] !== SEARCH) end++;
      add(i, end);
    } else if (pair) {
      const name = attempt(() => unifiedTarget(...pair, null, { lookup }));
      if (pending && head.length && isGitHeader(head[0])) {
        path ??= name;
        head.push(...source.slice(i, i + 2));
        rows = true;
      } else enter(name, source.slice(i, i + 2), i, true);
      end = i + 2;
    } else if (isGitHeader(line)) {
      enter(attempt(() => gitHeader(line))?.path ?? null, [source[i]], i, true);
    } else if (pending && (METADATA.test(line) || UNSUPPORTED.test(line))) {
      head.push(source[i]);
    } else if (isSignature(lines, i)) {
      rows = false;
    } else if (isHunk(line)) {
      const counted = countedHunkEnd(lines, i, j => isPathPair(lines[j] ?? '', lines[j + 1] ?? ''));
      if (counted === null) end = rowsEnd(end);
      else end = /^[-+ \\]/.test(lines[counted] ?? '') || isUnmarked(counted) ? rowsEnd(counted) : counted;
      if (lines[end]?.startsWith('\\')) end++;
      add(i, end);
    } else if (/^\*\*\* (?:Begin|End) Patch[ \t\r\v\f]*$/.test(line)) {
      enter(null, [], i);
    } else if (directive) {
      enter(looseName(line, lookup), [source[i]], i);
      if (directive === 'Add') end = rowsEnd(end);
      while (directive === 'Delete' && lines[end]?.startsWith('-') && !isSignature(lines, end)) end++;
      if (directive === 'Update') pending = rows = true;
      else add(i, end, []);
    } else if (fence !== null && trimEnd(line) === fence) {
      fence = null;
      rows = false;
    } else if (opened) {
      const info = trim(opened[2]), isPatch = /^(?:diff|patch)$/.test(info);
      while (end < lines.length && trimEnd(lines[end]) !== opened[1]) end++;
      const inner = lines.slice(i + 1, end);
      const inHeader = labelName(infoTarget(info), lookup);
      const isPlain = !isPatch && (inner.length || end < lines.length) && !inner.some((row, j) => row === SEARCH || row.startsWith('@@') || startsPatch(inner, j));
      if (isPlain && (inHeader || (path !== null && !complete && last === named))) {
        if (inHeader) enter(inHeader, [], i);
        end = Math.min(end + 1, lines.length);
        add(i, end);
      } else if (isPlain && !pending && !inner.some(row => looseName(row, lookup)) && !quotesRows(inner, lines[last] ?? '')) end = Math.min(end + 1, lines.length);
      else {
        fence = opened[1];
        rows = isPatch;
        end = i + 1;
      }
    } else {
      const name = looseName(line, lookup);
      if (name) {
        enter(name === '/dev/null' ? null : name, [source[i]], i);
        rows = isHeaderLine(line);
      } else if (rows ? /^[-+ ]/.test(line) : startsRows(lines, i, false)) {
        end = Math.max(end, looseEnd(lines, i, lookup));
        if (lines.slice(i, end).some(isChanged)) add(i, end);
      } else if (fence === null && path !== null && !complete && /^[-+ ]/.test(line)) {
        end = Math.max(end, looseEnd(lines, i, lookup));
        if (changesRows(lines.slice(i, end))) add(i, end);
      } else if (trim(line)) rows = fence !== null && rows;
    }
    if (trim(line)) last = i;
    i = end;
  }
  close();
  return edits;
}

/**
 * Every edit in a reply that readReply() refuses, or in the text beside a patch. A patch can also be indented.
 * @param {string} text
 * @param {(path: string | null) => string | undefined} lookup
 */
export function looseEdits(text, lookup) {
  const lines = splitLines(text);
  const found = scanEdits(lines, lookup);
  const indent = lines.map(line => /^([ \t]+)(?:@@|--- |diff --git |\*\*\* Begin Patch|<<<<<<< SEARCH)/.exec(line)?.[1]).find(Boolean);
  if (!indent || found.some(({ path }) => path !== null)) return found;
  const dedented = scanEdits(lines.map(line => line.startsWith(indent) ? line.slice(indent.length) : trim(line)), lookup, lines);
  return dedented.length < found.length ? found : dedented;
}

function nextRow(lines, i) {
  while (++i < lines.length && !trim(lines[i]));
  return lines[i] ?? '';
}

// Whether the text above a fence has the path in the file header that the fence starts with.
function namesTarget(above, lines, i) {
  while (i < lines.length && !trim(lines[i])) i++;
  const pair = headerPair(lines, i);
  const path = attempt(() => pair ? unifiedTarget(...pair, null, {}) : gitHeader(trimEnd(lines[i] ?? ''))?.path);
  return !!path && withoutExamples(above).some(line => line.includes(path));
}

function patchBelow(lines, i) {
  while (i < lines.length && !trim(lines[i])) i++;
  return i < lines.length && isLooseHeader(lines, i);
}

// A ```patch fence can also hold a hunk without a file header, like a ```diff fence.
function hunkInside(lines, i) {
  while (i < lines.length && !/^(?:@@|```)/.test(trim(lines[i]))) i++;
  return trim(lines[i] ?? '').startsWith('@@');
}

// GNU diff -N marks an absent file with the Unix epoch instead of /dev/null.
function isEpoch(header) {
  const stamp = /\t([0-9]{4}-[0-9]{2}-[0-9]{2}) ((?:[01][0-9]|2[0-3]):[0-9]{2}:[0-9]{2})(?:\.0+)? ([-+][0-9]{2})([0-9]{2})[ \t]*$/.exec(header);
  return !!stamp && Date.parse(`${stamp[1]}T${stamp[2]}${stamp[3]}:${stamp[4]}`) === 0;
}

/**
 * One file section of a reply. Only a caller that reports on each hunk gets the error of a
 * section that cannot be used. `bare` marks hunks without a complete header, as in an Update File.
 * `label` is a line above them that names a file all the same.
 * @typedef {[path: string, patch: string, error?: PatchError | null, bare?: boolean, label?: Label | null]} Section
 * @typedef {{name: string, line: string}} Label
 */
/**
 * What that caller also gets in place of an error. `cutOff` tells that rows can be missing at the
 * end, `fenced` that the patch is the content of fences. `outside` collects the text that belongs to
 * no section, with the number of edits above it. Without another name, a hunk belongs to the file `only`.
 * @typedef {{lookup: (path: string | null) => string | undefined, only: string | null, cutOff: boolean, fenced: boolean,
 *   outside: {before: number, lines: string[]}[]}} Salvage
 */
/**
 * `lookup` returns a file's current text. It settles headers which could also be
 * content, or name a real a/ or b/ directory. `ambiguous` collects unsettled paths.
 * `complete` tells that the text cannot be cut off.
 * @typedef {{anchored?: boolean, lookup?: (path: string | null) => string | undefined, ambiguous?: Set<string>, complete?: boolean,
 *   salvage?: Salvage, onLoose?: () => void}} ParseOptions `onLoose` is called for text that is no part of a diff
 * @param {string} diffText
 * @param {ParseOptions} [options]
 * @returns {Array<[string,string[]]>}
 * @throws {PatchError} Anchored callers never get an empty list for a refused reply.
 */
export function parsePatchGroups(diffText, options = {}) {
  const { anchored = false } = options;
  if (anchored && diffText.includes('\0')) throw new PatchError('Invalid patch');
  if (diffText.startsWith('\ufeff')) diffText = diffText.slice(1);
  const { lookup } = options;
  /** @type {import('./editblocks.js').FencedPatch[] | undefined} */
  const patches = anchored ? [] : undefined;
  const fences = new Map();
  const edits = readEditBlocks(diffText, false, patches, options.complete, fences);
  if (anchored && edits?.length === 0) throw new PatchError('Incomplete, unlabelled or mixed edit formats');
  if (edits !== null) {
    if (lookup) {
      if (edits.some(edit => writesDiff(lookup(edit.path), edit))) throw new PatchError('A whole-file block holds a diff');
      checkOutside(salvageReply(diffText, options));
    }
    // The edit-block protocol already replays all blocks for one path atomically.
    return groupSections(edits.map(({path, patch}) => [path, patch]))
      .map(([path, blocks]) => [path, [blocks.join('\n')]]);
  }
  if (!lookup) {
    const sections = readSections(diffText, patches, fences, options);
    // Without the files nothing tells whether they have the path.
    const named = attempt(() => nameHunks(diffText, patches, { ...options, lookup: () => undefined }, sections, true));
    return groupSections(named ?? sections);
  }

  /** @type {Section[] | undefined} */
  let sections;
  let refusal, loose = false;
  try {
    sections = readSections(diffText, patches, fences, { ...options, onLoose: () => { loose = true; } });
  } catch (error) {
    if (!(error instanceof PatchError)) throw error;
    refusal = error;
  }
  if (loose || fences.size || /```|~~~/.test(diffText)) sections = nameHunks(diffText, patches, options, sections) ?? sections;
  if (!sections) throw refusal;
  return groupSections(sections);
}

/** @returns {Section[]} */
function readSections(diffText, patches, fences, options) {
  const raw = patches ? diffText : unwrapFences(diffText, options.complete, undefined, fences);
  const parts = patches?.length ? patches : [{ text: raw, framing: lineFraming(diffText), open: raw === diffText }];
  const sections = parts.flatMap(({ text, framing }) => parseSections(text, framing, options));
  // Only the end of an unfenced reply can be missing. An envelope has its own end.
  const { text, open } = parts.at(-1);
  if (open && !options.complete && sections.length && !holdsEnvelope(splitLines(text))) {
    const [path, last] = sections.at(-1);
    inSection(path, null, () => refuseCutOff(last));
  }
  return sections;
}

/** @param {string} diffText @param {ParseOptions} options */
const salvageReply = (diffText, { lookup }) => attempt(() => readReply(diffText, { lookup, ambiguous: new Set(), only: null }));

/** Refuse a reply with an edit that no section holds. It would be lost without a word. */
function checkOutside(reply) {
  if (reply?.beside.length) throw new PatchError('Edits outside the patch');
}

/**
 * Give each hunk without a complete header to the file that a line above it names, as applyPartial() does.
 * @param {string} diffText
 * @param {import('./editblocks.js').FencedPatch[] | undefined} patches
 * @param {ParseOptions} options
 * @param {Section[] | undefined} sections what the headers alone tell
 * @param {boolean} [anyName] accept a path that `lookup` does not know
 * @returns {Section[] | undefined} nothing if no other line names a file
 * @throws {PatchError} if the file of an edit is unclear
 */
function nameHunks(diffText, patches, options, sections, anyName = false) {
  const { lookup } = options;
  // A mail or a commit above a Git diff may quote a change.
  if (/^(?:From|commit) [0-9a-f]{7,}/.test(diffText) && !/^(?:```|~~~)/m.test(diffText)) diffText = diffText.replace(/^[^]*?^(?=diff --git )/m, '');
  const reply = salvageReply(diffText, options);
  const count = list => list.reduce((sum, [, patch]) => sum + edits(splitLines(patch)), 0);
  const changes = list => list.reduce((sum, [, patch]) => sum + splitLines(patch).filter(isChanged).length, 0);
  if (!reply) {
    if (sections && looseEdits(diffText, lookup).length > (sections.length && count(sections))) throw new PatchError('An edit has no usable form');
    if (conflictingLabels(diffText, lookup).size) throw LABEL_CONFLICT;
    return undefined;
  }
  checkOutside(reply);
  const failed = reply.sections.find(([, , error]) => error)?.[2];
  const conflict = reply.sections.some(([, , error]) => error === LABEL_CONFLICT);
  if (conflict) throw LABEL_CONFLICT;
  // A later fence can name the file of an earlier one again, which has headers.
  const isBare = ({ text }) => {
    const rows = splitLines(text), at = rows.findIndex(row => row.startsWith('@@'));
    return at >= 0 && !rows.slice(0, at).some((_, i) => startsFile(rows, i));
  };
  if (!reply.sections.some(([path]) => path === null) && (sections || !patches?.some(isBare))) {
    const isShort = sections && (count(sections) < count(reply.sections) || changes(sections) < changes(reply.sections));
    // A fence in another language can hold a second patch.
    if (patches?.length && isShort) throw new PatchError('Edits outside the patch');
    if (patches || !isShort || !/```|~~~/.test(diffText)) return undefined;
  }
  if (failed) throw failed;
  if (reply.cutOff) throw new PatchError('The reply is cut off');
  const lines = splitLines(diffText);
  // Anchored callers never guess that a later fence continues the file of an earlier one.
  if (patches?.some((patch, i) => patch.path === null && /^\s*@@/.test(patch.text) && !lastLabel(lines.slice(patches[i - 1]?.end ?? 0, patch.row), lookup))) throw new PatchError('Hunk without a file header');
  return reply.sections.flatMap(([path, patch, , , label]) => {
    if (path === null && (!label || label.name === '/dev/null' || (!anyName && lookup(label.name) === undefined))) throw new PatchError('Hunk without a file header');
    // The label line becomes two header lines.
    const text = path !== null ? patch : patch.slice(label.line.length)
      .replace(/^(?:\r\n|\r|\n)/, eol => `--- ${headerName('a/' + label.name)}${eol}+++ ${headerName('b/' + label.name)}${eol}`);
    return parseSections(text, lineFraming(text), options);
  });
}

// Git quotes a path that a header line could not hold as it is.
export function headerName(path) {
  if (!/["\\\x00-\x1f\x7f]|^[ ]|[ ]$/.test(path)) return path;
  const names = { '\t': 't', '\n': 'n', '\r': 'r', '"': '"', '\\': '\\' };
  return `"${path.replace(/["\\\x00-\x1f\x7f]/g, c => '\\' + (names[c] ?? c.charCodeAt(0).toString(8).padStart(3, '0')))}"`;
}

const LABEL_CONFLICT = new PatchError('The line above a fence and the file header name different files');

/**
 * The files whose header stands below a line that names another file, each with that name.
 * @param {string} diffText
 * @param {(path: string | null) => string | undefined} lookup
 * @returns {Map<string, string>}
 */
function conflictingLabels(diffText, lookup) {
  const lines = splitLines(diffText), found = new Map();
  let above = '';
  const compare = (inner, info) => {
    // One word without backticks is often no name, as in "Patch".
    const isPath = (name, line) => name && (namesPath(name) || line.startsWith('`')) && !isPatchFile(name);
    const labels = [infoTarget(info), above].map(line => [labelName(line, lookup), line])
      .filter(([name, line]) => isPath(name, line)).map(([name]) => name);
    above = '';
    if (!labels.length) return;
    const at = inner.findIndex((line, j) => line.startsWith('@@') || headerPair(inner, j)), pair = headerPair(inner, at);
    const path = pair && attempt(() => unifiedTarget(...pair, null, { lookup }));
    const agrees = name => name === path || path.endsWith('/' + name) || name.endsWith('/' + path);
    const other = path && labels.find(name => !agrees(name) && !agrees(name.replace(/^[ab]\//, '')));
    if (other) found.set(path, other);
  };
  for (let i = 0; i < lines.length; i++) {
    const fence = FENCE.exec(lines[i]);
    if (fence) {
      const start = i;
      while (++i < lines.length && trimEnd(lines[i]) !== fence[1]);
      compare(lines.slice(start + 1, i), trim(fence[2]));
    } else if (startsPatch(lines, i)) compare(lines.slice(i, i + 16), '');
    else if (trim(lines[i])) above = lines[i];
  }
  return found;
}

const MISSING_ENDS = ['```', '>>>>>>> REPLACE', '>>>>>>> REPLACE\n```', '=======\n>>>>>>> REPLACE', '=======\n>>>>>>> REPLACE\n```'];

/**
 * Read a reply for a caller that reports on each hunk. Sections stay in order, one for each
 * edit block. One that cannot be used does not stop the others.
 * @param {string} diffText
 * @param {{lookup: (path: string | null) => string | undefined, ambiguous: Set<string>, only: string | null}} options
 *   `only` is the file of hunks and SEARCH blocks that name none.
 * @returns {{sections: Section[], format: 'unified' | 'envelope' | 'blocks', cutOff: boolean,
 *   beside: (LooseEdit & {before: number, follows: string | null})[]}} `beside` holds the edits outside the sections, with the
 *   number of those above them and the file of the last one.
 * @throws {PatchError} if the formats are mixed, or an edit is incomplete or has no usable form
 */
export function readReply(diffText, { lookup, ambiguous, only }) {
  if (diffText.startsWith('\ufeff')) diffText = diffText.slice(1);
  const unnamed = only !== null;
  /** @type {Salvage} */
  const salvage = { lookup, only, cutOff: false, fenced: false, outside: [] };
  const beside = (/** @type {Section[]} */ sections) => {
    // An edit without a name of its own follows the file above it.
    const names = sections.flatMap(([path, patch, , , label]) => Array(edits(splitLines(patch))).fill(path ?? label?.name ?? null));
    return salvage.outside.flatMap(({ before, lines }) => looseEdits(lines.join('\n'), lookup)
      .map(edit => ({ before, follows: names[Math.min(before, names.length) - 1] ?? null, ...edit }))).sort((a, b) => a.before - b.before);
  };
  const fences = new Map();
  let found = readEditBlocks(diffText, false, undefined, true, fences);
  if (found?.length === 0 && unnamed) found = readEditBlocks(diffText, true, undefined, true);
  // If the last block only lacks its end, the blocks above it are complete.
  for (const end of found?.length === 0 ? MISSING_ENDS : []) {
    const closed = readEditBlocks(`${diffText}\n${end}\n`, unnamed, undefined, true);
    if (!closed?.length) continue;
    const last = closed.at(-1), added = end.replace(/(?<=E)\n```$/, '') + '\n';
    if (last.patch.endsWith(added)) last.patch = last.patch.slice(0, -added.length);
    found = closed;
    salvage.cutOff = true;
    break;
  }
  if (found?.length === 0) throw new PatchError('Incomplete, unlabelled or mixed edit blocks');
  if (found) {
    const lines = splitLines(diffText);
    let end = 0;
    /** @type {Label | null} */
    let label = null;
    const sections = found.map(({ path, patch, row }, before) => {
      const above = lines.slice(end, row);
      salvage.outside.push({ before, lines: above });
      end = row + splitLines(patch).length - Number(path !== null);
      if (/^(?:`{3,}|~{3,})$/.test(trimEnd(lines[end] ?? ''))) end++; // The end of the fence around it
      // A block without a path belongs to the last file that was named.
      label = path !== null ? { name: path, line: '`' + path + '`' } : lastLabel(above, lookup) ?? label;
      return /** @type {Section} */ ([path, patch, null, false, label]);
    });
    salvage.outside.push({ before: found.length, lines: lines.slice(end) });
    return { sections, format: 'blocks', cutOff: salvage.cutOff, beside: beside(sections) };
  }
  const raw = unwrapFences(diffText, false, salvage, fences);
  const framing = lineFraming(diffText) ?? lineFraming(raw);
  const sections = parseSections(raw, framing, { lookup, ambiguous, salvage });
  const conflicts = conflictingLabels(diffText, lookup);
  for (const section of sections) {
    const other = conflicts.get(section[0] ?? section[4]?.name);
    if (other === undefined || section[2]) continue;
    // Keep the other name, so that the patch does not look clear on its own.
    if (section[0] !== null) section[1] = '`' + other + '`' + (/\r\n|\r|\n/.exec(section[1])?.[0] ?? '\n') + section[1];
    section[2] = LABEL_CONFLICT;
  }
  const envelope = holdsEnvelope(contentLines(raw, framing === null));
  if (raw === diffText && sections.length && !sections.at(-1)[2] && !envelope) {
    try {
      refuseCutOff(sections.at(-1)[1]);
    } catch (error) {
      if (!(error instanceof PatchError)) throw error;
      salvage.cutOff = true;
    }
  }
  if (!sections.length && looseEdits(diffText, lookup).length) throw new PatchError('No edit has a usable form');
  return { sections, format: envelope ? 'envelope' : 'unified', cutOff: salvage.cutOff, beside: beside(sections) };
}

// The rows inside code fences that hold no edit.
function exampleRows(lines) {
  /** @type {Set<number>} */
  const found = new Set();
  for (let i = 0; i < lines.length; i++) {
    const fence = FENCE.exec(trimEnd(lines[i]));
    if (!fence) continue;
    const start = i + 1;
    while (++i < lines.length && trimEnd(lines[i]) !== fence[1]);
    const inner = lines.slice(start, i);
    if (i < lines.length && !inner.some((row, j) => isChanged(row) || row.startsWith('@@') || startsPatch(inner, j))) inner.forEach((_, j) => found.add(start + j));
  }
  return found;
}

/** @returns {Section[]} */
function parseSections(diffText, framing, /** @type {ParseOptions} */ options) {
  const { anchored = false, lookup, salvage, onLoose } = options;
  const lines = contentLines(diffText, framing === null);
  if (holdsEnvelope(lines)) return parseEnvelopes(lines, anchored, salvage);
  // An index line selects literal LF rows. Keep the original framing beside it.
  const eol = framing && lines.some(line => INDEX_LINE.test(line)) ? framing : '\n';
  // Without its line feed, the CRLF of a last row would look like a lone carriage return.
  const join = rows => rows.join(eol) + (eol === '\n' && rows.at(-1).endsWith('\r') && !diffText.endsWith('\r') ? '\n' : '');
  const headerRow = i => framing === null ? (lines[i] ?? '').replace(/\r$/, '') : lines[i] ?? '';
  /** @type {Section[]} */
  const diffs = [];
  let path = null;
  let section = [];
  let broken = null; // The first error of this section, if the caller wants the others.
  let brokenGit = false;
  function salvaged(check) {
    try {
      return check();
    } catch (error) {
      if (!salvage || !(error instanceof PatchError)) throw error;
      broken ??= error;
      return null;
    }
  }

  let implicitDeletion = false;
  let gitPreamble = null;
  let operation = null;
  let unplacedRows = false;
  let indexed = false;
  let hunks = 0;
  let inHunk = false;
  let inRows = false; // Changed rows follow a complete header without a hunk line.
  // Without a complete header, another line can still name the file. Only a caller that reports on
  // each hunk gets it. `stray` is such a line below the last hunk, at the row `at` of this section.
  // A sentence about another file makes it unclear, which only `sure` shows. Then `label` is the line that it was before.
  /** @type {Label | null} */
  let label = null;
  /** @type {any} */
  let stray = null;
  const examples = salvage ? exampleRows(lines) : new Set(); // They name no file.
  let above = 0; // All edits up to here

  // Blank lines often separate hunks and files. They are no evidence of a blank row.
  function dropBlankTail() {
    if (anchored) while (section.at(-1) === '') section.pop();
  }

  function finish() {
    const below = stray ? section.splice(stray.at) : [];
    stray = null;
    if (path !== null || broken) {
      if (implicitDeletion && section[1] !== '+++ /dev/null') {
        section.splice(1, 0, '+++ /dev/null');
      }
      dropBlankTail();
      // Joining would turn a last blank row into a mere line break. Its hunk may count it.
      if (salvage && section.at(-1) === '') section.push('');
      diffs.push([path, join(section), broken]);
      above += Number(!hunks);
    } else if (salvage) finishBare();
    salvage?.outside.push({ before: above, lines: below });
    section = [];
    path = broken = label = null;
    brokenGit = false;
    implicitDeletion = indexed = inHunk = inRows = unplacedRows = false;
    operation = null;
    hunks = 0;
  }

  function finishBare() {
    const certain = salvage.fenced || (label !== null && isHeaderLine(label.line));
    const isRow = (line, i) => startsRows(section, i, certain) && !(isHeaderLine(line) && looseName(line, lookup));
    let first = section.findIndex((line, i) => line.startsWith('@@') || isRow(line, i));
    while (isChanged(section[first] ?? '') && section[first - 1]?.startsWith(' ')) first--;
    const end = hunks || first < 0 ? section.length : looseEnd(section, first);
    salvage.outside.push({ before: above - hunks, lines: section.slice(0, first < 0 ? undefined : first) });
    above += Number(!hunks && first >= 0);
    salvage.outside.push({ before: above, lines: section.slice(end) });
    if (first < 0) return;
    const patch = join([...label ? [label.line] : [], ...section.slice(first, end)]);
    if (DELETES.test(label?.line)) diffs.push([label.name, patch, new PatchError('Unexpected Delete File contents')]);
    else diffs.push([null, patch, null, true, label]);
  }

  // Follow the lines that name a file. Where the hunk of another file begins, a new section does too.
  // Tell whether the line only names the same file again.
  function track(line, i) {
    if (examples.has(i)) return false;
    const name = looseName(line, lookup) ?? fenceName(line, lookup);
    if (name && !((inHunk || inRows) && holds(line.replace(/^[-+]/, '')))) {
      const same = name === (path ?? label?.name) && !/^\*\*\* (?:Add|Delete)/.test(line);
      stray = same ? null : { name, line, at: section.length };
      return same;
    }
    const unclear = stray?.sure !== undefined, named = unclear ? stray.label : stray;
    const current = named?.name ?? path ?? label?.name ?? salvage.only, isOld = inHunk || inRows;
    // A list can name the next file.
    const isRow = /^[-+ \\]/.test(line) && !(line[0] === '-' && isItem(line) && !holds(line.slice(1)));
    const same = current === null || isRow || (isOld && holds(line)) ? null : speaksOf(line, current, lookup);
    if (same === false && !unclear) {
      // Directly below the rows of a hunk, it can be one that lost its marker.
      stray = { name: '/dev/null', line: UNCLEAR, at: named?.at ?? section.length, label: named, sure: !isOld || !trim(lines[i - 1] ?? '') };
    } else if (unclear && same) stray = named;
    else if (unclear && ((isOld && isRow && !isItem(line)) || (!stray.sure && trim(line) && !FENCE.test(line)))) stray = null;
    if (!stray || stray.sure !== undefined || DELETES.test(stray.line)) return false;
    if (isHeaderLine(stray.line) ? /^[-+ ]/.test(line) : startsRows(lines, i, salvage.fenced)) startStray();
    // Below a label, the rows of the same hunk show that it is a row that lost its marker.
    else if (isOld && isRow && !isItem(line)) stray = null;
    return false;
  }

  // The rows below belong to the file that `stray` names.
  function startStray() {
    const { name, line, at } = stray;
    const rest = section.splice(at).slice(1);
    let first = rest.length;
    while (first && rest[first - 1].startsWith(' ')) first--;
    finish();
    label = { name, line };
    // Rows above its first @@ line belong to it too.
    salvage.outside.push({ before: above, lines: ['`' + name + '`', ...rest.slice(0, first)] });
    section = rest.slice(first);
  }

  // `new file mode` may repeat the path on both sides. Other operations must agree.
  function checkOperationName() {
    const kind = sectionKind(section.filter(line => !METADATA.test(line)).join('\n'));
    if (anchored && operation && operation !== kind && !(operation === 'create' && kind === 'edit')) {
      throw new PatchError('Git metadata disagrees with the file headers', { path });
    }
  }

  // Git counts are exact, so an index line makes every counted row literal.
  // Otherwise a header pair ends an overcounted hunk unless the file holds that row. It needs
  // a hunk below it, except for a caller that reports on each hunk.
  const targetLines = new Map();
  function holds(row) {
    if (!targetLines.has(path)) targetLines.set(path, new Set(splitLines(lookup?.(path) ?? '')));
    return targetLines.get(path).has(row);
  }
  const beforeHunk = i => lines[skipBlank(lines, i)]?.startsWith('@@');
  function startsNextFile(i) {
    if (indexed || !isPathPair(headerRow(i), headerRow(i + 1))) return false;
    if (!salvage && !beforeHunk(i + 2) && (skipBlank(lines, i + 2) < lines.length || !DELETE_HEADER.test(headerRow(i + 1)))) return false;
    return !holds(headerRow(i).slice(1));
  }

  for (let i = 0; i < lines.length; i++) {
    // A model may drop only the old header marker. Require both path
    // prefixes and a following hunk, then run the usual conflict checks.
    const line = headerRow(i);
    const pair = headerPair(lines, i);
    if (salvage && !pair && isGitHeader(line)) finish();
    const git = pair ? null : salvaged(() => gitHeader(line));
    if (git !== null) {
      finish();
      path = git.path;
      gitPreamble = git;
    } else if (broken && !section.length) {
      gitPreamble = null;
      brokenGit = true;
    } else if (line.startsWith('@@')) {
      if (path === null && anchored) throw new PatchError('Hunk without a file header');
      if (path === null) onLoose?.();
      if (unplacedRows) throw new PatchError('Patch rows without a hunk header', { path });
      if (stray) startStray();
      dropBlankTail();
      gitPreamble = null;
      inHunk = true;
      hunks++;
      above++;
      // Within a counted hunk even paired ---/+++ lines can be payload.
      const hunk = readCountedHunk(lines, i, startsNextFile);
      if (hunk) {
        if (onLoose && !isSignature(lines, i + hunk.rows.length) && lines.slice(i + hunk.rows.length, hunk.end).some(trim)) onLoose();
        section.push(line, ...hunk.rows.slice(1));
        inHunk = false;
        if (salvage) {
          const below = lines.slice(i + hunk.rows.length, hunk.end);
          salvage.outside.push({ before: above, lines: below });
          for (const [j, row] of below.entries()) track(row, i + hunk.rows.length + j);
        }
        i = hunk.end - 1;
        continue;
      }
    } else {
      if (line === SEARCH) throw new PatchError('Mixed edit formats', { path });
      if (onLoose && !pair && trim(line) && (path === null || hunks || !(METADATA.test(line) || isSignature(lines, i)))) onLoose();
      if (salvage && !pair && (hunks || inRows || (path === null && !broken)) && track(line, i)) continue;
      if (path !== null && !hunks) {
        if (anchored && isHunk(line)) throw new PatchError('Indented hunk header', { path });
        salvaged(() => {
          if (UNSUPPORTED.test(line)) {
            throw new PatchError('Unsupported Git rename, copy or binary patch', { path });
          }
          if (SPECIAL_MODE.test(line)) {
            throw new PatchError('Unsupported symbolic link or submodule', { path });
          }
        });
        if (isSignature(lines, i)) {
          i = nextBoundary(lines, i, '@@') - 1;
          gitPreamble = null;
          continue;
        }
        indexed ||= INDEX_LINE.test(line.replace(/\r$/, ''));
        const named = modeOperation(line);
        if (anchored && named && operation && named !== operation) throw new PatchError('Conflicting Git modes', { path });
        operation = named || operation;
        if (named && !gitPreamble) checkOperationName();
      }
      if (gitPreamble && /^deleted file mode [0-7]+$/.test(line)) implicitDeletion = true;
      // LLMs also emit bare @@ or inaccurate counts. In that case a new
      // header pair is recognizable by the hunk which follows it.
      if (pair && (!inHunk || beforeHunk(i + 2) || startsNextFile(i) || (anchored && section.at(-1) === ''))) {
        if (!gitPreamble && !brokenGit) finish();
        path = brokenGit ? null : salvaged(() => unifiedTarget(...pair, gitPreamble, options));
        implicitDeletion = false;
        const ranges = lines[skipBlank(lines, i + 2)]?.match(HUNK_HEADER_RE) ?? [];
        const absent = (header, start) => ranges[start] === '0' && ranges[start + 1] === '0' && isEpoch(header);
        const [old, next] = pair.map(match => match.input);
        const gone = absent(next, 3);
        section.push(!gone && absent(old, 1) ? '--- /dev/null' : old, gone ? '+++ /dev/null' : next);
        checkOperationName();
        i++;
        gitPreamble = null;
        inHunk = brokenGit = false;
        continue;
      }
      if (anchored && path !== null && !hunks && /^[-+\\]/.test(line)) {
        // A deletion without a hunk has to account for its rows itself.
        if (gitPreamble || sectionKind(section.join('\n')) !== 'delete') throw new PatchError('Patch rows without a hunk header', { path });
        unplacedRows = true;
      }
      inRows ||= path !== null && !hunks && isChanged(line);
    }
    // A CR belongs to a header, but is data in a row.
    section.push(line.startsWith('@@') || (!hunks && !/^[-+]/.test(line)) ? line : lines[i]);
  }
  finish();
  return diffs;
}

export const END_OF_FILE = '*** End of File';
export const HUNK_HEADER_RE = /^@@(?: -(\d+)(?:,(\d+))?)?(?: \+(\d+)(?:,(\d+))?)? @@/;

function skipBlank(lines, i) {
  while (lines[i] === '' || lines[i] === '\r') i++;
  return i;
}

const isSignature = (lines, i) => /^-- \r?$/.test(lines[i]) && /^[0-9]+\.[0-9]+/.test(lines[i + 1] ?? '');

// The next line which cannot belong to text after a hunk.
function nextBoundary(lines, i, directive = '*** ') {
  while (i < lines.length && lines[i] !== SEARCH && !lines[i].startsWith('@@') && !lines[i].startsWith(directive)
      && !startsFile(lines, i)) i++;
  return i;
}

// A complete counted hunk can be followed by a mail signature, separators or
// prose. Keep any region with +/- rows: a model may have undercounted the hunk.
function skipTrailer(lines, i) {
  if (isSignature(lines, i)) return nextBoundary(lines, i, '@@');
  if (i >= lines.length || /^(?:[-+ \\]|@@)/.test(lines[i])) return i;
  const end = nextBoundary(lines, i);
  return lines.slice(i, end).some(line => /^(?:[-+\\]|GIT binary patch|Binary files )/.test(line)) ? i : end;
}

// `--- a/X` above `+++ b/X`, or /dev/null on exactly one side.
function isPathPair(from, to) {
  if (!from.startsWith('--- ') || !to.startsWith('+++ ')) return false;
  let [old, next] = [from, to].map(line => trimEnd(line.slice(4).split('\t')[0]));
  if (old === '/dev/null' || next === '/dev/null') return old !== next;
  if (old.startsWith('"') && next.startsWith('"')) [old, next] = [old.slice(1), next.slice(1)];
  return old.startsWith('a/') && next.startsWith('b/') && old.length > 2 && old.slice(2) === next.slice(2);
}

const doubledPlus = line => line.startsWith('++') && !line.startsWith('+++');

// A `++`-prefixed row may be a malformed double-plus addition (LLM emitted
// `++foo` meaning "add foo") or a legitimate addition of a line whose content
// itself starts with `+`. Applying either reading risks silent corruption
// under the other. Exact counts beside an ordinary addition settle it. The
// caller may instead trust exact counts alone.
function literalPlus(header, rows, trustCounts = false) {
  if (header?.[1] === undefined || header[3] === undefined) return false;
  const count = marker => rows.filter(row => row[0] !== marker && row[0] !== '\\').length;
  return count('+') === Number(header[2] ?? 1) && count('-') === Number(header[4] ?? 1)
    && (trustCounts || rows.some(row => row.startsWith('+') && !doubledPlus(row)));
}

// Read one hunk header. Without line numbers, a label and an End of File row can locate it.
function readHeader(line) {
  const text = trim(line);
  const match = text.match(HUNK_HEADER_RE);
  const bare = match?.[1] === undefined && match?.[3] === undefined;
  return { match, bare, label: bare ? trim(text.slice(match?.[0].length ?? 2)) : '' };
}

/**
 * Refuse a text that stops in the middle of an edit. Counts alone do not show it,
 * since models miscount often. But then they miss the same number of old and new
 * rows, because the context is wrong. Lost changes make these numbers differ, or
 * leave only context. A hunk for a new or empty file (`-0,0`) has no old rows to
 * compare. A deletion has to match the whole file.
 * @param {string} text
 * @throws {PatchError}
 */
function refuseCutOff(text) {
  const lines = contentLines(text, hasLiteralCR(text));
  let end = lines.length;
  while (end && /^\r?$/.test(lines[end - 1])) end--; // A row with a space is context.
  let start = end - 1;
  while (start > 0 && !lines[start].startsWith('@@')) start--;
  const header = lines[start]?.match(HUNK_HEADER_RE);
  if (!header || header[1] === undefined || header[3] === undefined) return;
  if (header[2] === '0' && !Number(header[1])) return;
  if (DELETE_HEADER.test(lines[start - 1] ?? '')) return;
  const rows = lines.slice(start + 1, end).filter(row => row[0] !== '\\');
  const missing = (count, marker) => Number(count ?? 1) - rows.filter(row => row[0] !== marker).length;
  const old = missing(header[2], '+'), next = missing(header[4], '-');
  const isChange = row => /^[-+]/.test(row);
  const lost = rows.some(isChange) ? isChange(rows.at(-1)) && old !== next : old + next > 0;
  if (old >= 0 && next >= 0 && lost) throw new PatchError('The last hunk is cut off', { reason: 'malformed_hunk' });
}

// Split off the rows below one header, without the End of File directive.
function readRows(lines, start) {
  let end = start + 1;
  while (end < lines.length && !lines[end].startsWith('@@')) end++;
  const rows = lines.slice(start + 1, end).filter(line => trimEnd(line) !== END_OF_FILE);
  const marker = lines.slice(start + 1, end).findIndex(line => trimEnd(line) === END_OF_FILE);
  const atEnd = marker >= 0;
  return { rows, end, atEnd, misplacedEnd: atEnd && lines.slice(start + marker + 2, end).some(Boolean) };
}

// With zero old lines, the coordinate names the line *before* the insertion.
export function hunkOffset(header) {
  return Math.max(0, Number(header[1] ?? 1) - (header[2] === '0' ? 0 : 1));
}

// Read a counted hunk with its EOF marker. `end` also skips the text below it.
function readCountedHunk(lines, start, startsNextFile = () => false) {
  let end = countedHunkEnd(lines, start, startsNextFile);
  if (end === null) return null;
  if (lines[end]?.startsWith('\\')) end++;
  // Text below a hunk that declares no rows can be the lost rows themselves.
  const empty = end === start + 1 && !isSignature(lines, end);
  return { rows: lines.slice(start, end), end: empty ? end : skipTrailer(lines, end) };
}

// Return the first line after a complete unified hunk. Tolerate inaccurate
// model-generated ranges by letting the outer parser find the next boundary.
function countedHunkEnd(lines, start, startsNextFile) {
  const header = lines[start].match(HUNK_HEADER_RE);
  if (!header || header[1] === undefined || header[3] === undefined) return null;
  let old = Number(header[2] ?? 1), added = Number(header[4] ?? 1);
  let i = start + 1, nonblank = i;
  while (old || added) {
    if (startsNextFile(i)) return i;
    if (nonblank <= i) nonblank = skipBlank(lines, i);
    // An editor may strip the space from an empty context row.
    const blankContext = (lines[i] === '' || lines[i] === '\r') && /^[-+ ]/.test(lines[nonblank] ?? '') && !headerPair(lines, nonblank);
    const prefix = blankContext ? ' ' : lines[i]?.[0];
    i++;
    if (prefix === ' ' || prefix === '-') old--;
    if (prefix === ' ' || prefix === '+') added--;
    if (![' ', '-', '+', '\\'].includes(prefix) || old < 0 || added < 0) return null;
  }
  return i;
}

// Every emitted line has a terminator until the final EOF decision. An empty
// line is one output row, even though its text has length zero.
function sourceEndings(original, literalCR) {
  if (literalCR) return () => '\n';
  const endings = original.match(/\r\n|\r|\n/g) || [];
  return index => endings[index] ?? endings.at(-1) ?? '\n';
}

function joinOutput(rows, unterminated, literalCR) {
  if (unterminated && rows.length) {
    const last = rows.length - 1;
    rows[last] = literalCR ? rows[last].slice(0, -1) : rows[last].replace(/(?:\r\n|[\r\n])$/, '');
  }
  return rows.join('');
}

/**
 * Apply a single-file unified diff or edit block to `originalContent`.
 *
 * Each hunk is located by matching its context+deletion lines against the
 * original rather than trusting the `@@` line numbers, which LLM-generated
 * diffs frequently get slightly wrong. If these lines occur more than once, the
 * `@@` start line has to name one of the copies. A bare `@@` must match one
 * position, or be settled by its label or End of File marker. The full block of
 * context and deletion lines must match exactly, so a hunk that does not apply
 * cleanly returns `null` instead of silently corrupting the file. So does a hunk
 * whose added lines may already be there, or a patch that stops inside a hunk.
 *
 * @param {string} originalContent
 * @param {string} patch
 * @returns {string | null} the patched content, or null if the patch fails
 */
export function applyPatchToFile(originalContent, patch) {
  try {
    refuseCutOff(patch);
    return replayPatch(originalContent, patch);
  } catch (error) {
    if (error instanceof PatchError) return null;
    throw error;
  }
}

/**
 * Like applyPatchToFile, but throws if the added rows may already be there.
 * @param {string} originalContent
 * @param {string} patch
 * @returns {string | null}
 * @throws {PatchError}
 */
export function applyExact(originalContent, patch) {
  try {
    return replayPatch(originalContent, patch);
  } catch (error) {
    if (error instanceof PatchError && error.reason !== ALREADY_THERE) return null;
    throw error;
  }
}

/**
 * Like applyPatchToFile, but a refusal throws and says why.
 * @param {string} originalContent
 * @param {string} patch
 * @returns {string}
 */
export function replayPatch(originalContent, patch) {
  let content = originalContent;
  for (const section of singleFileSections(patch, originalContent)) {
    const action = checkOperation(content, section);
    if (action === 'delete') content = undefined;
    if (action === 'apply') content = applySinglePatch(content ?? '', section);
  }
  return content ?? '';
}

/**
 * @typedef {{anchored?: boolean, trustCounts?: boolean, additionsCreate?: boolean, inventedRow?: boolean, plan?: Parameters<typeof anchorHunks>[5]}} ReplayOptions
 *   `trustCounts` reads `++` rows literally in every exactly counted hunk.
 *   `additionsCreate` lets anchored additions without old rows create an absent file.
 *   `inventedRow` leaves out a deleted row that the file never had, and returns null if there is none.
 */
function parseHunks(patch, literalCR, options, operation) {
  const hunks = readHunks(contentLines(patch, literalCR), hasGitIndex(patch), options, operation);
  if (!hunks.length && !UNIFIED_START.test(patch)) throw new PatchError('Patch without hunks');
  return hunks;
}

/**
 * @param {string[]} patchLines
 * @param {boolean} indexed whether a Git index line vouches for the counts
 * @param {ReplayOptions} [options]
 * @param {string} [operation]
 */
export function readHunks(patchLines, indexed, { anchored = false, trustCounts = false } = {}, operation = 'edit') {
  // Parse the patch into hunks: { hint, ops: [{ kind, text }] } where kind is
  // 'context' | 'del' | 'add'.
  /** @type {import('./anchored.js').Hunk[]} */
  const hunks = [];
  let i = 0;
  while (i < patchLines.length) {
    if (!isHunk(patchLines[i])) {
      i += 1;
      continue;
    }
    const number = hunks.length + 1;
    const invalid = message => new PatchError(message, { reason: 'malformed_hunk', hunk: number });
    // With mixed framing a CR here belongs to the header, not to a row.
    const line = patchLines[i].replace(/\r$/, '');
    const { match, bare, label } = readHeader(line);
    if (!match && trim(line) !== '@@') throw invalid('Invalid hunk header');
    const badRange = i => {
      const start = Number(match[i]), count = Number(match[i + 1] ?? 1);
      return match[i]?.length > 32 || match[i + 1]?.length > 32
        || !Number.isSafeInteger(start) || !Number.isSafeInteger(count) || (!start && count);
    };
    if (anchored && ((trimEnd(line) !== '@@' && !HUNK_HEADER_RE.test(line)) || (!bare && [1, 3].some(badRange)))) {
      throw invalid('Invalid hunk header');
    }
    // A new file has only one insertion point, whatever its header says.
    const hint = !match || operation === 'create' ? 0 : hunkOffset(match);
    const declaredNewCount = match?.[3] === undefined ? null : Number(match[4] ?? 1);
    const { rows, end, atEnd, misplacedEnd } = readRows(patchLines, i);
    i = end;
    if (anchored && misplacedEnd) throw invalid('Rows after End of File');
    if (rows.some(doubledPlus) && !indexed && !line.endsWith('@@ *** Add File')
        && !literalPlus(match, rows, trustCounts)) throw invalid('Ambiguous addition');
    /** @type {Array<{kind: string, text: string, noNewline?: boolean}>} */
    const ops = [];
    let nonblank = 0;
    for (const [row, pline] of rows.entries()) {
      if (pline.startsWith('\\')) {
        if (anchored && (pline !== '\\ No newline at end of file' || !ops.length || ops.at(-1).noNewline)) {
          throw invalid('Invalid EOF marker');
        }
        // "\ No newline at end of file" marker — record it on the op it
        // annotates (the previous body line) so the collapse rule below can
        // recognize git's end-of-file newline-change pattern and the final
        // assembly step knows not to append a trailing newline there.
        if (ops.length) ops[ops.length - 1].noNewline = true;
      } else if (pline.startsWith(' ')) {
        ops.push({ kind: 'context', text: pline.slice(1) });
      } else if (pline.startsWith('-')) {
        ops.push({ kind: 'del', text: pline.slice(1) });
      } else if (pline.startsWith('+')) {
        ops.push({ kind: 'add', text: pline.slice(1) });
      } else {
        if (nonblank <= row) nonblank = skipBlank(rows, row);
        // An editor may strip the space from an empty context row.
        if (anchored && (pline || !/^[-+ ]/.test(rows[nonblank] ?? '') || headerPair(rows, nonblank))) {
          throw invalid('Invalid hunk operation');
        }
        // Bare context line without a leading space (LLM-style).
        ops.push({ kind: 'context', text: pline });
      }
    }

    // Git's "last line loses its trailing newline" pattern is canonically a
    // del/add pair with identical text plus `\ No newline` markers. Sloppy
    // diffs write the old copy as *context* instead, leaving a trailing
    // `+<line>` that duplicates the last context line:
    //     ` const Retries = 3`      <- kept line
    //     `-const Debug = true`     <- \ No newline at end of file
    //     `+const Retries = 3`      <- \ No newline at end of file
    // Applied literally this duplicates "const Retries = 3". When the final
    // op is such a no-newline add restating the last context line across
    // only deletions, and the @@ header's new-line count confirms the
    // collapsed reading (one line fewer than the literal reading), drop the
    // redundant add — it only re-states the kept line's newline status.
    if (!anchored && declaredNewCount !== null && ops.length) {
      const last = ops[ops.length - 1];
      if (last.kind === 'add' && last.noNewline) {
        let ctxIdx = -1;
        for (let j = ops.length - 2; j >= 0; j--) {
          if (ops[j].kind === 'context') {
            ctxIdx = j;
            break;
          }
          if (ops[j].kind !== 'del') break; // only deletions may intervene
        }
        if (ctxIdx !== -1 && ctxIdx < ops.length - 2 && ops[ctxIdx].text === last.text) {
          const literalNewCount = ops.filter((o) => o.kind !== 'del').length;
          if (declaredNewCount === literalNewCount - 1) ops.pop();
        }
      }
    }

    // The rest of a hunk without changes can be lost. With exact counts it is only context.
    if (ops.every(op => op.kind === 'context') && match?.[1] !== undefined && match[3] !== undefined
        && [2, 4].some(i => Number(match[i] ?? 1) !== ops.length)) throw invalid('Truncated hunk');
    if (anchored) {
      const old = ops.filter(o => o.kind !== 'add');
      const next = ops.filter(o => o.kind !== 'del');
      if (ops.every(o => o.kind === 'context')
          || [old, next].some(side => side.slice(0, -1).some(op => op.noNewline))) throw invalid('Invalid hunk');
      if ((indexed || operation !== 'edit')
          && ((match && !bare && Number(match[2] ?? 1) !== old.length)
            || (match && !bare && (indexed || operation !== 'create') && Number(match[4] ?? 1) !== next.length)
            || (operation === 'create' && old.length) || (operation === 'delete' && next.length))) {
        throw invalid('Invalid literal file operation');
      }
    }
    const ranges = anchored && !bare ? [1, 3].map(i => [Number(match[i]), Number(match[i + 1] ?? 1)]) : null;
    hunks.push({ hint, ops, ranges, bare, label, atEnd });
  }
  return hunks;
}

/**
 * Locate a hunk at or after `cursor` by its exact old rows.
 * @param {import('./anchored.js').Hunk} hunk
 * @param {LineIndex} index
 * @param {number} cursor
 * @param {boolean} indexed whether to build the index for this search
 * @param {boolean} unterminated whether the file lacks a final line break
 */
export function locateExact(hunk, index, cursor, indexed, unterminated) {
  const { lines } = index;
  const { hint, ops, bare, atEnd } = hunk;
  const old = ops.filter(op => op.kind !== 'add');
  if (!ops.length) return cursor;
  if (!old.length) {
    // Pure-addition hunk (e.g. new file / append): anchor at the hint.
    if (bare && lines.length) {
      if (atEnd) return lines.length;
      throw new PatchError('Insertion without an anchor');
    }
    if (hint > lines.length + 1) throw new PatchError('Insertion past the end of the file');
    return Math.min(Math.max(hint, cursor), lines.length);
  }
  const block = old.map(op => op.text);
  const marked = ops.some(op => op.noNewline);
  const site = start => ({ start, end: start + old.length });
  const atLastLine = ({ end }) => end === lines.length;
  const matches = indexed ? indexedSites(index, block, cursor) : blockSites(lines, block, cursor);
  let sites, several;
  if (bare) {
    sites = Array.from(matches, site);
    several = sites.length > 1;
    // Git marks the last old row if the file lacks a final line break, and the last
    // added row if the result does. Without a line number that selects the last line.
    const next = ops.filter(op => op.kind !== 'del').at(-1);
    const selects = old.at(-1).noNewline ? unterminated : next?.kind === 'add' && next.noNewline;
    if (selects && sites.some(atLastLine)) sites = sites.filter(atLastLine);
    const kept = narrowSites(sites.map(site => ({ ...site, ...changedRows(ops, site) })), hunk, index);
    if (sites.length && !kept.length) {
      throw new PatchError('The hunk label rules out every match', { code: 'no_match', reason: 'label_mismatch' });
    }
    sites = kept;
  } else {
    // The line number has to name one of several copies. A near one proves nothing. If
    // it names none, a marker on the last old row of an unterminated file selects the end.
    const named = [hint, ...old.at(-1).noNewline && unterminated ? [lines.length - old.length] : []]
      .find(start => start >= cursor && block.every((text, i) => lines[start + i] === text));
    sites = named === undefined ? [] : [site(named)];
    if (!sites.length || marked) {
      const [first, second] = matches;
      several = second !== undefined;
      if (!several && first !== undefined) sites = [site(first)];
    }
  }
  if (!sites.length && !several) throw new PatchError('No match for a hunk', { code: 'no_match' });
  // Any other marker is wrong, or contradicts the line number or the label. It is
  // ignored if the old rows occur once. Otherwise no copy fits all the evidence.
  if (sites.length !== 1 || (several && marked && !atLastLine(sites[0]))) {
    throw new PatchError('Several places match a hunk', { code: 'ambiguous' });
  }
  refuseRepeated(lines, ops, sites[0]);
  return sites[0].start;
}

export const ALREADY_THERE = 'already_there';

/** @param {string[]} lines @param {import('./anchored.js').Operation[]} ops @param {{start: number, end: number}} site */
function refuseRepeated(lines, ops, site) {
  if (repeated(lines, ops, site).length) throw alreadyThere();
}

const alreadyThere = () => new PatchError('The added lines may already be there', { code: 'ambiguous', reason: ALREADY_THERE });

/**
 * Whether a marker on the last added row removes the final line break. If the last
 * old row is marked in a terminated file, that is a mistake, and so is its copy on
 * the new row. But a diff repeats a row only to change the line break.
 * @param {import('./anchored.js').Operation[]} ops
 * @param {boolean} unterminated whether the file lacks a final line break
 */
export function dropsNewline(ops, unterminated) {
  const old = ops.filter(op => op.kind !== 'add').at(-1), next = ops.filter(op => op.kind !== 'del').at(-1);
  return unterminated || !old?.noNewline
    || (old.kind === 'del' && next?.kind === 'add' && old.text === next.text);
}

/**
 * @param {string} originalContent
 * @param {string} patch
 * @param {ReplayOptions} [options]
 * @returns {string | null} null only for an anchored hunk without a match, or without an invented row to leave out
 * @throws {PatchError}
 */
export function applySinglePatch(originalContent, patch, options = {}) {
  const { anchored = false, plan } = options;
  const edits = readEditBlocks(patch, true);
  if (edits !== null) return applyEditBlocks(originalContent || '', edits);
  let mark = '';
  if (originalContent.startsWith('\ufeff') && !/[\r\n][-+ ]\ufeff/.test(patch)) {
    mark = originalContent[0];
    originalContent = originalContent.slice(1);
  }

  // Locate hunks by line text. Reattach each source terminator during replay.
  const literalCR = readsCR(patch, originalContent);
  const originalLines = contentLines(originalContent || '', literalCR);
  let hunks = parseHunks(patch, literalCR, options, sectionKind(patch));

  const unterminated =
    !!originalContent && !(literalCR ? originalContent.endsWith('\n') : /[\r\n]$/.test(originalContent));
  if (anchored) {
    hunks = anchorHunks(originalContent, originalLines, hunks, unterminated, literalCR || hasGitIndex(patch), plan);
    if (!hunks) return null;
  } else {
    hunks = hunks.map(hunk => ({ ...hunk, ops: withoutBlankEnd(originalLines, hunk.ops)?.ops ?? hunk.ops }));
    if (options.inventedRow) hunks = withoutInventedRow(originalLines, hunks);
    if (!hunks) return null;
  }
  const index = new LineIndex(originalLines), indexed = worthIndexing(hunks);
  let highest = 0;
  return mark + replayHunks(originalContent, originalLines, hunks, literalCR, (hunk, cursor) => {
    if (anchored) return hunk.hint;
    if (isAbove(originalLines, hunk, cursor, highest)) throw new PatchError('The line numbers are out of order', { code: 'ambiguous' });
    if (!hunk.bare) highest = Math.max(highest, hunk.hint);
    return locateExact(hunk, index, cursor, indexed, unterminated);
  });
}

/**
 * Whether the line number of a hunk tells that its place is above the end of the hunk before it, at `cursor`. Then a
 * later copy of its rows is another place. `highest` is the highest line number so far.
 * @param {string[]} lines
 * @param {{hint: number, ops: {kind: string, text: string}[], bare?: boolean}} hunk
 */
function isAbove(lines, { hint, ops, bare }, cursor, highest) {
  const block = ops.filter(op => op.kind !== 'add').map(op => op.text);
  if (bare || !block.length) return false;
  if (hint < cursor && block.every((text, i) => lines[hint + i] === text)) return true;
  return hint < highest && (blockSites(lines, block).next().value ?? cursor) < cursor;
}

/**
 * Write out hunks whose old rows are in the file, at the rows that `locate` returns.
 * @param {string} original
 * @param {string[]} lines
 * @param {{hint: number, ops: import('./anchored.js').Operation[]}[]} hunks
 * @param {boolean} literalCR
 * @param {(hunk: any, cursor: number) => number} locate
 */
export function replayHunks(original, lines, hunks, literalCR, locate) {
  // Track whether the final line pushed to `newLines` should be left without a
  // trailing newline in the reassembled output. This is true either because
  // the patch marks that added line with "\ No newline at end of file" (see
  // dropsNewline), or because the line is carried over verbatim from the
  // original file's own unmodified last line and the original file itself had
  // no trailing newline.
  const unterminated = !!original && !(literalCR ? original.endsWith('\n') : /[\r\n]$/.test(original));
  let endsWithoutNewline = false;

  const ending = sourceEndings(original, literalCR);
  const newLines = [];
  let cursor = 0;

  const pushOriginal = (k) => {
    newLines.push(lines[k] + ending(k));
    endsWithoutNewline = k === lines.length - 1 && unterminated;
  };

  for (const hunk of hunks) {
    const pos = locate(hunk, cursor);
    const drops = dropsNewline(hunk.ops, unterminated);

    // Copy untouched lines between the previous hunk and this one.
    for (let k = cursor; k < pos; k++) pushOriginal(k);

    let idx = pos;
    // A replacement inherits its removed rows’ endings in order. An insertion
    // inherits the preceding row, or the first row at the beginning of a file.
    let removedStart = pos;
    let added = 0;
    for (const op of hunk.ops) {
      if (op.kind === 'add') {
        const source = idx > removedStart ? Math.min(removedStart + added, idx - 1) : Math.max(0, idx - 1);
        newLines.push(op.text + ending(source));
        added++;
        endsWithoutNewline = !!op.noNewline && drops;
      } else if (op.kind === 'del') {
        if (added) {
          removedStart = idx;
          added = 0;
        }
        idx += 1; // consume the original line without emitting it
      } else {
        pushOriginal(idx); // context: keep the original line
        if (op.noNewline) endsWithoutNewline = unterminated;
        idx += 1;
        removedStart = idx;
        added = 0;
      }
    }
    cursor = idx;
  }

  // Append remaining original lines.
  for (let k = cursor; k < lines.length; k++) pushOriginal(k);

  return joinOutput(newLines, endsWithoutNewline, literalCR);
}

// parseDiffPerFile exposes one joined string per path. Low-level consumers
// can pass that string back to the single-file APIs without losing boundaries.
function singleFileSections(patch, content = undefined) {
  if (!/^\ufeff?(?:diff --git |---?\s|a\/|\*\*\* Begin Patch)/.test(patch)) return [patch];
  const groups = parsePatchGroups(patch, { lookup: () => content, complete: true });
  if (groups.length > 1) throw new PatchError('Expected a single-file patch');
  return groups[0]?.[1] ?? [patch];
}

/**
 * Check a per-file patch for deletion without interpreting literal edit-block content.
 * @param {string} patch
 */
export function isDeletionPatch(patch) {
  return sectionKind(singleFileSections(patch).at(-1)) === 'delete';
}

const UNIFIED_START = /^(?:diff --git |a\/|---?[ \t])/;
export const isHunk = line => /^[ \t]*@@/.test(line);
const hasHunk = patch => contentLines(patch, hasLiteralCR(patch)).some(isHunk);
const hasRows = (patch, row = /^[-+ ]/) => {
  const lines = splitLines(patch);
  return lines.slice(lines.findIndex(isHunk)).some(line => row.test(line));
};
const DELETE_HEADER = /^\+{2,3}[ \t\v\f]+\/dev\/null(?:\t[^\n]*|[ \r\v\f]*)$/;
const CREATE_HEADER = /^-{2,3}[ \t\v\f]+\/dev\/null(?:\t[^\n]*|[ \r\v\f]*)$/;

export function sectionKind(patch) {
  if (isParsedEditBlock(patch) || readEditBlocks(patch, true) !== null) return 'edit';
  let create = false;
  for (const line of contentLines(patch, hasLiteralCR(patch))) {
    if (line.startsWith('@@')) break;
    if (DELETE_HEADER.test(line)) return 'delete';
    if (CREATE_HEADER.test(line) || /^new file mode [0-7]+$/.test(line)) create = true;
  }
  return create ? 'create' : 'edit';
}

// Rows without a hunk header would be ignored, so the edit they describe would be lost.
function checkHunkless(patch, kind, anchored) {
  const git = anchored && patch.startsWith('diff --git ');
  if (kind === 'delete' && !git) return;
  const lines = contentLines(patch, hasLiteralCR(patch));
  const hunk = lines.findIndex(isHunk);
  if (hunk >= 0) lines.length = hunk;
  const pair = lines.findIndex((_, i) => headerPair(lines, i));
  if (pair >= 0) lines.splice(pair, 2);
  const leftover = lines.filter(line => trim(line) && !/^(?:diff --git |a\/.* b\/)/.test(line) && !METADATA.test(line));
  // Without a hunk Git writes only metadata. Any other line can be a lost edit.
  // The parser adds the missing header of a deletion by mode alone.
  if (git && hunk < 0 && leftover.some(line => !METADATA_NAME.test(line) && (pair >= 0 || !DELETE_HEADER.test(line)))) {
    throw new PatchError('Unknown lines in a Git section without hunks');
  }
  if (kind === 'delete') return;
  // Above a hunk, a misspelled header such as "++++ b/x" is no lost row.
  const row = hunk < 0 ? /^[-+\\]/ : /^(?:\+(?!\+)|-(?!-)|\\)/;
  if (kind === 'create' && hunk < 0 ? leftover.length : leftover.some(line => row.test(line))) {
    throw new PatchError('Patch rows without a hunk header');
  }
}

// A new file has no old rows. Text without a + would be lost.
function checkCreation(patch) {
  const lines = contentLines(patch, hasLiteralCR(patch));
  for (let i = lines.findIndex(isHunk); i >= 0 && i < lines.length;) {
    const { rows, end } = readRows(lines, i);
    if (rows.some(trim) && !rows.some(row => row.startsWith('+'))) throw new PatchError('New file without added rows');
    i = end;
  }
}

function matchesDeletion(original, patch, options) {
  const literalCR = readsCR(patch, original), lines = contentLines(patch, literalCR);
  const start = lines.findIndex(line => line.startsWith('@@'));
  if (start < 0) {
    // A Git deletion without hunks describes an empty file. A standalone
    // /dev/null header is an explicit delete command only without a body.
    if (patch.startsWith('diff --git ') || lines.some(line => /^deleted file mode [0-7]+$/.test(line))) return original === '';
    return lines.slice(lines.findIndex(line => DELETE_HEADER.test(line)) + 1).every(line => !trim(line));
  }
  if (replayOrNull(original, patch, options) !== '') return false;
  if (options.anchored && lines.at(-1).startsWith('\\')
      && (literalCR ? /\n$/ : /[\r\n]$/).test(original)) return false;
  // A Git index line signals a literal patch. In contrast to a model edit,
  // reject a stale deletion even if only the file's terminator changed.
  if (!hasGitIndex(patch)) return true;
  const removed = [], rows = contentLines(patch, hasLiteralCR(patch));
  for (const [i, line] of rows.entries()) {
    if (i < start || line.startsWith('@@')) continue;
    if (line.startsWith('-')) removed.push(line.slice(1) + '\n');
    else if (line === '\\ No newline at end of file' && removed.length && i === rows.length - 1) {
      removed[removed.length - 1] = removed.at(-1).slice(0, -1);
    } else return false;
  }
  // A converted patch no longer records which line ending the file had.
  return removed.join('') === (hasLiteralCR(patch) ? original : original.replace(/\r\n?/g, '\n'));
}

function replayOrNull(original, patch, options) {
  try {
    return applySinglePatch(original, patch, { trustCounts: options.trustCounts });
  } catch (error) {
    if (error instanceof PatchError) return null;
    throw error;
  }
}

/**
 * Check a parsed section before either deterministic replay or model repair.
 * An explicit creation must not prepend to a populated file. A deletion with
 * hunks must account for every line, including any local additions.
 * @param {string | undefined} original Absent paths are already deleted.
 * @param {string} patch
 * @param {ReplayOptions} [options]
 * @returns {'apply' | 'keep' | 'delete'}
 * @throws {PatchError}
 */
export function checkOperation(original, patch, options = {}) {
  const edits = isParsedEditBlock(patch) ? readEditBlocks(patch, true) : null;
  if (edits) {
    const search = edits[0]?.search;
    if (original === undefined && search?.length) throw new PatchError('Missing file', { code: 'missing_file' });
    if (original && search?.length === 0) {
      throw new PatchError('Creation conflicts with current contents', { code: 'already_exists' });
    }
    if (original && elidesFile(original, edits)) throw new PatchError('The whole-file block leaves out part of the file');
    return 'apply';
  }
  const kind = sectionKind(patch);
  checkSection(patch, options, original, kind !== 'create' && original !== undefined && !hasRows(patch, /^[-+]/));
  if (kind === 'delete') {
    if (original === undefined || matchesDeletion(original, patch, options)) return 'delete';
    throw new PatchError('Deletion conflicts with current contents', { code: 'incomplete_deletion' });
  }
  if (kind === 'create') {
    if (!original) return 'apply';
    if (replayOrNull('', patch, options) === original) return 'keep';
    throw new PatchError('Creation conflicts with current contents', { code: 'already_exists' });
  }
  const hunkless = UNIFIED_START.test(patch) && !hasHunk(patch);
  // Additions alone can create a file. Old rows need one.
  if (original === undefined && (hunkless || !hasRows(patch) || hasRows(patch, /^[- ]/)
      || (options.anchored && !options.additionsCreate))) {
    throw new PatchError('Missing file', { code: 'missing_file' });
  }
  if (!hunkless) return 'apply';
  // A bare header pair is a truncated edit. Git writes one only with metadata.
  if (options.anchored && !patch.startsWith('diff --git ')) throw new PatchError('Header without hunks');
  return 'keep';
}

// Judge the section's own syntax, without reading the file.
function checkSection(patch, options, original, truncated = false) {
  if (isParsedEditBlock(patch)) return;
  const kind = sectionKind(patch);
  checkHunkless(patch, kind, options.anchored);
  if (kind === 'create') checkCreation(patch);
  if (hasHunk(patch) && (options.anchored || truncated)) parseHunks(patch, readsCR(patch, original), options, kind);
}

/**
 * @param {string | undefined} original
 * @param {string} patch
 * @returns {'apply' | 'keep' | 'delete' | 'conflict'} checkOperation, with every refusal as 'conflict'
 */
export function fileOperation(original, patch) {
  try {
    return checkOperation(original, patch);
  } catch (error) {
    if (error instanceof PatchError) return 'conflict';
    throw error;
  }
}

/** @param {string} source @param {string} patch @returns {string | null} */
export function anchoredUpdate(source, patch) {
  return sectionKind(patch) === 'edit' ? applySinglePatch(source, patch, { anchored: true }) : null;
}

/**
 * Apply a proposal offline using unique, ordered anchors, exact deletions,
 * narrowly recognized comment gaps and complete postimages. No model calls.
 *
 * The same inputs give the same map, or an error with the same `code`, in the
 * Python and Rust `apply_anchored`.
 * @param {string} diffText
 * @param {Record<string, string>} files
 * @returns {Record<string, string>} A new map. The input is never mutated.
 * @throws {PatchError} on a malformed, unsafe, ambiguous or unresolved edit
 */
export function applyAnchored(diffText, files) {
  checkArguments('applyAnchored', diffText, files);
  return buildPlan(diffText, files, true).files;
}

/**
 * @typedef {{files: Record<string, string>, staged: Record<string, string>,
 *   pending: string[], hunks: import('./anchored.js').HunkDecision[]}} AnchoredPlan
 */
/**
 * Preview independently matched hunks without publishing a partial file.
 * Only the hunk records omit source and proposal text. Keep both maps private.
 * @param {string} diffText
 * @param {Record<string, string>} files
 * @returns {AnchoredPlan}
 * @throws {PatchError} on malformed input, unsafe paths or file operation conflicts
 */
export function planAnchored(diffText, files) {
  checkArguments('planAnchored', diffText, files);
  return buildPlan(diffText, files, false);
}

/** @param {Record<string, string>} files @returns {(path: string | null) => string | undefined} */
export const fileLookup = files => path => {
  const text = hasOwn(files, path) ? files[path] : undefined;
  if (text !== undefined && typeof text !== 'string') {
    throw new TypeError(`The content of ${JSON.stringify(path)} must be a string`);
  }
  return text;
};

// Name the file and section of any refusal raised by `check`.
function inSection(path, section, check) {
  try {
    return check();
  } catch (error) {
    if (error instanceof PatchError) {
      error.path ??= path;
      error.section ??= section;
    }
    throw error;
  }
}

/** @returns {PatchError} */
function pendingError({ path, section, hunk, reason }) {
  const code = reason === 'ambiguous_match' ? 'ambiguous' : reason === 'malformed_hunk' ? 'invalid_patch' : 'no_match';
  return new PatchError(`${path} section ${section} hunk ${hunk}: ${reason}`, { code, path, reason, section, hunk });
}

/** @returns {AnchoredPlan} With `complete`, throw for the first path which stays pending. */
function buildPlan(diffText, files, complete) {
  const result = new Map(Object.entries(files));
  const staged = new Map();
  /** @type {import('./anchored.js').HunkDecision[]} */
  const hunks = [];
  const ambiguous = new Set();
  const anchored = { anchored: true };
  const lookup = fileLookup(files);
  const groups = parsePatchGroups(diffText, { ...anchored, lookup, ambiguous });
  if (!groups.length && trim(diffText.replace(/^\ufeff/, ''))) throw new PatchError('No edits found');
  // A malformed later section fails the whole patch before any file is read.
  for (const [path, sections] of groups) {
    for (const [index, patch] of sections.entries()) inSection(path, index + 1, () => checkSection(patch, anchored, lookup(path)));
  }
  for (const [path, sections] of groups) {
    if (!safePath(path)) throw new PatchError('Unsafe patch path', { code: 'unsafe_path', path });
    if (ambiguous.has(path)) throw new PatchError('Header names two existing files', { code: 'ambiguous', path });
    const initial = lookup(path);
    const first = hunks.length;
    let blocked = false;
    for (const [index, patch] of sections.entries()) {
      inSection(path, index + 1, () => {
        const update = sectionKind(patch) === 'edit';
        if (blocked && !update) return;
        const source = result.get(path);
        const action = checkOperation(source, patch, anchored);
        if (action === 'delete') result.delete(path);
        if (action !== 'apply') return;
        const plan = { path, section: index + 1, blocked, hunks };
        const text = applySinglePatch(source ?? '', patch, { anchored: update, plan });
        if (!blocked) result.set(path, text);
        blocked = hunks.slice(first).some(d => d.reason);
      });
    }
    if (blocked) {
      if (complete) throw pendingError(hunks.slice(first).find(d => d.reason));
      staged.set(path, result.get(path));
      if (initial === undefined) result.delete(path);
      else result.set(path, initial);
    }
  }
  return { files: Object.fromEntries(result), staged: Object.fromEntries(staged), pending: [...staged.keys()], hunks };
}

/**
 * Apply a unified diff or path-labelled edit blocks to an in-memory file map.
 *
 * @param {Record<string, string>} files map of path -> content
 * @param {string} diffText unified diff string
 * @returns {{ changed: boolean, files: Record<string, string> }}
 *   `changed` is true iff at least one file was created, modified, or deleted.
 *   `files` is a new map; on failure it equals the input (no partial changes).
 */
export function applyDiff(files, diffText) {
  checkArguments('applyDiff(files, diffText)', diffText, files);
  const original = { ...files };
  const working = Object.assign(Object.create(null), files);
  // Exact counts are trusted here, as in the other runtimes' strict appliers.
  const strict = { trustCounts: true };
  const lookup = fileLookup(files);
  let filePatches;
  try {
    filePatches = parsePatchGroups(diffText, { lookup });
    for (const [filePath, sections] of filePatches) {
      lookup(filePath);
      if (!safeMapPath(filePath, hasOwn(files, filePath))) return { changed: false, files: original };
      for (const patch of sections) {
        const action = checkOperation(working[filePath], patch, strict);
        if (action === 'delete') delete working[filePath];
        if (action === 'apply') working[filePath] = applySinglePatch(working[filePath] ?? '', patch, strict);
      }
    }
  } catch (error) {
    if (error instanceof PatchError) return { changed: false, files: original };
    throw error;
  }

  // Verify that at least one file actually changed.
  let anyChange = false;
  for (const [path] of filePatches) {
    const had = hasOwn(original, path);
    const has = hasOwn(working, path);
    if (had !== has || (has && original[path] !== working[path])) {
      anyChange = true;
      break;
    }
  }

  if (!anyChange) {
    return { changed: false, files: { ...original } };
  }
  return { changed: true, files: { ...working } };
}

/**
 * Parse the hunks of a single-file patch.
 *
 * Returns null when a body line is ambiguous (`++`, which is either a doubled
 * add marker or a literal line that starts with `+`). A non-standard hunk
 * header with no line numbers is kept and anchored at the start of the file.
 * {@link applyPatchToFile} refuses that header instead; this parser exists so
 * a later intent check can still see the `+`/`-` lines.
 *
 * @param {string} patch
 * @param {string} [original] the file, if the line endings of its rows matter
 * @returns {Array<{ hint: number, ops: Array<{ kind: string, text: string }>, bare?: boolean, label?: string, atEnd?: boolean }> | null}
 */
export function parsePatchHunks(patch, original = undefined) {
  const patchLines = contentLines(patch || '', readsCR(patch || '', original));
  const indexed = hasGitIndex(patch || '');
  /** @type {ReturnType<typeof parsePatchHunks>} */
  const hunks = [];
  let i = 0;
  while (i < patchLines.length) {
    const line = patchLines[i];
    if (!isHunk(line)) {
      i += 1;
      continue;
    }
    const { match, bare, label } = readHeader(line);
    const { rows, end, atEnd } = readRows(patchLines, i);
    i = end;
    if (rows.some(doubledPlus) && !indexed && !line.endsWith('@@ *** Add File') && !literalPlus(match, rows)) return null;
    /** @type {Array<{ kind: string, text: string }>} */
    const ops = [];
    for (const pline of rows) {
      if (pline.startsWith('\\')) continue;
      if (pline.startsWith('-')) ops.push({ kind: 'del', text: pline.slice(1) });
      else if (pline.startsWith('+')) ops.push({ kind: 'add', text: pline.slice(1) });
      else if (pline.startsWith(' ')) ops.push({ kind: 'context', text: pline.slice(1) });
      else ops.push({ kind: 'context', text: pline });
    }
    hunks.push({ hint: match ? hunkOffset(match) : 0, ops, bare, label, atEnd });
  }
  return hunks;
}

/**
 * @param {string[]} lines
 * @returns {Map<string, number>}
 */
function lineCounts(lines) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const line of lines) counts.set(line, (counts.get(line) || 0) + 1);
  return counts;
}

/**
 * @param {Map<string, number>} budget
 * @param {string} text
 * @returns {boolean}
 */
function takeOne(budget, text) {
  const n = budget.get(text) || 0;
  if (n <= 0) return false;
  if (n === 1) budget.delete(text);
  else budget.set(text, n - 1);
  return true;
}

/**
 * True when `updatedLines` is `originalLines` with only the budgeted `-`
 * lines removed and the `+` lines of the hunks inserted, in an order that keeps
 * every surviving line in its original relative order. An added line can have
 * the names that the file uses now, and must have them where that is certain.
 *
 * @param {string[]} originalLines
 * @param {string[]} updatedLines
 * @param {Map<string, number>} delCounts
 * @param {{ops: import('./anchored.js').Operation[]}[]} hunks
 * @returns {boolean}
 */
function isPlusMinusEdit(originalLines, updatedLines, delCounts, hunks) {
  const delLeft = new Map(delCounts);
  const index = new DriftIndex(originalLines, false);
  // Added rows by their text and by their shape, the next one last.
  const additions = [], waiting = new Map();
  const list = key => waiting.get(key) ?? waiting.set(key, []).get(key);
  const shapeOf = text => 'shape ' + changeKey(text.replace(WORD, '\0'));
  for (const { ops } of hunks) {
    const allows = rowCheck(ops, index);
    for (const [k, { kind, text }] of ops.entries()) if (kind === 'add') additions.push({ text, k, allows, used: false });
  }
  for (const add of [...additions].reverse()) for (const key of [changeKey(add.text), shapeOf(add.text)]) list(key).push(add);
  let left = additions.length;
  // `start` is the original row where this run of changes begins.
  const takeAdded = (line, start) => {
    for (const key of [changeKey(line), shapeOf(line)]) {
      const rows = list(key);
      while (rows.at(-1)?.used) rows.pop();
      for (let n = rows.length - 1; n >= 0; n--) {
        if (rows[n].used || !rows[n].allows(rows[n].k, line, start, changeKey)) continue;
        rows[n].used = true;
        left--;
        return true;
      }
    }
    return false;
  };
  let i = 0;
  let j = 0;
  let start = null;
  while (i < originalLines.length || j < updatedLines.length) {
    if (i < originalLines.length && originalLines[i] === updatedLines[j]) {
      i += 1;
      j += 1;
      start = null;
      continue;
    }
    start ??= i;
    if (j < updatedLines.length && takeAdded(updatedLines[j], start)) {
      j += 1;
      continue;
    }
    if (i < originalLines.length && takeOne(delLeft, originalLines[i])) {
      i += 1;
      continue;
    }
    return false;
  }
  // A model may echo the input or return just the deletion half of an
  // edit. Every requested change must be accounted for. A line removed
  // and added back verbatim can already have matched as a surviving line.
  if (!delLeft.size) return !left;
  const present = lineCounts(originalLines);
  for (const { text, used } of additions) {
    if (!used && delLeft.has(text) && takeOne(present, text)) {
      left--;
      takeOne(delLeft, text);
    }
  }
  return !delLeft.size && !left;
}

/**
 * @param {string} text
 * @returns {string}
 */
function leadingWhitespace(text) {
  const m = /^[ \t]*/.exec(text);
  return m ? m[0] : '';
}

const IDENT_PAIR_MIN = 0.55;

/**
 * @param {string} text
 * @returns {boolean}
 */
function isEllipsis(text) {
  const trimmed = String(text || '').trim();
  return trimmed === '...' || trimmed === '…' || trimmed === '....' || trimmed === '..';
}

/**
 * Identity ignoring whitespace and trailing semicolons. Case-sensitive, so
 * `False` and `false` stay different.
 *
 * @param {string} line
 * @returns {string}
 */
function trivialKey(line) {
  let collapsed = String(line || '').replace(/\s+/g, '');
  while (collapsed.endsWith(';')) collapsed = collapsed.slice(0, -1);
  return collapsed;
}

/**
 * Ratcliff/Obershelp match size, the same ratio basis as Python's
 * difflib.SequenceMatcher for short lines (no autojunk).
 *
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function matchingSize(a, b) {
  if (!a.length || !b.length) return 0;
  let bestLen = 0;
  let bestI = 0;
  let bestJ = 0;
  const cols = b.length;
  let prev = new Uint32Array(cols + 1);
  let cur = new Uint32Array(cols + 1);
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= cols; j++) {
      if (a.charCodeAt(i - 1) === b.charCodeAt(j - 1)) {
        const len = prev[j - 1] + 1;
        cur[j] = len;
        if (len > bestLen) {
          bestLen = len;
          bestI = i - len;
          bestJ = j - len;
        }
      } else {
        cur[j] = 0;
      }
    }
    const swap = prev;
    prev = cur;
    cur = swap;
    cur.fill(0);
  }
  if (bestLen === 0) return 0;
  return bestLen
    + matchingSize(a.slice(0, bestI), b.slice(0, bestJ))
    + matchingSize(a.slice(bestI + bestLen), b.slice(bestJ + bestLen));
}

// Scoring is quadratic. Drift on a longer (generated or minified) line teaches nothing.
const MAX_SCORED = 1024;

// Character counts in 128 buckets, which can only overstate what two keys share.
const buckets = new Int32Array(128);
function sharedCharacters(left, right) {
  buckets.fill(0);
  let shared = 0;
  for (let i = 0; i < left.length; i++) buckets[left.charCodeAt(i) & 127]++;
  for (let i = 0; i < right.length; i++) if (buckets[right.charCodeAt(i) & 127]-- > 0) shared++;
  return shared;
}

/**
 * Similarity of two lines, given their trivial keys. The Python runtime has
 * the same length limit. A score which cannot exceed `floor` may be reported as 0.
 * @param {string} left
 * @param {string} right
 * @param {number} [floor]
 * @returns {number}
 */
function anchorScore(left, right, floor = 0) {
  if (left === right) return 1;
  const total = left.length + right.length;
  const shortest = Math.min(left.length, right.length);
  if (shortest < 4 || total - shortest > MAX_SCORED) return 0;
  if ((2 * shortest) / total <= floor || (2 * sharedCharacters(left, right)) / total <= floor) return 0;
  return (2 * matchingSize(left, right)) / total;
}

// Translate a diff's named changes to comparable keys. Kept lines still
// compare verbatim. Quotes, whitespace and trailing semicolons may drift on
// a changed line. A missing '-' may also sit beside unique hunk context.
function changeKey(line) {
  return trivialKey(line).replace(/"/g, "'");
}

function modelDeletions(hunks, originalLines) {
  const present = new Set(originalLines);
  const positions = new Map();
  originalLines.forEach((line, i) => {
    const key = changeKey(line);
    positions.set(key, positions.has(key) ? -1 : i);
  });
  const deletions = [];
  for (const { hint, ops } of hunks) {
    const oldSide = ops.filter((op) => op.kind !== 'add');
    const hasContext = oldSide.some((op) => op.kind === 'context');
    oldSide.forEach(({ kind, text }, i) => {
      if (kind !== 'del') return;
      let deletion = text;
      const key = changeKey(text);
      if (!present.has(text) && positions.get(key) >= 0) {
        deletion = originalLines[positions.get(key)];
      } else if (!positions.has(key)) {
        const candidates = new Set();
        for (const offset of [-1, 1]) {
          const neighbor = oldSide[i + offset];
          if (neighbor?.kind !== 'context' || !neighbor.text.trim()) continue;
          const anchor = positions.get(changeKey(neighbor.text));
          if (anchor >= 0) candidates.add(anchor - offset);
        }
        // A context-free hunk can identify a close spelling at its header.
        if (!hasContext) candidates.add(hint + i);
        if (candidates.size === 1) {
          const [index] = candidates;
          const candidate = originalLines[index];
          const minScore = hasContext ? 0.8 : 0.91;
          if (candidate !== undefined && (key.toLowerCase() === changeKey(candidate).toLowerCase()
              || anchorScore(trivialKey(text), trivialKey(candidate)) >= minScore)) {
            deletion = candidate;
          }
        }
      }
      deletions.push(deletion);
    });
  }
  return deletions;
}

// Different lines of code often score above 0.5. From 0.8 a line can stand for another one.
const LOOKALIKE = 0.7;

/**
 * Leave out the only deleted row of a patch that the file does not have. Models invent one inside a block that they
 * replace. It has to stand between two deleted rows that are neighbors in the file, so nothing can be left there, and
 * no row of the file may resemble it. The other old rows of its hunk have to be in exactly one place.
 * @param {string[]} lines
 * @param {any[]} hunks
 * @returns {any[] | null} null if the patch has no such row
 */
function withoutInventedRow(lines, hunks) {
  const present = new Set(lines);
  const missing = hunks.flatMap(({ ops }) => ops.filter(op => op.kind === 'del' && !present.has(op.text)));
  if (missing.length !== 1) return null;
  const [row] = missing, { ops } = hunks.find(hunk => hunk.ops.includes(row));
  const old = ops.filter(op => op.kind !== 'add'), at = old.indexOf(row);
  if (row.noNewline || old[at - 1]?.kind !== 'del' || old[at + 1]?.kind !== 'del') return null;
  const sites = blockSites(lines, old.filter(op => op !== row).map(op => op.text));
  if (sites.next().done || !sites.next().done) return null;
  const key = trivialKey(row.text);
  if (key.length < 4 || key.length > MAX_SCORED) return null; // Too short or too long to compare.
  if (lines.some(line => anchorScore(key, trivialKey(line), LOOKALIKE) > LOOKALIKE)) return null;
  return hunks.map(hunk => (hunk.ops === ops ? { ...hunk, ops: ops.filter(op => op !== row) } : hunk));
}

/**
 * What an exact patch makes of a file if its invented row is left out. Nothing confirms that the row was a mistake,
 * so this can only check a repair.
 * @param {string} originalContent
 * @param {string} patch
 * @returns {string | null}
 */
function applyWithoutInventedRow(originalContent, patch) {
  try {
    const sections = singleFileSections(patch, originalContent);
    if (sections.length !== 1 || checkOperation(originalContent, sections[0]) !== 'apply') return null;
    return applySinglePatch(originalContent, sections[0], { inventedRow: true });
  } catch (error) {
    if (error instanceof PatchError) return null;
    throw error;
  }
}

/**
 * Whether `updatedContent` does something other than apply this diff's
 * `+`/`-` lines to `originalContent`.
 *
 * Aligned hunks use file-side additions and deletions, including indentation
 * shifts and identifier translations. For unaligned hunks, fuzzy matching
 * is limited to the named edits. Every surviving line stays in order. An added
 * line follows a renamed name as far as the old rows around it show the new one.
 * A deleted row that the file never had is excused only if the rest is exact.
 *
 * @param {string} originalContent
 * @param {string} updatedContent
 * @param {string} patch
 * @returns {boolean}
 */
export function diffOutputViolatesIntent(originalContent, updatedContent, patch) {
  const hunks = parsePatchHunks(patch, originalContent);
  const bodySize = (text) => [...text.replace(/\s/g, '')].length;
  const oldSize = bodySize(originalContent || '');
  let expectedSize = oldSize;
  for (const hunk of hunks || []) {
    for (const { kind, text } of hunk.ops) {
      if (kind === 'del') expectedSize -= bodySize(text);
      else if (kind === 'add') expectedSize += bodySize(text);
    }
  }

  // Match Python's output_collapsed, including on unparseable hunks.
  const newSize = bodySize(updatedContent || '');
  if (oldSize && (!newSize || newSize * 2 < expectedSize)) return true;
  if (!hunks || !hunks.length) return false;

  const literalCR = readsCR(patch, originalContent);
  const originalLines = contentLines(originalContent || '', literalCR);
  const updatedLines = contentLines(updatedContent || '', literalCR);
  const isUpdated = text => {
    const expected = contentLines(text, literalCR);
    return expected.length === updatedLines.length && expected.every((line, i) => line === updatedLines[i]);
  };
  const local = applyExact(originalContent || '', patch) ?? applyChangesOnly(originalContent || '', patch);
  if (local !== null) return !isUpdated(local);
  const rebuilt = applyWithoutInventedRow(originalContent || '', patch);
  if (rebuilt !== null && isUpdated(rebuilt)) return false;
  const deletions = modelDeletions(hunks, originalLines);
  return !isPlusMinusEdit(originalLines, updatedLines, lineCounts(deletions), hunks);
}

// Trim blanks at both ends, then semicolons. A /[ \t]+$/ search is quadratic
// in an interior run of spaces.
export function replacementBody(text) {
  let start = 0, end = text.length;
  while (start < end && ' \t'.includes(text[start])) start++;
  while (end > start && ' \t'.includes(text[end - 1])) end--;
  while (end > start && text[end - 1] === ';') end--;
  return text.slice(start, end);
}

// A name, a keyword, or a word of a string or comment.
export const WORD = /[A-Za-z_][A-Za-z0-9_]*/g;
const words = text => text.match(WORD) ?? [];
export const hasText = text => /[A-Za-z0-9]/.test(text);
// Rows with the same shape differ at most in their names.
const shape = text => replacementBody(text).replace(WORD, '\0');

/** The other forms in which the looser matchers compare the lines of one file. */
export class DriftIndex extends LineIndex {
  /** @param {string[]} lines @param {boolean} indexed whether many hunks search them */
  constructor(lines, indexed) {
    super(lines);
    this.indexed = indexed;
    /** @type {Map<(line: string) => string, LineIndex>} */
    this.views = new Map();
  }

  /** @param {(line: string) => string} form */
  view(form) {
    let view = this.views.get(form);
    if (!view) this.views.set(form, view = new LineIndex(this.lines.map(form)));
    return view;
  }

  /** @param {(line: string) => string} form @param {string[]} block @param {number} from */
  sites(form, block, from) {
    const view = this.view(form), rows = block.map(form);
    return this.indexed ? indexedSites(view, rows, from) : blockSites(view.lines, rows, from);
  }
}

/**
 * The one change of indentation that turns rows of a hunk into rows of the file.
 * @param {[string, string][]} pairs
 * @returns {((text: string) => string | null) | null}
 */
function indentShift(pairs) {
  const used = pairs.filter(([text]) => replacementBody(text));
  let [from, to] = (used[0] ?? pairs[0]).map(leadingWhitespace);
  while (from && to && from.at(-1) === to.at(-1)) [from, to] = [from.slice(0, -1), to.slice(0, -1)];
  const shift = text => !text ? '' : text.startsWith(from) ? to + text.slice(from.length) : null;
  return used.every(([text, line]) => {
    const indent = leadingWhitespace(text);
    return indent.startsWith(from) && to + indent.slice(from.length) === leadingWhitespace(line);
  }) ? shift : null;
}

/**
 * A drifted hunk in place. `rows` holds a file row for each operation: that of an
 * old row, or the one an added row goes above. It is undefined for stale context.
 * `places` holds the row of the first change at every place that competed.
 * @typedef {{rows: (number | undefined)[], shift: (text: string) => string | null, places: number[]}} Placement
 */

/**
 * Whether the file holds the whole result of a hunk, but not its old rows. A hunk which
 * removes rows needs context above and below its changes. Without it, its result says little.
 */
function alreadyApplied(ops, index) {
  const side = other => ops.filter(op => op.kind !== other).map(op => op.text);
  const held = op => op.kind === 'context' && (hasText(op.text) || ops.every(other => other.kind !== 'del'));
  const found = rows => !index.sites(replacementBody, rows, 0).next().done;
  return ops.some(op => op.kind === 'add' && hasText(op.text))
    && (ops.some(op => op.kind === 'del') ? held(ops[0]) && held(ops.at(-1)) : ops.some(held))
    && found(side('del')) && !found(side('add'));
}

/** Whether an insertion of several rows is between its own context, from `from` to `to`, or beside it. */
function addedBetween(ops, index, from, to) {
  /** @type {string[][]} */
  const runs = [];
  ops.forEach((op, k) => {
    if (op.kind === 'add') ops[k - 1]?.kind === 'add' ? runs.at(-1).push(op.text) : runs.push([op.text]);
  });
  return ops.every(op => op.kind !== 'del') && runs.every(run => run.length > 1 && run.some(hasText)
    && index.sites(replacementBody, run, Math.max(0, from - run.length)).next().value <= to);
}

/** For each start, how many old rows are there. A row with many copies tells nothing. */
function countFits(old, index) {
  const bodies = index.view(replacementBody), fits = new Map();
  for (const [i, { text }] of old.entries()) {
    const rows = hasText(text) ? bodies.at(replacementBody(text)) : [];
    if (rows.length <= 32) for (const row of rows) fits.set(row - i, (fits.get(row - i) ?? 0) + 1);
  }
  return fits;
}

// A row with more new names than this is other code, not renamed code.
const MAX_RENAMED = 2;

/**
 * Find a hunk whose context differs only by renamed names. A name has one new name,
 * but can also stay in some places, such as a key. The fewest new names win. A hunk
 * with separate changes has to use such a name in an added row.
 * @returns {Placement | null}
 */
function renamedSite(hunk, index, cursor) {
  const { ops } = hunk;
  const { found, places } = renamedCopies(hunk, index, cursor);
  if (found.length !== 1) return null;
  let { start: at, names, shift } = found[0];
  const changed = [...ops.keys()].filter(k => ops[k].kind !== 'context');
  const renames = op => op.kind === 'add' && words(op.text).some(word => names.has(word));
  if (changed.length <= changed.at(-1) - changed[0] && !ops.some(renames)) return null;
  return { rows: ops.map(op => op.kind === 'add' ? at : at++), shift, places };
}

/**
 * All sites of `renamedSite` with the fewest renamed words. `places` are their first changed rows.
 * @param {import('./anchored.js').Hunk | ReturnType<typeof parsePatchHunks>[number]} hunk
 * @param {DriftIndex} index
 * @param {number} cursor
 */
function renamedCopies(hunk, index, cursor) {
  const { ops } = hunk;
  const old = ops.filter(op => op.kind !== 'add');
  if (!old.some(op => op.kind === 'context')) return { found: [], places: [] };
  const bodies = index.view(replacementBody), wanted = old.map(op => replacementBody(op.text));
  const same = (start, i) => bodies.lines[start + i] === wanted[i];
  const shapes = old.map(op => shape(op.text));
  let found = [];
  for (const start of [...countFits(old, index).keys()].sort((a, b) => a - b)) {
    if (start < cursor || start + old.length > index.lines.length
        || shapes.some((text, i) => shape(index.lines[start + i]) !== text)) continue;
    const names = new Map(), sources = new Map();
    const fits = old.every(({ kind, text }, i) => {
      // A stale row which still exists elsewhere was moved or copied, not renamed.
      if (!same(start, i) && (kind === 'del' || bodies.at(wanted[i]).length)) return false;
      const to = words(index.lines[start + i]);
      return words(text).every((word, j) => {
        const name = to[j];
        if (!sources.has(name)) sources.set(name, word);
        if (name !== word && !names.has(word)) names.set(word, name);
        return sources.get(name) === word && (name === word || names.get(word) === name);
      }) && names.size <= MAX_RENAMED;
    });
    const shift = fits && indentShift(old.map((op, i) => [op.text, index.lines[start + i]]));
    if (shift) found.push({ start, end: start + old.length, shift, names });
  }
  const fewest = found.reduce((least, site) => Math.min(least, site.names.size), MAX_RENAMED);
  found = found.filter(site => site.names.size === fewest);
  const places = found.map(site => changedRows(ops, site).from);
  if (hunk.bare) found = narrowSites(found.map(site => ({ ...site, ...changedRows(ops, site) })), hunk, index);
  return { found, places };
}

/**
 * Whether the old rows fit another place apart from `start` at least as well, except
 * that its rows only resemble the deleted ones. Then those were changed there, and
 * the rows at `start` are another copy.
 */
function changedElsewhere(ops, start, index) {
  const old = ops.filter(op => op.kind !== 'add');
  const keys = index.view(trivialKey).lines, fits = [...countFits(old, index)];
  const near = at => Math.abs(at - start) < old.length;
  const here = fits.reduce((most, [at, count]) => near(at) ? Math.max(most, count) : most, 0);
  const resembles = at => old.every(({ kind, text }, i) => kind === 'context'
    || anchorScore(trivialKey(text), keys[at + i] ?? '', IDENT_PAIR_MIN) > IDENT_PAIR_MIN);
  return fits.some(([at, count]) => count > here && !near(at) && resembles(at));
}

/**
 * Whether the line number names another place where every old row resembles the one
 * there, and at least one differs only in its names. Then the rows that fit can be another
 * copy, and the target has changed. A line number never selects a place here.
 */
function namedElsewhere(hunk, rows, index) {
  const { hint, bare, ops } = hunk;
  const old = ops.filter(op => op.kind !== 'add').map(op => op.text);
  if (bare || !old.length) return false;
  const change = ops.findIndex(op => op.kind !== 'context');
  const start = rows[change] - ops.slice(0, change).length;
  const keys = index.view(trivialKey).lines, wanted = old.map(trivialKey);
  const resembles = at => at >= 0 && at + old.length <= keys.length
    && wanted.every((key, i) => anchorScore(key, keys[at + i], IDENT_PAIR_MIN) > IDENT_PAIR_MIN)
    && old.some((text, i) => hasText(text) && shape(text) === shape(index.lines[at + i]));
  // Models miscount lines by about this much.
  return [0, -1, 1, -2, 2, -3, 3].some(offset => Math.abs(hint + offset - start) > old.length && resembles(hint + offset));
}

const CLOSER = /^[ \t})\]]*[;,]?$/;

/**
 * Whether the context above an edit belongs to another block than the place at `start`: a quoted row is in the file once,
 * and its block ends before that place. Any other context row near the place, on its own side of the edit, outweighs that.
 * @param {import('./anchored.js').Operation[]} ops
 * @param {number} first the first changed row of the hunk
 * @param {number} last the last one
 * @param {number} start where the removed rows are in the file
 * @param {number} end
 * @param {DriftIndex} index
 */
function inOtherBlock(ops, first, last, start, end, index) {
  const { lines } = index, view = index.view(trivialKey);
  const indent = row => leadingWhitespace(lines[row]).length, here = indent(start);
  let found = false;
  for (const [k, { kind, text }] of ops.entries()) {
    if (kind !== 'context' || !hasText(text) || isEllipsis(text)) continue;
    const rows = view.at(trivialKey(text)), [row] = rows;
    const distance = k < first ? first - k : k - last;
    const gap = row => k < first ? start - row : row - end + 1;
    const near = rows.some(row => gap(row) > 0 && gap(row) <= 2 * distance + 3);
    // Near the place, only the head of a block is certain to be another one.
    if (k < first && rows.length === 1 && row < start && (!near || indent(row) < here)) {
      const limit = Math.min(indent(row), here - 1);
      let at = row + 1;
      while (at < start && (CLOSER.test(lines[at]) || indent(at) > limit)) at++;
      if (at < start) {
        found = true;
        continue;
      }
    }
    if (near) return false;
  }
  return found;
}

/**
 * Locate one contiguous +/- edit by its deleted rows, using surrounding context
 * only to break ties. Never copy stale context into the file.
 * @returns {Placement | null}
 */
function replacementSite(hunk, index, cursor) {
  const { lines } = index;
  const { ops } = hunk;
  const first = ops.findIndex(op => op.kind !== 'context');
  let last = ops.length - 1;
  while (ops[last].kind === 'context') last--;
  const edit = ops.slice(first, last + 1);
  if (edit.some(op => op.kind === 'context')) return null;

  const removed = edit.filter(op => op.kind === 'del').map(op => op.text);
  const candidates = [];
  for (const i of index.sites(replacementBody, removed, cursor)) {
    candidates.push(i);
    if (candidates.length > 32) return null;
  }
  if (!candidates.length) return null;
  const keys = index.view(trivialKey).lines;
  // A context line which is nowhere in the file cannot confirm any candidate.
  const known = contexts => contexts.filter(op => !isEllipsis(op.text)).map(op => trivialKey(op.text))
    .filter(key => key && keys.includes(key));
  function confirmations(contexts, start, end) {
    let count = 0;
    for (const key of contexts) {
      const i = keys.indexOf(key, start);
      if (i < 0 || i >= end) continue;
      count++;
      start = i + 1;
    }
    return count;
  }
  let start = candidates[0];
  if (candidates.length > 1) {
    const above = known(ops.slice(0, first)), below = known(ops.slice(last + 1));
    const scores = candidates.map(i =>
      confirmations(above, cursor, i) + confirmations(below, i + removed.length, lines.length));
    const best = Math.max(...scores);
    let tied = candidates.filter((_, i) => scores[i] === best);
    // A literal copy outranks those with another indentation.
    if (tied.length > 1) tied = tied.filter(i => removed.every((text, j) => lines[i + j] === text));
    if (tied.length !== 1) return null;
    start = tied[0];
  }
  if (changedElsewhere(ops, start - ops.slice(0, first).length, index)) return null;
  if (inOtherBlock(ops, first, last, start, start + removed.length, index)) return null;
  // The context must not contradict the label.
  const sites = candidates.map(i => ({ start: i, end: i + removed.length }));
  if (hunk.bare && !narrowSites(sites, hunk, index).some(site => site.start === start)) return null;
  const shift = indentShift(removed.map((text, j) => [text, lines[start + j]]));
  if (!shift) return null;
  let at = start;
  const rows = ops.map((op, k) => k < first || k > last ? undefined : op.kind === 'add' ? at : at++);
  // Context right beside the edit still counts where it is intact.
  for (let k = first - 1, row = start - 1; k >= 0 && lines[row] === ops[k].text; k--) rows[k] = row--;
  for (let k = last + 1, row = at; k < ops.length && lines[row] === ops[k].text; k++) rows[k] = row++;
  return { rows, shift, places: candidates };
}

/**
 * Place additions beside the file's own context lines. Each anchor is the
 * highest-scoring remaining line in file order. At least half must agree.
 * @returns {Placement | null}
 */
function insertionSite(hunk, index, cursor) {
  const { lines } = index;
  const { ops } = hunk;
  const keys = index.view(trivialKey).lines;
  function align(backwards) {
    const rows = new Array(ops.length).fill(undefined);
    let pending = [];
    let last = backwards ? lines.length : cursor - 1;
    const step = backwards ? -1 : 1;
    let contexts = 0;
    let matched = 0;
    for (let k = backwards ? ops.length - 1 : 0; k >= 0 && k < ops.length; k += step) {
      const { kind, text } = ops[k];
      if (kind === 'add') {
        pending.push(k);
        continue;
      }
      if (isEllipsis(text)) continue;
      contexts++;
      // The nearest equal key scores 1, which no other line can exceed.
      const key = trivialKey(text);
      let best = !backwards ? keys.indexOf(key, last + 1) : last > cursor ? keys.lastIndexOf(key, last - 1) : -1;
      if (best < cursor) best = -1;
      let bestScore = best < 0 ? 0.91 - Number.EPSILON : 1; // 0.91 itself is enough.
      for (let i = last + step; bestScore < 1 && i >= cursor && i < lines.length; i += step) {
        const score = anchorScore(key, keys[i], bestScore);
        if (score > bestScore) {
          best = i;
          bestScore = score;
        }
      }
      if (best < 0) continue;
      matched++;
      rows[k] = last = best;
      for (const add of pending) rows[add] = last + Number(backwards);
      pending = [];
    }
    if (!matched || matched * 2 < contexts) return null;
    for (const add of pending) rows[add] = last + Number(!backwards);
    return rows;
  }

  const rows = align(false);
  const reverse = rows && align(true);
  if (!reverse || ops.some((op, k) => op.kind === 'add' && rows[k] !== reverse[k])) return null;
  // A context row right beside the added ones must hold them in place. Two ways to pair it prove nothing.
  const holds = (k, step) => {
    const row = rows[k];
    while (ops[k]?.kind === 'add') k += step;
    return rows[k] !== undefined && rows[k] === reverse[k] && row === rows[k] + Number(step < 0);
  };
  if (ops.some((op, k) => op.kind === 'add' && !holds(k, -1) && !holds(k, 1))) return null;
  const first = ops.findIndex(op => op.kind === 'add');
  if (changedElsewhere(ops, rows[first] - first, index)) return null;
  return { rows, shift: text => text, places: [rows[first]] };
}

/**
 * Pair the old rows with file rows, from the changes outwards. A row which was matched
 * far from its neighbours belongs to other code. It is paired again or left out.
 */
function pairContext(ops, rows, index) {
  const keys = index.view(trivialKey).lines;
  const paired = rows.map((row, k) => ops[k].kind === 'context' ? undefined : row);
  for (const step of [1, -1]) {
    let at, reach = 3;
    for (let k = step > 0 ? 0 : ops.length - 1; ops[k]; k += step) {
      const { kind, text } = ops[k];
      if (kind !== 'context') {
        [at, reach] = [rows[k] + (step < 0 ? -1 : Number(kind === 'del')), 3];
        continue;
      }
      if (at === undefined) continue;
      if (paired[k] === undefined && Math.abs(rows[k] - at) <= reach) paired[k] = rows[k];
      if (paired[k] === undefined && hasText(text)) {
        const key = trivialKey(text);
        let bestScore = IDENT_PAIR_MIN;
        for (let i = at; i >= 0 && i < keys.length && Math.abs(i - at) <= reach; i += step) {
          const score = anchorScore(key, keys[i], bestScore);
          if (score > bestScore) [paired[k], bestScore] = [i, score];
        }
      }
      if (paired[k] === undefined) reach++;
      else [at, reach] = [paired[k] + step, 3];
    }
  }
  return paired;
}

const LEAD = /(?:\.|->|::|-)$/, KEY = /[ \t]*:(?!:)/y, TAIL = /=(?![=>])|-/y;
const signAt = (sign, text, at) => { sign.lastIndex = at; return sign.exec(text)?.[0] ?? ''; };

/**
 * The words of a row with the signs that tell how each is used: as a member (`.word`),
 * as a key or keyword argument (`word:`, `word=`), beside a dash or as a whole string.
 * A rename can leave one of these uses alone.
 * @param {string} text
 */
function uses(text) {
  return Array.from(text.matchAll(WORD), ({ 0: word, index }) => {
    const end = index + word.length, before = text[index - 1];
    const quoted = '"\'`'.includes(before ?? ' ') && text[end] === before;
    const lead = quoted ? '"' : LEAD.exec(text.slice(Math.max(0, index - 2), index))?.[0] ?? '';
    return { word, use: lead + word + (signAt(KEY, text, end + Number(quoted)) ? ':' : signAt(TAIL, text, end)) };
  });
}

/**
 * The names that the added rows need where the file has renamed some since the diff was
 * made. The file rows which hold the old rows are the evidence, for each use of a name on
 * its own. A use without an entry keeps its name. One name is certain. With none or
 * several, the evidence does not settle it.
 * @param {import('./anchored.js').Operation[]} ops
 * @param {(number | undefined)[]} placed the file row of each operation, as in a Placement
 * @param {DriftIndex} index
 * @returns {Map<string, string[]>}
 */
function currentNames(ops, placed, index) {
  const { lines } = index;
  const usesOf = test => ops.filter(test).flatMap(op => uses(op.text));
  const wordsOf = list => new Set(list.map(({ word }) => word)), keysOf = list => new Set(list.map(({ use }) => use));
  const added = usesOf(op => op.kind === 'add'), old = wordsOf(usesOf(op => op.kind !== 'add'));
  // A removed row that is still in the file shows its own names.
  const literal = keysOf(usesOf((op, k) => op.kind === 'del' && replacementBody(op.text) === replacementBody(lines[placed[k]] ?? '')));
  const wanted = new Map(added.filter(({ word, use }) => old.has(word) && !literal.has(use)).map(({ word, use }) => [use, word]));
  /** @type {Map<string, string[]>} */
  const names = new Map();
  if (!wanted.size) return names;
  /** @type {Map<string, {word: string, found: Set<string>}>} */
  const seen = new Map();
  const note = (use, word, name) => {
    if (!seen.has(use)) seen.set(use, { word, found: new Set() });
    seen.get(use).found.add(name);
  };
  const rows = pairContext(ops, placed, index);
  for (const [k, { kind, text }] of ops.entries()) {
    if (kind === 'add' || lines[rows[k]] === undefined) continue;
    const from = uses(text), to = uses(lines[rows[k]]), there = keysOf(to);
    for (const [i, { word, use }] of from.entries()) {
      if (from.length === to.length) note(use, word, to[i].word);
      else if (there.has(use)) note(use, word, word);
    }
  }
  const at = rows.filter(row => row !== undefined), first = Math.min(...at), last = Math.max(...at);
  const inside = lines.slice(first, last + 1).flatMap(uses);
  const sides = [lines.slice(Math.max(0, first - 40), first).reverse(), lines.slice(last + 1, last + 41)].map(side => side.map(uses));
  const near = [inside, sides].flat(3), nearWords = wordsOf(near), nearUses = keysOf(near);
  // The changed rows can ask for the new name themselves.
  const removedWords = wordsOf(usesOf(op => op.kind === 'del')), addedWords = wordsOf(added);
  const asked = name => removedWords.has(name) && !addedWords.has(name);
  // Other code nearby can still use the old name. But then the next use of either name,
  // above and below, has to show the new one.
  const spreads = (use, name) => {
    const next = sides.map(side => side.find(row => row.some(other => other.use === use || other.word === name))).filter(Boolean);
    return next.length > 0 && ![inside, ...next].flat().some(other => other.use === use);
  };
  for (const [use, word] of wanted) {
    const own = seen.get(use);
    const found = own?.found ?? new Set([...seen.values()].filter(other => other.word === word).flatMap(other => [...other.found]));
    const nearby = own ? nearUses.has(use) : nearWords.has(word), [name] = found;
    if (found.size ? found.size === 1 && (name === word || asked(name)) : nearby) continue;
    const settled = found.size === 1 && (!nearby || (own && spreads(use, name)));
    names.set(use, settled ? [name] : [...new Set([...nearby ? [word] : [], ...found])]);
  }
  return names;
}

// A reply with a hunk at more offsets than this is only compared as it is written.
const MAX_OFFSETS = 8;

/**
 * Check rows of a model's reply against the added rows of one hunk. `start` is the file
 * row where the run of changes with row `k` begins. `key` is the form to compare.
 * @param {import('./anchored.js').Operation[]} ops
 * @param {DriftIndex} index
 * @returns {(k: number, line: string, start: number, key: (line: string) => string) => boolean}
 */
export function rowCheck(ops, index) {
  const oldAbove = [0], runs = [], known = new Map();
  ops.forEach((op, k) => {
    oldAbove.push(oldAbove[k] + Number(op.kind !== 'add'));
    runs.push(k && op.kind !== 'context' && ops[k - 1].kind !== 'context' ? runs[k - 1] : k);
  });
  return (k, line, start, key) => {
    const top = start - oldAbove[runs[k]], { text } = ops[k], same = key(text) === key(line);
    if (!known.has(top)) {
      if (known.size === MAX_OFFSETS) return same;
      known.set(top, currentNames(ops, ops.map((op, i) => op.kind === 'context' ? undefined : top + oldAbove[i]), index));
    }
    const names = known.get(top), from = uses(text), to = words(line);
    if (from.length !== to.length) return same;
    return from.every(({ word, use }, i) => names.has(use) ? names.get(use).includes(to[i]) : to[i] === word)
      && (same || key(text.replace(WORD, '\0')) === key(line.replace(WORD, '\0')));
  };
}

/**
 * Place the changed rows of one drifted hunk at or after `cursor`. `ops` keeps the file's own
 * rows between the changes, never the stale context. It is missing if the evidence does not
 * settle the names.
 * @param {import('./anchored.js').Hunk | ReturnType<typeof parsePatchHunks>[number]} hunk
 * @param {DriftIndex} index
 * @param {number} cursor
 * @returns {{start?: number, end?: number, rows?: (number | undefined)[], ops?: {kind: string, text: string}[],
 *   names?: [string, string][], places?: number[]} | null} `names` holds each word that was rewritten
 * @throws {PatchError} if the added rows may already be there, since a repair cannot tell either
 */
export function placeDrifted(hunk, index, cursor) {
  const { lines } = index;
  const { ops } = hunk;
  if (alreadyApplied(ops, index)) throw alreadyThere();
  const site = renamedSite(hunk, index, cursor)
    ?? (ops.some(op => op.kind === 'del') ? replacementSite : insertionSite)(hunk, index, cursor);
  if (!site || namedElsewhere(hunk, site.rows, index)) return null;
  const names = currentNames(ops, site.rows, index), renamed = new Map();
  if ([...names.values()].some(known => known.length !== 1)) return {};
  const rows = [];
  let start = -1;
  for (const [k, { kind, text }] of ops.entries()) {
    if (kind === 'context') continue;
    if (start < 0) start = cursor = site.rows[k];
    for (; cursor < site.rows[k]; cursor++) rows.push({ kind: 'context', text: lines[cursor] });
    if (kind === 'del') rows.push({ kind, text: lines[cursor++] });
    else {
      const shifted = site.shift(text);
      if (shifted === null) return null;
      const all = uses(shifted);
      rows.push({ kind, text: shifted.replace(WORD, word => {
        const name = names.get(all.shift().use)?.[0] ?? word;
        if (name !== word) renamed.set(word + ' ' + name, [word, name]);
        return name;
      }) });
    }
  }
  if (hunk.bare && !narrowSites([{ start, end: cursor }], hunk, index).length) return null;
  const held = site.rows.filter((row, k) => ops[k].kind === 'context' && row !== undefined);
  const from = Math.min(start, held[0] ?? start), to = Math.max(cursor, (held.at(-1) ?? 0) + 1);
  if (addedBetween(ops, index, from, to)) throw alreadyThere();
  const context = (from, to) => lines.slice(from, to).map(text => ({ kind: 'context', text }));
  refuseRepeated(lines, [...context(from, start), ...rows, ...context(cursor, to)], { start: from, end: to });
  return { start, end: cursor, rows: site.rows, ops: rows, names: [...renamed.values()], places: site.places };
}

/**
 * The places that a drifted hunk fits equally well, as the rows of its first old row. Empty
 * unless there are several. They explain a refusal and never authorize an edit.
 * @param {import('./anchored.js').Hunk} hunk
 * @param {DriftIndex} index
 * @param {number} cursor
 * @returns {number[]}
 */
export function driftCopies(hunk, index, cursor) {
  const { ops } = hunk, { lines } = index;
  const old = ops.filter(op => op.kind !== 'add');
  const changed = [...ops.keys()].filter(k => ops[k].kind !== 'context'), first = changed[0];
  const { found, places } = renamedCopies(hunk, index, cursor);
  if (found.length > 1) return places.map(row => row - first);
  if (changed.at(-1) - first >= changed.length) return [];
  let starts;
  const removed = ops.filter(op => op.kind === 'del').map(op => op.text);
  if (removed.length) starts = [...index.sites(replacementBody, removed, 0)].map(row => Math.max(0, row - first));
  else {
    // At least half of the context has to be there, and a row next to the added ones.
    const fits = countFits(old, index), best = [...fits.values()].reduce((most, count) => Math.max(most, count), 0);
    const beside = (start, i) => old[i] !== undefined && lines[start + i] !== undefined
      && hasText(old[i].text) && replacementBody(old[i].text) === replacementBody(lines[start + i]);
    starts = best * 2 < old.filter(op => hasText(op.text)).length ? []
      : [...fits.keys()].filter(start => start >= 0 && fits.get(start) === best && (beside(start, first - 1) || beside(start, first)));
  }
  return starts.length > 1 ? starts.sort((a, b) => a - b) : [];
}

/**
 * The changed rows of a hunk whose old rows are exactly where its line number says, or null.
 * @param {string[]} lines
 * @param {{hint: number, ops: {kind: string, text: string}[], bare?: boolean}} hunk
 */
function siteByNumber(lines, { hint, ops, bare }) {
  const old = ops.filter(op => op.kind !== 'add');
  if (bare || !old.length || old.some(({ text }, i) => lines[hint + i] !== text)) return null;
  const site = { start: hint, end: hint + old.length }, { from, to } = changedRows(ops, site);
  refuseRepeated(lines, ops, site);
  const changes = op => op.kind !== 'context';
  const first = ops.findIndex(changes), below = [...ops].reverse().findIndex(changes);
  return { start: from, end: to, ops: ops.slice(first, ops.length - below) };
}

/**
 * Last deterministic smartapply step, shared with Python's apply_changes_only.
 * Each hunk must have a unique best deletion site or sufficiently matching
 * insertion context. An unanchored hunk sends the whole file to the model.
 * Throws if the added rows may already be there, since a repair cannot tell either.
 * @param {string} original
 * @param {string} patch
 * @returns {string | null}
 */
export function applyChangesOnly(original, patch) {
  // Fuzzy replay cannot infer which emitted line an EOF marker annotates.
  if (splitLines(patch).includes('\\ No newline at end of file')) return null;
  if (original.startsWith('\ufeff') && !/[\r\n][-+ ]\ufeff/.test(patch)) {
    const text = applyChangesOnly(original.slice(1), patch);
    return text === null ? null : original[0] + text;
  }
  const hunks = parsePatchHunks(patch, original);
  if (!hunks?.some(hunk => hunk.ops.length)) return null;
  const literalCR = readsCR(patch, original);
  const lines = contentLines(original, literalCR);
  const index = new DriftIndex(lines, worthIndexing(hunks));
  const placed = [];
  let cursor = 0, highest = 0;
  for (const hunk of hunks) {
    if (hunk.ops.every(op => op.kind === 'context')) continue;
    // Hunks can share context rows. The place that the line number names exactly is always the right one.
    const site = siteByNumber(lines, hunk) ?? placeDrifted(hunk, index, !hunk.bare && hunk.hint < highest ? 0 : cursor);
    if (!site?.ops || site.start < cursor) return null;
    if (!hunk.bare) highest = Math.max(highest, hunk.hint);
    placed.push({ hint: site.start, ops: site.ops });
    cursor = site.end;
  }
  const text = replayHunks(original, lines, placed, literalCR, hunk => hunk.hint);
  const unterminated = literalCR ? !original.endsWith('\n') : !/[\r\n]$/.test(original);
  return unterminated ? text.replace(literalCR ? /\n$/ : /(?:\r\n|[\r\n])$/, '') : text;
}

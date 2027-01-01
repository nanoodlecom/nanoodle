/** Aider's path-labelled whole-file and SEARCH/REPLACE formats. */
import { blockSites } from './line-index.js';
import { PatchError, headerPair, lineFraming, startsPatch, trim, trimEnd } from './patch-syntax.js';
import { splitLinesKeepEnds } from './text.js';

export const SEARCH = '<<<<<<< SEARCH';
const DIVIDER = '=======';
export const REPLACE = '>>>>>>> REPLACE';
const MARKERS = new Set([SEARCH, DIVIDER, REPLACE]);
const eol = /(?:\r\n|\r|\n)$/;
const withoutEol = (line) => line.replace(eol, '');
// A /[ \t]+$/ search is quadratic in an interior run of spaces.
function blankEnd(text) {
  let end = text.length;
  while (end && (text[end - 1] === ' ' || text[end - 1] === '\t')) end--;
  return end;
}
const trimBlankEnd = text => text.slice(0, blankEnd(text));
const unifiedStart = /^(?:diff --git |a\/[^ \t\v\f]+[ \t\v\f]+b\/|---?[ \t\v\f]|@@|\*\*\* Begin Patch$)/;

export const FENCE = /^(`{3,}|~{3,})([^`~]*)$/;
const PLAIN = /^[\p{L}\p{N}_./@+\-]+$/u;
const ROUTE = /^[\p{L}\p{N}_./@+\-[\]()$~#=,&]+$/u;
export const EXTENSION = /\.[0-9]*[A-Za-z][A-Za-z0-9]*$/;
// A heading, a home directory, an alias or variable, or an attribute is not a relative path.
const NO_ROUTE = /^(?:#|[~$][^/]*\/|(?:file|filename|name|path|src|title)=)/i;

// A filename occupies its own line. Backticks allow spaces in paths. A route
// such as app/[id]/page.tsx needs an extension.
export function filename(label) {
  const quoted = /^`([^`\x00-\x1f]+)`$/.exec(label);
  if (quoted) return quoted[1];
  if (PLAIN.test(label)) return label;
  return ROUTE.test(label) && EXTENSION.test(label) && !NO_ROUTE.test(label) ? label : null;
}

// Whether a line looks like the name of a file, although filename() may not
// accept it. Prose ends in a colon, or has no path with an extension.
function namesFile(line) {
  const text = trim(line).replace(/[`*]{1,3}$/, '');
  if (text.endsWith(':') || text.startsWith('<') || text.includes('://')) return false;
  return namesPath(text);
}

export function namesPath(text) {
  const slash = text.includes('/');
  return /[ \t]/.test(text) ? slash && EXTENSION.test(text) : slash || EXTENSION.test(text);
}

// A line that only names a file, such as `### \`g.js\``, `**File: g.js**` or `In g.js:`.
const LABEL = new RegExp('^(?:(?:#{1,6}|>|\\*|[0-9]+[.)])[ \\t]+)*(?:\\*\\*)?'
  + '(?:(?:and )?(?:in|file|filename|path|edit|update|patch)\\b:?(?:\\*\\*)?:?[ \\t]+)?(?:\\*\\*)?'
  + '(?:`([^`]+)`|([^ \\t`*:]+))(?:\\*\\*)?(?:[ \\t]*\\([^()]*\\))?[:,]?(?:\\*\\*)?$', 'i');

/**
 * The file that a label above an edit names. readEditBlocks() accepts fewer forms, since there
 * the label selects the file to write. This one tells that an edit belongs to another file.
 * @param {string} line
 * @param {(path: string) => string | undefined} lookup returns the text of a file in the map
 */
export function labelName(line, lookup) {
  const match = /^[-+ \\@]/.test(line) ? null : LABEL.exec(trim(line));
  if (!match) return null;
  const name = (match[1] ?? match[2]).replace(/^\.\//, '');
  if (lookup(name) !== undefined) return name;
  if (/[\x00-\x1f]|:\/\//.test(name) || (match[1] === undefined && !ROUTE.test(name))) return null;
  return namesPath(name) ? name : null;
}

// The path in an info string, after the language or alone.
export function infoTarget(info) {
  return info.match(/^[^ \t\v\f]+[ \t\v\f]+([^\n]+)$/)?.[1] ?? (/[./]/.test(info) ? info : '');
}

// A file that holds a patch can be written as a whole. Anywhere else, diff rows in a file are a mistake.
const PATCH_FILE = /\.(?:diff|patch|rej)$/i;
export const isPatchFile = path => PATCH_FILE.test(path);

/** Whether an info string marks a diff. A path may follow. */
const isDiffInfo = info => /^(?:diff|patch)(?:[ \t\v\f]|$)/.test(info);

/** Whether the first header pair in the rows of a patch names this path. */
function editsPath(rows, path) {
  const i = rows.findIndex((_, j) => headerPair(rows, j));
  return i >= 0 && headerPair(rows, i).some(([, name]) => trimEnd(name).replace(/^[ab]\//, '') === path);
}

// Comments, and what Git, Subversion and mails write above the first file header or hunk of a diff.
const PREAMBLE = /^(?:\/\/|#|--|;|%|={3,}|\*\*\*|(?:Index|From|Date|Subject|Author):|(?:From|commit|diff|index|Only in) |(?:(?:old|new|new file|deleted file) mode|(?:dis)?similarity index|(?:rename|copy) (?:from|to)) )/;
// A row of a diff, or a line between two of its files.
const DIFF_ROW = /^(?:[-+ \\]|@@|[0-9]+\.[0-9])/;

// Whether a diff begins below such lines, or fills the rest of a text. A program or a Markdown file goes on below a diff in it.
function startsBelow(rows) {
  const at = rows.findIndex((row, i) => /^@@(?:[ \t-]|$)/.test(row) || startsPatch(rows, i));
  if (at < 0) return false;
  const rest = rows.slice(at);
  return (rest.some(row => row.startsWith('@@')) || trimEnd(rest[0]) === '*** Begin Patch')
    && (rows.slice(0, at).every(row => PREAMBLE.test(row)) || rest.every(row => DIFF_ROW.test(row) || PREAMBLE.test(row)));
}

/**
 * Whether the text of a fence is a diff, so that it cannot be the content of a file. In a fence for diffs any text is.
 * @param {string} info
 * @param {string[]} inner
 */
function holdsDiff(info, inner) {
  const rows = inner.filter(trim);
  return rows.length > 0 && (isDiffInfo(info) || rows.slice(0, 2).some(row => row.startsWith('@@')) || startsPatch(rows, 0)
    || startsBelow(rows)
    // A list has markers as well, but with one space.
    || (rows.every(row => /^[-+ \\@]/.test(row)) && (rows.some((row, i) => row[0] === '-' && rows[i + 1]?.[0] === '+')
      || (rows.some(row => row[0] === ' ') && rows.some(row => /^\+(?! [^ ])/.test(row))))));
}

/**
 * Whether a block for a whole file would write a diff into it. A patch file may hold one. But if it exists
 * and the block starts with a hunk, that can also be an edit of the patch file.
 * @param {string | undefined} original
 * @param {EditBlock} edit
 * @returns {boolean}
 */
export function writesDiff(original, { path, search, replacement, patch }) {
  if (search?.length) return false; // An empty SEARCH fills an empty file.
  const rows = splitLinesKeepEnds(replacement).map(withoutEol);
  const info = search ? '' : trim(FENCE.exec(withoutEol(splitLinesKeepEnds(patch)[1] ?? ''))?.[2] ?? '');
  return isPatchFile(path) ? !!original && !!rows.find(trim)?.startsWith('@@') : holdsDiff(info, rows);
}

/**
 * `row` is the line of the reply where the block starts, without the path above it.
 * @typedef {{path: string | null, search: string[] | null, replacement: string, patch: string, row: number}} EditBlock
 */

/**
 * A patch in a reply, from the line `row` up to `end`. `path` is the file that the fence itself names.
 * @typedef {{text: string, framing: string | null, open: boolean, row: number, end: number, path: string | null}} FencedPatch
 */
/**
 * Return null for other diff formats, [] for incomplete edit syntax.
 * Each entry carries a self-contained patch for the existing [path, patch] API.
 * @returns {EditBlock[] | null}
 * @param {string} text
 * @param {boolean} [singleFile] allow bare SEARCH blocks in a single-file applier
 * @param {FencedPatch[]} [patches] collects unified patches. Anchored callers pass it, and then
 *   nothing with an unclear target is ignored and different edit formats cannot be mixed.
 * @param {boolean} [complete] tells that the text cannot be cut off
 * @param {Map<number, string | null>} [fences] collects the lines that open a fence with a diff below a path line, or an uncommon one. The value is
 *   the path if backticks or the info string set it apart from prose.
 */
export function readEditBlocks(text, singleFile = false, patches = undefined, complete = false, fences = undefined) {
  if (!text.includes(SEARCH) && !text.includes('```') && !text.includes('~~~')) return null;
  const source = splitLinesKeepEnds(text);
  const lines = source.map(withoutEol);
  const edits = [];
  const raw = (start, end) => source.slice(start, end).join('');

  function readSearch(path, start, limit) {
    let pos = start + 1;
    while (pos < limit && !MARKERS.has(lines[pos])) pos++;
    if (lines[pos] !== DIVIDER || pos >= limit) return -1;
    const divider = pos++;
    while (pos < limit && !MARKERS.has(lines[pos])) pos++;
    if (lines[pos] !== REPLACE || pos >= limit) return -1;
    edits.push({ path, row: start, search: lines.slice(start + 1, divider), replacement: raw(divider + 1, pos),
      patch: (path === null ? '' : quotePath(path) + '\n') + raw(start, pos + 1) });
    return pos + 1;
  }

  // The last nonblank line decides whether a block continues the previous file.
  let previous = '';
  let unlabelled = false;
  let misnamed = false; // An ignored fence may have a target.
  let fenced = false; // A diff fence for the legacy parser.
  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    // A unified hunk (including Markdown source) belongs to the legacy parser.
    if (patches && (startsPatch(lines, i) || line.startsWith('@@'))) {
      if (edits.length || patches.length || misnamed || followedByEdit(lines, i + 1)) return [];
      patches.push({ text: raw(i, lines.length), framing: lineFraming(text), open: true, row: i, end: lines.length, path: null });
      return null;
    }
    if (!patches && unifiedStart.test(line)) {
      return edits.length || misnamed || (!singleFile && followedByFile(lines, i + 1)) ? [] : null;
    }
    const above = lines[i - 1] ?? '';
    const label = filename(above);
    const inherited = previous === REPLACE ? edits[edits.length - 1]?.path : null;
    if (line === SEARCH && !fenced) {
      const path = inherited ?? label;
      if ((!path && !singleFile) || patches?.length) return [];
      i = readSearch(path, i, lines.length);
      if (i < 0) return [];
      previous = REPLACE;
      continue;
    }
    if (MARKERS.has(line) && !fenced) return [];
    const fence = FENCE.exec(line);
    if (!fence) {
      if (trim(line)) previous = line;
      i++;
      continue;
    }
    const info = trim(fence[2]);
    const close = fence[1];
    let end = i + 1;
    while (end < lines.length && trimEnd(lines[end]) !== close) end++;
    let body = i + 1;
    while (body < end && !trim(lines[body])) body++;
    const quoted = label && above.startsWith('`');
    // Some agents put the path after the language, or use a path as the info string.
    const infoPath = infoTarget(info);
    const inHeader = infoPath && !infoPath.includes('=') ? filename(infoPath) : null;
    const target = inHeader ?? label;
    const named = /^(?:diff|patch)$/.test(info) && !quoted;
    const inner = lines.slice(i + 1, end);
    // A single word or filename above a fenced diff is often introductory
    // text. Writing the entire patch into that file would discard its source.
    // So would it with any other file, unless an explicit path names a patch file.
    const first = lines.slice(body, end), explicit = quoted || inHeader ? target : null;
    const startsDiff = isDiffInfo(info) ? inner.some((row, j) => startsPatch(inner, j) || row.startsWith('@@'))
      : first.length > 0 && (first[0].startsWith('@@') || startsPatch(first, 0));
    const labelled = target && startsDiff && (!isPatchFile(target) || editsPath(inner, target));
    const holdsPatch = labelled || ((named || (!info && !quoted && !PLAIN.test(above)))
      && inner.some((row, j) => startsPatch(inner, j) || (named && row.startsWith('@@'))));
    if (patches && holdsPatch && holdsSample(inner)) return [];
    if (holdsPatch || (!patches && close === '```' && info === 'diff' && !above.startsWith('`')
        && unifiedStart.test(lines[body]))) {
      // The reply stopped inside an open fence, so rows may be lost.
      if (edits.length || (!complete && end === lines.length)) return [];
      if (labelled && label && inHeader && label !== inHeader) return [];
      if (patches) {
        const patch = raw(i + 1, end);
        patches.push({ text: patch, framing: lineFraming(patch), open: false, row: i, end: end + 1, path: explicit });
      }
      if (labelled || close !== '```') fences?.set(i, explicit);
      fenced = !patches;
      previous = close;
      i = end + 1;
      continue;
    }
    if (patches && (patches.length || (named && label))) return [];
    let path = label;
    if (infoPath) {
      if ((inHeader || patches) && path && path !== inHeader) return [];
      path = inHeader;
    }
    if (!path && lines[body + 1] === SEARCH) {
      path = filename(lines[body]);
      if (path) body++;
    }
    // An inherited name continues SEARCH blocks. It never names a whole file.
    if (!path && lines[body] === SEARCH) path = inherited;
    if (path || lines[body] === SEARCH) {
      if (end === lines.length || (!path && !singleFile)) return [];
      if (lines[body] === SEARCH) {
        while (body < end) {
          if (!trim(lines[body])) { body++; continue; }
          if (lines[body] !== SEARCH) return [];
          body = readSearch(path, body, end);
          if (body < 0) return [];
        }
      } else {
        edits.push({ path, row: i, search: null, replacement: raw(i + 1, end),
          patch: quotePath(path) + '\n' + raw(i, end + 1) });
      }
    } else if (edits.length) return []; // Often the rest of a file that holds a fence itself.
    // An example without a target is harmless, but a SEARCH block in it is a lost edit.
    else {
      unlabelled ||= lines.slice(body, end).includes(SEARCH);
      misnamed ||= !!label || namesFile(previous) || namesFile(infoPath);
    }
    previous = close;
    i = end + 1;
  }
  if (unlabelled || (misnamed && (edits.length || fenced || patches?.length))) return [];
  if (fenced) return edits.length ? [] : null;
  return edits.length || (patches && !patches.length) ? edits : null;
}

// Whether the patch in a fence is a sample inside another fence, as in ```python.
function holdsSample(lines) {
  const above = lines.slice(0, lines.findIndex((_, i) => startsPatch(lines, i))).reverse();
  const fence = above.map(line => FENCE.exec(line)).find(Boolean);
  return !!fence && !/^(?:|diff|patch)$/.test(trim(fence[2]));
}

// Text after a raw patch must not hold another edit, which would be lost.
function followedByEdit(lines, start) {
  const fence = lines.findIndex((line, i) => i >= start && FENCE.test(line));
  return lines.includes(SEARCH, start) || (fence >= 0 && lines.some((_, i) => i > fence && startsPatch(lines, i)))
    || followedByFile(lines, start);
}

// Hunk rows above a stray fence do not name a file.
function followedByFile(lines, start) {
  let previous = '';
  for (let i = start; i < lines.length; i++) {
    const fence = FENCE.exec(lines[i]);
    if (!fence) {
      if (trim(lines[i])) previous = /^[-+ \\@]/.test(lines[i]) ? '' : lines[i];
      continue;
    }
    if ((previous && previous === lines[i - 1] && filename(previous)) || namesFile(previous)
        || namesFile(infoTarget(trim(fence[2])))) return true;
    while (++i < lines.length && trimEnd(lines[i]) !== fence[1]);
    previous = '';
  }
  return false;
}

/** @param {string} patch Grouped patch emitted by readEditBlocks. */
export function isParsedEditBlock(patch) {
  return /^`[^`\r\n]+`\n(?:<<<<<<< SEARCH(?:\r|\n)|`{3,}|~{3,})/.test(patch);
}

function quotePath(path) {
  return '`' + path + '`';
}

const COMMENT = /^(?:\/\/|#|--|;|%|\/\*|\*|<!--|\{\/\*|\(\*)/;
const ELISION = new Set(('the rest remainder remaining of this your file code class function functions method methods '
  + 'content contents lines component script style styles html css template module page section import imports test tests '
  + 'implementation logic is are remain remains stay stays keep unchanged unmodified untouched same as before here '
  + 'omitted for brevity existing previous other and').split(' '));
const TELLING = /\.{3}|\u2026|\b(?:rest|remainder|unchanged|unmodified|untouched|same|omitted|existing)\b/i;

// A comment in place of code, such as `// ... existing code ...` or `# rest of the file unchanged`.
// A bare ellipsis counts only at the left margin. Further in, it is a statement in Python.
function isElision(row) {
  if (/^(?:\.{3}|\u2026)[ \t\r\n]*$/.test(row)) return true;
  const line = trim(row);
  if (!COMMENT.test(line)) return false;
  const body = line.replace(/^[-/#;%*<!{( \t]+/, '');
  // `# ... and then retry` continues the sentence of an earlier comment.
  if (/^(?:\.{3}|\u2026)(?![A-Za-z0-9_$[{])(?![ \t]+(?:and|or|but|then|so|to)\b)/i.test(body)) return true;
  const words = body.match(/[A-Za-z]+/g) ?? [];
  return words.length > 1 && words.every(word => ELISION.has(word.toLowerCase())) && TELLING.test(body);
}

/**
 * Whether a whole-file block stands for more than it holds. A comment that the
 * file already has is no evidence.
 * @param {string} original
 * @param {EditBlock[]} edits
 */
export function elidesFile(original, edits) {
  const found = edits.filter(edit => edit.search === null)
    .flatMap(edit => splitLinesKeepEnds(edit.replacement).filter(isElision));
  if (!found.length) return false;
  const known = new Set(splitLinesKeepEnds(original).map(trim));
  return found.some(line => !known.has(trim(line)));
}

/**
 * Use exact lines first. With indentation drift, require one uniform prefix
 * across every nonblank line. Internal spaces (including string literals)
 * remain significant. Two candidate sites at the same tier are ambiguous (false).
 * @param {string[]} lines
 * @param {string[]} search
 * @param {string[]} replacement
 * @returns {{start: number, replacement: string[]} | false | null}
 */
export function locateBlock(lines, search, replacement) {
  let exact = null;
  for (const start of blockSites(lines, search)) {
    if (exact) return false;
    exact = { start, replacement };
  }
  if (exact) return exact;
  const anchor = search.findIndex(s => trimBlankEnd(s) !== '');
  if (anchor < 0) return null;
  const nonblank = [...search, ...replacement].filter(s => trimBlankEnd(s) !== '');
  let base = nonblank[0].match(/^[ \t]*/)[0];
  for (const s of nonblank) {
    while (!s.startsWith(base)) base = base.slice(0, -1);
  }
  const relative = search.map(s => trimBlankEnd(s.slice(base.length)));
  let match = null;
  let probe = 0; // Try the row which failed last first, as in blockSites.
  for (let i = 0; i + search.length <= lines.length; i++) {
    const line = lines[i + anchor];
    const indent = blankEnd(line) - relative[anchor].length;
    if (indent < 0 || !line.startsWith(relative[anchor], indent)) continue;
    const prefix = line.slice(0, indent);
    if (!/^[ \t]*$/.test(prefix)) continue;
    const differs = (s, j) => trimBlankEnd(lines[i + j]) !== (s ? prefix + s : '');
    if (differs(relative[probe], probe)) continue;
    const failed = relative.findIndex(differs);
    if (failed >= 0) {
      probe = failed;
      continue;
    }
    if (match) return false;
    match = { start: i, prefix };
  }
  return match && {
    start: match.start,
    replacement: replacement.map(s => trimBlankEnd(s) ? match.prefix + s.slice(base.length) : s),
  };
}

/**
 * Apply all blocks for one file in order, or throw without partial edits.
 * @param {string} original
 * @param {EditBlock[]} edits
 * @returns {string}
 */
export function applyEditBlocks(original, edits) {
  if (!edits.length || edits.some(e => e.path !== edits[0].path)) throw new PatchError('Expected edit blocks for one file');
  const file = new BlockFile(original || '');
  for (const { search, replacement } of edits) {
    if (search === null || !search.length) {
      // An empty SEARCH denotes creation. Refuse to overwrite or append to a populated file.
      if (search !== null && file.lines.length) {
        throw new PatchError('Empty SEARCH conflicts with a populated file', { code: 'already_exists' });
      }
      file.split(replacement);
      continue;
    }
    const match = locateBlock(file.lines, search, splitLinesKeepEnds(replacement).map(withoutEol));
    if (!match) {
      throw new PatchError('SEARCH did not identify a unique target', { code: match === false ? 'ambiguous' : 'no_match' });
    }
    file.replace(match, search.length);
  }
  return file.text;
}

/**
 * A file that stays split across its blocks. Doing that once per block made many small edits to a
 * large file quadratic.
 */
export class BlockFile {
  /** @param {string} text */
  constructor(text) {
    this.split(text);
  }

  /** @param {string} text */
  split(text) {
    this.source = splitLinesKeepEnds(text);
    this.lines = this.source.map(withoutEol);
  }

  get text() {
    return this.source.join('');
  }

  /** @param {{start: number, replacement: string[]}} match @param {number} count */
  replace({ start, replacement: added }, count) {
    const { source } = this, end = start + count;
    const ending = source[start].match(eol)?.[0] ?? source[0].match(eol)?.[0] ?? '\n';
    const terminated = eol.test(source[end - 1]);
    const rows = added.map((s, i) => s + (i < added.length - 1 || terminated ? ending : ''));
    if (rows.at(-1) === '') { // An unterminated empty row is no row at all.
      rows.pop();
      added.pop();
    }
    this.source = replaceRows(source, start, end, rows);
    this.lines = replaceRows(this.lines, start, end, added);
    // A CR row can now meet a bare LF row and become one CRLF row.
    if ([start, start + rows.length].some(i => this.source[i - 1]?.endsWith('\r') && this.source[i]?.startsWith('\n'))) this.split(this.text);
  }
}

function replaceRows(rows, start, end, added) {
  // splice() is much faster than copying, but takes a limited number of arguments.
  if (added.length > 1000) return rows.slice(0, start).concat(added, rows.slice(end));
  rows.splice(start, end - start, ...added);
  return rows;
}

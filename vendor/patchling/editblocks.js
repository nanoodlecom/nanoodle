/** Aider's path-labelled whole-file and SEARCH/REPLACE formats. */
import { splitLinesKeepEnds } from './text.js';

const SEARCH = '<<<<<<< SEARCH';
const DIVIDER = '=======';
const REPLACE = '>>>>>>> REPLACE';
const MARKERS = new Set([SEARCH, DIVIDER, REPLACE]);
const eol = /(?:\r\n|\r|\n)$/;
const withoutEol = (line) => line.replace(eol, '');
const trailingSpace = /[ \t]+$/;

// A filename occupies its own line. Backticks allow spaces in paths.
function filename(label) {
  const quoted = /^`([^`\x00-\x1f]+)`$/.exec(label);
  if (quoted) return quoted[1];
  return /^[\p{L}\p{N}_./@+\-]+$/u.test(label) ? label : null;
}

/** @typedef {{path: string | null, search: string[] | null, replacement: string, patch: string}} EditBlock */

/**
 * Return null for other diff formats, [] for incomplete edit syntax.
 * Each entry carries a self-contained patch for the existing [path, patch] API.
 * @returns {EditBlock[] | null}
 * @param {string} text
 * @param {boolean} [singleFile] allow bare SEARCH blocks in a single-file applier
 */
export function readEditBlocks(text, singleFile = false) {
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
    edits.push({ path, search: lines.slice(start + 1, divider), replacement: raw(divider + 1, pos),
      patch: (path === null ? '' : quotePath(path) + '\n') + raw(start, pos + 1) });
    return pos + 1;
  }

  for (let i = 0; i < lines.length;) {
    const line = lines[i];
    // A unified hunk (including Markdown source) belongs to the legacy parser.
    if (/^(?:diff --git |a\/\S+\s+b\/|---?\s|@@|\*\*\* Begin Patch$)/.test(line)) {
      return edits.length ? [] : null;
    }
    const label = i > 0 && lines[i - 1] === REPLACE
      ? edits[edits.length - 1]?.path : filename(lines[i - 1] ?? '');
    if (line === SEARCH) {
      if (!label && !singleFile) return [];
      i = readSearch(label, i, lines.length);
      if (i < 0) return [];
      continue;
    }
    if (MARKERS.has(line)) return [];
    const fence = /^(`{3,}|~{3,})([^`~]*)$/.exec(line);
    if (!fence) { i++; continue; }
    const info = fence[2].trim();
    const close = fence[1];
    let end = i + 1;
    while (end < lines.length && lines[end].trimEnd() !== close) end++;
    let body = i + 1;
    while (body < end && !lines[body].trim()) body++;
    // A single word or filename above a fenced diff is often introductory
    // text. Writing the entire patch into that file would discard its source.
    // An explicitly backtick-quoted path still denotes a whole patch file.
    if (close === '```' && info === 'diff' && !lines[i - 1]?.startsWith('`')
        && /^(?:diff --git |a\/\S+\s+b\/|---?\s|@@|\*\*\* Begin Patch$)/.test(lines[body])) {
      return edits.length ? [] : null;
    }
    let path = label;
    // Some agents put the path after the language, or use a path as the info string.
    const infoPath = info.match(/^\S+\s+(.+)$/)?.[1] ?? (/[./]/.test(info) ? info : '');
    if (infoPath) {
      const inHeader = filename(infoPath);
      if (inHeader && path && path !== inHeader) return [];
      path = inHeader;
    }
    if (!path && lines[body + 1] === SEARCH) {
      path = filename(lines[body]);
      if (path) body++;
    }
    if (path || lines[body] === SEARCH) {
      if (end === lines.length || (!path && !singleFile)) return [];
      if (lines[body] === SEARCH) {
        while (body < end) {
          if (lines[body] === '') { body++; continue; }
          if (lines[body] !== SEARCH) return [];
          body = readSearch(path, body, end);
          if (body < 0) return [];
        }
      } else {
        edits.push({ path, search: null, replacement: raw(i + 1, end),
          patch: quotePath(path) + '\n' + raw(i, end + 1) });
      }
    }
    i = end + 1;
  }
  if (edits.some(({ path }) => path && (/^(?:[\/\\]|[A-Za-z]:)/.test(path)
      || path.split(/[\/\\]/).includes('..')))) return [];
  return edits.length ? edits : null;
}

/** @param {string} patch Grouped patch emitted by readEditBlocks. */
export function isParsedEditBlock(patch) {
  return /^`[^`\r\n]+`\n(?:<<<<<<< SEARCH(?:\r|\n)|`{3,}|~{3,})/.test(patch);
}

function quotePath(path) {
  return '`' + path + '`';
}

// Use exact lines first. With indentation drift, require one uniform prefix
// across every nonblank line. Internal spaces (including string literals)
// remain significant. Two candidate sites at the same tier are ambiguous.
function locate(lines, search, replacement) {
  function unique(matches) {
    let found = null;
    for (let i = 0; i + search.length <= lines.length; i++) {
      const prefix = matches(i);
      if (prefix === null) continue;
      if (found) return false;
      found = { start: i, prefix };
    }
    return found;
  }
  const exact = unique(i => search.every((s, j) => s === lines[i + j]) ? '' : null);
  if (exact === false) return null;
  if (exact) return { start: exact.start, replacement };
  const anchor = search.findIndex(s => s.replace(trailingSpace, '') !== '');
  if (anchor < 0) return null;
  const nonblank = [...search, ...replacement].filter(s => s.replace(trailingSpace, '') !== '');
  let base = nonblank[0].match(/^[ \t]*/)[0];
  for (const s of nonblank) {
    while (!s.startsWith(base)) base = base.slice(0, -1);
  }
  const relative = search.map(s => s.slice(base.length).replace(trailingSpace, ''));
  const match = unique(i => {
    const target = lines[i + anchor].replace(trailingSpace, '');
    if (!target.endsWith(relative[anchor])) return null;
    const prefix = target.slice(0, target.length - relative[anchor].length);
    if (!/^[ \t]*$/.test(prefix)) return null;
    return relative.every((s, j) => lines[i + j].replace(trailingSpace, '') === (s ? prefix + s : '')) ? prefix : null;
  });
  if (!match) return null;
  return { start: match.start, replacement: replacement.map(s => s.replace(trailingSpace, '') ? match.prefix + s.slice(base.length) : s) };
}

/**
 * Apply all blocks for one file in order, or return null without partial edits.
 * @param {string} original
 * @param {EditBlock[]} edits
 * @returns {string | null}
 */
export function applyEditBlocks(original, edits) {
  if (!edits.length || edits.some(e => e.path !== edits[0].path)) return null;
  let content = original;
  for (const { search, replacement } of edits) {
    if (search === null || !search.length) {
      // An empty SEARCH denotes creation. Refuse to overwrite or append to a populated file.
      if (search !== null && content) return null;
      content = replacement;
      continue;
    }
    const source = splitLinesKeepEnds(content);
    const match = locate(source.map(withoutEol), search, splitLinesKeepEnds(replacement).map(withoutEol));
    if (!match) return null;
    const end = match.start + search.length;
    const ending = source[match.start].match(eol)?.[0] ?? content.match(/\r\n|[\r\n]/)?.[0] ?? '\n';
    const terminated = eol.test(source[end - 1]);
    const body = match.replacement.map((s, i, all) => s + (i < all.length - 1 || terminated ? ending : '')).join('');
    content = source.slice(0, match.start).join('') + body + source.slice(end).join('');
  }
  return content;
}

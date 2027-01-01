/** Lexical rules, path rules and the error type shared by every patch parser and matcher. */

/** @typedef {'invalid_patch' | 'unsafe_path' | 'missing_file' | 'already_exists' | 'incomplete_deletion' | 'no_match' | 'ambiguous'} PatchErrorCode */

/** A refused patch. `code` is stable across the JavaScript, Python and Rust executors. Message text is not. */
export class PatchError extends SyntaxError {
  /**
   * @param {string} message
   * @param {{code?: PatchErrorCode, path?: string | null, reason?: string | null, section?: number | null, hunk?: number | null}} [details]
   */
  constructor(message, { code = 'invalid_patch', path = null, reason = null, section = null, hunk = null } = {}) {
    super(message);
    this.name = 'PatchError';
    /** @type {PatchErrorCode} */
    this.code = code;
    /** The affected file, when known. @type {string | null} */
    this.path = path;
    /** The plan's hunk reason. @type {string | null} */
    this.reason = reason;
    /** One-based section of this path. @type {number | null} */
    this.section = section;
    /** One-based hunk of the section. @type {number | null} */
    this.hunk = hunk;
  }
}

// trim() and \s differ between languages. Patch syntax uses only ASCII blanks.
const BLANKS = ' \t\r\n\v\f';

/** @param {string} text */
export function trimStart(text) {
  let start = 0;
  while (start < text.length && BLANKS.includes(text[start])) start++;
  return text.slice(start);
}

/** @param {string} text */
export function trimEnd(text) {
  let end = text.length;
  while (end && BLANKS.includes(text[end - 1])) end--;
  return text.slice(0, end);
}

/** @param {string} text */
export const trim = text => trimStart(trimEnd(text));

/**
 * The one line ending used by every line, or null for mixed framing.
 * The last line may be unterminated.
 * @param {string} text
 */
export function lineFraming(text) {
  if (!text.includes('\r')) return '\n';
  if (!text.includes('\n')) return '\r';
  return /\r(?!\n)|(?:^|[^\r])\n/.test(text) ? null : '\r\n';
}

// Models also write -- and ++, or drop the old marker above a complete new one.
const OLD_HEADER = /^-{2,3}[ \t\v\f]+([^\t]+)(\t?)/;
const NEW_HEADER = /^\+{2,3}[ \t\v\f]+([^\t]+)(\t?)/;

/**
 * Match the two header lines of a file. A CR left by mixed framing is not part of them.
 * @param {string[]} lines
 * @param {number} i
 * @returns {[RegExpExecArray, RegExpExecArray] | null}
 */
export function headerPair(lines, i) {
  const [old, next, hunk] = [i, i + 1, i + 2].map(j => (lines[j] ?? '').replace(/\r$/, ''));
  const lost = old.startsWith('a/') && next.startsWith('+++ b/') && hunk.startsWith('@@');
  const from = OLD_HEADER.exec(lost ? '--- ' + old : old), to = NEW_HEADER.exec(next);
  return from && to && [from, to];
}

/** @param {string[]} lines @param {number} i */
export const startsFile = (lines, i) => /^(?:diff --git |a\/.* b\/)/.test(lines[i]) || !!headerPair(lines, i);

/** @param {string[]} lines @param {number} i */
export const startsPatch = (lines, i) => trimEnd(lines[i]) === '*** Begin Patch' || startsFile(lines, i);

const component = /[\\/]/;
const gitDirectory = path => path.split(component).some(part => /^(?:\.git|git~1)[. ]*$/i.test(part));

/** Whether joining this path to a directory can leave that directory. @param {string} path */
export function escapesRoot(path) {
  return /^(?:[A-Za-z]:|[\\/])/.test(path) || path.split(component).includes('..');
}

const badComponent = path => path.split('/').some(part => ['', '.', '..'].includes(part));

/** The portable path rule. @param {string} path */
export function safePath(path) {
  return !/^[A-Za-z]:|[\\\x00-\x08\x0a-\x1f\x7f]/.test(path) && !badComponent(path) && !gitDirectory(path);
}

/**
 * The default rule for in-memory maps. A caller's own keys may be unusual,
 * but a patch may never reach a Git directory.
 * @param {string} path
 * @param {boolean} known whether the caller's map already holds this key
 */
export function safeMapPath(path, known) {
  if (gitDirectory(path)) return false;
  return known || !(escapesRoot(path) || badComponent(path) || /[\x00-\x08\x0a-\x1f\x7f]/.test(path));
}

/** @param {string} caller @param {unknown} diffText @param {unknown} files */
export function checkArguments(caller, diffText, files) {
  if (typeof diffText !== 'string') throw new TypeError(`${caller}: the patch must be a string`);
  if (files === null || typeof files !== 'object' || Array.isArray(files) || files instanceof Map) {
    throw new TypeError(`${caller}: files must be an object of path to content`);
  }
}

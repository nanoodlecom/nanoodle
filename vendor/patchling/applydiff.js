/**
 * Diff parsing and in-memory diff application, ported from gptdiff's
 * applydiff.py. The browser has no filesystem, so `applyDiff` operates on a
 * plain `{ path: content }` map instead of a project directory on disk.
 */

import { applyEditBlocks, isParsedEditBlock, readEditBlocks } from './editblocks.js';
import { extractDiffBlocks, splitLines } from './text.js';
import { anchorHunks, safePath } from './anchored.js';

// Git frames patches with LF. Indexed Git hunks write literal line endings
// even for LF-only insertions into a CRLF file. Uniformly CRLF- or CR-framed
// patches and LF-only model edits still use logical lines.
const INDEX_LINE = /^index [0-9a-f]+\.\.[0-9a-f]+(?: [0-7]+)?$/m;
function hasLiteralCR(patch) {
  return (patch.includes('\r') || INDEX_LINE.test(patch)) && /^(?:diff --git |--- |@@)[^\r\n]*\n/m.test(patch);
}

function contentLines(text, literalCR) {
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
 * @throws {SyntaxError} for ambiguous Git paths, unsupported operations or malformed envelopes
 */
export function parseDiffPerFile(diffText) {
  return parsePatchGroups(diffText).map(([path, sections]) => {
    if (sections.length === 1) return [path, sections[0]];
    // Update File envelopes carry the target outside each hunk body. Keep a
    // boundary in the public joined string so it can also be replayed directly.
    const joined = sections.map(patch => /^(?:diff --git |a\/|---?\s)/.test(patch)
      ? patch : `--- a/${path}\n+++ b/${path}\n${patch}`).join('\n');
    return [path, joined];
  });
}

/** @param {Array<[string,string]>} diffs @returns {Array<[string,string[]]>} */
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
  if (!label || label.includes('\0')) throw new SyntaxError('Invalid Git path');
  if (!label.startsWith('"')) return label;
  if (!/^"(?:[^"\\]|\\(?:[abtnvfr"\\]|[0-3][0-7]{2}))*"$/.test(label)) {
    throw new SyntaxError('Invalid quoted Git path');
  }
  const escapes = { a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r', '"': '"', '\\': '\\' };
  const path = label.slice(1, -1).replace(/(?:\\[0-3][0-7]{2})+|\\./g, escape => {
    if (escape.length === 2) return escapes[escape[1]];
    const bytes = Uint8Array.from(escape.slice(1).split('\\'), value => parseInt(value, 8));
    try {
      return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new SyntaxError('Invalid UTF-8 in quoted Git path');
    }
  });
  if (!path || path.includes('\0')) throw new SyntaxError('Invalid quoted Git path');
  return path;
}

// Git's diff.mnemonicPrefix names the two sides according to what is
// compared (e.g. index vs. worktree). Only strip those prefixes as a pair.
const gitPrefixes = new Set(['ab', 'ba', 'iw', 'wi', 'ci', 'ic', 'cw', 'wc', '12', '21']);

function gitHeader(line) {
  const git = line.startsWith('diff --git ');
  if (!git && !(line.startsWith('a/') && line.includes(' b/'))) return null;
  const names = git ? line.slice('diff --git '.length) : line;
  // Git leaves spaces unquoted. The separator for a same-path edit is in
  // the middle, even if the path contains another literal " b/".
  const mid = (names.length - 1) / 2;
  const pair = names[mid] === ' ' ? [names.slice(0, mid), names.slice(mid + 1)] : names.trim().split(/\s+/);
  if (pair.length !== 2) throw new SyntaxError('Ambiguous Git paths or unsupported rename');
  const [from, to] = pair.map(decodePath);
  if (from[1] === '/' && to[1] === '/' && gitPrefixes.has(from[0] + to[0])
      && from.length > 2 && from.slice(2) === to.slice(2)) {
    return { path: to.slice(2), from, to };
  }
  if (from && from === to) return { path: from, from, to }; // git diff --no-prefix
  throw new SyntaxError('Mismatched Git paths or unsupported rename');
}

function unifiedTarget(from, to, git, anchored) {
  function nameOf(match) {
    const raw = git || match[2] ? match[1] : match[1].trimEnd();
    const name = decodePath(raw);
    if (name === '/dev/null' && raw !== name) throw new SyntaxError('Unexpected quoted /dev/null');
    return name;
  }
  const source = nameOf(from), dest = nameOf(to);
  const target = dest === '/dev/null' ? source : dest;
  if (!target || target === '/dev/null') throw new SyntaxError('Missing file path in unified diff');
  const stripPrefix = name => name.replace(/^[ab]\//, '');
  if (git) {
    const matches = (name, expected) => name === '/dev/null' || name === expected || stripPrefix(name) === git.path
      || name === git.path;
    if (!matches(source, git.from) || !matches(dest, git.to)) {
      throw new SyntaxError('Conflicting Git and unified diff paths');
    }
    return git.path;
  }
  if (source !== '/dev/null' && dest !== '/dev/null'
      && (anchored || (/^[ab]\//.test(source) && /^[ab]\//.test(dest)))
      && stripPrefix(source) !== stripPrefix(dest)) {
    throw new SyntaxError('Conflicting paths in file headers');
  }
  if (!stripPrefix(target)) throw new SyntaxError('Missing file path in unified diff');
  return stripPrefix(target);
}

// Translate envelope operations into the same sections as unified diffs.
// Parse the entire input before applying anything, so a malformed directive
// cannot leave a previous operation (particularly Delete File) in effect.
function parseEnvelopes(lines) {
  /** @type {Array<[string, string]>} */
  const diffs = [];
  let inside = false, operation = null, path = null, body = [];
  function finish() {
    if (operation === 'Add') {
      if (body.some(line => !line.startsWith('+'))) throw new SyntaxError('Expected + lines in Add File');
      const header = `--- /dev/null\n+++ b/${path}`;
      // In an Add File envelope each + is a required marker. Carry that
      // information through the public patch string for literal + lines.
      const label = body.some(doubledPlus) ? ' *** Add File' : '';
      const hunk = body.length ? `\n@@ -0,0 +1,${body.length} @@${label}\n${body.join('\n')}` : '';
      diffs.push([path, header + hunk]);
    } else if (operation === 'Delete') {
      if (body.length) throw new SyntaxError('Unexpected Delete File contents');
      diffs.push([path, `--- a/${path}\n+++ /dev/null`]);
    } else if (operation === 'Update') {
      if (!body.some(line => /^[-+]/.test(line))) throw new SyntaxError('Empty Update File');
      if (!body[0].startsWith('@@')) body.unshift('@@');
      diffs.push([path, body.join('\n')]);
    }
    operation = path = null;
    body = [];
  }
  for (const line of lines) {
    const marker = line.trimEnd();
    if (marker === '*** Begin Patch') {
      if (inside) throw new SyntaxError('Nested Begin Patch');
      inside = true;
    } else if (inside) {
      const directive = /^\*\*\* (Add|Delete|Update) File:(.*)$/.exec(marker);
      if (marker === '*** End Patch') {
        finish();
        inside = false;
      } else if (directive) {
        finish();
        operation = directive[1];
        path = directive[2].trim();
        if (!path || /[\t\0]/.test(path)) throw new SyntaxError('Invalid file path in patch envelope');
      } else if (marker === '*** End of File' && operation === 'Update') {
        continue;
      } else if (!operation || marker.startsWith('***')) {
        throw new SyntaxError('Unexpected patch directive');
      } else {
        // Envelope hunk labels may name a function instead of line numbers.
        body.push(line.startsWith('@@') && !HUNK_HEADER_RE.test(line) ? '@@' : line);
      }
    }
  }
  if (inside) throw new SyntaxError('Missing End Patch');
  return groupSections(diffs);
}

/** @param {string} diffText @param {boolean} [anchored] @returns {Array<[string,string[]]>} */
export function parsePatchGroups(diffText, anchored = false) {
  if (anchored && diffText.includes('\0')) throw new SyntaxError('Invalid patch');
  const edits = readEditBlocks(diffText);
  if (edits !== null) {
    // The edit-block protocol already replays all blocks for one path atomically.
    return groupSections(edits.map(({path, patch}) => [path, patch]))
      .map(([path, blocks]) => [path, [blocks.join('\n')]]);
  }

  // A Markdown file can contain a diff fence as hunk context. Unwrap only
  // when the input itself does not already start with a patch header.
  if (diffText.includes('```') && !/^(?:diff --git |a\/|---?\s|@@|\*\*\* Begin Patch)/.test(diffText.trimStart())) {
    const blocks = extractDiffBlocks(diffText);
    if (blocks.length) diffText = blocks.join('\n');
  }

  const lines = contentLines(diffText, hasLiteralCR(diffText));
  if (lines.some(line => line.trimEnd() === '*** Begin Patch')) return parseEnvelopes(lines);
  /** @type {Array<[string, string]>} */
  const diffs = [];
  let path = null;
  let section = [];

  let implicitDeletion = false;

  function finish() {
    if (path !== null) {
      if (implicitDeletion && section[1] !== '+++ /dev/null') {
        section.splice(1, 0, '+++ /dev/null');
      }
      diffs.push([path, section.join('\n')]);
    }
    section = [];
    path = null;
    implicitDeletion = false;
  }

  let gitPreamble = null;
  let inHunk = false;
  for (let i = 0; i < lines.length; i++) {
    // A model may drop only the old header marker. Require both path
    // prefixes and a following hunk, then run the usual conflict checks.
    const line = lines[i].startsWith('a/') && lines[i + 1]?.startsWith('+++ b/') && lines[i + 2]?.startsWith('@@')
      ? '--- ' + lines[i] : lines[i];
    const git = gitHeader(line);
    if (git !== null) {
      finish();
      path = git.path;
      gitPreamble = git;
      inHunk = false;
    } else if (line.startsWith('@@')) {
      gitPreamble = null;
      inHunk = true;
      // Within a counted hunk even paired ---/+++ lines can be payload.
      const end = countedHunkEnd(lines, i);
      if (end !== null) {
        for (; i < end; i++) section.push(lines[i]);
        i--;
        inHunk = false;
        continue;
      }
    } else {
      if (gitPreamble && /^(?:(?:rename|copy) (?:from|to) |GIT binary patch|Binary files )/.test(line)) {
        throw new SyntaxError('Unsupported Git rename, copy or binary patch');
      }
      if (gitPreamble && /^deleted file mode [0-7]+$/.test(line)) implicitDeletion = true;
      const from = line.match(/^-{2,3}\s+([^\t]+)(\t?)/);
      const to = lines[i + 1]?.match(/^\+{2,3}\s+([^\t]+)(\t?)/);
      // LLMs also emit bare @@ or inaccurate counts. In that case a new
      // header pair is recognizable by the hunk which follows it.
      if (from && to && (!inHunk || lines[i + 2]?.startsWith('@@'))) {
        if (!gitPreamble) finish();
        path = unifiedTarget(from, to, gitPreamble, anchored);
        implicitDeletion = false;
        section.push(line, lines[++i]);
        gitPreamble = null;
        inHunk = false;
        continue;
      }
    }
    section.push(line);
  }
  finish();
  return groupSections(diffs);
}

const HUNK_HEADER_RE = /^@@(?: -(\d+)(?:,(\d+))?)?(?: \+(\d+)(?:,(\d+))?)? @@/;

const doubledPlus = line => line.startsWith('++') && !line.startsWith('+++');
function hasGitIndex(lines) {
  for (const line of lines) {
    if (line.startsWith('@@')) break;
    if (INDEX_LINE.test(line)) return true;
  }
  return false;
}

// With zero old lines, the coordinate names the line *before* the insertion.
function hunkOffset(header) {
  return Math.max(0, Number(header[1] ?? 1) - (header[2] === '0' ? 0 : 1));
}

// Return the first line after a complete unified hunk. Tolerate inaccurate
// model-generated ranges by letting the outer parser find the next boundary.
function countedHunkEnd(lines, start) {
  const header = lines[start].match(HUNK_HEADER_RE);
  if (!header || header[1] === undefined || header[3] === undefined) return null;
  let old = Number(header[2] ?? 1), added = Number(header[4] ?? 1);
  let i = start + 1;
  while (old || added) {
    const prefix = lines[i++]?.[0];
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
 * diffs frequently get slightly wrong. The `@@` start line is used only as a
 * hint to disambiguate between multiple matching positions. The full block of
 * context and deletion lines must match exactly, so a hunk that does not apply
 * cleanly returns `null` instead of silently corrupting the file.
 *
 * @param {string} originalContent
 * @param {string} patch
 * @returns {string | null} the patched content, or null if the patch fails
 */
export function applyPatchToFile(originalContent, patch) {
  let sections;
  try {
    sections = singleFileSections(patch);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  let content = originalContent;
  for (const section of sections) {
    const action = fileOperation(content, section);
    if (action === 'conflict') return null;
    if (action === 'delete') content = undefined;
    if (action === 'apply') content = applySinglePatch(content ?? '', section);
    if (content === null) return null;
  }
  return content ?? '';
}

function parseHunks(patch, literalCR, anchored, operation = 'edit') {
  const patchLines = contentLines(patch, literalCR);
  const indexed = hasGitIndex(patchLines);

  // Parse the patch into hunks: { hint, ops: [{ kind, text }] } where kind is
  // 'context' | 'del' | 'add'.
  let hunks = [];
  let i = 0;
  while (i < patchLines.length) {
    const line = patchLines[i];
    if (line.replace(/^\s+/, '').startsWith('@@')) {
      if (anchored && line !== '@@') {
        const header = line.match(HUNK_HEADER_RE);
        if (!header || [1, 3].some(i => {
          const start = Number(header[i]), count = Number(header[i + 1] ?? 1);
          return header[i]?.length > 32 || header[i + 1]?.length > 32
            || !Number.isSafeInteger(start) || !Number.isSafeInteger(count) || (!start && count);
        })) throw new SyntaxError('Invalid hunk header');
      }
      let hint;
      let declaredNewCount = null;
      if (line.trim() === '@@') {
        hint = 0;
      } else {
        const m = line.trim().match(HUNK_HEADER_RE);
        if (!m) return null;
        hint = hunkOffset(m);
        if (m[3] !== undefined) {
          declaredNewCount = m[4] !== undefined ? parseInt(m[4], 10) : 1;
        }
      }
      /** @type {Array<{kind: string, text: string, noNewline?: boolean}>} */
      const ops = [];
      i += 1;
      while (i < patchLines.length && !patchLines[i].startsWith('@@')) {
        const pline = patchLines[i];
        if (pline.startsWith('\\')) {
          if (anchored && (pline !== '\\ No newline at end of file' || !ops.length || ops.at(-1).noNewline)) {
            throw new SyntaxError('Invalid EOF marker');
          }
          // "\ No newline at end of file" marker — record it on the op it
          // annotates (the previous body line) so the collapse rule below can
          // recognize git's end-of-file newline-change pattern and the final
          // assembly step knows not to append a trailing newline there.
          if (ops.length) ops[ops.length - 1].noNewline = true;
        } else if (pline.startsWith(' ')) {
          ops.push({ kind: 'context', text: pline.slice(1) });
        } else if (doubledPlus(pline) && !indexed && !line.endsWith('@@ *** Add File')) {
          // A `++`-prefixed body line is ambiguous: it may be a malformed
          // double-plus addition (LLM emitted `++foo` meaning "add foo") or a
          // legitimate addition of a line whose content itself starts with
          // `+`. Applying either reading risks silent corruption under the
          // other, so refuse and let the caller fall back to the LLM.
          if (anchored) throw new SyntaxError('Ambiguous addition');
          return null;
        } else if (pline.startsWith('-')) {
          ops.push({ kind: 'del', text: pline.slice(1) });
        } else if (pline.startsWith('+')) {
          ops.push({ kind: 'add', text: pline.slice(1) });
        } else {
          if (anchored) throw new SyntaxError('Invalid hunk operation');
          // Bare context line without a leading space (LLM-style).
          ops.push({ kind: 'context', text: pline });
        }
        i += 1;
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

      if (anchored && (indexed || operation !== 'edit')) {
        const header = line.match(HUNK_HEADER_RE);
        const old = ops.filter(o => o.kind !== 'add');
        const next = ops.filter(o => o.kind !== 'del');
        if (!ops.length || ops.every(o => o.kind === 'context')
            || [old, next].some(side => side.slice(0, -1).some(op => op.noNewline))
            || (header && Number(header[2] ?? 1) !== old.length)
            || (header && (indexed || operation !== 'create') && Number(header[4] ?? 1) !== next.length)
            || (operation === 'create' && old.length) || (operation === 'delete' && next.length)) {
          throw new SyntaxError('Invalid literal file operation');
        }
      }
      const declared = anchored && line.match(HUNK_HEADER_RE);
      const ranges = declared ? [1, 3].map(i => [Number(declared[i]), Number(declared[i + 1] ?? 1)]) : null;
      hunks.push({ hint, ops, ranges });
    } else {
      i += 1;
    }
  }

  if (!hunks.length && !/^(?:diff --git |a\/|---?\s)/.test(patch)) return null;
  return hunks;
}

function applySinglePatch(originalContent, patch, anchored = false, plan = undefined) {
  const edits = readEditBlocks(patch, true);
  if (edits !== null) return applyEditBlocks(originalContent || '', edits);
  if (anchored && originalContent.startsWith('\ufeff') && !patch.includes('\ufeff')) {
    const text = applySinglePatch(originalContent.slice(1), patch, true, plan);
    return text === null ? null : '\ufeff' + text;
  }

  // Locate hunks by line text. Reattach each source terminator during replay.
  const literalCR = hasLiteralCR(patch);
  const originalLines = contentLines(originalContent || '', literalCR);
  let hunks = parseHunks(patch, literalCR, anchored);
  if (hunks === null) return null;

  // The lines that must already exist in the original, in order, for a hunk.
  const oldBlockOf = (ops) =>
    ops.filter((o) => o.kind !== 'add').map((o) => o.text);

  // Find where `block` occurs in originalLines at index >= minPos, choosing the
  // occurrence nearest to `hint`. Returns null if there is no exact match.
  const findBlock = (block, minPos, hint) => {
    if (block.length === 0) {
      // Pure-addition hunk (e.g. new file / append): anchor at the hint.
      return Math.min(Math.max(hint, minPos), originalLines.length);
    }
    let best = null;
    for (let p = minPos; p + block.length <= originalLines.length; p++) {
      let matched = true;
      for (let j = 0; j < block.length; j++) {
        if (originalLines[p + j] !== block[j]) {
          matched = false;
          break;
        }
      }
      if (!matched) continue;
      if (best === null || Math.abs(p - hint) < Math.abs(best - hint)) best = p;
    }
    return best;
  };

  // Track whether the final line pushed to `newLines` should be left without a
  // trailing newline in the reassembled output. This is true either because
  // the patch explicitly marks that line with "\ No newline at end of file",
  // or because the line is carried over verbatim from the original file's own
  // unmodified last line and the original file itself had no trailing newline.
  const originalNoTrailingNewline =
    !!originalContent && !(literalCR ? originalContent.endsWith('\n') : /[\r\n]$/.test(originalContent));
  if (anchored) {
    hunks = anchorHunks(originalContent, originalLines, hunks, originalNoTrailingNewline, literalCR, plan);
    if (!hunks) return null;
  }
  let endsWithoutNewline = false;

  const ending = sourceEndings(originalContent || '', literalCR);
  const newLines = [];
  let cursor = 0;

  const pushOriginal = (k) => {
    newLines.push(originalLines[k] + ending(k));
    endsWithoutNewline = k === originalLines.length - 1 && originalNoTrailingNewline;
  };

  for (const hunk of hunks) {
    const block = oldBlockOf(hunk.ops);
    const pos = anchored ? hunk.hint : findBlock(block, cursor, hunk.hint);
    if (pos === null) return null;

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
        endsWithoutNewline = !!op.noNewline;
      } else if (op.kind === 'del') {
        if (added) {
          removedStart = idx;
          added = 0;
        }
        idx += 1; // consume the original line without emitting it
      } else {
        pushOriginal(idx); // context: keep the original line
        if (op.noNewline) endsWithoutNewline = true;
        idx += 1;
        removedStart = idx;
        added = 0;
      }
    }
    cursor = idx;
  }

  // Append remaining original lines.
  for (let k = cursor; k < originalLines.length; k++) pushOriginal(k);

  return joinOutput(newLines, endsWithoutNewline, literalCR);
}

// parseDiffPerFile exposes one joined string per path. Low-level consumers
// can pass that string back to the single-file APIs without losing boundaries.
function singleFileSections(patch) {
  if (!/^(?:diff --git |---?\s|a\/|\*\*\* Begin Patch)/.test(patch)) return [patch];
  const groups = parsePatchGroups(patch);
  if (groups.length > 1) throw new SyntaxError('Expected a single-file patch');
  return groups[0]?.[1] ?? [patch];
}

/**
 * Check a per-file patch for deletion without interpreting literal edit-block content.
 * @param {string} patch
 */
export function isDeletionPatch(patch) {
  return sectionKind(singleFileSections(patch).at(-1)) === 'delete';
}

const DELETE_HEADER = /^\+{2,3}[ \t]+\/dev\/null(?:\t.*| *)$/;

function sectionKind(patch) {
  if (isParsedEditBlock(patch) || readEditBlocks(patch, true) !== null) return 'edit';
  let create = false;
  for (const line of splitLines(patch)) {
    if (line.startsWith('@@')) break;
    if (DELETE_HEADER.test(line)) return 'delete';
    if (/^-{2,3}[ \t]+\/dev\/null(?:\t.*| *)$/.test(line) || /^new file mode [0-7]+$/.test(line)) create = true;
  }
  return create ? 'create' : 'edit';
}

function matchesDeletion(original, patch) {
  const lines = contentLines(patch, hasLiteralCR(patch));
  const start = lines.findIndex(line => line.startsWith('@@'));
  if (start < 0) {
    // A metadata-only Git deletion describes an empty file. A standalone
    // /dev/null header is an explicit delete command only without a body.
    if (lines.some(line => /^deleted file mode [0-7]+$/.test(line))) return original === '';
    return lines.slice(lines.findIndex(line => DELETE_HEADER.test(line)) + 1).every(line => !line.trim());
  }
  if (applySinglePatch(original, patch) !== '') return false;
  // A Git index line signals a literal patch. In contrast to a model edit,
  // reject a stale deletion even if only the file's terminator changed.
  if (!hasGitIndex(lines)) return true;
  const removed = [];
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('@@')) continue;
    if (line.startsWith('-')) removed.push(line.slice(1) + '\n');
    else if (line === '\\ No newline at end of file' && removed.length && i === lines.length - 1) {
      removed[removed.length - 1] = removed.at(-1).slice(0, -1);
    } else return false;
  }
  return removed.join('') === original;
}

/**
 * Check a parsed section before either deterministic replay or model repair.
 * An explicit creation must not prepend to a populated file. A deletion with
 * hunks must account for every line, including any local additions.
 * @param {string | undefined} original Absent paths are already deleted.
 * @param {string} patch
 * @returns {'apply' | 'keep' | 'delete' | 'conflict'}
 */
export function fileOperation(original, patch, anchored = false) {
  const kind = sectionKind(patch);
  if (anchored && kind !== 'edit' && parseHunks(patch, hasLiteralCR(patch), true, kind) === null) {
    throw new SyntaxError('Invalid literal file operation');
  }
  if (kind === 'delete') {
    return original === undefined || matchesDeletion(original, patch) ? 'delete' : 'conflict';
  }
  if (kind === 'create' && original) {
    return applySinglePatch('', patch) === original ? 'keep' : 'conflict';
  }
  return 'apply';
}

/** @param {string} source @param {string} patch @returns {string | null} */
export function anchoredUpdate(source, patch) {
  return sectionKind(patch) === 'edit' ? applySinglePatch(source, patch, true) : null;
}

/**
 * Apply a proposal offline using unique, ordered anchors, exact deletions,
 * narrowly recognized comment gaps and complete postimages. No model calls.
 * @param {string} diffText
 * @param {Record<string, string>} files
 * @returns {Record<string, string>} A new map. The input is never mutated.
 * @throws {SyntaxError} on a malformed, unsafe, ambiguous or unresolved edit
 */
export function applyAnchored(diffText, files) {
  const plan = planAnchored(diffText, files);
  if (plan.pending.length) {
    const d = plan.hunks.find(d => d.reason);
    throw new SyntaxError(d.path + ' section ' + d.section + ' hunk ' + d.hunk + ': ' + d.reason);
  }
  return plan.files;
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
 * @throws {SyntaxError} on malformed input, unsafe paths or file operation conflicts
 */
export function planAnchored(diffText, files) {
  const result = new Map(Object.entries(files));
  const staged = new Map();
  /** @type {import('./anchored.js').HunkDecision[]} */
  const hunks = [];
  const groups = parsePatchGroups(diffText, true);
  if (diffText.trim() && !groups.length) throw new SyntaxError('Invalid patch');
  for (const [path, sections] of groups) {
    if (!safePath(path)) throw new SyntaxError('Unsafe patch path');
    const initial = result.get(path);
    let blocked = false;
    for (const [index, patch] of sections.entries()) {
      const source = result.get(path);
      const update = sectionKind(patch) === 'edit';
      if (blocked && !update) {
        parseHunks(patch, hasLiteralCR(patch), true, sectionKind(patch));
        continue;
      }
      const action = fileOperation(source, patch, true);
      if (action === 'conflict') throw new SyntaxError('File operation conflict');
      if (action === 'delete') result.delete(path);
      if (action !== 'apply') continue;
      if (update && source === undefined && !isParsedEditBlock(patch)) throw new SyntaxError('Missing file');
      const first = hunks.length;
      const text = applySinglePatch(source ?? '', patch, update, { path, section: index + 1, blocked, hunks });
      if (text === null) throw new SyntaxError('No unique ordered match');
      if (!blocked) result.set(path, text);
      if (hunks.slice(first).some(d => d.reason)) blocked = true;
    }
    if (blocked) {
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
  let filePatches;
  try {
    filePatches = parsePatchGroups(diffText);
  } catch (error) {
    if (error instanceof SyntaxError) return { changed: false, files: { ...files } };
    throw error;
  }
  if (!filePatches.length) {
    return { changed: false, files: { ...files } };
  }

  const original = { ...files };
  const working = Object.assign(Object.create(null), files);

  for (const [filePath, sections] of filePatches) {
    for (const patch of sections) {
      const action = fileOperation(working[filePath], patch);
      if (action === 'conflict') return { changed: false, files: original };
      if (action === 'keep') continue;
      if (action === 'delete') {
        delete working[filePath];
        continue;
      }
      const result = applySinglePatch(working[filePath] ?? '', patch);
      if (result === null) return { changed: false, files: original };
      working[filePath] = result;
    }
  }

  // Verify that at least one file actually changed.
  let anyChange = false;
  for (const [path] of filePatches) {
    const had = Object.prototype.hasOwnProperty.call(original, path);
    const has = Object.prototype.hasOwnProperty.call(working, path);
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
 * @returns {Array<{ hint: number, ops: Array<{ kind: string, text: string }> }> | null}
 */
export function parsePatchHunks(patch) {
  const patchLines = contentLines(patch || '', hasLiteralCR(patch || ''));
  const indexed = hasGitIndex(patchLines);
  /** @type {Array<{ hint: number, ops: Array<{ kind: string, text: string }> }>} */
  const hunks = [];
  let i = 0;
  while (i < patchLines.length) {
    const line = patchLines[i];
    if (!line.replace(/^\s+/, '').startsWith('@@')) {
      i += 1;
      continue;
    }
    let hint = 0;
    const trimmed = line.trim();
    if (trimmed !== '@@') {
      const m = trimmed.match(HUNK_HEADER_RE);
      if (m) hint = hunkOffset(m);
    }
    /** @type {Array<{ kind: string, text: string }>} */
    const ops = [];
    i += 1;
    while (i < patchLines.length && !patchLines[i].startsWith('@@')) {
      const pline = patchLines[i];
      i += 1;
      if (pline.startsWith('\\')) continue;
      if (doubledPlus(pline) && !indexed && !line.endsWith('@@ *** Add File')) return null;
      if (pline.startsWith('-')) ops.push({ kind: 'del', text: pline.slice(1) });
      else if (pline.startsWith('+')) ops.push({ kind: 'add', text: pline.slice(1) });
      else if (pline.startsWith(' ')) ops.push({ kind: 'context', text: pline.slice(1) });
      else ops.push({ kind: 'context', text: pline });
    }
    hunks.push({ hint, ops });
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
 * lines removed and the budgeted `+` lines inserted, in an order that keeps
 * every surviving line in its original relative order.
 *
 * @param {string[]} originalLines
 * @param {string[]} updatedLines
 * @param {Map<string, number>} delCounts
 * @param {string[]} additions
 * @returns {boolean}
 */
function isPlusMinusEdit(originalLines, updatedLines, delCounts, additions) {
  const delLeft = new Map(delCounts);
  const addLeft = lineCounts(additions.map(changeKey));
  let i = 0;
  let j = 0;
  while (i < originalLines.length && j < updatedLines.length) {
    if (originalLines[i] === updatedLines[j]) {
      i += 1;
      j += 1;
      continue;
    }
    if (takeOne(addLeft, changeKey(updatedLines[j]))) {
      j += 1;
      continue;
    }
    if (takeOne(delLeft, originalLines[i])) {
      i += 1;
      continue;
    }
    return false;
  }
  while (i < originalLines.length) {
    if (!takeOne(delLeft, originalLines[i])) return false;
    i += 1;
  }
  while (j < updatedLines.length) {
    if (!takeOne(addLeft, changeKey(updatedLines[j]))) return false;
    j += 1;
  }
  // A model may echo the input or return just the deletion half of an
  // edit. Every requested change must be accounted for. A line removed
  // and added back verbatim can already have matched as a surviving line.
  if (!delLeft.size) return !addLeft.size;
  const present = lineCounts(originalLines);
  for (const text of additions) {
    if (delLeft.has(text) && takeOne(present, text) && takeOne(addLeft, changeKey(text))) {
      takeOne(delLeft, text);
    }
  }
  return !delLeft.size && !addLeft.size;
}

/**
 * @param {string} text
 * @returns {string}
 */
function leadingWhitespace(text) {
  const m = /^[ \t]*/.exec(text);
  return m ? m[0] : '';
}

/**
 * Move `text` by `delta` leading spaces. A negative delta only strips spaces,
 * never tabs. Returns null when the line is not indented far enough.
 *
 * @param {string} text
 * @param {number} delta
 * @returns {string | null}
 */
function shiftIndent(text, delta) {
  if (!delta) return text;
  if (delta > 0) return `${' '.repeat(delta)}${text}`;
  const remove = -delta;
  const ws = leadingWhitespace(text);
  if (ws.length < remove || ws.slice(0, remove).includes('\t')) return null;
  return text.slice(remove);
}

/**
 * Indent deltas at which a context or deletion line equals some file line.
 * `0` is always included so an exact hunk keeps its current anchor.
 *
 * @param {Array<{ kind: string, text: string }>} ops
 * @param {string[]} fileLines
 * @returns {number[]}
 */
function candidateDeltas(ops, fileLines) {
  /** @type {Set<number>} */
  const deltas = new Set([0]);
  /** @type {Map<string, string[]>} */
  const linesByBody = new Map();
  for (const line of fileLines) {
    const body = line.replace(/^[ \t]*/, '');
    if (!linesByBody.has(body)) linesByBody.set(body, []);
    linesByBody.get(body).push(line);
  }
  for (const op of ops) {
    if (op.kind === 'add') continue;
    const body = op.text.replace(/^[ \t]*/, '');
    const lines = linesByBody.get(body);
    if (!lines) continue;
    const opWs = leadingWhitespace(op.text).length;
    for (const line of lines) {
      const delta = leadingWhitespace(line).length - opWs;
      if (shiftIndent(op.text, delta) === line) deltas.add(delta);
    }
  }
  return [...deltas];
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
 * @param {string} a
 * @param {string} b
 * @returns {boolean}
 */
function sameTrivial(a, b) {
  return a === b || trivialKey(a) === trivialKey(b);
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

/**
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function sequenceRatio(a, b) {
  const total = a.length + b.length;
  if (total === 0) return 1;
  return (2 * matchingSize(a, b)) / total;
}

/**
 * @param {string} diffLine
 * @param {string} fileLine
 * @returns {number}
 */
function contextAnchorScore(diffLine, fileLine) {
  if (sameTrivial(diffLine, fileLine)) return 1;
  const left = trivialKey(diffLine);
  const right = trivialKey(fileLine);
  if (left.length < 4 || right.length < 4) return 0;
  return sequenceRatio(left, right);
}

/**
 * @param {string} text
 * @returns {string[]}
 */
function identifiers(text) {
  return String(text || '').match(/[A-Za-z_][A-Za-z0-9_]*/g) || [];
}

/**
 * Map drifted diff identifiers onto the names the file actually uses.
 *
 * A context line pairs with a file line only when they are the best match
 * near the edit and contain the same number of identifiers, so
 * `database.get(user_id)` can teach `user_id` → `uid` without rewriting
 * unrelated lines. Conflicting mappings are dropped.
 *
 * @param {string[]} lines
 * @param {Array<{ kind: string, text: string }>} ops
 * @param {number} [start]
 * @param {number} [end]
 * @param {Set<string>} [conflicts]
 * @returns {Map<string, string>}
 */
function identMapForLines(lines, ops, start = 0, end = lines.length, conflicts = new Set()) {
  const from = Math.max(0, start);
  const to = Math.min(lines.length, end);
  /** @type {Map<string, string>} */
  const mapping = new Map();
  for (const { kind, text } of ops) {
    if (kind !== 'context' || isEllipsis(text)) continue;
    let bestI = -1;
    let bestS = IDENT_PAIR_MIN;
    for (let i = from; i < to; i++) {
      const score = contextAnchorScore(text, lines[i]);
      if (score > bestS) {
        bestS = score;
        bestI = i;
      }
    }
    if (bestI < 0) continue;
    const diffIds = identifiers(text);
    const fileIds = identifiers(lines[bestI]);
    if (diffIds.length !== fileIds.length) continue;
    for (let k = 0; k < diffIds.length; k++) {
      const src = diffIds[k];
      const dst = fileIds[k];
      if (src === dst) continue;
      const prev = mapping.get(src);
      if (prev === undefined) mapping.set(src, dst);
      else if (prev !== dst) conflicts.add(src);
    }
  }
  for (const src of conflicts) mapping.delete(src);
  // A context guess must not undo a rename the +/- rows explicitly request.
  if (mapping.size) {
    const names = kind => new Set(ops.filter(op => op.kind === kind).flatMap(op => identifiers(op.text)));
    const removed = names('del'), added = names('add');
    for (const [src, dst] of mapping) {
      if (removed.has(dst) && !added.has(dst) && !removed.has(src)) mapping.delete(src);
    }
  }
  return mapping;
}

/**
 * @param {string} text
 * @param {Map<string, string>} mapping
 * @returns {string}
 */
function applyIdentMap(text, mapping) {
  if (!mapping || mapping.size === 0) return text;
  return text.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (id) => mapping.get(id) || id);
}

/** @typedef {{text: string, source: number, added: boolean}} LocatedLine */

/**
 * Best `+`/`-` alignment of one hunk against `fileLines`, starting at `start`.
 *
 * Context ops may be skipped when they do not equal the current file line, so
 * a stale context line is never written. `delta` is a uniform leading-space
 * shift: a diff line matches the file line `delta` spaces deeper (or shallower).
 * File lines inside the matched span are only kept (matched context) or dropped
 * (a `-` line). Added lines are emitted at that same shift.
 *
 * @param {Array<{ kind: string, text: string }>} ops
 * @param {string[]} fileLines
 * @param {number} start
 * @param {number} delta
 * @returns {{ matchedContext: number, end: number, replacement: LocatedLine[] } | null}
 */
function alignHunkAt(ops, fileLines, start, delta) {
  const consumable = ops.reduce((n, op) => n + (op.kind === 'add' ? 0 : 1), 0);
  const last = Math.min(fileLines.length, start + consumable);
  /** @type {Map<number, { matchedContext: number, end: number, replacement: LocatedLine[] } | null>} */
  const memo = new Map();
  const width = fileLines.length + 1;

  /**
   * @param {number} opIdx
   * @param {number} i
   * @returns {{ matchedContext: number, end: number, replacement: LocatedLine[] } | null}
   */
  const rec = (opIdx, i) => {
    const key = opIdx * width + i;
    if (memo.has(key)) return memo.get(key) ?? null;
    /** @type {{ matchedContext: number, end: number, replacement: LocatedLine[] } | null} */
    let result = null;
    if (opIdx === ops.length) {
      result = { matchedContext: 0, end: i, replacement: [] };
    } else if (i > last) {
      result = null;
    } else {
      const op = ops[opIdx];
      if (op.kind === 'add') {
        const addedText = shiftIndent(op.text, delta);
        const rest = addedText === null ? null : rec(opIdx + 1, i);
        if (rest && addedText !== null) {
          result = {
            matchedContext: rest.matchedContext,
            end: rest.end,
            replacement: [{text: addedText, source: Math.max(start, i - 1), added: true}, ...rest.replacement],
          };
        }
      } else if (op.kind === 'del') {
        const shifted = shiftIndent(op.text, delta);
        if (shifted !== null && i < last && i < fileLines.length && fileLines[i] === shifted) {
          const rest = rec(opIdx + 1, i + 1);
          if (rest) {
            result = {
              matchedContext: rest.matchedContext,
              end: rest.end,
              replacement: rest.replacement,
            };
          }
        }
      } else {
        const skipped = rec(opIdx + 1, i);
        /** @type {{ matchedContext: number, end: number, replacement: LocatedLine[] } | null} */
        let matched = null;
        const shifted = shiftIndent(op.text, delta);
        if (shifted !== null && i < last && i < fileLines.length && fileLines[i] === shifted) {
          const rest = rec(opIdx + 1, i + 1);
          if (rest) {
            matched = {
              matchedContext: rest.matchedContext + 1,
              end: rest.end,
              replacement: [{text: fileLines[i], source: i, added: false}, ...rest.replacement],
            };
          }
        }
        if (matched && skipped) {
          result = matched.matchedContext >= skipped.matchedContext ? matched : skipped;
        } else {
          result = matched || skipped;
        }
      }
    }
    memo.set(key, result);
    return result;
  };

  return rec(0, start);
}

/**
 * @param {{ matchedContext: number, start: number, delta: number }} candidate
 * @param {{ matchedContext: number, start: number, delta: number }} best
 * @param {number} hint
 * @returns {boolean}
 */
function betterAlignment(candidate, best, hint) {
  // A literal (delta 0) alignment wins outright, so an exact `-` line keeps
  // the anchor it had before indent-shifted matches existed.
  if ((candidate.delta === 0) !== (best.delta === 0)) return candidate.delta === 0;
  if (candidate.matchedContext !== best.matchedContext) {
    return candidate.matchedContext > best.matchedContext;
  }
  const candidateDist = Math.abs(candidate.start - hint);
  const bestDist = Math.abs(best.start - hint);
  if (candidateDist !== bestDist) return candidateDist < bestDist;
  return candidate.start < best.start;
}

/**
 * @param {Array<{ kind: string, text: string }>} ops
 * @param {string[]} fileLines
 * @param {number} cursor
 * @param {number} hint
 * @returns {{
 *   skip: boolean,
 *   start: number,
 *   end: number,
 *   replacement: LocatedLine[],
 *   matchedContext: number,
 *   delta: number,
 *   relocated: boolean,
 *   adapted: boolean,
 * } | null}
 */
function locateHunk(ops, fileLines, cursor, hint) {
  const nDel = ops.reduce((n, op) => n + (op.kind === 'del' ? 1 : 0), 0);
  const nAdd = ops.reduce((n, op) => n + (op.kind === 'add' ? 1 : 0), 0);
  const nCtx = ops.reduce((n, op) => n + (op.kind === 'context' ? 1 : 0), 0);
  if (nDel === 0 && nAdd === 0) {
    return {
      skip: true,
      start: cursor,
      end: cursor,
      replacement: [],
      matchedContext: 0,
      delta: 0,
      relocated: false,
      adapted: false,
    };
  }
  // Pure insertion with no context: the hunk header is the only anchor.
  if (nDel === 0 && nCtx === 0) {
    const at = Math.min(Math.max(hint, cursor), fileLines.length);
    const added = ops.filter((op) => op.kind === 'add').map((op) => op.text);
    return {
      skip: false,
      start: at,
      end: at,
      replacement: added.map(text => ({text, source: Math.max(0, at - 1), added: true})),
      matchedContext: 0,
      delta: 0,
      relocated: false,
      adapted: false,
    };
  }

  /** @type {{ start: number, end: number, replacement: LocatedLine[], matchedContext: number, delta: number } | null} */
  let best = null;
  for (const delta of candidateDeltas(ops, fileLines)) {
    /** @type {number[]} */
    const starts = [];
    for (let s = cursor; s < fileLines.length; s++) {
      for (const op of ops) {
        if (op.kind === 'add') continue;
        const shifted = shiftIndent(op.text, delta);
        if (shifted !== null && fileLines[s] === shifted) {
          starts.push(s);
          break;
        }
      }
    }
    if (nAdd > 0) starts.push(fileLines.length);

    for (const start of starts) {
      const found = alignHunkAt(ops, fileLines, start, delta);
      if (!found || found.end < start) continue;
      const candidate = {
        start,
        end: found.end,
        replacement: found.replacement,
        matchedContext: found.matchedContext,
        delta,
      };
      if (!best || betterAlignment(candidate, best, hint)) best = candidate;
    }
  }

  if (!best) return null;
  // A pure insertion whose context matched nothing has no safe anchor.
  if (nDel === 0 && best.matchedContext === 0 && nCtx > 0) return null;
  const adapted = adaptHunkAdditions(best, ops, fileLines);
  return { skip: false, ...adapted, relocated: best.start !== hint };
}

/**
 * Rewrite '+' lines when drifted context reveals a rename. File lines that
 * were kept as context are not touched.
 *
 * @param {{ start: number, end: number, replacement: LocatedLine[], matchedContext: number, delta: number }} best
 * @param {Array<{ kind: string, text: string }>} ops
 * @param {string[]} fileLines
 * @returns {{ start: number, end: number, replacement: LocatedLine[], matchedContext: number, delta: number, adapted: boolean }}
 */
function adaptHunkAdditions(best, ops, fileLines) {
  const mapping = identMapForLines(fileLines, ops, best.start - 40, best.end + 40);
  if (mapping.size === 0) return { ...best, adapted: false };
  let adapted = false;
  const replacement = best.replacement.map(line => {
    if (!line.added) return line;
    const text = applyIdentMap(line.text, mapping);
    if (text !== line.text) adapted = true;
    return { ...line, text };
  });
  return { ...best, replacement, adapted };
}

/**
 * Replay a patch's `+`/`-` lines, allowing one indent shift per hunk and a
 * match away from the hunk header.
 *
 * @param {string} originalContent
 * @param {string[]} originalLines
 * @param {Array<{ hint: number, ops: Array<{ kind: string, text: string }> }>} hunks
 * @returns {{ content: string, shifted: boolean, relocated: boolean, adapted: boolean } | null}
 */
function walkIntent(originalContent, originalLines, hunks, literalCR) {
  const originalNoTrailingNewline =
    !!originalContent && !(literalCR ? originalContent.endsWith('\n') : /[\r\n]$/.test(originalContent));
  let endsWithoutNewline = false;
  const ending = sourceEndings(originalContent || '', literalCR);
  const newLines = [];
  let cursor = 0;
  let shifted = false;
  let relocated = false;
  let adapted = false;

  const pushOriginal = (k) => {
    newLines.push(originalLines[k] + ending(k));
    endsWithoutNewline = k === originalLines.length - 1 && originalNoTrailingNewline;
  };

  for (const hunk of hunks) {
    const located = locateHunk(hunk.ops, originalLines, cursor, hunk.hint);
    if (!located) return null;
    if (located.skip) continue;
    if (located.delta) shifted = true;
    if (located.relocated) relocated = true;
    if (located.adapted) adapted = true;
    for (let k = cursor; k < located.start; k++) pushOriginal(k);
    for (const line of located.replacement) {
      newLines.push(line.text + ending(line.source));
      endsWithoutNewline = !line.added && line.source === originalLines.length - 1 && originalNoTrailingNewline;
    }
    cursor = located.end;
  }

  for (let k = cursor; k < originalLines.length; k++) pushOriginal(k);

  const content = joinOutput(newLines, endsWithoutNewline, literalCR);
  return { content, shifted, relocated, adapted };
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
              || contextAnchorScore(text, candidate) >= minScore)) {
            deletion = candidate;
          }
        }
      }
      deletions.push(deletion);
    });
  }
  return deletions;
}

/**
 * Whether `updatedContent` does something other than apply this diff's
 * `+`/`-` lines to `originalContent`.
 *
 * Aligned hunks use file-side additions and deletions, including indentation
 * shifts and identifier translations. For unaligned hunks, fuzzy matching
 * is limited to the named edits. Every surviving line stays in order.
 *
 * @param {string} originalContent
 * @param {string} updatedContent
 * @param {string} patch
 * @returns {boolean}
 */
export function diffOutputViolatesIntent(originalContent, updatedContent, patch) {
  const hunks = parsePatchHunks(patch);
  const additions = [];
  const bodySize = (text) => [...text.replace(/\s/g, '')].length;
  const oldSize = bodySize(originalContent || '');
  let expectedSize = oldSize;
  for (const hunk of hunks || []) {
    for (const { kind, text } of hunk.ops) {
      if (kind === 'del') {
        expectedSize -= bodySize(text);
      } else if (kind === 'add') {
        additions.push(text);
        expectedSize += bodySize(text);
      }
    }
  }

  // Match Python's output_collapsed, including on unparseable hunks.
  const newSize = bodySize(updatedContent || '');
  if (oldSize && (!newSize || newSize * 2 < expectedSize)) return true;
  if (!hunks || !hunks.length) return false;

  const literalCR = hasLiteralCR(patch);
  const originalLines = contentLines(originalContent || '', literalCR);
  const updatedLines = contentLines(updatedContent || '', literalCR);
  const walked = walkIntent(originalContent, originalLines, hunks, literalCR);
  if (walked) {
    const expected = contentLines(walked.content, literalCR);
    return expected.length !== updatedLines.length || expected.some((line, i) => line !== updatedLines[i]);
  }
  const deletions = modelDeletions(hunks, originalLines);
  return !isPlusMinusEdit(originalLines, updatedLines, lineCounts(deletions), additions);
}

/**
 * Apply only the `+`/`-` lines of a patch, ignoring context lines that are
 * not actually in the file.
 *
 * A context or `-` line may match with a uniform indentation shift, and the
 * hunk may sit somewhere other than the hunk header. Added lines are written
 * at that same indent. When drifted context pairs a diff name with the
 * file's own name (`user_id` in the diff, `uid` in the file), `+` lines are
 * rewritten onto those names. Returns null when a `-` line cannot be found
 * even then, when a pure insertion has no matching context to anchor it, or
 * when a body line is ambiguous. Never writes a context line that was not
 * already in the original.
 *
 * @param {string} originalContent
 * @param {string} patch
 * @returns {string | null}
 */
export function applyIntentIgnoringBadContext(originalContent, patch) {
  const hunks = parsePatchHunks(patch);
  if (!hunks || hunks.length === 0) return null;
  const literalCR = hasLiteralCR(patch);
  const originalLines = contentLines(originalContent || '', literalCR);
  const walked = walkIntent(originalContent, originalLines, hunks, literalCR);
  if (!walked) return null;
  return walked.content;
}

/**
 * Deterministic +/- apply that rewrote at least one added identifier onto
 * a name the file already uses. Null when the hunk cannot be anchored or
 * when no identifier changed, so the caller can still ask the model.
 *
 * @param {string} originalContent
 * @param {string} patch
 * @returns {string | null}
 */
export function applyAdaptedIdentifiers(originalContent, patch) {
  // Fuzzy replay cannot infer which emitted line an EOF marker annotates.
  if (/^\\ No newline at end of file$/m.test(patch)) return null;
  const hunks = parsePatchHunks(patch);
  if (!hunks || hunks.length === 0) return null;
  const literalCR = hasLiteralCR(patch);
  const originalLines = contentLines(originalContent || '', literalCR);
  const walked = walkIntent(originalContent, originalLines, hunks, literalCR);
  if (!walked || !walked.adapted) return null;
  return walked.content;
}

/**
 * Place additions beside the file's own context lines. Each anchor is the
 * highest-scoring remaining line in file order. At least half must agree.
 * @param {string[]} lines
 * @param {Array<{kind: string, text: string}>} ops
 * @param {number} cursor
 */
function anchorAdditions(lines, ops, cursor) {
  function insertionSites(backwards) {
    const sites = [];
    let pending = [];
    let last = backwards ? lines.length : cursor - 1;
    const step = backwards ? -1 : 1;
    let contexts = 0;
    let matched = 0;
    for (const { kind, text } of backwards ? [...ops].reverse() : ops) {
      if (kind === 'add') {
        pending.push(text);
        continue;
      }
      if (isEllipsis(text)) continue;
      contexts++;
      let best = -1;
      let bestScore = 0.91;
      for (let i = last + step; i >= cursor && i < lines.length; i += step) {
        const score = contextAnchorScore(text, lines[i]);
        if (score >= 0.91 && (best < 0 || score > bestScore)) {
          best = i;
          bestScore = score;
          if (score === 1) break;
        }
      }
      if (best < 0) continue;
      matched++;
      last = best;
      for (const line of pending) sites.push({ at: last + Number(backwards), line });
      pending = [];
    }
    if (!matched || matched * 2 < contexts) return null;
    for (const line of pending) sites.push({ at: last + Number(!backwards), line });
    return backwards ? sites.reverse() : sites;
  }

  const sites = insertionSites(false);
  if (!sites) return null;
  const reverse = insertionSites(true);
  if (!reverse || sites.some((site, i) => site.at !== reverse[i].at)) return null;
  const start = sites[0].at;
  let end = start;
  const replacement = [];
  for (const { at, line } of sites) {
    while (end < at) {
      replacement.push({ text: lines[end], source: end });
      end++;
    }
    replacement.push({ text: line, source: Math.max(0, at - 1) });
  }
  return { start, end, replacement };
}

/**
 * Locate one contiguous +/- edit, using surrounding context only to break
 * ties between deletion sites. Never copy stale context into the file.
 * @param {string[]} lines
 * @param {Array<{kind: string, text: string}>} ops
 * @param {number} cursor
 */
function anchorReplacement(lines, ops, cursor) {
  const first = ops.findIndex(op => op.kind !== 'context');
  let last = ops.length - 1;
  while (ops[last].kind === 'context') last--;
  if (ops.slice(first, last + 1).some(op => op.kind === 'context')) return null;

  const removed = ops.filter(op => op.kind === 'del').map(op => op.text);
  const added = ops.filter(op => op.kind === 'add').map(op => op.text);
  const before = ops.slice(0, first).map(op => op.text);
  const after = ops.slice(last + 1).map(op => op.text);
  const body = text => text.replace(/^[ \t]+|[ \t]+$/g, '').replace(/;+$/, '');
  const bodies = removed.map(body);
  const candidates = [];
  for (let i = cursor; i + removed.length <= lines.length; i++) {
    if (bodies.every((text, j) => body(lines[i + j]) === text)) {
      candidates.push(i);
      if (candidates.length > 32) return null;
    }
  }
  if (!candidates.length) return null;
  function confirmations(contexts, start, end) {
    let count = 0;
    for (const text of contexts) {
      if (isEllipsis(text)) continue;
      for (let i = start; i < end; i++) {
        if (sameTrivial(text, lines[i])) {
          count++;
          start = i + 1;
          break;
        }
      }
    }
    return count;
  }
  let start = candidates[0];
  if (candidates.length > 1) {
    const scores = candidates.map(i =>
      confirmations(before, cursor, i) + confirmations(after, i + removed.length, lines.length));
    const best = Math.max(...scores);
    if (scores.indexOf(best) !== scores.lastIndexOf(best)) return null;
    start = candidates[scores.indexOf(best)];
  }
  const end = start + removed.length;
  let oldPrefix = leadingWhitespace(removed[0]);
  let newPrefix = leadingWhitespace(lines[start]);
  while (oldPrefix && newPrefix && oldPrefix.at(-1) === newPrefix.at(-1)) {
    oldPrefix = oldPrefix.slice(0, -1);
    newPrefix = newPrefix.slice(0, -1);
  }
  const translate = text => text.startsWith(oldPrefix) ? newPrefix + text.slice(oldPrefix.length) : null;
  if (removed.some((text, j) => translate(leadingWhitespace(text)) !== leadingWhitespace(lines[start + j]))) {
    return null;
  }
  const conflicts = new Set();
  const mapping = identMapForLines(lines, ops, start - 40, end + 40, conflicts);
  const replacement = [];
  for (const text of added) {
    if (identifiers(text).some(word => conflicts.has(word))) return null;
    const shifted = text ? translate(text) : '';
    if (shifted === null) return null;
    replacement.push({text: applyIdentMap(shifted, mapping), source: Math.min(start + replacement.length, end - 1)});
  }
  return { start, end, replacement };
}

/**
 * Last deterministic smartapply step, shared with Python's apply_changes_only.
 * Each hunk must have a unique best deletion site or sufficiently matching
 * insertion context. An unanchored hunk sends the whole file to the model.
 * @param {string} original
 * @param {string} patch
 * @returns {string | null}
 */
export function applyChangesOnly(original, patch) {
  // Fuzzy replay cannot infer which emitted line an EOF marker annotates.
  if (/^\\ No newline at end of file$/m.test(patch)) return null;
  const hunks = parsePatchHunks(patch);
  if (!hunks?.length) return null;
  const literalCR = hasLiteralCR(patch);
  const lines = contentLines(original, literalCR);
  const ending = sourceEndings(original, literalCR);
  const pieces = [];
  let cursor = 0;
  let hasOps = false;
  for (const { ops } of hunks) {
    if (ops.length) hasOps = true;
    let edit;
    if (ops.some(op => op.kind === 'del')) edit = anchorReplacement(lines, ops, cursor);
    else if (ops.some(op => op.kind === 'add')) edit = anchorAdditions(lines, ops, cursor);
    else continue;
    if (!edit) return null;
    for (let i = cursor; i < edit.start; i++) pieces.push(lines[i] + ending(i));
    for (const line of edit.replacement) pieces.push(line.text + ending(line.source));
    cursor = edit.end;
  }
  if (!hasOps) return null;
  for (let i = cursor; i < lines.length; i++) pieces.push(lines[i] + ending(i));
  const unterminated = literalCR ? !original.endsWith('\n') : !/[\r\n]$/.test(original);
  return joinOutput(pieces, unterminated, literalCR);
}

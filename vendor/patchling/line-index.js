import { trim } from './patch-syntax.js';

/** Line lookup for one immutable file. Each map is built on first use. */
export class LineIndex {
  /** @param {string[]} lines */
  constructor(lines) {
    this.lines = lines;
    /** @type {Map<string, number[]> | null} */
    this.positions = null;
    /** @type {Map<string, string[]> | null} */
    this.bodies = null;
    /** @type {Map<string, number> | null} */
    this.labels = null;
  }

  /** Rows holding each distinct line, in ascending order. */
  get rows() {
    if (!this.positions) {
      this.positions = new Map();
      for (const [i, line] of this.lines.entries()) {
        const rows = this.positions.get(line);
        if (rows) rows.push(i);
        else this.positions.set(line, [i]);
      }
    }
    return this.positions;
  }

  /** @param {string | null} text @returns {number[]} */
  at(text) {
    return this.rows.get(text) ?? [];
  }

  /** The distinct lines which equal `text` apart from leading blanks. @param {string} text */
  reindented(text) {
    const body = line => line.replace(/^[ \t]+/, '');
    if (!this.bodies) {
      this.bodies = new Map();
      for (const line of this.rows.keys()) {
        const same = this.bodies.get(body(line));
        if (same) same.push(line);
        else this.bodies.set(body(line), [line]);
      }
    }
    return this.bodies.get(body(text)) ?? [];
  }

  /** The only row whose trimmed text is `label`, or -1. @param {string} label */
  labelRow(label) {
    if (!this.positions) { // One scan is cheaper than building a map.
      const { lines } = this;
      const row = lines.findIndex(line => line.includes(label) && trim(line) === label);
      return lines.some((line, i) => i > row && line.includes(label) && trim(line) === label) ? -1 : row;
    }
    if (!this.labels) {
      this.labels = new Map();
      for (const [line, rows] of this.rows) {
        this.labels.set(trim(line), rows.length > 1 || this.labels.has(trim(line)) ? -1 : rows[0]);
      }
    }
    return this.labels.get(label) ?? -1;
  }

  /**
   * Ascending starts of `block` allowed by its rarest line. The caller compares
   * the other lines. Lines after the first two may sit up to `slack` rows lower.
   * @param {string[]} block
   * @param {number} [slack]
   */
  *starts(block, slack = 0) {
    let probe = 0, rows = this.at(block[0]);
    for (let j = 1; j < block.length && rows.length; j++) {
      const other = this.at(block[j]);
      if (other.length < rows.length) [probe, rows] = [j, other];
    }
    let next = 0;
    for (const row of rows) {
      next = Math.max(next, row - probe - (probe > 1 ? slack : 0));
      for (; next <= row - probe; next++) yield next;
    }
  }
}

/** Building an index costs more than about a dozen searches. @param {unknown[]} hunks */
export const worthIndexing = hunks => hunks.length >= 16;

/**
 * Ascending sites of `block` at or after `from` and before `to`. The line which
 * failed last is tried first, so repetitive content is not compared in full at
 * every row.
 * @param {string[]} lines
 * @param {string[]} block
 * @param {number} [from]
 * @param {number} [to]
 */
export function* blockSites(lines, block, from = 0, to = Infinity) {
  let probe = 0;
  for (let at = from; at < to && at + block.length <= lines.length; at++) {
    if (lines[at + probe] !== block[probe]) continue;
    let j = 0;
    while (j < block.length && lines[at + j] === block[j]) j++;
    if (j === block.length) yield at;
    else probe = j;
  }
}

/**
 * The same sites, found through an index.
 * @param {LineIndex} index
 * @param {string[]} block
 * @param {number} from
 */
export function* indexedSites(index, block, from) {
  for (const start of index.starts(block)) {
    if (start >= from && block.every((text, j) => index.lines[start + j] === text)) yield start;
  }
}

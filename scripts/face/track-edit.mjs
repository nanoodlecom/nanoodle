/** Change just a slice of one track. Keep material on both sides, including
 * the original tails if the new shape falls inside one existing cue. */
export function editTrack(rows, start, end, value) {
  const out = [];
  function append(a, b, k) {
    if (b - a < 0.00001 || !k) return;
    const last = out.at(-1);
    if (last && last.value === k && Math.abs(last.end - a) < 1e-7) last.end = b;
    else out.push({ start: a, end: b, value: k });
  }
  for (const c of rows) if (c.start < start) append(c.start, Math.min(c.end, start), c.value);
  append(start, end, value);
  for (const c of rows) if (c.end > end) append(Math.max(c.start, end), c.end, c.value);
  return out;
}

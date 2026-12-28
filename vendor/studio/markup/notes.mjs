// The local recipe contains numbers and plain text. It never specifies where
// to get an image, an asset, a model or a workflow node.
import { clamp, resolveMark } from "./placement.mjs";

export const limit = 6, noteLength = 220;
export function target(x, y, x2 = x, y2 = y) {
  return { x: (x + x2) / 2, y: (y + y2) / 2, w: Math.abs(x2 - x), h: Math.abs(y2 - y),
    intent: "change", note: "" };
}

export async function identity(source) {
  const { width, height } = source;
  const pixels = source.getContext("2d").getImageData(0, 0, width, height).data;
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", pixels));
  return { width, height, digest: Array.from(hash, x => x.toString(16).padStart(2, "0")).join("") };
}

export function restore(previous, ref) {
  const { width, height, digest } = ref;
  const marks = [];
  if (previous != null) {
    if (previous.width !== width || previous.height !== height || previous.digest !== digest ||
        !Array.isArray(previous.marks) || previous.marks.length > limit) return null;
    for (const m of previous.marks) {
      if (!m || ![m.x, m.y, m.w, m.h].every(Number.isFinite) || m.w < 0 || m.h < 0 ||
          m.x < 0 || m.x > width || m.y < 0 || m.y > height || !!m.w !== !!m.h) return null;
      const mark = resolveMark({ x: m.x, y: m.y, w: m.w, h: m.h,
        intent: m.intent === "keep" ? "keep" : "change",
        note: typeof m.note === "string" ? m.note.slice(0, noteLength) : "" }, width, height);
      const p = m.labelOffset;
      if (Number.isFinite(p?.x) && Number.isFinite(p?.y))
        mark.labelOffset = { x: clamp(p.x, -width, width), y: clamp(p.y, -height, height) };
      marks.push(mark);
    }
  }
  return { width, height, digest, marks,
    mode: previous?.mode === "model" ? "model" : "person",
    focus: previous?.focus === true, ink: previous?.ink === true,
    includeGuide: previous?.includeGuide === true };
}

export function ready({mode, marks}) {
  if (!marks.length) return false;
  return mode === "person" || (marks.some(m => m.intent === "change") &&
    marks.every(m => m.intent === "keep" || m.note.trim()));
}

const percent = (value, total) => (100 * value / total).toFixed(1) + "%";
export function center(m, {width, height}) {
  return percent(m.x, width) + " across, " + percent(m.y, height) + " down";
}

// Write visible, editable instructions into an ordinary Text card. The default
// prompt makes no reference to a guide that the model will never receive.
export function prompt(s) {
  return [
    s.includeGuide
      ? "Edit image 1, the clean source. Image 2 is a matching location guide only. Numbers identify the notes below. Red means change and green means keep. Leave all guide markings and numbers out of the result."
      : "Edit the source image using the locations below. The numbers refer to instructions only.",
    "Positions are measured from the top left of the original.",
    ...s.marks.map((m, i) => {
      const area = m.w ? "area centered " + center(m, s) + " (" + percent(m.w, s.width) +
        " wide by " + percent(m.h, s.height) + " high)" : "point " + center(m, s);
      const change = m.intent === "change";
      const note = m.note.trim().replace(/\s+/g, " ") || (change ? "[Describe the change here.]" : "Preserve this detail.");
      return (i + 1) + ". " + (change ? "Change" : "Keep") + " · " + area + " — " + note;
    }),
    "Preserve everything outside the requested changes, including framing, style, and any existing text. Return one clean image."
  ].join("\n\n");
}

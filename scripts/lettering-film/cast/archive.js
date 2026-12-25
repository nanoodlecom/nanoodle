// A finish is one text file: its shaders, its colours and its typeface as base64.
import { casts } from './casts.js';

const worn = new Set();
export const bytesOf = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

// text: the file as it was fetched, or as an app carries it.
export async function install(name, text) {
  if (casts[name]) return name;
  const damaged = () => new Error('This finish is damaged. Reload and try again.');
  let own, font, colours;
  try {
    own = JSON.parse(text);
    colours = bytesOf(own.colours);
    if (own.name !== name || !own.cast?.body || !own.face?.family || colours.length !== 384) throw damaged();
    // One weight for all: the browser must not thicken it.
    if (!worn.has(own.face.family)) font = await new FontFace(own.face.family, bytesOf(own.face.font).buffer, { weight: '1 1000' }).load();
  } catch { throw damaged(); }
  if (font) document.fonts.add(font);
  worn.add(own.face.family);
  casts[name] = { ...own.cast, family: `"${own.face.family}"`, ranges: own.face.ranges, colours };
  return name;
}
// Letters that the typeface of a finish does not have.
export const missing = (name, text) => {
  const r = casts[name].ranges;
  return [...new Set(text)].filter((c) => { const k = c.codePointAt(0); return !/\s/.test(c) && !r.some((v, i) => i % 2 === 0 && k >= v && k <= r[i + 1]); }).join('');
};

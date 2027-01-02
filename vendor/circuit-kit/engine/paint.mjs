// An SVG as a PNG without a page, for the picture on the 3D board. The converter would take another painter in Node than in a browser;
// scripts/build.mjs puts this one in the place of both, so that the two editions paint the same.
import { initWasm, Resvg } from "@resvg/resvg-wasm";
import font from "@tscircuit/alphabet/base64font";
import { fromBase64, toBase64 } from "./bytes.mjs";

let started = null, letters;
/** bytes(): the .wasm of the painter. Once is enough. */
export const startPainter = (bytes) => (started ||= (async () => { await initWasm(await bytes()); letters = fromBase64(font); })().catch((e) => { started = null; throw e; }));

export async function svgToPng(svg, { width, height, background } = {}) {
  await started;
  const family = "TscircuitAlphabet", painter = new Resvg(svg, { background, fitTo: width ? { mode: "width", value: width } : height ? { mode: "height", value: height } : undefined,
    font: { fontBuffers: [letters], defaultFontFamily: family, monospaceFamily: family, sansSerifFamily: family } });
  const picture = painter.render(), png = picture.asPng();
  picture.free(); painter.free(); return png;
}
export const svgToPngDataUrl = async (svg, options) => `data:image/png;base64,${toBase64(await svgToPng(svg, options))}`;

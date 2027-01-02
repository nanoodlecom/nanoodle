// The schematic and the board as PNG files. A board with a fault says so in the picture itself.
import { fromBase64 } from "./bytes.mjs";

/** svgs: name → SVG text. banner: { text, bad } or null. → name → PNG */
export async function drawSvg(host, svgs, banner) {
  const page = await host.page("draw"), out = {};
  try {
    for (const [name, svg] of Object.entries(svgs)) if (svg) out[name] = fromBase64(await page.call("paint", svg, banner));
    return out;
  } finally { await page.close(); }
}

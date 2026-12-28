#!/usr/bin/env node
// Draws vendor/texture/shelf-2.webp, the pictures of the named materials: 6 columns x 4 rows of 96 px cells in the
// order of texture.shelves[2]. (shelf.webp is that of network 1: --net 1.) Run it after the shelf or the weights change; check-texture-card.mjs fails until you do.
//   node scripts/draw-texture-shelf.mjs
// The shipped weights draw each material with the module's JavaScript path. Only the WebP encoding needs Chromium:
// set NANOODLE_CHROMIUM if it is not found.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { shelves } from "../vendor/texture/texture.mjs";
import { drawRows, grid, shrink } from "./texture-sheet.mjs";

export const CELL = 96, COLUMNS = 6;
export const DRAWN = { 1: 192, 2: 128 }; // enough of each material to tell what it is. Network 2 needs a whole 128 px for its lines
const LIMIT = 60_000, NET = process.argv.includes("--net") ? Number(process.argv[process.argv.indexOf("--net") + 1]) : 2;

// The cells as RGB, freshly drawn, each with its material's own particle and seed: what the editor shows on a click.
export const shelfCells = async (net = 2, items = shelves[net].materials) => (await drawRows(items.map(s => s.particle), DRAWN[net], items.map(s => s.seed), net)).map(p => shrink(p, DRAWN[net], CELL));

// Chromium adds an sRGB colour profile, which browsers assume anyway. Keep only the picture, as a plain WebP.
function plain(webp) {
  for (let at = 12; at + 8 <= webp.length;) {
    const size = webp.readUInt32LE(at + 4), end = at + 8 + size + size % 2;
    if (webp.toString("latin1", at, at + 4) === "VP8 ") {
      const head = Buffer.from("RIFF0000WEBP"); head.writeUInt32LE(end - at + 4, 4);
      return Buffer.concat([head, webp.subarray(at, end)]);
    }
    at = end;
  }
  throw new Error("Chromium did not return a lossy WebP");
}

// The QR code card uses this encoder for its own sheet of looks and materials.
export function writeShelf(picture, { width, height, rgb }) {
  const chrome = process.env.NANOODLE_CHROMIUM || process.env.NANOODLE_CHROME ||
    ["/usr/local/bin/google-chrome", "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser"].find(p => existsSync(p));
  if (!chrome) throw new Error("No Chromium found to encode the WebP. Set NANOODLE_CHROMIUM.");
  const rgba = Buffer.alloc(width * height * 4, 255);
  for (let i = 0; i < width * height; i++) rgba.set(rgb.subarray(i * 3, i * 3 + 3), i * 4);
  const dir = mkdtempSync(join(tmpdir(), "nanoodle-shelf-"));
  try {
    // The best quality that fits.
    for (let quality = 92; quality >= 50; quality -= 3) {
      const page = join(dir, "encode.html");
      writeFileSync(page, `<!doctype html><body><script>
const c = document.createElement("canvas"); c.width = ${width}; c.height = ${height};
c.getContext("2d").putImageData(new ImageData(Uint8ClampedArray.from(atob("${rgba.toString("base64")}"), x => x.charCodeAt(0)), ${width}, ${height}), 0, 0);
document.body.textContent = c.toDataURL("image/webp", ${quality / 100});
</script>`);
      const dom = execFileSync(chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run", `--user-data-dir=${join(dir, "profile")}`, "--dump-dom", pathToFileURL(page).href],
        { encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"], timeout: 60_000 });
      const data = dom.match(/data:image\/webp;base64,([A-Za-z0-9+/=]+)/);
      if (!data) throw new Error("Chromium did not return a WebP");
      const webp = plain(Buffer.from(data[1], "base64"));
      if (webp.length > LIMIT) continue;
      writeFileSync(new URL(picture), webp);
      return console.log(`${picture.split("/").pop()}: ${webp.length} bytes, quality ${quality / 100}`);
    }
    throw new Error(`The shelf pictures do not fit in ${LIMIT} bytes`);
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) writeShelf(shelves[NET].picture, grid(await shelfCells(NET), CELL, COLUMNS));

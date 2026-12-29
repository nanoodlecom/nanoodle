#!/usr/bin/env node
// Render the actual Video lettering entrances, holds and exits as silent thumbnail loops.
// NANOODLE_PLAYWRIGHT=/path/to/playwright/index.mjs node scripts/draw-lettering-previews.mjs [finish ...]
// Needs Chromium with WebGL and ffmpeg with libwebp_anim. No editor, account or network required.
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { LIVING } from "../vendor/lettering/card.mjs";

const { chromium } = await import(process.env.NANOODLE_PLAYWRIGHT ? pathToFileURL(process.env.NANOODLE_PLAYWRIGHT) : "playwright");
const root = new URL("../", import.meta.url), dir = new URL("vendor/lettering/film/previews/", root);
// Keep the same three fabric and font combinations as the still shelf.
const cloth = {
  patch: { color:"#ffca54", backgroundColor:"#1d2230" },
  thread: { font:"script", color:"#e06647", backgroundColor:"#1d2230" },
  inlay: { font:"slab", color:"#94d0bd", backgroundColor:"#493a30" },
};
const finishes = [...Object.keys(cloth), ...LIVING], wanted = process.argv.slice(2);
for (const key of wanted) if (!finishes.includes(key)) throw new Error("Unknown finish " + key);
// Pick a legible first frame, then loop through the exit and back into the entrance.
// Stagger neighbours and trim the empty frames either side of each 5 s take (15 fps).
const cuts = {
  patch:[58,1,72], thread:[11,3,70], inlay:[37,1,72],
  neon:[33,7,67], marquee:[50,3,71], lightpen:[21,4,68], fireflies:[42,5,68],
  fire:[28,9,67], fireworks:[45,6,68], stardust:[54,8,68], aurora:[18,4,70],
  cloud:[32,4,69], snow:[47,1,73], koi:[52,3,71], petals:[24,1,73],
  train:[40,2,72], candycane:[54,6,69], swings:[12,1,72], tiles:[31,2,73],
  chrome:[51,5,71], gold:[25,10,69], glitch:[42,6,71],
};

await mkdir(dir, { recursive:true });
const browser = await chromium.launch({ args:["--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage();
  await page.route("**/*", route => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/") return route.fulfill({ contentType:"text/html", body:"<!doctype html>" });
    if (!/^\/vendor\/(lettering|righteous)\//.test(pathname)) return route.abort();
    return route.fulfill({ path:fileURLToPath(new URL("." + pathname, root)),
      ...(pathname.endsWith(".mjs") && { contentType:"text/javascript" }) });
  });
  await page.goto("http://localhost/");
  for (const finish of wanted.length ? wanted : finishes) {
    const frames = await page.evaluate(async ({ finish, extra, cut }) => {
      const { picture } = await import("/vendor/lettering/film.mjs");
      const lettering = { ...await import("/vendor/lettering/lettering.mjs") };
      // The fabric and the cut letters are identical for every frame of this one word.
      for (const fn of ["cloth", "cutout"]) {
        const draw = lettering[fn];
        let saved;
        lettering[fn] = options => saved ??= draw(options);
      }
      const g = Object.assign(document.createElement("canvas"), { width:224, height:126 }).getContext("2d", { alpha:false });
      g.imageSmoothingQuality = "high";
      const [start, first, last] = cut, frames = [];
      for (let i = 0; i <= last - first; i++) {
        const at = first + (start - first + i) % (last - first + 1);
        const frame = await picture({ text:"Abc", size:"large", finish, duration:5, ...extra }, { lettering }, at / 75);
        g.drawImage(frame, 0, 0, g.canvas.width, g.canvas.height);
        frames.push(g.canvas.toDataURL().split(",")[1]);
        frame.width = 0;
      }
      return frames;
    }, { finish, extra:cloth[finish], cut:cuts[finish] });
    const data = execFileSync("ffmpeg", ["-loglevel","error","-f","image2pipe","-framerate","15","-i","-",
      "-vf","scale=160:90:flags=lanczos","-c:v","libwebp_anim","-quality","62","-compression_level","5","-loop","0","-f","webp","-"],
      { input:Buffer.concat(frames.map(s => Buffer.from(s, "base64"))) });
    await writeFile(new URL(finish + ".webp", dir), data);
    console.log(finish, data.length);
  }
} finally { await browser.close(); }

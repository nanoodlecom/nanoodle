#!/usr/bin/env node
// Loopback-only test host. /studio redirects to a normal local graph in the
// editor. No alternate UI or instrumentation, and the real document CSPs apply.
import { createServer } from "node:http";
import { createReadStream, readFileSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import { resolve, sep, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { once } from "node:events";

const root = fileURLToPath(new URL("../", import.meta.url));
const rules = readFileSync(resolve(root, "_headers"), "utf8");
const policies = new Map([...rules.matchAll(/^([/]\S*)\n  Content-Security-Policy: (.+)$/gm)].map(m => [m[1], m[2]]));
const mime = { ".html":"text/html", ".js":"text/javascript", ".mjs":"text/javascript", ".json":"application/json",
  ".css":"text/css", ".svg":"image/svg+xml", ".webmanifest":"application/manifest+json", ".ico":"image/x-icon",
  ".woff2":"font/woff2", ".webp":"image/webp", ".gif":"image/gif", ".png":"image/png", ".jpg":"image/jpeg", ".mp4":"video/mp4",
  ".mp3":"audio/mpeg", ".txt":"text/plain", ".wasm":"application/wasm", ".glb":"model/gltf-binary" };
export const demo = {
  v: 1, nid: 3, lid: 2,
  nodes: [
    { id:"n1", type:"upload", name:"Brick · Studio", x:35, y:30, w:320,
      fields:{ image:"", texture:{ v:1, a:50, b:-1, mix:0.5, seed:1, size:256 } } },
    { id:"n2", type:"lettering", name:"Lettering", x:455, y:30, w:320,
      fields:{ text:"CANYON", font:"rounded", finish:"inlay", backgroundColor:"#f4dfae" } }
  ],
  links:[{ id:"l1", from:{node:"n1",port:"image"}, to:{node:"n2",port:"material"} }]
};
export const demoPath = "/#g=" + gzipSync(JSON.stringify(demo)).toString("base64url");
// An original greeting card made with the editor's pressure pen and pencil.
// Keep it as a normal, editable local workflow. No external files are needed.
export const drawingPath = "/#g=" + gzipSync(readFileSync(resolve(root,"scripts/studio/daybreak.json"))).toString("base64url");
const paperPath = "/#g=" + gzipSync(JSON.stringify({v:1,nid:2,lid:1,
  nodes:[{id:"n1",type:"vupload",x:35,y:30,w:340,name:"Draw-on",fields:{}}],links:[]})).toString("base64url");

export async function localEditor(port = 0) {
  const server = createServer(async (req, res) => {
    try {
      if (!["GET","HEAD"].includes(req.method)) throw new Error();
      const url = new URL(req.url, "http://localhost");
      const path = decodeURIComponent(url.pathname);
      if (path === "/apps") return res.writeHead(307, { Location:"/apps/" + url.search }).end();
      if (path === "/studio") return res.writeHead(302, { Location:demoPath }).end();
      if (path === "/draw") return res.writeHead(302, { Location:paperPath }).end();
      if (path === "/draw-on") {
        // A self-contained illustrated workflow exceeds ordinary Location
        // header limits. Keep its fragment in a script-free redirect page.
        const html = '<!doctype html><meta charset="utf-8"><title>Daybreak · Nanoodle</title>' +
          '<meta http-equiv="refresh" content="0;url=' + drawingPath + '">' +
          '<a href="' + drawingPath + '">Open Daybreak in Nanoodle</a>';
        return res.writeHead(200, { "Content-Type":"text/html; charset=utf-8",
          "Content-Security-Policy":"default-src \'none\'", "Cache-Control":"no-store" })
          .end(req.method === "HEAD" ? undefined : html);
      }
      const clean = path.replace(/^\/(app|editor)?$/, "/index.html")
        .replace(/^\/(play|legal|guide\/(?:[\w-]+\/)*[\w-]+)$/, "/$1.html");
      if (clean.split("/").some(part => part.startsWith(".")) || /^\/(?:docs|proof|scripts|growth|worktrees|shareassets)\//.test(clean)) throw new Error();
      const file = await realpath(resolve(root, "." + clean + (clean.endsWith("/") ? "index.html" : "")));
      if (!file.startsWith(resolve(root) + sep) || !(await stat(file)).isFile()) throw new Error();
      const type = mime[extname(file)];
      if (!type) throw new Error();
      const policy = policies.get(path) || policies.get(clean) || policies.get("/" + path.split("/")[1] + "/*");
      if (policy) res.setHeader("Content-Security-Policy", policy);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Content-Type", type + (type.startsWith("text/") ? "; charset=utf-8" : ""));
      if (req.method === "HEAD") return res.end();
      createReadStream(file).on("error", () => res.destroy()).pipe(res);
    } catch { res.writeHead(404).end(); }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  // The editor canonicalizes numeric loopback URLs to localhost for sign-in.
  return { origin:"http://localhost:" + server.address().port, server };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { origin } = await localEditor(Number(process.argv[2] || 8463));
  console.log(origin + "/studio");
  console.log(origin + "/draw-on");
  console.log(origin + "/draw");
  console.log(origin + "/apps/");
}

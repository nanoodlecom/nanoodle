/**
 * node test/parity.mjs [WORDS]: the same designs through both editions, and every difference between the two answers.
 * test/designs: a candle, a blinker and a card arm that are finished, four candles that models made, and two boards with faults.
 * A design with a part whose turn is not settled (`open` in drawings/parts.mjs) is no board in the browser: the Node edition has the supplier's drawing of it.
 * There the two answers are not compared. What is looked at is that the browser does not let it pass. Its case is compared, around the board from Node.
 * WORDS pick designs by their name. Needs a Chromium and, for what the cache does not have, a connection.
 *
 * One thing is held still, because it changes between two runs of one edition too: what the parts search answers (the browser gets the answers that the
 * Node edition got). ROUTER=usual and the like take a router of tscircuit instead of our own.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parts as drawn } from "../drawings/parts.mjs";
import { createParts } from "../engine/circuit-parts.mjs";
import { unzipSync } from "../vendor/libs.mjs";
import { nodeHost } from "../node/host.mjs";
import { askIn, visitor } from "./browsers.mjs";
import { serve } from "./serve.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.join(here, ".."), words = process.argv.slice(2);
const read = (...p) => { try { return fs.readFileSync(path.join(here, "designs", ...p), "utf8"); } catch { return null; } };
const names = fs.readdirSync(path.join(here, "designs")).filter((n) => !words.length || words.some((w) => n.includes(w)));

const inNode = (job) => new Promise((ok, no) => {
  const c = spawn(process.execPath, [path.join(root, "kit.mjs")], { stdio: ["pipe", "pipe", "ignore"] }); let t = "";
  c.stdout.setEncoding("utf8").on("data", (d) => { t += d; }).on("end", () => { try { ok(JSON.parse(t)); } catch (e) { no(e); } }); c.stdin.end(`${JSON.stringify(job)}\n`);
});
const bytes = (url) => new Uint8Array(Buffer.from(url.slice(url.indexOf(",") + 1), "base64")), text = (b) => new TextDecoder().decode(b);
/** Without the time at which something was looked up or written. */
const timeless = (t) => t.replace(/seen [\d-]+ [\d:]+ UTC/g, "seen").replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/g, "date").replace(/\d{4}-\d\d-\d\d [\d:]+/g, "date");

/** What is wrong with the two answers to a board with a part that only Node can get a drawing of, and whose turn nobody has settled. */
function refused(a, b) {
  const wrong = [], why = ["footprints", "pin_names", "routed"].map((k) => b.checks?.[k]);
  if (b.ok || b.outputs?.files) wrong.push("the browser gives files for a board with a part that it has no drawing of");
  if (why.some((c) => c?.ok === true)) wrong.push("the browser lets a check pass that needs the drawing");
  if (!/no drawing for [A-Z]+\d+/.test(b.checks?.footprints?.why)) wrong.push("the browser does not say for which part there is no drawing");
  if (a.outputs?.files && !a.report.includes("DO NOT PAY BEFORE SOMEBODY HAS LOOKED AT")) wrong.push("Node does not say that the turn is not settled");
  return wrong;
}
const near = []; // differences that are expected, and how large they get
async function compare(page, a, b) {
  const wrong = [], at = (what, x, y) => wrong.push(`${what}: ${String(JSON.stringify(x) ?? x).slice(0, 300)} in Node, ${String(JSON.stringify(y) ?? y).slice(0, 300)} in the browser`);
  const same = (what, x, y) => { if (timeless(JSON.stringify(x) ?? "") !== timeless(JSON.stringify(y) ?? "")) at(what, x, y); };
  for (const k of ["api", "version", "ok", "error", "counts", "size"]) same(k, a[k], b[k]);
  for (const k of new Set([...Object.keys(a.checks || {}), ...Object.keys(b.checks || {})])) { same(`check ${k}`, a.checks?.[k]?.ok, b.checks?.[k]?.ok); same(`why ${k}`, a.checks?.[k]?.why, b.checks?.[k]?.why); }
  same("report", a.report, b.report);
  const picture = async (what, x, y) => {
    const d = await page.evaluate(async ([x, y]) => {
      const [p, q] = await Promise.all([x, y].map(async (src) => { const i = new Image(); i.src = src; await i.decode(); const c = new OffscreenCanvas(i.naturalWidth, i.naturalHeight), g = c.getContext("2d"); g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height); }));
      if (p.width !== q.width || p.height !== q.height) return { size: [p.width, p.height, q.width, q.height] };
      let sum = 0, far = 0; for (let i = 0; i < p.data.length; i += 4) { const e = Math.max(Math.abs(p.data[i] - q.data[i]), Math.abs(p.data[i + 1] - q.data[i + 1]), Math.abs(p.data[i + 2] - q.data[i + 2])); sum += e; if (e > 100) far++; } return { mean: sum / (p.data.length / 4), far: far / (p.data.length / 4) };
    }, [x, y]);
    if (d.size) at(`size of the picture ${what}`, d.size.slice(0, 2), d.size.slice(2)); else { near.push(d); if (d.mean > 2 || d.far > 0.005) at(`picture ${what}`, 0, d); }
  };
  const oa = a.outputs || {}, ob = b.outputs || {}; same("outputs", Object.keys(oa).sort(), Object.keys(ob).sort());
  for (const k of Object.keys(oa).filter((k) => ob[k])) {
    if (oa[k].startsWith("data:image/")) await picture(k, oa[k], ob[k]);
    else if (k !== "files") same(k, oa[k], ob[k]);
    else {
      const za = unzipSync(bytes(oa[k])), zb = unzipSync(bytes(ob[k])); same("names in the ZIP", Object.keys(za), Object.keys(zb));
      for (const n of Object.keys(za).filter((n) => zb[n])) {
        if (n.endsWith(".png")) await picture(`${n} in the ZIP`, `data:image/png;base64,${Buffer.from(za[n]).toString("base64")}`, `data:image/png;base64,${Buffer.from(zb[n]).toString("base64")}`);
        else if (n.endsWith(".zip")) { const ga = unzipSync(za[n]), gb = unzipSync(zb[n]); same(`names in ${n}`, Object.keys(ga), Object.keys(gb)); for (const f of Object.keys(ga)) if (gb[f]) same(`${n}/${f}`, text(ga[f]), text(gb[f])); }
        else if (n.endsWith(".stl")) { if (Buffer.compare(za[n], zb[n])) at(`${n} in the ZIP`, `${za[n].length} bytes`, `${zb[n].length} other bytes`); }
        else same(`${n} in the ZIP`, text(za[n]), text(zb[n]));
      }
    }
  }
  return wrong;
}

const site = await serve(), parts = await createParts({ host: nodeHost() });
const v = await visitor(site.url, "chromium");
await v.context.route(/^https:\/\/jlcsearch\.tscircuit\.com\//, async (r) => { const body = await parts.answerPage(r.request().url()).catch(() => null); await (body ? r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify(body) }) : r.abort()); });
let bad = 0;
for (const name of names) {
  const t = Date.now(), job = { do: "circuit", code: read(name, "circuit.tsx"), router: process.env.ROUTER || "kit" };
  const a = await inNode(job), b = await askIn(v.page, job); // one after the other, so that none takes the time of the other
  const open = drawn.filter((d) => d.open && job.code.includes(`"${d.part}"`)).map((d) => d.part), all = [["circuit", a, b, open.length ? refused(a, b) : await compare(v.page, a, b), open]], code = read(name, "case.js");
  if (code && a.outputs?.circuit) { const around = { do: "case", code, circuit: a.outputs.circuit, mesh: a.outputs.model }, [x, y] = [await inNode(around), await askIn(v.page, around)]; all.push(["case", x, y, await compare(v.page, x, y)]); }
  for (const [what, x, , wrong, open] of all) {
    const checks = Object.values(x.checks || {}), n = (ok) => checks.filter((c) => c.ok === ok).length;
    console.log(`${wrong.length ? "DIFFERENT" : open?.length ? `only Node (${open.join(", ")})` : "the same "}  ${name}, ${what}: ${checks.length} checks, ${n(true)} hold, ${n(false)} failed, ${n(null)} open${x.outputs?.files ? ", with files" : ", no files"}${wrong.map((w) => `\n    ${w}`).join("")}`); bad += wrong.length ? 1 : 0;
  }
  console.log(`           ${Math.round((Date.now() - t) / 1000)} s`);
}
if (near.length) console.log(`pictures: the letters and edges are painted anew each time. Mean difference of a pixel up to ${Math.max(...near.map((d) => d.mean)).toFixed(2)} of 255, and up to ${(100 * Math.max(...near.map((d) => d.far))).toFixed(2)} % of the pixels differ much`);
await v.close(); site.close();
process.exit(bad ? 1 : 0);

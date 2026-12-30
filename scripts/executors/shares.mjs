import { isDeepStrictEqual } from "node:util";
import { gunzipSync } from "node:zlib";

// Only replay the local workflow we just checked. Decode the editor's actual
// fragments independently, so a matching bug in three decoders cannot pass.
function decode(fragment, kind) {
  // The player tags its fallback JSON inside #a= while the editor uses #j=.
  const plain = kind === "a" && fragment?.startsWith("#a=u");
  const prefix = plain ? "#a=u" : "#" + kind + "=";
  if (!fragment?.startsWith(prefix) || fragment.length > 1_000_000) throw new Error("Expected a " + prefix + " share link");
  const body = fragment.slice(prefix.length);
  const bytes = Buffer.from(body, "base64url");
  if (!body || bytes.toString("base64url") !== body) throw new Error("Invalid share link encoding");
  const json = kind === "j" || plain ? bytes : gunzipSync(bytes, { maxOutputLength: 1_000_000 });
  return JSON.parse(json.toString("utf8"));
}

export function checkEditorLinks({ edited, links }) {
  for (const kind of ["g", "j"]) {
    if (!isDeepStrictEqual(decode(links?.[kind], kind), edited)) throw new Error("Editor #" + kind + "= graph changed");
  }
}

// Inspect the public Share links independently of both pages. App names,
// sample results and the editor's viewport are outside the executable graph.
export function checkSharedApp(workflow, app) {
  const file = decode(workflow, workflow.startsWith("#j=") ? "j" : "g");
  const payload = decode(app, "a");
  if (payload?.v !== 1 || !payload.graph || file?.v !== 1 || !Array.isArray(file.nodes) || !Array.isArray(file.links)) {
    throw new Error("Expected a shared workflow and an app containing a workflow");
  }
  for (const key of new Set([...Object.keys(file), ...Object.keys(payload.graph)])) {
    if (key === "view") continue;
    if (!isDeepStrictEqual(file[key], payload.graph[key])) throw new Error("Shared app changed workflow " + key);
  }
}

// Read the copyable command as data. Never run npx or evaluate shell text.
function command(text, base) {
  const match = /^npx nanoodle@(\d+\.\d+\.\d+) run "([^"]+)"$/.exec(text);
  if (!match || !match[2].startsWith(base + "#")) throw new Error("Unexpected nanoodle command or destination");
  return { version: match[1], fragment: match[2].slice(base.length) };
}

export function playerLink(text, origin, edited, { uncompressed = false } = {}) {
  const link = command(text, origin + "/play");
  if (link.fragment.startsWith("#a=u") !== uncompressed) throw new Error("Unexpected player link compression");
  const app = decode(link.fragment, "a");
  // App links omit the canvas viewport.
  const { view, ...graph } = edited;
  if (app.v !== 1 || !isDeepStrictEqual(app.graph, graph)) throw new Error("Player #a= graph changed");
  return link;
}

export function directoryLink({ text, remix, download }) {
  const link = command(text, "https://nanoodle.com/editor");
  const graph = decode(link.fragment, "j");
  const prefix = "data:application/json;charset=utf-8,";
  if (remix !== "/editor" + link.fragment || !download?.startsWith(prefix) ||
      !isDeepStrictEqual(graph, JSON.parse(decodeURIComponent(download.slice(prefix.length))))) {
    throw new Error("Directory command, Remix link and file disagree");
  }
  const step = graph.nodes?.[0];
  if (graph.v !== 1 || graph.nodes?.length !== 1 || step?.id !== "patch" || step.type !== "lettering" ||
      !isDeepStrictEqual(graph.links, []) || !step.fields?.text) throw new Error("Review the directory Lettering example");
  return { ...link, words: step.fields.text };
}

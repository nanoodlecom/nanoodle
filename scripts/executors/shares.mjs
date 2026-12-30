import { isDeepStrictEqual } from "node:util";
import { gunzipSync } from "node:zlib";

// Only replay the local workflow we just checked. Decode the editor's actual
// fragments independently, so a matching bug in three decoders cannot pass.
function decode(fragment, kind) {
  if (!fragment?.startsWith("#" + kind + "=") || fragment.length > 1_000_000 ||
      !/^[A-Za-z0-9_-]+$/.test(fragment.slice(3))) throw new Error("Expected a #" + kind + "= share link");
  const bytes = Buffer.from(fragment.slice(3), "base64url");
  if (bytes.toString("base64url") !== fragment.slice(3)) throw new Error("Invalid share link encoding");
  const json = kind === "j" ? bytes : gunzipSync(bytes, { maxOutputLength: 1_000_000 });
  return JSON.parse(json.toString("utf8"));
}

export function checkEditorLinks({ edited, links }) {
  for (const kind of ["g", "j"]) {
    if (!isDeepStrictEqual(decode(links?.[kind], kind), edited)) throw new Error("Editor #" + kind + "= graph changed");
  }
}

// Read the copyable command as data. Never run npx or evaluate shell text.
function command(text, base) {
  const match = /^npx nanoodle@(\d+\.\d+\.\d+) run "([^"]+)"$/.exec(text);
  if (!match || !match[2].startsWith(base + "#")) throw new Error("Unexpected nanoodle command or destination");
  return { version: match[1], fragment: match[2].slice(base.length) };
}

export function playerLink(text, origin, edited) {
  const link = command(text, origin + "/play");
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

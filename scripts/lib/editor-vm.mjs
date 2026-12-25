import { readFileSync } from "node:fs";
import vm from "node:vm";

// Editor functions are top-level declarations in the page's inline module.
export const editorSource = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
// The rules for a video model's extra inputs (videoPorts, videoModeOK …) with the constants they read. No portIdx.
export const videoRuleConstants = editorSource.slice(editorSource.indexOf("const VIDEO_REF_PRICE_KEYS"), editorSource.indexOf("// The inputs this card's model takes besides"))
  + editorSource.match(/const VIDEO_REF_MAX = [\s\S]*?\n}\n/)[0];
export const videoRules = videoRuleConstants + readFileSync(new URL("./video-reference.js", import.meta.url), "utf8");
// Which steps a run passes over (isAnswer, planRoutes …).
export const runRules = readFileSync(new URL("./run-only-if.js", import.meta.url), "utf8");
export function editorVM(names, globals, declarations = "") {
  const code = names.map(name => {
    const start = editorSource.search(new RegExp("\\n(?:async )?function " + name + "\\("));
    if (start < 0) throw new Error("Missing editor function " + name);
    const line = editorSource.slice(start, editorSource.indexOf("\n", start + 1));
    if (line.split("{").length === line.split("}").length) return line;   // a one-line function
    const end = editorSource.indexOf("\n}", start) + 2;
    return editorSource.slice(start, end);
  }).join("\n");
  return vm.runInNewContext(runRules + declarations + "\n" + code + "\n;({" + names.join(",") + "})", globals,
    { filename: "index.html#editor" });
}

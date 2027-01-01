import { readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

// Keep the VM in the checker checkout and load only the selected site's runtime sources.
export function editorForSite(site) {
  // Editor functions are top-level declarations in the page's inline module.
  const editorSource = readFileSync(join(site, "index.html"), "utf8");
  // The rules for a video model's extra inputs (videoPorts, videoModeOK …) with the constants they read. No portIdx.
  const videoRuleConstants = editorSource.slice(editorSource.indexOf("const VIDEO_REF_PRICE_KEYS"), editorSource.indexOf("// The inputs this card's model takes besides"))
    + editorSource.match(/const VIDEO_REF_MAX = [\s\S]*?\n}\n/)[0];
  const videoRules = videoRuleConstants + readFileSync(join(site, "scripts/lib/video-reference.js"), "utf8");
  // Which steps a run passes over (isAnswer, planRoutes …).
  const runRules = readFileSync(join(site, "scripts/lib/run-only-if.js"), "utf8");
  function editorVM(names, globals, declarations = "") {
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
  return { editorSource, videoRuleConstants, videoRules, runRules, editorVM };
}

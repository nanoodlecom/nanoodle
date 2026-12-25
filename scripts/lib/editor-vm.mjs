import { readFileSync } from "node:fs";
import vm from "node:vm";

// Editor functions are top-level declarations in the page's inline module.
export const editorSource = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
export function editorVM(names, globals, declarations = "") {
  const code = names.map(name => {
    const start = editorSource.search(new RegExp("\\n(?:async )?function " + name + "\\("));
    if (start < 0) throw new Error("Missing editor function " + name);
    const line = editorSource.slice(start, editorSource.indexOf("\n", start + 1));
    if (line.split("{").length === line.split("}").length) return line;   // a one-line function
    const end = editorSource.indexOf("\n}", start) + 2;
    return editorSource.slice(start, end);
  }).join("\n");
  return vm.runInNewContext(declarations + "\n" + code + "\n;({" + names.join(",") + "})", globals,
    { filename: "index.html#editor" });
}

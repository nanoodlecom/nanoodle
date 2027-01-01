// Child process with no user credentials. Always import the package that
// supplies the requested CLI. A second copy in this checkout cannot stand in.
import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const [jobs, root, command] = process.argv.slice(2);
const json = file => JSON.parse(readFileSync(file, "utf8"));
const pkg = json(join(root, "package.json"));
if (pkg.name !== "nanoodle" || (command && realpathSync(join(root, pkg.bin.nanoodle)) !== command)) {
  throw new Error("Expected the installed nanoodle npm package and its bin/nanoodle.mjs command.");
}
const { estimateGraphCost } = await import(pathToFileURL(join(root, pkg.main)));
if (typeof estimateGraphCost !== "function") throw new Error("Missing estimateGraphCost");
const { graphs, catalogs } = json(jobs);
const results = graphs.map(([graph, index, chars]) => {
  try {
    if (chars != null) {
      const node = graph.nodes[0];
      node.fields[node.type === "decide" ? "question" : "prompt"] = "x".repeat(chars);
    }
    const items = estimateGraphCost(graph, catalogs[index]).items.filter(item => item.nodeId === "v");
    if (items.length !== 1) return { error: "expected one result" };
    const { usd, basis } = items[0];
    // JSON.stringify would turn NaN or Infinity into a valid unpriced result.
    if (usd !== null && !Number.isFinite(usd)) return { error: "invalid amount" };
    return { usd, basis };
  } catch (error) {
    return { error: error.name };
  }
});
process.stdout.write(JSON.stringify({ version: pkg.version, results }) + "\n");

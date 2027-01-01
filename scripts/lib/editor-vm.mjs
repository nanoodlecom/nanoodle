import { fileURLToPath } from "node:url";
import { editorForSite } from "./editor-runtime.mjs";

// Ordinary editor checks always inspect the checkout that contains this harness.
export const { editorSource, videoRuleConstants, videoRules, runRules, editorVM } =
  editorForSite(fileURLToPath(new URL("../../", import.meta.url)));

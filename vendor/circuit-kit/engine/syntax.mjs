// Reads code without running it, for errors with a line number. The same parser in both editions, so that a model gets the same words.
import { parse } from "../vendor/libs.mjs";

/** → [{ text, line, column, near }], empty when the code can be read */
function faultsIn(code, options) {
  const of = (e) => ({ text: String(e.message).replace(/\s*\(\d+:\d+\)\s*$/, ""), line: e.loc?.line ?? 0, column: (e.loc?.column ?? 0) + 1, near: (code.split("\n")[(e.loc?.line ?? 0) - 1] || "").trim().slice(0, 160) });
  try { return (parse(code, { errorRecovery: true, ...options }).errors || []).map(of); } catch (e) { return [of(e)]; }
}
export const faultsInCircuit = (code) => faultsIn(code, { sourceType: "module", plugins: ["typescript", "jsx"] });
/** Case code is the body of a function. */
export const faultsInCase = (code) => faultsIn(code, { sourceType: "script", allowReturnOutsideFunction: true });

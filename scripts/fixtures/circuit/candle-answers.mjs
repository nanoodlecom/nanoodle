// A stand-in for the chat model in the Circuit, Case and Program tests: the candle light of vendor/circuit-kit/test/designs, as a
// model would send it. Written by hand for these tests. No model gave these answers, and nobody paid for them.
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(path, import.meta.url), "utf8"), kit = "../../../vendor/circuit-kit/test/designs/candle/";
const circuit = read(kit + "circuit.tsx"), line = circuit.split("\n").find((l) => l.includes('resistance="150"'));
if (!line) throw new Error("the candle circuit has changed: its light resistors are gone");
const fault = line.replace('"150"', '"10"');   // too much current for every light
const fenced = (lang, code) => "```" + lang + "\n" + code.trimEnd() + "\n```";
const ASKED = {
  circuit: [["12 warm lights", "D1 to D12 are warm white"], ["a microphone that hears a blow", "MK1 on D7 and D8 of the module"], ["a button for on and off", "SW1 between D9 and ground"], ["power from USB-C", "through the plug of U1"], ["goes together without soldering", "the module comes with its pins soldered on"]],
  case: [["a round pillar candle with a flame on top", "a pillar with wax drips and a flame"], ["the flame lights shine up into the flame", "the light chamber stands right under the flame"], ["the button can be pressed from outside", "the part button reaches down to SW1"], ["a USB-C plug goes in at the back", "the opening in the wall is in front of the plug"]],
};
/** What a request asks for: which step, and whether it wants a list, a comparison, code or a repair. */
export function asks(body) {
  const text = body.messages.flatMap(({ content }) => typeof content === "string" ? content : content.map((c) => c.text || "")).join("\n"), system = String(body.messages[0].content);
  const step = /electronics engineer|work of an engineer/.test(system) || /(?:File:|CODE,) circuit\.tsx/.test(text) ? "circuit" : /product designer|work of a designer/.test(system) || /(?:File:|CODE,) case\.js/.test(text) ? "case" : "program";
  return { step, kind: /You prepare the work of/.test(system) ? "list" : /You compare a finished design/.test(system) ? "compare" : /Send small diffs of/.test(text) ? "repair" : "code", text };
}
/** missing: a point of the circuit's list that the comparison does not find, for a result that is not as asked. */
export function candleAnswer(body, { missing, code = {} } = {}) {
  const { step, kind } = asks(body);
  if (kind === "list") return JSON.stringify({ asked: ASKED[step].map(([what]) => what), ...(step === "circuit" && { search: [] }) });
  if (kind === "compare") return JSON.stringify({ points: ASKED[step].map(([what, why], i) => ({ n: i + 1, state: what === missing ? "missing" : "there", why: what === missing ? "it is not on the board" : why })) });
  if (kind === "repair") return step === "circuit" && !missing && !code.circuit ? fenced("diff", `--- a/circuit.tsx\n+++ b/circuit.tsx\n@@ -1,1 +1,1 @@\n-${fault}\n+${line}`) : "DONE";
  if (code[step]) return fenced(step === "circuit" ? "tsx" : step === "case" ? "js" : "python", code[step]);
  return step === "circuit" ? fenced("tsx", missing ? circuit : circuit.replace(line, fault)) : step === "case" ? fenced("js", read(kit + "case.js")) : fenced("python", read("candle-code.py"));
}

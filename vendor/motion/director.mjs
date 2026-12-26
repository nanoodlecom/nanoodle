import { directorPlan } from "./plan.mjs";

const motionFile = "motion.json";
const editBrief = `Edit only motion.json, the plan for one 2D animation. Return a unified diff with headers --- a/motion.json and +++ b/motion.json. Quote removed lines exactly. Keep every key and leave every unrequested setting unchanged. Keep the file valid JSON. Never add code or links.`;

function motionBrief(target) {
  if (target === "particlemorph" || target === "inktransition") {
    const effect = target === "particlemorph"
      ? "Particle morph. scatter controls the spread of the particles, 0 to 150 percent."
      : "Ink transition. detail controls the roughness of the ink edge, 0 to 150 percent. direction is right, left, up, down or center (spread out from the center).";
    return editBrief + "\n\n" + effect + `
duration is the entire clip length in seconds, 1 to 30. playback is once (first image to last) or loop (there and back).
hold is the percentage of each pass to pause at EACH end, 0 to 40. seed is a whole number from 0 to 9999. Change seed only to request a new pattern. Keep numbers numeric. The artwork is supplied separately.`;
  }
  return editBrief + `

path is drift (sway and bank), orbit (clockwise), figure8, bounce (vertical), still or custom.
x and y set the center in percent across and down the frame, 0 to 100. size is 1 to 100 percent of the shorter side. Leave room around the subject.
travel is the distance from center in percent, 0 to 45. tilt is clockwise degrees, -360 to 360. cycles is 1 to 6 whole repeats per movie. trail is 0 to 8 whole afterimages.
effect selects particles behind the subject. Use none, fireflies (a twilight meadow), current (silk ribbons of light), stars (star trails), aurora (northern lights over a lake), petals (cherry blossoms), galaxy (spiral galaxy) or rain (neon rain over a city). Change it only when asked.
For custom, keep x, y and travel in the file. Movement comes from points, a list of 2 to 16 [timePercent, xPercent, yPercent] triples. Start time at 0 and increase it strictly below 100. The path returns to the first point at 100. Coordinates range from 0 to 100. For every other path, points must be [].`;
}

// Check the envelope before applying. A deleted extra file would be absent
// from the returned map. Only allow one file header followed by hunk rows.
function motionPatch(diff) {
  const lines = diff.trim().split(/\r?\n/);
  if (lines[0] === "diff --git a/motion.json b/motion.json") lines.shift();
  if (/^index [a-f0-9]+\.\.[a-f0-9]+(?: [0-7]+)?$/i.test(lines[0])) lines.shift();
  if (!/^--- (?:a\/)?motion\.json$/.test(lines.shift()) || !/^\+\+\+ (?:b\/)?motion\.json$/.test(lines.shift()) ||
      !lines[0]?.startsWith("@@") || lines.some(line => !/^(?:@@|[+-](?![+-])| |$|\\ No newline at end of file$)/.test(line))) {
    throw new Error("Motion director needs a diff for motion.json alone.");
  }
}

// A malformed graph or a passthrough text step must never send an inline file as a prompt.
export function checkDirection(prompt, model) {
  if (prompt !== undefined && (typeof prompt !== "string" || !prompt.trim())) throw new Error("Describe how the subject should move.");
  if (model !== undefined && (typeof model !== "string" || !model.trim())) throw new Error("Choose a chat model for Motion director.");
  // Join can concatenate a file directly to a word, with no intervening space.
  if ([prompt, model].some((v) => typeof v === "string" && /data:[^:,\s]*,|blob:/i.test(v)))
    throw new Error("Motion director takes text. Connect the picture to the animation step.");
}

/** One chat request through the host's normal billing and cancellation path.
 * Patchling applies the reply in memory. It never calls a repair model. */
export async function directMotion({ prompt, plan, target, model, chat, patchling, signal } = {}) {
  signal?.throwIfAborted();
  checkDirection(prompt ?? "", model ?? "");
  if (typeof chat !== "function" || !["buildEnvironment", "generateDiff", "smartapply"].every(k => typeof patchling?.[k] === "function"))
    throw new Error("Could not load Motion director. Reopen the app and try again.");
  const original = directorPlan(target, plan), before = JSON.stringify(original, null, 2);
  const files = { [motionFile]: before };
  const options = { model: model.trim(), apiKey: "host", signal };
  let called = false;
  const diff = await patchling.generateDiff(patchling.buildEnvironment(files), prompt.trim(), {
    ...options, prepend: motionBrief(target), temperature: 0,
    callLlm: async ({ messages }) => {
      signal?.throwIfAborted();
      if (called) throw new Error("Motion director can make only one request.");
      called = true;
      let content = await chat(messages, options.model, { temperature: 0, signal });
      if (typeof content !== "string" || content.length > 16384)
        throw new Error("Motion director needs a text reply of at most 16,384 characters. Try a smaller change.");
      // Some chat providers omit Markdown fences around a complete diff.
      if (/^(diff --git |--- )/.test(content.trimStart()) && !content.includes("```"))
        content = "```diff\n" + content.trim() + "\n```";
      return { choices: [{ message: { content } }] };
    },
  });
  signal?.throwIfAborted();
  if (!diff.trim()) throw new Error("Motion director returned no diff. Ask for a specific change.");
  motionPatch(diff);
  let result;
  try {
    result = await patchling.smartapply(diff, files, {
      ...options, anchoredContext: true,
      callLlmForApply: async () => { throw new Error("The diff does not fit."); },
    });
  } catch {
    signal?.throwIfAborted();
    throw new Error("Motion director could not apply this edit. Try a smaller change.");
  }
  signal?.throwIfAborted();
  if (Object.keys(result).length !== 1 || !Object.hasOwn(result, motionFile))
    throw new Error("Motion director must edit motion.json alone.");
  let changed;
  try { changed = JSON.parse(result[motionFile]); }
  catch { throw new Error("Motion director returned invalid JSON. Try a smaller change."); }
  // readPlan fills missing fields on manual inputs. A patch must never lose
  // an existing setting by silently replacing it with the default.
  if (!changed || Object.keys(original).some(k => !Object.hasOwn(changed, k)))
    throw new Error("Motion director removed a setting. Try a smaller change.");
  const after = JSON.stringify(directorPlan(target, changed), null, 2);
  // JSON.parse silently picks the last value of a repeated setting. In a
  // validated plan only the top-level key delimiters can contain a colon.
  if (result[motionFile].match(/:/g)?.length !== Object.keys(changed).length)
    throw new Error("Motion director repeated a setting. Try a smaller change.");
  if (after === before) throw new Error("The motion plan did not change. Ask for a specific change.");
  return after;
}

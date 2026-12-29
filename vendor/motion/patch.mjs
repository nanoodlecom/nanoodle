const motionFile = "motion.json";

// Check the envelope before applying. A deleted extra file would be absent
// from the returned map. Only allow one file header followed by hunk rows.
function motionPatch(diff, step) {
  const lines = diff.trim().split(/\r?\n/);
  if (lines[0] === "diff --git a/motion.json b/motion.json") lines.shift();
  if (/^index [a-f0-9]+\.\.[a-f0-9]+(?: [0-7]+)?$/i.test(lines[0])) lines.shift();
  if (!/^--- (?:a\/)?motion\.json$/.test(lines.shift()) || !/^\+\+\+ (?:b\/)?motion\.json$/.test(lines.shift()) ||
      !lines[0]?.startsWith("@@") || lines.some(line => !/^(?:@@|[+-](?![+-])| |$|\\ No newline at end of file$)/.test(line))) {
    throw new Error(`${step} needs a diff for motion.json alone.`);
  }
}

/** One in-memory edit for Motion director or Animated. Only the host may send a request.
 * Reject a bad patch locally. A caller can then decide whether to ask for a new edit. */
export async function patchMotionFile({ step, before, prompt, instructions, model, chat, patchling, signal, images, limit = 16384 }) {
  signal?.throwIfAborted();
  if (typeof chat !== "function" || !["buildEnvironment", "generateDiff", "smartapply"].every(k => typeof patchling?.[k] === "function"))
    throw new Error(`Could not load ${step}. Reopen the app and try again.`);
  const files = { [motionFile]: before };
  const options = { model: model.trim(), apiKey: "host", signal };
  let called = false;
  const diff = await patchling.generateDiff(patchling.buildEnvironment(files), prompt.trim(), {
    ...options, prepend: instructions, images, temperature: 0,
    callLlm: async ({ messages }) => {
      signal?.throwIfAborted();
      if (called) throw new Error(`${step} can make only one request.`);
      called = true;
      let content = await chat(messages, options.model, { temperature: 0, signal });
      if (typeof content !== "string" || content.length > limit)
        throw new Error(`${step} needs a text reply of at most ${limit.toLocaleString("en-US")} characters. Try a smaller change.`);
      // Some chat providers omit Markdown fences around a complete diff.
      if (/^(diff --git |--- )/.test(content.trimStart()) && !content.includes("```"))
        content = "```diff\n" + content.trim() + "\n```";
      return { choices: [{ message: { content } }] };
    },
  });
  signal?.throwIfAborted();
  if (!diff.trim()) throw new Error(`${step} returned no diff. Ask for a specific change.`);
  motionPatch(diff, step);
  let result;
  try {
    result = await patchling.smartapply(diff, files, {
      ...options, anchoredContext: true,
      callLlmForApply: async () => { throw new Error("The diff does not fit."); },
    });
  } catch {
    signal?.throwIfAborted();
    throw new Error(`${step} could not apply this edit. Try a smaller change.`);
  }
  signal?.throwIfAborted();
  if (Object.keys(result).length !== 1 || !Object.hasOwn(result, motionFile))
    throw new Error(`${step} must edit motion.json alone.`);
  return result[motionFile];
}

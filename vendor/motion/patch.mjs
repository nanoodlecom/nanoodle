// Check the envelope before applying. A deleted extra file would be absent
// from the returned map. Only allow one file header followed by hunk rows.
function checkPatch(diff, step, file) {
  const lines = diff.trim().split(/\r?\n/);
  if (lines[0] === "diff --git a/" + file + " b/" + file) lines.shift();
  if (/^index [a-f0-9]+\.\.[a-f0-9]+(?: [0-7]+)?$/i.test(lines[0])) lines.shift();
  if (!["--- " + file, "--- a/" + file].includes(lines.shift()) || !["+++ " + file, "+++ b/" + file].includes(lines.shift()) ||
      !lines[0]?.startsWith("@@") || lines.some(line => !/^(?:@@|[+-](?![+-])| |$|\\ No newline at end of file$)/.test(line))) {
    throw new Error(`${step} needs a diff for ${file} alone.`);
  }
}

/** One in-memory edit for a director, a face fit or an animation. Only the host may send a request.
 * Reject a bad patch locally. A caller can then decide whether to ask for a new edit. */
export async function patchMotionFile({ step, before, prompt, instructions, model, chat, patchling, signal, images, limit = 16384, design = false }) {
  const file = design ? "design.json" : "motion.json";
  signal?.throwIfAborted();
  if (typeof chat !== "function" || !["buildEnvironment", "generateDiff", "smartapply"].every(k => typeof patchling?.[k] === "function"))
    throw new Error(`Could not load ${step}. Reopen the app and try again.`);
  const files = { [file]: before };
  const options = { model: model.trim(), apiKey: "host", signal };
  let called = false, closed = false;
  const diff = await patchling.generateDiff(patchling.buildEnvironment(files), prompt.trim(), {
    ...options, prepend: instructions, images, temperature: 0,
    callLlm: async ({ messages }) => {
      signal?.throwIfAborted();
      if (called) throw new Error(`${step} can make only one request.`);
      called = true;
      let content = await chat(messages, options.model, { temperature: 0, signal });
      if (typeof content !== "string" || content.length > limit)
        throw new Error(`${step} needs a text reply of at most ${limit.toLocaleString("en-US")} characters. Try a smaller change.`);
      closed = /\n\s*```\s*$/m.test(content.split(/^\s*```\s*diff\s*$/m).at(-1));
      // Some chat providers omit Markdown fences around a complete diff.
      if (/^(diff --git |--- )/.test(content.trimStart()) && !content.includes("```"))
        content = "```diff\n" + content.trim() + "\n```";
      return { choices: [{ message: { content } }] };
    },
  });
  signal?.throwIfAborted();
  if (!diff.trim()) throw new Error(`${step} returned no diff. Ask for a specific change.`);
  checkPatch(diff, step, file);
  let result;
  try {
    // Without its fence, a diff with a wrong line count looks as if the end of the answer had cut it off.
    result = await patchling.smartapply(closed ? "```diff\n" + diff.replace(/\n$/, "") + "\n```" : diff, files, {
      ...options, anchoredContext: true,
      callLlmForApply: async () => { throw new Error("The diff does not fit."); },
    });
  } catch {
    signal?.throwIfAborted();
    throw new Error(`${step} could not apply this edit. Try a smaller change.`);
  }
  signal?.throwIfAborted();
  if (Object.keys(result).length !== 1 || !Object.hasOwn(result, file))
    throw new Error(`${step} must edit ${file} alone.`);
  return result[file];
}

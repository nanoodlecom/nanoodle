import contract from './parity/prompts.js';

export const { diffToolPrompt, applySystemPrompt, applyRegionPrompt, applyReminder } = contract;

/**
 * Repeat the system instructions for the listed model families and their variants.
 * @param {string | undefined} model
 * @param {string} systemPrompt
 * @param {string} userPrompt
 * @returns {string}
 */
export function modelUserPrompt(model, systemPrompt, userPrompt) {
  const repeat = contract.modelCapabilities.repeatSystemInUser.some(
    (family) => model === family || model?.startsWith(family + '-'),
  );
  return repeat ? systemPrompt + '\n' + userPrompt : userPrompt;
}

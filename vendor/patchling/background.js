import { throwIfAborted, waitForRetry } from './async.js';

const URL = 'https://api.openai.com/v1/responses';
const windows = { soonest: 0, '2h': 7200000, '8h': 28800000 };

function input(content) {
  if (typeof content === 'string') return content;
  return content.map(part => {
    if (part.type === 'text') return { type: 'input_text', text: part.text };
    if (part.type === 'image_url') return { type: 'input_image', image_url: part.image_url.url };
    throw new TypeError('Unsupported diff input for OpenAI Responses.');
  });
}

function complete(data) {
  const invalid = () => { throw new Error('No complete assistant proposal in the OpenAI response.'); };
  if (data.status !== 'completed' || data.error || data.incomplete_details || !Array.isArray(data.output)) invalid();
  let text = '';
  for (const item of data.output) {
    if (item?.type === 'reasoning') continue;
    if (item?.type !== 'message' || item.role !== 'assistant' || item.status !== 'completed'
        || ![null, undefined, 'commentary', 'final_answer'].includes(item.phase)
        || !Array.isArray(item.content)) invalid();
    for (const part of item.content) {
      if (part?.type !== 'output_text' || typeof part.text !== 'string') invalid();
      if (item.phase !== 'commentary') text += part.text;
    }
  }
  if (!text.trim()) invalid();
  return { choices: [{ finish_reason: 'stop', message: { content: text } }], usage: data.usage };
}

function validId(id) {
  return typeof id === 'string' && /^resp_[a-zA-Z0-9_-]{1,240}$/.test(id);
}

async function request({ body, responseId, onAccepted }, key, signal, queuedMs) {
  const headers = { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
  let id = responseId;
  let delay = 2000;
  // Only the first iteration can submit. A failed or interrupted POST can
  // still be billable. Retry transient errors only on reads of the same ID.
  for (;;) {
    throwIfAborted(signal);
    let response, data;
    try {
      response = await fetch(id ? `${URL}/${id}` : URL, {
        method: id ? 'GET' : 'POST', headers, redirect: 'manual',
        signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
        ...(id ? {} : { body: JSON.stringify(body) }),
      });
      if (response.ok) data = await response.json();
    } catch (error) {
      throwIfAborted(signal);
      if (!id) throw new Error('Could not confirm submission to OpenAI. A paid proposal may still be running.');
      if (error instanceof SyntaxError) throw new Error('Invalid JSON from OpenAI Responses.');
      response = null;
    }
    if (!response || !response.ok) {
      const status = response?.status;
      const retry = response?.headers.get('retry-after');
      await response?.body?.cancel().catch(() => {});
      if (!id || (response && status !== 408 && status !== 429 && status < 500)) {
        throw new Error(`OpenAI Responses returned HTTP ${status}.`);
      }
      if (/^\d{1,6}$/.test(retry)) delay = Math.max(delay, Number(retry) * 1000);
    } else {
      if (!validId(data?.id) || (id && data.id !== id)) throw new Error('Invalid OpenAI response or changed ID.');
      if (!id && onAccepted) await onAccepted(data.id);
      id = data.id;
      if (!['queued', 'in_progress'].includes(data.status)) return complete(data);
      delay = Math.min(delay, data.status === 'queued' ? queuedMs : 10000);
    }
    await waitForRetry(delay, signal);
    delay = Math.min(queuedMs, delay * 1.5);
  }
}

function timing({ completionWindow = 'soonest', timeoutMs = undefined }) {
  if (typeof completionWindow !== 'string' || !Object.prototype.hasOwnProperty.call(windows, completionWindow)) {
    throw new TypeError('Expected completionWindow to be soonest, 2h or 8h.');
  }
  const timeout = timeoutMs ?? windows[completionWindow] + 1800000;
  if (!Number.isSafeInteger(timeout) || timeout <= 0 || timeout > 2147483647) {
    throw new RangeError('timeoutMs must be an integer from 1 to 2147483647.');
  }
  return { completionWindow, timeout, deferred: completionWindow !== 'soonest' };
}

async function wait(job, key, signal, { timeout, deferred }) {
  const deadline = AbortSignal.timeout(timeout);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  try {
    return await request(job, key, stop, deferred ? 60000 : 10000);
  } catch (error) {
    if (deadline.aborted) throw new Error('Timed out waiting for OpenAI. A paid proposal may still be running.');
    throw error;
  }
}

/**
 * Retrieve an existing job on the direct endpoint. There is no submission body.
 * @param {string} responseId
 * @param {Parameters<typeof import('./gptdiff.js').reconnectOpenAIDiff>[1]} opts
 */
export function retrieveBackground(responseId, opts) {
  if (!validId(responseId)) throw new TypeError('Invalid OpenAI response ID.');
  if (opts.baseUrl !== 'https://api.openai.com/v1' || !opts.apiKey?.trim()) {
    throw new Error('Retrieval requires direct OpenAI credentials. Use openAIOptions().');
  }
  return wait({ responseId, body: undefined }, opts.apiKey, opts.signal, timing(opts));
}

/**
 * Only generateDiff opts into this transport. filterRelevant and smartapply
 * cannot inherit a delayed job through a shared callLlm.
 * @param {Parameters<typeof import('./gptdiff.js').generateDiff>[2]} opts
 * @returns {Function}
 */
export function backgroundClient(opts) {
  if (opts.baseUrl !== 'https://api.openai.com/v1' || !opts.apiKey?.trim() || !opts.model?.trim()) {
    throw new Error('Background proposals require direct OpenAI credentials and a model. Use openAIOptions().');
  }
  if (opts.callLlm || opts.onToken) throw new TypeError('Background proposals cannot use callLlm or onToken.');
  if (typeof opts.openAIBackground !== 'object' || Array.isArray(opts.openAIBackground)) {
    throw new TypeError('Expected an openAIBackground options object.');
  }
  const { onAccepted } = opts.openAIBackground;
  if (onAccepted != null && typeof onAccepted !== 'function') throw new TypeError('Expected an onAccepted function.');
  const config = timing(opts.openAIBackground);
  const { completionWindow, deferred } = config;
  return async ({ apiKey, model, messages, maxTokens, temperature, reasoningEffort, signal }) => {
    const body = {
      model, background: true, store: false, instructions: messages[0].content,
      input: [{ role: 'user', content: input(messages[1].content) }],
      ...(maxTokens != null ? { max_output_tokens: maxTokens } : {}),
      ...(reasoningEffort ? { reasoning: { effort: reasoningEffort } } : {}),
      ...(temperature != null && temperature !== 1 && !/^gpt-6(?:[.-]|$)/.test(model) ? { temperature } : {}),
      ...(deferred ? { service_tier: 'default', background_options: { completion_window: completionWindow } } : {}),
    };
    return wait({ body, onAccepted, responseId: undefined }, apiKey, signal, config);
  };
}

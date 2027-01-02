/**
 * LLM completion client for Patchling.
 *
 * Speaks the OpenAI-compatible chat-completions protocol (used by NanoGPT)
 * over `fetch`, so it runs unchanged in the browser and in Node 18+. An
 * Anthropic branch is included for parity with the Python implementation.
 */

import { throwIfAborted, waitForRetry, withSignal } from './async.js';
import { getEnv, DEFAULT_BASE_URL } from './env.js';

/**
 * Opt into direct OpenAI for one operation. Keep the returned secret on the server.
 * @param {object} [opts]
 * @param {string} [opts.apiKey] Defaults to OPENAI_API_KEY
 * @param {string} [opts.model] Defaults to gpt-6-luna
 * @param {string} [opts.reasoningEffort] Independent effort for this operation
 */
export function openAIOptions({ apiKey = getEnv('OPENAI_API_KEY'), model = 'gpt-6-luna', reasoningEffort } = {}) {
  if (!apiKey?.trim()) throw new Error('Set OPENAI_API_KEY or pass apiKey for direct OpenAI requests.');
  if (!model.trim()) throw new Error('Expected an OpenAI model ID.');
  return {
    apiKey: apiKey.trim(), baseUrl: 'https://api.openai.com/v1', model: model.trim(),
    ...(reasoningEffort != null ? { reasoningEffort } : {}),
  };
}

/**
 * Normalize a base URL so it has no trailing slash, then append `path`.
 */
function joinUrl(baseUrl, path) {
  const base = baseUrl.replace(/\/+$/, '');
  return `${base}${path}`;
}

/** Recognize the direct endpoint without rerouting proxy paths or other hosts.
 * @param {string} baseUrl
 */
export function usesAnthropicMessages(baseUrl) {
  return hasOrigin(baseUrl, 'https://api.anthropic.com');
}

/** @param {string} baseUrl @param {string} origin */
function hasOrigin(baseUrl, origin) {
  try {
    return new URL(baseUrl).origin === origin;
  } catch {
    // Relative OpenAI-compatible URLs are resolved by the browser.
    return false;
  }
}

/**
 * @param {string} baseUrl
 * @returns {string}
 */
function domainForUrl(baseUrl) {
  try {
    return new URL(baseUrl).host || baseUrl;
  } catch {
    return baseUrl;
  }
}

/**
 * Convert an OpenAI-style message (possibly with image_url blocks) to the
 * Anthropic content-block shape.
 */
function convertOpenAiMessageToAnthropic(message) {
  if (!Array.isArray(message.content)) return message;
  const converted = [];
  for (const block of message.content) {
    if (!block || typeof block !== 'object') continue;
    if (block.type === 'text') {
      converted.push({ type: 'text', text: block.text || '' });
    } else if (block.type === 'image_url') {
      const url = block.image_url?.url || '';
      if (url.startsWith('data:') && url.includes(';base64,')) {
        const [header, data] = url.split(',', 2);
        const mediaType = header.split(':', 2)[1].split(';', 1)[0];
        converted.push({
          type: 'image',
          source: { type: 'base64', media_type: mediaType, data },
        });
      }
    } else {
      converted.push(block);
    }
  }
  return { ...message, content: converted };
}

/**
 * Consume an OpenAI-compatible SSE stream (`stream: true`) from a fetch
 * Response, invoking `onToken(text)` for every content delta.
 *
 * Handles `data:` events split across network chunks, multi-line `data:`
 * events (lines are joined with `\n` per the SSE spec), and the terminal
 * `data: [DONE]` sentinel. Accumulates the full content and the final
 * `usage` object (requested via `stream_options: { include_usage: true }`)
 * and returns the same shape as a non-streaming chat completion.
 *
 * @param {Response} resp
 * @param {(text: string) => void} onToken
 * @param {AbortSignal} [signal]
 * @returns {Promise<{choices: Array<{message: {content: string}}>, usage: object}>}
 */
async function consumeSseStream(resp, onToken, signal) {
  if (!resp.body || typeof resp.body.getReader !== 'function') {
    throw new Error('Streaming requested but the response body is not a readable stream.');
  }
  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let content = '';
  let sawText = false;
  let usage = null;
  let dataLines = [];
  let endedWithCR = false;
  let finishReason = null;

  // Dispatch one SSE event; returns true when the [DONE] sentinel is seen.
  const dispatch = () => {
    if (!dataLines.length) return false;
    const payload = dataLines.join('\n');
    dataLines = [];
    if (payload.trim() === '[DONE]') return true;
    let json;
    try {
      json = JSON.parse(payload);
    } catch {
      if (!payload.trim()) return false;
      throw incompleteCompletion('Invalid JSON data in LLM stream.');
    }
    if (json.error) {
      throw new Error(`LLM API error (stream): ${JSON.stringify(json.error)}`);
    }
    const reason = json.choices?.[0]?.finish_reason;
    const delta = json.choices?.[0]?.delta;
    rejectIncompleteReason(reason, delta);
    const text = delta?.content;
    if (typeof text === 'string') sawText = true;
    if (text != null && typeof text !== 'string') throw incompleteCompletion('Invalid text in LLM stream.');
    if (finishReason != null && text) throw incompleteCompletion('Received content after the final choice.');
    if (reason != null) finishReason = reason;
    if (typeof text === 'string' && text.length) {
      content += text;
      onToken(text);
      throwIfAborted(signal);
    }
    if (json.usage) usage = json.usage;
    return false;
  };

  // Process one line; returns true when the stream is logically finished.
  const handleLine = (line) => {
    if (line === '') return dispatch(); // blank line terminates an event
    if (line.startsWith('data:')) {
      dataLines.push(line.startsWith('data: ') ? line.slice(6) : line.slice(5));
    }
    // `event:`, `id:` and `:` comment lines are ignored.
    return false;
  };

  let closed = false;
  const closeReader = () => {
    if (closed) return;
    closed = true;
    // Also clean up after [DONE], a provider error, an abort, or a throwing
    // onToken callback. Transport cancellation must not delay the result/error.
    try { if (typeof reader.cancel === 'function') Promise.resolve(reader.cancel()).catch(() => {}); } catch { /* preserve the original result/error */ }
    try { if (typeof reader.releaseLock === 'function') reader.releaseLock(); } catch { /* already released */ }
  };
  signal?.addEventListener('abort', closeReader, { once: true });

  let finished = false;
  try {
    throwIfAborted(signal);
    while (!finished) {
      const { value, done } = await reader.read();
      throwIfAborted(signal);
      if (done) break;
      let chunk = decoder.decode(value, { stream: true });
      if (!chunk) continue;
      // A CR ends the line immediately. Consume its optional LF even across reads.
      if (endedWithCR && chunk.startsWith('\n')) chunk = chunk.slice(1);
      endedWithCR = chunk.endsWith('\r');
      buffer += chunk.replace(/\r\n?/g, '\n');
      let idx;
      while ((idx = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (handleLine(line)) {
          finished = true;
          break;
        }
      }
    }
    // A final event need not have a trailing blank line. EOF by itself is
    // not successful completion: a proxy can close after a usable diff prefix.
    buffer += decoder.decode();
    if (!finished && buffer) finished = handleLine(buffer);
    if (!finished) finished = dispatch();
    if (!finished && finishReason !== 'stop') {
      throw incompleteCompletion('LLM stream ended before a terminal completion event.');
    }
    if (!sawText) throw incompleteCompletion('The model stream returned no assistant text.');
    return { choices: [{ message: { content } }], usage };
  } catch (err) {
    throwIfAborted(signal);
    throw err;
  } finally {
    signal?.removeEventListener('abort', closeReader);
    closeReader();
  }
}

function incompleteCompletion(message) {
  const error = new Error(message);
  error.name = 'IncompleteCompletionError';
  return error;
}

/**
 * @param {unknown} reason
 * @param {{ tool_calls?: unknown[], function_call?: unknown, refusal?: unknown }} [part]
 */
export function rejectIncompleteReason(reason, part) {
  if (part?.tool_calls?.length || part?.function_call || part?.refusal) {
    throw incompleteCompletion('The model returned a tool call or refusal instead of a complete text response.');
  }
  if (reason === 'length' || reason === 'max_tokens') {
    throw incompleteCompletion(`The reply hit the output limit (${reason}). Try a smaller edit or increase the token limit.`);
  }
  if (typeof reason === 'string' && ['content_filter', 'refusal', 'error', 'cancelled', 'canceled', 'tool_calls', 'function_call'].includes(reason)) {
    throw incompleteCompletion(`LLM completion was incomplete (finish_reason: ${reason}).`);
  }
}

/**
 * Call a chat-completions endpoint.
 *
 * @param {object} opts
 * @param {string} [opts.apiKey] `PATCHLING_LLM_API_KEY` when omitted, unless `fetchImpl` is set
 * @param {string} [opts.baseUrl]
 * @param {string} opts.model
 * @param {Array<object>} opts.messages
 * @param {number} [opts.maxTokens]
 * @param {number} [opts.temperature]
 * @param {number} [opts.budgetTokens] Anthropic extended-thinking budget
 * @param {string | null} [opts.reasoningEffort] OpenAI-compatible `reasoning_effort`
 *   (for example `none`, `low` or `xhigh`, depending on the model). Omitted when empty.
 * @param {(text: string) => void} [opts.onToken] when provided, the request is
 *   made with `stream: true` and this is called once per content delta as
 *   tokens arrive. The resolved value keeps the exact non-streaming shape
 *   (`{ choices: [{ message: { content } }], usage }`), so callers work
 *   unchanged. Ignored on the Anthropic branch (which stays non-streaming).
 * @param {AbortSignal} [opts.signal] cancels the request, stream, and retry waits
 * @param {typeof fetch} [opts.fetchImpl] override for testing
 * @param {number} [opts.maxRetries] retries on transient 429/5xx (default 3)
 * @param {number} [opts.retryBaseMs] base backoff in ms (default 1500, exponential, capped 30s)
 * @returns {Promise<{choices: Array<{message: {content: string}}>, usage: object}>}
 */
export async function callLlm({
  apiKey,
  baseUrl,
  model,
  messages,
  maxTokens = null,
  temperature = 1.0,
  budgetTokens = null,
  reasoningEffort = null,
  onToken = null,
  signal,
  fetchImpl,
  maxRetries = 3,
  retryBaseMs = 1500,
}) {
  throwIfAborted(signal);
  // A custom transport gets no key from the environment.
  apiKey = (fetchImpl ? apiKey : resolveApiKey(apiKey))?.trim();
  if (!apiKey && !fetchImpl) {
    throw new Error('Set PATCHLING_LLM_API_KEY or pass apiKey before sending a model request.');
  }
  const doFetch = fetchImpl || (typeof fetch !== 'undefined' ? fetch : null);
  if (!doFetch) {
    throw new Error('No fetch implementation available. Pass opts.fetchImpl in this environment.');
  }
  const url = baseUrl || DEFAULT_BASE_URL;

  async function post(endpoint, headers, body) {
    for (let attempt = 0; ; attempt++) {
      const resp = await withSignal(signal, () => doFetch(endpoint, { method: 'POST', signal, headers, body }));
      const transient = resp.status === 429 || (resp.status >= 500 && resp.status < 600);
      if (resp.ok || !transient || attempt >= maxRetries) return resp;
      // Release the previous response before scheduling the next attempt.
      // A slow transport cancellation must not hold the retry or an abort.
      resp.body?.cancel?.()?.catch(() => {});
      const retryAfter = resp.headers.get?.('retry-after');
      const seconds = retryAfter?.trim() ? Number(retryAfter) : NaN;
      const waitMs = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : retryBaseMs * 2 ** attempt;
      await waitForRetry(Math.min(waitMs, 30_000), signal);
    }
  }

  if (usesAnthropicMessages(url)) {
    const anthropicUrl = 'https://api.anthropic.com/v1/messages';
    let systemMessage = null;
    const filtered = [];
    for (const m of messages) {
      if (m.role === 'system') systemMessage = m.content;
      else filtered.push(convertOpenAiMessageToAnthropic(m));
    }
    // Anthropic's API requires max_tokens, so fall back to a generous default
    // only on this path; callers can still pass an explicit cap.
    const data = { model, messages: filtered, max_tokens: maxTokens ?? 32000, temperature };
    if (systemMessage) data.system = systemMessage;
    if (budgetTokens) {
      data.temperature = 1;
      data.thinking = { budget_tokens: budgetTokens, type: 'enabled' };
    }
    const resp = await post(anthropicUrl, {
      ...(apiKey ? { 'x-api-key': apiKey } : {}),
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
    }, JSON.stringify(data));
    if (!resp.ok) {
      const body = await withSignal(signal, () => resp.text().catch(() => ''));
      throw Object.assign(new Error(`Anthropic request failed (${resp.status}): ${body}`), { status: resp.status });
    }
    const responseData = await withSignal(signal, () => resp.json());
    if (responseData.error) {
      throw new Error(`Error from Anthropic API: ${JSON.stringify(responseData)}`);
    }
    const reason = responseData.stop_reason;
    if (['max_tokens', 'model_context_window_exceeded', 'pause_turn', 'refusal', 'tool_use'].includes(reason)) {
      throw incompleteCompletion(`LLM completion was incomplete (stop_reason: ${reason}).`);
    }
    if (!Array.isArray(responseData.content)) throw new Error('Anthropic returned no content blocks.');
    const thinkingItems = responseData.content.filter((c) => c.type === 'thinking').map((c) => c.thinking);
    const textItems = responseData.content.filter((c) => c.type === 'text').map((c) => c.text);
    if (!textItems.length) throw new Error("No 'text' type found in response content");
    let messageContent = textItems.join('');
    if (thinkingItems.length) {
      messageContent = `<think>${thinkingItems.join('')}</think>\n${messageContent}`;
    }
    const inputTokens = responseData.usage?.input_tokens ?? 0;
    const outputTokens = responseData.usage?.output_tokens ?? 0;
    return {
      choices: [{ message: { content: messageContent } }],
      usage: {
        prompt_tokens: inputTokens,
        completion_tokens: outputTokens,
        total_tokens: inputTokens + outputTokens,
      },
    };
  }

  // OpenAI-compatible (NanoGPT) path, with backoff on transient errors.
  const endpoint = joinUrl(url, '/chat/completions');
  // GPT-6 on OpenAI's own endpoint takes a completion budget including
  // reasoning. Proxies keep their existing OpenAI-compatible parameters.
  const gpt6 = /^gpt-6(?:[.-]|$)/.test(model) && hasOrigin(url, 'https://api.openai.com');
  if (reasoningEffort != null && typeof reasoningEffort !== 'string') {
    throw new TypeError('reasoningEffort must be a string or null');
  }
  const cap = gpt6 ? 'max_completion_tokens' : 'max_tokens';
  const requestBody = JSON.stringify({
    model,
    messages,
    ...(!gpt6 ? { temperature } : {}),
    ...(maxTokens ? { [cap]: maxTokens } : {}),
    ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
    // Streaming: ask for SSE deltas plus a final usage chunk.
    ...(onToken ? { stream: true, stream_options: { include_usage: true } } : {}),
  });
  const resp = await post(endpoint, {
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    'Content-Type': 'application/json',
  }, requestBody);
  if (!resp.ok) {
    const body = await withSignal(signal, () => resp.text().catch(() => ''));
    throw Object.assign(new Error(`LLM request failed (${resp.status}) from ${domainForUrl(url)}: ${body}`), { status: resp.status });
  }
  if (onToken) {
    // Retry/backoff above covered the initial request; an error mid-stream
    // (after tokens have flowed) simply propagates to the caller.
    return consumeSseStream(resp, onToken, signal);
  }
  const json = await withSignal(signal, () => resp.json());
  if (json.error) {
    throw new Error(`LLM API error from ${domainForUrl(url)}: ${JSON.stringify(json.error)}`);
  }
  rejectIncompleteReason(json.choices?.[0]?.finish_reason, json.choices?.[0]?.message);
  return json;
}

/**
 * Resolve the effective API key, preferring an explicit override then the
 * PATCHLING_LLM_API_KEY environment variable.
 * @param {string} [apiKey]
 * @returns {string | undefined}
 */
export function resolveApiKey(apiKey) {
  return apiKey ?? getEnv('PATCHLING_LLM_API_KEY');
}

/**
 * Resolve the effective base URL, preferring an explicit override then the
 * PATCHLING_LLM_BASE_URL environment variable, then the NanoGPT default.
 * @param {string} [baseUrl]
 * @returns {string}
 */
export function resolveBaseUrl(baseUrl) {
  return baseUrl || getEnv('PATCHLING_LLM_BASE_URL', DEFAULT_BASE_URL) || DEFAULT_BASE_URL;
}

export { domainForUrl };

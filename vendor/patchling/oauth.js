/**
 * "Sign in with NanoGPT" — OAuth 2.0 Authorization Code flow with PKCE (S256).
 *
 * Reference: https://nano-gpt.com/blog/sign-in-with-nanogpt-oauth-pkce
 *
 * Endpoints:
 *   register : POST https://nano-gpt.com/oauth/register
 *   authorize: GET  https://nano-gpt.com/oauth/authorize
 *   token    : POST https://nano-gpt.com/oauth/token
 *
 * The low-level functions are environment-agnostic. The high-level
 * `beginSignIn` / `completeSignIn` helpers drive the browser redirect flow and
 * stash the returned access token as the PATCHLING_LLM_API_KEY override so the
 * rest of gptdiff-js can use it transparently.
 */

import { getEnv, keyRevision, setEnv } from './env.js';

export const NANOGPT_ORIGIN = 'https://nano-gpt.com';
export const REGISTER_URL = `${NANOGPT_ORIGIN}/oauth/register`;
export const AUTHORIZE_URL = `${NANOGPT_ORIGIN}/oauth/authorize`;
export const TOKEN_URL = `${NANOGPT_ORIGIN}/oauth/token`;
export const DEFAULT_SCOPE = 'api.use models.read';

const STORAGE_KEY = 'gptdiff_oauth_pkce';
let signInAttempt = 0;

function getCrypto() {
  const c = typeof globalThis !== 'undefined' ? globalThis.crypto : undefined;
  if (!c || !c.subtle) {
    throw new Error('Web Crypto (crypto.subtle) is required for PKCE but is unavailable.');
  }
  return c;
}

/**
 * Base64url-encode an ArrayBuffer or Uint8Array (no padding).
 * @param {ArrayBuffer | Uint8Array} buffer
 * @returns {string}
 */
export function base64UrlEncode(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  const b64 = typeof btoa !== 'undefined'
    ? btoa(binary)
    : Buffer.from(bytes).toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Generate a high-entropy PKCE code verifier (base64url, 43+ chars). */
export function generateCodeVerifier(byteLength = 64) {
  const random = new Uint8Array(byteLength);
  getCrypto().getRandomValues(random);
  return base64UrlEncode(random);
}

/**
 * Compute the S256 code challenge for a verifier.
 * @param {string} verifier
 * @returns {Promise<string>}
 */
export async function generateCodeChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const digest = await getCrypto().subtle.digest('SHA-256', data);
  return base64UrlEncode(digest);
}

/** Generate a random CSRF `state` value. */
export function generateState(byteLength = 16) {
  const random = new Uint8Array(byteLength);
  getCrypto().getRandomValues(random);
  return base64UrlEncode(random);
}

/** Generate a complete PKCE pair: `{ verifier, challenge }`. */
export async function generatePkce() {
  const verifier = generateCodeVerifier();
  const challenge = await generateCodeChallenge(verifier);
  return { verifier, challenge };
}

/**
 * Dynamically register a public client with NanoGPT.
 * @param {object} [opts]
 * @param {string} [opts.clientName]
 * @param {string} [opts.redirectUri]
 * @param {typeof fetch} [opts.fetchImpl]
 * @returns {Promise<{ client_id: string, [k: string]: any }>}
 */
export async function registerClient({ clientName, redirectUri, fetchImpl } = {}) {
  const doFetch = fetchImpl || fetch;
  const resp = await doFetch(REGISTER_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: clientName,
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  });
  if (!resp.ok) {
    throw new Error(`Client registration failed (HTTP ${resp.status}). Try again or paste a key.`);
  }
  const registration = await resp.json();
  if (typeof registration?.client_id !== 'string' || !registration.client_id.trim()) {
    throw new Error('NanoGPT returned no client ID. Try registering again.');
  }
  return registration;
}

/**
 * Build the authorization URL the user's browser should be sent to.
 * @param {object} opts
 * @param {string} opts.clientId
 * @param {string} opts.redirectUri
 * @param {string} [opts.scope]
 * @param {string} opts.state
 * @param {string} opts.codeChallenge
 * @returns {string}
 */
export function buildAuthorizeUrl({
  clientId,
  redirectUri,
  scope = DEFAULT_SCOPE,
  state,
  codeChallenge,
}) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  });
  return `${AUTHORIZE_URL}?${params.toString()}`;
}

/**
 * Exchange an authorization code for an access token.
 * @param {object} opts
 * @param {string} opts.clientId
 * @param {string} opts.redirectUri
 * @param {string} opts.code
 * @param {string} opts.codeVerifier
 * @param {typeof fetch} [opts.fetchImpl]
 * @returns {Promise<{ access_token: string, token_type: string, scope: string }>}
 */
export async function exchangeCodeForToken({
  clientId,
  redirectUri,
  code,
  codeVerifier,
  fetchImpl,
}) {
  const doFetch = fetchImpl || fetch;
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId,
    redirect_uri: redirectUri,
    code,
    code_verifier: codeVerifier,
  });
  const resp = await doFetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!resp.ok) {
    throw new Error(`Token exchange failed (HTTP ${resp.status}). Start sign-in again.`);
  }
  return resp.json();
}

/* -------------------------------------------------------------------------- */
/* High-level browser redirect flow                                            */
/* -------------------------------------------------------------------------- */

function requireBrowser() {
  if (typeof window === 'undefined' || !window.location) {
    throw new Error('beginSignIn/completeSignIn require a browser environment.');
  }
}

const storageHelp = 'Browser sign-in needs session storage. Allow it or paste a key for this tab.';

/**
 * Start the sign-in redirect. Stores the PKCE verifier, state, client_id and
 * redirect_uri in sessionStorage and navigates the browser to NanoGPT.
 *
 * @param {object} opts
 * @param {string} [opts.clientId]  a pre-registered NanoGPT client_id (ngpt_...)
 * @param {string} [opts.redirectUri] defaults to the current page URL
 * @param {string} [opts.scope]
 * @param {boolean} [opts.redirect=true] navigate automatically
 * @returns {Promise<string>} the authorization URL
 */
export async function beginSignIn({
  clientId,
  redirectUri,
  scope = DEFAULT_SCOPE,
  redirect = true,
} = {}) {
  requireBrowser();
  if (!clientId) throw new Error('beginSignIn requires a clientId.');
  const attempt = ++signInAttempt;
  const finalRedirect = redirectUri || window.location.origin + window.location.pathname;
  const { verifier, challenge } = await generatePkce();
  if (attempt !== signInAttempt) throw new Error('A newer sign-in has started.');
  const state = generateState();
  try {
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ verifier, state, clientId, redirectUri: finalRedirect, hash: window.location.hash }),
    );
  } catch { throw new Error(storageHelp); }
  const authUrl = buildAuthorizeUrl({
    clientId,
    redirectUri: finalRedirect,
    scope,
    state,
    codeChallenge: challenge,
  });
  if (redirect) window.location.assign(authUrl);
  return authUrl;
}

/**
 * Complete the sign-in after NanoGPT redirects back with `?code=...&state=...`.
 * Validates state, exchanges the code, registers the access token as the
 * PATCHLING_LLM_API_KEY override, and removes callback parameters from the URL.
 * Declined, expired or incomplete callbacks throw and preserve any existing key.
 *
 * @param {object} [opts]
 * @param {string} [opts.search] query string to parse (defaults to window.location.search)
 * @param {typeof fetch} [opts.fetchImpl]
 * @returns {Promise<string | null>} the access token, or null if no code present
 */
export async function completeSignIn({ search, fetchImpl } = {}) {
  requireBrowser();
  const params = new URLSearchParams(search ?? window.location.search);
  const code = params.get('code');
  const error = params.get('error');
  if (!params.has('code') && !params.has('error')) return null;

  let stored;
  let storageBlocked = false;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    try { stored = raw && JSON.parse(raw); } catch { window.sessionStorage.removeItem(STORAGE_KEY); }
  } catch { storageBlocked = true; }
  const matches = !!stored?.state && params.get('state') === stored.state;
  if (window.history?.replaceState) {
    for (const name of ['code', 'error', 'error_description', 'error_uri', 'state']) params.delete(name);
    const query = params.toString();
    const hash = window.location.hash || (matches && stored.hash) || '';
    window.history.replaceState(window.history.state, '', window.location.origin + window.location.pathname +
      (query ? '?' + query : '') + hash);
  }
  if (storageBlocked) throw new Error(storageHelp);
  if (!matches) throw new Error('Sign-in state mismatch or expired session. Start sign-in again.');
  // Consume before awaiting the provider so a second callback cannot reuse it.
  try { window.sessionStorage.removeItem(STORAGE_KEY); } catch { throw new Error(storageHelp); }
  const attempt = ++signInAttempt;
  if (error === 'access_denied') throw new Error('Sign-in canceled.');
  if (error !== null || !code) throw new Error('Sign-in did not return a valid code. Try again.');

  const previousKey = getEnv('PATCHLING_LLM_API_KEY');
  const revision = keyRevision;
  const tokenResponse = await exchangeCodeForToken({
    clientId: stored.clientId,
    redirectUri: stored.redirectUri,
    code,
    codeVerifier: stored.verifier,
    fetchImpl,
  });

  if (attempt !== signInAttempt) throw new Error('A newer sign-in has started.');
  if (revision !== keyRevision || getEnv('PATCHLING_LLM_API_KEY') !== previousKey) {
    throw new Error('The account changed during sign-in. Kept the newer setting.');
  }
  if (typeof tokenResponse?.access_token !== 'string' || !tokenResponse.access_token.trim()) {
    throw new Error('NanoGPT returned no access token. Start sign-in again.');
  }
  setEnv('PATCHLING_LLM_API_KEY', tokenResponse.access_token);
  return tokenResponse.access_token;
}

// Serve the same static files, headers and full-file responses as the host.
// Only local GETs are allowed. Keep a log of recording requests for replay tests.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { extname, resolve, sep } from 'node:path';
import { read, root } from './workflow-catalog.mjs';

export const base = resolve(root, '..'), site = 'https://nanoodle.com';
const headers = read('../_headers');
const policy = path => {
  const row = headers.split('\n/' + path + '\n')[1]?.split('\n')[0].trim();
  assert.match(row, /^Content-Security-Policy:/);
  return { 'Content-Security-Policy': row.slice(row.indexOf(':') + 1).trim() };
};
function pageHeaders(path) {
  if (/^\/[a-z]{2}\/$/.test(path)) return policy(path.slice(1) + '*');
  if (path.startsWith('/apps/')) return policy('apps/*');
  if (path.startsWith('/guide/')) return policy('guide/*');
  if (path.startsWith('/grimpack-v2/')) return policy('grimpack-v2/*');
  if (path.startsWith('/examples/')) return policy('examples/*');
  return policy(path.slice(1));
}

export async function serveExamples(context, failures, recordings = [], delay) {
  await context.route('**/*', async route => {
    const req = route.request(), u = new URL(req.url());
    if (u.protocol === 'blob:' && req.method() === 'GET') return route.continue();
    let path = resolve(base, '.' + u.pathname + (u.pathname.endsWith('/') ? 'index.html' : ''));
    if (!extname(path)) path += '.html';
    if (u.origin !== site || req.method() !== 'GET' || !path.startsWith(base + sep) || !existsSync(path)) {
      failures.push(req.method() + ' ' + u.origin + u.pathname);
      return route.abort();
    }
    if (/\.(?:mp4|mp3)$/.test(u.pathname)) recordings.push(u.pathname);
    const headers = extname(path) === '.html' ? pageHeaders(u.pathname) : {};
    if (delay) await delay(u.pathname);
    return route.fulfill({ path, headers });
  });
}

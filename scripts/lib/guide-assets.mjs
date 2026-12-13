// The guide permits only the exact bytes of these two scripts. Regenerate
// their integrity attributes and the policy together when either file changes.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const hash = name => 'sha256-' + createHash('sha256')
  .update(readFileSync(new URL('../../examples/' + name, import.meta.url))).digest('base64');
export const recordingHash = hash('gallery/recording.js');
export const searchHash = hash('library/search.js');

export function syncGuidePolicy(check) {
  const path = new URL('../../_headers', import.meta.url);
  const current = readFileSync(path, 'utf8');
  const policy = /(\n\/guide\/\*\n  Content-Security-Policy: [^\n]*?script-src)(?: 'sha256-[\w+/=]+')+;/;
  if (!policy.test(current)) throw new Error('Missing guide script policy');
  const updated = current.replace(policy, `$1 '${recordingHash}' '${searchHash}';`);
  if (updated === current) return;
  if (check) throw new Error('Refresh the guide script hashes with sync-workflow-pages.mjs and sync-guide-examples.mjs');
  writeFileSync(path, updated);
}

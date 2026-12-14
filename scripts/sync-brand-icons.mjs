import { readFileSync, writeFileSync } from 'node:fs';
import { syncStepSymbols, syncPreviewSymbols, syncConnector } from './lib/brand-icons.mjs';

for (const name of ['index.html', 'play.html', 'share-card.mjs', 'workspace-recovery.html']) {
  const path = new URL('../' + name, import.meta.url);
  const before = readFileSync(path, 'utf8');
  let after = before;
  if (name === 'index.html' || name === 'play.html') after = syncStepSymbols(after);
  if (name === 'share-card.mjs' || name === 'play.html') after = syncPreviewSymbols(after);
  if (name === 'workspace-recovery.html' || name === 'play.html') after = syncConnector(after);
  if (before !== after) writeFileSync(path, after);
}

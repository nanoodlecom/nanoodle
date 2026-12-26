#!/usr/bin/env node
// Offline browser tests use this subset of public model settings. Refresh
// deliberately when the editor starts using new models, then inspect the diff.
// The daily model audit checks the actual public catalog independently.
import { mkdirSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { otherWorkflows, read, json } from './lib/workflow-catalog.mjs';
import { tutorialWorkflows } from './lib/workflow-tutorial.mjs';
import { mcpWorkflows } from './lib/mcp-workflows.mjs';
import { appRules, auditPins, ENDPOINTS, loadPublicCatalog, nodeKinds, parseExamples, pinnedModels, starterModels } from './check-example-models.mjs';

const src = read('../index.html');
const types = nodeKinds(src);
const pins = [...starterModels(json('../noodle-graph.json'), types),
  ...pinnedModels([...parseExamples(src), ...otherWorkflows, ...mcpWorkflows, ...tutorialWorkflows()], types)];
const catalogs = {};
const keep = new Set(['id', 'name', 'architecture', 'pricing', 'category', 'tags', 'capabilities',
  'supported_parameters', 'reasoning_efforts', 'max_output_tokens', 'decision_input']);
for (const kind of Object.keys(ENDPOINTS)) {
  const needed = new Set(pins.filter(p => p.kind === kind).map(p => p.id));
  const models = await loadPublicCatalog(kind);
  catalogs[kind] = models.filter(m => needed.has(m.id))
    .map(m => Object.fromEntries(Object.entries(m).filter(([key]) => keep.has(key))))
    .sort((a, b) => a.id.localeCompare(b.id, 'en'));
  console.log(kind, catalogs[kind].length, 'models');
}
assert.deepEqual(auditPins(pins, catalogs, appRules(src)), []);
const dir = new URL('fixtures/', import.meta.url);
mkdirSync(dir, { recursive: true });
// One row per model for small, reviewable diffs when an option changes.
const lines = Object.entries(catalogs).map(([kind, models]) =>
  `  "${kind}": [\n    ${models.map(m => JSON.stringify(m)).join(',\n    ')}\n  ]`);
writeFileSync(new URL('example-catalogs.json', dir), '{\n' + lines.join(',\n') + '\n}\n');

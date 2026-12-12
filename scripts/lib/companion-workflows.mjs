// Read example data only. The companion check never imports executable code
// from another repository or follows links in an app or graph.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { auditPins, appRules, ENDPOINTS, loadPublicCatalog, nodeKinds, pinnedModels } from '../check-example-models.mjs';

export async function companionWorkflows(root, src) {
  const read = file => readFileSync(join(root, file), 'utf8');
  const paths = [
    'nanoodle-js/templates/starter-graph.json',
    'nanoodle-js/examples/agent-skill/poster-generator/workflows/poster.noodle-graph.json',
    'nanoodle-py/examples/agent-skill/poster-generator/workflows/poster.noodle-graph.json',
    'nanoodle-skill/examples/poster.noodle-graph.json',
    'run-noodle-action/examples/noodle-graph.json',
  ];
  for (const dir of ['noodle-skills/skills', 'built-with-nanoodle/graphs', 'nanoodle-mcp/scripts']) {
    const bundled = readdirSync(join(root, dir), { recursive: true })
      .filter(f => f.endsWith('.noodle-graph.json') || /^market-(?!catalog\.)[\w-]+\.json$/.test(f));
    assert(bundled.length, 'No example workflows found under ' + dir);
    paths.push(...bundled.map(file => join(dir, file)));
  }
  const graphs = paths.map(slug => {
    const raw = read(slug);
    return { slug, graph: JSON.parse(raw), kind: 'companion',
      href: '/#g=' + gzipSync(raw).toString('base64url') };
  });
  const apps = [];
  for (const [, href, flag, payload] of read('built-with-nanoodle/README.md')
    .matchAll(/\[Try it\]\(https:\/\/nanoodle\.com(\/play#a=(u?)([\w-]+))\)/g)) {
    const bytes = Buffer.from(payload, 'base64url');
    const app = JSON.parse((flag ? bytes : gunzipSync(bytes, { maxOutputLength: 2_000_000 })).toString('utf8'));
    apps.push({ href, graph: app.graph, slug: app.name });
  }
  assert(apps.length >= 5, 'Missing starter apps');
  const pins = pinnedModels([...graphs, ...apps], nodeKinds(src));
  const catalogs = {};
  for (const kind of Object.keys(ENDPOINTS)) {
    const needed = new Set(pins.filter(p => p.kind === kind).map(p => p.id));
    catalogs[kind] = needed.size ? (await loadPublicCatalog(kind)).filter(m => needed.has(m.id)) : [];
  }
  const problems = auditPins(pins, catalogs, appRules(src));
  assert.deepEqual(problems.map(p => [p.slug, p.id, p.reason]), []);
  console.log(`${graphs.length} example files, ${apps.length} app links and ${pins.length} model selections checked`);
  return { catalogs, graphs, apps };
}

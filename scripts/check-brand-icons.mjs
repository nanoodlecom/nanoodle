#!/usr/bin/env node
// Keep local drawings, standalone exports and public previews in sync offline.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { types, siteTypes, actions, nodes, syncPreviewSymbols, syncStepSymbols, syncConnector, inlineWordmark } from './lib/brand-icons.mjs';

const read = (name, encoding='utf8') => readFileSync(new URL('../'+name, import.meta.url), encoding);
const editor = read('index.html'), player = read('play.html'), cards = read('share-card.mjs');
const kit = 'brand/nanoodle-v1.2.0/';
for (const html of [editor,player]) {
  assert.ok(syncStepSymbols(html)===html,'Run node scripts/sync-brand-icons.mjs');
  assert.ok(html.includes('href="/'+kit+'identity.css"'));
}
for (const html of [player,read('workspace-recovery.html')]) {
  assert.ok(syncConnector(html)===html,'Stale offline connector. Run node scripts/sync-brand-icons.mjs');
}
assert.ok(read('workspace-recovery.html').includes(inlineWordmark()),'Stale offline wordmark. Run node scripts/sync-brand-icons.mjs');
for (const source of [cards,player]) {
  assert.ok(syncPreviewSymbols(source)===source,'Stale port symbols. Run node scripts/sync-brand-icons.mjs');
}

const catalog = [...editor.matchAll(/^ {2}"?([a-z][a-z0-9-]*)"?: \{\s*\n\s*em:"[^"]*", title:"([^"]*)", desc:"[^"]*", group:"[^"]*"/gm)];
const names = Object.keys(nodes);
assert.deepEqual(catalog.map(([,id])=>id).sort(),names.sort(),'Every step needs a drawing');
assert.equal(new Set(names.map(id=>nodes[id].path)).size,names.length,'Ambiguous step drawings');
const normalized = label => label.replace(/\s/g,'').toLowerCase();
for (const [,id,title] of catalog) {
  assert.equal(normalized(nodes[id].label),normalized(title),id);
  assert.equal(editor.split('id="step-drawing-'+id+'"').length,2,id);
}
const toolbar = new Set([...(editor+player).matchAll(/data-action-symbol="([a-z-]+)"/g)].map(([,id])=>id));
assert.deepEqual(toolbar,new Set(Object.keys(actions)),'Missing or unused toolbar icon');
for (const [name,drawing] of Object.entries(types)) {
  assert.ok(editor.includes('[data-step-ink="'+name+'"]'),name);
  if (Object.hasOwn(siteTypes,name)) continue;   // the kit has no file for it yet
  const svg = read(kit+'type-'+name+'.svg');
  assert.ok(svg.includes('d="'+drawing+'"'),name);
  assert.ok(read('guide/guide.css').includes('/'+kit+'type-'+name+'.svg'),name);
}
assert.match(read(kit+'identity.css'),/@media\s*\(forced-colors:active\)/);

const sw = read('sw.js');
assert.ok(sw.includes('"/'+kit+'identity.css"'));
const manifest = JSON.parse(read('site.webmanifest'));
assert.ok(manifest.icons.some(icon=>icon.purpose==='maskable' && icon.sizes==='512x512'));
assert.ok(manifest.icons.some(icon=>!icon.purpose && icon.sizes==='512x512'));
for (const {src,sizes} of [...manifest.icons,...[16,32,180].map(px=>({
  src: px===180 ? '/apple-touch-icon.png' : '/favicon-'+px+'.png', sizes:px+'x'+px,
}))]) {
  const png = read(src.slice(1),null);
  assert.equal(png.toString('hex',0,8),'89504e470d0a1a0a',src);
  assert.equal(png.readUInt32BE(16)+'x'+png.readUInt32BE(20),sizes,src);
  assert.ok(sw.includes('"'+src+'"'),src+' missing offline');
}
const ico = read('favicon.ico',null);
assert.equal(ico.readUInt16LE(2),1);
assert.ok(ico.readUInt16LE(4)>=2,'Include a dedicated 16 px drawing');

const routes = new Map([
  ['index.html','og-card.png'], ['play.html',kit+'app-social.jpg'],
  ['examples/gallery/index.html',kit+'gallery-social.jpg'], ['examples/library/index.html',kit+'gallery-social.jpg'],
  ['guide/index.html',kit+'guide-social.jpg'], ['guide/field-notes/index.html',kit+'guide-social.jpg'],
]);
for (const locale of ['de','es','fr','ja','pt']) routes.set(locale+'/index.html',kit+'world-social.jpg');
for (const file of readdirSync(new URL('../guide/examples/',import.meta.url))) {
  if (file.endsWith('.html')) routes.set('guide/examples/'+file,null); // allow original result cards
}
for (const [file,expected] of routes) {
  const head = read(file).split('</head>')[0];
  const meta = key => head.match(new RegExp('<meta (?:name|property)="'+key+'" content="([^"]+)"'))?.[1];
  const url = meta('og:image');
  assert.ok(url?.startsWith('https://nanoodle.com/'),file);
  const path = url.slice('https://nanoodle.com/'.length);
  if (expected) assert.equal(path,expected,file);
  else assert.ok(path===kit+'guide-social.jpg' || /^examples\/gallery\/[\w-]+\/og\.png$/.test(path),file);
  assert.ok(read(path,null).length>1024,path);
  assert.equal(meta('twitter:image'),url,file);
  assert.ok(meta('og:image:alt')?.length>15,'Missing preview description in '+file);
  assert.equal(meta('twitter:image:alt'),meta('og:image:alt'),file);
}
console.log('✓',names.length,'steps,',toolbar.size,'tools,',Object.keys(types).length,'port types, install icons and',routes.size,'social previews');

#!/usr/bin/env node
// These static entry pages introduce exercises tested in the editor and player.
// Keep the links pointed at those exercises and the search metadata in sync.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { greetingTutorial } from './lib/workflow-tutorial.mjs';
import { edits } from './lib/practice.mjs';

const cases = [
  ['comfyui-alternative', 'join-two-shots', ['what', 'jobs', 'comfyui-wins', 'compare', 'try']],
  ['comfyui-alternative-no-gpu', 'inspect-four-frames', ['why-gpu', 'how', 'tradeoffs', 'hardware']],
  ['nanoodle-vs-comfyui', 'slice-3d', ['table', 'comfyui-better', 'nanoodle-better', 'pick']],
  ['nanoodle-vs-n8n', 'greeting', ['jobs', 'n8n-better', 'nanoodle-better', 'table', 'together']],
];
const write = process.argv.includes('--write');
const plain = html => html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim()
  .replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#39;', "'");

for (const [name, example, anchors] of cases) {
  const file = new URL('../' + name + '.html', import.meta.url);
  const source = readFileSync(file, 'utf8');
  assert(source.includes('<link rel="canonical" href="https://nanoodle.com/' + name + '"'), name);
  for (const anchor of [...anchors, 'faq']) assert(source.includes('id="' + anchor + '"'), name + '#' + anchor);
  const lesson = source.match(/<section class="tool-lesson"[^>]*>([\s\S]*?)<\/section>/)?.[1];
  assert(lesson?.includes('<strong>Run</strong>') && lesson.includes('No sign-in or model charge.'), name);
  const primary = lesson.match(/<a class="primary" href="([^"]+)"/)?.[1];
  if (example === 'greeting') {
    const { link } = greetingTutorial();
    assert.equal(primary, link);
    assert(lesson.includes('Outline') && lesson.includes('magnifier') && lesson.includes('Second word') && lesson.includes('Hello, reader!'));
  } else if (example === 'slice-3d') {
    assert.equal(primary, '/#example=slice-3d');
    assert(lesson.includes('Outline') && lesson.includes('magnifier') && lesson.includes('Slice 3D') && lesson.includes('Animation clip') && lesson.includes('Walk'));
  } else {
    const practice = edits.find(x => x.slug === example);
    assert.equal(primary, practice.href);
    assert(lesson.includes('<strong>Use sample</strong>'));
  }

  const faq = source.match(/<section id="faq">([\s\S]*?)<\/section>/)?.[1];
  assert(faq, name);
  const mainEntity = Array.from(faq.matchAll(/<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g),
    ([, q, a]) => ({ '@type': 'Question', name: plain(q), acceptedAnswer: { '@type': 'Answer', text: plain(a) } }));
  assert(mainEntity.length > 0 && mainEntity.length === faq.match(/<h3>/g)?.length, name);
  const schema = { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity };
  const json = JSON.stringify(schema, null, 2).replaceAll('<', '\\u003c');
  const pattern = /<script type="application\/ld\+json">[\s\S]*?<\/script>/;
  assert(pattern.test(source) && source.match(/<script\b/g)?.length === 1, name + ' should remain static');
  const updated = source.replace(pattern, () => '<script type="application/ld+json">\n' + json + '\n</script>');
  if (write && updated !== source) writeFileSync(file, updated);
  else assert.equal(source, updated, name + ': run node scripts/check-comparison-pages.mjs --write');
  console.log(name, example, mainEntity.length, 'questions');
}

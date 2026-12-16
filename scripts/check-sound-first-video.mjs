#!/usr/bin/env node
// Reference pricing from the NanoGPT video catalog, captured 2026-12-12.
// The six thumps are already recorded. Nobody should need to buy another
// sound to try a different scene, even when running the whole graph.
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { videoBlock } from './sync-video-reference.mjs';
import { json, read } from './lib/workflow-catalog.mjs';

const graph = json('field-notes/clay-kitten.json');
const [prompt, film] = graph.nodes.filter(n => n.type !== 'comment');
assert.deepEqual(graph.nodes.map(n => n.type), ['comment','text','tvideo']);
assert.deepEqual(graph.links.map(l => [l.from.node,l.from.port,l.to.node,l.to.port]),
  [[prompt.id,'text',film.id,'prompt']]);
assert.match(prompt.fields.text, /audio 1/i);
assert.doesNotMatch(prompt.fields.text, /kitten|paw|knocking/i);
const f = film.fields;
assert.equal(f.model,'pixverse-v7');
assert.deepEqual(f.modelOpts, {
  mode:'reference-to-video',
  reference_audios:['https://media.nanoodle.com/subnano/2026-12-12-let-the-sound-direct/input-audio1-six-hits-elevenlabs-sfx-v3.mp3'],
});
// FLUX 3.1 Video left the NanoGPT catalog on 2026-12-15; the graph now runs on PixVerse V7.
// The FLUX fixture still exercises the tiered quality/reference/edit price logic below.
const videos = json('../scripts/fixtures/example-catalogs.json').video;
const pix = videos.find(m => m.id === f.model);
assert.equal(pix.supported_parameters.parameters.reference_audios.type,'array');
const model = videos.find(m => m.id === 'blackforestlabs/flux-3.1-video');
const p = model.pricing, params = model.supported_parameters.parameters;
assert.equal(params.reference_audios.type,'array');
assert.equal(params.quality.default,'quality');

for (const [file, end] of [['index.html','function nodeUnitUsd('], ['play.html','async function nodeUnitUsdPlay(']]) {
  const src = read('../' + file);
  assert.equal(src.split(videoBlock(file)).length, 2, file + ' needs node scripts/sync-video-reference.mjs');
  const block = src.slice(src.indexOf('const EST = {'),src.indexOf(end));
  const { videoUnitUsd, videoPriceFields, inputVideoPriceFields } =
    runInNewContext(block + '\n;({videoUnitUsd,videoPriceFields,inputVideoPriceFields})');
  const preview = runInNewContext(block + '\n;savedVideoSounds', { t:s=>s, esc:s=>s });
  const sound = f.modelOpts.reference_audios[0];
  const listen = urls => preview({ type:'tvideo', fields:{ modelOpts:{ reference_audios:urls } } });
  assert.match(listen([sound]), /<audio controls preload="none" aria-label="Saved sound for the video · Audio 1"/);
  assert.equal(listen(sound), '');
  assert.equal(listen(['https://example.org/take.mp3', sound + '?track=1', sound + '#track',
    sound.replace('/subnano/', '/other/'), sound.replace('https:', 'http:'),
    sound.replace('.mp3', '/extra.mp3'), 'data:audio/mp3;base64,YQ==', null, {}]), '');
  assert.equal(listen([null, sound]).includes('Audio 2'), true);
  assert.equal(preview({type:'text', fields:f}), '');
  const quote = (fields, refs = 0, video = false) => videoUnitUsd(
    p, videoPriceFields(params, fields), refs, video, video ? 'v2v' : 't2v', { params });
  const usd = (got, expected) => assert(got != null && Math.abs(got-expected) < 1e-8,
    file + ' quoted ' + got + ', expected ' + expected);
  const pixQuote = fields => videoUnitUsd(pix.pricing,
    videoPriceFields(pix.supported_parameters.parameters, fields), 0, false, 't2v',
    { params: pix.supported_parameters.parameters });
  usd(pixQuote(f), 0.40);
  usd(pixQuote({...f, duration:'10'}), 0.80);
  usd(pixQuote({...f, resolution:'1080p'}), 0.80);
  const flux = {...f, modelOpts:{...f.modelOpts, quality:'fast'}};
  usd(quote(flux), 0.55);
  usd(quote({...flux, duration:'10'}), 1.10);
  usd(quote({}), 0.60);
  usd(quote({modelOpts:{mode:'auto', reference_audios:f.modelOpts.reference_audios}}), 0.65);
  usd(quote({modelOpts:{reference_audios:[]}}), 0.60);
  usd(quote({modelOpts:{mode:'image-to-video'}}), 0.60);

  const rates = {
    '720p':  [0.10,0.12,0.11,0.13], '1080p':[0.20,0.22,0.21,0.23],
    '1440p': [0.26,0.28,0.28,0.30], '2160p':[0.39,0.41,0.42,0.44],
  };
  for (const [resolution, row] of Object.entries(rates)) {
    for (const [i, quality] of ['fast','quality'].entries()) {
      const fields = {resolution, duration:'9', modelOpts:{quality}};
      usd(quote(fields), 9 * row[i]);
      usd(quote(fields,2), 9 * row[i+2]);
      usd(quote({...fields,modelOpts:{quality,mode:'reference-to-video'}}, 0, true), 9 * row[i+2]);
      // Video edits use rounded-up source seconds, never the output slider.
      const edit = inputVideoPriceFields(p, fields, {fields:{duration:'8'}}, 5.05);
      usd(quote(edit,0,true), 6 * row[i+2]);
      usd(quote({...edit,inputVideoSeconds:23},0,true), 20 * row[i+2]);
      assert.equal(quote(fields,0,true), null);
    }
  }
  for (const fields of [{resolution:'360p'}, {modelOpts:{quality:'draft'}}, {duration:'24'}]) {
    assert.equal(quote(fields), null, file + ' must not guess an unavailable price');
  }
}
console.log('✓ Saved sound, video duration, references, edit length, resolution and quality in both price estimates.');

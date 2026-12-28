#!/usr/bin/env node
// No network. Verify the same helpers in the editor and in every exported app,
// Including the recording index from https://docs.byteplus.com/en/docs/byteplusvoice/voicelist-3-0
// Match the published name AND language with NanoGPT's voice preset. Re-check
// regional variants and collisions such as Ling Ling / Lingling when refreshing.
// Public links only. These CDN URLs include expiry dates and must be refreshed
// from the provider's list before then. Retired names stay selectable without audio.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { videoBlock } from './sync-video-reference.mjs';
import { inAllLanguages } from './lib/editor-i18n.mjs';

const text = path=>readFileSync(new URL(path,import.meta.url),'utf8');
const helpers = text('./lib/voice-browser.js');
for(const file of ['index.html','play.html']){
  const src = text('../'+file);
  assert(src.includes(videoBlock(file)), file+' needs node scripts/sync-video-reference.mjs');
  for(const [,key] of helpers.matchAll(/\bt\("([^"]+)"\)/g))
    assert(file==='index.html' ? inAllLanguages(key) : src.includes(JSON.stringify(key)+':{es:'), file+' missing '+key);
}
const {voiceLibrary, voiceLanguages, voiceRecordingList} = runInNewContext(helpers+';({voiceLibrary, voiceLanguages, voiceRecordingList})');
const model = "gpt-4o-mini-tts-2025-12-15", seed = "bytedance/seed-tts-3.0";
const voices = "alloy ash ballad coral echo fable nova onyx sage shimmer verse marin cedar".split(" ");
const urls = voiceLibrary(model).clips;
assert.deepEqual(Object.keys(urls).sort(),voices.sort());
assert.equal(new Set(Object.values(urls)).size,13);
for(const [id,url] of Object.entries(urls)){
  assert(['cdn.openai.com','raw.githubusercontent.com'].includes(new URL(url).hostname));
  assert.equal(url.split('/').at(-1).split('.')[0],id);
}
assert(!voiceLibrary("tts-1-hd").clips.marin);
assert.equal(voiceLibrary("provider/tts-1"),null);
assert.equal(voiceLibrary("unlisted"),null);
assert.deepEqual([...voiceLanguages(seed,'michael_kevin_en')],['en']);
assert.deepEqual([...voiceLanguages(seed,'leslie_es_mx')],['es-mx']);
assert.deepEqual([...voiceLanguages(seed,'sana_ur')],['ur']);
assert.deepEqual([...voiceLanguages('bytedance/seed-audio-1.0','vivi_mixed_en_zh_ja_es_id')],['en','zh','ja','es','id']);
assert.deepEqual([...voiceLanguages('microsoft/mai-voice-2','de-DE-Mia:MAI-Voice-2')],['de-DE']);
assert.deepEqual([...voiceLanguages('Kokoro-82m','bf_alice')],['en-GB']);
assert.deepEqual([...voiceLanguages('other','fake_en')],[]);
const raw = JSON.parse(text('../voice-previews.json'));
let reads=0;
const clips = await voiceRecordingList(voiceLibrary(seed).key, async (url,options)=>{
  reads++;
  assert.equal(url,'https://nanoodle.com/voice-previews.json');
  assert.equal(options.credentials,'omit'); assert.equal(options.referrerPolicy,'no-referrer');
  return {ok:true,json:async()=>({seed3:{...raw.seed3,bad:'https://elsewhere.example/clip.wav'}})};
});
assert.deepEqual({...clips},raw.seed3);
assert.equal(Object.keys(clips).length,512);
assert.equal(new Set(Object.values(clips)).size,512);
assert.notEqual(clips.lingling_zh, clips.ling_ling_zh);
assert.match(clips.owen_en,/177127eb644e_ujCKMWWm\.wav/);
assert.ok(clips.renata_es_mx && clips.rania_ar && !clips.zendaya_en && !clips.bad);
assert.equal(new Set(Object.keys(clips).flatMap(id=>voiceLanguages(seed,id))).size,24);
await voiceRecordingList('seed3',()=>assert.fail('already loaded')); assert.equal(reads,1);
assert.match(text('../_headers'),/\n\/voice-previews\.json\n  ! Cross-Origin-Resource-Policy\n  Cross-Origin-Resource-Policy: cross-origin\n  Access-Control-Allow-Origin: \*/);
console.log('✓ Voice browser · catalog languages, recording URLs, per-model matches and export access');

#!/usr/bin/env node
// No network. Verify the same helpers in the editor and every exported app.
// Public sample sources for the 2026-12-28 catalog
// https://developers.openai.com/api/docs/guides/text-to-speech
// https://github.com/OrgoAI/bops/blob/88fbe03269ddca4da2ef3eb305f5809f6a08a677/scripts/make-voice-samples.mjs
// https://docs.byteplus.com/en/docs/byteplusvoice/voicelist-3-0
// https://docs.byteplus.com/en/docs/byteplusvoice/tts-voice-list (Seed 2.0)
// Match the published name AND language with NanoGPT's voice preset. Re-check
// regional variants and collisions such as Ling Ling / Lingling when refreshing.
// 290 public Seed 3.0 links on lf{3,6,9,26}-bigspeech-sign.bytetos.com expire
// 2029-08-01 through 2029-08-14 UTC (x-expires). Refresh from the provider's
// public voice list before August 2029. No other links carry expiration dates.
// Retired names stay selectable without audio.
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
const {voiceLibrary, voiceLanguages, voiceRecordingList} = runInNewContext(helpers+';({voiceLibrary, voiceLanguages, voiceRecordingList})',{t:s=>s});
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
assert.deepEqual([...voiceLanguages('bytedance/seed-speech-tts-2.0','pinky_es_ko_mixed_en_zh')],['es','ko','en','zh']);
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
  return {ok:true,json:async()=>({...raw,seed3:{...raw.seed3,otherModel:raw.seed2.stokie_en,bad:'https://elsewhere.example/clip.wav'}})};
});
assert.deepEqual({...clips},raw.seed3);
assert.equal(Object.keys(clips).length,512);
assert.equal(new Set(Object.values(clips)).size,512);
const expires = Object.values(clips).map(url=>+new URL(url).searchParams.get('x-expires')).filter(Boolean);
assert.equal(expires.length,290);
assert.equal(new Date(Math.min(...expires)*1000).toISOString().slice(0,10),'2029-08-01');
assert.equal(new Date(Math.max(...expires)*1000).toISOString().slice(0,10),'2029-08-14');
assert.notEqual(clips.lingling_zh, clips.ling_ling_zh);
assert.match(clips.owen_en,/177127eb644e_ujCKMWWm\.wav/);
assert.ok(clips.renata_es_mx && clips.rania_ar && !clips.zendaya_en && !clips.bad);
assert.equal(new Set(Object.keys(clips).flatMap(id=>voiceLanguages(seed,id))).size,24);
const seed2 = await voiceRecordingList(voiceLibrary('bytedance/seed-speech-tts-2.0').key,()=>assert.fail('already loaded'));
assert.equal(reads,1);
assert.deepEqual({...seed2},raw.seed2);
assert.equal(Object.keys(seed2).length,33);
assert.equal(new Set(Object.values(seed2)).size,33);
assert.ok(seed2.holly_mixed_en_zh && !seed2.freya_mixed_en_zh && !seed2.bonnie_zh);
assert.equal(voiceLibrary('bytedance/seed-audio-1.0'),null);
assert.match(text('../_headers'),/\n\/voice-previews\.json\n  ! Cross-Origin-Resource-Policy\n  Cross-Origin-Resource-Policy: cross-origin\n  Access-Control-Allow-Origin: \*/);
console.log('✓ Voice browser · catalog languages, recording URLs, per-model matches and export access');

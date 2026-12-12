// Inlined in both the editor and the exported app by scripts/sync-video-reference.mjs.
// The surrounding runtime supplies esc(), t() and _num().
// Some videos use an existing recording in the model settings. Let
// readers hear our published samples without running the model. Never
// make the browser contact an arbitrary host from a shared graph.
function savedVideoSounds(n){
  const tracks = n.type==="tvideo" && n.fields?.modelOpts?.reference_audios;
  if(!Array.isArray(tracks)) return "";
  return tracks.slice(0,8).map((url,i)=>{
    if(typeof url!=="string" || !/^https:\/\/media\.nanoodle\.com\/subnano\/[a-z0-9-]+\/[a-z0-9][a-z0-9.-]*\.(mp3|wav)$/.test(url)) return "";
    const label = esc(t("Saved sound for the video · Audio {n}").replace("{n}",i+1));
    return '<div class="saved-sound"><span>'+label+'</span><audio controls preload="none" aria-label="'+label+'" src="'+esc(url)+'"></audio></div>';
  }).join("");
}

// Source-video billing is distinct from a requested output duration. Never use
// maximum_seconds (an input limit) or the node's legacy five-second default as money.
function inputVideoPriceFields(pricing, fields, source, measuredSeconds){
  if(!pricing || (pricing.unit!=="input_video_second" && !pricing.rates_per_second?.video_edit_quality)) return fields;
  const measured = _num(measuredSeconds), hint = _num(source && source.fields && source.fields.duration);
  const seconds = measured>0 ? measured : (hint>0 ? hint : null);
  return Object.assign({}, fields || {}, { inputVideoSeconds:seconds });
}

// FLUX 3.1 has separate rates for generation, reference media and
// editing. A saved audio reference counts even without a wired image.
// A recursive search would return the lowest rate as the whole clip.
function videoTierUsd(p, f, dur, refOn, videoOn){
  const res = f.resolution, defRes = p.default_resolution ?? p.raw?.defaultResolution;
  const o = f.modelOpts || {}, mode = o.mode || "auto";
  const tier = o.quality || o.tier || o.speed || "quality";
  const edit = mode==="video-edit" || (mode==="auto" && (videoOn || o.videoUrl || o.video_url));
  const refs = refOn || ["reference_images","reference_videos","reference_audios",
    "referenceImages","referenceVideos","referenceAudios","reference_image_urls","reference_video_urls",
    "reference_audio_urls","image_urls","video_urls","audio_urls","images","videos","audios"]
    .some(k=> Array.isArray(o[k]) && o[k].length>0);
  const rates = p.rates_per_second[(edit ? "video_edit_" : refs ? "reference_" : "") + tier];
  const rate = rates && _num(rates[res || defRes || "720p"]);
  if(!(rate>0)) return null;
  if(edit){
    const seconds = _num(f.inputVideoSeconds);
    if(!(seconds>0)) return null;
    return Math.min(Math.ceil(seconds), p.video_edit_max_duration || 20) * rate;
  }
  if(!Number.isInteger(dur) || dur<p.min_duration || dur>p.max_duration) return null;
  return dur * rate;
}

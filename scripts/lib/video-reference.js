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

// JSON can shadow Object.prototype.toString. A job selector (including a
// list element) with that field throws when read as text. The controls
// and prices read a copy only when necessary. Keep the original graph intact.
function safeVideoSelector(value){
  if(Array.isArray(value)){
    const list = value.map(safeVideoSelector);
    return list.some((v,i)=> v!==value[i]) ? list : value;
  }
  if(!value || typeof value!=="object" || !Object.hasOwn(value, "toString")) return value;
  const { toString, ...plain } = value;
  return plain;
}
function safeVideoFields(fields){
  const opts = fields?.modelOpts;
  if(!opts) return fields;
  let copy;
  for(const key of ["mode","task","generation_mode","variant"]){
    const value = safeVideoSelector(opts[key]);
    if(value!==opts[key]) (copy ??= { ...opts })[key] = value;
  }
  return copy ? { ...fields, modelOpts:copy } : fields;
}
function quoteVideoNode(n){
  const fields = safeVideoFields(n.fields);
  return fields===n.fields ? n : { ...n, fields };
}

// MAGIXX keeps the source video separate from the references. The first
// picture is free as a frame but becomes image 1 in reference mode. Resolve
// the operation once, using the same wired-over-saved precedence as the POST.
// Resolve saved graphs and older lists at lookup time. Keep one selectable
// entry and prefer today's terms even if a cache returns both names.
const MAGIXX_VIDEO = "magixx", LEGACY_MAGIXX = "wavespeed-ai/magixx";
function videoModelId(id){
  const value = typeof id==="string" ? id.trim() : id;
  return value===LEGACY_MAGIXX || value===MAGIXX_VIDEO ? MAGIXX_VIDEO : id;
}
const isMagixx = id=> videoModelId(id)===MAGIXX_VIDEO;
function videoCatalogRows(rows){
  if(!rows.some(m=> m?.id===LEGACY_MAGIXX)) return rows;
  if(rows.some(m=> m?.id===MAGIXX_VIDEO)) return rows.filter(m=> m?.id!==LEGACY_MAGIXX);
  return rows.map(m=> m?.id===LEGACY_MAGIXX ? { ...m, id:MAGIXX_VIDEO } : m);
}
function videoCatalogItem(rows, id){
  const current = videoModelId(id);
  return rows?.find(m=> m && m.id===current) || (current===MAGIXX_VIDEO ? rows?.find(m=> m?.id===LEGACY_MAGIXX) : undefined);
}
// Like the SDK, finalize the model after per-job options. The editor's
// 3D sender also uses this endpoint, but has a separate model catalog.
function setVideoModel(body, model, opts){
  if(opts.mediaKind!=="model3d" && (isMagixx(model) || isMagixx(body.model))) body.model = videoModelId(model);
}
function magixxTextLimit(row){
  const p = row?.supported_parameters;
  const { max, unit, trim } = row?.textLimit || { max:p?.max_prompt_characters, unit:p?.prompt_length?.unit, trim:p?.prompt_length?.trim_whitespace };
  return unit==="utf16_code_units" && Number.isSafeInteger(max) && max>0 ? { max, trim:trim===true } : null;
}
const magixxPrice = (p, f)=> f?.model ? isMagixx(f.model) : p?.unit==="USD/billed_second" && p.video_extend_read_surcharge_seconds!=null;
const magixxExtend = opts=> opts?.mode==="video-extend" || (!opts?.mode || opts.mode==="auto") && opts?.task==="extend";
function magixxMediaOK(file, audio){
  if(file===true) return true;   // connected but unavailable until Run
  if(typeof file!=="string") return false;
  if(!audio && /^(data|blob):/i.test(file)) return true;
  if(!/^https:\/\//i.test(file)) return false;
  try{ publicLink(file); return true; }catch{ return false; }
}
function magixxPlan(type, opts, inp){
  const extra = { ...opts }, edit = type==="vedit", image = type==="ivideo";
  // A stored option cannot replace the selected model or the fitted prompt.
  delete extra.model;
  delete extra.prompt;
  const wired = videoFilled(inp);
  let error = "";
  for(const [key, ...aliases] of [["imageUrl","image","image_url","imageDataUrl"],["lastImageUrl","last_image","end_image","lastImageDataUrl"],["videoUrl","video","video_url","videoDataUrl"]]){
    const value = [key,...aliases].map(k=> extra[k]).find(v=> v!=null && v!=="");
    for(const k of [key,...aliases]) delete extra[k];
    if(value!=null && !(key==="imageUrl" && image || key==="videoUrl" && edit || key==="lastImageUrl" && inp.endframe)) extra[key] = value;
  }
  if(extra.generate_audio==null && extra.generateAudio!=null) extra.generate_audio = extra.generateAudio;
  delete extra.generateAudio;
  for(const key of ["seed","generate_audio"]){
    const value = extra[key], v = typeof value==="string" ? value.trim() : value;
    if(v==null || v===""){ delete extra[key]; continue; }
    if(key==="seed"){
      const seed = typeof v==="string" && /^[+-]?\d+$/.test(v) ? Number(v) : v;
      if(Number.isInteger(seed) && seed>=-1 && seed<=2147483647) extra.seed = seed;
      else error = t("Choose a seed from -1 to 2147483647.");
    }else{
      const on = typeof v==="boolean" ? v : ["string","number"].includes(typeof v) ? wiredSwitch(v) : null;
      if(on!=null) extra.generate_audio = on;
      else error = t("Turn Generate sound on or off.");
    }
  }
  function list(word, key, alias, plural){
    const files = wired.filter(k=> videoPortWord(k)===word).flatMap(k=> [].concat(inp[k]).filter(Boolean));
    let saved = [extra[key],extra[alias],extra[plural]].find(v=> v!=null && v!=="");
    delete extra[key]; delete extra[alias]; delete extra[plural];
    if(files.length || saved==null) return files;
    if(typeof saved==="string"){ try{ saved = JSON.parse(saved); }catch{} }
    if(!Array.isArray(saved) || saved.some(v=> typeof v!=="string" || !v.trim() || /^blob:/i.test(v))){
      error = t("MAGIXX needs a list of reference files."); return [];
    }
    if(saved.length) extra[key] = saved;
    return saved;
  }
  const pictures = list("ref","reference_images","referenceImages","images");
  const clips = list("refvideo","reference_videos","referenceVideos","videos");
  const sounds = list("refaudio","reference_audios","referenceAudios","audios");
  const refs = pictures.length + clips.length + sounds.length;
  const last = inp.endframe || extra.lastImageUrl;
  const task = extra.task;
  let mode = extra.mode ?? "auto";
  if(mode==="auto" || mode==="") mode = edit ? magixxExtend(extra) ? "video-extend" : "video-edit"
    : refs ? "reference-to-video" : image ? "image-to-video" : "text-to-video";
  const editing = mode==="video-edit", extending = mode==="video-extend", reference = mode==="reference-to-video";
  const images = pictures.length + (reference && image ? 1 : 0);
  const fits = edit ? editing || extending : (image || type==="tvideo") && (reference || mode===(image ? "image-to-video" : "text-to-video"));
  if(!fits || task!=null && task!=="" && task!==(editing ? "edit" : extending ? "extend" : "generate"))
    error = t("Choose a mode and task that match this step.");
  else if(extra.imageUrl || extra.videoUrl || (!image && (last || inp.image)) || (!edit && inp.video))
    error = t("Use a matching step for the source video or first frame.");
  else if(last && reference)
    error = t("This model takes an end frame or references, not both. Remove one of them.");
  else if(edit && (clips.length || editing && sounds.length))
    error = t("This mode does not take those references.");
  else if(refs && !edit && !reference)
    error = t("This mode does not take references. Pick reference-to-video or remove the references.");
  else if(reference && !image && !refs)
    error = t("Reference-to-video needs a reference image, video or sound.");
  else if(images>10 || clips.length>3 || sounds.length>3)
    error = t("MAGIXX takes up to 10 reference images including the first picture, 3 videos and 3 sounds.");
  else if(sounds.some(v=> !magixxMediaOK(v, true)))
    error = t("Use a public HTTPS link for each reference sound.");
  else if([...pictures,...clips].some(v=> !magixxMediaOK(v, false)))
    error = t("Use public HTTPS links or uploaded files for reference images and videos.");
  if(edit){
    delete extra.aspect_ratio;
    if(editing) delete extra.duration;
  }
  if(edit || reference) extra.mode = mode;
  return { extra, mode, error, images, clips, sounds };
}

// The aggregate is rounded once, after the two-second minimum for each
// clip. An unread clip can affect the total only below the 30-second cap.
function magixxUsd(p, fields, ctx, minimum, filter, videoOn, refs){
  if(p?.unit!=="USD/billed_second" || filter==="avatar") return null;
  let plan = fields.magixx;
  if(!plan){
    const type = filter==="v2v" || videoOn || minimum ? "vedit" : filter==="i2v" ? "ivideo" : "tvideo";
    const count = fields.refImages ?? refs ?? 0;
    if(!Number.isInteger(count) || count<0 || count>10) return null;
    plan = magixxPlan(type, fields.modelOpts, { ref:Array(count).fill(true) });
  }
  if(plan.error) return null;
  const { mode, images, clips, sounds } = plan, edit = mode==="video-edit";
  const res = videoSourceOption(ctx, "resolution", fields.resolution || p.default_resolution);
  const rates = edit ? p.video_edit_per_second_by_resolution : p.per_second_by_resolution;
  const rate = typeof res==="string" ? _num(rates?.[res]) : null;
  const cost = images ? _num(p.reference_image_usd) : 0, sound = sounds.length ? _num(p.reference_audio_usd) : 0;
  if(!(rate>0) || cost==null || cost<0 || sound==null || sound<0) return null;
  const lo = _num(p.minimum_duration), hi = _num(p.maximum_duration);
  if(!Number.isInteger(lo) || !(lo>0) || !Number.isInteger(hi) || hi<lo) return null;
  let seconds;
  if(edit){
    const measured = minimum ? lo : fields.inputVideoSeconds;
    if(!(measured>0)) return null;
    seconds = Math.max(lo, Math.min(hi, Math.ceil(measured)));
  }else{
    seconds = _num(fields.duration ?? p.default_duration);
    if(!Number.isInteger(seconds) || seconds<lo || seconds>hi) return null;
    if(mode==="video-extend"){
      const read = _num(p.video_extend_read_surcharge_seconds);
      if(!Number.isInteger(read) || read<0 || plan.source===false) return null;
      seconds += read;
    }else if(clips.length){
      const lengths = clips.map((url,i)=> plan.lengths?.[i] ?? (typeof url==="string" ? INPUT_VIDEO_SECS.get(url) : null));
      const sum = Math.ceil(lengths.reduce((total,v)=> total+Math.max(2,v || 0),0));
      if(!minimum && sum<30 && lengths.some(v=> !(v>0))) return null;
      seconds += Math.min(30,sum);
    }
  }
  return seconds*rate + images*cost + sounds.length*sound;
}

// Most callers have already selected the job's prices. The Run notice
// still sees the original entry with MAGI's rates under its explicit mode.
function videoSourceTerms(p, fields){
  const mode = fields?.modelOpts?.mode;
  return (mode==="video-edit" || mode==="video-extend") && p?.modes?.[mode] || p;
}
// Topaz publishes the conversion from source seconds to credits only for
// these two jobs. Other processing jobs need a frame model or a live quote.
// Match the complete billing terms so a changed divisor cannot reuse old rates.
const TOPAZ_VIDEO_JOBS = new Set([
  "topaz/video/bit-depth", "topaz/video/colorize", "topaz/video/upscale", "topaz/video/upscale-creative",
  "topaz/video/upscale-generative", "topaz/video/denoise", "topaz/video/deblur", "topaz/video/hdr",
  "topaz/video/frame-interpolation",
]);
function topazVideoUsd(p, job, seconds, resolution) {
  if (p.currency !== "USD" || p.unit !== "job" || typeof resolution !== "string") return null;
  const terms = "USD 0.10 per started processing credit. Bill ceil(measured input seconds) × 30 processing frames, divided by ";
  const high = resolution === "2k" || resolution === "4k";
  let divisor;
  if (job === "topaz/video/bit-depth") {
    if (seconds > 300 || _num(p.minimum_price) !== 0.3 ||
        p.note !== terms + "13.0208 at 720p/1080p or 5.9589 at 2K/4K, then round credits up once per job. " +
          "Minimum USD 0.30 (1-second job at 720p/1080p); maximum 300 seconds.") return null;
    divisor = high ? 5.9589 : resolution === "720p" || resolution === "1080p" ? 13.0208 : null;
  } else if (job === "topaz/video/colorize") {
    if (seconds > 15 || _num(p.minimum_price) !== 0.1 ||
        p.note !== terms + "518 at 1080p or 129 at 2K/4K, then round credits up once per job. Maximum 15 seconds.") return null;
    divisor = high ? 129 : resolution === "1080p" ? 518 : null;
  }
  return divisor ? Math.ceil(Math.ceil(seconds) * 30 / divisor) / 10 : null;
}

function videoClipJob(p){
  if(p.unit==="USD/video_clip" && (p.up_to_5s_by_resolution || p.over_5s_up_to_10s_by_resolution)) return "clip_tiers";
  if(p.duration_basis==="max_source_output") return "clip_longer";
  const rule = typeof p.billing==="string" ? p.billing.trim().toLowerCase() : "";
  if(rule==="rate × ceil(min(measured source seconds, (frame limit − 2) / fps)); 60 fps doubles the rate; turbo has no surcharge") return "clip_frames";
  if(rule==="per generated second (source length rounded up to whole seconds), multiplied by num_samples") return "clip_sound";
  if(rule==="output sound seconds per sample. video sound duration clamps to source length verified from media bytes. fractional seconds are preserved.") return "clip_sound_limit";
  return null;
}
// A saved option supplies the resolution only if the node has none of its own.
function videoClipFields(p, fields){
  const res = fields?.modelOpts?.resolution;
  return !fields?.resolution && typeof res==="string" && res && videoClipJob(p) ? { ...fields, resolution:res } : fields;
}
function videoClipSamples(p, f){
  const number = v=> typeof v==="string" || typeof v==="number" ? _num(v) : null;
  const own = p.multiplier_parameter==="num_samples", spec = p.num_samples;
  const low = number(own ? p.multiplier_min : spec?.min), high = number(own ? p.multiplier_max : spec?.max);
  if(!(low>0 && high>=low)) return null;
  // Only a named multiplier has a Samples control. Free-form settings go
  // out as written, so an invalid count is a guess at the maximum.
  const field = own && number(f.num_samples);
  if(field) return Math.min(high, Math.max(low, Math.round(field)));
  const count = number(f.modelOpts?.num_samples) ?? number(own ? p.multiplier_default : spec?.default);
  return Number.isInteger(count) && count>=low && count<=high ? count : high;
}
// Include the actual frame-rate or sample multiplier here, both on the card
// before the video is available and in the Run total once its length is known.
function videoClipJobUsd(p, f, key, seconds, res, ctx, minimum){
  const positive = v=> (typeof v==="string" || typeof v==="number") && _num(v)>0 ? +v : null;
  const opts = f.modelOpts || {};
  if(key==="clip_tiers"){
    const table = seconds<=5 ? p.up_to_5s_by_resolution : p.over_5s_up_to_10s_by_resolution;
    const rate = typeof res==="string" && positive(table?.[res]);
    return rate && seconds<=10 && seconds<=positive(p.maximum_duration_seconds) ? Math.max(rate, positive(p.minimum) || 0) : null;
  }
  if(key==="clip_frames"){
    const fps = positive(f.fps!=null && f.fps!=="" ? videoSourceOption(ctx, "fps", f.fps) : opts.fps ?? p.default_fps);
    const target = opts.target_resolution ?? res;
    if(typeof target!=="string" || !fps || (Array.isArray(p.supported_fps) && !p.supported_fps.some(x=> positive(x)===fps))) return null;
    const frames = positive(p.frame_limits_by_resolution?.[target]), rate = positive(p.per_second_by_resolution?.[target]);
    const factor = fps===60 ? positive(p.high_fps_multiplier) : 1;
    return rate && frames>2 && factor ? rate*Math.ceil(Math.min(seconds,(frames-2)/fps))*factor : null;
  }
  if(key==="clip_longer"){
    const rate = typeof res==="string" && positive(p.price_per_second?.[res]);
    const low = positive(p.minimum_seconds), high = positive(p.maximum_seconds), reserve = positive(p.reservation_seconds);
    const clip = minimum ? low : seconds;
    // The hold is refunded down to the longer of source and output. Until
    // generation, the source sets a lower bound on the estimated charge.
    if(!rate || !low || clip<low || clip>high || reserve<high || p.rounding!=="ceil_whole_seconds") return null;
    return rate*Math.ceil(clip);
  }
  const rate = positive(p.per_second), samples = videoClipSamples(p, f);
  if(!rate || !samples) return null;
  if(key==="clip_sound"){
    const billed = Math.ceil(seconds);
    if(!p.num_samples || !Array.isArray(p.supported_durations) || !p.supported_durations.some(d=> positive(d)===billed)) return null;
    return rate*billed*samples;
  }
  const low = positive(p.min_duration), high = positive(p.max_duration), step = positive(p.duration_step);
  if(p.multiplier_parameter!=="num_samples" || !low || high<low || !step || (!minimum && seconds<low)) return null;
  // Fit the requested duration to the numeric control before clamping to
  // the measured source, which may have more precise fractional seconds.
  const raw = typeof f.duration==="number" || typeof f.duration==="string" ? parseFloat(f.duration) : null;
  const asked = Number.isFinite(raw) && raw!==0 ? raw : positive(p.default_duration);
  if(asked==null) return null;
  const fitted = Math.min(high, Math.max(low, low+Math.round((asked-low)/step)*step));
  return rate*Math.min(minimum ? low : seconds, fitted)*samples;
}

// Keep historical extension quotes confined to the known minimum-only rows.
function videoQuoteApplicable(id, p){
  if(videoPricingHasDurationRate(p)) return false;
  const minimum = id==="minimax/h3-max/extend-video" ? 0.25 : id==="minimax/h3-max-turbo/extend-video" ? 0.025 : null;
  return !minimum || (p.minimum===minimum && (p.currency ?? "USD")==="USD" && Object.keys(p).every(k=> ["currency","minimum","note"].includes(k)));
}
/** Jobs with their own rules for the main video and/or a list of reference clips.
 * An unsupported selection must not fall through to the generation rate. */
function videoInputJob(p, opts, clip, refs, sp){
  if(!p) return null;
  if(clip && p.video_edit_billing==="verified source-video seconds, rounded up and clamped to 3-16"
      && p.video_reference_billing==="generated seconds, clamped to 3-15"){
    const mode = opts?.source_video_mode ?? sp?.defaults?.source_video_mode ?? sp?.params?.source_video_mode?.default ?? "video-edit";
    return mode==="video-edit" ? "clamped_edit" : mode==="video-reference" ? "clamped_reference" : "unsupported";
  }
  const mode = opts?.mode, job = mode == null || mode==="" || mode==="auto" ? opts?.task ?? "" : mode;
  if(p.formula==="(requested duration in seconds + ceil(sum of reference video durations in seconds)) * resolution rate"
      && typeof p.billing==="string" && p.billing.includes("Reference videos add ceil(total reference video seconds) up to 30s total.")){
    // A direct route has its own rate even when there are no video inputs.
    if(!clip && !refs && typeof opts?.provider==="string" && opts.provider.trim().toLowerCase()==="fal") return "direct_generation";
    const generated = !clip && !refs && ["text-to-video", "image-to-video"].includes(job);
    return (opts?.provider ?? "auto")==="auto" && (generated || ["", "auto", "generate", "reference-to-video"].includes(job))
      ? "summed_reference" : "unsupported";
  }
  if(!clip && !refs) return null;
  if(clip && p.video_edit_billing==="verified source-video seconds, rounded up and clamped to 3-10, and at least the requested duration"){
    if(job==="reference-to-video") return "reference_output";
    if(job==="" || job==="auto") return "auto_edit";
    return job==="edit" || job==="video-edit" ? "requested_floor" : "unsupported";
  }
  if(p.billing==="Selected mode rate * (output seconds + reference-video seconds). Input seconds apply only to reference-to-video with video inputs; durations are rounded up independently."){
    return ["", "auto", "generate", "reference-to-video"].includes(job) ? "rounded_reference" : "unsupported";
  }
  if(p.note==="Video reference/edit: output seconds plus max(output seconds, combined input-video seconds capped at 30 and rounded up to the next whole second). Reference audio is not charged. Extension charges only new seconds. Input-video duration is verified before billing."){
    if(!clip) return "counted";
    if(job==="video-extend" || job==="extend") return "new_seconds";
    return ["", "edit", "video-edit", "reference-to-video"].includes(job) ? "counted" : "unsupported";
  }
  if(typeof p.billing==="string" && p.billing.includes("input/reference videos bill at ") && p.billing.includes("Motion control bills ")){
    if(clip && job==="motion-control") return "motion_source";
    if(clip && job==="edit") return "matching_output";
    // Auto detects extension or reference from the media. Both bill the requested output.
    return !clip || ["", "auto", "extend", "reference-to-video"].includes(job) ? "video_inputs" : "unsupported";
  }
  return null;
}

const outputSecondsOnly = job => job==="new_seconds" || job==="clamped_reference" || job==="reference_output";

function videoInputUsd(p, f, job, at, seconds, refs, dur, clip, within){
  if(job==="unsupported") return null;
  if(job==="direct_generation"){
    const route = p.providers?.fal, mode = f.providerMode, rate = at(route?.per_second);
    if(!mode || !Array.isArray(route?.modes) || !route.modes.includes(mode) || !rate) return null;
    return within(dur, p.minimum_billable_duration, p.maximum_billable_duration) ? rate*dur : null;
  }
  if(job==="summed_reference"){
    const rate = at(p.per_second), automatic = p.providers?.auto, input = Math.ceil(seconds + refs);
    if(!(rate>0) || (automatic && at(automatic.per_second)!==rate) || input>30) return null;
    return within(dur, p.minimum_billable_duration, p.maximum_billable_duration) ? rate*(dur+input) : null;
  }
  if(job==="requested_floor" || job==="auto_edit" || job==="reference_output"){
    const edit = _num(p.per_second_by_mode?.video_edit), reference = _num(p.per_second_by_mode?.reference_to_video_video);
    if(!(Number.isInteger(dur) && dur > 0)) return null;
    if(job==="reference_output") return reference > 0 ? reference * dur : null;
    if(!(edit > 0)) return null;
    const usd = edit * Math.max(dur, 3, Math.min(10, Math.ceil(seconds)));
    if(job!=="auto_edit") return usd;
    if(!(reference > 0)) return null;
    return Math.max(usd, reference * dur);
  }
  if(job==="clamped_edit" || job==="clamped_reference"){
    // The source rate applies to either upload mode. Only a direct edit follows its length.
    const rate = _num(p.source_video_per_second), edit = job==="clamped_edit";
    const length = edit ? Math.ceil(seconds) : dur;
    return rate > 0 && Number.isInteger(length) && length > 0 ? rate * Math.max(3, Math.min(edit ? 16 : 15, length)) : null;
  }
  const output = at(p.per_second_by_resolution);
  if(job==="rounded_reference"){
    const rate = at(p.per_second_by_mode_and_resolution?.["reference-to-video"]);
    const input = Math.ceil(seconds) + Math.ceil(refs), total = input + Math.ceil(dur);
    const max = _num(p.maximum_reference_video_seconds), limit = _num(p.maximum_combined_seconds_with_reference_video);
    return rate > 0 && dur > 0 && input <= max && total <= limit ? rate * total : null;
  }
  if(job==="counted" || job==="new_seconds"){
    const counted = at(p.video_input_per_counted_second_by_resolution);
    const length = f.duration==="auto" ? (clip && job==="counted" ? Math.ceil(seconds) : null) : dur;
    if(!within(length, 3, 30)) return null;
    if(job==="new_seconds") return output > 0 ? output * length : null;
    const input = Math.min(30, Math.ceil(seconds + refs));
    return counted > 0 ? counted * (length + Math.max(length, input)) : null;
  }
  // Happy Wan's duration setting applies to generation and extension. Editing
  // matches the source, and motion control charges only the driving video.
  const lo = _num(p.minimum_billable_duration), hi = _num(p.maximum_billable_duration);
  const input = at(p.input_video_per_second_by_resolution);
  if(!(lo > 0 && hi >= lo) || (clip && seconds < lo) || seconds + refs > hi) return null;
  if(job==="motion_source"){
    const rate = at(p.motion_control_per_second_by_resolution);
    return rate > 0 && !refs ? rate * seconds : null;
  }
  if(job!=="matching_output" && !within(dur, lo, hi)) return null;
  return input > 0 && output > 0 ? input * (seconds + refs) + output * (job==="matching_output" ? seconds : dur) : null;
}

// A source can be a separate charge, the only charge, or just required
// for an extension. Match the actual catalog terms, not the name of a step.
function videoSourceJob(p, fields, ctx){
  p = videoSourceTerms(p, fields);
  if(!p) return null;
  if(magixxPrice(p, fields)) return "magixx";
  if(TOPAZ_VIDEO_JOBS.has(fields?.model)) return fields.model;
  const clip = videoClipJob(p);
  if(clip) return clip;
  const inputJob = videoInputJob(p, fields?.modelOpts, true, false, ctx);
  if(inputJob) return inputJob;
  if(p.billing==="source rate x source-video seconds (rounded up, billed for at least 2 s) + output rate x output seconds, never below the minimum rate x (source + output seconds)") return "source_output";
  if(p.billing==="rate x (source-video seconds + output seconds), rounded up; standard bills the source for at least 2 s") return "variant";
  if(LANGUAGE_VIDEO_JOBS.has(fields?.model)) return fields.model;
  if(p.unit==="USD/input_video_second" && (p.per_second_by_resolution || p.minimum_billable_duration!=null)) return "measured";
  if(p.unit==="USD/driving_video_second") return "driving";
  if(p.unit==="USD/source_video_second") return "prorated";
  const o = fields?.modelOpts || {}, mode = o.mode && o.mode!=="auto" ? o.mode : o.task || "";
  if(p.unit==="USD/rounded_source_second" && o.mode==="video-edit") return "rounded";
  if(p.unit==="USD/added_second" && o.mode==="video-extend") return "added";
  if(p.video_edit==null && p.video_edit_billing==="input plus output seconds") return "input_output";
  if(VIDEO_CLIP_PRICING.has(fields?.model)) return fields.model;
  if(typeof mode!=="string") return null;
  if(o.mode==="reference-to-video"){
    const rule = p.with_video_reference?.billing;
    return typeof rule==="string" && rule.replace(/\s/g,"")==="output+max(ceil(2*output/3),ceil(sum(max(2,clip))))" ? "with_video_reference" : null;
  }
  const key = /^(video-)?extend$/.test(mode) ? "video_extend" : mode==="motion-control" ? "motion_control"
    : /^(auto|(video-)?edit)?$/.test(mode) ? "video_edit" : null;
  if(p.type==="seedance25-flash") return key;
  // Seedance 2.6 lists an exact formula per job. Other entries with
  // the same mode names use different terms.
  const rule = key && p?.[key]?.billing;
  if(typeof rule!=="string") return null;
  const expected = key==="video_extend" ? "new+max(ceil(2*new/3),min(30,ceil(source)))" : "max(4,ceil(source))";
  return rule.replace(/\s/g,"")===expected ? key : null;
}
// These edits have no output duration setting. Other models with similarly
// named rates charge for generated seconds, so opt in by model.
const VIDEO_CLIP_PRICING = new Map([
  ["grok-imagine-video-edit", "multiplier"], ["pruna-ai/p-video/edit", "draft"],
  ["video-music-remover", "flat"], ["seedvr2-video-upscaler", "resolution"],
  ["pruna-ai/p-video/animate", "resolution"], ["pixverse/motion-control/mimic", "motion"],
  ["openjutsu", "images"], ["black-forest-labs/flux-3/video-upscale", "upscale"],
]);
function openJutsuCount(opts){
  const names = ["image","imageUrl","image_url","imageDataUrl","images"];
  const keys = names.filter(k=> opts[k]!=null && opts[k]!=="" && !(Array.isArray(opts[k]) && !opts[k].length));
  if(!keys.length) return 0;
  if(keys.length!==1) return null;
  const pictures = keys[0]==="images" ? opts.images : [opts[keys[0]]];
  return Array.isArray(pictures) && pictures.every(s=> typeof s==="string" && s.trim()) ? pictures.length : null;
}
function videoClipUsd(rule, p, fields, seconds, tier, ctx, minimum){
  const low = _num(p.minimum_billable_duration), high = _num(p.maximum_billable_duration);
  if(!(low>0 && high>=low)) return null;
  if((rule==="motion" && seconds<low) || (seconds>high && ["motion","upscale","draft"].includes(rule))) return null;
  // Only the node's own resolution is fitted to the listed options. An
  // advanced option goes out unchanged and must have a rate of its own.
  const raw = fields.clipResolution;
  if(raw!=null) tier = rates=> typeof raw==="string" ? _num(rates?.[raw]) : null;
  const opts = fields.modelOpts || {};
  const setting = key=> opts[key] ?? ctx?.params?.[key]?.default ?? ctx?.defaults?.[key];
  let rate, extra = 0;
  if(rule==="multiplier"){
    const base = _num(p.base_price_per_second), factor = tier(p.resolution_multipliers);
    if(!(base>0 && factor>0)) return null;
    rate = base*factor;
  }else if(rule==="draft"){
    const draft = setting("draft") ?? false;
    if(![false,true,"false","true"].includes(draft)) return null;
    rate = _num(draft===true || draft==="true" ? p.draft_per_second : p.full_per_second);
  }else if(rule==="flat"){
    rate = _num(p.per_second);
  }else if(rule==="upscale"){
    const mode = setting("creativity");
    if(![0,1,"0","1"].includes(mode)) return null;
    const table = p.per_second_by_mode_and_resolution?.[+mode ? "creative" : "precise"];
    // The provider picks the output tier from the scaled clip. Quote the
    // highest rate in this mode, except for the card's minimum price.
    const rates = ["1080p","2k","4k"].map(key=> _num(table?.[key]));
    if(!rates.every(v=> v>0)) return null;
    rate = minimum ? Math.min(...rates) : Math.max(...rates);
  }else{
    rate = tier(p.per_second_by_resolution);
    if(rule==="images"){
      const fee = _num(p.per_image);
      const count = fields.sourceImage ? 1 : openJutsuCount(opts);
      const limit = _num((opts.swap_type==="object" ? p.object_images : p.character_images)?.max);
      if(!(fee>0) || count==null || (limit!=null && count>limit)) return null;
      extra = count*fee;
    }
  }
  return rate>0 ? rate*Math.max(low, Math.min(high, Math.ceil(seconds))) + extra : null;
}
// The app fits a saved setting to the current list when it sends the
// request. A listed option with no rate must never borrow a different rate.
function videoSourceOption(ctx, name, value){
  if(typeof value!=="string" && typeof value!=="number") return null;
  const options = ctx?.params?.[name]?.options;
  if(!Array.isArray(options) || !options.length) return value;
  const has = v=> options.some(o=> String(o?.value ?? o)===String(v));
  if(has(value)) return value;
  const def = videoSettingDefault(ctx, name);
  return has(def) ? def : null;
}
// The minimum is for the card only. Leave the run total unpriced until
// the source is known. The duration picker sets only the output length.
function videoSourceUsd(p, fields, key, dur, ctx, minimum=false, clip=true){
  p = videoSourceTerms(p, fields);
  if(key==="magixx") return magixxUsd(p, fields, ctx, minimum, "v2v");
  const positive = v=> (typeof v==="string" || typeof v==="number") && _num(v)>0 ? +v : null;
  const seconds = minimum ? 1 : positive(fields.inputVideoSeconds);
  const source = Math.ceil(seconds), res = p.default_resolution==="source" ? "source"
    : videoSourceOption(ctx, "resolution", fields.resolution || p.default_resolution);
  const at = rates=> typeof res==="string" ? positive(rates?.[res]) : null;
  const valid = (lo, hi)=> positive(lo) && positive(hi) && +lo<=+hi;
  const within = (n, lo, hi)=> Number.isInteger(n) && valid(lo, hi) && n>=lo && n<=hi;
  if(videoInputJob(p, fields.modelOpts, clip, true, ctx)){
    const output = positive(videoSourceOption(ctx, "duration", fields.duration || dur));
    const refs = fields.refVideos>0 ? positive(fields.referenceVideoSeconds) : 0;
    if(!minimum && !outputSecondsOnly(key) && ((clip && !seconds) || refs==null || savedVideoInputs(fields, clip))) return null;
    const floor = key==="counted" && fields.duration==="auto" ? 3 : positive(p.minimum_billable_duration) || 1;
    return videoInputUsd(p, fields, key, at, clip ? (minimum ? floor : seconds) : 0, minimum ? 0 : refs, output, clip, within);
  }
  if(!seconds) return null;
  if(key==="prorated"){
    const rate = positive(p.price_per_second), lo = positive(p.minimum_billable_duration), hi = positive(p.maximum_billable_duration);
    if(!rate || !valid(lo, hi) || (!minimum && (seconds<lo || seconds>hi))) return null;
    return rate*(minimum ? lo : seconds);
  }
  if(LANGUAGE_VIDEO_JOBS.has(key)) return languageVideoUsd(p, fields, key, seconds, ctx, minimum, positive);
  if(TOPAZ_VIDEO_JOBS.has(key)) return topazVideoUsd(p, key, seconds, res);
  if(key.startsWith("clip_")) return videoClipJobUsd(p, fields, key, seconds, res, ctx, minimum);
  if(key==="measured" || key==="driving" || key==="rounded"){
    const lo = key==="rounded" ? p.min_seconds : p.minimum_billable_duration;
    const hi = key==="rounded" ? p.max_seconds : p.maximum_billable_duration;
    const rate = key==="measured" ? at(p.per_second_by_resolution) : positive(key==="driving" ? p.price_per_second : p.per_second);
    if(!rate || !valid(lo, hi) || (seconds>hi && (key==="driving" || /are refused/.test(p.billing)))) return null;
    return rate*Math.max(lo, Math.min(hi, source));
  }
  if(key==="input_output"){
    // Standard and Turbo list an edit rate only. An extension cannot
    // use it or fall back to the generation rate.
    const { mode, task } = fields.modelOpts || {};
    const job = mode==null || mode==="" || mode==="auto" ? task ?? "" : mode;
    if(!["","auto","edit","video-edit"].includes(job)) return null;
    const output = positive(videoSourceOption(ctx, "duration", fields.duration ?? p.default_duration));
    const rate = at(p.video_edit_per_second_by_resolution);
    if(!rate || !within(output, p.min_duration ?? 1, p.max_duration ?? Number.MAX_SAFE_INTEGER)) return null;
    // No rounding or minimum is listed for the source. Until measured,
    // only the requested output contributes to the card's lower bound.
    return rate*(output + (minimum ? 0 : seconds));
  }
  if(key==="with_video_reference"){
    // Only the Video edit step's main clip has a measured duration here.
    // A saved list may also go out in a downloaded app, with unknown lengths.
    const extra = VIDEO_REF_KEYS.refvideo.some(k=>{
      const v = fields.modelOpts?.[k];
      return v!=null && !(Array.isArray(v) && !v.length) && !(typeof v==="string" && /^(?:\[\s*\])?$/.test(v.trim()));
    });
    const job = p.with_video_reference, rate = at(job.per_second_by_resolution);
    const max = positive(job.max_reference_seconds), output = positive(videoSourceOption(ctx, "duration", fields.duration ?? p.default_duration));
    if(extra || fields.extraVideoInput || fields.refVideos>0 || !rate || !max || seconds>max || !within(output, p.min_duration, p.max_duration)) return null;
    return rate*(output + Math.max(Math.ceil(2*output/3), 2, source));
  }
  if(VIDEO_CLIP_PRICING.has(key)) return videoClipUsd(VIDEO_CLIP_PRICING.get(key), p, fields, seconds, at, ctx, minimum);
  dur = positive(videoSourceOption(ctx, "duration", fields.duration || dur));
  if(key==="added"){
    const rate = positive(p.per_second), min = positive(p.min_source_seconds);
    if(!rate || !min || (!minimum && seconds<min) || !within(dur, p.min_seconds, p.max_seconds)) return null;
    return rate*dur;
  }
  if(key==="variant" || key==="source_output"){
    if(!Number.isInteger(dur)) return null;
    if(key==="variant"){
      const variant = fields.modelOpts?.variant ?? ctx?.defaults?.variant ?? ctx?.params?.variant?.default;
      if(variant!=="standard" && variant!=="turbo") return null;
      const rate = at(p[variant+"_per_second_by_resolution"]);
      return rate ? rate*(dur + (variant==="standard" ? Math.max(2, source) : source)) : null;
    }
    const input = positive(p.source_video_per_second), output = at(p.output_per_second_by_resolution);
    const floor = at(p.minimum_per_second_by_resolution), billed = Math.max(2, source);
    return input && output && floor ? Math.max(input*billed + output*dur, floor*(billed+dur)) : null;
  }
  if(p.type==="seedance25-flash"){
    const edit = key==="video_edit", job = edit ? p : p[key];
    const rate = at(edit ? p.video_edit_per_second_by_resolution : job?.per_second_by_resolution);
    if(!rate) return null;
    const lo = edit ? p.min_duration : job.min_source_duration, hi = edit ? p.max_duration : job.max_source_duration;
    const clip = minimum ? +lo : seconds;
    if(!within(clip, lo, hi)) return null;   // 2.5 Flash refuses fractional clips
    if(key!=="video_extend") return rate*clip;
    const min = positive(job.minimum_billable_source_seconds);
    if(!min || job.minimum_source_fraction_of_output!=="2/3" || !within(dur, job.min_duration, job.max_duration)) return null;
    return rate*(dur + Math.max(clip, min, Math.ceil(2*dur/3)));
  }
  const rate = at(p[key]?.per_second_by_resolution);
  if(!rate) return null;
  if(key!=="video_extend") return rate*Math.max(4, source);
  const low = _num(p.min_duration), high = _num(p.max_duration);
  if(!Number.isInteger(dur) || dur<(low || 1) || (high!=null && dur>high)) return null;
  return rate*(dur + Math.max(Math.ceil(2*dur/3), Math.min(30, source)));
}
const LANGUAGE_VIDEO_JOBS = new Set(["veed/dubbing","veed/dubbing/pro","veed/reframe","veed/subtitles",
  "ai-video-editor/video-translator","ai-video-editor/video-captioner"]);

// Use the source, never the edit's output size. A portrait clip can be 1080p too.
function above1080p(size, positive){
  const w = positive(size?.width), h = positive(size?.height);
  if(w && h) return Math.min(w, h)>1080;
  const tier = typeof size?.resolution==="string" ? size.resolution.trim().toLowerCase() : "";
  if(/^[1-9]\d*p$/.test(tier)) return parseInt(tier,10)>1080;
  return /^(?:2|4|8)k$/.test(tier) ? true : null;
}

function languageVideoUsd(p, fields, key, seconds, ctx, minimum, positive){
  const floor = p.minimum==null ? 0 : ["string","number"].includes(typeof p.minimum) ? _num(p.minimum) : null;
  if(floor==null || floor<0) return null;
  if(key!=="veed/subtitles"){
    const minutes = key.startsWith("ai-video-editor/"), reframe = key==="veed/reframe";
    const limit = positive(minutes ? p.maxMinutes : p.maxSeconds);
    const rate = positive(minutes || reframe ? p.pricePerMinute : p.pricePerSecond);
    if(!limit || !rate) return null;
    if(seconds>limit*(minutes ? 60 : 1) && key!=="ai-video-editor/video-captioner") return null;
    // Reframe rounds seconds before counting started minutes. Only Captioner truncates long clips.
    const units = minutes ? Math.min(limit, Math.ceil(seconds/60))
      : reframe ? Math.max(1, Math.ceil(Math.round(seconds)/60)) : Math.ceil(seconds);
    return Math.max(floor, rate*units);
  }
  const low = positive(p.minimum_billable_seconds), high = positive(p.maximum_billable_seconds);
  const base = positive(p.base_price_per_minute), large = positive(p.above_1080p_multiplier);
  const animated = positive(p.dynamic_preset_multiplier), extra = positive(p.translation_surcharge_per_minute);
  if(!low || high<low || seconds>high || !base || large<1 || animated<1 || !extra) return null;
  const opts = fields.modelOpts || {}, param = ctx?.params?.preset;
  const preset = opts.preset ?? ctx?.defaults?.preset ?? param?.default;
  const label = Array.isArray(param?.options) && param.options.find(o=> o?.value===preset)?.label;
  const dynamic = typeof label==="string" && label.trim() ? /\bdynamic\b/i.test(label) : null;
  const above = above1080p(fields.inputVideoSize, positive);
  const translation = opts.translation_language ?? ctx?.defaults?.translation_language ?? "";
  if(typeof translation!=="string") return null;
  // Unknown tiers use the lower rate for a picker floor and the higher one for a run estimate.
  const rate = base*((above ?? !minimum) ? large : 1)*((dynamic ?? !minimum) ? animated : 1);
  return Math.max(floor, Math.max(low, Math.ceil(seconds))*(rate+(translation.trim() ? extra : 0))/60);
}

function videoSourceFloor(p, fields, key, model){
  const sp = model?.supported_parameters, ctx = sp ? { params:sp.parameters || sp, defaults:sp.defaults } : model;
  const f = videoDefaultFields(videoClipFields(p, fields), ctx);
  return videoSourceUsd(p, f, key, pickDur(p, {}, f), ctx, true);
}
function videoReferenceNotice(job, fields){
  const unsupported = job==="direct_generation" || job==="unsupported" || fields.referenceVideoSeconds>0
    || (job==="summed_reference" && fields.referenceVideoSeconds===0 && !savedVideoInputs(fields));
  return t(unsupported ? "Video price unavailable" : "Video duration needed");
}
// Once we have a length, a missing price means an unsupported length or tier.
function videoPriceNotice(model, fields, job, n, g){
  // LTX jobs can be identified by ID before the model list arrives.
  if(!model) return "";
  const p = model.pricing;
  if(job){
    const entry = model.params || typeof videoEntry!=="function" ? model : videoEntry(model);
    const f = inputVideoFieldsForNode(p, fields, n, g, null, entry);
    if(n.type!=="vedit" && job!=="magixx") return videoReferenceNotice(job, f);
    if(f.inputVideoSeconds>0 || (!ltxSource(job) && videoSourceFloor(p, f, job, model)==null)) return t("Video price unavailable");
  }
  return job || p?.unit==="input_video_second" || p?.rates_per_second?.video_edit_quality ? t("Video duration needed") : "";
}
// Preserve fractional cents, including PixVerse's five-decimal provider rates.
function videoPartialCent(usd){
  return Math.abs(usd*100 - Math.round(usd*100))>1e-8;
}
function videoSourceAmount(usd){
  return usd.toFixed(5).replace(/(\.\d\d\d*?)0+$/, "$1");
}

// A wired list replaces a saved list under that key only. Other saved
// reference URLs have no measured lengths.
function savedVideoInputs(f, edit=false){
  const names = [...VIDEO_REF_KEYS.refvideo, "videos", "video_urls"];
  if(!edit) names.push("videoUrl", "videoDataUrl", "video_url");
  return names.some(k=> k!==f.referenceVideoKey && savedVideoMedia(f.modelOpts?.[k]));
}
function savedVideoMedia(value){
  return value!=null && !(Array.isArray(value) && !value.length)
    && !(typeof value==="string" && /^(?:\[\s*\])?$/.test(value.trim()));
}
// PixVerse's direct route takes text or one starting frame, without image or sound references.
function directVideoMode(nodeFilter, opts, refOn){
  const selected = value=> typeof value==="string" ? value.trim().toLowerCase() : value;
  if((nodeFilter && !["t2v","i2v"].includes(nodeFilter)) || ![undefined, null, "", "generate"].includes(selected(opts?.task))) return null;
  const has = k=> savedVideoMedia(opts?.[k]);
  const extras = [...VIDEO_REF_KEYS.ref, ...VIDEO_REF_KEYS.refaudio, "images", "image_urls", "audios", "audio_urls", "audioUrl", "audioDataUrl", "last_image"];
  if(refOn || extras.some(has)) return null;
  const saved = nodeFilter==="i2v" ? [] : ["imageUrl", "imageDataUrl", "image", "image_url"].filter(has);
  if(saved.length>1 || saved.some(k=> typeof opts[k]!=="string")) return null;
  const mode = nodeFilter==="i2v" || saved.length ? "image-to-video" : "text-to-video";
  return [undefined, null, "", "auto", mode].includes(selected(opts?.mode)) ? mode : null;
}
function videoReferenceJob(p, fields){
  return videoInputJob(p, fields.modelOpts, false, fields.refVideos>0 || savedVideoInputs(fields));
}
// Undefined leaves the other pricing rules in charge. Null means a job
// has a known formula but a rate or a length is missing.
function videoSourceQuote(p, f, dur, videoOn, nodeFilter, ctx, refOn){
  const clip = nodeFilter==="v2v" || (!nodeFilter && videoOn);
  const job = clip ? videoSourceJob(p, f, ctx) : videoReferenceJob(p, f);
  if(job==="direct_generation") f = { ...f, providerMode:directVideoMode(nodeFilter, f.modelOpts, refOn || f.extraVideoInput) };
  if(job) return videoSourceUsd(p, f, job, dur, ctx, false, clip);
}
function videoNoticeJob(p, fields, n, g){
  if(ltxSource(fields?.model)) return fields.model;
  if(n.type==="vedit" || magixxPrice(p, fields)) return videoSourceJob(p, fields);
  return videoInputJob(p, fields.modelOpts, false, savedVideoInputs(fields) ||
    g.links.some(l=> l.to.node===n.id && /^refvideo\d*$/.test(l.to.port)));
}
// Only inspect a link after the reader has opened it. Local uploads and
// finished outputs can supply metadata as soon as the video is wired.
const INPUT_VIDEO_SIZES = new Map();
function inputVideoFieldsForNode(pricing, fields, n, g, sourceSettings, entry){
  if(n && magixxPrice(pricing, fields)){
    const wired = {}, lengths = [];
    let inputVideoSeconds = null;
    for(const l of g?.links || []){
      if(l.to.node!==n.id) continue;
      const src = g.nodes?.find(s=> s.id===l.from.node), port = l.to.port;
      if(typeof optNode==="function" && leftEmpty(src)) continue;
      wired[port] = true;
      if(port==="video" ? !magixxExtend(fields.modelOpts) : videoPortWord(port)==="refvideo"){
        const seconds = videoLinkFacts(l, g, sourceSettings).seconds;
        if(port==="video") inputVideoSeconds = seconds;
        else lengths.push(seconds);
      }
    }
    const plan = magixxPlan(n.type, fields.modelOpts, wired);
    return { ...fields, inputVideoSeconds, magixx:{ ...plan, lengths, source:!!wired.video } };
  }
  if(VIDEO_CLIP_PRICING.has(fields?.model) || ltxSource(fields?.model)){
    // The runner drops blank, zero and non-scalar dimension settings.
    const set = v=> typeof v==="string" ? Number(v)!==0 : Number.isFinite(v) && v!==0;
    const resolution = set(fields.resolution) ? fields.resolution : null, saved = fields.modelOpts?.resolution;
    fields = { ...fields, resolution, clipResolution:resolution==null && set(saved) ? saved : null };
  }
  const edit = n?.type==="vedit", job = edit && videoSourceJob(pricing, fields, entry);
  const timed = n && videoInputJob(pricing, fields.modelOpts, edit, true, entry);
  if(!pricing || outputSecondsOnly(timed)
      || (!timed && pricing.unit!=="input_video_second" && !pricing.rates_per_second?.video_edit_quality && !job)) return fields;
  const links = n && g?.links?.filter(l=> l.to.node===n.id) || [];
  if(!edit && n && pixverseFal(fields.model, fields.modelOpts)){
    const find = id=> g?.nodes?.find(s=> s.id===id);
    const ports = links.filter(l=> typeof optNode!=="function" || !leftEmpty(find(l.from.node))).map(l=> l.to.port);
    const inputs = plannedVideoInputs({ ...n, fields }, { id:fields.model }, ports, g?.links || [], find);
    // A generic price query can omit the prompt. Validate any known prompt,
    // and ignore a stale saved value while an upstream step writes its own.
    const bad = pixverseFalProblem(n.type, fields.modelOpts, inputs, { prompt:fields.prompt ?? true });
    return { ...fields, extraVideoInput:!!bad };
  }
  if(timed==="unsupported" && !edit && videoInputJob(pricing, fields.modelOpts, false, false)==="direct_generation")
    return { ...fields, extraVideoInput:links.some(l=> /^(?:ref(?:audio|video)?\d*|endframe)$/.test(l.to.port)) };
  const main = links.filter(l=> l.to.port==="video");
  if(job==="with_video_reference" && links.some(l=> l!==main[0] && /^(video|refvideo\d*)$/.test(l.to.port)))
    return { ...fields, inputVideoSeconds:null, extraVideoInput:true };
  const { seconds, size } = videoLinkFacts(main[0], g, sourceSettings);
  if(!timed) return { ...videoClipFields(pricing, fields), inputVideoSeconds:seconds,
    ...(fields?.model==="veed/subtitles" || ltxSource(fields?.model) ? { inputVideoSize:size } : {}) };
  const takes = entry && videoPorts(n.type, entry, fields.modelOpts).refvideo;
  const refs = takes ? links.filter(l=> /^refvideo\d*$/.test(l.to.port))
    .sort((a,b)=> portIdx(a.to.port)-portIdx(b.to.port)).slice(0,takes.cap) : [];
  const sum = new Set(refs.map(l=>l.to.port)).size===refs.length
    ? refs.reduce((sum,l)=> sum + (videoLinkFacts(l, g, sourceSettings).seconds || NaN), 0) : null;
  return { ...fields, inputVideoSeconds:edit && main.length===1 ? seconds : null,
    referenceVideoSeconds:Number.isFinite(sum) ? sum : null, referenceVideoKey:refs.length ? takes.key : null };
}
function videoLinkFacts(link, g, sourceSettings){
  const source = link && g.nodes?.find(s=> s.id===link.from.node);
  // An editor can still show the previous result after a setting changed.
  // Its measured duration applies only when Run can reuse that result.
  const held = source?.out?.video;
  const url = source?.fields?.video || (source?.fields?.url && openedLink(source))
    || (held && (typeof currentResult!=="function" || currentResult(source)) ? held : "");
  // A Choice or Text may have changed the source duration since the card
  // was saved. Use the same fitted settings as the source's own quote.
  const hint = sourceSettings?.get(source?.id) || (source && g.links.some(l=> l.to.node===source.id && l.to.port==="duration")
    && typeof effectiveModelFields==="function" ? effectiveModelFields(quoteVideoNode(source)) : source?.fields);
  return { seconds:videoPriceSeconds(hint?.duration, inputVideoMeasuredSecs(url)), size:INPUT_VIDEO_SIZES.get(url) || hint };
}

// Source-video billing is distinct from a requested output duration. Never use
// maximum_seconds (an input limit) or the node's legacy five-second default as money.
function inputVideoPriceFields(pricing, fields, source, measuredSeconds){
  if(!pricing || (pricing.unit!=="input_video_second" && !pricing.rates_per_second?.video_edit_quality && !videoSourceJob(pricing, fields))) return fields;
  const seconds = videoPriceSeconds(source?.fields?.duration, measuredSeconds);
  if(fields?.model==="veed/subtitles" || ltxSource(fields?.model))
    return { ...fields, inputVideoSeconds:seconds, inputVideoSize:source?.size || source?.fields };
  return { ...videoClipFields(pricing, fields), inputVideoSeconds:seconds };
}
function videoPriceSeconds(duration, measuredSeconds){
  const measured = _num(measuredSeconds), hint = typeof duration==="number" || typeof duration==="string" ? _num(duration) : null;
  return measured>0 ? measured : (hint>0 ? hint : null);
}

// The declared mode can select a reference or extension price without a
// wire. MAGIXX counts each input separately, including references saved in options.
function videoRequestUsd(p, fields, audioOn, refCount, videoWired, nodeFilter, ctx){
  const f = videoDefaultFields(videoClipFields(p, fields), ctx);
  if(ltxSource(f.model)) return ltxVideoUsd(p, f, ctx);
  // Even a picker without a node or source must not quote the five-second example.
  if(p.unit==="USD/source_video_second") return videoSourceUsd(p, f, "prorated", null, ctx);
  if(magixxPrice(p, f)) return magixxUsd(p, f, ctx, false, nodeFilter, videoWired, refCount);
  const mode = String(f.modelOpts?.mode || "");
  const refOn = refCount>0 || f.refVideos>0 || /reference/i.test(mode);
  const videoOn = !!videoWired || /extend/i.test(mode);
  return videoBaseUsd(p, f, audioOn, refOn, videoOn, nodeFilter, ctx);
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

// The setting that turns sound on, for videoAudioOn. Kling and SkyReels call it sound.
const AUDIO_SWITCH_RE = /audio|^((generate|with|enable)_?)?sound$/i;

// ---- Prices listed under the name of what they cover ----
// Newer entries spell a rate out: price_per_second {480p, 1080p}, turbo_image_to_video_per_second,
// without_audio_per_second_by_resolution, up_to_5s_by_resolution. This reads the one the run is billed at.
// run: { dur, audio, image, video, refs, refVideos }: seconds, sound on, starts from a picture or a clip, wired
// references. A wired clip counts as long as the new one. null: the entry has no such price.
function videoListedUsd(p, f, run){
  const o = f.modelOpts || {}, tier = String(o.variant || o.mode || p.default_mode || ""), dur = run.dur;
  const rate = (v)=>{
    if(!v || typeof v!=="object") return _num(v);
    const modes = Object.values(v).every(x=> x && typeof x==="object");   // { precise: { 1080p: … }, creative: … }
    return pickByRes(modes ? v[Object.values(o).find(x=> v[x])] || Object.values(v)[0] : v, f.resolution, p.default_resolution);
  };
  const byLength = (v)=>{ const all = Object.keys(v).sort((a,b)=> parseFloat(a)-parseFloat(b)); return v[all.find(k=> parseFloat(k)>=dur) || all[all.length-1]]; };
  // The listed names that fit, narrowed by the words that describe this run.
  const pick = (re)=>{
    let keys = Object.keys(p).filter(k=> re.test(k));
    for(const [word, on] of [["reference_video", run.refVideos>0 || run.video], ["with_audio", run.audio], ["fast", tier==="fast"], ["turbo", tier==="turbo"], ["image_to_video", run.image]]){
      const fit = keys.filter(k=> k.includes(word)===!!on); if(fit.length) keys = fit; }
    return keys[0];
  };
  const least = (usd)=> usd==null ? null : Math.max(usd, _num(p.minimum) || 0);
  const pictures = run.refs>0 && p.reference_to_video && p.reference_to_video.per_image_count;
  if(pictures) return _num(pictures[Object.keys(pictures).find(k=> +k>=run.refs) || Object.keys(pictures).pop()]);
  const clip = pick(/_per_duration$|^per_duration_by_resolution$|^with(out)?_audio$/), clips = clip && p[clip];
  if(clips && typeof clips==="object") return least(/^\d+s?$/.test(Object.keys(clips)[0])
    ? rate(byLength(clips)) : _num(byLength(pickObjByRes(clips, f.resolution, p.default_resolution) || {})));
  const steps = Object.keys(p).filter(k=> /up_to_\d+s_by_resolution$/.test(k));
  if(steps.length){ const top = (k)=> +/up_to_(\d+)s/.exec(k)[1]; return least(rate(p[steps.sort((a,b)=> top(a)-top(b)).find(k=> top(k)>=dur) || steps[steps.length-1]])); }
  if(p.per_megapixel!=null && p.megapixels_by_resolution)
    return _num(tier==="hdr" || videoLoraOn(f) ? p.hdr_or_lora_per_megapixel ?? p.per_megapixel : p.per_megapixel) * rate(p.megapixels_by_resolution) * (dur*(_num(f.fps) || _num(p.default_frames_per_second) || 24) + 1);
  const minute = _num(p.pricePerMinute ?? p.base_price_per_minute);
  if(minute!=null) return minute * Math.ceil(dur/60);
  const key = pick(/^(?!.*(minimum|maximum|transition|source|input)).*per_(requested_)?second(_by_resolution|_by_mode_and_resolution)?$|^pricePerSecond$/);
  const each = key ? rate(p[key]) : null; if(each==null) return null;
  const secs = Math.max(_num(p.minimum_seconds ?? p.minimum_billable_duration ?? (key.includes("reference_video") ? p.reference_video_minimum_billable_duration : null)) || 0, Math.min(dur, _num(p.maximum_seconds ?? p.maximum_billable_duration) || dur));
  const source = run.video ? rate(p.source_video_per_second ?? p.input_video_per_second) : null;
  if(source!=null && p.video_edit_billing) return least(source*secs);   // an edit is billed by the clip alone
  const both = run.video && /\(source-video seconds \+ output/i.test(p.billing || "");
  const floor = run.refVideos>0 ? rate(p[key.replace("output_per_second", "minimum_per_output_second")]) : run.video ? 2*(rate(p.minimum_per_second_by_resolution) || 0) : 0;
  return least(Math.max(each*secs*(both ? 2 : 1) + (source || 0)*dur, (floor || 0)*secs));
}

// An edit, a longer clip, borrowed motion and wired references can each have a rate of their own, and a clip that goes
// in is often billed for its own seconds too. Without a source rule above, each wired clip counts as long
// as the new video. clip: something is wired into the step's video port. f.refs and f.refVideos: how many references are
// wired. null: the entry has no such rule, so the new video alone is billed.
function videoJobUsd(p, f, dur, clip){
  const at = (v)=> v && typeof v==="object" ? pickByRes(v.per_second_by_resolution || v, f.resolution, p.default_resolution) : _num(v);
  const o = f.modelOpts || {}, job = String(o.mode && o.mode!=="auto" ? o.mode : o.task || "");
  const longer = /extend/.test(job), refs = /reference/.test(job);
  if(clip){
    const moved = /motion/.test(job) ? at(p.motion_control ?? p.motion_control_per_second_by_resolution) : null;
    if(moved!=null) return moved*dur;
    // MiniMax H3 bills "auto" by its output rate, so its edit and extend rates wait until the job is named.
    const own = longer ? p.video_extend ?? p.video_extend_per_second_by_resolution
      : !refs && (p.output_per_second==null || /edit/.test(job)) ? p.video_edit ?? p.video_edit_per_second_by_resolution : null;
    const both = longer ? /source/i.test((own && own.billing) || "") : /input plus output/i.test(p.video_edit_billing);
    if(at(own)!=null) return at(own)*dur*(both ? 2 : 1);
  }
  // Without an edit rate the clip is one more reference video.
  const clips = (clip && (refs || !(p.video_edit ?? p.video_edit_per_second_by_resolution)) ? 1 : 0) + (f.refVideos || 0);
  if(!(clips || f.refs>0) || p.lora && videoLoraOn(f)) return null;
  const named = longer ? null : at((p.reference_mode || {}).per_second);
  if(named!=null) return named*dur;
  // "5 reference seconds plus generated output seconds", "first up to 5 seconds of input video plus …"
  const rule = (p.mode_billing || {})[clips ? "reference_to_video_with_video" : "reference_to_video_image_only"] || "", more = /(\d+)[^.]* seconds.* plus /.exec(rule);
  if(more) return at(p.per_second_by_resolution)*(dur + (/up to/.test(rule) ? Math.min(+more[1], dur) : +more[1]));
  if(!clips) return null;
  const says = [p.billing, p.note, p.formula, p.video_reference_billing, p.reference_video_billing].join(" ");
  const cap = /(\d+) ?s(?:econds)? (?:combined|total)|capped at (\d+)/i.exec(says) || [];
  const most = _num(p.max_reference_video_seconds ?? p.maximum_reference_video_seconds ?? (p.with_video_reference || {}).max_reference_seconds ?? cap[1] ?? cap[2]);
  const secs = Math.min(clips*dur, most || Infinity);
  const counted = longer ? null : at(p.video_input_per_counted_second_by_resolution);
  if(counted!=null) return counted*(dur + Math.max(dur, secs));
  const mixed = at(p.with_video_reference ?? p.video_reference_per_second_by_resolution);
  if(mixed!=null) return mixed*(dur + Math.max(p.with_video_reference ? Math.ceil(2*dur/3) : 0, secs));
  const own = "text_to_video_with_reference_video_", all = !longer && /\+[^.]*reference[ -]video/i.test(says) ? at(p.per_second ?? p.per_second_by_resolution) : null;
  const input = all ?? at(p.reference_video_input_per_second ?? p[own+"input_per_second"] ?? p.input_video_per_second_by_resolution);
  const output = all ?? at(p[own+"output_per_second"] ?? p.output_per_second ?? p.per_second_by_resolution);
  return input==null || output==null ? null : Math.max(input*secs + output*dur, (at(p[own+"minimum_per_output_second"]) || 0)*dur);
}

// What wired reference pictures add to the bill: a fee for each, or only for those past the included ones.
function videoRefFeeUsd(p, f){
  const each = _num(p.reference_image_price ?? (p.reference_mode || {}).per_reference_image);
  if(each!=null) return each*(f.refImages || 0);
  return p.extra_reference_image==null || videoLoraOn(f) ? 0 : _num(p.extra_reference_image)*Math.max(0, (f.refImages || 0) - (_num(p.included_reference_images) || 0));
}

// The last resort for an entry nothing above understands: its lowest price. A name with "second" in it scales with
// the length. A limit or a count (maximum_seconds, supported_durations, outputs) is not money.
function genericScanUsd(p, dur){
  let perSec=null, flat=null;
  (function walk(o, key){
    if(o==null) return;
    if(typeof o==="number"){ if(o>0 && o<500){ if(/second|persec/i.test(key)) perSec=Math.min(perSec??Infinity,o); else flat=Math.min(flat??Infinity,o); } return; }
    if(typeof o==="object") for(const k of Object.keys(o))
      if(/per/i.test(k) || !/(durations?|seconds|minutes|outputs|frames|bytes|limits|multipliers?)$/i.test(k)) walk(o[k], k);
  })(p, "");
  if(perSec!=null) return perSec*dur;
  if(flat!=null) return flat;
  return null;
}

// ---- The extra inputs of a video step ----
// A video model can take more than the picture or clip its step always sends: an end frame, reference pictures,
// clips and sounds, a sound for the lips, a second voice, named people. Its catalog entry says which ones and under
// what name. A step shows a port for exactly those, and a run sends each wire under that name.
// it is { id, params, defaults, pricing, mods, description, startEndFrames, t2v }. No params: the catalog has no such model.
const VIDEO_REF_KEYS = {
  ref:["reference_images","reference_image_urls","referenceImages"],
  refvideo:["reference_videos","reference_video_urls","referenceVideos"],
  refaudio:["reference_audios","reference_audio_urls","reference_audio","referenceAudios"]
};
// The ports a step can grow. Which of them a model gets is up to videoPorts.
const VIDEO_EXTRA_PORTS = {
  tvideo:/^((ref|refvideo|refaudio)\d*|(presenter|guest)_(image|audio)|background_music|multi_prompt|keyframes)$/,
  ivideo:/^(endframe|(ref|refvideo|refaudio|middle)\d*|multi_prompt|element_list|keyframes)$/,
  vedit:/^(endframe|audio|look|(ref|refvideo|refaudio|keyframe)\d*|(presenter|guest)_(image|audio)|background_music)$/,
  lipsync:/^audio2$/
};
const isVideoExtraPort = (type, port)=> !!VIDEO_EXTRA_PORTS[type]?.test(port);
const VIDEO_LIST_PORT_RE = /^(ref|refvideo|refaudio)\d*$/;
// Pictures at moments of the clip: keyframe, keyframe2 … each with a time of its own, and middle1, middle2 … in order.
const VIDEO_FRAME_PORT_RE = /^(keyframe|middle)\d*$/;
const videoPortWord = (port)=> { const m = VIDEO_LIST_PORT_RE.exec(port) || VIDEO_FRAME_PORT_RE.exec(port); return m ? m[1] : port; };
// Settings that take a list as JSON text: shots, saved elements, pictures at set moments. A Text or LLM step writes it.
const VIDEO_JSON_PORT_RE = /^(multi_prompt|element_list|keyframes)$/;
// What an extra port takes: image, video, audio or text.
function videoPortType(port){
  const word = videoPortWord(port);
  if(VIDEO_JSON_PORT_RE.test(port)) return "text";
  return word==="refvideo" ? "video" : /audio|music/.test(word) ? "audio" : "image";
}
/* Catalog showWhen gate. A param descriptor may carry showWhen:{otherKey: value | [values]}
   (OpenJutsu: target/change_to only when swap_type is "object", role_1..4 only when it is
   "character"; P-Video 2 Pro, LTX extend_mode, PixVerse effect/cameraMovement do the same).
   The knob applies only when EVERY referenced param's current value — the stored modelOpts value,
   else the catalog default, else a select's first option — is one of the allowed values. A
   controller the catalog doesn't describe can't be judged, so it never hides anything. */
function showWhenOK(sw, cur, it){
  if(!sw || typeof sw!=="object") return true;
  const p = (it && it.params) || {}, dflt = (it && it.defaults) || {};
  for(const [k, allowed] of Object.entries(sw)){
    const d = p[k];
    let v = (cur && cur[k]!=null && cur[k]!=="") ? cur[k]
          : dflt[k]!=null ? dflt[k]
          : (d && d.default!=null) ? d.default
          : (d && (d.type==="select" || ((d.type==="string" || d.type==="text") && Array.isArray(d.options) && d.options.length)) && Array.isArray(d.options) && d.options[0]) ? d.options[0].value
          : (d && (d.type==="switch" || d.type==="boolean")) ? false
          : undefined;
    if(v===undefined) continue;                                 // unknown controller → permissive
    const list = Array.isArray(allowed) ? allowed : [allowed];
    if(!list.some(a=> String(a)===String(v))) return false;
  }
  return true;
}
// What a model cannot run without, read from its raw catalog entry: "audio", "video", "picture", "photo" (a reference picture the
// entry has no setting for), "quote" (a price agreed to beforehand) or "textOnly:<filter>" (the step would send media this model cannot use).
function videoNeeds(m){
  const sp = m.supported_parameters || {}, pp = sp.parameters || sp, c = m.capabilities || {}, tags = (m.tags || []).map(x=> String(x).toLowerCase()), about = m.description || "";
  const { modality, input_modalities:listed } = m.architecture || {};
  const mods = modality ? String(modality).split("->")[0].split("+") : Array.isArray(listed) ? listed : [];
  const takes = (x)=> mods.includes(x), out = [];
  // Reference models take pictures, clips or sounds as they come. A few talking heads list their picture or clip but not the voice.
  const refs = /reference-to-video/i.test(m.id || "") || ["reference_images", "reference_audios", "reference_audio", "reference_audio_urls"].some(k=> k in pp);
  const face = mods.length===1 && !takes("audio") && (tags.includes("avatar") || tags.includes("talking-avatar"));
  if(tags.includes("audio-driven") || (!takes("text") && !refs && (takes("audio") || face) && !/optional audio/i.test(about))) out.push("audio");
  // Some models that only edit or lengthen a clip say they start from words too.
  const jobs = (Array.isArray(pp.task?.options) ? pp.task.options : []).map(o=> o && o.value).filter(Boolean);
  if((pp.videoUrl || {}).required || (jobs.length && jobs.every(v=> /^(edit|extend)$/.test(v))) || (takes("video") && !refs && !(takes("text") && takes("image")))) out.push("video");
  if(c.image_to_video && c.text_to_video===false && !refs && !takes("video") && !takes("text")) out.push("picture");
  if(!takes("image") && !Object.keys(pp).some(k=> /image|photo/i.test(k)) && /\b(using|with)\b[^.;]*\breference (photo|image|picture)/i.test(about) && !/optional [^.]*\bimage/i.test(about)) out.push("photo");
  if(pp.quote_token?.required) out.push("quote");
  // The model picker can be bypassed by a saved graph or a wire. A step
  // sending a frame, clip or voice cannot use an explicitly text-only row.
  // A conflicting media input or a named alternate job takes precedence.
  if(c.text_to_video===true && c.image_to_video===false && m.i2v!==true && mods.length===1 && takes("text")
      && !(Array.isArray(listed) && listed.some(kind=> kind!=="text")) && !videoRefsPriced(m)){
    const picture = (s)=> typeof s==="string" && /image|photo|reference/i.test(s);
    for(const filter of ["i2v","v2v","avatar"]){
      const voice = filter==="avatar", clip = filter==="v2v";
      if(voice && c.audio_input!==false || clip && c.video_to_video!==false) continue;
      const job = (s)=> picture(s) || typeof s==="string" && (voice && /avatar|lip[-_]?sync/i.test(s) || clip && /edit|extend|motion-control/i.test(s));
      if(job(m.id) || tags.some(job) || clip && Array.isArray(m.supported_tasks) && m.supported_tasks.some(job)) continue;
      const input = (k)=> picture(k) || typeof k==="string" && (
        voice && /^(?:(?:input|source|left|right)_?)?(audio|voice)(?:_?data)?(?:_?url)?$/i.test(k)
        || clip && /^(?:(?:input|source)_?)?video(?:_?data)?(?:_?url)?$/i.test(k));
      const supplied = Object.entries(pp).some(([k,p])=> input(k) || Array.isArray(p?.aliases) && p.aliases.some(input)
        || /^(mode|generation_mode|task)$/.test(k) && Array.isArray(p?.options) && p.options.some(o=> job(o?.value ?? o)));
      if(!supplied) out.push("textOnly:"+filter);
    }
  }
  return out;
}
// The first thing a model needs that the steps of this picker have no port for, or undefined. m.needs: from imageNeeds or videoNeeds.
function lackedInput(m, filter){
  const noPort = { gen:["picture", "mask"], edit:["mask"], t2v:["audio", "video", "picture"], i2v:["audio", "video"], v2v:["audio"], avatar:["video"] };
  const never = ["quote", "photo"].find(x=> m.needs?.includes(x)); if(never) return never;   // no step has these
  if(filter==="v2v" && m.needs?.includes("video")) return;   // lip-sync to a clip: Video edit has a port for that sound
  return (noPort[filter] || []).find(x=> m.needs?.includes(x)) || (m.needs?.includes("textOnly:"+filter) ? "textOnly" : undefined);
}
// What the card says about it. step: the name of a step that has the port, if there is one.
const lackedText = (need, step)=> need==="textOnly" ? t("This model takes text only. Use it on the Text→Video step.")
  : need==="photo" ? t("This model needs a reference picture, which nanoodle can’t send yet. Pick another model.")
  : t(step ? "This model needs {what}. Use it on the {step} step." : "This model needs {what}, which this step can’t take. Pick another model.")
    .replace("{step}", ()=>t(step)).replace("{what}", ()=> t({ picture:"a picture", mask:"a brushed area", audio:"a sound", video:"a video" }[need]));
// Do not price media that cannot reach this step. A separate quote token
// can be supplied in the settings and is checked by quoteProblem.
function videoSourceMismatch(type, needs){
  const filter = { tvideo:"t2v", ivideo:"i2v", vedit:"v2v", lipsync:"avatar" }[type];
  return lackedInput({ needs:needs.includes("quote") ? needs.filter(k=> k!=="quote") : needs }, filter);
}
// Recheck media if the catalog only arrived at submission.
function checkVideoSource(type, row){
  const need = row && videoSourceMismatch(type, videoNeeds(row));
  if(!need) return;
  const step = need==="video" && row.capabilities?.video_to_video ? "Video edit" : need==="picture" ? "Image→Video" : null;
  throw new Error(lackedText(need, step));
}
const videoSays = (it, key)=> String((it.params[key] || {}).description || "");
const videoListKey = (it, word)=> VIDEO_REF_KEYS[word].find(k=> k in it.params) || null;
const videoAlias = (it, key, name)=> key===name || !!((it.params[key] || {}).aliases || []).includes(name);
// Some models that make plain clips can also make a portrait talk. Avatar always asks for that mode. The setting it is in, or undefined.
const talkKey = (it)=> ["generation_mode", "mode"].find(k=> ((it && it.params && it.params[k] || {}).options || []).some(o=> o && o.value==="talking-avatar"));
// Can this step feed this value of a setting that picks the job (mode, generation_mode, task) or the number of people?
function videoModeOK(type, it, key, value){
  const v = String(value), edit = type==="vedit";
  if(isMagixx(it.id) && key==="task" && edit) return v==="edit" || v==="extend";
  if(type==="lipsync" && key===talkKey(it)) return v==="talking-avatar";
  if(key==="task") return edit || !/^(edit|extend)$/.test(v);
  if(!/^(mode|generation_mode|people)$/.test(key)) return true;
  if(/^(two|multi)$/.test(v)) return type==="lipsync";
  if(v==="lipsync" && edit) return "video" in it.params && "audio" in it.params;   // new lips for the clip, from a sound
  if(/^(talking-avatar|lipsync)$/.test(v)) return type==="lipsync";
  if(/^(edit|video-edit|extend|video-extend|motion-control|hdr)$/.test(v)) return edit;   // these start from a clip
  if(v==="image") return !edit;
  if(v==="layout-to-render") return edit && "reference_image_url" in it.params;   // the look picture has a port on Video edit only
  if(v==="text-to-video") return type!=="ivideo" && !edit;
  if(v==="image-to-video") return type==="ivideo";
  // On Video edit the clip is what such a mode refers to, unless the entry keeps its clip and its references apart.
  if(/^reference(-to-video)?$/.test(v)) return edit
    ? !("videoUrl" in it.params && videoListKey(it, "refvideo") && !videoAlias(it, videoListKey(it, "refvideo"), "videoUrl"))
    : videoTakesRefs(type, it);
  return true;
}
// A saved mode that needs a sound, a clip or a picture this step has no port for: { mode, step }, or null. mode: its name on the menu.
// step: one that can do it, or "". It stays as it is and stops the run: the model's own choice would make a plain clip instead.
// Other modes give way to the one this step does.
function videoLostMode(type, it, opts){
  for(const key of ["generation_mode", "mode"]){
    const v = String((opts && opts[key]) ?? ""), option = ((it && it.params && it.params[key] || {}).options || []).find(o=> o && String(o.value)===v);
    if(option && /^(talking-avatar|lipsync|(video-)?(edit|extend)|motion-control|hdr|layout-to-render)$/.test(v) && !videoModeOK(type, it, key, v))
      return { mode:option.label || v, step:v==="talking-avatar" ? "Avatar / lipsync" : (it.mods || []).includes("video") && videoModeOK("vedit", it, key, v) ? "Video edit" : "" };
  }
  return null;
}
const lostModeText = (lost)=> t(lost.step ? "This step can’t do “{mode}”. Use the {step} step, or pick another mode or model." : "This step can’t do “{mode}”. Pick another mode or model.")
  .replace("{step}", ()=>t(lost.step)).replace("{mode}", ()=>lost.mode);
// The setting that picks the job: { key, value, def }, or null. refs: something is wired into a reference port.
// A catalog default this step can't feed gives way to the job a saved task names, else to the first job the step can
// feed, and wired references to the job that uses them.
function videoMode(type, it, opts, refs){
  if(!it || !it.params) return null;
  const jobs = (k)=> ((it.params[k] || {}).options || []).map(o=> o && o.value).filter(v=> v!=null && v!=="").map(String);
  const key = type==="lipsync" ? talkKey(it) : ["generation_mode","mode"].find(k=> jobs(k).some(v=> /-to-video$|^(reference|edit|extend)$/.test(v)));
  if(!key) return null;
  const kept = jobs(key).filter(v=> videoModeOK(type, it, key, v)), def = String((it.defaults || {})[key] ?? it.params[key].default ?? "");
  const saved = opts && opts[key]!=null ? String(opts[key]) : "", task = String((opts && opts.task) || "");
  if(saved && videoLostMode(type, it, opts)) return { key:key, value:saved, def:def };
  let value = kept.includes(saved) ? saved : kept.includes(def) || !kept.length ? def
    : task ? kept.find(v=> task==="generate" ? !/(edit|extend)$/.test(v) : v.endsWith(task)) || def : kept[0];   // no such job: the task goes out alone
  if(refs && type!=="vedit" && !/^(auto|reference)/.test(value)) value = kept.find(v=> /^reference/.test(v)) || value;
  return { key:key, value:value, def:def };
}
// Fabric's general resolution list is the union of both versions. A stale
// size outside that list resets to the chosen version's default. A listed
// choice from the other version must stop before an unrelated step runs.
function fabricJob(id, pricing, params, fields){
  const versions = pricing?.versions;
  if(id!=="veed-fabric-1.0" || !versions || typeof versions!=="object" || Array.isArray(versions) || !Object.keys(versions).length) return null;
  const opts = fields?.modelOpts || {};
  const version = Object.hasOwn(opts, "version") ? opts.version : pricing.default_version ?? params?.version?.default ?? "1.0";
  const row = typeof version==="string" && Object.hasOwn(versions, version) && versions[version], rates = row?.per_second_by_resolution;
  if(!row) return { error:t("Choose a listed Fabric version.") };
  if(!rates || !Object.keys(rates).length) return { row };
  const choices = params?.resolution?.options;
  let resolution = fields?.resolution;
  if(resolution==null || resolution==="") resolution = opts.resolution ?? row.default_resolution;
  else if(Array.isArray(choices) && choices.length && !choices.some(o=> (o?.value ?? o)===resolution)) resolution = row.default_resolution;
  if(resolution!=null && (typeof resolution!=="string" || !Object.hasOwn(rates, resolution)))
    return { row, error:t("Choose a resolution supported by this Fabric version.") };
  return { row, resolution, rate:rates[resolution] };
}
// The allowed track length changes with the version too.
function avatarSoundLimit(it, fields, pendingVersion){
  const fabric = fabricJob(it?.id, it?.pricing, it?.params, fields);
  if(fabric){
    let maximum = 0;
    for(const row of pendingVersion ? Object.values(it.pricing.versions) : [fabric.row]){
      const limit = row?.maximum_duration;
      if(!Number.isFinite(limit) || limit<=0) return null;
      maximum = Math.max(maximum, limit);
    }
    return maximum;
  }
  if(it?.audioMax || !AVATAR_TRACK_MODELS.has(it?.id)) return it?.audioMax;
  return avatarAudioMax({ ...it, supported_parameters:it.params });
}
const AVATAR_PLAN = Symbol("Avatar input metadata");
// The two senders share the effective setting. An option from an advanced
// workflow supplies a missing dimension, never overriding a dimension wire.
function fabricFields(type, it, fields){
  const job = type==="lipsync" && fabricJob(it?.id, it?.pricing, it?.params, fields);
  if(!job?.resolution) return fields;
  const fixed = { ...fields, resolution:job.resolution };
  if(fields.modelOpts && Object.hasOwn(fields.modelOpts, "resolution")){
    fixed.modelOpts = { ...fields.modelOpts };
    delete fixed.modelOpts.resolution;
  }
  return fixed;
}
// The entry as this step uses it. Where the job has prices of its own, those are its prices. A portrait talks for as long as the sound,
// so there is no length, shape or sound to choose, and only the sizes that have a price.
function videoJobEntry(type, it, opts){
  if(it && it.params && type==="vedit"){
    if(isMagixx(it.id)){
      const params = { ...it.params };
      delete params.aspect_ratio;
      if(!magixxExtend(opts)) delete params.duration;
      return { ...it, params };
    }
    if(!pageOnlyJob(opts)) return modePricing(it, opts)===it.pricing ? it : { ...it, pricing:modePricing(it, opts) };
    return { ...it, pricing:isSoundJob(opts) ? (it.pricing || {}).lipsync || it.pricing : modePricing(it, opts), params:Object.fromEntries(Object.entries(it.params).filter(([, d])=> showWhenOK((d || {}).showWhen, opts, it))) };
  }
  const key = it && it.params && type==="lipsync" && talkKey(it); if(!key) return it;
  const all = it.pricing || {}, own = all.talking_avatar || {}, rates = own.per_second_by_resolution || all.talking_avatar_per_second_by_resolution;
  const pricing = rates ? { per_second_by_resolution:rates, default_resolution:all.default_resolution, minimum_billable_duration:+(/\bmax\((\d+)/.exec(own.billing || "") || [])[1] || all.minimum_billable_duration,
    maximum_billable_duration:own.max_duration ?? all.maximum_billable_duration } : { ...all, minimum_billable_duration:null, maximum_billable_duration:null };   // no price of its own: the rate of a plain clip, for the length of the sound
  const params = Object.fromEntries(Object.entries(it.params).filter(([k, d])=> k===key || !/^(duration|seconds|aspect_ratio|orientation|resolution_ratio|size)$/.test(k) && !(/^(switch|boolean)$/.test((d || {}).type) && AUDIO_SWITCH_RE.test(k))));
  if(rates && params.resolution) params.resolution = { ...params.resolution, options:(params.resolution.options || []).filter(o=> o && o.value in rates) };
  return { ...it, params:params, pricing:pricing };
}
// LTX-2.5 can render the video of a 3D layout in the look of a picture.
const isLayoutJob = (opts)=> (opts || {}).mode==="layout-to-render";
function ltxSource(id){
  return id==="lightricks/ltx-2.5/upscale" || id==="lightricks/ltx-2.5/shot-edit";
}
// Only Upscale and Reframe have a target resolution. Compositing's
// pixel-area table limits frames, while the short side sets the rate.
function ltxVideoUsd(p, fields, ctx){
  const number = v=> typeof v==="string" || typeof v==="number" ? _num(v) : null;
  const seconds = number(fields.inputVideoSeconds), max = number(p.maximum_seconds);
  if(!(seconds>0) || (max!=null && seconds>max) || p.modes || p.unit!=="input_video_second") return null;
  const shot = fields.model==="lightricks/ltx-2.5/shot-edit";
  const mode = shot ? "shot-edit" : fields.modelOpts?.mode ?? ctx?.defaults?.mode ?? ctx?.params?.mode?.default;
  const min = number(p.minimum_billable_seconds), units = min>0 ? Math.max(min,Math.ceil(seconds)) : seconds;
  if(mode==="upscale" || mode==="reframe"){
    const res = fields.clipResolution ?? videoSourceOption(ctx,"resolution",fields.resolution);
    const rate = typeof res==="string" && number(p.per_second_by_output_resolution?.[res]);
    return rate>0 ? rate*units : null;
  }
  const output = mode==="layout-to-render", pixels = mode==="hdr";
  const bands = shot ? [720,1080] : output ? [720,1080,1920] : pixels ? [2073600,3686400,8294400]
    : mode==="alpha-gen" ? [1080,1440,2160] : mode==="compositing" ? [720,1080,1440,2176] : null;
  if(!bands) return null;
  const rates = output ? p.per_second_by_output_short_side : pixels ? p.per_second_by_input_pixel_count : p.per_second_by_input_short_side;
  const at = bound=> number(rates?.["up_to_"+bound]);
  const w = number(fields.inputVideoSize?.width), h = number(fields.inputVideoSize?.height);
  if(output || !(Number.isInteger(w) && w>0 && Number.isInteger(h) && h>0)){
    // Layout has no output size setting. Without a known tier, quote the
    // most expensive one in this mode, never a stale resolution setting.
    const choices = bands.map(at);
    return choices.every(rate=> rate>0) ? Math.max(...choices)*units : null;
  }
  if(shot && Math.max(w,h)>1920) return null;
  const size = pixels ? w*h : Math.min(w,h);
  const bound = bands.find(n=> size<=n), rate = bound && at(bound);
  return rate>0 ? rate*units : null;
}
// Use the selected mode's terms. Layout predicts its output duration from the clip.
function modePricing(it, opts){
  const all = it.pricing || {}, p = all.modes && all.modes[(opts || {}).mode ?? (it.defaults || {}).mode ?? (it.params.mode || {}).default] || (all.per_second_by_input_short_side ? all : null); if(!p) return it.pricing;
  if(ltxSource(it.id)) return p.unit==="output_video_second" ? { ...p, unit:"input_video_second" } : p;
  const rate = (p.per_second_by_output_short_side || p.per_second_by_input_short_side || {}).up_to_1080 ?? (p.per_second_by_input_pixel_count || {}).up_to_2073600;
  return rate==null ? p : { ...p, unit:"input_video_second", default_resolution:p.default_resolution || "1080p", per_second_by_output_resolution:Object.fromEntries(["720p", "1080p", "4k", "8k"].map(k=> [k, rate])) };
}
// The most seconds of sound such a mode takes, or null.
const talkSecs = (it)=> talkKey(it) && videoJobEntry("lipsync", it).pricing.maximum_billable_duration || null;
// Jobs that work on one sound. The bundled library doesn't know them, so the page's own sender takes them.
const isSoundJob = (opts)=> /^(talking-avatar|lipsync)$/.test(String(opts && (opts.generation_mode || opts.mode) || ""));
// The library would also send the size and shape left from another mode here.
const pageOnlyJob = (opts)=> isSoundJob(opts) || isLayoutJob(opts);
// The models that make plain clips too and can make a portrait talk. A step saved without the mode is known by these while there is no list.
const TALK_MODELS = /^(bytedance\/seedance-2\.6(-flash)?|alibaba\/happy-wan(\/prime)?|pruna-ai\/p-video-2-pro(\/text-to-video)?)$/;
// Only the entry of the model tells how to ask for these jobs. Asked for wrongly, they make another clip, at full price.
const needsVideoList = (type, f)=> !!VIDEO_EXTRA_PORTS[type] && (pageOnlyJob(f.modelOpts) || isMagixx(f.model)) || type==="lipsync" && TALK_MODELS.test(f.model || "");
const NO_VIDEO_LIST = "The video model list is unavailable. Check your connection and try again once it loads.";
// The request options of a job on one sound. P-Video 2 Pro reads videoUrl and audioUrl as references, and takes this clip and sound as video and audio.
function soundJobOpts(it, opts){
  const p = it && it.params; if(!p || !isSoundJob(opts.extra)) return opts;
  const out = { ...opts, extra:{ ...opts.extra } };
  for(const word of ["video", "audio"]) if(p[word] && Object.keys(p).some(k=> k!==word && videoAlias(it, k, word + "Url")))
    for(const k of [word + "Url", word + "DataUrl"]){ if(out[k]) out.extra[word] = out[k]; delete out[k]; }
  return out;
}
// Does this step have ports for the model's reference media? Image→Video only where the entry says what becomes of the
// start image then, or where no other step lists the model. (Others get a hint that points at Text→Video.)
function videoTakesRefs(type, it){
  if(isMagixx(it.id)) return type==="ivideo" || type==="tvideo" || type==="vedit";
  const p = it.params, keys = Object.keys(VIDEO_REF_KEYS).map(w=> videoListKey(it, w)).filter(Boolean);
  const billed = VIDEO_REF_PRICE_KEYS.some(k=> (it.pricing || {})[k]!=null) || videoRefsModePriced(it.pricing);
  // A mode called "reference" hints at pictures too, but an entry that names its media would list them.
  if(!keys.length && !billed && (!videoRefsModeOpt(it) || Object.keys(p).some(k=> /^(image|video|audio)_?(data)?_?url$/i.test(k)))) return false;
  if(type!=="ivideo") return type==="tvideo" || type==="vedit";
  return !it.t2v && keys.length>0 || ["imageUrl","image_url","start_image"].concat(keys).some(k=> p[k] &&
    /\b(first|start)[^.]*\b(references?|counts?)\b|\binclud[^.]*\b(first|start)|combined with reference/i.test(videoSays(it, k)));
}
// How many files the entry allows for a list: a number of its own, or one in the text ("Up to 30 reference images").
function videoListMax(it, key){
  const all = Object.keys(it.params).filter(k=> videoAlias(it, k, key)).map(k=> it.params[k] || {});
  for(const d of all){ const n = +(d.maxItems ?? d.max_items ?? (/^(text|string)$/.test(d.type) ? 0 : d.max)); if(n>0) return n; }
  for(const d of all){
    const hit = /(?:up to|[–-]|\bor)\s*(\d+|two|three|four|five|six|seven|eight|nine|ten)\s+(?:[\w/]+\s+){0,3}?(?:images?|photos?|videos?|clips?|files?|audios?|urls?)\b/i.exec(d.description || "");
    if(hit) return +hit[1] || ["two","three","four","five","six","seven","eight","nine","ten"].indexOf(hit[1].toLowerCase()) + 2;
  }
  const whole = key===videoListKey(it, "ref") && /\bup to (\d+) (?:reference )?images\b/i.exec(it.description || "");
  return whole ? +whole[1] : null;
}
// { port: { key, cap?, required? } } for the ports that come and go with the model and its settings.
// key is the name in the request. No key: the request's own field for a driving sound (audioUrl / audioDataUrl).
function videoPorts(type, it, opts){
  const out = {}, edit = type==="vedit";
  if(!it || !it.params) return out;
  if(isMagixx(it.id) && videoTakesRefs(type, it)){
    const image = type==="ivideo";
    if(image && opts?.mode!=="reference-to-video") out.endframe = { key:"last_image" };
    if(opts?.mode==="text-to-video" || opts?.mode==="image-to-video") return out;
    for(const word of ["ref","refvideo","refaudio"]){
      if(edit && (word==="refvideo" || word==="refaudio" && !magixxExtend(opts))) continue;
      const key = videoListKey(it, word);
      if(key) out[word] = { key, cap:(videoListMax(it, key) || (word==="ref" ? 10 : 3)) - (image && word==="ref" ? 1 : 0) };
    }
    return out;
  }
  const p = it.params, mods = it.mods || [], job = videoMode(type, it, opts);
  const shown = (key)=> showWhenOK((p[key] || {}).showWhen, opts, it);
  // "Reference/edit mode", "in image or extend mode": an input for some jobs only.
  const fits = (key)=>{
    const only = /((?:text|image|reference|edit|extend)(?:(?:\/| or | and )(?:text|image|reference|edit|extend))*) mode\b/i.exec(videoSays(it, key));
    if(!only || !job || !job.value || job.value==="auto") return true;
    const jobs = only[1].toLowerCase(), now = job.value.replace(/^video-|-to-video$/g, "");
    return jobs.includes(now) || (jobs.includes("reference") && videoModeOK(type, it, job.key, "reference-to-video") && !edit);
  };
  // One picture the clip ends on. An editor takes it when it lengthens clips; a model that also starts from a picture has to say so.
  const last = ["last_image","end_image","lastImageUrl"].find(k=> k in p);
  const lastKey = last==="lastImageUrl" && videoAlias(it, last, "last_image") ? "last_image" : last;
  if(type==="ivideo" ? lastKey || it.startEndFrames || VIDEO_LAST_FRAME_FAMILIES.test(String(it.id || ""))
      : edit && last && (!mods.includes("text") || !mods.includes("image") || /\bextend/i.test(videoSays(it, last)) && job && /extend/.test(job.value)))
    if(!last || shown(last) && fits(last)) out.endframe = { key:lastKey || "last_image" };
  if(videoTakesRefs(type, it)) for(const word of Object.keys(VIDEO_REF_KEYS)){
    const key = videoListKey(it, word) || (word==="ref" && videoRefsPriced(it) ? "reference_images" : null);
    if(!key || !shown(key) || !fits(key)) continue;
    // Video edit sends its clip as videoUrl. Where that is another name for the list, a second clip would replace the first.
    if(edit && word==="refvideo" && Object.keys(p).some(k=> videoAlias(it, k, "videoUrl") && videoAlias(it, k, key))) continue;
    let cap = videoListMax(it, key) || (word==="ref" ? refMaxFor(it.id, it.pricing) : 3);
    if(word==="ref" && type==="ivideo"){   // the start image can be one of them, and so can the end frame
      const says = Object.keys(p).filter(k=> videoAlias(it, k, key)).map(k=> videoSays(it, k)).join(" ");
      if(/images and [^.]*(start|end)[^.]*\bshare\b/i.test(says)) cap -= out.endframe ? 2 : 1;
      else if(/\binclud[^.]*\b(first|start)|\bstart[^.]*\bcount/i.test(videoSays(it, key))) cap--;
    }
    if(word==="refvideo" && edit && /alongside source/i.test(videoSays(it, key))) cap--;
    if(cap>0) out[word] = { key:key, cap:cap, ...(p[key] && p[key].required ? { required:true } : {}) };   // the start image or the clip can be the only one
  }
  // Pictures for moments of the clip: { time, image_url } on Video edit, or plain pictures between the first and the last one.
  if((p.keyframes || {}).type==="array" && shown("keyframes")){
    const says = videoSays(it, "keyframes"), most = videoListMax(it, "keyframes") || 1, ordered = /\bmiddle\b/i.test(says);
    // LTX-2.5 Upscale works with them in one mode only. The one that could always be wired there stays.
    const other = /\blayout to render\b/i.test(says) && String((opts && opts.mode) ?? (it.defaults || {}).mode ?? (p.mode || {}).default)!=="layout-to-render";
    if(edit && !ordered) out.keyframe = { key:"keyframes", cap:other ? 1 : most, ...(p.keyframes.required ? { required:true } : {}) };
    const shared = +(/\bshare a (\d+)/i.exec(says) || [])[1] || Infinity;
    if(type==="ivideo" && ordered && fits("keyframes")) out.middle = { key:"keyframes", cap:Math.min(most, shared - (out.endframe ? 2 : 1)) };
  }
  if(!edit) for(const key of ["multi_prompt","element_list","keyframes"])
    if(isVideoExtraPort(type, key) && /^(text|string)$/.test((p[key] || {}).type) && shown(key)) out[key] = { key:key, ...(insteadOfPrompt(it, key) ? { instead:true } : {}) };
  if(edit && p.reference_image_url && isLayoutJob(opts)) out.look = { key:"reference_image_url", required:true };
  if(type==="tvideo" || edit) for(const key of ["presenter_image","presenter_audio","guest_image","guest_audio","background_music"]) if(key in p) out[key] = { key:key };
  if(edit && !out.refaudio){
    const own = ["audio","audioUrl","audio_url"].find(k=> k in p);
    if(own ? shown(own) : !mods.includes("image") && (mods.includes("audio") && !/audio references?/i.test(it.description || "") || /input_audio/.test((it.pricing || {}).unit || "")))
      out.audio = { key:own && !videoAlias(it, own, "audioUrl") ? own : null, required:own ? !!p[own].required || isSoundJob(opts) : !mods.includes("text") };
  }
  if(type==="lipsync" && p.left_audio && p.right_audio && shown("right_audio")){
    const people = ["people","generation_mode"].find(k=> ((p[k] || {}).options || []).some(o=> o && o.value==="single"));
    if(!people || !showWhenOK({ [people]:"single" }, opts, it)) out.audio2 = { key:"right_audio", required:true };
  }
  return out;
}
// The wired references a price depends on: { refs: pictures and sounds, refImages, refVideos }. ports: the names of the wired ports.
function videoRefCounts(type, it, opts, ports){
  const takes = videoPorts(type, it, opts), used = ports.filter(p=> VIDEO_LIST_PORT_RE.test(p) && takes[videoPortWord(p)]);
  const count = (kind)=> used.filter(p=> videoPortType(p)===kind).length, clips = count("video");
  const counts = { refs:used.length-clips, refImages:count("image"), refVideos:clips };
  // OpenJutsu's primary picture replaces its saved pictures.
  if(it?.id==="openjutsu") counts.sourceImage = ports.includes("image");
  return counts;
}
// The same for a run. A model the catalog doesn't list gets the wires under their usual names: they were made for it on purpose.
function videoRunPorts(type, it, opts){
  return it && it.params ? videoPorts(type, it, opts) : { endframe:{ key:"last_image" }, ref:{ key:"reference_images", cap:refMaxFor(it && it.id) },
    refvideo:{ key:"reference_videos", cap:3 }, refaudio:{ key:"reference_audios", cap:3 }, keyframe:{ key:"keyframes", cap:10 }, middle:{ key:"keyframes", cap:8 }, audio:{}, audio2:{ key:"right_audio" },
    ...Object.fromEntries(["multi_prompt","element_list","keyframes","presenter_image","presenter_audio","guest_image","guest_audio","background_music"].map(k=> [k, { key:k }])) };
}
// The wires that bring something. An optional input that was left empty brings "", and counts as not wired.
const videoFilled = (inp)=> Object.keys(inp).filter(k=> inp[k]!=null && inp[k]!=="");
// Video edit's picture of whoever takes over the clip: for models that read a picture and a clip but no text. They can't do without it,
// except OpenJutsu when it changes an object, and models that take their references as they come.
const videoTakesPicture = (it)=> it.mods.includes("image") && it.mods.includes("video") && !it.mods.includes("text");
// One saved in the options will do.
const SAVED_PICTURE_KEYS = ["image", "images", "imageUrl", "image_url", "imageDataUrl"];
const videoNeedsPicture = (it, opts)=> videoTakesPicture(it) && !/reference-to-video/i.test(it.id || "") && String((opts && opts.swap_type) || "")!=="object"
  && !SAVED_PICTURE_KEYS.some(k=> opts && opts[k]);
// How many wires the model takes at a port that comes and goes with it. 0: it has no such input.
function videoPortCap(type, it, opts, port){
  if(type==="vedit" && port==="image") return videoTakesPicture(it) ? 1 : 0;
  if(type==="vedit" && port==="background") return it.params.background_image ? 1 : 0;
  const spec = videoPorts(type, it, opts)[videoPortWord(port)];
  return spec ? spec.cap ?? Infinity : 0;
}
// Which one of its kind a wire is. An empty optional input brings nothing and takes no place, and neither does a gap in the numbers.
function wirePlace(n, port, links, find){
  const kind = (port)=> port.replace(/\d+$/, "");
  const ports = new Set(links.filter(l=> l.to.node===n.id && kind(l.to.port)===kind(port) && portIdx(l.to.port)<portIdx(port) && !leftEmpty(find(l.from.node))).map(l=> l.to.port));
  return ports.size + 1;
}
// The sentence for a wire over that number, or "". place: see wirePlace. name: what the card calls the port.
const wireRefusal = (cap, place, node, model, name, kind)=> place<=cap ? "" : t(!cap ? "{node}: nanoodle can’t send “{port}” to {model}. Remove that wire or pick another model."
  : kind==="image" ? "{node}: nanoodle’s picture limit for {model} is {max}. Remove the wire to “{port}” or pick another model."
  : "{node}: {model} takes up to {max} of these. Remove the wire to “{port}” or pick another model.").replace("{node}", ()=>node).replace("{model}", ()=>model).replace("{port}", ()=>name).replace("{max}", cap);
// The second of the clip a keyframe belongs to, or null where none was typed. The first one starts at 0.
function keyframeTime(fields, port){
  const i = portIdx(port), secs = parseFloat((fields || {})["keyframeTime" + (i>1 ? i : "")]);
  return secs>=0 ? secs : i>1 ? null : 0;
}
// What a run can't do with these settings and wires, or null: { why:"mode", lost }, { port, why:"missing" | "both" | "untimed" }, { why:"prompt" } or { port, other, why:"sametime" | "apart" }.
// wired: the names of the wired ports. fields: the step's, for the times of its keyframes.
function videoWireProblem(type, it, opts, wired, fields, plan){
  const lost = videoLostMode(type, it, opts); if(lost) return { why:"mode", lost:lost };
  const ports = videoPorts(type, it, opts), voices = speakerModel(type, it);
  if(voices && !wired.includes("audio")) return { port:"audio", why:"missing" };
  const supplied = k=> voices && k==="audio2" ? plan?.pending || savedVoices(opts) : opts?.[ports[k].key];
  const missing = Object.keys(ports).find(k=> ports[k].required && !supplied(k) && !wired.some(w=> videoPortWord(w)===k));
  if(missing) return { port:VIDEO_LIST_PORT_RE.test(missing) ? missing+"1" : missing, why:"missing" };
  if(type==="vedit" && videoNeedsPicture(it, opts) && !wired.includes("image")) return { port:"image", why:"missing" };
  const frames = ports.keyframe ? wired.filter(w=> videoPortWord(w)==="keyframe").sort((a,b)=> portIdx(a)-portIdx(b)) : [], times = frames.map(w=> keyframeTime(fields, w));
  if(type==="vedit" && isLayoutJob(opts) && fields && !String(fields.prompt || "").trim() && !wired.includes("prompt")) return { why:"prompt" };
  if(times.includes(null)) return { port:frames[times.indexOf(null)], why:"untimed" };
  const again = times.findIndex((secs, i)=> times.indexOf(secs)<i); if(again>0) return { port:frames[again], other:frames[times.indexOf(times[again])], why:"sametime" };
  const middle = ports.middle && wired.find(w=> videoPortWord(w)==="middle"), ref = middle && wired.find(w=> VIDEO_LIST_PORT_RE.test(w) && ports[videoPortWord(w)]);
  if(ref) return { port:middle, other:ref, why:"apart" };   // references ask for another job
  const both = ports.endframe && wired.includes("endframe") && wired.some(k=> VIDEO_LIST_PORT_RE.test(k) && ports[videoPortWord(k)]);
  return both && !/combined with reference/i.test(videoSays(it, "end_image")) ? { port:"endframe", why:"both" } : null;
}
// Older graphs and the current catalog can spell the same audio switch differently.
// Only match a single declared switch. A model with both options owns both names.
function videoAudioAlias(it, opts){
  const p = it && it.params;
  if(!p || !opts) return null;
  const key = p.generate_audio ? "generate_audio" : "generateAudio";
  const alias = key==="generate_audio" ? "generateAudio" : "generate_audio";
  return p[key] && /^(switch|boolean)$/.test(p[key].type) && !p[alias] && opts[alias]!=null ? { key, alias } : null;
}
// PixVerse V7's explicit fal route is narrower than the automatic route.
// Check the original job before generic mode selection can replace it.
const pixverseWord = v=> typeof v==="string" ? v.trim().toLowerCase() : v;
const pixverseFal = (model, opts)=> model==="pixverse-v7" && pixverseWord(opts?.provider)==="fal";
const PIXVERSE_START = ["imageUrl","image","image_url","imageDataUrl"];
const PIXVERSE_EXTRAS = [
  "reference_images","images","referenceImages","image_urls",
  "reference_videos","videos","referenceVideos","video_urls","videoUrl","videoDataUrl",
  "reference_audios","audios","referenceAudios","audio_urls","audioUrl","audioDataUrl","last_image",
];
const pixverseJobKey = (model, opts, key)=> model==="pixverse-v7" && (key==="provider" ? pixverseFal(model, opts)
  : key==="task" || key==="mode" || PIXVERSE_START.includes(key) || PIXVERSE_EXTRAS.includes(key));
function pixverseFalOptions(type, opts){
  const extra = { ...opts, provider:"fal" };
  delete extra.model;
  delete extra.prompt;
  for(const key of ["mode","task"]){
    const value = pixverseWord(opts[key]);
    if(value==null || value==="") delete extra[key];
    else extra[key] = value;
  }
  if(type==="ivideo") for(const key of PIXVERSE_START) delete extra[key];
  return extra;
}
function pixverseFalProblem(type, opts, inp, fields){
  const extra = pixverseFalOptions(type, opts);
  const set = key=> extra[key]!=null && extra[key]!=="" && !(Array.isArray(extra[key]) && !extra[key].length);
  const starts = PIXVERSE_START.filter(set), mode = type==="ivideo" || starts.length===1 ? "image-to-video" : "text-to-video";
  if(type!=="tvideo" && type!=="ivideo" || extra.task!=null && extra.task!=="generate"
    || extra.mode!=null && extra.mode!=="auto" && extra.mode!==mode
    || starts.length>1 || starts.some(key=> typeof extra[key]!=="string") || PIXVERSE_EXTRAS.some(set)
    || videoFilled(inp).some(port=> isVideoExtraPort(type, port)))
    return t("PixVerse V7 on fal takes text or one starting image. Choose auto for references.");
  const text = String(inp.prompt ?? fields?.prompt ?? "").trim();
  if(!text) return t("This mode needs a prompt. Describe the result you want.");
  if(text.length>2048 || new TextEncoder().encode(text).length>2048)
    return t("PixVerse V7 on fal takes prompts up to 2048 UTF-8 bytes. Shorten the prompt or choose auto.");
  return "";
}
// The model options to send. They name the job when the catalog's default is one this step can't feed, or when
// wired references need another one. Otherwise they are the saved options, untouched. inp: the run's inputs, or
// { port:true } for each wire on a card that isn't running.
function videoJobOpts(type, it, opts, inp){
  // An old MAGIXX options object cannot change the model that was priced
  // and checked. Remove the override from the job, keeping the graph intact.
  if(isMagixx(opts?.model)){
    opts = { ...opts };
    delete opts.model;
  }
  // Translate on a copy so viewing the controls or running the graph keeps the original download intact.
  const audio = videoAudioAlias(it, opts);
  if(audio){
    opts = Object.assign({}, opts);
    if(opts[audio.key]==null) opts[audio.key] = opts[audio.alias];
    delete opts[audio.alias];
  }
  if(pixverseFal(it?.id, opts)) return pixverseFalOptions(type, opts);
  if(speakerModel(type, it) && savedVoices(opts) && !showWhenOK(it.params.right_audio.showWhen, opts, it)){
    opts = { ...opts };
    delete opts.left_audio;
    delete opts.right_audio;
  }
  if(isMagixx(it?.id)){
    const plan = magixxPlan(type, opts, inp);
    return plan.error ? opts : plan.extra;
  }
  if(type==="vedit" && it && it.mods && videoTakesPicture(it) && typeof inp.image==="string" && inp.image)   // a picture that came by wire takes the place of a saved one
    for(const key of SAVED_PICTURE_KEYS) if(opts && key in opts){ opts = Object.assign({}, opts); delete opts[key]; }
  if(it && it.params && opts && opts.task && !videoModeOK(type, it, "task", opts.task)){ opts = Object.assign({}, opts); delete opts.task; }   // saved on another step: this one makes a new clip
  for(const key of it && it.params && opts ? ["generation_mode", "mode"] : [])   // saved for another model
    if(opts[key]==="talking-avatar" && key!==talkKey(it)){ opts = Object.assign({}, opts); delete opts[key]; }
  const job = videoMode(type, it, opts, videoFilled(inp).some(k=> VIDEO_LIST_PORT_RE.test(k)));
  if(!job || job.value===String((opts && opts[job.key]) ?? job.def)) return opts;
  return Object.assign({}, opts, { [job.key]:job.value });
}
// A list in JSON text, or null. An LLM may fence its answer.
function jsonList(text){
  let list = null; try{ list = JSON.parse(String(text).trim().replace(/^\x60{3}\w*\s*|\s*\x60{3}$/g, "")); }catch(e){}
  return Array.isArray(list) && list.length ? list : null;
}
// The list as the model takes it (JSON text), or an error that shows what to write.
function videoJsonList(it, port, text){
  const list = jsonList(text), says = it && it.params && it.params[port] || {}, misfit = list && port==="multi_prompt" && shotsMisfit(it, list);
  if(misfit) throw new Error(misfit);
  if(list) return JSON.stringify(list);
  throw new Error(t("“{port}” needs a JSON list, such as {example}. Fix the text and run again.").replace("{port}", ()=>modelPortName(port))
    .replace("{example}", ()=>says.placeholder || (port==="keyframes" ? '[{"image_url":"https://…","frame_index":0}]' : '[{"prompt":"Shot 1"},{"prompt":"Shot 2"}]')));
}
// "Use either prompt or multi_prompt": the list goes out in place of the prompt.
const insteadOfPrompt = (it, key)=> /\beither prompt or\b/i.test(videoSays(it, key));
const shotsForPrompt = (type, it, opts, inp)=> !!(inp.multi_prompt && (videoPorts(type, it, opts).multi_prompt || {}).instead);
const clipLengths = (it)=> ((it && it.params && it.params.duration || {}).options || []).filter(o=> o && o.value).map(o=> String(o.value));
// Such shots make a clip as long as all of them together: its seconds, or null where a shot has none. Then the length of the step counts.
function shotsSecs(it, list){
  const secs = clipLengths(it).length && insteadOfPrompt(it, "multi_prompt") ? (list || []).reduce((sum, shot)=> sum + parseFloat(shot && shot.duration), 0) : 0;
  return secs>0 ? String(+secs.toFixed(3)) : null;
}
// Why the model can't make a clip of that length, or "".
function shotsMisfit(it, list){
  const secs = shotsSecs(it, list), all = clipLengths(it), row = all.length>2 && all.every((v, i)=> !i || +v===+all[i-1]+1);
  return !secs || all.includes(secs) ? "" : t("The shots add up to {n} s. This model makes clips of {lengths} s. Change their durations.")
    .replace("{n}", secs).replace("{lengths}", row ? all[0] + "–" + all[all.length-1] : all.join(", "));
}
// What to say beside the length while such shots are wired, or null where the length of the step counts: { text, secs }, secs being the length
// they set, or asked for where bad is true. src: the step they come from.
function shotsLength(type, it, opts, src){
  if(!src || !shotsForPrompt(type, it, opts, { multi_prompt:true })) return null;
  const text = src.type==="text" && src.fields.text || (src.out || {}).text, list = jsonList(text), secs = shotsSecs(it, list), bad = list && shotsMisfit(it, list);
  if(!text && src.type!=="text") return { text:t("If the shots have durations of their own, those set the length.") };   // an earlier step still has to write them
  return secs && { secs:secs, bad:!!bad, text:bad || t("The shots set the length: {n} s.").replace("{n}", secs) };
}
// The fields a price goes by, with the length such shots add up to. from(): the step they come from.
function withShotSecs(type, it, f, from){
  const own = shotsForPrompt(type, it, f.modelOpts, { multi_prompt:true }) && shotsLength(type, it, f.modelOpts, from());
  return own && own.secs ? Object.assign({}, f, { duration:own.secs }) : f;
}
// NanoGPT refuses such a model without the token of a price quote. A saved one that has a token still goes out.
const quoteProblem = (it, opts)=> it?.params?.quote_token?.required && !String(opts?.quote_token || "").trim()
  ? t("This model needs a price quote, which nanoodle can’t ask for yet. Pick another model.") : "";
// Most video preflight checks only need to know whether a port has a wire.
// A prompt that is already known can replace, or clear, the saved prompt.
function plannedVideoInputs(n, it, ports, links, find){
  const inputs = Object.fromEntries(ports.map(port=> [port, true]));
  if(speakerModel(n.type, it)){
    const voices = speakerInputs(n, it, links, find);
    if(!voices.audio) delete inputs.audio;
    if(!voices.audio2) delete inputs.audio2;
    inputs[AVATAR_PLAN] = voices;
  }
  if(n.type==="lipsync" && checkHeldAudio(it.id, it.audioMax)){
    const pending = port=>{
      const wire = it.id==="veed-fabric-1.0" && inputs[port] && links.find(l=> l.to.node===n.id && l.to.port===port);
      return wire && sureText(wire, links, find)===undefined;
    };
    const measured = Math.max(0, ...avatarRecordings(n, links, find).map(url=> AVATAR_AUDIO_SECS.get(url) || 0));
    inputs[AVATAR_PLAN] = { ...inputs[AVATAR_PLAN], measured, sizePending:pending("resolution"),
      versionPending:pending("modelOpts.version") || pending("modelOpts") && !n.fields.modelOpts?.version };
  }
  if(inputs.prompt && (isMagixx(it.id) || pixverseFal(it.id, n.fields.modelOpts))){
    const wire = links.find(l=> l.to.node===n.id && l.to.port==="prompt");
    const value = sureText(wire, links, find);
    if(value!==undefined) inputs.prompt = value;
  }
  return inputs;
}
// Why this step can't run with what arrived, or "": an input the model can't do without is empty, two rule each other out, or the
// saved mode is not for this step. opts: the saved options, before videoJobOpts. Asked before anything is paid for, with the names of the
// step and its model, and again when the step runs.
function videoInputError(type, it, opts, inp, node, model, fields){
  const bad = it && it.params && videoWireProblem(type, it, opts, videoFilled(inp), fields, inp[AVATAR_PLAN]), quote = quoteProblem(it, opts), named = (text)=> node ? node + ": " + text : text;
  if(quote) return named(quote);
  if(type==="lipsync" && checkHeldAudio(it?.id, it?.audioMax)){
    const plan = inp[AVATAR_PLAN], fabric = fabricJob(it.id, it.pricing, it.params, fields);
    if(fabric?.error && !(fabric.row && (plan?.sizePending || plan?.versionPending))) return named(fabric.error);
    if(plan?.measured){
      const problem = avatarLengthProblem(plan.measured, avatarSoundLimit(it, fields, plan.versionPending));
      if(problem) return named(problem);
    }
  }
  if(pixverseFal(it?.id ?? fields?.model, opts)){
    const problem = pixverseFalProblem(type, opts, inp, fields);
    if(problem) return named(problem);
  }
  if(isMagixx(it?.id) || isMagixx(fields?.model)){
    if(!it?.params) return named(t(NO_VIDEO_LIST));
    const problem = magixxPlan(type, opts, inp).error;
    if(problem) return named(problem);
    if(!String(inp.prompt ?? fields?.prompt ?? "").trim()) return named(t("This mode needs a prompt. Describe the result you want."));
  }
  if(!bad) return "";
  if(bad.why==="mode") return named(lostModeText(bad.lost));
  const says = { untimed:"“{port}” has no time. Type the second of the clip it belongs to.", sametime:"“{port}” and “{other}” have the same time. Give each its own.", apart:"This model doesn’t take “{port}” and “{other}” together. Remove one of them.", prompt:"This mode needs a prompt. Describe the result you want." }[bad.why];
  if(says) return named(t(says).replace("{port}", ()=>modelPortName(bad.port)).replace("{other}", ()=>modelPortName(bad.other)));
  return (node ? t(bad.why==="missing" ? "{node}: {model} needs “{port}”. Connect it or pick another model." : "{node}: {model} takes an end frame or references, not both. Remove one of them.")
    : t(bad.why==="missing" ? "This model needs “{port}”. Connect it or pick another model." : "This model takes an end frame or references, not both. Remove one of them."))
    .replace("{node}", ()=>node).replace("{model}", ()=>model).replace("{port}", ()=>modelPortName(bad.port));
}
// The provider fetches some sounds and clips itself. Their entry asks for a public link, and mentions no data in the request.
const videoLinkOnly = (it, key)=>{
  if(isMagixx(it?.id)) return key==="reference_audios";
  const d = it && it.params && it.params[key] || {}, says = (d.label || "") + " " + (d.description || "");
  return /\b(https|public)\b/i.test(says) && !/data[ -]ur[il]/i.test(says);
};
const linkOnlyText = (type, port)=> t("“{port}” only takes a file with a public web link. Connect one made by another step, or pick another model.").replace("{port}", ()=> port==="audio" && type==="lipsync" ? t("left voice") : modelPortName(port));
// Which of these wired ports take nothing but a link.
function videoLinkOnlyPorts(type, it, opts, wired){
  const ports = videoPorts(type, it, opts);
  if(type==="lipsync" && ports.audio2) ports.audio = { key:"left_audio" };
  return wired.filter(port=> videoPortType(port)!=="image" && ports[videoPortWord(port)] && videoLinkOnly(it, ports[videoPortWord(port)].key));
}
/* ---------- inputs that need a public link ----------
   NanoGPT opens some files itself, so those inputs take a link and no file. */
// An optional input that was left empty brings nothing, so its wires don't count.
const leftEmpty = (src)=> !!src && /^([avdm]?upload|text)$/.test(src.type) && optNode(src) && (src.type==="text" ? !String(src.fields.text ?? "").trim()
  : !["image", "audio", "video", "document", "model", "modelFile", "texture", "url"].some(k=> src.fields[k]));
// Does this step always give a file made or added in this page? What NanoGPT makes can be a link or a file, which shows only when it has run.
// made(step, links, byId), if given: true for one whose result counts as a file too.
function givesFile(src, links, byId, made){
  const into = (test)=> links.filter(l=> l.to.node===src.id && test(l.to.port) && !leftEmpty(byId(l.from.node))), above = links.filter(l=> l.to.node!==src.id);
  const all = (wires)=> wires.length>0 && wires.every(l=> byId(l.from.node) && givesFile(byId(l.from.node), above, byId, made));
  if(src.type==="trimvideo") return parseFloat(src.fields.start)>=0.01 && !into(port=> port==="start").length || all(into(port=> port==="video"));   // a small MP4 that needs no cut goes on as it came, link included
  if(src.type==="decide"){   // it hands on the picture it picked, or else its first, which can be any of them where a step before it may be passed over
    const pictures = into(port=> /^img\d*$/.test(port)), first = Math.min(...pictures.map(l=> portIdx(l.to.port))), before = new Set(pictures.map(l=> l.from.node));
    for(const id of before) for(const l of links) if(l.to.node===id) before.add(l.from.node);
    const open = decideMode(src.fields)==="pick" || canPassOver(links.filter(l=> before.has(l.to.node)), byId);
    return all(open ? pictures : pictures.filter(l=> portIdx(l.to.port)===first));
  }
  const kind = { upload:"image", aupload:"audio", vupload:"video" }[src.type];
  return kind ? !inputLink(src, kind) && (isLocalMedia(src.fields[kind]) || kind==="image" && !!src.fields.texture)
    : /^(trim|extractaudio|mixaudio|soundtrack|combine|overlayvideo|transitionvideo|animate2d|particles|transitionimage|vlettering|vframes|resize|mask|composite|lettering|qr|skeleton|localskeleton|moveset|draw2d|build3d|trainnet|animated|circuit|case|facerig|lipsync3d|spellforge|livingworlds|game|render3d|slice-3d|sprite-stack-render|depthshift|videosound)$/.test(src.type) || !!made && made(src, links, byId);
}
// Keep the selector, text wires and both senders on the same catalog rules.
function speechFormat(params){
  const spec = params?.response_format, values = spec?.values;
  const upload = params?.upload_audio_format, output = params?.output_format;
  if(Array.isArray(upload?.options)){
    const files = upload.options.map(o=>o?.value ?? o).filter(v=>typeof v==="string" && v);
    if(files.length) return { values:files, def:files.includes(upload.default) ? upload.default : files[0] };
  }
  if(Array.isArray(output?.values) && output.values.length && output.values.every(v=>typeof v==="string"))
    return { values:output.values, def:output.default ?? "mp3" };
  if(!Array.isArray(values) || !values.length || !values.every(v=> typeof v==="string" && v.trim())) return null;
  return { values, def:values.includes(spec.default) ? spec.default : undefined };
}
function speechNumber(value){
  if(typeof value!=="number" && !(typeof value==="string" && value.trim())) return null;
  return Number.isFinite(+value) ? +value : null;
}
function speechSpeed(params){
  const speed = params?.speed, min = speechNumber(speed?.min), max = speechNumber(speed?.max);
  if(!(min>0 && min<max)) return null;
  const def = speechNumber(speed.default);
  return { min, max, default:def>=min && def<=max ? def : 1 };
}
function speechVoice(params){
  const voice = params?.default_voice;
  return typeof voice==="string" && voice.trim() && Array.isArray(params.voices) && params.voices.includes(voice) ? voice : "";
}
// Speech/music binary responses carry no cost header live. Meter the same duration the
// pre-run chip uses (audioBilledSeconds) so a 5-minute ElevenLabs track isn't booked as 30s.
function speechEstUsd(pricing, params, input, extra, row){
  const speech = row && (row.tts || row.capabilities?.text_to_speech || row.category==="audio_tts") && !/voice-design/i.test(row.id);
  const weighted = speech && speechRule(row.id, params, pricing).weighted;
  if(weighted==="utf8") pricing = { ...pricing, per_thousand_chars:pricing.per_thousand_utf8_bytes };
  const chars = (input && (weighted ? speechUnits(String(input), weighted) : String(input).length)) || EST.ttsChars;
  const secs = audioBilledSeconds(params, extra || {});
  const unit = audioUnitUsd(pricing, chars, secs);
  if(unit==null || !isFinite(unit)) return null;
  const songs = Math.max(1, parseInt(extra && (extra.number_of_songs || extra.n), 10) || 1);
  return unit * songs * pricingMultiplier(pricing, extra || {});   // the body carries num_samples unless it is the catalog default
}
function speechInstructionsLimit(params){
  const max = speechNumber(params?.instructions?.max_length);
  return Number.isSafeInteger(max) && max>0 ? max : null;
}
// Unknown wire values are neither a saved choice nor a previous run's output.
function speechField(n, port, links, find){
  const wire = links.find(l=> l.to.node===n.id && l.to.port===port);
  const value = wire && sureText(wire, links, find);
  return !wire || value===null ? n.fields[port] ?? "" : value;
}
// Qwen only accepts automatic language and plain text, even offline.
// Defer unknown wires to the sender, never validate a value they replace.
function qwenTranscriptProblem(n, model, links, find){
  if(model!==QWEN_ASR) return "";
  const language = speechField(n, "language", links, find);
  const output = speechField(n, "output", links, find);
  try{ transcriptRequest(model, language, output); }catch(e){ return e.message; }
  return "";
}
function speechForecast(n, rule, links, find){
  const text = speechField(n, "prompt", links, find);
  const extra = musicTextOverrides(speechField(n, "extraJson", links, find));
  if(/voice-design/i.test(rule.model)){   // a design is always one request
    const input = typeof extra?.input==="string" ? extra.input : String(text ?? "").trim();
    return { count:1, texts:input ? [input] : [], extra };
  }
  return { ...speechPlan(String(text ?? ""), extra, rule), extra };
}
function speechQuote(plan, pricing, seconds){
  if(plan.weighted==="utf8") pricing = { ...pricing, per_thousand_chars:pricing.per_thousand_utf8_bytes };
  if(!plan.texts?.length) return audioUnitUsd(pricing, EST.ttsChars, seconds);
  let total = 0;
  for(const text of plan.texts){
    const cost = audioUnitUsd(pricing, plan.weighted ? speechUnits(text, plan.weighted) : text.length, seconds);
    if(cost==null) return null;
    total += cost;
  }
  return total;
}
// Check what a wire is sure to bring before spending, then check the final
// fields again at send time. A blank optional wire keeps its saved setting.
function speechInstructionsProblem(n, params, links = [], find){
  const max = n.type==="tts" && speechInstructionsLimit(params);
  if(!max) return "";
  const extra = musicTextOverrides(speechField(n, "extraJson", links, find));
  if(extra===undefined) return "";
  const explicit = extra && Object.hasOwn(extra, "instructions");
  const text = explicit ? extra.instructions : speechField(n, "instructions", links, find);
  const values = [explicit || text?.trim?.() ? text : ""];
  if(params.instructions.alias==="instruction") values.push(extra?.instruction);
  for(const value of values){
    if(typeof value!=="string") continue;
    let length = 0;
    for(const ch of value) if(++length>max) return t("Voice instructions can be at most {n} characters. Shorten them or choose another model.").replace("{n}", max);
  }
  return "";
}
function requireSpeechInstructions(n, params){
  const problem = speechInstructionsProblem(n, params);
  if(problem) throw Object.assign(new Error(problem), { code:"invalid-setting" });
}
// Pasted instructions can contain supplementary characters. Native maxlength
// counts UTF-16 code units and would cut valid instructions in half.
function speechInstructionsCount(el, max){
  if(!el) return;
  let count = el.parentElement.querySelector("[data-instruction-count]");
  if(!max){
    count?.remove(); el.removeAttribute("aria-invalid"); el.oninput = null;
    return;
  }
  if(!count){
    count = document.createElement("span");
    count.className = "fhint muted"; count.dataset.instructionCount = "";
    count.setAttribute("aria-live", "polite"); el.after(count);
  }
  el.oninput = ()=>{
    const size = Array.from(el.value).length;
    count.textContent = (size>max ? "⚠ " : "") + size + " / " + max;
    el.setAttribute("aria-invalid", String(size>max));
  };
  el.oninput();
}
// Only the declared speech rule changes the request limit and the price.
// Models without this declaration keep their previous character counts.
function weightedSpeech(params){
  return params?.character_weighting==="Han characters count twice. Other Unicode code points count once.";
}
// max_input_bytes alone may be a file upload limit. Only the matching
// UTF-8 rate identifies a limit on speech text. Character rules win.
function speechRule(model, params, pricing, learned){
  const han = weightedSpeech(params), bytes = speechNumber(params?.max_input_bytes);
  const utf8 = !han && !/voice-design/i.test(model) && Number.isSafeInteger(bytes) && bytes>0 &&
    !(speechNumber(params?.max_chars)>0) && speechNumber(pricing?.per_thousand_utf8_bytes)>0;
  const weighted = han || (utf8 && "utf8");
  return { model, weighted, cap:(weighted && learned) || (utf8 ? bytes : params?.max_chars) || null };
}
function speechWeight(ch, weighted){
  if(weighted!=="utf8") return /\p{Script=Han}/u.test(ch) ? 2 : 1;
  // As TextEncoder, including three bytes for an unpaired surrogate.
  const code = ch.codePointAt(0);
  return code<0x80 ? 1 : code<0x800 ? 2 : code<0x10000 ? 3 : 4;
}
function speechUnits(text, weighted){
  let units = 0;
  for(const ch of text) units += speechWeight(ch, weighted);
  return units;
}
function speechTotal(texts, weighted){
  return weighted ? texts.reduce((sum, part)=> sum+speechUnits(part, weighted), 0) : texts.join(" ").length;
}
// The parts: each ends with a sentence, else at a comma, else between two words.
function speechTexts(text, cap, weighted){
  const parts = []; let rest = text.trim();
  while(cap>0 && rest){
    let end = cap, least = cap*0.4;
    if(weighted){
      // Translate both thresholds to string offsets, stopping before the
      // first code point that would overflow. Never split a surrogate pair.
      let units = 0;
      end = 0; least = Infinity;
      for(const ch of rest){
        units += speechWeight(ch, weighted);
        if(units>cap) break;
        end += ch.length;
        if(least===Infinity && units>=cap*0.4) least = end;
      }
      if(!end) return null;   // even the first character cannot fit
    }
    if(rest.length<=end) break;
    const head = rest.slice(0, end+1);
    const ends = [/[.!?…]["'”’»)\]]*(?=\s)|[。！？]["'”’」』）]*|\n/g, /[,;:](?=\s)|\s[—–](?=\s)|[、，；：]/g, /\s/g].map(re=> [...head.matchAll(re)].map(m=> m.index + m[0].length).filter(at=> at<=end).pop() || 0);
    const at = ends.find(at=> at>=least) || (weighted ? end : Math.max(1, cap - (/[\ud800-\udbff]/.test(rest[cap-1]) ? 1 : 0)));
    parts.push(rest.slice(0, at).trim()); rest = rest.slice(at).trim();
  }
  if(rest) parts.push(rest);
  return parts;
}
// Decide which text actually reaches the speech endpoint before splitting.
// An advanced input must never overwrite every part of a longer prompt.
function speechPlan(text, extra, rule){
  // Song routes accept prompt or style, and discard the input key.
  const { cap, weighted, model } = rule;
  const song = /(?:^|\/)(?:prompt-to-song|generate-bgm)$|(?:^|\/)mureka-ai\/[^/]+\/generate-song$|^minimax\/music-3$|yue2-3b\/(?:text|music)-to-music$/i.test(String(model || "").trim());
  const override = !song && Object.hasOwn(extra || {}, "input");
  if(override){
    text = extra.input;
    if(typeof text!=="string" || !text.trim()) return { count:1, override, weighted, texts:[],
      over:t("The extraJson.input setting for Speech must be a nonempty string."), code:"invalid-setting" };
  }
  const verbatim = override && (!cap || (weighted ? speechUnits(text, weighted) : text.length)<=cap);
  const texts = verbatim ? [text] : speechTexts(text, cap, weighted);
  const over = (!texts || texts.length>MOST_PARTS) && tooMuchText(texts, weighted);
  return { count:texts?.length || 1, texts, weighted, override, over, code:over && "unsupported-model-input" };
}
// The local sender joins paid parts and understands advanced input. Older
// cached SDKs can split a single weighted request at a UTF-16 boundary.
function localSpeech(n, text, cap){
  if(!speaksInParts(n)) return false;
  if(n.fields.extraJson && Object.hasOwn(musicTextOverrides(n.fields.extraJson) || {}, "input")) return true;
  if(!cap || typeof text!=="string") return false;
  const weighted = speechCap(n)?.weighted;
  return text.length>cap || !!weighted && speechUnits(text.trim(), weighted)>cap;
}
// One sound from a text that is too long for one request. o: { extra: the settings, lane: which of the app's runs at the same time this
// is, so that each gets a take of its own, kept: what earlier runs paid for, signal, step(part), send(text, name, part) → the sound of one part }
async function speakInParts(n, texts, o){
  const M = await loadMediaTools(), key = [n.id, o.lane || 0, M.mark(JSON.stringify([n.fields.model, o.extra, texts]))].join(" "), nth = i=> (i+1) + "/" + texts.length;
  return await M.inParts({ kept:o.kept, key, count:texts.length, signal:o.signal, t,
    step:i=> o.step(nth(i)),
    async send(i){
      const audio = await o.send(texts[i], key + " part " + i, nth(i));
      const file = await fetch(audio).then(r=> r.ok ? r.blob() : null).catch(()=> null);
      return { audio, file };
    },
    last:part=> !part.file,   // a link that this page can’t read can’t be joined, so nothing more is paid
    async finish(parts){
      const read = parts.filter(p=> p.file), heard = speechTotal(texts.slice(0, read.length || 1), o.weighted);
      if(read.length<texts.length){
        const message = o.weighted==="utf8" ? t("The parts can’t be joined here, so only the first {to} of {from} UTF-8 bytes are read out.")
          : t("The parts can’t be joined here, so only the first {to} of {from} characters are read out.");
        n._sent = { text:message.replace("{to}", heard).replace("{from}", speechTotal(texts, o.weighted)) };
      }
      if(!read.length) return { audio:parts[0].audio };
      const audio = URL.createObjectURL(read.length>1 ? await M.joinSounds(read.map(p=> p.file)) : read[0].file);
      read.forEach(p=> URL.revokeObjectURL(p.audio));
      return { audio };
    } });
}
function tooMuchText(texts, weighted){
  if(!texts) return weighted==="utf8" ? t("A character needs more UTF-8 bytes than this model allows. Choose another model.")
    : t("A Han character needs two units, but this model allows only one. Choose another model.");
  const message = weighted==="utf8" ? t("This text is too long for this model: {n} UTF-8 bytes, and at most about {most} go in one run. Shorten it, or choose another model.")
    : t("This text is too long for this model: {n} characters, and at most about {most} go in one run. Shorten it, or choose another model.");
  return message.replace("{n}", speechTotal(texts, weighted)).replace("{most}", speechTotal(texts.slice(0, MOST_PARTS), weighted));
}
// Speech joins a text that goes in parts into one sound here, so that sound is a file, whatever the model answers with. Only for a text
// and a model that are known before the run. speechCap(step) gives the request limit and counting rule.
function spokenInParts(src, links, byId){
  const known = (port, typed)=>{ const wire = links.find(l=> l.to.node===src.id && port.test(l.to.port) && !leftEmpty(byId(l.from.node))); return wire ? sureText(wire, links, byId) : typed; };
  const text = known(/^(text|prompt)$/, src.fields.prompt), as = { ...src, fields:{ ...src.fields, model:known(/^model$/, src.fields.model) } };
  if(!text || !as.fields.model || !speaksInParts(as)) return false;
  const rule = speechCap(as);
  return !!rule && speechPlan(String(text), musicTextOverrides(known(/^extraJson$/, src.fields.extraJson)), rule).texts?.length>1;
}
// What stops a step because such a Speech is wired to it, or "". it: as for linkProblem. The rest of the run goes on without it (leftOut).
function spokenLinkProblem(n, it, links, byId){
  const joined = (id)=>{ const src = byId(id); return src?.type==="tts" && spokenInParts(src, links, byId) ? { ...src, type:"mixaudio" } : src; };   // a sound made here
  return links.some(l=> joined(l.from.node)!==byId(l.from.node)) ? linkProblem(n, it, links, joined) || voiceSampleProblem(n, it, links, joined) : "";
}
// The steps whose picture NanoGPT puts inside its reply, for givesFile. recraft-crisp-upscale answers with a link, whatever is asked for. The others
// under recraft-ai/ were not tried, so theirs shows only when they have run, like that of a model which an earlier step still has to name.
function picturesMade(src, links, byId){
  if(!/^(image|edit|inpaint)$/.test(src.type) || /^https:/i.test(src.out?.image || "")) return false;
  const wire = links.find(l=> l.to.node===src.id && l.to.port==="model"), model = wire ? sureText(wire, links, byId) : src.fields.model || "-";
  return !!model && !/^\s*recraft-ai\//i.test(model);
}
// What a wire brings to an input that takes a picture by its link. An Image input opens its link and gives the file, so the link is
// read from the step itself, also where a Decide hands that file on. value(wire): what a wire brings.
function wiredLink(wire, links, byId, value){
  const src = byId(wire.from.node), got = value(wire);
  if(src?.type==="upload") return String(inputLink(src, "image")).trim() || got;
  const from = got && src?.type==="decide" && links.find(l=> l.to.node===src.id && /^img\d*$/.test(l.to.port) && value(l)===got);
  return from ? wiredLink(from, links, byId, value) : got;
}
const REMIX_LINK = "This model needs a hosted track. Wire one from a Music step, or pick another model.";
const remixWantsLink = (model, params)=> !!params?.audio_url || String(model).trim().toLowerCase()==="minimax/music-cover";
// What stops a step because a file on its wires has no public link, or "". it: the catalog entry of its model { id, params }, or null.
function linkProblem(n, it, links, byId){
  const from = (port)=> links.filter(l=> l.to.node===n.id && l.to.port===port).map(l=> byId(l.from.node)).filter(src=> src && !leftEmpty(src));
  const isFile = (port, made)=>{ const all = from(port); return all.length>0 && all.every(src=> givesFile(src, links, byId, made)); };
  if(n.type==="cleanvoice") return isFile(from("audio").length ? "audio" : "video") ? t(CLEANVOICE_FILE) : "";
  if(n.type==="splitsong") return isFile("audio") ? t(SONG_LINK_ONLY) : "";
  if(n.type==="videosound") return isFile("video") ? t(VIDEO_LINK_ONLY) : "";
  if(!it) return "";
  if(n.type==="music") return musicFileProblem(n, it.params, links, byId);
  if(n.type==="remix") return remixWantsLink(it.id, it.params) && !/"audio_url"/.test(n.fields.extraJson||"") && isFile("audio") ? t(REMIX_LINK) : "";
  if(!VIDEO_EXTRA_PORTS[n.type]) return "";
  if(n.type==="vedit" && it.params.background_image && from("background").length){
    if((n.fields.modelOpts?.output_format || "mp4")!=="mp4") return t("Choose MP4 to use a background image.");
    if(isFile("background", picturesMade)) return t("Use the sample background or connect an image with a public HTTPS URL.");
  }
  const ports = [...new Set(links.filter(l=> l.to.node===n.id).map(l=> l.to.port))], file = videoLinkOnlyPorts(n.type, it, n.fields.modelOpts, ports).find(port=> isFile(port));
  return file ? linkOnlyText(n.type, file) : "";
}
// What a step can't do without: the inputs that can bring it, how many wires, what to say, and the fields of its own that can hold it instead.
const NO_PICTURE = [/^image$/, 1, "Connect a picture."], NO_VIDEO = [/^video$/, 1, "Connect a video first."], NO_SOUND = [/^audio$/, 1, "Connect at least one sound."], NO_WORDS = [/^text$/, 1, "Type some words first.", "text"];
// Same names and order as nanoodle-js/src/humanoid/catalog.mjs. The editor
// and a downloaded player can check wired choices before any chat request.
const CHARACTER_PACKS = {
  All:"Idle Walk Run Jump Punch Kick Slash Block Dodge Flinch Jab Duck Sneak Limp Backpedal Sidestep Look Wave Recoil Stagger Throw Taunt Laugh Bow",
  Starter:"Idle Walk Run Jump Punch Kick Slash Block Dodge Flinch",
  Travel:"Idle Walk Run Sneak Backpedal Sidestep Limp Look",
  Combat:"Punch Jab Kick Slash Block Dodge Duck Flinch Throw",
  Reactions:"Block Dodge Duck Flinch Limp Recoil Stagger",
  Gestures:"Look Wave Taunt Laugh Bow",
};
const CHARACTER_CLIPS = CHARACTER_PACKS.All.split(" ");
const CHARACTER_CHOICES = Object.keys(CHARACTER_PACKS).concat(CHARACTER_CLIPS);
function characterNumber(v){
  return v==null ? 1 : typeof v==="number" ? v : typeof v==="string" ? +(v.trim() || "1") : NaN;
}
function characterSelection(text,take,picks=new Map()){
  const selected = new Set();
  for(const item of (String(text ?? "").trim() || "All").split(",")){
    const part=item.trim().toLowerCase(), pin=part.match(/^([a-z]+)@([1-8])$/);
    const key = CHARACTER_CHOICES.find(name=>name.toLowerCase()===(pin ? pin[1] : part));
    if(!key) return null;
    if(pin){
      if(!CHARACTER_CLIPS.includes(key) || (String(take ?? "").trim() && +take===0)) return null;
      if(picks.has(key) && picks.get(key)!==pin[2]) return null;
      picks.set(key,pin[2]);
    }
    for(const name of (CHARACTER_PACKS[key] || key).split(" ")) selected.add(name);
  }
  return selected;
}
const STEP_NEEDS = {
  artdirector:[[/^prompt$/, 1, "Describe the design change for Art Director.", "prompt"]],
  facerig:[[/^mesh$/, 1, "Connect a GLB model to Face Rig."]],
  circuit:[[/^prompt$/, 1, "Describe what the circuit should do, or what to change.", "prompt"]],
  case:[[/^circuit$/, 1, "Connect the circuit output of a Circuit step."], [/^prompt$/, 1, "Describe the case.", "prompt"]],
  program:[[/^circuit$/, 1, "Connect the circuit output of a Circuit step."], [/^prompt$/, 1, "Describe what the finished thing should do.", "prompt"]],
  lipsync3d:[[/^mesh$/, 1, "Connect a face rig to Lip Sync 3D."]],
  animated:[[/^mesh$/, 1, "Connect a GLB model to Animated."], [/^prompt$/, 1, "Describe how the 3D model should move.", "prompt"]],
  localskeleton:[[/^mesh$/, 1, "Connect a standing character GLB to Skeleton."]],
  skeleton:[[/^mesh$/, 1, "Connect a standing character GLB to Skeleton."]],
  moveset:[[/^mesh$/, 1, "Connect the model from Skeleton to Moveset."]],
  dupload:[[/^$/, 1, "no document — upload one first", "document"]], choice:[[/^$/, 1, ()=> NO_OPTIONS, "options"]],   // each page has its own words for that
  upload:[[/^$/, 1, "no image — upload or capture one first", "image", "url", "texture"]], aupload:[[/^$/, 1, "no audio — upload a clip first", "audio", "url"]], vupload:[[/^$/, 1, "no video — upload a clip first", "video", "url"]],
  edit:[[/^image\d*$/, 1, NO_PICTURE[2]]], inpaint:[[...NO_PICTURE, "image"]], resize:[NO_PICTURE], mask:[NO_PICTURE], vision:[NO_PICTURE], ivideo:[NO_PICTURE], composite:[[/^image\d*$/, 2, "Connect at least two pictures."]],
  vedit:[NO_VIDEO], vframes:[NO_VIDEO], trimvideo:[NO_VIDEO], extractaudio:[NO_VIDEO], videosound:[NO_VIDEO], soundtrack:[NO_VIDEO, NO_SOUND], combine:[[/^vid\d*$/, 2, "wire at least two clips to combine"]],
  transitionvideo:[[/^video$/, 1, "Connect the first clip."], [/^video2$/, 1, "Connect the second clip."]],
  trim:[NO_SOUND], remix:[NO_SOUND], lipsync:[NO_SOUND], mixaudio:[[/^audio\d*$/, 1, NO_SOUND[2]]], splitsong:[[/^audio$/, 1, "Connect a song to split."]],
  transcribe:[[/^audio$/, 1, "no audio — wire an audio clip in, or paste a public link", "url"]], cleanvoice:[[/^(audio|video)$/, 1, "no audio — wire an audio clip in, or paste a public link", "url"]],
  lettering:[NO_WORDS], vlettering:[NO_WORDS], qr:[[/^text$/, 1, "Type a link or some text for the QR code.", "text"]], split:[[/^text$/, 1, "There is no text to split."]],
  decide:[[/^img\d*$/, 2, "Connect at least two pictures."]], "slice-3d":[[/^model$/, 1, "Wire a 3D model into Slice 3D."]], render3d:[[/^model$/, 1, "Connect a 3D model first"]], "sprite-stack-render":[[/^sheet$/, 1, "Wire the Slice 3D sheet into Sprite stack render."]],
};
// Why this step can't run whatever arrives, because nothing is there to bring what it works on, or "". For leftOut.
function missingInput(n, links, byId){
  const wired = (port)=> links.some(l=> l.to.node===n.id && l.to.port===port && !leftEmpty(byId(l.from.node)));   // a wire can fill a field too
  if(optNode(n) || n.type==="decide" && (wired("mode") || decideMode(n.fields)!=="pick") || n.type==="split" && (wired("missing") || n.fields.missing==="empty")) return "";
  if(n.type==="game" && n.fields.voice!=null && (typeof n.fields.voice!=="string" || n.fields.voice.trim())) return t("Connect Voice Network to Network on Game.");
  if(n.type==="lipsync3d"){
    // A list can stringify to a valid choice. Only check saved fields
    // that survive the wires. A blank optional Text leaves the field alone.
    for(const key of ["mode","take","strength","expression","blink","dialogue","cues"]){
      if(n.fields[key]==null || typeof n.fields[key]!=="object") continue;
      const wire = links.find(l=> l.to.node===n.id && l.to.port===key);
      if(!wire || sureText(wire, links, byId)===null) return t("Check Lip Sync 3D's " + key + " setting.");
    }
  }
  const lacks = (STEP_NEEDS[n.type] || []).find(([port, least, says, ...own])=> !own.some(key=> wired(key) || String(n.fields[key] ?? "").trim())
    && links.reduce((sum, l)=> sum + (l.to.node===n.id && port.test(l.to.port) && !leftEmpty(byId(l.from.node)) ? l.from.port==="images" ? 2 : 1 : 0), 0) < least);
  if(lacks) return t(typeof lacks[2]==="function" ? lacks[2]() : lacks[2]);
  if(/^(collisionnet|effectsnet|steeringnet|voicenet)$/.test(n.type)){
    // Text and Choice can replace saved fields. Check each known value now.
    try{ globalThis.NanoodleEngine?.gameNetwork?.(n.type, networkFields(n, links, byId)); }
    catch(error){ return t(error.message); }
  }
  if(/^(spellforge|livingworlds|artdirector)$/.test(n.type)){
    // A saved target might be unsupported even while the engine is loading.
    if(n.type==="artdirector" && n.fields.target!==undefined && !/^(spellforge|livingworlds)$/i.test(String(n.fields.target).trim())) return t("Choose Spell Forge or Living Worlds.");
    // Validate typed settings and unambiguous Text or Choice wires before starting
    // a paid edit. A generated plan gets its full check when it arrives.
    const fields = { ...n.fields }, waiting = new Set();
    for(const wire of links){
      const key = wire.to.port;
      if(wire.to.node!==n.id || key==="image" || key==="runIf") continue;
      const value = sureText(wire, links, byId);
      if(value===undefined){ waiting.add(key); delete fields[key]; }
      else if(value!==null) fields[key] = value;
    }
    const complete = n.type!=="artdirector" && designWires(n, links, byId).complete;
    const known = key=> !complete && !waiting.has(key);
    try{ globalThis.NanoodleEngine?.designSettings?.(n.type, fields, known); }
    catch(error){ return t(error.message); }
  }
  if(n.type==="facerig" || n.type==="lipsync3d"){
    const value = key=>{
      const wire = links.find(l=> l.to.node===n.id && l.to.port===key);
      return String((wire ? sureText(wire, links, byId) : n.fields[key]) ?? "").trim();
    };
    if(n.type==="facerig"){
      if(["prompt","model"].some(key=> /data:[^:,\s]*,|blob:/i.test(value(key)))) return t("Face Rig takes text here. Connect the GLB to the mesh input.");
    }else{
      const source=links.find(l=>l.to.node===n.id && l.to.port==="mode"), incoming=source && sureText(source, links, byId);
      const pending=source && incoming===undefined, mode=pending ? "" : String(incoming ?? n.fields.mode ?? "").trim() || "recording";
      if(!pending && mode!=="game" && mode!=="recording") return t("Choose Recording or Game dialogue in Lip Sync 3D.");
      const recording=!pending && mode==="recording";
      if(recording && !wired("audio")) return t("Connect a voice to Lip Sync 3D or choose Game dialogue.");
      if(!pending && mode==="game" && (wired("audio") || wired("dialogue") || wired("cues") || links.some(l=>l.from.node===n.id && (l.from.port==="audio" || l.from.port==="cues")))) return t("Game dialogue uses the model alone. Disconnect the recording wires or choose Recording.");
      const take=value("take"), strength=value("strength"), expression=value("expression"), blink=value("blink"), dialogue=recording && value("dialogue"), cues=recording && value("cues");
      if(take && !(Number.isInteger(+take) && +take>=1 && +take<=8)) return t("Pick a gesture take from 1 to 8.");
      if(strength && !(+strength>=.25 && +strength<=1.5)) return t("Set speech strength from 0.25 to 1.5.");
      if(expression && !/^(neutral|happy|worried|surprised|focused)$/.test(expression)) return t("Use neutral, happy, worried, surprised or focused.");
      if(blink && !/^(true|false|yes|no|on|off|1|0)$/i.test(blink)) return t("Set Blink to true or false.");
      if(!cues && dialogue && (dialogue.length>2000 || !/[a-z]/i.test(dialogue) || /[0-9]/.test(dialogue))) return t("Use up to 2,000 characters of English dialogue. Spell out numbers.");
      if(cues){
        try{
          if(cues.length>250000 || !Array.isArray(JSON.parse(cues)?.mouthCues)) return t("Use a JSON object with a mouthCues array.");
          globalThis.NanoodleEngine?.lipSettings?.({cues});
        }catch(error){ return t(error.code==="invalid-setting" ? error.message : "Use a JSON object with a mouthCues array."); }
      }
    }
  }
  if(n.type==="animated"){
    const value = key=>{
      const wire = links.find(l=> l.to.node===n.id && l.to.port===key);
      return String((wire ? sureText(wire, links, byId) : n.fields[key]) ?? "").trim();
    };
    const clip = value("clip"), duration = value("duration"), loop = value("loop"), rounds = value("rounds");
    const badNumber = key=> !wired(key) && n.fields[key]!=null && !["number","string"].includes(typeof n.fields[key]);
    if(Array.from(clip).length>64 || /[\x00-\x1f\x7f\u2028\u2029]/.test(clip)) return t("Use a single line of up to 64 characters for the clip name.");
    if(badNumber("duration") || duration && !(+duration>=.25 && +duration<=30)) return t("Animated needs a length from 0.25 to 30 seconds.");
    if(!wired("loop") && n.fields.loop!=null && typeof n.fields.loop==="object" || loop && !/^(true|false|yes|no|on|off|1|0)$/i.test(loop)) return t("Set Loop to true or false.");
    if(badNumber("rounds") || rounds && !(Number.isInteger(+rounds) && +rounds>=0 && +rounds<=6)) return t("Animated takes 0 to 6 repairs.");
    if(["prompt","model","clip"].some(key=> /data:[^:,\s]*,|blob:/i.test(value(key)))) return t("Animated takes text here. Connect the GLB to the mesh input.");
  }
  if(/^(circuit|case|program)$/.test(n.type)){
    const missing = hardwareProblem(n.type), wire = links.find(l=> l.to.node===n.id && l.to.port==="rounds"), rounds = String((wire ? sureText(wire, links, byId) : n.fields.rounds) ?? "").trim();
    if(missing) return missing;
    if(rounds && !(Number.isInteger(+rounds) && +rounds>=0 && +rounds<=HARDWARE_ROUNDS_MAX)) return t("Choose 0 to 8 repairs.");
  }
  if(n.type==="skeleton" || n.type==="localskeleton" || n.type==="moveset"){
    const known = key=>{
      const wire = links.find(l=> l.to.node===n.id && l.to.port===key);
      const text = wire ? sureText(wire, links, byId) : null;
      return (text===null ? n.fields[key] : text) ?? "";
    };
    if(n.type==="skeleton" || n.type==="localskeleton"){
      if(["prompt","model"].map(known).some(v=> typeof v!=="string" || /\b(?:data:[^\s,]*,|blob:)|^\s*data:/i.test(v))) return t("Use text for Skeleton’s model and fitting notes.");
    }else{
      // Check the original shapes before coercion. [] would become a blank and [2] a valid take.
      const moves = known("moves"), take = characterNumber(known("take")), speed = characterNumber(known("speed"));
      if(typeof moves!=="string" || !characterSelection(moves,take)) return t("Choose a pack or list clips. Use Walk@3 for a single take. Clear individual takes before choosing all 8.");
      if(!(Number.isInteger(take) && take>=0 && take<=8)) return t("Choose a take from 1 to 8 or select all takes.");
      if(!(speed>=.25 && speed<=3)) return t("Choose a speed from 0.25 to 3.");
    }
  }
  if(n.type==="transitionvideo"){
    const field = name=>{
      const wire = links.find(l=> l.to.node===n.id && l.to.port===name);
      const text = wire && sureText(wire, links, byId);
      return !wire || text===null ? n.fields[name] : text;
    };
    const effect = field("effect"), duration = field("duration");
    if(effect!=null && effect!=="" && !VIDEO_TRANSITIONS.some(([id])=>id===effect)) return t("Choose Crossfade or a wipe direction.");
    if(duration!=null && duration!=="" && !((typeof duration==="number" || typeof duration==="string") && Number(duration)>=.1 && Number(duration)<=10))
      return t("Set the overlap from 0.1 to 10 seconds.");
  }
  // A Text can stand in for a file with its address. The editor doesn't draw that wire, but a workflow file can hold it.
  // A step that works here opens a file next to this page as well.
  const link = (text)=>{ if(/^(data|blob):/i.test(text) || !isPaidNanoType(n.type) && /^\S+\.\w{2,5}([?#]\S*)?$/.test(text)) return true; try{ return /^https?:$/.test(new URL(text).protocol); }catch(e){ return false; } };
  const words = links.some(l=>{ const src = l.to.node===n.id && n.type!=="endpoint" && /^(image|img|mask|video|vid|audio)\d*$/.test(l.to.port) && byId(l.from.node), text = src?.type==="text" && sureText(l, links, byId); return text && !link(text.trim()); });
  return words ? t("Use a full link that starts with https://.") : "";
}
// An Avatar without a picture, whose model wants a portrait (needed).
const noPortrait = (n, needed, links, byId)=> n.type==="lipsync" && !!needed && !links.some(l=> l.to.node===n.id && l.to.port==="image" && !leftEmpty(byId(l.from.node)));
// Why an Overlay video can't run whatever arrives, or "". Asked before anything is paid.
function overlayProblem(n, links, byId){
  const empty = (port)=> !links.some(l=> l.to.node===n.id && l.to.port===port && !leftEmpty(byId(l.from.node)));
  return n.type!=="overlayvideo" ? "" : empty("video") ? t("Connect the video below.") : empty("top") ? t("Connect the video on top.") : "";
}
// What kind of 3D file this is ("glb", "fbx"…) by its first bytes, or "" when they don't tell. size: of the whole file.
const MESH_STARTS = [["glb",/^glTF/], ["fbx",/^(Kaydara FBX|; FBX)/], ["ply",/^ply\s/], ["blend",/^BLENDER/], ["usdz",/^PK\x03\x04[^]*\.usd/], ["3mf",/^PK\x03\x04[^]*(\[Content_Types\]|3D\/)/], ["zip",/^PK\x03\x04/],
  ["gltf",/^\s*\{/], ["stl",/^solid\s/], ["obj",/^(?:#[^\n]*\n\s*)*(mtllib|o|g|v)\s/]];
function meshKind(bytes, size){
  const head = String.fromCharCode(...bytes.subarray(0, 400)), known = MESH_STARTS.find(([, start])=> start.test(head));
  if(known) return known[0];
  // A binary STL has no mark, but its size follows from its number of triangles.
  return bytes.length>=84 && 84 + 50*new DataView(bytes.buffer, bytes.byteOffset).getUint32(80, true)===size ? "stl" : "";
}
// The start of a file kept as a data: address, and the size of all of it. null for another address.
function dataStart(url, most){
  const head = /^data:[^,]{0,200};base64,/.exec(url)?.[0], long = url.length - (head||"").length;
  if(!head) return null;
  try{ return { bytes:Uint8Array.from(atob(url.substr(head.length, most*4)), c=> c.charCodeAt(0)), size:long/4*3 - /=*$/.exec(url.slice(-2))[0].length }; }catch(e){ return null; }
}
// The start of what a 3D input holds, or null: a link, or a file that this page has yet to open.
function meshStart(n, most){
  const own = n._glbBytes;
  return own ? { bytes:new Uint8Array(own, 0, Math.min(most*3, own.byteLength)), size:own.byteLength } : dataStart(String(n.fields.model || ""), most);
}
// What a 3D input holds ("glb", "fbx"…), or "". The file itself says so, else its name, the type in its data: address, or the ending of its link.
function meshHeld(n){
  const start = meshStart(n, 134), f = n.fields, held = String(f.model || f.url || ""), name = n._glbName || f.modelFile?.name || (/^data:/.test(held) ? "" : held);
  const type = /^data:(?:model|application)\/(?:x-)?(gltf|ply|fbx|obj|stl)(-binary)?\b/i.exec(held);
  return start && meshKind(start.bytes, start.size) || (/\.(glb|gltf|ply|fbx|obj|stl|usdz|3mf|blend)$/i.exec(String(name).split(/[?#]/)[0])?.[1] || (type?.[2] ? "glb" : type?.[1]) || "").toLowerCase();
}
const fileSize = (bytes)=> bytes<1048576 ? Math.max(1, Math.round(bytes/1024)) + " KB" : (bytes/1048576).toFixed(1) + " MB";
const meshWord = (kind)=> kind==="gltf" ? "glTF" : kind.toUpperCase();
// An OBJ names the file that has its colors near its top. That file stays behind.
const OBJ_COLORS = "The colors of this OBJ are in another file, so they get lost.";
function meshLosesColors(n){ return meshHeld(n)==="obj" && /^[ \t]*mtllib\s/m.test(new TextDecoder().decode(meshStart(n, 20000)?.bytes || new Uint8Array())); }
// The files each step opens. A 3D model step goes by the text of its model in NanoGPT's list. One that says nothing is sent any file.
const MESH_TAKES = [[/^tripo3d\/smart-segment\/model$/,"glb"], [/^tripo3d\/smart-uv$/,"glb gltf obj stl"], [/^(tripo3d\/(texture|convert|rig)$|meshy\/)/,"glb gltf fbx obj stl"], [/^hyper3d\/(lowpoly|rigging)$/,"glb fbx obj stl usdz"]];
const meshTakes = (n)=> ({ render3d:"glb gltf", "slice-3d":"glb gltf ply", skeleton:"glb", localskeleton:"glb", moveset:"glb", build3d:"glb", animated:"glb", facerig:"glb", lipsync3d:"glb", case:"glb", game:"glb" }[n.type] || n.type==="model3d" && MESH_TAKES.find(([id])=> id.test(n.fields.model))?.[1] || "").split(" ").filter(Boolean);
// Why a step can't open the file of the 3D input wired to it, or "". Said before anything is paid.
function meshProblem(n, links, byId){
  const takes = meshTakes(n);
  for(const l of takes.length ? links : []){
    const src = l.to.node===n.id && /^(model|mesh\d*)$/.test(l.to.port) && byId(l.from.node), kind = src?.type==="mupload" ? meshHeld(src) : "";
    if(kind && !takes.includes(kind)) return t("This 3D file is {format}, and {node} takes {opens}. Save it as GLB, or convert it with a 3D model step first.").replace("{format}", meshWord(kind)).replace("{node}", ()=> String(n.name || "").trim() || t(NODE_TYPES[n.type].title)).replace("{opens}", takes.map(meshWord).join(", "));
  }
  return "";
}
// NanoGPT lists only the duration for this model. Text outside Runware’s limits comes back as a generic 502
// (invalidPrompt or invalidLyrics). https://runware.ai/docs/models/ace-step-v1-5-turbo
const ACE_TURBO_LIMITS = { model:"ACE-Step-v1.5-Turbo", min:2, max:3000, unit:"unicode_code_points", trim:true,
  lyrics:{ min_length:10, max_length:3000, required:false } };
// An unknown wire or invalid JSON leaves the effective text unknown until the request is built.
function musicTextOverrides(extra){
  if(typeof extra!=="string" || !extra.trim()) return extra;
  try{ return JSON.parse(extra); }catch{ return undefined; }
}
// Before the run, check only certain inputs. After the wires have filled the fields, check the actual text.
function aceStepTextProblem(n, links = [], byId){
  const f = n.fields;
  const limits = ACE_TURBO_LIMITS;
  if(n.type!=="music" || f.model!==limits.model) return "";
  const known = (port)=>{
    const wire = links.find(l=> l.to.node===n.id && l.to.port===port);
    const text = wire && sureText(wire, links, byId);
    return !wire || text===null ? f[port] ?? "" : text;   // an optional blank keeps the typed value
  };
  const extra = musicTextOverrides(known("extraJson"));
  if(extra===undefined) return "";
  const length = (key, port)=>{
    const value = extra && Object.hasOwn(extra, key) ? extra[key] : known(port);
    if(value===undefined) return null;   // a wire whose text is still unknown
    let size = 0;
    for(const ch of String(value ?? "").trim()) if(++size>limits.max) break;
    return size;
  };
  const style = length("input", "prompt"), lyrics = length("lyrics", "lyrics");
  if(style!=null && (style<limits.min || style>limits.max)) return t("Use 2–3,000 characters for the musical style.");
  if(lyrics && (lyrics<limits.lyrics.min_length || lyrics>limits.lyrics.max_length)) return t("Use 10–3,000 characters for Lyrics, or leave it blank for an instrumental.");
  return "";
}
// What a song model says when its words are missing (Mureka refuses such a song), or "". Words on a wire are checked when they arrive.
const LYRICS_NEEDED = "This model needs lyrics. Type them in the Lyrics box or connect a text.";
function lyricsProblem(n, links, byId){
  if(!/^(music|remix|tts)$/.test(n.type) || /"lyrics"/.test(n.fields.extraJson||"") || links.some(l=> l.to.node===n.id && l.to.port==="lyrics" && !leftEmpty(byId(l.from.node)))) return "";
  try{ assertGenerateSongLyrics(n.fields.model, n.type==="tts" ? "" : n.fields.lyrics); return ""; }catch(e){ return e.message; }   // Speech has no box for them
}
// An Edit without words, on a model that needs them, or "". takesNone: its model works from the picture alone. A wire counts as words,
// unless it comes from a Text that is blank and stays so.
function editWordsProblem(n, takesNone, links, byId){
  if(n.type!=="edit" || takesNone || promptOptional(n.fields)) return "";
  const from = links.filter(l=> l.to.node===n.id && l.to.port==="prompt").map(l=> byId(l.from.node)).filter(src=> !leftEmpty(src));
  const blank = (src)=> src?.type==="text" && !String(src.fields.text ?? "").trim() && !links.some(l=> l.to.node===src.id);
  return (from.length ? from.every(blank) : !String(n.fields.prompt ?? "").trim()) ? t("no edit instruction") : "";
}
// The request options with the extra wires added, each under the name the model lists. link(url, kind, word) gives the
// address to send: a public link where there is one, else the file. note(msg) reports what is left out. fields: the step's, for the times of its keyframes.
async function withVideoWires(type, it, opts, inp, link, note, fields){
  if(pixverseFal(it?.id ?? fields?.model, opts.extra)){
    const problem = pixverseFalProblem(type, opts.extra, inp, fields);
    if(problem) throw new Error(problem);
    opts = { ...opts, extra:pixverseFalOptions(type, opts.extra) };
  }
  if(isMagixx(it?.id)){
    const plan = magixxPlan(type, opts.extra, inp);
    if(plan.error) throw new Error(plan.error);
    opts = { ...opts, extra:plan.extra };
  }
  const wired = videoFilled(inp).filter(k=> isVideoExtraPort(type, k)).sort((a,b)=> portIdx(a)-portIdx(b));
  if(!wired.length) return opts;
  const ports = videoRunPorts(type, it, opts.extra);
  if(type==="lipsync" && ports.audio2){ ports.audio = { key:"left_audio" }; wired.unshift("audio"); }   // two people: the avatar's own sound port is the left voice
  const out = Object.assign({}, opts), extra = out.extra = Object.assign({}, opts.extra), lists = {}, unused = new Set();
  for(const port of wired){
    const word = videoPortWord(port), spec = ports[word], kind = videoPortType(port);
    if(!spec){ unused.add(word); continue; }
    if(kind==="text"){
      extra[spec.key] = videoJsonList(it, port, inp[port]);
      const secs = port==="multi_prompt" && shotsSecs(it, jsonList(inp[port]));
      if(secs && out.dims) out.dims = Object.assign({}, out.dims, { duration:secs });
      if(secs && out.duration) out.duration = secs;
      continue;
    }
    let files = [].concat(inp[port]).filter(Boolean);
    if(kind!=="image"){
      files = await Promise.all(files.map(f=> link(f, kind, word)));
      if(videoLinkOnly(it, spec.key) && files.some(f=> !/^https?:/.test(f))) throw new Error(linkOnlyText(type, port));
    }
    const on = kind==="audio" && it && it.params && /\bEnable (\w+)/.exec(videoSays(it, spec.key));   // "Enable generate_audio": the voice counts only with that switch on
    if(on && it.params[on[1]]) extra[on[1]] = true;
    if(word==="keyframe") out.keyframes = (out.keyframes || []).concat({ time:keyframeTime(fields, port) ?? 0, image_url:files[0] }).sort((a,b)=> a.time-b.time);
    else if(VIDEO_LIST_PORT_RE.test(port) || word==="middle") lists[word] = (lists[word] || []).concat(files);
    else if(word==="endframe" && spec.key==="last_image"){ out.last_image = files[0]; delete extra.last_image; }   // a saved copy must not replace the wire
    else if(spec.key) extra[spec.key] = files[0];
    else{ out[/^https?:/.test(files[0]) ? "audioUrl" : "audioDataUrl"] = files[0]; delete extra.audioUrl; delete extra.audioDataUrl; }
  }
  for(const word of Object.keys(lists)){
    const all = lists[word], cap = ports[word].cap;
    if(all.length>cap && note) note(t(word==="ref" ? "dropped {n} reference image(s) over this model's limit of {max}" : "dropped {n} reference file(s) over this model's limit of {max}").replace("{n}", all.length-cap).replace("{max}", cap));
    if(word==="ref"){ out.refImages = all.slice(0, cap); out.refKey = ports.ref.key; }
    else extra[ports[word].key] = all.slice(0, cap);
  }
  for(const word of unused) if(note) note(word==="endframe" ? "end frame ignored — this model can't morph" : word==="ref" ? "reference image(s) ignored — this model doesn't support them"
    : "wired " + videoPortType(word) + " ignored — this model doesn't take one");
  return soundJobOpts(it, out);
}
// Libraries with the Video edit audio port check required wires before calling ctx.video.
// Leave them connected and resolve local sounds and clips the same way the page does.
async function videoWiresForLibrary(ctx, type, it, opts, inp, link, note, fields){
  const wired = Object.keys(inp).filter(k=> isVideoExtraPort(type, k));
  if(!wired.length) return inp;
  const rest = Object.assign({}, inp);
  if(window.NanoodleEngine?.NODE_TYPES?.vedit?.inputs?.includes("audio")){
    for(const k of wired){
      const kind = videoPortType(k);
      if(!inp[k] || (kind!=="video" && kind!=="audio")) continue;
      const resolve = url=> link(url, kind, videoPortWord(k));
      rest[k] = Array.isArray(inp[k]) ? await Promise.all(inp[k].filter(Boolean).map(resolve)) : await resolve(inp[k]);
    }
    return rest;
  }
  // A cached older library can only carry these wires in the final request.
  const send = ctx.video, shots = shotsForPrompt(type, it, opts, inp);
  for(const k of wired) delete rest[k];
  if(shots) rest.prompt = "-";   // gets past the library's check for a prompt; it is not sent
  ctx.video = async (model, prompt, opts, image)=> send(model, shots ? undefined : prompt, await withVideoWires(type, it, opts, inp, link, note, fields), image);
  return rest;
}
// What the card calls a port that comes and goes with the model. Video edit's lone "image" is the character.
function modelPortName(port){
  const [, word, i] = port.match(/^(.*?)(\d*)$/), named = { endframe:"end frame", img:"image", refvideo:"ref video", refaudio:"ref audio",
    middle:"middle picture", look:"look picture", multi_prompt:"shots (JSON)", element_list:"elements (JSON)", keyframes:"keyframes (JSON)",
    presenter_image:"presenter", presenter_audio:"presenter’s voice", guest_image:"guest", guest_audio:"guest’s voice", background_music:"background music" };
  return port==="audio2" ? t("right voice") : t(port==="image" ? "character" : named[word] || word) + (i ? " "+i : "");
}
// Read metadata once per recording. Repaint the estimate when the
// duration arrives, without waiting to show the graph or app.
const AVATAR_AUDIO_SECS = new Map();
// Track only the readings started here. Bundled samples come with a
// duration and must survive graph changes without opening the file.
const AVATAR_AUDIO_READS = new Map();
function pruneAvatarAudio(graph){
  if(!AVATAR_AUDIO_READS.size) return;
  const unused = new Set(AVATAR_AUDIO_READS.keys()), sources = new Map(graph.nodes.map(n=> [n.id, n]));
  // Keep every wired voice. A size limit would re-read live recordings
  // each time a previous measurement repaints a large workflow.
  for(const { from, to } of graph.links){
    if(to.port!=="audio" && to.port!=="audio2") continue;
    unused.delete(avatarAudioSource(sources.get(from.node), from.port, graph.links));
    if(!unused.size) return;
  }
  for(const url of unused){
    AVATAR_AUDIO_READS.delete(url);
    AVATAR_AUDIO_SECS.delete(url);
  }
}
// Browsers reject valid PCM at very low sample rates. The app already
// bundles the recording reader. Use it only on a local WAV, never a URL.
const INLINE_WAV = /^data:audio\/(?:x-)?wave?;base64,/i;
async function avatarPcmSeconds(url){
  if(!INLINE_WAV.test(url) || typeof loadMediaTools!=="function") return null;
  try{
    const media = await loadMediaTools();
    const bytes = typeof dataUrlToBytes==="function" ? dataUrlToBytes(url) : await window.NanoodleEngine.mediaArrayBuffer(url);
    return media.pcmWavSeconds(bytes);
  }catch{ return null; }
}
function cachedAvatarSeconds(url, refresh){
  if(AVATAR_AUDIO_SECS.has(url)) return AVATAR_AUDIO_SECS.get(url);
  if(AVATAR_AUDIO_READS.has(url)) return null;   // pending or unreadable
  const reading = cleanVoiceMediaSeconds(url, false).then(async seconds=>{
    // A removed recording may even have been reconnected in the meantime.
    if(AVATAR_AUDIO_READS.get(url)!==reading) return;
    if(!(seconds>0)) seconds = await avatarPcmSeconds(url);
    if(AVATAR_AUDIO_READS.get(url)!==reading || !(seconds>0)) return;
    AVATAR_AUDIO_SECS.set(url, seconds);
    refresh();
  });
  AVATAR_AUDIO_READS.set(url, reading);
  return null;
}
// An upload already has a file before its first run. Do not open a link
// from a shared workflow for a price, or measure a replaced recording.
function avatarAudioSource(src, port, links){
  if(links && port==="text" && /^(text|choice)$/.test(src?.type) && !links.some(l=> l.to.node===src.id)){
    const value = writtenText(src).trim();
    return INLINE_WAV.test(value) ? value : "";
  }
  if(src?.type==="aupload"){
    const { audio, url } = src.fields || {};
    if(typeof audio==="string" && /^(data:|blob:|examples\/)/i.test(audio)) return audio;
    return url && (!audio || audio===url) ? openedLink(src) : "";
  }
  const held = src?.out?.[port];
  return held && typeof currentResult==="function" && currentResult(src) ? held : "";
}
const AVATAR_TRACK_MODELS = new Set(["pixverse/music-video/vibemv", "lightricks/ltx-2.5/fast", "lightricks/ltx-2.5/pro",
  "davinci-magihuman", "veed-fabric-1.0", "heygen/avatar-6", "heygen/avatar-6/turbo", "pruna-ai/p-video-2-pro/text-to-video"]);
// LongCat normally trims its output. Check both recordings only when
// the catalog separately limits the duration of an input.
const checkHeldAudio = (model, max)=> AVATAR_TRACK_MODELS.has(model) || model==="longcat-avatar-1.6" && max>0;
function avatarRecordings(n, links, find){
  const ports = n.fields.model==="longcat-avatar-1.6" ? ["audio","audio2"] : ["audio"];
  return ports.map(port=>{
    const wire = links.find(l=> l.to.node===n.id && l.to.port===port);
    return wire && avatarAudioSource(find(wire.from.node), wire.from.port, links);
  }).filter(Boolean);
}
function avatarLengthProblem(secs, max){
  return max>0 && secs>+max+0.2
    ? t("This audio is {secs} s long. The model takes up to {max} s. Trim the audio or pick another model.").replace("{secs}", Math.ceil(secs)).replace("{max}", max) : "";
}
async function avatarRunSeconds(url, model){
  if(!AVATAR_TRACK_MODELS.has(model) && model!=="longcat-avatar-1.6") return cleanVoiceMediaSeconds(url, false);
  return AVATAR_AUDIO_SECS.get(url) ?? await cleanVoiceMediaSeconds(url, false) ?? await avatarPcmSeconds(url);
}
// Finish reading an available local recording before a version with a
// length limit can start an unrelated paid step. A pending wire must wait.
async function readAvatarInput(n, links, find, max){
  if(!checkHeldAudio(n?.fields.model, max)) return;
  for(const url of avatarRecordings(n, links, find)){
    if(!/^(data:|blob:|examples\/)/i.test(url)) continue;
    avatarMeasuredSecs(url);
    await AVATAR_AUDIO_READS.get(url);
  }
}
// Keep the track length before billable rounding. An estimated Speech
// script cannot establish whether a track is within an input limit.
function avatarTrack(g, id, port, find = key=>g.nodes.find(n=> n.id===key), model){
  const al = g.links.find(l=> l.to.node===id && l.to.port===port), src = al && find(al.from.node);
  const tl = src && g.links.find(l=> l.to.node===src.id && l.to.port==="prompt"), ts = tl && find(tl.from.node);
  const measured = avatarMeasuredSecs(avatarAudioSource(src, al?.from.port, AVATAR_TRACK_MODELS.has(model) && g.links));
  const saved = src?.type!=="tts" && parseFloat(src?.fields?.duration);
  const seconds = measured>0 && isFinite(measured) ? +measured : saved>0 && isFinite(saved) ? saved : null;
  return { src, ts, measured, seconds };
}
// Most portraits bill the voice. These rows use their own size, the posted
// output length, or a bounded music track. Never alter the saved settings.
function avatarBill(type, fields, voice, track, ctx, pricing){
  if(type!=="lipsync") return voice;
  const id = fields.model;
  if(id==="lightricks/ltx-2.5/fast" || id==="lightricks/ltx-2.5/pro"){
    if(voice.duration==null || pricing?.currency!=="USD" || !(pricing.per_second_by_resolution?.["1080p"]>0)) return null;
    return { duration:Math.ceil(track ?? voice.duration), resolution:"1080p" };
  }
  if(id==="pixverse/music-video/vibemv"){
    // The reviewed rates are in the tier labels. Do not reuse the site's
    // fallback table if the catalog changes its minimum, rates or job.
    const pp = ctx.params, p = pricing || {}, rates = p.per_second_by_resolution;
    const resolution = videoSourceOption(ctx, "resolution", fields.resolution || videoSettingDefault(ctx, "resolution"));
    const tiers = pp?.resolution?.options, tier = Array.isArray(tiers) && tiers.find(o=> o?.value===resolution), rate = rates?.[resolution];
    if(!(track>=10 && track<=360) || p.currency!=="USD" || p.minimum!==0.6 || !tier || pp.audio_url?.required!==true
      || rates?.["720p"]!==0.06 || rates?.["1080p"]!==0.09 || !/^(720p|1080p)$/.test(resolution)
      || tier.label!=null && tier.label!==resolution+" ($"+rate+"/second)"
      || Object.keys(p).some(k=> !["currency","minimum","note","default_resolution","default_duration","per_second_by_resolution"].includes(k))) return null;
    return { duration:Math.ceil(track), resolution };
  }
  if(id!=="davinci-magihuman" && id!=="wan-25" && id!=="pixverse-v7") return voice;
  const d = ctx.params?.duration;
  if(!d) return voice;
  const def = videoSettingDefault(ctx, "duration");
  let selected = videoSourceOption(ctx, "duration", fields.duration) ?? def;
  // PixVerse exposes a whole-second list as a numeric range. Invalid saved
  // choices fall back to the catalog default, just as on the request.
  if(d.min!=null && d.max!=null && !(+selected>=+d.min && +selected<=+d.max && Number.isInteger(+selected))) selected = def;
  if(!(selected>0)) return voice;
  // MagiHuman explicitly bills the chosen clip. For the other two, keep
  // the higher estimate when the posted length differs from the audio.
  const duration = id==="davinci-magihuman" ? +selected : Math.max(+selected, voice.duration || 0);
  return { duration };
}
// No measured or inferred voice on a generic model leaves the usual clip
// estimate in place. An unsupported track on a known route has no price.
function avatarUnitUsd(type, fields, voice, track, pricing, ctx, refCount, videoWired, modelFilter){
  if(type==="lipsync"){
    if(videoLostMode(type, ctx, fields.modelOpts)) return null;
    const fabric = fabricJob(fields.model, pricing, ctx.params, fields);
    if(fabric){
      if(fabric.error || pricing.unit!=="USD/input_audio_second" || !(fabric.rate>0)) return null;
      const raw = track ?? voice.duration, min = +fabric.row.minimum_billable_duration, max = +fabric.row.maximum_duration;
      if(!(raw>0 && raw<=max && min>0 && min<=max)) return null;
      // Some rows repeat the default version's rates at the top level.
      // A disagreement leaves two prices for the same job.
      const base = pricing.per_second_by_resolution, def = pricing.versions[pricing.default_version]?.per_second_by_resolution;
      if(base && def && Object.keys(def).length && (Object.keys(base).length!==Object.keys(def).length
        || Object.entries(def).some(([k, rate])=> base[k]!==rate))) return null;
      return Math.max(Math.ceil(raw), min) * fabric.rate;
    }
    if((fields.model==="heygen/avatar-6" || fields.model==="heygen/avatar-6/turbo") && pricing?.unit==="generated_video_second" && pricing.maximum_input_audio_seconds>0){
      if(voice.duration==null || (track ?? voice.duration)>pricing.maximum_input_audio_seconds) return null;
    }
    if(fields.model==="pruna-ai/p-video-2-pro/text-to-video" && fields.modelOpts?.generation_mode==="talking-avatar"){
      const raw = track ?? voice.duration;
      if(!(raw>=1 && raw<=180)) return null;
    }
  }
  const bill = avatarBill(type, fields, voice, track, ctx, pricing);
  if(!bill) return null;
  if(bill.duration==null) return undefined;
  const u = videoUnitUsd(pricing, { ...videoPriceFields(ctx.params, fields), ...bill }, refCount, videoWired, modelFilter, ctx);
  return u!=null && isFinite(u) ? u : null;
}
// For these jobs the main sound port is always required. A two-person
// selection also needs the right voice, or a complete saved pair of URLs.
const speakerModel = (type, it)=> type==="lipsync" && it?.params?.left_audio && it.params.right_audio
  && ["longcat-avatar-1.5/multi", "longcat-avatar-1.6", "infinitetalk"].includes(it.id);
const savedVoices = opts=> !!(opts?.left_audio && opts.right_audio);
function speakerInputs(n, it, links, find){
  const wire = port=> links.find(l=> l.to.node===n.id && l.to.port===port);
  const present = port=>{
    const w = wire(port), src = w && find(w.from.node);
    if(!src) return false;
    if(links.some(l=> l.to.node===src.id)) return true;
    if(src.type==="text" || src.type==="choice") return !!writtenText(src).trim();
    if(src.type!=="aupload") return true;
    const f = src.fields;
    return !!(f.audio || f.url || !optNode(src) && f.duration>0);
  };
  const key = it.params.people ? "people" : it.params.generation_mode ? "generation_mode" : "";
  const whole = wire("modelOpts"), sub = key && wire("modelOpts." + key);
  const pending = !!whole && sureText(whole, links, find)===undefined;
  const selected = sub ? sureText(sub, links, find) : null;
  return { audio:present("audio"), audio2:present("audio2"), pending,
    modePending:selected===undefined || selected===null && pending ? key : "" };
}
// A writer may select two people in the JSON or supply both URLs. Try
// both modes before the run unless an individual setting decides it.
function pendingSpeakerStep(n, it, links, find){
  if(!speakerModel(n.type, it)) return n;
  const key = speakerInputs(n, it, links, find).modePending;
  return key && !n.waits?.includes(key) ? { ...n, waits:[...(n.waits || []), key] } : n;
}
function speakerMismatch(n, it, opts, graph, find = id=>graph.nodes.find(src=>src.id===id)){
  if(!speakerModel(n.type, it)) return false;
  const inputs = speakerInputs(n, it, graph.links, find);
  if(!inputs.audio || inputs.modePending) return true;
  return videoPorts(n.type, it, opts).audio2 ? !inputs.audio2 && !savedVoices(opts) : inputs.audio2;
}
// Two people: the longer voice when they speak together, both voices when they take turns.
function avatarVoiceSecs(opts, left, right){
  return left==null || right==null ? left : /^(left|right)_/.test(String((opts && opts.order) || "")) ? left + right : Math.max(left, right);
}
// New lips for a clip last as long as the shorter of the two, in whole seconds. One that isn't known yet doesn't count.
const shorterSecs = (sound, clip)=> clip>0 && !(sound<=clip) ? Math.ceil(clip) : sound;
// These read an instruction at most as a hint, so a blank one is fine and is not sent. f = the step's fields.
const PROMPT_OPTIONAL = /^(bria\/(remove-background-guided|fibo-edit-1\.5\/expand)|bytedance\/seedream(-v5\.5\/layer-decomposition|\/v5\/flash\/layerize)|kandinsky\/image-sr-2\.0|depth-pro-2\/image)$|upscal/i;
function promptOptional(f){ return PROMPT_OPTIONAL.test(f.model||"") || (f.model==="ideogram/vector" && f.modelOpts?.vector_operation==="convert"); }

// When a branch may be skipped, check its plan against the actual consumer
// after the branch is chosen. File and scalar port types are always checked.
function designLinkProblem(links, byId, ids, beforeRun=false){
  const check = globalThis.NanoodleEngine?.checkDesignLink;
  if(!check) return null;
  let maybe;
  for(const {from,to} of links){
    if(ids && !ids.has(to.node) || to.port==="runIf") continue;
    const source = byId(from.node), target = byId(to.node);
    if(!source || !target) continue;
    if(!/^(spellforge|livingworlds|artdirector)$/.test(target.type) && from.port!=="plan") continue;
    const problem = check(source, from.port, target, to.port);
    if(!problem) continue;
    if(beforeRun && to.port==="plan" && (from.port==="plan" || source.type==="motiondirector")){
      maybe ??= mayNotRun(links, byId);
      if(maybe.has(from.node) || maybe.has(to.node)) continue;
    }
    return problem;
  }
  return null;
}

// Game takes up to four networks of Train Network: trained, trained2, trained3 and trained4.
const TRAINED_PORT_RE = /^trained\d*$/;
const networkMaker = role=> TRAINED_PORT_RE.test(role) ? "trainnet" : role+"net";   // the card that fills a Network slot of Game
// The editor draws four sockets. Imported games may use other trainedN names.
// Count by name so a replacement does not add a slot, even across gaps.
function plannedTrainedInputs(n, links, find, sure){
  if(n.fields?.onError==="skip") return;
  const networks = new Map();
  const certain = wire=> sure.has(wire.from.node) && find(wire.from.node)?.fields?.onError!=="skip";
  for(const wire of links){
    const {from,to} = wire;
    if(to.node!==n.id || !(n.type==="game" ? TRAINED_PORT_RE.test(to.port) : to.port==="network") || !certain(wire)) continue;
    const src = find(from.node);
    if(src.type==="trainnet") networks.set(to.port, null);   // guaranteed future result
    else if(src.type==="text" && src.fields?.text && !links.some(l=>l.to.node===src.id && l.to.port==="text")) networks.set(to.port, src.fields.text);
  }
  if(!networks.size) return;
  let start;
  if(n.type==="game"){
    const source = links.find(l=>l.to.node===n.id && l.to.port==="game");
    const input = !source ? null : certain(source) ? sureText(source, links, find) : undefined;
    if(input!==undefined) start = input?.trim() || n.fields?.game;   // blank keeps the saved page
  }
  return {type:n.type, start, networks};
}
function trainedInputProblem(plan, engine){
  if(!engine?.checkTrainedInputs) return t("Could not load the design tools. Check your connection and run again.");
  try{ engine.checkTrainedInputs(plan.type, plan.start, plan.networks); }
  catch(error){ return error.message; }
  return "";
}
// The live preview of Train Network: our own page, in a frame that gets nothing of this one.
function networkFrame(page){
  const frame = Object.assign(document.createElement("iframe"), { title:t("Live preview of the network"), srcdoc:page });
  frame.setAttribute("sandbox", "allow-scripts");
  return frame;
}
// Only the matching Network card can provide each optional Game behavior.
// Its JSON output remains text on every ordinary text wire.
function gameNetworkWire(source, output, target, input){
  const trained = source?.type==="trainnet" && output==="network", typed = source?.type==="text" && output==="text";   // a saved network can come from a Text card
  if(target?.type==="trainnet") return input==="network" && !trained && !typed ? t("Connect the network output of {node}.").replace("{node}", t(NODE_TYPES.trainnet.title)) : "";
  if(target?.type!=="game") return "";
  if(TRAINED_PORT_RE.test(input)) return trained || typed ? "" : t("Connect the network output of {node}.").replace("{node}", t(NODE_TYPES.trainnet.title));
  if(source?.type==="trainnet" && (trained || output==="preview")) return t("Connect this network to Network on Game.");
  if(!/^(collision|effects|steering|voice)$/.test(input)){
    if(output==="network" && /^(collision|effects|steering|voice)net$/.test(source?.type) && /^(audio|game|(?:image|mesh|vid)\d*)$/.test(input))
      return t("Connect this network to Network on Game.");
    return "";
  }
  if(source?.type===input+"net" && output==="network") return "";
  return t("Connect the network output of {node}.").replace("{node}", t(NODE_TYPES[input+"net"].title));
}
function networkFields(n, links, find, pending){
  const fields = { ...n.fields };
  for(const wire of links){
    const key = wire.to.port;
    if(wire.to.node!==n.id || key==="runIf") continue;
    const value = sureText(wire, links, find);
    if(value===undefined){
      delete fields[key];
      if(pending) pending(key);
    }else if(value!==null) fields[key] = value;
  }
  return fields;
}

// The editor and the app check wire names and types before starting a run.
function invalidWireMessage(links, byId, ids){
  if(!links?.length) return null;
  const routed = new Set(links.filter(l=>l.to.port==="mode" || l.to.port==="url").map(l=>l.to.node));
  for(const {from,to} of links){
    const source = from.node!=null && byId(from.node);
    const target = to.node!=null && byId(to.node);
    // A dangling incoming wire belongs to its consumer. With no consumer,
    // the source identifies its scope; a whole-workflow run checks all wires.
    if(ids && !(target ? ids.has(to.node) : source && ids.has(from.node))) continue;
    const src = from.node ?? "(missing)", dst = to.node ?? "(missing)";
    if(!source) return 'Wire to node "' + dst + '" references missing source node "' + src + '". Reconnect or remove the wire.';
    if(!target) return 'Wire from node "' + src + '" references missing target node "' + dst + '". Reconnect or remove the wire.';
    if(Object.hasOwn(NODE_TYPES, source.type) && !declaresWireOutput(source, from.port, routed.has(source.id))){
      const port = typeof from.port==="string" && from.port ? from.port : "(missing)";
      return 'Node "' + src + '" has no output port "' + port + '". Reconnect its wire to node "' + dst + '".';
    }
    if(Object.hasOwn(NODE_TYPES, target.type) && !declaresWireInput(target, to.port)){
      const port = typeof to.port==="string" && to.port ? to.port : "(missing)";
      return 'Node "' + dst + '" has no input port "' + port + '". Reconnect its wire from node "' + src + '".';
    }
    if(target.type==="game" || target.type==="trainnet"){
      const issue = gameNetworkWire(source, from.port, target, to.port), maker = target.type==="trainnet" ? "trainnet" : networkMaker(to.port);
      if(issue){
        if(!Object.hasOwn(NODE_TYPES,maker)) return "wire "+src+"."+from.port+" → "+dst+"."+to.port+": "+issue;
        const reason = t("{port} takes only the network output of {node}")
          .replace("{port}",to.port).replace("{node}",t(NODE_TYPES[maker].title));
        return "wire "+src+"."+from.port+" → "+dst+"."+to.port+": "+reason;
      }
    }
    const notFor = (/^(circuit|case|program)$/.test(target.type) || from.port==="files") && hardwareWire(source, from.port, target, to.port);
    if(notFor) return "wire "+src+"."+from.port+" → "+dst+"."+to.port+": "+notFor;
    // Imported graphs can bypass the colored sockets. A director must never send
    // a file as chat text, or use it as a model name. Picture wires stay local.
    const design = /^(spellforge|livingworlds|artdirector)$/.test(target.type);
    if((design || /^(collisionnet|effectsnet|steeringnet|skeleton|localskeleton|moveset|motiondirector|animate2d|animated|circuit|case|program|facerig|lipsync3d|voicenet|particles|transitionimage|transitionvideo)$/.test(target.type)) && to.port!=="runIf" && Object.hasOwn(NODE_TYPES, source.type)){
      const wanted = /^(animated|circuit|case|program)$/.test(target.type) && /^image\d*$/.test(to.port) ? "image" : NODE_TYPES[target.type].inputs?.find(p=>p.name===to.port)?.type || "text";
      const def = NODE_TYPES[source.type].outputs, ports = typeof def==="function" ? def(source) : def;
      const kind = (ports || []).find(p=>p.name===from.port)?.type ||
        (source.type==="model3d" && /^model\d+$/.test(from.port) ? "model3d"
          : source.type==="endpoint" ? (from.port==="images" ? "image" : from.port)
          : /^(decision|yes|no)$/.test(from.port) ? "text"
          : /^(images|layers|picture[1-9]\d?|frame[1-9]\d*)$/.test(from.port) ? "image" : "");
      if(design){
        if(wanted==="image" && (kind!=="image" || from.port==="images")) return "Connect a picture to Palette image.";
        if(kind!==wanted) return "Connect text to this design setting.";
      }
      if(kind!==wanted && /^(collisionnet|effectsnet|steeringnet|voicenet)$/.test(target.type)) return t("Connect text to this network setting.");
      if(kind!==wanted && /^(circuit|case|program)$/.test(target.type)) return t(wanted==="model3d" ? "Connect the model output of a Circuit step." : wanted==="image" ? "Connect a picture to this image input." : "Connect text to this setting.");
      if(kind!==wanted && wanted==="model3d") return target.type==="lipsync3d" ? "Connect a face rig to Lip Sync 3D." : target.type==="facerig" ? "Connect a GLB model to Face Rig." : target.type==="animated" ? "Connect a GLB model to Animated." : "Connect a GLB model to this character input.";
      if(kind!==wanted && wanted==="audio") return "Connect a voice to Lip Sync 3D.";
      if(kind!==wanted && target.type==="transitionvideo") return wanted==="video" ? "Connect a video to this clip input." : "Connect text to this transition setting.";
      if(kind!==wanted) return wanted==="text" ? "Connect a text output to this motion setting." : "Connect a picture to this animation input.";
    }
    // A file is no prompt: sent as text it would be paid for as thousands of words.
    if(source.type==="dupload" && from.port==="document" && to.port!=="document")
      return 'Node "' + src + '" gives a document, and "' + to.port + '" of node "' + dst + '" takes none. Use its text output, or a "document" port.';
  }
  return typeof designLinkProblem==="function" ? designLinkProblem(links, byId, ids, true) : null;
}

// Runs a second check on the active branch. A layout from a model might arrive blank.
function usesDrawSheet(id, links, byId){
  const wire = links.find(l=> l.to.node===id && l.to.port==="image" && l.from.port==="sheet" && /^(draw2d|spellforge)$/.test(byId(l.from.node)?.type));
  return !!wire && (byId(wire.from.node).type==="spellforge" ? "Spell Forge" : true);
}
// A generated plan is not yet known. Keep the knobs available in that case.
// The renderer checks all values before making a movie.
function motionParticlesActive(effect, plan){
  const choice = String(effect || "plan").trim().toLowerCase();
  if(choice!=="plan") return choice!=="none";
  if(typeof plan==="string"){
    if(plan==="<wired plan>") return true;
    if(!plan.includes("{") || plan.length>16384) return false;
    try{ plan = JSON.parse(plan.trim().replace(/^\x60\x60\x60(?:json)?([\s\S]*)\x60\x60\x60$/i,"$1")); }
    catch{ return false; }
  }
  return !!plan?.effect && plan.effect!=="none";
}
// Saved Particle morph used fit for auto-framing. Ink uses fit for cropping.
function migrateTransition(type, fields, name){
  const migrated = { ...fields, effect:type };
  if(type==="particlemorph" && migrated.fit!=null){
    migrated.morphFit ??= migrated.fit;
    delete migrated.fit;
  }
  // The old default title is also the output key when scripts run this
  // workflow. Preserve it on save, even if the card never had a name.
  const fallback = type==="particlemorph" ? "Particle morph" : "Ink transition";
  return { fields:migrated, name:typeof name==="string" && name.trim() ? name : fallback };
}
// Clone endpoints before migrating them so an imported file can be reused.
// Read the saved types before the editor and player collapse the old aliases.
function restoreGraphLinks(data){
  const types = new Map((data.nodes||[]).map(n=>[String(n.id),n.type]));
  return (data.links||[]).map(link=>{
    const from = {...link?.from}, to = {...link?.to};
    if(Number.isFinite(from.node)) from.node = String(from.node);
    if(Number.isFinite(to.node)) to.node = String(to.node);
    const type = types.get(to.node);
    if(types.get(from.node)==="voicenetwork" && from.port==="voice" && type==="game" && to.port==="voice") from.port="network";
    if(to.port==="text" && (type==="music" || type==="tts" || type==="audio")) to.port="prompt";
    if(to.port==="fit" && type==="particlemorph") to.port="morphFit";
    return { ...link, from, to };
  });
}
// Keep the end-picture constraint and its accessible description in sync
// in the editor, the player, and downloaded apps.
function updateMorphActions(action, hint, paired){
  for(const option of action.options) option.disabled = paired && option.value!=="morph";
  hint.hidden = !paired;
  if(paired) action.setAttribute("aria-describedby", hint.id); else action.removeAttribute("aria-describedby");
}
const IMAGE_TRANSITIONS = [["particlemorph","Particle morph"],["inktransition","Ink transition"]];
const VIDEO_TRANSITIONS = [["crossfade","Crossfade"],["wipeleft","Wipe left"],["wiperight","Wipe right"],["wipeup","Wipe up"],["wipedown","Wipe down"]];
// A preview must use the same settings as Run. Wait for any missing wire
// rather than accidentally showing a result for the disconnected value.
function pairPreviewFields(n, wired, valueOf, kit){
  const {known, waiting} = wired(n), fields = { ...n.fields };
  const {bad} = fillWiredSettings(n.type, fields, known, kit);
  for(const key of n.type==="transitionvideo" ? ["effect","duration"] : ["place","fitInside"]){
    const value = valueOf(n,key);
    if(String(value).startsWith("<wired ")) return null;
    if(value!=null) fields[key] = value;
  }
  return waiting.length || Object.keys(bad).length ? null : fields;
}
async function showClipPreview(n, box, sources, wired, valueOf, kit){
  if(!box.viewer && !sources.every(isLocalMedia)) return;
  const blend = n.type==="transitionvideo";
  const fields = pairPreviewFields(n, wired, valueOf, kit);
  try{
    box.viewer ||= loadMediaTools().then(M=>blend ? M.clipTransitionPreview(box,t) : M.overlayPreview(box,t));
    const show = await box.viewer;
    if(box.isConnected && (!n.el || n.el.contains(box))) show(sources, fields);
  }catch{
    box.viewer = null; box.hidden = false;
    box.textContent = t(blend ? "Transition preview unavailable." : "Placement preview unavailable.");
  }
}
// A workflow from a CLI may also wire the numeric and menu controls. Keep
// them separate from the three inline sockets (effect, plan and word).
function transitionWireControls(n, links){
  if(n.type!=="transitionimage" && n.type!=="transitionvideo") return [];
  const ports = new Set(links.filter(l=>l.to.node===n.id).map(l=>l.to.port));
  return WIRE_INPUT_FIELDS[n.type].split(" ").filter(k=>ports.has(k) && !/^(effect|word|plan)$/.test(k));
}
function transitionPreviewControls(n, links, find, wired, end){
  const read = name=>wired(n,name) ?? n.fields[name];
  const ink = read("effect")==="inktransition", morph = (read("mode") || "morph")==="morph";
  const planned = transitionPlanControls(n, links, find, wired);
  return transitionWireControls(n, links).filter(key=>{
    if(planned.has(key)) return false;
    if(key==="color") return ink || read("backdrop")==="solid";
    if(key==="morphFit") return !ink && end && morph;
    if(/^(fit|direction|detail)$/.test(key)) return ink;
    return !ink || !/^(mode|scatter|backdrop)$/.test(key);
  });
}
function transitionDefaults(effect){
  return effect==="inktransition" ? {hold:"6",seed:"42",color:"#0a1320"} : {hold:"10",seed:"1",color:"#101522"};
}
// A director always supplies a complete plan. Text and Choice can supply
// just a few keys. Keep the other controls (and all saved values) intact.
function transitionPlanControls(n, links, find, wired){
  const effect = wired(n,"effect") ?? n.fields.effect;
  const keys = effect==="inktransition" ? ["direction","detail"] : ["scatter"];
  keys.push("hold","playback","duration","seed");
  const plans = links.filter(l=> l.to.node===n.id && l.to.port==="plan");
  if(plans.length && plans.every(l=> find(l.from.node)?.type==="motiondirector")) return new Set(keys);
  let plan = wired(n,"plan") ?? n.fields.plan;
  if(typeof plan==="string"){
    if(!plan.includes("{") || plan.length>16384) return new Set();
    try{ plan = JSON.parse(plan.trim().replace(/^\x60\x60\x60(?:json)?([\s\S]*)\x60\x60\x60$/i,"$1")); }
    catch{ return new Set(); }
  }
  return new Set(keys.filter(key=> plan && Object.hasOwn(plan,key)));
}
function motionTokens(n, fields, wired){
  const length = (name)=>{
    const v = wired(n, name) ?? fields?.[name] ?? "";
    return (typeof v==="string" ? v : JSON.stringify(v)).length;
  };
  return 950 + Math.round((length("prompt") + length("plan"))/4);
}

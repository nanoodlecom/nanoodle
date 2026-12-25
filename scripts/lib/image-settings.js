// ---------- settings of picture models that NanoGPT's model list leaves out ----------
// Inlined in both the editor and the exported app by scripts/sync-video-reference.mjs.
// The table comes from NanoGPT's public list and its docs. scripts/gen-image-settings.mjs writes it and says what is left out.
// A row holds the settings and the models that have them. A setting is name=choices: "a|*b|c" is a list, the starred or else the
// first one is the default, "|a|b" leaves it to the model, and the choices of "#2|4" are numbers; "on" and "off" are switches;
// "1..50/0.5@28" is a number with its step and default; "text" is a text. In front: "+" only on a step that gets a picture, "-" only
// on one that gets none. After it: "?other=a|b" only beside that choice; "$" more than the default can cost more; "$a*2,b+0.04~" what
// a choice does to the listed price, and "~" that it can be more still.
// as of 2026-12-25
const MORE_IMAGE_SETTINGS = {
  "steps=1..50@20;CFGScale=1..15/0.5@7.5":
    "2dn-pony-v2 aniflatmix-anime-sfwnsfw artiwaifu-diffusion boltning crystal-clear-xl crystal-clear-xlightning dreamshaper-v1 infinite-illustrious miusmius-xl nsfw-gen-illustrious realpony-xl wai-illustrious-sdxl",
  "crop_aspect_ratio_mode=preset|custom;output_aspect_ratio=1:1|4:3|3:4|16:9|9:16|3:1?crop_aspect_ratio_mode=preset;output_aspect_ratio_custom=text?crop_aspect_ratio_mode=custom;crop_anchor=center|top|bottom|left|right|top-left|top-right|bottom-left|bottom-right":
    "Cropper",
  "negative_prompt=text;steps=1..100@30;cfg_scale=1..20/0.1@7":
    "SDXL-ArliMix-v1",
  "upscaling_resize=#2|4":
    "Upscaler",
  "steps=1..12@12;CFGScale=1..15/0.5@7.5":
    "aniflatmix-anime atomix-xl hassaku-hentai",
  "+strength=0..1/0.05@0.8":
    "anima/text-to-image anima/text-to-image-lora",
  "steps=1..50@28;CFGScale=1..15/0.5@7":
    "animagine-xl-31",
  "use_thought=off$true*1.2":
    "bagel",
  "mask_only=off;refine_foreground=on":
    "birefnet/v2",
  "output_format=jpeg|png;enable_prompt_expansion=off":
    "black-forest-labs/flux-3/text-to-image",
  "enable_prompt_expansion=off;output_format=jpeg|png":
    "blackforestlabs/flux-3.1/image",
  "enable_prompt_expansion=on;output_format=png|jpeg|webp":
    "blackforestlabs/flux-3/klein/base/text-to-image blackforestlabs/flux-3/klein/text-to-image",
  "output_format=jpeg|png;num_inference_steps=20..50@30;guidance_scale=1..8/0.5@4":
    "boogu-image",
  "output_format=jpeg|png;num_inference_steps=20..50@30;guidance_scale=1..8/0.5@4;+image_guidance_scale=1..8/0.5@1":
    "boogu-image/edit",
  "negative_prompt=text":
    "bria-fibo bria-fibo-edit",
  "+fibo2_mode=auto|inspire;-style=none|Kodak Film|Hard Flash|Hazy Dreamy|Rough Realism":
    "bria/fibo-2",
  "aspect_ratio=|1:1|2:3|3:2|3:4|4:3|4:5|5:4|9:16|16:9":
    "bria/fibo-edit-1.5/expand",
  "+fibo_operation=auto|expand;style_id=|photoreal":
    "bria/fibo-generate-1.5/text-to-image",
  "output_format=png|jpeg":
    "bria/product-holding bria/virtual-try-on",
  "preserve_alpha=on":
    "bria/remove-background-guided",
  "upscale_factor=1..4/0.25@2;preserve_alpha=on;output_format=png|jpeg":
    "bria/upscale-exact",
  "output_format=png|jpeg;background=auto|transparent|opaque?output_format=png":
    "bytedance/seedream-v5.5",
  "output_format=png|jpeg;max_images=2..100@30$":
    "bytedance/seedream-v5.5/layer-decomposition",
  "target_megapixels=1..64@4$;creativity=-10..10@0":
    "clarity-ai-creative-upscaler clarity-ai-flux-upscaler clarity-ai-pro-upscaler",
  "target_megapixels=1..1500@4$;creativity=0..10@0":
    "clarity-ai-crystal-upscaler",
  "enable_seamless_tiling=on":
    "comfy-org/tatami/image-to-material",
  "steps=1..60@20;CFGScale=1..15/0.5@7.5":
    "custom-civitai",
  "steps=1..50@20;CFGScale=1..15/0.5@7":
    "cyberrealistic-pony-v9 cyberrealistic-xl pixelwave stoiqo-new-reality",
  "style=vivid|natural":
    "dall-e-3 dall-e-3-hd",
  "colormap=grayscale|inferno|turbo;output_format=png|jpeg|webp":
    "depth-pro-2/image",
  "steps=1..12@6;CFGScale=1..10/0.5@2":
    "dreamshaper-xl",
  "enable_prompt_expansion=on;num_inference_steps=1..100@50;guidance_scale=1..20/0.5@5;negative_prompt=text;output_format=jpeg|png":
    "ernie-image",
  "enable_prompt_expansion=on;num_inference_steps=1..20@8;guidance_scale=1..20/0.5@1;negative_prompt=text;output_format=jpeg|png":
    "ernie-image/turbo",
  "steps=1..50@20;CFGScale=1..50/0.5@7.5":
    "fluently-xl",
  "+strength=0.01..1/0.01@0.95;num_inference_steps=10..50@40;guidance_scale=1..12/0.1@3.5":
    "flux-dev-image-to-image",
  "kontext_max_mode=off$true*2;guidance_scale=1..12/0.1@3.5":
    "flux-kontext",
  "num_inference_steps=1..50@28;guidance_scale=1..20/0.1@7":
    "flux-lora",
  "+strength=0.01..1/0.01@0.85;num_inference_steps=1..50@28;guidance_scale=0..35/0.5@3.5":
    "flux-lora/inpainting",
  "raw=off":
    "flux-pro/v1.1-ultra",
  "dilate_pixels=0..100@10;output_format=jpeg|png":
    "flux-pro/v1/erase",
  "output_format=jpeg|png":
    "flux-pro/v1/vto",
  "guidance_scale=1..20/0.1@7.5;num_inference_steps=10..50@28":
    "flux-realism",
  "num_inference_steps=1..10@4;guidance_scale=0..5/0.5@0":
    "flux-schnell",
  "output_format=jpeg|png|webp;enable_prompt_expansion=off":
    "glm-image glm-image-edit",
  "quality=low|medium|*high;background=auto|opaque|transparent":
    "gpt-image-1",
  "quality=low|*medium|high":
    "gpt-image-2",
  "output_format=jpeg|png|webp":
    "grok-imagine-image hidream-o1-image hidream-o1-image-dev minimax-h3/image-edit minimax-h3/text-to-image p-h3-image qwen-image-2.1/edit qwen-image-2.1/edit-lora qwen-image-2.1/text-to-image qwen-image-2.1/text-to-image-lora qwen-image-2512 vosr2/image xai/grok-imagine-image/quality/edit xai/grok-imagine-image/quality/text-to-image",
  "negative_prompt=text;num_inference_steps=10..50/5@50;guidance_scale=1..15/0.5@5":
    "hidream",
  "negative_prompt=text;num_inference_steps=1..50@50;guidance_scale=0..20/0.5@3.5;+image_guidance_scale=0..20/0.5@2":
    "hidream-e1-1",
  "num_inference_steps=10..50@16;guidance_scale=1..15/0.5@1":
    "hidream-i1-fast",
  "negative_prompt=text;magic_prompt_option=On|Off;style_type=Auto|General|Realistic|Design|Render 3D|Anime":
    "ideogram-ai/ideogram-v2 ideogram-ai/ideogram-v2-turbo",
  "quality=low|*medium|high$;enable_prompt_expansion=on":
    "ideogram/v4.5",
  "quality=very_low|low|*medium|high$;+edit_precision=regular|high?size=auto":
    "ideogram/v4.5/edit",
  "quality=low|*medium|high$;background=|transparent|opaque?edit_precision=regular;enable_prompt_expansion=on;+edit_precision=regular|high?size=auto$":
    "ideogram/v4.6",
  "expansion_model=Medium|None;output_format=jpeg|png":
    "ideogram/v4/fast ideogram/v4/instant",
  "+vector_operation=generate|convert$convert*0.625;quality=low|*medium|high?vector_operation=generate$low*0.8125,high*1.25~;+mode=default|simple?vector_operation=convert":
    "ideogram/vector",
  "output_format=png|jpeg|webp":
    "ideogram:4@0 minimax-h3-image minimax/h3-image-highspeed pruna-ai/p-image/edit pruna-ai/p-image/text-to-image qwen-edit-uncensored qwen-image-3-uncensored",
  "num_inference_steps=1..10@8;guidance_scale=0.5..5/0.5@1":
    "juggernaut-lightning-flux",
  "num_inference_steps=10..50/5@30;guidance_scale=1..15/0.5@2.5":
    "juggernaut-pro-flux",
  "num_inference_steps=1..50@28;guidance_scale=0..20/0.5@3.5;negative_prompt=text;+strength=0..1/0.05@0.8;output_format=jpeg|png|webp":
    "juggernaut-z",
  "creativity=0..8@4;output_format=jpeg|png|webp":
    "kandinsky/image-sr-2.0",
  "creativity=raw|low|*medium|high;+reference_strength=-2..2/0.1@1":
    "krea-v2-large/text-to-image krea-v2-medium-turbo/text-to-image",
  "+strength=0..1/0.05@0.65":
    "krea-v2/turbo krea-v2/turbo-lora",
  "creativity=raw|low|*medium|high":
    "krea/v2/large/text-to-image krea/v2/medium/text-to-image",
  "reasoning_level=medium|high$high+0.04;negative_prompt=text;output_format=png|jpeg":
    "krea/v3/lora",
  "style=auto|manga;output_format=png|jpeg;-enable_web_search=off$":
    "luma/agent/uni-1/v1 luma/agent/uni-1/v1/max",
  "output_format=webp|png|jpeg":
    "meta/muse-image/text-to-image",
  "apply_mask=on;output_format=png|jpeg|webp":
    "meta/sam-3.1/image",
  "background=opaque|transparent?output_format=png|webp;output_format=png|jpeg|webp":
    "microsoft/mai-image-2.7",
  "version=8.1|raw;hd=off$true*1.5;quality=1|4$;stylize=0..1000@0;chaos=0..100@0;weird=0..3000@0":
    "midjourney/text-to-image",
  "prompt_optimizer=off":
    "minimax-image-01",
  "quality=low|medium|*high|xhigh|max;output_format=png|jpeg|webp;background=auto|opaque|transparent?output_format=png|webp":
    "openai/gpt-image-2.5/flare/edit openai/gpt-image-2.5/flare/text-to-image openai/gpt-image-2.5/sunburst/edit openai/gpt-image-2.5/sunburst/text-to-image",
  "steps=1..50@30;CFGScale=1..15/0.5@6":
    "persona:376130@2456367",
  "steps=10..50@20;CFGScale=1..15/0.5@7.5":
    "proteus",
  "output_format=png|jpg|webp":
    "pruna-ai/p-image/upscale",
  "num_inference_steps=2..50@30;guidance_scale=1..20/0.5@2.5;negative_prompt=text":
    "qwen-image",
  "watermark=off":
    "qwen-image-2.0 qwen-image-2.0-pro qwen-image-2.0-pro-2026-03-03",
  "promptExtend=on;thinking=off?promptExtend=true;output_format=png|jpeg|webp":
    "qwen-image-2.1-pro",
  "output_format=png|webp":
    "qwen-image-2.1-turbo",
  "enable_prompt_expansion=on":
    "qwen-image-3 qwen-image-3-pro",
  "style_id=text;style_match=precise|flexible":
    "recraft-ai/recraft-v4-style-pro/text-to-image recraft-ai/recraft-v4-style-pro/text-to-vector recraft-ai/recraft-v4-style/text-to-image recraft-ai/recraft-v4-style/text-to-vector",
  "+strength=0..1/0.05@0.3":
    "recraft-v3-svg-edit",
  "steps=1..50@20;CFGScale=1..50/0.5@7":
    "rev-animated",
  "version=2.0-pro|2.7-pro$;transparency=off;use_demottle=off?version=2.7-pro;reasoning=low|*medium|high|xhigh?version=2.7-pro":
    "riverflow-2.0-pro",
  "steps=1..50@28;CFGScale=1..10/0.5@2.5":
    "runware:106@1 runware:107@1",
  "apply_mask=on":
    "sam3-image",
  "guidance_scale=1..10/0.5@2.5":
    "seedream-v3",
  "upscale_mode=preset|factor|megapixels;upscale_factor=1.5|*2|3|4|6|8?upscale_mode=factor;target_megapixels=1..67@8?upscale_mode=megapixels;max_long_side=256..16384;output_format=jpeg|png|webp":
    "seedvr2-image",
  "use_thinking=off$true*1.2;num_inference_steps=10..100@50;guidance_scale=1..10/0.5@4;output_format=jpeg|png":
    "sensenova-u1-infographic",
  "num_inference_steps=1..50@50;guidance_scale=1..20/0.1@3.5;output_format=png|jpeg":
    "speridlabs/iris-z",
  "num_inference_steps=1..50@50;guidance_scale=1..20/0.1@4;output_format=png|jpeg":
    "speridlabs/iris-z/small",
  "negative_prompt=text;num_inference_steps=1..50@28;guidance_scale=1..20/0.1@3.5":
    "stable-diffusion-v35-large",
  "negative_prompt=text;num_inference_steps=1..12@4;guidance_scale=0..20/0.1@0":
    "stable-diffusion-v35-large/turbo",
  "steps=1..50@4;CFGScale=1..15/0.5@1":
    "stable-diffusion-xl-turbo",
  "enable_prompt_expansion=off":
    "wan-2.6-image-edit",
  "negative_prompt=text;prompt_extend=off;watermark=off":
    "wan2.7-image wan2.7-image-pro",
  "quality=low|*medium;output_format=jpeg|png|webp":
    "xai/grok-imagine-image/v2.0/edit xai/grok-imagine-image/v2.0/text-to-image",
  "negative_prompt=text;+strength=0..1/0.05@0.6;output_format=jpeg|png|webp":
    "z-image-base",
  "negative_prompt=text;num_inference_steps=1..12@9;guidance_scale=0..20/0.1@0":
    "z-image-turbo",
  "+strength=0..1/0.05@0.6":
    "z-image-turbo-image-to-image",
};
const IMAGE_SETTING_NAMES = {
  enable_prompt_expansion:"Prompt expansion", expansion_model:"Prompt expansion", prompt_extend:"Prompt expansion", promptExtend:"Prompt expansion", prompt_optimizer:"Prompt expansion",
  num_inference_steps:"Steps", guidance_scale:"Guidance", CFGScale:"Guidance", cfg_scale:"Guidance", image_guidance_scale:"Image guidance", magic_prompt_option:"Magic prompt",
  use_thinking:"Thinking", use_thought:"Thinking", reasoning_level:"Reasoning", kontext_max_mode:"Max mode", hd:"HD detail", raw:"Raw look", use_demottle:"Clean up blotches",
  fibo_operation:"Mode", fibo2_mode:"Mode", style_type:"Style", style_id:"Style ID", preserve_alpha:"Keep transparency", max_images:"Max pictures (base and layers)",
  crop_aspect_ratio_mode:"Crop shape", output_aspect_ratio:"Crop to", output_aspect_ratio_custom:"Crop to (w:h)", crop_anchor:"Part to keep", aspect_ratio:"Target shape",
  upscaling_resize:"Upscale factor", max_long_side:"Max long side (px)", apply_mask:"Apply mask to picture", mask_only:"Return the mask only", dilate_pixels:"Grow the mask (px)", enable_seamless_tiling:"Seamless tiling",
};
const IMAGE_SETTING_HINTS = {
  max_images:"You pay for this number, even when fewer pictures come back.", apply_mask:"Turn this off to get the mask itself.",
  edit_precision:"High keeps the parts that don’t change exactly as they are.", fibo2_mode:"Inspire makes a new scene from one picture.",
};
const _moreImage = new Map();
// The settings the table has for a model, in the form of imageParams, with only ("+" or "-"), noMask and cost.
function moreImageSettings(id){
  if(!_moreImage.size) for(const [says, ids] of Object.entries(MORE_IMAGE_SETTINGS)) for(const id of ids.split(" ")) _moreImage.set(id, says);
  const says = _moreImage.get(id), out = {};
  if(typeof says!=="string") return says || out;
  for(const part of says.split(";")){
    const [, only, key, takes, when, cost] = /^([+-]?)(\w+)=([^?$]*)((?:\?[^?$]+)*)(\$.*)?$/.exec(part);
    const num = /^(-?[\d.]+)\.\.(-?[\d.]+)(?:\/([\d.]+))?(?:@(-?[\d.]+))?$/.exec(takes), words = key.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
    const d = out[key] = { type:"text", label:IMAGE_SETTING_NAMES[key] || words[0].toUpperCase()+words.slice(1), description:IMAGE_SETTING_HINTS[key], more:true, only:only, noMask:!!OWN_MASK[id]?.without?.includes(key) };
    if(/^(on|off)$/.test(takes)){ d.type = "boolean"; d.default = takes==="on"; }
    else if(num){ d.type = num[3]%1 ? "number" : "integer"; d.min = +num[1]; d.max = +num[2]; d.step = +(num[3] || 1); if(num[4]) d.default = +num[4]; }
    else if(takes!=="text"){
      const list = takes.replace("#", "").split("|"), star = list.find(v=> v[0]==="*") || list[0], as = takes[0]==="#" ? Number : String;
      d.type = "select"; d.default = star ? as(star.replace("*", "")) : undefined;
      d.options = list.map(v=> v.replace("*", "")).map(v=> ({ value:as(v), label:v.replace(/_/g, " ") || "model default" }));
    }
    for(const w of when.split("?").filter(Boolean)) d.showWhen = { ...d.showWhen, [w.split("=")[0]]:w.split("=")[1].split("|") };
    if(cost) d.cost = Object.fromEntries(cost.slice(1).split(",").filter(Boolean).map(c=>{ const [, v, by, x, more] = /^([^*+~]+)(?:([*+])([\d.]+))?(~?)$/.exec(c); return [v, { times:by==="*" ? +x : 1, plus:by==="+" ? +x : 0, more:!!more }]; }));
  }
  _moreImage.set(id, out);
  return out;
}
// The settings saved for one image model, cut to what another one declares: its names, its values, and nothing that
// needs a choice which isn't made.
function fitImageOpts(opts, params, size){
  const out = {};
  for(const [k, v] of Object.entries(opts || {})){
    const d = params[k], same = d?.options?.find(o=> String(o.value)===String(v)), x = parseFloat(v);
    if(d && (d.options ? same : d.min==null || x>=d.min && x<=d.max && (d.type!=="integer" || x%1===0))) out[k] = same ? same.value : d.min==null ? v : x;
  }
  for(const k of Object.keys(out)) for(const [on, want] of Object.entries(params[k].showWhen || {})){
    const now = on==="size" ? size : out[on]!=null ? out[on] : params[on].default;
    if(![].concat(want).some(w=> String(w)===String(now))) delete out[k];
  }
  return out;
}
// Models that take the mask under a name of their own. NanoGPT's list names it, and says whether white or black marks the part to change.
// All three were tried with a paid mask on 2026-12-25. The answer has the size of the source, so size is "auto". with: what goes out beside the mask. without: settings that don't go with one.
const OWN_MASK = {
  "ideogram/v4.5/edit":{ key:"mask_url", black:true },
  "ideogram/v4.6":{ key:"mask_url", black:true, without:["background"] },
  "bria/fibo-2":{ key:"mask_url", with:{ fibo2_mode:"edit", fibo2_masked_edit:true }, without:["fibo2_mode"] },
};
// A picture request with its mask under the name the model reads.
function nameMask(body){
  const own = OWN_MASK[body.model]; if(!own) return;
  for(const key of ["aspect_ratio", ...(own.without || [])]) delete body[key];
  Object.assign(body, own.with, { size:"auto", [own.key]:body.maskDataUrl }); delete body.maskDataUrl;
}
// Ideogram 4.6 gives an edit the size of its picture, and one above 2K costs the 4K price. Which size of the price list counts for a
// step, and more when that can't be told yet. picture: width and height of the source, once known.
function pricedSize(type, fields, picture){
  if(fields.model!=="ideogram/v4.6" || !(type==="inpaint" || type==="edit" && (fields.size || "auto")==="auto")) return { size:fields.size };
  return picture ? { size:picture[0]*picture[1]>2048*2048 ? "4096x4096" : "auto" } : { size:"auto", more:true };
}
// What the settings someone chose do to the listed price of a picture: { times, plus }, and more when it can cost more than that.
function imageSettingCost(id, opts){
  const all = { times:1, plus:0, more:false };
  for(const [key, d] of Object.entries(moreImageSettings(id))){
    const v = opts?.[key], at = (x)=> d.options ? d.options.findIndex(o=> String(o.value)===String(x)) : d.type==="boolean" ? +(String(x)==="true") : +x;
    if(!d.cost || v==null || v==="") continue;
    const c = d.cost[v] || { times:1, plus:0, more:!Object.keys(d.cost).length && at(v)>at(d.default) };
    all.times *= c.times; all.plus += c.plus; all.more = all.more || c.more;
  }
  return all;
}

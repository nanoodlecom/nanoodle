// Geometry for the 📐 Resize/crop node. Given a source w×h and a target box (tw,th; 0 = blank),
// return the destination canvas size + draw rect, or null when no target was set.
//   fit   — scale down to fit inside the box, keep aspect, NEVER upscale, no crop
//   fill  — cover the box (scale to the larger ratio) then crop at the chosen position
//   exact — stretch to the box exactly
// A blank side derives from the source aspect (in fit, from whichever side was given).
function resizePlan(sw, sh, mode, tw, th, focusX, focusY){
  if(!(tw>0) && !(th>0)) return null;
  if(mode==="fit"){
    let scale;
    if(tw>0 && th>0) scale = Math.min(tw/sw, th/sh);
    else if(tw>0)    scale = tw/sw;
    else             scale = th/sh;
    if(scale>1) scale = 1;                                   // never upscale
    const w = Math.max(1, Math.round(sw*scale)), h = Math.max(1, Math.round(sh*scale));
    return { cw:w, ch:h, dx:0, dy:0, dw:w, dh:h };
  }
  const bw = tw>0 ? tw : Math.max(1, Math.round(th * sw/sh));   // blank side ← source aspect
  const bh = th>0 ? th : Math.max(1, Math.round(tw * sh/sw));
  if(mode==="exact") return { cw:bw, ch:bh, dx:0, dy:0, dw:bw, dh:bh };
  const scale = Math.max(bw/sw, bh/sh);                        // fill & crop: cover
  const dw = sw*scale, dh = sh*scale;
  // Percent of the available travel. Legacy graphs and blank fields stay centered.
  const focus = v=>{
    if(typeof v!=="number" && !(typeof v==="string" && v.trim())) return 0.5;
    const value = Number(v);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value))/100 : 0.5;
  };
  return { cw:bw, ch:bh, dx:(bw-dw)*focus(focusX), dy:(bh-dh)*focus(focusY), dw, dh };
}
// Resize/crop an image data URL on a canvas. Keeps PNG for PNG sources (preserves alpha),
// else re-encodes JPEG 0.92. Resolves to a data URL. Free, on-device, no upload.
function resizeCropImage(dataUrl, mode, tw, th, focusX, focusY){
  return new Promise((res, rej)=>{
    const img = new Image();
    img.onload = ()=>{
      try{
        const p = resizePlan(img.naturalWidth, img.naturalHeight, mode, tw, th, focusX, focusY);
        if(!p){ rej(new Error("set a width or height to resize to")); return; }
        const c = document.createElement("canvas"); c.width=p.cw; c.height=p.ch;
        const cx = c.getContext("2d"); cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = "high";
        cx.drawImage(img, p.dx, p.dy, p.dw, p.dh);
        const png = /^data:image\/png/i.test(dataUrl) || canvasHasAlpha(cx, p.cw, p.ch);
        res(c.toDataURL(png ? "image/png" : "image/jpeg", png ? undefined : 0.92));
      }catch(e){ rej(e); }
    };
    const linked = /^https?:/i.test(dataUrl);
    if(linked) img.crossOrigin = "anonymous";   // else the browser refuses to hand the resized picture back
    img.onerror = ()=> rej(linked ? mediaFetchError(dataUrl, "couldn’t read that image to resize") : new Error("couldn’t read that image to resize"));
    img.src = dataUrl;
  });
}

// Use the same crop frame and handles in the editor and standalone apps.
function ensureResizePreviewStyle(){
  if(document.getElementById("resize-preview-style")) return;
  const style = document.createElement("style");
  style.id = "resize-preview-style";
  style.textContent = [
    "[data-resize-preview]{ text-align:center; font-size:.78rem; line-height:1.45; color:var(--dim); overflow-wrap:anywhere }",
    "[data-resize-preview] strong{ color:var(--ink); font-weight:600 }",
    "[data-crop-stage]{ position:relative; overflow:hidden; margin:0 auto .35rem; border-radius:.25rem; user-select:none;",
    "  background:repeating-conic-gradient(#363941 0 25%,#434752 0 50%) 0/12px 12px }",
    "[data-crop-stage] img{ position:absolute; inset:0; width:100%; height:100%; pointer-events:none; object-fit:fill }",
    "[data-crop-stage][data-movable]{ cursor:grab; touch-action:none; -webkit-touch-callout:none }",
    "[data-crop-stage][data-movable]:active{ cursor:grabbing }",
    "[data-crop-window]{ position:absolute; pointer-events:none; box-shadow:0 0 0 100vmax #06091292, inset 0 0 0 2px white, inset 0 0 0 3px #0007 }",
    "[data-crop-stage][data-movable]:is(:hover,:active) [data-crop-window]{ background:",
    "  linear-gradient(to right, transparent calc(100% - 1px), #ffffff66 0) 0/33.333% 100%,",
    "  linear-gradient(to bottom, transparent calc(100% - 1px), #ffffff66 0) 0/100% 33.333% }"
  ].join("\n");
  document.head.append(style);
}

// Resize / crop. The editable frame covers the part of the source that the
// renderer actually keeps. Both the editor and the standalone app use this.
function resizeTargetSize(fields){
  const px = v=> Math.max(0, parseInt(v, 10) || 0);
  return [px(fields.width), px(fields.height)];
}
function resizePreview(box, n, controls, { media, settings, beforeEdit, onVisibility }){
  ensureResizePreviewStyle();
  box.innerHTML = '<div data-crop-stage hidden><i data-crop-window hidden></i></div>'
    + '<div role="status"><span></span><strong data-resize-size></strong></div><div data-crop-hint></div>';
  const stage = box.firstChild, frame = stage.firstChild, size = box.querySelector("strong");
  const source = box.querySelector("span"), hint = box.lastChild;
  let last, image, axis, drag;
  // Uploads can have a larger copy on this device. Use the one Run will see,
  // and never replace a newer picture when an older one finishes decoding.
  async function loadResizeImage(src, upload){
    const img = image = new Image();
    img.alt = ""; img.draggable = false;
    try{
      const url = upload ? await fullPicture(src) : src;
      if(img!==image || !box.isConnected) return;
      img.src = url;
      await img.decode();
      if(img!==image || !box.isConnected) return;
      stage.replaceChildren(img, frame);
    }catch(_){
      if(img!==image || !box.isConnected) return;
      image = null;
    }
    refresh();
  }
  function refresh(){
    const { src, message, upload } = media();
    if(src!==last){
      image = null; last = src;
      stage.replaceChildren(frame);
      if(src) loadResizeImage(src, upload);
    }
    const fields = { ...n.fields }, { known, waiting } = settings(n);
    const bad = fillWiredSettings("resize", fields, known, { base:()=>[], known:true }).bad;
    const problem = Object.values(bad)[0] || (waiting.length ? t("Waiting for the size from another step.") : "");
    const [w,h] = resizeTargetSize(fields), mode = fields.mode || "fit";
    const ready = !problem && image && image.parentElement===stage;
    const p = ready && resizePlan(image.naturalWidth, image.naturalHeight, mode, w, h, fields.focusX, fields.focusY);
    const result = p || (!problem && mode!=="fit" && w && h && { cw:w, ch:h });
    source.textContent = ready ? image.naturalWidth+" × "+image.naturalHeight+(result ? " → " : " px") : "";
    size.textContent = result ? t("Output")+" "+result.cw+" × "+result.ch+" px" : "";
    stage.hidden = !ready;
    axis = p && w && h && (p.dw-p.cw>1e-6 ? "focusX" : p.dh-p.ch>1e-6 ? "focusY" : null);
    const unknown = !ready && mode!=="fit" && mode!=="exact" && (w && h || problem);
    if(drag){ drag.control.value = drag.was; drag = null; }
    let changed = false;
    for(const key of ["focusX","focusY"]){
      const row = controls[key].parentElement, hidden = !unknown && key!==axis;
      if(row.hidden!==hidden){ row.hidden = hidden; changed = true; }
    }
    if(changed) onVisibility?.();
    frame.hidden = !axis;
    stage.toggleAttribute("data-movable", !!axis);
    hint.textContent = problem || (!ready ? message || (src && !image ? t("Couldn’t read the picture.") : "")
      : !p ? t("Set a width or height.") : axis ? t("Drag the frame to choose what stays.") : "");
    if(!ready) return;
    const ratio = p ? p.dw/p.dh : image.naturalWidth/image.naturalHeight;
    stage.style.width = "min(100%, "+(180*ratio)+"px)";
    stage.style.aspectRatio = String(ratio);
    if(!axis) return;
    frame.style.width = 100*p.cw/p.dw+"%"; frame.style.height = 100*p.ch/p.dh+"%";
    frame.style.left = -100*p.dx/p.dw+"%"; frame.style.top = -100*p.dy/p.dh+"%";
  }
  // A blank value centers the frame. Keep the number in sync with the renderer
  // after a typed edit, without rewriting partial numbers as the user types.
  for(const field of [controls.focusX, controls.focusY]) field.addEventListener("change", ()=>{
    const pos = Number.isFinite(field.valueAsNumber) ? Math.max(0,Math.min(100,field.valueAsNumber)) : 50;
    if(pos===field.valueAsNumber) return;
    field.value = pos;
    field.dispatchEvent(new Event("input", { bubbles:true }));
  });
  // Work in screen coordinates so zooming the editor never changes the grab
  // point. Grabbing outside the crop moves its center to that point.
  function move(e){
    if(e.pointerId!==drag?.id) return;
    const pos = (drag.x ? e.clientX : e.clientY)-drag.start-drag.grab;
    const value = Math.min(100, Math.max(0, Math.round(10000*pos/drag.travel)/100));
    frame.style[drag.x ? "left" : "top"] = value*drag.travel/drag.length+"%";
    drag.control.value = value;
  }
  stage.addEventListener("pointerdown", e=>{
    if(!axis || drag || e.button!==0 || !e.isPrimary) return;
    e.stopPropagation(); e.preventDefault();
    const x = axis==="focusX", rect = stage.getBoundingClientRect(), cut = frame.getBoundingClientRect();
    const length = x ? rect.width : rect.height, span = x ? cut.width : cut.height;
    if(length<=span) return;
    const grab = x ? e.clientX-cut.left : e.clientY-cut.top, control = controls[axis];
    drag = { id:e.pointerId, x, start:x ? rect.left : rect.top, length, travel:length-span,
      control, was:control.value, grab:grab<0 || grab>span ? span/2 : grab };
    stage.setPointerCapture(e.pointerId);
    if(grab<0 || grab>span) move(e);
  });
  stage.addEventListener("pointermove", move);
  // A gesture is one field edit and one undo, no saves while dragging.
  function finish(e){
    if(e.pointerId!==drag?.id) return;
    const { control, was } = drag; drag = null;
    if(e.type!=="pointerup"){ control.value = was; refresh(); return; }
    if(control.value===was) return;
    beforeEdit?.();
    control.dispatchEvent(new Event("input", { bubbles:true }));
  }
  for(const event of ["pointerup","pointercancel","lostpointercapture"]) stage.addEventListener(event, finish);
  return refresh;
}

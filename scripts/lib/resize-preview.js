// Resize / crop. The editable frame covers the part of the source that the
// renderer actually keeps. Both the editor and the standalone app use this.
function resizeTargetSize(fields){
  const px = v=> Math.max(0, parseInt(v, 10) || 0);
  return [px(fields.width), px(fields.height)];
}
function resizePreview(box, n, controls, { media, settings, beforeEdit, onVisibility }){
  box.innerHTML = '<div data-crop-stage hidden><i data-crop-window hidden></i></div>'
    + '<div role="status"><span></span><strong data-resize-size></strong></div><div data-crop-hint></div>';
  const stage = box.firstChild, frame = stage.firstChild, size = box.querySelector("strong");
  const source = box.querySelector("span"), hint = box.lastChild;
  let last, image, axis, drag;
  // Uploads can have a larger copy on this device. Use the one Run will see,
  // and never replace a newer picture when an older one finishes decoding.
  async function load(src, upload){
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
      if(src) load(src, upload);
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

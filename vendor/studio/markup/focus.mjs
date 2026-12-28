// Optional human preview. The overlay sees the full original and uses exactly
// the same placement as a normal PNG. No crop or reflow reaches a model input.
import {overlay,badge,canvas,colors} from './render.mjs'
import {clamp,box,sizeOf} from './placement.mjs'

export function focusRect({source,marks,ink}){
 const {width:W,height:H}=source
 const all={x:0,y:0,w:W,h:H}
 if(!marks.length)return all
 // Measure actual strokes, including sketched ends, at bounded resolution.
 const k=Math.min(1,1440/Math.max(W,H))
 const layer=canvas(Math.ceil(k*W),Math.ceil(k*H))
 const ctx=layer.getContext('2d')
 ctx.scale(k,k)
 const layout=overlay(ctx,marks,W,H,'person',{ink,source})
 if(layout.edges.some(e=>e.compact))return all
 const pixels=ctx.getImageData(0,0,layer.width,layer.height).data
 let sx=layer.width,sy=layer.height,ex=-1,ey=-1
 for(let y=0,i=3;y<layer.height;y++){
  for(let x=0;x<layer.width;x++,i+=4){
   if(!pixels[i])continue
   if(x<sx)sx=x
   if(x>ex)ex=x
   if(y<sy)sy=y
   if(y>ey)ey=y
  }
 }
 if(ex<0)return all
 let x0=sx/k,y0=sy/k,x1=(ex+1)/k,y1=(ey+1)/k
 // Points sit outside the ink. Include every original selection explicitly.
 for(const m of marks){
  const [l,t,r,b]=box(m)
  x0=Math.min(x0,l);x1=Math.max(x1,r)
  y0=Math.min(y0,t);y1=Math.max(y1,b)
 }
 const u=sizeOf(W,H)
 const pad=Math.max(10,36*u,4/k)
 const h=Math.min(H,Math.ceil(Math.max(100,176*u,y1-y0+2*pad)))
 const w=Math.min(W,Math.ceil(Math.max(146,245*u,h/1.8,x1-x0+2*pad)))
 const x=clamp(Math.round((x0+x1-w)/2),0,W-w)
 const y=clamp(Math.round((y0+y1-h)/2),0,H-h)
 return {x,y,w,h}
}
const font='690 45px Manrope, sans-serif'
const wrap=(ctx,text)=>{
 const lines=[]
 let line=''
 const push=()=>{if(line)lines.push(line);line=''}
 const segmenter=typeof Intl.Segmenter==='function'?new Intl.Segmenter(undefined,{granularity:'grapheme'}):null
 for(const token of text.trim().split(/\s+/)){
  const trial=line?line+' '+token:token
  if(ctx.measureText(trial).width<=934){line=trial;continue}
  push()
  if(ctx.measureText(token).width<=934){line=token;continue}
  const glyphs=segmenter?Array.from(segmenter.segment(token),c=>c.segment):Array.from(token)
  for(const glyph of glyphs){
   if(ctx.measureText(line+glyph).width>934)push()
   line+=glyph
  }
 }
 push()
 return lines
}
export function focused(s){
 const {source,marks,ink}=s
 const crop=focusRect(s)
 const {x,y,w,h}=crop
 const written=marks.some(m=>m.note.trim())
 const measure=canvas(1,1).getContext('2d')
 measure.font=font
 const rows=written?marks.map((m,i)=>{
  const lines=wrap(measure,m.note.trim()||s.emptyNote)
  return {i,m,lines,h:Math.max(116,lines.length*60+46)}
 }):[]
 const U=1080
 const photo=h*U/w
 const height=photo+rows.reduce((sum,r)=>sum+r.h,0)
 // Keep a bare crop at native resolution. A captioned copy has enough
 // pixels for readable type but stays within the same canvas limits.
 const factor=written?Math.min(Math.max(1,Math.min(2,w/U)),Math.sqrt(29e6/(U*height)),16360/height):w/U
 const sheet=canvas(U*factor,height*factor)
 const p=sheet.getContext('2d')
 if(written){
  p.fillStyle='#fbfaf6';p.fillRect(0,0,sheet.width,sheet.height)
 }
 const photoHeight=written?Math.round(photo*sheet.height/height):sheet.height
 p.save()
 p.beginPath();p.rect(0,0,sheet.width,photoHeight);p.clip()
 p.scale(sheet.width/w,photoHeight/h)
 p.drawImage(source,x,y,w,h,0,0,w,h)
 p.translate(-x,-y)
 overlay(p,marks,source.width,source.height,'person',{ink,source})
 p.restore()
 if(written){
  p.translate(0,photoHeight)
  p.scale(sheet.width/U,(sheet.height-photoHeight)/(height-photo))
  p.font=font;p.textBaseline='middle';p.textAlign='left'
  let top=0
  for(const r of rows){
   const start=top+(r.h-(r.lines.length-1)*60)/2
   p.fillStyle='#d0d3cf';p.fillRect(0,top,U,2)
   badge(p,56,start,30,colors(r.m,'person').fill,r.i+1)
   p.fillStyle='#1c2236'
   r.lines.forEach((line,j)=>p.fillText(line,112,start+j*60,934))
   top+=r.h
  }
 }
 return {sheet,crop,photoHeight}
}

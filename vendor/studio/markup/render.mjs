import {place, straight, outside, hypo, warnings, box, sizeOf, clamp, lengthFrom} from './placement.mjs'
import {avoidDetail} from './space.mjs'
import {callout} from '../gestures/paths.mjs'
import {Dense} from '../core/reader.mjs'
import {resource} from '../ui.mjs'

// Only the optional pen style needs the three DIDI readers. Failed requests
// can be retried. Neither model guides nor the default arrows use these files.
let handmade
export async function loadInk(){
 if(handmade)return
 const [head,shaft,loop]=await Promise.all([
  resource('./markup/head.json'),resource('./markup/shaft.json'),resource('./markup/loop.json')
 ])
 handmade={head:new Dense(head),shaft:new Dense(shaft),loop:new Dense(loop)}
}
const memory=new Map()
const fill={point:'#2347c7',change:'#bf391d',keep:'#00674d'}
const stroke={point:'#86adff',change:'#ff602f',keep:'#26d7a0'}
export const colors=(m,mode)=>{const key=mode==='person'?'point':m.intent;return {fill:fill[key],stroke:stroke[key]}}
const sample=(conditions,kind)=>callout(handmade,kind,conditions).strokes
function rect(ctx,x,y,w,h,r=0){
 ctx.beginPath();ctx.roundRect(x,y,w,h,r)
}
function pathLine(ctx,paths){
 ctx.beginPath()
 for(const pts of paths){
  ctx.moveTo(pts[0].x,pts[0].y)
  for(const p of pts.slice(1))ctx.lineTo(p.x,p.y)
 }
}
function framed(ctx,color,u){
 ctx.lineCap='round';ctx.lineJoin='round'
 for(const [width,tone] of [[8,'#101523'],[5.7,'#fff'],[3.5,color]]){
  ctx.strokeStyle=tone
  ctx.lineWidth=u*width
  ctx.stroke()
 }
}
// Reject a sketch if it misses the edge, crosses another target, or doubles
// the area of an outline. A fallback keeps the chosen target intact.
export function inkFor(e,list,W,H){
 if(!handmade)return null
 const {mark:m,u,tag,tip,tail,area,index}=e
 const id=JSON.stringify([W,H,index,u,list.map(z=>[z.mark.x,z.mark.y,z.mark.w,z.mark.h,z.mark.seed,z.dir,z.tag,z.tip])])
 if(memory.has(id))return memory.get(id)
 let result=null
 if(!e.compact){
  const tooLong=area?Math.max(m.w,m.h)>Math.min(m.w,m.h)*3.85:hypo(tag,tip)>185*u
  const seed=(m.seed||149+index*683)
  for(let i=0;i<9&&!result&&!tooLong;i++){
   try{
    const options=area?{x:m.x-m.w/2,y:m.y-m.h/2,width:m.w,height:m.h,padding:7*u}:
      {x1:tail.x,y1:tail.y,x2:tip.x,y2:tip.y}
    const paths=sample({...options,seed:seed+i,canvasSize:Math.min(W,H)},area?'circle':'arrow')
    const pts=paths.flat()
    if(pts.some(p=>Math.min(p.x,p.y,W-p.x,H-p.y)<4.1*u))continue
    if(list.some(q=>q!==e&&pts.some(p=>outside(q.mark,p)<7*u||hypo(p,q.tag)<q.radius+5*u)))continue
    if(area){
     if(pts.some(p=>hypo(p,tag)<e.radius+4*u||Math.abs(p.x-m.x)>m.w*0.82+20*u||Math.abs(p.y-m.y)>m.h*0.82+20*u))continue
     if(hypo(pts[0],pts.at(-1))>Math.max(m.h,m.w)*0.27)continue
    }else{
     const head=paths[1]
     if(paths.some(path=>path.some((p,k)=>k>0&&lengthFrom(m,path[k-1],p)<7.3*u)))continue
     if([head[0],head.at(-1)].some(p=>hypo(p,tip)<12*u||hypo(p,tip)>36*u))continue
     if(hypo(head[0],head.at(-1))<10*u)continue
    }
    result=paths
   }catch{break}
  }
 }
 if(memory.size>300)memory.clear()
 memory.set(id,result)
 return result
}
export function badge(ctx,x,y,r,color,number){
 ctx.save()
 ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2)
 ctx.lineWidth=.24*r;ctx.strokeStyle='#101523';ctx.stroke()
 ctx.lineWidth=.14*r;ctx.strokeStyle='#fff';ctx.stroke()
 ctx.fillStyle=color;ctx.fill()
 ctx.textAlign='center';ctx.textBaseline='middle'
 ctx.fillStyle='#fff';ctx.font='800 '+Math.max(r*1.19,1)+'px Manrope, sans-serif'
 ctx.fillText(String(number),x,y+r*.025)
 ctx.restore()
}
export function overlay(ctx,marks,W,H,mode,options={}){
 const automatic=mode==='person'&&options.source&&marks.some(m=>m.dir==null&&!m.labelOffset)
 const contrast=automatic?avoidDetail(options.source,sizeOf(W,H)):null
 const edges=place(marks,W,H,{scale:mode==='person'?1.18:1,contrast,...options})
 const alerts=warnings(edges,W,H)
 let fallback=0
 ctx.save()
 for(const e of edges){
  const {u,mark:m,area}=e
  const c=colors(m,mode)
  const sketch=options.ink && mode==='person'
  const paths=sketch?inkFor(e,edges,W,H):null
  if(sketch&&!paths)fallback++
  if(area){
   if(paths)pathLine(ctx,paths)
   else{
    const [x,y,r,b]=box(m)
    const pad=Math.max(6*u,4*u+1.2)
    // At a frame edge, leave the nearest side open. Insetting it would
    // cover the detail it is supposed to surround.
    if(e.compact)rect(ctx,4*u,4*u,W-8*u,H-8*u,4*u)
    else rect(ctx,x-pad,y-pad,r-x+2*pad,b-y+2*pad,Math.min(4.2*u,m.h*.21,m.w*.21))
   }
   framed(ctx,c.stroke,u)
  }
  if(!e.compact){
   let line=straight(e)
   if(!area&&paths)line=paths
   if(area&&paths){
    let near=paths[0][0]
    for(const a of paths[0])if(hypo(a,e.tag)<hypo(near,e.tag))near=a
    line=[[e.tail,near]]
   }
   pathLine(ctx,line)
   framed(ctx,c.stroke,u)
  }
 }
 for(const e of edges){
  const {tag,radius,mark:m,index}=e
  const c=colors(m,mode)
  badge(ctx,tag.x,tag.y,radius,c.fill,index+1)
  if(index===options.active){
   ctx.save()
   ctx.strokeStyle='#fff';ctx.setLineDash([5*e.u,5*e.u]);ctx.lineWidth=e.u*2
   ctx.beginPath();ctx.arc(tag.x,tag.y,radius+e.u*7,0,Math.PI*2);ctx.stroke()
   ctx.restore()
  }
 }
 ctx.restore()
 return {edges,alerts,fallback}
}
export function canvas(w,h){
 return Object.assign(document.createElement('canvas'),{width:Math.round(w),height:Math.round(h)})
}
export function clean(source){
 const c=canvas(source.width,source.height);c.getContext('2d').drawImage(source,0,0)
 return c
}
// Crops always come from the unmarked frame, including the pixel under the arrow.
export function detail(ctx,source,m,x,y,w,h,options={}){
 const u=sizeOf(source.width,source.height)
 const s=options.zoom?1/options.zoom:Math.min(source.width/w,source.height/h,Math.max((m.w+34*u)/w,(m.h+28*u)/h,(options.range||128)*u/w))
 const sw=w*s,sh=h*s
 const left=clamp(m.x-sw/2,0,Math.max(0,source.width-sw)),top=clamp(m.y-sh/2,0,Math.max(0,source.height-sh))
 ctx.save()
 ctx.imageSmoothingEnabled=s>.30
 rect(ctx,x,y,w,h,options.radius||0);ctx.clip()
 ctx.fillStyle='#dadcdf';ctx.fillRect(x,y,w,h)
 ctx.drawImage(source,left,top,sw,sh,x,y,w,h)
 ctx.restore()
 return {s,left,top,x:(m.x-left)/s,y:(m.y-top)/s}
}
export function guide(snapshot){
 const {source,marks}=snapshot
 const out=clean(source)
 overlay(out.getContext('2d'),marks,out.width,out.height,'model')
 return out
}
function split(ctx,note,width){
 const result=[]
 let text=''
 const add=part=>{
  if(ctx.measureText(text+part).width<=width){text+=part;return}
  if(text.trim())result.push(text.trim())
  text=''
  if(ctx.measureText(part.trimStart()).width>width){
   for(const ch of Array.from(part.trimStart()))add(ch)
  }else text=part.trimStart()
 }
 for(const token of note.trim().split(/(\s+)/))if(token)add(token)
 if(text.trim())result.push(text.trim())
 return result
}
export function review(snapshot){
 const {source,marks,ink}=snapshot
 const W=source.width,H=source.height
 // The shortest path for a bare arrow is a standard marked screenshot.
 // A written note earns a readable detail strip underneath the full frame.
 if(!marks.some(m=>m.note.trim())){
  const marked=clean(source)
  overlay(marked.getContext('2d'),marks,W,H,'person',{ink,source})
  return marked
 }
 const boost=Math.min(Math.max(1,720/W),8192/H)
 const width=Math.max(720,W),u=width/1248,photoHeight=H*boost
 const measure=canvas(1,1).getContext('2d')
 const font='690 '+(40*u)+'px Manrope, sans-serif'
 measure.font=font
 const rows=marks.map((m,i)=>{
  const parts=split(measure,m.note.trim()||snapshot.emptyNote,width-466*u)
  return {m,i,parts,height:Math.max(209*u,(parts.length*53+60)*u)}
 })
 const sheetH=Math.ceil(photoHeight+rows.reduce((n,r)=>n+r.height,0))
 // Bound the derived review sheet on very wide displays with long notes.
 // The clean source and separate model guide always keep their dimensions.
 const factor=Math.min(1,Math.sqrt(30e6/(sheetH*width)),16380/sheetH)
 const sheet=canvas(width*factor,sheetH*factor)
 const ctx=sheet.getContext('2d')
 ctx.fillStyle='#fbfaf6';ctx.fillRect(0,0,sheet.width,sheet.height)
 ctx.scale(sheet.width/width,sheet.height/sheetH)
 ctx.save();ctx.translate((width-W*boost)/2,0);ctx.scale(boost,boost)
 ctx.drawImage(source,0,0)
 overlay(ctx,marks,W,H,'person',{ink,source})
 ctx.restore()
 let top=photoHeight
 for(const {m,i,parts,height} of rows){
  ctx.fillStyle='#d0d3cf';ctx.fillRect(0,top,width,1.4*u)
  const middle=top+height/2
  badge(ctx,55*u,middle,30*u,colors(m,'person').fill,i+1)
  const nearest=Math.min(...marks.filter(z=>m!==z).map(z=>hypo(z,m)/sizeOf(W,H)))
  const range=m.w?146:clamp(nearest*2.1,86,128)
  detail(ctx,source,m,109*u,middle-78*u,285*u,156*u,{radius:12*u,range})
  ctx.font=font;ctx.fillStyle='#1c2236';ctx.textBaseline='middle'
  parts.forEach((text,j)=>ctx.fillText(text,430*u,middle+(j-(parts.length-1)*.5)*53*u))
  top+=height
 }
 return sheet
}

// The target stays in image coordinates. Decorative choices may move a tag
// or redraw its line, never the selected point or extent.
export const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
export const hypo=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)
export const sizeOf=(w,h)=>Math.min(Math.max(w,h)/1248,Math.min(w,h)/410)
export const unit=(d)=>({x:Math.cos(d*Math.PI/8),y:Math.sin(d*Math.PI/8)})
export const translate=(p,ux,f)=>({x:p.x+ux.x*f,y:p.y+ux.y*f})
export const box=m=>[m.x-m.w/2,m.y-m.h/2,m.x+m.w/2,m.y+m.h/2]
export function nearest(m,p){
 const [l,t,r,b]=box(m)
 return {x:clamp(p.x,l,r),y:clamp(p.y,t,b)}
}
export const outside=(m,p)=>hypo(nearest(m,p),p)
export const toDir=(p,q)=>(Math.round(Math.atan2(q.y-p.y,q.x-p.x)*8/Math.PI)+16)%16
function span(m,a){
 if(!m.w)return 0
 return Math.min(m.w/(2*Math.abs(a.x)||1e-12),m.h/(2*Math.abs(a.y)||1e-12))
}
function cross(a,b,c,d){
 const z=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
 return z(a,b,c)*z(a,b,d)<0&&z(c,d,a)*z(c,d,b)<0
}
export function lengthFrom(p,a,b){
 const dx=b.x-a.x,dy=b.y-a.y
 const t=clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1),0,1)
 return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy)
}
export function resolveMark(m,W,H){
 const u=sizeOf(W,H)
 const w=m.w?clamp(m.w,8*u,W):0,h=m.w?clamp(m.h,8*u,H):0
 return {...m,w,h,x:clamp(m.x,w/2,W-w/2),y:clamp(m.y,h/2,H-h/2)}
}
// Move only the nib along the ray when a round line cap would otherwise
// be chopped by the canvas edge. Keep a clear pixel at the actual point.
function insetTip(border,a,u,W,H,m,reach){
 const area=m.w>0
 const pad=4.15*u
 const gap=Math.max(6*u,4*u+1.2)
 const expanded={w:m.w+2*gap,h:m.h+2*gap}
 let advance=area?span(expanded,a)-span(m,a):reach*u
 for(const [gap,v] of [[border.x,a.x],[W-border.x,-a.x],[border.y,a.y],[H-border.y,-a.y]]){
  if(gap>=pad)continue
  if(v<=0)return null
  advance=Math.max(advance,(pad-gap)/v)
 }
 if(advance>Math.max(42*u,2.5*gap))return null
 const tip=translate(border,a,advance)
 if(!area){
  const mid=translate(tip,a,17*u)
  if(Math.min(mid.x,W-mid.x)<pad+Math.abs(a.y)*9*u||Math.min(mid.y,H-mid.y)<pad+Math.abs(a.x)*9*u)return null
 }
 return tip
}
export function place(marks,W,H,{scale=1,contrast}={}){
 const u=sizeOf(W,H)*scale
 const radius=20*u
 const choices=[14,2,10,6,0,8,12,4,15,1,9,7,13,3,11,5]
 const result=[]
 marks.forEach((m,i)=>{
  let best=null
  const area=m.w>0
  const distances=area?[66,93,44,126]:[106,81,135,60,172]
  let pinned
  if(m.labelOffset){
   const pad=radius+5.01*u
   const position={x:clamp(m.x+m.labelOffset.x,pad,W-pad),y:clamp(m.y+m.labelOffset.y,pad,H-pad)}
   const length=hypo(m,position)
   if(length>u){
    const a={x:(position.x-m.x)/length,y:(position.y-m.y)/length}
    pinned={dir:toDir(m,position),a,dist:(length-span(m,a))/u}
   }
  }
  const avoid=!m.labelOffset&&m.dir==null&&contrast
  const reaches=avoid&&!area?[7.6,10.9,15.3]:[7.6]
  for(const length of distances)for(const reach of reaches){
   for(let j=pinned&&length===distances[0]?-1:0;j<choices.length;j++){
    const fixed=j===-1
    const dir=fixed?pinned.dir:choices[j],a=fixed?pinned.a:unit(dir),start=span(m,a)
    const dist=fixed?Math.max(area?44:55,pinned.dist):length
    const border=translate(m,a,start)
    const tip=insetTip(border,a,u,W,H,m,reach)
    if(!tip||hypo(tip,border)>=(dist-24)*u)continue
    const tag=translate(m,a,start+dist*u)
    const edge=Math.min(tag.x,tag.y,W-tag.x,H-tag.y)
    if(edge<radius+5*u)continue
    const tail=translate(tag,a,-radius)
    const pd=m.dir==null?0:Math.min((m.dir-dir+16)%16,(dir-m.dir+16)%16)
    let cost=fixed?-12:0.012*j+pd*.72+Math.abs(dist-(area?66:106))*.011+.05*(hypo(border,tip)/u-(area?6:7.6))
    if(avoid)cost+=avoid(tip,tail,tag,a,u,area)+(reach>11?1.65:0)
    if(area && outside(m,tag)<radius+9*u)cost+=250
    for(let k=0;k<marks.length;k++){
     if(k===i)continue
     const other=marks[k]
     const margin=outside(other,tag)/u
     if(margin<31)cost+=(32-margin)*45
     // Keep the entire leader out of other selected areas.
     const steps=fixed?Math.ceil(hypo(tail,tip)/(6*u)):8
     for(let n=1;n<=steps;n++){
      const q={x:tail.x+(tip.x-tail.x)*n/steps,y:tail.y+(tip.y-tail.y)*n/steps}
      const gap=outside(other,q)/u
      if(gap<9)cost+=(9-gap)*11
     }
    }
    for(const e of result){
     if(cross(e.tail,e.tip,tail,tip))cost+=50
     for(const gap of [hypo(e.tag,tag)-2*radius,lengthFrom(e.tag,tail,tip)-radius,lengthFrom(tag,e.tail,e.tip)-radius]){
      if(gap<11*u)cost+=(12-gap/u)*55
     }
    }
    if(!best||cost<best.cost)best={dir,a,tip,tag,tail,border,cost,area,u,radius,mark:m,index:i,compact:false,fixed}
   }
  }
  // A selection extending to every edge can leave no exterior space. Keep the
  // tag on-canvas in a corner, and flag it so it can be inspected before export.
  if(!best){
   const corners=[{x:28*u,y:28*u},{x:W-28*u,y:28*u},{x:28*u,y:H-28*u},{x:W-28*u,y:H-28*u}]
   const tag=corners.sort((p,q)=>hypo(q,m)-hypo(p,m))[0]
   const a=unit(toDir(m,tag))
   best={tag,dir:toDir(m,tag),a,tail:tag,tip:tag,border:tag,cost:1e5,area,u,radius,mark:m,index:i,compact:true}
  }
  result.push(best)
 })
 return result
}
export function straight(edge){
 const {tip,tail,a,u}=edge
 const paths=[[tail,tip]]
 if(!edge.area){
  const b=translate(tip,a,17*u), normal={x:-a.y,y:a.x}
  paths.push([translate(b,normal,9*u),tip,translate(b,normal,-9*u)])
 }
 return paths
}
export function warnings(edges,W,H){
 const conflicts=new Set()
 for(const e of edges){
  const {tag,radius,u,index,mark:m}=e
  if(e.compact||e.cost>40||Math.min(tag.x,W-tag.x,tag.y,H-tag.y)<radius+2*u)conflicts.add(index)
  for(const q of edges){
   if(q===e)continue
   if(outside(q.mark,tag)<radius+3*u || hypo(q.tag,tag)<2*radius+5*u)conflicts.add(index)
   // Each box has 6 units of air and a 4-unit outer halo. A point and
   // its neighbor also need enough space to tell their targets apart.
   const space=(m.w&&q.mark.w?21:m.w||q.mark.w?15:10)*u
   if(Math.abs(q.mark.x-m.x)<(q.mark.w+m.w)/2+space &&
      Math.abs(q.mark.y-m.y)<(q.mark.h+m.h)/2+space)conflicts.add(index)
  }
 }
 return [...conflicts]
}

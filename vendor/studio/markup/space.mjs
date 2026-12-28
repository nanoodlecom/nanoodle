// Estimate where high-contrast detail would be covered, using only the
// unmarked bitmap. No labels, inferred controls, object IDs or text recognition.
const cache=new WeakMap()
function inspect(source,u){
 const W=source.width,H=source.height
 const scale=Math.min(1,1.35/u,Math.sqrt(1_800_000/(W*H)))
 const w=Math.max(1,Math.round(W*scale)),h=Math.max(1,Math.round(H*scale))
 const plane=document.createElement('canvas')
 plane.width=w;plane.height=h
 const pen=plane.getContext('2d',{willReadFrequently:true})
 pen.fillStyle='#f5f5f0';pen.fillRect(0,0,w,h)
 pen.drawImage(source,0,0,w,h)
 const rgba=pen.getImageData(0,0,w,h).data
 plane.width=plane.height=1
 const gray=new Uint8Array(w*h)
 for(let i=0,k=0;i<gray.length;i++,k+=4)gray[i]=(3*rgba[k]+4*rgba[k+1]+rgba[k+2])>>3
 // Integral of local contrast. Evaluating a shaft, a tip or a number only
 // takes a handful of small region queries once this map has been built.
 const stride=w+1,table=new Uint32Array(stride*(h+1))
 for(let y=0,k=0;y<h;y++){
  let row=0
  for(let x=0;x<w;x++,k++){
   const l=gray[k],dx=x?Math.abs(l-gray[k-1]):0,dy=y?Math.abs(l-gray[k-w]):0
   const strength=Math.max(dx,dy)
   if(strength>13)row+=Math.min(100,strength-13)
   const dst=(y+1)*stride+x+1
   table[dst]=row+table[dst-stride]
  }
 }
 const sx=w/W,sy=h/H
 return (x,y,r)=>{
  const a=Math.max(0,Math.floor((x-r)*sx)),b=Math.min(w,Math.ceil((x+r)*sx))
  const t=Math.max(0,Math.floor((y-r)*sy)),d=Math.min(h,Math.ceil((y+r)*sy))
  return a>=b||t>=d?0:(table[d*stride+b]+table[t*stride+a]-table[t*stride+b]-table[d*stride+a])/(100*(b-a)*(d-t))
 }
}
export function avoidDetail(source,u){
 let sample=cache.get(source)
 if(!sample){sample=inspect(source,u);cache.set(source,sample)}
 return (tip,tail,tag,a,unit,area)=>{
  const radius=4.5*unit
  const behind=sample(tag.x,tag.y,21*unit)
  let shaft=0
  const count=Math.max(1,Math.ceil(Math.hypot(tip.x-tail.x,tip.y-tail.y)/(7*unit)))
  for(let i=1;i<=count;i++){
   const t=i/count
   shaft+=sample(tip.x+(tail.x-tip.x)*t,tip.y+(tail.y-tip.y)*t,radius)
  }
  let head=0,point=0
  if(!area){
   point=sample(tip.x,tip.y,radius)
   for(let j=1;j<=4;j++)for(const side of [-1,1]){
    const x=tip.x+(a.x*17-side*a.y*9)*unit*j/4
    const y=tip.y+(a.y*17+side*a.x*9)*unit*j/4
    head+=sample(x,y,radius)
   }
  }
  return Math.min(32,36*point+18*head/8+10*shaft/count+12*behind)
 }
}

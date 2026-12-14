export const order=['husk','cultist','wraith','brute','plague','thief','abbot',
  'spire','pyre','frost','gallows','font','brazier','gate','barricade','wall','rubble'];
const clamp=v=>Math.max(0,Math.min(1,v));
const ramp=(v,a,b)=>{const k=clamp((v-a)/(b-a));return k*k*(3-2*k)};

// Flex the shoulder girdle about the spine. Legs swing in opposite phase
// around their hips. Cloaks follow by a quarter step. The hidden face of a
// turning fragment stays dark. Full stride and forward lunge are separate.
export function pose(id,src,guide,f,factor=2){
  if(!f)return [src,guide];
  const attack=f>=13?(f-12)/3:0,walk=f>0&&f<13?1:0;
  const angle=(f-1)*Math.PI/6;
  const sine=Math.sin(angle)*walk,lag=Math.cos(angle)*walk;
  const amount=sine*(id==='wraith'?.45:id==='brute'?.6:1);
  const stride=id==='brute'?1.18:id==='thief'?1.3:id==='abbot'||id==='cultist'?.39:id==='plague'?.74:1;
  const limb=amount*stride;
  const yaw=amount*.111-attack*.16;
  const c=Math.cos(yaw),s=Math.sin(yaw);
  const out=new Float32Array(src.length);
  function bend(x,y,z){
    const side=Math.sign(x), h=ramp(y,-42,40),leg=ramp(-y,12,94),hem=ramp(-y,56,105);
    const head=ramp(y,42,85);
    const shoulder=ramp(Math.abs(x),id==='cultist'?8:28,id==='husk'?71:58);
    const arm=shoulder*ramp(y,-76,-25)*(1-head);
    // Anchor the soles when the upper half leans into a blow.
    let u=x*c-z*s, v=y, w=x*s+z*c;
    if(id==='wraith'){
      const lift=Math.max(0,Math.abs(x)-22);
      v+=lift*(amount*.26+attack*.22)+hem*lag*2;
      u+=hem*lag*7;
      w+=attack*lift*.3;
    }else{
      const foot=side*limb;
      u+=leg*foot*7.8;
      v+=hem*Math.max(0,side*lag)*6.5*stride;
      w+=leg*foot*16;
      u-=arm*limb*side*6;
      w-=arm*limb*side*23;
      const jab=id==='husk'?ramp(x,-2,42):shoulder;
      v+=jab*arm*attack*12;
      u+=jab*arm*attack*7;
      w+=jab*arm*attack*14;
    }
    if(id==='abbot')v+=ramp(-x,15,40)*ramp(y,-44,0)*(attack*11+lag*3);
    if(id==='cultist')w+=attack*(1-ramp(x,19,40))*18;
    v+=attack*(h*2-head*8)-head*(1-Math.cos(yaw))*15;
    u+=attack*(h*8+head*3)+amount*head*1.2;
    return [u,v,w];
  }
  const x0=64*factor-.5,y0=60*factor-.5,k=2/factor;
  for(let p=0;p<src.length;p+=5){
    const [x,y,z]=bend((src[p]-x0)*k,(src[p+1]-y0)*k,(src[p+2]-x0)*k);
    out[p]=x/k+x0;out[p+1]=y/k+y0;out[p+2]=z/k+x0;
    out[p+3]=src[p+3];out[p+4]=src[p+4];
  }
  return [out,guide.map(q=>bend(...q))];
}
const size={spire:1.42,pyre:1.32,frost:1.35,font:1.2,brazier:1.34,brute:1.46,cultist:1.48,thief:1.43,abbot:1.46};
export const stature=id=>size[id]||1.39;
export const swing=frame=>Math.round(frame===0?0:frame>12?-6:(frame-6)*1.6);

// Each relief is cut about the center of its own bounding box. Keep a
// little clear air around the tips when the sections fan out sideways.
export function rigPose(id,yaw,open) {
  return {yaw,pitch:open*10,open,scale:stature(id)/(1+open*.56),arrange(part,i){
    // Faces and feet travel the least. The shoulder and chest take the
    // force of the blow, so a packed group remains readable on impact.
    part.u*=.29+.42*Math.sin(i*Math.PI/9);
    part.v*=.76;
  }};
}

// Fractional source rectangles in the registered 848 by 424 contact sheet.
// A test draws the campaign Grasp into a recording context to verify these.
export const handPoses=[
  [0,.02,.435,.461], [.501,0,.499,.50],
  [0,.517,.531,.48], [.537,.509,.371,.488]
];
export const handScale=1.16;
export const handLength=219/2*240/256*1.05*handScale/192;
export function handPose(frame,yaw,k) {
  return {frame,yaw,open:k,pitch:1+6*k,scale:handScale,arrange(part,i){
    // In the cutting jig the wrist is down and the fingers point up.
    // Keep the root together as successive knuckles break away.
    part.u*=.085+.34*ramp(i,0,8);
    part.v*=.55;
    part.w*=.57;
  }};
}

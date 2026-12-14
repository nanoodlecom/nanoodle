// The original cast looks down the screen at 45 degrees. Both the map
// and the fight use the same model axes. Only the gallery has an orbit.
const rad=Math.PI/180;
const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
const ease=(v,a,b)=>{const k=clamp((v-a)/(b-a));return k*k*(3-2*k)};
const arc=(a,b)=>((b-a+180)%360+360)%360-180;
const envelope=(t,a,b,c,d)=>ease(t,a,b)*(1-ease(t,c,d));
const wrap=(x,n)=>(x%n+n)%n;
export const bearing=(x,y)=>Math.atan2(y,x)/rad-45;
function approach(a,b,rate,cap,dt) {
  return a+clamp(arc(a,b)*(1-Math.exp(-rate*dt)),-cap*dt,cap*dt);
}

// Predict the next beat strictly from visible state. Keep the simulation
// byte-for-byte stable for saved duels and public campaign replays. The
// combat probe compares this prediction with the actual answer cues.
export function echoTarget(s){
  const at=s.aim||s.player;
  let nearest,best=Infinity;
  for(const e of s.enemies){
    if(e.dead||e.hiddenNow)continue;
    const d=Math.hypot(e.x-at.x,e.y-at.y);
    if(d<best){best=d;nearest=e}
  }
  return nearest;
}

export function createGesture(){
  let hips,torso,neck,rest,previous,twist,carry,born;
  function reset(){
    hips=torso=neck=rest=34;
    previous=carry=undefined;twist=1;
  }
  function release(yaw,open){reset();carry={yaw,open}}
  function pose({time,p,moving=false,dash=false,aim=null,fired=9,hurt=9,hurtAngle=-Math.PI/2,
                 bell=9,reply=9,cut=9,impact=9,counter=9,echoes=0,charged=false}){
    const walking=moving||dash;
    const course=bearing(dash?p.dashDx:p.vx,dash?p.dashDy:p.vy);
    const shot=envelope(fired,-.017,.035,.076,.25);
    const surge=envelope(cut,-.015,.055,.145,.34);
    const sting=envelope(hurt,-.014,.039,.076,.28);
    const contact=envelope(Math.min(impact,counter),-.012,.038,.063,.24);
    const peal=envelope(bell,-.022,.083,.151,.39);
    const recoil=envelope(reply,-.022,.044,.079,.21);
    const focus=!!aim||(fired>=0&&fired<.59);
    const target=aim?bearing(aim.x-p.x,aim.y-p.y):(p.fireAngle||0)/rad-45;
    if(walking)rest=course;
    else if(focus)rest=target;
    if(previous===undefined){
      born=time;
      hips=torso=neck=carry?.yaw??rest;
    }
    const dt=clamp(time-(previous??time),0,.1);
    previous=time;
    const t=time-born;
    // The hips follow travel. A sidelong glance and the leading shoulder
    // can track an enemy independently, without twisting a planted foot.
    const steer=arc(rest,target);
    if(Math.abs(steer)<149&&Math.abs(steer)>8)twist=Math.sign(steer);
    const off=Math.abs(steer)>165?twist*180:steer;
    const track=walking&&!dash&&focus?(aim?1:1-ease(fired,.31,.59)):0;
    const shoulder=clamp(off,-49,49)*track;
    const glance=clamp(off,-91,91)*track;
    hips=approach(hips,rest,dash?33:15,dash?1180:566,dt);
    torso=approach(torso,rest+shoulder,dash?36:21,dash?1270:665,dt);
    neck=approach(neck,rest+glance,28,dash?1360:825,dt);
    const pace=walking?Math.cos(p.walkPh):0;
    const stride=walking?Math.sin(p.walkPh):0;
    const breath=.5-.5*Math.cos(2.24*time);
    const hipTurn=clamp(arc(hips,torso),-58,58);
    const follow=clamp(arc(torso,neck),-48,48);
    const sign=Math.sign(Math.cos(p.fireAngle||0))||1;
    const recoilX=-Math.cos(hurtAngle)*sting*10-Math.cos(p.fireAngle||0)*shot*4.9;
    const recoilZ=-Math.sin(hurtAngle)*sting*10-Math.sin(p.fireAngle||0)*shot*4.9;
    const leanX=walking?(dash?p.dashDx:p.vx/225):0;
    const leanY=walking?(dash?p.dashDy:p.vy/225):0;
    const pressure=Math.max(peal,recoil*.67);
    // Only an actual Knell drives the three lamellae. Their light and
    // displacement die out one at a time on the simulation's answer cues.
    const resonance=echoes?ease(bell,-.02,.08):0;
    const open=Math.max(.235*peal,.135*resonance,.17*recoil,.055*contact,
      carry?carry.open*(1-ease(t,0,.37)):0);
    return {angle:torso+stride*3.6-sign*shot*6.3+contact*twist*9,open,
      look:follow-3*stride+2.9*Math.sin(time*1.56)-twist*contact*9,
      torso:hipTurn,pace,stride,rise:breath*1.42+peal*3.8-shot*1.4,breath,shot,sting,charged,
      bell,reply,cut,exposure:carry?1-ease(t,0,.37):0,
      slipX:surge*(p.dashDx||0),slipY:surge*(p.dashDy||0),leanX,leanY,
      recoilX,recoilZ,contact,peal,recoil,pressure,surge,twist,sign,phase:time,walking,
      echoes,resonance,hipYaw:hips};
  }
  reset();
  return {pose,release,reset};
}

// Keep the silhouette continuous from greaves to visor. Each of the three
// answering notes loads a different band of the *same* cuirass. Release
// them from the collar down, leaving the helmet and legs attached.
export function vestment(motion,scale){
  const {angle,open,torso,look,pace,stride,rise,shot,sting,breath,sign,pressure,
    surge,contact,twist,phase,peal,recoil,echoes,resonance}=motion;
  const yaw=wrap(angle,360);
  const bands=new Float32Array(10);
  for(let j=0;j<3;j++){
    const pending=j<echoes;
    const striking=j===echoes&&motion.reply<.24;
    bands[3+2*j]=Math.max(pending?resonance*.78:0,striking?recoil:0,peal*.65);
  }
  return {yaw,hero:true,open,scale,pitch:8+.83*breath+surge*3,
    joint(i,h){
      const upper=ease(h,22,84),head=ease(h,89,106),leg=1-ease(h,24,69);
      const rib=ease(h,31,60)*(1-ease(h,87,104));
      const band=bands[i],side=i===5?-1:1;
      const lag=Math.sin(h*.045)*surge;
      const turn=yaw-torso*leg+look*head+pace*leg*5+leg*stride*3.3+
        rib*(shot*sign*9+Math.sin(phase*2.24)*1.45+twist*(contact*8-lag*14))+
        band*side*(6+peal*5);
      const a=rad*turn;
      const lunge=upper*(26-9*contact);
      return {s:Math.sin(a),c:Math.cos(a),
        u:upper*(motion.leanX*4-stride*2+motion.recoilX)+motion.slipX*lunge+
          side*band*(3.9+peal*2.9),
        v:upper*(rise-sting*5-surge*9-recoil*2)+rib*(breath+contact*1.8)+band*(i-5)*.56,
        w:upper*(motion.leanY*5+motion.recoilZ)+motion.slipY*lunge+band*(2+3.5*peal)};
    },
    iron:{power:pressure,flash:shot,surge,sting,bands,glance:Math.cos((yaw-38)*rad),
      cold:.5+.5*Math.sin(phase*1.3+angle*rad)}};
}

// The glints come from the actual silhouette of each horizontal cut. Keep
// only a narrow band of points around the cut, once per walking frame.
const edgesByFrame=new WeakMap();
function cutEdges(model,frame,equipment){
  const pixels=equipment?.coat||model.frames[frame];
  if(edgesByFrame.has(pixels))return edgesByFrame.get(pixels);
  const points=Array.from({length:10},()=>[]);
  const f=model.factor,mid=f*64-.5;
  for(let j=0;j<pixels.length;j+=5){
    const h=(pixels[j+1]+.5)/f,i=pixels[j+4];
    if(Math.abs(h-i*12-9)>.65)continue;
    points[i].push((pixels[j]-mid)/f,(pixels[j+2]-mid)/f);
  }
  edgesByFrame.set(pixels,points);
  return points;
}
function projectEdges({model,frame,options},x,y,size){
  const theta=options.pitch*rad,scale=options.scale*size/192;
  const chain=[];
  cutEdges(model,frame,options.equipment).forEach((edge,i)=>{
    const h=i*12+9;
    const {s,c,u,v,w}=options.joint(i,h);
    let min=Infinity,max=-Infinity,z0=0,z1=0;
    for(let j=0;j<edge.length;j+=2){
      const a=edge[j],b=edge[j+1],p=a*c-b*s;
      if(p<min){min=p;z0=a*s+b*c}
      if(p>max){max=p;z1=a*s+b*c}
    }
    const anchor=(p,z)=>({
      x:x+scale*(u+p),
      y:y+scale*((w+z)*Math.sin(theta)-((h-60)*1.05+v)*Math.cos(theta))
    });
    if(edge.length){
      chain[i*2]=anchor(min,z0);
      chain[i*2+1]=anchor(max,z1);
    }
  });
  return chain;
}

// Draw in world coordinates so a camera move never creates a streak.
// Only the sheared edges leave a line; the body remains a solid volume.
export function createThreads(){
  const history=[];
  function draw(ctx,pose,x,y,size,glow){
    const {time,motion:m}=pose;
    if(time!==history[0]?.time){
      history.unshift({time,points:projectEdges(pose,x,y,size)});
      while(history.length>14||history.at(-1).time<time-.205)history.pop();
    }
    const stroke=Math.max(m.surge,m.pressure*.76);
    if(stroke<.13||history.length<2)return;
    ctx.save();
    const newest=history[0].points;
    for(let i=2;i<newest.length;i++){
      const pt=newest[i];
      if(!pt||(i%3===1&&m.surge<.28))continue;
      const gold=i%5===2;
      const span=(.105+.035*(i%4))*(.65+.35*stroke);
      let last=pt;
      ctx.beginPath();ctx.moveTo(pt.x,pt.y);
      for(let j=1;j<history.length;j++){
        const then=history[j],old=then.points[i],age=time-then.time;
        if(!old||age>span)break;
        const drop=135*age*age;
        ctx.lineTo(old.x,old.y+drop);
        last=old;
      }
      const travel=Math.hypot(pt.x-last.x,pt.y-last.y);
      const alpha=stroke*ease(travel,6,42);
      if(alpha<.05)continue;
      const light=ctx.createLinearGradient(pt.x,pt.y,last.x,last.y);
      light.addColorStop(0,gold?'#ffdfb3':'#eee6d4');
      light.addColorStop(.25,gold?'#d07445':'#91afbd');
      light.addColorStop(1,gold?'#84252900':'#829da500');
      ctx.globalAlpha=alpha*(gold?.86:.62);
      ctx.lineWidth=gold?1.57:.83;
      ctx.strokeStyle=light;ctx.stroke();
      if(gold)glow(pt.x,pt.y,10,'#e7804fa9');
    }
    ctx.restore();
  }
  return {draw,reset(){history.length=0}};
}

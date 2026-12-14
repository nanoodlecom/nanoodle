// The grave-knight's crossbow. The iron, ribs and seal use the same
// 36 swatches as the cast. A point is [right, up, forward] until the
// final rotation. The attachment is drawn into the knight's own depth pass.
const rad=Math.PI/180;
const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const mix=(a,b,k)=>a+(b-a)*k;
const unit=([x,y,z])=>{const n=Math.hypot(x,y,z)||1;return [x/n,y/n,z/n]};
const mul=(a,q)=>[a[0]*q,a[1]*q,a[2]*q];
const add=(a,b,q=1)=>[a[0]+b[0]*q,a[1]+b[1]*q,a[2]+b[2]*q];
const sub=(a,b)=>add(a,b,-1);
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const up=[0,1,0];

// Registration of the two hanging sleeves in the source Nanoodle cuts.
// Each row traces the centers at five heights for one of the twelve steps.
// This preserves the cloak that brushes the left edge of the arm in back.
const idle=[-15,-6,-20,-11,-22,-12,-21,-11,-18,-11, 18,-1,22,-1,25,1,26,3,24,5];
const walk=[
  [-16,-6,-22,-6,-24,0,-22,10,-18,17, 14,-9,16,-12,17,-11,17,-9,17,-5],
  [-16,-6,-21,-5,-23,1,-21,11,-17,17, 15,-9,17,-12,18,-12,18,-10,18,-7],
  [-15,-7,-20,-8,-22,-5,-20,3,-18,10, 16,-9,18,-11,20,-10,20,-8,20,-4],
  [-15,-8,-19,-11,-21,-10,-19,-4,-16,1, 17,-8,20,-8,22,-6,23,-2,22,3],
  [-14,-9,-17,-14,-19,-14,-18,-10,-15,-6, 18,-7,21,-5,23,-1,24,6,23,13],
  [-14,-9,-16,-15,-17,-16,-18,-13,-15,-12, 18,-5,22,-2,23,4,22,15,21,21],
  [-14,-9,-16,-16,-17,-16,-18,-15,-16,-14, 17,-4,21,0,22,7,20,20,18,27],
  [-15,-9,-17,-16,-18,-17,-19,-16,-18,-16, 16,-4,20,1,21,7,19,21,18,28],
  [-17,-9,-19,-15,-20,-16,-21,-14,-20,-14, 15,-6,18,-3,19,2,19,13,17,20],
  [-18,-9,-21,-13,-23,-13,-23,-10,-21,-9, 14,-7,17,-6,18,-3,18,5,16,11],
  [-18,-8,-22,-11,-25,-9,-24,-4,-22,0, 14,-8,16,-9,17,-7,17,-2,16,4],
  [-17,-7,-23,-8,-25,-3,-24,3,-22,9, 14,-8,16,-11,17,-10,17,-6,16,0]
];
function center(row,side,h){
  const i=h>=12?0:h>=5?1:h>=-5?2:3;
  const hi=[24,12,5,-5][i],lo=[12,5,-5,-15][i];
  const t=clamp((hi-h)/(hi-lo)),j=(side>0?10:0)+i*2;
  return [mix(row[j],row[j+2],t),mix(row[j+1],row[j+3],t)];
}
const coats=new WeakMap(),sleeves=new WeakMap();
function tailor(sheet,frame,row){
  const raw=sheet.frames[frame%sheet.frames.length];
  if(coats.has(raw))return coats.get(raw);
  const f=sheet.factor,body=new Uint8Array(raw.length);
  let n=0;
  for(let i=0;i<raw.length;i+=5){
    const h=((raw[i+1]+.5)/f-60)*1.05;
    if(h<24&&h>-21){
      const x=(raw[i]-raw[i+2])*Math.SQRT1_2/f;
      const z=((raw[i]+raw[i+2]+1)/f-128)*Math.SQRT1_2;
      const [a,b]=center(row,x,h);
      const width=h>10?6.6:h>2?7.1:5.3;
      const depth=h>2?8.1:7.6;
      if(Math.abs(x)>10.8&&((x-a)/width)**2+((z-b)/depth)**2<1.11)continue;
    }
    for(let j=0;j<5;j++)body[n++]=raw[i+j];
  }
  const coat=body.slice(0,n);
  coats.set(raw,coat);
  return coat;
}
// The floating cuff on the bright side of idle is clear of the mantle.
// Reuse its actual carved pixels on both arms, in their local bone frames.
function sleeve(sheet){
  if(sleeves.has(sheet))return sleeves.get(sheet);
  const f=sheet.factor,raw=sheet.frames[0],arms=[[],[]];
  for(let i=0;i<raw.length;i+=5){
    const x=(raw[i]-raw[i+2])*Math.SQRT1_2/f;
    if(x<14)continue;
    const h=((raw[i+1]+.5)/f-60)*1.05;
    if(h>24||h<-9)continue;
    const z=((raw[i]+raw[i+2]+1)/f-128)*Math.SQRT1_2;
    const [a,b]=center(idle,1,h);
    if(Math.hypot(x-a,z-b)>6.7)continue;
    arms[h>6?0:1].push(x-a,z-b,h>6?(24-h)/18:(6-h)/15,raw[i+3]);
  }
  const sleeve=arms.map(data=>new Float32Array(data));
  sleeves.set(sheet,sleeve);
  return sleeve;
}

// Sample small fluted volumes. Their facets change color with their
// orientation. Highlights follow the bow as it moves across the light.
function carve(){
  const body=[];
  const dark=[0,1,2,6,7],iron=[0,1,6,8,10],bone=[1,6,25,9,28],
        gold=[12,18,19,21,23],red=[12,13,14,15,17];
  const materials=[dark,iron,bone,gold,red];
  function stroke(path,palette,part=11,flat=1){
    let last;
    for(const p of path){
      if(!last){last=p;continue}
      const delta=sub(p,last),length=Math.hypot(...delta);
      const axis=unit(delta);
      const x=unit(cross(axis,Math.abs(axis[1])<.95?up:[0,0,1])),y=unit(cross(x,axis));
      const n=Math.ceil(length/.65);
      for(let i=0;i<=n;i++){
        const t=i/n,at=add(last,delta,t),r=mix(last[3],p[3],t);
        const count=r<.54?1:Math.max(6,Math.ceil(2*Math.PI*r/.71));
        for(let j=0;j<count;j++){
          const a=j*2*Math.PI/count;
          const normal=add(mul(x,Math.cos(a)),y,Math.sin(a));
          const q=count===1?at:add(add(at,x,r*Math.cos(a)),y,r*Math.sin(a)*flat);
          // Nicks stay in the metal as it turns. Vary the length of the
          // pale facet along each edge so the surface catches in patches.
          const line=Math.floor(i/3),grain=(j*107+line*53+i*13+Math.round(length*43))%113;
          const chip=grain<9?-3:grain<24?-1:grain>107?2:grain>91?1:0;
          body.push(...q,...normal,materials.indexOf(palette)*5,part,chip,count===1?r:.44);
        }
      }
      last=p;
    }
  }
  // A black reliquary with two pointed windows. Raised ivory ribs
  // arc toward the center and break into uneven crooks at their ends.
  stroke([[0,-2,-10,3.7],[0,-.5,0,3.25],[0,-1,9,2.3],[0,0,24,2.9],[0,0,35,3.7],[0,0,44,.85]],dark);
  stroke([[0,-4,3,1.2],[0,-8,6,1.7],[0,-6,11,.7]],iron);
  for(const s of [-1,1]){
    const rail=(p,palette,part=11,flat=1)=>stroke(p.map(([x,y,z,r])=>[x*s,y,z,r]),palette,part,flat);
    rail([[2.4,.3,-9,.9],[2.7,1,1,.87],[2.3,.9,13,.66],[2.4,1.1,31,.87],[3,1.4,36,1.25]],gold,12);
    rail([[1,0,34,3.15],[8,0,32,2.7],[16,0,30,2.3],[24,0,24,2],[28.5,0,16,1.6],[33,0,14,.48]],dark,11,.94);
    rail([[2,1.9,35,1.5],[9,2.1,34,1.15],[17,2,31,1.19],[25,1.3,25,.94],[29,1,17,.85],[33,1,14,.36]],bone,12);
    rail([[2,-1.2,36,1.24],[10,-1.5,34,1.1],[20,-1.3,29,.89],[26,0,23,.42]],gold,12);
    rail([[1,0,29,1.45],[6,0,24,1.3],[13,0,23,1],[17,0,26,1],[16,0,30,.95]],gold,12);
    rail([[5,0,34,1.42],[12,.5,38,1.23],[17,.5,40,.42]],iron,12);
    rail([[14,.2,31,2.24],[17,0,30,2.62],[18,0,29,1.65]],gold);
    rail([[23,.1,25,1.64],[29,1.3,24,.89],[34,.4,21,.36]],bone,12);
    rail([[29,0,16,1.4],[31,0,14,.9],[32,.3,10,.38]],gold,12);
    rail([[3,0,37,1.11],[5,0,42,.63],[4,.2,46,.26]],iron,12);
    rail([[2.5,-.3,25,1.03],[3,-.6,31,1.8],[4,0,35,1.1]],red);
    // Recessed black line between the gilt lip and chipped white edge.
    rail([[4,.27,37,.63],[11,.19,35,.52],[18,.15,31.8,.48],[25,.28,25.72,.28]],dark);
    rail([[4,-.45,37.5,.49],[11,-.52,35.5,.37],[18,-.56,32,.32]],bone,12);
    for(const [x,z] of [[7,32.5],[14,31],[18,29],[25,23.1]]){
      const r=x<9?2.86:x<20?2.55:2.11;
      rail([[x-.4,0,z+.19,r],[x+.4,0,z-.19,r]],iron);
      rail([[x,-.1,z+r-.16,.9],[x,0,z+r+.35,.56]],gold,12);
    }
  }
  // Gold and old red wax bite into the dark center.
  for(const z of [-7,0,13,20,23,28,36]){
    const r=z===36?3.84:z<4?3.32:2.98;
    stroke([[0,0,z-.58,r],[0,0,z+.58,r]],z===20||z===13?red:gold,12);
  }
  stroke([[0,1.8,0,.66],[0,2.9,17,.71],[0,3.1,37,.69],[0,3.5,46,.42]],bone,13);
  stroke([[0,2.4,32,2],[0,4.8,35,2.55],[0,2.5,39,1.8]],gold,12);
  stroke([[0,4,33,1.46],[0,5.8,35,1.1],[0,4,37,.76]],red,14);
  stroke([[0,0,37,3.6],[0,0,41,2.5],[0,0,45,.72]],bone,12,.82);
  stroke([[0,0,43,1.21],[0,0,47,.6]],gold,14);
  return {points:new Float32Array(body),swatches:new Uint8Array(materials.flat())};
}
const {points:ornament,swatches}=carve();

// Move one forearm from the elbow to the palm without changing the
// pauldron. The pole is in the knight's frame, so the two elbows can
// pass the torso on opposite sides and disappear behind it naturally.
function limb(shoulder,palm,side,right,forward,skin,factor,put){
  const delta=sub(palm,shoulder),axis=unit(delta),dist=Math.hypot(...delta);
  const pole=add(add([0,-1.05,0],right,side*.89),forward,-.54);
  const bend=unit(add(pole,axis,-dot(pole,axis)));
  const elbow=add(add(shoulder,delta,.5),bend,Math.sqrt(Math.max(7,19*19-.25*dist*dist)));
  function joint(a,b,points,thickness){
    const v=sub(b,a),u=unit(cross(v,bend)),w=unit(cross(u,v));
    for(let i=0;i<points.length;i+=4){
      const x=points[i]*side*thickness,z=points[i+1]*thickness,t=points[i+2];
      put(a[0]+x*u[0]+z*w[0]+t*v[0],a[1]+x*u[1]+z*w[1]+t*v[1],
          a[2]+x*u[2]+z*w[2]+t*v[2],points[i+3],10,.79/factor);
    }
  }
  joint(shoulder,elbow,skin[0],1.03);
  joint(elbow,palm,skin[1],1.26);
  // A boss over the hinge, and four jointed knuckles over the grip.
  const gauntlet=(c,r,metal)=>{
    for(let a=-5;a<=5;a++){
      const h=a*Math.PI/10,span=r*Math.cos(h);
      const n=Math.max(1,Math.ceil(span*8));
      for(let j=0;j<n;j++){
        const t=j*2*Math.PI/n;
        const x=span*Math.cos(t),y=r*Math.sin(h),z=span*Math.sin(t);
        const light=y+.28*x+.58*z+((j*3+a*7+39)%9-4)*.28;
        const color=a===0?(light>1?metal:18):a===1?0:light>3.95?10:light>3?8:light>2?7:light>1?6:light>0?2:1;
        put(c[0]+x,c[1]+y*.83,c[2]+z,color,10,.50);
      }
    }
  };
  gauntlet(elbow,3.48,20);
  gauntlet(palm,3.36,21);
  for(let finger=0;finger<4;finger++){
    const c=add(palm,forward,(finger-1.5)*1.62);
    for(let i=-4;i<=4;i++){
      const p=add(add(c,right,side*(3.36-.14*i*i)),up,i*.84+1.35);
      put(...p,i===3?10:i===-3?21:i===1?9:i===0||i===-2?1:6,10,.61);
    }
  }
  return elbow;
}

export function equip(model,source,kind,options,pose,{ready=0,direction,quiet=false}={}){
  const {frame=0,yaw,pitch}=options, row=kind==='walk'?walk[frame%12]:idle;
  const coat=tailor(model,frame,row),skin=sleeve(source);
  const joint=options.joint?.(7,86)||{s:Math.sin(yaw*rad),c:Math.cos(yaw*rad),u:0,v:0,w:0};
  const angle=Math.atan2(joint.s,joint.c)+Math.PI/4;
  const f=[Math.cos(angle),0,Math.sin(angle)],r=[f[2],0,-f[0]];
  const at=(x,y,z)=>add(add([joint.u,y+joint.v,joint.w],r,x),f,z);
  const baseX=(row[0]+row[10])/2,baseZ=(row[1]+row[11])/2;
  const shoulders=[at(row[0],26,row[1]),at(row[10],26,row[11])];
  const swing=quiet?0:pose.stride||0,flash=quiet?0:pose.shot||0;
  const raise=clamp(ready),surge=quiet?0:pose.surge||0;
  const bearing=direction??angle;
  const arc=Math.atan2(Math.sin(bearing-angle),Math.cos(bearing-angle));
  const theta=angle+mix(-70*rad,raise===1?arc:clamp(arc,-1.33,1.33),raise);
  const ca=Math.cos(theta),sa=Math.sin(theta);
  const tilt=mix(.27+.035*swing-.74*surge,.061-.18*sa+.061*flash,raise);
  const F=[ca*Math.cos(tilt),Math.sin(tilt),sa*Math.cos(tilt)];
  const side=[sa,0,-ca],vertical=unit(cross(F,side));
  // Present the open side of the curve across the line of sight. An
  // edge-on bow collapses into its stock at a three-quarter view.
  const cant=mix(1.06,ca*1.02,raise)-.085*swing-.084*flash;
  const R=add(mul(side,Math.cos(cant)),vertical,Math.sin(cant));
  const U=unit(cross(F,R));
  const shift=at(baseX-mix(10,7.3,raise),
    mix(9.5+swing*1.1+1.4*(pose.breath||0),30,raise),baseZ+mix(18,11.5,raise));
  const origin=add(shift,F,-flash*3.5);
  // On a sideways lunge his coat can travel 26 units past the planted
  // foot. Fold the elbows just enough to keep the point and both horns
  // inside the live exposure, without shrinking the knight or the field.
  if(Math.abs(origin[0])>23){
    const sign=Math.sign(origin[0]),along=sign*F[0],across=Math.abs(R[0]);
    const reach=Math.max(47*along+2.2*Math.abs(U[0]),41*along+17*across,
      (along>0?22:10)*along+34*across+1,4-10*along);
    origin[0]=sign*Math.min(Math.abs(origin[0]),72-reach);
  }
  const local=(x,y,z)=>add(add(add(origin,R,x),U,y),F,z);
  const palms=[local(-1,-3.9,4),local(1,-3.4,24)];
  const tip=local(0,2.2,47),back=local(0,2.2,4);
  const project=([x,y,z])=>[x,z*Math.sin(pitch*rad)-y*Math.cos(pitch*rad)];
  const weapon={
    coat,flash,tip:project(tip),back:project(back),theta,raise,shoulders,palms,
    stamp(put){
      weapon.elbows=shoulders.map((s,i)=>limb(s,palms[i],i?1:-1,r,f,skin,source.factor,put));
      for(let j=0;j<ornament.length;j+=10){
        const x=ornament[j],y=ornament[j+1],z=ornament[j+2];
        const nx=ornament[j+3],ny=ornament[j+4],nz=ornament[j+5];
        const light=(nx*R[1]+ny*U[1]+nz*F[1])*.54+
          (nx*R[0]+ny*U[0]+nz*F[0])*.31+(nx*R[2]+ny*U[2]+nz*F[2])*.46;
        const color=swatches[ornament[j+6]+clamp(Math.floor(1.95+2.75*light)+ornament[j+8],0,4)];
        put(origin[0]+x*R[0]+y*U[0]+z*F[0],origin[1]+x*R[1]+y*U[1]+z*F[1],
          origin[2]+x*R[2]+y*U[2]+z*F[2],color,ornament[j+7],ornament[j+9]);
      }
      for(const s of [-1,1]){
        for(let i=0;i<=60;i++){
          const t=i/60;
          const p=local(s*31*t,1.16,mix(2+flash*26,14,t));
          put(p[0],p[1],p[2],i%7?22:29,13,.51);
        }
      }
    }
  };
  options.equipment=weapon;
  return weapon;
}

const smooth=(a,b,x)=>{x=clamp((x-a)/(b-a));return x*x*(3-2*x)};

// The company can pass over a nearer foe when an earlier shot is already
// headed for it. Read the same visible candidates, but give the preview
// its own counters. Never make a second request of the actual company.
function readTarget(s,view){
  const p=s.player;
  if(!s.aim&&s.road&&globalThis.RoadVolley&&s.enemies?.length>1){
    if(!view.company){
      view.company=globalThis.RoadVolley.create(s);
      view.company.begin();
    }
    if(!view.target||view.target.dead||view.target.hiddenNow||s.tick-view.seen>=3){
      view.target=view.company.select(p,680,'knight',{boltSpeed:675});
      view.seen=s.tick;
    }
    return view.target;
  }
  let focus=null,best=Infinity;
  for(const e of s.enemies||[]){
    if(e.dead||e.hiddenNow)continue;
    const d=Math.hypot(e.x-p.x,e.y-p.y);
    const weight=s.aim?Math.hypot(e.x-s.aim.x,e.y-s.aim.y):e===s.thief&&d<285?0:d;
    if(d>680||weight>=best||s.map?.blocked?.(p.x,p.y,e.x,e.y))continue;
    best=weight;focus=e;
  }
  return focus;
}

// Keep this state with the actor. A paused redraw must neither advance the
// turn nor move an earlier bolt. Replays and new nights start from rest.
export function createTracker(){
  let view;
  function reset(){view={}}
  reset();
  function pose(s,quiet=false){
    if(view.run!==s||s.tick<view.tick||s.wave!==view.wave)reset();
    const result=drawState(s,quiet,view);
    view.elapsed=s.tick-view.tick;
    const p=s.player;
    if(!quiet&&result.focus&&result.age>=.12&&Number.isFinite(view.angle)){
      const delta=result.direction-view.angle;
      const cap=view.elapsed*17*rad;
      result.direction=view.angle+clamp(Math.atan2(Math.sin(delta),Math.cos(delta)),-cap,cap);
      result.focus={x:p.x+100*Math.cos(result.direction),y:p.y+100*Math.sin(result.direction)};
    }
    view.angle=result.ready?result.direction:undefined;
    view.tick=s.tick;view.run=s;view.wave=s.wave;
    return result;
  }
  function shoulder(m,state){
    turn(m,state,view);
    view.body=m.angle;
  }
  return {pose,shoulder,reset};
}

// On release defer to the recorded direction of the real shot, including
// an aimed shot or a change of prey during the last frame of the draw.
function drawState(run,quiet,view){
  const p=run.player;
  const age=p.firedAt>=0?(run.tick-p.firedAt)/60:10;
  const shot=age>=0&&age<.12;
  const after=age<0?0:1-smooth(.14,.47,age);
  const active=run.phase==='wave';
  let focus=null;
  let warning=0;
  if(active&&!quiet&&!shot){
    focus=readTarget(run,view)||run.aim;
    let best=Infinity;
    // The warning is already painted on the floor. Watch the gate open
    // so the first enemy can be met on the very tick it arrives.
    if(!focus)for(const gate of run.pending||[]){
      if(gate.t>.46)continue;
      const distance=Math.hypot(gate.x-p.x,gate.y-p.y);
      const weight=gate.t*60000+distance;
      if(distance>680||weight>=best||run.map?.blocked?.(p.x,p.y,gate.x,gate.y))continue;
      best=weight;focus=gate;warning=gate.t;
    }
  }
  const prepare=focus?(run.aim?1:1-smooth(.055,warning ? .46 : .30,Math.max(warning,p.fireCd||0))):0;
  const desire=focus?Math.atan2(focus.y-p.y,focus.x-p.x):p.fireAngle;
  const direction=shot?p.fireAngle:desire;
  const ready=quiet?(active&&p.firedAt>=0?1:0):active?Math.max(prepare,after):0;
  return {age,ready,direction,quiet,focus:shot?{x:p.x+100*Math.cos(direction),y:p.y+100*Math.sin(direction)}:focus};
}

function turn(m,state,view){
  const {direction,ready,quiet}=state;
  if(quiet){
    // Hold a single view between shots, even on a long stride.
    Object.assign(m,{angle:ready?direction/rad-34:34,look:0,torso:0,pace:0,stride:0,rise:0,breath:0,
      leanX:0,leanY:0,slipX:0,slipY:0,shot:0,recoilX:0,recoilZ:0,sting:0,surge:0,contact:0,
      open:0,pressure:0,phase:0,peal:0,recoil:0,resonance:0,echoes:0,reply:9,walking:false});
    return;
  }
  if(!ready||!Number.isFinite(direction))return;
  // Let him sidestep and look over a shoulder. A target behind him
  // needs a turn through the chest as well as a turn of the visor.
  const delta=(a,b)=>((b-a+540)%360+360)%360-180;
  const target=direction/rad-45;
  const swivel=delta(m.angle,target+11);
  const correction=(swivel-clamp(swivel,-24,24)*.7)*ready;
  m.angle+=correction;
  // The wrists can lead the shoulders through a last-second change of
  // target. Keep the bow pointed at the recorded shot through the turn.
  if(Number.isFinite(view.body)){
    const cap=view.elapsed*18;
    m.angle=view.body+clamp(delta(view.body,m.angle),-cap,cap);
    if(ready===1){
      const lead=delta(m.angle,target);
      m.angle+=lead-clamp(lead,-55,55);
    }
  }
  m.torso=clamp(delta(m.hipYaw,m.angle),-65,65);
  m.look=mix(m.look,clamp(delta(m.angle,target),-38,38),ready);
}

// A bolt keeps its simulated position and hit tick. Cache just the offset
// from its first exposure to the projected point on the crossbow. Let that
// offset run out in flight so a moving knight cannot drag an old shot.
export function flight(b,tip){
  const dt=1/60, duration=Math.max(dt,(b.flight||.45)-dt);
  const firstX=b.x-b.vx*(b.age-dt),firstY=b.y-b.vy*(b.age-dt);
  const dx=tip.x-firstX,dy=tip.y-firstY;
  return {dx,dy,duration,start:tip};
}
export function inFlight(b,launch){
  const remaining=clamp(1-(b.age-1/60)/launch.duration);
  const x=b.x+launch.dx*remaining,y=b.y+launch.dy*remaining;
  const rate=remaining?1/launch.duration:0;
  return {x,y,angle:Math.atan2(b.vy-launch.dy*rate,b.vx-launch.dx*rate),
    travel:Math.hypot(x-launch.start.x,y-launch.start.y)};
}

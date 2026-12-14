// One traveller from the title to the first post. These are the combat
// volumes, using the same depth test, lighting and axes as the arena.
import {volume} from './living.mjs?v=25.1.1';
import {makeRenderer} from './relief.mjs?v=25.1.1';
import {bearing,createGesture,vestment} from './haunt.mjs?v=25.1.1';
import {equip} from './crossbow.mjs?v=25.1.1';

const canvas=(width,height=width)=>Object.assign(document.createElement('canvas'),{width,height});
const load=async url=>{
  const image=new Image();
  image.src=new URL(url,import.meta.url);
  await image.decode();
  return image;
};
const clamp=(n,a,b)=>Math.min(b,Math.max(a,n));

export async function onRoad(settings){
  const [still,walk]=await Promise.all([volume('idle'),volume('walk')]);
  const print=makeRenderer(128,1);
  return function travel(node,dx,dy,distance=0){
    if(!node?.isConnected)return;
    const moving=distance>0&&settings.mapAnimation;
    const frame=moving?Math.floor(distance*.105)%12:0;
    const yaw=dx||dy?bearing(dx,dy):63;
    const a=Math.round(yaw/5)*5;
    const key=[moving,a,frame].join('/');
    if(node.dataset.cast===key)return;
    const tile=node.firstElementChild||node.appendChild(canvas(128));
    const options={frame,yaw:a,pitch:9,scale:.97,hero:true};
    const model=moving?walk:still;
    equip(model,still,moving?'walk':'idle',options,{stride:Math.sin(frame*Math.PI/6)});
    const pixels=print(model,options);
    tile.getContext('2d').putImageData(new ImageData(pixels,128,128),0,0);
    node.dataset.cast=key;
  };
}

// The loading poster and live portrait start on this
// exact exposure. The offline atlas pass runs the same two functions.
export function createPortrait(){
  const gesture=createGesture();
  const p={vx:0,vy:0,walkPh:0,x:0,y:0};
  return function portrait(model,t=0,look=0,shoulder=look*.3){
    const m=gesture.pose({time:t,p});
    m.look+=look-shoulder;
    m.angle+=shoulder;
    m.torso=shoulder;
    const pose=vestment(m,2.98);
    pose.frame=Math.floor(t*4)%12;
    equip(model,model,'idle',pose,m);
    return pose;
  };
}

export function paintThreshold({brush,body,room,t}){
  const x=557,y=522,size=974;
  brush.drawImage(room,420,0,1080,1080,0,0,1080,1080);
  brush.save();
  brush.translate(x,916);
  brush.scale(1,.13);
  const contact=brush.createRadialGradient(0,0,3,0,0,221);
  contact.addColorStop(0,'#020307');contact.addColorStop(1,'#02030700');
  brush.fillStyle=contact;brush.fillRect(-222,-222,444,444);
  brush.restore();
  for(let i=0;i<166;i+=3){
    const wave=2.8*Math.sin(.48*i+t*3)+i*.042*Math.cos(.23*i+t*2.4);
    brush.globalAlpha=.32*(1-i/166);
    brush.drawImage(body,0,418-i*.6,464,2,x-size/2+wave,911+i,size,3);
  }
  brush.globalAlpha=1;
  brush.drawImage(body,x-size/2,y-size/2,size,size);
}

// A noise in the aisle, a long look, then a shorter glance past the
// viewer. The visor moves first. The shoulders catch up without a step.
function listen(t){
  const beat=t%8.6;
  const ease=(a,b)=>{
    const f=clamp((beat-a)/(b-a),0,1);
    return f*f*(3-2*f);
  };
  return 29*(ease(.08,1.18)-ease(2.24,3.86))-19*(ease(4.59,5.16)-ease(5.85,7.66));
}

export async function atThreshold(cover){
  const title=cover.closest('#title-screen');
  if(!title)return;
  // A low-data connection can reuse the smaller, already loaded map cast.
  const [room,model]=await Promise.all([
    load('../assets/ashglass/west.webp'),
    navigator.connection?.saveData ? volume('idle') : volume('idle-fine').catch(()=>volume('idle'))
  ]);
  const art=canvas(1080),body=canvas(464);
  art.className='title-art nave-portrait';
  art.setAttribute('aria-hidden','true');
  const brush=art.getContext('2d',{alpha:false});
  const ink=body.getContext('2d');
  const draw=makeRenderer(body.width,1);
  const portrait=createPortrait();
  let glance=0,attended=-Infinity,look=0,shoulder=0,previous=-1,request,elapsed=0;
  // His eyes follow a visitor on the threshold. The feet stay planted.
  function watch(x){
    const {left,width}=art.getBoundingClientRect();
    if(!width)return;
    glance=clamp(((left+width*.519-x)/width)*44,-29,31);
    attended=elapsed;
  }
  title.addEventListener('pointermove',e=>watch(e.clientX),{passive:true});
  title.addEventListener('pointerleave',()=>{attended=-Infinity});
  title.addEventListener('focusin',e=>{
    const r=e.target.getBoundingClientRect();
    watch(r.left+r.width*.5);
  });
  function paint(now){
    if(title.hidden||title.inert||document.hidden)return;
    request=requestAnimationFrame(paint);
    if(previous>=0&&now-previous<65)return;
    const dt=previous<0?0:Math.min(.12,(now-previous)/1000);
    previous=now;elapsed+=dt;
    const t=elapsed;
    const focus=clamp((2.5-(t-attended))/1.4,0,1);
    const target=glance*focus+listen(t)*(1-focus);
    look+=(target-look)*(1-Math.exp(-dt*8));
    shoulder+=(look*.38-shoulder)*(1-Math.exp(-dt*3.3));
    const pixels=draw(model,portrait(model,t,look,shoulder));
    ink.putImageData(new ImageData(pixels,body.width,body.height),0,0);
    paintThreshold({brush,body,room,t});
    if(!art.isConnected){
      cover.after(art);
      cover.classList.add('backplate');
    }
  }
  function schedule(){
    cancelAnimationFrame(request);previous=-1;
    if(!document.hidden&&!title.hidden&&!title.inert)request=requestAnimationFrame(paint);
  }
  new MutationObserver(schedule).observe(title,{attributes:true,attributeFilter:['hidden','inert']});
  document.addEventListener('visibilitychange',schedule);
  document.getElementById('menu').addEventListener('close',schedule);
  schedule();
}

import {volume,shapeNames} from './living.mjs?v=25.1.1';
import {makeRenderer,vigilPose} from './relief.mjs?v=25.1.1';
import {undertow} from './undertow.mjs';

// The knight watches the gate while the other poses arrive.
// Use the same volume promises and room plates as the live renderer.
export async function approach(scene) {
  if(!scene.isConnected)return;
  scene.innerHTML=`<div class="threshold" aria-hidden="true">
    <canvas width="512" height="512"></canvas><canvas width="512" height="124"></canvas>
  </div>
  <div class="lintel">Ashglass</div>
  <div class="nave-inscription"><h1>The Drowned Nave</h1><div></div></div>`;
  const [figure,water]=scene.querySelectorAll('canvas');
  const line=scene.querySelector('.nave-inscription div');
  const surfaces=['west','company','pools','choir-cuts','transept','grasp','ripple'];
  const cuts=[...shapeNames,'company-play','hand'];
  let count=0;
  function received(){
    line.style.setProperty('--progress',++count/(surfaces.length+cuts.length));
  }
  for(const name of cuts)volume(name).then(received,received);
  for(const name of surfaces){
    const plate=new Image();
    plate.fetchPriority='high';
    plate.onload=plate.onerror=received;
    plate.src='assets/ashglass/'+name+'.webp';
  }
  let model=await volume('knight');
  if(!scene.isConnected)return;
  if(!navigator.connection?.saveData)
    volume('knight-fine').then(fine=>{model=fine},()=>{});
  const draw=makeRenderer(512,2),reflect=undertow(water);
  const brush=figure.getContext('2d');
  const start=performance.now();
  let last=-Infinity;
  function turn(now){
    if(!scene.isConnected)return;
    requestAnimationFrame(turn);
    if(now-last<38)return;
    last=now;
    const t=(now-start)/1000;
    const pose=vigilPose('knight',40+9*Math.sin(t*.86),0);
    const pixels=draw(model,pose);
    brush.putImageData(new ImageData(pixels,512,512),0,0);
    figure.dataset.cuts=String(model.factor*120);
    reflect(t,'knight',figure,null,0,10000,false);
  }
  turn(start);
}

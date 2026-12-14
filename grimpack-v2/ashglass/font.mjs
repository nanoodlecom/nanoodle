// The consecrated circle is a flooded stone dial. Its iron rim marks
// the buff radius and the four inlays point to the fires still in play.
const tau=Math.PI*2;
const clamp=x=>Math.max(0,Math.min(1,x));
const size=800, R=360;
export function createFont(ctx,surface,west,glow){
  const well=surface(size),rim=surface(size);
  const glass=well.getContext('2d'),g=rim.getContext('2d');
  glass.translate(size/2,size/2);
  // Sample only the water below the horizon. A few broken glints from
  // the nave stay in the flagstones instead of a second room in the floor.
  for(let y=-R;y<R;y+=2){
    const d=Math.sin(y*.036)*8+Math.cos(y*.24)*4;
    glass.drawImage(west,465+d,735+(R+y)*.43,990,1.2,-R,y,R*2,2);
  }
  glass.save();
  glass.lineWidth=2;glass.strokeStyle='#aca08999';
  for(let i=0;i<8;i++){
    glass.rotate(tau/8);
    glass.beginPath();glass.moveTo(0,-312);glass.quadraticCurveTo(72,-240,0,-85);
    glass.quadraticCurveTo(-72,-240,0,-312);glass.stroke();
    glass.beginPath();glass.moveTo(0,-317);glass.lineTo(0,-45);glass.stroke();
  }
  glass.restore();
  const mask=glass.createRadialGradient(0,0,R*.44,0,0,R);
  mask.addColorStop(0,'#000');mask.addColorStop(.80,'#000e');mask.addColorStop(1,'#0000');
  glass.globalCompositeOperation='destination-in';
  glass.fillStyle=mask;glass.fillRect(-400,-400,size,size);
  g.translate(size/2,size/2);
  function circle(r,w,tint,a=0,b=tau){
    g.beginPath();g.arc(0,0,r,a,b);g.strokeStyle=tint;g.lineWidth=w;g.stroke();
  }
  function line(y,h,x,w,tint){
    g.beginPath();g.moveTo(x,y);g.lineTo(x,y+h);
    g.strokeStyle=tint;g.lineWidth=w;g.stroke();
  }
  function stud(w,h,y,ink,edge){
    g.beginPath();g.moveTo(0,y-h);g.lineTo(w,y);g.lineTo(0,y+h);g.lineTo(-w,y);
    g.closePath();g.fillStyle=ink;g.fill();
    g.lineWidth=1.25;g.strokeStyle=edge;g.stroke();
  }
  circle(R-3,10,'#070a0de0');
  circle(R-8,1.5,'#8c786baf');
  circle(R,2.6,'#aa9d84');
  circle(R-3,.9,'#8c776089');
  for(let i=0;i<12;i++){
    const arch=i%3===0;
    for(let k=1;k<12;k++){
      g.rotate(tau/144);
      line(-R+1,k%3?2:4,0,k%3?1:2,k%3?'#605049ae':'#957c5d');
    }
    g.rotate(tau/144);
    if(arch){
      circle(R-12,1.25,'#c8b18da3',-Math.PI/2-.174,-Math.PI/2+.174);
      for(const sign of [-1,1]){
        g.save();g.scale(sign,1);g.translate(0,-R);
        g.beginPath();g.moveTo(8,-9);g.lineTo(8,5);g.quadraticCurveTo(9,12,25,13);
        g.quadraticCurveTo(6,16,0,29);g.quadraticCurveTo(3,21,1,9);
        g.closePath();g.fillStyle='#0e0e0e';g.fill();g.lineWidth=1.3;g.strokeStyle='#ccb18c';g.stroke();
        g.restore();
      }
      line(-R-23,47,0,4,'#160e0b');
      line(-R-23,47,0,1,'#c2a789');
    }
    stud(arch?7:3.8,arch?16:9,-R,'#120f0e','#d0ab72');
    stud(arch?3.1:1.4,arch?7.8:3.8,-R,'#b19470','#f0dcb9');
  }
  return function font(run,lit,beat,accent,ring,subdued){
    const {x,y}=run.map.circle,radius=run.radius;
    const side=size*radius/R;
    ctx.save();ctx.translate(x,y);
    if(!subdued){
      ctx.globalAlpha=(lit?.38:.13)+.14*clamp(ring);
      ctx.drawImage(well,-side/2,-side/2,side,side);
    }
    ctx.globalAlpha=lit?.93:.65;
    ctx.drawImage(rim,-side/2,-side/2,side,side);
    const alert=run.beacon?.id??(run.thief?run.forecast?.watch?.id:null);
    for(const [i,fire] of run.map.fires.entries()){
      const on=run.lights[i],urgent=on&&alert===i;
      ctx.save();
      ctx.rotate(Math.atan2(fire.y-y,fire.x-x));
      ctx.translate(radius,0);ctx.globalAlpha=1;
      if(on&&!subdued)glow(0,0,urgent?20+accent*6:11,urgent?'#ff7900e8':'#f199516b');
      const r=urgent?7+accent:4.5;
      ctx.beginPath();ctx.moveTo(r+1,0);ctx.lineTo(0,-r*.65);
      ctx.lineTo(-r,0);ctx.lineTo(0,r*.65);ctx.closePath();
      ctx.fillStyle=urgent?'#fff4ac':on?'#f6ac65':'#090609';ctx.fill();
      ctx.lineWidth=1.24;ctx.strokeStyle=on?'#351817':'#847569';ctx.stroke();
      ctx.restore();
    }
    if(accent>.01){
      ctx.rotate(beat*tau/12);
      for(let i=0;i<3;i++){
        ctx.globalAlpha=accent;
        glow(0,-radius,14,'#e6b779bf');
        ctx.fillStyle='#faefda';ctx.fillRect(-.48,-radius-5.5,.96,11);
        ctx.rotate(tau/3);
      }
    }
    ctx.restore();
  };
}

// Retain old views of the real volume. The reflection lingers after a turn,
// even when the hand has let go. In still mode it always matches the pose.
export function undertow(canvas) {
  const water=canvas.getContext('2d');
  const buffer=()=>{
    const c=document.createElement('canvas');
    c.width=c.height=160;
    return c.getContext('2d');
  };
  const memory=Array.from({length:6},buffer);
  const fade=water.createLinearGradient(0,17,0,118);
  fade.addColorStop(0,'#000c');fade.addColorStop(.68,'#0007');fade.addColorStop(1,'#0000');
  let mark=0,previous=-10,prior='',count=0;
  return (t,id,actor,ghost,open,since,quiet)=>{
    const fresh=prior!==id;
    if(fresh){mark=count=0;prior=id}
    if(fresh || quiet || t-previous>.085){
      const ctx=memory[mark];ctx.clearRect(0,0,160,160);
      // In the water the shroud arrives before the man has come apart.
      if(open>.01||(!quiet&&since>0&&since<500)){
        ctx.globalAlpha=quiet?open:Math.min(1,open+.46);
        ctx.drawImage(ghost,0,0,160,160);
      }
      ctx.globalAlpha=1-.65*open;
      ctx.drawImage(actor,0,0,160,160);
      ctx.globalAlpha=1;
      previous=t;
      count=Math.min(memory.length,count+1);
      mark=(mark+1)%memory.length;
    }
    const at=quiet?mark+memory.length-1:mark+memory.length-count;
    const source=memory[at%memory.length].canvas;
    water.clearRect(0,0,512,124);
    const pulse=quiet?0:Math.max(0,1-since/3100);
    for(let i=0;i<102;i++){
      const offset=Math.sin(t*3.5-i*.38)*Math.sin(i*.21+t)*(.5+i*.06+5*pulse);
      const j=119-Math.round(i*.67+1.5*Math.sin(t*2.3+i*.6));
      water.globalAlpha=.34+.18*Math.sin(i*7.39+t*3);
      water.drawImage(source,0,j,160,2, -57+Math.round(offset),19+i,626,1);
    }
    water.globalCompositeOperation='destination-in';water.globalAlpha=1;water.fillStyle=fade;
    water.fillRect(0,0,512,124);water.globalCompositeOperation='source-over';
    for(let i=0;i<5;i++){
      const k=(t*.105+i*.204)%1;
      const r=17+135*k, w=1.2+.75*Math.sin(i*6+t*.4);
      water.strokeStyle='#a0b8be';
      water.lineWidth=.6;
      water.globalAlpha=.34*Math.sin(k*Math.PI);
      water.beginPath();
      water.ellipse(256,19,r,r*.13,0,w,Math.PI*1.05);
      water.stroke();
      water.beginPath();water.ellipse(256,19,r*.88,r*.108,0,-.6,.9);water.stroke();
    }
    if(pulse){
      for(let j=0;j<3;j++){
        const r=(1-pulse)*245-j*19;
        if(r<2)continue;
        water.strokeStyle=j?'#9da6af':'#be7d62';
        water.globalAlpha=.68*pulse;water.lineWidth=1;
        water.beginPath();water.ellipse(256,20,r,.17*r,0,0,Math.PI*2);water.stroke();
      }
    }
    water.globalAlpha=1;
  };
}

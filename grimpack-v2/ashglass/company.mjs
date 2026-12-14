// Art common to the gallery campaign and the second fight cut. This module
// takes no gameplay decisions and never advances the simulation.
const tau=Math.PI*2, cell=192;
const floors={
  gate:[0,5,.13],fen:[1,3,.19],kiln:[2,4,.12],tomb:[3,0,.12],
  wood:[1,0,.23],abbey:[4,3,.27],ice:[5,0,.36],rust:[2,3,.35],
  spire:[0,4,.47],heart:[4,2,.32]
};
const clamp=x=>Math.min(1,Math.max(0,x));
export function poseIndex(phase,reach) {
  if(reach>.18)return 12+Math.ceil(3*clamp(reach));
  return 1+(Math.floor(phase*12/tau)%12+12)%12;
}

export function createCompany(ctx,sheet,pools,anchors,veils,stone,settings,{glow,piece,IMG,relief,surface:createCanvas}){
  if(sheet.naturalWidth!==16*cell||sheet.naturalHeight!==8*cell) throw Error('Company sheet size mismatch');
  const atlas=new Map();
  for(const [id,{row,col,points}] of Object.entries(anchors)){
    atlas.set(id,Array.from({length:points?.length||1},(_,i)=>({
      sheet,width:cell,x:(col+i)*cell,y:row*cell,marks:points?.[i]
    })));
  }
  function art(id,phase,reach,hit=0){
    const record=atlas.get(id);
    if(!record)return;
    const frame=phase==null||settings.reduced||!record[0].marks?0:poseIndex(phase,reach);
    return relief?.(id,frame,anchors[id].pins,hit)||record[frame];
  }
  // Masonry samples particular regions of the printed, closed elevation.
  // Don't keep a 3,072-wide source image in the arena's command list for
  // every jamb. Both elevations fit in a single small tile.
  const block={x:0,y:0},gate={x:cell,y:0};
  let stonework;
  function trim(){
    if(!stonework){
      stonework=createCanvas(cell*2,cell);
      const g=stonework.getContext('2d');
      for(const [i,id] of ['wall','gate'].entries()){
        const source=atlas.get(id)[0];
        g.drawImage(sheet,source.x,source.y,cell,cell,i*cell,0,cell,cell);
      }
    }
    return stonework;
  }
  const last=new WeakMap();
  function arch(g,x,y,w,h) {
    // Keep the door centered on the same aperture and retain the lane count.
    g.drawImage(trim(),gate.x+54,gate.y+19,84,154,x-w*.39,y-h*.55,w*.78,h*1.1);
  }
  // Use the actual mask that wears the robe. There are no alternate
  // portraits to introduce an unrelated face in the paving.
  function apparition(g,which) {
    const sprite=which===1?art('abbot'):piece('vesper');
    if(which===0){
      if(!IMG.witness)return false;
      g.drawImage(IMG.witness,191,127,129,86,0,0,708,472);
    }else {
      if(!sprite?.sheet)return false;
      const w=sprite.width;
      g.drawImage(sprite.sheet,sprite.x+w*.30,sprite.y+w*(which===1?.074:.113),w*.40,w*.267,0,0,708,472);
    }
    return true;
  }
  function perch(g,x,y,r){
    g.save();g.translate(x,y);
    g.drawImage(trim(),block.x+25,block.y+112,139,35,-r*.434,-r*.11,r*.868,r*.42);
    g.scale(1,.58);
    g.beginPath();g.ellipse(0,-6,r*.445,r*.438,0,0,tau);
    g.fillStyle='#131d27';g.fill();
    g.lineWidth=2;g.strokeStyle='#67777c';g.stroke();
    g.clip();g.globalAlpha*=.58;
    g.drawImage(stone,335,233,334,334,-r*.45,-6-r*.45,r*.9,r*.9);
    g.drawImage(trim(),gate.x+72,gate.y+29,49,90,-r*.165,-r*.43,r*.33,r*.63);
    g.restore();
  }
  function floor(g,map,W,H){
    const [main,second,blend]=floors[map.site?.region]||[5,1,.1];
    const w=pools.naturalWidth/3,h=pools.naturalHeight/2;
    g.save();
    const water=i=>g.drawImage(pools,(i%3)*w,Math.floor(i/3)*h,w,h,0,0,W,H);
    if(settings.subdued){
      g.drawImage(stone,0,0,W,H);
      g.fillStyle='#1017216b';g.fillRect(0,0,W,H);
    } else {
      water(main);g.globalAlpha=blend;water(second);g.globalAlpha=1;
    }
    g.restore();
  }
  const choir=[];
  let frieze, painted;
  function masonry(g,map,walls){
    choir.length=0; painted=null;
    g.save();
    const solid=(c,r)=>map.tile(c,r)==='#';
    const rng=n=>{const v=Math.sin(n*12.361)*341.189;return v-Math.floor(v)};
    // Keep the longer effigies whole. A long jamb takes a single slab,
    // divided over the exact run of traversability cells.
    const segments=new Map();
    for(const [x,y] of walls){
      if(segments.has(y*1000+x))continue;
      const r=y/40,c=x/40;
      if(!solid(c,r-1)||solid(c-1,r)||solid(c+1,r))continue;
      const count=solid(c,r+2)?3:solid(c,r+1)?2:1;
      for(let i=0;i<count;i++)segments.set((y+40*i)*1000+x,[count,i,(c+r)%3]);
    }
    for(const [x,y] of walls){
      const c=x/40,r=y/40,key=c*731+r*29+c*r*37;
      const left=solid(c-1,r),right=solid(c+1,r),down=solid(c,r+1),up=solid(c,r-1);
      const segment=segments.get(y*1000+x);
      const horiz=left||right;
      const alcove=(!up&&horiz&&(rng(key+7)<.54||left===right))||!horiz&&!up;
      const crown=!alcove&&!up&&(!right||!left||rng(key)<.5);
      const top=y-(up?1:4+rng(key)*6),thick=crown?16:alcove?19:10;
      g.fillStyle='#070910';g.fillRect(x,top,40,40+(y-top));
      // The reflection still looks dead ahead. The actual bust turns.
      if(!down){
        g.save();g.translate(x+20,y+40);g.scale(1,-1);
        g.globalAlpha=.23;
        if(alcove)g.drawImage(veils,6*cell,0,cell,cell,-22,-26,44,29);
        else g.drawImage(trim(),block.x+21+key%3*49,block.y+48,50,94,-20,-21,40,22);
        g.restore();
      }
      // Give each run one continuous, worn stone top. Recesses sit far
      // enough back that their clothes and the sill overlap at the wrists.
      g.drawImage(trim(),block.x+22+(key%3)*48,block.y+46,49,91,x,top,40,40+(y-top));
      if(!up){
        g.drawImage(stone,119+key%5*132,125+key%4*143,141,107,x,top,40,38);
      }
      g.fillStyle=alcove?'#05070be0':'#080f1a74';g.fillRect(x,top,40,40+(y-top));
      if(alcove){
        const h=47+Math.round(15*rng(key+5));
        choir.push({x:x+20,y:y+25-h,h,key});
        const shade=g.createRadialGradient(x+20,y+22-h/2,6,x+20,y+22-h/2,36);
        shade.addColorStop(0,'#090b0d');shade.addColorStop(1,'#090b0d00');
        g.fillStyle=shade;g.fillRect(x-16,y-46,72,78);
      }else if(segment){
        const [length,at,slot]=segment;
        g.drawImage(stone,key%2&&length===1?1:1096,slot*266+at*266/length,100,266/length,x,y-.33,40,40.6);
        g.fillStyle='#69798922';g.fillRect(x,y,40,40);
      }else if(crown){
        g.drawImage(veils,(key%12)*cell,cell,cell,cell,x-6,y-14,52,42);
      }else{
        // The spine of a long wall lies in the direction of the passage.
        const rise=!horiz;
        g.save();g.translate(x+20,y+18);
        if(rise)g.rotate(Math.PI/2);
        g.drawImage(stone,118+key%4*246,key%2?3:696,224,101,-20,-19,40,39);
        g.fillStyle='#08131d5e';g.fillRect(-20,-19,40,39);g.restore();
      }
      if(!up&&!alcove&&!crown){
        g.drawImage(trim(),block.x+22+key%2*45,block.y+44,93,13,x-1,top,42,9);
      }
      for(const dx of [0,34]){
        if(dx?right:left)continue;
        g.drawImage(trim(),gate.x+(dx?110:70),gate.y+69,10,84,x+dx-1,top,8,y+40-top);
        g.fillStyle='#0e182177';g.fillRect(x+dx-1,top,8,y+40-top);
      }
      // Clusters of black ribs anchor the corners to the masonry.
      if(!up&&(!left||!right)){
        for(const side of [-1,1]){
          if(side<0?left:right)continue;
          g.save();g.translate(x+20+side*17,y+18);g.scale(-side,1);
          g.drawImage(trim(),gate.x+58,gate.y+23,18,117,-6,-41,12,61);
          g.restore();
        }
      }
      const base=down?3:thick;
      g.drawImage(trim(),block.x+23+key%3*45,block.y+126,51,21,x,y+40-base,40,base);
      const cool=g.createLinearGradient(x,y+40-base,x,y+40);
      cool.addColorStop(0,'#18202b40');cool.addColorStop(.64,'#090f1880');cool.addColorStop(1,'#020812ba');
      g.fillStyle=cool;g.fillRect(x,y+40-base,40,base);
      if(!down){
        g.drawImage(stone,111+(key%4)*238,key%2?22:718,226,56,x,y+40-base,40,base);
        g.fillStyle='#090c12aa';g.fillRect(x,y+41-base,40,base-2);
        g.fillStyle='#adb8bf81';g.fillRect(x,y+40-base,40,.85);
        g.fillStyle='#040610df';g.fillRect(x,y+39,40,1.1);
        g.fillStyle='#c3d9db66';g.fillRect(x+2,y+40,25+rng(key)*11,.73);
        for(let j=0;j<14;j++){
          const dx=rng(key+j*7)*38;
          g.fillStyle=j%2?'#7b949966':'#01040bae';
          g.fillRect(x+dx,y+40+rng(key+j*16)*4,1+rng(key+j*13)*5,.45+rng(key-j)*.73);
        }
      }
    }
    g.restore();
  }
  // The wall has a fixed elevation. Compose the trim and all the busts
  // once, then replace it only when a face crosses into the next view.
  function mourners(player){
    const {width,height}=ctx.canvas;
    if(!frieze || frieze.width!==width) {
      frieze=createCanvas(width,height);
      painted=null;
    }
    let dirty=painted!==settings.subdued;
    for(const m of choir){
      const facing=Math.atan2(player.x-m.x,Math.abs(player.y-m.y)+70);
      const frame=settings.reduced||settings.subdued?6:Math.round(clamp(.5-facing*.35)*12);
      if(frame!==m.frame){m.frame=frame;dirty=true}
    }
    if(dirty){
      painted=settings.subdued;
      const g=frieze.getContext('2d');
      g.setTransform(width/960,0,0,height/640,0,0);
      g.clearRect(0,0,960,640);
      for(const {x,y,h,key,frame} of choir){
        g.globalAlpha=settings.subdued?.35:.77;
        g.drawImage(veils,cell*frame,0,cell,cell,x-h*.43,y,h*.86,h);
        g.globalAlpha=.78;
        g.drawImage(trim(),block.x+24+key%3*41,block.y+128,51,12,x-20,y+h-3,40,5);
        if(key%4!==0){
          g.globalAlpha=.66;
          g.drawImage(trim(),gate.x+67,gate.y+67,14,78,x-19,y+h-14,6,23);
          if(key%3)g.drawImage(trim(),gate.x+105,gate.y+64,13,72,x+13,y+h-11,6,19);
        }
      }
    }
    ctx.drawImage(frieze,0,0,960,640);
  }
  // Project a real pose into the water, in a handful of diminishing strips.
  // The brightest part of the silver reflection touches the sole. Draw this
  // pass below telegraphs, barriers and the actual bodies.
  function reflection(sprite,x,y,size,flip,time,weight){
    if(!sprite?.sheet)return;
    const w=sprite.width,rows=size>92?9:5,dy=size*.56/rows,step=.78*w/rows;
    ctx.save();ctx.translate(x,y);ctx.scale(flip,1);
    for(let j=0;j<rows;j++){
      const q=j/rows, bend=Math.sin(time*2.05+y*.23-j*4)*(.43+q*2.9);
      ctx.globalAlpha=weight*(1-q)**1.28;
      ctx.drawImage(sprite.sheet,sprite.x,sprite.y+.89*w-step*(j+1),w,step,
        -size/2+bend,j*dy,size,dy+.2);
    }
    ctx.globalAlpha=.41*weight;
    ctx.strokeStyle='#d0dee1';ctx.lineWidth=.82;
    ctx.beginPath();ctx.ellipse(0,0,size*.31,size*.053,0,.21,2.94);ctx.stroke();
    ctx.restore();
  }
  function surface(run,time,scaleOf,piece){
    const now=settings.reduced?0:time;
    mourners(run.player);
    for(const t of run.towers){
      const tower=piece(t.type,t.tollAnim);
      reflection(tower,t.x,t.y+21,79+43*(tower.open||0),1,now,.44);
    }
    for(const e of run.enemies) {
      if(e.dead||e.hiddenNow||e.phaseT>0)continue;
      const frame=last.get(e)||art(e.type,e.animT*1.94+e.wob,0)||piece(e.type);
      const sign=e.boss||e.type==='cultist'?1:(e.chargeT>0?Math.cos(e.lane):run.player.x-e.x)<0?-1:1;
      reflection(frame,e.x,e.y+e.r*1.18,scaleOf(e),sign,now,e.boss?.58:.41);
    }
  }
  // Keep quiet masks unlit. A single vertical splinter replaces a pair of
  // dots. Only pulse for a cue that already exists in the original fight.
  function signal(sprite,size,bright,twitch,tint){
    if(!sprite?.marks||(!tint&&!bright&&!twitch))return;
    const [u,v]=sprite.marks,x=u*size/sprite.width,y=v*size/sprite.width;
    const color=tint||'#ff693f';
    glow(x,y,bright?14:9,color+(bright?'a5':'61'));
    ctx.fillStyle=color;
    ctx.beginPath();ctx.moveTo(x,y-4);ctx.lineTo(x+1.65,y);ctx.lineTo(x,y+4.5);ctx.lineTo(x-1.55,y);ctx.fill();
    if(bright) {
      ctx.fillStyle='#fff0c3';ctx.fillRect(x-.75,y-2,1.5,4);
      ctx.fillStyle=color+'95';ctx.fillRect(x-5,y-.55,10,1.1);
    }
  }
  return {art,arch,perch,apparition,floor,masonry,surface,signal,reflect:(e,frame)=>last.set(e,frame)};
}

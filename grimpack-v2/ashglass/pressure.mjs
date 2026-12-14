// Ashglass combat. All positions are in the game's 960 × 640
// world. A cue can change the paint and sound, never the state that sent it.
const tau = Math.PI * 2;
const clamp = n => Math.max(0, Math.min(1, n));
const ease = n => 1 - (1 - clamp(n)) ** 3;
const smooth = n => { n = clamp(n); return n * n * (3 - 2 * n); };
const sine = (i, seed) => .5 + .5 * Math.sin(i * 53.123 + seed * 39.34 + Math.cos(i * 3.2) * 9);

export function cutPoint(h, p) {
  // Follow the dash through the painted capsule if it crosses the seam.
  // Parallel dashes and bells sever it at the nearest point instead.
  const x=p.x-h.x, y=p.y-h.y;
  const angle=h.dx*p.dashDy-h.dy*p.dashDx;
  const crossing=(x*h.dy-y*h.dx)/angle;
  const travel=p.dashT>0 && Math.abs(angle)>.12 && crossing>0 && crossing<96 ? crossing : 0;
  const along=travel ? travel*(p.dashDx*h.dx+p.dashDy*h.dy) : 0;
  return Math.max(0,Math.min(h.length,x*h.dx+y*h.dy+along));
}

export function createPressure(ctx, sheet, waves, {drawSpr, glow, volume, surface}) {
  const cell = sheet?.naturalWidth / 12;
  const cells = sheet?Array.from({length:60}, (_, i) => ({sheet, width:cell, x:cell*(i%12), y:cell*Math.floor(i/12)})):[];
  const frame = (row, t) => cells[row*12 + Math.round(clamp(t)*11)];
  const shroud = cells[58], tongue = cells[59];
  const ripples=new Map();
  let marks = [];
  function reset() { marks = []; }
  function cue(d, run) {
    function leave(ttl, props) {
      const m = {...d, ttl, t:0, ...props};
      if (marks.length >= 40) marks.splice(Math.max(0, marks.findIndex(i => i.name === 'impact')), 1);
      marks.push(m);
      return m;
    }
    switch (d.name) {
      case 'cut':
        // The bright break is at contact, separate from the wake in the
        // enamel. Keep the upper part of the figure clear of the stroke.
        if(!volume)return false;
        leave(.164);
        return true;
      case 'knell':
        leave(1);
        return true;
      case 'answer':
        if (!d.empty) leave(.86);
        return true;
      case 'counter':
        return d.kind === 'hand';
      case 'sever':
        leave(.96, {point:cutPoint(d.hand, run?.player || d), dx:run?.player?.dashT>0?run.player.dashDx:0, dy:run?.player?.dashT>0?run.player.dashDy:0});
        return true;
      case 'volley':
        if (d.type === 'vesper') leave(.42);
        return false;
      case 'kill':
        return d.type === 'vesper';
      case 'impact':
        if (d.crit || d.type === 'return') return false;
        leave(.154);
        return true;
      default: return false;
    }
  }
  function tick(dt) {
    marks = marks.filter(m => (m.t += dt) < m.ttl);
  }
  function vesper(e, size) {
    if (!e.volley) return;
    const k = smooth(1-e.tollCd/e.tollWind);
    glow(0, 0, size*.6, '#07090eee');
    drawSpr(shroud, 0, -size*.04, size*.85, {alpha:k*.87, flash:.31});
    return frame(3, k);
  }

  // Frames 0–9 follow individual game ticks. The slower return runs at 25 fps.
  function water(radius, t, opacity, turn=0, ratio=1) {
    if (opacity < .008 || t>1) return;
    const i=Math.min(29,Math.round(t<1/6?t*60:10+(t-1/6)*25));
    const width=384*radius/166;
    // Only a 384 px patch belongs in the combat pass. Reusing a small set
    // of patches also lets concurrent answer rings share the same frame.
    let image=ripples.get(i);
    if(!image){
      image=surface(384);
      image.getContext('2d').drawImage(waves,i%6*384,Math.floor(i/6)*384,384,384,0,0,384,384);
      if(ripples.size>=12)ripples.delete(ripples.keys().next().value);
      ripples.set(i,image);
    }
    ctx.save();ctx.globalAlpha=opacity;ctx.scale(1,ratio);ctx.rotate(turn);
    ctx.drawImage(image,-width/2,-width/2,width,width);
    ctx.restore();
  }
  // The chips fly on short arcs, then fall back inside their own stain.
  function spray(count, t, seed, size, span=tau, a0=0, weight=1) {
    if (t>=1) return;
    ctx.save();
    const v=1-t;
    for(let i=0;i<count;i++){
      const q=sine(i,seed), tilt=sine(i,seed+4), a=a0 + ((i+q)/count-.5)*span;
      const d=(.4+tilt*.6)*size*(.39+.61*ease(t));
      const x=Math.cos(a)*d, y=Math.sin(a)*d-4*t*v*size*.16;
      const length=(.012+.101*q)*size*v, dx=Math.cos(a)*length, dy=Math.sin(a)*length;
      ctx.globalAlpha=Math.min(1,v*2.7)*weight;
      ctx.beginPath();ctx.moveTo(x-dx,y-dy);
      ctx.lineTo(x-dy*.11,y+dx*.11);ctx.lineTo(x+dx*.4,y+dy*.4);
      ctx.lineTo(x+dy*.12,y-dx*.12);ctx.closePath();
      ctx.lineWidth=1.05;ctx.strokeStyle='#030609';ctx.stroke();
      ctx.fillStyle=['#938679','#eee8d2','#26232a','#7c888e','#c4d0ce'][i%5];ctx.fill();
    }
    ctx.restore();
  }
  function flood(m) {
    const t=m.t;
    const strength=1-smooth((t-.14)/.92);
    water(m.radius,t,strength);
    spray(53,t/.39,4,m.radius*.91,tau,0,.8);
    // This is the limit of the immediate shove and missile clear.
    // The inner edge races out to meet it and dies back into the water.
    if(t>.39)return;
    ctx.save();
    for(let i=0;i<2;i++){
      const r=m.radius*(i?ease(t/.18):1);
      ctx.globalAlpha=(i?.83:.66)*(1-smooth((t-(i?.08:.12))/(i?.16:.27)));
      ctx.beginPath();ctx.arc(0,0,r,0,tau);
      ctx.lineWidth=i?2.5:4.2;ctx.strokeStyle='#100c16';ctx.stroke();
      ctx.lineWidth=i?1.14:1.65;ctx.strokeStyle=i?'#f9e2b8':'#c59057';ctx.stroke();
    }
    ctx.restore();
  }
  function answer(m) {
    const t=m.t, n=m.n;
    water(GRIM.KNELL.echoRadius,t*1.12,1-smooth((t-.23)/.6),n);
    if (t<.46) spray(13+7*n,t/.46,n,60+n*9);
  }
  function answerLine(m) {
    const age=m.t/.19;
    if(age>=1)return;
    const {fromX:x,fromY:y}=m;
    if(Math.hypot(m.x-x,m.y-y)<25)return;
    const g=ctx.createLinearGradient(x,y,m.x,m.y);
    g.addColorStop(0,'#cf653100');g.addColorStop(age*.65+.16,'#eb9e5c');
    g.addColorStop(1,'#fff5ce');
    ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(m.x,m.y);
    ctx.globalAlpha=1-smooth(age);
    ctx.lineWidth=4*(1-age)+.6;ctx.strokeStyle=g;ctx.stroke();
    ctx.globalAlpha=1;
  }
  function stroke(m) {
    // The iron is already down on the hit tick. Only its recoil is shown.
    const t=m.t, k=clamp(t/.36), n=m.n;
    if (k>=1) return;
    ctx.save();
    const y=-12-65*k*k;
    ctx.globalAlpha=1-smooth((k-.45)/.55);
    glow(0,-10,67,'#e6d1b5a1');
    const strand=ctx.createLinearGradient(0,y-190,0,y);
    strand.addColorStop(0,'#f5e7d100');strand.addColorStop(.54,'#e4deccd2');strand.addColorStop(1,'#fff6dc');
    const veil=ctx.createLinearGradient(0,y-192,0,0);
    veil.addColorStop(0,'#0b0a0f00');veil.addColorStop(.72,'#08070be8');veil.addColorStop(1,'#151118fd');
    ctx.fillStyle=veil;
    ctx.beginPath();ctx.moveTo(-6-n*3,y-192);ctx.lineTo(-8,y);ctx.lineTo(6,y);ctx.lineTo(5+n*4,y-192);ctx.fill();
    for (let i=0;i<3;i++){
      const x=(i-1)*5;
      ctx.beginPath();ctx.moveTo(x,y-193+i*12);ctx.lineTo(x+Math.sin(t*10+i)*2,y-84);ctx.lineTo(x*.4,y+9);
      ctx.strokeStyle=strand;ctx.lineWidth=i===1?4.3-k*2:1.5;ctx.stroke();
    }
    drawSpr(volume?.('tongue',t)||tongue,0,y-36,120+n*8,{alpha:1-k*.24,flash:.43*(1-k)});
    ctx.restore();
  }
  function tear(m) {
    const {hand:h,t,point}=m, l=h.length;
    const v=1-smooth((t-.068)/.87), bend=ease(t/.16);
    ctx.translate(h.x,h.y);ctx.rotate(Math.atan2(h.dy,h.dx));
    // Two frayed edges open away from the contact point. The last bright
    // thread pulls toward the gate long after the hand has left.
    ctx.globalAlpha=v;
    const gap=15+38*bend;
    for (let half of [-1,1]) {
      const base=half===1?l:0;
      const edge=Math.max(0,Math.min(l,point+gap*half));
      if (Math.abs(edge-base)<2) continue;
      const n=Math.ceil(Math.abs(edge-base)/4);
      for (const side of [-1,1]){
        ctx.beginPath();ctx.moveTo(base,0);
        for(let i=0;i<=n;i++){
          const a=i/n, x=base+(edge-base)*a, open=a**3;
          const width=(5+open*24)*(1-bend*.56)+(sine(i,side)-.3)*(3+open*14);
          ctx.lineTo(x-side*open*5,side*width+Math.sin(i*.32)*1.7);
        }
        ctx.lineTo(edge,0);ctx.fillStyle='#04050a';ctx.fill();
        ctx.lineWidth=3.5;ctx.strokeStyle='#240d13';ctx.stroke();
        ctx.lineWidth=1.35;ctx.strokeStyle=side>0?'#bac4bc':'#945b49';ctx.stroke();
      }
      for(let i=0;i<11;i++){
        const length=(sine(i,32)*.9+.18)*gap;
        ctx.beginPath();
        ctx.moveTo(edge+half*14,(i-5)*2.3);
        ctx.quadraticCurveTo(edge,(i-5)*(6-bend*3)*v,edge-half*length,Math.sin(i+half)*i);
        ctx.lineWidth=.74+1.3*(1-bend);ctx.strokeStyle=i%3?'#77362e':'#d7c5aa';ctx.stroke();
      }
    }
    ctx.globalAlpha=1;
    ctx.translate(point,0);ctx.rotate(-Math.atan2(h.dy,h.dx));
    spray(21,t/.32,29,85);
    if(t>=.39)return;
    // This is a mark in the floor. No turquoise survives the counter window.
    ctx.rotate(m.dx||m.dy?Math.atan2(m.dy,m.dx):.93);
    const k=clamp(t/.39);
    ctx.globalAlpha=1-k;
    const a=102+ease(t/.12)*22;
    ctx.beginPath();ctx.moveTo(-a,-1);ctx.lineTo(2,-9*(1-k));
    ctx.lineTo(a,0);ctx.lineTo(-3,8*(1-k));ctx.closePath();
    ctx.lineWidth=3.1;ctx.strokeStyle='#10060a';ctx.stroke();
    ctx.fillStyle='#eee6d7';ctx.fill();
    ctx.fillStyle='#8e3c2c';ctx.fillRect(-a*.52,-1,a*1.46,1.9);
  }
  function breath(e) {
    const k=smooth(1-e.tollCd/e.tollWind);
    glow(e.x,e.y,241,'#060610df');
    ctx.save();ctx.translate(e.x,e.y);
    water(173-91*k,.23,.54+.38*k,9,.89);
    // The unlocked paths between shots must stay dark. Pull thin seams
    // only down the *actual* launch angles. Leave the arrowheads intact.
    for(const a of e.volley){
      ctx.save();ctx.rotate(a);
      const r=187-123*k;
      ctx.beginPath();ctx.moveTo(31,0);ctx.lineTo(r,-4-k*2);
      ctx.lineTo(214,0);ctx.lineTo(r,4+k*2);ctx.closePath();
      ctx.fillStyle='#050610c7';ctx.fill();
      ctx.strokeStyle='#bb6b68a8';ctx.lineWidth=1;ctx.stroke();
      ctx.beginPath();ctx.moveTo(r-16,0);ctx.lineTo(r,3);ctx.lineTo(r+19,0);ctx.lineTo(r,-3);
      ctx.fillStyle='#ca8473';ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
  function floor(run) {
    if (run.phase!=='wave') return;
    // Quiet the warm masonry underneath the actors. Warning paths, hit
    // points, damage labels and both kinds of projectiles are painted later.
    ctx.save();ctx.fillStyle='#08142534';ctx.fillRect(0,0,960,640);
    for(const m of marks) {
      if (m.name==='impact'||m.name==='cut')continue;
      ctx.save();
      if(m.name==='sever')tear(m);
      else {
        if(m.name==='answer')answerLine(m);
        ctx.translate(m.x,m.y);
        if(m.name==='knell')flood(m);
        if(m.name==='answer')answer(m);
        if(m.name==='volley')water(153,m.t,.94*(1-smooth(m.t/.42)),5);
      }
      ctx.restore();
    }
    const e=run.boss;
    if(e?.type==='vesper' && !e.dead && e.volley)breath(e);
    ctx.restore();
  }
  function contact() {
    for (const m of marks) {
      if(m.name==='cut'){
        ctx.save();ctx.translate(m.x,m.y);ctx.rotate(Math.atan2(m.dy,m.dx));
        const k=m.t/m.ttl;
        ctx.globalAlpha=1-k*k;
        glow(0,0,48,m.winter?'#b1d6ffbc':'#c68f70af');
        spray(12,k,17,48,2.9,-1.45,.64);
        ctx.beginPath();ctx.moveTo(-39+28*k,0);ctx.lineTo(6,-2);ctx.lineTo(44+13*k,0);ctx.lineTo(4,2);
        ctx.closePath();ctx.fillStyle=m.winter?'#c9ebff':'#f6e3c7';ctx.fill();
        ctx.restore();
      }
      if (m.name==='impact') {
        ctx.save();ctx.translate(m.x,m.y);ctx.rotate(m.angle);
        const k=m.t/m.ttl;
        ctx.globalAlpha=1-k;
        ctx.strokeStyle='#060709';ctx.lineWidth=3;
        ctx.beginPath();ctx.moveTo(-9+k*15,0);ctx.lineTo(13+k*11,0);
        ctx.moveTo(1,0);ctx.lineTo(7+k*7,-5);ctx.stroke();
        ctx.strokeStyle=m.type==='frost'?'#aae2fc':'#e2d5bb';ctx.lineWidth=1.4;ctx.stroke();
        ctx.restore();
      }
      if(m.name==='answer'){
        ctx.save();ctx.translate(m.x,m.y);stroke(m);ctx.restore();
      }
    }
  }
  function fall(d,size) {
    // Release each actual 12-layer group from the hem upwards. The head
    // hangs through the collapse. No hit stop, and no replacement hitbox.
    const {x,y,t}=d;
    const recoil=ease(t/.16);
    ctx.save();ctx.translate(x,y-size*.1);
    water(135,t*.72,1,7,.63);
    spray(45,t/.58,73,113);
    glow(0,-33,size*1.18,'#060a10ec');
    const inner=smooth(t/.13)*(1-smooth((t-.68)/.67));
    drawSpr(volume?.('witness')||shroud,0,-3-24*recoil,size*1.02,{alpha:inner*.92});
    for (let i=0;i<10;i++) {
      const last=i>=8, delay=last ? .89 : i*.038;
      const age=clamp((t-delay)/.39), side=i%2?1:-1;
      const drop=(last ? .69 : .07+i*.071)*size;
      const x=side*(last?0:1)*size*(.21+sine(i,43)*.28)*ease(age);
      const y=age*age*drop-Math.sin(age*Math.PI)*size*(last?.018:.16);
      const spin=last?age*.59:side*age*(.5+sine(i,22)*1.24);
      // Rotate around the fragment's own center rather than the sprite origin.
      const pivot=(last ? -4 : 4.5-i)*.071*size;
      ctx.save();ctx.translate(x,y+pivot-(last?23*recoil*(1-age):0));ctx.rotate(spin);
      if(last)ctx.scale(1+recoil*.49,1+recoil*.49);
      drawSpr(volume?.('fall',age,0,i)||cells[48+i],0,-pivot,size,{alpha:1-smooth((t-1.22)/.28),flash:.67*(1-ease(t/.126))});
      ctx.restore();
    }
    ctx.restore();
  }
  return {reset, cue, tick, floor, contact, vesper, fall};
}

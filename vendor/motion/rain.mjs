// The last train across the harbour. Paint the skyline once, then sample it in
// narrow strips for the water. On a photo only the rain and splashes remain.
export function makeRain(width, height, { density, random, overlay }) {
  const scale = Math.min(width, height)/720, w = width/scale, h = height/scale;
  const shore = Math.round(.645*height), y0 = shore/scale, tide = h - y0;
  const turn = Math.PI*2, { sin, cos } = Math;
  const rand = (a,b) => a + random()*(b-a);
  const neon = ["#39ecff", "#ff467f", "#ffb662", "#9a96ff"];
  const tower = w*rand(.55,.64);
  const bridge = y0-43;
  const skyline = overlay ? null : new OffscreenCanvas(width, shore);
  const reflections = [];
  function halo(g, x, y, rx, ry, color, strength) {
    g.save();
    g.translate(x,y); g.scale(rx,ry);
    g.globalCompositeOperation = "lighter";
    g.globalAlpha = strength;
    const glow = g.createRadialGradient(0,0,0,0,0,1);
    glow.addColorStop(0,color); glow.addColorStop(.34,color+"70"); glow.addColorStop(1,color+"00");
    g.fillStyle = glow; g.fillRect(-1,-1,2,2);
    g.restore();
  }
  function skylineAtDusk(g) {
    g.scale(scale,scale);
    const night = g.createLinearGradient(0,0,0,y0);
    night.addColorStop(0,"#070c23"); night.addColorStop(.38,"#243463");
    night.addColorStop(.74,"#b95687"); night.addColorStop(1,"#ff9279");
    g.fillStyle = night; g.fillRect(0,0,w,y0);
    halo(g, .35*w, .56*y0, .55*w, .57*y0,"#2886c8",.57);
    for(let i=0;i<68;i++) {
      const x=rand(0,w), y=rand(0,.65*y0);
      halo(g, x, y, rand(80,320), rand(6,52), x<tower?"#476ed3":"#f57e9d",rand(.01,.07));
    }
    // Rows of offices recede into the mist. The brightest signs leave a
    // longer coloured track than the windows below them.
    function block(x, roof, b, depth) {
      const face = ["#635688","#343664","#181d43","#080f27"][depth];
      const pitch = [3,5,7,10][depth];
      const tint = random()<.55 ? "#89e4ff" : "#ffb294";
      const shade = x<w*.5 ? x : x+b*.69;
      g.fillStyle = face; g.fillRect(x,roof,b,y0-roof);
      g.fillRect(x+b*.14,roof-6,b*.55,8);
      for(let j=0;j<5;j++) {
        const length = rand(2,38);
        g.fillRect(x+random()*b,roof-length,rand(.6,2),length+2);
      }
      g.fillStyle = "#01072466"; g.fillRect(shade,roof,b*.31,y0-roof);
      if(depth>0 && roof<y0*.48){
        g.fillStyle="#ff7086"; g.fillRect(x+b*.5,roof-7,2,2);
        halo(g,x+b*.5,roof-6,8,8,"#ff2545",.6);
      }
      g.fillStyle = tint;
      for(let y=roof+pitch;y<y0;y+=pitch){
        const lit = rand(.02,.78);
        for(let dx=pitch*.5;dx<b-pitch*.6;dx+=pitch*.8){
          if(random()>lit) continue;
          g.globalAlpha = rand(.12,.88)*(.23+depth*.21);
          g.fillRect(x+dx,y,pitch*.48,pitch*rand(.08,.48));
        }
      }
      g.globalAlpha = 1;
      if(depth<2 || random()<.46) return;
      const color = neon[Math.floor(random()*neon.length)], dx=x+(x<w*.5?b-5:5);
      g.fillStyle=color;
      g.fillRect(dx,roof+2,1.6,Math.min(b*2,y0-roof-5));
      g.fillRect(x+4,roof+2,b-8,1.2);
      halo(g,dx,roof+b,10,b*2,color,.41);
      reflections.push({x:dx,color});
    }
    for (let layer=0; layer<3; layer++) {
      for (let x=-30;x<w;) {
        const b=rand(14,37)*(layer+1);
        const side=Math.abs(x/w-.49)*2;
        block(x, bridge-y0*(rand(.12,.42)+side**2*.41-layer*.066), b,layer);
        x+=b*rand(.78,1);
      }
      halo(g,w*.48,bridge,w*.58,y0*.38,"#d563af",.35);
    }
    // Lattice transmitter, two observation decks, flashing beacon.
    const peak = y0*.1, span=bridge-peak;
    g.save(); g.translate(tower,peak); g.scale(1,span/360);
    for(let i=0;i<90;i+=5) {
      g.fillStyle = i%15===0 ? "#fd4360" : "#ffeddb";
      const radius = 1 + i/40;
      g.fillRect(-radius,i,radius*2,5);
    }
    const spanAt = y => 3+33*((y-90)/270)**2;
    for(let top=90; top<360; top+=15) {
      const r=spanAt(top), end=spanAt(top+15);
      g.lineWidth=1.6;
      g.strokeStyle=top%45 ? "#ff935a" : "#ffdfae";
      g.beginPath(); g.moveTo(-r,top); g.lineTo(r,top);
      for(const side of [-1,1]) {
        g.moveTo(side*end,top+15); g.lineTo(side*r,top); g.lineTo(0,top+15);
        g.moveTo(0,top); g.lineTo(side*end,top+15);
      }
      g.stroke();
    }
    for (const [top,r] of [[92,10],[196,20]]) {
      g.fillStyle="#0f1639"; g.fillRect(-r,top,r*2,13);
      g.fillStyle="#ffdb9d"; g.fillRect(-r,top+1,r*2,2);
      g.fillStyle="#ff4060"; g.fillRect(-r,top+10,r*2,3);
      halo(g,0,top+6,82,19,"#fa3256",.75);
    }
    halo(g,0,210,74,204,"#ff4273",.41);
    g.restore();
    reflections.push({x:tower,color:neon[1]});
    // Near buildings frame the gap for the train.
    for(const side of [-1,1]){
      for(let d=0;d<3;d++){
        const b=w*(.09+d*.015);
        const x=side===-1 ? .18*w-d*.115*w:w*.82-b+d*.115*w;
        const roof=y0*(.56-d*.244+rand(-.064,.05));
        block(x,roof,b,3);
        const dx=x+(side===-1?b-18:18), top=roof+rand(20,55), color=side===-1?neon[0]:neon[1];
        g.strokeStyle=color; g.lineWidth=2;
        if(d===0) {
          // A crescent or a sun glows in a circular lightbox.
          g.fillStyle="#101330"; g.beginPath(); g.arc(dx,top+30,24,0,turn); g.fill(); g.stroke();
          g.fillStyle=color; g.beginPath(); g.arc(dx,top+30,15,0,turn); g.fill();
          g.fillStyle="#101330";
          if(side<0){ g.beginPath(); g.arc(dx+5,top+26,13,0,turn); g.fill(); }
          else for(let row=0;row<5;row++) g.fillRect(dx-16,top+31+row*3,32,1);
        } else if(d===1) {
          g.fillStyle="#071124"; g.fillRect(dx-15,top-5,30,113);
          g.strokeRect(dx-12,top,24,104);
          for(let i=0;i<4;i++){
            const y=top+15+i*24;
            g.beginPath();
            if(side<0) g.arc(dx,y,6,0,turn);
            else { g.moveTo(dx,y-8); g.lineTo(dx-7,y); g.lineTo(dx,y+8); g.lineTo(dx+7,y); g.closePath(); }
            g.stroke();
          }
        } else {
          g.fillStyle=color;
          for(let i=0;i<3;i++) g.fillRect(dx-6+i*6,top,2,100-i*16);
        }
        halo(g,dx,top+42,45,87,color,.58);
        halo(g,dx,top+46,100,175,color,.22);
        reflections.push({x:dx,color});
      }
    }
    // Embankment, warm shop fronts and steel viaduct.
    g.fillStyle="#0a0c26";
    g.fillRect(0,bridge,w,9); g.fillRect(0,y0-12,w,12);
    for(let x=0;x<w;x+=83) {
      g.fillRect(x,bridge+6,10,40); g.fillRect(x-6,bridge+8,22,5);
    }
    for(let x=0;x<w;){
      const color=random()<.6?"#ffb36c":"#72c8ff";
      const b=rand(8,55);
      g.fillStyle=color; g.fillRect(x,y0-14,b,2);
      for(let i=x;i<x+b-4;i+=5) g.fillRect(i,y0-11,3,rand(1,7));
      halo(g,x+b/2,y0-12,b*1.3,25,color,.42);
      x+=b+rand(5,35);
    }
    for(const side of [-1,1]) {
      g.save(); if(side>0){g.translate(w,0);g.scale(-1,1)}
      // Covered platforms hide the train as it enters and exits the frame.
      g.fillStyle="#080e25"; g.fillRect(0,bridge-25,.12*w,25);
      g.fillStyle="#477097"; g.fillRect(0,bridge-25,.12*w,1);
      for(let x=0;x<.12*w-10;x+=12) {
        g.fillStyle=x%36 ? "#906793" : "#ffd888";
        g.fillRect(x,bridge-15,8,6);
      }
      for(let i=0;i<4;i++) {
        const x=20+i*49, base=y0-i*3;
        g.fillStyle="#060e20"; g.fillRect(x,base-64,4,64); g.fillRect(x,base-64,22,2);
        g.fillStyle="#fff0c0"; g.fillRect(x+14,base-62,9,4);
        halo(g,x+19,base-60,25,25,"#ffac4d",.69);
      }
      g.restore();
    }
  }
  // Each drop traverses an integer number of paths, ending in a ripple.
  // A perspective projection puts the fastest, longest streaks nearest us.
  const rain = Array.from({length:4},(_,i)=> {
    const depth = (.5+i)/4, n=Math.round((420-85*i)*w*h/(1280*720));
    return Array.from({length:Math.round(n*1.7)},()=>({
      x:rand(-.21,1.21)*w, end:y0+tide*(i===3?rand(.52,1.1):random()**3*.94),
      offset:random(), laps:Math.floor(rand(3,6)+depth*6),
      length:rand(6,13)+depth**2*rand(10,38), slant:rand(.14,.21)
    })).slice(0,Math.round(n*density));
  });
  if(skyline) skylineAtDusk(skyline.getContext("2d"));
// Draw moving reflections with smooth spatial ripples and finer glints.
  const ripples = Array.from({length:skyline?Math.round(tide*3):0},()=>({
    x:random()*w, z:random(), spin:random()*turn, width:rand(3,33)
  }));
  const gleams = reflections.flatMap(({x,color})=>Array.from({length:34},()=>({
    x, color, z:random(), offset:rand(-1,1), size:rand(2,16), start:random()*turn
  })));
  function harbour(g, phase) {
    const a = turn*phase, trainX = phase*(w+350)-320;
    g.drawImage(skyline,0,0,w,y0);
    halo(g,tower,y0*.1,21,21,"#ff2845",.42+.37*cos(a*4));
    g.fillStyle="#ff9578"; g.fillRect(tower-1,y0*.1,2,2);
    g.save();
    g.beginPath(); g.rect(w*.12,bridge-36,w*.76,36); g.clip();
    for(let i=0;i<5;i++) {
      const x=trainX+i*58;
      g.fillStyle="#151b3f"; g.fillRect(x,bridge-14,56,14);
      g.fillStyle="#ff9665"; g.fillRect(x,bridge-11,56,1);
      g.fillStyle="#ffebc4";
      for (let k=0;k<7;k++) g.fillRect(x+2+k*7.5,bridge-9,5,5);
      halo(g,x+27,bridge-5,50,15,"#ff993f",.3);
    }
    halo(g,trainX+290,bridge-5,52,27,"#ffbd60",.91);

    g.restore();

    // Each band borrows a row of the city. A small walk along the shore
    // breaks up the long lines while the reflections stay under their signs.
    g.fillStyle="#080d25"; g.fillRect(0,y0,w,h-y0);
    const bands=height-shore;
    for(let j=0;j<bands;j++) {
      const z=j/bands, dx=(4+36*z)*(sin(j*1.84+a)*.42+sin(j*.45+2*a)*.44+sin(j*9.28-2*a)*.55);
      const row=1+Math.floor((z*.86+.06*(1+sin(j*2.8+a)))*shore);
      g.globalAlpha=.77-.54*z;
      g.drawImage(skyline,0,shore-row,width,1,dx-w*.05,y0+j/scale,w*1.1,1.2/scale);
    }
    g.fillStyle="#070f28";
    for(const r of ripples) {
      g.globalAlpha=.38+.33*cos(r.spin+a*3);
      g.fillRect(r.x+8*cos(r.spin+a),y0+r.z*tide,r.width*(.4+r.z),.7+r.z*1.6);
    }
    g.globalCompositeOperation="lighter";
    for(const p of gleams) {
      const x=p.x+(p.offset*16+sin(a*2+p.start)*9)*(.55+p.z);
      const k=.5+.5*sin(a*3+p.start);
      g.globalAlpha=k*(.52-.34*p.z);
      g.fillStyle=p.color;
      g.fillRect(x,y0+tide*p.z**1.9,p.size*(.25+k),.5+k);
    }
    g.globalAlpha=1;
    g.save();
    g.beginPath(); g.rect(w*.12,y0,w*.76,tide); g.clip();
    halo(g,trainX+140,y0+28,170,49,"#ffa965",.25);
    g.fillStyle="#ffdfb4";
    for(let j=0;j<18;j++) {
      const y=5+j*3;
      g.globalAlpha=(.4-.018*j)*(.6+.38*sin(a*4+j*7));
      for(let i=0;i<5;i++)g.fillRect(trainX+i*58+10*cos(y+a),y0+y,22+18*sin(a*2+y+i),1);
    }
    g.restore();
    g.globalCompositeOperation="source-over";
  }

  return (ctx,phase) => {
    ctx.save();
    ctx.scale(scale,scale);
    if(skyline) harbour(ctx,phase);
    for(const [i,layer] of rain.entries()) {
      const wind = .038*sin(phase*turn+i*.15);
      ctx.beginPath();
      for(const drop of layer) {
        const progress = (drop.offset+phase*drop.laps)%1;
        if(progress>=.77) continue;
        const dy=(1-progress/.77)*(drop.end+drop.length);
        const x=drop.x+dy*(drop.slant+wind), y=drop.end-dy, len=Math.min(dy,drop.length);
        ctx.moveTo(x,y);
        ctx.lineTo(x-len*(drop.slant+wind),y+len);
      }
      ctx.lineWidth=.65+.23*i;
      ctx.strokeStyle=overlay?"#79a9db":"#b1deff";
      ctx.globalAlpha=overlay ? .5 : .18+.054*i;
      ctx.stroke();
      ctx.beginPath();
      for(const drop of layer) {
        const age=((drop.offset+phase*drop.laps)%1-.77)/.23;
        if(age<0) continue;
        const r=(2+age*12)*(drop.end-y0)/tide;
        ctx.moveTo(drop.x+r,drop.end);
        ctx.ellipse(drop.x,drop.end,r,r*.24,0,0,turn);
      }
      ctx.strokeStyle=overlay?"#67baff":"#a8e6ff";
      ctx.lineWidth=.72;
      ctx.globalAlpha=overlay ? .62 : .5;
      ctx.stroke();
    }
    ctx.restore();
  };
}

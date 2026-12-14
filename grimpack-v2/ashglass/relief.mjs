// View the cut surfaces directly. The same integer depth test is used when
// baking the game atlas and when dragging the reliquary in the browser.
const rad = Math.PI / 180;
// The vigil and a pose taken from it into the arena share the whole
// projection. Only the square of the finished image shown on screen varies.
export function vigilPose(id,yaw,open,frame=0){
  const hero=id==='knight'||id==='walk', bell=id==='bell';
  return {frame,yaw,open,scale:2*(1-(id==='vesper'?.32:bell?.26:.20)*open),
    pitch:5+open*4,hero,bell};
}
export function readPlates(bytes) {
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  if(view.getUint16(0)!==0x4147 || ![1,3].includes(bytes[2])) throw Error('Unrecognized Ashglass sheet');
  const palette=bytes.subarray(4,112), frames=[];
  let at=112;
  for(let i=0;i<bytes[3];i++){
    const end=at+4+view.getUint32(at,true);
    if(end>bytes.length || end-at===4 || (end-at-4)%5) throw Error('Damaged plate');
    frames.push(bytes.subarray(at+4,end));
    at=end;
  }
  if(at!==bytes.length||frames.length===0) throw Error('Damaged pose count');
  return {palette,frames,factor:bytes[2]===3?2:1};
}

// Local axes follow the GLB. The bell opens along its clapper and four piers.
// A figure instead separates into ten groups of twelve horizontal wafers.
export function transforms(bell, yaw, open, hero) {
  const parts=[];
  for(let i=0;i<(bell?20:10);i++){
    let x=0,y=0,z=0,twist=0;
    if(bell){
      if(i===0) y=-24;
      if(i===1) { y=-21; x=13; }
      if(i===2) { y=-14; x=6; }
      if(i===3) y=22;
      if(i===4) y=23;
      if(i===5) y=30;
      if(i===6||i===7) { z=(i===6?-1:1)*16; y=14; }
      if(i>=8){
        const tier=Math.floor((i-8)/4), corner=i%4;
        z=(corner>=2?1:-1)*[20,29,18][tier];
        x=(corner===0||corner===3?1:-1)*[12,18,17][tier];
        y=[-12,1,17][tier];
      }
    } else {
      // Tilt open like a settling ribcage. The mask is the last piece to fall.
      const h=i-4.5, side=i%2?1:-1;
      y=h*4.6;
      z=side*(12+17*Math.cos(h*.41));
      x=side*(14+7*Math.sin(h*1.1));
      twist=side*(18-2.2*Math.abs(h));
    }
    const a=(yaw+twist*open)*rad,s=Math.sin(a),c=Math.cos(a);
    const facing=x*c-z*s;
    const spread=(i%2?1:-1)*[24,30,39,43,50,52,55,53,37,29][i];
    // Open around the viewer's sightline. A true radial translation alone
    // would send half the plates toward the camera, closing the aperture.
    const shrine=facing+(i===3?-22:i>=8?Math.sign(facing)*10:0);
    const gap=bell?shrine:(hero?spread:spread*1.15)+facing*.19;
    parts.push({s,c,u:gap*open,v:y*open,w:(x*s+z*c)*open});
  }
  return parts;
}

// Pins are measured in the 256-wide fabrication grid, centered on the
// object. A marker follows its original section even as a joint flexes.
export function projectPins(pins,rest,{yaw=0,pitch=0,open=0,scale=1,arrange}){
  const t=transforms(false,yaw,open,false);
  if(arrange)t.forEach(arrange);
  const a=pitch*rad;
  return pins.flatMap(([x,y,z],index)=>{
    const section=Math.max(0,Math.min(9,Math.floor((rest[index][1]+120)/24)));
    const {s,c,u,v,w}=t[section];
    const d=(x*s+z*c)/2+w;
    return [scale*((x*c-z*s)/2+u),scale*(d*Math.sin(a)-(y*.525+v)*Math.cos(a))];
  });
}

export function makeRenderer(size=256, samples=2) {
  const stride=size*samples, n=stride*stride;
  const depths=new Int16Array(n), colors=new Uint8Array(n), group=new Uint8Array(n);
  const single=samples===1;
  const depth=single?depths:new Int16Array(size*size), part=single?group:new Uint8Array(size*size);
  const rgba=new Uint8ClampedArray(size*size*4);
  const full=-32000;
  function render(sheet, {yaw=119, pitch=12, frame=0, open=0, bell=false, hero=false, scale=1, top=120,
      arrange=null,joint=null,iron=null,equipment=null}={}) {
    const pixels=equipment?.coat||sheet.frames[frame%sheet.frames.length], palette=sheet.palette;
    const angle=pitch*rad, sin=Math.sin(angle),cos=Math.cos(angle);
    const factor=sheet.factor||1, mid=factor*64-.5;
    const t=joint ? Array.from({length:120*factor},(_,h)=>joint(Math.floor(h/(12*factor)),(h+.5)/factor))
      : transforms(bell,yaw,open,hero);
    // Optional art-direction pass in model space, before projection and occlusion.
    if (arrange) t.forEach(arrange);
    const k=scale*samples, radius=.64*k/factor;
    // Slightly overlap neighbouring sample footprints. Only the nearer one
    // contributes. This closes subpixel cracks on the far side of the cape.
    const rx=radius*1.14, ry=radius*(1.05*cos+sin*1.2);
    depths.fill(full);
    for(let i=0;i<pixels.length;i+=5){
      const x=(pixels[i]-mid)/factor, y=(pixels[i+1]+.5)/factor, z=(pixels[i+2]-mid)/factor;
      if(y>=top) continue;
      const section=pixels[i+4], {s,c,u,v,w}=t[joint?pixels[i+1]:section];
      const h=(y-60)*1.05+v, d=x*s+z*c+w;
      const px=stride/2+k*(x*c-z*s+u), py=stride/2+k*(d*sin-h*cos);
      const value=Math.round(128*(d*cos+h*sin));
      const x0=Math.max(0,Math.ceil(px-rx-.5)),x1=Math.min(stride-1,Math.floor(px+rx-.5));
      const y0=Math.max(0,Math.ceil(py-ry-.5)),y1=Math.min(stride-1,Math.floor(py+ry-.5));
      for(let y=y0;y<=y1;y++){
        const start=y*stride;
        for(let j=start+x0;j<=start+x1;j++) if(depths[j]<value){
          depths[j]=value;
          colors[j]=pixels[i+3];
          group[j]=section;
        }
      }
    }
    // Jointed equipment shares the body's projection, depth test and ink.
    // It supplies samples in view space before the camera pitches down.
    if(equipment)equipment.stamp((x,h,z,color,part,r)=>{
      const px=stride/2+k*x, py=stride/2+k*(z*sin-h*cos);
      const value=Math.round(128*(z*cos+h*sin));
      const radius=Math.max(.55,k*r);
      const x0=Math.max(0,Math.ceil(px-radius-.5)),x1=Math.min(stride-1,Math.floor(px+radius-.5));
      const y0=Math.max(0,Math.ceil(py-radius-.5)),y1=Math.min(stride-1,Math.floor(py+radius-.5));
      for(let line=y0;line<=y1;line++){
        const start=line*stride;
        for(let j=start+x0;j<=start+x1;j++)if(depths[j]<value){
          depths[j]=value;colors[j]=color;group[j]=part;
        }
      }
    });
    rgba.fill(0);
    if(single){
      // The combat camera has one depth per pixel. Keep its empty outer
      // row for inking but skip an entire downsampling pass.
      depth.fill(full,0,size);depth.fill(full,n-size);
      for(let p=size;p<n;p+=size)depth[p-1]=depth[p]=full;
    }else depth.fill(full);
    if(!single)for(let y=1;y<size-1;y++) for(let x=1;x<size-1;x++){
      const p=y*size+x,o=p*4,s=(y*stride+x)*samples;
      let r=0,g=0,b=0,count=0,d=full;
      for(let j=0;j<samples;j++)for(let l=0;l<samples;l++){
        const a=s+j*stride+l;
        if(depths[a]===full)continue;
        if(depths[a]>d){d=depths[a]; part[p]=group[a];}
        const i=colors[a]*3;
        r+=palette[i];g+=palette[i+1];b+=palette[i+2];count++;
      }
      if(count<samples*samples*.38) continue;
      depth[p]=d;
      rgba[o]=r/count;rgba[o+1]=g/count;rgba[o+2]=b/count;rgba[o+3]=255;
    }
    // Ink the outside and catch the light on the right-hand bevel. The cut
    // faces reveal a hot rim only when the groups actually move apart.
    for (let p=size+1;p<size*(size-1)-1;p++){
      const o=p*4,d=depth[p], a=depth[p-1],b=depth[p+1],c=depth[p-size],e=depth[p+size];
      if(d===full){
        if(Math.max(a,b,c,e)!==full){
          rgba[o]=5;rgba[o+1]=6;rgba[o+2]=8;rgba[o+3]=255;
        }
        continue;
      }
      const light=b===full || c===full;
      const seam=open>0 && (c===full||part[p-size]!==part[p]) && (!bell || d-c>1200);
      const index=colors[p]*3;
      const r=single?palette[index]:rgba[o],g=single?palette[index+1]:rgba[o+1],blue=single?palette[index+2]:rgba[o+2];
      rgba[o+3]=255;
      const bevel=Math.min(1, Math.max(0,(d-Math.min(b,c))/1250));
      const shade=(a>d+1200||e>d+1200) ? .70 : 1;
      if(equipment&&part[p]>=10){
        const kind=part[p], trim=kind===12||kind===13;
        const pulse=kind===14?equipment.flash:0;
        const rim=Math.max(bevel,(d-a)/1900>1?.72:0);
        const edge=rim*(trim?.29:kind===10?.21:.16);
        const q=shade*((trim?1.08:1.12)-.61*edge);
        rgba[o]=r*q+218*edge+151*pulse;
        rgba[o+1]=g*q+211*edge+126*pulse;
        rgba[o+2]=blue*q+196*edge+69*pulse;
        continue;
      }
      if(iron){
        // Raking light picks out the brow and pauldron on the lit side.
        // The dark metal between those planes must stay dark as it turns.
        const high=part[p]>=7, crown=part[p]>=8;
        const left=Math.min(1,Math.max(0,(d-a)/940));
        const edge=Math.min(1,Math.max(0,(d-b)/810));
        const frost=Math.max(edge*iron.cold,left*(1-iron.cold),bevel*.45);
        // A cold rim follows the actual silhouette, even with his back
        // to the camera. Pick out one pauldron against the dark horde.
        const rim=iron.field&&(b===full||a===full||c===full||
          (high&&(depth[p+2]===full||depth[p-2]===full||depth[p-2*size]===full)));
        const silver=Math.max(rim?(high?.94:.67):0,
          frost*(high?.66:.49)*(1+iron.flash*.29)+iron.surge*(light?.67:bevel*.43));
        // Only the three charged joints shine. Broaden the lip enough
        // to survive downsampling to the full-board combat view.
        const band=iron.bands[part[p]];
        const edgeOfCut=band && (seam || part[p-2*size]!==part[p] || part[p-3*size]!==part[p]);
        const hot=edgeOfCut?band*(seam?1.3:.98):0;
        const spark=part[p]===6?iron.flash*bevel*.79:0;
        const fissure=hot+spark+.61*iron.sting*frost;
        const specular=crown?Math.max(0,iron.glance)*.15:0;
        const intensity=shade*((high?1.24:1.19)+specular+iron.surge*.35-silver*.67-fissure*.66);
        const gloss=(r+g+blue)>135?1:.75;
        // Roll the whites into bone instead of losing the slit in a
        // flat white patch as the mask passes the window.
        const peak=r*intensity+183*silver*gloss+222*fissure;
        const tone=peak<194?1:(194+62*(peak-194)/(peak-132))/peak;
        rgba[o]=peak*tone;
        rgba[o+1]=(g*intensity+204*silver*gloss+137*(hot+spark)+17*fissure)*tone;
        rgba[o+2]=(blue*intensity+211*silver*gloss+52*hot+15*fissure)*tone;
        continue;
      }
      const f=seam ? .85*open : light ? .38 : bevel*.13;
      const shine=seam?1:.66+.34*Math.min(1,(r+g+blue)/360);
      const boost=shade*((hero?1.19:1.08)-f*.64);
      rgba[o]=r*boost+(seam?200:197)*f*shine;
      rgba[o+1]=g*boost+(seam?29:209)*f*shine;
      rgba[o+2]=blue*boost+(seam?24:213)*f*shine;
    }
    return rgba;
  }
  return render;
}

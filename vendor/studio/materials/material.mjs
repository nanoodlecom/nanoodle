/** Dependency-free CPU reader for the paired map generator.
 *  Run generate() in a worker for interactive use. Input is packed RGB bytes.
 *  Weights are little-endian float32 with HWIO convolution kernels.
 */
const border=28, schema='pg-materials-v1';
const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x));
const leaky=x=>x>=0?x:x*.15;
const byte=x=>Math.min(255,Math.max(0,Math.floor(x*255+.5)));

function checkShape(spec) {
  const {width:w,z,families:f,stats=0,adapter=0}=spec.config;
  if(!Number.isInteger(adapter)||adapter<0||adapter>128)throw new TypeError("Bad finish width");
  if(![0,16].includes(stats))throw new TypeError("Unsupported context");
  if(!Number.isInteger(w)||w<8||w>64||w%8||z!==8||f!==spec.families.length||f>64)
    throw new RangeError('Unsupported material network shape');
  if(!spec.particles.length||spec.particles.length>65536) throw new RangeError('Unsupported style table');
  if(![1,2,4,8].includes(spec.orientations??1))throw new TypeError('Bad orientation count');
  const n=spec.particles.length;
  const dims={codes:[n,z],context:[n,12]};
  if(spec.shared)dims.shared=[z];
  for(const [layer,ci,co] of [['cond1',12+f+stats+z,4*w+adapter],['cond2',4*w+adapter,6*w+2]]) {
    dims[layer+'.weight']=[ci,co];dims[layer+'.bias']=[co];
  }
  for(const [layer,ci,co] of [['enter',9,w],['local',w,w],['mid1',w,2*w],['mid2',2*w,2*w],
      ['low1',2*w,3*w],['low2',3*w,3*w],['up1',5*w,2*w],['up2',3*w,w],['head',w,3]]) {
    dims[layer+'.weight']=[3,3,ci,co];dims[layer+'.bias']=[co];
  }
  return dims;
}

export function readMaterial(spec,bytes) {
  if(spec.schema!==schema)throw new TypeError('Unknown material weight format');
  const dims=checkShape(spec),data=Object.create(null);
  if(bytes instanceof ArrayBuffer)bytes=new Uint8Array(bytes);
  if(!(bytes instanceof Uint8Array)||bytes.byteLength%4||bytes.byteLength>32*1024*1024)
    throw new TypeError('Expected a float32 byte payload');
  const raw=bytes.byteOffset%4?Uint8Array.from(bytes):bytes;
  const v=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4);
  let offset=0;
  for(const entry of spec.arrays) {
    const name=entry.name,shape=dims[name];
    if(!Object.hasOwn(dims,name)||entry.offset!==offset||
       JSON.stringify(entry.shape)!==JSON.stringify(shape)) throw new RangeError('Bad layer '+name);
    const end=offset+shape.reduce((a,b)=>a*b,1);
    if(end>v.length)throw new RangeError('Truncated material weights');
    data[name]=v.subarray(offset,end);
    offset=end;
    delete dims[name];
  }
  if(Object.keys(dims).length||offset!==v.length||!v.every(Number.isFinite))
    throw new RangeError('Corrupt material weights');
  return {spec,data};
}

export async function verifyMaterial(spec,bytes) {
  const digest=await globalThis.crypto.subtle.digest('SHA-256',bytes);
  const hex=Array.from(new Uint8Array(digest),q=>q.toString(16).padStart(2,'0')).join('');
  if(hex!==spec.sha256)throw new Error('Material checksum mismatch');
  return readMaterial(spec,bytes);
}

// Pass only the bundled conv.wasm or a local build of conv.c. The optional
// kernel exports plain memory and one function, with no imported capabilities.
export async function accelerate(model,kernelBytes) {
  const {instance}=await WebAssembly.instantiate(kernelBytes,{});
  const {memory,conv:kernel}=instance.exports;
  if(typeof kernel!=='function'||!(memory instanceof WebAssembly.Memory))
    throw new TypeError('Missing SIMD convolution kernel');
  function fast(x,f,bias,out,c) {
    // Leave the first two pages untouched for the module stack and globals.
    const a=32768,b=a+x.length,e=b+f.length,g=e+bias.length;
    const needed=Math.ceil((g+out.v.length)/16384)-memory.buffer.byteLength/65536;
    if(needed>0)memory.grow(needed);
    const u=new Float32Array(memory.buffer);
    u.set(x,a);u.set(f,b);u.set(bias,e);
    kernel(4*a,4*b,4*e,4*g,out.w,out.h,c,out.c);
    out.v.set(u.subarray(g,g+out.v.length));
    return out;
  }
  return {...model,fast};
}

function textureSummary(rgb,w,h) {
  const n=w*h, z=new Float64Array(n);
  let sum=0,variance=0;
  for(let i=0;i<n;i++) {
    z[i]=(.2126*rgb[i*3]+.7152*rgb[i*3+1]+.0722*rgb[i*3+2])/255;
    sum+=z[i];
  }
  for(let i=0;i<n;i++) {z[i]-=sum/n;variance+=z[i]*z[i];}
  const scale=Math.sqrt(variance/n)+.003;
  let skew=0,tail=0,pos=0,neg=0;
  for(let i=0;i<n;i++) {
    const q=z[i]/=scale;
    skew+=q*q*q;tail+=q*q*q*q;
    pos+=clamp((q-1.1)*5,0,1);neg+=clamp((-q-1.1)*5,0,1);
  }
  const result=[];
  for(const d of [1,4,16]) {
    let s=0,t=0,moment=0,energy=0;
    for(let y=0,k=0;y<h;y++)for(let x=0;x<w;x++,k++){
      const q=z[k];
      const a=Math.abs(q-z[k+(y>=d?-d:h-d)*w]),b=Math.abs(q-z[k+(x>=d?-d:w-d)]);
      s+=a;t+=b;moment+=q*(a+b)*.5;energy+=.5*(a*a+b*b);
    }
    const m=(s+t)/(2*n), den=m+.0001;
    result.push(2*(m-.7),2*(Math.sqrt(energy/n)/den-1.5),4*Math.abs(s-t)/n/(2*m+.0001)-.4,2*moment/n/den);
  }
  result.push(skew/n,.25*(tail/n-3),12*(pos/n-.1),12*(neg/n-.1));
  return result.map(q=>clamp(q,-4,4));
}

function tileContext({width:w,height:h,rgb,family},families,stats=0) {
  const ctx=new Float32Array(12+families.length+stats),n=w*h;
  if(stats)ctx.set(textureSummary(rgb,w,h),12+families.length);
  if(family) {
    const cls=families.indexOf(family);
    if(cls<0)throw new RangeError('Unknown family '+family);
    ctx[12+cls]=1;
  }
  for(let k=0;k<3;k++) {
    let a=0,b=0,u=0,v=0;
    for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
      const p=(y*w+x)*3+k,t=rgb[p];a+=t;b+=t*t;
      u+=Math.abs(t-rgb[p+(x? -1:w-1)*3])+Math.abs(t-rgb[p+(y? -1:h-1)*3*w]);
      v+=Math.abs(t-rgb[p+(x>=4? -4:w-4)*3])+Math.abs(t-rgb[p+(y>=4? -4:h-4)*3*w]);
    }
    const m=a/n;
    ctx[k]=clamp((m/255-.45)*3,-4,4);
    ctx[k+3]=clamp((Math.sqrt(Math.max(0,b/n-m*m))/255-.07)*12,-4,4);
    ctx[k+6]=clamp((u/(2*n*255)-.03)*25,-4,4);
    ctx[k+9]=clamp((v/(2*n*255)-.05)*16,-4,4);
  }
  return ctx;
}

function mixer(seed) {
  if(!Number.isInteger(seed)||seed<0||seed>2147483647)throw new RangeError('Use a nonnegative 31-bit seed');
  let q=(seed+0x9e3779b9)>>>0;
  q=Math.imul(q^(q>>>16),0x21f0aaad);
  q=Math.imul(q^(q>>>15),0x735a2d97);
  return (q^(q>>>15))>>>0;
}

function choose({spec,data},ctx,{family,seed,style='default'}) {
  const records=spec.particles,z=spec.config.z;
  const eligible=records.map((_,i)=>i).filter(i=>records[i].both);
  const same=eligible.filter(i=>records[i].family===family);
  const pool=same.length?same:eligible;
  const at=i=>data.codes.subarray(i*z,(i+1)*z);
  const one=i=>({code:at(i),finish:records[i].name});
  if(seed!==undefined) {
    if(style!=='default')throw new RangeError('Choose one of seed or style');
    return one(pool[mixer(seed)%pool.length]);
  }
  if(style==='default')style=spec.default;
  let rows;
  if(style==='center'&&spec.shared)return {code:data.shared,finish:style};
  if(style==='center')rows=records.map((_,i)=>i);
  else if(style==='family')rows=pool;
  else if(style==='nearest') {
    const dist=i=>{
      let d=0;
      for(let k=0;k<12;k++)d+=(data.context[12*i+k]-ctx[k])**2;
      return d;
    };
    rows=(same.length>=8?same:eligible).slice().sort((i,j)=>dist(i)-dist(j)).slice(0,12);
  } else {
    const i=eligible.find(k=>records[k].name===style);
    if(i===undefined)throw new RangeError('Unknown reference '+style);
    return one(i);
  }
  const code=new Float32Array(z);
  for(let k=0;k<z;k++) {
    let t=0;
    for(const i of rows)t+=data.codes[i*z+k];
    code[k]=t/rows.length;
  }
  return {code,finish:style};
}

function linear(model,name,x,active) {
  const weights=model.data[name+'.weight'],bias=model.data[name+'.bias'];
  const y=new Float32Array(bias.length);
  for(let j=0;j<y.length;j++) {
    let s=bias[j];
    for(let i=0;i<x.length;i++)s+=x[i]*weights[i*y.length+j];
    y[j]=active?leaky(s):s;
  }
  return y;
}

function tensor(w,h,c) {return {w,h,c,v:new Float32Array(w*h*c)};}

function features({width,height,rgb},ctx,left,top,n,m) {
  const w=n+2*border,h=m+2*border;
  const out=tensor(w,h,9),x=new Float32Array(w*h*3);
  for(let j=0,q=0;j<h;j++) {
    const y=(j+top-border+height)%height;
    for(let i=0;i<w;i++) {
      const src=(y*width+(i+left-border+width)%width)*3;
      for(let k=0;k<3;k++)x[q++]=rgb[src+k]/255;
    }
  }
  for(let j=0,t=0;j<h;j++)for(let i=0;i<w;i++,t+=9) {
    const p=(j*w+i)*3;
    for(let k=0;k<3;k++) {
      let sum=0,count=0;
      for(let y=Math.max(0,j-1);y<=Math.min(h-1,j+1);y++)
        for(let a=Math.max(0,i-1);a<=Math.min(w-1,i+1);a++) {sum+=x[(y*w+a)*3+k];count++;}
      const q=x[p+k],avg=ctx[k]/3+.45,sd=Math.max(.01,ctx[k+3]/12+.07);
      out.v[t+k]=(q-.45)*3;
      out.v[t+3+k]=clamp((q-avg)/(sd+.025),-5,5);
      out.v[t+6+k]=clamp((q-sum/count)*27,-5,5);
    }
  }
  return out;
}

function conv(model,name,{w,h,c,v},hint=null,start=0) {
  const f=model.data[name+'.weight'],bias=model.data[name+'.bias'].slice();
  const d=bias.length,out=tensor(w,h,d),z=out.v;
  if(hint)for(let k=0;k<d;k++)bias[k]+=hint[k+start];
  const stride=(w+2)*c;
  const x=new Float32Array((h+2)*stride);
  for(let j=0;j<h;j++)x.set(v.subarray(j*w*c,(j+1)*w*c),(j+1)*stride+c);
  if(d===3) {
    for(let j=0,at=0;j<h;j++)for(let i=0;i<w;i++) {
      let u=bias[0],a=bias[1],b=bias[2],q=0;
      for(let row=0;row<3;row++) {
        let p=(j+row)*stride+i*c,end=p+c*3;
        for(;p<end;p++) {
          const t=x[p];u+=t*f[q++];a+=t*f[q++];b+=t*f[q++];
        }
      }
      z[at++]=u;z[at++]=a;z[at++]=b;
    }
    return out;
  }
  if(model.fast)return model.fast(x,f,bias,out,c);
  // Eight contiguous output channels amortize each input read.
  for(let j=0,at=0;j<h;j++)for(let i=0;i<w;i++) {
    for(let k=0;k<d;k+=8) {
      let u=bias[k],a=bias[k+1],b=bias[k+2],e=bias[k+3],
          g=bias[k+4],m=bias[k+5],n=bias[k+6],r=bias[k+7],q=k;
      for(let row=0;row<3;row++) {
        let p=(j+row)*stride+i*c,end=p+c*3;
        for(;p<end;p++,q+=d) {
          const t=x[p];
          u+=t*f[q];a+=t*f[q+1];b+=t*f[q+2];e+=t*f[q+3];
          g+=t*f[q+4];m+=t*f[q+5];n+=t*f[q+6];r+=t*f[q+7];
        }
      }
      z[at++]=leaky(u);z[at++]=leaky(a);z[at++]=leaky(b);z[at++]=leaky(e);
      z[at++]=leaky(g);z[at++]=leaky(m);z[at++]=leaky(n);z[at++]=leaky(r);
    }
  }
  return out;
}

function pool({w,h,c,v}) {
  const y=tensor(w/2,h/2,c),stride=w*c;
  for(let j=0,t=0;j<h;j+=2)for(let i=0;i<w;i+=2) {
    let p=(j*w+i)*c;
    for(let k=0;k<c;k++,p++)y.v[t++]=.25*(v[p]+v[p+c]+v[p+stride]+v[p+stride+c]);
  }
  return y;
}

function merge({w,h,c,v},skip) {
  const out=tensor(2*w,2*h,c+skip.c);
  let t=0,s=0;
  for(let j=0;j<h*2;j++)for(let i=0;i<w*2;i++) {
    const x=i>>1,y=j>>1;
    const dx=clamp(x+(i%2?1:-1),0,w-1)-x;
    const dy=clamp(y+(j%2?1:-1),0,h-1)-y;
    let p=(y*w+x)*c;
    const a=dx*c,b=dy*w*c;
    for(let k=0;k<c;k++,p++)
      out.v[t++]=.5625*v[p]+.1875*(v[p+a]+v[p+b])+.0625*v[p+a+b];
    for(let k=0;k<skip.c;k++)out.v[t++]=skip.v[s++];
  }
  return out;
}

function network(model,x,hint) {
  const w=model.spec.config.width;
  const fine=conv(model,'local',conv(model,'enter',x),hint);
  const mid=conv(model,'mid2',conv(model,'mid1',pool(fine)),hint,w);
  const low=conv(model,'low2',conv(model,'low1',pool(mid)),hint,3*w);
  const upper=conv(model,'up1',merge(low,mid));
  return conv(model,'head',conv(model,'up2',merge(upper,fine)));
}

function orient({w,h,c,v},flags) {
  const out=tensor(flags&1?h:w,flags&1?w:h,c);
  for(let j=0,p=0;j<h;j++)for(let i=0;i<w;i++) {
    let x=flags&1?j:i,y=flags&1?i:j;
    if(flags&2)x=out.w-1-x;
    if(flags&4)y=out.h-1-y;
    let q=(y*out.w+x)*c;
    for(let k=0;k<c;k++)out.v[q++]=v[p++];
  }
  return out;
}

export function generate(model,tile,progress) {
  const {width,height,rgb}=tile;
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width%4||height%4||
     width<32||height<32||width*height>4096**2)
    throw new RangeError('Use multiples of four from 32 pixels, up to 16 megapixels');
  if(!(rgb instanceof Uint8Array||rgb instanceof Uint8ClampedArray)||rgb.length!==3*width*height)
    throw new RangeError('Expected packed unsigned RGB bytes');
  const ctx=tileContext(tile,model.spec.families,model.spec.config.stats),{code,finish}=choose(model,ctx,tile);
  const hint=linear(model,'cond2',linear(model,'cond1',[...ctx,...code],true),false);
  const gain=.3*Math.exp(clamp(hint[hint.length-2],-1.4,1.4)),gloss=hint[hint.length-1]+.6;
  const normalGL=new Uint8Array(rgb.length),roughness=new Uint8Array(width*height);
  let done=0;
  for(let top=0;top<height;top+=256)for(let left=0;left<width;left+=256) {
    const w=Math.min(width-left,256),h=Math.min(height-top,256);
    const input=features(tile,ctx,left,top,w,h);
    const transforms={1:[0],2:[0,6],4:[0,2,4,6],8:[0,1,2,3,4,5,6,7]}[model.spec.orientations||1];
    const sum=new Float32Array(w*h*4);
    for(const flags of transforms) {
      const pred=network(model,flags?orient(input,flags):input,hint);
      progress?.(++done/(transforms.length*Math.ceil(width/256)*Math.ceil(height/256)));
      for(let j=0;j<h;j++)for(let i=0;i<w;i++) {
        let sx=flags&1?j+border:i+border,sy=flags&1?i+border:j+border;
        if(flags&2)sx=pred.w-1-sx;
        if(flags&4)sy=pred.h-1-sy;
        const p=(sy*pred.w+sx)*3,q=(j*w+i)*4;
        const a=pred.v[p]*gain*(flags&2?-1:1),b=pred.v[p+1]*gain*(flags&4?-1:1);
        const n=1/Math.sqrt(1+a*a+b*b);
        sum[q]+=(flags&1?-b:a)*n;sum[q+1]+=(flags&1?-a:b)*n;sum[q+2]+=n;
        sum[q+3]+=1/(1+Math.exp(-pred.v[p+2]-gloss));
      }
    }
    for(let j=0;j<h;j++)for(let i=0;i<w;i++) {
      const q=(top+j)*width+left+i,p=(j*w+i)*4;
      const x=sum[p],y=sum[p+1],z=sum[p+2],n=.5/Math.sqrt(x*x+y*y+z*z);
      normalGL[3*q]=byte(.5+x*n);normalGL[3*q+1]=byte(.5+y*n);normalGL[3*q+2]=byte(.5+z*n);
      roughness[q]=byte(sum[p+3]/transforms.length);
    }
  }
  return {width,height,rgb,normalGL,roughness,finish};
}

// Portable inference for the empirical conditional vector studies. No network, Node or GPU dependency.
const FORMAT='pg-lab-dense-1';
function unpack(data,dims,name){
  const a=data[name];
  if(!a||!Array.isArray(a.shape)||a.shape.length!==dims||a.shape.some(n=>!Number.isInteger(n)||n<0||n>1e6))throw new TypeError('Invalid tensor shape for '+name);
  const n=a.shape.reduce((u,v)=>u*v,1);
  if(n>16000000||typeof a.f32le!=='string'||a.f32le.length!==4*Math.ceil(4*n/3))throw new RangeError('Invalid tensor length for '+name);
  const bytes=Uint8Array.from(atob(a.f32le),s=>s.charCodeAt(0));
  if(bytes.length!==4*n)throw new RangeError('Unexpected byte count for '+name);
  const view=new DataView(bytes.buffer);
  const out=new Float32Array(n);
  for(let i=0;i<n;i++){
    const value=view.getFloat32(4*i,true);
    if(!Number.isFinite(value))throw new TypeError('Non-finite tensor '+name);
    out[i]=value;
  }
  return out;
}
export class Dense{
  constructor(source){
    const model=typeof source==='string'?JSON.parse(source):source;
    if(model?.format!==FORMAT||!model.arrays||!model.metadata)throw new TypeError('Expected pg-lab-dense-1');
    const a=model.arrays;
    this.metadata=model.metadata;
    this.prior=unpack(a,2,'prior');
    [this.count,this.z]=a.prior.shape;
    this.xmean=unpack(a,1,'xmean');this.xsd=unpack(a,1,'xsd');
    this.ymean=unpack(a,1,'ymean');this.ysd=unpack(a,1,'ysd');
    this.inDim=this.xmean.length;this.outDim=this.ymean.length;
    if(!this.count||!this.z||!this.outDim||this.xsd.length!==this.inDim||this.ysd.length!==this.outDim||this.xsd.some(v=>v<=0)||this.ysd.some(v=>v<=0))throw new RangeError('Invalid dimensions or scales');
    const count=Object.keys(a).filter(k=>k.startsWith('W')).length;
    if(count<1||count>64)throw new RangeError('Invalid depth');
    this.layers=[];
    let n=this.inDim+this.z;
    for(let i=0;i<count;i++){
      const w=unpack(a,2,'W'+i),b=unpack(a,1,'b'+i);
      const [r,c]=a['W'+i].shape;
      if(!r||r!==b.length||c!==n)throw new RangeError('Layer '+i+' has incompatible dimensions');
      this.layers.push({w,b});n=r;
    }
    if(n!==this.outDim)throw new RangeError('Invalid output dimension');
  }
  draw(context,row){
    if(!Number.isInteger(row)||row<0||row>=this.count)throw new RangeError('Expected a valid particle row');
    if(!context||context.length!==this.inDim)throw new RangeError('Expected '+this.inDim+' inputs');
    let v=new Float32Array(this.inDim+this.z);
    for(let i=0;i<this.inDim;i++){
      if(!Number.isFinite(context[i]))throw new TypeError('Expected finite inputs');
      const standardized=Math.fround(Math.fround(context[i])-this.xmean[i])/this.xsd[i];
      v[i]=Math.max(-8,Math.min(8,standardized));
    }
    v.set(this.prior.subarray(row*this.z,(row+1)*this.z),this.inDim);
    for(let i=0;i<this.layers.length;i++){
      const {w,b}=this.layers[i],y=new Float32Array(b.length);
      for(let k=0,j=0;k<y.length;k++){
        let s=b[k];
        for(let t=0;t<v.length;t++)s+=w[j++]*v[t];
        y[k]=(i+1<this.layers.length&&s<0) ? .2*s : s;
      }
      v=y;
    }
    for(let k=0;k<v.length;k++){
      v[k]=Math.fround(v[k]*this.ysd[k])+this.ymean[k];
      if(!Number.isFinite(v[k]))throw new RangeError('Non-finite output');
    }
    return v;
  }
}

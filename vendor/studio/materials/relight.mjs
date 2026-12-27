// Same six-light display model as optics.py. This is a preview, and supplies
// no labels, losses, selection features or inputs to the neural network.
function checkedBytes(pixels,length,name) {
  if (!(pixels instanceof Uint8Array || pixels instanceof Uint8ClampedArray) ||
      pixels.length !== length) throw new RangeError(`Expected ${length} bytes of ${name}`);
}

export function relight({width,height,rgb,normalGL,roughness}, {azimuth=45,elevation=32}={}) {
  const n=width*height;
  if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||n>16777216)
    throw new RangeError('Expected a positive image up to 16 megapixels');
  checkedBytes(rgb,3*n,'albedo RGB');
  checkedBytes(normalGL,3*n,'OpenGL normal RGB');
  checkedBytes(roughness,n,'roughness');
  if(!Number.isFinite(azimuth)||!Number.isFinite(elevation)||elevation<0||elevation>90)
    throw new RangeError('Use angles in degrees and 0 to 90 degrees elevation');
  const a=azimuth*Math.PI/180,b=elevation*Math.PI/180;
  const lx=Math.cos(a)*Math.cos(b),ly=Math.sin(a)*Math.cos(b),lz=Math.sin(b);
  const invH=1/Math.hypot(lx,ly,lz+1);
  const result=new Uint8ClampedArray(4*n);
  for(let i=0,p=0,t=0;i<n;i++,p+=3,t+=4) {
    const x=normalGL[p]-127.5,y=normalGL[p+1]-127.5,z=normalGL[p+2]-127.5;
    const invN=1/Math.sqrt(x*x+y*y+z*z);
    const d=x*lx+y*ly+z*lz;
    const l=Math.min(1,Math.max(0,d*invN));
    const h=Math.min(1,Math.max(0,(d+z)*invN*invH));
    const r=Math.max(.04,roughness[i]/255);
    const power=Math.min(512,Math.max(1,2/(r*r*r*r)-2));
    const spec=.04*(power+2)/8*l*Math.pow(h,power)*65025;
    const coeff=.18+1.2*l;
    for(let c=0;c<3;c++) result[t+c]=Math.sqrt(coeff*rgb[p+c]*rgb[p+c]+spec);
    result[t+3]=255;
  }
  return result;
}

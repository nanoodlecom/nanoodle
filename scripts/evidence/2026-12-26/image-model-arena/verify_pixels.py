"""Sanity-check the saved observations against a specific set of duck pictures.

Only for these flat rows on a dark background. The five review criteria are
still judged manually. A different color or a large margin can fool the
pixel check. Install Pillow, numpy and scipy before running.
"""
from pathlib import Path
import sys
from PIL import Image
import numpy as np
from scipy import ndimage as ndi
from score import observations

def detect(path):
    image=Image.open(path).convert('HSV')
    stride=max(1,image.width//500)
    h,s,v=np.asarray(image,dtype=np.int16)[::stride,::stride].transpose(2,0,1)
    height,width=h.shape

    def centers(mask, minimum):
        labels,count=ndi.label(ndi.binary_closing(mask,iterations=1))
        areas=np.bincount(labels.ravel())
        points=[]
        for i in np.where(areas > minimum*width*height)[0]:
            if i==0:
                continue
            y,x=np.nonzero(labels==i)
            points.append((float(x.mean()/width),float(y.mean()/height)))
        return sorted(points)

    orange=centers((s>120)&(v>155)&(h>=4)&(h<=19),.000215)
    pink=centers((s>78)&(v>135)&((h>223)|(h<2)),.0025)
    if not orange or not pink:
        return 'unclear'
    top=min(y for x,y in orange)
    beaks=[x for x,y in orange if y<=top+.05]
    pink_x=min(pink,key=lambda point:point[1])[0]
    ducks=[]
    for i,x in enumerate(beaks):
        center=(i+.5)/len(beaks)
        color='P' if i==int(pink_x*len(beaks)) else 'Y'
        direction='>' if x>center else '<'
        ducks.append(color+direction)
    return ' '.join(ducks)

if __name__=='__main__':
    totals=[]
    for row in observations():
        t,i=row['trial'],row['contender']
        if len(sys.argv)>1 and t not in sys.argv[1:]:
            continue
        file=Path('pictures')/f"{t}-{i}.webp"
        if t == 'pair':
            file = Path(__file__).resolve().parents[4] / 'examples/gallery/image-model-arena/2026-12-26' / file
        observed=detect(file)
        ok=observed==row['formation']
        totals.append(ok)
        print(f"{t:12} {i}  {observed:20}  {'agree' if ok else 'inspect'}")
    print(f"{sum(totals)}/{len(totals)} agree with the manual observations")

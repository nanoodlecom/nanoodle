// Optional acceleration of the reader's 3x3 HWIO convolutions.
// Allocate inputs in the JS caller. No allocator or system calls are needed.
#include <wasm_simd128.h>

static inline v128_t activate(v128_t x) {
    return wasm_f32x4_pmax(x,wasm_f32x4_mul(x,wasm_f32x4_splat(.15f)));
}

#define DOT(acc,p,q) (acc=wasm_f32x4_add(acc,wasm_f32x4_mul(p,q)))

void conv(const float *restrict x,const float *restrict f,const float *restrict bias,
          float *restrict z,int w,int h,int c,int d) {
    int stride=(w+2)*c;
    for(int j=0;j<h;j++) {
        for(int i=0;i<w;i+=2) {
            const float *row=x+j*stride+i*c;
            for(int k=0;k<d;k+=8) {
                v128_t a=wasm_v128_load(bias+k);
                v128_t b=wasm_v128_load(bias+k+4);
                v128_t u=a,v=b;
                const float *weights=f+k;
                for(int dy=0;dy<3;dy++) {
                    const float *p=row+dy*stride;
                    for(int t=0;t<3*c;t++,weights+=d) {
                        v128_t s=wasm_v128_load(weights);
                        v128_t r=wasm_v128_load(weights+4);
                        v128_t q=wasm_f32x4_splat(p[t]);
                        DOT(a,q,s); DOT(b,q,r);
                        if(i+1<w) {
                            q=wasm_f32x4_splat(p[t+c]);
                            DOT(u,q,s); DOT(v,q,r);
                        }
                    }
                }
                wasm_v128_store(z+k,activate(a));
                wasm_v128_store(z+k+4,activate(b));
                if(i+1<w) {
                    wasm_v128_store(z+k+d,activate(u));
                    wasm_v128_store(z+k+d+4,activate(v));
                }
            }
            z+=d*(i+1<w?2:1);
        }
    }
}

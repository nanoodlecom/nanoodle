// From a recipe to its picture, for a page without the Texture maker (play.html).
//
//   import { recipePicture } from "./vendor/texture/recipe.mjs";
//   const url = await recipePicture(node.fields.texture);      // a data URL, or null for a recipe that is no good
//   Optional second argument { weights } supplies an async function from network number to file text.
//
// An Image input card in the editor keeps a recipe (v:1, v:2 or v:3) as fields.texture, and a share link carries that
// instead of the picture. The first three functions are index.html's own, word for word, so both pages draw the same
// picture: scripts/check-texture-player.mjs compares them. When you change one there, copy it here with what it calls.

const textureCanvas = (s)=> Object.assign(document.createElement("canvas"), { width:s, height:s });
function textureRecipe(r){
  const row = (i)=> Number.isInteger(i) && i>=0 && i<1024, end = (e)=> row(e) || typeof e==="string" && /^(?:[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]){1,2}$/.test(e);
  const part = (v, max=1)=> typeof v==="number" && v>=0 && v<=max, old = r?.v===1;
  if(!r || !(old ? row(r.a) && (r.b===-1 || row(r.b)) && part(r.mix) : (r.v===2 || r.v===3) && end(r.a) && (r.b===-1 || end(r.b)) && part(r.pattern) && part(r.surface) && part(r.wear, 3))
    || !(Number.isInteger(r.seed) && r.seed>=0 && r.seed<=0xFFFFFFFF) || ![256,512,1024].includes(r.size)) return null;
  const b = r.b===r.a ? -1 : r.b;                          // never blended with itself
  return old ? { v:1, a:r.a, b, mix:r.mix, seed:r.seed, size:r.size } : { v:r.v, a:r.a, b, pattern:r.pattern, surface:r.surface, wear:r.wear, seed:r.seed, size:r.size };
}
function textureEnlarge(c){
  const s = c.width, p = 8, wrapped = textureCanvas(s+2*p), big = textureCanvas(2*s);
  for(const x of [-s,0,s]) for(const y of [-s,0,s]) wrapped.getContext("2d").drawImage(c, p+x, p+y);
  const g = big.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(wrapped, -2*p, -2*p, 2*wrapped.width, 2*wrapped.height);
  return big;
}
const textureNet = (r)=> r.v===3 ? 2 : 1;
const textureJob = (r)=> r.v!==1 ? { net:textureNet(r), mix:{ a:r.a, b:r.b, pattern:r.pattern, surface:r.surface }, wear:r.wear }
  : r.b<0 ? { particle:r.a } : { blend:[r.a, r.b, r.mix] };
async function drawTexture(T, r, options){
  const c = await T.render({ ...textureJob(r), seed:r.seed, size:r.size, ...options });
  return r.size===256 ? textureEnlarge(c) : c;
}

const pictures = new Map();   // by recipe: two cards, the next mount and an export share a drawing
// The player can supply the same verified file it uses for QR codes. Different pictures may start
// together. Hand over one copy per worker and network, leaving the player's original for exports.
const starting = new Map();
function prepare(T, net, weights){
  if(T.isReady(net)) return;
  if(!starting.has(net)){
    const ready = weights(net).then(text=>{
      T.expect(Promise.resolve(new TextEncoder().encode(text).buffer), null, net);
      return T.load({ net });
    });
    starting.set(net, ready.finally(()=> starting.delete(net)));
  }
  return starting.get(net);
}
let drawing = 0;
async function draw(recipe, weights){
  drawing++;
  let T;
  try{
    T = await import("./texture.mjs").catch(()=> import("./texture.mjs?retry="+Date.now()));   // some browsers remember a failed download
    if(weights) await prepare(T, textureNet(recipe), weights);
    return (await drawTexture(T, recipe)).toDataURL("image/jpeg", .9);   // as the editor stores it
  }finally{ if(!--drawing) T?.dispose(); }   // ends the worker and frees its graphics memory
}
// Rejects when the picture can't be drawn now: no connection, or a browser that is too old. The next call tries again.
export async function recipePicture(raw, { weights } = {}){
  const recipe = textureRecipe(raw), key = JSON.stringify(recipe);
  if(!recipe) return null;
  if(!pictures.has(key)){
    pictures.set(key, draw(recipe, weights));
    pictures.get(key).catch(()=> pictures.delete(key));
  }
  return pictures.get(key);
}

// An offline Patchling answer for the example in examples/motion/. The boots
// stay planted as body, helmet, plume, cloak, sword arm and shield arm move.
// Use the same gesture for the two movies, ending at the bowed pose for "once".
export function knightBow(loop = true) {
  const turn=points=>({turn:points.map(([time,x,y=0,z=0])=>[time,[x,y,z]])});
  const slide=points=>points.map(([t,x,y,z])=>[t,[x,y,z]]);
  const move={
    n15:{...turn([[0,0],[.12,-4,2,-1],[.34,31,0,1],[.44,36],[.55,34],[.7,30],[.86,-2.7,-1],[.94,0.5],[1,0]]),
         at:slide([[0,0,0,0],[.12,0,.008,.01],[.41,0,-.021,-.04],[.7,0,-.018,-.035],[.86,0,.006,.004],[1,0,0,0]])},
    n28:turn([[0,0],[.09,-6,-4,1],[.19,2,-3],[.45,17,0,-1],[.54,13],[.72,15],[.87,-5],[.94,1],[1,0]]),
    n39:turn([[0,0],[.11,12,2,-2],[.22,-26,0,3],[.415,23,0,1],[.50,-14],[.59,8],[.70,5],[.8,26],[.886,-17],[.955,6],[1,0]]),
    n22:turn([[0,0],[.105,6],[.28,-7],[.465,-25],[.56,-20],[.705,-24],[.89,10],[.963,-4],[1,0]]),
    n43:turn([[0,0],[.12,-16,-12,-26],[.32,-48,-27,-38],[.46,-58,-31,-40],[.55,-56,-29,-39],[.7,-49,-27,-38],[.88,6,-6,-13],[.96,-3,1],[1,0]]),
    n54:turn([[0,0],[.12,-9,5,8],[.32,-40,7,23],[.48,-51,12,24],[.54,-49,10,24],[.7,-42,9,23],[.86,-3,0,13],[.96,2,0,1],[1,0]]),
  };
  if(!loop)for(const parts of Object.values(move))for(const k of Object.keys(parts)){parts[k]=parts[k].filter(([u])=>u<.701).map(([t,v])=>[+Math.min(1,t/.7).toFixed(4),v]);}
  return '--- a/motion.json\n+++ b/motion.json\n@@ -1,3 +1,3 @@\n {\n-  "move": {}\n+  "move": '+JSON.stringify(move)+'\n }';
}

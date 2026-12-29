// Saved Patchling reply for studio.glb. Times are fractions of one turn.
// The case and camera stay fixed. Only the lever, slice and crumbs move.
export function toastFlip() {
  const lift = keys => keys.map(([t, y]) => [t, [0, y, 0]]);
  const move = {
    n1: {
      at: lift([[0,0],[.04,0],[.08,-.115],[.145,-.602],[.17,-.65],[.21,-.65],
        [.232,-.521],[.266,.036],[.28,.052],[.31,0],[.743,0],[.754,-.163],[.778,-.301],[.798,-.245],[.835,.047],[.86,0],[1,0]]),
    },
    n2: {
      // Start the turn above the collar and right the slice before it falls back in.
      at: lift([[0,0],[.04,0],[.08,-.115],[.145,-.602],[.17,-.65],[.21,-.65],
        [.232,-.521],[.266,.036],[.288,.364],[.315,.725],[.342,1.035],[.37,1.294],
        [.4,1.514],[.43,1.671],[.46,1.768],[.49,1.8],[.52,1.787],[.55,1.725],
        [.58,1.601],[.61,1.425],[.64,1.195],[.67,.917],[.70,.579],[.73,.185],
        [.754,-.163],[.778,-.301],[.798,-.245],[.835,.047],[.858,.088],[.882,.061],
        [.919,-.027],[.934,-.031],[.96,-.008],[.98,0],[1,0]]),
      turn: [[0,[0,0,0]],[.33,[0,0,0]],[.357,[-2,6,-19]],[.4,[-5,18,-66]],
        [.45,[-7,21,-123]],[.5,[0,1,-180]],[.55,[6,-16,-237]],[.6,[4,-18,-294]],
        [.643,[2,-6,-341]],[.67,[0,0,-360]],[1,[0,0,-360]]],
    },
  };
  // Small clusters leave the slot at different speeds. Hide them before reset.
  const crumbs = (side, delay, height, drift) => {
    const t = phase => .26 + delay + .49 * phase;
    const at = [], turn = [], scale = [];
    for (let i = 0; i <= 12; i++) {
      const p = i / 12;
      at.push([t(p), [side * drift * p, 4 * height * p * (1 - p), .18 * p]]);
      turn.push([t(p), [100 * p, 72 * p, side * 185 * p]]);
      scale.push([t(p), Array(3).fill(Math.max(.001, Math.min(1, (1 - p) * 3)))]);
    }
    const ends = (list, v) => [[0, v], ...list, [1, v]];
    return { at: ends(at, [0,0,0]), turn: ends(turn, [0,0,0]), scale: ends(scale, [.001,.001,.001]) };
  };
  move.n3 = crumbs(-1, 0, 1.21, 1.15);
  move.n4 = crumbs(1, .006, 1.49, 1.29);
  move.n5 = crumbs(-1, .042, 1.68, .94);
  return '--- a/motion.json\n+++ b/motion.json\n@@ -1,3 +1,3 @@\n {\n-  "move": {}\n+  "move": ' + JSON.stringify(move) + '\n }';
}

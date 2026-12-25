// What a model could answer to Draw 2D and Build 3D: used by scripts/smoke-game.mjs. nanoodle-js/tests/craft.test.mjs has the originals.
export const BALL = `window.drawing = {
  width: 64, height: 64,
  clips: { bounce: { frames: 4, seconds: 0.5 } },
  draw(ctx, clip, t) {
    ctx.fillStyle = "#e05020"; ctx.beginPath(); ctx.arc(32, 32 - 14 * Math.sin(t * Math.PI * 2), 12, 0, 7); ctx.fill();
    ctx.fillStyle = "#ffffff"; ctx.fillRect(28, 34, 5, 5);
  }
};`;
export const WALKER = `const look = { color: "#cc4422" };
const leg = (name, x) => ({ name, at: [x, 1, 0] });
window.sculpture = {
  build({ group, ball, tube }) {
    return group({ name: "walker" }, ball(0.4, look, { name: "body", at: [0, 1.3, 0] }),
      group(leg("legL", -0.2), tube(0.1, 0.1, 1, look, { at: [0, -0.5, 0] })),
      group(leg("legR", 0.2), tube(0.1, 0.1, 1, look, { at: [0, -0.5, 0] })));
  },
  clips: { walk: { seconds: 1, move: { legL: { turn: [[0, [20, 0, 0]], [0.5, [-20, 0, 0]], [1, [20, 0, 0]]] } } } }
};`;

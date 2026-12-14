/* What would the Double do in my place? Sample only the current game,
   at the same cadence as the spectator. Its commands end at the canvas.
   No control, aim or hidden draft state crosses this boundary. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports)
    module.exports = build(require("../tools/road/player.js"), require("../ritual.js"));
  else root.RoadSteps = build(root.RoadPlayer, root.GrimRitual);
})(globalThis, function (Player, Ritual) {
  "use strict";
  function create(pilot = Player.create("double")) {
    let run, night, tick, order;
    function read(s, enabled) {
      if (!enabled || !s?.road || s.phase !== "wave" || s.player.dashT > 0) {
        run = order = null;
        return null;
      }
      if (run !== s || night !== s.wave || s.tick < tick || s.tick - tick >= pilot.interval) {
        run = s;
        night = s.wave;
        // A dash or a late frame can skip a reading. Stay on the
        // knight's decision boundaries so the next one still agrees.
        tick = s.tick - (s.tick % pilot.interval);
        const { x, y, dash, knell } = pilot.steer(s);
        order = { x, y, dash: !!dash, knell: !!knell };
      }
      // Remove a spent cue immediately, even between decisions.
      if ((order.dash && s.player.dashCd > 1 / 60) || (order.knell && !Ritual.canToll(s))) return null;
      return order;
    }
    return { read };
  }
  // A cold inlaid arrow at the knight's feet. Never paint over incoming
  // shots or a casting warning. The second notch signals a dash.
  function draw(ctx, p, order, compact) {
    const { x, y, dash } = order;
    if (!x && !y) return;
    const length = Math.hypot(x, y),
      u = x / length,
      v = y / length;
    const edge = Math.min(
      (u > 0 ? 960 - p.x : p.x) / (Math.abs(u) || 1e-6),
      (v > 0 ? 640 - p.y : p.y) / (Math.abs(v) || 1e-6),
    );
    if (edge < 29) return;
    const scale = compact ? 1.24 : 1;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.atan2(y, x));
    const offset = Math.min(50 * scale + (y < 0 ? 6 : 0), edge - (dash ? 17 : 3) * scale);
    ctx.translate(offset, 0);
    ctx.scale(scale, scale);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    function mark(dx) {
      ctx.beginPath();
      ctx.moveTo(dx - 15, -10);
      ctx.lineTo(dx, 0);
      ctx.lineTo(dx - 15, 10);
      ctx.lineTo(dx - 10, 0);
      ctx.closePath();
      ctx.lineWidth = 5;
      ctx.strokeStyle = "#051117";
      ctx.stroke();
      ctx.fillStyle = "#73e6ff";
      ctx.fill();
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = "#ecffff";
      ctx.stroke();
    }
    mark(0);
    if (dash) mark(15);
    ctx.restore();
  }
  function describe(order) {
    if (!order) return "";
    const { x, y, dash, knell } = order;
    const step = ["east", "southeast", "south", "southwest", "west", "northwest", "north", "northeast"];
    const dir = step[(Math.round((4 * Math.atan2(y, x)) / Math.PI) + 8) % 8];
    if (!x && !y) return knell ? "Ring the Knell" : "Hold here";
    return (knell ? "Ring and step " : dash ? "Dash " : "Step ") + dir;
  }
  return { create, draw, describe };
});

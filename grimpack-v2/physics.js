/* Matter runs at one fixed rate even on high refresh displays. Velocities
   outside this file are in pixels/second, inside Matter in pixels/step. */
(function (root, build) {
  if (typeof module !== "undefined" && module.exports) module.exports = build(require("./balance.js"), require("./assets/matter.min.js"));
  else root.GrimPhysics = build(root.GRIM, root.Matter);
})(globalThis, function (G, Matter) {
  "use strict";
  const { Engine, Bodies, Body, Composite, Events } = Matter;
  const { w, h } = G.WORLD;
  const STONE = 1, PLAYER = 2, ENEMY = 4, DEFENSE = 8, CORPSE = 16;
  const HZ = 60, dt = 1 / HZ;
  const material = { friction: 0, frictionStatic: 0, frictionAir: 0.02, restitution: 0.06, inertia: Infinity };
  function create(s) {
    const engine = Engine.create({ gravity: { x: 0, y: 0 }, positionIterations: 6, velocityIterations: 4 });
    const world = engine.world;
    function add(body, kind, obj) {
      body.label = kind;
      body.plugin.grim = obj;
      if (obj) obj.body = body;
      Composite.add(world, body);
    }
    function remove(obj) {
      if (!obj.body) return;
      Composite.remove(world, obj.body);
      obj.body = null;
    }
    function obstacle(c, r, b) {
      const kind = b ? b.kind : "wall";
      const category = kind === "barrier" ? DEFENSE : STONE;
      const size = G.TILE;
      add(Bodies.rectangle((c + 0.5) * size, (r + 0.5) * size, size, size,
        { isStatic: true, friction: 0, collisionFilter: { category } }), kind, b);
    }
    for (let r = 0; r < G.ROWS; r++) for (let c = 0; c < G.COLS; c++) {
      if (s.map.solid(c, r)) obstacle(c, r, s.map.block(c, r));
    }
    for (const [x, y, width, height] of [[-40,h/2,80,h+160],[w+40,h/2,80,h+160],[w/2,-40,w,80],[w/2,h+40,w,80]]) {
      add(Bodies.rectangle(x, y, width, height, { isStatic: true, friction: 0 }), "wall");
    }
    function actor(obj, kind, radius, mass, filter) {
      const b = Bodies.circle(obj.x, obj.y, radius, { ...material, collisionFilter: filter });
      Body.setMass(b, mass); Body.setInertia(b, Infinity);
      add(b, kind, obj);
    }
    actor(s.player, "player", 16, 12, { category: PLAYER, mask: STONE | ENEMY | CORPSE });
    function enemy(e) {
      // Even large enemies can squeeze between two adjacent pillars.
      const spirit=e.type==="wraith" || e.type==="thief";
      actor(e, "enemy", Math.min(19, e.r * 0.9), e.mass, { category: ENEMY, mask: spirit ? 0 : 0xffffffff });
    }
    function tower(t) {
      if (t.body) Body.setPosition(t.body, { x: t.x, y: t.y });
      else add(Bodies.circle(t.x, t.y, 15, { isStatic: true, friction: 0, collisionFilter: { category: DEFENSE } }), "tower", t);
    }
    function corpse(c) {
      const body = Bodies.circle(c.x, c.y, Math.min(16, c.s * 0.21), {
        friction: 0.1, frictionAir: 0.055, restitution: 0.25, collisionFilter: { category: CORPSE, mask: STONE | PLAYER | ENEMY | DEFENSE },
      });
      Body.setMass(body, 0.45);
      Body.setVelocity(body, { x: c.vx / HZ, y: c.vy / HZ });
      Body.setAngularVelocity(body, c.dir * 0.05);
      add(body, "corpse", c);
    }
    function shove(e, x, y) {
      if (!e.body) return;
      const v = e.body.velocity;
      const dx = v.x + x / (HZ * e.mass), dy = v.y + y / (HZ * e.mass);
      const factor = Math.min(1, 540 / (HZ * Math.hypot(dx, dy) || 1));
      Body.setVelocity(e.body, { x: dx * factor, y: dy * factor });
    }
    const slams = [];
    Events.on(engine, "collisionStart", ({ pairs }) => {
      for (const pair of pairs) {
        const a = pair.bodyA, b = pair.bodyB;
        const en = a.label === "enemy" ? a : b.label === "enemy" ? b : null;
        if (!en) continue;
        const e = en.plugin.grim, other = en === a ? b : a, n = pair.collision.normal;
        const impact = Math.abs(((en.velocity.x - other.velocity.x) * n.x + (en.velocity.y - other.velocity.y) * n.y) * HZ);
        if (other.isStatic && (impact > 190 || e.chargeT > 0 || (e.boss && other.label === "rubble"))) {
          slams.push({ e, impact, obstacle: other.label === "rubble" || other.label === "barrier" ? other.plugin.grim : null });
        } else if (other.label === "enemy" && impact > 300) {
          const pushed = other.plugin.grim;
          if (!pushed.boss) pushed.staggerT = Math.max(pushed.staggerT, 0.18);
        }
      }
    });
    function sync(o) {
      o.x = o.body.position.x; o.y = o.body.position.y;
      o.vx = o.body.velocity.x * HZ; o.vy = o.body.velocity.y * HZ;
    }
    function step() {
      slams.length = 0;
      for (const e of s.enemies) {
        if (e.dead) continue;
        const v = e.body.velocity, k = Math.min(1, e.grip * dt);
        Body.setVelocity(e.body, { x: v.x + (e.steerX / HZ - v.x) * k, y: v.y + (e.steerY / HZ - v.y) * k });
      }
      const p = s.player;
      p.body.collisionFilter.mask = p.dashT > 0 ? STONE : STONE | ENEMY | CORPSE;
      Body.setVelocity(p.body, { x: p.steerX / HZ, y: p.steerY / HZ });
      Engine.update(engine, 1000 / HZ);
      for (const e of s.enemies) if (!e.dead) sync(e);
      sync(p);
      for (const c of s.corpses) if (c.body) { sync(c); c.spin = c.body.angle; }
      return slams;
    }
    return { enemy, tower, obstacle, corpse, remove, shove, step };
  }
  return { HZ, dt, create };
});

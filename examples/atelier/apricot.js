// Apricot, a red fox on the blossom trail. Nanoodle Build 3D.
// The model faces +Z. All distances are in metres.
(() => {
  "use strict";
  const { sin, cos, PI, atan2, hypot, max, min, exp } = Math;
  const wave = t => sin(t * 2 * PI);
  const pulse = (t, center, width) => exp(-(((t - center) / width) ** 2));
  const clamp = t => max(0, min(1, t));
  const lerp = (a, b, t) => a + (b - a) * t;
  const legs = [
    ["Left", 1, false, 0], ["Right", -1, false, .5],
    ["LeftHind", 1, true, .53], ["RightHind", -1, true, .03],
  ];
  const runSeconds = .625, stance = .34, speed = 2;
  const air = t => max(0, 1 - ((t - .5) / .32) ** 2);
  const crouch = t => pulse(t, .132, .069) + .8 * pulse(t, .856, .065);
  const bob = (clip, t) => clip === "Run" ? .014 - .038 * wave(2 * t - .12)
    : clip === "Jump" ? -.098 * crouch(t) + .018 * air(t) : .009 * wave(2 * t);
  const pitch = (clip, t) => clip === "Run" ? 2 + 3.4 * wave(2 * t + .06)
    : clip === "Jump" ? 18 * wave(t + .5) * (air(t) + .2 * crouch(t)) : .8 * wave(t * 2 + .2);

  // During stance the paw moves back at ground speed. On the return stroke
  // it lifts off and catches up, with the same velocity at either end.
  function step(t) {
    const half = speed * runSeconds * stance / 2;
    if (t < stance) return [0, half - t * speed * runSeconds];
    const u = (t - stance) / (1 - stance);
    return [.165 * sin(PI * u) ** 2, half * (2 * (u ** 2 * (3 - 2 * u) - u) / stance + 2 * u - 1)];
  }

  // Shoulder, elbow, wrist and foot. The rear knee folds forward and the
  // hock goes back. Each segment below joins two consecutive landmarks.
  function joints([, side, rear, offset], clip, t) {
    const x = side * (rear ? .109 : .103), z = rear ? -.342 : .315;
    const lift = clip === "Jump" ? air(t) : 0;
    const [up, stride] = clip === "Run" ? step((t + offset) % 1) : [0, 0];
    // The forepaws tuck on ascent and extend to land. The haunches follow.
    const phase = (t - .5) / .32;
    const footY = .061 + up + lift * (rear ? .131 + .087 * phase : .173 - .084 * phase);
    const reach = rear ? -.192 + .29 * phase : .188 + .139 * phase;
    const footZ = z + (rear ? -.064 : .013) + stride + reach * lift;
    const top = .608 + bob(clip, t) - z * sin(pitch(clip, t) * PI / 180);
    const wrist = footZ + (rear ? -.071 : -.015) + .16 * (z - footZ);
    const flex = max(0, .552 - (top - footY));
    return [
      [x, top, z],
      [x, lerp(top, footY, .419), lerp(z, wrist, .44) + (rear ? .106 + .33 * flex : -.038 - .26 * flex)],
      [x, footY + (rear ? .153 : .116), wrist],
      [x, footY, footZ],
    ];
  }
  function link(j, i) {
    const [, y, z] = j[i], [, yy, zz] = j[i + 1];
    return { at: j[i], angle: atan2(z - zz, y - yy) * 180 / PI, length: hypot(y - yy, z - zz) };
  }

  function animation(name, seconds) {
    const run = name === "Run", jump = name === "Jump", idle = name === "Idle";
    const move = {};
    if (jump) move.Root = t => ({ at: [0, .7 * air(t), 0] });
    move.Back = t => ({
      at: [0, bob(name, t), 0],
      turn: [pitch(name, t), run ? 2.5 * wave(t) : 0, (run ? 3 : 1) * wave(t - .15)],
      scale: [1, 1 + (idle ? .018 : .01) * wave(t * 2), 1],
    });
    move.Head = t => ({
      turn: [
        -.67 * pitch(name, t) + (idle ? 3.6 * wave(t * 2 - .18) : run ? 3.1 * wave(2 * t - .25) : -5 * air(t)),
        idle ? 11 * wave(t) - 9 * pulse(t, .63, .08) : -9,
        idle ? 7 * pulse(t, .36, .13) - 3 * wave(t) : 2.2 * wave(t),
      ],
    });
    move.Brush = t => ({
      turn: [
        -pitch(name, t) + (run ? -9 + 6 * wave(2 * t - .34) : jump ? 10 * wave(t) : 4.3 * wave(t * 2 - .28)),
        (idle ? 6 : 5) * wave(t - .22), 2 * wave(t - .37),
      ],
    });
    move.Ribbons = t => ({
      turn: [(run ? 12 : 6) * wave(t * 3 - .13), (run ? 14 : 7) * wave(t - .31), run ? -5 : 0],
    });
    for (const leg of legs) {
      const [side, sign, rear] = leg;
      const rest = joints(leg, "", 0);
      for (const [i, bone] of ["Upper", "Lower", "Ankle"].entries()) {
        const ref = link(rest, i);
        move[side + bone] = t => {
          const p = link(joints(leg, name, t), i);
          return { at: p.at.map((v, n) => v - ref.at[n]), turn: [p.angle - ref.angle, 0, 0], scale: [1, p.length / ref.length, 1] };
        };
      }
      move[side + "Foot"] = t => {
        const paw = joints(leg, name, t)[3];
        return { at: paw.map((v, i) => v - rest[3][i]), turn: [145 * (paw[1] - .061), 0, 0] };
      };
      if (rear) continue;
      move[side + "Ear"] = t => ({
        turn: [
          run ? -25 + 8 * wave(2 * t - .32) : jump ? -24 * air(t) : 4 * wave(t * 2 + sign * .16),
          sign * (idle ? 24 * pulse(t, .68 + sign * .037, .036) : 4 * wave(t)),
          -sign * (run ? 8 : 6 * wave(t - .18)),
        ],
      });
      if (idle) move[side + "Eye"] = t => ({
        scale: [1, 1 - .965 * pulse(t, .426, .016) - .94 * pulse(t, .88, .017), 1],
      });
    }
    // Both looping clips close exactly. The leap returns to the standing pose.
    for (const [joint, pose] of Object.entries(move)) move[joint] = t => {
      if (!jump) return pose(t === 1 ? 0 : t);
      const p = pose(t), amount = min(1, t * 11, (1 - t) * 11);
      for (const key of Object.keys(p)) p[key] = p[key].map(v => lerp(key === "scale" ? 1 : 0, v, amount));
      return p;
    };
    return { seconds, loop: !jump, move };
  }

  function build({ group, ball, pipe, mesh }) {
    const rust = "#ac3119", copper = "#df511a", apricot = "#ff9134", cream = "#fff2d9";
    const fluff = "#ffe2bc", ink = "#231822", sock = "#39252b", teal = "#009794", mint = "#60e5c3";
    const mix = (a, b, t) => "#" + [1, 3, 5].map(i => {
      const channel = c => parseInt(c.slice(i, i + 2), 16);
      return Math.round(lerp(channel(a), channel(b), clamp(t))).toString(16).padStart(2, "0");
    }).join("");
    const oval = (at, r, color, turn, detail = 14, rough = .79) =>
      ball(r, { color, rough }, { at, turn, detail });
    const line = (points, radii, color) => pipe(points, radii, { color }, { detail: 9 });

    // Loft a coloured skin along a set of cross-sections. Each row is the
    // centre (x,y,z) and two radii. The brush follows its own curved axis.
    function coat(axis, rows, paint, sides = 22, steps = 3) {
      const pos = [], idx = [], colors = [];
      const n = (rows.length - 1) * steps;
      const sample = t => {
        const i = min(Math.floor(t), rows.length - 2), u = t - i;
        const knot = j => rows[min(rows.length - 1, max(0, j))];
        return rows[i].map((b, j) => {
          const a = knot(i - 1)[j], c = knot(i + 1)[j], d = knot(i + 2)[j];
          return b + .5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
        });
      };
      let across = [1, 0, 0];
      for (let i = 0; i <= n; i++) {
        const t = i / steps, [x, y, z, w, h] = sample(t);
        let up = axis === "y" || axis === "scarf" ? [0, 0, 1] : [0, 1, 0];
        if (axis === "tail") {
          const before = sample(max(0, t - .01));
          const [a, b, c] = sample(min(rows.length - 1, t + .01)).map((v, k) => v - before[k]);
          // Transport the previous section's width around the bend.
          const d = hypot(a, b, c), normal = [a / d, b / d, c / d];
          const dot = across.reduce((v, x, j) => v + x * normal[j], 0);
          const next = across.map((x, j) => x - normal[j] * dot);
          const len = hypot(...next);
          across = next.map(x => x / len);
          up = across.map((_, j) => across[(j + 1) % 3] * normal[(j + 2) % 3] -
            across[(j + 2) % 3] * normal[(j + 1) % 3]);
        }
        // The first and last sections each close on a single point.
        const start = colors.length;
        for (let j = 0; j < (!i || i === n ? 1 : sides); j++) {
          const angle = PI * 2 * j / sides, u = sin(angle), v = cos(angle);
          const p = [x, y, z].map((value, k) => value + w * u * across[k] + h * v * up[k]);
          if (axis === "scarf") p[1] -= h * (.174 * v + .066 * u + .061 * max(0, v) ** 6);
          pos.push(...p);
          colors.push(paint(i / n, u, v, p, angle));
        }
        if (i) for (let j = 0; j < sides; j++) {
          const a = start + j, b = start + (j + 1) % sides;
          if (i === 1) idx.push(0, b, a);
          else if (i === n) idx.push(a - sides, b - sides, start);
          else idx.push(a - sides, b - sides, a, b - sides, b, a);
        }
      }
      return mesh({ pos, idx, colors }, { color: "#ffffff", rough: .83 }, { crease: 110 });
    }

    const spine = coat("z", [
      [0, .002, -.596, 0, 0], [0, -.006, -.537, .135, .144], [0, -.008, -.375, .194, .207],
      [0, .003, -.21, .17, .187], [0, .018, -.037, .155, .169], [0, .011, .134, .177, .197],
      [0, .01, .285, .197, .232], [0, .043, .405, .178, .214], [0, .065, .515, .122, .147],
      [0, .076, .57, 0, 0],
    ], (t, u, v, p) => {
      const saddle = .12 + .72 * v - .29 * t + .075 * sin(52 * p[2] + 4 * v);
      const fur = mix(mix(copper, apricot, .15 - .42 * v), rust, saddle);
      return mix(fur, fluff, 6 * (max(-.49 - v, p[2] * 3 - 1.34 - .8 * v)));
    }, 28);
    const brush = coat("tail", [
      [0, 0, .114, 0, 0], [0, .025, -.049, .113, .126], [.023, -.014, -.238, .136, .148],
      [.082, -.054, -.432, .162, .177], [.132, -.063, -.636, .175, .194],
      [.192, .013, -.81, .161, .18], [.247, .134, -.916, .121, .151],
      [.283, .264, -.96, .081, .099], [.283, .374, -.97, .038, .047], [.253, .458, -.961, 0, 0],
    ], (t, u, v, p, a) => {
      const red = mix(rust, copper, .23 + 1.52 * t - .31 * v);
      const shade = mix(red, apricot, .08 + .53 * t + .045 * cos(9 * a));
      return mix(shade, mix(fluff, "#fffbf2", .5 + .4 * v), 43 * (t - .592 + .022 * cos(7 * a) - .018 * v));
    }, 32, 5);

    const skull = coat("z", [
      [0, 0, -.246, 0, 0], [0, -.009, -.206, .165, .137], [0, .005, -.119, .234, .19],
      [0, .012, -.019, .265, .218], [0, .01, .064, .261, .206], [0, .005, .137, .226, .177],
      [0, -.003, .18, .189, .146], [0, -.03, .224, .144, .108], [0, -.059, .268, .112, .078],
      [0, -.065, .315, .085, .06], [0, -.06, .358, .047, .035], [0, -.061, .374, 0, 0],
    ], (t, u, v, [x, y, z]) => {
      const brow = pulse(Math.abs(x), .127, .054) * pulse(z, .146, .063);
      const red = mix(mix(copper, rust, .64 * brow + .21 * pulse(x, 0, .08)), apricot,
        .26 + .28 * v - .25 * brow + .085 * sin(42 * x) ** 2);
      const mask = -.08 + .083 * u * u + .05 * pulse(z, .08, .09) * u * u + .005 * sin(68 * z);
      return mix(red, cream, .5 + 31 * (mask - y));
    }, 52, 5);
    const face = [skull,
      oval([0, -.105, .257], [.082, .041, .084], cream, [7, 0, 0], 20),
      oval([0, -.045, .356], [.055, .038, .046], ink, [12, 0, 0], 22, .3),
      oval([-.013, -.022, .39], [.017, .006, .005], "#b9aab2", [-32, 0, -12], 10),
      line([[-.045, .153, .01], [-.035, .207, -.065], [-.011, .245, -.156]], [.044, .034, .001], copper),
      line([[.026, .146, .008], [.046, .208, -.053], [.063, .23, -.122]], [.041, .031, .001], "#ed6822"),
    ];
    for (const s of [-1, 1]) {
      const side = s > 0 ? "Left" : "Right";
      const ear = coat("y", [
        [0, -.062, 0, 0, 0], [0, .014, 0, .115, .073], [s * .006, .083, 0, .117, .063],
        [s * .014, .169, -.003, .085, .043], [s * .021, .253, -.008, .044, .028],
        [s * .024, .299, -.02, .018, .015], [s * .022, .316, -.024, 0, 0],
      ], (t, u, v) => {
        const inner = clamp((v - .56 - .25 * t) * 12) * clamp((.635 - t) * 23);
        const fur = mix(copper, ink, max(24 * (t - .611 + .12 * u * u), -2.3 * v + .4));
        const blush = mix("#ffd2ad", "#722538", .09 + 1.33 * t);
        return mix(fur, mix("#ffc579", blush, (v - .746) * 8), inner);
      }, 28, 4);
      face.push(group({ name: side + "Ear", at: [s * .153, .121, -.052], turn: [-6, s * 14, -s * 18] },
        ear,
        line([[0, .005, .038], [s * .02, .062, .067], [s * .041, .125, .061]], [.032, .025, .001], fluff),
        line([[0, .003, .034], [-s * .028, .047, .07], [-s * .041, .101, .064]], [.034, .025, .001], cream)));
      face.push(group({ name: side + "Eye", at: [s * .123, .027, .205], turn: [-10, s * 39, s * 8] },
        oval([0, 0, 0], [.06, .056, .026], ink, 0, 22, .45),
        oval([0, -.005, .011], [.051, .047, .019], "#c86b1f", 0, 20, .46),
        oval([0, .008, .017], [.044, .043, .019], "#181321", 0, 20, .4),
        oval([-.015, .024, .035], [.012, .012, .006], "#fffdf4", 0, 12),
        oval([.019, -.017, .03], .0045, "#ffd48f", 0, 8),
        line([[s * .028, .04, .008], [s * .053, .027, .004], [s * .073, .043, -.007]], [.011, .009, .001], ink)));
      face.push(
        oval([s * .122, .111, .165], [.039, .015, .014], "#ffd08b", [-26, s * 31, s * 9]),
        line([[0, -.104, .352], [s * .051, -.11, .323], [s * .09, -.102, .283],
          [s * .111, -.088, .253], [s * .119, -.079, .24]], [.002, .0048, .004, .003, .001], "#532b29"),
        oval([s * .103, -.046, .276], .005, "#ae603f", 0, 8),
        oval([s * .115, -.054, .26], .004, "#ae603f", 0, 8),
        line([[s * .133, -.028, .056], [s * .218, -.027, .024], [s * .293, -.008, -.075]],
          [.081, .054, .001], cream),
        line([[s * .127, -.076, .051], [s * .214, -.082, .004], [s * .271, -.099, -.073]],
          [.069, .054, .001], fluff));
    }
    const head = group({ name: "Head", at: [0, .324, .504], turn: [-5, 11, -3] }, face);
    const bib = coat("y", [
      [0, -.193, .406, 0, 0], [0, -.099, .376, .135, .161], [0, .038, .361, .179, .219],
      [0, .148, .349, .187, .212], [0, .23, .411, .173, .181], [0, .339, .459, 0, 0],
    ], (t, u, v) => mix(copper, cream, (v - .135 - .15 * t) * 7), 26);
    const scarf = coat("scarf", [
      [0, .008, .389, 0, 0], [0, .025, .381, .178, .219], [0, .056, .374, .205, .239],
      [0, .093, .367, .207, .238], [0, .134, .372, .213, .241], [0, .155, .381, .196, .218], [0, .176, .39, 0, 0],
    ], (t, u, v) => mix(mix("#00566a", teal, .24 + .72 * t), mint, .39 * wave(3 * t - .12) + .19 + .48 * pulse(t, .24, .025)), 30);
    const ribbons = group({ name: "Ribbons", at: [.176, .111, .284] },
      oval([.012, -.016, .011], [.048, .062, .071], teal),
      coat("z", [[0, 0, .046, 0, 0], [.045, .004, -.06, .019, .054],
        [.064, .042, -.207, .016, .061], [.092, .018, -.352, .014, .057], [.077, .014, -.469, 0, 0]],
      (t, u, v) => mix(mix("#006f79", teal, .7 + .55 * v), mint, .83 * pulse(t, .748, .042)), 14, 6),
      coat("z", [[0, 0, .044, 0, 0], [.045, -.032, -.06, .023, .05],
        [.086, -.073, -.19, .019, .045], [.067, -.128, -.321, 0, 0]],
      (t, u, v) => mix("#046274", teal, v + .6), 12));
    const brooch = group({ at: [.091, .025, .586], turn: [0, 27, -10] },
      Array.from({ length: 5 }, (_, i) => group({ turn: [0, 0, i * 72] },
        oval([0, .037, .009], [.023, .032, .018], "#fff5d5", 0, 12))),
      oval([0, 0, .022], [.027, .027, .022], "#ffb52b", 0, 14, .34));

    const limbs = [];
    for (const leg of legs) {
      const [side,, rear] = leg, j = joints(leg, "", 0);
      const upper = rear ? .139 : .108;
      const limb = (i, bone, part) => {
        const { at, angle, length } = link(j, i);
        limbs.push(group({ name: side + bone, at, turn: [angle, 0, 0], scale: [1, length, 1] }, part));
      };
      limb(0, "Upper", coat("y", [
        [0, .39, 0, 0, 0], [0, .18, 0, upper * .83, upper], [0, -.16, 0, upper, 1.19 * upper],
        [0, -.58, 0, upper * .71, upper * .72], [0, -.95, 0, .055, .064], [0, -1.198, 0, 0, 0],
      ], (t, u, v) => mix(mix(rust, copper, .53 + .68 * t), apricot, .11 * v + .16 * t), 18));
      limb(1, "Lower", coat("y", [
        [0, .285, 0, 0, 0], [0, .028, 0, .056, .059], [0, -.255, 0, .052, .052],
        [0, -.678, 0, .039, .042], [0, -.985, 0, .038, .039], [0, -1.155, 0, 0, 0],
      ], (t, u, v) => mix(copper, sock, (t - .38 + .08 * v) * 6), 16));
      limb(2, "Ankle", coat("y", [
        [0, .287, 0, 0, 0], [0, .007, 0, .039, .04], [0, -.481, 0, .037, .04],
        [0, -.952, 0, .046, .047], [0, -1.212, 0, 0, 0],
      ], t => mix(sock, ink, t), 14));
      limbs.push(group({ name: side + "Foot", at: j[3] },
        oval([0, 0, .028], [.064, .061, .098], ink, 0, 16),
        [-1, 0, 1].map(n => oval([.031 * n, -.014, .082 - .008 * n * n], [.029, .039, .045], "#2c1d25", 0, 10))));
    }
    return group({ name: "Root" },
      group({ name: "Back", at: [0, .61, 0] }, spine, bib, scarf, ribbons, brooch, head,
        group({ name: "Brush", at: [0, .007, -.474] }, brush)), limbs);
  }

  window.sculpture = {
    build,
    clips: { Idle: animation("Idle", 3.75), Run: animation("Run", runSeconds), Jump: animation("Jump", .72) },
  };
})();

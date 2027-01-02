const TAU = Math.PI * 2;
window.examples = {
  title: "Camp fire",
  summary: "Flames that burn in a loop, from embers to a tall blaze, upright or blown to one side.",
  use: "Draw picture(time) where something burns, with the bottom edge on the ground. Raise height when fuel is added and change lean with the wind.",
  values: ["heat"], colors: ["#00000000", "#8a1c0acc", "#e8590c", "#ffc933", "#fffbe0"],
  frames: 8, seconds: 0.8, loop: true, wrap: [false, false],
  traits: { height: "embers to a tall blaze", lean: "blown to the left, upright, blown to the right" },
  sample(random) {
    const height = random(), lean = random(), tall = .45 + .45 * height, tilt = (lean - .5) * .5, n = 3 + Math.floor(random() * 3);
    const tongues = Array.from({ length: n }, (_, i) => [(i + .5) / n * .5 + .25, .5 + .5 * random(), random(), .07 + .05 * random()]);
    return {
      traits: { height, lean },
      at(x, y, t) {
        const up = 1 - y;
        let v = 0;
        for (const [cx, h, p, w] of tongues) {
          const top = tall * h * (1 + .25 * Math.sin(TAU * (t + p))), k = up / top;
          if (k > 1.2) continue;
          const mid = cx + tilt * up + .06 * Math.sin(TAU * (t - up * 1.5 + p)) * up * 2, half = w * (1 - Math.min(1, k) * .8) + .01;
          v += Math.max(0, 1 - k) * Math.exp(-(((x - mid) / half) ** 2)) * 1.6;
        }
        return Math.min(1, v);
      },
    };
  },
};

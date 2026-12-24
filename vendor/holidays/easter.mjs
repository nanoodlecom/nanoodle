// Easter, from Good Friday to Easter Sunday: painted eggs hidden around the workflow, and a basket that collects one for every result.
import { dress, svgUrl, moving, lettering } from "./stage.mjs";

const GREETING = "Happy Easter";
const pastel = ["#cbb8ff", "#ffb8dc", "#ffe39a", "#aef0d0", "#aee6ff"];
const line = `fill="none" stroke-linecap="round" stroke-linejoin="round"`;
const wave = (x, y, step, lift, n) => `M${x} ${y}q${step/2} ${-lift} ${step} 0${`t${step} 0`.repeat(n-1)}`;

// Five eggs, each painted with wires, ports or little cards. About 26 by 34, centered on 0,0.
const SHELL = "M0-17C8-17 13-5 13 3C13 12 7 17 0 17S-13 12-13 3C-13-5-8-17 0-17Z";
const PAINT = [
  `<path d="M-14-4C-8-11-4 4 2-3S10-8 14-4" stroke="#fff"/><path d="M-14 5C-8-2-4 13 2 6S10 1 14 5" stroke="#7a5be0"/><g fill="#7a5be0" stroke="#fff" stroke-width="1.200"><circle cx="-5" cy="-3.500" r="2.800"/><circle cx="6" cy="4" r="2.800"/></g>`,
  `<path d="M-14 1-9-5-4 1 1-5 6 1 11-5 15 0" stroke="#d6428d"/><path d="M-14 8-9 2-4 8 1 2 6 8 11 2 15 7" stroke="#fff"/><g fill="#d6428d"><circle cx="-4" cy="-10" r="1.500"/><circle cx="3" cy="-11" r="1.500"/><circle cx="-1" cy="13" r="1.500"/></g>`,
  `<path d="M-14-7Q0-3 14-7" stroke="#f0784f"/><path d="M-14 8Q0 13 14 8" stroke="#19a08c"/><path d="M-14 1Q0 5 14 1" stroke="#fff" stroke-width="7"/><g fill="#7a5be0"><circle cx="-8" cy="2" r="2"/><circle cy="3" r="2"/><circle cx="8" cy="2" r="2"/></g>`,
  `<path d="M-2-4C5-4-3 6 3 6" stroke="#0f7f63" stroke-width="2"/><g fill="#fff" stroke="#0f7f63" stroke-width="1.600"><rect x="-10" y="-8" width="8" height="7" rx="1.500"/><rect x="2" y="2.500" width="8" height="7" rx="1.500"/></g><g fill="#d6428d"><circle cx="4" cy="-9" r="1.600"/><circle cx="-5" cy="8" r="1.600"/><circle cx="8" cy="-3" r="1.300"/></g>`,
  `<g fill="#fff" stroke="#2585c4" stroke-width="1.800"><circle cx="-6" cy="-6" r="2.600"/><circle cx="4" cy="-9" r="2.200"/><circle cx="1" cy="1" r="3.200"/><circle cx="-8" cy="5" r="2.200"/><circle cx="9" cy="3" r="2.200"/><circle cx="3" cy="11" r="2.600"/></g>`,
];
const shell = `<clipPath id="hd-shell"><path d="${SHELL}"/></clipPath>`;
const egg = i => `<path d="${SHELL}" fill="${pastel[i]}"/><g clip-path="url(#hd-shell)" fill="none" stroke-width="2.600" stroke-linejoin="round">${PAINT[i]}<path d="M13-2C13 13 4 17-4 17Q10 22 16 10Z" fill="#1b1440" opacity=".16"/></g><path d="M-7-6Q-5-12-2-13" stroke="#fff" stroke-width="2" stroke-linecap="round" fill="none" opacity=".85"/>`;
const use = (i, x, y, k = 1, turn = 0) => `<use href="#hd-egg-${i}" transform="translate(${x} ${y}) rotate(${turn}) scale(${k})"/>`;

// What hides along the top of a card. The strip ends just inside the card's edge.
const tuft = `<path d="M8 34Q8 27 4 23M12 34Q12 25 14 20M17 34Q18 28 23 25M40 34Q39 28 35 26M45 34Q45 25 43 19M49 34Q49 28 54 24" fill="none" stroke="#3ddc97" stroke-width="2" stroke-linecap="round"/>`;
const hidden = (i, turn) => svgUrl(`<svg viewBox="0 0 58 36"><defs>${shell}</defs><g transform="translate(29 22) rotate(${turn}) scale(.9)">${egg(i)}</g>${tuft}</svg>`);
const whole = i => svgUrl(`<svg viewBox="0 0 58 36"><defs>${shell}</defs><g transform="translate(29 18)">${egg(i)}</g></svg>`);
const peeking = svgUrl(`<svg viewBox="0 0 58 36"><g fill="#241d38" stroke="#cbb8ff" stroke-width="2.200" stroke-linecap="round"><path d="M22 23C14 14 13 3 18 2S27 12 27 21M31 21C31 12 36 1 41 3S44 15 36 23"/><path d="M14 36C14 16 44 16 44 36"/></g><path d="M19 7Q19 13 23 19M39 7Q39 13 35 19" stroke="#ffb8dc" stroke-width="2.200" stroke-linecap="round" fill="none"/><circle cx="24" cy="29" r="1.900" fill="#fff"/><circle cx="34" cy="29" r="1.900" fill="#fff"/></svg>`);
const card = (ids, art, full, place) => {
  const some = `#editor[data-day="easter"] .node${ids.length ? `:is(${ids.map(n=> `[data-id$="${n}"]`).join()})` : ""}`;
  return `${some}::before{ background-image:${art}; ${place} } ${full ? `${some}.sel::before{ background-image:${full} }` : ""}`;
};

const css = `
#editor[data-day="easter"] .node::before{ content:""; position:absolute; z-index:1; top:-30px; width:53px; height:33px; background:center/contain no-repeat }
${card([], hidden(0, -10), whole(0), "left:12px")}
${card([2, 7], hidden(2, 12), whole(2), "left:58%")}
${card([3, 8], peeking, "", "left:16%")}
${card([4, 9], hidden(1, -14), whole(1), "left:auto; right:64px")}
${card([5, 0], hidden(4, 8), whole(4), "left:22px")}
${card([6], hidden(3, 14), whole(3), "left:50%")}
#editor[data-day="easter"] .node.sel::before{ opacity:0 }
/* Little eggs under the wires. Each is a round dot with a smaller one on top of it, so five colors take ten lines. */
#holidays .hd-wires path[style]{ stroke-dasharray:0 calc(var(--hd-gap)*5); stroke-dashoffset:calc(var(--hd-gap)*(9.5 - var(--i))) }
#holidays .hd-wires path[style]:nth-child(n+6){ stroke-width:calc(var(--hd-size)*.72); transform:translateY(calc(var(--hd-size)*-.36)) }
/* Clear of the two buttons in the corner of a phone. */
@container (max-width:480px){ #holidays .hd-aside{ transform:translateX(106px) } #holidays .hd-wide{ display:none } }
@media (prefers-reduced-motion:no-preference){
  /* A card you pick up gives its egg away. The rabbit ducks. */
  #editor[data-day="easter"] .node.sel::before{ animation:hd-hop .8s ease-out }
  #editor[data-day="easter"] .node:is([data-id$="3"],[data-id$="8"]).sel::before{ animation:hd-duck .35s ease-in }
  @keyframes hd-hop{ 0%{ opacity:1; translate:0 2px } 45%{ opacity:1; translate:6px -26px; rotate:24deg } 70%{ opacity:1; translate:10px -16px; rotate:38deg } to{ opacity:0; translate:14px -2px; rotate:60deg } }
  @keyframes hd-duck{ from{ opacity:1; clip-path:inset(0); translate:0 0 } to{ opacity:1; clip-path:inset(0 0 100%); translate:0 30px } }
  #holidays .hd-laid.new{ transform-box:fill-box; transform-origin:50% 100%; animation:hd-lay .8s cubic-bezier(.3,.7,.4,1) }
  @keyframes hd-lay{ from{ transform:translateY(-70px) rotate(-50deg); opacity:0 } 55%{ transform:none; opacity:1 } 72%{ transform:translateY(-7px) rotate(7deg) } }
  #holidays .hd-live .hd-wires path[style]{ animation:none }
  #holidays .hd-running .hd-wires path[style]{ animation:hd-roll 1.4s steps(5) infinite }
  @keyframes hd-roll{ to{ stroke-dashoffset:calc(var(--hd-gap)*(4.5 - var(--i))) } }
  #holidays .hd-ear{ transform-box:fill-box; transform-origin:70% 100% }
  #holidays .hd-live .hd-ear{ animation:hd-ear 5s steps(3) infinite }
  @keyframes hd-ear{ 0%,86%,100%{ transform:none } 91%{ transform:rotate(-9deg) } }
}`;

const shapes = {
  egg(g){ g.moveTo(0, -.5); g.bezierCurveTo(.24, -.5, .38, -.15, .38, .09); g.bezierCurveTo(.38, .35, .2, .5, 0, .5); g.bezierCurveTo(-.2, .5, -.38, .35, -.38, .09); g.bezierCurveTo(-.38, -.15, -.24, -.5, 0, -.5); },
  // the round half of a shell, broken along the middle
  half(g){ g.moveTo(-.5, 0); for(const [x, y] of [[-.3, -.14], [-.1, .04], [.1, -.14], [.3, .04], [.5, -.1]]) g.lineTo(x, y); g.bezierCurveTo(.52, .4, .25, .62, 0, .62); g.bezierCurveTo(-.25, .62, -.52, .4, -.5, 0); },
  butterfly(g){
    const k = .3 + .7*Math.abs(Math.sin(performance.now()/170));
    for(const x of [-k, k]){ g.moveTo(0, .1); g.bezierCurveTo(x*.2, -.55, x*.75, -.5, x*.55, -.05); g.bezierCurveTo(x*.6, .3, x*.25, .5, 0, .1); }
    g.rect(-.03, -.2, .06, .45);
  },
};
const butterfly = s => ({ shape:"butterfly", color:s.pick(pastel), size:s.between(13, 20), alpha:.8, x:s.editor.clientWidth*s.between(.05, .95), y:s.editor.clientHeight+10, vy:-s.between(20, 34), sway:s.between(26, 50), beat:s.between(.6, 1.2), face:s.between(-.3, .3), life:s.between(16, 24), fade:3 });
const tumble = s => i => ({ shape:i%3 ? "egg" : "star", color:s.pick(pastel), size:i%3 ? s.between(9, 15) : s.between(6, 10), pull:210, spin:s.between(-5, 5), life:1.9, speed:s.between(90, 260), angle:-Math.PI/2+s.between(-.9, .9) });

// Two eggs to begin with, then one for each result.
const LAID = [[214, 121, 0, -12], [262, 122, 1, 14], [238, 117, 2, 3], [225, 101, 4, -20], [253, 101, 3, 18], [197, 126, 3, -26], [279, 126, 4, 28], [239, 90, 1, -6], [212, 92, 2, -34], [266, 91, 0, 30]];
const basket = `<path d="M184 136C180 40 294 40 290 136" ${line} stroke="#8f6a45" stroke-width="6"/><path d="M184 136C180 40 294 40 290 136" ${line} stroke="#e8bd85" stroke-width="2.500" stroke-dasharray="7 6"/>
  ${LAID.map(([x, y, i, turn], n)=> `<g class="hd-laid" data-n="${n}" hidden>${use(i, x, y, 1.05, turn)}</g>`).reverse().join("")}
  <path d="M180 134H294L282 184Q280 190 274 190H200Q194 190 192 184Z" fill="#2c2230"/>
  <g ${line} stroke-width="3"><path d="${wave(185, 147, 13, 9, 8)}" stroke="#e8bd85"/><path d="${wave(187, 158, 12.500, -9, 8)}" stroke="#c4935d"/><path d="${wave(190, 169, 12, 9, 8)}" stroke="#e8bd85"/><path d="${wave(193, 180, 11.200, -9, 8)}" stroke="#c4935d"/><path d="M194 189Q237 193 280 189" stroke="#e8bd85"/>
  <path d="${wave(177, 135, 15, 10, 8)}" stroke="#ffb8dc"/><path d="${wave(177, 135, 15, -10, 8)}" stroke="#cbb8ff"/></g>
  <g ${line} stroke="#aee6ff" stroke-width="2.600"><path d="M238 64C222 46 210 56 216 66S232 70 238 64C254 46 266 56 260 66S244 70 238 64M238 64Q232 78 224 82M238 64Q244 78 254 80" fill="#aee6ff" fill-opacity=".2"/></g><use href="#fest-bead" x="238" y="64" color="#ffb8dc"/>`;

// One line from the port by its tail to the port in its hip.
const HARE = "M16 188C34 190 46 190 54 182C36 180 36 158 54 160C54 130 74 114 98 106C108 102 110 96 106 88M128 81C150 81 164 92 164 104C164 116 150 121 135 120C143 136 142 152 137 168C136 178 142 181 152 181C160 182 158 189 150 189H92C70 189 66 146 96 142C120 140 128 166 110 174C100 177 94 168 101 162";
const hare = `<g ${line} stroke="url(#hd-fur)" stroke-width="3.600"><g class="hd-ear"><path d="M108 90C92 72 82 38 94 32C108 28 114 62 118 82" fill="#1a1a2b"/><path d="M98 44Q102 62 110 78" stroke="#ffb8dc" stroke-width="2.200"/></g>
  <path d="M116 82C112 52 118 22 131 24C144 28 137 62 130 83" fill="#1a1a2b"/><path d="M129 36Q130 56 124 74" stroke="#ffb8dc" stroke-width="2.200"/><path d="M54 182C36 180 36 158 54 160C54 130 74 114 98 106C108 102 110 96 106 88L128 81C150 81 164 92 164 104C164 116 150 121 135 120C143 136 142 152 137 168C136 178 142 181 152 181C160 182 158 189 150 189H60Z" fill="#1a1a2b" stroke="none"/><path d="${HARE}"/></g>
  <circle cx="140" cy="98" r="3" fill="#fff"/><circle cx="163" cy="103" r="3.200" fill="#ff8fc6"/><path d="M151 108 134 105M151 111 135 113" stroke="#cbb8ff" stroke-width="1.400" stroke-linecap="round"/><use href="#fest-bead" x="16" y="188" color="#cbb8ff"/><use href="#fest-bead" x="101" y="162" color="#ffe39a"/>`;

const tulip = (x, y, k, ink) => `<g transform="translate(${x} ${y}) scale(${k})" ${line} stroke-width="2.500"><path d="M0 4Q-3-12 0-26M0 0C-8-2-12-10-12-18M0 0C7-3 10-9 11-14" stroke="#2f9d78"/><path d="M-8-40C-9-30-7-25 0-25S9-30 8-40L4-34 0-41-4-34Z" fill="${ink}" fill-opacity=".3" stroke="${ink}"/></g>`;
const grass = (x, y) => `<path d="M${x} ${y}q0-8-5-12m9 12q0-10 3-15m2 15q1-7 7-10" ${line} stroke="#2f8d6c" stroke-width="2"/>`;
const small = `<g ${line} stroke="#e6dcff" stroke-width="2.400"><path d="M-22 0C-30-1-30-12-22-11C-22-24-10-30 0-31C-10-44-12-55-6-55S4-42 5-34C6-46 12-54 16-51S16-38 11-32C22-32 25-22 17-19C13-17 12-12 13-6C14-1 20-3 21 0H-8C-18 0-16-16-5-15S4-3-2-3" fill="#1c2436"/></g><circle cx="14" cy="-26" r="1.600" fill="#fff"/>`;
const meadow = `<svg class="hd-ground" height="104" viewBox="0 0 1440 104" preserveAspectRatio="xMidYMax slice"><path d="M0 70C180 26 340 40 530 62S880 40 1080 56S1330 34 1440 58V104H0Z" fill="#10211f"/>
  ${[[286, 54, .85, 1], [312, 56, 1.05, 2], [336, 58, .8, 0], [446, 62, .9, 4], [548, 70, .9, 1], [574, 70, 1.1, 0], [838, 62, 1, 2], [860, 62, .75, 1], [1010, 60, .9, 0], [1118, 62, 1.1, 1], [1144, 62, .85, 2], [1210, 58, .9, 4]].map(([x, y, k, i])=> tulip(x, y, k, pastel[i])).join("")}
  <g class="hd-aside"><g class="hd-bunny" transform="translate(614 74)">${small}</g></g>
  <path d="M0 86C200 56 420 66 640 82S1130 88 1440 72V104H0Z" fill="#152d28"/><path d="M0 86C200 56 420 66 640 82S1130 88 1440 72" fill="none" stroke="#37705f" stroke-width="1.600"/>
  ${use(3, 384, 68, .7, -16)}<g class="hd-wide">${use(1, 662, 84, .66, 14)}</g>${use(2, 764, 84, .74, -12)}${use(4, 972, 85, .7, 18)}
  ${[368, 398, 480, 646, 680, 728, 748, 780, 956, 990, 1080, 1180].map((x, i)=> grass(x, [73, 74, 77, 84, 85, 87, 88, 88, 88, 88, 88, 86][i])).join("")}</svg>`;
// Four hops along the meadow, and back the next time the scene wakes.
function hop(s, far = 4){
  const bunny = s.root.querySelector(".hd-bunny");
  if(!bunny || !moving()) return;
  const from = s.at || 0, to = from ? 0 : 1, look = to ? 1 : -1, steps = [];
  for(let i = 0; i<=far*2; i++){
    const x = 614 + 112*(from + (to-from)*i/(far*2));
    steps.push({ transform:`translate(${x}px,${74-(i%2)*17+x*.003}px) scale(${look},1) rotate(${i%2 ? -8 : 0}deg)`, easing:i%2 ? "ease-in" : "ease-out" });
  }
  s.at = to;
  bunny.getAnimations().forEach(a=> a.cancel());
  bunny.animate(steps, { duration:far*760, fill:"forwards" });
}

const hanging = [[69, 60, 24, 1, 6], [117, 67, 12, 4, -8], [215, 50, 30, 2, -5], [272, 52, 14, 0, 8]];

const easter = {
  id:"easter", css, shapes,
  hat:{ w:24, h:17, x:1, y:-13, svg:`<svg viewBox="0 0 34 24"><g fill="#f4ecff" stroke="#cbb8ff" stroke-width="1.600" stroke-linejoin="round"><path d="M7 23C1 14 1 3 6 2S15 12 14 23Z"/><path d="M17 23C17 13 20 4 26 4C34 4 34 13 30 13C26 12 25 17 24 23Z"/></g><path d="M8 7Q8 14 11 20M27 8Q22 11 20.500 20" fill="none" stroke="#ff9fd0" stroke-width="2.400" stroke-linecap="round"/></svg>` },
  wires:{ colors:[...pastel, ...pastel], gap:21, size:8.5, drop:7.5 },
  tip:`<path d="M0 0V6" stroke="#aebbd6" stroke-width="1.500"/><use href="#hd-egg-1" transform="translate(0 20) rotate(8) scale(.85)"/>`,
  scene:t => `<div class="fest-night hd-scene"><svg class="fest-left" viewBox="0 0 320 214"><defs>${shell}${pastel.map((_, i)=> `<g id="hd-egg-${i}">${egg(i)}</g>`).join("")}<linearGradient id="hd-fur" gradientUnits="userSpaceOnUse" x1="20" y1="180" x2="160" y2="40"><stop stop-color="#cbb8ff"/><stop offset=".55" stop-color="#f0dcff"/><stop offset="1" stop-color="#ffb8dc"/></linearGradient></defs>
      <g class="fest-ornaments">${lettering(t(GREETING), 46)}${hanging.map(([x, y, drop, i, turn])=> `<path d="M${x} ${y}v${drop}" stroke="#7d8dad" stroke-width="1.300"/><g transform="translate(${x} ${y+drop})"><path d="M0 0q-9-7-8 0t8 0q9-7 8 0t-8 0" ${line} stroke="${pastel[(i+2)%5]}" stroke-width="1.800"/>${use(i, 0, 18, 1, turn)}</g>`).join("")}
      <use href="#fest-star" x="164" y="96" color="#ffe39a"/><use href="#fest-star" x="30" y="100" color="#aee6ff"/><use href="#fest-star" x="300" y="112" color="#ffb8dc"/></g></svg>
    <svg class="fest-right" viewBox="0 0 320 214"><g class="fest-ornaments">${hare}${basket}<use href="#fest-star" x="60" y="66" color="#ffe39a"/><use href="#fest-star" x="176" y="48" color="#aee6ff"/><use href="#fest-star" x="304" y="92" color="#cbb8ff"/></g></svg></div>${meadow}`,
  count(s, { results }){
    const n = Math.min(LAID.length, 2+results), before = s.laid;
    s.laid = n;
    for(const g of s.root.querySelectorAll(".hd-laid")){
      const i = +g.dataset.n;
      g.toggleAttribute("hidden", i>=n);
      g.classList.toggle("new", before!=null && i>=before && i<n);
    }
  },
  live(s, ms){ for(let i = 0; i<7; i++) s.later(()=> s.sky.launch(butterfly(s)), i*ms/8); s.later(()=> hop(s), 5000); },
  // A connection made by hand cracks an egg open.
  spark(s, x, y){
    const ink = s.pick(pastel);
    s.sky.burst(x, y, i=> ({ shape:"half", color:ink, size:20, face:i ? .5 : Math.PI-.4, angle:i ? .7 : -2.4, speed:120, pull:140, life:1.1 }), 2);
    s.sky.burst(x, y, i=> ({ shape:i%2 ? "star" : "dot", color:s.pick(pastel), size:i%2 ? s.between(8, 14) : 5, speed:s.between(50, 170), pull:60, life:1.4 }), 20);
  },
  done(s){
    const box = s.root.querySelector(".fest-right .hd-laid:not([hidden])")?.getBoundingClientRect(), view = s.editor.getBoundingClientRect();
    if(box?.width) s.sky.burst(box.left-view.left+box.width/2, box.top-view.top, tumble(s), 34);
    hop(s);
    for(let i = 0; i<5; i++) s.later(()=> s.sky.launch(butterfly(s)), i*500);
  },
};

export default (id, page) => dress(easter, page);

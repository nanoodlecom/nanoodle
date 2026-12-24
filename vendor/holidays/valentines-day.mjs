// Valentine's Day. Here connections are the love story: two cards lean on each other, and the wire between them
// loops into a heart. A heart flower grows beside them for every connection in the open workflow.
import { dress, svgUrl, lettering } from "./stage.mjs";

const GREETING = "Happy Valentine’s Day";
// Pinks that lean to purple. The editor's own red means an error or a stop.
const pinks = ["#ff79c6", "#ffa6d2", "#ffd3e6", "#e65aa8", "#c9a2ff"];
const HEART = "M0 7C-3 3-9 0-8-5S-1-9 0-4C1-9 7-10 8-5S3 3 0 7Z";
const heart = (x, y, k, ink, turn = 0) => `<path d="${HEART}" transform="translate(${x} ${y}) rotate(${turn}) scale(${k})" fill="${ink}" fill-opacity=".3" stroke="${ink}" stroke-width="${2/k}" stroke-linejoin="round"/>`;

const shapes = {
  heart(g){ g.moveTo(0, .45); g.bezierCurveTo(-.2, .2, -.58, 0, -.5, -.3); g.bezierCurveTo(-.42, -.6, -.06, -.55, 0, -.22); g.bezierCurveTo(.06, -.55, .42, -.6, .5, -.3); g.bezierCurveTo(.58, 0, .2, .2, 0, .45); },
  petal(g){ g.moveTo(-.5, 0); g.bezierCurveTo(-.3, -.42, .3, -.4, .5, -.05); g.bezierCurveTo(.3, .25, -.25, .3, -.5, 0); },
};
const petal = s => ({ shape:Math.random()<.8 ? "petal" : "heart", color:s.pick(pinks), size:s.between(6, 12), vy:s.between(18, 38), sway:s.between(12, 30), beat:s.between(.6, 1.4), spin:s.between(-.9, .9), flip:Math.random()<.5, alpha:s.between(.45, .8), life:60 });
const bloom = (s, k = 1) => () => ({ shape:"heart", color:s.pick(pinks), size:s.between(7, 17)*k, face:s.between(-.5, .5), pull:-70, sway:14, drag:2.6, life:s.between(1.2, 2.2), fade:.9 });

// Hearts threaded on the real wires. They are one path, moved each time the editor draws its wires.
const cubic = (a, b, c, d, t) => a*(1-t)**3 + 3*b*t*(1-t)**2 + 3*c*t*t*(1-t) + d*t**3;
const bead = (x, y, k) => `M${x.toFixed(1)} ${(y+7*k).toFixed(1)}c${[-3, -4, -9, -7, -8, -12, 1, -5, 7, -4, 8, 1, 1, -5, 7, -6, 8, -1, 1, 5, -5, 8, -8, 12].map(n=> (n*k).toFixed(1)).join(" ")}z`;
function thread(s){
  const wires = document.getElementById("wires"), path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("class", "hd-hearts");
  s.root.querySelector(".hd-wires").append(path);
  s.thread = () => {
    if(s.root.classList.contains("hd-busy")) return;
    const lines = wires.querySelectorAll("path.wire"), k = typeof scale==="number" ? Math.min(1.1, Math.max(.4, scale**.7)) : 1;
    let d = "";
    if(lines.length<=160) for(const p of lines){
      const [x, y, x1, y1, x2, y2, x3, y3] = p.getAttribute("d").match(/[-\d.e]+/g).map(Number), n = Math.min(4, 1+Math.floor(Math.hypot(x3-x, y3-y)/(85*k)));
      for(let i = 1; i<=n; i++) d += bead(cubic(x, x1, x2, x3, i/(n+1)), cubic(y, y1, y2, y3, i/(n+1)), k*.9);
    }
    path.setAttribute("d", d);
  };
  const see = new MutationObserver(s.thread);
  see.observe(wires, { childList:true });
  s.stop.addEventListener("abort", ()=> see.disconnect());
}

// Where the flowers stand, how tall they are, and their color. The first ones keep the picture balanced.
const FLOWERS = [[-104, 36, 0], [106, 40, 4], [-122, 24, 2], [124, 25, 0], [-140, 41, 3], [141, 43, 1], [0, 13, 2], [-98, 18, 1], [98, 17, 3], [-154, 22, 1], [154, 20, 3]];
const flower = ([x, h, c], i) => `<g class="hd-flower" data-flower="${i}" hidden><g transform="translate(${163+x} 167)"><path d="M0 0C${i%2 ? -5 : 5}${-h*.4} ${i%2 ? 4 : -4}${-h*.6} 0${-h}" fill="none" stroke="#3aa88a" stroke-width="2.400" stroke-linecap="round"/>
  ${h>18 ? `<path d="M0-5C${i%2 ? "9-5 12-10 11-16 4-15 1-11" : "-9-5-12-10-11-16-4-15-1-11"} 0-5" fill="#3aa88a" fill-opacity=".25" stroke="#3aa88a" stroke-width="1.800" stroke-linejoin="round"/>` : ""}${heart(0, -h-4, .8, pinks[c], i%2 ? 9 : -9)}</g></g>`;
function garden(s, { links }){
  if(!s.thread) thread(s);
  s.thread();
  const n = Math.min(FLOWERS.length, Math.max(2, links)), before = s.flowers;
  s.flowers = n;
  for(const f of s.root.querySelectorAll(".hd-flower")){
    const i = +f.dataset.flower;
    f.toggleAttribute("hidden", i>=n);
    f.classList.toggle("new", before!=null && i>=before && i<n);
  }
}

// A small node card with its eyes closed.
const sweetheart = (x, turn, ink, port, side, body) => `<g transform="translate(${x} 131) rotate(${turn})"><rect x="-37" y="-31" width="74" height="62" rx="8" fill="#1a1a2b" stroke="${ink}" stroke-width="2.200"/><path d="M-37-23Q-37-31-29-31H29Q37-31 37-23V-17H-37Z" fill="${ink}" fill-opacity=".28"/>
  <path d="M-29-24h22" stroke="${ink}" stroke-width="3" stroke-linecap="round"/><circle cx="29" cy="-24" r="2" fill="${ink}"/>${body}<circle cx="${side*37}" cy="8" r="4.500" fill="${port}" stroke="#0b0d14" stroke-width="2"/></g>`;
const face = x => `<g transform="translate(${x} 3)" fill="none" stroke="#f3e9ff" stroke-width="2" stroke-linecap="round"><path d="M-13-3Q-9 1-5-3M5-3Q9 1 13-3M-4 5Q0 9 4 5"/><path d="M-17 4h1M16 4h1" stroke="#ff79c6" stroke-width="5" opacity=".7"/></g>`;
const LOOP = "M147 142C160 146 158 112 163 98C170 78 216 62 213 34C210 10 172 10 163 38C154 10 116 10 113 34C110 62 156 78 163 98C168 112 166 146 179 142";

const card = {
  letter:svgUrl(`<svg viewBox="0 0 44 27"><path d="M3 27V8Q3 5 6 5H38Q41 5 41 8V27Z" fill="#2b1f3a"/><path d="M3 27V8Q3 5 6 5H38Q41 5 41 8V27M4 6 22 19 40 6" fill="none" stroke="#ffb3d6" stroke-width="2" stroke-linejoin="round"/><path transform="translate(22 17) scale(.72)" d="${HEART}" fill="#ff79c6" stroke="#2b1f3a" stroke-width="2"/></svg>`),
  sprig:svgUrl(`<svg viewBox="0 0 44 27"><g fill="none" stroke-linecap="round"><path d="M20 27C20 19 13 20 12 14M22 27C22 17 31 20 31 11" stroke="#3aa88a" stroke-width="2.200"/></g><path transform="translate(11 11) scale(.85) rotate(-14)" d="${HEART}" fill="#ff79c6"/><path transform="translate(32 8.500) scale(.95) rotate(12)" d="${HEART}" fill="#c9a2ff"/></svg>`),
  bow:svgUrl(`<svg viewBox="0 0 44 27"><g fill="#46264a" stroke="#ff9ccd" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"><path d="M22 15C15 3 5 4 4 11S13 23 22 15ZM22 15C29 3 39 4 40 11S31 23 22 15Z"/><path d="M20 17 13 26M24 17 31 26" fill="none"/><circle cx="22" cy="15" r="3.500" fill="#ff9ccd"/></g></svg>`),
};
const at = "#editor[data-day=\"valentines-day\"] .node";

const house = (x, y, k, roof, flip) => `<g transform="translate(${x} ${y}) scale(${flip ? -k : k} ${k})"><path d="M-17 6V-16L0-30 17-16V6Z" fill="#271c38" stroke="#7a5a8c" stroke-width="1.600"/><path d="M-21-13 0-31 21-13" fill="none" stroke="${roof}" stroke-width="3.500" stroke-linecap="round" stroke-linejoin="round"/><rect x="3" y="-13" width="9" height="9" rx="1.500" fill="#ffc98a"/><rect x="-11" y="-11" width="8" height="17" rx="1.500" fill="#3a294d" stroke="#7a5a8c"/><path d="M-9-27V-37H-4" fill="none" stroke="#7a5a8c" stroke-width="3"/></g>`;
// A tree that is one noodle: up the trunk and round a heart.
const tree = (x, y, k, ink) => `<g transform="translate(${x} ${y}) scale(${k})" stroke-linecap="round" stroke-linejoin="round"><path d="M0-16C-8-26-24-32-21-45S-3-53 0-40C3-53 18-58 21-45S8-26 0-16Z" fill="${ink}" fill-opacity=".16" stroke="${ink}" stroke-width="2.600"/><path d="M0 2C2-6-2-10 0-16V-32M0-24 7-31M0-20-7-27" fill="none" stroke="${ink}" stroke-width="2.600"/></g>`;
// The line between two far-apart houses. A letter travels along it.
const LINE = "M437 48C520 92 610 78 690 58C706 54 714 48 720 40C728 28 716 20 710 28C704 20 692 28 700 40C706 48 714 54 730 58C820 80 940 86 1023 46";
const ground = `<svg class="hd-ground" height="104" viewBox="0 0 1440 104" preserveAspectRatio="xMidYMax slice"><path d="M0 70C170 34 330 44 500 66S880 84 1060 54S1340 42 1440 58V104H0Z" fill="#17131f"/>
  ${tree(296, 60, .86, "#c15a93")}${tree(338, 60, .62, "#8f74bf")}${house(424, 60, 1.05, "#ffa6d2")}${house(1036, 58, 1.05, "#c9a2ff", true)}${tree(1108, 56, .9, "#c15a93")}${tree(1150, 56, .66, "#8f74bf")}${tree(1206, 58, .74, "#c15a93")}
  <path d="M0 88C230 56 430 70 650 86S1130 92 1440 74V104H0Z" fill="#1f182b"/><path d="M0 88C230 56 430 70 650 86S1130 92 1440 74" fill="none" stroke="#5c4470" stroke-width="1.500"/>${tree(580, 88, .72, "#c15a93")}${tree(612, 88, .5, "#8f74bf")}${tree(772, 91, .66, "#8f74bf")}
  <path d="${LINE}" fill="none" stroke="#ff9ccd" stroke-width="2" stroke-linecap="round"/><use href="#fest-bead" x="437" y="48" color="#ffa6d2"/><use href="#fest-bead" x="1023" y="46" color="#c9a2ff"/>
  <g class="hd-post"><rect x="-10" y="-13" width="20" height="13" rx="2" fill="#2b1f3a" stroke="#ffd3e6" stroke-width="1.600"/><path d="M-9-12 0-5 9-12" fill="none" stroke="#ffd3e6" stroke-width="1.400"/><circle cy="-5" r="2.400" fill="#ff79c6"/></g></svg>`;

const day = {
  id:"valentines-day", shapes,
  hat:{ w:26, h:17, x:0, y:-13, svg:`<svg viewBox="0 0 26 17"><path d="M8 17C5 14 11 13 7 10M18 17C21 14 15 13 19 9" fill="none" stroke="#d8c8ee" stroke-width="1.600" stroke-linecap="round"/><path transform="translate(6 7) scale(.66) rotate(-12)" d="${HEART}" fill="#ff79c6"/><path transform="translate(20 5.500) scale(.66) rotate(12)" d="${HEART}" fill="#ff79c6"/></svg>` },
  css:`
${at}::before{ content:""; position:absolute; z-index:1; left:12px; top:-24px; width:38px; height:23px; background:${card.letter} center bottom/contain no-repeat }
${at}:is([data-id$="2"],[data-id$="5"],[data-id$="8"])::before{ background-image:${card.sprig}; left:auto; right:58px }
${at}:is([data-id$="3"],[data-id$="6"],[data-id$="9"])::before{ background-image:${card.bow}; left:42%; top:-19px }
${at}.sel::before{ opacity:0 }
#holidays .hd-greeting{ fill:url(#hd-blush) }
#holidays .hd-wires .hd-hearts{ fill:#ff79c6; stroke:#0b0d14; stroke-width:2; stroke-dasharray:none; stroke-linejoin:round; paint-order:stroke; animation:none }
#holidays .hd-wires .hd-tip path{ fill:#ff79c6; stroke:#0b0d14; stroke-width:1.500; stroke-dasharray:none; animation:none }
#holidays .hd:not(.hd-running) .hd-wires path[style]{ visibility:hidden }
#holidays .hd-post{ offset-path:path("${LINE}"); offset-distance:78% }
#holidays .hd-draw{ stroke-dasharray:1 1 }
/* Little room under the graph: the greeting and the two cards, smaller and lower. */
@container (max-width:480px) and ((max-height:499px) or (min-aspect-ratio:4/5)){
  #holidays .hd-scene .hd-arrow{ display:none } #holidays .hd-scene .fest-left{ bottom:18px; width:min(50%,160px) } #holidays .hd-scene .fest-right{ bottom:58px; right:4%; width:min(38%,130px) }
}
@media (prefers-reduced-motion:no-preference){
  ${at}.sel::before{ animation:hd-float .7s ease-out }
  @keyframes hd-float{ from{ opacity:1; translate:0 0 } to{ opacity:0; translate:6px -26px; rotate:12deg } }
  #holidays .hd-draw{ animation:hd-draw 2.600s ease-in-out }
  @keyframes hd-draw{ from{ stroke-dashoffset:1 } }
  #holidays .hd-flower.new{ transform-box:fill-box; transform-origin:50% 100%; animation:fest-pop .7s cubic-bezier(.18,.8,.27,1) }
  #holidays .hd-live .hd-post{ animation:hd-post 24s steps(240) infinite alternate }
  @keyframes hd-post{ from{ offset-distance:4% } to{ offset-distance:96% } }
  /* While a workflow runs, the hearts on its wires beat and beads of light run along with them. */
  #holidays .hd-running .hd-hearts{ animation:hd-beat 1s steps(1) infinite }
  @keyframes hd-beat{ 0%, 36%{ stroke:#ff79c6; stroke-width:4 } 18%, 54%{ stroke:#0b0d14; stroke-width:2 } }
}`,
  wires:{ colors:["#ffd3e6", "#c9a2ff"], gap:20, size:6.5, drop:0 },
  tip:`<circle r="17" fill="#ff79c6" opacity=".16"/><path d="${HEART}" transform="scale(1.250)"/>`,
  scene:t => `<div class="fest-night hd-scene"><svg class="fest-left" viewBox="0 0 320 214"><defs><linearGradient id="hd-blush"><stop stop-color="#ffc2de"/><stop offset=".5" stop-color="#ff79c6"/><stop offset="1" stop-color="#c9a2ff"/></linearGradient></defs>
      <g class="hd-arrow"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path class="hd-draw" pathLength="1" d="M20 42C70 30 130 70 165 50C182 39 197 27 190 15C183 4 167 8 165 20C163 8 147 4 140 15C133 27 148 39 165 50C200 70 250 22 292 27" stroke="url(#hd-blush)" stroke-width="2.800"/><path d="M8 38 20 42 10 51M17 36 29 40 19 49" stroke="#c9a2ff" stroke-width="2.400"/></g>${heart(299, 27, 1, "#ff79c6", -90)}</g>
      ${lettering(t(GREETING), 94)}<g class="fest-ornaments">${heart(74, 138, .9, "#ff79c6", -14)}${heart(150, 134, .7, "#c9a2ff", 10)}${heart(244, 136, 1, "#ffa6d2", 12)}<use href="#fest-star" x="112" y="142" color="#ffd3e6"/><use href="#fest-star" x="196" y="142" color="#ff79c6"/></g></svg>
    <svg class="fest-right" viewBox="0 0 320 214"><defs><linearGradient id="hd-join" gradientUnits="userSpaceOnUse" x1="112" x2="214" y1="0" y2="0"><stop stop-color="#8f9bff"/><stop offset="1" stop-color="#ff79c6"/></linearGradient><radialGradient id="hd-warm"><stop stop-color="#ff79c6" stop-opacity=".2"/><stop offset="1" stop-color="#ff79c6" stop-opacity="0"/></radialGradient></defs>
      <circle class="hd-glow" cx="163" cy="54" r="86" fill="url(#hd-warm)"/><path d="M14 168C60 162 100 170 163 167S270 163 312 168" fill="none" stroke="#5c4470" stroke-width="2.500"/><use href="#fest-bead" x="14" y="168" color="#c9a2ff"/><use href="#fest-bead" x="312" y="168" color="#ffa6d2"/>
      ${FLOWERS.map(flower).join("")}${sweetheart(112, 8, "#7c8cff", "#7c8cff", 1, face(8))}${sweetheart(214, -8, "#ff79c6", "#7c8cff", -1, face(-8))}
      <path class="hd-draw" pathLength="1" d="${LOOP}" fill="none" stroke="url(#hd-join)" stroke-width="4" stroke-linecap="round"/><g class="fest-ornaments">${heart(163, 56, .9, "#ffd3e6")}<use href="#fest-star" x="84" y="44" color="#c9a2ff"/><use href="#fest-star" x="246" y="38" color="#ffa6d2"/>${heart(64, 78, .6, "#ff79c6", -16)}${heart(264, 76, .7, "#c9a2ff", 14)}</g></svg></div>${ground}`,
  count:garden,
  live(s){ s.sky.fall(()=> petal(s), { rate:2.6 }); },
  spark(s, x, y){ s.sky.burst(x, y, bloom(s), 22); },
  // A finished run sends hearts up from the two cards and across the canvas.
  done(s){
    const box = s.root.querySelector(".hd-glow").getBoundingClientRect(), view = s.editor.getBoundingClientRect(), w = s.editor.clientWidth;
    if(box.width) s.sky.burst(box.left-view.left+box.width/2, box.top-view.top+box.height/2, bloom(s, 1.2), 40);
    for(let i = 0; i<18; i++) s.later(()=> s.sky.launch({ shape:"heart", color:pinks[i%5], alpha:.75, size:s.between(12, 30), face:s.between(-.4, .4), x:w*s.between(.03, .97), y:s.editor.clientHeight+20, vy:-s.between(110, 200), sway:22, beat:1.4, life:s.between(3.5, 6), fade:1.5 }), i*130);
  },
};

export default (id, page) => dress(day, page);

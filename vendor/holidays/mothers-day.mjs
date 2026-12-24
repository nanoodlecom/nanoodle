// Mother's Day: a bouquet tied together from wires, with one flower for every connection in the open workflow.
import { dress, svgUrl, lettering } from "./stage.mjs";

const GREETING = "Happy Mother’s Day";
const line = `fill="none" stroke-linecap="round" stroke-linejoin="round"`;
const coral = "#ff8f7d", rose = "#ee5f9c", peach = "#ffbd8f", plum = "#a873e0", cream = "#fff0d8", wine = "#c13f7c";
const inks = [coral, rose, peach, plum, cream];
const ring = (n, d, turn = 0) => Array.from({ length:n }, (_, i)=> `<path transform="rotate(${turn + i*360/n})" d="${d}"/>`).join("");

// Flowers seen from above, about 36 across. The petals take the color they are given.
const edge = `fill="currentColor" stroke="#3a1230" stroke-opacity=".55" stroke-width="1.300" stroke-linejoin="round"`;
const shade = `<circle r="11" fill="#3a1230" opacity=".2"/>`;
const FLOWERS = {
  peony:`<g ${edge}>${ring(8, "M0 0C-11-6-11-17-5-19Q-2-17 0-19Q3-17 6-19C11-16 10-6 0 0Z")}</g>${shade}<g ${edge}>${ring(6, "M0 0C-8-5-8-12-3-13Q0-11 3-13C8-11 8-5 0 0Z", 25)}</g><path d="M0 1C0-2 4-2 4 1C4 6-4 6-5 0C-5-6 4-8 7-2" ${line} stroke="#fff" stroke-opacity=".75" stroke-width="1.700"/>`,
  rose:`<path d="M1-17C10-20 18-12 16-4C21 5 15 15 6 15C-1 20-13 17-15 9C-20 2-17-9-9-12C-7-17-3-19 1-17Z" ${edge}/><path d="M12-3C14 6 6 13-2 11C-10 11-14 2-10-5C-6-12 8-12 12-3Z" fill="#3a1230" opacity=".22"/>
    <path d="M-1 1C-1-3 4-3 4 1C4 6-6 6-7-1C-7-9 5-11 9-4C13 4 6 12-2 11C-11 10-14 2-12-4C-9-13 2-16 9-12" ${line} stroke="#fff" stroke-opacity=".7" stroke-width="1.800"/>`,
  daisy:`<g ${edge}>${ring(11, "M0-3C-5-9-4-18 0-18S5-9 0-3Z")}</g><circle r="6" fill="#ffb454" stroke="#3a1230" stroke-opacity=".5"/><path d="M0 0C0-2 3-1 2.500 1C1 4-4 3-3.500-1" ${line} stroke="#b5651d" stroke-width="1.400"/>`,
  anemone:`<g ${edge}>${ring(6, "M0 0C-13-4-11-18 0-18S13-4 0 0Z")}</g><g fill="#fff" opacity=".28">${ring(6, "M0-6C-4-9-3-14 0-14S4-9 0-6Z")}</g><circle r="6.500" fill="#fff" opacity=".85"/><circle r="4.200" fill="#2b1440"/><g fill="#2b1440">${ring(9, "M-.9-8a.9.9 0 1 0 1.800 0a.9.9 0 1 0-1.800 0")}</g>`,
  bud:`<path d="M0 10C-10 6-10-6-5-12Q-3-6 0-13Q3-6 5-12C10-6 10 6 0 10Z" ${edge}/><path d="M0-11Q-4 0 0 8" ${line} stroke="#fff" stroke-opacity=".6" stroke-width="1.500"/><path d="M-8 2Q-6 12 0 12T8 2Q3 8 0 5Q-3 8-8 2Z" fill="#3f9a73"/>`,
};
const flower = (kind, x, y, k, ink, turn = 0) => `<use href="#hd-${kind}" transform="translate(${x} ${y}) rotate(${turn}) scale(${k})" color="${ink}"/>`;
const drawn = (kind, x, y, k, ink) => `<g transform="translate(${x} ${y}) scale(${k})" color="${ink}">${FLOWERS[kind]}</g>`;
const leaf = (x, y, turn, k = 1, ink = "#3f9a73") => `<path transform="translate(${x} ${y}) rotate(${turn}) scale(${k})" d="M0 0C-8-6-5-16 0-23C5-16 8-6 0 0ZM0-1V-15" fill="${ink}" fill-opacity=".5" stroke="${ink}" stroke-width="${1.7/Math.max(1, k*.8)}" stroke-linejoin="round" stroke-linecap="round"/>`;

// A spray over one corner of a card. It climbs around the outside and ends just inside the top edge.
const spray = (a, b, c) => svgUrl(`<svg viewBox="-3 -3 135 51"><path d="M7 46C2 36 10 28 8 18C20 8 40 23 58 17S98 14 126 17" ${line} stroke="#58b88c" stroke-width="2.200"/>
  ${leaf(8, 40, -58, .5)}${leaf(8, 32, 40, .45)}${leaf(46, 18, 20, .55)}${leaf(60, 17, -38, .6)}${leaf(80, 16, 32, .62)}${leaf(97, 16, -30, .5)}${leaf(112, 16, 48, .5)}${leaf(125, 17, 78, .42)}
  ${drawn("peony", 10, 10, .62, a)}${drawn("daisy", 31, 12, .47, b)}${drawn("bud", 70, 12, .5, c)}</svg>`);
const day = `#editor[data-day="mothers-day"] .node`;
const petals = [0, 1, 2, 3, 4].map(i=> [Math.sin(i*1.2566), -Math.cos(i*1.2566)]);

const css = `
${day}::before{ content:""; position:absolute; z-index:1; left:-17px; top:-21px; width:135px; height:51px; background:${spray(rose, cream, peach)} 0 0/contain no-repeat }
${day}:is([data-id$="3"],[data-id$="6"],[data-id$="9"])::before{ background-image:${spray(coral, cream, plum)}; left:auto; right:-17px; transform:scaleX(-1) }
${day}:is([data-id$="4"],[data-id$="7"],[data-id$="0"])::before{ background-image:${spray(plum, peach, rose)} }
${day}.sel::before{ opacity:0 }
/* Blossoms on the wires: a leaf, five petals and a center, each a round dot moved a little from the same spot. */
#holidays .hd-wires path[style]{ stroke-dasharray:0 calc(var(--hd-gap)); stroke-dashoffset:calc(var(--hd-gap)*.5) }
#holidays .hd-wires path[style]:first-child{ transform:translate(calc(var(--hd-size)*1.1),calc(var(--hd-size)*.75)); stroke-width:calc(var(--hd-size)*.75) }
${petals.map(([x, y], i)=> `#holidays .hd-wires path[style]:nth-child(${i+2}){ --x:calc(var(--hd-size)*${(x*.62).toFixed(2)}); --y:calc(var(--hd-size)*${(y*.62).toFixed(2)}); transform:translate(var(--x),var(--y)) }`).join("\n")}
#holidays .hd-wires path[style]:last-child{ stroke-width:calc(var(--hd-size)*.7) }
/* The small links sit there on a phone. */
@container (max-width:480px){ #holidays .hd-wide{ display:none } }
@media (prefers-reduced-motion:no-preference){
  #holidays .hd-live .hd-wires path[style]{ animation:hd-open 1.4s cubic-bezier(.2,.8,.3,1) }
  #holidays .hd-running .hd-wires path[style]{ animation:hd-carry 1s steps(7) infinite }
  @keyframes hd-open{ from{ transform:none; stroke-width:0 } }
  @keyframes hd-carry{ to{ stroke-dashoffset:calc(var(--hd-gap)*-.5) } }
  /* The spray grows over the starter's cards, and drops from a card you pick up. */
  ${day.replace(" .node", " .starter-resting .node")}::before{ animation:hd-grow 2.4s ease-out }
  ${day}.sel::before{ animation:hd-drop .6s ease-in }
  @keyframes hd-grow{ from{ clip-path:inset(-10px 100% -10px -10px) } to{ clip-path:inset(-10px) } }
  @keyframes hd-drop{ from{ opacity:1; translate:0 0 } to{ opacity:0; translate:-6px 26px; rotate:-7deg } }
  #holidays .hd-bloom.new :last-child{ transform-box:fill-box; transform-origin:center; animation:fest-pop .9s cubic-bezier(.18,.8,.27,1) }
  #holidays .hd-live .hd-bunch{ transform-origin:168px 150px; animation:hd-sway 6s steps(6) infinite alternate }
  @keyframes hd-sway{ from{ transform:rotate(-1.200deg) } to{ transform:rotate(1.200deg) } }
}`;

const shapes = { petal(g){ g.moveTo(0, .5); g.bezierCurveTo(-.5, .2, -.42, -.4, -.08, -.5); g.lineTo(0, -.4); g.lineTo(.08, -.5); g.bezierCurveTo(.42, -.4, .5, .2, 0, .5); } };
const drift = (s, quick = 1) => ({ shape:"petal", color:s.pick(inks), size:s.between(7, 13), alpha:s.between(.5, .85), vy:s.between(18, 36)*quick, sway:s.between(14, 34), beat:s.between(.5, 1.2), spin:s.between(-1.2, 1.2), flip:true, life:60 });

// In the order they are added: the middle first, then around it.
const BLOOMS = [["peony", 168, 62, 1.28, rose], ["daisy", 127, 80, 1.12, cream], ["rose", 209, 82, 1.2, coral], ["anemone", 200, 38, 1.08, plum], ["rose", 138, 40, 1.05, peach], ["daisy", 169, 104, .95, cream],
  ["peony", 95, 106, .95, coral], ["anemone", 243, 108, .95, rose], ["bud", 100, 52, 1.2, plum, -38], ["peony", 245, 62, .95, peach], ["bud", 169, 16, 1.150, coral, 2], ["rose", 132, 112, .82, wine]];
const stem = (x, y) => { const d = x-168; return `M${x} ${y}C${168+d*.8} ${y+34} ${168+d*.22} 118 168 150C${168-d*.1} 168 ${168-d*.3} 180 ${168-d*.42} 194`; };
const bouquet = `<g class="hd-bunch"><g>${[[168, 128, -78, 2.300], [168, 128, 78, 2.300], [166, 124, -58, 2.900], [170, 124, 58, 2.900], [164, 118, -36, 3.500], [172, 118, 36, 3.500], [168, 112, -14, 4], [168, 112, 15, 4]].map(([x, y, a, k], i)=> leaf(x, y, a, k, i%2 ? "#2f8a6a" : "#3f9a73")).join("")}</g>
  <g ${line} stroke="#7cc8a4" stroke-width="1.500">${[[84, 78], [74, 92], [112, 26], [226, 18], [262, 84], [268, 100], [150, 14], [188, 8]].map(([x, y])=> `<path d="M168 128Q${(x+168)/2} ${y+20} ${x} ${y}"/><circle cx="${x}" cy="${y}" r="3" fill="${cream}" stroke="none"/><circle cx="${x+6}" cy="${y+5}" r="2.200" fill="${cream}" stroke="none"/><circle cx="${x-5}" cy="${y+6}" r="2" fill="${cream}" stroke="none"/>`).join("")}</g>
  ${BLOOMS.map((b, i)=> `<path class="hd-bloom" data-n="${i}" hidden d="${stem(b[1], b[2])}" ${line} stroke="${i%2 ? "#4fae86" : "#6cc79e"}" stroke-width="3"/>`).join("")}
  ${BLOOMS.map((b, i)=> `<g class="hd-bloom" data-n="${i}" hidden><circle cx="${168-(b[1]-168)*.42}" cy="194" r="3.200" fill="${b[4]}"/>${flower(...b)}</g>`).reverse().join("")}</g>
  <path d="M186 156Q214 150 226 164" ${line} stroke="${peach}" stroke-width="1.500"/>
  <g transform="translate(224 156) rotate(9)"><rect width="66" height="40" rx="6" fill="#1c1a2a" stroke="${peach}" stroke-width="1.800"/><path d="M0 13H66" stroke="${peach}" stroke-opacity=".5"/><circle cx="9" cy="7" r="2.500" fill="${rose}"/><path d="M11 25q4-7 8 0t8 0 8 0 8 0M11 33q4-5 8 0t8 0" ${line} stroke="${cream}" stroke-width="1.800"/><circle cy="24" r="3.500" fill="${coral}"/><circle cx="66" cy="24" r="3.500" fill="${plum}"/></g>
  <g ${line} stroke="${coral}" stroke-width="2.800"><path d="M166 154C150 170 156 178 146 196M171 154C184 170 178 182 188 200"/><path d="M168 152C146 130 126 140 130 154S152 168 168 152C190 130 210 140 206 154S184 168 168 152" fill="#5a2438"/><path d="M168 152Q150 146 140 152M168 152Q186 146 196 152" stroke-width="1.600"/></g><rect x="160" y="144" width="16" height="16" rx="5" fill="${coral}" stroke="#3a1230" stroke-opacity=".6"/>`;

// Along the top: a climbing rose, with the greeting below it.
const climber = `<path d="M-8 52C-4 26 20 8 52 14S112 34 150 20S214 2 250 14S300 22 328 6" ${line} stroke="#4fae86" stroke-width="3"/><path d="M62 16C70 32 82 28 78 22M236 10C232 28 246 34 250 26" ${line} stroke="#4fae86" stroke-width="1.700"/>
  ${[[4, 30, -70, .9], [18, 16, 20, .8], [50, 14, 165, .9], [92, 23, 25, .9], [104, 26, 170, .8], [136, 24, 10, .9], [176, 12, 160, .9], [190, 8, 200, .7], [226, 8, 165, .8], [272, 17, 160, .9], [288, 18, 15, .8], [308, 14, 170, .7]].map(a=> leaf(...a)).join("")}
  ${flower("rose", 34, 14, .92, coral)}${flower("daisy", 74, 14, .62, cream)}${flower("peony", 120, 25, .82, rose)}${flower("bud", 158, 26, .7, peach, 160)}${flower("anemone", 206, 9, .72, plum)}${flower("rose", 254, 16, .86, peach)}${flower("daisy", 298, 14, .6, cream)}`;

// A windowsill in the evening: things that grow, something warm to drink and a letter.
const pot = (x, w, ink, more) => `<g transform="translate(${x} 78)">${more}<path d="M${-w} -20H${w}L${w*.72} 0H${-w*.72}Z" fill="#2c2029" stroke="${ink}" stroke-width="2" stroke-linejoin="round"/><path d="M${-w-3} -20H${w+3}" stroke="${ink}" stroke-width="4" stroke-linecap="round"/></g>`;
const green = `${line} stroke="#4fae86" stroke-width="2.200"`;
const geranium = (a, b) => `<path d="M0-20C0-34-10-38-14-50M0-20C1-38 4-44 3-62M0-20C2-32 12-36 17-46" ${green}/>${leaf(-4, -28, -70, .7)}${leaf(4, -28, 70, .7)}${leaf(2, -40, -50, .6)}${flower("peony", -15, -54, .6, a)}${flower("peony", 3, -66, .7, b)}${flower("peony", 18, -50, .58, a)}`;
const fern = `<g ${green}><path d="M0-20C-4-40-18-46-30-42M0-20C-2-46-12-56-16-62M0-20C2-46 12-56 18-60M0-20C4-40 18-46 32-40"/><path d="M-9-40l-6 6m-1-9-5 7m-1-9-4 6M9-40l6 6m2-8 5 7m2-9 4 7M-6-44l-7 0m3-7-7 1M7-44l7-1m-3-6 7 0" stroke-width="1.600"/></g>`;
const lavender = [-14, -5, 4, 13].map((x, i)=> `<path d="M${x*.4}-20Q${x*.6}-34 ${x*1.300} ${-46-i%2*8}" ${green} stroke-width="1.700"/><path d="M${x*1.300} ${-46-i%2*8}l${x*.12}-14" stroke="${plum}" stroke-width="5" stroke-dasharray="1 5" stroke-linecap="round"/>`).join("");
const trailing = `<path d="M0-20C-12-34-26-26-24-10S-32 8-26 16M0-20C8-38 26-30 26-14S32 2 28 12M0-20Q-2-34 4-42" ${green}/>${leaf(-24, -8, -120, .5)}${leaf(-28, 4, 120, .5)}${leaf(-26, 16, 190, .5)}${leaf(27, -8, 110, .5)}${leaf(29, 4, -120, .5)}${leaf(28, 12, 170, .5)}${leaf(4, -40, 10, .7)}${leaf(-4, -28, -40, .7)}${leaf(8, -30, 50, .6)}`;
const mug = `<g ${line} stroke-width="2.200"><path d="M-14-26V-6Q-14 0-8 0H8Q14 0 14-6V-26Z" fill="#2c2029" stroke="${cream}"/><path d="M14-21C26-22 26-6 14-7" stroke="${cream}"/><path d="M-14-15q4.700-5 9.300 0t9.400 0 9.300 0" stroke="${rose}"/><path d="M-5-33C-11-40 1-45-4-53M5-33C-1-40 11-45 6-56" stroke="#c9b9c9" stroke-opacity=".7" stroke-width="1.800"/></g>`;
const letter = `<g ${line} stroke="${peach}" stroke-width="2"><path d="M-24 0-19-30 27-24 22 0Z" fill="#2c2029"/><path d="M-19-30 1-9 27-24"/></g>${flower("rose", 1, -11, .38, rose)}`;
const can = `<g ${line} stroke="#8fc9d8" stroke-width="2.200"><path d="M-20-32H14L18 0H-24Z" fill="#1e2734"/><path d="M16-12C34-14 36-32 46-40M40-44 52-35M-16-32C-14-54 10-54 10-32M-22-26C-44-28-42-4-24-6"/></g>${flower("daisy", -3, -15, .42, cream)}`;
const at = (x, art) => `<g transform="translate(${x} 78)">${art}</g>`;
const sill = `<svg class="hd-ground" height="104" viewBox="0 0 1440 104" preserveAspectRatio="xMidYMax slice"><path d="M0 78H1440V104H0Z" fill="#231a22"/><path d="M0 78H1440" stroke="#8d6a5c" stroke-width="2.500"/><path d="M0 90H1440" stroke="#4a3640" stroke-width="1.500"/><path d="M380 98q30-5 60 0t60 0M980 97q26-4 52 0t52 0M640 98q24-4 48 0t48 0" ${line} stroke="#4a3640" stroke-width="1.500"/>
  ${at(372, can)}${pot(448, 17, "#e08a6a", geranium(coral, rose))}${pot(508, 14, "#b792c9", lavender)}${pot(590, 16, "#d9a06c", fern)}${pot(660, 15, "#c97f8f", geranium(cream, peach))}${at(732, mug)}${at(800, letter)}<g class="hd-wide">${pot(868, 15, "#d9a06c", trailing)}</g>${pot(954, 13, "#c97f8f", lavender)}${pot(1024, 17, "#e08a6a", geranium(plum, rose))}${at(1088, letter)}${pot(1152, 16, "#b792c9", trailing)}</svg>`;

const mothers = {
  id:"mothers-day", css, shapes,
  hat:{ w:22, h:20, x:-8, y:-9, svg:`<svg viewBox="-21 -20 44 40">${leaf(8, 4, 70, .7, "#4fae86")}${leaf(4, 9, 125, .6, "#4fae86")}${drawn("peony", -2, -1, .9, rose)}</svg>` },
  wires:{ colors:["#4fae86", ...Array(5).fill("url(#hd-hues)"), "#fff0c4"], gap:32, size:6, drop:3 },
  tip:`<use href="#hd-sprig"/>`,
  scene:t => `<div class="fest-night hd-scene"><svg class="fest-left" viewBox="0 0 320 214"><defs>${Object.entries(FLOWERS).map(([k, art])=> `<g id="hd-${k}">${art}</g>`).join("")}<g id="hd-sprig">${leaf(4, 8, 125, .8)}${leaf(-4, 8, -125, .8)}${flower("rose", 0, 0, .9, coral)}</g>
      <linearGradient id="hd-hues" gradientUnits="userSpaceOnUse" x2="170" y2="70" spreadMethod="repeat"><stop stop-color="${rose}"/><stop offset=".3" stop-color="${rose}"/><stop offset=".36" stop-color="${peach}"/><stop offset=".63" stop-color="${peach}"/><stop offset=".69" stop-color="#c79bf0"/><stop offset=".95" stop-color="#c79bf0"/><stop offset="1" stop-color="${rose}"/></linearGradient></defs>
      <g class="fest-ornaments">${climber}${lettering(t(GREETING), 80)}</g></svg>
    <svg class="fest-right" viewBox="0 0 320 214"><g class="fest-ornaments">${bouquet}</g></svg></div>${sill}`,
  count(s, { links }){
    const n = Math.min(BLOOMS.length, Math.max(3, links)), before = s.blooms;
    s.blooms = n;
    for(const g of s.root.querySelectorAll(".hd-bloom")){
      const i = +g.dataset.n;
      g.toggleAttribute("hidden", i>=n);
      g.classList.toggle("new", before!=null && i>=before && i<n);
    }
  },
  live(s, ms){ s.sky.fall(()=> drift(s), { rate:1.6, ms }); },
  drag(s, x, y){ if(Math.random()<.25) s.sky.burst(x, y, ()=> ({ ...drift(s), vy:0, speed:20, pull:40, life:1.6 }), 1); },
  // Petals leave the new connection in two even rings, so for a moment they are a flower.
  spark(s, x, y){
    const ink = s.pick([rose, coral, plum]);
    s.sky.burst(x, y, i=> ({ shape:"dot", color:"#ffd27a", size:4, speed:s.between(10, 60), life:1.2 }), 8);
    for(const [n, speed, size, color] of [[10, 135, 17, ink], [6, 72, 14, peach]])
      s.sky.burst(x, y, i=> { const angle = i/n*2*Math.PI; return { shape:"petal", color, size, angle, face:angle+Math.PI/2, speed, drag:3.2, pull:12, life:1.7, fade:.9 }; }, n);
  },
  done(s){
    const box = s.root.querySelector(".hd-bunch")?.getBoundingClientRect(), view = s.editor.getBoundingClientRect();
    if(box?.width) s.sky.burst(box.left-view.left+box.width/2, box.top-view.top+box.height*.35, ()=> ({ ...drift(s), speed:s.between(80, 250), angle:-Math.PI/2+s.between(-1.7, 1.7), pull:60, life:s.between(2, 3.2), spin:s.between(-3, 3) }), 46);
    s.sky.fall(()=> drift(s, 1.7), { rate:14, ms:6000 });
  },
};

export default (id, page) => dress(mothers, page);

// St. Patrick's Day. A rain cloud sends five noodles, one for each kind of port, over to a pot of gold. Its coins are
// ports: every result in the open workflow adds some, and every card grows a shamrock in the rain.
import { dress, svgUrl, lettering } from "./stage.mjs";

const GREETING = "Happy St. Patrick’s Day";
const bow = ["#ff79c6", "#3ddc97", "#67e8f9", "#8f9bff", "#b89cff"], greens = ["#3ddc97", "#2fae78", "#8fe3b4"], gold = "#ffcf7d";

// A shamrock is one noodle that loops into three leaves. A lucky one has four.
const LEAF = "M0 0C-4-6-14-7-13-15S-3-22 0-16C3-22 12-23 13-15S4-6 0 0Z";
const clover = (x, y, k, ink = greens[0], turns = [-108, 0, 108], stem = 26, edge) => `<g transform="translate(${x} ${y}) scale(${k})" stroke="${ink}" stroke-width="${2.2/k}" stroke-linecap="round" stroke-linejoin="round"><path d="M0 0C1 ${stem*.4}-3 ${stem*.7} 2 ${stem}" fill="none"/>${turns.map(a=> `<path d="${LEAF}" transform="rotate(${a})" fill="${ink}" ${edge ? `stroke="${edge}" stroke-width="1.800"` : `fill-opacity=".26"`}/>`).join("")}</g>`;
const four = [-135, -45, 45, 135];

const leaf = (g, turns, w = .5) => { for(const a of turns){ g.save(); g.rotate(a*Math.PI/180); g.moveTo(0, 0); g.bezierCurveTo(-w, -.2, -.42, -.72, 0, -.46); g.bezierCurveTo(.42, -.72, w, -.2, 0, 0); g.restore(); } };
const shapes = {
  clover(g){ leaf(g, [-108, 0, 108]); g.moveTo(-.03, 0); g.lineTo(.03, 0); g.lineTo(.12, .55); g.lineTo(.04, .55); },
  lucky(g){ leaf(g, four, .26); g.moveTo(-.03, 0); g.lineTo(.03, 0); g.lineTo(.1, .6); g.lineTo(.02, .6); },
  // A ring with a dot in it, like a port.
  coin(g){ g.arc(0, 0, .5, 0, 7); g.moveTo(.3, 0); g.arc(0, 0, .3, 0, -7, true); g.moveTo(.17, 0); g.arc(0, 0, .17, 0, 7); },
};
const drift = s => {
  const lucky = Math.random()<.06;
  return { shape:lucky ? "lucky" : "clover", color:lucky ? gold : s.pick(greens), size:lucky ? 21 : s.between(9, 16), vy:s.between(18, 36), sway:s.between(10, 26), beat:s.between(.5, 1.2), spin:s.between(-.8, .8), alpha:lucky ? .95 : s.between(.35, .7), life:60 };
};
const toss = (s, k = 1) => i => ({ shape:i%3 ? "coin" : "clover", color:i%3 ? s.pick([gold, "#ffe2a8", "#ffb454"]) : s.pick(greens), size:s.between(10, 16), pull:330*k, spin:s.between(-5, 5), flip:true, drag:.9, life:2.4, speed:s.between(120, 330)*k, angle:-Math.PI/2+s.between(-.75, .75) });

// Shamrocks growing out of the real wires. They are one path, moved each time the editor draws its wires.
const SPRIG = [[0, 0], [0, -2], [-1, -4], [0, -7], ...[-1.9, 0, 1.9].flatMap(a=> [[-7, -2], [-6, -11], [0, -7], [6, -11], [7, -2], [0, 0]].map(([x, y])=> [x*Math.cos(a)-y*Math.sin(a), x*Math.sin(a)+y*Math.cos(a)-7]))];
const cubic = (a, b, c, d, t) => a*(1-t)**3 + 3*b*t*(1-t)**2 + 3*c*t*t*(1-t) + d*t**3;
function plant(s){
  const wires = document.getElementById("wires"), path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("class", "hd-sprigs");
  s.root.querySelector(".hd-wires").append(path);
  s.plant = () => {
    if(s.root.classList.contains("hd-busy")) return;
    const lines = wires.querySelectorAll("path.wire"), k = typeof scale==="number" ? Math.min(1.1, Math.max(.4, scale**.7)) : 1;
    let d = "";
    if(lines.length<=160) for(const p of lines){
      const [x, y, x1, y1, x2, y2, x3, y3] = p.getAttribute("d").match(/[-\d.e]+/g).map(Number), n = Math.min(5, 1+Math.floor(Math.hypot(x3-x, y3-y)/(60*k)));
      for(let i = 1; i<=n; i++){
        const t = i/(n+1), at = u => [cubic(x, x1, x2, x3, u), cubic(y, y1, y2, y3, u)], [a, b] = at(t), [c, e] = at(t+.01);
        // Square to the wire, and on alternate sides of a steep one.
        let turn = Math.atan2(e-b, c-a);
        if(Math.abs(turn)>Math.PI/2 || (Math.abs(turn)>.9 && i%2)) turn += Math.PI;
        const cos = Math.cos(turn)*k, sin = Math.sin(turn)*k;
        d += SPRIG.map(([u, v], j)=> (j ? j%3===1 ? "C" : " " : "M")+(a+u*cos-v*sin).toFixed(1)+" "+(b+u*sin+v*cos).toFixed(1)).join("");
      }
    }
    path.setAttribute("d", d);
  };
  const see = new MutationObserver(s.plant);
  see.observe(wires, { childList:true });
  s.stop.addEventListener("abort", ()=> see.disconnect());
}

// Coins in the order they arrive: a heap over the rim, then a few on the grass.
const COINS = [[233, 127], [246, 129], [259, 127], [221, 130], [271, 130], [240, 117], [253, 117], [228, 119], [265, 119], [246, 107], [300, 173], [234, 108], [259, 108], [196, 174], [240, 98], [252, 98], [311, 176], [184, 177], [246, 89]];
const coin = ([x, y], i) => `<g class="hd-coin" data-coin="${i}" hidden><circle cx="${x}" cy="${y}" r="7.500" fill="${gold}" stroke="#0b0d14" stroke-width="1.500"/><circle cx="${x}" cy="${y}" r="3.600" fill="#8a5a22" stroke="#fff0cf" stroke-width="1.400"/></g>`;
const PATCH = [[60, 150, .62], [96, 146, .74], [128, 152, .58], [34, 154, .5], [152, 157, .44], [78, 160, .36], [112, 161, .34], [172, 160, .36], [17, 160, .36]];
function grow(s, { nodes, results }){
  if(!s.plant) plant(s);
  s.plant();
  const now = { coin:Math.min(COINS.length, 5+results*2), sprout:Math.min(PATCH.length, Math.max(3, nodes)) };
  for(const kind in now) for(const g of s.root.querySelectorAll(".hd-"+kind)){
    const i = +g.dataset[kind];
    g.toggleAttribute("hidden", i>=now[kind]);
    g.classList.toggle("new", !!s.had && i>=s.had[kind] && i<now[kind]);
  }
  s.had = now;
}

const strands = [0, 1, 2, 3, 4].map(i=> `M${34+i*7.500} 92C${34+i*7.500} ${-20+i*10} ${266-i*8} ${-20+i*10} ${266-i*8} 130`);
const pot = `<g stroke-linecap="round" stroke-linejoin="round"><path d="M222 174 216 182M270 174 276 182" stroke="#7f8fb5" stroke-width="4"/><path d="M212 140C202 156 212 179 246 179S290 156 280 140Z" fill="#1d2438" stroke="#7f8fb5" stroke-width="2.400"/><path d="M205 146C196 147 197 160 207 160M287 146C296 147 295 160 285 160" fill="none" stroke="#7f8fb5" stroke-width="2.400"/>
  <rect x="205" y="133" width="82" height="9" rx="4.500" fill="#2b3552" stroke="#7f8fb5" stroke-width="2.200"/><path d="M219 151C218 160 221 166 226 170" fill="none" stroke="#c9d6f2" stroke-width="2" opacity=".5"/></g>${clover(247, 160, .46, greens[0], undefined, 24)}`;
const cloud = `<path d="M22 118C6 118 4 98 20 96C18 80 40 74 47 86C55 72 78 78 76 93C92 92 94 118 76 118Z" fill="#1c253a" stroke="#a9bbdc" stroke-width="2.500" stroke-linejoin="round"/><path d="M27 107C33 101 38 113 45 107S58 101 66 107" fill="none" stroke="#a9bbdc" stroke-width="2" stroke-linecap="round" opacity=".6"/>`;

// A three-strand plait, over and under, with a port on every loose end.
function plait(from, to, y){
  const inks = [greens[0], gold, "#a9e8c6"], turn = 7*Math.PI/(to-from), high = (i, x) => y+11*Math.sin((x-from)*turn + i*2.0944);
  const run = (i, a, b) => { let d = ""; for(let x = a; x<b+1.500; x += 3) d += (d ? "L" : "M")+Math.min(x, b).toFixed(1)+" "+high(i, Math.min(x, b)).toFixed(1); return d; };
  const over = ["", "", ""];
  for(let i = 0; i<3; i++) for(let j = i+1; j<3; j++) for(let x = from+4; x<to-4; x++) if((high(i, x)-high(j, x))*(high(i, x+1)-high(j, x+1))<=0){
    const top = Math.sin(2*((x+.5-from)*turn + i*2.0944))>0 ? i : j;
    over[top] += run(top, x-6, x+7);
  }
  const line = (d, ink, w, cap = "butt") => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="${cap}" stroke-linejoin="round"/>`;
  return inks.map((c, i)=> line(run(i, from, to), c, 3.2, "round")).join("")+line(over.join(""), "#0b0d14", 8)+inks.map((c, i)=> line(over[i], c, 3.2)).join("")
    +inks.map((c, i)=> [from, to].map(x=> `<use href="#fest-bead" x="${x}" y="${high(i, x).toFixed(1)}" color="${c}"/>`).join("")).join("");
}

const sheep = (x, y, k, flip) => `<g transform="translate(${x} ${y}) scale(${flip ? -k : k} ${k})" stroke-linecap="round" stroke-linejoin="round"><path d="M-8 6V14M-3 7V14M7 7V14M11 6V14" stroke="#5f7a78" stroke-width="2.200"/>
  <path d="M-12 5C-20 5-20-5-13-6C-13-14-3-15-1-10C2-16 12-14 12-7C19-6 19 4 12 5C10 10 3 10 1 6C-2 10-10 10-12 5Z" fill="#cfdcd8" stroke="#eef6f2" stroke-width="1.600"/><path d="M-9-2C-5-6-3 2 1-2S7-5 9-1" fill="none" stroke="#8aa39e" stroke-width="1.600"/>
  <path d="M13-7C19-10 25-6 23 0C21 4 15 3 14-1Z" fill="#33464a" stroke="#5f7a78" stroke-width="1.400"/><path d="M14-7 10-9" stroke="#5f7a78" stroke-width="3"/><circle cx="19.500" cy="-3.500" r="1.200" fill="#fff"/></g>`;
const cottage = `<g transform="translate(1054 50)" stroke-linejoin="round"><path d="M-22 8V-10H22V8Z" fill="#24343c" stroke="#6f9a92" stroke-width="1.600"/><path d="M-27-9C-20-24-14-27-8-27H10C16-27 21-22 27-9Z" fill="#6e5b33" stroke="#c9a557" stroke-width="1.800"/><path d="M12-27V-34H18V-24" fill="#24343c" stroke="#6f9a92" stroke-width="1.600"/><path d="M-4 8V-5H4V8" fill="#2f8d6c"/><rect x="-16" y="-5" width="7" height="7" fill="${gold}"/><rect x="9" y="-5" width="7" height="7" fill="${gold}"/></g>`;
const ground = `<svg class="hd-ground" height="108" viewBox="0 0 1440 108" preserveAspectRatio="xMidYMax slice">
  <path d="M0 62C120 24 250 22 400 54S640 70 760 48S960 18 1100 44S1330 62 1440 40V108H0Z" fill="#10211f"/>
  ${cottage}${sheep(296, 28, .8)}${sheep(414, 46, .9, true)}
  <path d="M0 84C160 58 300 62 470 78S780 92 960 74S1270 66 1440 82V108H0Z" fill="#163029"/><path d="M0 84C160 58 300 62 470 78S780 92 960 74S1270 66 1440 82" fill="none" stroke="#3f8f74" stroke-width="1.600"/>
  <g class="hd-wide">${sheep(612, 74, .95)}</g><g class="hd-small">${sheep(772, 74, .9, true)}</g>${sheep(1146, 60, 1, true)}${[[330, 56, .34], [352, 58, .26], [492, 68, .3], [560, 74, .34], [676, 80, .3], [806, 79, .32], [972, 62, .34], [996, 63, .26], [1210, 58, .32]].map(([x, y, k])=> clover(x, y, k, "#2fae78")).join("")}
  <g class="hd-lucky"><circle cx="736" cy="70" r="20" fill="${gold}" opacity=".12"/>${clover(736, 68, .58, gold, four, 34, "#8a5a22")}</g></svg>`;

const tuft = (more, w = 46) => svgUrl(`<svg viewBox="0 0 ${w} 28">${more}</svg>`);
const card = { three:tuft(clover(23, 13, .56, greens[0], undefined, 28, "#0f3d2c")+clover(8, 19, .36, greens[1], undefined, 26, "#0f3d2c")+clover(38, 18, .4, "#8fe3b4", undefined, 26, "#0f3d2c")), coins:tuft(`<g stroke="#8a5a22" stroke-width="1.400"><circle cx="16" cy="20" r="7.500" fill="${gold}"/><circle cx="31" cy="20" r="7.500" fill="#ffb454"/><circle cx="23.500" cy="8" r="7.500" fill="#ffe2a8"/></g><path d="M16 17.500v5M31 17.500v5M23.500 5.500v5" stroke="#8a5a22" stroke-width="2" stroke-linecap="round"/>`),
  one:tuft(clover(23, 13, .6, "#6bdba6", undefined, 28, "#0f3d2c")), lucky:tuft(clover(23, 14, .64, gold, four, 28, "#8a5a22")) };
const at = "#editor[data-day=\"st-patricks-day\"] .node";

const day = {
  id:"st-patricks-day", shapes,
  hat:{ w:26, h:18, x:-3, y:-13, svg:`<svg viewBox="0 0 26 18"><g transform="rotate(-8 13 12)"><path d="M6 14 5 4Q13 1 21 4L20 14Z" fill="#2fae78"/><path d="M5.700 10H20.300L20 14H6Z" fill="#143a2c"/><rect x="10" y="9.500" width="6" height="5" rx="1" fill="none" stroke="${gold}" stroke-width="1.600"/><path d="M2 15Q13 18.500 24 15" fill="none" stroke="#3ddc97" stroke-width="2.800" stroke-linecap="round"/></g></svg>` },
  css:`
${at}::before{ content:""; position:absolute; z-index:1; left:14px; top:-23px; width:38px; height:23px; background:${card.three} center bottom/contain no-repeat }
${at}:is([data-id$="2"],[data-id$="5"],[data-id$="8"])::before{ background-image:${card.coins}; left:auto; right:58px; top:-20px; height:20px }
${at}:is([data-id$="3"],[data-id$="6"],[data-id$="9"])::before{ background-image:${card.one}; left:44% }
/* One card in ten finds the lucky one. */
${at}[data-id$="4"]::before{ background-image:${card.lucky}; left:32% }
${at}.sel::before{ opacity:0 }
#holidays .hd-greeting{ fill:url(#hd-field) }
#holidays .hd-wires .hd-sprigs{ fill:#1d7a55; stroke:#3ddc97; stroke-width:1.300; stroke-dasharray:none; stroke-linejoin:round; animation:none }
#holidays .hd:not(.hd-running) .hd-wires path[style], #holidays .hd:not(.hd-running) .hd-flow{ visibility:hidden }
#holidays .hd-draw{ stroke-dasharray:1 1 }
#holidays .hd-flow{ stroke-dasharray:0 32 }
#holidays .hd-small{ display:none }
@container (max-width:480px){ #holidays .hd-wide{ display:none } #holidays .hd-small{ display:inline } }
@container (max-width:480px) and ((max-height:499px) or (min-aspect-ratio:4/5)){
  #holidays .hd-scene .fest-left{ bottom:18px; width:min(50%,160px) } #holidays .hd-scene .fest-right{ bottom:58px; right:3%; width:min(40%,130px) }
}
@media (prefers-reduced-motion:no-preference){
  ${at}.sel::before{ animation:hd-pluck .6s ease-out }
  @keyframes hd-pluck{ from{ opacity:1; translate:0 0 } 40%{ opacity:1; translate:2px -12px } to{ opacity:0; translate:8px -4px; rotate:40deg } }
  #holidays .hd-draw{ animation:hd-draw 2.600s ease-in-out }
  @keyframes hd-draw{ from{ stroke-dashoffset:1 } }
  #holidays :is(.hd-coin,.hd-sprout).new{ transform-box:fill-box; transform-origin:50% 100%; animation:fest-pop .7s cubic-bezier(.18,.8,.27,1) }
  #holidays .hd-live .hd-rain{ animation:hd-rain 1.200s steps(6) infinite }
  @keyframes hd-rain{ to{ stroke-dashoffset:-14 } }
  /* While a workflow runs, light travels down the rainbow to the pot. */
  #holidays .hd-running .hd-flow{ animation:hd-flow 1.200s steps(16) infinite }
  @keyframes hd-flow{ to{ stroke-dashoffset:-32 } }
}`,
  wires:{ colors:bow, gap:20, size:6.5, drop:0 },
  tip:`<circle r="18" fill="${gold}" opacity=".16"/><circle r="9.500" fill="${gold}" stroke="#0b0d14" stroke-width="1.500"/><circle r="4.500" fill="#8a5a22" stroke="#fff0cf" stroke-width="1.600"/>`,
  scene:t => `<div class="fest-night hd-scene"><svg class="fest-left" viewBox="0 0 320 214"><defs><linearGradient id="hd-field"><stop stop-color="#3ddc97"/><stop offset=".55" stop-color="#b9ec9f"/><stop offset="1" stop-color="${gold}"/></linearGradient></defs>
      <g class="fest-ornaments">${plait(12, 308, 26)}</g>${lettering(t(GREETING), 84)}<g class="fest-ornaments">${clover(62, 122, .56)}${clover(160, 126, .66, "#8fe3b4")}${clover(254, 120, .52)}<use href="#fest-star" x="110" y="130" color="${gold}"/><use href="#fest-star" x="208" y="128" color="${gold}"/></g></svg>
    <svg class="fest-right" viewBox="0 0 320 214">${cloud}<g fill="none" stroke-linecap="round">${strands.map((d, i)=> `<path class="hd-draw" pathLength="1" d="${d}" stroke="${bow[i]}" stroke-width="4"/><path class="hd-flow" d="${d}" stroke="#fff" stroke-width="3.500"/>`).join("")}
      <path class="hd-rain" d="M24 125V139M39 128V142M54 125V139M69 128V142" stroke="#67e8f9" stroke-width="2" stroke-dasharray="5 9" opacity=".7"/><path d="M8 178C60 170 110 178 170 178S270 186 316 181" stroke="#3f8f74" stroke-width="2.500"/></g><use href="#fest-bead" x="8" y="178" color="#3ddc97"/><use href="#fest-bead" x="316" y="181" color="${gold}"/>
      ${strands.map((_, i)=> `<circle cx="${34+i*7.500}" cy="92" r="3.600" fill="${bow[i]}" stroke="#0b0d14" stroke-width="1.500"/>`).join("")}
      ${PATCH.map(([x, y, k], i)=> `<g class="hd-sprout" data-sprout="${i}" hidden>${clover(x, y, k, greens[i%3], undefined, (177-y)/k)}</g>`).join("")}
      ${COINS.map((c, i)=> [c, i]).sort((a, b)=> a[0][1]-b[0][1]).map(([c, i])=> coin(c, i)).join("")}<g class="hd-pot">${pot}</g></svg></div>${ground}`,
  count:grow,
  live(s){ s.sky.fall(()=> drift(s), { rate:2 }); },
  drag(s, x, y){ if(Math.random()<.5) s.sky.burst(x, y, ()=> ({ shape:"star", color:gold, size:s.between(5, 9), speed:s.between(20, 80), life:.6, fade:.4 }), 1); },
  spark(s, x, y){ s.sky.burst(x, y, toss(s, .7), 20); },
  // A finished run makes the pot overflow, and the four-leaf clover glints.
  done(s){
    const view = s.editor.getBoundingClientRect(), from = (part, up) => { const b = s.root.querySelector(part)?.getBoundingClientRect(); return b?.width ? [b.left-view.left+b.width/2, b.top-view.top+b.height*up] : null; };
    const mouth = from(".hd-pot", 0), found = from(".hd-lucky", .3);
    if(mouth) for(let i = 0; i<4; i++) s.later(()=> s.sky.burst(...mouth, toss(s), 22), i*260);
    if(found) s.sky.burst(...found, ()=> ({ shape:"star", color:gold, size:s.between(6, 13), spin:1.5, speed:s.between(30, 110) }), 16);
  },
};

export default (id, page) => dress(day, page);

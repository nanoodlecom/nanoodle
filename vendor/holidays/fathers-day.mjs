// Father's Day is a day out on the lake. Every wire is a fishing line, every card is a tackle box, and the bait is a port.
import { dress, svgUrl, lettering } from "./stage.mjs";

const GREETING = "Happy Father’s Day";
// The red of a float leans to orange, so it is never taken for the editor's error red.
const RED = "#f4703f", FOAM = "#eaf4ff", ROPE = "#50627e", WOOD = "#c39a6b";
const inks = ["#ff79c6", "#67e8f9", "#ffcf6b", "#3ddc97", "#a78bfa", "#7c8cff"];
const shapes = {
  // Facing right, with an eye left open.
  fish(g){ g.ellipse(.1, 0, .34, .21, 0, 0, 7); g.moveTo(-.16, 0); g.quadraticCurveTo(-.36, -.04, -.5, -.24); g.quadraticCurveTo(-.4, 0, -.5, .24); g.quadraticCurveTo(-.36, .04, -.16, 0);
    g.moveTo(.31, -.05); g.arc(.27, -.05, .04, 0, 7, true); },
  drop(g){ g.moveTo(.5, 0); g.quadraticCurveTo(0, -.34, -.3, -.2); g.arc(-.3, 0, .2, -Math.PI/2, Math.PI/2, true); g.quadraticCurveTo(0, .34, .5, 0); },
};

const splash = (s, k = 1) => i => ({ shape:i%4 ? "dot" : "drop", face:-Math.PI/2, color:i%3 ? "#9fe4f5" : FOAM, size:s.between(2, 5)*k, alpha:.9, pull:330, drag:.6, life:s.between(.5, .9), fade:.3, speed:s.between(60, 170)*k, angle:-Math.PI/2 + s.between(-.85, .85) });
// A fish leaves the water, turns over at the top and goes back in. It passes behind the cards.
function leap(s, x, y, high, k = 1){
  const way = Math.random()<.5 ? -1 : 1, pull = 420, up = Math.sqrt(2*pull*high), life = 2*up/pull;
  s.sky.burst(x, y, splash(s, k), 9);
  s.sky.launch({ shape:way>0 ? "fish" : "hsif", color:s.pick(inks), size:34*k, x, y, vx:way*s.between(40, 80)*k, vy:-up, pull, turn:-1*way, spin:way*2/life, life, fade:.05,
    end:(px, py)=> s.sky.burst(px, py, splash(s, k), 12) });
}
shapes.hsif = g => { g.scale(-1, 1); shapes.fish(g); };
const lake = s => s.editor.clientHeight - 26;
const jump = (s, high) => leap(s, s.editor.clientWidth*s.between(.06, .94), lake(s), high, Math.min(1.1, .7+s.editor.clientWidth/3600));

// A fish is a port with noodles for fins. It looks to the left, at the bait.
const fish = `<g id="hd-fish" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linecap="round"><path d="M12-1C18-1 17-8 24-9M12 1C18 1 18 8 25 8M13 0C18 0 19 0 21-1M-3-8C0-14 5-14 10-13M0 8C2 12 5 13 8 12"/>
  <ellipse rx="13" ry="9" fill="#182338"/><ellipse rx="13" ry="9" fill="currentColor" fill-opacity=".3"/><path d="M-2-5Q2 0-2 5"/><path d="M4-3Q6-1 4 1" stroke-width="1.600"/><circle cx="-7" cy="-2" r="2.200" fill="#fff" stroke="none"/><circle cx="-7.600" cy="-2" r="1" fill="#0b0d12" stroke="none"/></g>`;
const school = [[108, 146, .95, 0], [150, 168, 1.1, 2], [196, 142, 1, 1], [246, 168, .9, 3], [106, 188, .85, 4], [290, 140, .8, 5], [200, 194, .8, 0], [288, 194, .75, 1]];
// Drawn once and reused. The shared styles for the wires would restyle its paths inside the tip.
const cork = `<g id="hd-float"><path d="M0-15V-9M0 9V13" stroke="${FOAM}" stroke-width="2.200" stroke-linecap="round"/><circle r="9" fill="${FOAM}"/><path d="M-9 0A9 9 0 0 0 9 0Z" fill="${RED}"/><path d="M-9 0H9" stroke="#0b0d12" stroke-width="1.500"/><path d="M-5 5Q-3 7 0 7" fill="none" stroke="#fff" stroke-width="1.600" stroke-linecap="round" opacity=".7"/></g>`;
const float = (x, y, k) => `<use href="#hd-float" transform="translate(${x} ${y}) scale(${k})"/>`;

// The boat carries a node card with a handle on it.
const boat = `<g class="hd-boat"><path d="M190 80C166 44 128 14 82 10" fill="none" stroke="${WOOD}" stroke-width="3"/><path d="M190 80 180 65" stroke="#ffcf6b" stroke-width="5"/><circle cx="178" cy="71" r="4.500" fill="#182338" stroke="#a5b4ff" stroke-width="2"/>
  <g transform="translate(206 54)"><path d="M12 0C12-9 30-9 30 0" stroke="#a5b4ff" stroke-width="2.600"/><rect width="42" height="32" rx="4" fill="#1b2233" stroke="#7c8cff" stroke-width="1.800"/><path d="M1 9H41" stroke="#7c8cff" stroke-width="1.400"/><path d="M8 4.800H20M9 17H27M9 23H21" stroke="#9aabcc" stroke-width="1.800"/><circle cy="18" r="3.400" fill="#ff79c6"/><circle cx="42" cy="18" r="3.400" fill="#3ddc97"/></g>
  <path d="M262 84V56C262 50 272 50 272 56V84" fill="#20283d" stroke="#67e8f9" stroke-width="1.800"/><path d="M262 60H272" stroke="#67e8f9" stroke-width="1.800"/>
  <path d="M132 76C146 82 160 83 180 83H254C272 83 284 80 298 72C294 92 284 106 268 108H164C148 106 136 94 132 76Z" fill="#2a2430" stroke="${WOOD}" stroke-width="2.600"/><path d="M139 90C160 95 270 95 291 88" stroke="${WOOD}" stroke-width="1.500"/>
  <path d="M224 90 258 126" stroke="${WOOD}" stroke-width="3"/><path d="M255 121 266 135" stroke="${WOOD}" stroke-width="7"/><circle cx="224" cy="90" r="3" fill="#ffcf6b"/></g>`;

// A cattail is already a wire with something on the end of it.
const reeds = (x, k, list) => `<g transform="translate(${x} 100) scale(${k})" fill="none" stroke-linecap="round">${list.map(([dx, h, lean])=> `<path d="M${dx} 0C${dx} ${-h*.5} ${dx+lean} ${-h*.6} ${dx+lean} ${-h}v-12" stroke="#2f8d7c" stroke-width="2.200"/><path d="M${dx+lean} ${-h}v-10" stroke="#a9744a" stroke-width="6.500"/>`).join("")}<path d="M-8 0C-10-20-16-26-22-34M20 0C22-18 30-24 36-30" stroke="#2f8d7c" stroke-width="2.600"/></g>`;
const ripple = (x, y, w) => `<path d="M${x} ${y}q${w/8}-3 ${w/4} 0t${w/4} 0 ${w/4} 0 ${w/4} 0"/>`;
const chair = (x, ink) => `<g transform="translate(${x} 62)" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M-10 0 9-15M10 0-9-15" stroke="#8ea0c2" stroke-width="2"/><path d="M-11-31-9-15H10" stroke="${ink}" stroke-width="4.500"/></g>`;
const shore = `<svg class="hd-ground" height="104" viewBox="0 0 1440 104" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="hd-water" x2="0" y2="1"><stop stop-color="#1d3b52"/><stop offset="1" stop-color="#122033"/></linearGradient></defs>
  <path d="M0 54C120 24 240 16 370 34S570 58 690 48 930 14 1090 18 1330 46 1440 38V80H0Z" fill="#152031"/><path d="M0 66C200 44 330 48 520 62S900 50 1100 62 1340 56 1440 60V80H0Z" fill="#1a2a3b"/>
  <path d="M0 70H1440V104H0Z" fill="url(#hd-water)"/><path d="M0 70H1440" stroke="#4f86a0" stroke-width="1.500" opacity=".8"/>
  <g class="hd-ripples" fill="none" stroke="#7fc4d8" stroke-width="1.800" stroke-linecap="round" opacity=".6">${[[290, 82, 60], [420, 94, 80], [548, 80, 48], [660, 92, 72], [1160, 86, 60]].map(r=> ripple(...r)).join("")}</g>
  <g stroke-linecap="round"><path d="M960 64V96M1020 64V98M1080 64V96M1120 64V90" stroke="#6b5a48" stroke-width="5"/><path d="M944 63H1140" stroke="${WOOD}" stroke-width="6"/><path d="M976 60v5M1008 60v5M1040 60v5M1072 60v5M1104 60v5" stroke="#1a2438" stroke-width="1.500"/></g>
  ${chair(985, "#67e8f9")}${chair(1024, "#ffb454")}<path d="M1052 60V47h8V60Z" fill="#20283d" stroke="#a5b4ff" stroke-width="1.600"/>
  ${reeds(330, 1, [[0, 44, -5], [8, 58, 2], [17, 38, 8]])}${reeds(590, .85, [[0, 50, -6], [10, 36, 7]])}${reeds(1128, 1, [[0, 40, -4], [9, 56, 4], [18, 34, 9]])}
  <g fill="none" stroke="#7fc4d8" stroke-width="1.500" opacity=".7"><ellipse cx="722" cy="86" rx="16" ry="3.500"/><ellipse cx="722" cy="86" rx="28" ry="6" opacity=".5"/></g>${float(722, 81, .8)}</svg>`;

// Handle and catches, so that a card is a tackle box. It stands on the top edge and covers nothing.
const handle = ink => svgUrl(`<svg viewBox="0 0 74 18" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M18 14C18 1 56 1 56 14" stroke="${ink}" stroke-width="3.500"/><path d="M29 5.500Q37 3.500 45 5.500" stroke="#eaf4ff" stroke-width="5"/><path d="M13 14.500H23M51 14.500H61" stroke="#8ea0c2" stroke-width="4"/></svg>`);

export default (id, page) => dress({
  id:"fathers-day", shapes,
  hat:{ w:28, h:16, x:-3, y:-11, svg:`<svg viewBox="0 0 34 19" stroke-linejoin="round" stroke-linecap="round"><path d="M8 11C8 4 10 2 13 2H22C25 2 26 5 26.500 11Z" fill="#7d8f63"/><path d="M1.500 16C4 11 8 9.500 17 9.500S30 11 32.500 16C28 18.500 6 18.500 1.500 16Z" fill="#96a878"/><path d="M8 10.500Q17 7.500 26.500 10.500" fill="none" stroke="#4f5d3e" stroke-width="2.200"/><path d="M22 9C25 6 24 4 27 2" fill="none" stroke="#ffcf6b" stroke-width="1.600"/><circle cx="22" cy="9" r="2.400" fill="${RED}"/></svg>` },
  css:`
#editor[data-day="fathers-day"] .node::before{ content:""; position:absolute; z-index:1; left:50%; top:-15px; width:74px; height:18px; margin-left:-37px; background:${handle("#7c8cff")} center/contain no-repeat }
#editor[data-day="fathers-day"] .node:is([data-id$="2"],[data-id$="5"],[data-id$="8"])::before{ background-image:${handle("#2fae7c")} }
#editor[data-day="fathers-day"] .node:is([data-id$="3"],[data-id$="6"],[data-id$="9"])::before{ background-image:${handle("#d98a3a")} }
#editor[data-day="fathers-day"] .node.sel::before{ opacity:0 }
/* Both colors sit on the same spots of the line, one a little higher, and make two-tone floats. */
#holidays .hd-wires path[style]{ --i:0!important }
#holidays .hd-wires path[style]+path{ translate:0 -2.500px; stroke-width:calc(var(--hd-size)*.72) }
@container (max-width:480px) and ((max-height:499px) or (min-aspect-ratio:4/5)){ #holidays .hd-scene .fest-left{ left:0; bottom:32px; width:150px } }
#holidays .hd-boat, #holidays .hd-catch{ transform-box:fill-box; transform-origin:50% 80% }
@media (prefers-reduced-motion:no-preference){
  #editor[data-day="fathers-day"] .node.sel::before{ animation:hd-lift .4s ease-in }
  #holidays .hd-live:not(.hd-running) .hd-wires path{ animation-name:hd-bob }
  #holidays .hd-live .hd-boat{ animation:hd-rock 2.600s steps(8) infinite alternate }
  #holidays .hd-live .hd-ripples{ animation:hd-drift 5s steps(12) infinite alternate }
  #holidays .hd-live .hd-catch use{ animation:hd-swim 3s steps(8) calc(var(--i)*-.7s) infinite alternate }
  #holidays .hd-catch.new{ animation:hd-arrive 1.100s cubic-bezier(.2,.7,.2,1) }
  @keyframes hd-lift{ from{ opacity:1; translate:0 0 } to{ opacity:0; translate:0 -9px } }
  @keyframes hd-bob{ to{ transform:translateY(2px) } }
  @keyframes hd-rock{ from{ rotate:-1.300deg } to{ rotate:1.300deg; translate:0 1.500px } }
  @keyframes hd-drift{ from{ transform:translateX(-10px) } to{ transform:translateX(12px) } }
  @keyframes hd-swim{ from{ translate:3px 0 } to{ translate:-4px 2px } }
  @keyframes hd-arrive{ from{ opacity:0; translate:90px 14px } }
}`,
  wires:{ colors:[RED, FOAM], gap:30, size:8.5, drop:2 },
  tip:`<g fill="none" stroke="#7fc4d8"><ellipse cy="5" rx="17" ry="5" stroke-width="1.800"/><ellipse cy="5" rx="27" ry="8.500" stroke-width="1.300" opacity=".5"/></g>${float(0, 0, 1)}`,
  scene:t => `<div class="fest-night hd-scene"><svg class="fest-left" viewBox="0 0 320 214"><g class="fest-ornaments" stroke-linecap="round" fill="none">
      <path d="M22 45C110 22 220 2 301 15" stroke="${WOOD}" stroke-width="3.200"/><path d="M-6 52 38 41" stroke="#ffcf6b" stroke-width="7"/><circle cx="55" cy="47" r="8" fill="#182338" stroke="#a5b4ff" stroke-width="2.600"/><circle cx="55" cy="47" r="2.500" fill="#a5b4ff"/>
      <path d="M60 41C86 34 92 37 109 28S170 20 186 15 270 14 301 15V34" stroke="var(--ice)" stroke-width="1.500"/><path d="M109 28v-4M186 15v-4M250 13v-3" stroke="#a5b4ff" stroke-width="3"/>${float(301, 48, .95)}</g>
      ${lettering(t(GREETING), 95)}</svg>
    <svg class="fest-right" viewBox="0 0 320 214"><defs>${fish}${cork}<radialGradient id="hd-deep" cy="0" r="1" gradientTransform="matrix(.5 0 0 1 .25 0)"><stop stop-color="#5ad1e6" stop-opacity=".34"/><stop offset="1" stop-color="#5ad1e6" stop-opacity="0"/></radialGradient></defs><g class="fest-ornaments" fill="none" stroke-linecap="round" stroke-linejoin="round">
      ${boat}<path d="M12 104C36 96 52 112 78 104S120 98 146 104 196 112 222 104 280 98 310 104C300 178 240 214 160 214S22 178 12 104Z" fill="url(#hd-deep)"/><path d="M12 104C36 96 52 112 78 104S120 98 146 104 196 112 222 104 280 98 310 104" stroke="var(--ice)" stroke-width="2.600"/><use href="#fest-bead" x="12" y="104" color="var(--ice)"/><use href="#fest-bead" x="310" y="104" color="var(--lilac)"/>
      <path d="M82 10C74 40 66 60 62 86" stroke="#a5b4ff" stroke-width="1.600"/><path d="M62 108C62 124 74 128 68 146" stroke="#a5b4ff" stroke-width="1.800"/>${float(62, 100, .9)}
      <circle cx="68" cy="150" r="12" fill="var(--rose)" opacity=".18"/><use href="#fest-bead" x="68" y="151" color="var(--rose)"/>
      ${school.map(([x, y, k, c], i)=> `<g class="hd-catch" hidden><use href="#hd-fish" style="--i:${i}" transform="translate(${x} ${y}) scale(${k})" color="${inks[c]}"/></g>`).join("")}
      <g stroke="#9fe4f5" stroke-width="1.500"><circle cx="40" cy="136" r="3"/><circle cx="34" cy="124" r="2"/><circle cx="232" cy="128" r="2.500"/></g></g></svg></div>${shore}`,
  // One more fish comes to look for every result in the open workflow.
  count(s, { results }){
    const n = Math.min(school.length, results+2), before = s.fish;
    s.fish = n;
    s.root.querySelectorAll(".hd-catch").forEach((f, i)=>{ f.toggleAttribute("hidden", i>=n); f.classList.toggle("new", before!=null && i>=before && i<n); });
  },
  live(s, ms){
    for(let at = 2500; at<ms-3000; at += s.between(5000, 8000)) s.later(()=> jump(s, s.between(50, 110)), at);
  },
  drag(s, x, y){ if(Math.random()<.3) s.sky.burst(x, y+4, splash(s, .6), 2); },
  spark(s, x, y){ s.sky.burst(x, y, splash(s, 1.1), 24); leap(s, x, y, 130, .9); },
  // A finished run makes the whole lake jump.
  done(s){
    const box = s.root.querySelector(".hd-boat").getBoundingClientRect(), view = s.editor.getBoundingClientRect(), k = box.width/240;
    for(let i = 0; i<9; i++) s.later(()=> jump(s, s.editor.clientHeight*s.between(.18, .45)), i*230);
    if(k) for(let i = 0; i<5; i++) s.later(()=> leap(s, box.left-view.left+box.width*[.45, .12, .75, .3, .6][i], box.top-view.top+box.height*.76, s.between(60, 95)*k, .85*k), 150+i*380);
  },
}, page);

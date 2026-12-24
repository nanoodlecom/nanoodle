// The Fourth of July is an evening in a small-town park: bunting, a bandstand, a coiled noodle for a horn, and rockets
// waiting on the lawn. At eight in the evening, where the visitor is, the sky gets dark and the show starts.
import { dress, svgUrl, moving, lettering } from "./stage.mjs";

const GREETING = "Happy Fourth of July";
// A berry red, so it is never taken for the editor's error red.
const RED = "#e8446a", WHITE = "#f4f7ff", BLUE = "#5b8cff", BRASS = "#ffcf6b", STEEL = "#8ea0c2";
const trio = [RED, WHITE, BLUE];
const DARK = 20;                    // the hour when the show starts

// Points of a five-pointed star, tip up, out to 1.
const points = Array.from({ length:10 }, (_, i)=> { const a = i*Math.PI/5 - Math.PI/2, r = i%2 ? .42 : 1; return [Math.cos(a)*r, Math.sin(a)*r]; });
const star = (x, y, r, fill, more = "") => `<path ${more} d="M${points.map(([a, b])=> `${(x+a*r).toFixed(1)} ${(y+b*r).toFixed(1)}`).join("L")}Z" fill="${fill}"/>`;
const shapes = {
  star5(g){ points.forEach(([x, y], i)=> i ? g.lineTo(x*.5, y*.5) : g.moveTo(x*.5, y*.5)); g.closePath(); },
  dash(g){ g.rect(-.5, -.09, 1, .18); },
};

// Three kinds of shell. Drag slows every spark alike, so a burst keeps the shape its speeds give it.
const shells = {
  // the outline of a star
  star:(s, k, ink) => (i, n) => { const at = i/n*10, a = points[at|0], b = points[((at|0)+1)%10], f = at%1, x = a[0]+(b[0]-a[0])*f, y = a[1]+(b[1]-a[1])*f;
    return { angle:Math.atan2(y, x), speed:Math.hypot(x, y)*260*k, color:ink, size:4.500*k, pull:14, drag:1.9, life:s.between(1.5, 1.9), fade:.7 }; },
  // red, white and blue rings
  rings:(s, k) => (i, n) => { const ring = i%3; return { angle:i/n*6.283, face:i/n*6.283, speed:[250, 170, 90][ring]*k, shape:ring===1 ? "star5" : "dot", color:trio[ring], size:(ring===1 ? 9 : 4.500)*k, pull:20, drag:1.9, life:s.between(1.3, 1.7), fade:.7 }; },
  // long gold noodles that hang and fall
  willow:(s, k) => i => { const angle = s.between(0, 6.283); return { angle, speed:s.between(60, 230)*k, color:i%6 ? BRASS : WHITE, size:s.between(2.500, 4)*k, pull:62, drag:1.5, life:s.between(1.8, 2.8), fade:1.6 }; },
};
function rocket(s, x, y, top, k = 1, kind = s.pick(["star", "rings", "rings", "willow"])){
  const life = s.between(.85, 1.1), ink = s.pick(trio);
  s.sky.launch({ shape:"dash", face:Math.PI/2, color:"#ffe9bf", size:14, x, y, vx:s.between(-16, 16), vy:-(y-top)/life, life, fade:.1, end:(px, py)=> s.sky.burst(px, py, shells[kind](s, k, ink), kind==="star" ? 50 : 54) });
}
const reach = s => Math.min(1, .45+s.editor.clientWidth/2400);
function volley(s, count, ms){
  if(!moving()) return;
  const w = s.editor.clientWidth, h = s.editor.clientHeight;
  for(let i = 0; i<count; i++) s.later(()=> rocket(s, w*s.between(.06, .94), h-40, h*s.between(.12, .5), reach(s)*s.between(.75, 1.15)), i*ms/count + s.between(0, 300));
}
// Whatever stands on the lawn goes up first.
function rack(s){
  const view = s.editor.getBoundingClientRect();
  [...s.root.querySelectorAll(".hd-rocket:not([hidden])")].forEach((r, i)=> s.later(()=> {
    const box = r.getBoundingClientRect(), x = box.left-view.left+box.width/2, y = box.top-view.top;
    if(!box.width) return;
    rocket(s, x, y, y>view.height*.4 ? y-view.height*.3 : Math.max(30, y-90), reach(s)*.6, ["star", "rings", "willow"][i%3]);
    if(moving()) r.animate([{ opacity:0 }, { opacity:0, offset:.8 }, { opacity:1 }], 2600);
  }, i*260));
}

const pennant = (x, y, a, i) => `<g transform="translate(${x} ${y}) rotate(${a})"><path d="M-12 0H12L0 29Z" fill="${trio[i%3]}" fill-opacity="${i%3===1 ? .9 : .82}" stroke="${trio[i%3]}" stroke-width="2" stroke-linejoin="round"/>${star(0, 9.500, 6, i%3===1 ? "#3f6fe0" : WHITE, `class="hd-node" hidden`)}</g>`;
const flags = [[24, 21, 20], [55, 30, 13], [87, 35, 4], [119, 34, -6], [150, 28, -15], [187, 14, 14], [218, 21, 8], [250, 23, -1], [282, 20, -11]];

// Half a rosette, as it hangs from a porch rail: blue in the middle, then white, then red.
const fan = (x, y, r) => `<g transform="translate(${x} ${y})">${[[r, RED], [r*.7, WHITE], [r*.42, "#3f6fe0"]].map(([q, c])=> `<path d="M${-q} 0A${q} ${q} 0 0 0 ${q} 0Z" fill="${c}"/>`).join("")}<path d="M0 0V${r}M0 0 ${-r*.7} ${r*.7}M0 0 ${r*.7} ${r*.7}" stroke="#0b0d12" stroke-width="1" opacity=".45"/></g>`;

const firework = (x, y, k, ink, bead) => `<g transform="translate(${x} ${y}) scale(${k})" color="${bead}">${[-100, -62, -28, 8, 45, 82, 118, 155, 200, 238].map((a, i)=> { const r = i%2 ? 36 : 44, q = a*Math.PI/180, x2 = Math.cos(q)*r, y2 = Math.sin(q)*r; return `<path d="M${(x2*.2).toFixed(1)} ${(y2*.2).toFixed(1)}Q${(x2*.8).toFixed(1)} ${(y2*.8-7).toFixed(1)} ${x2.toFixed(1)} ${(y2+6).toFixed(1)}" fill="none" stroke="${ink}" stroke-width="2.400" stroke-linecap="round"/><circle cx="${x2.toFixed(1)}" cy="${(y2+6).toFixed(1)}" r="3.200" fill="currentColor"/>`; }).join("")}</g>`;

const bandstand = `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M66 172H312" stroke="#50627e" stroke-width="2.500"/><use href="#fest-bead" x="66" y="172" color="var(--ice)"/><use href="#fest-bead" x="312" y="172" color="var(--rose)"/>
  <path d="M116 158H284V172H116Z" fill="#1b2539" stroke="${STEEL}" stroke-width="2"/><path d="M106 172V166H116" stroke="${STEEL}" stroke-width="2"/>
  <path d="M124 80V158M168 82V158M232 82V158M276 80V158" stroke="${WHITE}" stroke-width="3.600"/><path d="M124 136H168M232 136H276" stroke="${WHITE}" stroke-width="2.400"/><path d="M135 137V157M146 137V157M157 137V157M243 137V157M254 137V157M265 137V157" stroke="${STEEL}" stroke-width="1.600"/>
  <path d="M104 78C132 70 168 56 178 34H222C232 56 268 70 296 78Z" fill="#1b2c52" stroke="${BLUE}" stroke-width="2.600"/><path d="M148 76C172 64 186 52 191 35M252 76C228 64 214 52 209 35M200 76V35" stroke="${WHITE}" stroke-width="2.200" opacity=".85"/>
  <path d="M184 34V26H216V34" fill="#1b2539" stroke="${WHITE}" stroke-width="2"/><path d="M180 26 200 14 220 26Z" fill="${RED}" stroke="${RED}" stroke-width="2"/><path d="M200 14V8" stroke="${BRASS}" stroke-width="2"/>
  ${star(200, 2, 9, BRASS)}<path d="M102 79H298" stroke="${WHITE}" stroke-width="4"/>${[124, 162, 200, 238, 276].map(x=> fan(x, 81, 17)).join("")}
  <g class="hd-horn" transform="translate(0 -3)"><path d="M186 137C190 133 194 133 198 134C212 137 215 122 203 119S186 128 192 137 214 147 218 134 214 112 201 110" stroke="${BRASS}" stroke-width="3.400"/><path d="M203 110C194 110 190 106 186 100L178 119C186 118 192 113 203 113Z" fill="#6d5527" stroke="${BRASS}" stroke-width="2.200"/><circle cx="185" cy="138" r="3" fill="var(--rose)"/></g>
  <path d="M182 146V156Q200 162 218 156V146" fill="#7a2440" stroke="${RED}" stroke-width="2"/><path d="M182 148 191 158 200 150 209 158 218 148" stroke="${WHITE}" stroke-width="1.500"/><ellipse cx="200" cy="146" rx="18" ry="3.500" fill="${WHITE}" stroke="${RED}" stroke-width="1.500"/></g>`;

const rockets = [[98, 0], [82, 1], [66, 2], [50, 0], [34, 1], [18, 2]];
const lawn = `<g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M10 160H106M18 160V172M98 160V172" stroke="#a9744a" stroke-width="3.500"/>${rockets.map(([x, i])=> `<g class="hd-rocket" hidden><path d="M${x} 150V168" stroke="#c39a6b" stroke-width="2"/><rect x="${x-5}" y="126" width="10" height="25" rx="1.500" fill="${trio[i]}" stroke="${trio[i]}" stroke-width="1.500"/><path d="M${x-5} 136C${x-1} 132 ${x+1} 139 ${x+5} 135M${x-5} 144C${x-1} 140 ${x+1} 147 ${x+5} 143" stroke="${i===1 ? BLUE : WHITE}" stroke-width="2"/><path d="M${x-7} 126 ${x} 113 ${x+7} 126Z" fill="${i ? RED : BLUE}" stroke="${i ? RED : BLUE}" stroke-width="1.500"/></g>`).join("")}</g>`;

// The park. The lights hang from post to post like wires.
const oak = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M0 2V-22M0-12 8-20" stroke="#6b5a48" stroke-width="4"/><path d="M-6-20C-24-18-28-36-16-40C-18-56 4-62 10-50C26-54 32-34 20-30C20-18 6-16 2-24C-2-34 10-38 10-32M-14-30C-10-38-2-36-4-30" stroke="#2f8d7c" stroke-width="3" fill="#15302f"/></g>`;
const post = x => `<path d="M${x} 92V34" stroke="#5d6f92" stroke-width="3" stroke-linecap="round"/>`;
const string = (a, b) => { const bulb = f => [a+(b-a)*f, 35+4*18*f*(1-f)]; return `<path d="M${a} 35Q${(a+b)/2} 71 ${b} 35" fill="none" stroke="#50627e" stroke-width="2"/>${[.1, .26, .42, .58, .74, .9].map(f=> { const [x, y] = bulb(f); return `<circle cx="${x.toFixed(1)}" cy="${(y+5).toFixed(1)}" r="9" fill="#ffd58a" opacity=".13"/><circle cx="${x.toFixed(1)}" cy="${(y+4).toFixed(1)}" r="3.200" fill="#ffe2a6"/>`; }).join("")}`; };
const chair = (x, ink) => `<g transform="translate(${x} 92)" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M-9 0 8-12M9 0-8-12" stroke="${STEEL}" stroke-width="1.800"/><path d="M-10-26-8-12H9" stroke="${ink}" stroke-width="4"/></g>`;
const park = `<svg class="hd-ground" height="108" viewBox="0 0 1440 108" preserveAspectRatio="xMidYMax slice"><defs><radialGradient id="hd-dusk" cx=".5" cy="1" r=".5"><stop stop-color="#ffb454" stop-opacity=".3"/><stop offset=".45" stop-color="${RED}" stop-opacity=".14"/><stop offset="1" stop-color="${BLUE}" stop-opacity="0"/></radialGradient></defs>
  <rect class="hd-day" x="100" y="-150" width="1240" height="258" fill="url(#hd-dusk)"/><path d="M0 74C180 48 340 52 560 70S980 44 1180 60 1380 62 1440 56V108H0Z" fill="#131d2c"/>
  ${oak(292, 78, .9)}${oak(486, 74, .7)}${oak(1130, 70, .8)}${oak(1176, 74, 1)}
  <path d="M0 90C240 76 480 84 720 90S1200 84 1440 88V108H0Z" fill="#182a33"/><path d="M0 90C240 76 480 84 720 90S1200 84 1440 88" fill="none" stroke="#35705f" stroke-width="1.800"/>
  ${[360, 530, 700, 870, 1040].map(post).join("")}${string(360, 530)}${string(530, 700)}${string(700, 870)}${string(870, 1040)}
  ${chair(604, RED)}${chair(632, WHITE)}${chair(660, BLUE)}<g transform="translate(-52)"><path d="M760 98 800 88H852L818 98Z" fill="#2a3f7a" stroke="${WHITE}" stroke-width="1.500" stroke-linejoin="round"/><path d="M779 93H835M785 98 826 88" stroke="${WHITE}" stroke-width="1.500"/><path d="M822 88V79H838V88Z" fill="#6b4a2c" stroke="#c39a6b" stroke-width="1.500"/><path d="M823 79Q830 68 837 79" fill="none" stroke="#c39a6b" stroke-width="1.800"/></g></svg>`;

// Small flags on a string above each card. Cards are 210 to 340 pixels wide, so the stretch hardly shows.
const line = flip => svgUrl(`<svg viewBox="0 0 220 20" preserveAspectRatio="none"><path d="M4 20V3M216 20V3" stroke="${STEEL}" stroke-width="2.500" stroke-linecap="round"/><path d="M4 4Q110 14 216 4" fill="none" stroke="${STEEL}" stroke-width="1.500"/>${Array.from({ length:11 }, (_, i)=> { const x = 20+i*18, f = (x-4)/212, y = 4+20*f*(1-f); return `<path d="M${x-6} ${y}h12l-6 9.500Z" fill="${trio[(flip ? i+2 : i)%3]}"/>`; }).join("")}</svg>`);

export default (id, page) => dress({
  id:"independence-day", shapes,
  hat:{ w:21, h:22.500, x:-3, y:-12.500, svg:`<svg viewBox="0 0 28 30" stroke-linejoin="round"><g transform="rotate(-9 14 20)"><path d="M6.500 3Q14 5.500 21.500 3L20 22H8Z" fill="${WHITE}"/><path d="M9 4C11 9 8 12 10 17M14 4.500C16 9 13 12 14.500 17M19 4C20.500 9 17.500 12 18.800 17" fill="none" stroke="${RED}" stroke-width="2.600"/><path d="M7.500 16Q14 18.500 20.500 16L20 23H8Z" fill="#3f6fe0"/>${star(14, 20, 3.300, WHITE)}<path d="M2 23Q14 28 26 23" fill="none" stroke="${WHITE}" stroke-width="3.200" stroke-linecap="round"/></g></svg>` },
  css:`
#editor[data-day="independence-day"] .node::before{ content:""; position:absolute; z-index:1; left:6px; right:6px; top:-19px; height:19px; background:${line()} 0 0/100% 100% no-repeat }
#editor[data-day="independence-day"] .node:is([data-id$="2"],[data-id$="5"],[data-id$="8"])::before{ background-image:${line(1)} }
#editor[data-day="independence-day"] .node.sel::before{ opacity:0 }
#holidays .hd-greeting{ fill:url(#hd-flagink) }
@container (max-width:480px) and ((max-height:499px) or (min-aspect-ratio:4/5)){ #holidays .hd-scene .fest-left{ left:0; bottom:32px; width:150px } }
@media (prefers-reduced-motion:no-preference){
  #editor[data-day="independence-day"] .node.sel::before{ animation:hd-gust .45s ease-in }
  #holidays .hd-rocket.new{ transform-box:fill-box; transform-origin:50% 100%; animation:fest-pop .7s cubic-bezier(.18,.8,.27,1) }
  #holidays .hd-live .hd-horn{ transform-box:fill-box; transform-origin:50% 100%; animation:hd-toot 1.200s steps(4) infinite alternate }
  @keyframes hd-gust{ from{ opacity:1; translate:0 0 } to{ opacity:0; translate:8px -14px; rotate:-3deg } }
  @keyframes hd-toot{ from{ rotate:-3deg } to{ rotate:4deg } }
}`,
  wires:{ colors:trio, gap:22, size:4, drop:5, aside:-4, long:5, glow:.8 },
  tip:`<circle r="22" fill="#ffe9bf" opacity=".14"/><use href="#hd-sparkler"/>`,
  scene:t => `<div class="fest-night hd-scene"><svg class="fest-left" viewBox="0 0 320 214"><defs><linearGradient id="hd-flagink"><stop stop-color="${RED}"/><stop offset=".3" stop-color="#ff9fb4"/><stop offset=".5" stop-color="${WHITE}"/><stop offset=".72" stop-color="#9dbcff"/><stop offset="1" stop-color="${BLUE}"/></linearGradient><g id="hd-sparkler" stroke-linecap="round" fill="none">${Array.from({ length:14 }, (_, i)=> `<path transform="rotate(${i*25.700})" d="M0-5V${i%2 ? -12 : -18}" stroke="${trio[i%3]}" stroke-width="2"/>`).join("")}<circle r="4" fill="#fff6dd"/></g></defs>
      <g class="fest-ornaments"><path d="M-6 6C40 36 112 54 169 8C214 28 266 30 312 6" fill="none" stroke="${STEEL}" stroke-width="2.200"/>${flags.map((f, i)=> pennant(...f, i)).join("")}<use href="#fest-bead" x="169" y="9" color="${BRASS}"/><use href="#fest-bead" x="312" y="6" color="var(--ice)"/></g>${lettering(t(GREETING), 99)}</svg>
    <svg class="fest-right" viewBox="0 0 320 214"><g class="fest-ornaments"><g class="hd-dark" hidden>${firework(52, 48, .95, BRASS, WHITE)}${firework(118, 22, .5, RED, WHITE)}${firework(290, 32, .55, BLUE, WHITE)}</g><g transform="translate(0 12)">${lawn}${bandstand}</g></g></svg></div>${park}`,
  // A star on the bunting for every card, and a rocket on the lawn for every result.
  count(s, { nodes, results }){
    s.root.querySelectorAll(".hd-node").forEach((n, i)=> n.toggleAttribute("hidden", i>=nodes));
    const n = Math.min(rockets.length, results+2), before = s.rockets;
    s.rockets = n;
    s.root.querySelectorAll(".hd-rocket").forEach((r, i)=>{ r.toggleAttribute("hidden", i>=n); r.classList.toggle("new", before!=null && i>=before && i<n); });
  },
  tick(s, now){
    const dark = now.getHours()>=DARK;
    if(dark === s.dark) return;
    const opening = s.dark === false;
    s.dark = dark;
    s.root.querySelector(".hd-dark").toggleAttribute("hidden", !dark);
    s.root.querySelector(".hd-day").style.opacity = dark ? .35 : 1;
    if(opening && !document.hidden) volley(s, 16, 14000);
  },
  live(s, ms){
    // Fireflies come up from the grass.
    for(let at = 500; at<ms-4000; at += s.between(700, 1500)) s.later(()=> s.sky.launch({ color:"#e6f28a", size:s.between(3, 4.500), x:s.editor.clientWidth*s.between(.04, .96), y:s.editor.clientHeight-s.between(20, 70), vy:-s.between(8, 22), sway:26, beat:s.between(.8, 1.6), alpha:.9, life:s.between(2.5, 4), fade:2 }), at);
    if(s.dark) volley(s, 20, ms-4000);
    else s.later(()=> rack(s), 6000);
  },
  drag(s, x, y){ s.sky.burst(x, y, ()=> { const angle = s.between(0, 6.283); return { shape:"dash", color:s.pick([...trio, "#ffe9bf"]), size:s.between(5, 10), speed:s.between(70, 200), pull:140, life:.5, fade:.3, angle, face:angle }; }, 3); },
  spark(s, x, y){ s.sky.burst(x, y, shells.star(s, .75, WHITE), 60); s.sky.burst(x, y, shells.star(s, .45, s.pick([RED, BLUE])), 30); },
  done(s){ rack(s); volley(s, 6, 2400); },
}, page);

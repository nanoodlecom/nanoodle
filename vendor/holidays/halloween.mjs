// The last week of October. Something in the dark watches every node, and the lantern lights when a run has results.
import { dress, svgUrl, moving, lettering } from "./stage.mjs";

const GREETING = "Happy Halloween";
const glow = ["#ff9a3d", "#b58cff", "#9be15d"], sweets = ["#ff79c6", "#5ad1e6", "#ffb454", "#3ddc97", "#a78bfa"];

// What sits on a card: a cat whose tail is a wire, a small pumpkin, or a web spun over the corner.
const small = (box, art) => svgUrl(`<svg viewBox="0 0 ${box} 40" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${art}</svg>`);
const sits = {
  cat:small(44, `<path d="M30 35C40 36 43 27 37 24C32 21 32 13 39 11" stroke="#7a62b8" stroke-width="3.4"/><circle cx="39.5" cy="9" r="3.6" fill="#ff9a3d"/>
    <path d="M7 39C7 31 9 26 12 23C7 20 6 14 8 5L14 9.5H20L26 5C28 14 27 20 23 23C29 26 32 31 32 39Z" fill="#17122a" stroke="#7a62b8"/><path d="M12 15.5q2.5-3 4 .5-2.5 2-4-.5M22 15.5q-2.5-3-4 .5 2.5 2 4-.5" fill="#ffd34d"/>`),
  pumpkin:small(44, `<path d="M22 14C21 8 25 8 25 3" stroke="#6fbf4a" stroke-width="3.4"/><g fill="#7c3413" stroke="#ff9a3d"><ellipse cx="12" cy="26" rx="8" ry="11"/><ellipse cx="32" cy="26" rx="8" ry="11"/><ellipse cx="22" cy="26" rx="11" ry="13"/></g>
    <circle cx="16.5" cy="23" r="2.6" fill="#ffe08a"/><circle cx="27.5" cy="23" r="2.6" fill="#ffe08a"/><path d="M14 30q2.5 4 4.5 1t4.5 1 4-2" stroke="#ffe08a" stroke-width="2.2"/>`),
  web:small(76, `<g stroke="#c9bff0" stroke-width="1.5"><path d="M74 38V2M74 38 58 6M74 38 38 15M74 38 20 26M74 38H4"/><path d="M74 24Q69 24 66.5 23Q63 27 58 28Q56 31 50.5 32.5Q50 35 46 38M74 12Q66 15 62 13Q56 19 48 21.5Q42 27 33 29Q32 34 24 38"/></g>`),
};
const card = '#editor[data-day="halloween"] .node';
const css = `
.hd svg{ stroke-linecap:round; stroke-linejoin:round }
${card}::before{ content:""; position:absolute; z-index:1; left:12px; top:-33px; width:39px; height:35px; background:${sits.cat} center bottom/contain no-repeat }
${card}:is([data-id$="2"],[data-id$="5"],[data-id$="8"])::before{ background-image:${sits.web}; left:auto; right:-1px; top:-35px; width:68px; height:36px }
${card}:is([data-id$="3"],[data-id$="6"],[data-id$="9"])::before{ background-image:${sits.pumpkin}; left:auto; right:46px; top:-28px; width:33px; height:30px }
${card}.sel::before{ opacity:0 }
.hd-greeting{ fill:url(#hd-embers) }
.hd-pair{ width:46px; height:26px; margin:-13px -23px; opacity:.72 }
#world.starter-resting ~ #canvashint:not([hidden]) ~ #holidays .hd-pair, #emptycanvas:not([hidden]) ~ #holidays .hd-pair{ opacity:.95 }
.hd-glad, .hd-happy .hd-lid, .hd-swarm{ display:none }
.hd-happy .hd-glad, .hd-31 .hd-swarm{ display:inline }
.hd-31 .hd-pair{ opacity:1; scale:1.18 }
.hd-look{ transform:translate(var(--x,0),var(--y,0)) }
.hd-flame{ opacity:.3 } .hd-face{ color:#ff9a3d } .hd-lit .hd-flame{ opacity:1 } .hd-lit .hd-face{ color:#ffe08a } .hd-lit .hd-skin{ fill:#8a3a12 }
.hd-win{ fill:#33284f } .hd-win.on{ fill:#ffc04d }
@container (max-width:480px){ .hd-far{ display:none } .hd-pair{ scale:.8 } }
@container (max-width:480px) and ((max-height:499px) or (min-aspect-ratio:4/5)){ .hd-pair{ display:none } #holidays .hd-scene .fest-left{ left:0; bottom:32px; width:150px } }
@media (prefers-reduced-motion:no-preference){
  ${card}.sel::before{ animation:hd-hop .5s ease-in }
  .hd-pair{ animation:hd-wake .5s steps(4) }
  .hd-look{ transition:transform .3s ease-out }
  .hd-live .hd-lid{ animation:hd-blink 6.5s steps(1) calc(var(--i)*-1.7s) infinite }
  .hd-live .hd-lit .hd-flame{ animation:hd-flicker 1.9s steps(1) infinite }
  .hd-live .hd-spider{ animation:hd-dangle 3s steps(8) calc(var(--i)*-1.3s) infinite alternate }
  .hd-sweet.new{ animation:hd-drop .6s cubic-bezier(.4,0,.8,1.2) }
  @keyframes hd-hop{ from{ opacity:1; translate:0 0 } 40%{ opacity:1; translate:8px -14px } to{ opacity:0; translate:22px 12px; rotate:20deg } }
  @keyframes hd-wake{ from{ transform:scaleY(.05); opacity:0 } }
  @keyframes hd-blink{ 0%,100%{ transform:none } 94%{ transform:scaleY(.12) } 97%{ transform:none } }
  @keyframes hd-flicker{ 22%,61%{ opacity:.8 } 34%,72%{ opacity:.94 } }
  @keyframes hd-dangle{ to{ transform:scaleY(.72) } }
  @keyframes hd-drop{ from{ translate:0 -46px; opacity:0 } }
}`;

const shapes = {
  // Where a bat is sets the beat of its wings, so a swarm doesn't flap together.
  bat(g){
    const up = Math.sin(performance.now()/75 + g.getTransform().e/45)*.2;
    for(const k of [1, -1]){ g.moveTo(0, .13); g.quadraticCurveTo(k*.1, -.02, k*.2, .1-up*.3); g.quadraticCurveTo(k*.3, -.02, k*.5, .06-up); g.quadraticCurveTo(k*.4, -.24-up, k*.11, -.12); g.lineTo(k*.09, -.21); g.lineTo(0, -.13); }
  },
  sweet(g){ g.arc(0, 0, .24, 0, 7); for(const k of [1, -1]){ g.moveTo(k*.2, 0); g.lineTo(k*.5, -.2); g.lineTo(k*.5, .2); } },
};

const line = (d, ink, w = 2) => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${w}"/>`;
const shape = (d, fill, ink, w = 2) => `<path d="${d}" fill="${fill}" stroke="${ink}" stroke-width="${w}"/>`;
const dot = (x, y, r, fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const at = (x, y, k, art) => `<g transform="translate(${x} ${y}) scale(${k})">${art}</g>`;
const bead = (x, y, c) => `<use href="#fest-bead" x="${x}" y="${y}" color="${c}"/>`;
const night = "#2a1f4d";
const bat = (x, y, k, a = 0, c = "#8f74d6") => `<use href="#hd-bat" transform="translate(${x} ${y}) rotate(${a}) scale(${k})" color="${c}"/>`;
const defs = `<defs><linearGradient id="hd-embers"><stop stop-color="#ffb84d"/><stop offset=".5" stop-color="#ff8a4c"/><stop offset="1" stop-color="#b58cff"/></linearGradient>
  <radialGradient id="hd-candle"><stop stop-color="#ffc04d" stop-opacity=".75"/><stop offset=".45" stop-color="#ff8a2b" stop-opacity=".26"/><stop offset="1" stop-color="#ff8a2b" stop-opacity="0"/></radialGradient>
  <radialGradient id="hd-halo"><stop offset=".5" stop-color="#b58cff" stop-opacity=".3"/><stop offset="1" stop-color="#b58cff" stop-opacity="0"/></radialGradient>
  <path id="hd-bat" d="M0 4C-3-1-6 0-8 4C-11 0-15 0-20 3C-17-6-11-9-4-5L-3.5-9-1-6H1L3.5-9 4-5C11-9 17-6 20 3C15 0 11 0 8 4C6 0 3-1 0 4Z" fill="currentColor"/>
  <g id="hd-sweet"><path d="M-4 0-11-5V5ZM4 0 11-5V5Z" fill="currentColor" fill-opacity=".55" stroke="currentColor"/><circle r="5.5" fill="currentColor"/><path d="M-3 3Q-1-1 3-3" stroke="#fff" stroke-width="1.6" fill="none" opacity=".85"/></g>
  <g id="hd-spider" fill="none"><path d="M0 0V17" stroke="#a79cd0" stroke-width="1.2"/><path id="hd-legs" d="M-4 21C-9 18-9 15-8 13M-5 23C-10 22-12 21-12 18M-5 25C-10 26-11 28-11 31M-4 27C-7 29-7 32-6 34" stroke="#9a83dd" stroke-width="1.5"/><use href="#hd-legs" transform="scale(-1 1)"/><rect x="-6" y="17" width="12" height="11" rx="4" fill="#1d1733" stroke="#b58cff" stroke-width="1.5"/>${dot(-2.3, 22, 1.5, "#9be15d")}${dot(2.3, 22, 1.5, "#9be15d")}</g>
  <g id="hd-ghost"><circle cy="4" r="30" fill="#b58cff" opacity=".12"/>${shape("M-15 21C-18-8-11-20 0-20S18-8 15 21C12 15 9 25 5 21C2 15-2 25-5 21C-9 15-12 25-15 21Z", "#ece6ff", "#b58cff")}${line("M-15 4C-22 2-22-3-20-6M15 4C22 2 22-3 20-6", "#d5c8fb", 3.4)}<circle cx="-5" cy="-6" r="3.4" fill="#241a44" stroke="#5ad1e6" stroke-width="1.5"/><circle cx="6" cy="-6" r="3.4" fill="#241a44" stroke="#ff79c6" stroke-width="1.5"/><path d="M-3 3Q.5 9 4 3Z" fill="#241a44"/></g></defs>`;

// The web in the corner is a few wires tied to ports.
const web = (()=>{
  const ends = [[196, 5], [150, 29], [98, 44], [46, 53], [4, 58]], pull = (a, b, k) => (a+b)*k*.42;
  const ring = k => "M" + ends.map(([x, y], i)=> (i ? `Q${pull(ends[i-1][0], x, k)} ${pull(ends[i-1][1], y, k)} ` : "") + `${x*k} ${y*k}`).join("");
  return line(ends.map(e=> `M0 0L${e}`).join("") + [.28, .5, .74].map(ring).join(""), "#8d80bd", 1.6) + ends.map(([x, y], i)=> bead(x, y, glow[(i+1)%3])).join("");
})();

const moon = `<g transform="translate(104 70)"><circle r="104" fill="url(#hd-halo)"/>${dot(0, 0, 58, "#efe6bd")}${line("M-34-20C-22-34-6-24-14-12S-38 6-22 14 6 4 12 18-4 40 10 42M20-36c10-2 16 8 6 12s-10 14 2 14", "#cdbf8b", 4)}</g>
  ${bat(74, 44, 1.05, -10, night)}${bat(132, 88, .7, 12, night)}${bat(30, 104, .8, -14)}${bat(232, 22, .75, 8)}
  <g class="hd-swarm">${[[96, 74], [118, 48], [148, 62], [172, 36], [20, 60], [290, 58]].map(([x, y], i)=> bat(x, y, .5+i%3*.12, i*50%29-14, i<2 ? night : "#a184ec")).join("")}</g>`;

const jack = `<g class="hd-jack" transform="translate(214 128)"><circle class="hd-flame" r="118" fill="url(#hd-candle)"/>
  ${line("M2-44C-4-58 10-62 6-72C3-80-8-76-4-69", "#7fcf57", 6)}${line("M4-50C24-68 40-50 54-62C70-76 52-90 46-78S68-58 86-76", "#5fae45", 2.4)}${bead(86, -76, "#9be15d")}
  <g class="hd-skin" fill="#4a1f16" stroke="#ff8a2b" stroke-width="3">${[[46, 25, 39], [24, 28, 46]].map(([x, w, h])=> `<ellipse cx="-${x}" rx="${w}" ry="${h}"/><ellipse cx="${x}" rx="${w}" ry="${h}"/>`).join("")}<path d="M0-48C32-48 32 48 0 48S-32-48 0-48Z" stroke-opacity=".55"/></g>
  <g class="hd-face"><path stroke="currentColor" stroke-width="4" d="M-41-20Q-32-31-17-27M41-20Q32-31 17-27M-51 5C-40 48 40 48 51 5C44 19 38 9 31 18S19 13 12 23 0 16-7 24-19 13-26 19-45 18-51 5" fill="currentColor" fill-opacity=".35"/>
    ${[-27, 27].map(x=> dot(x, -7, 11, "currentColor")+dot(x, -7, 8.5, "#150d1c")+dot(x, -7, 5, "currentColor")).join("")}<path d="M0-1 5 7H-5Z" fill="currentColor"/>${bead(-51, 5, "#ff79c6")}${bead(51, 5, "#5ad1e6")}</g></g>`;

// One sweet for every result. The first two are there to start with.
const SWEETS = [[-9, -1, -18], [8, -2, 14], [-1, -8, 40], [-12, -11, -40], [11, -12, -24], [0, -18, 10], [-9, -21, 26], [9, -23, -30]];
const pail = `<g transform="translate(72 146) scale(1.2)">${line("M-21 0C-24-46 24-46 21 0", "#9aabcc", 2.2)}
  ${SWEETS.map(([x, y, a], i)=> `<g class="hd-sweet" hidden><use href="#hd-sweet" transform="translate(${x} ${y}) rotate(${a}) scale(1.05)" color="${sweets[i%5]}"/></g>`).join("")}
  ${shape("M-23-1Q0 7 23-1L17 32Q0 38-17 32Z", "#2b2050", "#b58cff", 2.6)}${dot(-7, 14, 2.6, "#9be15d")}${dot(7, 14, 2.6, "#9be15d")}${line("M-8 22Q0 31 8 22", "#9be15d", 2.2)}</g>`;

// A pair of eyes for the dark: round, slanted, tall or sleepy.
const EYES = [["#ffd34d", `<circle r="6.5"/>`, `<circle r="2.9"/>`], ["#9be15d", `<path d="M-8-4Q2-7 7 3Q-3 7-8-4Z"/>`, `<ellipse rx="1.5" ry="4"/>`], ["#ff9a3d", `<ellipse rx="5" ry="7.5"/>`, `<ellipse rx="2.2" ry="3.4"/>`], ["#c9a6ff", `<path d="M-8-3Q0-5 8-3Q7 7 0 7T-8-3Z"/>`, `<circle r="2.4"/>`]];
const pair = (_, i) => {
  const [ink, white, pupil] = EYES[i%4], eye = (x, k) => `<g transform="translate(${x}) scale(${k} 1)"><g fill="${ink}">${white}</g><g transform="scale(${k} 1)"><g class="hd-look" fill="#120c20">${pupil}</g></g></g>`;
  return `<svg class="hd-pair" style="--i:${i}" viewBox="-23 -13 46 26" hidden><g class="hd-lid">${eye(-10, 1)}${eye(10, -1)}</g><path class="hd-glad" d="M-16 3Q-10-8-4 3M4 3Q10-8 16 3" fill="none" stroke="${ink}" stroke-width="3"/></svg>`;
};

const win = (x, y, w = 7, h = 9) => `<rect class="hd-win" x="${x}" y="${y}" width="${w}" height="${h}" rx="1" transform="rotate(-4 ${x} ${y})" stroke="#6c56a3"/>`;
const house = at(606, 86, .86, `<path d="M-19-62V-82" stroke="#6c56a3" stroke-width="6"/>${line("M-19-88C-28-98-10-102-20-112S-14-128-6-124", "#7d6fae")}${bead(-4, -124, "#9be15d")}
  ${shape("M-29 4-33-38 25-46 27 4Z", "#1a1333", "#6c56a3")}${shape("M4-44 0-84 27-88 28-46Z", "#1f173c", "#6c56a3")}
  ${shape("M-43-34Q-30-46-22-64L4-66 6-42Z", "#33245c", "#8d71d6", 2.2)}${shape("M-9-80Q8-92 20-124Q21-104 37-90Z", "#33245c", "#8d71d6", 2.2)}
  ${win(9, -76, 9, 12)}${win(-23, -27)}${win(-9, -29)}${win(11, -32)}${win(-21, -10)}${win(14, -13)}${shape("M-8 4V-10Q-1-18 5-11V4Z", "#0f0b1f", "#ff9a3d", 1.6)}`);
const tree = (x, y, k) => at(x, y, k, `<g fill="none" stroke="#5d4a92"><path d="M0 4C4-14-8-24-2-44" stroke-width="5"/><path d="M-2-30C-14-36-10-48-24-52M-2-44C-6-58 6-62 0-76M-1-38C12-42 10-56 24-60M12-49C20-48 24-44 30-47" stroke-width="2.6"/>${bead(-25, -53, "#ff9a3d")}${bead(0, -78, "#b58cff")}${bead(26, -61, "#9be15d")}</g>`);
const patch = (x, y, k) => at(x, y, k, `${line("M-42 2C-30-10-24 6-12-6M0-14C4-24 14-18 20-8S40 2 48-6", "#5fae45")}<g fill="#5b2716" stroke="#ff8a2b" stroke-width="1.8"><ellipse cx="-7" rx="6" ry="8"/><ellipse cx="7" rx="6" ry="8"/><ellipse rx="8" ry="10"/><ellipse cx="27" cy="3" rx="4" ry="5"/><ellipse cx="35" cy="3" rx="4" ry="5"/><ellipse cx="31" cy="3" rx="5" ry="6"/></g>`);
const ground = `<svg class="hd-ground" height="120" viewBox="0 0 1440 120" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="hd-dusk" x2="0" y2="1"><stop stop-color="#7a3cff" stop-opacity="0"/><stop offset="1" stop-color="#7a3cff" stop-opacity=".2"/></linearGradient></defs>
  <rect y="-240" width="1440" height="360" fill="url(#hd-dusk)"/><path d="M0 84C140 58 300 70 430 82S560 40 640 40S800 92 960 82S1220 48 1440 74V120H0Z" fill="#150f29"/>
  ${tree(330, 76, .9)}${tree(1010, 80, 1.05)}<g class="hd-far">${house}</g>
  <path d="M0 102C200 78 420 96 640 88S1120 108 1440 90V120H0Z" fill="#1d1538"/>${line("M0 102C200 78 420 96 640 88S1120 108 1440 90", "#5d4a92", 1.8)}
  ${patch(752, 92, 1)}<g class="hd-far">${patch(928, 101, 1)}</g></svg>`;

// Eyes open where the canvas is empty, a pair for every node. When a card covers them they open elsewhere.
const SPOTS = Array.from({ length:60 }, (_, i)=> [.04+(.35+i*.7549)%1*.92, .05+(.3+i*.5698)%1*.8]);
function watch(s, nodes){
  const view = s.editor.getBoundingClientRect(), w = view.width, h = view.height, want = Math.min(s.night ? 12 : 9, 1+w*h/95000, Math.max(4, nodes+1) + (s.night ? 3 : 0));
  const walls = [...s.root.querySelectorAll(".fest-night svg"), ...s.editor.querySelectorAll("#canvashint, #emptycanvas, #world .node")].slice(0, 80).map(e=> e.getBoundingClientRect()).filter(r=> r.width);
  const taken = [], free = ([px, py]) => {
    const x = view.left+px*w, y = view.top+py*h;
    return !walls.some(r=> x>r.left-34 && x<r.right+34 && y>r.top-26 && y<r.bottom+22) && taken.every(([a, b])=> Math.hypot((a-px)*w, (b-py)*h)>Math.min(190, w*.3));
  };
  s.eyes = [...s.root.querySelectorAll(".hd-pair")].map((el, i)=>{
    const spot = i<want && (el.spot && free(el.spot) ? el.spot : SPOTS.find(free));
    if(spot) taken.push(spot);
    if(spot && spot !== el.spot){ el.toggleAttribute("hidden", true); el.style.left = spot[0]*100+"%"; el.style.top = spot[1]*100+"%"; void el.getBoundingClientRect(); }
    el.spot = spot;
    el.toggleAttribute("hidden", !spot);
    return spot && { el, x:spot[0]*w, y:spot[1]*h };
  }).filter(Boolean);
}
function look(s, x, y){
  for(const e of s.eyes || []){
    const dx = x-e.x, dy = y-e.y, far = (Math.hypot(dx, dy) || 1)/2.7;
    e.el.style.setProperty("--x", dx/far+"px"); e.el.style.setProperty("--y", dy/far+"px");
  }
}
// Small spiders let themselves down from some of the wires and stay with them.
function hang(s, lines){
  const zoom = Math.min(1.1, Math.max(.4, scale**.7)), every = lines.length>4 ? 2 : 1;
  let i = 0;
  for(const el of s.spiders.children){
    const wire = lines.length<=60 && lines[i++*every];
    el.toggleAttribute("hidden", !wire);
    if(!wire) continue;
    const p = wire.getPointAtLength(wire.getTotalLength()*(i%2 ? .5 : .62));
    el.setAttribute("transform", `translate(${p.x} ${p.y}) scale(${zoom})`);
  }
}
function weave(s){
  const wires = document.getElementById("wires"), layer = s.root.querySelector(".hd-wires");
  layer.insertAdjacentHTML("beforeend", `<g>${[0, 1, 2, 3, 4].map(i=> `<g hidden><use class="hd-spider" style="--i:${i}" href="#hd-spider"/></g>`).join("")}</g>`);
  s.spiders = layer.lastElementChild;
  // A large workflow hides this layer while it moves, and count() puts the spiders back.
  const follow = new MutationObserver(()=>{ const lines = wires.querySelectorAll("path.wire"); if(lines.length<=24) hang(s, lines); });
  follow.observe(wires, { childList:true });
  s.stop.addEventListener("abort", ()=> follow.disconnect());
}
const flying = (s, k = 1) => ({ shape:"bat", color:s.pick(["#7d62c9", "#9a7fe6", "#5f4a9c"]), size:s.between(20, 38)*k, alpha:.9, sway:s.between(10, 40) });
// Bats cross the sky in a loose group.
function cross(s, n){
  if(!moving()) return;
  const w = s.editor.clientWidth, h = s.editor.clientHeight, k = Math.min(1, .55+w/2400), left = Math.random()<.5, y = h*s.between(.12, .4);
  for(let i = 0; i<n; i++){
    const v = s.between(90, 150), out = s.between(20, 60+n*22);
    s.sky.launch({ ...flying(s, k), x:left ? -out : w+out, y:y+s.between(-60, 60)*k, vx:left ? v : -v, vy:s.between(-9, 6), life:(w+out+80)/v, fade:.2 });
  }
}

const halloween = {
  id:"halloween", css, shapes,
  hat:{ w:29, h:24.5, x:-7, y:-14, svg:`<svg viewBox="0 0 38 32"><g transform="rotate(-10 19 25)" fill="#2c1f55" stroke="#9a7fe6" stroke-width="1.6"><path d="M10 25C12 16 15 8 25 2C24 6 25 8 29 9C25 9 26 18 28 25Z"/><path d="M11 20Q19 24 27 20L28 25H10Z" fill="#ff9a3d" stroke="none"/><path d="M2 26Q19 20 36 26Q19 33 2 26Z"/><circle cx="19" cy="22.5" r="2" fill="#ffe08a" stroke="none"/></g></svg>` },
  wires:{ colors:glow, gap:22, size:4, drop:5, aside:-4, long:5, glow:.8 },
  tip:`<use href="#hd-ghost" y="14"/>`,
  scene:t => `${Array.from({ length:12 }, pair).join("")}<div class="fest-night hd-scene">
    <svg class="fest-left" viewBox="0 0 320 214">${defs}${lettering(t(GREETING), 96)}<g class="fest-ornaments">${web}<g transform="translate(262 -6) scale(1.25)"><use href="#hd-spider"/></g>${bat(96, 138, .7, -10)}${bat(232, 136, .85, 10)}
      <use href="#hd-sweet" transform="translate(168 140) rotate(-18)" color="#ff79c6"/></g></svg>
    <svg class="fest-right" viewBox="0 0 320 214"><g class="fest-ornaments">${moon}${line("M20 186C70 176 96 192 150 184S250 182 306 188", "#5d4a92", 2.5)}${bead(20, 186, "#9be15d")}${bead(306, 188, "#b58cff")}${jack}${pail}</g></svg></div>${ground}`,
  count(s, { nodes, results }){
    if(!s.spiders) weave(s);
    hang(s, document.querySelectorAll("#wires path.wire"));
    s.nodes = nodes; watch(s, nodes);
    const all = part => s.root.querySelectorAll(part), n = results+2, before = s.sweets;
    s.sweets = n;
    all(".hd-sweet").forEach((g, i)=>{ g.toggleAttribute("hidden", i>=n); g.classList.toggle("new", i>=before && i<n); });
    s.root.querySelector(".hd-jack").classList.toggle("hd-lit", results>0 || s.night);
    all(".hd-win").forEach((x, i)=> x.classList.toggle("on", i<n || s.night));
  },
  // Halloween night: more eyes, more bats and every window lit.
  tick(s, now){
    const night = now.getMonth()===9 && now.getDate()===31 && now.getHours()>=17;
    if(night === s.night) return;
    s.night = night;
    s.root.classList.toggle("hd-31", night);
    if(s.eyes) this.count(s, { nodes:s.nodes, results:s.results });
  },
  live(s, ms){
    const shift = s.shift = {}, end = Date.now()+ms, w = s.editor.clientWidth, h = s.editor.clientHeight;
    let n = 0;
    const glance = ()=>{
      if(shift !== s.shift || Date.now()>end) return;
      look(s, w*Math.random(), h*Math.random());
      if(n++%5 === 0) cross(s, s.night ? 15 : 4);
      s.later(glance, s.between(1800, 3200));
    };
    glance();
  },
  // Every eye follows a pulled wire, and smiles at a good run.
  drag:look,
  spark(s, x, y){ s.sky.burst(x, y, i=> i%3 ? { shape:"star", color:s.pick(glow), size:s.between(6, 12), spin:2, speed:s.between(40, 150) } : { ...flying(s, .7), pull:-60, speed:s.between(80, 170), life:1.6 }, 20); },
  done(s){
    const box = s.root.querySelector(".hd-face").getBoundingClientRect(), view = s.editor.getBoundingClientRect(), at = [box.left-view.left+box.width/2, box.top-view.top+box.height/2];
    if(box.width) s.sky.burst(...at, i=> i%4 ? { shape:"sweet", color:s.pick(sweets), size:s.between(12, 19), pull:210, spin:s.between(-6, 6), life:2.2, angle:-Math.PI/2+s.between(-1.1, 1.1), speed:s.between(110, 300) } : { ...flying(s, .8), pull:-40, drag:.6, speed:s.between(90, 200), life:2.6 }, 44);
    s.root.classList.add("hd-happy");
    setTimeout(()=> s.root.classList.remove("hd-happy"), 5000);
  },
};

export default (id, page) => dress(halloween, page);

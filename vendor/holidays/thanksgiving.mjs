// Thanksgiving Thursday and the weekend after it. The turkey's tail is the visitor's workflow, one feather a node.
import { dress, svgUrl, moving, lettering } from "./stage.mjs";

const GREETING = "Happy Thanksgiving";
const LEAVES = {
  maple:"M0-13 2.6-7.5 6-9.5 5.2-3.2 11.5-5.5 9.5-1 12 1.5 5.5 5 6.5 8 .8 7 0 14-.8 7-6.5 8-5.5 5-12 1.5-9.5-1-11.5-5.5-5.2-3.2-6-9.5-2.6-7.5Z",
  oak:"M0-13C4-13 4-9 3-8 8-9 8-4 4-3 9-3 9 3 4 3 8 4 6 9 1 8L0 14-1 8C-6 9-8 4-4 3-9 3-9-3-4-3-8-4-8-9-3-8-4-9-4-13 0-13Z",
  birch:"M0-13C8-6 8 4 .7 9V14H-.7V9C-8 4-8-6 0-13Z",
};
const kinds = Object.keys(LEAVES), russet = ["#e8622c", "#ffb454", "#c8402f", "#d98a3a", "#a9a13a"];

// Leaves for the sky are the same drawings.
const cut = {}, shapes = {
  goose(g){
    const up = Math.sin(performance.now()/210 + g.getTransform().e/60)*.16;
    g.ellipse(0, 0, .28, .06, 0, 0, 7); g.moveTo(.2, -.04); g.quadraticCurveTo(.36, -.08, .52, -.05); g.quadraticCurveTo(.36, 0, .2, .04);
    g.moveTo(.14, 0); g.quadraticCurveTo(.06, -.24-up, -.22, -.34-up*1.8); g.quadraticCurveTo(-.1, -.16-up, -.12, 0); g.moveTo(.1, 0); g.quadraticCurveTo(.1, -.16-up*.7, .3, -.28-up); g.lineTo(-.06, 0);
  },
};
for(const k of kinds) shapes[k] = g => { g.scale(.04, .04); g.fill(cut[k] ||= new Path2D(LEAVES[k])); };

// ---- drawings

const line = (d, ink, w = 2) => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${w}"/>`;
const shape = (d, fill, ink, w = 2) => `<path d="${d}" fill="${fill}" stroke="${ink}" stroke-width="${w}"/>`;
const at = (x, y, k, art) => `<g transform="translate(${x} ${y}) scale(${k})">${art}</g>`;
const bead = (x, y, c) => `<use href="#fest-bead" x="${x}" y="${y}" color="${c}"/>`;
const leaf = (x, y, kind, turn, k, c) => `<path d="${LEAVES[kinds[kind%3]]}" transform="translate(${x} ${y}) rotate(${turn}) scale(${k})" fill="${russet[c%5]}"/>`;
const vein = (x, y, turn, k) => `<path d="M0 12V-7M0 4 5-1M0 4-5-1" transform="translate(${x} ${y}) rotate(${turn}) scale(${k})" fill="none" stroke="#2a130b" stroke-opacity=".55" stroke-width="1.2"/>`;
const acorn = (x, y, k, turn = 0) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${k})">${shape("M-7-1C-7 8-3 12 0 14 3 12 7 8 7-1Z", "#6b3a18", "#ffb454", 1.8)}${shape("M-9-1C-9-8-4-10 0-10S9-8 9-1Q0 3-9-1ZM0-10Q0-15 3-16", "#4a2a17", "#c98a4a", 1.8)}</g>`;

// A few leaves lie along the top of each card, stretched a little to its width.
const pile = svgUrl(`<svg viewBox="0 0 250 24" preserveAspectRatio="none">${[[14, 15, 0, 74, .7, 0], [28, 17, 2, 102, .6, 1], [37, 13, 1, 58, .66, 3], [96, 17, 2, 84, .6, 2], [158, 16, 1, 96, .62, 4], [199, 16, 0, 118, .62, 1], [213, 13, 1, 64, .74, 0], [227, 16, 0, 98, .7, 2], [239, 18, 2, 70, .56, 3]].map(a=> leaf(...a)+vein(a[0], a[1], a[3], a[4])).join("")}</svg>`);

const garland = line("M-5 6Q83 81 177-3Q242 42 320-9", "#7a5a3c") + [[14, 25, 0, 24, 1.05, 0], [70, 47, 1, 8, 1.05, 3], [128, 36, 0, -24, 1.1, 2], [203, 16, 2, 20, 1.05, 1], [260, 24, 0, -8, 1.05, 0]].map(a=> leaf(...a)+vein(a[0], a[1], a[3], a[4])).join("")
  + acorn(42, 46, .9, 14) + acorn(101, 53, .9, -8) + acorn(232, 32, .9, 6) + acorn(291, 21, .85, -22) + bead(177, -3, "var(--ice)") + bead(320, -9, "var(--gold)") + bead(156, 13, "var(--rose)");

const bird = `<g stroke-linecap="round" stroke-linejoin="round"><g transform="translate(164 134)" fill="#4a2012" stroke="#c8562f" stroke-width="2.4">${Array.from({ length:11 }, (_, i)=> `<path transform="rotate(${i*17-85})" d="M0-20C-14-46-18-70 0-82 18-70 14-46 0-20Z"/>`).join("")}</g><g transform="translate(164 134)"><g class="hd-tail"></g></g><g class="hd-bird" transform="translate(164 134)">
  ${line("M-12 38V52M-12 52-20 55M-12 52-5 56M12 38V52M12 52 20 55M12 52 5 56", "#ffb454", 3)}
  ${shape("M0-54C13-54 18-44 16-32 15-20 38-14 38 10 38 30 22 41 0 41S-38 30-38 10C-38-14-15-20-16-32-18-44-13-54 0-54Z", "#5a2d16", "#ff9d57", 3)}
  ${line("M-37 4C-26 4-20 16-26 28M37 4C26 4 20 16 26 28M-12 6Q-6 13 0 6T12 6M-14 18Q-7 25 0 18T14 18M-9 29Q-4 34 0 29T9 29", "#d98a4a", 2.4)}
  <circle cx="-7" cy="-38" r="5" fill="#fff4dc" stroke="var(--ice)" stroke-width="2"/><circle cx="7" cy="-38" r="5" fill="#fff4dc" stroke="var(--rose)" stroke-width="2"/><circle cx="-6" cy="-38" r="2" fill="#23130c"/><circle cx="6" cy="-38" r="2" fill="#23130c"/>
  ${shape("M-5-32H5L0-23Z", "#ffc65c", "#ffc65c", 1.5)}${line("M3-30C10-28 4-20 8-15S6-6 5-9", "#e2474c", 4)}</g></g>`;

// Dishes for the long table. Three are laid already, and every result brings another.
const pie = `${shape("M-34-9C-30-24 30-24 34-9Z", "#b8651f", "#ffb454", 2.2)}${line("M-24-11 -10-20M-10-10 6-21M6-10 21-18M24-11 10-20M10-10-6-21M-6-10-21-18", "#ffd9a0", 1.8)}${shape("M-38-9H38Q34 0 28 1H-28Q-34 0-38-9Z", "#54301f", "#d98a4a", 2.2)}
  <g class="hd-steam">${line("M-14-28C-22-38-4-46-13-57S-6-74-10-80", "var(--ice)")}${line("M1-28C-8-40 12-50 2-62S10-84 4-92", "var(--rose)")}${line("M16-28C8-38 24-44 16-55S22-68 18-74", "var(--gold)")}${bead(-10, -80, "var(--ice)")}${bead(4, -92, "var(--rose)")}${bead(18, -74, "var(--gold)")}</g>`;
const gourd = `${shape("M20 0C8 0 8-15 17-18 21-24 17-32 24-36 31-33 27-24 31-18 41-14 38 0 28 0Z", "#6b6a20", "#c5bb4a")}<g fill="#7c3a14" stroke="#ff9a4d" stroke-width="2"><ellipse cx="-18" cy="-12" rx="10" ry="12"/><ellipse cx="6" cy="-12" rx="10" ry="12"/><ellipse cx="-6" cy="-12" rx="11" ry="14"/></g>${line("M-6-26C-7-32-1-32-3-37", "#8fae45", 3)}${line("M-3-31C8-36 6-44 14-41S8-32 20-34", "#8fae45", 1.6)}`;
const candles = [[-9, 40], [9, 30]].map(([x, h])=> `${shape(`M${x-3.5} 0V-${h}H${x+3.5}V0Z`, "#f4e2c2", "#d9b98d", 1.4)}<circle cx="${x}" cy="-${h+8}" r="26" fill="url(#hd-warm)"/><path class="hd-flame" d="M${x} -${h+18}q7 10 0 15q-7-5 0-15Z" fill="#ffc65c"/>`).join("") + shape("M-18 0Q0-7 18 0Z", "#54301f", "#d98a4a");
const corn = `${[-34, 34, 0].map(a=> `<g transform="translate(${a*.36} -7) rotate(${a}) scale(1.12)">${shape("M-5 2C-8-14-4-24 0-27 4-24 8-14 5 2Z", "#b9801f", "#ffd34d", 1.8)}${line("M0-22V-2M-4-14H4M-5-8H5", "#ffe9a8", 1.2)}${line("M-6 4C-12-6-10-12-7-16M6 4C12-6 10-12 7-16", "#8fae45", 2.4)}</g>`).join("")}${shape("M-32-8H32Q26 1 0 1T-32-8Z", "#3d2a3a", "#a78bfa")}`;
const bread = `${shape("M-30-2C-36-22-22-24-18-22-12-28-4-26 0-23 6-28 14-26 18-22 28-24 34-14 30-2Z", "#8a4f20", "#ffbf73")}${line("M-17-21Q-13-13-16-8M0-22Q4-14 1-8M17-21Q21-13 18-8", "#ffe0ad", 2)}${line("M-38 0H38", "#c98a4a", 3)}`;
const jug = `${line("M14-34C30-38 28-12 14-12", "#5ad1e6", 3)}${shape("M-12 0C-20-14-12-24-11-38L-15-43H14L12-38C12-24 20-14 12 0Z", "#17323c", "#5ad1e6")}${line("M-13-16Q-6-10 0-16T13-16", "#5ad1e6", 1.6)}`;
const berries = `${[[-12, -14], [-2, -17], [8, -15], [15, -12], [-7, -21], [4, -23], [-18, -11]].map(([x, y])=> `<circle cx="${x}" cy="${y}" r="5" fill="#c8304a" stroke="#ff8a9a" stroke-width="1.2"/>`).join("")}${shape("M-24-11H24C22 1 12 1 0 1S-22 1-24-11Z", "#173626", "#3ddc97")}`;
const DISHES = [[612, pie], [752, gourd], [478, candles], [1008, corn], [392, bread], [1186, jug], [860, berries], [312, candles]];

const tree = (x, y, k, ink) => at(x, y, k, `${line("M0 2C2-10-3-18 0-32M0-14-9-25M0-18 9-28", "#6b4630", 3.5)}${line("M-18-26C-30-36-16-50-8-44-10-62 14-62 11-46 26-50 28-30 15-28 22-16 2-14 1-24-4-12-24-14-18-26ZM-14-32C-6-42 4-24 14-38", ink, 2.6).replace('"none"', `"${ink}" fill-opacity=".16"`)}`);
const barn = at(1090, 74, .8, `${shape("M-32 2V-28L-20-46 0-54 20-46 32-28V2Z", "#4a1a18", "#c8402f")}${line("M-36-26-22-48 0-57 22-48 36-26", "#e8c9a0", 3)}${line("M-11 2V-20H11V2M-11-20 11 2M11-20-11 2", "#e8c9a0", 1.8)}<circle cy="-36" r="6" fill="#ffc65c"/>${line("M44 2V-44C44-56 62-56 62-44V2M44-34H62M44-18H62", "#8a6a50", 2)}`);
const table = `<svg class="hd-ground" height="124" viewBox="0 0 1440 124" preserveAspectRatio="xMidYMax slice"><defs><linearGradient id="hd-dusk" x2="0" y2="1"><stop stop-color="#c8405f" stop-opacity="0"/><stop offset=".5" stop-color="#d8504a" stop-opacity=".1"/><stop offset="1" stop-color="#ff9a3d" stop-opacity=".34"/></linearGradient>
    <radialGradient id="hd-warm"><stop stop-color="#ffc65c" stop-opacity=".5"/><stop offset="1" stop-color="#ff8a33" stop-opacity="0"/></radialGradient></defs>
  <rect y="-250" width="1440" height="344" fill="url(#hd-dusk)"/><circle cx="386" cy="58" r="150" fill="url(#hd-warm)"/><circle cx="386" cy="50" r="34" fill="#ffb65c"/>${line("M352 47C366 38 374 56 388 46S408 40 420 48M360 30C372 24 380 36 392 28S406 26 412 30", "#e88a3a", 2.6)}${line("M300 14H352M334 24H346M430 6H500M446 18H470", "#b0573a")}<path d="M0 74C190 52 330 62 520 72S880 50 1080 72 1310 66 1440 60V124H0Z" fill="#1c120e"/>${line("M0 74C190 52 330 62 520 72S880 50 1080 72 1310 66 1440 60", "#7a4a2c", 1.6)}
  ${tree(268, 66, 1, "#c8562f")}${tree(690, 70, .8, "#d98a3a")}${tree(942, 66, 1.05, "#c8402f")}${barn}
  ${DISHES.map(([x, art], i)=> `<g class="hd-dish hd-dish${i}" transform="translate(${x} 95)" hidden><g>${art}</g></g>`).join("")}
  <path d="M0 95H1440V124H0Z" fill="#2b1a11"/>${line("M0 95H1440", "#b0713e", 3)}${line("M60 109C170 103 240 114 360 108M520 112C640 104 700 116 830 109M980 107C1070 114 1120 104 1210 110", "#5a3a24", 1.6)}</svg>`;

// ---- what the visitor's workflow does

// One feather a node, from left to right, in the color of what the node makes. It fills in when the node has a result.
function fan(s){
  const cards = [...s.editor.querySelectorAll("#world .node:not(.note)")].slice(0, 13), n = Math.max(5, cards.length), wide = Math.min(21, 140/n);
  const looks = Array.from({ length:n }, (_, i)=> {
    const port = cards[i]?.querySelector('.port[data-dir="out"]')?.dataset.ptype;
    return `${/^(text|image|video|audio|model3d)$/.test(port) ? `var(--${port}-port)` : "#ffb454"}|${cards[i]?.dataset.status==="done" ? "full" : ""}`;
  }), key = looks.join();
  if(key === s.fan) return;
  const before = s.feathers;
  s.fan = key; s.feathers = n;
  s.root.querySelector(".hd-tail").innerHTML = looks.map((one, i)=>{
    const [ink, full] = one.split("|"), turn = -82+164*i/(n-1), long = 118-Math.abs(turn)*.16;
    return `<g transform="rotate(${turn})"><g class="hd-feather ${full} ${before && i>=before ? "new" : ""}" style="--i:${i}" color="${ink}">
      <path class="hd-web" d="M0-24C-${wide*.8}-50-${wide*1.25}-${long-14} 0-${long}C${wide*1.25}-${long-14} ${wide*.8}-50 0-24Z" stroke="currentColor" stroke-width="3" fill="currentColor"/>
      <path d="M0-30Q5-44 0-56T0-${long-26}" fill="none" stroke="currentColor" stroke-width="2.2"/><use href="#fest-bead" y="-${long}"/></g></g>`;
  }).join("");
}
const drift = s => ({ shape:s.pick(kinds), color:s.pick(russet), size:s.between(13, 24), alpha:.85, vy:s.between(20, 44), sway:s.between(18, 46), beat:s.between(.5, 1.2), spin:s.between(-1, 1), flip:Math.random()<.4, life:60 });
const toss = (s, k) => i => i%4 ? { ...drift(s), pull:90, spin:s.between(-3, 3), life:s.between(1.6, 2.6), fade:.8, angle:-Math.PI/2+s.between(-1.4, 1.4), speed:s.between(80, 260)*k } : { shape:"star", color:"#ffd34d", size:s.between(6, 12), speed:s.between(50, 170)*k, life:1.3 };
// Geese on their way south, in a V.
function geese(s){
  if(!moving()) return;
  const w = s.editor.clientWidth, h = s.editor.clientHeight, k = Math.min(1, .6+w/2600), top = h*s.between(.16, .3), v = 46+w/40;
  for(let i = 0; i<7; i++){
    const row = Math.ceil(i/2), side = i%2 ? 1 : -1;
    s.sky.launch({ shape:"goose", color:"#c79a6b", size:34*k, alpha:.85, x:-30-row*30*k, y:top+side*row*13*k+row*4, vx:v, vy:-h*.05/(w/v), life:(w+260)/v, fade:.2 });
  }
}

const css = `
#editor[data-day="thanksgiving"] .node::before{ content:""; position:absolute; z-index:1; left:0; right:0; top:-15px; height:20px; background:${pile} 0 0/100% 100% no-repeat }
#editor[data-day="thanksgiving"] .node:is([data-id$="2"],[data-id$="5"],[data-id$="7"])::before{ transform:scaleX(-1) }
#editor[data-day="thanksgiving"] .node.sel::before{ opacity:0 }
#holidays .hd-greeting{ fill:url(#hd-amber) }
.hd-ground{ stroke-linecap:round; stroke-linejoin:round }
.hd-web{ fill-opacity:.12; transition:fill-opacity .6s } .full .hd-web{ fill-opacity:.5 }
/* On a phone two buttons stand where the pie would be. */
@container (max-width:480px){ .hd-dish0{ transform:translate(746px,95px) } .hd-dish1{ display:none } }
@container (max-width:480px) and ((max-height:499px) or (min-aspect-ratio:4/5)){ #holidays .hd-scene .fest-left{ left:0; bottom:44px; width:150px } }
@media (prefers-reduced-motion:no-preference){
  #editor[data-day="thanksgiving"] .starter-resting .node::before{ animation:hd-land 2s ease-out }
  #editor[data-day="thanksgiving"] .node.sel::before{ animation:hd-blow .7s ease-in }
  .hd-feather.new{ animation:hd-grow .7s cubic-bezier(.18,.8,.27,1.3) }
  .hd-running .hd-feather{ animation:hd-ripple 1.3s steps(6) calc(var(--i)*-.1s) infinite alternate }
  .hd-strut .hd-tail{ animation:hd-strut .9s ease-in-out 2 }
  .hd-live .hd-bird{ animation:hd-bob 7s steps(1) infinite }
  .hd-live .hd-steam{ animation:hd-steam 3.2s steps(6) infinite alternate }
  .hd-live .hd-flame{ animation:hd-flicker 1.7s steps(1) infinite }
  .hd-dish.new > g{ animation:hd-serve .5s cubic-bezier(.3,0,.6,1.3) }
  @keyframes hd-land{ from{ opacity:0; translate:-14px -22px } }
  @keyframes hd-blow{ from{ opacity:1; translate:0 0 } to{ opacity:0; translate:46px -26px; rotate:7deg } }
  @keyframes hd-grow{ from{ transform:scale(.2) } }
  @keyframes hd-ripple{ to{ transform:scale(1,.88) } }
  @keyframes hd-strut{ 30%{ rotate:-7deg; scale:1.06 } 70%{ rotate:7deg; scale:1.06 } }
  @keyframes hd-bob{ 88%{ translate:0 2px } 91%{ translate:0 } 94%{ translate:0 2px } 97%{ translate:0 } }
  @keyframes hd-steam{ to{ transform:skewX(5deg) scaleY(.94) } }
  @keyframes hd-flicker{ 30%{ opacity:.75 } 55%{ opacity:1 } 80%{ opacity:.85 } }
  @keyframes hd-serve{ from{ transform:translateY(-26px); opacity:0 } }
}`;

const thanksgiving = {
  id:"thanksgiving", css, shapes,
  hat:{ w:27, h:23, x:-9, y:-13, svg:`<svg viewBox="-17 -15 34 29">${leaf(-6, 3, 2, -58, .75, 1)}${leaf(9, 5, 1, 62, .72, 3)}${leaf(1, 0, 0, -8, .98, 0)}${vein(1, 0, -8, .98)}<circle cx="-3" cy="10" r="3" fill="#d8404f"/><circle cx="4" cy="11" r="3" fill="#ff7a7a"/></svg>` },
  // Cranberries and popcorn on a string
  wires:{ colors:["#d8404f", "#fff0cf", "#d8404f", "#ffb454"], gap:22, size:4, drop:5, aside:-4, long:5, glow:.8 },
  tip:`<use href="#hd-loose"/>`,
  scene:t => `<div class="fest-night hd-scene">
    <svg class="fest-left" viewBox="0 0 320 214"><defs><linearGradient id="hd-amber"><stop stop-color="#ffd27a"/><stop offset=".5" stop-color="#ff9a4d"/><stop offset="1" stop-color="#e8584c"/></linearGradient><g id="hd-loose">${leaf(0, 4, 0, 24, 1.4, 0)}${vein(0, 4, 24, 1.4)}</g></defs>${lettering(t(GREETING), 98)}<g class="fest-ornaments">${garland}${acorn(62, 142, .8, 24)}${leaf(168, 142, 1, 60, .95, 1)}${leaf(258, 136, 0, -24, .95, 2)}</g></svg>
    <svg class="fest-right" viewBox="0 0 320 214"><g class="fest-ornaments">${line("M14 190C70 182 104 194 160 189S260 184 306 190", "#7a4a2c", 2.5)}${bead(14, 190, "var(--ice)")}${bead(306, 190, "var(--rose)")}${bird}${at(262, 188, .8, gourd)}${leaf(60, 184, 1, 70, .9, 0)}${leaf(84, 188, 2, 104, .7, 1)}</g></svg></div>${table}`,
  count(s, { results }){
    fan(s);
    const before = s.dishes;
    s.dishes = results+3;
    s.root.querySelectorAll(".hd-dish").forEach((g, i)=>{ g.toggleAttribute("hidden", i>=s.dishes); g.classList.toggle("new", i>=before && i<s.dishes); });
  },
  live(s, ms){ s.sky.fall(()=> drift(s), { rate:1.8, ms }); s.later(()=> geese(s), 3000); s.later(()=> geese(s), 28000); },
  drag(s, x, y){ if(Math.random()<.16) s.sky.burst(x, y, ()=> ({ ...drift(s), pull:60, speed:30, life:1.6 }), 1); },
  spark(s, x, y){ s.sky.burst(x, y, toss(s, .8), 22); },
  // The turkey struts, and a gust carries leaves over the canvas.
  done(s){
    const box = s.root.querySelector(".hd-tail").getBoundingClientRect(), view = s.editor.getBoundingClientRect(), w = view.width;
    if(box.width) s.sky.burst(box.left-view.left+box.width/2, box.top-view.top+box.height*.45, toss(s, 1.2), 36);
    for(let i = 0; i<34 && moving(); i++) s.later(()=> s.sky.launch({ ...drift(s), x:w+20, y:view.height*s.between(.05, .8), vx:-w/s.between(2.6, 4.2), vy:s.between(-24, 40), spin:s.between(-4, 4), life:4.4 }), i*60);
    s.root.classList.add("hd-strut");
    setTimeout(()=> s.root.classList.remove("hd-strut"), 2000);
  },
};

export default (id, page) => dress(thanksgiving, page);

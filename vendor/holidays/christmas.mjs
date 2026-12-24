// Christmas Eve and Christmas Day. The rest of December keeps the lights and the tree drawn in index.html.
import { dress, svgUrl, moving } from "./stage.mjs";

const GREETING = "Merry Christmas";
// Stretched to the width of the card. Cards are 210 to 340 pixels wide, so it never looks pulled.
const snowcap = svgUrl(`<svg viewBox="0 0 200 26" preserveAspectRatio="none"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#fff"/><stop offset=".5" stop-color="#eaf2ff"/><stop offset="1" stop-color="#a9c2e8"/></linearGradient></defs>
  <path fill="url(#s)" d="M2 19C1 12 7 8 14 8C20 2 34 1 42 5C47 7 50 8 56 7C72 1 88 0 100 4C112 8 126 9 144 7C150 8 153 7 158 5C168 0 182 3 187 9C194 9 199 13 198 19C196 25 190 24 187 20C183 17 178 18 174 21C169 26 164 21 160 19C154 17 150 19 144 19C134 19 131 25 125 25C119 25 119 19 111 19C101 19 95 21 88 20C80 19 78 23 73 23C67 23 65 19 56 19C48 19 47 25 41 25C35 25 34 19 27 19C21 19 18 24 13 24C7 25 3 23 2 19Z"/></svg>`);

const css = depth => `
#editor[data-day^="christmas"] .node::before{ content:""; position:absolute; z-index:1; left:-3px; right:-3px; top:-${depth}px; height:${Math.round(depth*1.55)}px; opacity:.95;
  background:${snowcap} 0 0/100% 100% no-repeat }
#editor[data-day^="christmas"] .node:is([data-id$="2"],[data-id$="5"],[data-id$="7"])::before{ transform:scaleX(-1) }
#editor[data-day^="christmas"] .node.sel::before{ opacity:0 }
#holidays .hd-greeting{ font-family:var(--nano-font-display,"Righteous",system-ui,sans-serif) }
#holidays .hd-gift[hidden]{ display:none }
#holidays .hd-sleigh{ left:0; top:21%; width:340px; height:84px; visibility:hidden }
#holidays .hd-moon{ right:27%; top:20%; width:104px; opacity:.8 }
#holidays .hd-small{ display:none }
@container (max-width:480px){
  #holidays .hd-moon{ top:41%; right:9%; width:62px } #holidays .hd-sleigh{ top:42%; width:230px }
  #holidays .hd-wide{ display:none } #holidays .hd-small{ display:inline }
}
@container (max-width:480px) and ((max-height:499px) or (min-aspect-ratio:4/5)){ #holidays .hd-moon, #holidays .hd-ground{ display:none } }
@media (prefers-reduced-motion:no-preference){
  /* Snow settles on the starter after its cards arrive. It slides off a card you pick up. */
  #editor[data-day^="christmas"] .starter-resting .node::before{ animation:hd-settle 3s ease-out }
  #editor[data-day^="christmas"] .node.sel::before{ animation:hd-slide .5s ease-in }
  #holidays .hd-gift.new{ transform-box:fill-box; transform-origin:50% 100%; animation:fest-pop .7s cubic-bezier(.18,.8,.27,1) }
  #holidays .hd-live .hd-star{ animation:hd-shine 4s steps(3) infinite alternate }
  @keyframes hd-settle{ from{ opacity:0 } }
  @keyframes hd-slide{ from{ opacity:.94; translate:0 0 } to{ opacity:0; translate:5px 13px; rotate:1.5deg } }
  @keyframes hd-shine{ to{ opacity:.6 } }
}
#holidays .hd-still .hd-sleigh{ visibility:visible; left:44%; top:19%; width:270px }
@container (max-width:480px){ #holidays .hd-still .hd-sleigh{ left:6%; top:40%; width:200px } }`;

const flake = (s, slow = 1) => {
  const crystal = Math.random()<.12;
  return { shape:crystal ? "flake" : "dot", size:crystal ? s.between(8, 12) : s.between(1.6, 3.8), color:"#dce9ff", alpha:s.between(.35, .85),
    vy:s.between(22, 52)*slow, sway:s.between(4, 16), beat:s.between(.4, 1.1), life:60, spin:s.between(-.4, .4) };
};
const shapes = {
  flake(g){ for(let i = 0; i<6; i++){ g.save(); g.rotate(i*Math.PI/3); g.rect(-.04, 0, .08, .5); g.moveTo(0, .3); g.lineTo(.14, .42); g.lineTo(.1, .47); g.lineTo(0, .38); g.lineTo(-.1, .47); g.lineTo(-.14, .42); g.restore(); } },
};
const ribbon = s => (i, n) => ({ shape:i%3 ? "strip" : "star", color:s.pick(["#67e8f9", "#ffb454", "#ff79c6", "#3ddc97", "#b89cff"]), size:s.between(5, 9), pull:150, spin:s.between(-6, 6), flip:i%3>0, life:1.9,
  speed:s.between(70, 210), angle:-Math.PI/2+s.between(-1.3, 1.3) });

// The tree from December, taller, with a present for every result in the open workflow.
const GIFTS = [[-54, 0, 1.05, "--rose"], [52, 0, 1.2, "--lilac"], [27, 5, .85, "--ice"], [-84, 3, .8, "--gold"], [86, 3, .9, "--mint"], [-30, 7, .7, "--lilac"], [-106, 7, .62, "--ice"], [111, 8, .66, "--rose"]];
const tree = (bulbs, extra = "") => `<defs><radialGradient id="hd-shine"><stop stop-color="#ffc56b" stop-opacity=".5"/><stop offset=".45" stop-color="#ffb454" stop-opacity=".16"/><stop offset="1" stop-color="#ffb454" stop-opacity="0"/></radialGradient></defs>
  <g transform="translate(163 58)" stroke-linejoin="round" stroke-linecap="round">
  <path d="M-116 134C-90 134-84 126-58 126H70C98 126 104 134 128 134" stroke="#485f75" stroke-width="2.5" fill="none"/>
  <use href="#fest-bead" x="-116" y="134" color="var(--ice)"/><use href="#fest-bead" x="128" y="134" color="var(--lilac)"/>
  <path d="M0 108V126" stroke="var(--gold)" stroke-width="5"/>
  <path d="M0 1C-4 16-29 26-19 34C-9 42 27 37 19 25C11 13-48 54-35 65C-22 76 46 69 35 54C24 39-65 86-51 99C-37 112 66 105 50 88Q44 80 23 82" fill="none" stroke="url(#fest-fern)" stroke-width="4.5" transform="scale(1.04 1.07)"/>
  <path d="M-26 75Q-1 91 23 82" stroke="var(--gold)" stroke-width="1.800" fill="none" transform="scale(1.04 1.07)"/>
  ${[[-11, 17, 0], [12, 36, 1], [-35, 55, 2], [4, 70, 0], [36, 58, 3], [-26, 75, 3], [-4, 84, 1], [23, 82, 2], [-53, 94, 0], [52, 94, 1]].map(([x, y, c])=> `<use href="#fest-bead" x="${x*1.04}" y="${y*1.07}" color="${bulbs[c%bulbs.length]}"/>`).join("")}
  <g class="hd-star"><circle r="34" fill="url(#hd-shine)"/>
    <path class="fest-glow" transform="scale(1.35)" d="M0-12 3.6-4 12-3 6 3 7 11 0 7-7 11-6 3-12-3-3.6-4Z" color="var(--gold)" fill="currentColor"/></g>
  ${GIFTS.map(([x, y, k, c], i)=> `<g class="hd-gift" data-gift="${i}" hidden><use href="#fest-present" transform="translate(${x} ${133+y*.6}) scale(${k})" color="var(${c})"/></g>`).join("")}
  ${extra}</g>`;
function gifts(s, { results }){
  const n = Math.min(GIFTS.length, Math.max(3, results+2)), before = s.gifts;
  s.gifts = n;
  for(const g of s.root.querySelectorAll(".hd-gift")){
    const i = +g.dataset.gift;
    g.toggleAttribute("hidden", i>=n);
    g.classList.toggle("new", before!=null && i>=before && i<n);
  }
}
// Throw something from the tree, wherever the layout has put it.
function atTree(s){
  const box = s.root.querySelector(".hd-star")?.getBoundingClientRect(), view = s.editor.getBoundingClientRect();
  return box && box.width ? [box.left-view.left+box.width/2, box.top-view.top+box.height/2] : null;
}

const hills = more => `<svg class="hd-ground" height="96" viewBox="0 0 1440 96" preserveAspectRatio="xMidYMax slice">
  <path d="M0 62C160 20 330 34 520 58S900 74 1090 44S1340 30 1440 50V96H0Z" fill="#141c2c"/>${more}
  <path d="M0 78C210 46 420 60 640 78S1130 84 1440 66V96H0Z" fill="#1a2438"/><path d="M0 78C210 46 420 60 640 78S1130 84 1440 66" fill="none" stroke="#47597a" stroke-width="1.5"/></svg>`;
const pine = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M0 2V-6" stroke="#6b5a48" stroke-width="3"/><path d="M0-46C-3-36-14-34-10-30S11-32 9-35-20-22-15-17 19-19 15-23-26-9-19-5 26-4 20-10" stroke="#2f8d7c" stroke-width="3"/><path d="M-9-31Q0-33 7-36M-14-18Q0-19 13-24" stroke="#cfe0f7" stroke-width="1.6"/></g>`;
const house = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-17 4V-16L0-30 17-16V4Z" fill="#202b42" stroke="#53668a" stroke-width="1.6"/><path d="M-21-13 0-31 21-13" fill="none" stroke="#dbe8fb" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/><rect x="-10" y="-12" width="7" height="8" rx="1" fill="var(--gold)"/><rect x="3" y="-12" width="7" height="8" rx="1" fill="var(--gold)"/><circle r="20" cy="-8" fill="var(--gold)" opacity=".08"/></g>`;
const snowman = (x, y, k) => `<g transform="translate(${x} ${y}) scale(${k})" stroke-linecap="round" stroke-linejoin="round">
  <circle r="17" cy="-14" fill="#dfeafa" stroke="#8ea6cc" stroke-width="1.6"/><circle r="12" cy="-39" fill="#e8f1fd" stroke="#8ea6cc" stroke-width="1.6"/><circle r="9" cy="-58" fill="#f2f7ff" stroke="#8ea6cc" stroke-width="1.6"/>
  <path d="M-11-42C-24-46-24-56-32-58M-32-58l-5-1m5 1-2-6M11-42C24-40 24-54 33-55m0 0 5-3m-5 3 4 4" fill="none" stroke="#8a7156" stroke-width="2.2"/>
  <path d="M-8-50Q0-46 8-50M6-49C10-42 8-36 13-31" fill="none" stroke="var(--rose)" stroke-width="4"/>
  <circle cx="-3" cy="-60" r="1.3" fill="#223"/><circle cx="3.4" cy="-60" r="1.3" fill="#223"/><path d="M0-57.500l9 2-9 1Z" fill="#ff9d4d"/>
  <circle cy="-41" r="2" fill="var(--accent)"/><circle cy="-34" r="2" fill="var(--ice)"/><circle cy="-18" r="2" fill="var(--mint)"/>
  <path d="M-10-66H10M-6.500-66V-77H6.500V-66Z" fill="#26324b" stroke="#9db1d6" stroke-width="1.8"/></g>`;

// Every reindeer is a small node, the harness is a wire, and the first one's output glows.
const deer = (x, y, nose) => `<g transform="translate(${x} ${y})" stroke-linecap="round" stroke-linejoin="round" fill="none">
  <path d="M-7 9-10 17M-2 9-3 18M4 9 8 17M8 9 13 15" stroke="#c39a6b" stroke-width="2"/><path d="M7-9C6-15 1-15 1-20M6-14l-7 0M10-9C11-15 16-14 17-20M11-14l7 1" stroke="#d9b98d" stroke-width="1.7"/>
  <rect x="-12" y="-9" width="26" height="18" rx="4" fill="#1b2233" stroke="#8d7455" stroke-width="1.5"/><path d="M-12-3H14" stroke="#8d745577" stroke-width="1"/><circle cx="8" cy="1" r="1.200" fill="#e9eefb"/>
  <circle cx="-12" cy="3" r="2.600" fill="var(--accent)"/><circle cx="14" cy="3" r="${nose ? 3.6 : 2.6}" fill="${nose ? "#ff5e5e" : "var(--ice)"}"/>${nose ? `<circle cx="14" cy="3" r="9" fill="#ff5e5e" opacity=".22"/>` : ""}</g>`;
const sleigh = `<svg class="hd-sleigh" viewBox="0 0 340 84"><g fill="none" stroke-linecap="round" stroke-linejoin="round">
  <path d="M83 52C110 44 112 38 128 38M154 38C164 38 168 32 182 32M208 32C218 32 222 26 236 26M262 26C272 26 276 20 290 20" stroke="var(--gold)" stroke-width="1.800"/>
  <path d="M8 66Q60 74 88 66Q97 62 93 56M24 66V56M70 67V56" stroke="var(--ice)" stroke-width="2.400"/>
  <path d="M10 28C10 50 18 56 34 56H72C84 56 88 48 86 36C78 46 70 42 60 42H34C22 42 22 24 10 28Z" fill="#3a1f33" stroke="var(--rose)" stroke-width="2.200"/>
  <path d="M22 40C14 24 22 14 32 18C42 12 48 26 42 41Z" fill="#2a2440" stroke="var(--lilac)" stroke-width="1.800"/><circle cx="27" cy="25" r="2" fill="var(--mint)"/><circle cx="36" cy="30" r="2" fill="var(--gold)"/>
  <rect x="50" y="22" width="22" height="20" rx="4" fill="#4a1f2c" stroke="#ff7a7a" stroke-width="1.600"/><path d="M52 32C52 40 70 40 70 32Q61 28 52 32Z" fill="#f2f6ff"/><circle cx="57" cy="28" r="1.200" fill="#fff"/><circle cx="65" cy="28" r="1.200" fill="#fff"/>
  <path d="M49 22H73" stroke="#fff" stroke-width="3.600"/><path d="M52 20C54 9 62 6 44 6C52 0 72 4 70 20Z" fill="#e2445c"/><circle cx="43" cy="7" r="3" fill="#fff"/><path d="M71 36Q78 38 83 50" stroke="#ff7a7a" stroke-width="2.200"/></g>
  ${deer(142, 34)}${deer(196, 28)}${deer(250, 22)}${deer(304, 16, true)}</svg>`;
function fly(s){
  const team = s.root.querySelector(".hd-sleigh");
  if(!team || !moving()) return;
  const w = s.editor.clientWidth, from = -360, to = w+40;
  s.flight?.cancel();
  s.flight = team.animate([
    { visibility:"visible", transform:`translate(${from}px,70px) rotate(-5deg)` },
    { transform:`translate(${from+(to-from)*.35}px,18px) rotate(-3deg)`, offset:.35 },
    { transform:`translate(${from+(to-from)*.65}px,0) rotate(2deg)`, offset:.65 },
    { visibility:"visible", transform:`translate(${to}px,44px) rotate(6deg)` },
  ], { duration:Math.max(14000, w*14), delay:2500 });
}

const santaHat = { w:24, h:20, x:-8, y:-12, svg:`<svg viewBox="0 0 25 21"><path d="M5 15C6 6 12 1 21 4C19 5 21 9 22 15Z" fill="#e2445c"/><path d="M5 15C4 9 1 9 2.500 13.500" fill="none" stroke="#e2445c" stroke-width="3"/><circle cx="2.800" cy="14.500" r="2.800" fill="#fff"/><rect x="4" y="13.500" width="20" height="5.500" rx="2.700" fill="#fff"/></svg>` };

const stocking = (x, y, k, c) => `<g transform="translate(${x} ${y}) scale(${k})" color="var(${c})" stroke-linecap="round" stroke-linejoin="round"><path d="M0-12V0" stroke="#52637b" stroke-width="1.200"/>
  <path d="M-8 2V24C-8 30-14 30-17 33C-22 39-14 45-8 42L7 34Q9 32 9 28V2Z" fill="currentColor" fill-opacity=".18" stroke="currentColor" stroke-width="2"/><rect x="-11" y="-3" width="23" height="8" rx="3" fill="#e8f0fd"/><path d="M-17 34Q-11 34-9 42M9 24Q3 25 4 35" fill="none" stroke="currentColor" stroke-width="1.600"/></g>`;

const warm = ["#ffd58a", "#fff1cf", "#ffbf66"];
const bright = ["#ff79c6", "#ffb454", "#3ddc97", "#67e8f9", "#b89cff"];

// December's string of lights with every bulb the same warm white.
const candles = () => `<g>${document.getElementById("fest-lights").innerHTML.replace(/color="[^"]*"/g, 'color="#ffd58a"')}</g>`;

const eve = {
  id:"christmas-eve", css:css(9),
  hat:santaHat, shapes,
  wires:{ colors:warm, gap:26, size:6.5, drop:4.5 },
  tip:`<circle r="13" fill="#ffd58a" opacity=".2"/><circle r="5" fill="#ffe9bf"/>`,
  scene:() => `<svg class="hd-moon" viewBox="0 0 120 120"><defs><radialGradient id="hd-moonlight"><stop offset=".5" stop-color="#ffe9bf" stop-opacity=".3"/><stop offset="1" stop-color="#ffe9bf" stop-opacity="0"/></radialGradient></defs><circle cx="60" cy="60" r="60" fill="url(#hd-moonlight)"/><circle cx="60" cy="60" r="35" fill="#f6e7c4"/>
    <g fill="none" stroke="#cdb98c" stroke-width="3"><circle cx="48" cy="50" r="6"/><circle cx="73" cy="72" r="8"/><circle cx="74" cy="46" r="3.500"/></g><path d="M54 51C68 50 60 70 66 71" fill="none" stroke="#cdb98c" stroke-width="2.500"/></svg>
  ${sleigh}<div class="fest-night hd-scene">
    <svg class="fest-left" viewBox="0 0 320 214">${candles()}<g class="fest-ornaments">${stocking(66, 62, 1.15, "--accent")}${stocking(126, 60, 1.15, "--image-port")}${stocking(214, 38, 1.15, "--video-port")}${stocking(270, 42, 1, "--audio-port")}
      <use href="#fest-star" x="165" y="74" color="var(--gold)"/><use href="#fest-star" x="32" y="96" color="var(--ice)"/><use href="#fest-star" x="246" y="116" color="var(--lilac)"/></g></svg>
    <svg class="fest-right" viewBox="0 0 320 214"><g transform="translate(320) scale(-1 1)">${candles()}</g><g class="fest-ornaments">${tree(["#ffd58a", "#fff1cf"])}</g></svg></div>
  ${hills(pine(250, 52, .8)+pine(285, 56, 1)+house(420, 56, 1)+house(478, 62, .8)+pine(530, 66, .8)+pine(960, 66, .9)+house(1030, 58, .95)+pine(1080, 54, 1.1))}`,
  count:gifts,
  live(s, ms){ s.sky.fall(()=> flake(s, .75), { rate:3.2, ms }); fly(s); },
  spark(s, x, y){ s.sky.burst(x, y, ()=> ({ shape:"star", color:s.pick(warm), size:s.between(6, 13), spin:1.5, speed:s.between(30, 120) }), 14); },
  done(s){ const at = atTree(s); if(at) s.sky.burst(...at, ()=> ({ shape:"star", color:s.pick(warm), size:s.between(6, 14), pull:60, spin:2, life:2 }), 28); },
};

const day = {
  id:"christmas-day", css:css(14)+`
#holidays .hd-scene .hd-sag{ fill:none; stroke:#50627e; stroke-width:2 }`,
  hat:santaHat, shapes,
  wires:{ colors:bright, gap:22, size:8, drop:5 },
  tip:`<g transform="translate(0 13)" color="#ffb454"><use href="#fest-present" transform="scale(.9)"/></g>`,
  scene(t){
    const words = t(GREETING), wide = [...words].reduce((n, c)=> n+(c>"\u2fff" ? 1 : .57), 0), size = Math.min(37, 292/wide);
    return `<div class="fest-night hd-scene">
    <svg class="fest-left" viewBox="0 0 320 214"><use href="#fest-lights"/>
      <defs><path id="hd-line" d="M10 100C70 74 120 116 170 94S270 82 316 92"/></defs>
      <g class="fest-ornaments"><path class="hd-sag" d="M8 116C70 90 120 132 170 110S270 98 312 108"/><use href="#fest-bead" x="8" y="116" color="var(--ice)"/><use href="#fest-bead" x="312" y="108" color="var(--rose)"/>
      <text class="hd-greeting" font-size="${size}" fill="url(#fest-ink)"><textPath href="#hd-line">${words}</textPath></text>
      <path d="M84 107v10M211 101v8" stroke="#52637b" stroke-width="1.200"/><use href="#fest-flake" transform="translate(84 130)" color="var(--ice)"/><use href="#fest-ball" transform="translate(211 127) scale(.95)" color="var(--gold)"/>
      <use href="#fest-star" x="150" y="134" color="var(--rose)"/><use href="#fest-star" x="266" y="124" color="var(--mint)"/><use href="#fest-star" x="38" y="136" color="var(--gold)"/></g></svg>
    <svg class="fest-right" viewBox="0 0 320 214"><use href="#fest-lights" transform="translate(320) scale(-1 1)"/><g class="fest-ornaments">${tree(["var(--rose)", "var(--gold)", "var(--ice)", "var(--lilac)"])}
      <use href="#fest-star" x="62" y="84" color="var(--lilac)"/><use href="#fest-star" x="262" y="92" color="var(--gold)"/><use href="#fest-flake" transform="translate(272 62) scale(.8)" color="var(--ice)"/></g></svg></div>
  ${hills(pine(300, 54, 1)+pine(335, 58, .75)+`<g class="hd-wide">${snowman(560, 78, .86)}</g><g class="hd-small">${snowman(742, 76, .8)}</g>`+pine(990, 62, 1.05)+pine(1026, 60, .8)+house(1110, 54, 1))}`;
  },
  count:gifts,
  live(s, ms){ s.sky.fall(()=> flake(s), { rate:7, ms }); },
  // A wire made by hand is unwrapped. A finished run throws ribbon from the tree and brings a heavier fall of snow.
  spark(s, x, y){ s.sky.burst(x, y, ribbon(s), 26); },
  done(s){ const at = atTree(s); if(at) s.sky.burst(...at, ribbon(s), 60); s.sky.fall(()=> flake(s, 1.7), { rate:26, ms:7000 }); },
};

export default (id, page) => dress(id==="christmas-eve" ? eve : day, page);

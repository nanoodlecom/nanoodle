// New Year's Eve counts down to midnight where the visitor is. In a tab that stays open it turns into New Year's Day,
// with a show for the first ten minutes. The days around them keep the fireworks drawn in index.html.
import { dress, svgUrl, moving, lettering } from "./stage.mjs";

const GREETING = "Happy New Year";
const inks = ["#67e8f9", "#ffb454", "#ff79c6", "#3ddc97", "#b89cff"];
const shapes = {
  dash(g){ g.rect(-.5, -.09, 1, .18); },
  balloon(g){ g.ellipse(0, -.15, .33, .4, 0, 0, 7); g.moveTo(0, .24); g.lineTo(.07, .34); g.lineTo(-.07, .34); g.rect(-.012, .34, .024, .5); },
};

const spray = (s, ink, k = 1) => (i, n) => ({ shape:i%5 ? "dash" : "star", color:i%7 ? ink : "#fff", angle:i/n*2*Math.PI + s.between(-.06, .06), face:i/n*2*Math.PI, speed:(i%2 ? 1 : .62)*k*s.between(190, 225),
  size:(i%5 ? 11 : 8)*k, pull:46, drag:1.9, life:s.between(1, 1.5), fade:.8 });
const confetti = s => () => ({ shape:Math.random()<.8 ? "strip" : "star", color:s.pick(inks), size:s.between(5, 9), vy:s.between(28, 62), sway:s.between(10, 30), beat:s.between(1, 2.4), spin:s.between(-3, 3), flip:true, alpha:.85, life:40 });
// A rocket climbs from the bottom and opens where it slows down.
function rocket(s, x, top, k = 1){
  const h = s.editor.clientHeight, ink = s.pick(inks), life = s.between(.8, 1.1);
  s.sky.launch({ shape:"dash", face:Math.PI/2, color:"#ffe9bf", size:13, x, y:h-6, vx:s.between(-14, 14), vy:-(h-6-top)/life, life, fade:.1,
    end:(px, py)=> s.sky.burst(px, py, spray(s, ink, k), 44) });
}
function show(s, count, ms){
  if(!moving()) return;
  const w = s.editor.clientWidth, h = s.editor.clientHeight, k = Math.min(1, w/900);
  for(let i = 0; i<count; i++) s.later(()=> rocket(s, w*s.between(.08, .92), h*s.between(.1, .42), k*s.between(.7, 1.15)), i*ms/count + s.between(0, 200));
}

// Low city lights along the bottom, one drawing for the night and one for the morning after.
const towers = [[0, 34], [46, 52], [90, 26], [150, 44], [196, 66], [236, 38], [300, 30], [352, 56], [398, 78], [440, 48], [500, 34], [560, 60], [604, 42], [660, 88], [704, 54], [760, 36], [820, 62], [866, 46], [930, 30], [984, 70], [1030, 52], [1086, 40], [1140, 58], [1190, 34], [1250, 48], [1300, 68], [1346, 40], [1400, 54]];
const city = night => `<svg class="hd-ground" height="112" viewBox="0 0 1440 112" preserveAspectRatio="xMidYMax slice">${night ? "" : `
  <defs><radialGradient id="hd-dawn" cx=".5" cy="1" r=".5"><stop stop-color="#ffb454" stop-opacity=".42"/><stop offset=".4" stop-color="#ff79c6" stop-opacity=".16"/><stop offset="1" stop-color="#7c8cff" stop-opacity="0"/></radialGradient></defs>
  <rect x="60" y="-330" width="1320" height="442" fill="url(#hd-dawn)"/><g class="hd-sun"><circle cx="720" cy="86" r="46" fill="#ffcf7d"/><path d="M682 82C700 70 706 96 722 84S744 72 758 84" fill="none" stroke="#e79a3f" stroke-width="3" stroke-linecap="round"/>
  ${[-72, -48, -24, 0, 24, 48, 72].map(a=> `<path transform="rotate(${a} 720 86)" d="M720 28C714 20 726 12 720 2" fill="none" stroke="#ffcf7d" stroke-width="3.500" stroke-linecap="round"/>`).join("")}</g>`}
  ${towers.map(([x, h], i)=> `<path d="M${x} 112V${112-h}h${h>60 ? 14 : 30}${h>60 ? `v-9h3v-12h2v12h3v9h14` : ""}V112Z" fill="${i%2 ? "#161e30" : "#1b2539"}" stroke="#2c3a58"/>${[0, 1, 2, 3, 4, 5].map(j=> (i*7+j*5)%4<(night ? 2 : 1) && 12+j*11<h-6 ? `<rect x="${x+6+(i+j)%3*7}" y="${112-h+9+j*11}" width="4" height="5" fill="${night ? inks[(i+j)%5] : "#8fa3c8"}" opacity="${night ? .8 : .35}"/>` : "").join("")}`).join("")}</svg>`;

const cap = ink => svgUrl(`<svg viewBox="0 0 26 32"><path d="M13 5 24 28Q13 33 2 28Z" fill="${ink}"/><path d="M9.500 13Q14 15 17 13M6.500 20Q14 23 20 19.500" stroke="#fff" stroke-width="2.200" fill="none" opacity=".85"/><g stroke="#fff" stroke-width="1.600" stroke-linecap="round"><path d="M13 5V.8M13 5 9.500 2M13 5l3.500-3M13 5 9 5.800M13 5l4 .8"/></g></svg>`);
const strewn = svgUrl(`<svg viewBox="0 0 240 14" preserveAspectRatio="none">${Array.from({ length:30 }, (_, i)=> `<rect x="${4+i*7.800}" y="${7+(i*37%7)*.7}" width="${i%3 ? 6 : 4}" height="${i%3 ? 2.600 : 4}" rx=".6" transform="rotate(${i*53%60-30} ${7+i*7.800} 10)" fill="${inks[i*3%5]}"/>`).join("")}</svg>`);

const corners = "@container (min-width:481px){ #holidays .hd-scene :is(.fest-left,.fest-right){ width:min(25%,416px,44cqh) } }";

function clockText(ms){
  const n = Math.max(0, Math.ceil(ms/1000)), two = v => String(v).padStart(2, "0");
  return (n>=3600 ? Math.floor(n/3600)+":" : "") + two(Math.floor(n/60)%60) + ":" + two(n%60);
}

const eve = {
  id:"new-years-eve", shapes,
  hat:{ w:18, h:23, x:-5, y:-14, svg:`<svg viewBox="0 0 26 32"><g transform="rotate(-18 13 20)"><path d="M13 5 24 28Q13 33 2 28Z" fill="#ff79c6"/><path d="M9.500 13Q14 15 17 13M6.500 20Q14 23 20 19.500" stroke="#fff" stroke-width="2.400" fill="none"/><circle cx="13" cy="4.500" r="3.500" fill="#ffcf7d"/></g></svg>` },
  css:`${corners}
#editor[data-day="new-years-eve"] .node::before{ content:""; position:absolute; z-index:1; left:14px; top:-25px; width:22px; height:27px; rotate:-9deg; background:${cap("#7c8cff")} center/contain no-repeat }
#editor[data-day="new-years-eve"] .node:is([data-id$="2"],[data-id$="5"],[data-id$="8"])::before{ background-image:${cap("#e35ba8")}; left:auto; right:54px; rotate:8deg }
#editor[data-day="new-years-eve"] .node:is([data-id$="3"],[data-id$="6"],[data-id$="9"])::before{ background-image:${cap("#1fa97a")}; left:34% }
#editor[data-day="new-years-eve"] .node.sel::before{ opacity:0 }
#holidays .hd-clock{ font:600 27px var(--nano-font-mono,ui-monospace,monospace); letter-spacing:1px }
#holidays .hd-last{ position:absolute; inset:0; display:grid; place-items:center; font:400 min(62cqh,46cqw)/1 var(--nano-font-display,"Righteous",system-ui,sans-serif); color:transparent;
  background:linear-gradient(100deg,var(--ice),#a5b4ff 45%,var(--rose)); -webkit-background-clip:text; background-clip:text; opacity:.34 }
@media (prefers-reduced-motion:no-preference){
  #holidays .hd:not(.hd-still) .hd-ball{ transition:transform 1s linear }
  #editor[data-day="new-years-eve"] .node.sel::before{ animation:hd-hop .5s ease-in }
  #holidays .hd-last.beat{ animation:hd-beat 1s ease-out }
  @keyframes hd-hop{ from{ opacity:1; translate:0 0 } 40%{ opacity:1; translate:4px -16px } to{ opacity:0; translate:10px 10px; rotate:50deg } }
  @keyframes hd-beat{ from{ transform:scale(1.18); opacity:.6 } 30%{ transform:none; opacity:.42 } }
}`,
  wires:{ colors:["#ffcf7d", "#fff4dc", "#ffb454", "#a5b4ff"], gap:22, size:3.5, drop:5, aside:-4, long:4.5, glow:.8 },
  tip:`<circle r="20" fill="#ffcf7d" opacity=".16"/><use href="#fest-firework" transform="scale(.42)" color="#ffcf7d"/>`,
  scene:(t, page) => `<div class="hd-last" hidden></div><div class="fest-night hd-scene">
    <svg class="fest-left" viewBox="0 0 320 183">
      <g transform="translate(96 77) rotate(-8) scale(1.03)" color="var(--ice)"><use href="#fest-firework"/></g><g transform="translate(227 55) rotate(12) scale(.74)" color="var(--gold)"><use href="#fest-firework"/></g><g transform="translate(171 108) rotate(-10) scale(.51)" color="var(--rose)"><use href="#fest-firework"/></g>
      <use href="#fest-star" x="175" y="26" color="var(--rose)"/><use href="#fest-star" x="32" y="124" color="var(--gold)"/><use href="#fest-star" x="275" y="96" color="var(--mint)"/>
      <path d="M18 56c7-18-12-19-8-9s17-1 17-17M266 146q-26 0-16-16t6 2q-5 6-19-1" fill="none" stroke="var(--lilac)" stroke-width="2.500" stroke-linecap="round"/></svg>
    <svg class="fest-right" viewBox="0 0 320 183">
      <defs><radialGradient id="hd-glow"><stop stop-color="#fff1cf" stop-opacity=".55"/><stop offset="1" stop-color="#ffb454" stop-opacity="0"/></radialGradient></defs>
      <path d="M52 -4V152" stroke="#50627e" stroke-width="3"/><path d="M30 160C34 150 44 152 52 152S70 150 74 160" fill="none" stroke="#50627e" stroke-width="3" stroke-linecap="round"/><use href="#fest-bead" x="30" y="160" color="var(--ice)"/><use href="#fest-bead" x="74" y="160" color="var(--rose)"/>
      <g class="hd-ball"><circle cx="52" cy="26" r="40" fill="url(#hd-glow)"/><circle cx="52" cy="26" r="19" fill="#20283d" stroke="#fff1cf" stroke-width="1.500"/>
        ${[[-9, -11, 0], [3, -13, 1], [12, -5, 2], [-14, 0, 3], [-2, -2, 4], [9, 6, 0], [-8, 10, 1], [2, 13, 2]].map(([x, y, i])=> `<circle cx="${52+x}" cy="${26+y}" r="4.200" fill="${inks[i]}"/>`).join("")}<circle cx="45" cy="18" r="2.500" fill="#fff" opacity=".9"/></g>
      <g transform="translate(196 68)"><text class="fest-year" text-anchor="middle" y="6" fill="url(#fest-ink)" font-size="60">${page.year}</text><path d="M-96 6C-96 40-40 38 0 38S96 40 96 6" stroke="url(#fest-ink)" fill="none" stroke-width="2.800" stroke-linecap="round"/><use href="#fest-bead" x="-96" y="6" color="var(--ice)"/><use href="#fest-bead" x="96" y="6" color="var(--rose)"/>
      <text class="hd-clock" text-anchor="middle" y="70" fill="#ffcf7d"></text></g>
      <use href="#fest-star" x="118" y="22" color="var(--gold)"/><use href="#fest-star" x="296" y="30" color="var(--mint)"/><use href="#fest-star" x="286" y="150" color="var(--lilac)"/></svg></div>${city(true)}`,
  // Once a second. The ball waits at the top until the last hour, then comes down with it.
  tick(s, now){
    const left = new Date(now.getFullYear(), now.getMonth(), now.getDate()+1) - now, last = s.root.querySelector(".hd-last"), n = Math.ceil(left/1000);
    s.root.querySelector(".hd-clock").textContent = clockText(left);
    s.root.querySelector(".hd-ball").style.transform = `translateY(${(108*(1 - Math.min(1, left/3600000))).toFixed(1)}px)`;
    last.hidden = n>60 || n<1;
    if(!last.hidden && last.textContent !== String(n)){
      last.textContent = n;
      last.classList.remove("beat");
      if(n<=10 && moving()){ void last.offsetWidth; last.classList.add("beat"); s.root.classList.add("hd-running"); }
    }
  },
  live(s){ s.sky.fall(confetti(s), { rate:1.4, ms:30000 }); show(s, 5, 26000); },
  drag(s, x, y){ s.sky.burst(x, y, ()=> { const angle = s.between(0, 6.3); return { shape:"dash", color:s.pick(["#ffcf7d", "#fff4dc"]), size:s.between(5, 9), speed:s.between(60, 180), pull:120, life:.5, fade:.3, angle, face:angle }; }, 3); },
  spark(s, x, y){ s.sky.burst(x, y, spray(s, s.pick(inks), .5), 30); },
  done(s){ show(s, 3, 900); },
};

const day = {
  id:"new-years-day", shapes,
  hat:{ w:24, h:15, x:1, y:-11, svg:`<svg viewBox="0 0 32 20"><path d="M3 18 1 4 10 11 16 1l6 10 9-7-2 14Z" fill="#ffcf7d" stroke="#e79a3f" stroke-width="1.400" stroke-linejoin="round"/><circle cx="16" cy="13" r="2.200" fill="#ff79c6"/><circle cx="8" cy="14" r="1.600" fill="#3ddc97"/><circle cx="24" cy="14" r="1.600" fill="#67e8f9"/></svg>` },
  css:`${corners}
#editor[data-day="new-years-day"] .node::before{ content:""; position:absolute; z-index:1; left:0; right:0; top:-8px; height:13px; background:${strewn} 0 0/100% 100% no-repeat }
#editor[data-day="new-years-day"] .node:is([data-id$="2"],[data-id$="4"],[data-id$="7"])::before{ transform:scaleX(-1) }
#editor[data-day="new-years-day"] .node.sel::before{ opacity:0 }
@media (prefers-reduced-motion:no-preference){
  #editor[data-day="new-years-day"] .node.sel::before{ animation:hd-shake .6s ease-in }
  @keyframes hd-shake{ from{ opacity:1; translate:0 0 } 30%{ opacity:1; translate:3px -7px } to{ opacity:0; translate:-4px 22px } }
  #holidays .hd-sun{ animation:hd-rise 6s cubic-bezier(.2,.7,.2,1) }
  @keyframes hd-rise{ from{ transform:translateY(90px) } }
}`,
  wires:{ colors:["#ffcf7d", "#fff4dc", "#ffb454"], gap:24, size:3.5, drop:5, aside:-4, long:4.5, glow:.8 },
  tip:`<g transform="translate(0 -26)"><path d="M0 11Q4 18 0 26" fill="none" stroke="#9aabcc" stroke-width="1.500"/><ellipse rx="10" ry="12" fill="#ff79c6"/><path d="M-4-5Q-3-8 0-8" fill="none" stroke="#fff" stroke-width="1.800" stroke-linecap="round"/></g>`,
  scene:(t, page) => `<div class="fest-night hd-scene"><svg class="fest-left" viewBox="0 0 320 183">${lettering(t(GREETING), 72)}
      <g class="fest-ornaments"><path d="M44 96Q38 118 48 134M58 98Q66 116 56 138M262 92Q256 112 266 128" fill="none" stroke="#50627e" stroke-width="1.500"/><use href="#fest-star" x="150" y="116" color="var(--rose)"/><use href="#fest-star" x="214" y="122" color="var(--gold)"/><use href="#fest-star" x="96" y="124" color="var(--mint)"/>
      ${[[48, 134, 0], [56, 138, 1], [266, 128, 4]].map(([x, y, i])=> `<path d="M${x} ${y}l-7 17q7 5 14 0Z" fill="${inks[i]}" fill-opacity=".25" stroke="${inks[i]}" stroke-width="2" stroke-linejoin="round"/>`).join("")}</g></svg>
    <svg class="fest-right" viewBox="0 0 320 183"><g transform="translate(166 78) scale(1.350)"><text class="fest-year" fill="url(#fest-ink)" text-anchor="middle" y="17">${page.year}</text><path d="M-104-15C-104 31-43 31 0 31S104 29 104-15" stroke="url(#fest-ink)" fill="none" stroke-width="2.800" stroke-linecap="round"/><use href="#fest-bead" x="-104" y="-15" color="var(--ice)"/><use href="#fest-bead" x="104" y="-15" color="var(--rose)"/></g>
      ${[[40, 28, 2, 1], [292, 34, 0, .9], [262, 150, 3, .7], [70, 148, 4, .75]].map(([x, y, i, k])=> `<g transform="translate(${x} ${y}) scale(${k})"><path d="M0 13Q6 26 0 40" fill="none" stroke="#50627e" stroke-width="1.500"/><ellipse rx="12" ry="14.500" fill="${inks[i]}" fill-opacity=".28" stroke="${inks[i]}" stroke-width="2"/><path d="M-5-6Q-4-9 0-9.500" fill="none" stroke="#fff" stroke-width="1.800" stroke-linecap="round"/></g>`).join("")}</svg></div><div class="hd-dark">${city(true)}</div><div class="hd-dawn">${city(false)}</div>`,
  // The sun comes up at six.
  tick(s, now){
    const dark = now.getHours()<6;
    s.root.querySelector(".hd-dark").hidden = !dark;
    s.root.querySelector(".hd-dawn").hidden = dark;
  },
  live(s){
    const now = s.now(), fresh = now.getHours()===0 && now.getMinutes()<10;
    if(fresh && !s.opened){ show(s, 7, 2000); show(s, 26, 26000); s.sky.fall(confetti(s), { rate:22, ms:22000 }); }
    else{
      s.sky.fall(confetti(s), { rate:2.4, ms:30000 });
      for(let i = 0; i<6; i++) s.later(()=> s.sky.launch({ shape:"balloon", color:inks[i%5], alpha:.6, size:s.between(34, 52), x:s.editor.clientWidth*s.between(.05, .95), y:s.editor.clientHeight+30, vy:-s.between(26, 44), sway:14, beat:.7, life:s.between(18, 26), fade:3 }), i*3800);
    }
    s.opened = true;
  },
  spark(s, x, y){ s.sky.burst(x, y, i=> ({ shape:"strip", color:inks[i%5], size:s.between(5, 9), pull:150, spin:s.between(-6, 6), flip:true, life:1.8, speed:s.between(70, 200), angle:-Math.PI/2+s.between(-1.2, 1.2) }), 28); },
  // The first finished run of the year gets the whole sky.
  done(s){ show(s, s.first ? 3 : 14, s.first ? 900 : 7000); s.first = true; },
};

export default (id, page) => dress(id==="new-years-eve" ? eve : day, page);

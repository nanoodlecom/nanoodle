// Source variations for Build 3D. Append the accessories after the eyes, brows
// and lips so one Patchling fitting still describes every member of the crew.
export const costumes = {
  pirate: "Space pirate",
  bunny: "Moon bunny",
  scout: "Star scout",
};
export const captain = "Arrr! I'm Captain Pip! Can you find the blue moon before we run out of fuel?";
export const designs = {
  pirate: "A navy pirate tricorn with a gold rim, a friendly skull pin and a red feather. A scarlet flight jacket.",
  bunny: "A violet helmet with two long cream rabbit ears, pink ear linings and star pins. A lilac suit.",
  scout: "A saffron flight helmet with a single red-tipped radio antenna and a matching orange suit.",
};
// A single visual brief owns the look. Keep the construction instructions
// independent of clothing, colors and species so editing the art works.
export function portraitPrompt(style) {
  return [
    "Paint one friendly alien space pilot named Pip. " + designs[style],
    style === "bunny" ? "Sky-blue skin." : "Turquoise skin.",
    "Round head, big open eyes, two eyebrows, rosy cheeks, a small closed smile and a headset. Keep the microphone clear of the lips.",
    "Front view, chest up, entire headgear in frame. Colorful hand-painted character design on midnight blue. No lettering or other characters.",
  ].join(" ");
}

// These two functions are part of the actual sculpture, using Build 3D's kit.
function tricorn({face, group, extrude, mat, wire, orb, star, white, gold, deep, ink}) {
  const navy="#223059", trim="#ffbf38", scarf="#e44048", shade="#121b38";
  const edge=[[-1.24,1.24],[-.98,1.16],[-.67,1.08],[-.49,1.14],[-.34,1.34],
    [-.18,1.45],[0,1.49],[.18,1.45],[.34,1.34],[.49,1.14],[.67,1.08],
    [.98,1.16],[1.24,1.24],[1.16,1.02],[.98,.83],[.68,.73],[.34,.69],
    [0,.68],[-.34,.69],[-.68,.73],[-.98,.83],[-1.16,1.02]];
  const brim=(z,c,r)=>wire([...edge,edge[0]].map(([x,y])=>[x,y,z]),r,c,{detail:10});
  const hat=[
    orb([0,.97,-.11],[1,.49,.91],shade,{detail:26}),
    orb([0,.75,-.035],[1.02,.19,.76],scarf,{detail:22}),
    extrude(edge.slice().reverse(),.25,mat(navy),{at:[0,0,.78]}),
    brim(.86,shade,.088),brim(.926,trim,.042),
    orb([-.78,1.30,.44],[.16,.48,.052],scarf,{turn:[0,0,46],detail:20}),
    orb([-.94,1.36,.39],[.115,.31,.056],"#ff7746",{turn:[0,0,69],detail:18}),
    wire([[-.45,1.03,.53],[-.72,1.31,.52],[-1.09,1.60,.478]],[.032,.021,.004],"#ff9771"),
    star(-.82,.928,.992,.079,trim),star(.82,.928,.992,.079,trim),
  ];
  for(const side of [-1,1]){
    const a=[side*.23,.905,.976],b=[-side*.23,1.18,.976];
    hat.push(wire([a,b],.028,white),orb(a,.045,white),orb(b,.045,white));
  }
  hat.push(
    orb([0,1.087,1.005],[.204,.16,.056],white,{detail:24}),
    orb([0,.963,1.023],[.121,.083,.036],white,{detail:14}),
    orb([-.077,1.086,1.055],[.052,.06,.022],deep),
    orb([.077,1.086,1.055],[.052,.06,.022],deep),
    orb([0,1.021,1.069],.023,ink),
    wire([[-.036,.883,1.053],[-.036,.928,1.057]],.009,navy),
    wire([[.036,.883,1.053],[.036,.928,1.057]],.009,navy),
  );
  face.push(group({name:"Captain"},hat));
}
function ears({face,group,orb,wire,star,white,gold}) {
  for(const side of [-1,1]){
    const turn=[side*6,0,side===1?-27:16];
    const p=[.59*side,side===1?1.2:1.24,.03];
    const spot=(y,z)=>[p[0],p[1]+y,p[2]+z];
    face.push(group({name:side===1?"Ear.L":"Ear.R"},
      orb(p,[.264,.654,.181],white,{turn,detail:25}),
      orb(spot(.01,.117),[.177,.527,.082],"#ff85a7",{turn,detail:24}),
      orb(spot(.085,.188),[.073,.303,.023],"#ffb2bd",{turn,detail:15}),
      orb([.78*side,.653,.463],[.164,.179,.121],"#892f88",{detail:16}),
      star(.78*side,.653,.6,.125,gold)));
  }
}

export function costumeSource(source, style) {
  if (!Object.hasOwn(costumes,style)) throw Error("Choose an outfit from the crew.");
  if (style === "scout") return source;
  const marker = '    return group({name:"Pip"},base,';
  if (!source.includes(marker)) throw Error("Build 3D no longer has the expected helmet group.");
  const colors = style==="pirate"
    ? {"#ffb334":"#ffbe45","#eb593d":"#b72c43","#ff8242":"#ed4249","#f48028":"#ad2842"}
    : {"#ffb334":"#bd95fa","#eb593d":"#9950cd","#ff8242":"#c689ff","#f48028":"#6837a4","#68e1c5":"#90e4ff","#36bfae":"#5bc9dd"};
  for (const [from,to] of Object.entries(colors)) source=source.replaceAll(from,to);
  const draw=style==="pirate"?tricorn:ears;
  return source.replace(marker,[
    "    // Exchange the four antenna pieces. Keep the three microphone parts.",
    "    face.splice(-7,4);",
    "    ("+draw.toString()+")({face,group,extrude,mat,wire,orb,star,white,gold,deep,ink});",
    marker,
  ].join("\n"));
}

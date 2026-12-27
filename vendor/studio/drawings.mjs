// Original centerlines drawn for the editor. The timing model changes when
// these vertices appear. Neither examples nor user paths come from the pack.
export const examples = [
  ["arrow", "Callout"], ["sun", "Sunrise"], ["flower", "Wildflower"],
  ["cloud", "Storm cloud"], ["star", "Shooting star"], ["empty", "Blank page"]
];

function path(...commands) {
  const out = [commands.slice(0, 2)];
  for (let i = 2; i < commands.length; i++) {
    const q = commands[i];
    if (q.length === 2) { out.push(q); continue; }
    const [x0,y0] = out.at(-1), [x1,y1,x2,y2,x3,y3] = q;
    for (let j = 1; j <= 24; j++) {
      const t = j / 24, a = 1-t;
      out.push([a*a*a*x0 + 3*a*a*t*x1 + 3*a*t*t*x2 + t*t*t*x3,
                a*a*a*y0 + 3*a*a*t*y1 + 3*a*t*t*y2 + t*t*t*y3]);
    }
  }
  return out;
}

export function preset(id, width, height) {
  const paths = [], styles = [];
  const scale = Math.min(width,height) / 1000;
  const x0 = (width - 1000*scale)/2, y0 = (height - 1000*scale)/2;
  const ink = "#183a4a", teal = "#1c8079", red = "#d14a28", gold = "#e79026";
  function add(color, weight, points) {
    styles.push({ color, width:weight*scale });
    paths.push(points.map(([x,y]) => [x0+x*scale, y0+y*scale]));
  }
  function spark(x,y,r,c) {
    add(c,13,path(x-r,y,[x-r*.15,y,x,y-r*.15,x,y-r],[x,y-r*.15,x+r*.15,y,x+r,y],
      [x+r*.15,y,x,y+r*.15,x,y+r],[x,y+r*.15,x-r*.15,y,x-r,y]));
  }
  if (id === "arrow") {
    add("#fff5df",17,path(154,742,[482,779,747,619,625,525],[483,414,463,680,764,321]));
    add("#fff5df",17,path(627,346,[682,340,700,334,775,309],[765,358,762,407,768,453]));
    add("#ffbd43",14,path(822,286,[882,266]));
    add("#ffbd43",14,path(797,244,[825,191]));
    add("#ffbd43",14,path(750,242,[733,194]));
  } else if (id === "sun") {
    add(red,20,path(282,543,[277,265,717,239,730,542]));
    for (const [x,y,u,v] of [[228,460,132,438],[263,376,199,336],[323,305,271,232],
         [400,269,382,213],[501,249,501,147],[603,267,631,203],[690,307,757,223],
         [755,374,811,339],[790,451,870,421]]) add(gold,17,path(x,y,[u,v]));
    add(ink,19,path(109,553,[401,542,623,560,887,549]));
    add(teal,16,path(169,620,[245,577,260,672,355,622],[456,564,482,665,574,617],
      [658,575,710,660,821,605]));
    add(teal,16,path(263,692,[359,637,374,737,469,690],[554,647,616,733,724,680]));
    add(ink,16,path(388,762,[438,730,512,815,610,750]));
  } else if (id === "flower") {
    add(teal,18,path(501,432,[462,566,593,658,510,865]));
    add(teal,15,path(539,678,[316,678,246,567,199,519],[320,502,477,577,533,672]));
    add(teal,15,path(544,749,[568,653,683,573,808,573],[742,651,675,744,541,750]));
    add(ink,10,path(232,538,[313,586,419,596,521,667]));
    add(ink,10,path(547,746,[652,679,680,638,780,584]));
    add(red,19,path(431,311,[284,201,496,19,529,279],
      [548,47,853,148,573,325],[846,192,837,536,572,388],
      [825,564,486,646,527,426],[523,645,219,542,430,387],
      [178,524,184,145,431,311]));
    add(gold,19,path(422,357,[418,254,578,261,576,350],[574,465,421,451,422,357]));
    add(ink,19,path(473,329));
    add(ink,19,path(523,341));
    add(ink,19,path(490,385));
  } else if (id === "cloud") {
    add(ink,20,path(365,511,[82,564,98,318,293,347],
       [237,251,357,170,440,230],[522,56,794,143,770,328],
       [941,314,952,541,636,504]));
    add(teal,16,path(344,315,[330,256,390,253,415,280]));
    add(gold,21,path(507,412,[360,626],[487,614],[404,846],[649,536],[532,544],[600,411],[507,412]));
    for (const [x,y] of [[232,602],[330,691],[749,586],[786,685],[681,703]])
      add(teal,16,path(x,y,[x-49,y+81]));
  } else if (id === "star") {
    add(ink,19,path(621,137,[678,318],[866,319],[711,439],[766,613],
      [612,509],[459,617],[512,433],[364,319],[552,316],[621,137]));
    add(red,18,path(437,464,[285,557,215,661,135,812]));
    add(gold,16,path(397,564,[276,667,262,721,221,852]));
    add(teal,14,path(446,669,[386,697,343,768,313,859]));
    spark(230,380,65,teal);
    spark(675,755,76,red);
    spark(833,687,37,gold);
  } else if (id !== "empty") throw new RangeError("Unknown drawing");
  return {viewBox:[0,0,width,height], paths, styles};
}

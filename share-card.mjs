// A public link preview contains the shape of the graph and its step labels.
// Never render prompts, notes, field values, output media or the long URL.
const labels = {
  collisionnet:'Collision Network', effectsnet:'Effects Network', steeringnet:'Steering Network',
  artdirector:'Art Director', spellforge:'Spell Forge', livingworlds:'Living Worlds',
  text:'Text', upload:'Image input', aupload:'Audio input', vupload:'Video input', mupload:'3D input',
  'slice-3d':'Slice 3D', 'sprite-stack-render':'Sprite stack', render3d:'Render 3D', choice:'Choice',
  join:'Join', split:'Split text', compare:'Compare', llm:'Language model', image:'Image', edit:'Edit', inpaint:'Inpaint', qr:'QR code', resize:'Resize', lettering:'Lettering', mask:'Mask', composite:'Composite images', mixaudio:'Mix audio',
  vision:'Vision', decide:'Decide', tvideo:'Text to video', ivideo:'Image to video', model3d:'3D model',
  vedit:'Video edit', vframes:'Video frames', combine:'Combine videos', trimvideo:'Trim video', overlayvideo:'Overlay video', soundtrack:'Soundtrack',
  animate2d:'Animate 2D', particles:'Particle backdrop', transitionimage:'Transition image', transitionvideo:'Transition video', motiondirector:'Motion director', vlettering:'Video lettering', lipsync:'Lip sync', music:'Music', remix:'Remix audio', tts:'Speech', trim:'Trim audio',
  extractaudio:'Extract audio', transcribe:'Transcribe', cleanvoice:'Clean voice', splitsong:'Split song', videosound:'Sound for video', endpoint:'Custom endpoint', dupload:'Document input', game:'Game', draw2d:'Draw 2D', skeleton:'Skeleton', localskeleton:'Local Skeleton', moveset:'Moveset', build3d:'Build 3D', circuit:'Circuit', case:'Case', program:'Program', animated:'Animated', facerig:'Face Rig', lipsync3d:'Lip Sync 3D', voicenet:'Voice Network', trainnet:'Train Network',
};
// BEGIN PORT SYMBOLS
const portSymbols = {
  "text": "M4 8V5H20V8M12 5V20M8 20H16",
  "image": "M6 4H18Q21 4 21 7V17Q21 20 18 20H6Q3 20 3 17V7Q3 4 6 4ZM3 16L9 10L16 17M14 15L17 12L21 16M16 8H16.1",
  "video": "M6 4H18Q21 4 21 7V17Q21 20 18 20H6Q3 20 3 17V7Q3 4 6 4ZM10 8.5L15.5 12L10 15.5Z",
  "audio": "M3 10V14M7.5 6V18M12 3V21M16.5 8V16M21 10V14",
  "model3d": "M12 2L21 7V17L12 22L3 17V7ZM3 7L12 12L21 7M12 12V22",
  "game": "M8 6H16Q22 6 22 13Q22 19 19 19Q17 19 15 16H9Q7 19 5 19Q2 19 2 13Q2 6 8 6ZM8 9V13M6 11H10M15.5 10H15.6M18 12.5H18.1",
  "document": "M6 3H14L19 8V21H6ZM14 3V8H19M9 13H16M9 17H14",
  "network": "M8 6A2.5 2.5 0 1 1 3 6A2.5 2.5 0 1 1 8 6ZM8 18A2.5 2.5 0 1 1 3 18A2.5 2.5 0 1 1 8 18ZM21 12A2.5 2.5 0 1 1 16 12A2.5 2.5 0 1 1 21 12ZM8 7L16 11M8 17L16 13M5.5 8.5V15.5"
};
// END PORT SYMBOLS
const kinds = { text:'Text', image:'Image', video:'Video', audio:'Audio', model3d:'3D model', game:'Game', document:'Document', network:'Network' };
function output(port, type) {
  if (port === 'map' && type === 'livingworlds') return 'text';
  if (port === 'model') return 'model3d';
  if (port === 'sheet' || port === 'board' || port === 'schematic' || port === 'map' || port === 'cast' || /^frame\d+$/.test(port)) return 'image';
  return Object.hasOwn(kinds,port) ? port : 'text';
}

// A terminal step still has an output, even if no other step consumes it.
// Custom endpoints can change their output in fields, which previews never read.
function terminal(type, inputs) {
  if (type === 'endpoint' || !Object.hasOwn(labels,type)) return [];
  if (type === 'decide') return ['text','image'];
  if (type === 'slice-3d') return ['image','text'];
  if (type === 'sprite-stack-render' || type === 'render3d') return ['image','video'];
  if (['model3d','mupload','livingworlds'].includes(type)) return ['model3d'];
  if (type === 'game') return ['game'];
  if (['collisionnet','effectsnet','steeringnet','voicenet','trainnet'].includes(type)) return ['network'];
  if (type === 'dupload') return ['document','text'];
  if (['build3d', 'case', 'animated', 'facerig', 'skeleton', 'localskeleton', 'moveset'].includes(type)) return ['model3d'];
  if (type === 'circuit') return ['image','model3d'];
  if (type === 'lipsync3d') return inputs.has('audio') ? ['model3d','audio'] : ['model3d'];
  if (['image','upload','edit','inpaint','qr','resize','lettering','mask','composite','vframes','draw2d','spellforge'].includes(type)) return ['image'];
  if (['video','vupload','tvideo','ivideo','vedit','combine','soundtrack','trimvideo','overlayvideo','animate2d','particles','transitionimage','transitionvideo','vlettering','lipsync','videosound'].includes(type)) return ['video'];
  if (['music','aupload','remix','tts','mixaudio','trim','extractaudio','cleanvoice','splitsong'].includes(type)) return ['audio'];
  return ['text'];
}

export function cardLayout(graph) {
  // The same workflow can arrive from an editor, a builder or a file without
  // positions. Align dependencies left to right and keep parallel steps ordered.
  const steps = new Map(), wires = [];
  for (const n of Array.isArray(graph?.nodes) ? graph.nodes : []) {
    if (!n || n.id == null || n.type === 'comment' || typeof n.type !== 'string') continue;
    const key = n.type === 'decide-branch' ? 'decide' : n.type === 'audio' ? 'tts' : ['particlemorph','inktransition'].includes(n.type) ? 'transitionimage' : n.type;
    const type = Object.hasOwn(labels,key) ? labels[key] : 'Step';
    const title = typeof n.name === 'string' ? n.name.trim().replace(/\s+/g,' ') : '';
    steps.set(n.id, { title:title || type, type, key, order:Number.isFinite(n.y) ? n.y : 0,
      column:0, parents:0, next:[], inputs:new Set(), outputs:new Set() });
  }
  if (!steps.size) return null;
  for (const l of Array.isArray(graph.links) ? graph.links : []) {
    const from = steps.get(l?.from?.node), to = steps.get(l?.to?.node);
    if (!from || !to || from === to) continue;
    const kind = from.key === 'split' ? 'text' : from.key === 'splitsong' ? 'audio' : output(l.from.port,from.key);   // ports with names of their own
    from.next.push(to);
    to.parents++;
    from.outputs.add(kind);
    to.inputs.add(kind);
    wires.push({from, to, kind});
  }
  const nodes = [...steps.values()];
  for (const n of nodes) if (!n.outputs.size) n.outputs = new Set(terminal(n.key, n.inputs));
  const queue = nodes.filter(n => !n.parents), via = new Map();
  for (const node of queue) {
    for (const child of node.next) {
      if (child.column <= node.column) {
        child.column = node.column + 1;
        via.set(child,node);
      }
      if (--child.parents === 0) queue.push(child);
    }
  }
  if (queue.length !== nodes.length) return null;
  const columns = [];
  for (const n of nodes) (columns[n.column] ||= []).push(n);
  const count = columns.length, depth = Math.max(...columns.map(c => c.length));
  const gap = Math.min(100, Math.floor(290 / count));
  const width = Math.min(316, Math.floor((1080 - gap * (count-1)) / count));
  const compact = width < 80 || depth > 5;
  const height = compact ? Math.min(46,Math.floor(182 / depth)) : Math.min(count <= 4 ? 132 : 106, Math.floor(295 / depth));
  // Beyond this the diagram would just be overlapping pixels. The link
  // still opens normally, with nanolink's standard preview.
  if (width < 26 || height < 20) return null;
  const highlights = [];
  if (compact) {
    // Call out three landmarks along one real path. Prefer a media step
    // over a join or an intermediate prompt for the middle landmark.
    const path = [];
    for (let n=columns.at(-1)[0]; n; n=via.get(n)) path.unshift(n);
    const middle = path.slice(1,-1).filter(n=>[...n.outputs].some(k=>k!=='text'))
      .sort((a,b)=>Math.abs(a.column-path.length/3)-Math.abs(b.column-path.length/3))[0];
    const sample = path.length >= 3 ? path : nodes;
    highlights.push(sample[0],middle || sample[Math.floor(sample.length/2)],sample.at(-1));
  }
  const dx = Math.min(width + 190, (1080-width) / Math.max(1,count-1));
  for (const col of columns) {
    col.sort((a,b) => a.order - b.order);
    const dy = Math.min(compact ? 98 : 160, ((compact ? 205 : 314)-height) / Math.max(1,col.length-1));
    col.forEach((n,i) => {
      n.x = Math.round(600 + dx * (n.column - (count-1)/2));
      n.y = Math.round((compact ? 235 : 315) + dy * (i - (col.length-1)/2));
    });
  }
  return {nodes,wires,width,height,spacing:dx,highlights};
}

async function mark(path) {
  try {
    const img = new Image();
    img.src = new URL(path,import.meta.url);
    await img.decode();
    return img;
  } catch { return null; }
}

// Prefer the whole name. If it cannot fit, use a short description of the step.
function label(g, node, w, h, ink, muted, caption=false) {
  const maxSize = Math.min(30, Math.ceil(h*.51), Math.max(18, Math.floor(w*.145)));
  const short = node.title.split(/\s+\(|\s+[-—·]\s+|:\s+/)[0];
  const words = [caption ? short : node.title, short, node.type, node.key==='llm' ? 'LLM' : node.type.split(' ')[0], 'Step'];
  for (const text of new Set(words)) {
    if (!text || text.length > 80) continue;
    for (let size=maxSize; size>=16; size--) {
      g.font='700 '+size+'px Manrope, sans-serif';
      const step = Math.ceil(size*1.15);
      const lines = [];
      for (const word of text.split(' ')) {
        const merged = lines.at(-1)+' '+word;
        if (lines.length && g.measureText(merged).width <= w-24) lines[lines.length-1]=merged;
        else lines.push(word);
      }
      if (lines.length > 3 || step*lines.length > h-(caption?35:8) || lines.some(l=>g.measureText(l).width>w-24)) continue;
      const second = w>=180 && (caption || h>=step*lines.length+50) && text!==node.type;
      g.fillStyle=ink;
      lines.forEach((line,i)=>g.fillText(line,node.x,node.y+(i-(lines.length-1)/2)*step-(second?16:0)));
      if (second) {
        g.font='500 19px Manrope, sans-serif';
        g.fillStyle=muted;
        g.fillText(node.type,node.x,node.y+(caption ? 29 : step*lines.length/2+7));
      }
      return;
    }
  }
}

function portY(node,ports,kind,rad) {
  return node.y + ([...ports].indexOf(kind)-(ports.size-1)/2)*rad*2.5;
}

export async function drawShareCard(graph) {
  const layout = cardLayout(graph);
  if (!layout) return null;
  const {nodes,wires,width:w,height:h,highlights} = layout;
  const compact=highlights.length>0;
  const canvas = document.createElement('canvas');
  canvas.width=1200;
  canvas.height=630;
  const g=canvas.getContext('2d');
  if (!g?.roundRect) return null;
  const [logo,icon] = await Promise.all([
    mark('./brand/nanoodle-v1.0.0/assets/wordmark-gradient.svg'), mark('./icon-192.png'),
    document.fonts.load('700 28px Manrope'), document.fonts.load('22px "IBM Plex Mono"'),
  ]);
  const style = getComputedStyle(document.documentElement);
  const value = key => style.getPropertyValue('--nano-color-'+key).trim();
  const color = k => value(k+'-port') || (k==='network' ? '#df65ff' : '');
  const ink=value('ink'), muted=value('muted'), edge=value('line'), bg=value('canvas');
  const mono='22px "IBM Plex Mono", monospace';
  function dot(x,y,r,fill) {
    g.fillStyle=fill;
    g.beginPath(); g.arc(x,y,r,0,Math.PI*2); g.fill();
  }

  // Flat fills keep even a large workflow within nanolink's PNG budget.
  g.fillStyle=bg; g.fillRect(0,0,1200,630);
  g.fillStyle=edge; g.fillRect(52,103,1096,2); g.fillRect(52,525,1096,2);
  for (let x=60;x<=1140;x+=24) for (let y=123;y<=(compact?365:510);y+=24) g.fillRect(x,y,2,2);
  if (icon) {
    g.save(); g.beginPath(); g.roundRect(50,32,44,44,12); g.clip();
    g.drawImage(icon,50,32,44,44); g.restore();
  }
  g.textBaseline='middle';
  if (logo) g.drawImage(logo,122,35,219,38);
  else {
    g.fillStyle=ink; g.font='44px Righteous, sans-serif';
    g.fillText('nanoodle',122,54);
  }
  const format = (n,label) => n + ' ' + label + (n===1?'':'s');
  g.textAlign='right'; g.font=mono; g.fillStyle=muted;
  g.fillText(format(nodes.length,'step')+'  ·  '+format(wires.length,'connection'),1146,54);

  const radius = Math.min(compact ? 4 : w<125 ? 6 : 8, h/7);
  const cy=compact ? 235 : 315;
  const used = new Set();
  const tracks = [[],[]];
  g.lineWidth=w<100 ? 2.5 : 4;
  for (const {from,to,kind} of wires) {
    const a=from.x+w/2, b=to.x-w/2;
    const ay=portY(from,from.outputs,kind,radius);
    const by=portY(to,to.inputs,kind,radius);
    g.strokeStyle=color(kind);
    g.beginPath(); g.moveTo(a,ay);
    if (to.column-from.column > 1) {
      // Take a free lane above or below the intervening cards.
      const lane = t => { const i=t.findIndex(end=>end<=from.column); return i<0 ? t.length : i; };
      const top = lane(tracks[0]), bottom = lane(tracks[1]);
      const side=ay+by+(top-bottom)*75 <= 2*cy ? 0 : 1;
      const track=side ? bottom : top;
      tracks[side][track]=to.column;
      const lift=compact ? Math.min(track*5,12) : Math.min(track*9,25);
      const y = side ? (compact ? 360 : 505)-lift : (compact ? 118 : 125)+lift;
      const bend = Math.min(65,(b-a)/4,(layout.spacing-w)*.63);
      g.bezierCurveTo(a+bend,ay,a,y,a+2*bend,y);
      g.lineTo(b-2*bend,y);
      g.bezierCurveTo(b,y,b-bend,by,b,by);
    } else {
      const bend = Math.min(95,(b-a)/2);
      g.bezierCurveTo(a+bend,ay,b-bend,by,b,by);
    }
    g.stroke();
  }
  g.textAlign='center';
  for (const n of nodes) {
    g.fillStyle=value('raised'); g.strokeStyle=value('control-line'); g.lineWidth=2;
    g.beginPath(); g.roundRect(n.x-w/2,n.y-h/2,w,h,Math.min(14,h/3)); g.fill(); g.stroke();
    g.fillStyle=ink;
    const index=highlights.indexOf(n);
    if (index>=0) {
      g.fillStyle=value('accent'); g.fill();
      g.fillStyle=value('on-accent'); g.font='700 17px Manrope, sans-serif';
      g.fillText('ABC'[index],n.x,n.y);
    } else if (!compact) label(g,n,w,h,ink,muted);
    for (const [ports,x] of [[n.inputs,n.x-w/2],[n.outputs,n.x+w/2]]) {
      for (const k of ports) {
        used.add(k);
        const y=portY(n,ports,k,radius);
        dot(x,y,radius+2,bg); dot(x,y,radius,color(k));
      }
    }
  }
  highlights.forEach((n,i) => {
    const x=233+i*367;
    dot(x,402,17,value('accent'));
    g.fillStyle=value('on-accent'); g.font='700 20px Manrope, sans-serif';
    g.fillText('ABC'[i],x,402);
    label(g,{...n,x,y:470},350,96,ink,muted,true);
  });
  g.font='600 24px Manrope, sans-serif'; g.fillStyle=muted;
  if (!used.size) g.fillText('Workflow',600,577);
  else {
    const keys = Object.keys(kinds).filter(k => used.has(k));
    const spacing = Math.min(205,1080/keys.length);
    keys.forEach((k,i) => {
      const x=600+spacing*(i-(keys.length-1)/2)-g.measureText(kinds[k]).width/2;
      if (typeof Path2D === 'function') {
        g.save();
        g.translate(x-30,563);
        g.scale(1.25,1.25);
        g.lineCap=g.lineJoin='round';
        g.lineWidth=2;
        g.strokeStyle=color(k);
        g.stroke(new Path2D(portSymbols[k]));
        g.restore();
      } else dot(x-17,578,9,color(k));
      g.fillStyle=muted; g.textAlign='left';g.fillText(kinds[k],x+12,578);
    });
  }
  return canvas;
}

// Decode the exact link being shortened. The sender may have moved or
// edited nodes since it was made. Reuse the host's portable link codecs.
export async function linkPreview(longUrl,decode,gunzip) {
  const hash=new URL(longUrl).hash;
  const match=hash.match(/^#(g|j|a)=(.+)$/);
  if (!match) return null;
  const [,kind,data]=match;
  const app=kind==='a', plainApp=app && data.startsWith('u');
  const bytes=decode(plainApp ? data.slice(1) : data);
  const payload=JSON.parse(plainApp || kind==='j' ? new TextDecoder().decode(bytes) : await gunzip(bytes));
  const card=await drawShareCard(app ? payload?.graph : payload);
  if (!card) return null;
  const b64=card.toDataURL('image/png').split(',')[1];
  // Stay below nanolink's 200 KiB decoded limit.
  return b64 && b64.length*0.75 <= 190*1024 ? b64 : null;
}

// Local snapshot of the versioned kit. Never turn a workflow field into SVG markup.
import { readFileSync } from 'node:fs';

const file = new URL('../../brand/nanoodle-v1.2.0/icons.json', import.meta.url);
const kit = JSON.parse(readFileSync(file, 'utf8'));
// Drawn for this site and not in the kit yet. Take them out when a kit release has them.
const GAME = 'M8 6H16Q22 6 22 13Q22 19 19 19Q17 19 15 16H9Q7 19 5 19Q2 19 2 13Q2 6 8 6ZM8 9V13M6 11H10M15.5 10H15.6M18 12.5H18.1';
const DOCUMENT = 'M6 3H14L19 8V21H6ZM14 3V8H19M9 13H16M9 17H14';
const NETWORK = 'M8 6A2.5 2.5 0 1 1 3 6A2.5 2.5 0 1 1 8 6ZM8 18A2.5 2.5 0 1 1 3 18A2.5 2.5 0 1 1 8 18ZM21 12A2.5 2.5 0 1 1 16 12A2.5 2.5 0 1 1 21 12ZM8 7L16 11M8 17L16 13M5.5 8.5V15.5';
export const siteTypes = { game: GAME, document: DOCUMENT, network: NETWORK };
export const types = { ...kit.types, ...siteTypes };
export const nodes = { ...kit.nodes, game: { label: 'Game', kind: 'game', path: GAME },
  dupload: { label: 'Document input', kind: 'document', path: DOCUMENT },
  splitsong: { label: 'Split song', kind: 'audio', path: 'M3 9V15M6 6V18M9 12H21M9 12C14 12 12 5 17 5H21M9 12C14 12 12 19 17 19H21' },
  videosound: { label: 'Sound for video', kind: 'video', path: 'M2 6H13V18H2ZM6 9.5L10 12L6 14.5ZM16 10V14M19 7V17M22 10V14' },
  overlayvideo: { label: 'Overlay video', kind: 'video', path: 'M3 5H21V19H3ZM12 11H18V16H12Z' },
  compare: { label: 'Compare', kind: 'text', path: 'M6 3L18 9L6 15M6 20H18' },
  split: { label: 'Split text', kind: 'text', path: 'M3 12H9C15 12 12 5 18 5H21M9 12C15 12 12 19 18 19H21M18 2L21 5L18 8M18 16L21 19L18 22' },
  particles: { label: 'Particle backdrop', kind: 'video', path: 'M10 5Q11 12 18 13Q11 14 10 21Q9 14 2 13Q9 12 10 5ZM18 2V8M15 5H21M19 17V21M17 19H21' },
  transitionimage: { label: 'Transition image', kind: 'video', path: 'M3 5H12V19H3ZM3 15L6 12L9 15L12 11M7 9H7.2M16 5H20V9M16 19H20V15M14 12H21M18 9L21 12L18 15' },
  transitionvideo: { label: 'Transition video', kind: 'video', path: 'M3 5H21V19H3ZM16 5L8 19M6 9L9 11L6 13ZM18 11L15 13L18 15Z' },
  animate2d: { label: 'Animate 2D', kind: 'video', path: 'M3 5H21V19H3ZM6 13Q10 6 14 12Q17 15 19 11M15 10L19 11L18 15' },
  motiondirector: { label: 'Motion director', kind: 'text', path: 'M4 17L10 7L20 13M2 15H6V19H2ZM8 5H12V9H8ZM18 11H22V15H18Z' },
  draw2d: { label: 'Draw 2D', kind: 'image', path: 'M4 20L5 15L15 5Q17 3 19 5Q21 7 19 9L9 19ZM13 7L17 11M3 4H9M3 8H7M14 20H21' },
  skeleton: { label: 'Skeleton', kind: 'model3d', path: 'M15 4.5A3 3 0 1 1 9 4.5A3 3 0 1 1 15 4.5ZM12 8V15M3 13L6 9L12 10L18 9L21 13M6 22L8 17L12 15L16 17L18 22M10 12H14' },
  localskeleton: { label: 'Local Skeleton', kind: 'model3d', path: 'M16 5A3 3 0 1 1 10 5A3 3 0 1 1 16 5ZM13 8V15M6 13L9 10H17L20 13M8 22L10 17L13 15L16 17L18 22M3 7V3H7M3 17V21H6' },
  moveset: { label: 'Moveset', kind: 'model3d', path: 'M18 4A2 2 0 1 1 14 4A2 2 0 1 1 18 4ZM6 10L10 7L14 8L18 13L21 12M14 8L10 14L16 16L18 21M10 14L7 19H2M2 5H7M1 13H5' },
  build3d: { label: 'Build 3D', kind: 'model3d', path: 'M9 5L16 9V17L9 21L2 17V9ZM2 9L9 13L16 9M9 13V21M19 2V8M16 5H22' },
  collisionnet: { label: 'Collision Network', kind: 'network', path: 'M10 12A4 4 0 1 1 2 12A4 4 0 1 1 10 12ZM22 12A4 4 0 1 1 14 12A4 4 0 1 1 22 12ZM12 7V3M8 6L6 4M16 6L18 4M12 17V21' },
  effectsnet: { label: 'Effects Network', kind: 'network', path: 'M12 8V2M12 16V22M8 12H3M16 12H21M9 9L5 5M15 15L18 18M15 9L17 7M9 15L6 18M20 3V4M3 20V21' },
  steeringnet: { label: 'Steering Network', kind: 'network', path: 'M2 18Q12 9 15 17Q17 21 10 21Q3 21 6 13Q8 8 15 8M14 5L22 7L15 12Z' },
  spellforge: { label: 'Spell Forge', kind: 'image', path: 'M15 2L17 7L22 9L17 11L15 16L13 11L8 9L13 7ZM10 13L3 20L5 22L12 15M4 3V7M2 5H6M18 19H22M20 17V21' },
  livingworlds: { label: 'Living Worlds', kind: 'model3d', path: 'M2 14L9 4L14 11L17 7L22 14L12 19ZM6 9L9 10L11 8M2 17L12 22L22 17' },
  artdirector: { label: 'Art Director', kind: 'text', path: 'M21 10Q20 3 12 3Q3 3 3 12Q3 20 11 21Q15 21 13 17Q12 14 16 14Q21 15 21 10ZM7 12V13M9 8V9M14 7V8M17 10V11' },
  circuit: { label: 'Circuit', kind: 'image', path: 'M4 4H20V20H4ZM9 9H15V15H9ZM12 4V9M4 12H9M15 12H18V16M12 15V20' },
  case: { label: 'Case', kind: 'model3d', path: 'M12 3L21 7V16L12 21L3 16V7ZM3 7L12 11L21 7M12 11V21M15.5 15.5L18 14.2' },
  program: { label: 'Program', kind: 'text', path: 'M4 4H20V20H4ZM8 9L11 12L8 15M13 15H16' },
  facerig: { label: 'Face Rig', kind: 'model3d', path: 'M4 8V4H8M16 4H20V8M4 16V20H8M16 20H20V16M8 9V11M16 9V11M8 14Q12 18 16 14' },
  trainnet: { label: 'Train Network', kind: 'network', path: 'M4 7A2 2 0 1 1 4 7.01M4 17A2 2 0 1 1 4 17.01M12 12A2 2 0 1 1 12 12.01M5.5 8L10.5 11M5.5 16L10.5 13M14 12H17M19 6L20 9.5L23 11L20 12.5L19 16L18 12.5L15.5 11L18 9.5Z' },
  voicenet: { label: 'Voice Network', kind: 'network', path: 'M3 10V14M7 6V18M11 3V21M15 7V17M19 9V15M23 11V13' },
  lipsync3d: { label: 'Lip Sync 3D', kind: 'model3d', path: 'M2 11Q6 7 9 9Q12 7 16 11Q10 20 2 11ZM2 11Q9 13 16 11M18 8Q21 11 18 14M21 5Q25 11 21 17' },
  animated: { label: 'Animated', kind: 'model3d', path: 'M14 3L22 7.5V16.5L14 21L6 16.5V7.5ZM6 7.5L14 12L22 7.5M14 12V21M1 9H3M2 12H4M1 15H3' } };
export const { actions } = kit;
const allowed = ['text', 'image', 'video', 'audio', 'model3d', 'game', 'document', 'network'];
if (Object.keys(types).sort().join() !== [...allowed].sort().join()) throw Error('Unknown port palette');
for (const [key,node] of Object.entries(nodes)) {
  if (!/^[a-z][a-z0-9-]*$/.test(key) || ![...allowed, 'note'].includes(node.kind)) throw Error(key);
}
for (const path of [...Object.values(types), ...Object.values(actions), ...Object.values(nodes).map(node => node.path)]) {
  if (typeof path !== 'string' || !/^M[MLHVQCZA.0-9 ,\-]+$/i.test(path)) throw Error('Invalid symbol path');
}

// The lazy preview renderer can use Path2D without fetching assets or
// depending on SVG definitions in the host page.
export function syncPreviewSymbols(source) {
  const block = /(\/\/ BEGIN PORT SYMBOLS\n)[\s\S]*?(\/\/ END PORT SYMBOLS)/;
  if (!block.test(source)) throw Error('Missing preview symbol block');
  return source.replace(block, `$1const portSymbols = ${JSON.stringify(types, null, 2)};\n$2`);
}

// Each surface brings its own copy offline. The editor reuses a single path
// definition across every node. Exported apps must also work inside arbitrary
// user templates, so the standalone runtime carries the actual path table.
export function syncStepSymbols(html) {
  let result;
  if (html.includes('<!-- BEGIN STEP SYMBOLS -->')) {
    const defs = Object.entries(nodes).map(([name,{kind,path}]) =>
      `  <path id="step-drawing-${name}" data-kind="${kind}" d="${path}"/>`
    ).join('\n');
    const block = /(<!-- BEGIN STEP SYMBOLS -->\n)[\s\S]*?(<!-- END STEP SYMBOLS -->)/;
    if (!block.test(html)) throw Error('Incomplete editor symbol block');
    result = html.replace(block, `$1<svg width="0" height="0" aria-hidden="true" style="position:absolute"><defs>\n${defs}\n</defs></svg>\n$2`);
  } else {
    const drawings = Object.entries(nodes).map(([name,{kind,path}]) =>
      `  "${name}":["${kind}","${path}"],`
    ).join('\n');
    const block = /(\/\/ BEGIN STEP SYMBOLS\n)[\s\S]*?(\/\/ END STEP SYMBOLS)/;
    if (!block.test(html)) throw Error('Missing player symbol block');
    result = html.replace(block, `$1const STEP_SYMBOLS = {\n${drawings}\n};\n$2`);
  }
  return result.replace(/<svg data-action-symbol="([a-z-]+)"[^>]*>[\s\S]*?<\/svg>/g, (_,name) => {
    if (!Object.hasOwn(actions,name)) throw Error('Unknown toolbar icon ' + name);
    return `<svg data-action-symbol="${name}" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false" aria-hidden="true"><path d="${actions[name]}"/></svg>`;
  });
}

// Recovery deliberately blocks external requests. Exports must remain
// portable too. Embed the same small vector in both standalone files.
export function syncConnector(html) {
  const master = readFileSync(new URL('connector.svg',file),'utf8').trim();
  const marker = /<svg data-nano-connector="(\d+)"[^>]*>[\s\S]*?<\/svg>/;
  if (!marker.test(html) || !master.startsWith('<svg ') || /[`$'\\]|<script|<foreignObject|href=/i.test(master)) {
    throw Error('Invalid inline connector');
  }
  return html.replace(marker,(_,size)=>master
    .replace('<svg ',`<svg data-nano-connector="${size}" aria-hidden="true" focusable="false" `)
    .replace('width="512" height="512"',`width="${size}" height="${size}"`)
    .replaceAll('id="','id="nanoodle-').replaceAll('url(#','url(#nanoodle-'));
}

// The recovery page and standalone activities cannot fetch the display font.
// Embed the published outlines and keep their gradient ID local to the logo.
export function inlineWordmark() {
  const svg = readFileSync(new URL('../nanoodle-v1.0.0/assets/wordmark-gradient.svg', file), 'utf8').trim();
  if (!svg.startsWith('<svg ') || /<script|<foreignObject|href=/i.test(svg)) throw Error('Invalid wordmark');
  return svg.replace('<svg ', '<svg data-nano-wordmark="" width="96" height="17" ')
    .replaceAll('id="', 'id="nanoodle-').replaceAll('url(#', 'url(#nanoodle-');
}

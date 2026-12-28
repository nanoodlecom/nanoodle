// Existing links to retired results and their saved variations still work.
const archived = new Map(Array.from(document.querySelectorAll('a.archive-link'), link => [link.id, link.getAttribute('href')]));

// A shared link can target a sample, a collapsed alternate run, or the index.
function revealFragment() {
  let id;
  try {
    id = decodeURIComponent(location.hash.slice(1));
  } catch {
    return;
  }
  if (archived.has(id)) {
    location.replace(archived.get(id));
    return;
  }
  const target = document.getElementById(id);
  if (!target) return;
  const sample = target.closest('.sample');
  if (sample) sample.hidden = false;
  for (let element = target; element; element = element.parentElement) {
    if (element instanceof HTMLDetailsElement) element.open = true;
  }
  if (target.matches('.sample, #workflow-index')) target.focus({ preventScroll: true });
  target.scrollIntoView();
}

addEventListener('hashchange', revealFragment);
// Wait for the restored filters to determine the directory height.
addEventListener('DOMContentLoaded', revealFragment);

// Bundle the four saved PNGs on demand. The SVG is self-contained, so
// changing layer order or moving the file won't break the image links.
const layerButton = document.getElementById('download-layers');
const layerStatus = document.getElementById('layer-status');
layerButton.hidden = layerStatus.hidden = false;
layerButton.addEventListener('click', async () => {
  layerButton.disabled = true;
  layerStatus.textContent = 'Preparing four layers…';
  try {
    const dir = 'photo-to-editable-layers/';
    const files = ['base-plate', 'layer-background', 'layer-bust', 'layer-pedestal'];
    const layers = await (await fetch(dir + 'layers.json')).json();
    const images = await Promise.all(files.map(async (name, index) => {
      const box = layers.find(layer => layer.z_index === index).bounding_box;
      const [x, y, right, bottom] = box ? box.absolute : [0, 0, 720, 1440];
      if (![x, y, right, bottom].every(Number.isInteger)) throw Error('Invalid layer box');
      const response = await fetch(dir + name + '.png');
      if (!response.ok) throw Error('Missing layer');
      const data = new Uint8Array(await response.arrayBuffer());
      if (new DataView(data.buffer).getUint32(0) !== 0x89504e47) throw Error('Invalid layer');
      const src = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = reject;
        reader.readAsDataURL(new Blob([data], { type: 'image/png' }));
      });
      return `<g id="${name}" inkscape:groupmode="layer" inkscape:label="${name.replace('layer-', '')}"><image x="${x}" y="${y}" width="${right-x}" height="${bottom-y}" preserveAspectRatio="none" xlink:href="${src}"/></g>`;
    }));
    const file = new Blob([
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="720" height="1440" viewBox="0 0 720 1440"><title>Statue layers</title>',
      ...images, '</svg>',
    ], { type: 'image/svg+xml' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = 'statue-layers.svg';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    layerStatus.textContent = 'Open the SVG in Inkscape to move the four PNG layers.';
  } catch {
    layerStatus.textContent = 'Could not assemble the file. Retry or download the four PNGs below and use Layer positions.';
  } finally {
    layerButton.disabled = false;
  }
});

// Keep games inert while browsing. Opening transcripts or searching the page
// shouldn't start a game in the background, even if a browser ignores lazy loading.
for (const game of document.querySelectorAll('.playable')) {
  const button = game.querySelector('button');
  const poster = game.querySelector('img');
  const template = game.querySelector('template');
  button.hidden = false;
  button.addEventListener('click', () => {
    const active = game.querySelector('iframe');
    if (active) {
      active.remove();
      poster.hidden = false;
      button.textContent = 'Play the game';
      return;
    }
    if (game.hasAttribute('data-requires-webgl')) {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) {
        button.hidden = true;
        game.querySelector('[role="status"]').textContent = 'This game needs WebGL 2. You can still preview the animations and download both models.';
        return;
      }
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    for (const playing of document.querySelectorAll('.playable iframe')) {
      playing.parentElement.querySelector('button').click();
    }
    poster.hidden = true;
    button.textContent = 'Stop game';
    button.before(template.content.cloneNode(true));
    game.querySelector('iframe').focus();
  });
}

// Downloads and raw asset links stay usable without JavaScript. Stop animated
// GIF previews for people who have asked for reduced motion in their OS.
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
for (const preview of document.querySelectorAll('img[data-animated-src]')) {
  function updatePreview() {
    preview.src = reduceMotion.matches ? preview.dataset.stillSrc : preview.dataset.animatedSrc;
  }
  updatePreview();
  reduceMotion.addEventListener('change', updatePreview);
}

import { base64, template } from './files.js';

const byId = id => document.getElementById(id);
const stage = byId('game'), loading = byId('loading'), full = byId('full');
const save = byId('save'), restart = byId('restart');
function showGraph() {
  if (location.hash === '#edit') byId('edit').open = true;
}
showGraph();
window.addEventListener('hashchange', showGraph);

async function mount() {
  if (!document.createElement('canvas').getContext('webgl2')) {
    throw Error('Playing Moon Scout requires WebGL 2.');
  }
  const [game, audio, model] = await Promise.all([
    template(), base64('/examples/face/pip.wav'), base64('/examples/face/pip-guided.glb')
  ]);
  // The game gets only the two finished files. Its sandbox has no site access.
  // The five-step replay puts the source inside a trimmed HTML fence.
  const html = game.trim().replace('[MoonScoutVoice]', () => 'data:audio/wav;base64,' + audio)
    .replace('[MoonScoutModel]', () => 'data:model/gltf-binary;base64,' + model);
  const frame = document.createElement('iframe');
  frame.title = 'Moon Scout. Press Enter to start. Use the arrow keys and Space to scan a moon.';
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.setAttribute('allow', 'autoplay; fullscreen');
  frame.addEventListener('load', () => {
    loading.remove();
    restart.hidden = save.hidden = false;
    full.hidden = !document.fullscreenEnabled;
  });
  frame.srcdoc = html;
  stage.append(frame);
  save.href = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  restart.onclick = () => {
    frame.srcdoc = html;
    frame.focus();
  };
  full.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await frame.requestFullscreen();
      frame.focus();
    } catch {
      full.hidden = true;
    }
  };
  // Switching to the film should never overlap its sound with the radio.
  document.querySelector('video').addEventListener('play', () => {
    stage.replaceChildren();
    stage.append(frame);
  });
}
mount().catch(error => {
  byId('signal').textContent = error.message;
  byId('fallback').hidden = false;
});

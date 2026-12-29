import { base64, load, template } from './files.js';

const byId = id => document.getElementById(id);
const stage = byId('game'), loading = byId('loading'), full = byId('full');
const save = byId('save'), restart = byId('restart');
function showGraph() {
  if (location.hash === '#edit') byId('edit').open = true;
}
showGraph();
window.addEventListener('hashchange', showGraph);

// Workers may send the entire film for a Range request. Chromium then
// reports a zero-length seekable range. Give it a local, seekable file.
// The native source still works without JS or if the fetch fails.
const film = document.querySelector('video');
async function prepareFilm() {
  try {
    const file = await (await load(film.querySelector('source').src)).blob();
    if (film.paused && !film.played.length && !film.currentTime) {
      film.src = URL.createObjectURL(file);
    }
  } catch { /* retain the original MP4 */ }
}
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    if (!entries.some(entry => entry.isIntersecting)) return;
    observer.disconnect();
    prepareFilm();
  }, { rootMargin: '700px' });
  observer.observe(film);
} else prepareFilm();

async function mount() {
  if (!document.createElement('canvas').getContext('webgl2')) {
    throw Error('Playing Moon Scout requires WebGL 2.');
  }
  const [game, audio, model] = await Promise.all([
    template(true), base64('/examples/face/captain.wav'), base64('/examples/face/captain-speech.glb')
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
  let active = false;
  const focusGame = () => { active = true; film.pause(); };
  frame.addEventListener('focus', focusGame);
  window.addEventListener('blur', () => {
    requestAnimationFrame(() => { if (document.activeElement === frame) focusGame(); });
  });
  film.addEventListener('play', () => {
    if (active) frame.srcdoc = html;
    active = false;
  });
}
mount().catch(error => {
  byId('signal').textContent = error.message;
  byId('fallback').hidden = false;
});

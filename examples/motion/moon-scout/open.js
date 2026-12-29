// Populate the same inputs as the downloadable tools, without inlining
// copies of the GLBs, speech recordings or the complete editor engine.
import { base64, template } from './files.js';

const byId = id => document.getElementById(id);
const studio = Boolean(byId('inputs'));
const input = byId(studio ? 'inputs' : 'input');
const data = JSON.parse(input.textContent);
try {
  if (studio) {
    [data.game, data.glb, data.wav, data.toast.glb, data.toast.wav] = await Promise.all([
      template(), base64('/examples/face/pip.glb'), base64('/examples/face/pip.wav'),
      base64('/examples/motion/toast-flip/kickflip.glb'), base64('/examples/face/toast.wav')
    ]);
    input.textContent = JSON.stringify(data);
    await import('./studio/controls.js');
    byId('files').inert = false;
  } else {
    const [captain,pip] = await Promise.all([
      base64('/examples/face/captain.wav'),base64('/examples/face/pip.wav')
    ]);
    data.voices = {captain,pip};
    input.textContent = JSON.stringify(data);
    if (!window.NanoodleEngine || !window.NoodlePatchling) throw Error('Reload to try again.');
    await import('./workflow/replay.js');
    byId('notice').textContent = 'Ready to run locally';
    byId('go').disabled = false;
  }
} catch (error) {
  byId(studio ? 'status' : 'notice').textContent = 'Couldn’t load the example. Refresh to try again.';
  console.warn(error);
}

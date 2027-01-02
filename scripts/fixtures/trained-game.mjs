// A reviewed pair of writer replies for a Train Network → Game wire.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const fire = readFileSync(new URL('small-training.js', import.meta.url), 'utf8');
const page = readFileSync(new URL('small-game.html', import.meta.url), 'utf8');
const draw = 'function draw() { world();';
assert(page.includes(draw));
const burning = page.replace(draw, 'const fire = kitNetwork.trained.make({ seed: 3, height: .8 });\n' +
  draw + ' x.drawImage(fire.picture(t % 1), 300, 150, 60, 60);');

export const examplesReply = '```js\n' + fire + '\n```';
export const gameReply = '```html\n' + burning + '\n```';

export function checkTrainedBrief(request) {
  for (const words of ['kitNetwork.trained', 'Camp fire', 'embers to a tall blaze', 'make({ seed']) {
    assert(request.includes(words), 'the Game model is told: ' + words);
  }
  assert(!request.includes('"weights"') && request.length < 90000, 'the Game model gets a short guide');
}

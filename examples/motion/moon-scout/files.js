// The same public assets serve the game, editor, workflow replay and studio.
export async function load(url) {
  const r = await fetch(url, { credentials: 'omit', redirect: 'error' });
  if (!r.ok) throw Error('Cannot read ' + url);
  return r;
}

export async function base64(url) {
  const bytes = new Uint8Array(await (await load(url)).arrayBuffer());
  if (bytes.toBase64) return bytes.toBase64();
  let bits = '';
  for (let i = 0; i < bytes.length; i += 32768) {
    bits += String.fromCharCode(...bytes.subarray(i, i + 32768));
  }
  return btoa(bits);
}

// The instant game uses the same public face information as the Game node.
// The studio can load a different model or voice, so it must never inherit it.
export function gameFor(data, pirate) {
  return pirate
    ? data.game.replace(/const captions=.*?;\n/, () => 'const captions=' + JSON.stringify(data.captain) + ';\n')
    : data.game.replace(/<script id="nanoodle-info">.*?<\/script>/, '');
}

export async function template(pirate = false) {
  const data = await (await load(new URL('game.json', import.meta.url))).json();
  return gameFor(data, pirate);
}

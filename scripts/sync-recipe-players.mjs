#!/usr/bin/env node
// Verify the reviewed examples byte-for-byte before adding Nanoodle's
// static navigation and theme. See adaptImageReader for the two exceptions. Run with
// --source ../awesome-noodles/evidence to import, or --check to verify offline.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { brandPlayer, originalPlayer } from './lib/recipe-brand.mjs';

const directory = fileURLToPath(new URL('../examples/library/play/', import.meta.url));
const sha = buf => createHash('sha256').update(buf).digest('hex');

// Each source hash is a manual approval of this player or its adjacent asset.
// To change one, review its code and local dependencies before changing the pin.
const approved = {
  'knight-check': {
    'play.html': '24974af66b9d2508e5a41f74396edc36331d16003ee80ebcd9b43b48fd988989',
  },
  'float-check': {
    'ferry.html': 'be41f39662281d322937c7091d96661276949124d9c8fb0d1dc9d9d7aae7a84a',
  },
  'contour-check': {
    'play.html': '1010eb6d9750de58d7d1b822c66cce81b270feac366e4a33eb4d26f20236732b',
  },
  'clock-check': {
    'practice.html': '243ae77d731b4c9ab10a066475c3afcbc50054da1d4e0eff57f1970e845317cc',
  },
  'read-my-lips': {
    'play.html': 'f034f740e7c5189b9bfca3ca39cb75f2f7c8ccf0e342dfb30d4cca889628fbb1',
  },
  'morse-check': {
    'player.html': 'b6b7bc62593f0a556681aa6b90a762bc89b2a3f8bafdc43657bdc4fa2f1e43a9',
  },
  'lens-check': {
    'play.html': '4d2aa940b5b66077897cf84a21f2f2771c66bd363bdae2a9fdc490e957e1f589',
    'round-1-1.jpg': '10ef561e55677eb2ede2bb95d4fa379fe3fbbdc4e67b35c1bb17d4fd210e83b6',
    'round-1-2.jpg': 'ea053cc50b5fc0cf92c4c79e68811f2ad9869ba899888ae21911054c6a877013',
    'round-1-3.jpg': '6fa85a8450cd86b76e5ba523ff1df417495ea3b83f913c418ef20950d2bf28ec',
    'round-2-1.jpg': 'd91cad78458f2e658dc29cc869c90f4c506ab607e884bb4b5697f5481ae55204',
    'round-2-2.jpg': '5ea67a20ff7047dfdc13f8c9192a6fe43bf3d953cda1bf215f590826a674329f',
    'round-2-3.jpg': '99b1836086f3268501ac9f939370f6087f0010e9abed140aed2be498a90796ab',
    'round-3-1.jpg': '32992a2f5d0b40f9041f31b0e02ac96960123bca11fc199b0b6589ba2e4647a4',
    'round-3-2.jpg': '8076a15bc45f43699a2bf23f454699c5d32c99aa32bef28017a82e39e09e0e2a',
    'round-3-3.jpg': '34432f8a90a03e8d462c4317647b58db76933dc1b07641d0b58031a5adf4ec85',
  },
  'kanizsa-check': {
    'turn.html': 'a7cdb1cba18b2102d1225ab661ef2543a19f82d3a1eddbb7520255d0349a46c0',
    'night.webp': 'd59a6dda80a55510598fa6a174cca9d0d805b704ff56bf32f98550ce7d540858',
    'small-orange.webp': 'a4ca31cf8d4fd0eb14ea08caa5f5712cddc167e902361d3bf1543a14e3871764',
    'fern.webp': '6efe780e5934592df0b50f8924dfbe40731278d005fba39fb2ff061e1e7256a0',
  },
  'life-check': {
    'player.html': '1455534e7f09bc2eb4f81acaa3cce0acb600e1d7d754b301d1be5afad3b33396',
  },
  'caption-the-clip': {
    'preview.html': 'de0822b73711bab015ae7e6c3b94010b108f3050d70cccb4f0178a2a5799d678',
  },
  'reframe-the-clip': {
    'preview.html': 'bb5dec1bc55e4bc3f507b95ac45b6e3037ec70d30cb4db20cafed5c69ed25d20',
    'cable.mp4': 'e772b23e8b759d7afbc8ce9677c0bdebcd1a09e48a020d1d0fc346c16ec59985',
  },
};

export const playerSlugs = Object.freeze(Object.keys(approved));

// The site allows locally read data: images, but only allows blob: for media.
// These are the two reviewed adaptations. The evidence copies use blob: images.
const hosted = {
  'kanizsa-check': '70941218d8ff3a57cfaa31a559d8aad6af078439c85a347f560adeafec36557c',
  'lens-check': 'c96a03aeb425d3609911bae5bb5f11bce7c65767292b2a4b99522537a3f6dbfc',
};
function adaptImageReader(slug, bytes) {
  let html = bytes.toString().replace("img-src 'self' blob:", "img-src 'self' data:")
    .replace('<script>', `<script>
  // Read the selected PNG, JPEG or WebP under the site's image policy.
  function localImage(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reader.onabort = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
  }`);
  if (slug === 'kanizsa-check') {
    html = html.replace('  let local;\n', '')
      .replace(`    const src = file ? URL.createObjectURL(file) : sample.dataset.file;
    const check = new Image();
    check.src = src;
    try {`, `    try {
      const src = file ? await localImage(file) : sample.dataset.file;
      const check = new Image();
      check.src = src;`)
      .replace('      if (local) URL.revokeObjectURL(local);\n      local = file ? src : undefined;\n', '')
      .replace('    } finally {\n      if (file && src !== local) URL.revokeObjectURL(src);\n', '');
  } else {
    html = html.replace('    if (cards !== samples && next !== cards) cards.flat().forEach(url => URL.revokeObjectURL(url));\n', '')
      .replace('    const urls = files.map(f => URL.createObjectURL(f));\n    try {',
        '    try {\n      const urls = await Promise.all(files.map(localImage));')
      .replace('    } finally {\n      if (cards[0] !== urls) urls.forEach(url => URL.revokeObjectURL(url));\n', '');
  }
  assert.doesNotMatch(html, /ObjectURL|blob:/);
  return Buffer.from(html);
}

// These illustrations and labels are authored here. No user or model output
// is interpolated into the HTML.
const groups = [
  ['solve', 'Solve a puzzle', [
    ['knight-check', 'Night Mail', 'Jump over pines and deliver the letter in as few knight moves as you can.',
      `<path fill="#96a0fc" d="M15 66h18v18H15zm18-18h18v18H33zm18 18h18v18H51zm18-18h18v18H69z" opacity=".42"/>
      <path d="M24 74V38H53" stroke="#efedff" stroke-width="3" stroke-dasharray="4 4" fill="none"/>
      <path d="M50 20h36v26H50z" fill="#ffaf9b"/><path d="m50 20 18 14 18-14" fill="none" stroke="#722c55" stroke-width="3"/>
      <circle cx="24" cy="74" r="6" fill="#faf6cb"/>`],
    ['float-check', 'Midnight ferry', 'Choose three crates that bring the ferry exactly to the gate mark.',
      `<circle cx="70" cy="23" r="12" fill="#fff2ae"/><path fill="#ffa869" d="M24 39h16v16H24zm19 0h16v16H43zm0-19h16v16H43z"/>
      <path fill="#fff2cf" d="M12 58h77L75 73H24z"/><path d="M12 79q8-7 16 0t16 0t16 0t16 0t16 0" fill="none" stroke="#68def1" stroke-width="4"/>`],
    ['contour-check', 'Twin Tides', 'Pick two islands in order. Grab the most gold before the water rises.',
      `<path fill="#d8de9b" d="M14 36Q17 9 44 15T62 52Q54 65 31 60T14 36M56 69Q57 52 73 47T89 65Q77 94 60 83Z"/>
      <path fill="#60b999" d="M20 36Q23 16 43 21T55 50Q47 59 32 54T20 36M63 69Q64 57 75 54T82 65Q72 85 65 78Z"/>
      <path fill="#266d74" d="M29 35Q37 17 48 34T36 46Q29 45 29 35"/>
      <path d="M32 32l12 12m0-12L32 44" stroke="#ffde79" stroke-width="4"/>`],
  ]],
  ['clues', 'Read the clues', [
    ['read-my-lips', 'Read my lips', 'Watch four silent beats. Match each mouth shape and try to beat the saved model score.',
      `<circle cx="50" cy="50" r="39" fill="#ddd4ff"/><rect x="18" y="21" width="64" height="55" rx="24" fill="#212040"/>
      <path d="M31 37q4-6 8-6" stroke="#aba8fc" stroke-width="4" stroke-linecap="round"/>
      <g fill="#fff7d6"><circle cx="39" cy="46" r="3"/><circle cx="61" cy="46" r="3"/></g>
      <ellipse cx="50" cy="60" rx="6" ry="8" stroke="#ff93bb" stroke-width="5" fill="none"/>`],
    ['morse-check', 'Lantern Post', 'Read a flashing Morse message, then tap the dots and dashes back.',
      `<g fill="#ffd776"><circle cx="50" cy="48" r="31" opacity=".14"/><rect x="35" y="30" width="30" height="34" rx="5"/></g>
      <path d="M43 25v-6a7 7 0 1 1 14 0v6M32 26h36M32 67h36" fill="none" stroke="#ffb87d" stroke-width="5"/>
      <path d="M49 58q-11-4 1-21 12 17-1 21" fill="#fff6dc"/>
      <path d="M26 82h1m10 0h20m10 0h1m9 0h1" stroke="#ffe194" stroke-linecap="round" stroke-width="6"/>`],
    ['lens-check', 'Under the lens', 'Guess the object from a tiny detail. Spend a point for a wider view.',
      `<path d="m61 60 22 22" stroke="#ffba87" stroke-width="13" stroke-linecap="round"/>
      <circle cx="41" cy="41" r="26" fill="#a94759" stroke="#ffe1b1" stroke-width="6"/>
      <path d="m23 47 36-14m-29 25 30-12" stroke="#ffd2ad" stroke-width="4" stroke-linecap="round" stroke-dasharray="5 6"/>`],
  ]],
  ['experiment', 'Change one thing', [
    ['kanizsa-check', 'The missing square', 'Turn one disk at a time. When does the white square disappear?',
      `<rect x="12" y="12" width="76" height="76" rx="12" fill="#fffaee"/>
      <path d="M32 32v14a14 14 0 1 1 14-14zm36 0H54a14 14 0 1 1 14 14zm0 36V54a14 14 0 1 1-14 14zm-36 0h14a14 14 0 1 1-14-14z" fill="#293456"/>`],
    ['life-check', 'Fireflies', 'Plant a few cells in Conway’s Game of Life. Step forward or rewind to see what survives.',
      `<path d="M18 18h64v64H18zM18 34h64M18 50h64M18 66h64M34 18v64M50 18v64M66 18v64" stroke="#417465" fill="none"/>
      <path fill="#e9f89b" d="M36 20h12v12H36zm16 16h12v12H52zM20 52h12v12H20zm16 0h12v12H36zm16 0h12v12H52z"/>`],
    ['clock-check', 'Catch the train', 'Read both clocks and count the walk to the station. Will you make it in time?',
      `<circle cx="50" cy="50" r="36" fill="#fff1cb" stroke="#ffa47f" stroke-width="5"/>
      <path d="M50 19v7m31 24h-7M50 81v-7M19 50h7" stroke="#ab635e" stroke-width="4"/>
      <path d="M50 29v21l17 10" stroke="#39334a" stroke-width="5" stroke-linecap="round" fill="none"/><circle cx="50" cy="50" r="4" fill="#e05547"/>`],
  ]],
  ['edit', 'Edit a clip', [
    ['caption-the-clip', 'Subtitle preview', 'Adjust a caption, check its timing and save a subtitle file.',
      `<rect x="9" y="21" width="82" height="58" rx="7" fill="#978ee1"/><path d="m43 30 18 11-18 11z" fill="#fff0e4"/>
      <rect x="18" y="56" width="64" height="18" rx="3" fill="#2a2347"/><path d="M24 65h20m6 0h26" stroke="#fff0e4" stroke-width="4"/>`],
    ['reframe-the-clip', 'Vertical crop preview', 'Follow a cable car in a phone-sized frame. Compare your crop with a fixed one.',
      `<rect x="6" y="23" width="88" height="54" rx="5" fill="#6eaaba"/><path d="M6 65 27 48l23 19 24-22 20 18v14H6z" fill="#375577"/>
      <path d="M6 40 94 25M44 34v10" stroke="#142846" stroke-width="2"/><rect x="34" y="42" width="20" height="14" fill="#ff8f45" rx="3"/>
      <rect x="24" y="14" width="40" height="72" rx="3" stroke="#fff4cb" stroke-width="3" fill="none"/>`],
  ]],
];


const home = '/examples/library/play/';

function card([slug, title, instruction, art]) {
  return `    <article id="${slug}">
      <a class="launch" href="${home}${slug}/">
        <svg aria-hidden="true" viewBox="0 0 100 100" width="88" height="88">${art}</svg>
        <div><h3>${title} <span aria-hidden="true">→</span></h3><p>${instruction}</p></div>
      </a>
      <div class="more">
        <a href="/examples/library/#${slug}" aria-label="Recipe for ${title}">Recipe</a>
        <a href="https://github.com/nanoodlecom/awesome-noodles/tree/main/evidence/${slug}" aria-label="Trial results for ${title} on GitHub">Trial results ↗</a>
      </div>
    </article>`;
}

function indexHTML() {
  assert.deepEqual(groups.flatMap(([, , items]) => items.map(([slug]) => slug)).sort(), [...playerSlugs].sort());
  const css = createHash('sha256').update(readFileSync(join(directory, 'play.css'))).digest('base64');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#0b0d12">
<title>Try a recipe · Nanoodle</title>
<meta name="description" content="Play saved Nanoodle puzzles, try an optical illusion or edit a clip in your browser. No account or API key needed.">
<link rel="canonical" href="https://nanoodle.com${home}">
<link rel="icon" href="/favicon.ico">
<link rel="stylesheet" href="/guide/guide.css">
<link rel="stylesheet" href="play.css" integrity="sha256-${css}">
</head>
<body>
<div class="wrap" id="top">
<header>
  <a class="logo" href="/"><span><span class="nano">nano</span>odle</span></a>
  <span class="spacer"></span><a class="ghost" href="/examples/library/">← Workflow library</a>
</header>
<main>
  <div class="byline">Awesome Noodles · ${playerSlugs.length} saved examples</div>
  <h1>Try a <span>recipe</span></h1>
  <p class="lede">Open any activity for free. It runs in your browser without an API key or model calls. Files you choose stay on your device.</p>
  <nav aria-label="Activities">
${groups.map(([id, title]) => `    <a class="ghost" href="#${id}">${title}</a>`).join('\n')}
  </nav>
  <p class="tip">Choose <strong>Activities</strong> to return here or <strong>Recipe</strong> to see the workflow behind a sample.</p>
${groups.map(([id, title, items]) => `  <section aria-labelledby="${id}">
    <h2 id="${id}">${title}</h2>
    <div class="activities">
${items.map(card).join('\n')}
    </div>
  </section>`).join('\n')}
</main>
<footer><a href="#top">Back to top ↑</a><span class="spacer"></span><a href="/examples/library/ranking/">Recipe rankings</a> · <a href="/examples/library/">Workflow library</a></footer>
</div>
</body>
</html>
`;
}

// Gather and verify every input before writing. Without --source, rebuild
// the directory and branded pages from the reviewed copies in this checkout.
export function syncPlayers({ check, source }) {
  const files = new Map([['index.html', Buffer.from(indexHTML())]]);
  for (const [slug, pins] of Object.entries(approved)) {
    for (const [name, hash] of Object.entries(pins)) {
      const player = name.endsWith('.html');
      const path = join(slug, player ? 'index.html' : name);
      const input = source ? join(source, slug, name) : join(directory, path);
      const original = readFileSync(input);
      const changed = player && hosted[slug];
      if (source) assert.equal(sha(original), hash, `Review changes before importing ${input}`);
      let data = original;
      if (source && changed) data = adaptImageReader(slug, original);
      if (!source && player) data = originalPlayer(original);
      assert.equal(sha(data), changed || hash, `Unexpected bytes for ${path}`);
      assert(!files.has(path), `Duplicate player file ${path}`);
      files.set(path, player ? brandPlayer(slug, data) : data);
    }
  }
  for (const [path, data] of files) {
    const target = join(directory, path);
    if (check) {
      assert(readFileSync(target).equals(data), `Out of date: ${path}`);
    } else if (source || path.endsWith('.html')) {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, data);
    }
  }
  return [...files.keys()];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const { values } = parseArgs({ options: { source: { type: 'string' }, check: { type: 'boolean' } } });
  const files = syncPlayers(values);
  console.log(`${values.check ? 'Verified' : 'Synced'} ${playerSlugs.length} recipe players (${files.length - 1} player files).`);
}

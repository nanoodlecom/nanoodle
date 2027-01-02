// The editor picker is an index over current, reviewed workflows. Do not
// import EXAMPLE_LINKS here. It also knows how to reopen old downloads.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { root, json, articles, alternates, archiveBySlug, cards, briefs, displayedSamples, galleryStarters } from './workflow-catalog.mjs';
import { playerSlugs } from '../sync-recipe-players.mjs';
import { tasks } from './gallery-tasks.mjs';
import { recordings, readCues } from './recording-notes.mjs';

// Show a range of finished jobs before asking people to pick a medium.
// New field notes follow the first two rows automatically.
const lead = [
  'one-photo-whole-campaign', 'pdf-to-particle-title', 'pip-radio',
  'storyboard-penguin', 'lantern-night', 'idea-to-3d-model',
];
const picks = [
  'tidal-glow', 'candle-light', 'cast-set-prop', 'film-the-flip', 'day-to-night', 'product-spin-360',
  'foxglove', 'gingerbread-train', 'sketch-to-svg', 'clay-kitten', 'moon-scout', 'reframe-the-clip',
  'starport-radio', 'night-ferry-title', 'goblin-moves', 'link-in-hedges', 'glimmer-reef', 'sewn-name',
  'last-train-home', 'qr-in-your-colors',
  'crossing-cover', 'focus-check', 'room-point', 'creator-ad', 'join-two-shots',
  'chladni-check', 'ink-transition', 'bar-chart-audit',
  'particle-morph', 'video-captioner', 'same-shot-three-looks', 'radio-play',
  'glass-prequel', 'quad-beetle', 'slice-3d', 'loop-a-soundtrack', 'photo-to-editable-layers',
  'second-angle', 'direct-a-sprite', 'material-maps', 'dub-the-clip', 'foley-the-clip',
  'red-pen-edit', 'clean-voice-rescue', 'caption-the-clip', 'barcode-check',
  'five-writers', 'metro-map-audit', 'scale-check', 'anamorphosis-check', 'rewrite-check', 'constellation-check',
];

// The short picker descriptions explain the edit the visitor controls.
// Keep publication titles, original runs and version notes in the guides.
const pitches = {
  'bar-chart-audit': 'The chart says 86 lattes. The order sheet says 68. Compare the sample slide with the source table and find the other four changes.',
  'barcode-check': 'One soap label has the right digits but scans as another product. Match four labels against the stock list and scanner readings.',
  'metro-map-audit': 'Can you get from Bell to Reef with one change? Follow the lines on the sample map, then check the route stop by stop.',
  'chladni-check': 'Draw a rosette in gold and turquoise sand. Use it as the cover of Dust Bloom, then try your own title and layout.',
  'focus-check': 'Start with the brass key on a windup crab in focus. Shift attention to the octopus behind it and compare the two frames.',
  'rewrite-check': 'Change one letter in a tile pattern. Watch the foxes and moths swap places in one corner of a 16-tile mural.',
  'scale-check': 'Build a miniature post office for a rabbit. Compare the paper collage with a printable cutting guide at 1:12 scale.',
  'constellation-check': 'Connect the five brightest gold stars on each postcard. Two different initials are hidden over the same island. Try yours.',
  'anamorphosis-check': 'Tilt the long postcard until the red sun looks round. Read the hidden word, then make a postcard with your own message.',
  'fret-check': 'Try the sample guitar diagram. See where each finger goes, which strings ring open and which to skip.',
  'one-photo-whole-campaign': 'Set the scene, headline and offer once. Get a square post, a wide banner and a portrait poster from the same product shot.',
  'pdf-to-particle-title': 'Find the approved design on page two of the sample brief. Watch the crescent and peony burst into sparks that spell MOONBLOOM.',
  'storyboard-penguin': 'Sketch four shots of a penguin on a runaway sled. Watch the ten-second film with sound beside the original pencil panels.',
  'lantern-night': 'Change the ticket link or the stitched lettering without repainting the illustration. Scan the finished poster before printing.',
  'porcelain-koi': 'Stage a porcelain fish leaping from a teacup into a bowl. Direct the camera, then listen for the splash as it lands.',
  'duel-extend': 'Continue a six-second duel from the last move. Choreograph the staff vault and watch the join for a change in costume or light.',
  'quad-beetle': 'Design a clockwork beetle, then turn its portrait into a textured 3D model. Inspect the seams where the wings meet the shell.',
  'snowman-cookie': 'Write one line for each character and film their exchange. Check who speaks after each cut.',
  'kung-fu-santa': 'Time a stance, a spin kick and a catch in one shot. Move the kick to a different second and watch when it lands.',
  'grimpack-v2': 'Turn the knight while the walk cycle keeps playing. Pull apart the layers to see how 36 colors give the armor its depth.',
  'clay-kitten': 'Give the film six thumps and a setting. Watch which actions the model invents to explain each sound.',
  'lyria-song': 'Describe a track in one sentence. Listen for the shift from the first verse to the chorus in the finished song.',
  'gingerbread-train': 'Turn a toy train into gingerbread by repainting one frame. See how well the icing follows the wheels as they turn.',
  'cast-set-prop': 'Give the camera three references. Follow the robot, the paper boat and the rainy window from a wide shot to a close-up.',
  'product-spin-360': 'Spin a radio from a single product shot. Compare the original loop with a 60 fps version and follow the dial through the turn.',
  'radio-play': 'Cast two voices for a cake delivery in high winds. Jump to a line in the recording, then change the script or the casting.',
  'room-point': 'Mark up an empty room and supply a furniture sheet. Check how the lamp, chair, plant and print fit the space.',
  'reframe-the-clip': 'Follow a cable car with a phone-sized frame. Move the crop at five points and compare it with a fixed center cut.',
  'video-captioner': 'Give the same presenter English and Spanish captions. Check how the translated lines fit each pause.',
  'foxglove': 'Design a portal. Its colors guide a 3D fox’s scarf and the rooftops of the village you can explore in the game.',
  'toast-flip': 'Direct a toaster stunt once. Film the landing in 3D and rebuild it as a pixel animation with matching timing.',
  'blockout-to-shot': 'Set the camera and the bounce with a rough 3D scene. Try a new surface for the ball without restaging the shot.',
  'creator-ad': 'Cast a presenter, put your product in their hand and write a short pitch. Watch how the grip changes as they speak.',
  'same-shot-three-looks': 'Compare cut paper, watercolor and woodcut in a single print. Follow the same lighthouse, moon and boat across all three.',
  'fox-parts': 'Separate a character into pieces you can move independently. Check the joints before you animate.',
  'extend-the-clip': 'Stage a shot and direct what happens after it ends. Compare the subjects on both sides of the join.',
  'cue-the-references': 'Draw a character, prop and set separately. Direct the order in which they appear in a single shot.',
  'hold-the-cast': 'Film a wide shot, close-up and medium shot from the same two references. Compare the actor and setting across the cuts.',
  'try-it-on': 'Dress a model in a cable-knit sweater. Look for the same face and all three navy stripes, then try your own garment design.',
  'face-recast': 'Cast the woman in a studio portrait as a lighthouse keeper. Check whether you can still see her green eyes and freckles in the dawn light.',
  'repaint-the-clip': 'Try a clay or watercolor look on your footage. Compare the two shot descriptions to catch a skipped step or a missing subject.',
  'humanize-comment': 'Answer a customer asking for covered bike parking. Compare five replies and check which ones keep the promise to install a rack on Saturday.',
  'depth-restyle': 'Repaint a scene with its original depth map. Check which objects moved closer or farther away.',
  'shrink-and-regrow': 'Enlarge a 192-pixel thumbnail. Compare it with the original to spot details the upscaler invented.',
  'edit-after-edit': 'Add or recolor one object per revision. Check which edits survived all four rounds and try a repair pass.',
  'caption-compile': 'Describe a scene in JSON, draw it and read it back. Compare the two descriptions for missing details.',
  'relief-carve': 'Turn a color scene into a limestone relief. Check which objects a viewer can still identify by their outlines.',
  'red-pen-edit': 'Mark three changes on a photo in red. Pass the marked copy to a second editor and compare the revision with the instructions.',
  'material-maps': 'Split a surface into base color, normals, height and roughness. Check that a ridge lines up in all four maps.',
  'dub-the-clip': 'Revoice a clip in a second language. Translate it back to check what happened to the names, numbers and meaning.',
  'foley-the-clip': 'Turn a silent scene into a list of sound cues and a new track. Ask a second model what it heard without showing it the film.',
  'fox-view': 'Turn the camera around the fox and render a second view. Use the same setup to show the back of your own GLB.',
  'sketch-to-svg-starter': 'Bring a flat logo or a PNG sketch. Trace it into shapes you can recolor in a vector editor and enlarge for print.',
  'day-to-night-starter': 'Bring two photos taken from the same spot. Use them as the first and last frames of a five-second lighting change.',
  'tiny-world-film-starter': 'Give a five-second clip a soundtrack of its own. Listen for a footstep or a door closing on the right frame.',
  'radio-play-starter': 'Bring the finished script. Cast a different voice for each speaker and listen to the pauses between lines.',
  'mesh-diet-starter': 'Start with your own GLB and choose a smaller triangle budget. Compare the silhouette and the file size after the cut.',
  'creator-ad-starter': 'Use an approved script and a photo of a consenting presenter holding the product. Generate a voice and sync the delivery to it.',
};
const titles = {
  'storyboard-penguin': 'Film a four-panel storyboard',
  'porcelain-koi': 'Animate a still with its own sound',
  'quad-beetle': 'Model a clockwork beetle in 3D',
  'gingerbread-train': 'Repaint one frame to change a whole shot',
  'cast-set-prop': 'Keep the same cast across three shots',
  'clay-kitten': 'Direct a scene with sound alone',
  'snowman-cookie': 'Film a two-character conversation',
  'product-spin-360': 'Make a 360° product loop',
  'lyria-song': 'Write a song from a one-line brief',
  'room-point': 'Furnish a room from a marked-up photo',
  'sketch-to-svg-starter': 'Turn an existing logo into an SVG',
  'day-to-night-starter': 'Film the change between two photos',
  'tiny-world-film-starter': 'Add sound to your silent footage',
  'fox-view': 'Photograph a 3D model from a new angle',
};
const terms = {
  'starport-radio': 'Starport Radio Voice Network cast character voices speech dialogue quiz ParticleGAN English local audio offline',
  'glimmer-reef': 'Glimmer Reef Game networks Collision Effects Steering physics particles enemy behavior ParticleGAN arcade',
  'tidal-glow': 'Tidal Glow Train Network training neural network sprites generator enemies creatures underwater diving procedural ParticleGAN particle offline',
  'goblin-moves': 'Bracken Local Skeleton Moveset rig autorig animation clips humanoid GLB walk run jump ParticleGAN',
  'last-train-home': 'Particle backdrop weather rain city night music visualizer loop wallpaper ParticleGAN',
  'night-ferry-title': 'The Night Ferry Video lettering aurora opening titles caption text over video motion graphics',
  'sewn-name': 'Lettering Texture maker embroidery patch fabric stitched name tag gift label',
  'link-in-hedges': 'QR code maker generator scan URL garden topiary flyer poster menu',
  'qr-in-your-colors': 'QR code maker generator scan URL brand color texture flyer poster menu packaging',
  'echo-steps': 'Voice Network narration speech spoken words pronounce ParticleGAN English local audio offline memory game',
  'one-photo-whole-campaign': 'ecommerce e-commerce store listing product photography paid media social advertising ad creative packaging launch campaign',
  'pdf-to-particle-title': 'MOONBLOOM TIDECLOCK logo reveal event brand intro lettering opening titles motion graphics',
  'lantern-night': 'flyer flier print event tickets brand',
  'pip-radio': 'Pip in Orbit dialogue lip sync 3D character animation voice acting microphone avatar game',
  'crossing-cover': 'album cover art crop press kit last crossing',
  'product-spin-360': 'store ecommerce e-commerce product video catalog listing turntable',
  'storyboard-penguin': 'animatic pencil sketch shots short film previsualization',
  'cast-set-prop': 'character consistency reference images cinematography shot list continuity',
  'sketch-to-svg': 'brand identity logo vectorize icon print',
  'creator-ad': 'UGC influencer marketing product demo video ads ad creative social pitch',
  'idea-to-3d-model': 'product prototype product mockup furniture GLB industrial design concept',
  'room-point': 'interior design real estate virtual staging',
  'train-reframe': 'vertical video reels YouTube shorts TikTok social media',
  'reframe-the-clip': 'vertical video Instagram reels YouTube shorts TikTok social video crop framing',
  'video-captioner': 'subtitles localization accessibility video translation',
  'caption-the-clip': 'captions accessibility closed captions subtitle timing',
  'dub-the-clip': 'dubbing translation localization voiceover voice over',
  'one-prompt-looping-gif': 'logo brand motion graphics',
  'particle-morph': 'brand name logo animation typography particles opening titles',
  'transition-video': 'opening titles post production video editing transition',
  'add-snow-to-a-clip': 'post production VFX weather',
  'fox-beach': 'change background remove background video cutout mask VFX',
  'subject-anywhere': 'change background product photography studio catalog ecommerce',
  'edit-with-references': 'fashion styling lookbook',
  'try-it-on': 'fashion lookbook clothing online store virtual fitting virtual try-on',
  'face-recast': 'character consistency casting portrait',
  'humanize-comment': 'customer support email customer service reply social media',
  'repaint-the-clip': 'video to video claymation stop motion',
  'vibemv-kid': 'music video performance',
  'tin-robot': 'music video singer',
  'score-three-scenes': 'background music soundtrack score',
  'composer-watches-your-film': 'background music film score soundtrack',
  'same-shot-three-looks': 'art direction triptych',
  'clean-voice-rescue': 'podcast interview noise reduction',
  'foley-the-clip': 'sound effects SFX',
  'tiny-world-film': 'sound effects SFX foley',
  'photo-to-editable-layers': 'cutout compositing',
  'candle-light': 'electronics hardware PCB circuit board schematic gerber KiCad 3D printing enclosure microcontroller Raspberry Pi RP2040 CircuitPython LED lamp maker',
};

// Subjects can overlap. A product film should be found under both
// Products and Motion, independent of what type of input it happens to use.
const subjects = {
  product: 'candle-light one-photo-whole-campaign product-spin-360 creator-ad product-shot-to-3d idea-to-3d-model toast-flip film-the-flip product-shot-toys grinder mug seed3d-kettle room-point edit-with-references try-it-on subject-anywhere adetailer-finisher bar-chart-audit barcode-check menu-to-plate material-maps',
  design: 'image-model-arena mix-the-references candle-light night-ferry-title sewn-name link-in-hedges qr-in-your-colors pdf-to-particle-title crossing-cover particle-morph sketch-to-svg restore-the-photo one-photo-whole-campaign photo-to-editable-layers edit-with-references bilingual-tea-poster stitched-holiday-cards same-shot-three-looks one-prompt-looping-gif room-point grinder ink-transition character-sprites',
  motion: 'grok-heygen-minimax-video-arena song-to-music-video neon-shrine-duel talking-avatar night-ferry-title last-train-home pdf-to-particle-title day-to-night blockout-to-shot one-prompt-looping-gif toast-flip film-the-flip pip-radio ink-transition particle-morph transition-video particle-backdrop moon-jelly thunder-loop animate-a-knight direct-a-sprite creator-ad storyboard-relay photo-to-video add-snow-to-a-clip tiny-world-film video-captioner vibemv-kid tin-robot lantern-score slice-3d score-three-scenes dub-the-clip foley-the-clip caption-the-clip repaint-the-clip',
  sound: 'song-to-music-video talking-avatar starport-radio pip-radio echo-steps moon-scout radio-play video-captioner tiny-world-film clay-kitten porcelain-koi snowman-cookie rainy-window domino-material-sounds teacup-bakery score-three-scenes loop-a-soundtrack save-a-sound-bite caption-the-clip creator-ad',
  game: 'tidal-glow starport-radio glimmer-reef goblin-moves pip-radio echo-steps moon-scout foxglove foxglove-local thunder-loop animate-a-knight direct-a-sprite slice-3d idea-to-3d-model photo-to-game-ready-mesh mesh-diet character-sprites idea-to-playable-game build-a-3d-game product-shot-to-3d film-the-flip toast-flip fox-parts echo-check material-maps fox-view',
  writing: 'humanize-comment five-writers custom-endpoint caption-the-clip bar-chart-audit barcode-check say-it-back greeting choose-a-writer',
};
const groups = {
  'Images and design':'design', 'Photos and design':'design', 'Patterns and materials':'design',
  'Composition and illustration':'design', 'Pictures that play tricks':'design',
  'Story and motion':'motion', 'Video edits and effects':'motion', 'Local video editing':'motion',
  'Sound and writing':'sound', 'Sound, speech and music':'sound',
  '3D and games':'game', 'Puzzles and games':'game',
  'Everyday tasks':'writing', 'Words, symbols and codes':'writing',
  'Numbers, time and notation':'writing', 'Science and diagrams':'writing',
};
const topics = new Map();
for (const [topic, words] of Object.entries(subjects)) {
  for (const slug of words.split(' ')) topics.set(slug, [...topics.get(slug) || [], topic]);
}
const films = {
  'pip-radio':'examples/previews/pip-radio.mp4',
  'film-the-flip':'examples/previews/film-the-flip.mp4',
  'pdf-to-particle-title':'examples/previews/pdf-to-particle-title.mp4',
  'particle-morph':'examples/previews/particle-morph.mp4',
  'particle-backdrop':'examples/previews/particle-backdrop.mp4',
  'moon-jelly':'examples/previews/moon-jelly.mp4',
  'ink-transition':'examples/previews/ink-transition.mp4',
  'transition-video':'examples/previews/transition-video.mp4',
  'animate-a-knight':'examples/motion/animate-a-knight.mp4',
  // These were announced with a clip. Show that same clip on the card.
  'starport-radio':'updates-media/starport-radio.mp4',
  'glimmer-reef':'updates-media/game-networks.mp4',
  'tidal-glow':'updates-media/train-network.mp4',
  'goblin-moves':'updates-media/local-skeleton-moveset.mp4',
  'last-train-home':'updates-media/last-train-home.mp4',
  'night-ferry-title':'updates-media/words-in-lights.mp4',
  'sewn-name':'updates-media/lettering-name.mp4',
  'link-in-hedges':'updates-media/link-in-hedges.mp4',
  'qr-in-your-colors':'updates-media/codes-in-your-colors.mp4',
  'join-two-shots':'examples/gallery/local-edits/train.mp4',
  'score-three-scenes':'examples/gallery/local-edits/seasons.mp4',
  'loop-a-soundtrack':'examples/gallery/local-edits/rain.mp4',
  'song-to-music-video':'examples/gallery/song-to-music-video/music-video.mp4',
  'talking-avatar':'examples/gallery/talking-avatar/Avatar___lipsync.mp4',
  'grok-heygen-minimax-video-arena':'examples/gallery/grok-heygen-minimax-video-arena/2026-12-26/minimax.mp4',
};
// A design reference illustrates a brief. The gallery keeps the actual
// captured run, including its inputs and limitations, in a separate section.
for (const { slug, outputs } of displayedSamples) {
  const clips = (briefs[slug]?.art || outputs).filter(item => item.src?.endsWith('.mp4'));
  if (!clips.length || slug === 'build-a-3d-game') continue;
  const final = clips.find(item => !/\/(?:plain|silent|clay)\.mp4$/.test(item.src));
  assert(final && recordings[final.src], slug + ' needs a reviewed recording');
  films[slug] = 'examples/gallery/' + final.src;
}
// Use only files published as inputs or outputs of the same gallery run.
// List them in reading order. The last picture can be compared to the rest.
function galleryPhotos(slug, labels) {
  const { inputs, outputs } = displayedSamples.find(e => e.slug === slug);
  const files = [...inputs, ...outputs].filter(i => i.src);
  return Object.entries(labels).map(([file, label]) => {
    const matches = files.filter(i => i.src.endsWith('/' + file));
    assert.equal(matches.length, 1, slug + ' needs a unique source for ' + file);
    return ['examples/gallery/' + matches[0].src, label];
  });
}
// The library keeps its run evidence separate from the downloadable graphs.
// Pin each set to the reviewed graph and publish the original images locally.
const librarySets = json('../scripts/fixtures/library-previews.json').examples;
const libraryViews = {};
const digest = path => createHash('sha256').update(readFileSync(join(root, path))).digest('hex');
for (const [slug, set] of Object.entries(librarySets)) {
  assert.match(slug, /^[a-z0-9-]+$/);
  assert(set.files.length, slug + ' needs at least one preview');
  assert.equal(digest('library/' + slug + '.json'), set.graph, slug + ' needs a review of its sample');
  libraryViews[slug] = set.files.map(({name, label, sha256}) => {
    assert.match(name, /^[a-z0-9-]+\.(png|webp|jpg|svg)$/);
    const file = 'previews/library/' + slug + '/' + name;
    assert.equal(digest(file), sha256, file);
    return ['examples/' + file, label];
  });
}
export function libraryInputPhotos(slug) {
  const id = librarySets[slug]?.input;
  if (id) return { [id]:libraryViews[slug][0][0] };
}

// Display the exact comparison data already in the workflow. Keep leading
// zeroes on product codes, and preserve the row order in the original table.
function sourceTable(slug, nodes) {
  const id = librarySets[slug]?.table;
  if (!id) return;
  const node = nodes.find(n => n.id === id);
  assert.equal(node.type, 'text');
  const stock = slug === 'barcode-check';
  const rows = node.fields.text.trim().split('\n').map(row => row.split(stock ? ' | ' : ': '));
  assert(rows.length && rows.every(row => row.length === (stock ? 3 : 2)), slug);
  return { title:node.name, rows };
}
const photos = {
  // The drawing that the example starts from. Nothing here comes from a run.
  'candle-light': [['examples/previews/candle-light/sketch.webp', 'Sketch you start from. No finished result has been recorded yet']],
  ...libraryViews,
  'one-photo-whole-campaign': galleryPhotos('one-photo-whole-campaign', {
    'yuzu-tea.png':'Product photo', 'post.webp':'Square post', 'banner.webp':'Wide banner', 'poster.webp':'Portrait poster',
  }),
  'restore-the-photo': galleryPhotos('restore-the-photo', {
    'damaged.jpg':'Damaged photo', 'restored.jpg':'Restored print',
  }),
  'edit-with-references': galleryPhotos('edit-with-references', {
    'main-photo.webp':'Original portrait', 'ref-jacket.webp':'Jacket', 'ref-sunglasses.webp':'Sunglasses',
    'ref-puppy.webp':'Puppy', 'edited.webp':'Edited portrait',
  }),
  'photo-to-editable-layers': galleryPhotos('photo-to-editable-layers', {
    'photo.webp':'Original photo', 'base-plate.png':'Background after removal', 'recomposed.jpg':'Layers put back together',
  }),
  'storyboard-relay': galleryPhotos('storyboard-relay', {
    'opening.webp':'Opening frame', 'draft.png':'Draft with two seedlings', 'repaired.webp':'Revised frame',
  }),
  'stitched-holiday-cards': galleryPhotos('stitched-holiday-cards', {
    'main-cloth.webp':'Main fabric', 'background-cloth.webp':'Background fabric',
    'christmas-card.webp':'Christmas card', 'new-year-card.webp':'New Year card',
  }),
  'bilingual-tea-poster': galleryPhotos('bilingual-tea-poster', { 'poster.webp':'Chinese and English poster' }),
  'same-shot-three-looks': galleryPhotos('same-shot-three-looks', { 'shore.webp':'Cut paper, watercolor and woodcut' }),
  'lantern-night': [
    ['examples/previews/lantern-night.jpg', 'QR step · ZXing read nanoodle.com'],
    ['examples/previews/lantern-model.webp', 'Model-drawn code · ZXing found no link'],
  ],
};
const play = displayedSamples.find(e => e.slug === 'radio-play').outputs.find(o => o.kind === 'audio');
assert(play && recordings[play.src]?.kind === 'voice');
const radioPlay = { src:'examples/gallery/' + play.src,
  lines:readCues(recordings[play.src].captions).map(({start, text}) => [start / 1000, text]) };

// The two generated games run inside the gallery's sandbox. Always link to
// the surrounding project with its Play button, never directly to game.html.
export const handsOn = {
  'moon-scout':'examples/motion/moon-scout/',
  'starport-radio':'examples/face/starport-radio/',
  'glimmer-reef':'examples/game-networks/',
  'tidal-glow':'examples/tidal-glow/',
  'character-sprites':'examples/iron-verdict/',
  'foxglove':'examples/atelier/foxglove/',
  'foxglove-local':'examples/atelier/#sakura',
  'thunder-loop':'examples/atelier/#thunder-gate',
  'toast-flip':'examples/motion/toast-flip/',
  'film-the-flip':'examples/motion/toast-flip/',
  'idea-to-playable-game':'examples/gallery/#idea-to-playable-game',
  'build-a-3d-game':'examples/gallery/#build-a-3d-game',
};
const thumbs = {
  'one-photo-whole-campaign':'examples/previews/one-photo-whole-campaign.webp',
  'pdf-to-particle-title':'examples/previews/pdf-to-particle-title.webp',
  'character-sprites':'examples/iron-verdict/screenshot.png',
};
const squares = {
  'one-photo-whole-campaign':'examples/previews/campaign-square.webp',
  'pip-radio':'examples/previews/pip-square.webp',
};

export const workshop = Object.entries(json('workshop.json')).map(([slug, { file, ...copy }]) => {
  assert(/^(?:examples\/(?:motion\/(?:toast-flip\/)?|face\/|atelier\/|game-networks\/|humanoid\/|lettering\/|hardware\/|tidal-glow\/)[a-z0-9-]+(?:\.noodle-graph)?|guide\/crossing-cover)\.json$/.test(file));
  const graph = json('../' + file);
  assert(copy.edit && graph.nodes.some(n => n.id === copy.first && n.type !== 'comment'), slug);
  if (copy.demo) {
    const page = copy.demo.split('#')[0];
    assert(/^(examples\/[a-z/-]+\/|guide\/last-crossing)$/.test(page));
    assert(existsSync(join(root, '..', page.endsWith('/') ? page + 'index.html' : page + '.html')), slug);
  }
  return { kind:'workshop', slug, file, graph, copy };
});

// A starter has different inputs and fewer model steps. Keep its own search
// terms, name and digest, separate from the full example and its saved run.
export const starters = galleryStarters.map(e => ({
  ...e, file:'examples/' + e.file, full:e.slug, slug:e.slug + '-starter',
}));
// The gallery retired these, but Updates announced them. Keep them in Examples
// with their saved workflow and guide, after every current example so that a
// search never leads with a retired one.
export const announced = ['image-model-arena', 'song-to-music-video', 'mix-the-references', 'talking-avatar',
  'grok-heygen-minimax-video-arena', 'neon-shrine-duel'].map(slug => {
  const { sample, card } = archiveBySlug.get(slug);
  return { kind:'archive', slug, file:'examples/gallery/' + sample.workflow, graph:json('gallery/' + sample.workflow), copy:card };
});

// Keep the guided steps available on both the download and the share link.
export function tutorialWorkflows() {
  const greeting = {
    title: "Join two pieces of text", task: "Run to see “Hello, world!” Then change the second word and run again.",
    first: "n1", edit: "Read the first word. Try a different greeting here.",
    labels: { n1: "First word", n2: "Second word" },
    tips: { n2: "Replace “world!” with “reader!” and leave the greeting alone." },
    check: "Run and read the result. Look for a comma and a space between the two inputs.",
  };
  const fox = {
    title: "See a 3D model from another angle", task: "Run to draw the fox. Then turn the camera and compare.",
    first: "fox", edit: "This step supplies the fox. Keep the same model for both pictures.",
    tips: {}, check: "Change Azimuth from 35 to 125 and run again. Look for the tail.",
  };
  const writerFile = "conditional-execution/noodle-graph.json";
  const brief = "This route joins the request and one point to cover. The other briefs stay idle.";
  const writer = "Read the style instructions. This writer receives the full request if its route opens.";
  const writerGuide = {
    title: "Choose a writer for one request",
    task: "Start with Request. A phone question, a story and a shopping list should take different routes.",
    first: "n1", edit: "Try the phone question first. For a different route, ask for a story about a lost mitten.",
    tips: {
      n2: "Yes leads to a technical answer. No sends the request to the next decision.",
      n3: "This step suggests one point. Every route can use it, but it runs only once.",
      n5: "Yes picks the playful writer. No picks the direct writer.",
      n10: brief, n11: brief, n12: brief, n4: writer, n6: writer, n7: writer,
      n8: "Only the selected reply passes through. A technical answer skips this step.",
    },
    check: "Read Answer. Only one writer should have run. Did the reply cover the point from Shared context?",
  };
  return [
    { slug: "greeting", file: "../guide/greeting.json", copy: greeting },
    { slug: "fox-view", file: "../guide/fox-view.json", copy: fox },
    { slug: "choose-a-writer", file: writerFile, copy: writerGuide },
  ].map(x => ({ ...x, graph: json(x.file) }));
}

export const tutorials = tutorialWorkflows().map(e => ({
  ...e, kind:'tutorial', file:e.file.startsWith('../guide/') ? e.file.slice(3) : 'examples/' + e.file,
}));

// Only titles, public input names and model IDs are searchable. No prompt
// bodies, upload contents, URLs, retired links or unpublished experiments.
export function buildExampleBrowser(entries, previews, updates) {
  const bySlug = new Map();
  // Some posts used an existing workflow. Link the related write-up from
  // that card without passing off a different run as its saved result.
  const related = new Map(articles.filter(a => !a.file && a.copy.open)
    .map(a => [a.copy.open, a]));
  // A comparison can include both current and retired gallery variations.
  // Keep the original comparison reachable from its current project.
  for (const { sample, slug } of alternates) {
    const story = articles.find(a => a.copy.variants?.includes(slug));
    if (story) related.set('/#example=' + sample.slug, story);
  }
  const clips = new Map(updates.filter(e => e.media && e.text).map(e => [
    e.text.match(/https:\/\/subnano\.(?:ai|me)\/@nano_maxi\/([a-z0-9-]+)/)?.[1], e.media,
  ]).filter(([key]) => key));
  for (const { slug, kind, graph, copy, group, full } of entries) {
    if (kind === 'library' && bySlug.has(slug)) {
      assert.equal(bySlug.get(slug).kind, 'example', slug + ' ambiguous library card');
      bySlug.get(slug).library = true;
      continue;
    }
    assert(!bySlug.has(slug), slug + ' repeated workflow');
    const nodes = graph.nodes.filter(n => n.type !== 'comment');
    const types = [...new Set(nodes.map(n => n.type))];
    const labels = [...new Set(nodes.flatMap(n => [n.name, n.type !== 'mupload' && n.fields?.model]).filter(Boolean))];
    const title = titles[slug] || copy.title, task = pitches[slug] || copy.task;
    const story = related.get('/#' + kind + '=' + slug);
    const job = tasks[full || slug];
    const variations = kind === 'example' ? alternates.filter(a => a.sample.slug === slug).map(a => a.copy.title) : [];
    const search = [job?.goal, job?.terms, copy.articleTitle,
      story?.slug, story?.copy.articleTitle, story?.copy.title, group, ...variations, ...labels];
    if (titles[slug]) search.push(copy.title);
    const player = playerSlugs.includes(slug);
    const interactive = player ? 'examples/library/play/' + slug + '/' : handsOn[slug];
    const stills = libraryViews[slug];
    if (stills) assert.equal(kind, 'library', slug);
    const cover = stills?.[slug === 'chladni-check' || slug === 'anamorphosis-check' ? 1 : 0][0];
    let thumb = player ? 'examples/previews/' + slug + '.webp' : cover || thumbs[slug] || copy.thumb || cards[full]?.thumb;
    if (copy.practice) {
      const name = Object.values(copy.practice.files).find(f => f.endsWith('.mp4'))?.split('/').at(-1);
      thumb = previews['examples/practice/' + name]?.poster;
    }
    for (const image of [thumb, squares[slug]].filter(Boolean)) {
      assert(/^[\w./-]+$/.test(image) && !image.includes('..') && existsSync(join(root, '..', image)), slug + ' thumbnail');
    }
    const video = films[slug];
    const update = video?.startsWith('updates-media/') ? updates.find(e => e.media?.src === video)?.media
      : kind === 'field' && clips.get(copy.url.split('/').at(-1));
    assert(update || !video?.startsWith('updates-media/'), slug + ' clip is no longer in Updates');
    const movie = video || update?.src;
    if (movie) {
      assert(thumb && /^(?:examples\/(?:previews|motion|gallery(?:\/[a-z0-9-]+)+)|updates-media)\/[\w-]+\.mp4$/.test(movie), slug + ' invalid clip');
      const gallery = movie.startsWith('examples/gallery/');
      assert(statSync(join(root, '..', movie)).size <= (gallery ? 4 : 1.5) * 1024**2, slug + ' preview too large');
    }
    for (const [file, label] of photos[slug] || []) {
      assert(label && /^examples\/(?:gallery|previews)\/[a-z0-9/-]+\.(?:png|webp|jpg|svg)$/.test(file) && existsSync(join(root, '..', file)), file);
    }
    const galleryTrack = recordings[movie?.replace('examples/gallery/', '')]?.captions;
    const captions = slug === 'pip-radio' ? ['en','es','fr','de','pt','ja']
      : galleryTrack ? ['en'] : update?.captions && Object.keys(update.captions);
    for (const lang of captions || []) {
      const track = movie.replace(/\.mp4$/, '.' + lang + '.vtt');
      assert(/^(en|es|fr|de|pt|ja)$/.test(lang) && existsSync(join(root, '..', track)), track);
      if (update) assert.equal(update.captions[lang], track);
      if (galleryTrack) assert.equal('examples/gallery/' + galleryTrack, track);
    }
    const tags = new Set(topics.get(full || slug));
    if (groups[group] && slug !== 'five-writers') tags.add(groups[group]);
    if (group === 'Stories, motion and 3D') tags.add(types.some(t => t.includes('3d')) ? 'game' : 'motion');
    assert(tags.size, slug + ' needs a subject');
    const embedded = kind === 'example';
    bySlug.set(slug, { slug, kind, full, topics:[...tags],
      title: !embedded || titles[slug] ? title : undefined,
      task: !embedded || pitches[slug] ? task : undefined,
      thumb: !embedded || thumbs[slug] || player ? thumb : undefined, square:squares[slug],
      interactive,
      related:story?.slug,
      types: embedded ? undefined : types, terms: terms[full || slug], search: search.filter(Boolean).join(' '),
      movie, captions, burned: update?.burned, photoset: photos[slug], audio:slug === 'radio-play' ? radioPlay : undefined,
      table:sourceTable(slug, nodes),
      demo: copy.demo, practice: copy.practice ? true : undefined,
    });
  }
  const recent = entries.filter(x => x.kind === 'field').sort((a, b) => b.copy.date.localeCompare(a.copy.date)).map(x => x.slug);
  const featured = [...lead, ...recent.filter(s => !lead.includes(s)).slice(0, 3), ...picks];
  for (const slug of [...lead, ...picks, ...Object.keys(pitches), ...Object.keys(titles),
    ...Object.keys(thumbs), ...Object.keys(squares), ...Object.keys(films), ...Object.keys(terms),
    ...Object.keys(photos), ...Object.keys(handsOn)]) {
    assert(bySlug.has(slug), slug + ' is no longer active. Review its picker copy.');
  }
  // Fill in the rest from the live catalogs, preserving stable order within
  // each source. A library entry without a photograph gets a compact card.
  const order = new Set([...featured, ...entries.filter(e => e.kind === 'example' && e.copy.thumb).map(e => e.slug),
    ...recent, ...starters.map(e => e.slug), ...bySlug.keys()]);
  return [...order].map(slug => bySlug.get(slug)).filter(Boolean);
}

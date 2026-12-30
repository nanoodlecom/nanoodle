// The directory describes what a visitor can bring and take away. Include
// both routes when a starter skips creation of the source asset.
export const sources = {
  image: 'One image',
  images: 'Several images',
  video: 'Video clip',
  model: '3D model',
  text: 'Text or idea',
};

function task(goal, from, material, result, terms) {
  return { goal, from: from.split(' '), material, result, terms };
}

export const tasks = {
  'restore-the-photo': task('Repair a scratched portrait scan', 'image', 'Old photo', 'Repaired portrait',
    'restore restoration vintage family photograph clean up damage wrinkles crease stain tear remove scratch fix repair faded scan face enlargement upscale archive old print'),
  'slice-3d': task('Preview a 3D walk cycle as pixel art', 'model', 'Animated GLB', 'Sprite stack',
    'pixelated retro character spritesheet sprite sheet poses walk run loop animation rigged export fox local browser free no key'),
  'photo-to-editable-layers': task('Move objects in a photo independently', 'image', 'Photo', 'PNG layers',
    'isolate objects separate split foreground background cut out subject transparent masks cutouts extract movable edit reposition composite layers independently move'),
  'mesh-diet': task('Reduce the triangle count of a GLB', 'model image', 'GLB or photo', 'Low-poly GLB',
    'mesh diet geometry simplify simplification decimate reduce optimize polygon count faces triangles fewer low poly 3D game asset retopology'),
  'photo-to-game-ready-mesh': task('Turn an object photo into a textured GLB', 'image', 'Photo', 'Textured mesh',
    'single object 2D image picture 3D model reconstruct asset texture UV blender game prop convert turntable gltf'),
  'one-photo-whole-campaign': task('Make three ad sizes from one product photo', 'image', 'Product shot', '3 ad formats',
    'social media marketing campaign promotion multiple formats aspect ratios square post portrait wide banner poster resize variations ecommerce packshot instagram'),
  'edit-with-references': task('Try an outfit on a portrait', 'images', 'Reference photos', 'Styled portrait',
    'virtual try on fashion clothing clothes dress wardrobe change outfit wear garment swap costume person accessory glasses hat jacket combine reference images composite'),
  'storyboard-relay': task('Fix continuity between two storyboard frames', 'text', 'Scene outline', 'Revised frames',
    'sequential shots comic panels visual story sequence consistency consistent character prop match corrections continuity art direction storyboard same details next shot'),
  'tiny-world-film': task('Add sound effects to silent footage', 'video text', 'Clip or idea', 'Video with sound',
    'dub video audio foley sfx effects ambient noise ambience soundscape silent muted sync synchronized match action soundtrack mp4'),
  'character-sprites': task('Prepare cutouts for a 2D puppet', 'text', 'Description', 'Parts sheet',
    'character sprites rigging rig separate split body parts pieces limbs cutout animate animation game sheet puppet magenta key art draw'),
  'photo-to-video': task('Animate one part of a still photo', 'image text', 'Image or idea', 'Motion clip',
    'picture moving still image animate animation motion locked camera fixed background object move movement cinemagraph short video'),
  'idea-to-3d-model': task('Prototype a lamp in 3D', 'text', 'Product brief', 'Textured GLB',
    'text prompt idea words object create 3D model mesh concept game asset texture gltf prop blender steel furniture industrial design turntable'),
  'blockout-to-shot': task('Block out a bounce before animating it', 'text', 'Action brief', 'Three-second shot',
    'previsualization previs stage graybox greybox block out pose timing leap gap platform robot rooftop motion action camera video ball clay material'),
  'same-shot-three-looks': task('Compare three illustration styles side by side', 'text', 'Scene brief', 'Triptych',
    'same picture art direction different treatments variations test style comparison concept art collage paper watercolor watercolour woodcut print layout'),
  'day-to-night': task('Take a storefront from day to night', 'images text', 'Two stills or idea', 'Transition',
    'first last frame start end interpolate keyframes between two images photos lighting lights dark transition timelapse time lapse dusk sunset animate video'),
  'bilingual-tea-poster': task('Make a Chinese and English event flyer', 'text', 'Event details', 'Bilingual poster',
    'two languages Chinese English Mandarin dual language flyer flier announcement invitation event date venue print type lettering festival'),
  'build-a-3d-game': task('Prototype a 3D game with animated props', 'text', 'Game idea', 'Playable 3D world',
    'interactive model character building glb animation game assets environment third person adventure quest browser play test'),
  'idea-to-playable-game': task('Playtest a platform game prototype', 'text', 'Game idea', 'Playable platformer',
    'text story prompt simple game platformer browser arcade prototype interactive level play test controls playtesting html jump'),
  'stitched-holiday-cards': task('Design a pair of personalized holiday cards', 'images', 'Fabric photos', 'Two cards',
    'greeting christmas winter new year holiday family custom personalised keepsake textile patchwork quilt embroidery sewing applique felt fabric texture pair'),
  'add-snow-to-a-clip': task('Add falling snow to existing footage', 'video text', 'Clip or idea', 'Snowy video',
    'winter weather snowflakes snowfall snowing overlay atmospheric effects falling flakes outdoor scene edit video mp4'),
  'radio-play': task('Voice a two-person script', 'text', 'Script or idea', 'Spoken scene',
    'read aloud spoken dialogue dialog conversation multiple speakers characters voice acting two voices speech tts audio drama podcast radio play cast mp3'),
  'sketch-to-svg': task('Turn a record label mark into an SVG', 'image text', 'Artwork or idea', 'SVG',
    'trace vectorise vectorize raster bitmap png jpg drawing line art illustration scalable graphics logo badge icon sticker convert to vector paths print album cover vinyl swift sleeve branding'),
  'creator-ad': task('Record a short product pitch', 'image text', 'Portrait or idea', 'Presenter clip',
    'talking head spokesperson selfie photo presenter voice avatar promotional video demo lip sync lipsync ad marketing sales pitch product script holding explain benefits'),
  'one-prompt-looping-gif': task('Compare two looping cinema GIFs', 'text', 'Description', 'Two GIFs',
    'chat reaction emoji animated sticker animation seamless repeat loop gif identity ident cinema iris film shutter aperture branding compare versions timing'),
};

export function modelCount(graph) {
  return graph.nodes.filter(node => node.fields?.model).length;
}

// Page copy for the curated gallery. samples.json holds the original run records.
export const editorial = {
  'restore-the-photo': {
    type: 'image',
    summary: 'Repair a damaged scan and compare the faces before and after.',
    workflow: 'A vision model lists the damage. Seedream repairs the scan and Pruna enlarges it. A second comparison lists the changes it can see.',
    review: 'This portrait is synthetic. The scratches, stain and torn corner were added deliberately. The comparison missed an invented necklace in an earlier test. Look closely at the face and jewelry yourself.',
    pairInput: true,
  },
  'photo-to-editable-layers': {
    type: 'image',
    summary: 'Separate the subject, stand and background into images you can move.',
    workflow: 'Gemini lists the objects. Seedream separates them into PNGs. Each layer comes with a position and a stacking order.',
    review: 'Stacking the saved pieces puts the bust back on its pedestal. The outline of the bust is sharp, while the background has softer edges. Inspect the joins at full size.',
  },
  'mesh-diet': {
    asset: 'mesh-diet/model.glb',
    type: 'model3d',
    summary: 'Build a 3D mesh and simplify it while keeping its texture.',
    workflow: 'Idol builds a textured model from one photo. Hyper3D Low Poly takes that model and aims for a smaller triangle count. The saved target was 4,000.',
    review: 'The triangle count fell 87%, from 30,000 to 3,929. The textured file grew from 10.0 to 11.8 MB. Look at the whiskers and wing tips to see what the simpler mesh lost.',
  },
  'slice-3d': {
    type: 'video',
    summary: 'Render an animated GLB as a walking pixel sprite. Download the included Fox or open the graph and supply your own character.',
    workflow: '3D input supplies the rigged Fox. Slice 3D samples twelve poses from Walk into an animated slice sheet. Sprite stack render reads the sheet and plays the walk from one fixed camera angle.',
    asset: 'slice-3d/Fox.glb',
    review: 'The front and back paws alternate. Compare the tail and the shape of the legs when the animation returns to frame one.',
  },
  'photo-to-game-ready-mesh': {
    type: 'model3d',
    summary: 'Turn one photo into a textured 3D mesh. The saved dragon has 29,992 triangles, UVs, and embedded 2,048 px textures. Inspect it in nanoodle or import the GLB into Blender.',
    workflow: 'Upload a photo of one object. Gemini describes the visible details and lists what the photo hides. Idol Max Turbo builds the mesh directly from the photo, and GLM writes a guide from Gemini’s survey.',
    review: 'Idol infers the backs of the wings, rear spine, and underside of the base. The colour and normal maps carry much of the fine detail, and thin features like whiskers are approximate. The mesh is unrigged and has no measured scale.',
    asset: 'photo-to-game-ready-mesh/model.glb',
    pairInput: true,
    leadCaption: { title: 'Mesh turntable', technical: 'Flat-shaded render · Idol Max Turbo · reported $0.10' },
    related: 'mesh-diet',
  },
  'one-photo-whole-campaign': {
    type: 'image',
    compare: true,
    summary: 'Build one campaign from a product photo and two short lines of copy. Check all three sizes side by side.',
    workflow: 'Set design, Props and Ad copy feed three layout instructions. Each sends the same original photo to Muse Image 2.',
    review: 'Look closely at the period after SUN. It nearly disappeared against the golden sky in the first portrait. In the final three, dark ink kept it visible. A raised stand also kept the fruit clear of the bottom rim.',
  },
  'edit-with-references': {
    type: 'image',
    summary: 'Bring an outfit, an accessory, and a companion into one portrait. Here, three reference photos add a red jacket, sunglasses, and a Dalmatian puppy.',
    workflow: 'Upload the main photo and up to three references in this workflow. Name each picture by number in one instruction. MiniMax H3-Image combines them, and a Gemini and GLM review compares the before and after descriptions.',
    review: 'The jacket, glasses, and puppy appear while the subject’s hair, pose, and background hold. The puppy looks just off camera. The report marks the open jacket and gold frames as unclear because the second Gemini read lacked those details.',
  },
  'storyboard-relay': {
    type: 'image',
    lead: 2,
    summary: 'Fix a continuity error between two storyboard frames. A postal robot picks up an extra seedling in the draft, and one edit removes it.',
    workflow: 'Write what happens in the first shot and what needs to carry into the next. Muse makes the first frame. Nano Banana drafts the next frame, then Muse Edit revises it using both frames and Gemini’s critique.',
    review: 'The revision removes the duplicate plant and improves the robot’s pose. A fresh Gemini review still flags the closed hatch. Compare all three frames below.',
  },
  'tiny-world-film': {
    type: 'video',
    lead: 2,
    summary: 'Bring a walnut-shell watermill to life with a turning wheel and the sound of rushing water.',
    workflow: 'Describe the miniature and its motion. Muse makes the still, Wan animates it, and Mirelo watches the silent clip and adds sound effects.',
    review: 'Sampled frames keep the mill and its wheel, and an audio review picked out water and faint friction. The sound cuts off sharply. Play the silent and scored takes to judge the timing yourself.',
  },
  'character-sprites': {
    type: 'image',
    summary: 'Turn a character description into reference art and a sheet of cutout parts. The sample shows the furnace knight used in Iron Verdict.',
    workflow: 'Describe the character you want. The workflow makes a reference image and a four-part sheet on a magenta background.',
    review: 'On the saved 1600 × 1600 sheet, cut vertically at x = 800 and horizontally at y = 930. Cutting at half height clips the armor. Key out the magenta to isolate the parts. Iron Verdict shows the rigged character in motion.',
  },
  'photo-to-video': {
    type: 'video',
    summary: 'Send a red toy train across a stone bridge. Can the model keep the valley still while the wheels turn?',
    workflow: 'Muse Image 2 draws the winter scene. Mischief 1 uses that still and a second prompt to animate three seconds of travel.',
    review: 'In the winter clip the train moves nearly half the frame width while the bridge stays put. It slows near the last arch but keeps rolling.',
  },
  'idea-to-3d-model': {
    asset: 'idea-to-3d-model/model.glb',
    type: 'model3d',
    lead: 1,
    summary: 'Turn a one-line idea into concept art and a textured 3D model. This sample builds a wind-up toy submarine.',
    workflow: 'GLM expands the idea into an object description. Muse paints one view, and TRELLIS.2 builds a textured GLB from it.',
    review: 'The turntable shows how the model fills in the far side, tail, and propeller. The thin winding key and propeller blades soften at some angles, and the far-side stripe is simpler than the concept.',
  },
  'blockout-to-shot': {
    type: 'video',
    lead: 2,
    summary: 'Give a wind-up robot somewhere to land. Start with the feet firmly on a roof.',
    workflow: 'Muse Image 2 makes a gray layout and paints it. Mischief 1 sees the painted still and a separate instruction to jump.',
    review: 'Pause at the top of the arc. The robot clears the gap with only eight pixels above its head. Both boots are down by frame 13. A second trial kept the face in profile but one boot hid the other.',
  },
  'same-shot-three-looks': {
    type: 'image',
    summary: 'Print one seaside scene three ways, in cut paper, watercolor and ink.',
    workflow: 'Muse Image 2 draws a paper scene, repaints it in watercolor and uses that painting to make a woodcut. Composite joins the three pictures with narrow gutters.',
    review: 'The moon, tower and boat stay in place across all three panels. The boat has two sails even though the brief asked for one. Open the full print to compare the edges.',
  },
  'day-to-night': {
    type: 'video',
    lead: 2,
    summary: 'Animate between a daytime scene and a night keyframe. The windows and lighthouse come on as a paper village moves through sunset.',
    workflow: 'Muse makes the day still, and Muse Edit makes a night version of the same shot. Connect them to MiniMax H3 Max as the first and last frames.',
    review: 'Pause at 3.8 seconds. The lighthouse beam falls across the treetops. In the final second it dips toward the white boat. The houses stay in place, though the paper waves turn glossy.',
  },
  'bilingual-tea-poster': {
    type: 'image',
    lead: 1,
    summary: 'Make a bilingual event poster from a few lines of details. The saved tea festival poster carries both Chinese and English lettering.',
    workflow: 'Give GLM the event details so it can write a brief with the exact lines to print. MOSS Image renders the text and an illustration on one poster.',
    review: 'Both sets of dates and the tasting line match the brief. The teapot illustration is pale next to the lettering.',
  },
  'build-a-3d-game': {
    type: 'game',
    lead: 0,
    asset: 'build-a-3d-game/knight.glb',
    summary: 'Build a hero and a building in 3D, with their animations, and put both into a game. Play the saved one here: a knight carries five sacks of flour to a windmill while slimes attack.',
    workflow: 'Two Build 3D steps write the knight and the windmill as code, look at them from several sides and improve them. The Game step gets both models with their clips, builds the island around them and plays the game in the browser.',
    review: 'All three steps used Gemini 4 Helium, and the first build of the game passed every check. The edge of the pond is jagged, and on the title screen a line of help text covers part of the Play button.',
  },
  'idea-to-playable-game': {
    type: 'game',
    lead: 0,
    summary: 'Turn a few lines into a browser game with its own map, characters, animations and music. Play the saved game here: a fox carries a letter through three areas to an owl’s post office.',
    workflow: 'Gemini describes the music and ElevenLabs makes a short theme. GPT-6.3 Astra writes the whole game as one page. The Game step plays it in the browser, reports what failed with a picture and lets the model repair it.',
    review: 'The step only calls a game finished when its recorded key presses win it again on a fresh page. This one needed one repair. The three areas look different but use the same kind of steps and swinging platforms.',
  },
  'stitched-holiday-cards': {
    type: 'image',
    lead: 5,
    summary: 'Turn a few lines about someone into a Christmas card, then into a New Year card of the same place a week later. Both are cut from two cloths made in the Texture maker.',
    workflow: 'Draw two materials with Texture in an Image input. Gemini writes a scene from your details and Nano Banana 3 makes the first card from the two cloths. Gemini then lists what a week has changed, and Nano Banana 3 edits the finished card.',
    review: 'The coop, the moon and the senders’ names stay in place while the snowman melts. The second card adds a comma to the greeting, and the dominoes have dots that the brief left out. The image model draws the cloths again, so the threads are not an exact copy.',
  },
  'add-snow-to-a-clip': {
    type: 'video',
    compare: true,
    summary: 'How much snow can you add before the street itself starts to change?',
    workflow: 'Muse Image 2 makes the still. Mischief 1 animates it. FLUX.3 Edit Video adds the weather to that exact clip.',
    review: 'Follow one large flake against the dark brick. Compare the lamp and the shelter in both clips. The flakes move, and the lamp stays lit. This test measures falling snow. It does not measure how much settles.',
  },
  'radio-play': {
    type: 'audio',
    summary: 'Make a two-voice radio scene in one speech node. This one follows a baker and a nervous delivery drone carrying a cake up a windy hill.',
    workflow: 'GLM writes the dialogue from a story idea. A cast note describes the speakers, then Gemini 3.1 Flash TTS reads both parts.',
    review: 'The voices switch with the script and skip the names in the dialogue labels. The delivery has long pauses, and the baker sounds different from the named voice in the cast note.',
  },
  'sketch-to-svg': {
    type: 'image',
    lead: 1,
    summary: 'Make a sticker you can edit as vector shapes. The saved lantern dragon is an SVG with 122 shapes and no embedded bitmap.',
    workflow: 'Draw or generate a sticker, then send the image to Ideogram Vector in convert mode with a blank prompt.',
    review: 'At 8× the edges stay crisp. The four-colour brief produced 27 distinct solid fill colours and five gradients. Check the right eye for a small notch in the outline.',
  },
  'creator-ad': {
    type: 'video',
    lead: 4,
    portrait: true,
    summary: 'Make a fictional creator ad from a product photo and a short brief. Here, a presenter shows a self-watering basil pot.',
    workflow: 'Muse Edit puts the product in the presenter’s hand. GLM writes the script, MiniMax Speech reads it, and LongCat Avatar animates the presenter.',
    review: 'Sampled frames keep the face and pot, and the speech matches the script. A few expressions are exaggerated. The clip runs 13.1 seconds, over the requested 10 to 12. Label the ad as AI-generated if you share it.',
  },
  'one-prompt-looping-gif': {
    type: 'image',
    compare: true,
    summary: 'Make a sticker from a tiny story. The ears appear, the fox pops up, then the mug is empty again.',
    workflow: 'One editable list of poses goes directly to GPT Image 2.6 Flare and Sunburst. Each returns seven frames in a 1.05-second loop.',
    review: 'Check the paws on frame four. The first brief left one fox peeking over the rim. Specifying the first and last poses gave two clean returns to an empty mug. The same trick worked for a kitten.',
  },
};

export const alternateEditorial = {
  'salt-lagoon-kite': 'This run follows a red crab and a yellow kite across a pink salt lagoon. The repair restores the spool and the pink sky. The kite still has the wrong number and placement of bows, which the fresh Gemini review picks up.',
  alternate: 'A brass moth flaps its wings on a wooden spool. An audio review of Mirelo’s five-second take picked out clicks and metallic friction. The underside of the wings looks orange, and the sound cuts off abruptly. Play both takes to judge the timing.',
  'owl-lighthouse-lullaby': 'A grey owl in a blue scarf sings an acoustic lullaby. The 52-second song includes all four lyric lines. The saved video takes the first 15 seconds, so you hear the hummed intro and only the first two words. A microphone stand appears late in the clip.',
  'domino-chain-bell': 'The front row of dominoes knocks the bell over early, leaving the back row standing. The score made with frames hits near the fall and swells as the bell rolls. The score made from text builds and fades without following those events.',
  'camp-badge': 'The CAMP badge becomes an editable SVG with 16 paths, eight flat fills, and no embedded image. The lettering stays crisp at 8× zoom. The SVG also carries over the source’s slightly tall circle and its nearly straight headline.',
  'workshop-lunchbox': 'A fictional woodworker shows a lunchbox in one uninterrupted shot. The box stays by his shoulder as he speaks. The 11-second script mentions heat retention and the seal, and leaves out two requested points about the material and dishwasher use.',
};

// The same edit steps can tell a different story in a saved variation.
// Each instruction applies to both its original and current workflow.
export const alternateEdits = {
  'salt-lagoon-kite': 'Give the crab a blue kite. Use blue in Next beat and Continuity rules too. Keep the two violet bows on the tail.',
  alternate: 'Give the brass moth red wing tips. In Motion, keep the tips red and have the wings open and close three times.',
  'owl-lighthouse-lullaby': 'Give the lighthouse keeper a red scarf in the song. In Performer & stage, change the owl’s blue scarf to red.',
  'domino-chain-bell': 'Have the last domino knock over a small drum. Replace the bell in the text for the second score too. Leave the time of the impact out.',
  'camp-badge': 'Change CAMP to TRAIL. Keep the lettering on the same curve and leave the three colors alone.',
  'workshop-lunchbox': 'Give the lunchbox a blue lid. Update Hold the product to match. In Product brief and Delivery, focus on the lid and handle. Omit unverified claims.',
};

// Use the same media label in the gallery, directory and individual guide.
// Some workflows also return a text review, which is rarely the primary result.
export const mediaLabels = { image:'Image', video:'Video', audio:'Audio', model3d:'3D model', game:'Game', text:'Text' };
export const leadKind = sample => sample.outputs.find(output => output.kind !== 'text')?.kind || 'text';
export const sampleType = sample => editorial[sample.slug]?.type || leadKind(sample);

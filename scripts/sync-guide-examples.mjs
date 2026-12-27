#!/usr/bin/env node
// Render the static how-to hub + one page per reviewed gallery sample
// (plus Iron Verdict). No network or model calls. Share links are rebuilt
// from each sample's current workflow.json — the same bytes the gallery
// "Open workflow" buttons use.
//
//   node scripts/sync-guide-examples.mjs            # write guide/examples/*.html
//   node scripts/sync-guide-examples.mjs --check    # compare committed files
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
import { editorial, alternateEditorial, alternateEdits, mediaLabels, sampleType } from "./lib/gallery-editorial.mjs";
import { imageDimensions } from "./lib/image-dimensions.mjs";
import { recordingNotes, localPreviews } from "./lib/recording-notes.mjs";
import { recordingHash as recording, syncGuidePolicy } from "./lib/guide-assets.mjs";
import { archivedGallery, cards, libraryWorkflows, displayedSamples as SAMPLES } from "./lib/workflow-catalog.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const GALLERY = join(ROOT, "examples", "gallery");

const OUT = join(ROOT, "guide", "examples");


const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));
const textHtml = s => esc(s).replace(/[ \t]+$/gm, ws => [...ws].map(c => c === ' ' ? '&#32;' : '&#9;').join(''));

const local = (file) => {
  if (!/^[\w/-]+\.[\w]+$/.test(file) || file.includes("..") || !existsSync(join(GALLERY, file))) {
    throw new Error("Missing/invalid sample asset: " + file);
  }
  return file;
};

const formatCost = (usd, exact = true) =>
  `${exact ? "" : "at least "}$${Number(Number(usd).toFixed(5))}`;

const shareLink = (workflowBytes) =>
  "https://nanoodle.com/#g=" + gzipSync(workflowBytes).toString("base64url");

// First edits and checks come from the editor cards. Historical cost notes
// describe the recorded files, never a quote for the current graph.
const HOWTO = {
  "restore-the-photo": {
    tip: "Start with the damaged portrait supplied here. Keep the original scan in a separate file. Compare the two at the same zoom level before you trust the written review.",
    costHow: "The repair cost $0.028 and enlargement cost $0.01. The two image reviews added about $0.0014.",
  },
  "slice-3d": {
    tip: "For thin legs or a broken outline, try a pitch between 20° and 30° and a layer spacing of 1. Switch outlines on and compare the tail. The sample uses twelve poses, 128-pixel tiles and 80 slices.",
    costHow: "The browser renders the model, slice sheet and clip locally.",
    wiring: "<p>Connect <strong>3D input</strong> <code>model</code> → <strong>Slice 3D</strong> <code>model</code>, then <strong>Slice 3D</strong> <code>sheet</code> → <strong>Sprite stack render</strong> <code>sheet</code>. The <code>sheet</code> output holds one horizontal slice sheet per pose in an animated PNG. The renderer’s <code>image</code> output is the first view and <code>video</code> is the animated MP4.</p>",
    resources: '<a href="/examples/gallery/slice-3d/Fox.glb" download>Download Fox GLB</a> · <a href="/examples/gallery/slice-3d/walk.png" download>Download animated slice sheet</a> · <a href="/examples/gallery/slice-3d/layout.json" download>Download frame layout</a> · <a href="/examples/gallery/slice-3d/credits.txt">Source and credits</a> · <a href="/examples/gallery/slice-3d/LICENSE.md">Model licenses</a>',
  },
  "photo-to-editable-layers": {
    tip: "Place the base image first. Use the position and stacking order from this run to add each transparent PNG. Layer numbers can change between runs.",
    costHow: "Separating the layers cost $0.027. The initial survey added about $0.0004.",
  },
  "talking-photo": {
    tip: "Play the voice track before checking the movie. If the ending is cut off, shorten the script to fit the five-second trim. Use a portrait and voice you have permission to animate.",
    costHow: "Five seconds of audio-driven video cost $0.70. Speech added about $0.025. The displayed total is a lower bound because some calls lacked a price.",
  },
  "mesh-diet": {
    tip: "Keep the first model when you compare two face budgets. Count the triangles in the delivered file. The guide mentions an earlier trial with 3,876 triangles. The downloadable file has 3,929.",
    costHow: "Building the textured model cost $0.20 and simplifying it cost another $0.20. The survey cost about $0.0034.",
  },
  "photo-to-game-ready-mesh": {
    tip: "Download the GLB and view it from behind and below. The camera never saw those surfaces. Check scale, materials and triangle count in the target engine before you use the prop.",
    costHow: "The mesh cost $0.10 and the survey added about $0.0029.",
  },
  "one-photo-whole-campaign": {
    tip: "Start with a clear label. Put the product on a stand to keep the edges visible. Inspect every punctuation mark and compare the logo in all three layouts.",
    costHow: "Each of the three layouts cost $0.01. Writing the set, props and offer and joining the text are local steps.",
  },
  "edit-with-references": {
    tip: "Keep the main portrait in the first slot. The instruction refers to the other pictures by number. Update the numbers if you change their order or remove one.",
    costHow: "The edit cost $0.064 and the two image reviews added about $0.0065.",
  },
  "photo-to-3d-splat": {
    tip: "A Gaussian splat represents the object with many small colored points. Rotate the saved result and look for gaps between them. Use the mesh example if you need connected triangles.",
    costHow: "The splat accounts for $0.10 of this total. The remaining amount covers the model’s supporting text work.",
  },
  "subject-anywhere": {
    tip: "Read the label on the original and the final image at the same size. The text comparison can miss small letters and the placement step can redraw a logo.",
    costHow: "The cutout and placement cost $0.018 and $0.039. The two label readings added about $0.0336. Making the source bag image was a separate run.",
  },
  "storyboard-relay": {
    tip: "List the props and where they should be in each frame. Compare the draft and repair side by side. Fixing a pose can introduce a second copy of an object.",
    costHow: "The run included three image calls and two visual reviews. Resizing between them happened locally.",
  },
  "tiny-world-film": {
    tip: "Play the silent take before the final film. Pick a repeated movement, such as a wheel turning, and listen for a sound at each turn. An audio review can miss a timing error.",
    costHow: "The total covers one still, one animation and a sound effects pass. Changing the clip length can affect both the video and sound costs.",
  },
  "character-sprites": {
    tip: "Keep the magenta background out of the character palette so you can remove it cleanly. The four quadrants supply pieces for rigging. The animation and game controls need separate work.",
    costHow: "The reference and the parts sheet cost $0.01 each. The resize was local. There was also a text step to write the prompt.",
  },
  "image-model-arena": {
    tip: "Cover the captions and score each parade before you check the models. Give one point each for five ducks, four yellow and one pink, pink in second place, pink facing left and all four yellow ducks facing right.",
    costHow: "Four image calls cost $0.075 together. You can run a single contender to try another position for the pink duck.",
  },
  "photo-to-video": {
    tip: "Watch the front wheel and one stone arch together. If the arch slides past the edge of the screen, the camera moved too. To use your own picture, replace First frame with an Image input.",
    costHow: "The first frame cost $0.01. Three seconds of motion at 480p cost $0.015.",
  },
  "sing": {
    tip: "The first text model writes the lyrics. Read them before you generate the song. Try changing only the musical references and compare the rhythm and vocal delivery.",
    costHow: "The track followed three text calls for lyrics, arrangement and sounds to avoid.",
  },
  "talking-avatar": {
    tip: "Play the speech track on its own. If a name is mispronounced, try a phonetic spelling in the script. Then check the first and last words against the mouth movements.",
    costHow: "Some prices were missing, so the figure is a lower bound. A separate audio review reported $0.00164. A longer script can also lengthen the video.",
  },
  "neon-shrine-duel": {
    tip: "Check the still before the motion step. Give each character a distinct outline and color so you can tell who is who through the camera change.",
    costHow: "The five-second animation cost $0.25. The rest went toward the still and text prompts.",
  },
  "flux3-seedream-ideogram-arena": {
    tip: "Keep punctuation and line breaks identical across all five models. Check the smaller line at full size. An extra slogan counts as a change to the brief.",
    costHow: "The total includes five posters. The first four were made on October 5, 2026. MOSS Image joined the comparison on October 19.",
  },
  "grok-heygen-minimax-video-arena": {
    tip: "Start with the balloons near the middle of the screen so there is room to see the rise. Compare the clips at the same timestamp. The models can return different frame counts and audio even with the same brief.",
    costHow: "Grok and HeyGen each cost $0.10. MiniMax H3 Max Turbo cost $0.125 for the same requested length and resolution.",
  },
  "idea-to-3d-model": {
    tip: "The concept picture shows only one view. Rotate the model, look underneath and check narrow parts such as handles or keys. A GLB can contain a single fixed mesh even if the object looks articulated.",
    costHow: "Building the model cost $0.20. Most of the remainder went to the concept image. A separate test of the concept cost about $0.01.",
  },
  "blockout-to-shot": {
    tip: "Keep the starting pose in the gray layout and save the jump for Motion brief. Leave space above the head as well as room on the right to land.",
    costHow: "The gray layout and the painted edit cost $0.01 each. Three requested seconds at 480p cost $0.015.",
  },
  "orbit-the-character": {
    tip: "A camera orbit invents what was hidden in the first picture. Follow an asymmetric detail from the first frame to the last. A video alone cannot give you a 3D asset.",
    costHow: "The five-second orbit cost $0.25 at 480p. The still cost about $0.01 and the prompt cost a fraction of a cent.",
  },
  "same-shot-three-looks": {
    tip: "Open the full print. Trace a finger from the moon in the first panel across the other two. Try the same with the tower and the boat. Look for details that changed along the way.",
    costHow: "Each of the three images cost $0.01. Joining them into a single print runs locally.",
  },
  "mix-the-references": {
    tip: "Keep the list in the same order as the four pictures. If you change the place, also update the setting and lighting in the final mixing instruction.",
    costHow: "Four reference pictures cost $0.011 each and combining them cost $0.009. Use your own four pictures to skip the drawing steps.",
  },
  "color-to-manga": {
    tip: "To convert your own art, replace the drawing step with an Image input and connect it to the edit step. Zoom in on the dots and outlines before printing.",
    costHow: "Drawing the color panel cost $0.011 and converting it cost $0.03.",
  },
  "day-to-night": {
    tip: "Check that both stills show the same buildings in the same places. Matching the composition at the two ends gives the video model less to move.",
    costHow: "Two pictures cost $0.011 each. The five-second transition at 768p accounted for $0.40.",
  },
  "bilingual-tea-poster": {
    tip: "Compare the printed lines with the event details one character at a time. Have a reader of both languages check names, dates and translations before publishing.",
    costHow: "Nearly all the cost came from drawing the 1024 × 1536 poster. Writing the brief cost about $0.0002.",
  },
  "build-a-3d-game": {
    tip: "Name the clips you want in the Build 3D text, such as idle, walk and attack. The Game step reads their names from the file and plays them. You can also connect a GLB of your own, animated or not. To change one model later, wire it into another Build 3D step and write only what should change.",
    costHow: "The game cost $0.32, the knight $0.08 and the windmill $0.06, all with Gemini 4 Helium. The run took six minutes. The same workflow with the Game step's reasoning effort at low cost $0.27 in under four minutes and gave a plainer island.",
  },
  "idea-to-playable-game": {
    tip: "Start small. One hero, one goal and two or three places are enough for a first run. To change a finished game, wire it into another Game step and write only what should change. In the model list, “builds games” marks the models that finished our two test games.",
    costHow: "The build and one repair cost $0.96 with GPT-6.3 Astra, and the 20 seconds of music cost $0.20. A game takes about five to ten minutes. Kimi K3.1 Pro built a simpler version of the same idea for $0.32.",
  },
  "stitched-holiday-cards": {
    tip: "Press Texture on either cloth to choose from 24 materials or blend two of them. A strong weave or stripe is easier to recognize on the card than a plain one. Two or three odd details about the person work better than a long description.",
    costHow: "Each card cost about $0.04. The two briefs cost less than $0.002 together. The Texture maker runs in the browser and uses no model credit.",
  },
  "product-photo-to-hero-ad": {
    tip: "The sample mask fits one composition. If the new placement moves an object, repaint the mask before running the repair. White covers the area to replace.",
    costHow: "The two stills cost $0.011 each, the masked edit cost $0.039 and the original animation cost $0.13. Extracting the last frame was local.",
  },
  "three-references-one-clip": {
    tip: "The three pictures anchor the subject, prop and place. Keep the action short. If a prop disappears, check whether the camera took it out of frame.",
    costHow: "The three pictures cost $0.033 together. The five-second clip with those references cost $0.435.",
  },
  "seamless-loop": {
    tip: "Use the same still at both ends and describe motion that can return to its starting position. Play three repeats. A nearly identical last frame can still produce a visible pause.",
    costHow: "The still cost $0.011. Five seconds of motion at 768p cost $0.20.",
  },
  "add-snow-to-a-clip": {
    tip: "Start with a dark wall and a fixed camera. Compare the clips at the same time, since their frame rates differ. To edit your own footage, wire a Video input directly to the edit step.",
    costHow: "The still cost $0.01 and the dry clip cost $0.015. The clip ran just over three seconds. The selected edit cost $0.204. We reused the same dry clip for both edits and counted one edit in the price above.",
  },
  "logo-pile": {
    tip: "Inspect a badge near the edge as well as the largest one. Check both the symbol and the transparent outline against a dark and a light background.",
    costHow: "The logo cost $0.009. Making the pile and cutting it out each cost $0.03.",
  },
  "radio-play": {
    tip: "Use distinct speaker names throughout the script and the cast description. Listen for a speaker reading a label aloud or continuing into the other person’s line.",
    costHow: "The amount comes from the balance change. The speech call had no individual price. Both the cast notes and dialogue contribute to its length.",
  },
  "swap-the-character": {
    tip: "Choose a full-body view and leave room for the feet. Check the hands and face during the fastest turn. To try your own files, keep the performance clip and replacement image at the same aspect ratio.",
    costHow: "The two stills and original dance cost $0.147 together. The swap was billed for six seconds and added $0.30.",
  },
  "carve-a-pumpkin": {
    tip: "Compare the starting pumpkin with the finished design before animating. Match the viewpoint and lighting so the transition can focus on the carving.",
    costHow: "The three images cost $0.061 in all. Animating the transition at 480p added $0.125.",
  },
  "song-to-music-video": {
    tip: "Listen to the song and note where the first sung line begins. Set the trim to include that line. A long instrumental introduction can fill most of the video.",
    costHow: "The track cost $0.15 and the performer image cost $0.011. The fifteen-second video added $0.45. Writing the lyrics cost less than a cent.",
  },
  "composer-watches-your-film": {
    tip: "One score follows sampled video frames and another follows a written brief. Play both against the same clip. Listen for the first change in the music at a visible event.",
    costHow: "The clip cost $0.25, interpreting the frames cost $0.018 and each score cost $0.10.",
  },
  "sketch-to-svg": {
    tip: "A vector image stores paths you can edit. Open the SVG in a vector editor, select a path and change its fill. Zooming alone cannot tell you whether the file contains an embedded bitmap.",
    costHow: "The initial drawing cost $0.009. The conversion to vector paths added $0.17.",
  },
  "creator-ad": {
    tip: "Use a fictional presenter or someone who consents. Inspect the hand and product in the combined still before animating it. Listen to the exact claims in the script before sharing.",
    costHow: "The animation alone cost $0.56 for fourteen billed seconds. The total also includes three images, script writing and speech. Try a shorter script to reduce the video length.",
  },
  "one-prompt-looping-gif": {
    resources: '<a href="/guide/field-notes/#pelican-gif">Compare the original and current GIF settings</a>',
    tip: "Use one fixed container and one action. Write the poses in order. Compare the last frame with the first and check whether the animal vanishes before the restart.",
    costHow: "Each GIF cost about $0.115. The still-image catalog price is not the GIF bill. Token costs can be unknown until the call finishes. At seven 960 × 960 frames, both padded frame-sheet layouts use eight cells with one left empty. The 3840 × 1920 and 1920 × 3840 sheets fit the recorded 3840-pixel edge and 8,294,400-pixel area limits.",
    edit: "To adjust <em>frame_count</em>, <em>frame_duration_ms</em> or <em>quality</em>, edit the Image node’s <code>modelOpts</code> in the exported or saved graph JSON. Keep <em>output_format</em> set to <code>gif</code> and the background opaque. To try just one model, remove the other Image node.",
  },
};

// Iron Verdict is a separate worked game. Keep the original artwork link.
const IRON = {
  slug: "iron-verdict",
  title: "Iron Verdict",
  headline: "Iron Verdict",
  job: "Play the finished game and see how two pieces of character art became a moving fighter.",
  costLabel: "$0.02 combined (selected source images)",
  review: "Playable experiment",
  date: "2026-09-05",
  models: ["z-ai/glm-5.3-flash", "meta/muse-image/text-to-image", "meta/muse-image/edit"],
  open: readFileSync(join(ROOT, "scripts", "fixtures", "iron-verdict-open-url.txt"), "utf8").trim(),
  play: "https://nanoodle.com/examples/iron-verdict/",
  skill: "https://github.com/nanoodlecom/noodle-skills/tree/main/skills/character-sprites",
  graph: "https://nanoodle.com/examples/gallery/character-sprites/workflow.json",
  zip: "/examples/iron-verdict/iron-verdict.zip",
  preview: "/examples/iron-verdict/screenshot.png",
  purpose: "The workflow makes two pictures from your description. One shows the whole knight. The other shows the parts separately. The companion skill combines the parts into 32 poses on your computer. A coding agent wrote the game that moves those poses around the arena.",
  edit: "Open the artwork workflow. In <em>Character</em>, change the scarf color. GLM Flash writes the drawing instructions. Muse draws the character and Muse Edit makes the parts sheet.",
  inspect: "Compare the scarf in both pictures before you build the poses. A detail missing from the parts sheet will be missing in every pose. The arms and legs move as rigid pieces.",
  costHow: "The two selected source images cost $0.01 each. Generating new artwork also calls a text model. Check the estimate in the editor before running. Building the poses locally and playing the game use no model credit.",
};

const GROUPS = [
  ["first", "Try one first", ["slice-3d", "restore-the-photo", "photo-to-video"]],
  ["photos", "Photos and design", ["photo-to-editable-layers", "one-photo-whole-campaign", "subject-anywhere", "edit-with-references", "mix-the-references", "color-to-manga", "bilingual-tea-poster", "stitched-holiday-cards", "logo-pile", "sketch-to-svg"]],
  ["compare", "Compare models", ["image-model-arena", "flux3-seedream-ideogram-arena", "grok-heygen-minimax-video-arena"]],
  ["story", "Scenes and stories", ["storyboard-relay", "tiny-world-film", "blockout-to-shot", "same-shot-three-looks", "orbit-the-character", "three-references-one-clip", "neon-shrine-duel"]],
  ["motion", "Motion and effects", ["one-prompt-looping-gif", "seamless-loop", "day-to-night", "add-snow-to-a-clip", "swap-the-character", "carve-a-pumpkin", "product-photo-to-hero-ad"]],
  ["sound", "Voices and music", ["talking-photo", "talking-avatar", "creator-ad", "radio-play", "sing", "song-to-music-video", "composer-watches-your-film"]],
  ["3d", "3D and games", ["build-a-3d-game", "idea-to-playable-game", "idea-to-3d-model", "photo-to-3d-splat", "photo-to-game-ready-mesh", "mesh-diet", "character-sprites", "iron-verdict"]],
];
const ORDER = GROUPS.flatMap(([, , slugs]) => slugs);

// Per-page share cards composed from the saved gallery outputs (1200×630 PNG).
// Other guide pages keep the site-wide og-card.
function mediaLabel(kind) {
  if (!Object.hasOwn(mediaLabels, kind)) throw Error('Unknown workflow type ' + kind);
  return `<span class="medium-label" data-type="${kind}">${mediaLabels[kind]}</span>`;
}

const DEFAULT_SHARE = {
  image: "https://nanoodle.com/brand/nanoodle-v1.2.0/guide-social.jpg",
  alt: "Nanoodle guide. Learn with a real workflow. Five curved wires lead to matching media symbols.",
};
const SHARE_CARDS = {
  "build-a-3d-game": {
    path: "/examples/gallery/build-a-3d-game/og.png",
    alt: "A 3D game that a model built. A small knight with a red plume fights green slimes on an island. Beside it, the knight and the windmill as single models",
  },
  "idea-to-playable-game": {
    path: "/examples/gallery/idea-to-playable-game/og.png",
    alt: "Three scenes from a platform game that a model built. A small fox with a letter bag jumps between rooftops, through a birch forest and over snowy cliffs",
  },
  "stitched-holiday-cards": {
    path: "/examples/gallery/stitched-holiday-cards/og.png",
    alt: "Two stitched cards beside the cloths they were cut from. Three hens sit on a red coop at Christmas. A week later they sleep in party hats and the snowman has melted",
  },
  "flux3-seedream-ideogram-arena": {
    path: "/examples/gallery/flux3-seedream-ideogram-arena/og.png",
    alt: "Five saved midnight-ramen posters side by side: FLUX.3, Seedream 5.0, Ideogram 4.5, Recraft V4.1, and MOSS Image",
  },
  "grok-heygen-minimax-video-arena": {
    path: "/examples/gallery/grok-heygen-minimax-video-arena/og.png",
    alt: "Three shots compare red and blue balloons above a bench in Grok Imagine 1.5 Lite, HeyGen Video 1 and MiniMax H3 Max Turbo.",
  },
};

function pngSize(file) {
  const buf = readFileSync(file);
  if (buf.length < 24 || buf.toString("ascii", 12, 16) !== "IHDR") {
    throw new Error("Share card is not a PNG: " + file);
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function shareFor(slug) {
  const card = SHARE_CARDS[slug];
  if (!card) return DEFAULT_SHARE;
  const file = join(ROOT, card.path.slice(1));
  if (!existsSync(file)) throw new Error("Missing share card: " + card.path);
  const { width, height } = pngSize(file);
  if (width !== 1200 || height !== 630) {
    throw new Error(`Share card ${card.path} is ${width}×${height}, expected 1200×630`);
  }
  return { image: "https://nanoodle.com" + card.path, alt: card.alt };
}

for (const sample of SAMPLES) {
  if (!HOWTO[sample.slug]) throw new Error("Unexpected sample: " + sample.slug);
}
for (const slug of Object.keys(HOWTO)) {
  if (!SAMPLES.some((sample) => sample.slug === slug)) throw new Error("Missing saved sample: " + slug);
}

function chrome({ title, description, path, crumbs, wide, body, next, share, archived }) {
  const url = "https://nanoodle.com" + path;
  const card = share || DEFAULT_SHARE;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />${archived ? '\n<meta name="robots" content="noindex" />' : ""}

<meta property="og:type" content="article" />
<meta property="og:site_name" content="nanoodle" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${esc(url)}" />
<meta property="og:image" content="${esc(card.image)}" />
<meta property="og:image:width" content="1200" />
<meta property="og:image:height" content="630" />
<meta property="og:image:alt" content="${esc(card.alt)}" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${esc(card.image)}" />
<meta name="twitter:image:alt" content="${esc(card.alt)}" />

<link rel="icon" href="/favicon.ico" sizes="any" />
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png" />
<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
<link rel="manifest" href="/site.webmanifest" />
<meta name="theme-color" content="#0b0d12" />
<link rel="canonical" href="${esc(url)}" />
<link rel="stylesheet" href="/guide/guide.css" />${/<(?:video|audio)\b/.test(body) ? `
<link rel="stylesheet" href="/examples/gallery/recording.css" />
<script defer src="/examples/gallery/recording.js" integrity="${recording}"></script>` : ""}
</head>
<body>
<div class="wrap${wide ? " wide" : ""}">

  <header>
    <a class="logo" href="/"><span><span class="nano">nano</span>odle</span></a>
    <div class="spacer"></div>
    <a class="ghost" href="/">Open editor →</a>
  </header>

  <nav class="crumbs" aria-label="Breadcrumb">${crumbs}</nav>

  <main>
${body}
      <nav class="next" aria-label="Related guides">
${next}
      </nav>
    </section>
  </main>

  <nav class="langrow" aria-label="Editor languages">Editor languages · <a href="/es/" lang="es">Español</a> · <a href="/fr/" lang="fr">Français</a> · <a href="/de/" lang="de">Deutsch</a> · <a href="/pt/" lang="pt">Português</a> · <a href="/ja/" lang="ja">日本語</a></nav>
  <footer>
    <span>Made with <a href="https://nano-gpt.com/r/mgzwtqjw" target="_blank" rel="noopener">NanoGPT</a></span>
    <span>· No analytics · Your key stays on your device</span>
    <div class="spacer"></div>
    <a href="https://github.com/nanoodlecom/nanoodle" target="_blank" rel="noopener">GitHub</a>
    <a href="https://www.reddit.com/user/dividebynano" target="_blank" rel="noopener">Contact</a>
    <a href="https://branding.nanoodle.com/">Brand guidelines</a>
    <a href="/">Home</a>
  </footer>

</div>
</body>
</html>
`.replace(/[ \t]+$/gm, "");
}

function sampleBySlug(slug) {
  return SAMPLES.find((s) => s.slug === slug);
}

function howTitle(slug) {
  if (slug === "iron-verdict") return IRON.headline || IRON.title;
  return cards[slug].title;
}

function cardForSample(s) {
  const card = cards[s.slug];
  const cost = formatCost(s.costUsd, s.costExact);
  const href = `/guide/examples/${esc(s.slug)}`;
  let thumb;
  if (s.preview) {
    thumb = `<img class="thumb" src="/examples/gallery/${esc(local(s.preview))}" alt="" ${imageDimensions(join(GALLERY, s.preview))} loading="lazy" />`;
  } else if (s.outputs.some((o) => o.kind === "image")) {
    const img = s.outputs.find((o) => o.kind === "image");
    thumb = `<img class="thumb" src="/examples/gallery/${esc(local(img.src))}" alt="" ${imageDimensions(join(GALLERY, img.src))} loading="lazy" />`;
  } else {
    thumb = `<div class="thumb-fallback">No preview image — open for the reviewed ${s.outputs[0].kind} output</div>`;
  }
  return `<a class="howto-card" href="${href}">
        ${thumb}
        <span class="body">
          ${mediaLabel(sampleType(s))}
          <b>${esc(card.title)}</b>
          <span class="job">${esc(card.task)}</span>
          <span class="cost">${s.models.length ? `Saved run · ${esc(cost)}` : "Runs locally · No key"}</span>
        </span>
      </a>`;
}

function ironCard() {
  return `<a class="howto-card" href="/guide/examples/iron-verdict">
        <img class="thumb" src="${esc(IRON.preview)}" alt="" ${imageDimensions(join(ROOT, IRON.preview))} loading="lazy" />
        <span class="body">
          ${mediaLabel("image")}
          <b>${esc(IRON.title)}</b>
          <span class="job">${esc(IRON.job)}</span>
          <span class="cost">${esc(IRON.costLabel)}</span>
        </span>
      </a>`;
}

function visibleOutputs(s) {
  const note = String(s.note || "").trim();
  return s.outputs.filter((o) => {
    if (/NOTE\.txt$/i.test(o.src)) return false;
    if (o.kind !== "text") return true;
    return readFileSync(join(GALLERY, local(o.src)), "utf8").trim() !== note;
  });
}

function renderMedia(s, aria = cards[s.slug]?.title || s.title) {
  const shown = visibleOutputs(s);
  const multi = shown.length < 2 ? "" : s.layout === "sequence" ? " sequence" : " comparison";
  const figures = shown.map((o) => {
    const src = "/examples/gallery/" + local(o.src);
    if (o.kind === "text") {
      const text = readFileSync(join(GALLERY, local(o.src)), "utf8");
      const body = `<blockquote class="sample">${textHtml(text)}</blockquote>`;
      const content = (o.spoiler || o.collapsed || shown.length > 1) ? `<details><summary>${esc(o.label)}</summary>${body}</details>` : body;
      return `<figure${s.layout === "sequence" ? ' class="sequence-text"' : ""}>${content}<figcaption>${esc(o.label)} · <a href="${esc(src)}" download>Download</a></figcaption></figure>`;
    }
    if (o.kind === "video") {
      const { track, notes } = recordingNotes(o);
      const path = o.src.replace(/\.mp4$/, "-poster.webp");
      const frame = path !== o.src && existsSync(join(GALLERY, path)) ? path : s.preview;
      const poster = frame ? ` poster="/examples/gallery/${esc(local(frame))}" ${imageDimensions(join(GALLERY, frame))}` : "";
      return `<figure><video controls playsinline${o.loop ? " loop" : ""} preload="none"${poster} aria-label="${esc(o.label + ' — ' + aria)}"><source src="${esc(src)}" type="video/mp4">${track}</video><figcaption>${esc(o.label)} · <a href="${esc(src)}" download>Download</a>${notes}</figcaption></figure>`;
    }
    if (o.kind === "game") {   // played in the gallery, in its sandbox. The guide shows the picture
      const still = "/examples/gallery/" + local(o.src.replace(/\.html$/, ".jpg")), play = `/examples/gallery/#${esc(s.slug)}`;
      return `<figure><a href="${play}"><img src="${esc(still)}" alt="${esc(o.label + " — " + aria)}" ${imageDimensions(join(ROOT, still))} loading="lazy" /></a><figcaption>${esc(o.label)} · <a href="${play}">Play it</a> · <a href="${esc(src)}" download>Download</a></figcaption></figure>`;
    }
    if (o.kind === "audio") {
      const { track, notes } = recordingNotes(o);
      return `<figure><audio controls preload="none" aria-label="${esc(aria)}"><source src="${esc(src)}" type="audio/mpeg">${track}</audio><figcaption>${esc(o.label)} · <a href="${esc(src)}" download>Download</a>${notes}</figcaption></figure>`;
    }
    return `<figure><a href="${esc(src)}"><img src="${esc(src)}" alt="${esc(o.label + " — " + aria)}" ${imageDimensions(join(ROOT, src))} loading="lazy" /></a><figcaption>${esc(o.label)} · <a href="${esc(src)}" download>Download</a></figcaption></figure>`;
  }).join("\n          ");
  const note = !s.preview && shown.every((o) => o.kind === "audio" || o.kind === "text") && shown.length
    ? `<p class="no-preview">No preview image was saved for this sample. The reviewed output is the ${shown.map((o) => o.kind).join(" and ")} below.</p>`
    : "";
  const cover = s.preview && shown.every((o) => o.kind === "audio" || o.kind === "text")
    ? `<div class="media">
          <figure><a href="/examples/gallery/${esc(local(s.preview))}"><img src="/examples/gallery/${esc(local(s.preview))}" alt="${esc(aria)}" ${imageDimensions(join(GALLERY, s.preview))} loading="lazy" /></a><figcaption>Cover still · <a href="/examples/gallery/${esc(local(s.preview))}" download>Download</a></figcaption></figure>
        </div>
        `
    : "";
  return `${note}${cover}<div class="media${multi}">
          ${figures}
        </div>`;
}

function renderAlternates(s) {
  return (s.alternates || []).map(a => {
    const original = readFileSync(join(GALLERY, local(a.graph)));
    const graph = readFileSync(join(GALLERY, local(a.workflow)));
    if (createHash('sha256').update(original).digest('hex') !== a.graphSha256 ||
        createHash('sha256').update(graph).digest('hex') !== a.workflowSha256) {
      throw new Error('Alternate graph changed: ' + a.graph);
    }
    return `<details class="alternate" id="${esc(s.slug + '--' + a.id)}"><summary><span class="alternate-summary"><img src="/examples/gallery/${esc(local(a.preview))}" alt="" ${imageDimensions(join(GALLERY, a.preview))} loading="lazy"><span><b>Another run: ${esc(a.title)}</b><span>See what the same workflow made with different inputs ↓</span></span></span></summary>
      <div class="alternate-body"><p class="howto-note">${esc(a.review)} · ${esc(a.date)} · Reported saved run: ${esc(formatCost(a.costUsd, a.costExact))}.</p>
      <p>${esc(alternateEditorial[a.id] || a.note)}</p>
      <p><strong>First edit</strong> ${esc(alternateEdits[a.id])}</p>${renderMedia(a)}
      ${alternateEditorial[a.id] ? `<details><summary>Original notes</summary><p>${esc(a.note)}</p></details>` : ""}
      ${a.workflowNote ? `<p class="howto-note">${esc(a.workflowNote)}</p>` : ""}
      <details><summary>Inputs for this version</summary>${a.inputs.map(i => `<h3>${esc(i.label)}</h3><p>${esc(i.text)}</p>`).join('')}<p class="howto-note">Sampled models: ${a.models.map(esc).join(', ')}.</p></details>
      <p class="cta"><a class="secondary" href="${esc(shareLink(graph))}">Open this version →</a><a href="/examples/gallery/${esc(local(a.workflow))}" download>Download this version</a><a href="/examples/gallery/${esc(local(a.graph))}">Original graph</a><a href="/examples/gallery/${esc(local(a.sourceRun))}">Run record</a></p></div></details>`;
  }).join('\n');
}

function inputPhoto(input) {
  const src = "/examples/gallery/" + local(input.src);
  return `<figure><img src="${esc(src)}" alt="${esc(input.label)}" ${imageDimensions(join(ROOT, src))} loading="lazy" /><figcaption>${esc(input.label)}</figcaption></figure>`;
}

function earlierRun(old) {
  if (!old) return "";
  return `<details class="run-note" id="previous">
        <summary>Earlier run · ${esc(old.title)} · ${esc(old.date)} · ${esc(formatCost(old.costUsd, old.costExact))}</summary>
        ${renderMedia(old, old.title)}
        ${old.inputs.map(i => i.src ? `<div class="media input-refs">${inputPhoto(i)}</div>`
          : `<p><em>${esc(i.label)}</em></p><blockquote class="sample">${textHtml(i.text)}</blockquote>`).join("\n")}
        <p class="meta-row">${old.models.map(m => `<code>${esc(m)}</code>`).join(" · ")}</p>
        <blockquote class="sample">${textHtml(old.note)}</blockquote>
      </details>`;
}

function samplePage(s, prev, next, archive) {
  const how = archive?.how ?? HOWTO[s.slug];
  const graph = readFileSync(join(GALLERY, local(s.slug + "/graph.json")));
  if (createHash("sha256").update(graph).digest("hex") !== s.graphSha256) {
    throw new Error("Sample graph changed: " + s.slug);
  }
  const workflow = readFileSync(join(GALLERY, local(s.workflow)));
  if (createHash("sha256").update(workflow).digest("hex") !== s.workflowSha256) {
    throw new Error("Workflow changed: " + s.slug);
  }
  const open = shareLink(workflow);
  const gallery = `/examples/gallery/#${s.slug}`;
  const cost = formatCost(s.costUsd, s.costExact);
  const card = archive?.card ?? cards[s.slug];
  const copy = archive?.editorial ?? editorial[s.slug];
  const { title } = card;
  const start = JSON.parse(workflow).nodes.find(n => n.id === card.first);
  // Match the full name in Outline, including distinctions such as
  // "Who · character" and "Who · reference".
  const first = start.name?.trim() || (start.type === "slice-3d" ? "Slice 3D" : "");
  if (!first) throw new Error("Missing outline name for " + s.slug);
  const asset = copy.asset && s.slug !== "slice-3d" ? `<a href="/examples/gallery/${esc(local(copy.asset))}" download>Download saved GLB</a>` : "";
  const recipe = libraryWorkflows.some(w => w.slug === s.slug)
    ? `<a href="https://github.com/nanoodlecom/awesome-noodles/blob/main/recipes/${esc(s.slug)}.md">Command-line recipe</a>` : "";
  const crumbs = `<a href="/">Home</a> / <a href="/guide/">Guide</a> / <a href="/guide/examples/">Workflow guides</a> / <span>${esc(title)}</span>`;
  const nextLinks = [
    `<a href="/guide/examples/">← All examples</a>`,
    prev ? `<a href="/guide/examples/${esc(prev.slug)}">${esc(prev.title)}</a>` : "",
    next ? `<a href="/guide/examples/${esc(next.slug)}">${esc(next.title)} →</a>` : "",
    !archive && `<a href="${esc(gallery)}">Reviewed run</a>`,
  ].filter(Boolean).map((a) => "        " + a).join("\n");

  const inputImgs = s.inputs.filter((i) => i.src).map(inputPhoto).join("\n          ");
  const texts = s.inputs.filter(i => i.text).map(i =>
    `<p><em>${esc(i.label)}</em></p><blockquote class="sample">${textHtml(i.text)}</blockquote>`).join("\n");
  const current = s.workflowNote && !s.workflowNote.startsWith("Inspired by")
    ? `<details class="run-note"><summary>How the current workflow differs</summary><p>${esc(s.workflowNote)}</p></details>` : "";
  const files = [
    `<a href="/examples/gallery/${esc(local(s.workflow))}" download>Download workflow</a>`,
    s.workflow !== s.slug + "/graph.json" && `<a href="/examples/gallery/${esc(local(s.slug + "/graph.json"))}" download>Original sampled graph</a>`,
    asset, how.resources, recipe,
    s.audioReview?.src && `<a href="/examples/gallery/${esc(local(s.audioReview.src))}">Audio review notes</a>`,
  ].filter(Boolean).join(" · ");
  const run = s.models.length
    ? `Review the estimate and the inputs you’ll send to the provider. <strong>Run</strong> uses your NanoGPT key and balance. ${s.slug === "one-prompt-looping-gif" ? "GIF costs can be unknown until the call finishes." : "Prices and results can change."}`
    : "Choose <strong>Run</strong> to render in this browser. You don’t need a NanoGPT key.";
  const body = `    ${mediaLabel(sampleType(s))}
    <h1>${esc(title)}</h1>${archive ? '\n    <p class="howto-note">Archived example. ' + esc(archive.reason) + '</p>' : ""}
    <p class="lede compact">${esc(card.task)}</p>
    <div class="cta">
      <a class="primary" href="${esc(open)}">Open workflow →</a>
      <a class="secondary" href="#result">See saved result</a>
    </div>
    <p class="howto-note">Opening is free. ${s.models.length ? "Generation uses your balance." : "All steps run on your device."} Reported saved run: ${esc(cost)} on ${esc(s.date)}.</p>

    <section class="walkthrough">
      <h2>Make it yours</h2>
      <ol class="input-list">
        <li>Find <strong>${esc(first)}</strong> on the canvas or use the magnifier beside its name in <strong>Outline</strong>. ${esc(card.edit)}</li>
        ${inputImgs ? "<li>To try the saved input, choose <strong>Use sample</strong>. It fills empty photo inputs and keeps any photos you’ve added.</li>" : ""}
        <li>${run}</li>
        <li>${esc(card.check)}</li>
      </ol>
      ${current}
      <h2 id="result">Saved result</h2>
      <p>${esc(copy.review)}</p>
      ${renderMedia(s, title)}${s.answer ? `
      <details class="run-note"><summary>Which pictures passed?</summary><p>${esc(s.answer)}</p></details>` : ""}${s.evidence ? `
      <p><a href="${esc(s.evidence)}">Compare trials and scores</a></p>
      ${earlierRun(s.original)}` : ""}
      ${inputImgs ? `<h3>Source ${s.inputs.filter(i => i.src).length > 1 ? "photos" : "photo"}</h3>
        <div class="media input-refs${s.inputs.filter(i => i.src).length > 1 ? " comparison" : ""}">
          ${inputImgs}
        </div>` : ""}
      ${renderAlternates(s)}

      <h2>How it works</h2>
      <p>${esc(copy.workflow)}</p>
      <div class="callout"><p>${esc(how.tip)}</p></div>
      ${how.edit ? `<p>${how.edit}</p>` : ""}
      ${how.wiring || ""}
      ${texts ? `<details class="run-note"><summary>Starting text</summary>${texts}</details>` : ""}
      <details class="run-note">
        <summary>${s.models.length ? "Saved cost, models and run notes" : "Local rendering notes"}</summary>
        <p>${esc(how.costHow)}</p>
        ${s.models.length ? `<p class="meta-row">${s.models.map(m => `<code>${esc(m)}</code>`).join(" · ")}</p>` : ""}
        ${s.workflowNote && !current ? `<p>${esc(s.workflowNote)}</p>` : ""}
        <details><summary>Original observations</summary><p class="howto-note">These notes describe one run. Automated reviews can miss mistakes.</p>
          <blockquote class="sample">${textHtml(s.note)}</blockquote>
        </details>
      </details>
      <h2>Files and links</h2>
      <p>${files}</p>`;

  return chrome({
    title: `${title} — nanoodle`,
    description: `${card.task} Reported saved run: ${cost}.`,
    path: `/guide/examples/${s.slug}`,
    archived: !!archive,
    crumbs,
    body,
    next: nextLinks,
    share: shareFor(s.slug),
  });
}

function ironPage(prev, next) {
  const crumbs = `<a href="/">Home</a> / <a href="/guide/">Guide</a> / <a href="/guide/examples/">Workflow guides</a> / <span>${esc(IRON.headline)}</span>`;
  const nextLinks = [
    `<a href="/guide/examples/">← All examples</a>`,
    prev ? `<a href="/guide/examples/${esc(prev.slug)}">${esc(prev.title)}</a>` : "",
    next ? `<a href="/guide/examples/${esc(next.slug)}">${esc(next.title)} →</a>` : "",
    `<a href="${esc(IRON.play)}">Play Iron Verdict</a>`,
  ].filter(Boolean).map((a) => "        " + a).join("\n");
  const body = `    ${mediaLabel("image")}
    <h1>${esc(IRON.title)}</h1>
    <p class="lede">${esc(IRON.job)}</p>

    <section>
      <p class="meta-row">${esc(IRON.review)} · ${esc(IRON.date)} · ${esc(IRON.costLabel)}. Artwork models: ${IRON.models.map((m) => `<code>${esc(m)}</code>`).join(", ")}. Prices and results vary.</p>
      <p>View the frames and play for free. Making new pictures uses your NanoGPT balance.</p>

      <h2>Saved result</h2>
      <div class="media">
        <figure>
          <a href="${esc(IRON.play)}"><img src="${esc(IRON.preview)}" alt="Iron Verdict — playable foundry fighter" ${imageDimensions(join(ROOT, IRON.preview))} loading="lazy" /></a>
          <figcaption>Playable game · <a href="${esc(IRON.play)}">Open Iron Verdict</a></figcaption>
        </figure>
      </div>

      <p>${esc(IRON.purpose)}</p>

      <h2>Check one movement for free</h2>
      <ol class="input-list">
        <li><a href="/examples/iron-verdict/assets/preview">Compare the eight walking poses</a>. Choose <strong>Walk</strong>, then <strong>Frame 3</strong>. Selecting a frame pauses the preview.</li>
        <li>Choose <strong>Frame 7</strong>. Watch the nearer gold glove. It swings from in front of the knight to behind the hip.</li>
        <li>While paused, choose <strong>Jump poses</strong>. Compare frames 2 and 4. In the preview the feet change position. In the game, the whole knight leaves the ground.</li>
        <li><a href="${esc(IRON.play)}">Play the game</a>. Select <strong>Enter the furnace</strong>. Use Space or the up arrow on the touch controls to jump.</li>
      </ol>

      <p>To compare the drawings without JavaScript, <a href="/examples/iron-verdict/assets/atlas.png">view all 32 poses in one image</a>. The walk is in the second row. Count from the left.</p>

      <h2>Change the artwork</h2>
      <p>${esc(IRON.costHow)}</p>
      <ol class="input-list">
        <li>${IRON.edit}</li>
        <li>${esc(IRON.inspect)}</li>
        <li>Use the companion skill with Node.js and ffmpeg to make the four sets of frames. Building a game around them requires separate coding work.</li>
      </ol>

      <div class="cta">
        <a class="primary" href="${esc(IRON.open)}">Open artwork workflow →</a>
        <a class="secondary" href="${esc(IRON.play)}">Play Iron Verdict</a>
      </div>
      <p class="howto-note"><a href="${esc(IRON.skill)}">Get the character-sprites skill</a>
        · <a href="${esc(IRON.graph)}" download>Download current artwork workflow</a>
        · <a href="${esc(IRON.zip)}" download>Download the original game and source</a>
       </p>`;

  return chrome({
    title: "Iron Verdict — nanoodle",
    description: `${IRON.job} ${IRON.costLabel}.`,
    path: "/guide/examples/iron-verdict",
    crumbs,
    body,
    next: nextLinks,
  });
}

function hubPage() {
  const renderCards = (slugs) => slugs.map((slug) => {
    const card = slug === "iron-verdict" ? ironCard() : cardForSample(sampleBySlug(slug));
    return `<li>${card}</li>`;
  }).join("\n      ");

  const body = `    <div class="guide-intro">
      <h1>Workflow <span class="grad">guides</span></h1>
      <img width="628" height="420" alt="" src="/brand/nanoodle-v1.2.0/five-ports.svg" />
      <p class="lede compact">Pick a project. See a saved result, change one input and check the difference.</p>
    </div>
    <nav class="next topics" aria-label="Browse by project">
      ${GROUPS.map(([id, name]) => `<a href="#${esc(id)}">${esc(name)}</a>`).join("\n      ")}
    </nav>
    <section class="walkthrough">
      <p>Viewing and opening examples is free. The fox runs in your browser. Other generation steps use your NanoGPT key and balance. The prices below are from past runs.</p>
      <p>Each example opens on the whole canvas. Open <strong>Details</strong> for an edit to try and a way to check the result. In <strong>Outline</strong>, expand any box to follow its wires or choose <strong>Read text</strong> to see a full prompt.</p>
      ${GROUPS.map(([id, name, slugs]) => `<h2 id="${esc(id)}">${esc(name)}</h2>
      <ul class="howto-grid${id === "first" ? " featured" : ""}" role="list" aria-labelledby="${esc(id)}">
      ${renderCards(slugs)}
      </ul>`).join("\n      ")}
      <h2>More ways to start</h2>
      <p>Browse the <a href="/examples/library/">full workflow library</a> or read the <a href="/guide/field-notes/">field notes</a> for more experiments and their limitations.</p>
      <p>Two editor lessons have no saved output. <a href="/#example=custom-endpoint">Send a public test request</a> to learn how an endpoint works, or <a href="/#example=product-shot-to-3d">choose a 3D model for a teapot</a> to try a different model with the same picture.</p>`;

  const next = [
    `        <a href="/guide/">← Guide</a>`,
    `        <a href="/examples/gallery/">Reviewed gallery</a>`,
    `        <a href="/examples/iron-verdict/">Play Iron Verdict</a>`,
    `        <a href="/guide/run-headless">Run headlessly</a>`,
    `        <a href="/guide/share-links">How share links work</a>`,
  ].join("\n");

  return chrome({
    title: "Workflow guides — nanoodle",
    description: "Nanoodle workflows with saved results, instructions and reported costs. Open a graph and make it yours.",
    path: "/guide/examples/",
    crumbs: `<a href="/">Home</a> / <a href="/guide/">Guide</a> / <span>Workflow guides</span>`,
    wide: true,
    body,
    next,
  });
}

function build() {
  const pages = { "index.html": hubPage() };
  const order = ORDER;
  order.forEach((slug, i) => {
    const prevSlug = order[i - 1];
    const nextSlug = order[i + 1];
    const prev = prevSlug ? { slug: prevSlug, title: howTitle(prevSlug) } : null;
    const next = nextSlug ? { slug: nextSlug, title: howTitle(nextSlug) } : null;
    if (slug === "iron-verdict") pages["iron-verdict.html"] = ironPage(prev, next);
    else pages[slug + ".html"] = samplePage(sampleBySlug(slug), prev, next);
  });
  for (const archive of archivedGallery) {
    const { sample } = archive;
    if (order.includes(sample.slug)) throw new Error("Archived guide still listed: " + sample.slug);
    pages[sample.slug + ".html"] = samplePage(sample, null, null, archive);
  }
  return pages;
}


/** Decode #g= payloads so Node 20 vs 22 gzip byte diffs don't false-stale. */
function normalizeShareLinks(html) {
  return html.replace(
    /#g=([A-Za-z0-9_-]+)/g,
    (_m, b64url) => {
      try {
        const padded = b64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64url.length + 3) % 4);
        const json = gunzipSync(Buffer.from(padded, "base64")).toString("utf8");
        const digest = createHash("sha256").update(json).digest("hex");
        return `#g=sha256:${digest}`;
      } catch {
        return `#g=${b64url}`;
      }
    },
  );
}

export const PAGE_FILES = () => Object.keys(build());

syncGuidePolicy(process.argv.includes("--check"));
const editFile = join(ROOT, "guide/local-edits.html");
const lesson = readFileSync(editFile, "utf8");
const script = /(<script defer src="\/examples\/gallery\/recording\.js" integrity=")sha256-[\w+/=]+"/;
if (!script.test(lesson)) throw new Error("Missing local edit player");
let pinned = lesson.replace(script, `$1${recording}"`);
for (const preview of localPreviews) {
  const opening = `<figure class="media" data-preview="${preview.name}">`;
  const parts = pinned.split(opening);
  if (parts.length !== 2 || !parts[1].includes("</figure>")) throw new Error("Missing or repeated " + opening);
  const poster = preview.src.replace(/\.mp4$/, ".jpg");
  const { track, notes } = recordingNotes(preview);
  const src = "/examples/gallery/" + preview.src;
  pinned = parts[0] + opening + `
        <video controls playsinline preload="none" ${imageDimensions(join(GALLERY, poster))}
          aria-label="${esc(preview.label)}" poster="/examples/gallery/${poster}">
          <source src="${src}" type="video/mp4">
          ${track}
        </video>
        <figcaption>${esc(preview.caption)}
        <a href="${src}" download>Save the preview</a>
        ${notes}</figcaption>
      ` + parts[1].slice(parts[1].indexOf("</figure>"));
}
if (pinned !== lesson) {
  if (process.argv.includes("--check")) throw new Error("Refresh the local edit player with node scripts/sync-guide-examples.mjs");
  writeFileSync(editFile, pinned);
}
const pages = build();
mkdirSync(OUT, { recursive: true });
const expected = new Set(Object.keys(pages));
if (process.argv.includes("--check")) {
  const have = existsSync(OUT) ? readdirSync(OUT).filter((f) => f.endsWith(".html")) : [];
  const extra = have.filter((f) => !expected.has(f));
  const missing = [...expected].filter((f) => !have.includes(f));
  const stale = [...expected].filter((f) => {
    const path = join(OUT, f);
    if (!existsSync(path)) return true;
    return normalizeShareLinks(readFileSync(path, "utf8")) !== normalizeShareLinks(pages[f]);
  });
  if (extra.length || missing.length || stale.length) {
    const bits = [];
    if (missing.length) bits.push("missing " + missing.join(", "));
    if (stale.length) bits.push("stale " + stale.join(", "));
    if (extra.length) bits.push("extra " + extra.join(", "));
    throw new Error("Guide example pages out of date (" + bits.join("; ") + "). Run: node scripts/sync-guide-examples.mjs");
  }
  console.log(`✓ guide/examples: ${expected.size} pages checked, including ${archivedGallery.length} unlisted`);
} else {
  for (const [name, html] of Object.entries(pages)) writeFileSync(join(OUT, name), html);
  for (const name of readdirSync(OUT).filter((f) => f.endsWith(".html"))) {
    if (!expected.has(name)) throw new Error("Unexpected file left in guide/examples/: " + name);
  }
  console.log(`Wrote ${expected.size} how-to pages → guide/examples/`);
}

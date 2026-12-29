// The same entries drive discovery and /play#app=… . Only these reviewed graphs
// and public files can be opened by name. A fragment is never a fetch path.
// scripts/check-app-directory.mjs checks each against the gallery and player.
const gallery = (slug, title, kind, outputs, options = {}) => {
  const root = "/examples/gallery/" + slug + "/";
  const run = root + (options.date ? options.date + "/" : "");
  return {
    slug, title, kind, local: !!options.local,
    graph: run + (options.file || "workflow.json"),
    // These art direction prompts already have useful defaults. Leave
    // the main creative input (photo, copy, scene) at the top of the form.
    details: options.details || [],
    thumb: options.thumb ? run + options.thumb : root + "preview.webp",
    // One or more saved results, in the order the visitor should see them.
    previews: outputs.map(([id, file]) => ({id, src: run + file})),
    files: Object.fromEntries(Object.entries(options.files || {}).map(([id, file]) => [id, run + file])),
  };
};

const practice = (slug, title, kind, poster, files, result) => ({
  slug, title, kind, local: true, graph: "/examples/library/" + slug + ".json",
  thumb: result ? "/examples/gallery/local-edits/"+result[1]+".jpg" : "/examples/input-previews/"+poster+".webp",
  previews: result ? [{id:result[0], src:"/examples/gallery/local-edits/"+result[1]+".mp4"}] : [],
  files: Object.fromEntries(Object.entries(files).map(([id, file]) => [id, "/examples/practice/" + file])),
});

export const apps = [
  gallery("one-photo-whole-campaign", "One photo, three ads", "Image",
    [["edit1","post.webp"],["edit2","banner.webp"],["edit3","poster.webp"]],
    { date:"2026-12-26", thumb:"post.webp", details:["step1","step2"], files:{ src:"yuzu-tea.png" } }),
  gallery("slice-3d", "Animate a pixel fox", "3D", [["render","walk.mp4"]],
    { local:true, file:"graph.json", thumb:"preview.png", files:{ fox:"Fox.glb" } }),
  gallery("restore-the-photo", "Restore an old photo", "Image",
    [["upscale","restored.jpg"]], { files:{ photo:"damaged.jpg" } }),
  practice("loop-a-soundtrack", "Loop a soundtrack", "Video", null,
    { loop:"2-loop-pixelcut.mp4", ambience:"3-rain-sfx-loop.mp3" }, ["mix","rain"]),
  gallery("tiny-world-film", "Animate a miniature", "Video", [["n5","film.mp4"]], { details:["n2"] }),
  practice("inspect-four-frames", "Save four video stills", "Image", "1-pixverse-multi-clip-c87ce93605aa", { take:"1-pixverse-multi-clip.mp4" }),
  gallery("sketch-to-svg", "Draw an SVG sticker", "Image", [["vec","dragon.svg"]]),
  gallery("radio-play", "Write a two-voice play", "Audio", [["voice","radio-play.mp3"]], {thumb:"preview.svg"}),
  practice("join-two-shots", "Join two clips", "Video", null,
    { take:"cam-a-take-grok.mp4", "cam-c":"cam-c-h3lite.mp4" }, ["combine","train"]),
  gallery("same-shot-three-looks", "Print a scene three ways", "Image", [["n5","shore.webp"]],
    { date:"2026-12-26", thumb:"thumb.webp", details:["n3p","n4p"] }),
  practice("save-a-sound-bite", "Cut a sound bite", "Audio", "video-4d246ed1926c", { source:"video.mp4" }),
  gallery("day-to-night", "Turn day into night", "Video", [["clip","day-to-night.mp4"]], { details:["p-night","p-move"] }),
  gallery("one-prompt-looping-gif", "Make a looping GIF", "Image", [["sunburst","sunburst.gif"]],
    { date:"2026-12-26", thumb:"sunburst-still.webp" }),
  practice("score-three-scenes", "Score three scenes", "Video", null, {
    take:"take-summer-grok.mp4", winter:"winter-flux.mp4", autumn:"autumn-flux.mp4", score:"score-mureka-head20s.mp3"
  }, ["final","seasons"]),
  gallery("storyboard-relay", "Continue a storyboard", "Image",
    [["export-one","opening.webp"],["export-two","repaired.webp"]], { details:["rules"] }),
  gallery("add-snow-to-a-clip", "Make it snow", "Video", [["fx","snow.mp4"]],
    { date:"2026-12-26", thumb:"snow-poster.webp", details:["p-move"] }),
];

export const appNamed = slug => apps.find(app => app.slug === slug);

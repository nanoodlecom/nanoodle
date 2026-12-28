// The picture ports a Lettering card can feed, each with a model that has the port and whatever else the card needs.
// The two sprite cards are left out: they take a sheet of their own kind.
// Used by check-lettering-wires.mjs (player) and smoke-lettering.mjs (editor).
export const letteringPorts = [
  { type: "edit", port: "image", fields: { model: "nano-banana-3", prompt: "Make it a real place", size: "1k", aspect: "1:1" } },
  { type: "edit", port: "image2", fields: { model: "nano-banana-3", prompt: "Put image 2 on the jacket" }, also: { image: "image" } },
  { type: "inpaint", port: "image", fields: { model: "nano-banana-3", prompt: "a gate" }, also: { mask: "image" }, pixels: true },
  { type: "vision", port: "image", fields: { model: "google/gemini-3.8-flash", q: "Read the word." } },
  { type: "llm", port: "img1", fields: { model: "google/gemini-3.8-flash", prompt: "Read the word." } },
  { type: "ivideo", port: "image", fields: { model: "minimax/h3-max-turbo", prompt: "Stones settle", duration: "5" } },
  { type: "ivideo", port: "endframe", fields: { model: "minimax/h3-max-turbo", prompt: "Stones stack up", duration: "5" }, also: { image: "image" } },
  { type: "tvideo", port: "ref1", fields: { model: "minimax-h3", prompt: "The sign in the reference swings in the wind", duration: "5" } },
  { type: "vedit", port: "ref1", fields: { model: "sand-ai/magi-2", prompt: "Put the sign in the shot" }, also: { video: "video" } },
  { type: "vedit", port: "image", fields: { model: "wan-22-animate" }, also: { video: "video" } },
  { type: "vedit", port: "keyframe", fields: { model: "lightricks/ltx-2.5/shot-edit", prompt: "Carry the sign through the shot" }, also: { video: "video" } },
  { type: "model3d", port: "image", fields: {} },
  { type: "lipsync", port: "image", fields: { model: "longcat-avatar-1.5" }, also: { audio: "audio" } },
  { type: "endpoint", port: "image", fields: { url: "https://service.invalid/run" } },
  // pixels: the card reads or shrinks the picture first, so only a browser can run it. free: it sends nothing.
  { type: "decide", port: "img1", fields: { model: "cloudflare/clef", mode: "yesno", question: "Is the word spelled right?" }, pixels: true },
  // The packed engine runs these three, and check-lettering-wires.mjs leaves that out.
  { type: "game", port: "image", fields: { model: "google/gemini-3.8-flash", prompt: "Read the word." }, pixels: true },
  { type: "draw2d", port: "image", fields: { model: "google/gemini-3.8-flash", prompt: "The word as a logo" }, pixels: true },
  { type: "build3d", port: "image", fields: { model: "google/gemini-3.8-flash", prompt: "The word in stone" }, pixels: true },
  { type: "resize", port: "image", fields: { mode: "crop", width: "1024", height: "576" }, pixels: true, free: true },
  { type: "qr", port: "image", fields: { text: "nanoodle.com" }, pixels: true, free: true },
  { type: "composite", port: "image2", fields: { layout: "layer", scale: "60" }, also: { image: "image" }, pixels: true, free: true },
  { type: "mask", port: "image", fields: { from: "brightness" }, pixels: true, free: true },
  { type: "lettering", port: "background", fields: { text: "Hill" }, pixels: true, free: true },
  { type: "particles", port: "background", fields: { duration: "1", aspect: "1:1" }, pixels: true, free: true },
  { type: "transitionimage", port: "image", fields: { effect: "particlemorph", duration: "1", aspect: "1:1" }, pixels: true, free: true },
  { type: "transitionimage", port: "image2", fields: { effect: "particlemorph", duration: "1", aspect: "1:1" }, pixels: true, free: true },
  { type: "transitionimage", port: "image", fields: { effect: "inktransition", duration: "1", aspect: "1:1" }, pixels: true, free: true },
  { type: "transitionimage", port: "image2", fields: { effect: "inktransition", duration: "1", aspect: "1:1" }, pixels: true, free: true },
  { type: "animate2d", port: "image", fields: { duration: "1", aspect: "1:1" }, pixels: true, free: true },
  { type: "animate2d", port: "background", fields: { duration: "1", aspect: "1:1" }, pixels: true, free: true },
  { type: "vlettering", port: "background", fields: { text: "Hill", duration: "1", aspect: "1:1" }, pixels: true, free: true },
  { type: "vlettering", port: "material", fields: { text: "Hill", duration: "1", aspect: "1:1" }, pixels: true, free: true },
];

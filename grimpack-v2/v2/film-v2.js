(() => {
  const video = document.querySelector("video");
  const start = document.querySelector("#watch");
  const status = document.querySelector("#status");
  // With no script the native player and the download link still work.
  const sources = [...video.querySelectorAll("source")];
  if (!sources.some(source => video.canPlayType(source.type))) return;
  // The public 720p MP4 already has open captions. The WebM uses timed text.
  const subtitles = video.querySelector("track");
  video.addEventListener("loadedmetadata", () => {
    if (video.currentSrc.endsWith(".webm")) {
      subtitles.kind = "captions";
      subtitles.track.mode = "showing";
    }
  });
  function fallback() {
    video.controls = true;
    start.hidden = true;
    status.hidden = false;
  }
  video.addEventListener("error", fallback);
  const failed = new Set();
  for (const source of sources) source.addEventListener("error", () => {
    failed.add(source);
    if (failed.size === sources.length) fallback();
  });
  start.addEventListener("click", async () => {
    // Re-select only on a real play request. Calling load() on navigation
    // can make Chromium fetch a media range even with preload="none".
    if (navigator.connection?.saveData && video.canPlayType(sources[1].type)) {
      video.prepend(sources[1]);
      video.load();
    }
    start.hidden = true;
    video.controls = true;
    video.focus({ preventScroll: true });
    if (matchMedia("(orientation: landscape) and (max-height: 490px)").matches) {
      video.scrollIntoView({ block: "center" });
    }
    try { await video.play(); }
    catch (error) { if (error.name !== "AbortError") fallback(); }
  });
  video.controls = false;
  start.hidden = false;
})();

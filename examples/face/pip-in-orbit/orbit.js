const video = document.querySelector("video");
const player = document.querySelector(".screen");
const play = document.querySelector("#play");
const chapters = document.querySelector(".chapters");

// Choose one edit. Rotating a phone must not restart the film.
if (matchMedia("(max-width: 600px) and (orientation: portrait)").matches) {
  player.classList.add("portrait");
  video.poster = "pip-portrait.webp";
  play.href = "pip-portrait.mp4";
}

function start(seconds) {
  // Some browsers fetch a video with preload="none". Set its source only on request.
  if (!video.src) video.src = play.href;
  play.hidden = true;
  video.controls = true;
  if (video.readyState) video.currentTime = seconds;
  else video.onloadedmetadata = () => { video.currentTime = seconds; };
  video.play().catch(() => {
    // Leave native controls available if the browser requires another tap.
    video.focus();
  });
  video.focus({ preventScroll: true });
  player.scrollIntoView({ block: "nearest" });
}

play.onclick = (event) => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  start(0);
};
chapters.hidden = false;
for (const chapter of chapters.querySelectorAll("button")) {
  chapter.onclick = () => start(Number(chapter.dataset.seconds));
}

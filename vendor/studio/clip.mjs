import { element } from "./ui.mjs";

export function transport({canvas, strip, button, t, signal, label}) {
  let started, playing = false, frame, hold = 0, seconds = 1, draw;
  const tick = element("input");
  tick.type = "range";
  tick.min = tick.value = 0;
  tick.max = 1000;
  tick.setAttribute("aria-label", t(label));
  const time = element("output");
  const play = button("Play preview", () => {
    if (playing) return pause();
    playing = true;
    if (hold >= 1) hold = 0;
    started = performance.now() - hold * seconds * 1000;
    play.textContent = t("Pause");
    frame = requestAnimationFrame(animate);
  });
  function pause() {
    playing = false;
    cancelAnimationFrame(frame);
    play.textContent = t("Play preview");
  }
  function seek(position) {
    hold = position;
    tick.value = Math.round(1000 * position);
    draw(canvas.getContext("2d"), position);
    const precision = Number.isInteger(seconds * 10) ? 1 : 2;
    time.textContent = (position * seconds).toFixed(precision) + " / " + seconds.toFixed(precision) + " s";
  }
  function animate(now) {
    if (signal.aborted || !playing) return;
    seek(Math.max(0, Math.min(1, (now - started) / (seconds * 1000))));
    if (hold === 1) pause();
    else frame = requestAnimationFrame(animate);
  }
  tick.oninput = () => { pause(); seek(tick.valueAsNumber / 1000); };
  signal.addEventListener("abort", pause, { once:true });
  strip.append(play, tick, time);
  return {
    pause,
    disable() {
      pause();
      draw = null;
      tick.disabled = play.disabled = true;
      tick.value = 0;
      time.textContent = "";
    },
    bind(duration, render, position = hold) {
      pause();
      seconds = duration;
      draw = render;
      tick.disabled = play.disabled = !draw;
      if (draw) seek(position);
    },
    seek(position) { pause(); if (draw) seek(position); }
  };
}

export async function encodeMovie({media,dimensions,progress,signal,pictures,draw,recipe}) {
  progress(0);
  const {media:engine, mp4} = await media();
  signal.throwIfAborted();
  await engine.animationReady(dimensions);
  signal.throwIfAborted();
  // Include the authored first and final states in a clip of the exact duration.
  const count = Math.round(dimensions.seconds * dimensions.fps);
  const video = await engine.animateFrames(dimensions, (ctx, phase) =>
    draw(ctx, Math.min(1, phase * count / (count-1))), {
      mp4, signal, progress, pictures, recipe
    });
  return localVideo(video, signal);
}

async function localVideo(url, signal) {
  // The shared media engine owns its cached blob URLs. Materialize the movie
  // for backups, which have to survive reopening in a different browser.
  if (url.startsWith("data:video/mp4")) return url;
  if (!url.startsWith("blob:")) throw new Error("Expected a local clip");
  const blob = await (await fetch(url, { signal })).blob();
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

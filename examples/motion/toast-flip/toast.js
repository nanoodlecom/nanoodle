// Both takes start on the same pose. Keep a single playhead when changing cameras.
(async () => {
  const copy = document.querySelector('#copy');
  if (navigator.clipboard?.writeText) {
    copy.hidden = false;
    copy.addEventListener('click', async () => {
      const text = document.querySelector('#prompt');
      const status = document.querySelector('#copied');
      try {
        await navigator.clipboard.writeText(text.textContent.trim());
        status.textContent = 'Copied';
      } catch {
        const range = document.createRange();
        range.selectNodeContents(text);
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        status.textContent = 'Prompt selected. Use Copy.';
      }
    });
  }

  const save = document.querySelector('#save');
  const status = document.querySelector('#status');
  const cameras = document.querySelectorAll('.switch button');
  const play = document.querySelector('#play');
  const seek = document.querySelector('input[type=range]');
  const pace = document.querySelector('#pace');
  const seconds = Number(seek.max);
  let video = document.querySelector('#studio');
  let frame;

  function position() {
    seek.value = video.currentTime;
    seek.setAttribute('aria-valuetext', Math.round(video.currentTime / seconds * 100) + '%');
  }
  function sync() {
    cancelAnimationFrame(frame);
    play.setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
    play.children[0].toggleAttribute('hidden', !video.paused);
    play.children[1].toggleAttribute('hidden', video.paused);
    position();
    if (!video.paused) frame = requestAnimationFrame(tick);
  }
  function tick() {
    position();
    if (!video.paused) frame = requestAnimationFrame(tick);
  }
  function start() {
    // Autoplay may require a tap, especially in low power mode.
    video.play().catch(sync);
  }

  // The static host sends the entire MP4 even for a byte range. Chrome
  // then reports an empty seekable range. Load these two small takes once
  // as blobs so scrubbing and camera switches can address every frame.
  const takes = Array.from(cameras, button => document.getElementById(button.getAttribute('aria-controls')));
  let files;
  try {
    files = await Promise.all(takes.map(async take => {
      const response = await fetch(take.src);
      if (!response.ok) throw new Error('Could not load preview');
      return response.blob();
    }));
  } catch {
    return; // Keep native controls and the direct download links.
  }

  for (const [i, camera] of cameras.entries()) {
    const take = takes[i];
    take.src = URL.createObjectURL(files[i]);
    take.preload = 'auto';
    take.addEventListener('play', sync);
    take.addEventListener('pause', sync);
    take.addEventListener('seeked', position);
    camera.addEventListener('click', () => {
      if (video === take) return;
      const running = !video.paused;
      video.pause();
      video.hidden = true;
      take.hidden = false;
      take.playbackRate = video.playbackRate;
      take.currentTime = video.currentTime;
      video = take;
      for (const option of cameras) option.setAttribute('aria-pressed', String(option === camera));
      if (running) start();
      sync();
    });
  }
  // Reduced motion gets a representative still with the same starting
  // time as the poster. The viewer can step through the entire loop.
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (still) video.currentTime = 1.1;

  save.addEventListener('click', () => {
    video.pause();
    if (video.readyState < 2 || video.seeking) {
      status.textContent = 'Wait for the frame to load and try again.';
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);
    const filename = 'toast-' + video.id + '-' + video.currentTime.toFixed(2) + '.png';
    canvas.toBlob(blob => {
      if (!blob) {
        status.textContent = 'Could not save this frame. Try the movie download below.';
        return;
      }
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      status.textContent = '';
    });
  });
  play.addEventListener('click', () => video.paused ? start() : video.pause());
  seek.addEventListener('input', () => { video.currentTime = seek.valueAsNumber; });
  pace.addEventListener('change', () => { video.playbackRate = seconds / Number(pace.value); });
  video.controls = false;
  save.hidden = false;
  document.querySelector('#hint').hidden = false;
  document.querySelector('.switch').hidden = false;
  document.querySelector('.transport').hidden = false;
  sync();
  if (!still) start();
})();

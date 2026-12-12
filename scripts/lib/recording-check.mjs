// Runs in the browser against one gallery recording or editor input.
export async function checkPlayback(el, file) {
  const wait = async (test, stage) => {
    const stop = performance.now() + 15000;
    while (!test()) {
      if (el.error || performance.now() > stop) {
        const info = { state: el.readyState, time: el.currentTime, error: el.error?.code, paused: el.paused,
          ended: el.ended, inline: el.src.startsWith('data:'), controls: el.controls, network: el.networkState };
        throw new Error(file + ' failed at ' + stage + ' ' + JSON.stringify(info));
      }
      await new Promise(resolve => setTimeout(resolve, 40));
    }
  };
  await wait(() => el.controls && el.readyState >= 1, 'metadata');
  if (!el.src.startsWith('data:') || !Number.isFinite(el.duration) || el.duration <= 0) throw new Error(file + ' missing local recording');
  if (el.tagName === 'VIDEO') {
    await wait(() => el.readyState >= 2 && el.videoWidth > 0 && el.videoHeight > 0, 'first picture');
  }
  const start = el.seekable.length ? el.seekable.start(0) : 0;
  await wait(() => !el.paused && el.currentTime > start + 0.04, 'first play');
  const target = el.duration * 0.7;
  el.currentTime = target;
  await wait(() => !el.seeking && el.currentTime > target + 0.03, 'seek');
  el.pause();
  // The second video contender has two frames of audio lead-in. Firefox
  // can land on the first picture at 0.083 s instead of the audio at zero.
  el.currentTime = start;
  await wait(() => !el.seeking && Math.abs(el.currentTime - start) < 0.1, 'rewind');
  const rewound = el.currentTime;
  await el.play();
  await wait(() => el.currentTime > rewound + 0.04, 'replay');
  el.pause();
  return file;
}

// A clip can have metadata and still be stuck at time zero. Give a
// temporary URL time to recover, then require the playback clock to move.
// A short sprite loop must end and start again without another click.
export async function durationOf(media, cycles = 0) {
  await media.scrollIntoViewIfNeeded();
  return media.evaluate(async (el, cycles) => {
    const until = async (test, message) => {
      const deadline = performance.now() + 15000;
      while (!test()) {
        if (performance.now() > deadline) throw new Error(message + (el.error ? ' (media error ' + el.error.code + ')' : ''));
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    };
    await until(() => el.readyState >= 1, 'No media metadata');
    let ended = 0, failure;
    const end = () => ended++;
    el.addEventListener('ended', end);
    el.muted = true;
    try {
      el.play().catch(error => { failure = error; });
      await until(() => failure || (ended >= cycles && el.currentTime > 0.04), 'Playback stalled');
      if (failure) throw failure;
      // WebKit can report metadata before the decoder has dimensions.
      // Require a picture once playback has started, including for a
      // generated clip that had to switch from a blob to a data URL.
      if (el.tagName === 'VIDEO') {
        await until(() => el.readyState >= 2 && el.videoWidth > 0 && el.videoHeight > 0, 'No picture during playback');
      }
      return el.duration;
    } finally {
      el.removeEventListener('ended', end);
      el.pause();
    }
  }, cycles);
}

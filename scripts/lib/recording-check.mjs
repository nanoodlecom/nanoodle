// Runs in the browser against one gallery recording or editor input.
export async function checkPlayback(el, file) {
  const frames = el.tagName === 'VIDEO' && typeof el.requestVideoFrameCallback === 'function';
  const wait = async (test, stage, frameAt) => {
    const stop = performance.now() + 15000;
    let shown = !frames || !frameAt, pending;
    while (true) {
      if (test()) {
        if (shown) return;
        // WebKit's clock can advance ahead of the picture. Let the decoder
        // present a frame past this point before changing direction.
        pending ??= el.requestVideoFrameCallback((_, frame) => {
          shown = frameAt(frame.mediaTime);
          pending = null;
        });
      }
      if (el.error || performance.now() > stop) {
        if (pending != null) el.cancelVideoFrameCallback(pending);
        const info = { state: el.readyState, time: el.currentTime, error: el.error?.code, paused: el.paused,
          seeking: el.seeking, ended: el.ended, inline: el.src.startsWith('data:'), controls: el.controls, network: el.networkState };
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
  await wait(() => !el.paused && el.currentTime > start + 0.04, 'first play', time => time > start + 0.04);
  const target = el.duration * 0.7;
  let sought = false;
  el.addEventListener('seeked', () => { sought = true; }, { once: true });
  el.currentTime = target;
  await wait(() => sought && !el.seeking && el.currentTime > target + 0.03, 'seek', time => time > target + 0.03);
  // Seeking in the same turn as pause can leave WebKit at the previous
  // playback position. Wait for the event before rewind and caption seeks.
  const pause = async stage => {
    if (el.paused) return;
    let paused = false;
    el.addEventListener('pause', () => { paused = true; }, { once: true });
    el.pause();
    await wait(() => paused && el.paused, stage);
  };
  await pause('pause before rewind');
  // Paused WebKit can report the target at time zero while still seeking.
  // Let Play finish a pending seek. Require the event and its landing point,
  // including Firefox's two-frame audio lead-in (0.083 s) on one clip.
  let rewound;
  el.addEventListener('seeked', () => { rewound = el.currentTime; }, { once: true });
  const resumeAt = performance.now() + 1000;
  el.currentTime = start;
  await wait(() => rewound != null || (el.seeking && performance.now() >= resumeAt), 'rewind');
  let playing = false, failure;
  el.play().then(() => { playing = true; }, error => { failure = error; });
  // A callback from the forward seek cannot prove that replay started.
  await wait(() => {
    if (failure) throw failure;
    return playing && rewound != null && Math.abs(rewound - start) < 0.1 && !el.seeking &&
      el.currentTime > rewound + 0.04;
  }, 'replay', time => time > rewound + 0.04 && time < target);
  await pause('pause after replay');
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
        if (performance.now() > deadline) {
          const info = { state: el.readyState, time: el.currentTime, error: el.error?.code, paused: el.paused,
            ended: el.ended, blob: el.src.startsWith('blob:'), width: el.videoWidth, height: el.videoHeight };
          throw new Error(message + ' ' + JSON.stringify(info));
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
    };
    await until(() => el.readyState >= 1, 'No media metadata');
    if (el.tagName === 'VIDEO') {
      await until(() => !el.src.startsWith('blob:') || (el.videoWidth > 0 && el.videoHeight > 0),
        'No picture or inline fallback for the local preview');
    }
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

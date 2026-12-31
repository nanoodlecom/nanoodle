// Static hosting can ignore byte ranges. Read just the selected recording
// once so the native controls can seek and replay it. Without JavaScript the
// source, controls and original download are already in the HTML.
(() => {
  if (!/^https?:$/.test(location.protocol)) return;
  for (const media of document.querySelectorAll('figure video[controls], figure audio[controls]')) {
    const source = media.querySelector('source[src]');
    if (!source) continue;
    const url = new URL(source.src);
    if (url.origin !== location.origin || url.search || url.hash) continue;
    const starter = url.pathname === '/demo-sample.mp4' || url.pathname === '/demo-narration.mp3';
    if (!starter && !/^\/examples\/gallery\/.+\.(mp4|mp3)$/.test(url.pathname)) continue;
    const video = media.tagName === 'VIDEO';
    const box = document.createElement('div');
    box.className = video ? 'recording video' : 'recording';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = video ? 'Play video' : 'Play audio';
    button.setAttribute('aria-label', button.textContent + ' · ' + media.getAttribute('aria-label'));
    media.before(box);
    media.controls = false;
    box.append(media, button);
    button.addEventListener('click', async () => {
      button.textContent = 'Loading…';
      button.setAttribute('aria-busy', 'true');
      button.setAttribute('aria-disabled', 'true');
      try {
        const response = await fetch(url, { mode:'same-origin', credentials:'omit', redirect:'error', signal:AbortSignal.timeout(30000) });
        const limit = 16 * 1024 * 1024;
        if (!response.ok || Number(response.headers.get('content-length')) > limit) throw new Error();
        const blob = await response.blob();
        if (blob.type !== source.type || !blob.size || blob.size > limit) throw new Error();
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
        if (media.loop) {
          // Native looping can keep a short inline video stuck at time zero.
          media.loop = false;
          media.addEventListener('ended', () => media.play().catch(() => {}));
        }
        media.src = data;
      } catch {
        // Leave the original source available for native playback.
      }
      media.controls = true;
      if (document.activeElement === button) media.focus();
      button.remove();
      media.play().catch(() => {}); // The browser may require a tap on its own controls.
    }, {once:true});
  }
})();

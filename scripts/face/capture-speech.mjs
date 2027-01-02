// The browser injects this function before running the exported game.
export function record() {
  // Advance the game and sound clock together. A slow screenshot never
  // drops an animation frame. Inline inference uses the same learned model.
  let ms = 0, callbacks = [];
  Object.defineProperty(window, "Worker", { value: undefined });
  Object.defineProperty(performance, "now", { value: () => ms });
  window.requestAnimationFrame = fn => callbacks.push(fn);
  window.advance = now => {
    ms = now;
    const current = callbacks;
    callbacks = [];
    for (const fn of current) fn(now);
  };
  window.AudioContext = class Capture {
    state = "running";
    get currentTime() { return ms / 1000; }
    createBuffer(channels, length, rate) {
      if (channels !== 1 || rate !== 16000) throw Error("Expected mono 16 kHz speech");
      const data = new Float32Array(length);
      return { getChannelData: () => data };
    }
    createBufferSource() {
      return { connect() {}, stop() {}, start() {
        const data = this.buffer.getChannelData(0);
        const samples = new Int16Array(data.length);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.round(32767 * data[i]);
        let bytes = "";
        const src = new Uint8Array(samples.buffer);
        for (let i = 0; i < src.length; i += 8192) bytes += String.fromCharCode(...src.subarray(i, i + 8192));
        window.take = btoa(bytes);
      } };
    }
  };
}
